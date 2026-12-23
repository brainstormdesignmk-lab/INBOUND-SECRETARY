/**
 * THE [16:44]–[17:00] TUI BURST (2026-11-30, the owner's report) — four
 * defects in one conversation, all pinned here with the live feed's own shapes:
 *
 *   [16:44] НАЈДИ МИ НЕШТО СО ДВЕ ИЛИ ТРИ СПАЛНИ ДО 2000Е ЗА КВАДРАТ КАЈ
 *           ЛЕПТОКАРИЈА ИЛИ КАПИТОЛ
 *   [16:44] ЛИНА: … Околу ТЦ Лептокарија во моментов немам ништо што одговара
 *                  на овие критериуми … Уште 2 станови одговараат на барањето
 *                  — кажете „уште“ и ги покажувам.
 *   [16:45] ПОКАЖИ ГИ И ОСТАНАТИТЕ
 *   [16:51] ЛИНА: Во моментов тоа се сите достапни опции …   ← said «none»
 *   [16:58] SO KOJA CENA SE OKOLU LEPTOKARIJA STANOVITE ?   → 1.986–2.296 €/m²
 *   [16:59] KOJ TI E ZA 1986 E ZA M2 ?                      → EB 73, 1.944 (Ново Лисиче)
 *   [17:00] NA KOLKAVO RASTOJANIE E OD LEPTOKARIJA ?        → 6,7 km (Ново Лисиче)
 *
 *  1. THE COPIES: the remainder is a QUESTION («Дали би сакале…?»), never a
 *     command word the client must repeat back; its shapes rotate.
 *  2. THE PROMISE IS HONOURED: «покажи ги и останатите» and a bare YES to the
 *     offer serve exactly the rows the note counted — two were promised, two go
 *     out, never «ги исцрпивме сите» over a live ladder.
 *  3. THE PLACE IS NEVER CALLED EMPTY OVER STOCK THAT STANDS IN IT: EB 54 (the
 *     2-room flat 300 m from ТЦ Лептокарија) is NAMED in the pair opener, with
 *     its distance, and offered — the owner's «she said she has no properties
 *     near Лептокарија» while that flat sat in the feed.
 *  4. THE FIGURE NAMES ITS ROW: «кој ти е за 1.986 евра за м²?» is EB 54 (the
 *     band's own row), and the distance question that follows measures THAT
 *     flat — not a Ново Лисиче row 6,7 km away («NON SENCE»).
 *
 * The integers and pins are the live feed's: EB 54 = Карпош III, 2-собен,
 * 35 м², 69.500 € (1.986 €/m²), 42.0062/21.4; EB 88 = Аеродром, 3-собен,
 * 68 м², 133.000 €, 41.9884/21.4633 (380 m from Капитол).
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
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { detectShowRemaining } from '../src/llm/deterministic';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { BankStore } from '../src/store/bank';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

/** The live feed's rows around the mall and the mall's own radius. */
const ROWS: Property[] = [
  { eb: 54, id: 54, location: 'Карпош III', address: 'Роберт Кох 3', price: 69500, bedrooms: 2, sqm: 35, size: '35 м²', service: 'buy', lat: 42.0062, lon: 21.4 },
  { eb: 48, id: 48, location: 'Карпош III', address: 'Руските Згради', price: 250, bedrooms: 3, sqm: 70, size: '70 м²', service: 'rent', lat: 42.0018, lon: 21.3925 },
  { eb: 52, id: 52, location: 'Козле', address: 'Козле 1', price: 167600, bedrooms: 3, sqm: 73, size: '73 м²', service: 'buy', lat: 41.9957, lon: 21.3928 },
  { eb: 82, id: 82, location: 'Аеродром', address: 'Јане Сандански 35', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy', lat: 41.9882, lon: 21.4665 },
  { eb: 88, id: 88, location: 'Аеродром', address: 'Јане Сандански 25 - 17', price: 133000, bedrooms: 3, sqm: 68, size: '68 м²', service: 'buy', lat: 41.9884, lon: 21.4633 },
  { eb: 85, id: 85, location: 'Ново Лисиче', address: 'АСНОМ 150', price: 133000, bedrooms: 3, sqm: 100, size: '100 м²', service: 'buy', lat: 41.9890, lon: 21.4730 },
  { eb: 73, id: 73, location: 'Ново Лисиче', address: 'АСНОМ 156', price: 140000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: 41.9858, lon: 21.4783 },
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[] = ROWS) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  async locations(): Promise<string[]> { return [...new Set(this.rows.map(r => r.location ?? '').filter(Boolean))]; }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[] = ROWS, chatId = 'near-miss') {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions, bank: new BankStore(db),
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
    enrichment: new EnrichmentStore(db),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId, handler };
}

const LEPTO = 'НАЈДИ МИ НЕШТО СО ДВЕ ИЛИ ТРИ СПАЛНИ ДО 2000Е ЗА КВАДРАТ КАЈ ЛЕПТОКАРИЈА ИЛИ КАПИТОЛ';

test('[16:44] the offer\'s yes is the WHOLE message, never a sentence with its own intent', () => {
  // The gate at the router is `moreOfferPending`, but the detector is what the
  // MORE_STOCK/SHOW_PENDING lanes trust, so it must answer only for answers:
  // «SAKAM DA JA VIDAM» (the visit interest) is a sentence with its own verb,
  // and the price-shy suite caught it being read as «show me the rest» while
  // a remainder was armed — the visit lane lost the turn.
  for (const yes of ['ДА', 'da', 'може', 'да, покажи', 'ПОКАЖИ ГИ', 'покажи ги и останатите',
    'ПРОДОЛЖИ СО ЛИСТАТА', 'дај ги сите', 'DA, POKAZI GI']) {
    assert.equal(detectShowRemaining(yes), true, `the offer\'s yes must fire: ${yes}`);
  }
  for (const other of ['sakam da ja vidam', 'сакам да ја видам', 'ДА, САКАМ ДА ЈА ВИДАМ',
    'kolku e cenata', 'DA, DO 80.000 EVRA', 'sakam da kupam stan vo centar']) {
    assert.equal(detectShowRemaining(other), false, `not the offer\'s yes: ${other}`);
  }
});

test('[16:44] the remainder is a QUESTION with the owner\'s wording, never «кажете „уште“»', async () => {
  // THE FIELD TURN: the count is stated, but the ONE question belongs to the
  // near-miss offer (one question per message — see the next test's sibling).
  const field = makeHandler();
  const reply = await field.say(LEPTO);
  assert.doesNotMatch(reply, /кажете „уште“/u,
    `the client is never taught a command word: ${reply}`);
  assert.match(reply, /Има уште \d+ станови кои одговараат на Вашите барања\./u,
    `the remaining stock is still stated: ${reply}`);
  // ONE OFFER, not two: the card closer («Дали некој од овие…?») is the
  // template's own line, but the REMAINDER offer must not be asked on the same
  // turn the near-miss is offered over.
  assert.match(reply, /Дали сакате да Ви го покажам\?/u, `the near-miss is offered: ${reply}`);
  assert.doesNotMatch(reply, /Дали би сакале|Дали да Ви (?:го|ја|ги) (?:покажам|презентирам|видите)/u,
    `the remainder is not asked a second time: ${reply}`);

  // THE PLAIN TURN (no near-miss competing): a count plus one of the four
  // rotating yes/no shapes (the owner's «DALI BI SAKALE …» / «DALI DA …»).
  const rows: Property[] = [
    { eb: 101, id: 101, location: 'Центар', address: 'Ул. А 1', price: 100000, bedrooms: 2, sqm: 52, service: 'buy' },
    { eb: 102, id: 102, location: 'Центар', address: 'Ул. Б 2', price: 105000, bedrooms: 2, sqm: 55, service: 'buy' },
    { eb: 103, id: 103, location: 'Центар', address: 'Ул. В 3', price: 110000, bedrooms: 2, sqm: 58, service: 'buy' },
    { eb: 104, id: 104, location: 'Центар', address: 'Ул. Г 4', price: 115000, bedrooms: 2, sqm: 60, service: 'buy' },
  ];
  const plain = makeHandler(rows, 'remainder-copy');
  let plainReply = await plain.say('БАРАМ ДВОСОБЕН СТАН ВО ЦЕНТАР ЗА КУПУВАЊЕ ДО 200 000 ЕВРА');
  for (const answer of ['ДО 200 000 ЕВРА', 'СЕ ЕДНО КОЛКУ СОБИ']) {
    if ((plain.sessions.get('remainder-copy')!.slots.currentBatch?.length ?? 0) >= 2) break;
    plainReply = await plain.say(answer);
  }
  assert.match(plainReply, /Има уште 2 станови кои одговараат на Вашите барања\./u,
    `the remainder is stated: ${plainReply}`);
  assert.match(plainReply, /Дали (?:би сакале|да Ви)/u, `asked, not instructed: ${plainReply}`);
  assert.match(plainReply, /\?$/u, `the offer ends with a question: ${plainReply}`);
});

test('[16:45] «ПОКАЖИ ГИ И ОСТАНАТИТЕ» serves the rows the note promised — never «ги исцрпивме сите»', async () => {
  const { say, sessions, chatId } = makeHandler();
  const pair = await say(LEPTO);
  const s = sessions.get(chatId)!;
  const first = (s.slots.currentBatch ?? []).slice();
  assert.equal(first.length, 2, `a pair is on the table: ${JSON.stringify(first)}`);
  // The note counted the ladder's own remainder (2 here: EB 85 and 73).
  assert.match(pair, /Има уште 2 станови/u, `two more are promised: ${pair}`);

  const next = await say('ПОКАЖИ ГИ И ОСТАНАТИТЕ');
  const after = sessions.get(chatId)!;
  assert.match(next, /Евидентен број/u, `the promise is honoured: ${next}`);
  assert.doesNotMatch(next, /тие се сите|исцрпив|ги погледнавме сите/iu,
    `never «none» over a live ladder: ${next}`);
  assert.equal(after.slots.currentBatch?.length, 2, `two more are served: ${next}`);
  for (const id of after.slots.currentBatch ?? []) {
    assert.ok(!first.includes(id), `EB ${id} was already served: ${next}`);
  }
});

test('[16:44] a bare «ДА» to two pending questions clarifies, then the explicit show serves the next pair', async () => {
  // Four two-bedroom flats: the pair leaves two on the ladder, so the offer is
  // live and a bare yes has a referent. (No place, so no near-miss question
  // competes for the same «да».)
  // APPROVED INCIDENT A CONTRACT: the presentation reply asks TWO questions
  // (the viewing closer + the remainder offer), so a bare «ДА» is ambiguous
  // and must clarify without executing; the explicit «ПОКАЖИ ГИ» then serves
  // the promised pair. (The old expectation pinned the pre-fix behaviour of
  // silently choosing the remainder on a bare yes.)
  const rows: Property[] = [
    { eb: 101, id: 101, location: 'Центар', address: 'Ул. А 1', price: 100000, bedrooms: 2, sqm: 52, service: 'buy' },
    { eb: 102, id: 102, location: 'Центар', address: 'Ул. Б 2', price: 105000, bedrooms: 2, sqm: 55, service: 'buy' },
    { eb: 103, id: 103, location: 'Центар', address: 'Ул. В 3', price: 110000, bedrooms: 2, sqm: 58, service: 'buy' },
    { eb: 104, id: 104, location: 'Центар', address: 'Ул. Г 4', price: 115000, bedrooms: 2, sqm: 60, service: 'buy' },
  ];
  const { say, sessions, chatId } = makeHandler(rows, 'remainder-yes');
  let reply = await say('БАРАМ ДВОСОБЕН СТАН ВО ЦЕНТАР ЗА КУПУВАЊЕ ДО 200 000 ЕВРА');
  for (const answer of ['ДО 200 000 ЕВРА', 'СЕ ЕДНО КОЛКУ СОБИ']) {
    if ((sessions.get(chatId)!.slots.currentBatch?.length ?? 0) >= 2) break;
    reply = await say(answer);
  }
  assert.match(reply, /Има уште \d+ станови/u, `the offer is live: ${reply}`);
  const first = sessions.get(chatId)!.slots.currentBatch ?? [];
  const clarify = await say('ДА');
  assert.match(clarify, /посет|закаж/iu, `the ambiguous yes names the viewing option: ${clarify}`);
  assert.match(clarify, /следните (?:две|два)|покажам/iu, `the ambiguous yes names the next-pair option: ${clarify}`);
  assert.equal((clarify.match(/\?/gu) ?? []).length, 1, `one clarification question: ${clarify}`);
  assert.deepEqual(sessions.get(chatId)!.slots.currentBatch, first, 'the ambiguous yes executes nothing');
  const next = await say('ПОКАЖИ ГИ');
  const batch = sessions.get(chatId)!.slots.currentBatch ?? [];
  assert.equal(batch.length, 2, `the explicit show serves the promised pair: ${next}`);
  for (const id of batch) assert.ok(!first.includes(id), `EB ${id} was already served: ${next}`);
});

test('[16:44] the place is not called empty: EB 54 stands 300 m from ТЦ Лептокарија and is NAMED', async () => {
  const { say, sessions, chatId } = makeHandler();
  const pair = await say(LEPTO);
  assert.match(pair, /Околу ТЦ Лептокарија во моментов немам ништо што одговара на овие критериуми/u,
    `the matching stock is honestly absent: ${pair}`);
  // …but the flat that DOES stand there (outside the room band) is stated with
  // its own distance, its type and a question — never hidden behind the claim.
  assert.match(pair, /а најблиску што имам е двособен стан на (?:3\d0|2\d0) m/u,
    `the near stock is named with its distance: ${pair}`);
  assert.match(pair, /Дали сакате да Ви го покажам\?/u, `and offered: ${pair}`);
  assert.deepEqual(sessions.get(chatId)!.slots.pendingOffer, { kind: 'show', eb: 54 },
    'the offer is a one-turn promise');

  // The yes serves THAT flat, introduced as the near-miss it is.
  const shown = await say('ДА');
  assert.match(shown, /Евидентен број 54/u, `the offered flat is served: ${shown}`);
  assert.match(shown, /не одговара на сите Ваши критериуми/u,
    `and never claims to fit: ${shown}`);
  assert.deepEqual(sessions.get(chatId)!.slots.currentBatch, [54]);
});

test('[16:44] the single-place lane makes the SAME offer the pair makes', async () => {
  // The same search with ONE place: the last-resort guard (a measured row is
  // never denied) used to shove EB 54 onto the screen — with the false claim
  // «одговара на Вашите критериуми» (the 2-room flat is outside the 3–4-room
  // band). It now names it and asks, exactly like the pair's opener.
  const { say, sessions, chatId } = makeHandler(ROWS, 'single-place');
  const reply = await say('НАЈДИ МИ НЕШТО СО ДВЕ ИЛИ ТРИ СПАЛНИ ДО 2000Е ЗА КВАДРАТ КАЈ ЛЕПТОКАРИЈА');
  assert.match(reply, /немам ништо што одговара на овие критериуми/u, `the claim is honest: ${reply}`);
  assert.match(reply, /а најблиску што имам е двособен стан на (?:3\d0|2\d0) m/u,
    `the near row is named with its distance: ${reply}`);
  assert.match(reply, /Дали сакате да Ви го покажам\?/u, `and offered: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 54/u, `no card before the yes: ${reply}`);
  assert.doesNotMatch(reply, /што одговара на Вашите критериуми/u,
    `no false fit claim over an off-criteria row: ${reply}`);
  assert.deepEqual(sessions.get(chatId)!.slots.pendingOffer, { kind: 'show', eb: 54 });

  const shown = await say('ДА');
  assert.match(shown, /Евидентен број 54/u, `the yes serves it: ${shown}`);
  assert.match(shown, /не одговара на сите Ваши критериуми/u, `as the near-miss it is: ${shown}`);
});

test('[19:08] the DRAINED family is an absence claim too, and the transport asks instead', async () => {
  // The sweep: every absence sentence — «Ги исцрпивме сите расположливи
  // недвижности…», «Тоа се сите достапни опции», «немаме повеќе станови» — is
  // re-read at the transport while a row the ring measured is still unshown.
  // Only the offering sentence may leave; a fee/market line is untouched.
  const { handler, sessions, chatId, say } = makeHandler();
  await say('ЗДРАВО'); // a session must exist before the guard has a notebook
  const s = sessions.get(chatId)!;
  const guard = (handler as unknown as {
    withholdFalseAbsence(sess: typeof s, text: string): Promise<string>;
  }).withholdFalseAbsence.bind(handler);

  for (const claim of [
    'Ги исцрпивме сите расположливи недвижности што одговараат на Вашите критериуми во Карпош III.',
    'Тоа се сите достапни опции во моментов.',
    'Во моментов немаме повеќе станови во оваа населба.',
    'Во моментов во системот нема станови до 80.000 евра.',
  ]) {
    // `SessionStore.get` deserialises on every call, so the test mutates ONE
    // object and hands that object back (production always carries the live
    // one).
    const session = sessions.get(chatId)!;
    session.slots.presentedIds = [];
    session.slots.poiAnchor = 'ТЦ Лептокарија';
    session.slots.poiNearestId = 54;
    session.slots.poiNearestM = 340;
    const out = await guard(session, claim);
    assert.match(out, /немам ништо што одговара на овие критериуми/u, `the claim is corrected: ${out}`);
    assert.match(out, /Дали сакате да Ви го покажам\?/u, `and asks instead: ${out}`);
    assert.deepEqual(session.slots.pendingOffer, { kind: 'show', eb: 54 });
  }

  // A SHOWN ROW IS NOT HIDDEN STOCK — the claim stands once he has the card.
  const shown = sessions.get(chatId)!;
  shown.slots.presentedIds = [54];
  const kept = await guard(shown, 'Ги исцрпивме сите расположливи недвижности што одговараат на Вашите критериуми.');
  assert.match(kept, /^Ги исцрпивме/u, `a shown row never resurrects the offer: ${kept}`);

  // The fee copy is NOT an absence claim.
  const feeSession = sessions.get(chatId)!;
  feeSession.slots.presentedIds = [];
  const fee = 'Како купувач не плаќате провизија, единствениот трошок е 500 денари за посета.';
  assert.equal(await guard(feeSession, fee), fee, 'fee copy passes untouched');
});

test('[16:58] the band figure names its row, and the distance question measures THAT flat', async () => {
  const { say, sessions, chatId } = makeHandler();
  await say(LEPTO);
  await say('ПОКАЖИ ГИ И ОСТАНАТИТЕ');
  const band = await say('SO KOJA CENA SE OKOLU LEPTOKARIJA STANOVITE ?');
  // EB 54 = 69.500 / 35 = 1.986; EB 52 = 167.600 / 73 = 2.296. The band is
  // those rows, not the cards on the table (which are 1.4xx–1.9xx).
  assert.match(band, /1\.986/u, `the band quotes the mall's own rows: ${band}`);
  assert.match(band, /2\.296/u, `the band's top is a real row too: ${band}`);

  const which = await say('KOJ TI E ZA 1986 E ZA M2 ?');
  assert.match(which, /Евидентен број 54/u,
    `the 1.986 €/m² figure is EB 54: ${which}`);
  assert.match(which, /1\.986 евра за м²/u, `with its own rate: ${which}`);
  assert.doesNotMatch(which, /Евидентен број 73/u,
    `never another flat's rate: ${which}`);
  assert.equal(sessions.get(chatId)!.slots.propertyId, 54,
    'the flat the figure names is the one under discussion');

  const dist = await say('NA KOLKAVO RASTOJANIE E OD LEPTOKARIJA ?');
  assert.match(dist, /Евидентен број 54/u, `the distance is about EB 54: ${dist}`);
  assert.match(dist, /Карпош III/u, `its own naselba: ${dist}`);
  assert.doesNotMatch(dist, /Ново Лисиче|6,\d/u,
    `never the Ново Лисиче row 6,7 km away (the field's «NON SENCE»): ${dist}`);
});
