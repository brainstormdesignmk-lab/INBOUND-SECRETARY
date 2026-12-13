/**
 * THE [08:46]–[08:48] CAPTURE, PINNED AT THE STREET READER — NOT THE SENTENCE.
 *
 * The live feed's row is `Рузвелтова 51 2-10` (EB 66, 137.000 €, 3 rooms, buy,
 * filed under Центар (населба)). The shared predicate `recallStreetMatches`
 * answered FALSE for it: `hasStreetForm` only knew addresses with an «Ул./Бул.»
 * prefix, which the feed does not write. That one false answer is why every
 * street shape failed at once — the street's area (`namedStreet`), the pair's
 * street leg, the pool union and the street recall all read the same predicate.
 * The tests below therefore (a) drive the ACTUAL feed address, not a synthetic
 * «Ул. Рузвелтова», and (b) sweep the client's message variants through the
 * real handler, so a new phrasing cannot reopen the family.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import {
  PropertyService, Property, locMatches, recallStreetMatches, hasStreetForm,
} from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

// THE LIVE FEED'S OWN SHAPES (probed 2026-12-10): EB 66 is ON Рузвелтова,
// written WITHOUT the «Ул.» prefix; EB 78 is the flat near Пазарче Буњаковец
// (Капиштец); EB 51 is a Водно row kilometres from both.
const ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Капиштец', address: 'Народен Фронт 23', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 41.9933, lon: 21.417 },
  { eb: 66, id: 66, location: 'Центар (населба)', address: 'Рузвелтова 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 41.9991208, lon: 21.4130556 },
  { eb: 51, id: 51, location: 'Водно', address: 'Мајка Тереза 60', price: 99000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', lat: 41.9884, lon: 21.4177 },
];

function makeHandler(rows: Property[], id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', id, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId: id };
}

const hasMap = map.available;

// ── THE READER'S OWN CONTRACT: IDENTITY, NOT A SPELLING PREFIX ──────────────
test('the feed address forms are street identity; a bare label is not', () => {
  // The rows the feed actually writes: name + house number, no «Ул.».
  assert.equal(recallStreetMatches({ address: 'Рузвелтова 51 2-10' }, 'Рузвелтова'), true);
  assert.equal(recallStreetMatches({ address: 'Народен Фронт 23' }, 'Народен Фронт'), true);
  assert.equal(recallStreetMatches({ address: 'Владимир Назор бр.26-2' }, 'Владимир Назор'), true);
  // The same identity survives the synthetic prefix shape too.
  assert.equal(recallStreetMatches({ address: 'Ул. Рузвелтова 20' }, 'Рузвелтова'), true);
  // A row whose address IS the named bare street is that street (bare feed
  // addresses exist: «Партенија», «Јане Сандански»).
  assert.equal(recallStreetMatches({ address: 'Палома Бјанка' }, 'Палома Бјанка'), true);
  // …while a venue LABEL still is not a street: ТЦ Скопјанка ≠ «Скопјанка».
  assert.equal(recallStreetMatches({ address: 'Скопјанка' }, 'ТЦ Скопјанка'), false);
  assert.equal(hasStreetForm('Рузвелтова 51 2-10'), true);
  assert.equal(hasStreetForm('Народен Фронт 23'), true);
  assert.equal(hasStreetForm('Палома Бјанка'), false);
  assert.equal(hasStreetForm('Скопјанка'), false);
});

// ── EVERY CLIENT SHAPE THAT NAMES A STREET ALONE OR BESIDE A PLACE ──────────
const VARIANTS = [
  'STAN NA RUZVELTOVA',
  'RUZVELTOVA I PAZARCE BUNJAKOVEC',
  'PAZARCE BUNJAKOVEC I RUZVELTOVA',
  'STAN NA RUZVELTOVA ILI KAJ BEVERLI HILS',
  'STAN KAJ BEVERLI HILS ILI NA RUZVELTOVA',
  'SAKAM DA KUPAM STAN NA RUZVELTOVA',
  'NESTO NA RUZVELTOVA',
  'DALI IMATE STAN NA RUZVELTOVA?',
  // THE COLLOQUIAL BOULEVARD NAME (the [10:38] capture): the map holds it as
  // «Булевар Партизански Одреди», so this is a different reader path.
  'PARTIZANSKA ILI KAJ BEVERLI',
  'BEVERLI ILI PARTIZANSKA',
  'STAN NA PARTIZANSKA',
];

test('every street-search message shape records the street and its filing', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  for (const [i, line] of VARIANTS.entries()) {
    const { say, sessions, chatId } = makeHandler(ROWS, `street-variant-${i}`);
    await say('GLEDAV TROSOBEN STAN DA KUPAM');
    await say(line);
    const s = sessions.get(chatId)!;
    assert.match(s.slots.streetAnchor ?? '', /Рузвелт|Партизанск/u,
      `[${line}] the street is on file: ${JSON.stringify(s.slots)}`);
    // Ruzveltova's feed filings name the area; the boulevard crosses three
    // quarters (no consensus) and has no feed stock, so it has no area — the
    // street identity is what every lane keys on.
    if (/Рузвелт/u.test(s.slots.streetAnchor ?? '')) {
      assert.ok(!!s.slots.streetArea && locMatches('Центар', s.slots.streetArea),
        `[${line}] the street's own feed filing is read: ${JSON.stringify(s.slots)}`);
    }
  }
});

test('the list HEAD and the later bare ask both serve the street (the [08:47]/[08:48] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-capture');
  await say('GLEDAV TROSOBEN STAN DA KUPAM');
  await say('RUZVELTOVA I PAZARCE BUNJAKOVEC');
  const ask = await say('NESTO DO 2800E ZA KVADRAT');
  let s = sessions.get(chatId)!;
  assert.ok((s.slots.presentedIds ?? []).includes(66),
    `the flat ON Ruzveltova is served beside the landmark's: ${ask}`);
  assert.ok((s.slots.presentedIds ?? []).includes(78),
    `the landmark's own flat is still served: ${ask}`);
  assert.doesNotMatch(ask, /Евидентен број 51(?!\d)/u,
    `a Водно row answers neither geography: ${ask}`);
  // THE OWNER'S 2026-12-10 RULE: a named street is a LANDMARK-like search
  // geography, named in the serve — never replaced by its neighbourhood. Only
  // the house number stays private.
  assert.match(ask, /Рузвелтова/iu, `the named street is one of the search locations: ${ask}`);

  const reply = await say('NESTO NA RUZVELTOVA ?');
  s = sessions.get(chatId)!;
  // THE OWNER'S 2026-12-11 RULE: a street is a LANDMARK-like geography — the
  // ring is centred on it and its cards are measured from it. The old place
  // anchor (Пазарче) is still retired, but the street REPLACES it as the ring
  // anchor instead of dissolving into its naselba; the ring is a MEASUREMENT
  // and carries no area lock (§4c-ter-2), while the feed filing stays on file.
  assert.equal(s.slots.poiAnchor, 'Рузвелтова',
    `the street is the ring anchor the client moved to: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.location, undefined,
    `the ring does not join the street's naselba: ${JSON.stringify(s.slots)}`);
  assert.ok(!!s.slots.streetArea && locMatches('Центар', s.slots.streetArea),
    `the street's feed filing is read: ${JSON.stringify(s.slots)}`);
  assert.match(reply, /Евидентен број 66/u,
    `the street's own flat answers the street ask: ${reply}`);
  // THE RING IS THE GEOGRAPHY (the owner's 2026-12-11 rule): every flat within
  // 1 km of Рузвелтова is near-by — EB 78 (580 m) legitimately returns with its
  // measured distance. What may never answer a street ask is a row kilometres
  // away (the Водно flat the old landmark's search had served).
  assert.doesNotMatch(reply, /Евидентен број 51(?!\d)/u,
    `a Водно row answers nothing about Рузвелтова: ${reply}`);
  assert.match(reply, /на \d+ m од Рузвелтова/u,
    `every card states its measured distance from the street: ${reply}`);
  assert.doesNotMatch(reply, /цената е важна|Пазарче|во таа населба/iu,
    `a geography question is not answered as a money complaint: ${reply}`);
});

// THE [10:38] CAPTURE: the client answered the funnel with the STREET FIRST
// («PARTIZANSKA ILI KAJ BEVERLI»). The map holds that boulevard as «Булевар
// Партизански Одреди», so the exact-key street reader found no address rows and
// the pair collapsed to Beverli — the street was never recorded, never served
// and never even mentioned. The shape is a client-named short street form at
// the HEAD of an «или» clause (no preposition), plus the place after «кај».
const PAIR_ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Капиштец', address: 'Народен Фронт 23', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 41.9933, lon: 21.417 },
  { eb: 90, id: 90, location: 'Карпош', address: 'Булевар Партизански Одреди 12', price: 165000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 42.0050, lon: 21.3834 },
  { eb: 51, id: 51, location: 'Водно', address: 'Мајка Тереза 60', price: 99000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', lat: 41.9884, lon: 21.4177 },
];

test('the street at the head of an «или» pair is one of the two answers (the [10:38] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(PAIR_ROWS, 'pair-street-head');
  await say('SAKAM DA KUPAM STAN TROSOBEN');
  const ask = await say('PARTIZANSKA ILI KAJ BEVERLI');
  const s0 = sessions.get(chatId)!;
  assert.match(s0.slots.streetAnchor ?? '', /Партизанск/u,
    `the boulevard is on file from its colloquial name: ${JSON.stringify(s0.slots)}`);
  assert.match(ask, /цена|буџет|износ/iu, `the funnel asks for the missing price: ${ask}`);
  const reply = await say('DO 200000');
  const s = sessions.get(chatId)!;
  assert.ok((s.slots.presentedIds ?? []).includes(90),
    `the flat ON the boulevard is one of the pair: ${reply} / ${s.slots.presentedIds?.join(',')}`);
  assert.ok((s.slots.presentedIds ?? []).includes(78),
    `the flat near Beverli is still the other half: ${JSON.stringify(s.slots)}`);
  assert.ok(!(s.slots.presentedIds ?? []).includes(51),
    `a Vodno row answers neither geography: ${JSON.stringify(s.slots)}`);
  // THE OWNER'S 2026-12-10 RULE: a street with stock is a first-class search
  // location and is NAMED like one (the house number never is).
  assert.match(reply, /Партизанск/iu, `the street side is named when served: ${reply}`);
});

test('an empty street side is SAID, not silently dropped (the [10:38] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // The live feed has no flat on the boulevard right now. The pair still owes
  // the client the truth about the side he named: the old serve named Beverli
  // only, which reads as if «Партизанска» had never been said.
  const { say, sessions, chatId } = makeHandler(ROWS, 'pair-street-empty');
  await say('SAKAM DA KUPAM STAN TROSOBEN');
  await say('PARTIZANSKA ILI KAJ BEVERLI');
  const reply = await say('DO 200000');
  const s = sessions.get(chatId)!;
  assert.match(s.slots.streetAnchor ?? '', /Партизанск/u,
    `the street is on file even with no stock: ${JSON.stringify(s.slots)}`);
  assert.match(reply, /Партизански/iu,
    `the empty street side is named, not skipped: ${reply}`);
  assert.match(reply, /Евидентен број 78/u,
    `the other side of the pair is still served: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 90(?!\d)/u,
    `no card is invented for the empty street: ${reply}`);
});

test('the street on the SECOND side of the «или» is a geography too', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(PAIR_ROWS, 'pair-street-tail');
  await say('SAKAM DA KUPAM STAN TROSOBEN');
  await say('KAJ BEVERLI ILI PARTIZANSKA');
  assert.match(sessions.get(chatId)!.slots.streetAnchor ?? '', /Партизанск/u,
    `the trailing street is read: ${JSON.stringify(sessions.get(chatId)!.slots)}`);
  const reply = await say('DO 200000');
  const s = sessions.get(chatId)!;
  assert.ok((s.slots.presentedIds ?? []).includes(78)
    && (s.slots.presentedIds ?? []).includes(90),
    `both sides of the pair are served: ${reply} / ${s.slots.presentedIds?.join(',')}`);
});

test('an empty street WITH an area is named by the street, not the district', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // Ruzveltova has a feed row (2-room) and one filing area, so its leg is named
  // «Центар (населба)»; the client asks for THREE rooms, so the street side is
  // empty. The absence must name Ruzveltova — «во Центар немам ништо» would be
  // false about the district and would again read as if the street was skipped.
  const rows: Property[] = [
    { eb: 78, id: 78, location: 'Капиштец', address: 'Народен Фронт 23', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 41.9933, lon: 21.417 },
    { eb: 91, id: 91, location: 'Центар (населба)', address: 'Рузвелтова 51 2-10', price: 100000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: 41.9991208, lon: 21.4130556 },
  ];
  const { say, sessions, chatId } = makeHandler(rows, 'pair-street-area-empty');
  await say('SAKAM DA KUPAM STAN TROSOBEN');
  await say('RUZVELTOVA ILI KAJ BEVERLI');
  const s0 = sessions.get(chatId)!;
  assert.ok(!!s0.slots.streetArea && locMatches('Центар', s0.slots.streetArea),
    `the street's filing is its leg name: ${JSON.stringify(s0.slots)}`);
  const reply = await say('DO 200000');
  const s = sessions.get(chatId)!;
  assert.ok((s.slots.presentedIds ?? []).includes(78),
    `the stocked side serves: ${reply}`);
  assert.match(reply, /Рузвелтова/iu,
    `the empty side is named by the STREET: ${reply}`);
  assert.doesNotMatch(reply, /во Центар немам ништо/iu,
    `the district is never called empty over a street leg: ${reply}`);
});

test('a generic word tail never becomes a street (the map fold invents Осло)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // The map's address lookup folds by a consonant skeleton, so the tail of
  // «Универзална Сала» — «SALA» — matched the two rows of a different street,
  // «Осло» in Карпош III. The reader recorded it and the funnel built a pair
  // around a street the client never named (caught by the counted-rooms suite).
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-salafold');
  await say('ZDRAVO SAKAM DA KUPAM STAN OKOLU UNIVERZALNA SALA');
  const s = sessions.get(chatId)!;
  assert.equal(s.slots.streetAnchor, undefined,
    `a skeleton collision is not a street: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.poiAnchor, 'Универзална Сала',
    `the real place is the anchor: ${JSON.stringify(s.slots)}`);
});

test('a later place retires the street geography and its rows', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-then-place');
  await say('GLEDAV TROSOBEN STAN DA KUPAM');
  await say('RUZVELTOVA I PAZARCE BUNJAKOVEC');
  assert.match(sessions.get(chatId)!.slots.streetAnchor ?? '', /Рузвелт/u);
  // The client moves to another place. The old street is no longer the
  // geography, and its flat must not ride the new place's pool (the street
  // union is identity-wide by design — a stale anchor would keep adding it).
  const reply = await say('KAJ BEVERLI HILS');
  const afterMove = sessions.get(chatId)!.slots.streetAnchor;
  assert.equal(afterMove, undefined,
    `a new place retires the street: ${JSON.stringify(sessions.get(chatId)!.slots)}`);
  await say('DO 200000');
  const s = sessions.get(chatId)!;
  assert.ok((s.slots.presentedIds ?? []).includes(78),
    `the new place's flat serves: ${reply} / ${s.slots.presentedIds?.join(',')}`);
  assert.ok(!(s.slots.presentedIds ?? []).includes(66),
    `the old street's flat does not ride the new place: ${JSON.stringify(s.slots)}`);
});

test('a street whose feed rows carry both spellings of one area still has its area', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // The live feed files the same naselba as «Центар» and «Центар (населба)».
  // Counting display strings made the street area-less and cost it the lock.
  const rows: Property[] = [
    { eb: 66, id: 66, location: 'Центар', address: 'Рузвелтова 51 2-10', price: 137000, bedrooms: 2, sqm: 70, size: '70 м²', service: 'buy' },
    { eb: 60, id: 60, location: 'Центар (населба)', address: 'Рузвелтова 77', price: 130000, bedrooms: 2, sqm: 72, size: '72 м²', service: 'buy' },
  ];
  const { say, sessions, chatId } = makeHandler(rows, 'street-spellings');
  await say('SAKAM DA KUPAM STAN NA RUZVELTOVA');
  const s = sessions.get(chatId)!;
  assert.ok(!!s.slots.streetArea && locMatches('Центар', s.slots.streetArea),
    `the two spellings are one area: ${JSON.stringify(s.slots)}`);
  assert.ok(!!s.slots.location && locMatches('Центар', s.slots.location),
    `the street's filing becomes the search lock: ${JSON.stringify(s.slots)}`);
});
