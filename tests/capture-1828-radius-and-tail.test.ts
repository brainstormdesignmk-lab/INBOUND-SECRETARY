/**
 * THE [18:23]–[18:30] LIVE CAPTURE — THREE DEFECTS.
 *
 * 1. «ДО 2KM РАСТОЈАНИЕ» / «СИТЕ ШТО СЕ ДО 2KM ОД ПАРТИЗАНСКА» were answered
 *    with the fixed 1 km ring («до 1 km»), so the client who asked for 2 km
 *    got the same paragraph again and again. A stated radius is read into a
 *    slot and is the radius the ring is measured with.
 * 2. «КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД РУЗВЕЛТОВА ОВИЕ ?» — the demonstrative «ОВИЕ» was
 *    glued to the street name, the lookup failed, and the turn said «Не можам
 *    да го пронајдам тоа место». The demonstrative is not part of the place.
 * 3. A bare «N km» is a measured fact, never a radius: «на 2 km од…» and
 *    «подалеку од 1km» must not widen or narrow the ring.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectStatedRadiusM, extractDistancePlaces } from '../src/llm/deterministic';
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

test('a stated radius in Latin «до 2KM» reads as 2000 metres', () => {
  assert.equal(detectStatedRadiusM('DAJ MI STANOVI DO PARTIZANSKA DO 2KM RASTOJANIE'), 2000);
});

test('a stated radius in «ДО 2 км» reads as 2000 metres (Cyrillic unit)', () => {
  assert.equal(detectStatedRadiusM('ДО 2 км растојание'), 2000);
});

test('the «site sto se do 2km od» shape reads as 2000 metres', () => {
  assert.equal(detectStatedRadiusM('SITE STO SE DO 2KM OD PARTIZANSKA'), 2000);
});

test('a decimal radius reads in metres: «до 1,5 km»', () => {
  assert.equal(detectStatedRadiusM('stanovi do 1,5 km'), 1500);
});

test('a bare measured «N km» is NOT a radius', () => {
  assert.equal(detectStatedRadiusM('na 2 km od Partizanska'), undefined);
  assert.equal(detectStatedRadiusM('podaleku od 1km'), undefined);
  assert.equal(detectStatedRadiusM('KOLKU E RAZDALECEN?'), undefined);
});

test('an implausible radius is refused, not clamped into the ring', () => {
  assert.equal(detectStatedRadiusM('do 90 km'), undefined);
});

test('the demonstrative «ОВИЕ» is not part of the street the distance is asked from', () => {
  assert.deepEqual(extractDistancePlaces('KOLKU SE ODDALECENI OD RUZVELTOVA OVIE ?'), ['RUZVELTOVA']);
});

test('the Cyrillic demonstrative «ОВИЕ» is dropped the same way', () => {
  assert.deepEqual(extractDistancePlaces('КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД РУЗВЕЛТОВА ОВИЕ ?'), ['РУЗВЕЛТОВА']);
});

// ── through the real pipeline ──────────────────────────────────────────────
// A parser test proves the reader; only InboundHandler proves the SLOT and the
// served copy, which is what the client saw go wrong in the [18:30] ring.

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

// The capture's stock: EB 52Козле is 790 m from Булевар Партизански Одреди,
// EB 95 is over a kilometre away — the flats a 2 km client was never shown.
const ROWS: Property[] = [
  { eb: 52, id: 52, location: 'Козле', address: 'КОЗЛЕ 12', price: 132000, bedrooms: 2, sqm: 62, size: '62 м²', service: 'buy', lat: 42.0034, lon: 21.3818 },
  { eb: 95, id: 95, location: 'Центар', address: 'ЦРВЕНА ВОДА', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: 42.0006, lon: 21.4157 },
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 42.0018, lon: 21.4148 },
];

function makeHandler(id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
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

test('«ДО 2KM РАСТОЈАНИЕ» lands in the session as a 2 km radius (the [18:28] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('stated-radius');
  await say('DAJ MI STANOVI DO PARTIZANSKA DO 2KM RASTOJANIE');
  assert.equal(sessions.get(chatId)!.slots.poiRadiusM, 2000,
    `the client's radius is the ring radius: ${JSON.stringify(sessions.get(chatId)!.slots)}`);
});

test('the ring never says «до 1 km» to a client who asked for 2 km (the [18:30] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('radius-copy');
  await say('STAN SAKAM DA KUPAM NA PARTIZANSKA');
  await say('DO 2KM RASTOJANIE');
  // Whatever the stock answers, the paragraph may only claim the radius the
  // session is measured with — the capture's «(до 1 km)» after a 2 km ask is
  // the defect.
  const replies = sessions.get(chatId)!.history.map(h => h.text ?? '').join('\n');
  assert.doesNotMatch(replies, /\(до 1 km\)/iu,
    `a 2 km client is never told the ring is 1 km: ${replies.slice(-400)}`);
});

test('a named street completes the funnel and SERVES — never «ги забележав Вашите критериуми» (the [18:28] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('street-funnel-serve');
  // The capture's own order: type+street, price, size — the classifier files the
  // last two as fieldless STAYs, while applySlots records the criteria.
  await say('STAN SAKAM DA KUPAM NA PARTIZANSKA');
  await say('DO 200000');
  const reply = await say('DVOSOBEN ILI TROSOBEN');
  const s = sessions.get(chatId)!;
  assert.doesNotMatch(reply, /ги забележав Вашите критериуми/iu,
    `the completed funnel serves a flat, not a spec sheet: ${reply}`);
  assert.ok((s.slots.presentedIds?.length ?? 0) > 0,
    `the stock near the named street is served: ${JSON.stringify(s.slots.presentedIds)}`);
});

test('«SITE STO SE DO 2KM OD PARTIZANSKA» serves the stock inside 2 km, not the ring paragraph', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('radius-serve');
  await say('STAN SAKAM DA KUPAM NA PARTIZANSKA');
  await say('DO 200000');
  await say('DVOSOBEN ILI TROSOBEN');
  const reply = await say('SITE STO SE DO 2KM OD PARTIZANSKA');
  const s = sessions.get(chatId)!;
  assert.equal(s.slots.poiRadiusM, 2000, 'the ring is measured at 2 km');
  // A STREET WITH A STATED RADIUS IS A RING: the anchor is the street's own map
  // point, so the pool is MEASURED (it was not: `poiOnly` vetoes a street).
  assert.equal(s.slots.poiAnchor, 'Булевар Партизански Одреди',
    `the street anchors the ring: ${JSON.stringify(s.slots.poiAnchor)}`);
  // THE [18:30] DEFECT: the same ring paragraph («немам … (до 1 km) — најблиску
  // што имам е на 1,4 km») re-served although the client had widened the ring.
  const replies = s.history.map(h => h.text ?? '').join('\n');
  assert.doesNotMatch(replies, /најблиску што имам е на/iu,
    `no 1 km ring paragraph for a 2 km ask: ${replies.slice(-600)}`);
  assert.ok((s.slots.presentedIds?.length ?? 0) > 0,
    `stock inside the stated radius is served: ${JSON.stringify(s.slots.presentedIds)}`);
});

test('«ОД РУЗВЕЛТОВА ОВИЕ» measures the street — never «Не можам да го пронајдам» (the [18:25] NON SENCE)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('ruzevltova-demonstrative');
  // The capture's state: a flat is on the table (EB 66 on Рузвелтова), and the
  // client measures «OVIE» — the ones just shown — from the street.
  await say('KAZI MI ZA EVIDENTEN BROJ 66');
  assert.equal(sessions.get(chatId)!.slots.propertyId, 66,
    `the flat under discussion is bound: ${JSON.stringify(sessions.get(chatId)!.slots)}`);
  const reply = await say('KOLKU SE ODDALECENI OD RUZVELTOVA OVIE ?');
  assert.doesNotMatch(reply, /Не можам да го пронајдам/iu,
    `the street is on the map; the demonstrative is not part of its name: ${reply}`);
  assert.match(reply, /метри|километри|km/iu,
    `a distance question about a named street gets a measurement: ${reply}`);
});
