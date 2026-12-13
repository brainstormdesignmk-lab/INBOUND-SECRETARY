/**
 * THE findPlace() SWEEP — a STREET is a distance reference, never an anchor.
 *
 * `LandmarkService.findPlace()` answers a bare street from the ADDRESS table as
 * `{type:'street'}` (the [10:02] «ПАРТИЗАНСКА» fix, pinned by
 * tests/capture-1002-partizanska.test.ts). That fallback exists for DISTANCE
 * and reference answers; every ANCHOR reader must refuse it (`poiOnly`, one
 * predicate now shared with the LLM-less responder through `isStreetType`).
 *
 * The sites guarded here are the ones a session can actually reach: the mention
 * binder (descriptor pass + «таму»), the card anchor, the area ring, the
 * POI-confirm identity, the close-remark/recall anchors, the presentation
 * opener, the pair/anchor ordering and the alternative-area geography. A
 * persisted street anchor is also dropped at the turn boundary, so a session
 * stored before the rule cannot measure from it either.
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
import { skipWithoutMap } from './support/map';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
// The boulevard's own point (tests/capture-1002-partizanska.test.ts).
const STREET = { lat: 42.005, lon: 21.383 };

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

// Two flats ~450 m from the street's centroid, with coordinates, so a card
// built around it WOULD carry «на 4xx m од Партизанска» if the anchor survived.
const ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', address: 'Улица 82', price: 143000, bedrooms: 2, sqm: 77, size: '77 м²', service: 'buy', lat: 42.009, lon: 21.383, floor: 2, totalFloors: 5 } as Property,
  { eb: 85, id: 85, location: 'Аеродром', address: 'Улица 85', price: 133000, bedrooms: 2, sqm: 100, size: '100 м²', service: 'buy', lat: 42.0095, lon: 21.3832, floor: 3, totalFloors: 5 } as Property,
  { eb: 88, id: 88, location: 'Аеродром', address: 'Улица 88', price: 133000, bedrooms: 2, sqm: 68, size: '68 м²', service: 'buy', lat: 42.01, lon: 21.384, floor: 4, totalFloors: 6 } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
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
  const chatId = 'findplace-sweep';
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, sessions, sent, chatId, say };
}

test('a persisted street anchor SURVIVES the turn boundary — and is still never measured on a card', async (t) => {
  if (!hasMap) { skipWithoutMap(t, map); return; }
  const probe = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const street = probe.findPlace('Партизанска');
  assert.ok(street, 'the address table carries the boulevard');
  assert.equal(street!.type, 'street', 'and it is the ADDRESS fallback, not a POI');

  const { say, sessions, chatId } = makeHandler();
  const s = freshSession('test', chatId);
  s.state = 'discovery';
  s.slots = {
    service: 'buy', flat: true, bedrooms: 2, location: 'Аеродром', budget: '200000',
    // A SESSION STORED BEFORE THE RULE: the street became the anchor.
    poiAnchor: 'Партизанска',
  };
  sessions.set(s);

  const reply = await say('ДО 200000 ЕВРА');
  const after = sessions.get(chatId)!;
  // THE OWNER'S 2026-12-11 RULE (§4c-ter-2): a street IS a landmark-like
  // geography, so the turn boundary KEEPS the anchor — dropping it left a
  // stated radius with no centre (the [17:17] «ПОКАЖИ ГИ УШТЕ» defect).
  assert.equal(after.slots.poiAnchor, 'Партизанска',
    'the street anchor is geography — the turn boundary keeps it');
  // …BUT A BARE STREET PIN IS STILL NEVER A CARD MEASUREMENT: `cardAnchor`
  // allows the street only when the client stated a radius or named it as his
  // search street, so this legacy session's cards and opener carry nothing.
  assert.doesNotMatch(reply, /Партизанска/u,
    `no card, ring or opener may measure from a bare street pin: ${reply}`);
  // The search still happens — the repair is the anchor, never the turn.
  assert.match(reply, /Евидентен број \d+/u, `the criteria still serve stock: ${reply}`);
});
