/**
 * THE [21:45] LIVE CAPTURE (2026-12-02) — «PETOK VO 5» OVER TWO FLATS.
 *
 *   [21:45] ЛИНА: Кој термин би Ви одговарал за посета?
 *   [21:45] PETOK VO 5
 *   [21:45] ЛИНА: Во ред — ја договарам посетата за Петок, 04.12.2026 со
 *                  сопствениците на Евидентен број 66, 82. Ќе Ве известам со
 *                  целиот распоред штом потврдат.
 *   [21:46] owner of 66: ок                    → …and NOTHING reaches the client
 *   [22:15] owner of 82: no answer in 30 min   → only then does the route move
 *
 * The events table has the whole story: «Петок, 04.12.2026 во 17:00» went to
 * EB 66, «… во 18:00» to EB 82 (5, then 6 — the client's own hour first), and
 * the owner of 66 confirmed at 20:46:43. What followed was thirty minutes of
 * silence: the route waits for every asked owner, and the ONE thing that reached
 * the client in the meantime (`routeStatusLine`) is gated on a ten-minute wait.
 * The operator's report: «AFTER HE SAYS OK SHE FREEZES».
 *
 * The rule pinned here:
 *   1. THE HOURS START AT HIS OWN (5, then 6) and are announced in the order
 *      they are asked (the promise names 66 first because 66 is asked 17:00).
 *   2. AN «ОК» IS NOT SILENCE — the confirmed slot reaches the client at once,
 *      as a statement that names the flat and the hour and what is still open.
 *   3. The question is still ONE, at the end: the route offer with both visits.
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
import { detectOwnerVerdict } from '../src/llm/deterministic';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

const ROWS: Property[] = [66, 82].map(eb => ({
  eb, id: eb, location: eb === 66 ? 'Центар' : 'Аеродром', address: `Улица ${eb}`,
  price: 130000 + eb * 100, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy',
  floor: 3, totalFloors: 5,
} as Property));

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler(id = 'route-2145') {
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
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
  });
  const asks: string[] = [];
  handler.onOwnerAsk = (_c, _eb, q) => asks.push(q);
  const s = freshSession('test', id);
  s.state = 'visit_scheduling';
  s.slots.service = 'buy';
  s.slots.currentBatch = [66, 82];
  s.slots.presentedIds = [66, 82];
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.name = 'Клиент';
  s.slots.phone = '078965434';
  s.slots.visitWanted = true;
  s.slots.visitEbs = [66, 82];
  sessions.set(s);
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', id, m);
    return sent.join('\n');
  };
  const answer = async (eb: number, text: string, term: string): Promise<string> => {
    sent.length = 0;
    handler.ownerAnswer(id, eb, detectOwnerVerdict(text, term));
    await new Promise(r => setTimeout(r, 300));
    return sent.join('\n');
  };
  return { say, answer, asks, sessions, chatId: id, sent, handler };
}

const TERM = 'PETOK VO 5';

test('[21:45] the asks start at the client\'s 5 and chain to 6, in the announced order', async () => {
  const h = makeHandler();
  const reply = await h.say(TERM);
  // ONE OWNER AT A TIME (the 2026-12-07 protocol): the first stop's owner is
  // asked at the client's hour; the next question waits for his answer.
  assert.equal(h.asks.length, 1, `the first owner only: ${JSON.stringify(h.asks)}`);
  assert.match(h.asks[0] ?? '', /број 66/u, `the first stop is asked first: ${h.asks[0]}`);
  assert.match(h.asks[0] ?? '', /во 17:00/u, `and at HIS hour: ${h.asks[0]}`);
  // …and the second stop is asked one hour later once the first answers.
  await h.answer(66, 'OK', 'Петок во 17:00');
  assert.equal(h.asks.length, 2, `the answer releases the next ask: ${JSON.stringify(h.asks)}`);
  assert.match(h.asks[1] ?? '', /број 82/u, `the next stop is asked second: ${h.asks[1]}`);
  assert.match(h.asks[1] ?? '', /во 18:00/u, `chained to 6: ${h.asks[1]}`);
  // The promise names the flats in the order they are asked, so the operator
  // reading the pane can match "owner 1" to the 17:00 question.
  assert.match(reply, /број 66, 82/u, `the announced order is the ask order: ${reply}`);
  assert.doesNotMatch(reply, /Дали Ви одговара вака/u,
    `no approval question about hours no owner confirmed: ${reply}`);
});

test('[21:45] the first owner\'s «ок» reaches the client at once — never thirty minutes of silence', async () => {
  const h = makeHandler('route-2145-ok');
  await h.say(TERM);
  const reply = await h.answer(66, 'OK', 'Петок во 17:00');
  // A STATEMENT, not a question: the confirmed slot, then what is still open.
  assert.match(reply, /Евидентен број 66/u, `the confirmed flat is named: ${reply}`);
  assert.match(reply, /17:00/u, `with its confirmed hour: ${reply}`);
  assert.match(reply, /чекам|проверувам/iu, `and what is still being checked: ${reply}`);
  assert.match(reply, /82/u, `the open flat is named: ${reply}`);
  assert.doesNotMatch(reply, /\?/u, `no second question while the route is open: ${reply}`);
  // Nothing is booked and the route is still waiting for the second owner.
  const s = h.sessions.get(h.chatId)!;
  assert.equal(s.state, 'owner_checking');
  assert.equal(s.slots.visitPlan?.stops.find(x => x.eb === 66)?.hours?.[0], 17,
    'the confirmed stop keeps its hour');
});

/** Age the round exactly as ten silent minutes would have. */
function ageRound(h: ReturnType<typeof makeHandler>, minutes = 11): void {
  const s = h.sessions.get(h.chatId)!;
  s.slots.visitPlan!.roundAt = Date.now() - minutes * 60_000;
  s.slots.routeStatusAt = 0;
  h.sessions.set(s);
}

test('[21:45] the progress line IS the status — no «still waiting» echo right behind it', async () => {
  const h = makeHandler('route-2145-timing');
  await h.say(TERM);
  ageRound(h);
  const burst = await h.answer(66, 'OK', 'Петок во 17:00');
  // The round has waited more than the status wait, so the OLD code sent the
  // progress line and then the status line in the same breath — the same news
  // twice, one sentence apart.
  assert.match(burst, /ќе Ве известам веднаш штом го имам/u, `the progress line: ${burst}`);
  assert.doesNotMatch(burst, /од сопствениците на/u,
    `no duplicate «still waiting» status behind it: ${burst}`);
  assert.ok((h.sessions.get(h.chatId)!.slots.routeStatusAt ?? 0) > 0,
    'the progress line stamps the route status clock');
  // The timer's own pass right behind it stays quiet — the client just heard it.
  assert.equal(await h.handler.routeStatusTick(h.chatId), false,
    'the status pass is throttled by the progress line it just sent');
});

test('[21:45] a round that really went quiet still gets its status line', async () => {
  const h = makeHandler('route-2145-quiet');
  await h.say(TERM);
  ageRound(h);
  // AN AVAILABILITY-ONLY ANSWER keeps the stop `asked` (the [23:41] contract),
  // so the progress line has nothing confirmed to report and stays silent — the
  // status line is then the ONLY thing that stops the chat going dark, and it
  // must not be suppressed by the fix above.
  await h.answer(66, 'DOSTAPNA E DA', 'Петок во 17:00');
  // The ack goes to the OWNER; the client hears nothing from that turn, so the
  // status timer is the only thing between him and silence. Run ITS OWN pass
  // (`routeStatusTick` — the ten-minute wait is a real contract, the test just
  // does not sleep through it).
  h.sent.length = 0;
  const spoke = await h.handler.routeStatusTick(h.chatId);
  const burst = h.sent.join('\n');
  assert.equal(spoke, true, `a round nobody answered must be reported: ${burst}`);
  assert.match(burst, /Сè уште ги чекам одговорите од сопствениците на/u,
    `the quiet round is reported: ${burst}`);
  assert.match(burst, /66/u, `naming the flats still out: ${burst}`);
  assert.doesNotMatch(burst, /\?/u, `a status is not a question: ${burst}`);
});

test('[21:45] the second «ок» closes the route at 5 and 6, and the client says yes', async () => {
  const h = makeHandler('route-2145-done');
  await h.say(TERM);
  await h.answer(66, 'OK', 'Петок во 17:00');
  const offer = await h.answer(82, 'OK', 'Петок во 18:00');
  // ONE question: the route with both visits, in order.
  assert.match(offer, /17:00/u, `the first visit: ${offer}`);
  assert.match(offer, /18:00/u, `the second visit: ${offer}`);
  assert.match(offer, /66/u, offer);
  assert.match(offer, /82/u, offer);
  assert.match(offer, /Дали да ги потврдам посетите/u, `the route is put to him once: ${offer}`);
  const s = h.sessions.get(h.chatId)!;
  assert.equal(s.state, 'time_confirm', 'the client closes the route');
  assert.deepEqual(s.slots.visitPlan?.assignments?.map(a => [a.eb, a.hour]),
    [[66, 17], [82, 18]], `5 then 6, in the announced order: ${JSON.stringify(s.slots.visitPlan?.assignments)}`);
});
