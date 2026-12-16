/**
 * THE LANDMARK-ANCHOR CLASS TABLE (Pattern 12).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-landmarks-typos.json. The expected
 * resolution: the landmark anchor is resolved against the shipped map, the
 * served cards state their measured distance to it, and the distance entity
 * is recorded.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const file = loadTypoFile('landmarks');
const rows = tableRows(file);
const CRITERIA = 'DO 3800E ZA M2 DVOSOBEN ILI TROSOBEN';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

let rowsNow: Property[] = [];
class MutableProps extends PropertyService {
  constructor() { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return rowsNow; }
  async getByEb(eb: number): Promise<Property | undefined> { return rowsNow.find(p => p.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return rowsNow.find(p => p.id === id); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new MutableProps();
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
  return { sessions, sent, handler };
}

const at = (point: { lat: number; lon: number }, d: number): { lat: number; lon: number } =>
  ({ lat: point.lat + d / 111132, lon: point.lon });

const ROW = (eb: number, point: { lat: number; lon: number }, d: number): Property => ({
  eb, id: eb, location: 'Центар', address: `УЛ. ТЕСТ ${eb}`, price: 185000,
  bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', ...at(point, d),
});

test('landmarks class table: every row resolves the anchor and measures the distance', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const h = makeHandler();
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const failures: string[] = [];
  let seq = 0;
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const chatId = `ct-lm-${++seq}`;
      const s = freshSession('test', chatId);
      s.state = 'discovery';
      s.slots.service = 'buy';
      h.sessions.set(s);
      h.sent.length = 0;
      await h.handler.handle('test', chatId, `SAKAM DA KUPAM STAN ${row.variant}`);
      const s1: ChatSession = h.sessions.get(chatId)!;
      const anchors = [s1.slots.poiAnchor, ...(s1.slots.streetAnchors ?? [])]
        .filter((x): x is string => typeof x === 'string' && x.length > 0);
      let point: { lat: number; lon: number } | undefined;
      for (const a of anchors) {
        const hit = lm.findPlace(a) ?? map.geocodeAddress(a);
        if (hit) { point = { lat: hit.lat, lon: hit.lon }; break; }
      }
      assert.ok(point, `the landmark anchor resolves on the map: ${label} → anchors=${JSON.stringify(anchors)} firstReply=${h.sent.join(' ').slice(0, 160)}`);
      rowsNow = [ROW(78, point, 300), ROW(77, point, 340)];
      h.sent.length = 0;
      await h.handler.handle('test', chatId, CRITERIA);
      const reply = h.sent.join('\n');
      const s2 = h.sessions.get(chatId)!;
      assert.match(reply, /на \d+ (?:m|м|метри) од /iu,
        `the card carries its measured distance to the landmark: ${label} → ${reply.slice(0, 320)}`);
      assert.ok((s2.slots.lastServedEntities ?? []).some(e => e.type === 'distance' && typeof e.distanceM === 'number'),
        `the landmark distance entity is recorded: ${label} → ${JSON.stringify(s2.slots.lastServedEntities)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 10).join('\n')}`);
});
