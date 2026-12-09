/**
 * A STREET IS A LINE, NOT A PIN.
 *
 * `LandmarkService.findPlace()` answers a bare street as ONE point — the
 * address table's ББ centroid / first building — and its `center` argument is
 * a POI tie-break only. The real map makes the error obvious: Булевар
 * Партизански Одреди has 126 address rows across 5,5 km, and its single
 * representative point (42.0050186, 21.3834081) is ~1,8 km from the west end
 * and ~3,7 km from the east end. Every distance lane measured `distM(flat,
 * thatPoint)`, so two flats at opposite ends of the boulevard were told they
 * were kilometres from the street they sit on — and both numbers were cast
 * from the same point.
 *
 * The offline map already knows the honest measure: `streetDistanceM(query,
 * lat, lon)` = distance to the NEAREST address row of the exact street key.
 * `InboundHandler.placeDistM` now uses it for every street-class place hit;
 * the matrix, batch, single-flat, place-where answer and feed-landmark claim
 * all go through that one helper. A persisted anchor that lost its `type` is
 * still classed by name, so the honest measure survives a restart.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Db } from '../src/store/db';
import { loadConfig } from '../src/config';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Property, PropertyService } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { LlmClient } from '../src/llm/types';
import { skipWithoutMap } from './support/map';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const STREET = 'Партизански одреди';

const distM = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

/** The two ends of the boulevard, from the shipped map's own rows. */
function ends(): { west: { lat: number; lon: number; housenumber: string }; east: { lat: number; lon: number; housenumber: string } } | undefined {
  if (!hasMap) return undefined;
  const rows = map.addressRowsForStreet(STREET);
  if (rows.length < 10) return undefined;
  const byLon = [...rows].sort((a, b) => a.lon - b.lon);
  return { west: byLon[0]!, east: byLon[byLon.length - 1]! };
}

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[]) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(rows);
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
  const chatId = 'street-distance';
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, sessions, chatId, say };
}

test('the representative point cannot stand for a 5,5 km boulevard', (t) => {
  const e = ends();
  if (!e) { if (skipWithoutMap(t, map)) return; t.skip('the shipped map has no boulevard rows'); return; }
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const point = lm.findPlace('Партизанска');
  assert.ok(point, 'the alias resolves the boulevard');
  assert.equal(point!.type, 'street', 'and it is the ADDRESS fallback');
  const dWest = distM(point!, e.west);
  const dEast = distM(point!, e.east);
  assert.ok(Math.max(dWest, dEast) > 1000,
    `the single point is kilometres from an end: ${Math.round(dWest)} / ${Math.round(dEast)}`);
  assert.ok(Math.abs(dEast - dWest) > 1000,
    `opposite ends get opposite answers from one point: ${Math.round(dWest)} / ${Math.round(dEast)}`);
  // …and the honest measure says both ends are ON the street.
  for (const row of [e.west, e.east]) {
    const d = map.streetDistanceM(STREET, row.lat, row.lon);
    assert.ok(d !== null && d <= 5, `the address row is on its own street: ${d}`);
  }
});

function rowsAtEnds(e: { west: { lat: number; lon: number; housenumber: string }; east: { lat: number; lon: number; housenumber: string } }): Property[] {
  return [
    { eb: 82, id: 82, address: `БУЛЕВАР ПАРТИЗАНСКИ ОДРЕДИ ${e.west.housenumber}`, location: 'Карпош', price: 143000, bedrooms: 2, sqm: 77, size: '77 м²', service: 'buy', lat: e.west.lat, lon: e.west.lon, geo_source: 'google_cached', floor: 2, totalFloors: 5 } as Property,
    { eb: 85, id: 85, address: `БУЛЕВАР ПАРТИЗАНСКИ ОДРЕДИ ${e.east.housenumber}`, location: 'Центар', price: 133000, bedrooms: 2, sqm: 100, size: '100 м²', service: 'buy', lat: e.east.lat, lon: e.east.lon, geo_source: 'google_cached', floor: 3, totalFloors: 5 } as Property,
  ];
}

test('the batch lane measures each flat to ITS end of the named street', async (t) => {
  const e = ends();
  if (!e) { if (skipWithoutMap(t, map)) return; t.skip('the shipped map has no boulevard rows'); return; }
  const { say, sessions, chatId } = makeHandler(rowsAtEnds(e));
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots = { service: 'buy', location: 'Карпош', currentBatch: [82, 85], presentedIds: [82, 85] };
  sessions.set(s);

  const reply = await say('НА КОЛКАВО РАСТОЈАНИЕ СЕ ОД ПАРТИЗАНСКА?');
  const line = (eb: number): string => reply.split('\n').find(l => new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u').test(l)) ?? '';
  for (const eb of [82, 85]) {
    assert.match(line(eb), /на (?:околу )?\d+ метри/u,
      `EB ${eb} sits on the boulevard — the distance is metres, not kilometres: ${line(eb)}`);
    assert.doesNotMatch(line(eb), /километри/u,
      `EB ${eb} is ON the street; its representative point is kilometres away: ${line(eb)}`);
  }
  // The two ends must not share the one point's numbers (1,8 / 3,7 km).
  assert.doesNotMatch(reply, /1[.,]8 километри/u, `west end: ${reply}`);
  assert.doesNotMatch(reply, /3[.,]7 километри/u, `east end: ${reply}`);
});

test('a street answer names every quarter it runs through, not the centroid\'s', async (t) => {
  const e = ends();
  if (!e) { if (skipWithoutMap(t, map)) return; t.skip('the shipped map has no boulevard rows'); return; }
  const { say, sessions, chatId } = makeHandler(rowsAtEnds(e));
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots = { service: 'buy', location: 'Карпош', currentBatch: [82], presentedIds: [82], propertyId: 82 };
  sessions.set(s);

  const reply = await say('ВО КОЈА НАСЕЛБА Е ПАРТИЗАНСКА?');
  assert.match(reply, /минава низ/u, `the street is a line through quarters: ${reply}`);
  // The four quarters the boulevard's own address rows sit in.
  for (const quarter of ['Ѓорче Петров', 'Карпош 4', 'Тафталиџе', 'Центар']) {
    assert.ok(reply.includes(quarter), `the answer names ${quarter}: ${reply}`);
  }
  // And never the single district of the representative point.
  assert.doesNotMatch(reply, /Партизански Одреди се наоѓа во/u,
    `one centroid quarter is wrong for most of the street: ${reply}`);
});

test('a where-is pin for a street lands on its nearest part, not the centroid', async (t) => {
  const e = ends();
  if (!e) { if (skipWithoutMap(t, map)) return; t.skip('the shipped map has no boulevard rows'); return; }
  const { say, sessions, chatId } = makeHandler(rowsAtEnds(e));
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots = { service: 'buy', location: 'Карпош', currentBatch: [82], presentedIds: [82], propertyId: 82 };
  sessions.set(s);

  const reply = await say('КАДЕ Е ПАРТИЗАНСКА?');
  const west = `${e.west.lat.toFixed(5)},${e.west.lon.toFixed(5)}`;
  assert.ok(reply.includes(west),
    `the pin is the part of the street beside the flat (${west}): ${reply}`);
  assert.ok(!reply.includes('42.00502,21.38341'),
    `never the representative point 1,8 km away: ${reply}`);
});

test('the single-flat lane measures the same way and says «околу»', async (t) => {
  const e = ends();
  if (!e) { if (skipWithoutMap(t, map)) return; t.skip('the shipped map has no boulevard rows'); return; }
  const { say, sessions, chatId } = makeHandler(rowsAtEnds(e));
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots = { service: 'buy', location: 'Карпош', currentBatch: [82], presentedIds: [82], propertyId: 82 };
  sessions.set(s);

  const reply = await say('НА КОЛКАВО РАСТОЈАНИЕ Е ОД ПАРТИЗАНСКА?');
  assert.match(reply, /околу \d+ метри/u,
    `a street destination is approximate and measured to the nearest row: ${reply}`);
  assert.doesNotMatch(reply, /километри/u, `the west end is not 1,8 km from its own street: ${reply}`);
});

test('a persisted anchor without its row class is still measured as a street', async (t) => {
  if (skipWithoutMap(t, map)) return;
  const e = ends();
  if (!e) { t.skip('the shipped map has no boulevard rows'); return; }
  // THE RESTART/ROLLBACK SHAPE: a session stored before the street class
  // existed keeps {name,lat,lon} only, and the point is the old representative
  // one. The class is a property of the PLACE — the map is asked by name — so
  // the ranking must still measure the line, not this point.
  const westNorth = { lat: e.west.lat + 0.0027, lon: e.west.lon }; // ≈300 m north of the west end
  const rows: Property[] = [
    // No resolvable address: the feed point must stand as stored, or the map's
    // own building row would snap it back onto the boulevard (the centre
    // cross-check), and the test would measure 0 m for both rows.
    { eb: 82, id: 82, location: 'Карпош', price: 143000, bedrooms: 2, sqm: 77, size: '77 м²', service: 'buy', lat: westNorth.lat, lon: westNorth.lon, geo_source: 'google_cached' } as Property,
    { eb: 85, id: 85, address: `БУЛЕВАР ПАРТИЗАНСКИ ОДРЕДИ ${e.east.housenumber}`, location: 'Центар', price: 133000, bedrooms: 2, sqm: 100, size: '100 м²', service: 'buy', lat: e.east.lat, lon: e.east.lon, geo_source: 'google_cached' } as Property,
  ];
  const { say, sessions, chatId } = makeHandler(rows);
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots = {
    service: 'buy', currentBatch: [82, 85], presentedIds: [82, 85],
    clarifyAnchor: { name: 'Партизанска', lat: 42.0050186, lon: 21.3834081 },
  };
  sessions.set(s);

  const reply = await say('КОЈ ОД ОВИЕ Е НАЈБЛИСКУ ДО НЕА?');
  const at = (eb: number): number => reply.indexOf(`Евидентен број ${eb}`);
  assert.ok(at(85) >= 0 && at(82) >= 0, `both rows are ranked: ${reply}`);
  assert.ok(at(85) < at(82),
    `east end is ON the boulevard; west-north is 300 m off it (the point said 1,8 vs 3,7 km): ${reply}`);
  assert.match(reply, /Евидентен број 85 — на (?:околу )?10 метри/u,
    `the nearest part of the street is the flat's own address row: ${reply}`);
});
