/**
 * ONE TURN = ONE POOL (the [08:23] capture's real cause).
 *
 * `loadProps` runs twice in a turn: once for the serve, once when a later lane
 * re-reads. The ring state it writes belongs to the pool it measured, so the
 * second call over the SAME criteria cleared `poiTooFarAsk` the same turn had
 * armed and returned an empty batch. The [08:23] turn then said «Моментално во
 * системот нема трособни до 190.000 евра во Аеродром» while EB 75/82/88 were
 * exactly that.
 *
 * Pinned here at the seam: an identical second read is served from the turn's
 * memo and leaves the ring decision alone; a genuinely changed criteria still
 * reads a fresh pool.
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

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('off'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; }
}

const AERODROM: Property[] = [
  { eb: 75, id: 75, location: 'Аеродром', price: 154000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy', lat: 41.9930, lon: 21.4500 },
  { eb: 82, id: 82, location: 'Аеродром', price: 143000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 41.9946, lon: 21.4505 },
];

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(AERODROM);
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async () => undefined });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  return { handler, sessions };
}

test('a second identical loadProps in one turn does not clear the ring it armed', async () => {
  const { handler, sessions } = makeHandler();
  await handler.handle('test', 'pool-once', 'ЗДРАВО КАКО СТЕ');
  const session = sessions.get('pool-once')!;
  Object.assign(session.slots, {
    service: 'buy', location: 'Аеродром', bedrooms: 3, house: false, budget: '190000',
    poiAnchor: 'Беверли Хилс', presentedIds: [], currentBatch: [],
  });
  session.state = 'presentation';
  sessions.set(session);

  const first = await (handler as unknown as { loadProps: (s: typeof session, a: boolean, b: boolean) => Promise<Property[]> })
    .loadProps(session, false, false);
  // Аеродром stock is ~3 km from Беверли Хилс: the ring withheld it.
  assert.deepEqual(first, [], 'the ring withheld the far pool');
  assert.equal(session.slots.poiTooFarAsk, true, 'the ring ask is armed');
  const nearest = session.slots.poiNearestId;

  const second = await (handler as unknown as { loadProps: (s: typeof session, a: boolean, b: boolean) => Promise<Property[]> })
    .loadProps(session, false, false);
  assert.deepEqual(second, [], 'the same pool, not a re-measured empty batch');
  assert.equal(session.slots.poiTooFarAsk, true,
    'the ring ask survives the second pass — this exact clearing produced «нема трособни»');
  assert.equal(session.slots.poiNearestId, nearest, 'the measured row is still recorded');
});

test('a changed criteria still reads a fresh pool in the same turn', async () => {
  const { handler, sessions } = makeHandler();
  await handler.handle('test', 'pool-fresh', 'ЗДРАВО КАКО СТЕ');
  const session = sessions.get('pool-fresh')!;
  Object.assign(session.slots, {
    service: 'buy', location: 'Аеродром', bedrooms: 3, house: false, budget: '190000',
    poiAnchor: 'Беверли Хилс', presentedIds: [], currentBatch: [],
  });
  session.state = 'presentation';
  sessions.set(session);

  const load = handler as unknown as { loadProps: (s: typeof session, a: boolean, b: boolean) => Promise<Property[]> };
  await load.loadProps(session, false, false);
  assert.equal(session.slots.poiTooFarAsk, true);

  // The widen release: the anchor no longer bounds the answer.
  session.slots.poiWidenScope = 'area';
  const fresh = await load.loadProps(session, false, false);
  assert.equal(fresh.length, 2, 'a released ring serves the same-naselba stock');
  assert.equal(session.slots.poiTooFarAsk, undefined, 'the released search is not a ring ask');
});
