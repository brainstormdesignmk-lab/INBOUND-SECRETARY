import test from 'node:test';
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

/**
 * STREET IN LOCATE (2026-12-07).
 *
 * The discovery lane already reads a street as an AREA ANSWER (a street fills
 * `location`, never `poiAnchor`, never spoken). The card states were blind to
 * the same sentence: a client holding a card asking «ДАЛИ ИМАТЕ СТАН НА
 * ЛЕНИНОВА?» got no stock, «КАДЕ Е ЛЕНИНОВА?» got the EB invitation, and a
 * scheduling instruction could be misread as a stock/area query.
 *
 * Three behaviours, one reader (handlers/streetGeography.streetEvidence):
 *   • stock on the street — filtered by the ROW'S OWN ADDRESS, opened by the
 *     AREA (the street is never repeated), an honest «немам» when empty;
 *   • a street where-is — the street's area, never a pin or a house number;
 *   • a scheduling mention — no stock serve, no echo, the visit lane keeps it.
 */

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async locations(): Promise<string[]> {
    return [...new Set(this.rows.map(r => (r.location ?? '').trim()).filter(Boolean))];
  }
  get healthy(): boolean { return true; }
}

const ROWS: Property[] = [
  { eb: 31, id: 31, location: 'Центар', address: 'Ул. Ленинова 9', price: 150000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 42.0030, lon: 21.4265 },
  { eb: 32, id: 32, location: 'Центар', address: 'Ул. Ленинова 72', price: 130000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 41.9977, lon: 21.4227 },
  { eb: 35, id: 35, location: 'Карпош III', address: 'Ул. Прашка 12', price: 120000, bedrooms: 2, sqm: 50, size: '50 м²', service: 'buy', lat: 42.0050, lon: 21.3970 },
];

function makeHandler(rows: Property[], id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', id, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId: id };
}

/** Put the session in the seen-property funnel with one card on the table —
 *  the state a client is in when he asks about a street he just heard of. */
function primeLocate(sessions: SessionStore, chatId: string, eb: number): void {
  const s = sessions.get(chatId)!;
  s.state = 'property_locate';
  s.slots.propertyId = eb;
  s.slots.currentBatch = [eb];
  s.slots.presentedIds = [eb];
  sessions.set(s);
}

test('stock on the street: the street\'s OWN rows are served, the street is never repeated', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-stock');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);

  const reply = await say('DALI IMATE STAN NA ЛЕНИНОВА');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'presentation', reply);
  assert.deepEqual([...(s.slots.currentBatch ?? [])].sort(), [31, 32],
    `only the rows whose own address is on the street: ${reply}`);
  assert.doesNotMatch(reply, /Ленинова|Leninova/iu,
    `the exact street is never served back: ${reply}`);
  assert.match(reply, /Центар/u, `the opener names the area: ${reply}`);
  assert.doesNotMatch(reply, /Прашка/u, 'another street\'s row is not mixed in');
});

test('nothing on the street is said honestly, with no street echo and no card', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-empty');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);

  const reply = await say('DALI IMATE STAN NA РУЗВЕЛТОВА');
  const s = sessions.get(chatId)!;
  assert.match(reply, /немам/iu, reply);
  assert.doesNotMatch(reply, /Рузвелтова/iu, `the street is not repeated: ${reply}`);
  assert.equal(s.state, 'property_locate', 'an empty street does not hijack the funnel');
  assert.deepEqual(s.slots.currentBatch, [31], 'the batch is untouched');
});

test('a where-is about a street answers its area, never a pin or an EB invite', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-where');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);

  const reply = await say('KADE E ЛЕНИНОВА?');
  assert.match(reply, /Улицата/iu, `the subject is the street: ${reply}`);
  assert.match(reply, /Центар/u, `the map/feed area is the answer: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен/u, `no EB invitation for a geography question: ${reply}`);
  assert.equal(sessions.get(chatId)!.slots.poiAnchor, undefined, 'a street is not an anchor');
});

test('a FLAT question naming a street stays on the privacy lane', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-flat');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);

  const reply = await say('KADE E STANOT NA ЛЕНИНОВА?');
  assert.doesNotMatch(reply, /Улицата Ленинова/u,
    `a flat's address is not answered as street geography: ${reply}`);
});

test('a scheduling mention is not a stock query and is never echoed', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-sched');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);
  const before = sessions.get(chatId)!.slots.currentBatch;

  const reply = await say('DOJDI NA ЛЕНИНОВА 12');
  const s = sessions.get(chatId)!;
  assert.doesNotMatch(reply, /Ленинова/iu, `the meeting street is not repeated: ${reply}`);
  assert.deepEqual(s.slots.currentBatch, before, 'no stock serve was triggered');
  assert.notEqual(s.state, 'presentation', 'the turn did not become a card serve');
});
