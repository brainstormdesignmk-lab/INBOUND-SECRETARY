// THE [12:0x] LIVE CAPTURE — a request clause became the search's geography.
//
//   client: VIDI , MOZDA KJE KUPAM , MOZDA KJE IZNAJMAM , ZAVISI
//           DUKJAN MI TREBA ZA PRODAVNICA SO BELA TEHNIKA
//   state:  location = «Карпош III», poiAnchor = «Вода 93» (a bar)
//
// Nobody named a place. Two seams had to fail:
//
//  1. THE COMMA LIST READ A CLAUSE AS A NAME. extractPoiListCandidates treats
//     every comma-separated piece as a place to try («LEPTOKARIJA ILI CITY
//     MALL», «КАПИТОЛ МОЛ, ТРОСОБЕН ДО 2000»), and each piece of this message is
//     ≤4 words with no digit — «VIDI», «MOZDA KJE KUPAM», «MOZDA KJE IZNAJMAM»,
//     «ZAVISIDUKJAN MI TREBA» — so the opener «VIDI» became a place candidate.
//  2. THE MAP ANSWERED THAT OPENER WITH A VENUE. findPlace(«VIDI») fuzzed onto
//     «Вода 93» (and its siblings «ZDRAVO» → «Bidi Zdrav», «MOZDA» → «Mazda»),
//     areaAtPlace() derived Карпош III from it and rememberPlace() wrote the
//     district into `location`.
//
// The client's next word («Центар») hid the defect; on the intake turn the whole
// search would have been measured from a bar he never mentioned.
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
import { setLearnedBank } from '../src/data/responseBank';
import { extractPoiListCandidates, extractPoiWishCandidates, isRequestClauseNeedle } from '../src/llm/deterministic';

setLearnedBank({
  variants: () => [], addVariant: () => false, addExample: () => false,
  metric: () => {}, retrieve: () => undefined,
} as any);

const cfg = loadConfig();
let offlineMap: OfflineMapStore | undefined;
const map = (): OfflineMapStore => (offlineMap ??= new OfflineMapStore(cfg.skopjePoisDb));

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

// ── 1. THE EXTRACTOR — a request clause is not a list member ------------------

const CAPTURE = 'VIDI , MOZDA KJE KUPAM , MOZDA KJE IZNAJMAM , ZAVISI\nDUKJAN MI TREBA ZA PRODAVNICA SO BELA TEHNIKA';

test('the capture names no place at all — no clause member is a candidate', () => {
  assert.deepEqual(extractPoiListCandidates(CAPTURE), [],
    '«VIDI» / «MOZDA KJE KUPAM» are how the client asks, not where he wants the shop');
  assert.deepEqual(extractPoiWishCandidates(CAPTURE, { withCriteria: true }), []);
});

test('the clause veto is per member: a real place in the same list still survives', () => {
  // Grammar before the real geography: the greeting and the request verbs are
  // dropped, «CENTAR» — the place the client named — is kept.
  assert.deepEqual(extractPoiListCandidates('ZDRAVO , SAKAM DA KUPAM STAN , CENTAR'), ['CENTAR']);
  // A list of nothing but clauses yields nothing (the MZT-but-no-place shape).
  assert.deepEqual(extractPoiListCandidates('MOZDA KJE KUPAM , MOZDA KJE IZNAJMAM'), []);
});

test('the place lists the reader exists for are untouched', () => {
  assert.deepEqual(extractPoiListCandidates('LEPTOKARIJA ILI CITY MALL'), ['LEPTOKARIJA', 'CITY MALL']);
  assert.deepEqual(extractPoiListCandidates('КАПИТОЛ МОЛ, ТРОСОБЕН ДО 2000'), ['КАПИТОЛ МОЛ']);
  assert.deepEqual(extractPoiListCandidates('SAKAM STANCE OKOLU UNIVERZALNA , BUNJAKOVEC'),
    ['универзална', 'BUNJAKOVEC']);
});

// ── 2. THE BINDING DOOR — a request needle never becomes a place -------------

// The map's typo pass is what answered «VIDI» with «Вода 93», «ZDRAVO» with
// «Bidi Zdrav», «MOZDA» with «Mazda» — and every geography this handler binds
// goes through resolvePlace(). The veto is there, so a single-token message
// cannot bind through ANY reader (wish, comma list, typed tail, bare place).
test('a needle made only of request/opening grammar is never resolved', () => {
  for (const w of ['VIDI', 'види', 'ZDRAVO', 'здраво', 'MOZDA', 'можда', 'TREBA', 'треба',
    'KUPAM', 'купам', 'MOZDA KJE KUPAM', 'mozda kje iznajmuvam']) {
    assert.equal(isRequestClauseNeedle(w), true, `«${w}» is how the client asks`);
  }
  // …while a real name that merely CONTAINS one is untouched («Видиковец»
  // starts with «види»), whatever the map holds for it.
  for (const w of ['Видиковец', 'Вода 93', 'Bidi Zdrav', 'Mazda']) {
    assert.equal(isRequestClauseNeedle(w), false, `«${w}» is a name, not a clause`);
  }
  const m = map();
  assert.equal(m.findPoiByName('Видиковец')?.name, 'Видиковец');
  assert.equal(m.findPoiByName('Вода 93')?.name, 'Вода 93');
});

// ── 3. THE TURN — no geography the client never named -------------------------

// Two rentable business spaces: one in Карпош III (the district the false
// anchor derived) and one in Центар (the district he actually named next).
const K53: Property = {
  eb: 53, id: 53, uuid: 'k53', address: 'Вода 93', location: 'Карпош III',
  service: 'rent', price: 900, business: true, sqm: 80, size: '80 м²',
  lat: 41.9948, lon: 21.3961,
} as Property;
const C59: Property = {
  eb: 59, id: 59, uuid: 'c59', address: 'Македонија 12', location: 'Центар (населба)',
  service: 'rent', price: 950, business: true, sqm: 105, size: '105 м²',
  lat: 41.9945, lon: 21.4310,
} as Property;

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://feed-not-used'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(p => p.id === id); }
  get healthy(): boolean { return true; }
}

function makeHandler(): { handler: InboundHandler; sessions: SessionStore; sent: string[] } {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const props = new FakeProps([K53, C59]);
  const llm = new FailingLlm();
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions,
    classifier: new Classifier(llm, cfg, props),
    responder: new Responder(llm, cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map() }),
  });
  return { handler, sessions, sent };
}

test('«DUKJAN … SO BELA TEHNIKA» takes no location — the clause is not a place', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'bela-tehnika';
  const send = async (m: string) => {
    await handler.handle('test', chatId, m);
    return { s: sessions.get(chatId)!, reply: sent.at(-1) ?? '' };
  };

  await send('DOBAR DEN');
  const { s, reply } = await send(CAPTURE);
  assert.equal(s.slots.location, undefined,
    `no district was named, so none may be bound: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.poiAnchor, undefined,
    `no place was named, so no anchor may be set: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.business, true, 'the shop request itself IS read');
  assert.ok(!/Карпош|Вода|Мазда|Биди Здрав/iu.test(reply),
    `the answer must not name a geography nobody mentioned: ${reply}`);
  assert.match(reply, /\?/u, `the funnel still asks for what is missing: ${reply}`);
});

test('a bare modal answer does not anchor the search either', async () => {
  const { handler, sessions } = makeHandler();
  const chatId = 'bare-modal';
  await handler.handle('test', chatId, 'DOBAR DEN');
  await handler.handle('test', chatId, 'MOZDA');
  const s = sessions.get(chatId)!;
  assert.equal(s.slots.poiAnchor, undefined, JSON.stringify(s.slots));
  assert.equal(s.slots.location, undefined, JSON.stringify(s.slots));
});

test('the real area the client names next is still read', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'centar-next';
  await handler.handle('test', chatId, 'DOBAR DEN');
  await handler.handle('test', chatId, CAPTURE);
  await handler.handle('test', chatId, 'VO CENTAR');
  // The serve lane reads the area without persisting it into `location` (it is
  // answering THIS turn from it), so the contract is what the client sees: his
  // district's stock and never the Карпosh III row the false anchor used to
  // pull in.
  const reply = sent.at(-1) ?? '';
  assert.match(reply, /Центар/u, `the area he named is the serve's geography: ${reply}`);
  assert.match(reply, /Евидентен број 59/u, `the Центар business space serves: ${reply}`);
  assert.ok(!/Карпош|Евидентен број 53/u.test(reply),
    `nothing from the district nobody named: ${reply}`);
});
