/**
 * «МОМЕНТАЛНО ВО СИСТЕМОТ НЕМА …» OVER A FLAT 76 m AWAY (the [08:23] field
 * capture, 2026-11-29).
 *
 * The client sent three lines as ONE message («ЗА КУПУВАЊЕ СТАН СУМ
 * ЗАИНТЕРЕСИРАНА. / МИ ТРЕБА ТРОСОБЕН СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ АЕРОДРОМ / ДО
 * 190 000»). The turn answered:
 *
 *   «Моментално во системот нема трособни до 190.000 евра во Аеродром.»
 *
 * while its own slots held `poiNearestM = 76.5` — the measured distance to EB 78,
 * a трисобен, 185.000, 76 m from Беверли Хилс. The live session dump
 * (`data/tui.db`, chat client-1@ig5wq) is the state seeded below.
 *
 * The rule pinned here: whatever emptied the batch, the appliance may not claim
 * absence over a flat it has MEASURED inside the ring. It serves that flat.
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

// EB 78 as the live feed carries it: Капиштец, 41.9933/21.417, which is 76 m
// from the map's Беверли Хилс pin (41.9936802/21.4162282).
const EB78: Property = {
  eb: 78, id: 78, location: 'Капиштец', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²',
  service: 'buy', lat: 41.9933, lon: 21.417,
};

// Аеродром stock that exists but is ~3 km from Беверли Хилс: the ring withholds
// it from a «близу до» answer, which is exactly the case where the turn used to
// claim the AREA was empty.
const AERODROM: Property[] = [
  { eb: 75, id: 75, location: 'Аеродром', price: 154000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy', lat: 41.9930, lon: 21.4500 },
  { eb: 82, id: 82, location: 'Аеродром', price: 143000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 41.9946, lon: 21.4505 },
  { eb: 88, id: 88, location: 'Аеродром', price: 133000, bedrooms: 3, sqm: 66, size: '66 м²', service: 'buy', lat: 41.9952, lon: 21.4490 },
];

function makeHandler(rows: Property[] = [EB78]) {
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
    await handler.handle('test', 'near-row', m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions };
}

test('[08:23] an empty batch never becomes «нема» over a flat the ring measured 76 m away', async () => {
  const h = makeHandler();
  await h.say('ЗДРАВО КАКО СТЕ');
  const s = h.sessions.get('near-row')!;
  // The live session, verbatim (data/tui.db → sessions.data.slots).
  Object.assign(s.slots, {
    service: 'buy', location: 'Аеродром', bedrooms: 3, house: false, budget: '190000',
    poiAnchor: 'Беверли Хилс', poiNearestM: 76.52194404575015, poiNearestId: 78,
    ladderQueue: [], ladderKey: 'Аеродром|buy|190000|b3|Беверли Хилс|-|flat',
    presentedIds: [], currentBatch: [], areaExhausted: true, alternativesExhausted: true,
  });
  s.state = 'presentation';
  h.sessions.set(s);

  // The three lines, as ONE message — the shape that produced the empty batch.
  const reply = await h.say('МИ ТРЕБА ТРОСОБЕН СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ АЕРОДРОМ\nДО 190 000');
  assert.doesNotMatch(reply, /нема трособни|немам недвижност|во системот нема/iu,
    `no absence claim over a measured flat: ${reply}`);
  assert.match(reply, /Евидентен број 78/u, `the measured flat is served: ${reply}`);
  const after = h.sessions.get('near-row')!;
  assert.deepEqual(after.slots.currentBatch, [78], 'the served flat is on the table');
  assert.equal(after.slots.areaExhausted, false, 'stock was found, so the area is not drained');
});

// TWO PLACES, ONE OF THEM STOCKED (the [08:23] capture's real cause). The pool
// held EB 75/82/88 in Аеродром under 190.000 — the client's OWN second place —
// and the turn claimed the area had no three-room flats at all because they
// were withheld for distance from Беверли Хилс. The pair contract (the [10:20]
// rule: both sides of the «или» keep their own stock) answers this turn with
// one card from the stocked side and ONE honest line for the empty one.
//
// This expectation used to demand the single-place ring question («нема во
// непосредна близина … до 1 km …»), which was the wording of the flow BEFORE
// the two-place pair landed and would now replace a real Аеродром answer with
// a question the client already answered by naming Аеродром.
test('[08:23] a stocked second place is served, and the empty one is named — never «нема» over the area\'s stock', async () => {
  const h = makeHandler(AERODROM);
  await h.say('ЗДРАВО КАКО СТЕ');
  const reply = await h.say('ЗАКУПУВАЊЕ СТАН СУМ ЗАИНТЕРЕСИРАНА.\nМИ ТРЕБА ТРОСОБЕН СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ АЕРОДРОМ\nДО 190 000');
  assert.doesNotMatch(reply, /нема трособни|во системот нема/iu,
    `no false absence over stock the area has: ${reply}`);
  // The stocked place he named carries a card…
  assert.match(reply, /Евидентен број (?:75|82|88)/u,
    `the Аеродром stock is the answer for that side of the «или»: ${reply}`);
  // …and the side with nothing says so, by name.
  assert.match(reply, /Беверли Хилс/u, `the empty side is named, not the stock one: ${reply}`);
  const after = h.sessions.get('near-row')!;
  assert.ok((after.slots.currentBatch ?? []).length > 0, 'the batch is on the table');
});

// A STALE MEASUREMENT IS RE-MEASURED (the same capture's slot dump). This case
// seeded `poiNearestM = 3000` — but EB 78 sits 80 m from Беверли Хилс, and the
// turn measures the pool itself. Serving nothing (the old expectation) meant the
// real distance was thrown away in favour of a value from an earlier turn.
test('a stale 3 km measurement never hides the row 80 m from the named place', async () => {
  const h = makeHandler();
  await h.say('ЗДРАВО КАКО СТЕ');
  const s = h.sessions.get('near-row')!;
  Object.assign(s.slots, {
    service: 'buy', location: 'Аеродром', bedrooms: 3, house: false, budget: '190000',
    poiAnchor: 'Беверли Хилс', poiNearestM: 3000, poiNearestId: 78,
    ladderQueue: [], ladderKey: 'Аеродром|buy|190000|b3|Беверли Хилс|-|flat',
    presentedIds: [], currentBatch: [],
  });
  s.state = 'presentation';
  h.sessions.set(s);

  const reply = await h.say('МИ ТРЕБА ТРОСОБЕН СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ АЕРОДРОМ\nДО 190 000');
  assert.match(reply, /Евидентен број 78/u,
    `the flat 80 m away is the answer, whatever the slot said: ${reply}`);
  assert.match(reply, /80 m од Беверли Хилс/u,
    `and its distance is the measured one: ${reply}`);
  const after = h.sessions.get('near-row')!;
  assert.ok((after.slots.poiNearestM ?? Infinity) <= 100,
    `the notebook now carries the real distance, got ${after.slots.poiNearestM}`);
});
