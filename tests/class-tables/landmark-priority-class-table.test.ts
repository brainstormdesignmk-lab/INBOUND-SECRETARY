/**
 * CLASS — LANDMARK PRIORITY (the 20:35–20:54 capture, EB 53).
 *
 * The EB 53 roster held a pharmacy and Deni Market (a local shop), so the
 * answer named the small local shop although ТЦ Бисер / Biser Shopping Center
 * is the well-known landmark in the same block. The contract: the priority
 * record orders well-known landmarks ahead of local shops, while a feed roster
 * that already leads with a well-known landmark keeps its order.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-landmark-priority-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadConfig } from '../../src/config';
import { Db } from '../../src/store/db';
import { SessionStore, freshSession } from '../../src/fsm/session';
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
import { typeRank } from '../../src/geo/types';
import { LlmClient } from '../../src/llm/types';
import { loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const cfg = loadConfig();
const PROP = { lat: 42.0, lon: 21.43 };
const PIN_SMALL = 'https://maps.google.com/?q=42.00040,21.43020';
const PIN_BIG = 'https://maps.google.com/?q=42.00080,21.43060';

function minMap(): OfflineMapStore {
  const mapPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lmk-')), 'map.db');
  writeMap(mapPath, [], []);
  return new OfflineMapStore(mapPath);
}

function roster(entries: Array<{ landmark: string; type: string }>) {
  return entries.map((e, i) => ({
    landmark: e.landmark,
    type: e.type,
    distance_m: i === 0 ? 80 : 120,
    maps_url: i === 0 ? PIN_SMALL : PIN_BIG,
  }));
}

const rows = tableRows(loadTypoFile('landmark-priority'));

test('landmark-priority class table: well-known landmarks lead the local shop', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const failures: string[] = [];
  const map = minMap();
  const svc = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const feedRoster = row.form === 'small_shop_candidate'
          ? roster([
              { landmark: row.variant, type: 'Supermarket' },
              { landmark: 'Biser Shopping Center', type: 'mall' },
            ])
          : roster([
              { landmark: 'Deni Market', type: 'Supermarket' },
              { landmark: row.variant, type: 'mall' },
            ]);
        const result = svc.nearbyLandmarks({
          id: 1, eb: 53, address: 'Ул. Тест 1', location: 'Аеродром',
          lat: PROP.lat, lon: PROP.lon, geo_source: 'stored',
          landmarks: feedRoster as never,
        });
        assert.ok(result.length >= 2, `${label}: both candidates stay in the rotation`);
        if (row.form === 'small_shop_candidate') {
          assert.equal(result[0]!.landmark, 'Biser Shopping Center',
            `${label}: the well-known landmark leads, not the local shop: ${JSON.stringify(result)}`);
          assert.ok(result.some(r => r.landmark === row.variant),
            `${label}: the local shop stays in the rotation: ${JSON.stringify(result)}`);
        } else {
          assert.equal(result[0]!.landmark, row.variant,
            `${label}: the well-known candidate leads, not Deni: ${JSON.stringify(result)}`);
          assert.ok(typeRank(result[0]!.type) >= 4,
            `${label}: the leading candidate is in the well-known tier: ${JSON.stringify(result[0])}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    map.close();
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('landmark-priority: a local-shop-only roster is topped up with the map well-known landmark', () => {
  const mapPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lmk-map-')), 'map.db');
  writeMap(mapPath, [
    { name: 'Biser Shopping Center', type: 'Shopping mall', lat: 42.00080, lon: 21.43060, source: 'google', review_count: 329 },
  ] as never, []);
  const map = new OfflineMapStore(mapPath);
  const svc = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  try {
    const result = svc.nearbyLandmarks({
      id: 53, eb: 53, address: 'Ул. ТЦ Бисер 2', location: 'Аеродром',
      lat: PROP.lat, lon: PROP.lon, geo_source: 'stored',
      landmarks: roster([{ landmark: 'Deni Market', type: 'Supermarket' }]) as never,
    });
    assert.ok(result.length >= 2,
      `the map well-known landmark joins the roster: ${JSON.stringify(result)}`);
    assert.equal(result[0]!.landmark, 'Biser Shopping Center',
      `the well-known landmark leads the local shop: ${JSON.stringify(result)}`);
    assert.ok(result.some(r => r.landmark === 'Deni Market'),
      `the local shop stays in the rotation: ${JSON.stringify(result)}`);
  } finally {
    map.close();
  }
});

/** EB 53 of the capture, end to end through the real handler. */
const EB53: Property = {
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
} as unknown as Property;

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

test('landmark-priority reported replay: EB 53 answers «каде е 53?» with Бисер, not Deni Market', async () => {
  const mapPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lmk-53-')), 'map.db');
  writeMap(mapPath, [
    { name: 'Pharmacy Biser', type: 'Pharmacy', lat: 41.98484, lon: 21.46604, source: 'google', review_count: 12 },
    { name: 'Deni Market', type: 'Supermarket', lat: 41.98431, lon: 21.46531, source: 'osm' },
    { name: 'Eurofarm', type: 'Pharmacy', lat: 41.98545, lon: 21.46521, source: 'google', review_count: 30 },
    { name: 'ТЦ Бисер', type: 'Shopping mall', lat: 41.9850, lon: 21.4660, source: 'google', review_count: 329 },
  ] as never, []);
  const map = new OfflineMapStore(mapPath);
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps([EB53]);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const chatId = 'ct-landmark-53';
  const s = freshSession('test', chatId);
  s.slots.propertyId = 53;
  s.slots.interestedPropertyId = 53;
  s.slots.presentedIds = [53];
  s.slots.currentBatch = [53];
  sessions.set(s);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    await handler.handle('test', chatId, 'KADE E 53?');
    const reply = sent[sent.length - 1] ?? '';
    assert.match(reply, /Бисер/u, `the well-known mall leads: ${reply}`);
    assert.doesNotMatch(reply, /Deni Market|Дени Маркет/u, `Deni Market is not the EB 53 answer: ${reply}`);
    assert.ok(logs.some(l => /\[landmark-priority\]/u.test(l) && /Бисер|Biser/u.test(l) && /well-known/iu.test(l)),
      `the priority counter is logged: ${logs.join('\n')}`);
  } finally {
    console.log = origLog;
    map.close();
  }
});
