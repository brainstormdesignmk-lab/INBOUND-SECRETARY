/**
 * FIELD CAPTURE [19:22] — «КОЛКУ БИ ДОШЛЕ ОВИЕ ТРИ СТАНА ПО М2».
 *
 *   ЛИНА:  three cards (EB 66, EB 74, EB 78), closing on «Дали некој од овие
 *          предлози е тоа што го барате? Доколку е, веднаш ја закажувам
 *          посетата.»
 *   КЛИЕНТ: «КОЛКУ БИ ДОШЛЕ ОВИЕ ТРИ СТАНА ПО М2»
 *   ЛИНА:  «…Евидентен број 78 чини 185.000 евра, односно 2.256 евра за м²
 *          (82 м²). Дали сакате да го споредам со останатите понуди…?»
 *
 * The client asked for the rate of the THREE flats on his screen. The system
 * did not read «овие три» as a set marker, so the per-m² lane answered the
 * last presented flat alone and offered a comparison the client had already
 * asked for.
 *
 * The contract:
 *   1. the three-card reply records a `present_set` proposal with the set;
 *   2. «овие три» resolves to that set and the per-m² answer quotes ALL THREE,
 *      with no "shall I compare it?" tail;
 *   3. without a matching served set the lane abstains and asks which flats —
 *      it never picks the last presented;
 *   4. a size mismatch abstains (two served, three asked);
 *   5. a one-property set answers that one flat;
 *   6. the same question twice never duplicates a flat.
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
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

/** The three flats of the 19:22 comparison, at the capture's own prices. */
const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 74, id: 74, location: 'Центар', address: 'ЃОРЃИ ПУЛЕВСКИ 27', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. 1', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy' },
] as Property[];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

interface Proposal {
  action: string;
  propertyIds: number[];
  answered?: string;
}
const proposalOf = (s: unknown): Proposal | undefined =>
  (s as { pendingActionProposal?: Proposal }).pendingActionProposal;

function makeHandler(chatId: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
  });
  const state = () => sessions.get(chatId)!;
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  const seed = (ebs: number[] = [66, 74, 78]) => {
    const s = freshSession('test', chatId);
    s.state = 'presentation';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
    s.slots.bedrooms = 3;
    s.slots.currentBatch = [...ebs];
    s.slots.presentedIds = [...ebs];
    s.slots.askedEbs = [...ebs];
    // The three-card presentation this chat was promised: the price-list
    // continuation prints exactly three cards and records the set they
    // present (the 19:22 reply's own shape).
    s.slots.extremeQueue = [...ebs];
    sessions.set(s);
  };
  /** Turn 1: the three-card presentation with the presentation closer. */
  const serveThree = async (): Promise<string> => {
    const reply = await say('USTE');
    assert.match(reply, /Евидентен број 66/u, `the three cards are served: ${reply}`);
    assert.match(reply, /Евидентен број 74/u, `the three cards are served: ${reply}`);
    assert.match(reply, /Евидентен број 78/u, `the three cards are served: ${reply}`);
    return reply;
  };
  return { sessions, sent, chatId, state, say, seed, serveThree };
}

const RATE_Q = 'KOLKU BI DOSLE OVIE TRI STANA PO M2';

test('[19:22] the three-card reply records a present_set proposal with the set', async () => {
  const h = makeHandler('capture-1922-record');
  h.seed();
  await h.serveThree();
  const p = proposalOf(h.state());
  assert.ok(p, 'the send path records the set the cards proposed');
  assert.equal(p.action, 'present_set');
  assert.deepEqual([...p.propertyIds].sort((a, b) => a - b), [66, 74, 78],
    `the proposal carries all three cards: ${JSON.stringify(p)}`);
});

test('[19:22] «овие три … по м2» serves the rate of all three, never one', async () => {
  const h = makeHandler('capture-1922');
  h.seed();
  await h.serveThree();
  const reply = await h.say(RATE_Q);
  assert.match(reply, /Евидентен број 66/u, `EB 66 is answered: ${reply}`);
  assert.match(reply, /1\.734/u, `EB 66's rate: ${reply}`);
  assert.match(reply, /Евидентен број 74/u, `EB 74 is answered: ${reply}`);
  assert.match(reply, /2\.639/u, `EB 74's rate: ${reply}`);
  assert.match(reply, /Евидентен број 78/u, `EB 78 is answered: ${reply}`);
  assert.match(reply, /2\.256/u, `EB 78's rate: ${reply}`);
  assert.doesNotMatch(reply, /да го споредам со останатите/iu,
    `never a comparison the client already asked for: ${reply}`);
});

test('[19:22] «овие три» without a matching served set abstains', async () => {
  const h = makeHandler('capture-1922-no-set');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [66, 74, 78];
  s.slots.presentedIds = [66, 74, 78];
  s.slots.servedSet = undefined;
  s.slots.recentServedEntities = undefined;
  s.slots.propertyId = 78;
  h.sessions.set(s);
  const reply = await h.say(RATE_Q);
  assert.doesNotMatch(reply, /2\.256/u, `it never picks the last presented: ${reply}`);
  assert.match(reply, /кој|кои|Евидентен број/iu, `it asks which flats: ${reply}`);
});

test('[19:22] a size mismatch abstains (two served, three asked)', async () => {
  const h = makeHandler('capture-1922-mismatch');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [66, 74];
  s.slots.presentedIds = [66, 74];
  s.slots.servedSet = [66, 74];
  h.sessions.set(s);
  const reply = await h.say(RATE_Q);
  assert.doesNotMatch(reply, /1\.734|2\.639/u, `no wrong-sized set is served: ${reply}`);
  assert.match(reply, /кој|кои|Евидентен број/iu, `it asks which flats: ${reply}`);
});

test('[19:22] a one-property set answers that one flat', async () => {
  const h = makeHandler('capture-1922-one');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.servedSet = [78];
  s.slots.propertyId = 78;
  h.sessions.set(s);
  const reply = await h.say('KOLKU E OVA PO M2');
  assert.match(reply, /Евидентен број 78/u, `the one flat is answered: ${reply}`);
  assert.match(reply, /2\.256/u, `its rate: ${reply}`);
});

test('[19:22] the same set question twice never duplicates a flat', async () => {
  const h = makeHandler('capture-1922-twice');
  h.seed();
  await h.serveThree();
  const first = await h.say(RATE_Q);
  const second = await h.say(RATE_Q);
  for (const [label, reply] of [['first', first], ['second', second]] as const) {
    for (const eb of [66, 74, 78]) {
      const n = (reply.match(new RegExp(`Евидентен број ${eb}(?!\\d)`, 'gu')) ?? []).length;
      assert.equal(n, 1, `EB ${eb} appears once in the ${label} reply: ${reply}`);
    }
  }
});
