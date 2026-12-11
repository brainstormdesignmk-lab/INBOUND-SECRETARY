/**
 * THE [13:27] LIVE CAPTURE — THE STREET SIDE OF A PAIR IS PART OF THE ANSWER.
 *
 * The client said «МИ ТРЕБА СТАН НА РУЗВЕЛТОВА И ОКОЛУ УНИВЕРЗАЛНА», then
 * «ЗА КУПУВАЊЕ ДО 3000Е ЗА М2», then «ДВОСОБЕН ИЛИ ТРОСОБЕН». The serve opened
 * with the HALL ALONE («Еве ја најблиската опција до Универзална Сала») — the
 * street leg's card was drawn (EB 66 stands on Рузвелтова) but a street leg
 * carries no distance anchor, so its visible geography never reached the
 * opener. The street itself is the funnel's secret (AGENTS.md: never spoken
 * back); its AREA is the visible name every street lane uses, so the opener
 * must name it.
 *
 * The same serve printed EB 66's distance to the hall TWICE:
 * «Се наоѓа на 320 m од Универзална Сала и на 320 m од Универзална Сала.» —
 * the session's shared anchor plus the pair's also-near entry for the same
 * place. One place is said once.
 *
 * And the client's answer to her own «Има уште 4 станови… Дали да Ви ги
 * презентирам?» was «ДАЉЕ» — «go on». The visit-answer whitelist did not know
 * it, the live brain turned it into a CONTACT ask, and the promised rows were
 * never served. «ДАЉЕ» is a show-remaining answer while the promise is armed.
 *
 * The rows below are the LIVE ones (fetched 2026-12-10): EB 66 is the only
 * flat on Рузвелтова, EB 95 is the nearest in-criteria flat to Универзална
 * Сала. The map is the shipped one; the suite skips when it is absent.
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
import { detectShowRemaining } from '../src/llm/deterministic';
import { displayPlaceName } from '../src/llm/prompts';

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

// THE LIVE FEED'S OWN ROWS AND SHAPES (probed 2026-12-10).
const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'ЦРВЕНА ВОДА', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: 42.0006, lon: 21.4157 },
  { eb: 66, id: 66, location: 'Центар (населба)', address: 'РУЗВЕЛТОВА 51 2-10', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 42.0018, lon: 21.4148 },
  { eb: 77, id: 77, location: 'Центар', address: 'МИРЧЕ ОРОВЧАНЕЦ 86 - 1', price: 130000, bedrooms: 2, sqm: 45, size: '45 м²', service: 'buy', lat: 41.9991, lon: 21.4135 },
  { eb: 74, id: 74, location: 'Центар', address: 'ЃОРЃИ ПУЛЕВСКИ 27', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: 42.0022, lon: 21.4162 },
  { eb: 84, id: 84, location: 'Центар', address: 'Роза Луксембург', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', lat: 41.9953, lon: 21.4167 },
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

test('the opener of a street + landmark pair names BOTH search locations (the [13:27] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-pair-1327');
  await say('МИ ТРЕБА СТАН НА РУЗВЕЛТОВА И ОКОЛУ УНИВЕРЗАЛНА');
  await say('ЗА КУПУВАЊЕ ДО 3000Е ЗА М2');
  const reply = await say('ДВОСОБЕН ИЛИ ТРОСОБЕН');
  const s = sessions.get(chatId)!;
  // The street is on file and its feed consensus is the visible name.
  assert.match(s.slots.streetAnchor ?? '', /Рузвелт/u,
    `the street is on file: ${JSON.stringify(s.slots)}`);
  assert.ok(!!s.slots.streetArea, `the street's filing area is read: ${JSON.stringify(s.slots)}`);
  // The street leg's card is the flat ON the street — EB 66.
  assert.ok((s.slots.presentedIds ?? []).includes(66),
    `the flat on РУЗВЕЛТОВА is served: ${reply} / ${s.slots.presentedIds?.join(',')}`);
  assert.ok(!!s.slots.pairStreetOf?.['66'],
    `the street leg records the card it answered with: ${JSON.stringify(s.slots.pairStreetOf)}`);
  // The OPENER is a sentence about the search, not about the flat: the street
  // itself is never echoed there, its AREA is the visible location.
  const opener = reply.split('\n\n')[0] ?? '';
  assert.match(opener, /Универзална Сала/u,
    `the named landmark stays one of the two locations: ${opener}`);
  // THE OWNER'S 2026-12-10 RULE: the street is a place-like search location
  // and is NAMED — not replaced by its neighbourhood. The house number never
  // reaches the copy.
  assert.match(opener, new RegExp(displayPlaceName(s.slots.streetAnchor!), 'u'),
    `the street is one of the two search locations: ${opener}`);
  assert.doesNotMatch(opener, /\d/u,
    `the house number is never spoken: ${opener}`);
});

test('one place is said once per card — never «320 m од X и на 320 m од X» (the [13:27] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say } = makeHandler(ROWS, 'street-pair-dup');
  await say('МИ ТРЕБА СТАН НА РУЗВЕЛТОВА И ОКОЛУ УНИВЕРЗАЛНА');
  await say('ЗА КУПУВАЊЕ ДО 3000Е ЗА М2');
  const reply = await say('ДВОСОБЕН ИЛИ ТРОСОБЕН');
  const cards = reply.split('\n\n').filter(b => /Евидентен број/u.test(b));
  assert.ok(cards.length >= 2, `a pair is served: ${reply}`);
  for (const card of cards) {
    const hits = (card.match(/од Универзална Сала/gu) ?? []).length;
    assert.ok(hits <= 1, `one place, one distance: ${card}`);
  }
});

test('«ДАЉЕ» answers the remainder offer — the next rows, never a contact ask (the [13:27] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // The predicate's own contract, both scripts (normalizeMc may or may not
  // fold the Serbian digraph).
  assert.equal(detectShowRemaining('ДАЉЕ'), true);
  assert.equal(detectShowRemaining('DALJE'), true);
  // …and a sentence that carries its own request is still not the answer.
  assert.equal(detectShowRemaining('Дали има стан на Рузвелтова?'), false);

  const { say, sessions, chatId } = makeHandler(ROWS, 'street-pair-dalje');
  await say('МИ ТРЕБА СТАН НА РУЗВЕЛТОВА И ОКОЛУ УНИВЕРЗАЛНА');
  await say('ЗА КУПУВАЊЕ ДО 3000Е ЗА М2');
  await say('ДВОСОБЕН ИЛИ ТРОСОБЕН');
  const before = new Set(sessions.get(chatId)!.slots.presentedIds ?? []);
  assert.ok((sessions.get(chatId)!.slots.moreOfferPending?.length ?? 0) > 0,
    `the remainder offer is armed: ${JSON.stringify(sessions.get(chatId)!.slots.moreOfferPending)}`);
  const reply = await say('ДАЉЕ');
  const s = sessions.get(chatId)!;
  const fresh = (s.slots.presentedIds ?? []).filter(id => !before.has(id));
  assert.ok(fresh.length >= 2,
    `the promised rows are served, not a fresh question: ${reply} / fresh=${fresh.join(',')}`);
  assert.doesNotMatch(reply, /контактирам|телефонски|број за контакт/iu,
    `«go on» is never turned into a contact ask: ${reply}`);
});
