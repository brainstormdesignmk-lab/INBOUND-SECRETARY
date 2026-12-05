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
 * THE [10:14] CAPTURE (the owner's 2026-12-05 report).
 *
 * Lina asked «Во која населба или дел од градот…?» in discovery. The client
 * answered in his own words — «ПА ВИДИ , НАЈДОБРО Е ДА Е ОКОЛУ РУЗВЕЛТОВА ИЛИ
 * ЛЕПТОКАРИЈА» — and she served the ALREADY-SEEN PROPERTY protocol («Дали го
 * знаете Евидентен број на тој стан?…»). The discourse filler «ПА ВИДИ» carries
 * the bare seeing verb the broad visit-interest predicate fires on, and with no
 * flat on the table the visit gate's flatless branch asked for the Евидентен
 * број. The next bubble («ДО 190 000») then continued a hunt the previous turn
 * had never entered.
 *
 * The turn is a DISCOVERY ANSWER: it must stay in discovery, take the area the
 * client named, and the next criterion question follows. The already-seen
 * protocol is for a property the client SAW, not for an answer to «во која
 * населба?».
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

// THE PRODUCTION SHAPE: the feed files NO row under «Лептокарија». The map
// carries the place («ТЦ Лептокарија» at 42.00351, 21.39796) and its own OSM
// quarter row — areaAt() says Карпош 3, 188 m. The neighbouring feed rows are
// spelled the way the bank spells that quarter («Карпош III»), which is what
// mapAreaInFeed() must find; Аеродром is placed too, so a wrong vote would be
// visible instead of silently absent.
const ROWS: Property[] = [
  { eb: 31, id: 31, location: 'Карпош III', address: 'Ул. Прашка 12', price: 150000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 42.0050, lon: 21.3970 },
  { eb: 32, id: 32, location: 'Тафталиџе', address: 'Ул. Париска 5', price: 140000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: 42.0005, lon: 21.3975 },
  { eb: 33, id: 33, location: 'Центар', address: 'Ул. Македонија 3', price: 190000, bedrooms: 3, sqm: 80, size: '80 м²', service: 'buy', lat: 41.9980, lon: 21.4330 },
  { eb: 34, id: 34, location: 'Аеродром', address: 'Ул. Јане Сандански 1', price: 120000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 41.9750, lon: 21.4500 },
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

const AREA_ANSWER = 'ПА ВИДИ , НАЈДОБРО Е ДА Е ОКОЛУ РУЗВЕЛТОВА ИЛИ ЛЕПТОКАРИЈА';
/** The already-seen protocol's first ask (prompts.ts LOCATE_FIRST_ASK and its
 *  buildLocateFirstAsk sibling) — what a discovery answer must never get. */
const ALREADY_SEEN = /Евидентен број на (?:тој|таа|тоа|овој|оваа)\s+(?:стан|куќа|објект|простор|плац)/iu;

test('[10:14] a discovery area answer takes the area and continues the funnel — never the already-seen protocol', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'area-answer');
  await say('ZDRAVO SAKAM DA KUPAM STAN'); // discovery asks the area
  const reply = await say(AREA_ANSWER);
  const s = sessions.get(chatId)!;
  assert.doesNotMatch(reply, ALREADY_SEEN,
    `an area answer is not a property the client saw: ${reply}`);
  assert.equal(s.state, 'discovery', 'the criteria funnel keeps the turn');
  assert.equal(s.slots.service, 'buy', 'the declared market survives the answer');
  // The MAP's quarter, in the FEED's spelling: the feed never files a
  // «Лептокарија» row, so this can only come from the place→area step.
  assert.match(s.slots.location ?? '', /Карпош III/u,
    `the place's own map quarter is the area the chat holds (history: ${JSON.stringify(s.slots)})`);
  assert.match(s.slots.poiAnchor ?? '', /Лептокарија/u,
    'the place itself is anchored, not dropped');
  // The funnel moves on to the NEXT missing criterion, not back to the area.
  const budget = await say('ДО 190 000');
  assert.match(budget, /спални/u, `the next criterion is asked: ${budget}`);
  assert.equal(sessions.get(chatId)!.slots.budget, '190000');
});

test('[10:14] the natural answer shapes name the place: label, copula, closeness, ideal frame', async () => {
  // Every one of these is a client answering «во која населба или дел од
  // градот?» about Лептокарија. Only the ANSWER FRAME differs; the place is
  // the same, so the area must be the same — and «БЛИЗУ ДО» is a locator, not
  // a distance measurement (the distance lane used to answer it with «прво ми
  // треба станот»).
  for (const answer of [
    'НАСЕЛБА ЛЕПТОКАРИЈА',
    'НАСЕЛБАТА Е ЛЕПТОКАРИЈА',
    'ВО НАСЕЛБА ЛЕПТОКАРИЈА',
    'ТОА Е ВО ЛЕПТОКАРИЈА',
    'НЕКА БИДЕ ВО ЛЕПТОКАРИЈА',
    'ПРЕТПОЧИТАМ ВО ЛЕПТОКАРИЈА',
    'БЛИЗУ ДО ЛЕПТОКАРИЈА',
    'ИДЕАЛНО БИ БИЛО ВО ЛЕПТОКАРИЈА',
  ]) {
    const { say, sessions, chatId } = makeHandler(ROWS, `shape-${answer}`);
    await say('ZDRAVO SAKAM DA KUPAM STAN');
    const reply = await say(answer);
    const s = sessions.get(chatId)!;
    assert.equal(s.state, 'discovery', `«${answer}» keeps the criteria funnel: ${reply}`);
    assert.match(s.slots.location ?? '', /Карпош III/u,
      `«${answer}» must record the place's map quarter: ${JSON.stringify(s.slots)}`);
    assert.doesNotMatch(reply, /растојанието до таа локација/u,
      `«${answer}» is a locator, not a distance ask: ${reply}`);
  }
});

test('the map is the authority for the place quarter — ТЦ Лептокарија is Карпош 3, never Аеродром', async () => {
  const { say } = makeHandler(ROWS, 'place-quarter');
  await say('ZDRAVO SAKAM DA KUPAM STAN');
  const reply = await say('KADE E TC LEPTOKARIJA');
  assert.match(reply, /Карпош 3/u, `the map's own quarter is served: ${reply}`);
  assert.doesNotMatch(reply, /Аеродром/u, `no district the place does not sit in: ${reply}`);
});

test('[10:14] a show-more command in discovery is not a visit wish (no already-seen protocol)', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'stock-in-discovery');
  await say('ZDRAVO SAKAM DA KUPAM STAN');
  for (const text of ['ДАЈ ДА ВИДАМ ШТО ИМАШ', 'САКАМ ДА ВИДАМ СЕ ШТО ИМА', 'ПРЕЗЕНТИРАЈ МИ']) {
    const reply = await say(text);
    assert.doesNotMatch(reply, ALREADY_SEEN, `«${text}» asks for stock: ${reply}`);
    assert.equal(sessions.get(chatId)!.state, 'discovery',
      `«${text}» is funnel traffic until a flat is on the table`);
  }
});
