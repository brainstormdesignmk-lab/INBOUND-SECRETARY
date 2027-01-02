import blessed from 'blessed';
import { AppConfig } from '../config';
import { Db } from '../store/db';
import { SessionStore, ChatSession, resetToIdle } from '../fsm/session';
import { AppointmentStore } from '../store/appointments';
import { EscalationStore } from '../store/escalations';
import { MetaStore } from '../store/meta';
import { PropertyService } from '../data/properties';
import { createLlm } from '../llm/factory';
import { Classifier } from '../llm/classify';
import { Responder } from '../llm/respond';
import { InboundHandler } from '../handlers/inbound';
import { CaptureStore } from '../store/capture';
import * as path from 'path';
import * as fs from 'fs';
import { ChannelRegistry } from '../channels/types';
import { LlmClient } from '../llm/types';
import { TuiChannel } from './channel';
import { QUICK_INTROS } from './intros';
import { buildLayout, esc, guardGlyphs, hhmm, wrapMarked, paneTextWidth, visibleWidth, CHAT_PANE_FRACTION } from './layout';
import { FramePainter, paneAtBottom, setPaneScroll, owedHeal } from './paint';
import { mergeOwnerWindowVerdict, type OwnerVerdict } from '../backoffice/ownerAgent';
import { detectOwnerVerdict, detectOwnerAddressReply } from '../llm/deterministic';
import { EchoRecovery, stripEchoGlyphs } from './terminalEcho';
import { namedOpenEb, ownerSentence } from './owner';
import { buildOwnerAskAgain } from '../llm/prompts';
import { LandmarkService } from '../geo/landmarks';
import { OfflineMapStore } from '../geo/offlineMap';
import { VisitScheduler } from '../visits/scheduler';
import { tuiVisitRoute } from './visitRouting';
import { OWNER_CHECK_STILL_WAITING } from '../visits/messages';
import { EventStore } from '../store/events';
import { OwnerStore } from '../store/owners';
import { EnrichmentStore } from '../store/enrichment';
import { ClassifyTurnStore } from '../store/classifyTurns';
import { RouteStore } from '../store/routes';
import { RoutingRecordStore } from '../store/routingRecords';
import { runCurateCommand } from './curate';
import { BankStore } from '../store/bank';
import { loopStatusLines } from './status';
import { setLearnedBank } from '../data/responseBank';
import { sessionStateDump, sessionStateRows, sessionStateFullRows } from './state';
import { bookingsPaneModel } from './bookings';
import { runStamp, newClientId, displayChatId } from './chatId';

type Role = 'user' | 'assistant' | 'system' | 'error';
// source = which brain produced the reply ('gemini:1..3', 'groq',
// 'deterministic', 'fallback') — shown as a tag next to ЛИНА in the chat.
interface Msg { role: Role; text: string; at: number; source?: string; }
interface Lead {
  chatId: string;
  name: string;
  createdAt: number;
  state: string;
  strikes: number;
  outbound: number;
  msgs: Msg[];
  ownerMsgs: Msg[]; // the owner's conversation with Lina (ping-pong panel)
  brain: string; // source of the LATEST ЛИНА reply — which brain answered last
}
type Mode = 'chat' | 'naming' | 'menu';

const HELP = `КОНТРОЛИ: [Space] нов клиент · [↑/↓] префрли клиент · [Enter] испрати / bypass типинг · [F1] нов клиент · [F2] брз почеток · [F3] пишувај како сопственик · [F8] избриши ги закажаните посети (два пати во 5 сек — рачен ресет на календарот, не се брише само) · [PgUp/PgDn] скрол на разговорот · [/reset] ресетирај сесија · [/status] здравствена проверка (клучеви, мапа, фид, мозок) · [/routes N] последни рутирани намери · [/brain hybrid|gemini|groq|free] мозок (free = LLM-без, детерминистички) · [/curate] преглед и потврда на рутирани кандидати (операторски верификувани етикети) · [/owner <eb> ok|sold|rented|counter|price <time|износ>] одговори на сопственик (price = нова цена — се складира за Hermes) · [/visit <apptId> confirm|location] испали протокол-термин сега (тест) · [/visits] список закажани посети · [/agents] квоти · [/customers] редица · [C-q] излез`;

// The brain chooser: 'hybrid' = Gemini pool -> Groq fallback (production),
// 'gemini' = the 3 rotating keys only, 'groq' = Groq only, 'free' = always-throw
// client so the classifier/responder run their deterministic/fallback paths
// (the exact LLM-free state the tests exercise with FailingLlm).
type BrainMode = 'hybrid' | 'gemini' | 'groq' | 'free';

class NoLlm implements LlmClient {
  async complete(): Promise<string> {
    throw new Error('LLM-free mode');
  }
}

/**
 * DOES THE KEYBOARD GO BACK TO THE CLIENT? (the seventh "the owner chat freezes
 * after the first contact" report)
 *
 * Owner mode is a SIMULATION switch: the operator is the client by trade and
 * steps into the owner's chair only to answer an ask. Once the verdict lands and
 * no check is still open, the next line typed is the CLIENT's — but the pane
 * used to stay in owner mode, so `ownerInput` filed it as an owner verdict
 * against nothing, relayed it to nobody and printed «нема активна проверка»:
 * the chat never answered again and looked dead. A check that is STILL open (a
 * route's other stops, a counter re-ask) keeps the switch, because the owner
 * does have more to say.
 */
export function ownerModeAfterVerdict(ownerMode: boolean, applied: boolean, openChecks: number): boolean {
  if (!ownerMode) return false;      // already the client's keyboard
  if (!applied) return true;         // the answer did NOT land: stay on his channel
  return openChecks > 0;             // stay only while a check is still answered by him
}

export class TuiApp {
  private box: any;
  private channel: TuiChannel;
  private pipeline: InboundHandler;
  private sessions: SessionStore;
  private db: Db;

  private leads: Lead[] = [];
  private selected = 0;
  private nextId = 1;
  /** THIS RUN's identity stamp — chat ids carry it so a new run's client-1 is a
   *  different identity from last run's client-1 (see src/tui/chatId.ts). */
  private readonly runId = runStamp();
  private inputBuf = '';
  /** CLASS N (operator brief 2026-12-22): silent terminal-echo recovery. */
  private echo = new EchoRecovery();
  private nameBuf = '';
  private mode: Mode = 'chat';
  private ownerMode = false; // true = the input writes as the OWNER (ping-pong)
  /** A verdict was applied; the owner-mode decision waits for the handler's
   *  apply to settle (a re-ask re-arms the check asynchronously, a relay
   *  closes it asynchronously). Cleared by onOwnerAsk/onOwnerRelay or the
   *  fallback timer — see settleOwnerMode. */
  private ownerModeSettle: { chatId: string; timer: NodeJS.Timeout } | null = null;
  private menuIndex = 0;
  private menuBox: any = null;
  private chatFollow = true; // false once the user scrolls up — new messages no longer yank to bottom
  /** Same for the OWNER pane. The owner ping-pong IS the visit negotiation, so
   *  the operator must be able to read it back: [F3] + PgUp drives this pane,
   *  and a render must never yank a reader to the bottom. */
  private ownerFollow = true;

  private chains = new Map<string, Promise<void>>();
  private busy = new Set<string>();
  /** The bookings pane's store + the [F8] arm window (see clearBookings). */
  private appointments!: AppointmentStore;
  private bookingsArmAt = 0;
  private typing: { chatId: string; until: number } | null = null;
  private ownerTyping: {
    chatId: string; until: number;
    // `available` = the owner answered the availability half only («DOSTAPNA E
    // DA»): the funnel serves the ack and keeps waiting for the term, it is NOT
    // a verdict on the term.
    eb: number; action: 'ok' | 'available' | 'sold' | 'rented' | 'counter' | 'price'; ownerTime?: string;
    /** A PARSED plain-text verdict (the owner channel) — applied as-is when the
     *  window closes; the /owner shortcuts carry an ACTION instead. */
    verdict?: OwnerVerdict;
  } | null = null;
  private ownerTimer: NodeJS.Timeout | null = null;
  // Client "typing" window — mirror of the owner's: after the client sends a
  // message Lina waits (default 30s) before replying; follow-up messages reset
  // the timer, and the queued messages flush in order when it fires or on Enter.
  private clientWindow: { chatId: string; until: number; queue: string[] } | null = null;
  private clientTimer: NodeJS.Timeout | null = null;
  private banner = '';
  private clock: any = null;
  private ticker: any = null;
  private quitting = false;
  // SELF-HEAL bookkeeping: last rendered chat/owner pane content + how long
  // it has been unchanged (100ms ticks). See the healScreen() comment.
  private chatContent = '';
  private ownerContent = '';
  private quietTicks = 0;
  private lastPaintSig = '';
  /** When the last full-frame heal was written (ms). The live-path heal in
   *  paint.ts bounds how long a broker's damage may survive — see owedHeal. */
  private lastHealAt = 0;
  /** The single writer to the terminal — change-gated, whole-row repaints
   *  (see src/tui/paint.ts for why the naive per-tick diff garbled the frame
   *  during the send/typing waits). */
  private painter!: FramePainter;

  private cfg: AppConfig;
  private brainSummary = '';
  /** Assistant replies answered by the deterministic brain this session —
   *  surfaced by /status so silent degradation becomes visible. */
  private detFallbackCount = 0;
  private brains: Partial<Record<BrainMode, LlmClient>> = {};
  /** TUI_LEARN sink (the learning layer) — undefined when TUI_LEARN=0. */
  private capture?: import('../store/capture').CaptureStore;
  private captureTimer?: NodeJS.Timeout;
  private offlineMap: OfflineMapStore;
  private propertyService: PropertyService;
  private brainMode: BrainMode = 'hybrid';
  private classifier: Classifier;
  private responder: Responder;
  private visits?: VisitScheduler;
  /** Serve path only: the learned bank the picker reads from. Enrichment
   *  review lives in `npm run bank:tui` now — the chat screen carries no
   *  queue pane, no meter and no correction editor. */
  private bank!: BankStore;

  constructor(cfg: AppConfig) {
    this.cfg = cfg;
    // All four brains are built once and swapped via /brain — switching must
    // never re-read the env or rebuild the clients (Gemini cooldowns survive
    // the swap because the same instances stay alive).
    this.brains.hybrid = createLlm(cfg);
    this.brains.free = new NoLlm();
    if (cfg.geminiKeyPool.length > 0) {
      this.brains.gemini = createLlm({ ...cfg, llmProvider: 'gemini' });
    }
    if (cfg.groqApiKey) {
      this.brains.groq = createLlm({ ...cfg, llmProvider: 'groq' });
    }
    const start = this.brains.hybrid!;
    this.brainSummary = `мозок: hybrid`;
    this.db = new Db('data/tui.db'); // separate DB — never pollutes production counters
    // TUI gets its own learned-bank store (its own DB), attached to the picker
    // so bank retrieval + learned variants work in every TUI brain mode.
    this.bank = new BankStore(this.db);
    setLearnedBank(this.bank);
    this.sessions = new SessionStore(this.db);
    const appointments = new AppointmentStore(this.db);
    this.appointments = appointments;
    const escalations = new EscalationStore(this.db);
    const meta = new MetaStore(this.db);

    this.propertyService = new PropertyService(cfg.propertyDataUrl);
    this.classifier = new Classifier(start, cfg, this.propertyService);
    this.responder = new Responder(start, cfg);
    // KNOWLEDGE-BASED DISPATCH: the escalation brain is ALWAYS a real LLM —
    // /brain free is a cost preference for what serves KNOWN answers, never a
    // knowledge cap. Without this, free mode routes escalate() to NoLlm →
    // throw → canned fallback = the exact "wrong canned answer" class this
    // package exists to kill. (The user-selected brain still drives setLlm.)
    this.responder.setEscalationLlm(start);

    this.channel = new TuiChannel(cfg);
    this.channel.onTyping = (chatId, ms) => {
      this.typing = ms > 0 ? { chatId, until: Date.now() + ms } : null;
      this.renderStatus();
      this.repaint();
    };
    this.channel.onMessage = (chatId, text, source) => {
      this.appendMsg(chatId, { role: 'assistant', text, source, at: Date.now() });
    };

    const channels = new ChannelRegistry();
    channels.register(this.channel);

    const events = new EventStore(this.db);
    const owners = new OwnerStore(this.db);
    this.offlineMap = new OfflineMapStore(cfg.skopjePoisDb);
    if (this.offlineMap.available) {
      const s = this.offlineMap.stats();
      console.log(`[offline-map] ${s?.pois ?? 0} POIs / ${s?.addresses ?? 0} addresses`);
    } else {
      console.error(`[offline-map] NOT AVAILABLE — db=${cfg.skopjePoisDb} — landmarks will use live OSM (slower, less accurate)`);
    }
    // Clear stale landmark cache on startup so properties re-resolve
    // with the latest offline map data and 3-tier preference logic.
    this.db.db.prepare('DELETE FROM landmarks').run();
    console.log('[startup] landmark cache cleared');

    const landmarks = new LandmarkService(this.db, { offlineMap: this.offlineMap });
    this.visits = new VisitScheduler({
      db: this.db,
      events,
      owners,
      properties: this.propertyService,
      offlineMap: this.offlineMap,
      // VISIT-LIFECYCLE RECIPIENT ROUTING (the 08:42 class): the client's
      // chat pane is the conversation with Lina and is NEVER a visit-lifecycle
      // recipient. Client-individual deliveries go to their own log record;
      // production's notifyClient sends to the client's Viber/phone contact.
      notifyClient: (chatId, text) => {
        events.insert('operator_log', chatId, null, { text: `[КЛИЕНТ индивидуально] ${text}`, route: tuiVisitRoute('client_individual') });
        console.log(`[client-individual ${chatId}] ${text}`);
        return Promise.resolve();
      },
      // Owner notifications land in the owner panel of that client (the TUI
      // operator plays the owner) — production sends to the owner's phone.
      notifyOwner: (chatId, _eb, text) => {
        this.appendOwnerMsg(chatId, { role: 'system', text, at: Date.now() });
        this.renderOwner();
        this.repaint();
        return Promise.resolve();
      },
      notifyOperator: (text) => {
        // Operator channel only: event/console log. NEVER append the lifecycle
        // log or Turn 3 copy to the client's chat pane (the 08:42 leak).
        events.insert('operator_log', '', null, { text, route: tuiVisitRoute('operator') });
        console.log(text);
        return Promise.resolve();
      },
    });

    // THE LEARNING LAYER (TUI_LEARN, default on): every turn where the
    // deterministic pre-classify gave up (Gemini had to decide the intent) or
    // where Gemini wrote the prose reply is captured to a reviewable jsonl.
    // This is the input file the mining loop never had — TUI-tested phrasings
    // stop being novel once a detector owns them. TUI_LEARN=0 disables.
    if (process.env.TUI_LEARN !== '0') {
      this.capture = new CaptureStore(path.join('data', 'tui-capture.jsonl'));
      // Periodic flush — the jsonl must survive a crash mid-session.
      this.captureTimer = setInterval(() => { try { this.capture?.flush(); } catch { /* advisory */ } }, 30_000);
      this.captureTimer.unref?.();
    }
    this.pipeline = new InboundHandler({
      cfg, db: this.db, sessions: this.sessions, classifier: this.classifier, responder: this.responder,
      properties: this.propertyService,
      appointments, escalations, meta, channels,
      landmarks, visits: this.visits,
      // The pipeline keeps LOGGING turns (that log is what bank:tui reviews);
      // the chat TUI itself no longer holds an enrichment store.
      enrichment: new EnrichmentStore(this.db),
      bank: this.bank,
      capture: this.capture,
      // THE VERDICT LEDGER (Phase 0): the TUI is where the funnel is driven by
      // hand, so it is the richest source of labelled route decisions.
      classifyTurns: new ClassifyTurnStore(this.db),
      routes: new RouteStore(this.db),
      routingRecords: new RoutingRecordStore(this.db),
      // THE TEACHER/EXAM POLICY: hybrid teaches the bank (replies logged for
      // the cron), free is the exam (nothing logged — the deterministic+bank
      // stack must answer alone, proving the enrichment worked). The CAPTURE
      // layer is independent of this policy: fallthroughs are worth recording
      // even in exam mode — they are classification gaps, not bank fuel.
      brainMode: () => this.brainMode,
      // THE CLIENT IS NEVER LEFT ON A SILENT PROMISE: the deferred owner check
      // timed out. The TUI is where an operator can actually do something
      // about it, so the timeout lands in the owner pane AND on the client
      // conversation (with the same honest line production sends).
      onOwnerCheckTimeout: async ({ chatId, eb, proposedTime, waitedMs }) => {
        const mins = Math.max(1, Math.round(waitedMs / 60_000));
        const log = `[ЛОГ ПОСЕТА ЕБ ${eb}] OWNER CHECK TIMEOUT — сопственикот не одговори ${mins} мин за терминот „${proposedTime}“.`;
        this.appendOwnerMsg(chatId, { role: 'system', text: log, at: Date.now() });
        this.renderAll();
        const session = this.sessions.get(chatId);
        if (!session || session.state !== 'owner_checking') return;
        try {
          await this.channel.send(chatId, OWNER_CHECK_STILL_WAITING);
        } catch (e) {
          console.error('[owner] timeout re-ping failed:', (e as Error).message);
        }
      },
    });

    // The owner ping-pong: when the client proposes a visit time, Lina asks the
    // OWNER (here — the user simulating him) whether the property is available
    // now and whether he accepts the time. His plain-text answer resolves the
    // check and Lina relays it to the client, looping until the visit is set.
    this.pipeline.onOwnerAsk = (chatId, _eb, question) => {
      // Lina is asking the owner AGAIN: the check is still open, so a deferred
      // owner-mode decision must keep the keyboard on the owner's channel.
      if (this.ownerModeSettle?.chatId === chatId) this.clearOwnerModeSettle();
      this.appendOwnerMsg(chatId, { role: 'assistant', text: question, at: Date.now() });
      this.renderOwner();
      this.repaint();
    };
    // MIRROR OF THE REAL CLIENT RELAY (the [10:24] audit hole): the pane used
    // to echo the RAW parsed verdict («counter (Околу 5)») while the client got
    // a different sentence, so a wrong relay looked identical to a healthy one.
    // What the operator reads as relayed is now the exact text that went out.
    this.pipeline.onOwnerRelay = (chatId, text) => {
      this.appendOwnerMsg(chatId, { role: 'system', text: `пренесено на клиентот: ${text}`, at: Date.now() });
      // The apply settled with a client relay: if no check remains open (a
      // refusal, a confirmation, a booking) the keyboard returns to the client
      // now; a route with other stops still pending keeps the owner mode.
      if (this.ownerModeSettle?.chatId === chatId) this.settleOwnerMode(chatId);
    };
    // Messages TO the owner (the sale congratulation) land in the same panel —
    // the operator plays the owner here; production sends to his phone.
    this.pipeline.onOwnerMessage = (chatId, _eb, text) => {
      this.appendOwnerMsg(chatId, { role: 'assistant', text, at: Date.now() });
      this.renderOwner();
      this.repaint();
    };

    this.box = buildLayout('METROPOLIS · ЛИНА · TUI');
    // The menu is the only box outside the layout; its content rides the frame
    // signature so opening/closing it NEVER needs a forced repaint.
    this.painter = new FramePainter(this.box, () => this.menuBox ? String(this.menuBox.getContent?.() ?? 'menu') : '');
  }

  start(): void {
    const { screen } = this.box;
    screen.on('keypress', (ch: string | undefined, key: any) => this.onKey(ch, key));
    screen.on('resize', () => {
      // Belt-and-braces: after a broker re-layout, wipe the physical screen
      // so no stale row of the old layout can linger under the new one,
      // then full-repaint. (blessed also self-clears on resize — verified
      // headlessly — but an explicit wipe costs one escape per resize.)
      this.box.screen.program.write('\x1b[H\x1b[2J');
      this.renderAll({ force: true });
    });

    this.banner = 'Добредојдовте. [Space] = нов клиент. Вие сте клиентот — тестирајте ја Лина.';
    this.renderAll();
    this.lastHealAt = Date.now();

    // The clock line is minute-granular now, so most seconds are a NO-OP: the
    // painter's change gate turns this into zero bytes written.
    this.clock = setInterval(() => { this.renderTop(); this.repaint(); }, 1000);
    this.ticker = setInterval(() => {
      // SELF-HEAL (the [14:34] and [00:32] captures): web-terminal brokers
      // silently garble output — duplicated pane headers, rows interleaved
      // mid-line, fragments of an earlier frame left behind. When the pane
      // CONTENT has been unchanged for ~1.5 s, re-emit the whole screen once
      // (healScreen), so any damage is replaced by a correct frame.
      //
      // The heal is now the ONLY writer that re-addresses rows the diff engine
      // skipped: FramePainter.paint() rewrites the surfaces that changed, and
      // heal() additionally marks/touches EVERY row (whole-row writes, one
      // flush). A wait (client's typing window, owner ping-pong, antiban send
      // delay) only ticks the status line once a second, so while one is open
      // the heal runs on a 3 s cadence: damage cannot outlive the wait.
      // …AND SILENCE IS NOT THE ONLY OCCASION (the operator's 2026-11-12
      // report — «ПОСЕТИ drawn over other panes», «some chats get messed up»):
      // that rule means a garble arriving DURING a live exchange was never
      // repaired, because a live exchange never has 1.5 s of identical panes.
      // paint.ts's owedHeal() also owes a heal every HEAL_LIVE_MS, so broker
      // damage has a bounded lifetime in both states.
      const sig = `${this.chatContent}\u0000${this.ownerContent}`;
      const changed = sig !== this.lastPaintSig;
      if (changed) {
        this.quietTicks = 0;
        this.lastPaintSig = sig;
      } else {
        this.quietTicks++;
      }
      {
        const waiting = !!(this.typing || this.ownerTyping || this.clientWindow || this.busy.size > 0);
        if (owedHeal({
          hasContent: sig !== '\u0000',
          quietTicks: this.quietTicks,
          waiting,
          sinceHealMs: Date.now() - this.lastHealAt,
        })) {
          this.healScreen();
          this.lastHealAt = Date.now();
        }
      }
      if (this.typing || this.ownerTyping || this.clientWindow || this.busy.size > 0) {
        this.renderStatus();
        this.repaint();
      }
    }, 100);
    // The visit protocol's timed turns (morning confirmation / location 2h
    // before) fire from here too — every 30s, like production's 60s.
    this.visits?.start(30_000);

    this.repaint();
  }

  // ---------------- input handling ----------------

  private onKey(ch: string | undefined, key: { name: string; ctrl?: boolean; meta?: boolean }): void {
    const { screen } = this.box;
    if (key.ctrl && (key.name === 'q' || key.name === 'c')) return this.quit();

    // blessed emits Enter TWICE: first as name='return' (raw \r), then it
    // re-emits the same keystroke as name='enter'. If the raw 'return' event
    // reaches the input handling below, the \r gets appended to the input
    // buffer and corrupts the rendered line — letters appear to vanish while
    // typing. Swallow it; the 'enter' re-emit does the work.
    if (key.name === 'return' && (key as any).sequence === '\r') return;
    // Some terminals send \n for Enter; blessed renames that to 'linefeed'.
    if (key.name === 'linefeed') key = { ...key, name: 'enter' };

    if (this.mode === 'menu') {
      if (key.name === 'up') { this.menuIndex = Math.max(0, this.menuIndex - 1); this.renderMenu(); }
      else if (key.name === 'down') { this.menuIndex = Math.min(QUICK_INTROS.length - 1, this.menuIndex + 1); this.renderMenu(); }
      else if (key.name === 'enter') {
        const q = QUICK_INTROS[this.menuIndex];
        if (q) this.inputBuf = q.text;
        this.closeMenu();
      } else if (key.name === 'escape') this.closeMenu();
      return;
    }

    if (this.mode === 'naming') {
      if (key.name === 'enter') return this.confirmName();
      if (key.name === 'escape') { this.mode = 'chat'; this.renderAll(); return; }
      if (key.name === 'backspace') this.nameBuf = this.nameBuf.slice(0, -1);
      else if (ch && !key.ctrl && !key.meta) this.nameBuf += stripEchoGlyphs(ch);
      this.renderAll(); // full repaint — incremental box updates get dropped by some web terminals
      return;
    }

    switch (key.name) {
      case 'up': this.move(-1); return;
      case 'down': this.move(1); return;
      case 'f1': this.startNewClient(); return;
      case 'f2': this.openMenu(); return;
      case 'f3':
        this.ownerMode = !this.ownerMode;
        this.renderInput();
        this.renderStatus();
        this.repaint();
        return;
      case 'f8': this.clearBookings(); return;
      // THE SCROLL KEYS FOLLOW THE FOCUS: PgUp/PgDn used to drive the CHAT pane
      // only — and renderOwner pinned the owner pane to the bottom on every
      // render — so the owner conversation (the ping-pong that fixes the visit
      // term) could not be read back at all. In owner mode they drive the OWNER
      // pane; otherwise the chat, exactly as before.
      case 'pageup': this.scrollFocusedPane(-1); return;
      case 'pagedown': this.scrollFocusedPane(1); return;
      case 'home': this.scrollFocusedPaneTo(0); return;
      case 'end': this.scrollFocusedPaneTo(100); return;
      case 'enter':
        // Text typed + Enter = SEND it. In owner mode it answers as the OWNER
        // (plain text parsed into a verdict); otherwise it is the client's
        // message. (The OWNER follow-up: a second /owner while the window is
        // open goes through sendInput, replacing the pending answer and
        // resetting the timer — it must NOT be swallowed by the bypass below.)
        if (this.inputBuf.trim().length > 0) {
          if (this.ownerMode) { this.ownerInput(); return; }
          this.sendInput();
          return;
        }
        // Pure Enter (empty buffer) = bypass whatever is pending.
        if (this.ownerTyping && this.ownerTyping.chatId === this.activeLead()?.chatId) {
          this.ownerAnswer(); // Enter = skip the owner's typing delay
          return;
        }
        if (this.clientWindow) { this.flushClient(); return; } // flush the client's queued messages now
        if (this.channel.bypass()) { this.renderStatus(); this.repaint(); return; }
        return;
      case 'backspace': this.inputBuf = this.inputBuf.slice(0, -1); break;
      case 'escape': this.inputBuf = ''; break;
      case 'space':
        if (this.inputBuf.length === 0) { this.startNewClient(); return; }
        this.inputBuf += ' '; break;
      default:
        if (ch && !key.ctrl && !key.meta) {
          // Frame-glyph echo is dropped before it reaches the buffer; the rest
          // of a mixed chunk types normally (Class N — never a warning).
          const clean = stripEchoGlyphs(ch);
          if (clean) this.inputBuf += clean;
        }
        this.renderAll(); // full repaint — incremental box updates get dropped by some web terminals
        return;
    }
    this.renderAll();
  }

  // ---------------- actions ----------------

  private activeLead(): Lead | undefined {
    return this.leads[this.selected];
  }

  /** The pane the scroll keys drive: the OWNER panel while the input writes as
   *  the owner ([F3]), the chat pane otherwise — the pane on screen that the
   *  operator is working in is the pane the keys must move. */
  private scrollFocusedPane(dir: number): void {
    if (this.ownerMode) this.scrollOwner(dir);
    else this.scrollChat(dir);
  }

  /** Home/End follow the same focus; both re-anchor the follow flag so the pane
   *  stops/starts tracking new lines exactly like their chat counterparts. End
   *  on a pane that fits re-arms it (paneAtBottom), never only at exactly 100 %. */
  private scrollFocusedPaneTo(perc: number): void {
    if (this.ownerMode) {
      this.box.ownerBox.setScrollPerc(perc);
      this.ownerFollow = perc >= 100 || paneAtBottom(this.box.ownerBox);
    } else {
      this.box.chatBox.setScrollPerc(perc);
      this.chatFollow = perc >= 100 || paneAtBottom(this.box.chatBox);
    }
    this.renderStatus();
    this.repaint();
  }

  private scrollOwner(dir: number): void {
    const lead = this.activeLead();
    if (!lead) return;
    const { ownerBox } = this.box;
    const step = Math.max(1, Math.floor(ownerBox.height / 2));
    if (dir < 0) {
      ownerBox.scroll(-step);
      this.ownerFollow = false;
    } else {
      ownerBox.scroll(step);
      // A pane that FITS cannot scroll: it is already showing its newest line,
      // so PgDn there re-arms the follow flag (paneAtBottom owns that rule —
      // reading `getScrollPerc() >= 100` alone left the pane latched “scrolled
      // up” and new owner lines stopped appearing until the content overflowed).
      if (paneAtBottom(ownerBox)) this.ownerFollow = true;
    }
    this.renderStatus();
    this.repaint();
  }

  private scrollChat(dir: number): void {
    const lead = this.activeLead();
    if (!lead) return;
    const { chatBox } = this.box;
    const step = Math.max(1, Math.floor(chatBox.height / 2));
    if (dir < 0) {
      chatBox.scroll(-step);
      this.chatFollow = false;
    } else {
      chatBox.scroll(step);
      if (paneAtBottom(chatBox)) this.chatFollow = true;
    }
    this.renderStatus();
    this.repaint();
  }

  private move(delta: number): void {
    if (!this.leads.length) return;
    this.selected = Math.max(0, Math.min(this.leads.length - 1, this.selected + delta));
    // A DIFFERENT CHAT STARTS AT ITS NEWEST LINE — both panes. Carrying a
    // "scrolled up" flag across a lead switch left the new chat pinned at its
    // oldest message until the operator pressed PgDn (the [10:3x] pan report).
    this.ownerFollow = true;
    this.chatFollow = true;
    this.renderLeads();
    this.renderChat();
    this.renderStatus();
    this.repaint();
  }

  /** [Space] with an empty input line, [F1], and the boot banner's own promise.
   *  It used to be a DEAD KEY outside chat mode (`if (this.mode !== 'chat')
   *  return`), so a menu left open or a name prompt the operator changed his
   *  mind about swallowed the key: "I cannot start a new chat" while the app was
   *  perfectly alive (Escape got out, which is why it read as intermittent).
   *  From the menu it closes the menu; from the name prompt it starts the naming
   *  over with a clean buffer; from chat it does what it always did. Whatever the
   *  mode, pressing the new-client key ends in the SAME naming prompt. */
  private startNewClient(): void {
    if (this.mode === 'menu') this.closeMenu();
    this.mode = 'naming';
    this.nameBuf = '';
    this.renderInput();
    this.renderStatus();
    this.repaint();
  }

  private confirmName(): void {
    const name = this.nameBuf.trim() || `Клиент ${this.nextId}`;
    this.mode = 'chat';
    // THE ID CARRIES THE RUN: `client-1@<stamp>` is nobody from a previous run.
    // data/tui.db persists while the counter restarts at 1, so the bare
    // `client-1` made every run's first client ONE identity — and the [20:54]
    // capture read a new client a visit another person had booked. Sessions,
    // appointments, events, escalations and enrichment all key on this value,
    // so the epoch separates the whole family by construction.
    const chatId = newClientId(this.nextId++, this.runId);
    // Belt and braces: a session row can still exist under this exact id if the
    // clock repeats (or a fixture planted one) — a NEW client must never inherit
    // a stale FSM state (e.g. owner_checking), or Lina resumes it and never greets.
    this.sessions.delete(chatId);
    const lead: Lead = {
      chatId,
      name,
      createdAt: Date.now(),
      state: '—', strikes: 0, outbound: 0,
      msgs: [{ role: 'system', text: `нов клиент: ${name} — чека прва порака од клиентот`, at: Date.now() }],
      ownerMsgs: [],
      brain: '—',
    };
    this.leads.push(lead);
    this.selected = this.leads.length - 1;
    this.renderInput();
    // Inbound-first: Lina must NOT greet until the CLIENT writes. The session is
    // created lazily on the first message (see InboundHandler.processMessage).
    this.renderAll();
  }

  /** A KEYPRESS HANDLER CANNOT AWAIT, so every caller of the input path is
   *  fire-and-forget — and an async method called bare is an UNHANDLED
   *  REJECTION waiting for the one command that talks to the outside world
   *  (`/status` and `/audit` fetch the feed; a timeout there rejected out of the
   *  keypress, Node 18 exited, and the operator was left with the last painted
   *  frame in a raw tty: "frozen, cannot start a new chat", see run.ts). The
   *  failure now lands in the chat as an error line and the app stays up. */
  private sendInput(): void {
    this.sendInputInner().catch((e) => {
      const err = e instanceof Error ? e : new Error(String(e));
      console.error('[tui] sendInput failed:', err.stack ?? err.message);
      const lead = this.activeLead();
      if (lead) {
        this.appendMsg(lead.chatId, { role: 'error', text: `грешка: ${err.message}`, at: Date.now() });
      }
      this.renderAll();
    });
  }

  private async sendInputInner(): Promise<void> {
    const lead = this.activeLead();
    const text = this.inputBuf.trim();
    if (!lead || !text) return;
    this.inputBuf = '';
    // A REFLECTED FRAME IS NOT TYPING (the operator's 2026-11-13 [02:04]
    // capture; Class N brief 2026-12-22): a web terminal can echo the canvas
    // back at the pty, so a slice of the painted screen lands in the input
    // line and Enter sends it as a client message. The recovery is SILENT — no
    // warning line: drop the buffer and, once per cooldown, re-send the last
    // real client message. A genuine message always goes through the normal
    // path below (InboundHandler still refuses the echo shape on every channel).
    const echoDecision = this.echo.handleEcho(text);
    if (echoDecision.action === 'ignore') {
      this.inputBuf = '';
      this.renderAll();
      return;
    }
    if (echoDecision.action === 'resend_last' && echoDecision.text) {
      const resend = echoDecision.text;
      this.inputBuf = '';
      this.appendMsg(lead.chatId, { role: 'user', text: resend, at: Date.now() });
      if (this.clientWindow && this.clientWindow.chatId !== lead.chatId) {
        this.flushClient();
      }
      const delay = this.cfg.clientTypingDelayMs;
      if (this.clientTimer) { clearTimeout(this.clientTimer); this.clientTimer = null; }
      this.clientWindow = { chatId: lead.chatId, until: Date.now() + delay, queue: [resend] };
      this.clientTimer = setTimeout(() => this.flushClient(), delay);
      this.renderInput();
      this.renderStatus();
      this.repaint();
      return;
    }
    if (text === '/help') {
      this.appendMsg(lead.chatId, { role: 'system', text: HELP, at: Date.now() });
      this.renderAll();
      return;
    }
    if (text === '/status') {
      const { bootChecks, checkFeed } = await import('../boot_check');
      const checks = [...bootChecks(this.cfg), ...(await checkFeed(this.cfg.propertyDataUrl, this.offlineMap))];
      const lines = checks.map(c => `${c.ok ? '✅' : '❌'} ${c.name}: ${c.detail}`);
      const available = (['hybrid', 'gemini', 'groq', 'free'] as BrainMode[]).filter(m => this.brains[m]).join(' / ');
      lines.push(`—`);
      lines.push(`мозок: ${this.brainMode} (достапни: ${available})`);
      // PHASE 5 — THE LEARNED TIERS ARE VISIBLE WHERE THE OPERATOR ALREADY
      // LOOKS. A silent tier is indistinguishable from an inert one, and a
      // degraded count is the only way to see a mute classifier from the TUI.
      const routeStats = new RouteStore(this.db).stats();
      const degradedToday = new ClassifyTurnStore(this.db).stats(Date.now() - 86_400_000).degraded;
      lines.push(`рути: активни=${routeStats.active} чекаат=${routeStats.staged} послужени=${routeStats.hits} · деградирани=${degradedToday}`);
      const curateStats = new RoutingRecordStore(this.db).stats();
      lines.push(`курација: чекаат=${curateStats.pending} одложени=${curateStats.deferred} потврдени=${curateStats.verified} одбиени=${curateStats.rejected} правила=${curateStats.rules}`);
      // WHICH MODEL IS LIVE — the loop's other silent failure. A servable file
      // nobody mentions is indistinguishable from no model at all, and the
      // nightly job can replace it without the operator ever being told. One
      // line, from the file itself (so it reports what `serve` would actually
      // load, not what a database believes).
      try {
        const { readFileSync, existsSync } = await import('fs');
        if (!existsSync(this.cfg.localModelPath)) {
          lines.push(`модел: нема (${this.cfg.localMode} ${this.cfg.localMode === 'off' ? '— LINA_LOCAL=off' : '— датотеката е отсутна'})`);
        } else {
          const m = JSON.parse(readFileSync(this.cfg.localModelPath, 'utf8')) as {
            classes?: unknown[]; trainedAt?: number; trainedRows?: number;
          };
          const at = m.trainedAt ? new Date(m.trainedAt) : undefined;
          const stamp = at
            ? `${String(at.getDate()).padStart(2, '0')}.${String(at.getMonth() + 1).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
            : 'непознато';
          lines.push(`модел: ${Array.isArray(m.classes) ? m.classes.length : 0} класи · ${m.trainedRows ?? 0} редови · трениран ${stamp} · режим ${this.cfg.localMode}`);
        }
      } catch {
        lines.push(`модел: не може да се прочита ${this.cfg.localModelPath}`);
      }
      const warn = this.detFallbackCount >= 10 ? '  ⚠ ВИСОКО — провери ги LLM клучите!' : '';
      lines.push(`детерминистички одговори оваа сесија: ${this.detFallbackCount}${warn}`);
      // Bank health — the perpetuum's proof: free-rate climbing = learning.
      try {
        const { getLearnedBank } = await import('../data/responseBank');
        const bs = getLearnedBank()?.stats();
        if (bs) {
          lines.push(`банка: ${bs.totalVariants} научени варијанти / ${bs.keys} клуча · примери: ${bs.examples} · корекции: ${bs.corrections}`);
          lines.push(`free-rate: ${bs.hitRate === null ? 'сè уште нема мерења' : (bs.hitRate * 100).toFixed(1) + '%'} (без LLM)`);
          // The loop's real scoreboard: how many bank serves came from the
          // learned layer rather than the seed file. This is what "climbing"
          // should mean — free-rate alone is 100% on a seed-only bank.
          lines.push(`научено: ${bs.learnedServes} од ${bs.learnedServes + bs.seedServes} банка-одговори${bs.learnedRate === null ? '' : ' (' + (bs.learnedRate * 100).toFixed(1) + '% од банката)'}`);
          // The loop's two silent failure modes: the store stops filling, or the
          // backlog stops draining. Both are invisible in the chat itself.
          const sess = this.sessions.get(lead.chatId);
          lines.push(...loopStatusLines({
            pending: bs.dynamicPending,
            generated: sess?.slots.generatedAnswers ?? 0,
          }));
        }
      } catch { /* bank stats are non-critical */ }
      // LEARNING LAYER reminder — captures waiting for review/mining.
      if (this.capture) {
        const fc = this.capture.fileCounts();
        if (fc.total > 0) {
          lines.push(`» УЧЕЊЕ: ${fc.total} каптури во data/tui-capture.jsonl (fallthrough: ${fc.fallthrough} · prose: ${fc.prose}) — минирај во hardening/банка`);
        }
      }
      this.appendMsg(lead.chatId, { role: 'system', text: `СТАТУС:\n${lines.join('\n')}`, at: Date.now() });
      this.renderAll();
      return;
    }
    if (text === '/curate' || text.startsWith('/curate ')) {
      const output = runCurateCommand(new RoutingRecordStore(this.db), text);
      this.appendMsg(lead.chatId, { role: 'system', text: output, at: Date.now() });
      this.renderAll();
      return;
    }
    if (text === '/routes' || /^\/routes\s*\d*$/.test(text)) {
      const { recentRoutes } = await import('../handlers/router');
      const n = parseInt(text.split(/\s+/)[1] ?? '', 10);
      const rows = recentRoutes(Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 25);
      if (rows.length === 0) {
        this.appendMsg(lead.chatId, { role: 'system', text: 'РУТИРАЊЕ: нема одлуки во оваа сесија уште.', at: Date.now() });
      } else {
        // Compact table: time → intent → message. [route?] predictions and
        // [route] actuals interleave — a predict/actual mismatch on the same
        // message is the drift signal (see src/handlers/router.ts).
        const lines = rows.map(r => {
          const t = new Date(r.at).toTimeString().slice(0, 5);
          return `${t} → ${r.intent.padEnd(22)} "${r.text}"`;
        });
        this.appendMsg(lead.chatId, { role: 'system', text: `РУТИРАЊЕ (последни ${rows.length}):\n${lines.join('\n')}`, at: Date.now() });
      }
      this.renderAll();
      return;
    }
    if (text === '/audit') {
      const { auditProperties, auditSummary } = await import('../audit');
      const props = await this.propertyService.getAll();
      const results = auditProperties(props, this.offlineMap);
      const summary = auditSummary(results);
      const problems = results.filter(r => r.category !== 'GEOCODED' && r.category !== 'POI_MATCHED');
      let text = `АДИТИВ:\n${summary}`;
      if (problems.length > 0) {
        const lines = problems.map(p => `  EB ${p.eb}: ${p.category} — ${p.detail}`);
        text += `\n\nПОТРЕБНИ ПОПРАВКИ (${problems.length}):\n${lines.join('\n')}`;
      }
      // THE PIN/AREA DRIFT, the half an address audit cannot see: a row can have
      // a perfectly good address and still sit in another quarter. Same ruler as
      // the repair script (src/feed/pinAudit.ts) — never a second opinion.
      if (this.offlineMap.available) {
        const { auditRows, pinDriftSummary } = await import('../feed/pinAudit');
        const findings = auditRows(props, this.offlineMap);
        const broken = findings.filter(f => f.contradicts);
        text += `\n\n${pinDriftSummary(findings)}`;
        for (const f of broken) {
          text += `\n  EB ${f.eb}: ${f.location} — pin stands in «${f.pinQuarter?.name ?? '?'}»`
            + `, ${f.namedAt?.distance_m ?? '?'} m from the «${f.location}» row`
            + ` · ${f.side === 'naselba' ? `the LABEL is wrong — the row says «${f.naselbaAt?.name}»` : 'the PIN is wrong'}`;
        }
        if (broken.length > 0) text += `\n  поправка: npm run audit:pin-location -- --eb <n> --fix`;
      }
      this.appendMsg(lead.chatId, { role: 'system', text, at: Date.now() });
      this.renderAll();
      return;
    }
    if (text === '/reset') {
      const s = this.sessions.get(lead.chatId);
      if (s) { resetToIdle(s); this.sessions.set(s); }
      this.appendMsg(lead.chatId, { role: 'system', text: 'сесијата е ресетирана — следната порака добива нов поздрав', at: Date.now() });
      this.refreshLeadState(lead.chatId);
      this.renderAll();
      return;
    }
    // --- brain chooser: swap which LLM (or none) answers ---
    const brainMatch = text.match(/^\/brain(?:\s+(hybrid|gemini|groq|free))?$/i);
    if (brainMatch) {
      const mode = (brainMatch[1] ?? '').toLowerCase() as BrainMode;
      if (!mode) {
        const available = (['hybrid', 'gemini', 'groq', 'free'] as BrainMode[])
          .filter(m => this.brains[m]).join(' / ');
        this.appendMsg(lead.chatId, {
          role: 'system',
          text: `мозок: ${this.brainMode} · достапни: ${available}`,
          at: Date.now(),
        });
        this.renderAll();
        return;
      }
      const client = this.brains[mode];
      if (!client) {
        this.appendMsg(lead.chatId, {
          role: 'system',
          text: `мозок: ${mode} — нема конфигуриран клуч во ~/.lina/lina.env (останува: ${this.brainMode})`,
          at: Date.now(),
        });
        this.renderAll();
        return;
      }
      this.brainMode = mode;
      this.classifier.setLlm(client);
      this.responder.setLlm(client);
      // free mode: escalation brain stays the real hybrid LLM (set at boot).
      if (mode !== 'free') this.responder.setEscalationLlm(client);
      this.brainSummary = `мозок: ${mode}`;
      const label = mode === 'free'
        ? 'испит — банка без LLM (ништо не се учити)'
        : mode === 'hybrid' ? 'gemini → groq (учители на банката)' : mode;
      this.appendMsg(lead.chatId, {
        role: 'system',
        text: `мозок: ${mode} (${label}) — префрлен. Следната порака ја одговара новиот мозок.`,
        at: Date.now(),
      });
      this.renderAll();
      return;
    }
    // --- v3 owner sim commands ---
    const ownerMatch = text.match(/^\/owner\s+(\d+)\s+(ok|sold|rented|counter|price)(?:\s+(.+))?$/i);
    if (ownerMatch) {
      const eb = parseInt(ownerMatch[1], 10);
      const action = ownerMatch[2].toLowerCase() as 'ok' | 'available' | 'sold' | 'rented' | 'counter' | 'price';
      const ownerTime = ownerMatch[3] ?? undefined;
      // A ROUTE ASKS SEVERAL OWNERS AT ONCE: any flat with an open check may be
      // answered by name (the first-pending rule refused `/owner 88 ok` while EB
      // 82 was still pending — one owner's silence made the others unanswerable).
      // THE BUS COUNTS AS PENDING (see InboundHandler.pendingOwnerEbs): a check
      // another process asked, or one left over a restart, is still this chat's
      // wait — refusing it with «нема чекање» left the owner's answer nowhere.
      const open = this.pipeline.pendingOwnerEbs(lead.chatId);
      // A STOP OF THE LIVE ROUTE IS ALSO A VALID SUBJECT: the owner's correction
      // can arrive AFTER his first verdict consumed the check (the [20:27]
      // contract — the channel stays live while the term is unsettled), and the
      // funnel re-opens the check for it. Only a flat this chat is not talking
      // about is refused.
      const onRoute = this.sessions.get(lead.chatId)?.slots.visitPlan?.stops.some(s => s.eb === eb) ?? false;
      if (!open.includes(eb) && !onRoute) {
        this.appendMsg(lead.chatId, {
          role: 'system',
          text: `[owner] EB ${eb} — нема чекање за овој клиент (или погрешен EB)`,
          at: Date.now(),
        });
        this.renderAll();
        return;
      }
      this.appendMsg(lead.chatId, {
        role: 'system',
        text: `[owner] EB ${eb} → ${action}${ownerTime ? ` (${ownerTime})` : ''} — одговор примен`,
        at: Date.now(),
      });
      // Mirror the answer into the owner panel so both sides stay visible.
      this.appendOwnerMsg(lead.chatId, {
        role: 'user',
        text: `/owner ${eb} ${action}${ownerTime ? ` ${ownerTime}` : ''}`,
        at: Date.now(),
      });
      // NO RELAY CLAIM HERE (the [10:33] capture): the answer is only PARSED at
      // this point — it is applied when the typing window closes, and a bare
      // counter, an owner re-ask or a weekend refusal sends the client NOTHING.
      // The pane prints «пренесено на клиентот: <text>» only when a relay really
      // went out (onOwnerRelay), so it can never describe a transfer that did
      // not happen.
      this.appendOwnerMsg(lead.chatId, {
        role: 'system',
        text: `одговор примен: ${action}${ownerTime ? ` (${ownerTime})` : ''} — се применува по крајот на пораката`,
        at: Date.now(),
      });
      // The owner "types" within a window (default 30s — they may send a
      // FOLLOW-UP message after the first one; Lina waits for the final word
      // before relaying). [Enter] bypasses the timer for fast testing.
      const ownerDelay = this.cfg.ownerTypingDelayMs;
      if (this.ownerTimer) { clearTimeout(this.ownerTimer); this.ownerTimer = null; } // follow-up resets the window
      this.ownerTyping = { chatId: lead.chatId, until: Date.now() + ownerDelay, eb, action, ownerTime };
      this.renderStatus();
      this.repaint();
      this.ownerTimer = setTimeout(() => this.ownerAnswer(), ownerDelay);
      return;
    }
    if (text === '/agents') {
      const rows = this.pipeline.agents.listActive().map(a => {
        const sale = this.pipeline.agents.visitsThisMonth(a.id, 'buy');
        const rent = this.pipeline.agents.visitsThisMonth(a.id, 'rent');
        return `${a.name} (${a.phone}) — продажба: ${sale} · изнајмување: ${rent} · вкупно: ${sale + rent}`;
      }).join('\n');
      this.appendMsg(lead.chatId, { role: 'system', text: `КВОТИ (овој месец):\n${rows || '(нема агенти)'}`, at: Date.now() });
      this.renderAll();
      return;
    }
    if (text === '/customers') {
      const rows = this.pipeline.customers.listQueued().map(c =>
        `${c.name || '(без име)'} · ${c.phone || '(без тел)'} · ${c.service || '?'} · ${c.location || '?'} · EB ${c.refusedEb ?? '-'} · ${c.reason}`
      ).join('\n');
      this.appendMsg(lead.chatId, { role: 'system', text: `РЕДИЦА КЛИЕНТИ:\n${rows || '(празно)'}`, at: Date.now() });
      this.renderAll();
      return;
    }
    // /state — THE NOTEBOOK, on the operator's screen.
    //
    // The pty check proves what a CLIENT sees; the session slots are what the
    // PIPELINE decided, and until now the real-terminal harness had no way to
    // read them (it asserted copy only, so a correct sentence with a wrong
    // counter was invisible). This command renders the ACTIVE session's state
    // and every slot as short `[state] key: value` rows — one row per slot, so
    // terminal wrapping can never split a value, and the harness can assert
    // "feeRejections: 3" or "anywhere: true" on the real screen.
    const stateCmd = text.match(/^\/(?:state|slots)(?:\s+(.*))?$/);
    if (stateCmd) {
      // ARGUMENTS:
      //   /state                 the compact operator rows for the ACTIVE chat
      //   /state full            EVERY defined slot on the pane (no JSON file)
      //   /state client-2        the notebook of ANOTHER client (stops the
      //                          "I ran /state on the wrong chat" misread)
      // The dump written below always describes the SAME session the rows do.
      const stateArgs = (stateCmd[1] ?? '').trim();
      const full = /(?:^|\s)full(?:\s|$)/.test(stateArgs);
      const targetChatId = this.resolveChatArg(
        stateArgs.replace(/(?:^|\s)full(?:\s|$)/, ' ').trim()) || lead.chatId;
      const s = this.sessions.get(targetChatId);
      // THE ROWS ARE AN OPERATOR PROJECTION, not the notebook: six short rows
      // covering the funnel position, both money ladders, the search intent,
      // the property anchor, the appointment and the blockers that explain a
      // stuck/widening/closed chat. The audit (which field earns a row and
      // which stays in the dump) lives with the formatter in src/tui/state.ts.
      // Rows stay under the narrowest supported pane (48 columns at 68) so
      // blessed never wraps a value apart, and the whole set is out of a
      // 10-row chat pane's way — the newest reply keeps its tail.
      // THE FULL NOTEBOOK ON DISK: a reader that needs EVERY slot — arrays and
      // objects included — reads data/session-state.json. Atomic (tmp + rename)
      // so a reader never sees half a file, and rewritten on every /state so it
      // always describes the last read. The dump is part of the command's
      // contract: a failed write is SAID on the pane, never swallowed.
      let dumpStatus = 'off';
      if (s) {
        try {
          const dir = path.join(process.cwd(), 'data');
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, 'session-state.json');
          const tmp = `${file}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(sessionStateDump(targetChatId, s), null, 1));
          fs.renameSync(tmp, file);
          dumpStatus = 'data/session-state.json';
        } catch (e) {
          dumpStatus = `error (${(e as Error).message})`;
        }
      }
      const rows = full ? sessionStateFullRows(s, dumpStatus) : sessionStateRows(s, dumpStatus);
      this.appendMsg(lead.chatId, { role: 'system', text: rows.join('\n'), at: Date.now() });
      this.renderAll();
      return;
    }
    if (text === '/visits') {
      // THE SAME RULE AS THE PANE (the owner's 2026-11-20): a confirmed visit
      // whose hour has passed is marked «мината» and is not counted as
      // remaining. `visit_at` is the confirmed instant; a row without it is
      // still a negotiation and keeps counting.
      const now = Date.now();
      const all = this.pipeline.appointments.listAll().filter(a => a.status === 'finalized');
      const isPast = (a: { visitAt: number | null }): boolean => a.visitAt != null && a.visitAt < now;
      const remaining = all.filter(a => !isPast(a)).length;
      const rows = all
        .map(a => `#${a.id} EB ${a.propertyId} · ${a.time ?? '?'} · ${a.clientName} (${a.clientPhone})${isPast(a) ? ' · мината' : ''}`).join('\n');
      this.appendMsg(lead.chatId, { role: 'system', text: `ЗАКАЖАНИ ПОСЕТИ (останати ${remaining}):\n${rows || '(нема)'}`, at: now });
      this.renderAll();
      return;
    }
    const visitCmd = text.match(/^\/visit\s+(\d+)\s+(confirm|location)$/);
    if (visitCmd && this.visits) {
      const id = Number(visitCmd[1]);
      const turn = visitCmd[2] as 'confirm' | 'location';
      const fired = await this.visits.forceTurn(id, turn);
      this.appendMsg(lead.chatId, {
        role: 'system',
        text: fired ? `[протокол] термин "${turn}" за посета #${id} е испратен (сопственик + клиент + лог).`
          : `[протокол] посета #${id}: термин "${turn}" не може да се испали (веќе испратен, нема термин или нема посета).`,
        at: Date.now(),
      });
      this.renderAll();
      return;
    }
    // --- end v3 commands ---
    this.echo.noteClientMessage(text);
    this.appendMsg(lead.chatId, { role: 'user', text, at: Date.now() });
    // Client 30s typing window: Lina waits for the client to finish before
    // replying. Follow-up messages RESET the timer; when it fires (or [Enter]
    // is pressed with an empty buffer) ALL queued messages flush in order.
    // Slash commands above never queue — they run immediately.
    if (this.clientWindow && this.clientWindow.chatId !== lead.chatId) {
      this.flushClient(); // deliver the other chat's pending messages first
    }
    const delay = this.cfg.clientTypingDelayMs;
    if (this.clientTimer) { clearTimeout(this.clientTimer); this.clientTimer = null; }
    this.clientWindow = this.clientWindow && this.clientWindow.chatId === lead.chatId
      ? { chatId: lead.chatId, until: Date.now() + delay, queue: [...this.clientWindow.queue, text] }
      : { chatId: lead.chatId, until: Date.now() + delay, queue: [text] };
    this.clientTimer = setTimeout(() => this.flushClient(), delay);
    this.renderInput();
    this.renderStatus();
    this.repaint();
  }

  /** The client's queued messages land — processed as ONE turn through the pipeline. */
  private flushClient(): void {
    const cw = this.clientWindow;
    if (!cw) return;
    if (this.clientTimer) { clearTimeout(this.clientTimer); this.clientTimer = null; }
    this.clientWindow = null;
    const lead = this.leads.find(l => l.chatId === cw.chatId);
    // Join the whole burst into ONE message: a client who types 3 rapid
    // messages is saying one thing ("ZDRAVO / MI TREBA STAN POD KIRIJA / DO
    // 250 EVRA"), so Lina must answer ONCE with the full context — not 3
    // half-context replies that fight each other (e.g. the first asks
    // buy/rent, the third misreads the budget as an Евидентен број).
    const combined = cw.queue.join('\n');
    this.runChain(cw.chatId, () =>
      this.pipeline.handle('viber', cw.chatId, combined, { kind: 'text', senderName: lead?.name ?? 'Клиент' })
    );
    this.renderStatus();
    this.repaint();
  }

  // Per-chat serialized chain: preserves order inside one chat, parallel across chats.
  private runChain(chatId: string, fn: () => Promise<void>): void {
    this.busy.add(chatId);
    const prev = this.chains.get(chatId) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        const s0 = this.sessions.get(chatId)?.state;
        try {
          await fn();
        } catch (e) {
          this.appendMsg(chatId, { role: 'error', text: `грешка: ${(e as Error).message}`, at: Date.now() });
        }
        const s1 = this.sessions.get(chatId)?.state;
        if (s0 && s1 && s0 !== s1) {
          this.appendMsg(chatId, { role: 'system', text: `state: ${s0} → ${s1}`, at: Date.now() });
        }
      })
      .finally(() => {
        this.busy.delete(chatId);
        this.refreshLeadState(chatId);
        this.renderAll();
      });
    this.chains.set(chatId, next);
  }

  /**
   * The user answers as the OWNER in plain text ("да, може", "само во петок
   * во 11", "продаден е"). The reply is parsed deterministically into a
   * verdict and resolves the pending check — Lina relays it to the client and
   * the ping-pong loops until the visit date+time are arranged.
   *
   * When a Turn-0 ADDRESS confirmation is pending instead, the reply routes to
   * confirmAddress() — previously it died with 'нема активна проверка' and the
   * owner's corrected address was lost.
   */
  private ownerInput(): void {
    const lead = this.activeLead();
    const text = this.inputBuf.trim();
    if (!lead || !text) return;
    this.inputBuf = '';
    // EVERY flat this chat is waiting on — the agent's promise map PLUS the
    // requests still pending on the events bus. The map alone is what printed
    // «нема активна проверка за овој клиент» over a live check (the [21:45]
    // capture: three answers in a row refused while both stops were `asked`).
    const open = this.pipeline.pendingOwnerEbs(lead.chatId);
    const pending = open.length > 0 ? open[0]! : null;
    // ── Turn-0 address confirmation pending? Route to the scheduler. ──
    // CHECKED BEFORE ANY OPEN OWNER CHECK: once the route is BOOKED the only
    // question to each owner is «is the address right?». Stale availability
    // checks left in the bus used to win this branch, so the owner's «ok» was
    // parsed as a term verdict and the client heard a fabricated new proposal
    // instead of the booking being confirmed (the 2026-12-31 23:48 capture).
    const addrAppt = this.visits?.pendingAddressConfirm(lead.chatId) ?? null;
    if (addrAppt != null) {
      this.appendOwnerMsg(lead.chatId, { role: 'user', text, at: Date.now() });
      const reply = detectOwnerAddressReply(text);
      if (!reply) {
        this.appendOwnerMsg(lead.chatId, {
          role: 'assistant',
          text: 'Ве молам потврдете: дали адресата е точна? (да / не + точната адреса)',
          at: Date.now(),
        });
        this.renderAll();
        return;
      }
      this.applyAddressConfirm(lead.chatId, addrAppt, reply)
        .then(() => this.renderAll())
        .catch((e) => {
          this.appendOwnerMsg(lead.chatId, {
            role: 'error', text: `грешка: ${(e as Error).message}`, at: Date.now(),
          });
          this.renderAll();
        });
      return;
    }
    if (pending == null) {
      // THE OWNER'S CHANNEL STAYS LIVE WHILE THE TERM IS UNSETTLED: a correction
      // that arrives after the first relay (the [20:27]–[20:28] capture:
      // «NE MOZAM UTRE» applied, the next sentence died with «нема активна
      // проверка») must reach the funnel, which re-relays it to the client.
      const liveSession = this.sessions.get(lead.chatId);
      const liveEb = liveSession?.slots.propertyId ?? liveSession?.slots.interestedPropertyId;
      // THE OWNER WHO IS SPEAKING IS THE PENDING CHECK (the [06:34] capture): a
      // route asks its owners in parallel, so the chat's live eb is one of them.
      // Filing every later owner's sentence against it dropped their answers
      // (the stop was already answered) and the ping-pong died with the first
      // owner. The pending check names the flat; live eb is the fallback.
      const ownerEb = pending ?? liveEb;
      if (liveSession && ownerEb !== undefined
        && (liveSession.state === 'owner_checking' || liveSession.state === 'time_confirm')) {
        const late = detectOwnerVerdict(text, liveSession.slots.visitTime ?? '', { classAnswers: true });
        // A QUESTION IS NOT A LATE VERDICT (the [10:02] capture): the owner
        // asked «DALI PRASUVATE ZA DENES ?» and heard «нема активна проверка
        // за овој клиент». He is answered — and the client hears nothing.
        if (!late) {
          const answer = this.pipeline.ownerQuestionReply(lead.chatId, text, ownerEb);
          if (answer) {
            this.appendOwnerMsg(lead.chatId, { role: 'user', text, at: Date.now() });
            this.appendOwnerMsg(lead.chatId, { role: 'assistant', text: answer, at: Date.now() });
            this.renderAll();
            return;
          }
        }
        if (late && this.pipeline.ownerFollowup(lead.chatId, ownerEb, late)) {
          this.appendOwnerMsg(lead.chatId, { role: 'user', text, at: Date.now() });
          // The applied text itself reaches the pane through onOwnerRelay; this
          // row only records that the verdict was taken (a counter that re-asks
          // the owner relays nothing, and must not claim otherwise).
          this.appendOwnerMsg(lead.chatId, {
            role: 'system',
            text: `одговор примен: ${late.status}${late.ownerTime ? ` (${late.ownerTime})` : ''} — применет`,
            at: Date.now(),
          });
          this.renderAll();
          return;
        }
      }
      // NO CHECK IS OPEN, SO THIS LINE IS THE CLIENT'S (the seventh "the owner
      // chat freezes after the first contact" report). The pane stayed in owner
      // mode after the answer was applied, so the operator's next message — the
      // CLIENT's — was handed to this method, found no pending check, printed
      // «нема активна проверка» into the owner pane and was DROPPED: the chat
      // never answered again and the app looked dead. A keystroke is never
      // thrown away: with nothing to answer as the owner, the line is the
      // client's and goes down the normal lane, exactly as if [F3] had been
      // pressed first.
      this.ownerMode = false;
      this.appendOwnerMsg(lead.chatId, {
        role: 'system',
        text: 'нема активна проверка — линијата се праќа како КЛИЕНТ',
        at: Date.now(),
      });
      this.inputBuf = text;
      this.renderInput();
      this.renderStatus();
      this.sendInput();
      return;
    }
    // WHICH FLAT IS HE ANSWERING? One open check needs no number, and neither
    // does a route: the operator answers the owner message that was just sent,
    // so the check ASKED MOST RECENTLY is the subject (see ownerLastAskedEb).
    // The pane used to print «Отворени проверки: 51, 91 — напишете го бројот пред
    // одговорот» and drop the answer — a human prompt that reads like a
    // database form, asked for the sixth time, is why the client waited. A
    // number in his sentence still wins (it is ROUTING, not content: «66 ok» ≡
    // «ok»), so any older check can be answered explicitly.
    const named = open.length === 1 ? open[0]! : namedOpenEb(text, open);
    const target = named ?? this.pipeline.ownerLastAskedEb(lead.chatId) ?? open[open.length - 1]!;
    const body = open.length === 1 && named != null ? text : ownerSentence(text);
    this.appendOwnerMsg(lead.chatId, { role: 'user', text, at: Date.now() });
    // THE TERM BELONGS TO THE STOP, NOT TO THE CHAT (see ownerAskTerm): on a
    // route `visitTime` is the CLIENT's requested start, so parsing his «ок»
    // against it agreed to another flat's hour. The stop's own hour first.
    const proposed = this.pipeline.ownerAskTerm(lead.chatId, target)
      || (this.sessions.get(lead.chatId)?.slots.visitTime ?? '');
    // A NUMERIC ANSWER TO LINA'S CLEAN-PRICE QUESTION BELONGS TO THAT FLAT:
    // the pending-question resolver runs before the generic verdict parser.
    const verdict = this.pipeline.ownerPendingPriceVerdict(lead.chatId, target, body)
      ?? detectOwnerVerdict(body, proposed, { classAnswers: true });
    if (!verdict) {
      // THE OWNER IS A HUMAN TOO (the [09:57] capture): «TOA E DENES TAKA ?»
      // is the owner checking the request, not a counter-proposal — a stranger
      // being asked for a viewing by an agent he has never met asks exactly
      // this. Answer HIS question first; only a message that is not a question
      // falls back to repeating the ask.
      const answer = this.pipeline.ownerQuestionReply(lead.chatId, body, target);
      this.appendOwnerMsg(lead.chatId, {
        role: 'assistant',
        text: answer ?? buildOwnerAskAgain(target),
        at: Date.now(),
      });
      this.renderAll();
      return;
    }
    // THE OWNER TYPES IN A WINDOW, exactly like the client: applying the first
    // message instantly relayed half a thought to the client and left the next
    // sentence dead (the [20:27] capture). A follow-up inside the window MERGES
    // its facts with the pending verdict (a price line + a term line are two
    // independent facts — the [20:08]–[20:09] capture lost the price drop when
    // the second line simply replaced the first verdict); Lina relays the
    // merged word once. [Enter] with an empty buffer flushes it immediately.
    const ownerDelay = this.cfg.ownerTypingDelayMs;
    if (this.ownerTimer) { clearTimeout(this.ownerTimer); this.ownerTimer = null; }
    const priorTyping = this.ownerTyping && this.ownerTyping.chatId === lead.chatId
      && this.ownerTyping.eb === target && this.ownerTyping.verdict
      ? this.ownerTyping.verdict : undefined;
    const effectiveVerdict = priorTyping ? mergeOwnerWindowVerdict(priorTyping, verdict) : verdict;
    this.ownerTyping = {
      chatId: lead.chatId, until: Date.now() + ownerDelay,
      eb: target,
      // a parsed verdict speaks ok|counter|gone; the shortcut vocabulary says
      // sold/rented — 'gone' maps to the sold path (same owners-table write).
      action: effectiveVerdict.status === 'gone' ? 'sold' : effectiveVerdict.status,
      ownerTime: effectiveVerdict.ownerTime, verdict: effectiveVerdict,
    };
    // PARSED, NOT RELAYED YET: the verdict is applied when this window closes,
    // and what the client actually hears arrives as its own «пренесено на
    // клиентот: …» row from onOwnerRelay (nothing at all for an owner re-ask).
    this.appendOwnerMsg(lead.chatId, {
      role: 'system',
      // THE FLAT IS NAMED because the target is now the newest ask when the
      // operator did not type a number: a wrong target must be visible in the
      // pane, not silent.
      text: `одговор примен: ЕБ ${target} · ${effectiveVerdict.status}${effectiveVerdict.ownerTime ? ` (${effectiveVerdict.ownerTime})` : ''} — се применува по крајот на пораката`,
      at: Date.now(),
    });
    this.renderStatus();
    this.repaint();
    this.ownerTimer = setTimeout(() => this.ownerAnswer(), ownerDelay);
  }

  /** Apply the owner's Turn-0 address reply: confirm → Turn 1 goes out;
   *  correct → the address is stored on the appointment (corrected_address),
   *  logged for the operator, and Turn 1 uses the REAL address. */
  private async applyAddressConfirm(
    chatId: string, appointmentId: number, reply: { status: 'confirm' | 'correct'; address?: string },
  ): Promise<void> {
    const applied = await this.visits!.confirmAddress(appointmentId, reply.status === 'correct' ? reply.address : undefined);
    this.appendOwnerMsg(chatId, {
      role: 'system',
      text: applied
        ? reply.status === 'correct'
          ? `адресата коригирана: „${reply.address}“ — клиентот веќе ја има договорената посета; Turn 2/3 се одблокирани`
          : 'адресата потврдена — клиентот веќе ја има договорената посета; Turn 2/3 се одблокирани'
        : 'одговорот не е примен (нема активна адресна потврда)',
      at: Date.now(),
    });
  }

  private appendOwnerMsg(chatId: string, msg: Msg): void {
    const lead = this.leads.find(l => l.chatId === chatId);
    if (!lead) {
      // NEVER SWALLOW AN OWNER LINE (the [05:23] pane): a message for a chat the
      // pane does not know is dropped here — and a dropped OWNER ASK is a client
      // told «Ќе Ве известам» with an empty window, with nothing in any log to
      // explain it. Say so; the pane is the operator's only window into the
      // ping-pong.
      console.error(`[owner] no lead for chat ${chatId} — owner pane line dropped: ${msg.text.slice(0, 80)}`);
      return;
    }
    lead.ownerMsgs.push(msg);
    this.renderOwner();
  }

  /** The owner's typed answer lands — resolve the pending check so Lina relays it. */
  private ownerAnswer(): void {
    const ot = this.ownerTyping;
    if (!ot) return;
    if (this.ownerTimer) { clearTimeout(this.ownerTimer); this.ownerTimer = null; }
    this.ownerTyping = null;
    const agent = this.pipeline.ownerAgent as unknown as {
      simulate?: (chatId: string, eb: number, action: 'ok' | 'available' | 'sold' | 'rented' | 'counter' | 'price', ownerTime?: string) => boolean;
    };
    // A PARSED verdict (the plain-text owner channel) applies as-is; the /owner
    // shortcuts still write the owners table through simulate. BOTH then fall
    // back to the bus: a check this process does not hold (a restart, or one
    // another process asked) is still this chat's wait, and the funnel applies
    // it instead of the pane refusing the operator's answer.
    const applied = ot.verdict
      ? this.pipeline.ownerVerdict(ot.chatId, ot.eb, ot.verdict) !== 'none'
      : (agent.simulate?.(ot.chatId, ot.eb, ot.action, ot.ownerTime) ?? false)
        || this.pipeline.ownerAdopt(ot.chatId, ot.eb, ot.action, ot.ownerTime);
    // The answer is APPLIED here, not necessarily relayed: a clock-less counter
    // re-asks the owner and sends the client nothing. The actual client text
    // arrives through onOwnerRelay, so the pane can never claim a relay that
    // did not happen (or a different term than the one that went out).
    this.appendOwnerMsg(ot.chatId, {
      role: 'system',
      text: applied === false
        ? 'одговорот не е примен (нема чекање или погрешен ЕБ)'
        : `примен: ${ot.action}${ot.ownerTime ? ` (${ot.ownerTime})` : ''}`,
      at: Date.now(),
    });
    // THE KEYBOARD GOES BACK TO THE CLIENT WHEN THE LAST CHECK CLOSES (the
    // seventh "owner chat freezes" report). Owner mode is a SIMULATION switch:
    // the operator is the client by trade and steps into the owner's chair only
    // to answer an ask. Leaving it on after the answer meant the next client
    // line was parsed as an owner verdict — filed against a check that no longer
    // existed, relayed to nobody — while the pane looked perfectly alive. A
    // check that is still open (a route's other stops, a counter without a term)
    // keeps the switch, because the owner does have more to say.
    // THE DECISION WAITS FOR THE APPLY TO SETTLE: the handler's answer is
    // asynchronous — the apply can re-ask the owner and re-arm the check a
    // moment later, a relay closes it a moment later. The
    // immediate pending list was 0 in both cases, so the pane printed «нема
    // повеќе отворени проверки — пишувате пак како КЛИЕНТ» while the owner
    // pane held a fresh ask. Now: an open check
    // keeps the mode, applied-with-no-check waits for onOwnerAsk (re-ask →
    // keep) / onOwnerRelay (settle) or the fallback timer.
    if (applied === false) {
      // the answer did NOT land: stay on the owner's channel
      this.clearOwnerModeSettle();
    } else if (this.ownerMode) {
      if (this.pipeline.pendingOwnerEbs(ot.chatId).length > 0) {
        this.clearOwnerModeSettle();
      } else {
        this.deferOwnerModeSettle(ot.chatId);
      }
    }
    this.renderStatus();
    this.repaint();
  }

  /** Wait for the handler's async apply before handing the keyboard back. */
  private deferOwnerModeSettle(chatId: string): void {
    this.clearOwnerModeSettle();
    const timer = setTimeout(() => {
      this.ownerModeSettle = null;
      this.settleOwnerMode(chatId);
    }, 1500);
    timer.unref?.();
    this.ownerModeSettle = { chatId, timer };
  }

  private clearOwnerModeSettle(): void {
    if (!this.ownerModeSettle) return;
    clearTimeout(this.ownerModeSettle.timer);
    this.ownerModeSettle = null;
  }

  private settleOwnerMode(chatId: string): void {
    this.clearOwnerModeSettle();
    if (!this.ownerMode) return;
    if (!ownerModeAfterVerdict(this.ownerMode, true, this.pipeline.pendingOwnerEbs(chatId).length)) {
      this.ownerMode = false;
      this.appendMsg(chatId, {
        role: 'system',
        text: 'нема повеќе отворени проверки — пишувате пак како КЛИЕНТ ([F3] за сопственик)',
        at: Date.now(),
      });
      this.renderInput();
      this.renderStatus();
      this.repaint();
    }
  }

  private appendMsg(chatId: string, msg: Msg): void {
    const lead = this.leads.find(l => l.chatId === chatId);
    if (!lead) return;
    lead.msgs.push(msg);
    if (msg.role === 'assistant' && msg.source) {
      lead.brain = msg.source;
      // Loud degradation counter — /status surfaces this. A high number means
      // the LLM path is dead (missing keys, quota, network) and the
      // deterministic brain is carrying everything silently.
      if (msg.source === 'deterministic') this.detFallbackCount++;
    }
    this.renderChat();
  }

  /** Color-coded tag for the brain that produced a ЛИНА reply. */
  private srcTag(src?: string): string {
    if (!src) return '';
    if (src.startsWith('gemini')) return ` {green-fg}[${src}]{/green-fg}`;
    if (src === 'groq') return ` {cyan-fg}[${src}]{/cyan-fg}`;
    if (src === 'deterministic') return ` {yellow-fg}[без LLM]{/yellow-fg}`;
    if (src === 'fallback') return ` {red-fg}[fallback]{/red-fg}`;
    return ` {gray-fg}[${src}]{/gray-fg}`;
  }

  private refreshLeadState(chatId: string): void {
    const lead = this.leads.find(l => l.chatId === chatId);
    if (!lead) return;
    const s: ChatSession | null = this.sessions.get(chatId);
    if (s) {
      lead.state = s.state;
      lead.strikes = s.strikes;
      lead.outbound = s.outboundCount;
    }
  }

  // ---------------- F2 menu ----------------

  private openMenu(): void {
    if (this.mode !== 'chat') return;
    this.mode = 'menu';
    this.menuIndex = 0;
    this.renderMenu();
  }

  private closeMenu(): void {
    this.mode = 'chat';
    if (this.menuBox) {
      this.box.screen.remove(this.menuBox);
      this.menuBox.destroy();
      this.menuBox = null;
    }
    this.renderInput();
    this.renderStatus();
    this.repaint();
  }

  private renderMenu(): void {
    const { screen } = this.box;
    if (!this.menuBox) {
      this.menuBox = blessed.box({
        parent: screen,
        tags: true,
        border: { type: 'line', fg: 'yellow' },
        style: { fg: 'white', border: { fg: 'yellow' } },
        label: ' БРЗ ПОЧЕТОК — само го пополнува полето, Вие испраќате ',
        width: '70%',
        height: QUICK_INTROS.length + 4,
        top: 'center',
        left: 'center',
      } as any);
      // Same glyph guard as the layout boxes: the menu is created here, not in
      // buildLayout, but it must not print a rune the terminal draws wider than
      // blessed measures it either (see narrowGlyphs in layout.ts).
      guardGlyphs(this.menuBox);
    }
    const lines = QUICK_INTROS.map((q, i) =>
      i === this.menuIndex ? `{inverse}${esc(q.label)}{/inverse}` : esc(q.label)
    );
    this.menuBox.setContent(lines.join('\n'));
    this.repaint();
  }

  // ---------------- rendering ----------------

  private renderTop(): void {
    const lead = this.activeLead();
    const now = new Date();
    // HH:MM, NOT HH:MM:SS. The seconds used to change the top line once per
    // second, which forced a cell-diff write every second of every wait — the
    // exact tiny-fragment class that garbles the frame behind a broker (the
    // [00:32] capture). With the minute-granular clock + the change gate the
    // top bar is silent unless something real happened.
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const banner = this.banner ? ` · ${this.banner}` : '';
    this.box.topBar.setContent(
      ` METROPOLIS · ЛИНА · TUI   ${time}   клиенти: ${this.leads.length}   активен: ${lead ? lead.name : '—'}   испратено: ${this.channel.sends}   ${this.brainSummary}${banner}`
    );
  }

  /** Resolve an operator-typed chat argument to a live chat id. Chat ids carry
   *  this run's stamp (`client-1@k3f9x`), so the operator's habit — `/state
   *  client-1` — and the pty harness keep working: an exact id wins, then the
   *  display half, then a UNIQUE prefix. An ambiguous argument resolves to
   *  nothing (the caller falls back to the active chat) rather than picking one
   *  of two clients at random. */
  private resolveChatArg(arg: string): string {
    if (!arg) return '';
    if (this.leads.some(l => l.chatId === arg)) return arg;
    const byDisplay = this.leads.filter(l => displayChatId(l.chatId) === arg);
    if (byDisplay.length === 1) return byDisplay[0].chatId;
    const byPrefix = this.leads.filter(l => l.chatId.startsWith(arg));
    return byPrefix.length === 1 ? byPrefix[0].chatId : '';
  }

  private renderLeads(): void {
    const { leadsBox } = this.box;
    if (!this.leads.length) {
      leadsBox.setContent('\n{gray-fg}(нема клиенти — притиснете Space за нов клиент){/gray-fg}');
      return;
    }
    // PRE-WRAP TO THE PANE, and scroll by the SAME measurement (the [09:52]
    // split-pane regression): blessed re-wraps for itself, mid-word included, so
    // a view scrolled by an estimate drifts — the selected lead's row was cut
    // and its strike counter with it (the real-terminal check read the wrong
    // client). The lines below are wrapped to the pane's exact text width, so
    // the height computed here is the number of physical rows blessed draws.
    const textCols = Math.max(8, (Number(leadsBox.width) || 0) - (Number(leadsBox.iwidth) || 2) - (leadsBox.scrollbar ? 1 : 0));
    const wrapTo = (s: string): string[] => wrapMarked(s, textCols).split('\n');
    const heightOf = (s: string): number => wrapTo(s)
      .reduce((n, line) => n + Math.max(1, Math.ceil(visibleWidth(line) / textCols)), 0);
    const leadLines = this.leads.map((l, i) => {
      const sel = i === this.selected;
      const busyMark = this.busy.has(l.chatId) ? ' …' : '';
      const strikes = l.strikes > 0 ? ` ✗${l.strikes}` : '';
      // THE LEAD ROW LOOKS THE SAME AS IT ALWAYS DID: the run stamp is STORAGE
      // identity, not something the operator types (`/state client-1` resolves
      // it — App.resolveChatArg), so the width of this narrow pane row and the
      // `/state client-1` habit both survive the change.
      return `${sel ? '▸' : ' '} ${l.name}${busyMark}\n   ${displayChatId(l.chatId)} · ${l.state}${strikes} · ${l.outbound}/100 · мозок: ${l.brain}`;
    });
    // THE LIST IS WINDOWED HERE, NEVER SCROLLED BY BLESSED (the [09:52]
    // split-pane regression, second half): `scrollTo` clamps against the height
    // blessed measured BEFORE the new content was rendered, so a half-height
    // pane ended up parked mid-list — the selected client and its strike counter
    // were off-screen while the pane looked fine. The window is computed from
    // the same wrapped lines the pane draws, so what is computed is what is seen.
    const interior = Math.max(1, (Number(leadsBox.height) || 0) - (Number(leadsBox.iheight) || 2));
    const blocks = leadLines.map((raw, i) => {
      const wrapped = wrapTo(raw).map(esc);
      return { rows: wrapped.length, tag: i === this.selected ? ['{inverse}', '{/inverse}'] : ['', ''] };
    });
    const selectedFirst = blocks.slice(0, this.selected).reduce((n, b) => n + b.rows, 0);
    const selectedRows = blocks[this.selected]?.rows ?? 0;
    // The selected block's LAST row sits on the viewport's last row, never past
    // it: the client the operator is working on stays readable.
    let top = Math.max(0, selectedFirst + selectedRows - interior);
    const flat: string[] = [];
    leadLines.forEach((raw, i) => {
      const b = blocks[i]!;
      const wrapped = wrapTo(raw).map(esc);
      const [open, close] = b.tag;
      wrapped.forEach((line, k) => {
        flat.push(k === 0 ? `${open}${line}` : line);
        if (k === wrapped.length - 1 && close) flat[flat.length - 1] = `${flat[flat.length - 1]}${close}`;
      });
    });
    top = Math.min(top, Math.max(0, flat.length - interior));
    leadsBox.setContent(flat.slice(top, top + interior).join('\n'));
  }

  /** Text columns available inside the chat/owner pane at the CURRENT
   *  terminal width — recomputed per render, so a resize re-wraps instead of
   *  leaving links split at the old width. */
  private paneWidth(): number {
    const screen: any = this.box.screen;
    const cols = Number(screen?.width) || Number((process.stdout as any)?.columns) || 80;
    return paneTextWidth(cols, CHAT_PANE_FRACTION);
  }

  /** The lower half of the left column: what the CALENDAR holds right now.
   *
   *  WHY THE PANE EXISTS (the [09:52] capture): the taken-hour answer is built
   *  from `appointments` — `17:00 часот е веќе зафатен` is read out of that
   *  table — and a visit left there by an earlier test chat made the answer
   *  look invented, because nothing on screen showed the calendar. Now the
   *  operator sees the row that takes the hour, and [F8] removes it.
   *
   *  Confirmed visits come first in the order they will happen; still-being-
   *  negotiated rows follow (their hour is not fixed yet, so they carry no
   *  date). `visit_at` — the confirmed epoch — is what sorts, never the raw
   *  `time` text the client typed. */
  private renderBookings(): void {
    const { bookingsBox } = this.box;
    const rows = this.appointments.listAll();
    const textCols = Math.max(8, (Number(bookingsBox.width) || 0) - (Number(bookingsBox.iwidth) || 2) - 1);
    const interior = Math.max(1, (Number(bookingsBox.height) || 0) - (Number(bookingsBox.iheight) || 2));
    const wrapTo = (s: string): string[] => wrapMarked(s, textCols).split('\n');
    if (rows.length === 0) {
      // Short enough to fit the narrowest column this TUI runs at: a hint that
      // wraps mid-word is a hint the operator reads wrong.
      bookingsBox.setContent(wrapTo('{gray-fg}(нема посети){/gray-fg}').join('\n'));
      return;
    }
    // PAST VISITS ARE GREY AND NOT COUNTED (the owner's 2026-11-20 rule): the
    // model splits upcoming / negotiating / past, and `останати` counts only
    // the hours still ahead — a finished visit is history, not work.
    const lines = bookingsPaneModel(rows, Date.now()).lines;
    // THE ARM NOTICE LIVES IN THE PANE, not only in the top bar: a terminal
    // 80–100 columns wide truncates the top bar's tail, and a confirmation the
    // operator cannot read is a key that silently does nothing.
    const armed = Date.now() - this.bookingsArmAt <= 5000;
    lines.push(armed
      ? '{yellow-fg}[F8] уште еднаш — бриши{/yellow-fg}'
      : '{gray-fg}[F8] избриши ги{/gray-fg}');
    // PRE-WRAPPED AND WINDOWED, exactly like the client list: blessed's own
    // scroll clamps against the PREVIOUS frame's height, and a calendar read
    // from its first entry must never be parked mid-list or left blank.
    const flat = lines.flatMap(l => wrapTo(l));
    bookingsBox.setContent(flat.slice(0, Math.max(1, interior)).join('\n'));
  }

  /** [F8] — CLEAR THE CALENDAR, ON PURPOSE AND ONLY ON PURPOSE.
   *
   *  Two presses within five seconds: one key that wipes every booking is one
   *  slip away from destroying a real calendar, and the pane right beside it
   *  already shows what would go. Nothing clears automatically — not a boot, not
   *  a restart, not a timer — so the production calendar behaves exactly as it
   *  did, and a test run gets its clean slate when the operator asks for it. */
  private clearBookings(): void {
    const count = this.appointments.count();
    const now = Date.now();
    if (now - this.bookingsArmAt > 5000) {
      this.bookingsArmAt = now;
      this.banner = count === 0
        ? 'нема закажани посети за бришење'
        : `[F8] уште еднаш во 5 сек — се бришат ${count} посети`;
      this.renderAll();
      // DISARM ON ITS OWN: the second press must be a decision, so a press an
      // hour later is a fresh arm and not a clear nobody asked for.
      setTimeout(() => {
        if (this.bookingsArmAt === now) { this.bookingsArmAt = 0; this.renderBookings(); this.repaint(); }
      }, 5100).unref?.();
      return;
    }
    this.bookingsArmAt = 0;
    const cleared = this.appointments.clearAll();
    this.banner = `избришани ${cleared} закажани посети`;
    const lead = this.activeLead();
    if (lead) {
      this.appendMsg(lead.chatId, {
        role: 'system',
        text: `[F8] избришани ${cleared} закажани посети — календарот е празен`,
        at: now,
      });
    }
    this.renderAll();
    // The confirmation is a transient: the top bar goes back to its normal
    // content instead of carrying the message for the rest of the session.
    const stamp = this.banner;
    setTimeout(() => {
      if (this.banner === stamp) { this.banner = ''; this.renderTop(); this.repaint(); }
    }, 6000).unref?.();
  }

  private renderChat(): void {
    const { chatBox } = this.box;
    const lead = this.activeLead();
    if (!lead) {
      chatBox.setContent('{gray-fg}Нема активен разговор.{/gray-fg}\n{gray-fg}Притиснете [Space] за да започнете нов клиент — потоа пишувајте како тој клиент.{/gray-fg}');
      return;
    }
    const lines = lead.msgs.map(m => {
      const t = hhmm(m.at);
      switch (m.role) {
        case 'user':
          return `{cyan-fg}[${t}] ${esc(m.text)}{/cyan-fg}`;
        case 'assistant':
          return `[${t}] {white-fg}ЛИНА{/white-fg}${this.srcTag(m.source)}: ${esc(m.text)}`;
        case 'system':
          return `{yellow-fg}[${t}] — ${esc(m.text)} —{/yellow-fg}`;
        case 'error':
          return `{red-fg}[${t}] ✗ ${esc(m.text)}{/red-fg}`;
      }
    });
    // FOLLOW IS MEASURED, NOT ASSUMED (the [10:3x] pan report): a reader at the
    // bottom — or in a pane too short to scroll — gets the newest line; only a
    // reader who really scrolled up keeps their position.
    const followChat = this.chatFollow || paneAtBottom(chatBox);
    // PRE-WRAP TO THE PANE (the [22:46] link-truncation fix): blessed wraps at
    // ANY character, so a 48-char map URL used to be split mid-string and the
    // last digit landed on the next line — the clicked link reached Google as
    // an 18-digit cid and opened a blank, zoomed-out map. wrapMarked never
    // splits a token: a link that does not fit moves whole to the next line.
    const w = this.paneWidth();
    const keepPerc = chatBox.getScrollPerc(); // captured BEFORE the rewrite
    chatBox.setContent(lines.map(l => wrapMarked(l, w)).join('\n\n'));
    setPaneScroll(chatBox, followChat ? 100 : keepPerc);
    this.chatContent = lead.msgs.map(m => `${m.at}|${m.role}|${m.text}`).join('\u0001');
  }

  private renderOwner(): void {
    const { ownerBox } = this.box;
    const lead = this.activeLead();
    if (!lead || !lead.ownerMsgs.length) {
      ownerBox.setContent('{gray-fg}Тука Лина ќе го праша сопственикот дали недвижноста е достапна и дали го прифаќа терминот за посета. Одговорете со [F3].{/gray-fg}');
      return;
    }
    const lines = lead.ownerMsgs.map(m => {
      const t = hhmm(m.at);
      switch (m.role) {
        case 'user':
          return `{cyan-fg}[${t}] СОПСТВЕНИК: ${esc(m.text)}{/cyan-fg}`;
        case 'assistant':
          return `[${t}] {white-fg}ЛИНА:{/white-fg} ${esc(m.text)}`;
        case 'system':
          return `{yellow-fg}[${t}] — ${esc(m.text)} —{/yellow-fg}`;
        case 'error':
          return `{red-fg}[${t}] ✗ ${esc(m.text)}{/red-fg}`;
      }
    });
    // NEVER YANK A READER TO THE BOTTOM: the operator scrolls this pane ([F3] +
    // PgUp) to re-read what was actually relayed to the owner. The old
    // unconditional setScrollPerc(100) undid that on the very next render — the
    // pane was permanently stuck on its last line. Follow only when the reader
    // is at (or near) the bottom, exactly like the chat pane.
    const followOwner = this.ownerFollow || paneAtBottom(ownerBox);
    const keepPerc = ownerBox.getScrollPerc(); // captured BEFORE the rewrite
    ownerBox.setContent(lines.map(l => wrapMarked(l, this.paneWidth())).join('\n\n'));
    setPaneScroll(ownerBox, followOwner ? 100 : keepPerc);
    this.ownerContent = lead.ownerMsgs.map(m => `${m.at}|${m.role}|${m.text}`).join('\u0001');
  }

  private renderInput(): void {
    const { inputBox } = this.box;
    if (this.mode === 'naming') {
      inputBox.setLabel(' НОВ КЛИЕНТ — име (Enter=ок, Esc=откажи) ');
      inputBox.setContent(`{green-fg}Име: {/green-fg}${esc(this.nameBuf)}█`);
      return;
    }
    if (this.ownerMode) {
      inputBox.setLabel(' СОПСТВЕНИК — одговор до Лина (F3 = клиент) ');
      inputBox.setContent(`{yellow-fg}› {/yellow-fg}${esc(this.inputBuf)}█`);
      return;
    }
    inputBox.setLabel(' ПОРАКА ');
    inputBox.setContent(`{green-fg}› {/green-fg}${esc(this.inputBuf)}█`);
  }

  private renderStatus(): void {
    const { statusBar } = this.box;
    const lead = this.activeLead();
    let s = '';
    if (this.ownerMode) {
      s += '{white-bg}{black-fg} СОПСТВЕНИК режим — пишувате како сопственик {/black-fg}{/white-bg} · ';
    }
    // COUNTDOWNS ARE WHOLE SECONDS. They used to render with one decimal, so
    // the status line changed TEN times a second and the change gate had to
    // write a frame for every tick — during a 30 s client-typing wait that was
    // ~300 partial writes, the exact storm that garbled the frame behind a
    // terminal broker (the [00:32] capture). A whole-second countdown needs
    // one repaint per second, and the painter turns each of those into a single
    // whole-row write of the status line — nothing else is touched.
    //
    // NO EMOJI HERE. This line sits on the BOTTOM row for the whole wait, and
    // blessed measures an emoji as one column while terminals draw it two — the
    // row would be a column wider than composed, the terminal would wrap it and
    // SCROLL, and blessed's cell model would be out of sync for the rest of the
    // session. '»' is one column everywhere; narrowGlyphs() (layout.ts) guards
    // the same way for text that comes from clients and from Lina.
    if (this.ownerTyping) {
      const rem = Math.max(0, this.ownerTyping.until - Date.now()) / 1000;
      const who = this.ownerTyping.chatId === lead?.chatId ? '' : ` (${this.ownerTyping.chatId})`;
      s += `{white-bg}{black-fg} » сопственикот пишува…${who} ${Math.ceil(rem)}s — [Enter] инстант {/black-fg}{/white-bg} · `;
    }
    if (this.clientWindow) {
      const rem = Math.max(0, this.clientWindow.until - Date.now()) / 1000;
      const who = this.clientWindow.chatId === lead?.chatId ? '' : ` (${this.clientWindow.chatId})`;
      s += `{white-bg}{black-fg} » клиентот пишува…${who} ${Math.ceil(rem)}s — [Enter] инстант {/black-fg}{/white-bg} · `;
    }
    if (this.typing) {
      const rem = Math.max(0, this.typing.until - Date.now()) / 1000;
      const who = this.typing.chatId === lead?.chatId ? '' : ` (${this.typing.chatId})`;
      s += `{white-bg}{black-fg} » Лина пишува… ${Math.ceil(rem)}s — [Enter] инстант {/black-fg}{/white-bg} · `;
    } else if (lead && this.busy.has(lead.chatId)) {
      s += '{white-bg}{black-fg} » Лина размислува… {/black-fg}{/white-bg} · ';
    }
    if (lead && !this.chatFollow) {
      s += '{white-bg}{black-fg} ▲ нови пораки — PgDn за долу {/black-fg}{/white-bg} · ';
    }
    // The owner pane is scrolled up: say which pane the keys are moving, or the
    // operator reads a stale frame as "nothing new arrived".
    if (this.ownerMode && !this.ownerFollow) {
      s += '{white-bg}{black-fg} ▲ сопственик — PgDn долу {/black-fg}{/white-bg} · ';
    }
    s += 'antiban: 9/s бакет · 100/час по клиент';
    s += ` · мозок: ${this.brainMode}`;
    s += ' · [Space] нов клиент · [↑/↓] префрли · [Enter] испрати/bypass · [F2] брз почеток · [F3] сопственик · [F8] избриши посети · [PgUp/PgDn] скрол · [/reset] · [/brain] · [/owner] · [C-q] излез';
    statusBar.setContent(s);
  }

  private renderAll(opts: { force?: boolean } = {}): void {
    this.renderTop();
    this.renderLeads();
    this.renderBookings();
    this.renderChat();
    this.renderOwner();
    this.renderInput();
    this.renderStatus();
    this.repaint(opts.force);
  }

  /**
   * SELF-HEAL — see FramePainter.heal(): mark EVERY row for a whole-row write
   * and re-emit the screen once, so any frame a terminal broker garbled is
   * replaced wholesale (a row blessed would otherwise skip can never survive as
   * a ghost). Runs ~1.5 s after the content settled (the ticker) and every 3 s
   * while a wait is open.
   */
  private healScreen(): void {
    this.painter.heal();
  }

  /**
   * Centralized repaint. The painter owns the two rules that keep the frame
   * intact behind a lossy broker (src/tui/paint.ts): nothing changed → no
   * write at all, and every write re-emits the volatile rows WHOLE. `force`
   * is only for a resize, where blessed reallocates the screen underneath us.
   */
  private repaint(force = false): void {
    this.painter.paint({ force });
  }

  // ---------------- quit ----------------

  private quit(): void {
    if (this.quitting) return;
    this.quitting = true;
    if (this.clock) clearInterval(this.clock);
    if (this.ticker) clearInterval(this.ticker);
    if (this.ownerTimer) clearTimeout(this.ownerTimer);
    if (this.clientTimer) clearTimeout(this.clientTimer);
    this.box.screen.destroy();
    process.exit(0);
  }
}
