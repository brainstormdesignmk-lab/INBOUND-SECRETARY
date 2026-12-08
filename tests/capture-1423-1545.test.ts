// THE [14:23] AND [15:45] CAPTURES OF 2026-12-08 (two field defects).
//
//   [14:23] КЛИЕНТ: ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2
//   ЛИНА: «Гледано по цена за квадрат: • Евидентен број 82 … • Евидентен
//          број 52 … Која недвижност е вистинската ја решавате само вие…»
//
// The client ordered a SEARCH (Aerodrom, three rooms, ≤ 1.800 €/m²) and got a
// comparison of the two flats already on the table. `detectValueAsk` read the
// «ЗА М2» of a CEILING as a price yardstick, and the recommend lane claimed the
// turn before the funnel ever saw the criteria.
//
//   [14:43] КЛИЕНТ: ЌЕ МОЖЕ ДА 7 СУМ СЛОБОДЕН
//   [14:45] КЛИЕНТ: ДА ВИ РЕКОВ ДЕКА Е ВО РЕД
//           ЛИНА: «Се обидувам да стапам во контакт со сопственикот…»
//
// The route was SOLVED (EB 42 осигурен во 18:00, EB 57 контра-предлог 19:00,
// assignments written by finishChain) but a late owner follow-up had knocked the
// session back to `owner_checking`. There the client's yes is not an acceptance:
// the patience lane answered, re-armed the FIRST owner at the OLD hour (the
// reversed connect question about 18:00 while the client was asking about
// 19:00), and the visit was never booked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { LlmClient } from '../src/llm/types';
import { detectOwnerVerdict, detectVisitTime, extractSlots } from '../src/llm/deterministic';
import { detectValueAsk } from '../src/llm/recommend';
import { resolveIntent } from '../src/handlers/router';
import { parseVisitDateTime } from '../src/visits/time';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

// The two rooms of the [14:23] search plus the two business premises of the
// [15:45] route: EB 82 is Aerodrom but 1.810 €/m² (over the ceiling), EB 52 is
// Kozle (the wrong quarter), EB 53 is the in-band Aerodrom flat.
const ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', address: 'Улица 82', price: 143000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', floor: 3, totalFloors: 5 } as Property,
  { eb: 52, id: 52, location: 'Козле', address: 'Улица 52', price: 167600, bedrooms: 3, sqm: 90, size: '90 м²', service: 'buy', floor: 2, totalFloors: 4 } as Property,
  { eb: 53, id: 53, location: 'Аеродром', address: 'Улица 53', price: 100000, bedrooms: 3, sqm: 80, size: '80 м²', service: 'buy', floor: 1, totalFloors: 5 } as Property,
  { eb: 42, id: 42, location: 'Центар', address: 'Улица 42', price: 1500, business: true, sqm: 50, size: '50 м²', service: 'rent', floor: 1, totalFloors: 5 } as Property,
  { eb: 57, id: 57, location: 'Центар', address: 'Улица 57', price: 1200, business: true, sqm: 50, size: '50 м²', service: 'rent', floor: 1, totalFloors: 5 } as Property,
  { eb: 58, id: 58, location: 'Центар', address: 'Улица 58', price: 1300, business: true, sqm: 50, size: '50 м²', service: 'rent', floor: 1, totalFloors: 5 } as Property,
  { eb: 59, id: 59, location: 'Центар', address: 'Улица 59', price: 1100, business: true, sqm: 50, size: '50 м²', service: 'rent', floor: 1, totalFloors: 5 } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  get healthy(): boolean { return true; }
}

// The plan day is DATA, not a literal: the route window must always be ahead of
// the clock when the suite runs (the `chain-gap-and-deferral` rule).
const MK_DAYS = ['НЕДЕЛА', 'ПОНЕДЕЛНИК', 'ВТОРНИК', 'СРЕДА', 'ЧЕТВРТОК', 'ПЕТОК', 'САБОТА'];
function nextWorkday(): { dayMs: number; title: string } {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
  const label = MK_DAYS[d.getDay()]!;
  return {
    dayMs: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(),
    title: label.charAt(0) + label.slice(1).toLowerCase(),
  };
}

function makeHandler() {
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
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const asks: string[] = [];
  handler.onOwnerAsk = (_c, eb, q) => asks.push(`${eb}: ${q}`);
  const chatId = 'capture-1423-1545';
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, sessions, sent, asks, appointments, chatId, say };
}

/** The [14:23] opening: two flats on the table, closing state, market known. */
function seedSearch(sessions: SessionStore, chatId: string): ChatSession {
  const s = freshSession('test', chatId);
  s.state = 'closing';
  s.slots = {
    service: 'buy', viewingFeeAgreed: true, feeDisclosed: true,
    currentBatch: [82, 52], presentedIds: [82, 52],
  };
  sessions.set(s);
  return s;
}

/** The [15:45] session exactly as the live store held it (data/tui.db), only
 *  the day moved to the next working day. State is the DRIFTED one: the route
 *  is solved, its `assignments` are on file, but a late owner follow-up left
 *  the chat in owner_checking. */
function seedSettledRoute(sessions: SessionStore, chatId: string, state: 'owner_checking' | 'time_confirm'): void {
  const { dayMs, title } = nextWorkday();
  const s = freshSession('test', chatId);
  s.state = state;
  s.slots = {
    service: 'rent', location: 'Центар (населба)', sqm: 50, business: true, budget: '1500',
    pricePriority: true, propertyId: 42, interestedPropertyId: 42, visitEbs: [42, 57],
    visitWanted: true, askedEbs: [57, 42], askedEb: 42, ownerContactPending: false,
    feeRejections: 1, viewingFeeAgreed: true, contactAsks: 1, name: 'Ganime', phone: '075869745',
    visitDayAsked: true, visitDayChoice: 'same', visitTime: `${title} во 18:00`,
    ownerAskTime: `${title} во 18:00`,
    visitPlan: {
      roundAt: Date.now(), dayMs, targetHour: 18, term: 'SREDA MO\\E OD 6',
      stops: [
        { eb: 42, status: 'ok', asks: 1, askedAt: Date.now(), askedHour: 18, askedHours: [18], hours: [18] },
        { eb: 57, status: 'counter', asks: 1, askedAt: Date.now(), askedHour: 19, askedHours: [19], hours: [19] },
      ],
      flexible: false, progressKey: '',
      assignments: [{ eb: 42, hour: 18 }, { eb: 57, hour: 19 }], deferred: [],
    } as never,
  };
  sessions.set(s);
}

// ── 1. the rate ceiling is a search, never a judgment over the table ───────

test('[14:23] «ДО 1800Е ЗА М2» is a search criterion, not a value yardstick', () => {
  // The detector family: a figure beside the rate unit is a ceiling the funnel
  // must search under; a rate phrase with NO figure is still the comparison.
  assert.equal(detectValueAsk('ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2'), true,
    'without the ceiling proof the rate arm still fires (the caller pairs the two)');
  assert.equal(detectValueAsk('ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2', { rateCeiling: true }), false,
    'a ceiling is a search criterion');
  assert.equal(detectValueAsk('koja e cenata za m2?'), true, 'a bare rate question is still a comparison');
  assert.equal(detectValueAsk('koja e podobra vrednost ?'), true, 'assessment words are untouched');
  const slots = extractSlots('ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2');
  assert.equal(slots.sqmRate, 1800);
  assert.equal(slots.bedrooms, 3);
  // THE MIRROR AGREES WITH THE EXECUTOR: a sized/rated search is no lane the
  // table records (the serve is the FSM's presentation), so it is neither the
  // judgment nor the closing fee pitch. A bare amount keeps its reference row.
  const routeSlots = { presentedIds: [82, 52], currentBatch: [82, 52], service: 'buy' as const, propertyId: 82 };
  assert.equal(resolveIntent('ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2', 'closing', routeSlots),
    'FALLTHROUGH', 'a rate search is not a lane row');
  assert.equal(resolveIntent('околу 130000 беше', 'closing', routeSlots),
    'PROPERTY_DESCRIPTION', 'a bare amount is still the reference to the flat in play');
});

test('[14:23] e2e: the search serves the Aerodrom three-room flat inside the rate', async () => {
  const h = makeHandler();
  seedSearch(h.sessions, h.chatId);
  const reply = await h.say('ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2');
  // The in-band flat is served: EB 53 (Aerodrom, 3 rooms, 1.250 €/m²).
  assert.match(reply, /Евидентен број 53/u, `the in-band flat must serve: ${reply}`);
  // EB 82 is 1.810 €/m² — over the client's own ceiling; EB 52 is in Козле.
  assert.doesNotMatch(reply, /Евидентен број 82/u, `a flat over the rate is not the answer: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 52/u, `another quarter is not the answer: ${reply}`);
  // …and it is the SEARCH, not the clientela close over the old pair.
  assert.doesNotMatch(reply, /клиентела|Која недвижност е вистинската|Убавината е во очите/iu,
    `a search was answered as a judgment on the table: ${reply}`);
  const s = h.sessions.get(h.chatId)!;
  assert.equal(s.slots.sqmRate, 1800, `the ceiling is on file: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.bedrooms, 3);
  assert.equal(s.slots.location, 'Аеродром');
});

// ── 2. the client's yes on a solved route books it ─────────────────────────

test('[15:45] e2e: «ДА ВИ РЕКОВ ДЕКА Е ВО РЕД» books the solved route, never the patience line', async () => {
  const h = makeHandler();
  seedSettledRoute(h.sessions, h.chatId, 'owner_checking');
  const reply = await h.say('ДА ВИ РЕКОВ ДЕКА Е ВО РЕД');
  assert.doesNotMatch(reply, /контактирам|контакт со сопственикот|Ќе Ве информирам/iu,
    `a solved route answered with «still contacting the owner»: ${reply}`);
  const rows = h.appointments.listByChat(h.chatId);
  assert.equal(rows.length, 2, `his yes books every stop: ${JSON.stringify(rows)}`);
  // The pending row carries the OWNER'S OWN TERM in `time` (visitAt is filled
  // by the scheduler on finalisation), so the hour is read where it was booked.
  const booked = rows.map(r => ({ eb: r.propertyId, time: r.time }))
    .sort((a, b) => a.eb - b.eb);
  assert.deepEqual(booked.map(b => b.eb), [42, 57], `every stop is booked: ${JSON.stringify(booked)}`);
  assert.match(booked[0]!.time, /во 18:00/u, `the route's own hours are booked: ${JSON.stringify(booked)}`);
  assert.match(booked[1]!.time, /во 19:00/u, `the route's own hours are booked: ${JSON.stringify(booked)}`);
  const s = h.sessions.get(h.chatId)!;
  assert.equal(s.state, 'pending', `the visit is arranged: ${s.state}`);
  assert.equal(s.slots.visitPlan, undefined, 'the plan is consumed — a second yes cannot rebook');
});

// ── 3. a new hour on a solved route is the route's counter ─────────────────

test('[15:45] e2e: «ЌЕ МОЖЕ ДА 7 СУМ СЛОБОДЕН» re-asks the owner at 19:00 WITH the date', async () => {
  const h = makeHandler();
  const { title } = nextWorkday();
  seedSettledRoute(h.sessions, h.chatId, 'owner_checking');
  const reply = await h.say('ЌЕ МОЖЕ ДА 7 СУМ СЛОБОДЕН');
  assert.doesNotMatch(reply, /контактирам|контакт со сопственикот/iu,
    `the client's own hour is not a patience turn: ${reply}`);
  assert.equal(h.asks.length, 1, `one owner at a time: ${JSON.stringify(h.asks)}`);
  const ask = h.asks[0] ?? '';
  // THE ASK IS THE DATE + THE NEW HOUR — the reversed connect question (the
  // first owner re-asked at his OLD 18:00) is the defect this pins.
  assert.match(ask, /број 42/u, `the first stop's owner is asked: ${ask}`);
  assert.match(ask, new RegExp(title, 'u'), `the owner ask carries the day: ${ask}`);
  assert.match(ask, /во 19:00/u, `the owner ask carries the client's new hour: ${ask}`);
  assert.doesNotMatch(ask, /во 18:00/u, `the OLD hour must not be re-asked: ${ask}`);
  const s = h.sessions.get(h.chatId)!;
  assert.equal(s.slots.visitPlan?.targetHour, 19, `the route moves to his hour: ${JSON.stringify(s.slots.visitPlan)}`);
});

test('[15:45] the detector reads the «ќе може да 7» frame as 19:00', () => {
  const term = detectVisitTime('ЌЕ МОЖЕ ДА 7 СУМ СЛОБОДЕН');
  assert.ok(term, 'the assent frame + bare digit is a clock');
  const parsed = parseVisitDateTime(term!, new Date());
  assert.equal(parsed?.getHours(), 19, `the 7 is the afternoon hour: ${term}`);
  // The money/room tail guard still holds: a stock count is never a clock.
  assert.equal(detectVisitTime('MOZE DA 5 STANA'), undefined);
});

// ── 4. the cause: a late owner line never knocks a solved route out ────────

test('[15:45] a late owner follow-up leaves the solved route in acceptance', async () => {
  const h = makeHandler();
  seedSettledRoute(h.sessions, h.chatId, 'time_confirm');
  h.handler.ownerAnswer(h.chatId, 42, detectOwnerVerdict('OK', 'СРЕДА ВО 18:00'));
  await new Promise(r => setTimeout(r, 200));
  const s = h.sessions.get(h.chatId)!;
  assert.equal(s.state, 'time_confirm',
    `a duplicate verdict stranded a solved route in ${s.state} — the client's yes would be unreadable`);
  // …and the client's yes still books, after the duplicate.
  await h.say('ДА ВИ РЕКОВ ДЕКА Е ВО РЕД');
  assert.equal(h.appointments.listByChat(h.chatId).length, 2);
});
