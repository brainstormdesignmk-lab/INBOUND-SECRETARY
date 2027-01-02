/**
 * CLASS — ROUTE-SHIFT RE-ASK COPY AFTER AN OWNER'S OWN COUNTER (live [20:09] capture).
 *
 * The client proposed «VTORNIK 6» (Tuesday 18:00). The owner of EB 78 was asked
 * 18:00 and countered 19:00. To link the route the solver asked EB 78 at 20:00
 * — and the re-ask said «Клиентот не е во можност за посета во Вторник,
 * 05.01.2027 во 18:00. Има друг предлог: … 20:00.» The client never refused
 * 18:00: HE proposed it and the owner countered 19:00. A connecting question
 * to an owner who already gave his own hour must state his offer and the
 * route-connection reason, never fabricate a client refusal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OwnerStore } from '../src/store/owners';
import { EventStore } from '../src/store/events';
import { DeferredOwnerAgent } from '../src/backoffice/ownerAgent';
import { LlmClient } from '../src/llm/types';
import { buildOwnerRouteShiftAsk } from '../src/llm/prompts';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}
class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}
const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', price: 137000, cleanPrice: 134300, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
  { eb: 78, id: 78, location: 'Капиштец', price: 185000, cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy' } as Property,
];

function makeHandler() {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
    ownerAgent: new DeferredOwnerAgent(new OwnerStore(db), new EventStore(db), 600_000, 60_000),
  });
  const asks: Array<{ eb: number; text: string }> = [];
  handler.onOwnerAsk = (_c, eb, q) => asks.push({ eb, text: q });
  return { handler, sessions, asks, sent, db };
}

const tick = (ms = 80) => new Promise(r => setTimeout(r, ms));
async function waitFor(pred: () => boolean, ms = 1500): Promise<void> {
  const start = Date.now();
  while (!pred() && Date.now() - start < ms) await new Promise(r => setTimeout(r, 10));
}

test('route-shift ask class table: owner offer + connecting hour, never a client refusal', () => {
  const rows = [
    { offered: 'Вторник, 05.01.2027 во 19:00', next: 'Вторник, 05.01.2027 во 20:00' },
    { offered: 'Петок, 08.01.2027 во 16:00', next: 'Петок, 08.01.2027 во 17:00' },
    { offered: 'Среда, 06.01.2027 во 20:00', next: 'Среда, 06.01.2027 во 19:00' },
  ];
  for (const r of rows) {
    const text = buildOwnerRouteShiftAsk(r.offered, r.next);
    assert.ok(text.includes(r.offered), `the owner's own offer is named: ${text}`);
    assert.ok(text.includes(r.next), `the connecting hour is named: ${text}`);
    assert.match(text, /поврзани една по друга|една по друга/iu, `the connection reason is stated: ${text}`);
    assert.match(text, /\?$/u, `ends with the question: ${text}`);
    assert.doesNotMatch(text, /Клиентот не е во можност|не може/iu, `never blames the client: ${text}`);
  }
});

test('reported replay: EB 78 countered 19:00, route needs 20:00 — re-ask names his offer, not a false client refusal at 18:00', async () => {
  const { handler, sessions, asks } = makeHandler();
  const chatId = 'route-shift-replay';
  const s = freshSession('test', chatId);
  const dayMs = new Date(2027, 0, 5).getTime();
  const term18 = 'Вторник, 05.01.2027 во 18:00';
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.currentBatch = [66, 78];
  s.slots.presentedIds = [66, 78];
  s.slots.visitEbs = [66, 78];
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.visitTime = term18;
  s.slots.ownerAskTime = term18;
  s.slots.visitPlan = {
    dayMs,
    targetHour: 18,
    term: 'VTORNIK 6',
    roundAt: Date.now(),
    stops: [
      { eb: 66, status: 'counter', askedHour: 18, askedHours: [18], asks: 1, hours: [19] },
      { eb: 78, status: 'asked', askedHour: 18, askedHours: [18], asks: 1 },
    ],
  };
  sessions.set(s);

  // EB 78 spent the first ask at 18:00 and counters 19:00.
  assert.equal(handler.ownerFollowup(chatId, 78, {
    status: 'counter', ownerTime: 'Вторник, 05.01.2027 во 19:00',
  }), true);
  await waitFor(() => asks.some(a => a.text.includes('20:00')));
  assert.ok(asks.length > 0, 'the connecting question was composed');
  const followup = asks.find(a => a.text.includes('20:00') && a.eb === 78) ?? asks.at(-1)!;
  assert.equal(followup.eb, 78, `the owner being re-asked: ${JSON.stringify(asks)}`);
  assert.match(followup.text, /19:00/u, `his own 19:00 offer is named: ${followup.text}`);
  assert.match(followup.text, /20:00/u, `the connecting 20:00 slot is named: ${followup.text}`);
  assert.doesNotMatch(followup.text, /Клиентот не е во можност/u,
    `never fabricates a client refusal: ${followup.text}`);
  assert.doesNotMatch(followup.text, /18:00/u,
    `the client's original 18:00 proposal is not blamed: ${followup.text}`);
  await tick();
  sessions.get(chatId);
});
