/**
 * FIELD CAPTURE [19:19] — «ЗАКАЖИ ЗА НЕГО И ЗА 78», THEN «ДВАТА САКАМ ДА ГИ
 * ВИДАМ».
 *
 *   ЛИНА:  comparison of EB 78, EB 66, EB 74, closing on EB 66 (best price per
 *          m²) and asking: «Дали да Ви го закажам разгледувањето за него, или
 *          сакате да го видите и другиот?»
 *   КЛИЕНТ: «ЗАКАЖИ ЗА НЕГО И ЗА 78»
 *   ЛИНА:  EB 78's details + an owner-contact question. No visit opened.
 *   КЛИЕНТ: «ДВАТА САКАМ ДА ГИ ВИДАМ»
 *
 * The comparison answer proposes ONE action over ONE set: book a visit for the
 * recommended flat, or both it and the other. The next message answers that
 * proposal with references («него», «78», «двата»). The system resolved the
 * references but the send path did not record what the proposal was, so the
 * action handler re-derived the subject from the current message and served a
 * card instead of opening the visit.
 *
 * The tests below are the contract for the report:
 *   1. the 19:19 replay: the answer proposes book_visit over the set, and the
 *      reply opens the visit for BOTH flats with the fee for the set, never
 *      EB 78's details alone;
 *   2. «не» answers the proposal negative and schedules nothing;
 *   3. «само 66» corrects the set to one flat;
 *   4. an unrelated message leaves the proposal open (a later «да» still
 *      answers it), and it expires after the TTL;
 *   5. the two-message sequence books the pair once, not twice.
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

/** The three flats of the 19:19 comparison; EB 66 is the cheapest per m². */
const ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. 1', price: 150000, bedrooms: 3, sqm: 80, size: '80 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 74, id: 74, location: 'Центар', address: 'ЃОРЃИ ПУЛЕВСКИ 27', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
] as Property[];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

/** The record the send path must keep for the report's Fix 1. */
interface Proposal {
  action: string;
  propertyIds: number[];
  recommended?: number;
  chatId?: string;
  turnId?: number;
  expiresAt?: number;
  answered?: 'yes' | 'no' | 'expired';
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
  const appointments = new AppointmentStore(db);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments,
    escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
  });
  const state = () => sessions.get(chatId)!;
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  const seed = () => {
    const s = freshSession('test', chatId);
    s.state = 'presentation';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
    s.slots.currentBatch = [78, 66, 74];
    s.slots.presentedIds = [78, 66, 74];
    s.slots.askedEbs = [78, 66, 74];
    sessions.set(s);
  };
  /** The comparison answer that carries the proposal. */
  const compare = async (): Promise<string> => {
    const reply = await say('SPOREDI GI PO CENA ZA KVADRAT');
    assert.match(reply, /Најдобра цена за м² има Евидентен број 66/u,
      `the fixture serves the capture's comparison: ${reply}`);
    assert.match(reply, /закажам разгледувањето/u,
      `the comparison closes on the action question: ${reply}`);
    return reply;
  };
  const apptCount = (): number =>
    (db.db.prepare('SELECT COUNT(*) AS c FROM appointments').get() as { c: number }).c;
  return { sessions, sent, chatId, state, say, seed, compare, apptCount, db };
}

test('[19:19] the comparison records the action proposal it just offered', async () => {
  const h = makeHandler('capture-1919-record');
  h.seed();
  await h.compare();
  const p = proposalOf(h.state());
  assert.ok(p, 'the send path records the pending action proposal');
  assert.equal(p.action, 'book_visit', 'the proposed action is the visit');
  assert.equal(p.recommended, 66, 'the proposal carries the flat the answer recommended');
  assert.ok(p.propertyIds.includes(66), `the resolved set carries 66: ${JSON.stringify(p)}`);
  assert.ok(p.propertyIds.includes(78), `the other compared flat is in the set: ${JSON.stringify(p)}`);
  assert.equal(p.chatId, h.chatId);
  assert.ok(typeof p.expiresAt === 'number' && p.expiresAt > Date.now(),
    `the proposal has a TTL: ${JSON.stringify(p)}`);
});

test('[19:19] «ЗАКАЖИ ЗА НЕГО И ЗА 78» answers the comparison with the visit for the pair', async () => {
  const h = makeHandler('capture-1919');
  h.seed();
  await h.compare();
  assert.ok(proposalOf(h.state()), 'the proposal is on file before the answer');
  const reply = await h.say('ZAKAZI ZA NEGO I ZA 78');
  const s = h.state();
  assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [66, 78],
    `the action acts on the resolved pair: ${JSON.stringify(s.slots.visitEbs)}`);
  assert.equal(s.slots.visitWanted, true, 'the plural visit is banked');
  assert.doesNotMatch(reply, /Дали да го контактирам сопственикот/u,
    `never one flat's details instead of the action: ${reply}`);
  assert.match(reply, /66/u, `the answer names the recommended flat: ${reply}`);
  assert.match(reply, /78/u, `the answer names the added flat: ${reply}`);
});

test('[19:19] «не» answers the proposal negative and schedules nothing', async () => {
  const h = makeHandler('capture-1919-no');
  h.seed();
  await h.compare();
  const reply = await h.say('NE');
  assert.equal(proposalOf(h.state())?.answered, 'no',
    `the refusal answers the proposal: ${JSON.stringify(proposalOf(h.state()))}`);
  assert.equal(h.state().slots.visitEbs, undefined,
    `no visit set after a negative answer: ${JSON.stringify(h.state().slots.visitEbs)}`);
  assert.equal(h.apptCount(), 0, 'no appointment is created');
  assert.doesNotMatch(reply, /Довидување|Пријатно/iu,
    `a refusal of the visit is not a goodbye: ${reply}`);
});

test('[19:19] «само 66» corrects the proposal to one flat', async () => {
  const h = makeHandler('capture-1919-only');
  h.seed();
  await h.compare();
  await h.say('SAMO 66');
  assert.deepEqual(h.state().slots.visitEbs, [66],
    `only the named flat is the visit: ${JSON.stringify(h.state().slots.visitEbs)}`);
});

test('[19:19] an unrelated message leaves the proposal open for a later «да»', async () => {
  const h = makeHandler('capture-1919-unrelated');
  h.seed();
  await h.compare();
  await h.say('KOJA E POVRSNATA NA 66?');
  const p = proposalOf(h.state());
  assert.ok(p, 'the unrelated turn keeps the proposal pending');
  assert.notEqual(p.answered, 'no', 'the unrelated turn does not answer it');
  await h.say('DA');
  assert.deepEqual([...(h.state().slots.visitEbs ?? [])].sort((a, b) => a - b), [66, 78],
    `a later yes answers the pending proposal: ${JSON.stringify(h.state().slots.visitEbs)}`);
});

test('[19:19] the proposal expires after the TTL', async () => {
  const h = makeHandler('capture-1919-ttl');
  h.seed();
  await h.compare();
  assert.ok(proposalOf(h.state()), 'the proposal is on file before the gap');
  const s = h.state();
  s.lastInboundAt = Date.now() - 31 * 60_000;
  s.lastOutboundAt = Date.now() - 31 * 60_000;
  h.sessions.set(s);
  await h.say('DA');
  assert.equal(h.state().slots.visitWanted, undefined,
    'an expired proposal is not answered');
  assert.equal(h.apptCount(), 0, 'nothing is scheduled after the TTL');
});

test('[19:19] the two-message answer books the pair once', async () => {
  const h = makeHandler('capture-1919-once');
  h.seed();
  await h.compare();
  await h.say('ZAKAZI ZA NEGO I ZA 78');
  await h.say('DVATA SAKAM DA GI VIDAM');
  const s = h.state();
  assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [66, 78],
    `the pair is still the action's set: ${JSON.stringify(s.slots.visitEbs)}`);
  const stops = s.slots.visitPlan?.stops ?? [];
  assert.ok(stops.length === 0 || stops.length === 2,
    `one stop per flat, never four: ${JSON.stringify(stops)}`);
  assert.deepEqual([...new Set(stops.map(st => st.eb))].sort((a, b) => a - b),
    stops.length === 0 ? [] : [66, 78],
    `the route holds each flat once: ${JSON.stringify(stops)}`);
});
