/**
 * THE [21:18]→[21:19] CAPTURE — «Има уште 3 станови … Дали би сакале да Ви ги
 * покажам?» → «ПОКАЖИ ГИ» → «Прислушувам детално во текот на разговорот».
 *
 * The two-card reply carried a promise with a QUESTION, and the client answered
 * it with the question's own verb. The turn reached the MORE_STOCK lane, but
 * the session was still in `discovery` (the card serve never advanced it), so
 * `serveBatch` denied the batch and the generic acknowledgement answered a
 * question Lina had asked herself one message above.
 *
 * THE CONTRACT (the pending action proposal): the reply that makes the offer
 * records the promised set on the session with `promisedAction:
 * 'show_promised_set'`. The client's answer is resolved against that record
 * BEFORE the lane dispatch and the state gate, so the promised rows are served
 * even when the funnel state has not caught up.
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
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  get healthy(): boolean { return true; }
}

const ROWS: Property[] = [1, 2, 3, 4, 5].map(n => ({
  eb: n, id: n, location: 'Центар', address: `УЛ. ТЕСТ ${n}`,
  price: 140000 + n * 10000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy',
}));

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

test('[21:19] the remainder offer records the promised set on the proposal', async () => {
  const h = makeHandler('promised-writer');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.flat = true;
  s.slots.location = 'Центар';
  s.slots.budget = '250000';
  s.slots.bedroomsMin = 2;
  s.slots.bedroomsMax = 2;
  s.slots.currentBatch = [1, 2];
  s.slots.presentedIds = [1, 2];
  s.slots.ladderQueue = [3, 4, 5];
  s.slots.batchRemainder = {
    n: 3, ids: [1, 2], noun: 'стан', plural: 'станови', pronoun: 'го', queue: [3, 4, 5],
  };
  h.sessions.set(s);

  // The serve that carries the offer («Има уште … Дали би сакале да Ви ги
  // покажам?»): any lane crossing the send choke records the promise.
  const offered = await h.say('ПРОДОЛЖИ');
  assert.match(offered, /Има уште (?:еден|една|[\d]+) (?:стан|станови)/u,
    `the offer is stated: ${offered}`);
  const after = h.sessions.get(h.chatId)!;
  const promise = after.pendingActionProposal;
  assert.ok(promise, 'the offer is a pending action proposal');
  assert.equal(promise!.action, 'present_set', `the offer action: ${JSON.stringify(promise)}`);
  assert.equal(promise!.promisedAction, 'show_promised_set');
  assert.ok((promise!.promisedSet?.length ?? 0) > 0,
    `the promised set is recorded: ${JSON.stringify(promise)}`);
});

test('[21:19] «ПОКАЖИ ГИ» serves the promised set even in discovery', async () => {
  const h = makeHandler('promised-reader');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.flat = true;
  s.slots.location = 'Центар';
  s.slots.budget = '250000';
  s.slots.bedroomsMin = 2;
  s.slots.bedroomsMax = 2;
  s.slots.currentBatch = [1, 2];
  s.slots.presentedIds = [1, 2];
  s.slots.ladderQueue = [3, 4, 5];
  s.slots.batchRemainder = {
    n: 3, ids: [1, 2], noun: 'стан', plural: 'станови', pronoun: 'го', queue: [3, 4, 5],
  };
  h.sessions.set(s);

  await h.say('ПРОДОЛЖИ');
  const promised = h.sessions.get(h.chatId)!.pendingActionProposal?.promisedSet ?? [];
  assert.ok(promised.length > 0, 'setup: the promise is armed');

  // The live capture's FSM state: the cards were served, the state lagged.
  const live = h.sessions.get(h.chatId)!;
  live.state = 'discovery';
  h.sessions.set(live);

  const reply = await h.say('ПОКАЖИ ГИ');
  assert.doesNotMatch(reply, /Прислушувам детално/u,
    `the generic line answered the promise: ${reply}`);
  const served = promised.filter(eb => new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u').test(reply));
  assert.ok(served.length > 0, `the promised rows are served: ${reply}`);
  const next = h.sessions.get(h.chatId)!.pendingActionProposal;
  // The answered offer is spent. A NEW offer may be armed by the same reply
  // (the served rows can leave their own remainder) — what may never survive
  // is the OLD promise as the live one.
  assert.ok(!next || JSON.stringify(next.promisedSet ?? []) !== JSON.stringify(promised),
    `the promise is spent by its answer: ${JSON.stringify(next)}`);
});
