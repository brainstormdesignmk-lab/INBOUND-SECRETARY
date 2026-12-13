/**
 * THE [19:19] CAPTURE — «ИМА УШТЕ 3 СТАНОВИ» → «ПРОДОЛЖИ» → «ОВА СЕ СИТЕ».
 *
 *   [19:18] ЛИНА:  «… најблиску што имам е трисобен стан на 50 m. Дали сакате
 *                  да Ви го покажам?»  +  «Има уште 3 станови кои одговараат
 *                  на Вашите барања.»
 *   [19:19] КЛИЕНТ: «ПРОДОЛЖИ»
 *   [19:19] ЛИНА:  «Ова се сите достапни опции во моментов што ги имам во
 *                  записите за оваа локација…»        ← contradicts the count
 *
 * The count was stated WITHOUT a question (the same message already asked the
 * near-miss one), so no one-turn promise was armed. «ПРОДОЛЖИ» then matched no
 * lane: `detectMoreStockRequest` needs a stock object, the router's `offered`
 * arm needs `moreOfferPending`, and the turn fell to the LLM — which invented
 * «these are all the options» over a ladder that still held three rows.
 *
 * The count is a promise the appliance must keep: «продолжи» refers to the
 * LADDER's remainder, and the next pair is served from it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectRemainderContinue } from '../src/llm/deterministic';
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
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  get healthy(): boolean { return true; }
}

// Five flats under the same criteria; the first pair (1, 2) is already on the
// table and the ladder counted the other three.
const ROWS: Property[] = [1, 2, 3, 4, 5].map(n => ({
  eb: n, id: n, location: 'Карпош', address: `УЛ. ТЕСТ ${n}`,
  price: 140000 + n * 10000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy',
}));

test('«ПРОДОЛЖИ» is the continuation imperative, and only that', () => {
  assert.equal(detectRemainderContinue('ПРОДОЛЖИ'), true);
  assert.equal(detectRemainderContinue('продолжете'), true);
  assert.equal(detectRemainderContinue('PRODOLZI'), true);
  assert.equal(detectRemainderContinue('ПРОДОЛЖИ СО ЛИСТАТА'), true);
  assert.equal(detectRemainderContinue('продолжи понатаму'), true);
  // A sentence that carries its own object is a different turn.
  assert.equal(detectRemainderContinue('ПРОДОЛЖИ ДА БАРАМЕ ДРУГА НАСЕЛБА'), false);
  assert.equal(detectRemainderContinue('ДА'), false);
  assert.equal(detectRemainderContinue('ПРОДОЛЖИ СО ПОСЕТАТА'), false);
});

test('the counted remainder is served on «ПРОДОЛЖИ», never denied', async () => {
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

  const chatId = 'remainder-continue';
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.budget = '250000';
  session.slots.bedroomsMin = 2;
  session.slots.bedroomsMax = 2;
  // The state her note left: the pair on the table, three rows counted.
  session.slots.currentBatch = [1, 2];
  session.slots.presentedIds = [1, 2];
  session.slots.ladderQueue = [3, 4, 5];
  session.slots.batchRemainder = {
    n: 3, ids: [1, 2], noun: 'стан', plural: 'станови', pronoun: 'го', queue: [3, 4, 5],
  };
  sessions.set(session);

  await handler.handle('test', chatId, 'ПРОДОЛЖИ');
  const reply = sent[sent.length - 1] ?? '';
  const after = sessions.get(chatId)!;

  // THE COUNTED ROWS ARE SERVED — the ladder's own remainder, in its own
  // order (the carve ranks the pool; which two of the three lead is the
  // ladder's business, that they are the counted ones is the contract).
  const served = [3, 4, 5].filter(eb => new RegExp(`Евидентен број ${eb}\\b`, 'u').test(reply));
  assert.equal(served.length, 2, `two of the counted flats are served: ${reply}`);
  // A row already on the table is never re-served.
  assert.doesNotMatch(reply, /Евидентен број (?:1|2)\b/u, `the shown pair is not repeated: ${reply}`);
  // NEVER the contradiction the client saw.
  assert.doesNotMatch(reply, /сите достапни опции|ги покажав сите|немам повеќе/iu,
    `the count may not be denied one turn later: ${reply}`);
  // …AND THE BATCH MOVED onto the counted rows.
  assert.equal(after.slots.currentBatch.length, 2);
  assert.ok(after.slots.currentBatch.every(id => [3, 4, 5].includes(id)),
    `the batch is the counted remainder: ${JSON.stringify(after.slots.currentBatch)}`);
  assert.ok(after.slots.presentedIds.includes(after.slots.currentBatch[0]!));
});
