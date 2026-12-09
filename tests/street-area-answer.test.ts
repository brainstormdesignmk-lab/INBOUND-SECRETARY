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
import { InboundHandler, streetAreaConsensus } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

/**
 * A STREET IS AN AREA ANSWER (the [2026-12-05] «ЛЕНИНОВА» / «РУЗВЕЛТОВА»
 * case). The client answers «во која населба?» with a street, and the funnel
 * used to re-ask the area because `placesWish` only knows LANDMARKS while the
 * street lives in the map's `addresses` table.
 *
 * The street is GEOGRAPHY, never a landmark: it fills `location` only, is
 * never stored as `poiAnchor`, and is never spoken back (the exact street is
 * the funnel's secret). Its area is the consensus of three address rows — the
 * centroid rule was refused because a long street crosses quarters (Рузвелтова
 * sits between Тафталиџе and Карпош 1), so disagreement must keep the question
 * open instead of guessing.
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

// The feed's own geography around both streets is Центар. The map's address
// rows decide the STREET's extent; the feed votes at each sampled row decide
// the answer in the bank's vocabulary (Дебар Маало/Буњаковец are not feed
// areas, so they can never be written into `location`).
const ROWS: Property[] = [
  { eb: 31, id: 31, location: 'Центар', address: 'Ул. Ленинова 9', price: 150000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 42.0030, lon: 21.4265 },
  { eb: 32, id: 32, location: 'Центар', address: 'Ул. Ленинова 72', price: 130000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 41.9977, lon: 21.4227 },
  { eb: 33, id: 33, location: 'Центар', address: 'Ул. Рузвелтова 20', price: 140000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: 42.0000, lon: 21.4140 },
  { eb: 34, id: 34, location: 'Центар', address: 'Ул. Рузвелтова 16', price: 145000, bedrooms: 3, sqm: 65, size: '65 м²', service: 'buy', lat: 41.9980, lon: 21.4120 },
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

// The bank rotates several wordings of the area question; «…во некоја
// конкретна населба или област во градот?» is one of them and the first
// wording missed it, so the assertion failed on the VARIANT, not the lane.
// The bank rotates several wordings of the area question («…во некоја
// конкретна населба или област во градот?», «Дали имате одредена населба…»),
// and both slipped the first, literal regex — the assertion failed on the
// VARIANT, not the lane. One family: the neighbourhood/location question.
const AREA_ASK = /(?:во која|конкретна|одредена|некоја)[^?.!]*населба|(?:на|која)\s+(?:која\s+)?локација|дел од градот/iu;
const NEXT_CRITERION = /спални|буџет|износ|цена/iu;

for (const [street, answer] of [
  ['Ленинова', 'НА ЛЕНИНОВА'],
  ['Рузвелтова', 'РУЗВЕЛТОВА'],
] as const) {
  test(`a street answer records the map/feed area, never the street itself — ${street}`, async () => {
    const { say, sessions, chatId } = makeHandler(ROWS, `street-${street}`);
    await say('ZDRAVO SAKAM DA KUPAM STAN'); // discovery asks the area
    const reply = await say(answer);
    const s = sessions.get(chatId)!;
    assert.equal(s.state, 'discovery', `the street answer keeps the funnel: ${reply}`);
    assert.match(s.slots.location ?? '', /Центар/u,
      `the feed's own area around ${street} is recorded: ${JSON.stringify(s.slots)}`);
    // PRIVACY / FOCUS: the street is not a landmark and must not be spoken.
    assert.equal(s.slots.poiAnchor, undefined,
      'a street never becomes a landmark anchor');
    assert.doesNotMatch(reply, new RegExp(street, 'iu'),
      `the exact street is not served back: ${reply}`);
    assert.doesNotMatch(reply, AREA_ASK,
      `the area question is answered, not repeated: ${reply}`);
    assert.match(reply, NEXT_CRITERION,
      `the next criterion follows the street answer: ${reply}`);
  });
}

test('a market wish that names ONLY a street still fills the area', async () => {
  // The client does not have to answer with a bare label: «САКАМ ДА КУПАМ НА
  // ЛЕНИНОВА» is the same geography, and the wish extractor hands the street
  // over. The street hook runs only because the landmark reader found none.
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-wish');
  const reply = await say('САКАМ ДА КУПАМ НА ЛЕНИНОВА');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'discovery', `the street wish keeps the funnel: ${reply}`);
  assert.equal(s.slots.service, 'buy');
  assert.match(s.slots.location ?? '', /Центар/u,
    `the street's feed area is recorded: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.poiAnchor, undefined, 'the street is not an anchor');
  assert.doesNotMatch(reply, /Ленинова/iu, `the street is not spoken: ${reply}`);
  assert.doesNotMatch(reply, AREA_ASK, `the area question is not repeated: ${reply}`);
});

test('an unknown street stays a question — no invented area, no anchor', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-unknown');
  await say('ZDRAVO SAKAM DA KUPAM STAN');
  const reply = await say('НЕПОСТОЕЧКА');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.location, undefined,
    `nothing invented for a street the map lacks: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.poiAnchor, undefined);
  assert.match(reply, AREA_ASK, `the funnel asks the area it still owes: ${reply}`);
});

test('street area consensus: two agreeing samples, never a split', () => {
  assert.equal(streetAreaConsensus(['Центар', undefined, 'Центар (населба)']), 'Центар',
    'the feed tag and its bare form are the same area');
  assert.equal(streetAreaConsensus([]), undefined, 'no samples, no answer');
  assert.equal(streetAreaConsensus([undefined, 'Центар']), undefined,
    'one sample is not evidence');
  assert.equal(streetAreaConsensus(['Центар', 'Карпош III']), undefined,
    'a street straddling two areas is not guessed');
  assert.equal(streetAreaConsensus(['Тафталиџе', 'Центар', 'Тафталиџе']), undefined,
    'a split vote stays unresolved even with a plurality');
});
