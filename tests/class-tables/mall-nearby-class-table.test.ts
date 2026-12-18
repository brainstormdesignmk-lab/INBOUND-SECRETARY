/**
 * GAP 4 — THE MALL-AS-NEARBY-LANDMARK CLASS TABLE.
 *
 * A client who says «близу мол» / «кај мол» / «near the mall» names a CLASS
 * of nearby landmark, not a specific mall. The map's generic-word veto
 * correctly refuses a bare class noun as a place name, but the proximity
 * phrase must still resolve to the nearest mall of that class (to the named
 * area when one is given, else to the city centre) instead of dropping the
 * anchor and re-asking the neighbourhood.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-mall-nearby-typos.json.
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
  { eb: 1, id: 1, location: 'Центар', address: 'Ул. Центар 1', price: 100000, bedrooms: 2, sqm: 50, size: '50 м²', service: 'buy', lat: 41.995, lon: 21.43 },
  { eb: 2, id: 2, location: 'Аеродром', address: 'Ул. Аеродром 1', price: 110000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 41.985, lon: 21.46 },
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
  const run = async (message: string) => {
    const chatId = `ct-mall-${++seq}`;
    const s = freshSession('test', chatId);
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { run };
}

const file = loadTypoFile('mall-nearby');
const rows = tableRows(file);
const MALL_RE = /(?:мол|mall|трговски центар|shopping|капитол|сити|бисери|лептокарија|дајмонд|рамстор|веро|тц)/iu;

test('mall-nearby class table: a proximity phrase + class noun resolves to a mall anchor', { skip: !hasMap && 'no offline map' }, async () => {
  const h = makeHandler();
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const message = `САКАМ ДА КУПАМ ДВОСОБЕН СТАН ${row.variant} ДО 150000`;
      const { s } = await h.run(message);
      assert.match(String(s.slots.poiAnchor ?? ''), MALL_RE,
        `the mall class anchor is bound: ${label} → ${JSON.stringify(s.slots)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('mall-nearby reported replay: «БЛИЗУ МОЛ» binds a mall instead of re-asking the area', { skip: !hasMap && 'no offline map' }, async () => {
  const h = makeHandler();
  const { reply, s } = await h.run('САКАМ ДА КУПАМ ДВОСОБЕН СТАН БЛИЗУ МОЛ ДО 150000');
  assert.match(String(s.slots.poiAnchor ?? ''), MALL_RE, `the anchor is a mall: ${JSON.stringify(s.slots)}`);
  assert.doesNotMatch(reply, /(?:кој дел од градот|во кој дел)/iu, `the area is not re-asked: ${reply}`);
});
