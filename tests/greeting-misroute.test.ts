/**
 * THE [08:55] TUI CAPTURE — «ЗДРАВО КАКО СТЕ» IS A GREETING, NOT SMALL TALK.
 *
 *   [08:55] КЛИЕНТ: ЗДРАВО КАКО СТЕ
 *   [08:55] ЛИНА: <off-topic redirect>
 *   [route?] OFFTOPIC → [route] OFFTOPIC, bank=offtopic.redirect
 *
 * `GREETING_ONLY_RE` (the classifier's greeting ownership AND the handler's
 * reset-consumer whitelist) matched the message all along, but its «како сте»
 * arm also fired `detectOfftopic`, and OFFTOPIC is the FIRST simple fast-path
 * row — it runs BEFORE `deterministicClassify`. So the greeting never reached
 * the lane that owns it, and the client was told to get back on topic.
 *
 * The fix belongs in the shared predicate (`detectOfftopic` stands down on a
 * pure greeting): the router mirror and the executor then agree by
 * construction, and the classifier's greeting ownership serves the opener.
 *
 * The same pass fixed the SPACED «ДОБРО УТРО»: the whitelist carried the fused
 * `доброутро` only, so the normal spelling was not a pure greeting.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { EnrichmentStore } from '../src/store/enrichment';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { dispatchSimple } from '../src/handlers/router';
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { GREETING_ONLY_RE, detectOfftopic } from '../src/llm/deterministic';

class NeverLlm implements LlmClient {
  calls = 0;
  async complete(): Promise<string> {
    this.calls++;
    throw new Error('the greeting lane must be deterministic — no LLM call');
  }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> {
    return this.rows.find(r => r.eb === eb || r.id === eb);
  }
  get healthy(): boolean { return true; }
}

function makeHandler(llm: NeverLlm) {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps([]);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, props),
    responder: new Responder(llm, cfg),
    properties: props,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
    enrichment: new EnrichmentStore(db),
  });
  return { handler, sessions, sent, chat: 'greeting-0855' };
}

test('a pure courtesy greeting is not classified as off-topic', () => {
  for (const t of ['ЗДРАВО КАКО СТЕ', 'ЗДРАВО КАКО СИ', 'ДОБРО УТРО', 'ДОБАР ДЕН', 'ДОБРО ПОПЛАДНЕ']) {
    assert.equal(GREETING_ONLY_RE.test(t.trim()), true, `${t} is a pure greeting`);
    assert.equal(detectOfftopic(t), false, `${t} must stay on the greeting lane, not the redirect`);
    assert.notEqual(dispatchSimple(t, 'idle')?.intent, 'OFFTOPIC',
      `${t} is never claimed by the offtopic fast path`);
  }
  // The redirect keeps its own traffic — the fix is the greeting stand-down,
  // not a disabled detector.
  assert.equal(detectOfftopic('КОЈ СИ ТИ?'), true, 'a self-intro question still redirects');
  assert.equal(detectOfftopic('КАКО Е ВРЕМЕТО ДЕНЕС?'), true, 'small talk still redirects');
  assert.equal(dispatchSimple('КОЈ СИ ТИ?', 'idle')?.intent, 'OFFTOPIC',
    'the off-topic fast-path row still owns its own wording');
});

test('[08:55] «ЗДРАВО КАКО СТЕ» serves the greeting opener, never offtopic.redirect', async () => {
  const llm = new NeverLlm();
  const { handler, sessions, sent, chat } = makeHandler(llm);
  await handler.handle('test', chat, 'ЗДРАВО КАКО СТЕ');
  const session = sessions.get(chat)!;
  const reply = sent.at(-1)!;
  assert.equal(session.state, 'idle', 'a greeting moves no state');
  assert.equal(llm.calls, 0,
    'the greeting is owned by the deterministic layer — an LLM classify round only adds latency');
  // Contract level, not one wording: the bank rotates «купување/изнајмување»
  // with «што би ја купиле или сакате да изнајмите» — the MARKET is the assert.
  assert.match(reply, /куп|изнајм/iu,
    `the greeting opener asks the market (bank contract): ${reply}`);
  assert.doesNotMatch(reply, /Одете на темата/iu,
    `a greeting must never be told to get back on topic: ${reply}`);
});

test('the spaced «ДОБРО УТРО» runs the greeting lane too', async () => {
  const llm = new NeverLlm();
  const { handler, sessions, sent, chat } = makeHandler(llm);
  await handler.handle('test', chat, 'ДОБРО УТРО');
  const session = sessions.get(chat)!;
  const reply = sent.at(-1)!;
  assert.equal(session.state, 'idle');
  assert.equal(llm.calls, 0);
  assert.match(reply, /куп|изнајм/iu, `the morning greeting asks the market: ${reply}`);
});
