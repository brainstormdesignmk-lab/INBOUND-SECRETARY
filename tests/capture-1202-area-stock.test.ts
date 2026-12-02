/**
 * THE [12:02] LIVE CAPTURE — an undecided market and a zero-match area question.
 *
 *   [12:02] DOBAR DEN
 *   [12:02] VIDI , MOZDA KJE KUPAM , MOZDA KJE IZNAJMAM , ZAVISI
 *           DUKJAN MI TREBA ZA PRODAVNICA SO BELA TEHNIKA
 *   [12:03] PA POGOLEMO NESTO MI TREBA , OKOLU 100 KVADRATI
 *           DO 1500 EVRA
 *           CENTAR
 *           → «нема деловни простори од 100 м² до 1.500.000 евра во Центар»  ✗
 *   [12:04] A KAZI MI STO IMATE VO CENTAR ?      → the SAME sentence, word for word  ✗
 *   [12:04] SO KAKVA KVADRATURA IMA ?            → the same sentence again  ✗
 *
 * Four rules were broken, and each one has its own pin below:
 *
 *  1. BOTH MARKETS, UNDECIDED. «MOZDA KJE KUPAM, MOZDA KJE IZNAJMAM, ZAVISI»
 *     names both markets and says he has not chosen. The detector only knew the
 *     conjunctive sentence forms, so the buy word won by ORDER: the search was
 *     pinned to sale and every later sentence followed it.
 *
 *  2. A SMALL EURO CAP IS NOT ALWAYS THOUSANDS. With the search pinned to buy,
 *     `applyPurchaseMagnitude` read «DO 1500 EVRA» as a 1.500.000 € purchase cap
 *     (the dropped-thousands shorthand). The same words on an UNDECIDED market
 *     are exactly what they say — a dual search keeps the literal figure, and
 *     the rent leg of the feed (500–1.200 € a month in Центар) is inside it.
 *
 *  3. A COMPLETE CRITERIA SET IN DISCOVERY IS A SERVE. The м² + price + area
 *     answer completed the funnel in the intent→discovery transition, where the
 *     ask branch is gated on `!slotsComplete` and the presentation branch is
 *     keyed on `next` — nothing claimed the turn and the responder's generic
 *     discovery ask went out («Во ред, ги забележав Вашите критериуми»).
 *
 *  4. A STOCK QUESTION OVER AN EMPTY SET IS ANSWERED WITH THE STOCK. «A KAZI MI
 *     STO IMATE VO CENTAR?» / «SO KAKVA KVADRATURA IMA?» ask what EXISTS there,
 *     which the feed can always answer. Both turns repeated the absence
 *     sentence instead — the client asking about the area's stock heard the
 *     failed search again, twice.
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
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';
import { detectBothServices, detectService, detectStockSizeAsk } from '../src/llm/deterministic';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(p => p.id === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[], id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, new FakeProps(rows)),
    responder: new Responder(new FailingLlm(), cfg),
    properties: new FakeProps(rows),
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  const say = async (m: string): Promise<string> => {
    const before = sent.length;
    await handler.handle('test', id, m);
    return sent.slice(before).join('\n');
  };
  return { say, sessions, chatId: id };
}

// ── 1. the undecided market is BOTH ─────────────────────────────────────────

test('[12:02] a market named twice with a hedge is BOTH, in every spelling and order', () => {
  for (const text of [
    'VIDI , MOZDA KJE KUPAM , MOZDA KJE IZNAJMAM , ZAVISI',
    'mozda kje kupam mozda kje iznajmam zavisi',
    'МОЖЕБИ ЌЕ КУПАМ, МОЖЕБИ ЌЕ ИЗНАЈМАМ, ЗАВИСИ',
    'MOZDA KUPAM MOZDA KIRIJAM',
    'MOZDA KE KUPAM MOZDA KE IZNAJMAM',
    'NE ZNAM DALI DA KUPAM ILI DA IZNAJMAM',
    'Не знам дали да купам или да изнајмам',
    'NE SUM SE ODLUCIL DALI DA KUPAM ILI IZNAJMAM',
    'KJE VIDIME DALI KJE KUPAM ILI KJE IZNAJMAM',
    'MOZE DA GO IZNAJMAM , A AKO IMA DOBRA CENA MOZE I DA KUPAM', // already knew this one
  ]) {
    assert.equal(detectBothServices(text), true, `both markets must be read: ${text}`);
  }
  // A QUESTION ABOUT THE PROPERTY'S MARKET IS NOT AN INTENTION: «DALI E ZA
  // KUPUVANJE ILI IZNAJMUVANJE?» names the market NOUNS (a card is for sale or
  // to let) and must never reopen a settled search — the read is first-person
  // verbs only.
  for (const text of ['DALI E ZA KUPUVANJE ILI IZNAJMUVANJE ?', 'DALI E ZA KIRIJA ILI PRODAZBA ?']) {
    assert.equal(detectBothServices(text), false, `a market question is not an undecided market: ${text}`);
  }
  // A single market with the same hedge stays a single market.
  for (const text of ['MOZDA KJE KUPAM STAN', 'MOZDA KJE IZNAJMAM', 'SAKAM DA KUPAM', 'MOZDA KJE KUPAM , ZAVISI']) {
    assert.equal(detectBothServices(text), false, `one market is ONE market: ${text}`);
    assert.equal(detectService(text), text.toUpperCase().includes('IZNAJM') || /ИЗНАЈМ/u.test(text) ? 'rent' : 'buy');
  }
});

// ── 2. the live feed's own shape ────────────────────────────────────────────
// Every деловен простор row in the live feed is offered for RENT in Центар;
// nothing is for sale. That is exactly the segment the client's «maybe buy»
// leg has to hear about, and the rent leg has to serve.
const BIZ: Property[] = [
  { eb: 59, id: 59, location: 'Центар', address: 'Палома Бјанка', price: 950, service: 'rent', business: true, sqm: 105, size: '105 м²' } as Property,
  { eb: 57, id: 57, location: 'Центар', address: 'Строг Центар', price: 1000, service: 'rent', business: true, sqm: 80, size: '80 м²' } as Property,
  { eb: 56, id: 56, location: 'Центар', address: 'Центар', price: 500, service: 'rent', business: true, sqm: 40, size: '40 м²' } as Property,
  { eb: 42, id: 42, location: 'Центар', address: 'Католичка', price: 1000, service: 'rent', business: true, sqm: 126, size: '126 м²' } as Property,
  // A flat, to prove the category lock still holds.
  { eb: 66, id: 66, location: 'Центар', address: 'Рузвелтова', price: 137000, service: 'buy', bedrooms: 3, sqm: 79, size: '79 м²' } as Property,
];

test('[12:02] the undecided business search keeps «1500 ЕВРА» literal and serves the rent leg', async () => {
  const { say, sessions, chatId } = makeHandler(BIZ, 'live-1202');
  await say('DOBAR DEN');
  const askSpecs = await say('VIDI , MOZDA KJE KUPAM , MOZDA KJE IZNAJMAM , ZAVISI\nDUKJAN MI TREBA ZA PRODAVNICA SO BELA TEHNIKA');
  const s1 = sessions.get(chatId)!;
  assert.equal(s1.slots.dualService, true, `both markets stay open: ${JSON.stringify(s1.slots)}`);
  assert.equal(s1.slots.business, true, 'the category is on file');
  assert.equal(s1.slots.service, undefined, 'no single service is pinned from word order');
  // The LOCATION is the first thing missing — and that is the honest order:
  // this message names no place at all («SO BELA TEHNIKA» is the shop's stock,
  // not a geography). It used to jump straight to м²/price because the comma
  // list bound «VIDI» to a bar in Карпош III (the place-clause defect), so the
  // area slot was silently filled with a district the client never named.
  // What matters here is that the ask is a DISCOVERY question for the деловен
  // простор and never a bedroom count (the category has no bedrooms).
  assert.match(askSpecs, /локација|дел од градот|населба/iu,
    `a business ask with no place must ask where: ${askSpecs}`);
  assert.doesNotMatch(askSpecs, /спални/iu, `a деловен простор has no bedrooms: ${askSpecs}`);

  const served = await say('PA POGOLEMO NESTO MI TREBA , OKOLU 100 KVADRATI\nDO 1500 EVRA\nCENTAR');
  const s2 = sessions.get(chatId)!;
  assert.equal(s2.slots.budget, '1500',
    `the cap is what he typed — the dropped-thousands rule is a BUY-only read: ${JSON.stringify(s2.slots)}`);
  assert.doesNotMatch(served, /1\.500\.000|1500000/u, `never a purchase-sized cap out of «DO 1500 EVRA»: ${served}`);
  // The rent leg of the area is served, and the empty sale leg is SAID (never
  // silently swapped for the other one, the [23:10] contract).
  assert.match(served, /Евидентен број (?:59|42|57|56)/u, `the area's business stock is served: ${served}`);
  assert.match(served, /немам[^.]*за купување/iu, `the empty buy leg is named: ${served}`);
  assert.doesNotMatch(served, /ги забележав Вашите критериуми/iu,
    `a complete criteria set is a SERVE, never the spec sheet: ${served}`);
  assert.doesNotMatch(served, /Евидентен број 66/u, `a flat never rides a business ask: ${served}`);
});

// ── 3. a zero match is followed by the AREA'S OWN STOCK ─────────────────────
// The area holds two business rentals, both outside the client's 800 € cap.
const TIGHT: Property[] = [
  { eb: 301, id: 301, location: 'Центар', address: 'Ул. А', price: 2000, service: 'rent', business: true, sqm: 60, size: '60 м²' } as Property,
  { eb: 302, id: 302, location: 'Центар', address: 'Ул. Б', price: 2500, service: 'rent', business: true, sqm: 90, size: '90 м²' } as Property,
];

test('[12:02] «ШТО ИМАТЕ ВО ЦЕНТАР?» over a zero match lists the area, with its sizes', async () => {
  const { say, sessions, chatId } = makeHandler(TIGHT, 'area-stock-1202');
  await say('ZDRAVO');
  await say('BARAM DUKJAN VO CENTAR');
  await say('IZNAJMUVANJE');
  const empty = await say('OKOLU 100 M2 DO 800 EVRA');
  assert.match(empty, /Моментално во системот нема/iu, `the honest absence first: ${empty}`);

  const listed = await say('A KAZI MI STO IMATE VO CENTAR ?');
  assert.doesNotMatch(listed, /Моментално во системот нема/iu,
    `the area-stock question is never the absence sentence again: ${listed}`);
  assert.match(listed, /Евидентен број 301/u, `the area's own row is listed: ${listed}`);
  assert.match(listed, /Евидентен број 302/u, `both rows of the area are listed: ${listed}`);
  assert.match(listed, /60 м²/u, `every listed row carries its size: ${listed}`);
  assert.match(listed, /90 м²/u, `every listed row carries its size: ${listed}`);
  assert.match(listed, /2\.000 евра/u, `and its price: ${listed}`);
  // They stand OUTSIDE his cap — the reply must never claim they fit.
  assert.doesNotMatch(listed, /одговараат на сите Ваши барања|во целост/iu,
    `no false fitness claim over rows above his cap: ${listed}`);
  assert.match(listed, /Дали/u, `one question keeps the funnel moving: ${listed}`);
  const s = sessions.get(chatId)!;
  assert.deepEqual(s.slots.currentBatch, [301, 302], 'the listed rows are the batch on the table');
});

test('[12:02] «СО КАКВА КВАДРАТУРА ИМА?» is answered with the sizes, not «нема»', async () => {
  const { say } = makeHandler(TIGHT, 'area-size-1202');
  await say('ZDRAVO');
  await say('BARAM DUKJAN VO CENTAR');
  await say('IZNAJMUVANJE');
  await say('OKOLU 100 M2 DO 800 EVRA');
  await say('A KAZI MI STO IMATE VO CENTAR ?');
  const answer = await say('SO KAKVA KVADRATURA IMA ?');
  assert.doesNotMatch(answer, /Моментално во системот нема/iu,
    `the size of the stock is a fact, not an absence: ${answer}`);
  assert.match(answer, /60 м²/u, `the stock's own size is named: ${answer}`);
  assert.match(answer, /90 м²/u, `every shown row's size is named: ${answer}`);
});

test('[12:02] the stock-size question speaks both scripts and both word orders', () => {
  for (const text of [
    'SO KAKVA KVADRATURA IMA ?',
    'СО КАКВА КВАДРАТУРА ИМА ?',
    'KAKVA KVADRATURA IMATE?',
    'КОЛКУ КВАДРАТИ ИМАТЕ ?',
    'Кажете ми колку квадрати имате',
    'со каква површина располагате',
  ]) {
    assert.equal(detectStockSizeAsk(text), true, `the size question must fire: ${text}`);
  }
  for (const text of ['SAKAM DA KUPAM', 'DO 1500 EVRA', 'KADE E STANOT?', 'STO IMATE VO CENTAR ?']) {
    assert.equal(detectStockSizeAsk(text), false, `not a size question: ${text}`);
  }
});
