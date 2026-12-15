/**
 * THE ANSWER REMEMBERS WHAT IT NAMED — the WRITER half (the [12:25] capture).
 *
 * The band sentence knows EB 66, the street «Ленинова» and the 490 m it
 * measured. Before this fix those facts lived only in the reply text (and in
 * `streetBandAsk`, which the next turn's own geography could overwrite), and
 * the next question resolved against `presentedIds` and a visit panel holding
 * a booking from another day.
 *
 * Pinned here:
 *  • the lane passes typed entities to `sendRaw`: the cards as `property`, the
 *    band's measured row as `distance` with its street and metres, and
 *    `servedSet` = the cards of THAT answer;
 *  • the record is persisted with the session;
 *  • the [12:26] question resolves from the record with the band slot CLEARED,
 *    so only the record can answer.
 *
 * The pair/set half ([14:20], servedSet [66, 74]) is pinned by
 * `tests/served-entities-replay.test.ts` over the capture's exact entities.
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

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const LEN = 'Ленинова';
const RUZ = 'Рузвелтова';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(p => p.id === id); }
  get healthy(): boolean { return true; }
}

function makeHandler(id: string, rows: Property[]) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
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
    sent.length = 0;
    await handler.handle('test', id, m);
    return sent.join('\n');
  };
  return { handler, say, sessions, chatId: id };
}

/** A point about `metres` from the street's ADDRESS LINE, farthest from the
 *  `avoid` street so the closest-street rule files it under `street`. */
function pointAtStreetDistance(
  street: string,
  near: { lat: number; lon: number },
  metres: number,
  avoid?: string,
): { lat: number; lon: number } | undefined {
  const rows = hasMap ? map.addressRowsForStreet(street) : [];
  if (!rows.length) return undefined;
  const d2 = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number =>
    (a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2;
  const base = rows.reduce((best, r) => (d2(r, near) < d2(best, near) ? r : best));
  let best: { lat: number; lon: number; other: number } | undefined;
  for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
    for (const off of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      const r = metres + off;
      const rad = (deg * Math.PI) / 180;
      const cand = {
        lat: base.lat + (r * Math.cos(rad)) / 111132,
        lon: base.lon + (r * Math.sin(rad)) / (111132 * Math.cos((base.lat * Math.PI) / 180)),
      };
      const d = map.streetDistanceM(street, cand.lat, cand.lon);
      if (d == null || Math.round(d / 10) * 10 !== metres) continue;
      const other = avoid ? (map.streetDistanceM(avoid, cand.lat, cand.lon) ?? 0) : 0;
      if (!best || other > best.other) best = { ...cand, other };
    }
  }
  return best ? { lat: best.lat, lon: best.lon } : undefined;
}

const base = (eb: number, at: { lat: number; lon: number }, extra: Partial<Property> = {}): Property => ({
  eb, id: eb, location: 'Центар', address: `УЛ. ТЕСТ ${eb}`, price: 99000,
  bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', ...at, ...extra,
});

const ebIn = (text: string, eb: number): boolean =>
  new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u').test(text);

test('the band lane writes EB 66 / Ленинова / 490 m as a typed entity; the next turn reads it', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const lenPoint = map.geocodeAddress(LEN);
  const ruzPoint = map.geocodeAddress(RUZ);
  if (!lenPoint || !ruzPoint) { t.skip('the map has no Ленинова/Рузвелтова rows'); return; }
  const at66 = pointAtStreetDistance(LEN, lenPoint, 490, RUZ);
  const at74 = pointAtStreetDistance(RUZ, ruzPoint, 170, LEN);
  if (!at66 || !at74) { t.skip('the map cannot place the fixtures'); return; }
  const rows: Property[] = [base(66, at66, { price: 137000 }), base(74, at74, { price: 129000 })];
  const h = makeHandler('served-entities-writer', rows);

  const first = await h.say('SAKAM DA KUPAM DVOSOBEN STAN NA LENINOVA ILI RUZVELTOVA DO 180000');
  let s = h.sessions.get(h.chatId)!;
  // Рузвелтова's own card is served; Ленинова's 490 m row is the band question.
  assert.equal(ebIn(first, 74), true, `the 170 m card is served: ${first}`);
  // THE BAND NAMES ITS MEASURED ROW (the [21:25] contract): EB 66 is in the
  // sentence as the near-miss, never served as a card on Ленинова.
  assert.doesNotMatch(first, /Станот под Евидентен број 66/u,
    `a 490 m row is not served as «на Ленинова»: ${first}`);
  assert.match(first.trimEnd(), /Дали би Ви одговарало нешто подалеку од Ленинова\?$/u,
    `the band question ends the turn: ${first}`);
  const ask = (s.slots.streetBandAsk ?? []).find(a => a.street === LEN);
  assert.ok(ask, `the pending answer is about Ленинова: ${JSON.stringify(s.slots.streetBandAsk)}`);
  assert.equal(ask!.eb, 66, `the band keeps its measured row: ${JSON.stringify(ask)}`);

  // THE RECORD — typed, not parsed.
  const entities = s.slots.lastServedEntities ?? [];
  const band = entities.find(e => e.type === 'distance'
    && e.anchor === LEN && e.propertyId === 66);
  assert.ok(band, `the band's row is a distance entity: ${JSON.stringify(entities)}`);
  assert.ok(Math.abs((band!.distanceM ?? 0) - 490) <= 10,
    `with the measured metres: ${band!.distanceM}`);
  const cards = [...new Set(entities.filter(e => e.type === 'property').map(e => e.propertyId))];
  assert.deepEqual(cards, [74], `the served card is a property entity: ${JSON.stringify(entities)}`);
  assert.deepEqual(s.slots.servedSet, [74],
    `servedSet is the cards of this answer: ${JSON.stringify(s.slots.servedSet)}`);
  const persisted = h.sessions.get(h.chatId)!;
  assert.ok((persisted.slots.lastServedEntities ?? []).length > 0, 'the record persists with the session');
  assert.equal((persisted.slots.recentServedEntities ?? []).length, 1, 'the ring holds the answer');

  // THE NEXT TURN READS THE RECORD — the band slot is cleared so ONLY the
  // record can answer «that one at 490 m».
  s.slots.streetBandAsk = undefined;
  s.slots.streetWidenScope = undefined;
  h.sessions.set(s);
  const answer = await h.say('КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА');
  s = h.sessions.get(h.chatId)!;
  assert.equal(ebIn(answer, 66), true, `the record names the measured row: ${answer}`);
  assert.doesNotMatch(answer, /не се појавува|немам објавено недвижност/iu,
    `the distance is never a missing listing: ${answer}`);
  assert.match(answer, /на 490 метри од Ленинова/u,
    `the answer repeats the measured distance and street: ${answer}`);
  assert.equal(s.slots.propertyId, 66, 'the named row is the subject');
});
