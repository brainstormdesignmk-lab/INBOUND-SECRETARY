/**
 * FIELD CAPTURE [09:51]–[09:55] — «ЗА НЕГО», THE WASTED DETAILS TURN, THE
 * LOST «СРЕДА ВО 6», AND THE SECOND OWNER NOBODY ASKED.
 *
 *   [09:51] ЛИНА: …Најдобра цена за м² има Евидентен број 66 (1.734 евра за
 *           м²). Дали да Ви го закажам разгледувањето за него, или сакате да
 *           го видите и другиот?
 *   [09:52] ЗАКАЖИ ЗА НЕГО И ЗА 91 АКО СЕ ДОСТАПНИ
 *   [09:52] ЗА СРЕДА ВО 6
 *   [09:52] ЛИНА: Посетата е за станот со Евидентен број 91 (Центар). … 500
 *           денари …
 *   [09:53] ЗА 66 И ЗА 91 ТИ РЕКОВ
 *   [09:53] ЛИНА: Еве ги и двата: … За кој од нив сакате повеќе детали?
 *   [09:53] НЕ САКАМ ДЕТАЛИ , САКАМ ПОСЕТА ДА СЕ ЗАКАЖЕ
 *   [09:54] СДФДФ / 078675463
 *   [09:54] ЛИНА: Кој термин би Ви одговарал за посета?
 *   [09:54] СРЕДА ВО 6 ТИ КАЖАВ ДВА ПАТИ
 *   [09:55] ЛИНА: Договорена посета на стан ЕБ 66, Среда, 16.12.2026 во
 *           18:00 … — EB 91 was never asked.
 *
 * Four causes, each fixed at its seam:
 *   1. «него» had no live subject: the comparison did not remember the flat it
 *      closed on, so the deictic reader fell back to EB 91 (the slot that was
 *      live BEFORE the comparison). `bestRateEb` is now the subject the
 *      comparison leaves behind.
 *   2. a restated visit set («ЗА 66 И ЗА 91 ТИ РЕКОВ») was served as a details
 *      card. A live visit set, named again, is a decision — the money ladder
 *      owns the turn.
 *   3. the term given while the fee question was open was never stored. A day
 *      and a clock are a fact about the live visit, stored by one seam on any
 *      turn, and a term on file is CONFIRMED after the contact, never re-asked.
 *   4. the route never knew the second flat: with the visit set remembered, the
 *      term starts a chain over BOTH flats and each owner is asked in turn.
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

/** The four flats of the [09:51] comparison, at the capture's own prices. */
const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'ЦРВЕНА ВОДА', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 74, id: 74, location: 'Центар', address: 'ЃОРЃИ ПУЛЕВСКИ 27', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
  { eb: 91, id: 91, location: 'Центар', address: 'УЛ. ХХХ', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy' },
] as Property[];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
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
  const chatId = 'capture-0952';
  const state = () => sessions.get(chatId)!;
  const stops = () => state().slots.visitPlan?.stops ?? [];
  const seed = () => {
    const s = freshSession('test', chatId);
    s.state = 'presentation';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
    // The subject of the [09:51] turn — EB 91 — is the slot the comparison
    // must REPLACE with the offer it marks.
    s.slots.propertyId = 91;
    s.slots.interestedPropertyId = 91;
    s.slots.currentBatch = [66, 74];
    s.slots.presentedIds = [95, 66, 74, 91];
    s.slots.askedEbs = [91, 66, 95, 74];
    sessions.set(s);
  };
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.at(-1) ?? '';
  };
  const ownerSays = async (m: string): Promise<string> => {
    sent.length = 0;
    const r = await handler.ownerMessage(chatId, m);
    await new Promise(res => setTimeout(res, 150));
    return r.replyText ?? sent.at(-1) ?? '';
  };
  return { sessions, sent, chatId, state, stops, seed, say, ownerSays };
}

test('[09:51] «за него» is the cheapest the comparison named, and 91 rides along', async () => {
  const h = makeHandler();
  h.seed();
  const comparison = await h.say('SPOREDI GI PO CENA ZA KVADRAT');
  assert.match(comparison, /Најдобра цена за м² има Евидентен број 66/u, comparison);
  // THE OFFER'S SUBJECT IS REMEMBERED (defect 1): «него» in the very next turn
  // means EB 66, not the slot that happened to be live before the comparison.
  assert.equal(h.state().slots.propertyId, 66,
    'the comparison leaves the cheapest flat as the live subject');

  const fee = await h.say('ZAKAZI ZA NEGO I ZA 91 AKO SE DOSTAPNI');
  assert.deepEqual(h.state().slots.visitEbs, [66, 91], 'both flats are the visit');
  assert.equal(h.state().slots.visitWanted, true);
  assert.match(fee, /66/u, `the fee names the cheapest offer: ${fee}`);
  assert.match(fee, /91/u, `the fee names the second flat: ${fee}`);
  assert.match(fee, /1\.000 денари/u, `the per-property arithmetic is served: ${fee}`);
});

test('[09:52]–[09:53] the term is stored and a restated set never becomes a details card', async () => {
  const h = makeHandler();
  h.seed();
  await h.say('SPOREDI GI PO CENA ZA KVADRAT');
  await h.say('ZAKAZI ZA NEGO I ZA 91 AKO SE DOSTAPNI');

  // THE TERM HE GIVES UNDER THE FEE QUESTION IS KEPT (defect 3), even though
  // the money lane answers the turn.
  const feeAgain = await h.say('ZA SREDA VO 6');
  assert.match(h.state().slots.visitTime ?? '', /SREDA VO 6/iu, 'the day is remembered');
  assert.match(feeAgain, /Дали се согласувате/u, `the fee question is what is still open: ${feeAgain}`);

  // «ЗА 66 И ЗА 91 ТИ РЕКОВ» is the visit set restated, never a request for
  // details (defect 2) — and never a pair-fact repair appended to a booking.
  const restated = await h.say('ZA 66 I ZA 91 TI REKOV');
  assert.doesNotMatch(restated, /Еве ги и двата/u, restated);
  assert.doesNotMatch(restated, /сакате повеќе детали/iu, restated);
  assert.doesNotMatch(restated, /немам податок/iu, `no details afterthought: ${restated}`);
  assert.deepEqual(h.state().slots.visitEbs, [66, 91], 'the visit set survives the restatement');
  assert.match(restated, /66/u, `the two flats he named are the subject: ${restated}`);
  assert.match(restated, /91/u, restated);

  // The visit order still opens contact collection — the client said exactly
  // that: «НЕ САКАМ ДЕТАЛИ, САКАМ ПОСЕТА ДА СЕ ЗАКАЖЕ».
  const order = await h.say('NE SAKAM DETALI, SAKAM POSETA DA SE ZAKAZE');
  assert.equal(h.state().state, 'contact_collection');
  assert.match(order, /име|телефон/iu, `the contact is asked: ${order}`);
});

test('[09:54]–[09:55] the term is confirmed after the contact and BOTH owners are asked', async () => {
  const h = makeHandler();
  h.seed();
  await h.say('SPOREDI GI PO CENA ZA KVADRAT');
  await h.say('ZAKAZI ZA NEGO I ZA 91 AKO SE DOSTAPNI');
  await h.say('ZA SREDA VO 6');
  await h.say('ZA 66 I ZA 91 TI REKOV');
  await h.say('NE SAKAM DETALI, SAKAM POSETA DA SE ZAKAZE');
  await h.say('SDFDF');

  // THE NUMBER AND NAME ARRIVE — the term is already on file, so the funnel
  // CONFIRMS it instead of asking for it (or for the day shape) again.
  const confirmed = await h.say('078675463');
  assert.equal(h.state().state, 'visit_scheduling');
  // The capture was recorded on Wednesday 16.12.2026 before 18:00. The term
  // parser rolls a same-day 18:00 to the NEXT Wednesday once the local clock
  // passes 18:00, so the expected date is computed from the clock (an exact
  // date assertion, not a loosened pattern).
  const nowForTerm = new Date();
  const expectedWed = new Date(nowForTerm);
  expectedWed.setDate(expectedWed.getDate() + ((3 - expectedWed.getDay() + 7) % 7));
  expectedWed.setHours(18, 0, 0, 0);
  if (expectedWed.getTime() <= nowForTerm.getTime()) expectedWed.setDate(expectedWed.getDate() + 7);
  const expectedDate = `${String(expectedWed.getDate()).padStart(2, '0')}.${String(expectedWed.getMonth() + 1).padStart(2, '0')}.${expectedWed.getFullYear()}`;
  assert.ok(confirmed.includes(expectedDate), `the stored Wednesday is named (${expectedDate}): ${confirmed}`);
  assert.match(confirmed, /18:00/u, `the stored hour is named: ${confirmed}`);
  assert.match(confirmed, /одговара/u, `it is a confirmation, not a question: ${confirmed}`);
  assert.doesNotMatch(confirmed, /Кој термин би Ви одговарал/iu, confirmed);
  assert.doesNotMatch(confirmed, /во ист ден|различни денови/iu, `no day-shape re-ask: ${confirmed}`);

  // He repeats the term (the capture's own line) — the route starts on BOTH
  // flats, one owner at a time.
  const route = await h.say('SREDA VO 6 TI KAZAV DVA PATI');
  assert.deepEqual(h.stops().map(s => s.eb), [66, 91], 'the route holds both flats');
  assert.deepEqual(h.stops().map(s => [s.eb, s.status]), [[66, 'asked'], [91, 'pending']],
    `the first owner is asked alone: ${JSON.stringify(h.stops())}`);
  assert.match(route, /66, 91/u, `the client hears the whole set: ${route}`);

  // The first owner accepts his hour; the SECOND owner's question follows.
  const bump = await h.ownerSays('DA TAA E CENATA I MOZE VO 18:00');
  assert.equal(h.stops().find(s => s.eb === 91)?.status, 'asked',
    `the second owner is asked after the first: ${JSON.stringify(h.stops())}`);
  assert.match(bump, /Евидентен број 91/u, `the client is told which owner is still out: ${bump}`);

  // The second owner accepts HIS hour and the whole plan reaches the client.
  await h.ownerSays('MOZE VO 19:00');
  const plan = h.sent.at(-1) ?? '';
  assert.match(plan, /Евидентен број 66/u, `the plan names the first flat: ${plan}`);
  assert.match(plan, /Евидентен број 91/u, `the plan names the second flat: ${plan}`);
  assert.equal(h.state().state, 'time_confirm', 'the plan is put to the client for his yes');
});
