/**
 * INSPECTOR CLASS TABLE — THE OBSERVED TYPO RESOLUTION
 * (Bug 4, the 17:45 class).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-typo-resolution-typos.json:
 *
 *   availability_question → «ДАЛИ СЕ ПРОДАЦА УШТЕ ТОА?» / «dali se prodaca
 *                           uste toa» resolves as the sale-availability ask,
 *                           records the typed contact_owner proposal for EB 95,
 *                           and never falls to the location-confirm lane or the
 *                           generic fallback;
 *   location_question     → «cate e» / «cate se naogja» resolves as the
 *                           where-is ask and serves the location answer.
 *
 * Written BEFORE the fix. On the current tree the misspelled sale/location
 * rows fail (and the canonical sale rows do not record the proposal).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore, writeMap } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';

const cfg = loadConfig();
class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const BASE = { lat: 42.0000, lon: 21.4300 };
const north = (d: number) => ({ lat: BASE.lat + d / 111132, lon: BASE.lon });

function buildMap(): { map: OfflineMapStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-typo-resolution-'));
  const dbPath = path.join(dir, 'map.db');
  const origLog = console.log;
  console.log = () => { /* quiet writeMap */ };
  try {
    writeMap(dbPath, [
      { name: 'Астера Апартмански Хотел', type: 'hotel', ...north(50), source: 'osm' },
      { name: 'Маџар Маало', type: 'suburb', ...north(40), source: 'osm' },
      { name: 'Вип Пошта', type: 'post_office', ...north(2600), source: 'osm' },
    ], []);
  } finally { console.log = origLog; }
  return { map: new OfflineMapStore(dbPath), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Дебар Маало', address: 'УЛ. ТЕСТ 95', details: 'Стан во Дебар Маало во нова зграда.', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', yearBuilt: 2025, ...BASE, geo_source: 'osm_building' } as Property,
  { eb: 91, id: 91, location: 'Центар', address: 'Ѓуро Гјонович 10, Маџар Маало', details: 'Стан во Маџар Маало.', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', ...BASE, geo_source: 'osm_building' } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

function makeHandler(map: OfflineMapStore) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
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
  let seq = 0;
  const run = async (form: string, message: string): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-typo-${++seq}`;
    const s = freshSession('test', chatId);
    s.slots.service = 'buy';
    if (form === 'availability_question') {
      s.state = 'property_query';
      s.slots.propertyId = 95;
      s.slots.interestedPropertyId = 95;
      s.slots.presentedIds = [95];
      s.slots.currentBatch = [95];
    } else {
      s.state = 'property_locate';
      s.slots.location = 'Центар';
      s.slots.propertyId = 91;
      s.slots.interestedPropertyId = 91;
      s.slots.presentedIds = [91];
      s.slots.currentBatch = [91];
      s.slots.askedEb = 91;
    }
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { run };
}

const FALLBACK_CLOSING = /Мило ми е што Ве интересира недвижноста/iu;

test('typo-resolution class table: every row resolves the observed typo to the right lane', async () => {
  const { map, cleanup } = buildMap();
  try {
    const file = loadTypoFile('typo-resolution');
    const rows = tableRows(file);
    assert.ok(rows.length >= 100, `the class table must carry the full variant/typo grid (got ${rows.length})`);
    const h = makeHandler(map);
    const failures: string[] = [];
    const origLog = console.log;
    console.log = () => { /* quiet the per-turn stream for the table loop */ };
    try {
      for (const row of rows) {
        const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
        try {
          assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
          assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
          const { reply, s } = await h.run(row.form, row.variant);
          assert.ok(!FALLBACK_CLOSING.test(reply), `never the generic fallback: ${label} → ${reply.slice(0, 200)}`);
          if (row.form === 'availability_question') {
            assert.match(reply, /достап|сопственик/iu,
              `the availability ack is served: ${label} → ${reply.slice(0, 220)}`);
            assert.equal(s.pendingActionProposal?.action, 'contact_owner',
              `the typed contact_owner proposal is recorded: ${label} → ${JSON.stringify(s.pendingActionProposal)}`);
            assert.deepEqual(s.pendingActionProposal?.propertyIds, [95],
              `the proposal is for EB 95: ${label}`);
          } else {
            assert.match(reply, /во близина на|населбата/iu,
              `the location answer is served: ${label} → ${reply.slice(0, 220)}`);
            assert.ok(!/Вип/iu.test(reply), `the far VIP Пошта is never called nearby: ${label}`);
          }
        } catch (e) {
          failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
        }
      }
    } finally {
      console.log = origLog;
    }
    assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
  } finally {
    cleanup();
  }
});

test('17:45 replay rows: «ДАЛИ СЕ ПРОДАЦА УШТЕ ТОА?» and «cate e» resolve', async () => {
  const { map, cleanup } = buildMap();
  try {
    const h = makeHandler(map);
    const sale = await h.run('availability_question', 'ДАЛИ СЕ ПРОДАЦА УШТЕ ТОА?');
    assert.match(sale.reply, /достап|сопственик/iu, `the sale typo resolves to availability: ${sale.reply}`);
    assert.equal(sale.s.pendingActionProposal?.action, 'contact_owner');
    const where = await h.run('location_question', 'cate e');
    assert.match(where.reply, /во близина на|населбата/iu, `the where typo resolves to location: ${where.reply}`);
  } finally {
    cleanup();
  }
});
