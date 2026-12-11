/**
 * THE [08:01]/[08:06] TUI CAPTURE — TWO DEFECTS, ONE CHAT.
 *
 * The pair was served with the note «Има уште 2 станови … Дали да Ви ги
 * презентирам?».
 *
 * 1. [08:01] «АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ ДВА» — the client answered the offer
 *    and asked to see the two promised flats. The sentence is six words, so
 *    `detectShowRemaining`'s whole-message whitelist refused it, nothing else
 *    read the demonstrative, the classifier tagged it INTERESTED on the flat
 *    on the table, and the turn was answered with the VISIT FEE disclosure for
 *    EB 69 — two promised rows never shown, and a viewing sold instead.
 * 2. [08:06] «СПОРЕДИ МИ РАСТОЈАНИЕ ДО РУЗВЕЛТОВА НА ОВИЕ 4 СТАН ШТО МИ ГИ
 *    ПОКАЖА И ЦЕНА ПО КВАДРАТ» — the street name was captured with the client's
 *    own subject phrase glued to it («РУЗВЕЛТОВА НА ОВИЕ 4 СТАН ШТО МИ ГИ
 *    ПОКАЖА»), the quantity guard saw the digit `4`, rejected the whole tail,
 *    and the no-place arm answered ONE flat's landmark roster (140 m to a
 *    social-work institute, 80 m to a school) for a four-flat comparison.
 *
 * The contracts pinned here:
 *  • a reply to an armed remainder offer serves THE PROMISED ROWS;
 *  • a distance ask against a named street answers EVERY flat the client names
 *    («овие 4») — not the last pair, not one flat — with the price rate beside
 *    it, and names a row it cannot measure instead of dropping it silently;
 *  • a number INSIDE a place name («Кеј 13 Ноември», «ТЦ 26 Јули») is part of
 *    the name, while a number that OPENS or CLOSES a tail is still a cap.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectShownBatchCount, detectShowRemaining, extractDistancePlaces,
} from '../src/llm/deterministic';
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

const CAPTURE = 'СПОРЕДИ МИ РАСТОЈАНИЕ ДО РУЗВЕЛТОВА НА ОВИЕ 4 СТАН ШТО МИ ГИ ПОКАЖА И ЦЕНА ПО КВАДРАТ';

test('the [08:06] sentence resolves РУЗВЕЛТОВА as the place, not the subject phrase', () => {
  assert.deepEqual(extractDistancePlaces(CAPTURE), ['РУЗВЕЛТОВА']);
});

test('a number INSIDE a place name is part of the name (the sibling sweep)', () => {
  assert.deepEqual(extractDistancePlaces('НА КОЛКУ РАСТОЈАНИЕ Е ОД КЕЈ 13 НОЕМВРИ?'), ['КЕЈ 13 НОЕМВРИ']);
  assert.deepEqual(extractDistancePlaces('КОЛКУ Е ДАЛЕКУ ОД ТЦ 26 ЈУЛИ?'), ['ТЦ 26 ЈУЛИ']);
});

test('a number that OPENS or CLOSES the tail is still a cap, never a place', () => {
  assert.deepEqual(extractDistancePlaces('НА КОЛКУ РАСТОЈАНИЕ Е ОД 300 ЕВРА?'), []);
  assert.deepEqual(extractDistancePlaces('НА КОЛКУ РАСТОЈАНИЕ Е ОД ЦЕНТАР 300?'), []);
});

test('a trailing EB frame is the flat, not the street (the [04:04] sibling)', () => {
  assert.deepEqual(extractDistancePlaces('NA KOLKAVO RASTOJANIE DO ZELEZNICKA E 75 ?'), ['ZELEZNICKA']);
});

test('«АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ ДВА» is the offer\'s answer', () => {
  assert.equal(detectShowRemaining('АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ ДВА'), true);
  assert.equal(detectShowRemaining('КОИ СЕ ТИЕ?'), true);
  // …while a bare seeing wish stays the VISIT lane (the whitelist's own rule).
  assert.equal(detectShowRemaining('ДА ВИДАМ'), false);
  assert.equal(detectShowRemaining('САКАМ ДА ГО ВИДАМ'), false);
});

test('the client\'s count sizes the set: «овие 4 стан» = 4, a budget is not a count', () => {
  assert.equal(detectShownBatchCount(CAPTURE), 4);
  assert.equal(detectShownBatchCount('ТИЕ 2'), 2);
  assert.equal(detectShownBatchCount('ДО 2500Е ЗА М2'), undefined);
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

// The capture's four presented flats. EB 69 is the row the live feed carries
// WITHOUT a point (lat/lon 0 — the reason its measured line is absent there),
// 66 and 77 sit on/next to Рузвелтова, 84 nearby in Центар.
const ROWS: Property[] = [
  { eb: 69, id: 69, location: 'Центар', address: 'УЛ. У. ДИМИТАР МИЛАДИНОВ', price: 99000, bedrooms: 2, sqm: 51, size: '51 м²', service: 'buy', lat: 0, lon: 0 },
  { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 42.0018, lon: 21.4148 },
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. ЦРНОГОРСКА', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', lat: 42.0031, lon: 21.4170 },
  { eb: 77, id: 77, location: 'Центар', address: 'УЛ. ОРЦЕ НИКОЛОВ', price: 130000, bedrooms: 2, sqm: 45, size: '45 м²', service: 'buy', lat: 42.0024, lon: 21.4181 },
];

function makeHandler(chatId: string, rows: Property[]) {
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

/** The state the [08:00] note left behind: a presented pair, and the two rows
 *  the note promised armed for exactly one reply. */
function seedPromise(sessions: SessionStore, chatId: string): void {
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.location = 'Центар';
  session.slots.presentedIds = [69, 66];
  session.slots.currentBatch = [69, 66];
  session.slots.moreOfferPending = [84, 77];
  sessions.set(session);
}

test('«АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ ДВА» serves the promised pair, never a viewing fee', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('promise', ROWS);
  seedPromise(sessions, chatId);
  const reply = await say('АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ ДВА');
  assert.match(reply, /Евидентен број 84/u, `the first promised row is served: ${reply}`);
  assert.match(reply, /Евидентен број 77/u, `the second promised row is served: ${reply}`);
  assert.doesNotMatch(reply, /Посетата е за|провизија|500 денари/iu,
    `no fee disclosure was asked for: ${reply}`);
  const after = sessions.get(chatId)!;
  assert.deepEqual(after.slots.currentBatch?.slice().sort((a, b) => a - b), [77, 84]);
  assert.equal(after.slots.moreOfferPending, undefined, 'the one-turn promise is spent');
});

test('the batch comparison measures EVERY named flat and states its price rate', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('compare', ROWS);
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'presentation';
  session.slots.service = 'buy';
  session.slots.location = 'Центар';
  session.slots.presentedIds = [69, 66, 84, 77];
  session.slots.currentBatch = [84, 77];   // the LAST page is only half the set
  sessions.set(session);
  const reply = await say(CAPTURE);
  for (const eb of [69, 66, 84, 77]) {
    assert.match(reply, new RegExp(`Евидентен број ${eb}`, 'u'), `EB ${eb} is in the answer: ${reply}`);
  }
  assert.match(reply, /Рузвелтова/u, `the street the client named is the measured place: ${reply}`);
  assert.match(reply, /на (?:околу )?\d+ (?:метри|километри)/u, `a measured distance is served: ${reply}`);
  assert.match(reply, /евра за м²/u, `the price per м² is served: ${reply}`);
  // The row with no point is NAMED, not silently missing from the comparison.
  assert.match(reply, /Евидентен број 69 — немам измерена локација/u, `the unmeasured row says why: ${reply}`);
  // The old wrong answer: one flat's own landmark roster.
  assert.doesNotMatch(reply, /Завод за социјални дејности|Димитар Миладинов/u,
    `the landmark roster is not a street comparison: ${reply}`);
});
