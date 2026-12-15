/**
 * THE [19:56] TUI CAPTURE — «SHE SAYS SHE HAS ONE BUT CAN'T SHOW IT».
 *
 *   [19:55] ЛИНА: «Околу Булевар Партизански Одреди во моментов немам ништо
 *                  што одговара на овие критериуми, а најблиску што имам е
 *                  трисобен стан на 50 m. Дали сакате да Ви го покажам?»
 *   [19:56] КЛИЕНТ: «КОЈ Е ТОЈ НА 50М ОД ПАРТИЗАНСКА?»
 *   [19:56] ЛИНА: «На таа улица немам објавено недвижност. Кажете ми друга
 *                  улица или населба и барам таму.»
 *
 * She had just measured a flat 50 m from the street and offered it; the client
 * pointed at it, and the street-stock lane's own-address filter denied there was
 * anything on the street at all. The owner's rule (2026-12-13): a street is
 * NEAR BY up to 200 m from its line — not the landmark's 1 km. Stock between
 * 200 and 500 m is offered only after the client says yes to «нешто подалеку
 * од <street>?».
 *
 * The contracts pinned here:
 *  • a question that points at the promised row («кој е тој на 50 м од …»)
 *    names THAT row with its measured distance — never a street-absence line;
 *  • a plain street ask serves the 200 m band, with the street on every card
 *    as the measured anchor; the 200–500 m stock is a question, never a serve;
 *  • the ring's criteria are the funnel's: a flat search gets no house/office,
 *    the room band and the budget hold;
 *  • the colloquial street form («ПАРТИЗАНСКА») resolves through the shared
 *    street reader, not an exact-key-only lookup;
 *  • a stated radius is still a SEARCH, never the identity lane ([17:17]).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectRingNearestAsk, detectStatedRadiusM } from '../src/llm/deterministic';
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
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const STREET = 'Булевар Партизански Одреди';
const WHO = 'КОЈ Е ТОЈ НА 50М ОД ПАРТИЗАНСКА?';

test('the [19:56] sentence is an identity ask and not a radius', () => {
  assert.equal(detectRingNearestAsk(WHO), true);
  assert.equal(detectStatedRadiusM(WHO), undefined);
});

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
// A point on the street's own address line (the map files 126 rows); the
// fixtures below are placed by metres from it, so the ring is the map's fact.
const streetRows = hasMap ? map.addressRowsForStreet(STREET) : [];
const anchor = streetRows[0];
const near = anchor ? { lat: anchor.lat + 0.0004, lon: anchor.lon } : { lat: 0, lon: 0 };
const mid = anchor ? { lat: anchor.lat + 0.0040, lon: anchor.lon } : { lat: 0, lon: 0 };
const far = anchor ? { lat: anchor.lat + 0.0300, lon: anchor.lon } : { lat: 0, lon: 0 };

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  get healthy(): boolean { return true; }
}

// 201 (3 rooms, 190k) stands ~40 m from the street; 202 (2 rooms, 160k) ~450 m;
// 203 is the same kind over the budget; 204 is a matching flat 3 km away; 205
// is a HOUSE inside the ring (a flat search must never be served a house).
const ROWS: Property[] = [
  { eb: 201, id: 201, location: 'Дебар Маало', address: 'БУЛЕВАР ПАРТИЗАНСКИ ОДРЕДИ 5', price: 190000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: near.lat, lon: near.lon },
  { eb: 202, id: 202, location: 'Карпош', address: 'УЛ. ДРУГА 7', price: 160000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: mid.lat, lon: mid.lon },
  { eb: 203, id: 203, location: 'Карпош', address: 'УЛ. ТРЕТА 9', price: 300000, bedrooms: 3, sqm: 80, size: '80 м²', service: 'buy', lat: near.lat, lon: mid.lon },
  { eb: 204, id: 204, location: 'Ново Лисиче', address: 'УЛ. ДАЛЕЧНА 1', price: 150000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: far.lat, lon: far.lon },
  { eb: 205, id: 205, location: 'Карпош', address: 'УЛ. КУЌНА 2', price: 120000, bedrooms: 3, sqm: 140, size: '140 м²', service: 'buy', house: true, lat: near.lat, lon: near.lon },
];

function makeHandler(
  chatId: string,
  seed?: (s: ReturnType<typeof freshSession>) => void,
  rows: Property[] = ROWS,
) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, properties),
    responder: new Responder(llm, cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.budget = '200000';
  session.slots.bedroomsMin = 2;
  session.slots.bedroomsMax = 3;
  seed?.(session);
  sessions.set(session);
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId };
}

test('the promised row named by its distance is NAMED, not denied (the [19:56] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('near-miss-identity', (s) => {
    s.slots.poiAnchor = STREET;
    s.slots.streetAnchor = STREET;
    s.slots.streetAnchors = [STREET];
    s.slots.pairNearMiss = { name: STREET, eb: 201, d: 50, noun: 'трисобен стан' };
    s.slots.pendingOffer = { kind: 'show', eb: 201 };
    s.slots.currentBatch = [202];
    s.slots.presentedIds = [202];
  });

  const reply = await say(WHO);
  const after = sessions.get(chatId)!;
  assert.doesNotMatch(reply, /На таа улица немам објавено недвижност|друга улица или населба/iu,
    `the street-absence line contradicts the promise above it: ${reply}`);
  assert.match(reply, /Тоа е недвижноста/u, `the row the sentence pointed at is named: ${reply}`);
  assert.match(reply, /50 метри од Булевар Партизански Одреди/u,
    `the answer repeats the measured distance and the street: ${reply}`);
  assert.match(reply, /Евидентен број 201/u, `the promised EB is the subject: ${reply}`);
  // THE ROW BECOMES THE FLAT UNDER DISCUSSION, so the next «опишете ми ја» is
  // about IT (the same rule as the ring-row lane).
  assert.equal(after.slots.propertyId, 201);
  assert.deepEqual(after.slots.describedEbs, [201]);
  assert.equal(after.slots.askedEb, 201);
});

test('a plain street ask serves the 200 m band — 450 m is not «на Партизанска»', async (t) => {
  // THE OWNER'S 2026-12-13 RULE: the street band is 200 m, not the landmark's
  // 1 km. EB 202 stands ~450 m from the boulevard, so it is NOT an answer to
  // «што имаш на Партизанска» — it is the stock the widen question offers when
  // nothing stands inside the band (the next test).
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('street-nearby-ring');

  const reply = await say('ШТО ИМАШ НА ПАРТИЗАНСКА?');
  const after = sessions.get(chatId)!;
  assert.doesNotMatch(reply, /На таа улица немам објавено недвижност/iu,
    `a street with stock inside its band is NEAR BY, not empty: ${reply}`);
  assert.match(reply, /во близина на Булевар Партизански Одреди/iu,
    `the reply names the street it measured: ${reply}`);
  // THE BAND'S CRITERIA ARE THE FUNNEL'S.
  assert.match(reply, /Евидентен број 201/u, `EB 201 (~40 m) is inside the band: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 202/u,
    `EB 202 (~450 m) is outside the 200 m band: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 203/u, `EB 203 is outside the band: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 204/u, `EB 204 is 3 km away: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 205/u, `a flat search is never served a house: ${reply}`);
  // THE MEASUREMENT IS ON THE CARD, and it is the street's own (line) distance.
  assert.match(reply, /на \d+ m од Булевар Партизански Одреди/u,
    `the cards state the measured distance from the street: ${reply}`);
  // The street is the search geography now, with no area lock riding it.
  assert.equal(after.slots.poiAnchor, STREET);
  assert.equal(after.slots.location, undefined);
});

test('an empty 200 m band asks «нешто подалеку од Партизанска?» — a yes serves 500 m', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // Only the 450 m flat and the 3 km flat exist: nothing stands in the band.
  const { say, sessions, chatId } = makeHandler('street-band-ask', undefined,
    ROWS.filter(r => r.eb !== 201 && r.eb !== 203 && r.eb !== 205));

  const ask = await say('ШТО ИМАШ НА ПАРТИЗАНСКА?');
  const s = sessions.get(chatId)!;
  // THE BAND NAMES ITS MEASURED ROW (the [21:25] contract): EB 202 is in the
  // sentence as the near-miss, but it is not SERVED as a card past the band.
  assert.doesNotMatch(ask, /Станот под Евидентен број 202/u,
    `nothing is served past the band: ${ask}`);
  assert.match(ask, /Дали би Ви одговарало нешто подалеку од Булевар Партизански Одреди\?$/u,
    `the widen question ends the turn: ${ask}`);
  assert.ok((s.slots.streetBandAsk ?? []).some(a => a.street === STREET),
    `the pending answer is the street: ${JSON.stringify(s.slots.streetBandAsk)}`);
  assert.equal(s.slots.streetWidenScope, undefined, `no silent widen: ${ask}`);

  const yes = await say('DA');
  const after = sessions.get(chatId)!;
  assert.deepEqual(after.slots.streetWidenScope, [STREET], `the yes moves the band to 500 m: ${yes}`);
  assert.match(yes, /Евидентен број 202/u, `the 450 m flat is served after the yes: ${yes}`);
  assert.match(yes, /на \d+ m од Булевар Партизански Одреди/u,
    `the widened card measures from the street: ${yes}`);
});

test('the radius stays a SEARCH — it never becomes the identity lane ([17:17] regression)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('near-miss-radius-guard', (s) => {
    s.slots.poiAnchor = STREET;
    s.slots.streetAnchor = STREET;
    s.slots.streetAnchors = [STREET];
    s.slots.pairNearMiss = { name: STREET, eb: 201, d: 50, noun: 'трисобен стан' };
    s.slots.pendingOffer = { kind: 'show', eb: 201 };
  });

  const reply = await say('ПОКАЖИ МИ ШТО ИМАШ ДО 2КМ ОД ПАРТИЗАНСКА');
  const after = sessions.get(chatId)!;
  assert.equal(after.slots.poiRadiusM, 2000, 'the stated radius is the ring radius');
  assert.doesNotMatch(reply, /^Тоа е недвижноста/iu,
    `a radius ask is not a question about one promised row: ${reply}`);
  assert.doesNotMatch(reply, /На таа улица немам објавено недвижност/iu, reply);
  // EB 204 is 3 km away and must stay outside the 2 km ring.
  assert.doesNotMatch(reply, /Евидентен број 204/u, `EB 204 is outside the stated radius: ${reply}`);
});
