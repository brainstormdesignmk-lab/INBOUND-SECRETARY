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
 *   • stock at the street — the 200 m band, measured FROM THE STREET, with
 *     the street named as the search geography and on every card (the owner's
 *     2026-12-13 rule; a stated radius is the client's own exception). Stock
 *     between 200 and 500 m is offered only after the client says yes to
 *     «нешто подалеку од <street>?»; the old shape filtered by the row's own
 *     address and kept the street secret, and the [19:56] capture denied a flat
 *     50 m from the boulevard with «на таа улица немам објавено»;
 *   • a street where-is — the street's area, never a pin or a house number;
 *   • a scheduling mention — no stock serve, no echo, the visit lane keeps it.
 * An honest «немам» belongs to the street whose RING is empty (one fixture
 * street here is 4 km from every row), never to a street with near stock.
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

test('stock at the street: the 200 m band is served, named and measured from the street', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-stock');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);

  const reply = await say('DALI IMATE STAN NA ЛЕНИНОВА');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'presentation', reply);
  assert.deepEqual([...(s.slots.currentBatch ?? [])].sort(), [31, 32],
    `the rows inside the street's ring: ${reply}`);
  // THE OWNER'S 2026-12-11 RULE: the street IS the geography, named once and
  // measured from — the card's distance line is the honest part of the claim.
  assert.match(reply, /Ленинова/iu, `the searched street is named: ${reply}`);
  assert.match(reply, /на \d+ m од Ленинова/u,
    `every card states its measured distance from the street: ${reply}`);
  assert.match(reply, /Центар/u, `the cards keep their own area: ${reply}`);
  assert.doesNotMatch(reply, /Прашка/u, 'another street\'s row is not mixed in');
});

test('a street with no addresses and nothing inside 500 m is an honest absence', async () => {
  // THE BAND IS 200 m, AND THE WIDEN REACHES 500 m (the owner's 2026-12-13
  // rule). Рузвелтова files nothing of EB 31/32 and both stand ~800 m from it,
  // so neither is stock AT the street — the 1 km landmark ring no longer lends
  // them the street's name. The absence is the honest answer, and no card is
  // dressed as «на Рузвелтова».
  const { say, sessions, chatId } = makeHandler(ROWS, 'loc-ring');
  await say('ZDRAVO');
  primeLocate(sessions, chatId, 31);

  const reply = await say('DALI IMATE STAN NA РУЗВЕЛТОВА');
  assert.match(reply, /немам/iu, `nothing is inside the street's reach: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 31|Евидентен број 32/u,
    `800 m is not «на Рузвелтова»: ${reply}`);
  assert.doesNotMatch(reply, /од Рузвелтова/u,
    `no card measures from a street it does not answer: ${reply}`);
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
