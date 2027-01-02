/**
 * CLASS — MULTI-PLACE REQUEST WITH A BARE LOCATIVE MEMBER (live [19:53] capture).
 *
 * The client named two geographies in one request:
 *   «ЗДРАВО САКАМ ДА КУПАМ СТАНЧЕ ВО ДЕБАР МААЛО И БУЊАКОВЕЦ ТРГОВСКИОТ»
 * The first place sits behind the plain locative «во» (not a proximity opener),
 * so the list extractor dropped it and only the second geography anchored the
 * search — the serve said «до Дебар Маало» alone and never considered
 * Буњаковец Трговскиот. A multi-place request must extract EVERY named
 * geography in the client's order, with or without a second opener, and the
 * pair must serve one option per geography.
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
import { extractPoiListCandidates, extractPoiWishCandidates } from '../src/llm/deterministic';
import { placeClassFamily, poiNameCoversClientWords } from '../src/handlers/inbound';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

const ROWS: Property[] = [
  // Near Дебар Маало (42.0015, 21.4201).
  { eb: 401, id: 401, location: 'Центар', address: 'Ул. Дебарска 1', price: 140000, bedrooms: 2, sqm: 70, size: '70 м²', service: 'buy', lat: 42.0015, lon: 21.4200 },
  // Near Трговски Центар Буњаковец (41.9989, 21.4204).
  { eb: 402, id: 402, location: 'Центар', address: 'Ул. Буњаковец 2', price: 150000, bedrooms: 3, sqm: 75, size: '75 м²', service: 'buy', lat: 41.9988, lon: 21.4204 },
  // Decoys around each anchor: never both cards from one side.
  { eb: 403, id: 403, location: 'Центар', address: 'Ул. Дебарска 3', price: 145000, bedrooms: 2, sqm: 72, size: '72 м²', service: 'buy', lat: 42.0012, lon: 21.4198 },
  { eb: 404, id: 404, location: 'Центар', address: 'Ул. Буњаковец 4', price: 152000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy', lat: 41.9990, lon: 21.4208 },
];

function makeHandler() {
  const cfg = loadConfig();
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', 'two-geo', m);
    return sent.at(-1) ?? '';
  };
  return { say, sessions, chatId: 'two-geo' };
}

test('place-list class table: a locative member is extracted beside the other named geographies, in order', () => {
  const table: Array<{ input: string; first: RegExp; second: RegExp }> = [
    { input: 'ЗДРАВО САКАМ ДА КУПАМ СТАНЧЕ ВО ДЕБАР МААЛО И БУЊАКОВЕЦ ТРГОВСКИОТ', first: /ДЕБАР\s+МААЛО/iu, second: /БУЊАКОВЕЦ/iu },
    { input: 'САКАМ ДА СИ КУПАМ ФИНО СТАНЧЕ ВО ДЕБАР МААЛО ИЛИ КАЈ БУЊАКОВЕЦ ТРГОВСКИОТ', first: /ДЕБАР\s+МААЛО/iu, second: /БУЊАКОВЕЦ/iu },
    { input: 'БАРАМ СТАН ВО ДЕБАР МААЛО И ВО БУЊАКОВЕЦ', first: /ДЕБАР\s+МААЛО/iu, second: /БУЊАКОВЕЦ/iu },
    { input: 'БАРАМ СТАН ВО ДЕБАР МААЛО, БУЊАКОВЕЦ', first: /ДЕБАР\s+МААЛО/iu, second: /БУЊАКОВЕЦ/iu },
    { input: 'ZDRAVO SAKAM DA KUPAM STANCE VO DEBAR MAALO I BUNJAKOVEC TRGOVSKIOT', first: /DEBAR\s+MAALO/iu, second: /BUNJAKOVEC/iu },
    { input: 'BARAM STAN VO DEBAR MAALO ILI VO TRGOVSKI CENTAR BUNJAKOVEC', first: /DEBAR\s+MAALO/iu, second: /BUNJAKOVEC/iu },
    { input: 'СТАН ВО ДЕБАР МААЛО И КУЌА ВО БУЊАКОВЕЦ', first: /ДЕБАР\s+МААЛО/iu, second: /БУЊАКОВЕЦ/iu },
  ];
  for (const row of table) {
    const cands = extractPoiListCandidates(row.input);
    assert.ok(cands.length >= 2, `${row.input}: both geographies extracted, got ${JSON.stringify(cands)}`);
    assert.match(cands[0]!, row.first, `${row.input}: first geography leads: ${JSON.stringify(cands)}`);
    assert.ok(cands.slice(1).some(c => row.second.test(c)), `${row.input}: second geography present: ${JSON.stringify(cands)}`);
    // The proximity reader keeps its own contract; the list reader carries both.
    assert.ok(extractPoiWishCandidates(row.input, { withCriteria: true }).length <= cands.length);
  }
});

test('reported replay: Дебар Маало + Буњаковец Трговскиот yields one option per geography', async () => {
  const h = makeHandler();
  const first = await h.say('ЗДРАВО САКАМ ДА КУПАМ СТАНЧЕ ВО ДЕБАР МААЛО И БУЊАКОВЕЦ ТРГОВСКИОТ');
  assert.match(first, /спални/iu, `discovery asks bedrooms: ${first.slice(0, 220)}`);
  assert.match(first, /цена|буџет/iu, `discovery asks budget: ${first.slice(0, 260)}`);
  const afterFirst = h.sessions.get(h.chatId)!;
  assert.equal(afterFirst.slots.poiPlaces?.length, 2,
    `both geographies are recorded before the serve: ${JSON.stringify(afterFirst.slots.poiPlaces)}`);

  const reply = await h.say('ДВОСОБЕН ИЛИ ТРОСОБЕН ДО 2500 Е ЗА КВАДРАТ');
  const live = h.sessions.get(h.chatId)!;
  assert.equal(live.slots.poiPlaces?.length, 2, `both geographies survive into the serve: ${JSON.stringify(live.slots.poiPlaces)}`);
  const names = (live.slots.poiPlaces ?? []).map(p => p.name).join(' | ');
  assert.match(names, /Дебар Маало/iu, `first anchor named: ${names}`);
  assert.match(names, /Буњаковец/iu, `second anchor named: ${names}`);
  assert.deepEqual([...(live.slots.currentBatch ?? [])].sort((a, b) => a - b), [401, 402],
    `one card per geography (nearest each): ${JSON.stringify(live.slots.currentBatch)}`);
  assert.match(reply, /Евидентен број 401/u, `Дебар Маало card served: ${reply.slice(0, 400)}`);
  assert.match(reply, /Евидентен број 402/u, `Буњаковец card served: ${reply.slice(0, 400)}`);
  assert.match(reply, /Дебар Маало/iu, `the opener names the first place: ${reply.slice(0, 300)}`);
  assert.match(reply, /Буњаковец/iu, `the opener names the second place: ${reply.slice(0, 300)}`);
});

test('class table: definite class tails stay the row\u2019s own class (Буњаковец трговскиот → Трговски Центар Буњаковец)', () => {
  assert.ok(placeClassFamily('трговскиот'), 'the definite form of трговски belongs to the mall class family');
  assert.ok(placeClassFamily('центарот'), 'the definite form of центар belongs to its class family');
  assert.equal(poiNameCoversClientWords('БУЊАКОВЕЦ ТРГОВСКИОТ', 'Трговски Центар Буњаковец', 'marketplace'), true,
    'the coverage guard accepts the definite class tail on a row that declares that class');
});
