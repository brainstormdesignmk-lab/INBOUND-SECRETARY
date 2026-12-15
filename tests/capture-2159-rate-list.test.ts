/**
 * THE [21:59] CAPTURE — «НАПРАВИ МИ ЛИСТА НА СТАНОВИВЕ СО ЦЕНА ЗА М2» and
 * «НА СИТЕ» over the served set.
 *
 * Two failures of one class:
 *  • the list ask is an IMPERATIVE («направи ми листа»), not a
 *    колку/кој question, so the per-m² branch never claimed it and the
 *    dynamic fallback answered «Во моите записи ги немам точните пресметки».
 *    The price per m² is arithmetic from the feed — the system HAS the data.
 *  • «НА СИТЕ» is the ALL-SERVED marker: it resolves against the served set
 *    (the only one on file), never against one card, and the handler serves
 *    every member in one list.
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

// THE CAPTURE'S FOUR ROWS AND THEIR OWN ARITHMETIC:
//   74: 190.000 / 72 = 2.639    78: 185.000 / 82 = 2.256
//   84: 156.000 / 64 = 2.438    66: 137.000 / 79 = 1.734
const ROWS: Property[] = [
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. А 1', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
  { eb: 78, id: 78, location: 'Капиштец', address: 'УЛ. Б 2', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy' },
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 156000, bedrooms: 2, sqm: 64, size: '64 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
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
  return { say, sessions, chatId };
}

const rate = (text: string, n: string): boolean =>
  new RegExp(n.replace('.', '[.\\s]?'), 'u').test(text);

test('[21:59] the imperative list ask serves the price per m² for the WHOLE served set', async () => {
  const h = makeHandler('capture-2159-list');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.currentBatch = [74, 78];
  s.slots.presentedIds = [74, 78, 84, 66];
  s.slots.servedSet = [74, 78, 84, 66];
  s.slots.lastServedEntities = [74, 78, 84, 66].map(id => ({ type: 'property' as const, propertyId: id }));
  h.sessions.set(s);

  const reply = await h.say('НАПРАВИ МИ ЛИСТА НА СТАНОВИВЕ СО ЦЕНА ЗА М2');
  assert.doesNotMatch(reply, /точните пресметки|немам.*пресмет/iu,
    `the arithmetic is computable — the non-answer is the bug: ${reply}`);
  for (const eb of [74, 78, 84, 66]) {
    assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
      `EB ${eb} is in the list: ${reply}`);
  }
  assert.ok(rate(reply, '2.639'), `EB 74 rate: ${reply}`);
  assert.ok(rate(reply, '2.256'), `EB 78 rate: ${reply}`);
  assert.ok(rate(reply, '2.438'), `EB 84 rate: ${reply}`);
  assert.ok(rate(reply, '1.734'), `EB 66 rate: ${reply}`);
});

test('[21:59] «НА СИТЕ» is the all-served marker and repeats the full list', async () => {
  const h = makeHandler('capture-2159-all');
  const s = freshSession('test', h.chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.currentBatch = [74, 78];
  s.slots.presentedIds = [74, 78, 84, 66];
  s.slots.servedSet = [74, 78, 84, 66];
  s.slots.lastServedEntities = [74, 78, 84, 66].map(id => ({ type: 'property' as const, propertyId: id }));
  h.sessions.set(s);

  await h.say('НАПРАВИ МИ ЛИСТА НА СТАНОВИВЕ СО ЦЕНА ЗА М2');
  const reply = await h.say('НА СИТЕ');
  assert.doesNotMatch(reply, /точните пресметки|немам.*пресмет/iu,
    `the all-served marker is not a non-answer: ${reply}`);
  for (const eb of [74, 78, 84, 66]) {
    assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
      `EB ${eb} is in the repeated list: ${reply}`);
  }
  assert.doesNotMatch(reply, /само (?:Евидентен број )?84/u,
    `one flat is not «сите»: ${reply}`);
});
