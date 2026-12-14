/**
 * THE [12:25]/[14:20] REPLAY — the record's own data, exactly as the field
 * transcript states it:
 *
 *   lastServedEntities: property 66 with anchor «Ленинова» and 490 m;
 *                       property 74 with anchor «Рузвелтова» and 170 m;
 *   servedSet = [66, 74].
 *
 *   [12:26] «КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА» → EB 66, never «490 не се појавува».
 *   [14:20] «ДВАТА БИ ГИ ПОСЕТИЛ» → the visit set is [66, 74]; EB 82 (a booking
 *           from 10.12) never enters it.
 *
 * The writer half is `tests/served-entities-writer.test.ts`; this file pins the
 * READER against the exact entities of the capture, independent of the map's
 * geometry (the production feed's rows are not in the test fixture).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();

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

const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 10', price: 137000, service: 'buy', bedrooms: 3, sqm: 79, size: '79 м²', lat: 41.99, lon: 21.43 } as Property,
  { eb: 74, id: 74, location: 'Центар', address: 'РУЗВЕЛТОВА 30', price: 190000, service: 'buy', bedrooms: 3, sqm: 72, size: '72 м²', lat: 41.991, lon: 21.431 } as Property,
  { eb: 82, id: 82, location: 'Центар', address: 'УЛ. СТАРА 5', price: 150000, service: 'buy', bedrooms: 3, sqm: 78, size: '78 м²', lat: 41.992, lon: 21.432 } as Property,
];

function makeHandler(chatId: string) {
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
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, say, sessions, chatId };
}

/** The field capture's own record. */
const captureRecord = () => [
  { type: 'property' as const, propertyId: 66 },
  { type: 'distance' as const, propertyId: 66, anchor: 'Ленинова', distanceM: 490 },
  { type: 'property' as const, propertyId: 74 },
  { type: 'distance' as const, propertyId: 74, anchor: 'Рузвелтова', distanceM: 170 },
];

function seedSession(h: ReturnType<typeof makeHandler>) {
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  // THE STALE SLOTS THE BUG READ: the panel's pair 66 + 82 and a booking from
  // 10.12 — neither is what the last answer served.
  s.slots.presentedIds = [66, 82];
  s.slots.currentBatch = [66, 82];
  s.slots.visitEbs = [66, 82];
  s.slots.lastServedEntities = captureRecord();
  s.slots.servedSet = [66, 74];
  s.slots.recentServedEntities = [captureRecord()];
  h.sessions.set(s);
  return s;
}

test('[12:25] «КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА» resolves to EB 66 from the record', async () => {
  const h = makeHandler('replay-1226');
  seedSession(h);
  const reply = await h.say('КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА');
  const s = h.sessions.get(h.chatId)!;
  assert.match(reply, /Евидентен број 66/u, `the row at 490 m is EB 66: ${reply}`);
  assert.doesNotMatch(reply, /490 не се појавува|не се појавува во моменталната листа/iu,
    `the distance is not a listing: ${reply}`);
  assert.match(reply, /на 490 метри од Ленинова/u,
    `the answer repeats the measured distance and street: ${reply}`);
  assert.equal(s.slots.propertyId, 66, 'the named row is the subject');
});

test('[14:20] «ДВАТА БИ ГИ ПОСЕТИЛ» resolves to servedSet [66, 74] — EB 82 never enters', async () => {
  const h = makeHandler('replay-1420');
  const s = seedSession(h);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const trip = (h.handler as any).multiVisitEbs(s, 'ДВАТА БИ ГИ ПОСЕТИЛ') as number[];
  assert.deepEqual(trip.slice().sort((a, b) => a - b), [66, 74],
    `the visit set is the answered set: ${JSON.stringify(trip)}`);
  assert.equal(trip.includes(82), false, 'the 10.12 booking never enters the visit');
  assert.deepEqual((s.slots.visitEbs ?? []).slice().sort((a, b) => a - b), [66, 74],
    `the remembered visit set is the answered set: ${JSON.stringify(s.slots.visitEbs)}`);
});
