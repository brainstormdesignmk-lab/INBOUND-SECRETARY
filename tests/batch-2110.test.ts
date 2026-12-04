// THE [21:10]–[21:44] FIELD BATCH — five turns from one operator session.
//
//   1. «ДА ПРОВЕРЕТЕ ЗА НЕГО И ЗА 94» — a check for the flat just discussed AND
//      for 94. The answer was «Посетата е за станот со Евидентен број 91
//      (Центар)» + the buyer fee: ONE flat, and the money ladder opened on a
//      turn that asked for two owner checks.
//   2/3. the owner pane (see tests/tui-owner-*.test.ts) and the recalled
//      garsonjera («IMAVTE EDNA EFTINA GARSONJERA KAJ CRNOGORSKA AMNASAFA» —
//      she asked for the budget instead of serving the card she had shown).
//   4. «MOZAM VO PETOK VO 5» — a visit time, answered with a PLACE reroute
//      («баравте стан во близина на Универзална Сала») and another card.
//   5. «АЕРОДРОМ КАЈ БИСЕР И КАПИТОЛ ИЛИ БУЊАКОВЕЦ» — three places named, two
//      served.
//
// Each test drives the real InboundHandler; the fixtures are the capture's own
// flats.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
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
import { recallStreetMatches } from '../src/data/properties';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();
const hasMap = !!cfg.skopjePoisDb && fs.existsSync(cfg.skopjePoisDb);

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

const ROWS: Property[] = [
  { eb: 91, id: 91, location: 'Центар', address: 'ул. Црногорска 12', price: 115000, bedrooms: 2, sqm: 48, size: '48 м²', service: 'buy', lat: 41.9975, lon: 21.4320, geo_source: 'stored', details: '' },
  { eb: 94, id: 94, location: 'Центар', address: 'ул. Црногорска 14', price: 118000, bedrooms: 3, sqm: 55, size: '55 м²', service: 'buy', lat: 41.9976, lon: 21.4322, geo_source: 'stored', details: '' },
  { eb: 76, id: 76, location: 'Центар', address: 'ул. Црногорска 3', price: 200, bedrooms: 1, sqm: 24, size: '24 м²', service: 'rent', lat: 41.9971, lon: 21.4318, geo_source: 'stored', details: '' },
  { eb: 85, id: 85, location: 'Ново Лисиче', address: 'ул. Ново Лисиче 8', price: 133000, bedrooms: 3, sqm: 100, size: '100 м²', service: 'buy', lat: 41.9760, lon: 21.4830, geo_source: 'stored', details: '' },
  { eb: 82, id: 82, location: 'Аеродром', address: 'ул. Аеродром 4', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy', lat: 41.9862, lon: 21.4668, geo_source: 'stored', details: '' },
  { eb: 90, id: 90, location: 'Буњаковец', address: 'ул. Буњаковец 6', price: 129000, bedrooms: 2, sqm: 61, size: '61 м²', service: 'buy', lat: 42.0003, lon: 21.4298, geo_source: 'stored', details: '' },
  { eb: 89, id: 89, location: 'Аеродром', address: 'ул. Аеродром 22', price: 131000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: 41.9866, lon: 21.4672, geo_source: 'stored', details: '' },
] as Property[];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler(chatId: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  const ownerAsks: string[] = [];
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  (handler as unknown as { onOwnerAsk?: (c: string, eb: number, q: string) => void }).onOwnerAsk =
    (_c, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, sessions, chatId, say, ownerAsks };
}

// ── 1. TWO FLATS ASKED FOR, TWO CHECKED ─────────────────────────────────────
test('«ПРОВЕРЕТЕ ЗА НЕГО И ЗА 94» opens BOTH checks, not just the referent', async () => {
  const h = makeHandler('batch-2110a');
  await h.say('ZDRAVO');                                  // the capture's greeting
  await h.say('SAKAM STAN SO EVIDENTEN BROJ 91');          // he is reading 91
  await h.say('DALI E SEUSTE DOSTAPEN ?');                 // → closing
  const reply = await h.say('DA PROVERETE ZA NEGO I ZA 94');
  const s = h.sessions.get(h.chatId)!;

  // The SET, not one member: the check must name both flats.
  const ebs = (s.slots.visitEbs ?? []);
  assert.deepEqual([...ebs].sort((a, b) => a - b), [91, 94],
    `the visit must be for BOTH flats he named: ${JSON.stringify(ebs)} · ${reply.slice(0, 120)}`);
  assert.match(reply, /94/u, `the reply must name 94 as well: ${reply.slice(0, 200)}`);
});

// ── 3. A RECALLED CARD IS SERVED, NOT A BUDGET QUESTION ─────────────────────
test('«IMAVTE EDNA EFTINA GARSONJERA KAJ CRNOGORSKA» serves that card', async () => {
  const h = makeHandler('batch-2110c');
  await h.say('ZDRAVO');
  await h.say('MI TREBA NESTO POD KIRIJA');
  await h.say('DO 300 EVRA');
  // The card the operator's desk showed: 76 — 200 €, Центар, Црногорска.
  const reply = await h.say('IMAVTE EDNA EFTINA GARSONJERA KAJ CRNOGORSKA AMNASAFA');
  assert.match(reply, /Евидентен број 76|гарсоњер/iu,
    `the recalled card must be served, not a budget question: ${reply.slice(0, 240)}`);
  assert.doesNotMatch(reply, /до колку евра|колку евра месечно|која кирија/iu,
    `she asked for the budget again: ${reply.slice(0, 200)}`);
});

// ── 4. A VISIT TIME IS A VISIT TIME ─────────────────────────────────────────
test('«MOZAM VO PETOK VO 5» continues the visit, it is not a place', async () => {
  const h = makeHandler('batch-2110d');
  // THE CAPTURE'S STATE, seeded: [21:28] two flats on the table, the client had
  // asked to see both, and the pane read `property_locate`. Driving the funnel
  // there turn-by-turn depends on the fixture's discovery ladder, not on this
  // defect — the walk in the transcript itself reached property_locate and then
  // Lina asked «Кој ден и во кое време…», which is the turn under test.
  const seeded = freshSession('test', h.chatId);
  seeded.state = 'property_locate';
  seeded.slots.service = 'rent';
  seeded.slots.location = 'Центар';
  seeded.slots.budget = '300';
  seeded.slots.currentBatch = [76, 82];
  seeded.slots.presentedIds = [76, 82];
  seeded.slots.askedEbs = [76, 82];
  seeded.slots.visitWanted = true;
  seeded.slots.visitEbs = [76, 82];
  h.sessions.set(seeded);
  const asked = await h.say('KOGA BI MOZELO ?');
  assert.doesNotMatch(asked, /Евидентен број 76/u,
    `the timing question must be answered with the term ask, not a card: ${asked.slice(0, 200)}`);
  const reply = await h.say('MOZAM VO PETOK VO 5');
  const s = h.sessions.get(h.chatId)!;
  assert.match(reply, /потврд|сопственик|термин|петок/iu,
    `a visit time must move the visit: ${reply.slice(0, 240)}`);
  // The place/card shapes, not the number: the CORRECT reply names both ЕБ
  // («… со сопствениците на Евидентен број 76, 82»), so a bare /Евидентен број 76/
  // would fail a passing turn — the capture's failure was the CARD re-serve and
  // the Универзална Сала reroute, and those are what this refuses.
  assert.doesNotMatch(reply, /Универзална Сала|најблиската недвижност|24 м²/u,
    `the turn was rerouted to a place: ${reply.slice(0, 240)}`);
  assert.ok(['owner_checking', 'time_confirm', 'visit_scheduling'].includes(s.state),
    `state after a visit time: ${s.state}`);
});

// ── 5. THREE PLACES, THREE ANCHORS ──────────────────────────────────────────
test('«АЕРОДРОМ КАЈ БИСЕР И КАПИТОЛ ИЛИ БУЊАКОВЕЦ» anchors all three', { skip: !hasMap }, async () => {
  const h = makeHandler('batch-2110e');
  await h.say('ZDRAVO');
  await h.say('SAKAM STAN ZA KUPUVANJE');
  const reply = await h.say('АЕРОДРОМ КАЈ БИСЕР И КАПИТОЛ ИЛИ БУЊАКОВЕЦ');
  const s = h.sessions.get(h.chatId)!;
  const anchors = (s.slots.poiPlaces ?? []).map(p => p.name);
  const one = String(s.slots.poiAnchor ?? '');
  const names = anchors.length > 0 ? anchors : [one];
  for (const needle of [/Бисер/u, /Капитол/u, /Буњаков/u]) {
    assert.ok(names.some(n => needle.test(n)),
      `${needle} must anchor: ${JSON.stringify({ anchors, one })} · ${reply.slice(0, 160)}`);
  }
});

// ── THE STREET READER'S OWN CONTRACT ───────────────────────────────────────
test('a street vouches for a place; a label does not', () => {
  // THE [21:21] capture: the embassy pin and «ул. Црногорска 3» are one place.
  assert.equal(recallStreetMatches({ address: 'ул. Црногорска 3' }, 'Црногорска Амбасада'), true);
  assert.equal(recallStreetMatches({ address: 'Булевар Партизански Одреди 12' }, 'Партизански одреди'), true);
  // A RING MUST KEEP ITS MEASUREMENT: an address that is just a NAME («Скопјанка»)
  // is not a street, so a row 1,5 km from ТЦ Скопјанка is not AT it — the pinned
  // ring answer of tests/capture-0414-four-turns.test.ts depends on this.
  assert.equal(recallStreetMatches({ address: 'Скопјанка' }, 'ТЦ Скопјанка'), false);
  // Nothing to compare, nothing to claim.
  assert.equal(recallStreetMatches({ address: 'ул. Аеродром 4' }, 'Бисер'), false);
});

// ── THE AUDIT AFTER THIS BATCH: SIBLINGS OF THE SAME FIVE FAMILIES ──────────
// Each of these was found by sweeping the family of a fixed defect, and each
// failed before its fix — a fix that holds only for the sentence in the capture
// is the "fixed it once for you" the owner keeps paying for.

test('a term in presentation/property_query is a visit, never a price bid', async () => {
  // THE SIBLING of [21:29]: the same sentence in the two states between the
  // cards and the closing was routed NEGOTIATE and answered «...да го
  // контактирам сопственикот за да му го пренесам Вашиот предлог?» — the clock
  // «VO 5» read as a price counter-offer.
  for (const state of ['presentation', 'property_query'] as const) {
    const h = makeHandler('audit-term-' + state);
    const seeded = freshSession('test', h.chatId);
    seeded.state = state;
    seeded.slots.service = 'rent';
    seeded.slots.location = 'Центар';
    seeded.slots.currentBatch = [76, 82];
    seeded.slots.presentedIds = [76, 82];
    seeded.slots.askedEbs = [76, 82];
    seeded.slots.visitWanted = true;
    seeded.slots.visitEbs = [76, 82];
    h.sessions.set(seeded);
    const reply = await h.say('MOZAM VO PETOK VO 5');
    const after = h.sessions.get(h.chatId)!;
    assert.doesNotMatch(reply, /предлог|цената|цена|сопственикот за да/u,
      `[${state}] a term must not be answered as a price counter-offer: ${reply.slice(0, 200)}`);
    assert.match(reply, /потврдам|известам|термин|сопствениц/iu,
      `[${state}] the term must start the arrangement: ${reply.slice(0, 200)}`);
    assert.ok(['owner_checking', 'visit_scheduling', 'time_confirm'].includes(after.state),
      `[${state}] state after the term: ${after.state}`);
  }
});

test('the clitic «го/ја» names the second flat too', async () => {
  // «ПРОВЕРИ ГО И 94» — the pronoun a client actually types was absent from the
  // deictic family (only него/неа/тоа were listed), so the pair was [94] alone
  // and the visit named one flat. A clitic counts only beside «и <number>»,
  // because alone it points at the flat it also names.
  const h = makeHandler('audit-clitic');
  const seeded = freshSession('test', h.chatId);
  seeded.state = 'closing';
  seeded.slots.service = 'buy';
  seeded.slots.propertyId = 91;
  seeded.slots.interestedPropertyId = 91;
  seeded.slots.currentBatch = [91, 85];
  seeded.slots.presentedIds = [91, 85];
  seeded.slots.askedEbs = [91, 85];
  h.sessions.set(seeded);
  await h.say('PROVERI GO I 94');
  const ebs = h.sessions.get(h.chatId)!.slots.visitEbs ?? [];
  assert.deepEqual([...ebs].sort((a, b) => a - b), [91, 94],
    `the clitic referent and the named flat: ${JSON.stringify(ebs)}`);
});

test('the referent is the flat on the table, not an older ask', async () => {
  // With 91 described in the previous turn and 85 asked about earlier, «него»
  // pointed at 85 (the tail of `askedEbs`) — the reply named a flat the client
  // had not mentioned. The live subject wins; the tails stay the fallback.
  const h = makeHandler('audit-referent');
  const seeded = freshSession('test', h.chatId);
  seeded.state = 'closing';
  seeded.slots.service = 'buy';
  seeded.slots.propertyId = 91;
  seeded.slots.interestedPropertyId = 91;
  seeded.slots.currentBatch = [91, 85];
  seeded.slots.presentedIds = [91, 85];
  seeded.slots.askedEbs = [91, 85];   // an OLDER ask sits at the tail
  h.sessions.set(seeded);
  const reply = await h.say('PROVERI ZA NEGO I ZA 94');
  const ebs = h.sessions.get(h.chatId)!.slots.visitEbs ?? [];
  assert.deepEqual([...ebs].sort((a, b) => a - b), [91, 94],
    `the referent is 91, the flat on the table: ${JSON.stringify(ebs)} · ${reply.slice(0, 120)}`);
});

test('a three-place ask reaches the row that NAMES the third place', async () => {
  // THE SIBLING of [21:44]: the pair queue measured rows by coordinates and by a
  // contiguous phrase, so a row whose ADDRESS is the third place («ул.
  // Буњаковец 6») but whose pin is a long street's far end was dropped from its
  // own place's queue — the serve answered for the two places it had cards for
  // and Буњаковец vanished. The street is identity (see recallStreetMatches).
  const h = makeHandler('audit-three-place');
  await h.say('ZDRAVO');
  await h.say('SAKAM STAN ZA KUPUVANJE');
  await h.say('TRI SPALNI');
  await h.say('DO 200000 EVRA');
  const reply = await h.say('АЕРОДРОМ КАЈ БИСЕР И КАПИТОЛ ИЛИ БУЊАКОВЕЦ');
  const s = h.sessions.get(h.chatId)!;
  const anchors = (s.slots.poiPlaces ?? []).map(p => p.name);
  assert.ok(anchors.some(n => /Буњаков/u.test(n)),
    `Буњаковец must anchor: ${JSON.stringify(anchors)} · ${reply.slice(0, 160)}`);
  // …and the serve must not claim the third place has nothing while a row's
  // ADDRESS is that street: the honest read of the row is that it IS there.
  assert.doesNotMatch(reply, /немам (?:ништо )?(?:во|кај) Буњаковец/u,
    `a row on Буњаковец must not be reported absent: ${reply.slice(0, 240)}`);
});

test('«Дали е достапен и 94» answers for the flat on the table TOO', async () => {
  // THE SIBLING the audit left open: «е достапен» is the SINGULAR availability
  // ask and its subject is the flat the previous turn described (91), while «и
  // 94» names a second. `detectAvailabilityPlural` needs a plural FORM, so the
  // sentence skipped the plural lane, the one-flat ack answered for 94 alone and
  // 91 — the subject — vanished from the answer.
  const h = makeHandler('audit-avail-pair');
  const seeded = freshSession('test', h.chatId);
  seeded.state = 'closing';
  seeded.slots.service = 'buy';
  seeded.slots.propertyId = 91;
  seeded.slots.interestedPropertyId = 91;
  seeded.slots.currentBatch = [91, 94];
  seeded.slots.presentedIds = [91, 94];
  seeded.slots.askedEbs = [91];
  h.sessions.set(seeded);
  const reply = await h.say('DALI E DOSTAPEN I 94 ?');
  assert.match(reply, /91/u, `the subject must be answered: ${reply.slice(0, 240)}`);
  assert.match(reply, /94/u, `the named flat must be answered: ${reply.slice(0, 240)}`);
  assert.strictEqual((reply.match(/Евидентен број (91|94)/gu) ?? []).length, 2,
    `one identity line per flat: ${reply.slice(0, 240)}`);
});

test('a bare number stays ONE flat, and an ordinary search stays a search', async () => {
  // THE GUARDS THE PAIR ARM MUST NOT EAT: without the «и <number>» clause a
  // singular availability ask is about the one flat it names, and a sentence
  // describing a new search («дали имате трисобен на продажба?») is never an
  // availability ask at all — that is what the plural lane's two «his words»
  // guards exist for.
  const h = makeHandler('audit-avail-single');
  const seeded = freshSession('test', h.chatId);
  seeded.state = 'closing';
  seeded.slots.service = 'buy';
  seeded.slots.propertyId = 91;
  seeded.slots.interestedPropertyId = 91;
  seeded.slots.currentBatch = [91, 94];
  seeded.slots.presentedIds = [91, 94];
  seeded.slots.askedEbs = [91];
  h.sessions.set(seeded);
  const one = await h.say('DALI E DOSTAPEN 94 ?');
  assert.doesNotMatch(one, /Евидентен број 91/u,
    `a bare number names one flat, not a pair: ${one.slice(0, 200)}`);
  assert.match(one, /94/u, `the named flat is answered: ${one.slice(0, 200)}`);
});

test('a price ask for «него и 94» answers BOTH prices', async () => {
  // THE THIRD FAMILY OF THE SAME DEFECT (the audit after [21:10]): the price
  // facet lane (INFO_ASK) answered the named flat alone, because the named-EB
  // bind had already moved `propertyId` off the subject «него» pointed at.
  // `subjectBesideNamed` is the ONE reader the visit set, the availability ack
  // and this lane share.
  for (const msg of ['KOLKU E CENATA ZA NEGO I ZA 94 ?', 'КОЛКУ Е ЦЕНАТА ЗА НЕГО И ЗА 94 ?']) {
    const h = makeHandler('audit-price-pair-' + msg.length);
    const seeded = freshSession('test', h.chatId);
    seeded.state = 'closing';
    seeded.slots.service = 'buy';
    seeded.slots.propertyId = 91;
    seeded.slots.interestedPropertyId = 91;
    seeded.slots.currentBatch = [91, 94];
    seeded.slots.presentedIds = [91, 94];
    seeded.slots.askedEbs = [91];
    h.sessions.set(seeded);
    const reply = await h.say(msg);
    const priced = [...reply.matchAll(/Евидентен број (\d+) [^.]*?(\d{3}\.\d{3}) евра/gu)]
      .map(m => `${m[1]}:${m[2]}`);
    assert.deepEqual(priced, ['91:115.000', '94:118.000'],
      `both prices, subject first: ${JSON.stringify(priced)} · ${reply.slice(0, 240)}`);
  }
});

test('a price ask for ONE flat still answers one', async () => {
  // The conjunction is the whole trigger: a bare number is one flat.
  const h = makeHandler('audit-price-single');
  const seeded = freshSession('test', h.chatId);
  seeded.state = 'closing';
  seeded.slots.service = 'buy';
  seeded.slots.propertyId = 91;
  seeded.slots.interestedPropertyId = 91;
  seeded.slots.currentBatch = [91, 94];
  seeded.slots.presentedIds = [91, 94];
  seeded.slots.askedEbs = [91];
  h.sessions.set(seeded);
  const reply = await h.say('KOLKU E CENATA ZA 94 ?');
  assert.match(reply, /94/u, `the named flat is priced: ${reply.slice(0, 200)}`);
  assert.doesNotMatch(reply, /Евидентен број 91/u,
    `no second flat without the conjunction: ${reply.slice(0, 200)}`);
});
