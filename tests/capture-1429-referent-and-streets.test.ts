/**
 * THE [14:26]–[14:30] LIVE CAPTURE — TWO REFERENT DEFECTS AND THE STREET RULE.
 *
 * 1. «КОЛКУ Е РАЗДАЛЕЧЕН?» about EB 66 was answered with its PRICE
 *    («Станот … чини 137.000 евра»). A distance ask with no destination named
 *    is a measurement of the flat on the table against the places its own
 *    record is ranked by — never a price.
 * 2. «КОЛКУ ЌЕ ДОЈДЕ ТОА ЗА КВАДРАТ?» — «ТОА» was EB 66, the flat the chat had
 *    just priced — was answered for EB 51, because the tail of `presentedIds`
 *    outranked the pointer that was still ON THE TABLE.
 * 3. «САКАМ ДА КУПАМ СТАН ВО РЕОН НА РУЗВЕЛТОВА, ЛЕНИНОВА, БЕВЕРЛИ» opened
 *    «до Беверли Хилс и во Центар» — the streets were collapsed into their
 *    neighbourhood. THE OWNER'S 2026-12-10 RULE: every street is a
 *    LANDMARK-like search geography, named by the street (never a house
 *    number), and two streets named in one breath are two legs.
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
const map = new OfflineMapStore(cfg.skopjePoisDb);

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

// The live feed's rows (2026-12-10). EB 66 is the flat on Рузвелтова the
// client discussed; EB 51 is the Vodno row that must never answer for it.
const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'ЦРВЕНА ВОДА', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: 42.0006, lon: 21.4157 },
  { eb: 66, id: 66, location: 'Центар (населба)', address: 'РУЗВЕЛТОВА 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 42.0018, lon: 21.4148,
    landmarks: [
      { landmark: 'СЈО - Специјално Јавно Обвинителство', type: 'government', distance_m: 10 },
      { landmark: 'Универзална Сала', type: 'stadium', distance_m: 320 },
    ] },
  { eb: 78, id: 78, location: 'Капиштец', address: 'НАРОДЕН ФРОНТ 23', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 41.9933, lon: 21.417 },
  { eb: 51, id: 51, location: 'Водно', address: 'Мајка Тереза 60', price: 99000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', lat: 41.9884, lon: 21.4177 },
];

function makeHandler(rows: Property[], id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', id, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId: id };
}

const hasMap = map.available;

test('«КОЛКУ Е РАЗДАЛЕЧЕН?» measures the flat on the table — never a price (the [14:29] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say } = makeHandler(ROWS, 'bare-distance');
  await say('КАЖИ МИ ЗА ЕВИДЕНТЕН БРОЈ 66');
  const reply = await say('КОЛКУ Е РАЗДАЛЕЧЕН ?');
  assert.match(reply, /метри|километри/iu,
    `a distance ask gets a measured distance: ${reply}`);
  assert.doesNotMatch(reply, /чини|цената е|евра/iu,
    `a distance ask is never answered as a price: ${reply}`);
});

test('«ТОА ЗА КВАДРАТ» is the flat the chat is holding, not the batch tail (the [14:30] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'per-m2-referent');
  await say('КОЛКУ Е ЦЕНАТА ЗА ЕВИДЕНТЕН БРОЈ 66 ?');
  assert.equal(sessions.get(chatId)!.slots.propertyId, 66,
    `the priced flat is the subject: ${JSON.stringify(sessions.get(chatId)!.slots)}`);
  const reply = await say('КОЛКУ ЌЕ ДОЈДЕ ТОА ЗА КВАДРАТ ?');
  assert.match(reply, /Евидентен број 66/u,
    `the flat under discussion answers: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 51/u,
    `the batch tail never answers for it: ${reply}`);
});

test('two streets with NO punctuation are two legs (the [16:35] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // «РУЗВЕЛТОВА ЛЕНИНОВА ИЛИ ОКОЛУ БЕВЕРЛИ ХИЛС»: the trailing windows only
  // saw the sentence's last words, so Рузвелтова was dropped and the serve
  // answered Беверли + Ленинова's area. Both streets must be read, in order,
  // and the stock on Рузвелтова (EB 66) must be one of the cards.
  const { say, sessions, chatId } = makeHandler(ROWS, 'streets-no-commas');
  await say('СТАНЧЕ САКАМ ДА КУПАМ');
  await say('РУЗВЕЛТОВА ЛЕНИНОВА ИЛИ ОКОЛУ БЕВЕРЛИ ХИЛС');
  const reply = await say('ДВОСОБНО ИЛИ ТРОСОБНО ДО 200000');
  const s = sessions.get(chatId)!;
  assert.deepEqual(s.slots.streetAnchors, ['Рузвелтова', 'Ленинова'],
    `both streets are on file, in the client's order: ${JSON.stringify(s.slots.streetAnchors)}`);
  assert.ok((s.slots.presentedIds ?? []).includes(66),
    `the flat ON Рузвелтова is served: ${reply} / ${s.slots.presentedIds?.join(',')}`);
  assert.ok((s.slots.presentedIds ?? []).includes(78),
    `the mall's own flat is served: ${s.slots.presentedIds?.join(',')}`);
  const opener = reply.split('\n\n')[0] ?? '';
  assert.match(opener, /Рузвелтова/u, `the first street is one of the locations: ${opener}`);
  assert.match(opener, /Беверли/iu, `the mall keeps its side: ${opener}`);
  assert.doesNotMatch(opener, /во Центар/iu,
    `the street's neighbourhood is not substituted for it: ${opener}`);
  assert.match(reply, /Ленинова/u,
    `the street with no stock is named, not silently dropped: ${reply}`);
});

test('every named street is its own search location, not its neighbourhood (the owner 2026-12-10 rule)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'streets-as-landmarks');
  await say('САКАМ ДА КУПАМ СТАН ВО РЕОН НА РУЗВЕЛТОВА , ЛЕНИНОВА , БЕВЕРЛИ');
  await say('ДВОСОБЕН ИЛИ ТРОСОБЕН');
  const reply = await say('ДО 2600Е ЗА М2');
  const s = sessions.get(chatId)!;
  const streets = s.slots.streetAnchors ?? [];
  assert.ok(streets.some(x => /Рузвелт/u.test(x)),
    `Рузвелтова is on file: ${JSON.stringify(s.slots)}`);
  assert.ok(streets.some(x => /Ленин/u.test(x)),
    `Ленинова is not dropped: ${JSON.stringify(s.slots)}`);
  const opener = reply.split('\n\n')[0] ?? '';
  // The batch walks two geographies per turn: whichever street it drew, the
  // opener names a STREET — never «во Центар» as the street's stand-in.
  assert.match(opener, /Рузвелтова|Ленинова/u,
    `a named street is one of the opener's locations: ${opener}`);
  assert.match(opener, /Беверли/iu,
    `the landmark named beside them keeps its side: ${opener}`);
  assert.doesNotMatch(opener, /во Центар/iu,
    `the street's neighbourhood is not substituted for the street: ${opener}`);
});
