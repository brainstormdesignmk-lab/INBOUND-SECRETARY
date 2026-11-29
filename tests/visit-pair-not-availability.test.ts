/**
 * «DVA STANA SAKAM DA VIDAM 75 I 78» IS A VISIT, NOT A STOCK CHECK (the [07:15]
 * field capture).
 *
 * The client named two flats and asked to see them. The reply was the single
 * flat availability ack — «Според податокот од агенцијата, станот е достапен
 * веднаш… дали да го контактирам сопственикот» — so the second flat and the
 * viewing he actually asked for were both dropped, and the conversation then
 * asked a question about ONE owner.
 *
 * The rule this file pins: a viewing wish carrying TWO named ЕВ numbers is the
 * visit lane's turn. Every availability ack stands down on it.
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
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; }
}

const EB75: Property = {
  eb: 75, id: 75, location: 'Аеродром', price: 154000, bedrooms: 3, sqm: 76, size: '76 м²',
  service: 'buy', lat: 41.9930, lon: 21.4500,
};
const EB78: Property = {
  eb: 78, id: 78, location: 'Капиштец', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²',
  service: 'buy', lat: 42.0005, lon: 21.4180,
};

function makeHandler(id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps([EB75, EB78]);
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
  return { say, sessions, chatId: id, sent };
}

test('[07:15] a viewing wish over two named flats is never answered with one flat\'s stock ack', async () => {
  const h = makeHandler('pair-visit');
  // A first turn opens the session and gives the chat its service.
  await h.say('ZDRAVO SAKAM DA KUPAM STAN');
  const s = h.sessions.get(h.chatId)!;
  // The state the capture was in: 78 was just described, 75 was measured two
  // turns earlier, and the client asks to SEE both.
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78, 75];
  s.slots.askedEbs = [78, 75];
  s.slots.service = 'buy';
  s.state = 'presentation';
  h.sessions.set(s);

  const reply = await h.say('DVA STANA SAKAM DA VIDAM 75 I 78');
  assert.doesNotMatch(reply, /достапен веднаш|достапна веднаш|моменталната достапност/iu,
    `the one-flat availability ack must stand down: ${reply}`);
  assert.match(reply, /75/u, `the first named flat is answered: ${reply}`);
  assert.match(reply, /78/u, `the second named flat is answered: ${reply}`);
});

test('[07:15] a genuine availability question about one flat keeps its lane', async () => {
  const h = makeHandler('pair-avail');
  await h.say('ZDRAVO SAKAM DA KUPAM STAN');
  const s = h.sessions.get(h.chatId)!;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.askedEbs = [78];
  s.slots.service = 'buy';
  s.state = 'presentation';
  h.sessions.set(s);

  const reply = await h.say('DALI E SEUSTE DOSTAPEN 78 ?');
  assert.match(reply, /достапен|достапна|достапност/iu,
    `«is it still free» is still a stock question: ${reply}`);
});
