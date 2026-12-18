/**
 * GAP 1 — THE TWO-ANCHOR PLACE CRITERION CLASS TABLE.
 *
 * A message that names an AREA and a LANDMARK as two sides of one ask must
 * keep BOTH geographies across the following funnel turns. The reported
 * failure: «ВО ДЕБАР МААЛО И КАЈ КАПИТОЛ МОЛ» stored the anchor, but the
 * next turn («ДО 150000») dropped it because only the «ИЛИ» spelling armed
 * `areaAlternative` / `poiPlaces`. The search then locked to Дебар Маало and
 * the stock near Капитол never entered the pool.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-two-anchor-place-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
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
import { OfflineMapStore } from '../../src/geo/offlineMap';
import { LlmClient } from '../../src/llm/types';
import { loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const cfg = loadConfig();
const hasMap = !!cfg.skopjePoisDb && fs.existsSync(cfg.skopjePoisDb);

const ROWS: Property[] = [
  { eb: 1, id: 1, location: 'Центар', address: 'Ул. Дебар Маало 1', price: 100000, bedrooms: 2, sqm: 50, size: '50 м²', service: 'buy', lat: 41.995, lon: 21.43 },
  { eb: 2, id: 2, location: 'Центар', address: 'Ул. Дебар Маало 2', price: 110000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 41.994, lon: 21.431 },
  { eb: 3, id: 3, location: 'Аеродром', address: 'Ул. Три Бисери 1', price: 90000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: 41.985, lon: 21.46 },
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake'); }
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  let seq = 0;
  const runSeq = async (messages: string[]) => {
    const chatId = `ct-two-anchor-${++seq}`;
    const s = freshSession('test', chatId);
    sessions.set(s);
    const replies: string[] = [];
    for (const message of messages) {
      sent.length = 0;
      await handler.handle('test', chatId, message);
      replies.push(sent.join('\n'));
    }
    return { replies, s: sessions.get(chatId)! };
  };
  return { runSeq };
}

const file = loadTypoFile('two-anchor-place');
const rows = tableRows(file);

test('two-anchor-place class table: area + landmark keeps both geographies across the budget turn', { skip: !hasMap && 'no offline map' }, async () => {
  const h = makeHandler();
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { s } = await h.runSeq([row.variant, 'ДО 150000']);
      assert.ok(s.slots.poiAnchor, `the landmark anchor survives the budget turn: ${label} → ${JSON.stringify(s.slots)}`);
      assert.ok((s.slots.poiPlaces?.length ?? 0) >= 1 || !!s.slots.areaAlternative,
        `the area/landmark pair is recorded as two geographies: ${label} → ${JSON.stringify({ anchor: s.slots.poiAnchor, places: s.slots.poiPlaces, alt: s.slots.areaAlternative })}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('two-anchor-place reported replay: «ВО ДЕБАР МААЛО И КАЈ КАПИТОЛ МОЛ» keeps Капитол after «ДО 150000»', { skip: !hasMap && 'no offline map' }, async () => {
  const h = makeHandler();
  const { s } = await h.runSeq(['САКАМ ДА КУПАМ СТАН ВО ДЕБАР МААЛО И КАЈ КАПИТОЛ МОЛ', 'ДО 150000']);
  assert.match(String(s.slots.poiAnchor ?? ''), /Капитол/iu, `the anchor is Капитол: ${JSON.stringify(s.slots)}`);
  assert.ok((s.slots.poiPlaces?.length ?? 0) >= 1 || !!s.slots.areaAlternative,
    `the pair is still on file after the budget answer: ${JSON.stringify(s.slots)}`);
});
