import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:path';
import * as osMod from 'node:os';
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
import { OfflineMapStore, writeMap } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';
import { loadTypoFile, tableRows } from './class-table-harness';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class PoolProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb || r.id === eb); }
  get healthy(): boolean { return true; }
}

// Feed rows for the class table: the studio for rent near the Montenegrin
// embassy in Cetinjska (EB 63), a nearby studio, a two-bedroom for sale on
// Cetinjska (EB 70), and distractors with the wrong type/transaction.
const POOL: Property[] = [
  { eb: 63, id: 63, location: 'Центар', address: 'Цетињска 12', price: 280, service: 'rent', studio: true, sqm: 28, size: '28 м²', floor: 2, details: 'Ефтина гарсоњера за изнајмување кај Црногорска амбасада', lat: 41.9959, lon: 21.4182, geo_source: 'stored' } as Property,
  { eb: 89, id: 89, location: 'Центар', address: 'Цетињска 20', price: 310, service: 'rent', studio: true, sqm: 30, size: '30 м²', floor: 2, details: 'Гарсоњера за изнајмување', lat: 41.9965, lon: 21.4190, geo_source: 'stored' } as Property,
  { eb: 70, id: 70, location: 'Центар', address: 'Цетињска 8', price: 115000, service: 'buy', bedrooms: 2, sqm: 62, size: '62 м²', floor: 3, details: 'Двособен стан за продажба', lat: 41.9960, lon: 21.4185, geo_source: 'stored' } as Property,
  { eb: 91, id: 91, location: 'Центар', address: 'Рузвелтова 3', price: 95000, service: 'buy', studio: true, sqm: 26, size: '26 м²', details: 'Гарсоњера за продажба', lat: 41.9970, lon: 21.4200, geo_source: 'stored' } as Property,
  { eb: 90, id: 90, location: 'Центар', address: 'Рузвелтова 4', price: 450, service: 'rent', bedrooms: 2, sqm: 55, size: '55 м²', details: 'Двособен за изнајмување', lat: 41.9972, lon: 21.4202, geo_source: 'stored' } as Property,
];

function makeHandler() {
  const mapPath = path.join(osMod.tmpdir(), `partial-description-map-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  writeMap(mapPath, [
    { name: 'Црногорска Амбасада', type: 'embassy', lat: 41.9959869, lon: 21.418169, source: 'osm' },
  ], []);
  const offlineMap = new OfflineMapStore(mapPath);
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new PoolProps(POOL);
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
    landmarks: new LandmarkService(db, { osm: false, google: false, offlineMap }),
  });
  let n = 0;
  const runSeq = async (seed: (s: any) => void, messages: string[]) => {
    const chatId = `partial-${++n}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    const replies: string[] = [];
    for (const m of messages) {
      sent.length = 0;
      await handler.handle('test', chatId, m);
      replies.push(sent.join('\n'));
    }
    return { replies, s: sessions.get(chatId)!, reply: replies[replies.length - 1] ?? '' };
  };
  return { runSeq, close: () => offlineMap.close() };
}

const file = loadTypoFile('partial-description');
const rows = tableRows(file);
const fullRows = rows.filter(r => r.form === 'full_description');

const ASKS_EB = /кажете ми го Евидентен број|дали го знаете Евидентен број|Ако го знаете Евидентен број/iu;
const ASKS_SQM = /колку (?:квадрати|квадрат|м2|м²)|колку квадрати има/iu;
const ASKS_PRICE = /по која цена беше|која е горната граница|колку чини/iu;

test('partial-description class table: full descriptions search the feed and present candidates, never ask the missing attributes', async () => {
  const h = makeHandler();
  try {
    assert.ok(rows.length >= 100, `expected >=100 generated rows, got ${rows.length}`);
    assert.ok(fullRows.length >= 10, `expected full-description rows, got ${fullRows.length}`);
    for (const r of fullRows) {
      const student = /двособен|two-bedroom|two bedroom/iu.test(r.variant);
      const { reply } = await h.runSeq(() => {}, [r.variant]);
      if (student) {
        assert.match(reply, /Евидентен број 70/u, `two-bedroom candidate must be presented (${r.variant}): ${reply}`);
        assert.doesNotMatch(reply, /Евидентен број 63/u, `wrong type must not be presented (${r.variant}): ${reply}`);
      } else {
        assert.match(reply, /Евидентен број 63|Евидентен број 89/u,
          `studio candidate must be presented from the description (${r.variant}): ${reply}`);
        assert.doesNotMatch(reply, /Евидентен број 70|Евидентен број 91/u,
          `wrong transaction/type must not be presented (${r.variant}): ${reply}`);
      }
      assert.match(reply, /Дали (?:ова е|некој од овие е)/iu, `confirmation question (${r.variant}): ${reply}`);
      if (!/двособен|two-bedroom/iu.test(r.variant)) assert.doesNotMatch(reply, ASKS_EB,
        `must not ask for the disclaimed EB (${r.variant}): ${reply}`);
      assert.doesNotMatch(reply, ASKS_SQM,
        `must not ask for the disclaimed m² (${r.variant}): ${reply}`);
    }
  } finally { h.close(); }
});

test('partial-description class table: disclaimer follow-ups keep the described attributes and never re-ask them', async () => {
  const h = makeHandler();
  try {
    const disclaimerRows = rows.filter(r => r.form === 'disclaimer');
    assert.ok(disclaimerRows.length >= 30, `disclaimer rows=${disclaimerRows.length}`);
    for (const r of disclaimerRows) {
      // Which field this wording disclaims (the rule is field-specific: do not
      // ask for the attribute the client said he does not know).
      const noEb = /број|broj|number|remember|сеќавам|sekjavam|памтам|pamtam/iu.test(r.variant) && !/квадрат|квадрати|квадратура|м2|м²|m2|square/iu.test(r.variant);
      const noSqm = /квадрат|квадрати|квадратура|м2|м²|m2|square/iu.test(r.variant);
      const noPrice = /цена|цената|cena|price/iu.test(r.variant);
      // Two-turn sequence: the description first, then the disclaimer/forget turn.
      const { reply } = await h.runSeq(seed => {
        seed.state = 'property_locate';
        seed.slots.location = 'Центар';
        seed.slots.poiAnchor = 'Црногорска Амбасада';
        seed.slots.poiArea = 'Центар';
        seed.slots.garsonjera = true;
        seed.slots.service = 'rent';
      }, ['ЕФТИНА ГАРСОЊЕРА КАЈ ЦРНОГОРСКА АМБАСАДА ЗА ИЗНАЈМУВАЊЕ', r.variant]);
      assert.match(reply, /Евидентен број 63/u, `candidate stays on the table (${r.variant}): ${reply}`);
      if (noEb) assert.doesNotMatch(reply, ASKS_EB, `no EB ask after disclaimer (${r.variant}): ${reply}`);
      if (noSqm) assert.doesNotMatch(reply, ASKS_SQM, `no m² ask after disclaimer (${r.variant}): ${reply}`);
      if (noPrice) assert.doesNotMatch(reply, ASKS_PRICE, `no price ask after disclaimer (${r.variant}): ${reply}`);
    }
  } finally { h.close(); }
});

test('partial-description class table: extracted attributes cover type/transaction/street/landmark/price/floor/building/disclaimer', async () => {
  const mod = await import('../src/llm/partialDescription').catch(e => {
    assert.fail(`partial-description resolver module missing: ${(e as Error).message}`);
  });
  const { extractPartialDescription } = mod as typeof import('../src/llm/partialDescription');
  let checked = 0;
  for (const r of rows) {
    if (r.form === 'full_description') continue;
    const a = extractPartialDescription(r.variant);
    checked++;
    if (r.form === 'type_studio') assert.equal(a.type, 'studio', `studio type: ${r.variant}`);
    else if (r.form === 'type_one_bedroom') assert.equal(a.type, 'one-bedroom', `one-bedroom: ${r.variant}`);
    else if (r.form === 'type_two_bedroom') assert.equal(a.type, 'two-bedroom', `two-bedroom: ${r.variant}`);
    else if (r.form === 'type_three_bedroom') assert.equal(a.type, 'three-bedroom', `three-bedroom: ${r.variant}`);
    else if (r.form === 'transaction_rent') assert.equal(a.transaction, 'rent', `rent: ${r.variant}`);
    else if (r.form === 'transaction_buy') assert.equal(a.transaction, 'buy', `buy: ${r.variant}`);
    else if (r.form === 'street') assert.ok(a.street, `street: ${r.variant}`);
    else if (r.form === 'landmark') assert.ok(a.landmark, `landmark: ${r.variant}`);
    else if (r.form === 'price_band') assert.ok(a.priceBand, `price band: ${r.variant}`);
    else if (r.form === 'floor') assert.equal(typeof a.floor, 'number', `floor: ${r.variant}`);
    else if (r.form === 'building') assert.ok(a.building, `building: ${r.variant}`);
    else if (r.form === 'disclaimer') assert.ok(
      a.disclaimed?.noEb || a.disclaimed?.noSqm || a.disclaimed?.noPrice || a.disclaimed?.noMemory || a.disclaimed?.sawOnSite,
      `disclaimer: ${r.variant}`,
    );
    else if (r.form === 'stock_question' || r.form === 'show_me_search') {
      assert.equal(a.type, 'two-bedroom', `stock type: ${r.variant}`);
      assert.equal(a.area, 'Центар', `stock area: ${r.variant}`);
      assert.equal(a.helpRequest, true, `stock help request: ${r.variant}`);
    }
  }
  assert.ok(checked >= 80, `checked=${checked}`);
});

test('partial-description class table: stock-question and show-me rows keep the live session criteria and never answer a place confirm', async () => {
  const h = makeHandler();
  try {
    const stockRows = rows.filter(r => r.form === 'stock_question' || r.form === 'show_me_search');
    assert.ok(stockRows.length >= 20, `stock/show rows=${stockRows.length}`);
    // The live client-1@ujlfl session at 09:05: buy, Центар, two-bedroom,
    // budget 120000. The mixed list (rent flats in Ѓорче/Центар, a buy flat
    // above the budget) is the bug the criteria inheritance kills.
    const seedLive = (s: any): void => {
      s.state = 'owner_checking';
      s.slots.service = 'buy';
      s.slots.location = 'Центар';
      s.slots.bedrooms = 2;
      s.slots.budget = '120000';
      s.slots.garsonjera = true;
      s.slots.partialDescription = { type: 'two-bedroom', area: 'Центар', helpRequest: true };
    };
    for (const r of stockRows) {
      const { reply, s } = await h.runSeq(seedLive, [r.variant]);
      assert.match(reply, /Евидентен број 70/u, `two-bedroom buy in Центар within budget (${r.variant}): ${reply}`);
      assert.doesNotMatch(reply, /Евидентен број (?:63|89|90|91)(?!\d)/u,
        `wrong transaction/type/budget rows must not be presented (${r.variant}): ${reply}`);
      assert.doesNotMatch(reply, /Точно\. Тоа се наоѓа во близина/u,
        `a stock question is not a POI confirm (${r.variant}): ${reply}`);
      assert.equal(s.slots.partialDescription?.transaction, 'buy', `transaction inherited (${r.variant})`);
      assert.deepEqual(s.slots.partialDescription?.priceBand, { max: 120000 }, `budget inherited (${r.variant})`);
    }
    for (const variant of ['KOI DVOSOBNI GI IMAS VO CENTAR ?', 'POKAZI MI DVOSOBNI STANOVI VO CENTAR']) {
      const { reply, s } = await h.runSeq(seedLive, [variant]);
      assert.match(reply, /Евидентен број 70/u, `captured stock/show message serves the matching flat (${variant}): ${reply}`);
      assert.doesNotMatch(reply, /Евидентен број (?:63|89|90|91)(?!\d)/u, `no mixed list (${variant}): ${reply}`);
      assert.doesNotMatch(reply, /Точно\. Тоа се наоѓа во близина/u, `not a POI confirm (${variant}): ${reply}`);
      assert.equal(s.slots.partialDescription?.transaction, 'buy', `transaction kept for ${variant}`);
      assert.deepEqual(s.slots.partialDescription?.priceBand, { max: 120000 }, `budget kept for ${variant}`);
    }
  } finally { h.close(); }
});
