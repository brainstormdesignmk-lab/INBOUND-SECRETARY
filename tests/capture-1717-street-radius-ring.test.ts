/**
 * THE [17:17] TUI CAPTURE — «ДО 2КМ ОД ЛЕНИНОВА» IS A RING, NOT A STREET FILTER.
 *
 *   [17:16] ЛИНА: «Еве ја најблиската опција до Беверли Хилс: Најблиску до
 *                  Ленинова имам на 1,2 km:» … EB 78, EB 84
 *   [17:17] КЛИЕНТ: «ПОКАЖИ МИ ШТО ИМАШ ДО 2КМ ОД ЛЕНИНОВА»
 *   [17:17] ЛИНА: «На таа улица немам објавено недвижност. Кажете ми друга
 *                  улица или населба и барам таму.»
 *
 * The client stated a 2 km radius from a street and was told there is nothing
 * on that street — one turn after she herself had named a flat 1,2 km from it.
 * The street-stock lane (`streetStockReply`) filters by the ROW'S OWN ADDRESS
 * by design (a street question is not a radius question), but it did not stand
 * down when the client stated a radius: the radius was thrown away and the
 * street's absence was served.
 *
 * The contracts pinned here:
 *  • a stated radius makes the street a RING CENTRE — the stock INSIDE the
 *    radius is the answer (§4c-ter-2), never only the rows addressed on it;
 *  • the ring re-anchors at the place THIS message names, even in
 *    `presentation` where the MORE_STOCK carve runs before the classifier and
 *    `applySlots` never sees the message;
 *  • the radius is a MEASUREMENT, never an area membership: the area lock the
 *    chat came from stands down, or the ring would be measured inside it;
 *  • the reply names the radius and the place, and every card states its
 *    measured distance from the street;
 *  • the ring is a CRITERION FOR THE WHOLE SEARCH: the next «ПОКАЖИ ГИ УШТЕ»
 *    is carved inside the same radius, never from a re-anchored city.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectStatedRadiusM, detectMoreStockRequest } from '../src/llm/deterministic';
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

const ASK = 'ПОКАЖИ МИ ШТО ИМАШ ДО 2КМ ОД ЛЕНИНОВА';

test('the [17:17] sentence states a 2 km radius and is a stock ask', () => {
  assert.equal(detectStatedRadiusM(ASK), 2000);
  assert.equal(detectMoreStockRequest(ASK), true);
});

// ── through the real pipeline ──────────────────────────────────────────────
const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;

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

// The capture's stock: 78 and 84 are what the [17:16] serve put on the table;
// 74, 66 and 91 stand inside 2 km of Ленинова; 73, 52 and 51 are the city's
// far side (51 is the Водно row the unanchored ladder used to serve).
const ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Капиштец', address: 'УЛ. БЕВЕРЛИ ХИЛС', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 42.0006, lon: 21.4129 },
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. ЦРНОГОРСКА', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', lat: 42.0031, lon: 21.4170 },
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. ДЕБАР МААЛО', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: 42.0020, lon: 21.4230 },
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 42.0018, lon: 21.4148 },
  { eb: 73, id: 73, location: 'Ново Лисиче', address: 'УЛ. ЈАНЕ САНДАНСКИ', price: 170000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 41.9870, lon: 21.4680 },
  { eb: 52, id: 52, location: 'Козле', address: 'УЛ. КОЗЛЕ', price: 132000, bedrooms: 3, sqm: 62, size: '62 м²', service: 'buy', lat: 42.0034, lon: 21.3818 },
  // 91 is the next row inside the 2 km ring (1,4 km from the street's own
  // point); 51 is a 3,4 km row the follow-up branch below must never serve
  // under the same opener.
  { eb: 91, id: 91, location: 'Центар', address: 'УЛ. МАКЕДОНИЈА', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', lat: 42.0030, lon: 21.4100 },
  { eb: 51, id: 51, location: 'Водно', address: 'УЛ. ВОДНО', price: 99000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', lat: 41.9800, lon: 21.4000 },
];

function makeHandler(chatId: string, rows: Property[] = ROWS) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, properties),
    responder: new Responder(llm, cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId };
}

test('«ДО 2КМ ОД ЛЕНИНОВА» serves the stock inside the ring, never a street-absence line', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('radius-street-ring');
  // The state the [17:16] serve left: the pair on the table, the chat anchored
  // at Беверли Хилс, the area lock derived from it — and the funnel's budget
  // and room band.
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.budget = '190000';
  session.slots.bedroomsMin = 3;
  session.slots.bedroomsMax = 4;
  session.slots.location = 'Капиштец';
  session.slots.poiArea = 'Капиштец';
  session.slots.poiAnchor = 'Беверли Хилс';
  session.slots.presentedIds = [78, 84];
  session.slots.currentBatch = [78, 84];
  sessions.set(session);

  const reply = await say(ASK);
  const after = sessions.get(chatId)!;
  // THE RADIUS IS THE RING.
  assert.equal(after.slots.poiRadiusM, 2000, 'the stated radius is the ring radius');
  assert.match(reply, /радиус од 2 km од Ленинова/u,
    `the answer names the ring the client asked for: ${reply}`);
  assert.doesNotMatch(reply, /На таа улица немам објавено недвижност|друга улица или населба/iu,
    `the street-absence line is never the answer to a radius: ${reply}`);
  // THE ROWS INSIDE THE RING, AND ONLY THEM.
  assert.match(reply, /Евидентен број 74/u, `EB 74 is inside 2 km of Ленинова: ${reply}`);
  assert.match(reply, /Евидентен број 66/u, `EB 66 is inside 2 km of Ленинова: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 73/u, `EB 73 (Ново Лисиче) is outside the ring: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 52/u, `EB 52 (Козле) is outside the ring: ${reply}`);
  // THE RING IS A MEASUREMENT, NOT AN AREA: the old area lock (Капиштец) stands
  // down, or the Центар rows could never enter a 2 km ring.
  assert.equal(after.slots.location, undefined,
    `the area lock does not ride a stated radius: ${JSON.stringify(after.slots)}`);
  assert.equal(after.slots.poiAnchor, 'Ленинова',
    `the ring is centred on the street the client named: ${JSON.stringify(after.slots.poiAnchor)}`);
  // EVERY CARD STATES ITS OWN MEASURED DISTANCE FROM THE STREET.
  assert.match(reply, /\d+ m од Ленинова/u,
    `the cards are measured from the street: ${reply}`);
});

test('the same «ДО 2КМ ОД …» ring works for a POI (the [17:17] sibling)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('radius-poi-ring', ROWS.filter(r => r.eb !== 91 && r.eb !== 51));
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.budget = '190000';
  session.slots.bedroomsMin = 3;
  session.slots.bedroomsMax = 4;
  session.slots.location = 'Капиштец';
  session.slots.poiArea = 'Капиштец';
  session.slots.poiAnchor = 'Беверли Хилс';
  session.slots.presentedIds = [78, 84];
  session.slots.currentBatch = [78, 84];
  sessions.set(session);

  const reply = await say('ПОКАЖИ МИ ШТО ИМАШ ДО 2КМ ОД СИТИ МОЛ');
  const after = sessions.get(chatId)!;
  assert.equal(after.slots.poiRadiusM, 2000);
  // «од» is not one of the wish extractor's openers — the place reader of the
  // radius lane must know it, or the ring never moves to the mall.
  assert.match(String(after.slots.poiAnchor), /Сити Мол|City Mall/iu,
    `the POI after «од» centres the ring: ${JSON.stringify(after.slots.poiAnchor)}`);
  assert.match(reply, /радиус од 2 km/u, `the answer names the ring: ${reply}`);
  assert.doesNotMatch(reply, /На таа улица немам објавено недвижност/iu, reply);
  assert.match(reply, /Евидентен број 52/u, `EB 52 (Козле) is inside 2 km of the mall: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 73/u, `EB 73 (Ново Лисиче) is outside it: ${reply}`);
});

test('the stated radius is a criterion for the WHOLE search — the next ladder turn stays inside it', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('radius-street-followup');
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.budget = '190000';
  session.slots.bedroomsMin = 3;
  session.slots.bedroomsMax = 4;
  session.slots.location = 'Капиштец';
  session.slots.poiArea = 'Капиштец';
  session.slots.poiAnchor = 'Беверли Хилс';
  session.slots.presentedIds = [78, 84];
  session.slots.currentBatch = [78, 84];
  sessions.set(session);

  // The ring turn: 74 + 66 on the table, 91 armed for «уште».
  await say(ASK);
  const reply = await say('ПОКАЖИ ГИ УШТЕ');
  const after = sessions.get(chatId)!;
  // THE ANCHOR AND THE RADIUS SURVIVE THE TURN BOUNDARY: `dropNonPoiAnchor`
  // forgets CITIES, not the street the client's radius is measured from.
  assert.equal(after.slots.poiAnchor, 'Ленинова',
    `the ring centre survives the turn: ${JSON.stringify(after.slots.poiAnchor)}`);
  assert.equal(after.slots.poiRadiusM, 2000);
  // THE NEXT BATCH IS INSIDE THE SAME RING.
  assert.match(reply, /Евидентен број 91/u, `EB 91 (1,4 km) is inside 2 km: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 51/u, `EB 51 (Водно) is 3,4 km out, outside the ring: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 73/u, `EB 73 (Ново Лисиче) is outside the ring: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 52/u, `EB 52 (Козле) is outside the ring: ${reply}`);
  // …AND EVERY CARD STILL STATES ITS MEASURED DISTANCE FROM THE STREET
  // (the copy renders metres under 1 km and kilometres above it).
  assert.match(reply, /\d+(?:[.,]\d+)? (?:m|km) од Ленинова/u,
    `the card keeps the street distance: ${reply}`);
});
