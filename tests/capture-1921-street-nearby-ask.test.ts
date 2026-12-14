/**
 * THE [19:17]–[19:21] CAPTURE — A STREET IS A GEOGRAPHY, NOT «WHERE IS MY FLAT».
 *
 *   [19:17] КЛИЕНТ: «САКАМ ДА КУПАМ АПАРТМАН НА ПАРТИЗАНСКА ИЛИ КАЈ БЕВЕРЛИ
 *                  / ДО 2700Е ПО КВАДРАТ / СО ЕДА ЛИ ДВЕ СПАЛНИ»
 *   [19:18] ЛИНА:  «… најблиску што имам е трисобен стан на 50 m. Дали сакате
 *                  да Ви го покажам?»
 *   [19:21] КЛИЕНТ: «ШТО ИМА ВО БЛИЗИНА НА ПАРТИЗАНСКА»
 *   [19:21] ЛИНА:  «Евидентен број 66 се наоѓа во близина на СЈО …»
 *
 * The client asked for STOCK around the street he had named. The nearby branch
 * answered with the flat under discussion's own landmark: `placesWish` knows
 * only MAP PLACES, a street is not one, so the place-stock leg never fired and
 * the branch fell through to `whereIsReply(cur)`. A street is a landmark-like
 * geography (the owner's rule): the street lane and its ring own the turn.
 *
 * The owner's second rule (the same capture): a row within 200 m of the
 * street's CENTRE stands AT that street even when the feed files it on another
 * one — it is served for the street ask, and the reply says so instead of
 * letting the address imply otherwise.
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
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const STREET = 'Булевар Партизански Одреди';
const ASK = 'ШТО ИМА ВО БЛИЗИНА НА ПАРТИЗАНСКА';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const anchor = hasMap ? map.addressRowsForStreet(STREET)[0] : undefined;
const near = anchor ? { lat: anchor.lat + 0.0004, lon: anchor.lon } : { lat: 0, lon: 0 };
const mid = anchor ? { lat: anchor.lat + 0.0040, lon: anchor.lon } : { lat: 0, lon: 0 };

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

// 201 is addressed ON the street; 202 is 450 m away; 206 stands ~44 m from the
// street's centre but the feed files it on УЛ. СОСЕДНА — the 200 m rule says it
// is AT the street and the reply must say it is not literally on it.
const BASE: Property[] = [
  { eb: 201, id: 201, location: 'Дебар Маало', address: 'БУЛЕВАР ПАРТИЗАНСКИ ОДРЕДИ 5', price: 190000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: near.lat, lon: near.lon },
  { eb: 202, id: 202, location: 'Карпош', address: 'УЛ. ДРУГА 7', price: 160000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: mid.lat, lon: mid.lon },
];
const WITH_SIDE_STREET: Property[] = [
  ...BASE,
  { eb: 206, id: 206, location: 'Дебар Маало', address: 'УЛ. СОСЕДНА 3', price: 180000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: near.lat, lon: near.lon },
];

function makeHandler(chatId: string, rows: Property[], seed?: (s: ReturnType<typeof freshSession>) => void) {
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.budget = '200000';
  session.slots.bedroomsMin = 2;
  session.slots.bedroomsMax = 3;
  seed?.(session);
  sessions.set(session);
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId };
}

test('«ШТО ИМА ВО БЛИЗИНА НА ПАРТИЗАНСКА» serves the STREET BAND, never the flat\'s landmark', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('nearby-street-ask', BASE, (s) => {
    s.slots.poiAnchor = STREET;
    s.slots.streetAnchor = STREET;
    s.slots.streetAnchors = [STREET];
    // The turn above promised the 50 m flat — the capture's exact state.
    s.slots.pairNearMiss = { name: STREET, eb: 201, d: 50, noun: 'трисобен стан' };
    s.slots.pendingOffer = { kind: 'show', eb: 201 };
    s.slots.currentBatch = [201];
    s.slots.presentedIds = [201];
  });

  const reply = await say(ASK);
  const after = sessions.get(chatId)!;
  // THE ASK IS ABOUT THE STREET, so its band answers: the street is named as
  // the measurement, and the row at the street (EB 201) is served.
  assert.match(reply, /во близина на Булевар Партизански Одреди/iu,
    `the reply names the street the client asked about: ${reply}`);
  assert.match(reply, /Евидентен број 201/u, `EB 201 is inside the band: ${reply}`);
  // THE BAND IS 200 m, NOT THE LANDMARK'S 1 km (the owner's 2026-12-13 rule):
  // EB 202 stands 450 m away — the stock the widen question offers when the
  // band is empty, never a silent answer to «во близина на Партизанска».
  assert.doesNotMatch(reply, /Евидентен број 202/u,
    `EB 202 (450 m) is outside the street band: ${reply}`);
  assert.match(reply, /на \d+ m од Булевар Партизански Одреди/u,
    `every card states its measured distance from the street: ${reply}`);
  // …AND IT IS NEVER THE ONE-FLAT IDENTITY ANSWER («Евидентен број 201 се
  // наоѓа во близина на …» about the row the promise armed).
  assert.doesNotMatch(reply, /Евидентен број 201 се наоѓа во близина на/u,
    `a street ask is not a where-is answer about the discussed flat: ${reply}`);
  assert.equal(after.slots.poiAnchor, STREET);
});

test('a row within 200 m of the street is SERVED with the explanation that it is not on it', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say } = makeHandler('street-band-200m', WITH_SIDE_STREET);
  const reply = await say('ШТО ИМА НА ПАРТИЗАНСКА?');
  // THE BAND ROW IS SERVED — it stands 44 m from the street's centre.
  assert.match(reply, /Евидентен број 206/u,
    `a flat 44 m from the street is its stock: ${reply}`);
  // …AND THE REPLY SAYS IT IS NOT ON THE STREET ITSELF.
  assert.match(reply, /Евидентен број 206 не е на самата улица, но е на \d+ m од неа/u,
    `the served row is explained, not left to imply an address: ${reply}`);
});
