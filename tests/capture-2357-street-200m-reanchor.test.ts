/**
 * THE [23:57]–[00:00] CAPTURE — THE STREET'S OWN 200 m BAND, AND THE FOLLOW-UP.
 *
 *   [23:57] КЛИЕНТ: «САКАМ ДА КУПАМ СТАН ДО 2600Е ЗА М2»
 *   [23:58] КЛИЕНТ: «ПАРТИЗАНСКА ИЛИ КАЈ КАТОЛИЧКА»
 *   [23:58] КЛИЕНТ: «БИЛО КАКОВ»
 *   [23:58] ЛИНА:  «Околу Булевар Партизански Одреди во моментов немам ништо
 *                  што одговара на овие критериуми, а најблиску што имам е
 *                  трисобен стан на 50 m.»          ← a denial 50 m from it
 *   [00:00] КЛИЕНТ: «СКАП Е»
 *   [00:00] КЛИЕНТ: «ШТО ДРУГО ИМА ОКОЛУ ПАРТИЗАНСКА»
 *   [00:00] ЛИНА:  «Еве ја најблиската опција до Римокатоличка Катедрала…»
 *                                                       ← the OTHER place
 *
 * The owner's rule (2026-12-11): «UNTIL 200M THEY ARE NEARBY TO THE STREET
 * ASKED» — a flat 50 m from Партизанска is Партизанска's stock, so the reply may
 * never say «немам ништо» about that street. And when the client names the
 * street again, the turn is measured from THAT street, not from the second place
 * of the earlier pair.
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
const ASK = 'ШТО ДРУГО ИМА ОКОЛУ ПАРТИЗАНСКА';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const anchor = hasMap ? map.addressRowsForStreet(STREET)[0] : undefined;
const near = anchor ? { lat: anchor.lat + 0.0004, lon: anchor.lon } : { lat: 0, lon: 0 };
const far = anchor ? { lat: anchor.lat + 0.0300, lon: anchor.lon } : { lat: 0, lon: 0 };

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

// EB 95 stands 50 m from the street's centre, 204.000 € over a 200.000 budget —
// the capture's off-criteria near row. EB 78 is 3 km away.
const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'УЛ. СОСЕДНА 3', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: near.lat, lon: near.lon },
  { eb: 78, id: 78, location: 'Капиштец', address: 'УЛ. БЕВЕРЛИ ХИЛС', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: far.lat, lon: far.lon },
];

function makeHandler(chatId: string, seed: (s: ReturnType<typeof freshSession>) => void) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, new FakeProps(ROWS)),
    responder: new Responder(new FailingLlm(), cfg),
    properties: new FakeProps(ROWS),
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  seed(session);
  sessions.set(session);
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId };
}

test('a flat 50 m from the asked street is stock NEAR it — never «немам ништо»', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('street-200m', (s) => {
    s.slots.budget = '200000';
    s.slots.poiAnchor = STREET;
    s.slots.streetAnchor = STREET;
    s.slots.streetAnchors = [STREET];
  });

  const reply = await say(ASK);
  const after = sessions.get(chatId)!;
  // THE STREET HAS THE ROW: the sentence names it at the street and states the
  // criteria miss — the open denial is what the client read as «she lost it».
  assert.match(reply, /Во близина на Булевар Партизански Одреди имам трисобен стан на \d+ m/u,
    `the row at the street is named: ${reply}`);
  assert.doesNotMatch(reply, /немам ништо што одговара/iu,
    `a 200 m row may not be denied: ${reply}`);
  assert.doesNotMatch(reply, /^Околу Булевар Партизански Одреди/iu,
    `the absence opener is gone: ${reply}`);
  // The offer still stands as the one-turn promise.
  assert.deepEqual(after.slots.pendingOffer, { kind: 'show', eb: 95 });
});

test('«ШТО ДРУГО ИМА ОКОЛУ ПАРТИЗАНСКА» is measured from THAT street, not the pair partner', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('street-reanchor', (s) => {
    s.slots.budget = '250000';
    s.slots.bedroomsMin = 3;
    s.slots.bedroomsMax = 3;
    // The earlier turn's geography: a landmark, and a card served near it.
    s.slots.poiAnchor = 'Беверли Хилс';
    s.slots.pairAnchorOf = 'Беверли Хилс';
    s.slots.currentBatch = [78];
    s.slots.presentedIds = [78];
  });

  const reply = await say(ASK);
  const after = sessions.get(chatId)!;
  // THE CLIENT NAMED THE STREET: its ring answers, with its own card.
  assert.match(reply, /Евидентен број 95/u,
    `the street's own flat is served: ${reply}`);
  assert.match(reply, /Булевар Партизански Одреди/u,
    `the reply measures from the street the client named: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 78\b/u,
    `the 3 km row from the old anchor is not the answer: ${reply}`);
  assert.equal(after.slots.poiAnchor, STREET,
    `the street replaced the old anchor: ${JSON.stringify(after.slots.poiAnchor)}`);
});
