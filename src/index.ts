import './compat/node16';

import express from 'express';
import { loadConfig } from './config';
import { Db } from './store/db';
import { BankStore } from './store/bank';
import { setLearnedBank } from './data/responseBank';
import { SessionStore, ChatSession, isExpired, resetToIdle } from './fsm/session';
import { AppointmentStore } from './store/appointments';
import { EscalationStore } from './store/escalations';
import { MetaStore } from './store/meta';
import { PropertyService } from './data/properties';
import { createLlm } from './llm/factory';
import { Classifier } from './llm/classify';
import { Responder } from './llm/respond';
import { InboundHandler } from './handlers/inbound';
import { ChannelRegistry } from './channels/types';
import { ViberAdapter } from './channels/viber';
import { RelayOutboundChannel } from './channels/relayOutbound';
import { TelegramAdapter } from './channels/telegram';
import { WhatsAppAdapter } from './channels/whatsapp';
import { registerRelayIngress } from './channels/relay';
import { LandmarkService } from './geo/landmarks';
import { OfflineMapStore } from './geo/offlineMap';
import { VisitScheduler } from './visits/scheduler';
import { OWNER_CHECK_STILL_WAITING } from './visits/messages';
import { EventStore } from './store/events';
import { OwnerStore } from './store/owners';
import { EnrichmentStore } from './store/enrichment';
import { ClassifyTurnStore } from './store/classifyTurns';
import { RouteStore } from './store/routes';
import { RoutingRecordStore } from './store/routingRecords';
import { CaptureStore } from './store/capture';
import { registerHermesApi } from './hermes/api';
import { runLeadWatchPass } from './leads/leadWatch';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const db = new Db(cfg.dbPath);

  const sessions = new SessionStore(db);
  const appointments = new AppointmentStore(db);
  const escalations = new EscalationStore(db);
  const meta = new MetaStore(db);
  const properties = new PropertyService(cfg.propertyDataUrl);

  const llm = createLlm(cfg);
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);

  const channels = new ChannelRegistry();
  // Shared stores for the visit protocol + landmark resolver (thin stateless
  // wrappers over the same db the pipeline uses).
  const events = new EventStore(db);
  const owners = new OwnerStore(db);

  // Approximate locations (address privacy): DB-only resolution — feed
  // landmarks → tiered DB cache → details extraction → offline map (local POIs,
  // zero network). No Google/OSM/Photon/LLM in the request path; the monthly
  // refresh cron (scripts/refresh-monthly.ts) upgrades low-trust properties.
  const offlineMap = new OfflineMapStore(cfg.skopjePoisDb);
  if (offlineMap.available) {
    const s = offlineMap.stats();
    console.log(`[offline-map] ${s?.pois ?? 0} POIs / ${s?.addresses ?? 0} addresses — ${cfg.skopjePoisDb}`);
  }
  const landmarks = new LandmarkService(db, { offlineMap });

  /** ONE operator surface for the whole process: the events row (the TUI and
   *  Hermes read it), the console, and the operator's Viber when configured.
   *  A shared function so the visit protocol and the owner-check timeout can
   *  never drift into two different "tell the operator" behaviours. */
  const notifyOperator = async (text: string): Promise<void> => {
    events.insert('operator_log', '', null, { text });
    console.log(text);
    if (cfg.viberOperatorId) {
      await channels.send('viber', cfg.viberOperatorId, text);
    }
  };

  // The visit protocol: turns 2+3 (morning confirmation, exact location 2h
  // before) fired by the tick; turn 1 (arranged) is inline in confirmVisit.
  const visits = new VisitScheduler({
    db,
    events,
    owners,
    properties,
    offlineMap,
    notifyClient: (chatId, text) => channels.send('viber', chatId, text),
    notifyOwner: (_clientChatId, eb, text) => {
      const phone = owners.get(eb)?.phone;
      return phone ? channels.send('viber', phone, text) : Promise.reject(new Error(`no owner phone for EB ${eb}`));
    },
    notifyOperator,
  });

  const enrichment = new EnrichmentStore(db);
  // THE VERDICT LEDGER (Phase 0): every classify-tier decision, with the
  // context signature. Without it the route table and the abstain calibration
  // have no ground truth — the exact gap this build closes first.
  const classifyTurns = new ClassifyTurnStore(db);
  // The learned route tier: rows are written by route:seed from the corpus and
  // serve only when LINA_ROUTES=serve AND the row is active.
  const routes = new RouteStore(db);
  const routingRecords = new RoutingRecordStore(db);
  // Learned bank layer — SQLite-backed, live without rebuild. Attached to the
  // responseBank picker so pickVariant merges seed + learned everywhere, and
  // retrieval (free answers for known questions) works in the request path.
  const bankStore = new BankStore(db);
  bankStore.selfTest(); // appliance boot: corrupted bank fails LOUDLY, not silently
  setLearnedBank(bankStore); // also enables the dynamic fallback's recall/store path

  // ATOM-SIDE FRONTIER CAPTURE (the atom half of the learning layer): messages
  // the deterministic pre-classify gave up on — the phrasings real clients use
  // that no detector owns yet. Fallthrough-only (prose replies already land in
  // enrichment_queue — no duplicate wording channel) and auto-flushed, because
  // the process is restart-deployed and buffered records would die with it.
  // The workstation collects data/capture/*.jsonl with atoms:collect and mines
  // them the same way as TUI captures. Capture failures never break the funnel.
  const capture = new CaptureStore('data/capture/fallthroughs.jsonl', { kinds: ['fallthrough'], autoFlush: true });

  const pipeline = new InboundHandler({
    cfg, db, sessions, classifier, responder, properties, appointments, escalations, meta, channels,
    landmarks, visits, enrichment, capture, classifyTurns, routes, routingRecords,
    // THE CLIENT IS NEVER LEFT ON A SILENT PROMISE (visit audit #5): the owner
    // check timed out, so the operator is told and the client hears a true
    // status line instead of «ќе Ве известам штом потврдам» followed by nothing.
    onOwnerCheckTimeout: async ({ chatId, eb, proposedTime, waitedMs }) => {
      const mins = Math.max(1, Math.round(waitedMs / 60_000));
      await notifyOperator(
        `[ЛОГ ПОСЕТА ЕБ ${eb}] OWNER CHECK TIMEOUT — сопственикот не одговори ${mins} мин за терминот „${proposedTime}“. Проверката останува отворена; клиентот е известен дека се уште се проверува.`);
      // Re-ping ONLY a chat that is still waiting on this check — a verdict that
      // already landed must not draw a second, confusing status line.
      const session = sessions.get(chatId);
      if (!session || session.state !== 'owner_checking') return;
      try {
        await channels.send('viber', chatId, OWNER_CHECK_STILL_WAITING);
      } catch (e) {
        console.error('[visit] owner-timeout client re-ping failed:', (e as Error).message);
      }
    },
  });

  // Messages TO the owner (not questions): the sale congratulation. Same
  // routing as the visit protocol's owner line — the owner's own phone when
  // known, the operator as the fallback — and always an operator log row so
  // the exchange is auditable even when delivery fails.
  pipeline.onOwnerMessage = (clientChatId, eb, text) => {
    events.insert('operator_log', clientChatId, eb, { text: `OWNER: ${text}` });
    void (async () => {
      const phone = owners.get(eb)?.phone;
      try {
        if (phone) { await channels.send('viber', phone, text); return; }
      } catch (e) {
        console.error(`[owner] congrats to EB ${eb} failed: ${(e as Error).message}`);
      }
      if (cfg.viberOperatorId) await channels.send('viber', cfg.viberOperatorId, text);
    })();
  };

  const visitTimer = visits.start(60_000);

  // CLIENT WATCH PASS (operator brief 2026-12-22): every five minutes check
  // the recorded lead_watches against the feed and notify a client ONCE per
  // matching property with the exact 3-line notice + the public link.
  const leadTimer = setInterval(() => {
    void runLeadWatchPass({
      store: pipeline.leadWatches,
      properties,
      send: (chatId, text) => channels.send('viber', chatId, text),
      siteUrl: cfg.leadSiteUrl,
    }).catch((e) => console.error('[lead-watch] pass failed:', (e as Error).message));
  }, 5 * 60_000);
  leadTimer.unref();

  // VIBER_OUTBOUND_MODE=relay: replies queue on the ATOM4 relay (client
  // viber1) for the phone bridge to deliver through the REAL Viber app — the
  // atom holds no Viber credential and may have no route to chatapi.viber.com.
  // Default (direct) keeps the Bot-API ViberAdapter. INBOUND is unchanged:
  // relay -> /message -> pipeline in both modes (the 2026-09-29 outage:
  // inbound flowed while every reply died silently on the empty VIBER_TOKEN —
  // the relay lane survived only as an orphaned dist/ artifact).
  // The webhook surface stays in BOTH modes: on an atom, direct callbacks
  // are rejected for lack of a token, while relay ingress (/message) is the
  // live path — but the endpoint is harmless and keeps local dev working.
  const viberDirect = new ViberAdapter(cfg, pipeline);
  const viber = cfg.viberOutboundMode === 'relay'
    ? new RelayOutboundChannel(cfg)
    : viberDirect;
  channels.register(viber);
  channels.register(new TelegramAdapter(cfg));
  channels.register(new WhatsAppAdapter(cfg));

  const app = express();
  app.use(express.json({ limit: '32kb' })); // Viber caps request JSON at 30KB
  viberDirect.registerWebhook(app);

  // The two-machine bridge: Hermes (its own box) talks to Lina through this
  // token-guarded surface — work queue + results. Disabled (503) without HERMES_TOKEN.
  registerHermesApi(app, { cfg, db, pipeline, properties });

  // ATOM4 relay ingress (one-pair slice): /message receives the normalized
  // envelope routed from /webhook/viber/lina1 and feeds the SAME pipeline as
  // the Viber webhook. Replies stay on the existing direct-Viber path.
  registerRelayIngress(app, cfg, pipeline);

  app.listen(cfg.port, () => {
    console.log(`[boot] Lina online on :${cfg.port}`);
    const geminiKeys = cfg.geminiKeyPool.length; // the open-ended per-atom pool (GEMINI_API_KEY_1..N)
    console.log(`[boot] llmProvider=${cfg.llmProvider} gemini=${cfg.geminiModel} (${geminiKeys} key${geminiKeys === 1 ? '' : 's'}) groq=${cfg.groqModel} classify=${cfg.groqModelClassify} personaTemp=${cfg.personaTemp}`);
    console.log(`[boot] ownerAgent=${cfg.ownerAgentMode} agentPhone=${cfg.agentDefaultPhone}`);
    console.log(`[boot] landmarks=${landmarks ? 'on' : 'off'} (google=${cfg.googleMapsApiKey ? 'key' : 'no-key'}) visits=on`);
    console.log(`[boot] hermesApi=${cfg.hermesToken ? 'on (HERMES_TOKEN)' : 'DISABLED — set HERMES_TOKEN'}`);
    console.log('[boot] capture=data/capture/fallthroughs.jsonl (fallthrough-only, auto-flush)');
    if (cfg.viberOperatorId) console.log(`[boot] operator log → Viber ${cfg.viberOperatorId}`);
    if (cfg.viberOutboundMode === 'relay') {
      console.log(`[boot] viberOutbound=relay (client ${cfg.viberClient}) — replies queue on the ATOM4 relay /outbound lane`);
      if (!cfg.relayToken) console.warn('[boot] RELAY_TOKEN_LINA not set — the relay will reject replies (401)');
    } else if (!cfg.viberToken) {
      console.warn('[boot] VIBER_TOKEN not set — webhook will reject all callbacks');
    }
    if (!cfg.viberWebhookUrl) console.warn('[boot] VIBER_WEBHOOK_URL not set — run "npm run webhook:set" after configuring');
  });

  // Idle-session sweeper: expired chats reset to a fresh greeting (prototype resetSession).
  const sweeper = setInterval(() => {
    const rows = db.db.prepare('SELECT data FROM sessions').all() as { data: string }[];
    let changed = 0;
    for (const r of rows) {
      const s = JSON.parse(r.data) as ChatSession;
      if (!isExpired(s, cfg.chatTtlMinutes)) continue;
      if (s.history.length === 0) {
        sessions.delete(s.chatId);
        changed++;
        continue;
      }
      resetToIdle(s);
      sessions.set(s);
      changed++;
    }
    if (changed) console.log(`[sweep] reset ${changed} expired session(s)`);
  }, 60_000);
  sweeper.unref();

  const shutdown = (sig: string): void => {
    console.log(`[shutdown] ${sig} — closing`);
    clearInterval(sweeper);
    clearInterval(visitTimer);
    clearInterval(leadTimer);
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch(e => {
  console.error('[boot] fatal:', e);
  process.exit(1);
});
