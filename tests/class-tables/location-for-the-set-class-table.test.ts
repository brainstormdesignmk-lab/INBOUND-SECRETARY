/**
 * CLASS — LOCATION FOR THE SET (the 20:35–20:54 capture).
 *
 * After two flats were served (EB 89 + EB 53), the plural location question
 * «КАДЕ ТОЧНО СЕ НАОЃААТ?» served the location of the last one only. The
 * contract: a question about the served SET answers the location for EVERY
 * property in the set, each with its own landmark and pin.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-location-for-the-set-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadConfig } from '../../src/config';
import { Db } from '../../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../../src/fsm/session';
import { Classifier } from '../../src/llm/classify';
import { Responder } from '../../src/llm/respond';
import { PropertyService, Property } from '../../src/data/properties';
import { AppointmentStore } from '../../src/store/appointments';
import { EscalationStore } from '../../src/store/escalations';
import { MetaStore } from '../../src/store/meta';
import { ChannelRegistry } from '../../src/channels/types';
import { InboundHandler } from '../../src/handlers/inbound';
import { LandmarkService } from '../../src/geo/landmarks';
import { OfflineMapStore, writeMap } from '../../src/geo/offlineMap';
import { LlmClient } from '../../src/llm/types';
import {
  loadTypoFile, tableRows, detectScriptOf, seedCards,
} from '../class-table-harness';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const cfg = loadConfig();

/** The live EB 89 / EB 53 pair of the capture (real feed landmarks). */
const ROWS: Property[] = [
  {
    eb: 89, id: 89, location: 'Аеродром', address: 'Ул. Тест 89',
    price: 75000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy',
    lat: 41.9879, lon: 21.4765, geo_source: 'stored',
    landmarks: [
      { landmark: 'Парк Авионче', type: 'park', distance_m: 174,
        maps_url: 'https://maps.google.com/?q=41.9887,21.4784' },
      { landmark: 'Alka-U B', type: 'Supermarket', distance_m: 117,
        maps_url: 'https://maps.google.com/?q=41.9882,21.4774' },
      { landmark: 'Gala Fruit', type: 'Supermarket', distance_m: 197,
        maps_url: 'https://maps.google.com/?q=41.9895,21.4775' },
    ],
  } as unknown as Property,
  {
    eb: 53, id: 53, location: 'Аеродром', address: 'Ул. ТЦ Бисер 2',
    price: 55000, bedrooms: 2, sqm: 44, size: '44 м²', service: 'buy',
    lat: 41.9848, lon: 21.466, geo_source: 'google_cached',
    landmarks: [
      { landmark: 'Pharmacy Biser', type: 'Pharmacy', distance_m: 35,
        maps_url: 'https://maps.google.com/?q=41.98484,21.46604' },
      { landmark: 'Deni Market', type: 'Supermarket', distance_m: 80,
        maps_url: 'https://maps.google.com/?q=41.98431,21.46531' },
      { landmark: 'Eurofarm', type: 'Pharmacy', distance_m: 83,
        maps_url: 'https://maps.google.com/?q=41.98545,21.46521' },
    ],
  } as unknown as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  async locations(): Promise<string[]> { return [...new Set(this.rows.map(r => r.location).filter((x): x is string => !!x))]; }
  async placesNamedIn(_text: string): Promise<string[]> { return []; }
  async search(): Promise<Property[]> { return this.rows; }
  async closestMatches(): Promise<Property[]> { return this.rows; }
  async candidates(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const mapPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-loc-')), 'map.db');
  writeMap(mapPath, [
    { name: 'Парк Авионче', type: 'park', lat: 41.9887, lon: 21.4784, source: 'osm' },
    { name: 'Alka-U B', type: 'Supermarket', lat: 41.9882, lon: 21.4774, source: 'google', review_count: 20 },
    { name: 'Gala Fruit', type: 'Supermarket', lat: 41.9895, lon: 21.4775, source: 'google', review_count: 15 },
    { name: 'Pharmacy Biser', type: 'Pharmacy', lat: 41.98484, lon: 21.46604, source: 'google', review_count: 12 },
    { name: 'Deni Market', type: 'Supermarket', lat: 41.98431, lon: 21.46531, source: 'osm' },
    { name: 'Eurofarm', type: 'Pharmacy', lat: 41.98545, lon: 21.46521, source: 'google', review_count: 30 },
    { name: 'ТЦ Бисер', type: 'Shopping mall', lat: 41.9850, lon: 21.4660, source: 'google', review_count: 329 },
  ] as never, []);
  const offlineMap = new OfflineMapStore(mapPath);
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps(ROWS);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap }),
  });
  let seq = 0;
  const run = async (message: string): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-location-${++seq}`;
    const s = freshSession('test', chatId);
    seedCards(s, [89, 53]);
    // The capture arrived with the second flat bound as the last shown one.
    s.slots.propertyId = 53;
    s.slots.interestedPropertyId = 53;
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { run, offlineMap };
}

const rows = tableRows(loadTypoFile('location-for-the-set'));

function segmentFor(reply: string, eb: number): string {
  const marker = `Евидентен број ${eb}`;
  const start = reply.indexOf(marker);
  if (start < 0) return '';
  const rest = reply.slice(start + marker.length);
  const next = rest.search(/Евидентен број \d{1,5}/u);
  return next < 0 ? reply.slice(start) : reply.slice(start, start + marker.length + next);
}

test('location-for-the-set class table: every served flat gets its own location and pin', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeHandler();
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply } = await h.run(row.variant);
        const seg89 = segmentFor(reply, 89);
        const seg53 = segmentFor(reply, 53);
        assert.ok(seg89, `EB 89 must be answered in the set location: ${label} → ${reply}`);
        assert.ok(seg53, `EB 53 must be answered in the set location: ${label} → ${reply}`);
        assert.match(seg89, /карта|мап|maps\.google|близина|се наоѓа|Аеродром/iu,
          `EB 89 carries its own location line: ${label} → ${seg89}`);
        assert.match(seg53, /карта|мап|maps\.google|близина|се наоѓа|Аеродром/iu,
          `EB 53 carries its own location line: ${label} → ${seg53}`);
        assert.match(seg89, /maps\.google\.com/iu, `EB 89 has its own pin: ${label} → ${seg89}`);
        assert.match(seg53, /maps\.google\.com/iu, `EB 53 has its own pin: ${label} → ${seg53}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
    h.offlineMap.close();
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('location-for-the-set reported replay: EB 89 and EB 53 each get their own landmark', async () => {
  const h = makeHandler();
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const { reply } = await h.run('KADE TOCNO SE NAOGJAAT ?');
    const seg89 = segmentFor(reply, 89);
    const seg53 = segmentFor(reply, 53);
    assert.match(seg89, /Авионче/u, `EB 89 serves its park landmark: ${reply}`);
    assert.match(seg53, /Бисер/u, `EB 53 serves the well-known mall, not Deni: ${reply}`);
    assert.doesNotMatch(seg53, /Deni Market|Дени Маркет/u, `Deni Market does not lead EB 53: ${reply}`);
    assert.match(reply, /maps\.google\.com/iu, `the reply carries a pin: ${reply}`);
    assert.ok(logs.some(l => /\[location-for-the-set\]/u.test(l) && /served=2|EB 89|EB 53/u.test(l)),
      `the set-location counter is logged: ${logs.join('\n')}`);
  } finally {
    console.log = origLog;
    h.offlineMap.close();
  }
});
