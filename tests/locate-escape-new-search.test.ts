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
import { detectSeenProperty, detectSeenListingRecall } from '../src/llm/deterministic';

/**
 * THE [13:05] CAPTURE (the owner's 2026-12-05 report).
 *
 * The client opened with a MARKET WISH — «ГЛЕДАВ СТАН ДА КУПАМ ДЕНОВИВЕ» ("I
 * have been looking at flats to buy these days") — and Lina read the sighting
 * verb as a property he had already seen with us: «Дали го знаете Евидентен
 * број на тој стан?» and state `property_locate`. He answered that he had NOT
 * seen anything and asked her to show him, then named where he wants to buy
 * («НА ЛЕНИНОВА … ОКОЛУ БУЊАКОВЕЦ ПАЗАРЧЕТО») — and every turn got the same
 * Евидентен број / specs question. The session could not leave seen-mode.
 *
 * Two independent producers fed that state: `detectSeenProperty` (the
 * classifier's SEEN_PROPERTY override) and `detectSeenListingRecall` (the
 * archive lane). Both now share ONE rule: a market wish with no our-listing
 * marker and no memory anchor is a SEARCH, and a denial of seeing is never a
 * recall. The place answer must then resolve through the MAP — including its
 * natural word order, «Буњаковец пазарчето» for the row «Пазарче Буњаковец» —
 * and the funnel must ask the NEXT criterion, not repeat the area question.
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

// Rows in the feed's own spelling of the quarter the map gives «Пазарче
// Буњаковец», and a different quarter with stock so a wrong vote is visible.
const ROWS: Property[] = [
  { eb: 31, id: 31, location: 'Центар', address: 'Ул. Ленинова 9', price: 150000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 42.0010, lon: 21.4130 },
  { eb: 32, id: 32, location: 'Центар', address: 'Ул. Буњаковец 3', price: 190000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: 42.0002, lon: 21.4150 },
  { eb: 33, id: 33, location: 'Карпош III', address: 'Ул. Прашка 12', price: 140000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 42.0050, lon: 21.3970 },
  { eb: 41, id: 41, location: 'Центар', address: 'Ул. Ленинова 9', price: 700, bedrooms: 2, sqm: 55, size: '55 м²', service: 'rent', lat: 42.0010, lon: 21.4220 },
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

/** The already-seen protocol's first ask — what none of these turns may get. */
const ALREADY_SEEN = /Евидентен број на (?:тој|таа|тоа|овој|оваа)\s+(?:стан|куќа|објект|простор|плац)|во која населба е, колку квадрати/iu;

test('[13:05] a market search escapes the seen-listing protocol and the place answer lands', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'stuck-seen');
  const first = await say('ГЛЕДАВ СТАН ДА КУПАМ ДЕНОВИВЕ');
  assert.doesNotMatch(first, ALREADY_SEEN,
    `a market wish is not a property the client saw: ${first}`);
  assert.equal(sessions.get(chatId)!.state, 'discovery',
    'the criteria funnel keeps the opening turn');
  // The bank rotates the area ask («населба», «дел од градот», «локација во
  // градот»); the CONTRACT is that the first missing criterion is the place,
  // not the exact sentence of the week.
  assert.match(first, /населба|дел од градот|локација во градот/iu,
    `the first missing criterion is the area: ${first}`);

  const second = await say('НЕ СУМ РАЗГЛЕДАЛ КАЈ ВАС ШТО ИМА. САКАМ ТИ ДА МИ ПОКАЖЕШ');
  assert.doesNotMatch(second, ALREADY_SEEN,
    `a denial of seeing is the opposite of a recall: ${second}`);
  assert.equal(sessions.get(chatId)!.state, 'discovery',
    'the denial keeps the funnel open');

  // The client names the place in his own word order: landmark first, class
  // second. The map's row is «Пазарче Буњаковец»; the coverage guard must not
  // read the class word as the identity and refuse the place.
  const third = await say('САКАМ ДА КУПАМ НА ЛЕНИНОВА И ТУКА ОКОЛУ БУЊАКОВЕЦ ПАЗАРЧЕТО');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'discovery',
    `a named place continues the funnel: ${third}`);
  assert.match(s.slots.location ?? '', /Центар/u,
    `the place's map quarter is the area the chat holds: ${JSON.stringify(s.slots)}`);
  assert.match(s.slots.poiAnchor ?? '', /Пазарче Буњаковец/u,
    `the place the client named is anchored: ${JSON.stringify(s.slots)}`);
  assert.doesNotMatch(third, ALREADY_SEEN,
    `the place answer is not a seen-listing ask: ${third}`);
  assert.doesNotMatch(third, /во која населба/iu,
    `the area question is answered, not repeated: ${third}`);
  assert.match(third, /спални/u,
    `the next missing criterion is asked: ${third}`);
});

test('the search-not-recall rule is the same predicate for BOTH seen producers', () => {
  // The two producers must never disagree: the classifier's override and the
  // archive lane both read the same sentence. Before the shared rule the first
  // was false and the second true (or vice versa), which is exactly how the
  // turn entered property_locate while the archive lane said "new search".
  const searchNotRecall = [
    'ГЛЕДАВ СТАН ДА КУПАМ ДЕНОВИВЕ',
    'ГЛЕДАВ СТАН ДА ИЗНАЈМАМ',
    'ГЛЕДАВ КУЌА ДА ИЗНАЈМАМ',
    'ВИДОВ СТАН ДА ИЗНАЈМАМ',
    'SAKAM DA KUPAM STAN',
    'SAKAM DA IZNAJMAM STAN',
    'BARAM STAN DA IZNAJMAM',
    'НЕ СУМ РАЗГЛЕДАЛ КАЈ ВАС ШТО ИМА',
    'НЕ СУМ ГО ВИДЕЛ СТАНОТ',
  ];
  for (const text of searchNotRecall) {
    assert.equal(detectSeenProperty(text), false,
      `«${text}» is a search/denial, not a seen property`);
    assert.equal(detectSeenListingRecall(text), false,
      `«${text}» is a search/denial, not a seen listing`);
  }
  const recalled = [
    'ГЛЕДАВ СТАН',
    'ВИДОВ КУЌА НА ВАШИОТ САЈТ',
    'ВИДОВ СТАН ЗА 1000 ЕВРА',
    'СТАНОТ ВИДОВ',
  ];
  for (const text of recalled) {
    assert.equal(detectSeenProperty(text), true,
      `«${text}» still references a property the client saw`);
  }
});

test('[13:05] the RENT-side wish and its denial take the same escape', async () => {
  // Same gates, same funnel: «да изнајмам» is a market wish exactly like «да
  // купам». The first two turns must not enter property_locate, and the named
  // place must land with a rent service on file.
  const { say, sessions, chatId } = makeHandler(ROWS, 'stuck-rent');
  const first = await say('ГЛЕДАВ СТАН ДА ИЗНАЈМАМ');
  assert.doesNotMatch(first, ALREADY_SEEN,
    `a rent market wish is not a property the client saw: ${first}`);
  assert.equal(sessions.get(chatId)!.state, 'discovery',
    'the rent wish keeps the criteria funnel');
  assert.equal(sessions.get(chatId)!.slots.service, 'rent');
  assert.match(first, /населба|дел од градот|локација во градот/iu,
    `the area question follows the rent wish: ${first}`);

  const denial = await say('НЕ СУМ РАЗГЛЕДАЛ КАЈ ВАС ШТО ИМА. САКАМ ТИ ДА МИ ПОКАЖЕШ');
  assert.doesNotMatch(denial, ALREADY_SEEN,
    `the rent-side denial is still not a recall: ${denial}`);
  assert.equal(sessions.get(chatId)!.state, 'discovery');

  const third = await say('САКАМ ДА ИЗНАЈМАМ НА ЛЕНИНОВА И ТУКА ОКОЛУ БУЊАКОВЕЦ ПАЗАРЧЕТО');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'discovery', `the rent search continues: ${third}`);
  assert.equal(s.slots.service, 'rent');
  assert.match(s.slots.location ?? '', /Центар/u,
    `the rent search takes the place's quarter: ${JSON.stringify(s.slots)}`);
  assert.match(s.slots.poiAnchor ?? '', /Пазарче Буњаковец/u,
    `the place is anchored for the rent search: ${JSON.stringify(s.slots)}`);
  assert.doesNotMatch(third, ALREADY_SEEN);
  assert.doesNotMatch(third, /во која населба/iu);
  assert.match(third, /спални/u, `the next rent criterion is asked: ${third}`);
});

test('[13:05] the place alone resolves in discovery — «околу Буњаковец пазарчето»', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'place-only');
  await say('ZDRAVO SAKAM DA KUPAM STAN');
  const reply = await say('ОКОЛУ БУЊАКОВЕЦ ПАЗАРЧЕТО');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'discovery', `the place answer keeps the funnel: ${reply}`);
  assert.match(s.slots.poiAnchor ?? '', /Пазарче Буњаковец/u,
    `the map's own row is the anchor: ${JSON.stringify(s.slots)}`);
  assert.match(s.slots.location ?? '', /Центар/u,
    `the place's map quarter fills the area: ${JSON.stringify(s.slots)}`);
  assert.match(reply, /спални/u,
    `the next criterion follows the place: ${reply}`);
});
