/**
 * THE [07:45] CAPTURE — TWO LOCATIONS IN ONE ASK ARE TWO PLACES TO ANSWER.
 *
 *   [07:45] KAJ UNIVERZALNA REONOT ILI KAJ TRI BISERI
 *   [07:45] DO 185000
 *   [07:45] ЛИНА [без LLM]: «Еве ги најблиските опции до Универзална Сала:
 *           … Евидентен број 66 … 320 m од Универзална Сала …»
 *           «Станот под Евидентен број 84 е трисобен стан во Центар…»
 *
 * The client named TWO locations joined by «ИЛИ»; the answer served two flats
 * around the FIRST and never mentioned the second. The map-gap log shows the
 * exact break:
 *
 *   {"text":"универзална реонот или",
 *    "said":"KAJ UNIVERZALNA REONOT ILI KAJ TRI BISERI\nDO 185000"}
 *
 * The list extractor DID produce «три бисери», and the multi-place pair
 * machinery (`poiPlaces` → one card per place, the [18:48]/[23:12] contract)
 * was already there. The candidate died one layer earlier: «ТРИ БИСЕРИ» is a
 * real Skopje neighbourhood, but its first word «три» is a quantity in the
 * request frame, so `looksLikePlaceName` refused it as grammar and
 * `resolvePlace` never asked the map. With one place bound, the pair could
 * only come from that one place — the client's second location was silently
 * dropped.
 *
 * The contract pinned here:
 *   1. A name the map carries EXACTLY is not grammar (whole-name match; a
 *      quantity phrase such as «ТРИ СОБИ» still never binds).
 *   2. Every location named in the turn is kept, in the client's order, and
 *      the pair answers them one card each — not two cards around the first.
 *   3. The serve names both places, and each card states its distance to the
 *      place IT stands near.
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
import { EnrichmentStore } from '../src/store/enrichment';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ASK = 'KAJ UNIVERZALNA REONOT ILI KAJ TRI BISERI\nDO 185000';

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> {
    return this.rows.find(r => r.eb === eb || r.id === eb);
  }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[]) {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
    enrichment: new EnrichmentStore(db),
  });
  return { handler, sessions, sent, chat: 'capture-0745' };
}

test('[07:45] two locations: the pair answers BOTH, one card each', async () => {
  const cfg = loadConfig();
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  if (!map.available) return; // no shipped map here — the extraction sweep pins the rest
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const uni = lm.findPlace('Универзална Сала');
  const tri = lm.findPlace('Три Бисери');
  if (!uni || !tri) return; // a map without these names is not this capture

  const ROWS: Property[] = [
    // The first location — the flat the broken serve used twice.
    { eb: 900, id: 900, location: 'Центар', address: 'Ул. Рузвелтова 4', price: 137000,
      bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: uni.lat + 0.0004, lon: uni.lon + 0.0003 },
    // Second flat at the SAME place — never the pair partner (one per place).
    { eb: 901, id: 901, location: 'Центар', address: 'Ул. Рузвелтова 8', price: 141000,
      bedrooms: 2, sqm: 62, size: '62 м²', service: 'buy', lat: uni.lat - 0.0005, lon: uni.lon + 0.0004 },
    // The SECOND location the broken serve never reached.
    { eb: 902, id: 902, location: 'Аеродром', address: 'Ул. Три Бисери 12', price: 150000,
      bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: tri.lat + 0.0005, lon: tri.lon + 0.0004 },
    { eb: 903, id: 903, location: 'Аеродром', address: 'Ул. Три Бисери 18', price: 155000,
      bedrooms: 2, sqm: 61, size: '61 м²', service: 'buy', lat: tri.lat - 0.0004, lon: tri.lon + 0.0005 },
  ];

  const { handler, sessions, sent, chat } = makeHandler(ROWS);
  await handler.handle('test', chat, 'SAKAM DA KUPAM STAN');
  await handler.handle('test', chat, ASK);

  const s1 = sessions.get(chat)!;
  assert.deepEqual(
    (s1.slots.poiPlaces ?? []).map(p => p.name),
    ['Универзална Сала', 'Три Бисери'],
    'BOTH locations the message named are kept, in the client\'s order');
  assert.equal(s1.slots.budget, '185000');
  // The funnel follows with a missing criterion; it must not re-ask geography.
  const asked = sent.at(-1)!;
  assert.doesNotMatch(asked, /дел од градот|населба/iu,
    `both locations are already named — never re-ask the area: ${asked}`);

  await handler.handle('test', chat, 'DVOSOBEN');
  const s2 = sessions.get(chat)!;
  assert.equal(s2.state, 'presentation', 'the criteria are complete — she serves');
  assert.deepEqual([...(s2.slots.currentBatch ?? [])].sort((a, b) => a! - b!),
    [900, 902],
    'ONE CARD PER LOCATION: the flat at each place, never two around the first');
  assert.equal(s2.slots.pairAnchorOf?.['900']?.name, 'Универзална Сала');
  assert.equal(s2.slots.pairAnchorOf?.['902']?.name, 'Три Бисери');

  const served = sent.at(-1)!;
  assert.match(served, /Универзална Сала/u, `the first place is named: ${served}`);
  assert.match(served, /Три Бисери/u, `the second place is named: ${served}`);
  assert.match(served, /Евидентен број 900/u);
  assert.match(served, /Евидентен број 902/u);
  // THE BROKEN REPLY'S OWN SHAPE: two cards introduced as one place's options.
  assert.doesNotMatch(served, /најблиските опции до Универзална Сала/u,
    `the pair is not introduced as the first place alone: ${served}`);
});

/** THE WHOLE FAMILY, not just the capture's own spelling. Every row is a
 *  two-location ask the same readers must answer: the second member with its
 *  own «КАЈ» or without one, either order, «ИЛИ»/«OR», a comma, an area noun
 *  («РЕОНОТ») glued to the first name, and a number-word place name in either
 *  position. Both names must bind, in the client's order. */
const TWO_PLACE_CASES: Array<[string, string[]]> = [
  ['KAJ UNIVERZALNA REONOT ILI KAJ LISKA', ['Универзална Сала', 'Лиска']],
  ['KAJ UNIVERZALNA REONOT ILI KAJ BISER', ['Универзална Сала', 'Biser Shopping Center']],
  ['KAJ UNIVERZALNA REONOT ILI LISKA', ['Универзална Сала', 'Лиска']],
  ['KAJ UNIVERZALNA REONOT OR KAJ LISKA', ['Универзална Сала', 'Лиска']],
  ['KAJ TRI BISERI ILI KAJ UNIVERZALNA', ['Три Бисери', 'Универзална Сала']],
  ['KAJ LISKA ILI KAJ TRI BISERI', ['Лиска', 'Три Бисери']],
  ['KAJ UNIVERZALNA, BISER', ['Универзална Сала', 'Biser Shopping Center']],
];

test('[07:45] every two-location wording keeps BOTH places, in the client order', async () => {
  const cfg = loadConfig();
  if (!new OfflineMapStore(cfg.skopjePoisDb).available) return;
  for (const [ask, expected] of TWO_PLACE_CASES) {
    const { handler, sessions, chat } = makeHandler([]);
    await handler.handle('test', chat, 'SAKAM DA KUPAM STAN');
    await handler.handle('test', chat, ask);
    const s = sessions.get(chat)!;
    assert.deepEqual((s.slots.poiPlaces ?? []).map(p => p.name), expected,
      `both named locations must bind, in order: ${ask}`);
  }
});
