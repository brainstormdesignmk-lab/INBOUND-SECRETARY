/**
 * INSPECTOR CLASS TABLE — THE LANDMARK / ADDRESS PROTOCOL
 * (Bugs 3 and 5, the 17:57–18:03 class).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-landmark-protocol-typos.json:
 *
 *   where_is_ask               → first where-is serves the nearby landmark
 *                                rotation inside the claim ring, never a far
 *                                place (VIP Пошта 2.6 km away) and never the
 *                                address line;
 *   address_ask                → explicit address request gets the privacy /
 *                                visit-day protocol and never leaks the street;
 *   area_confirm_location_ask  → «ВО МАЏАР МААЛО ЛИ Е / ЌЕ МОЖЕ ЛИ ЛОКАЦИЈА?»
 *                                confirms the area AND serves the nearby
 *                                rotation, never «директно до» + address line;
 *   far_landmark_distance      → a 2.6 km destination is measured and said not
 *                                to be near the property.
 *
 * Written BEFORE the fix. On the current tree the area-confirm and distance
 * rows fail (and the where-is far-roster row fails).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../src/fsm/session';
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
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';

const cfg = loadConfig();
class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const BASE = { lat: 42.0000, lon: 21.4300 };
const north = (d: number) => ({ lat: BASE.lat + d / 111132, lon: BASE.lon });

const MAP_POIS = [
  { name: 'Астера Апартмански Хотел', type: 'hotel', ...north(50), source: 'osm' },
  { name: 'Кресендо училиште', type: 'school', ...north(120), source: 'osm' },
  { name: 'Градинка Бисер', type: 'kindergarten', ...north(180), source: 'osm' },
  { name: 'Вип Пошта', type: 'post_office', ...north(2600), source: 'osm' },
  { name: 'Маџар Маало', type: 'suburb', ...north(40), source: 'osm' },
];

function buildMap(): { map: OfflineMapStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-landmark-protocol-'));
  const dbPath = path.join(dir, 'map.db');
  const origLog = console.log;
  console.log = () => { /* quiet writeMap */ };
  try { writeMap(dbPath, MAP_POIS, []); } finally { console.log = origLog; }
  return { map: new OfflineMapStore(dbPath), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const TRUSTED_ROWS: Property[] = [
  {
    eb: 91, id: 91, location: 'Центар', address: 'Ѓуро Гјонович 10, Маџар Маало',
    details: 'Стан во Маџар Маало во нова зграда. Две спални соби.',
    landmark: 'Вип Пошта', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy',
    ...BASE, geo_source: 'osm_building',
  } as Property,
];
const UNTRUSTED_ROWS: Property[] = TRUSTED_ROWS.map(p => ({ ...p, geo_source: 'osm_low_confidence' }));

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

function makeHandler(map: OfflineMapStore, rows: Property[] = TRUSTED_ROWS) {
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  let seq = 0;
  const seed = (chatId: string): ChatSession => {
    const s = freshSession('test', chatId);
    s.state = 'property_locate';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
    s.slots.propertyId = 91;
    s.slots.interestedPropertyId = 91;
    s.slots.presentedIds = [91];
    s.slots.currentBatch = [91];
    s.slots.askedEb = 91;
    sessions.set(s);
    return s;
  };
  const run = async (message: string, mutate?: (s: ChatSession) => void): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-landmark-${++seq}`;
    const s = seed(chatId);
    if (mutate) { mutate(s); sessions.set(s); }
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { handler, sessions, sent, seed, run };
}

const NEAR = /Астера|Кресендо|Градинка Бисер/u;
const ADDRESS_LINE = /Точната адреса/u;
const DIRECT_TO_AREA = /директно до Маџ/iu;

test('landmark-protocol class table: every row honours the location/address contract', async () => {
  const { map, cleanup } = buildMap();
  try {
    const file = loadTypoFile('landmark-protocol');
    const allRows = tableRows(file);
    assert.ok(allRows.length >= 120, `the class table must carry the full variant/typo grid (got ${allRows.length})`);
    // Optional verification partition (LP_FORM=form1,form2) so the four forms
    // can be swept in parallel CI workers; unset means the whole table.
    const formFilter = process.env.LP_FORM?.split(',').filter(Boolean);
    let rows = formFilter?.length ? allRows.filter(r => formFilter.includes(r.form)) : allRows;
    if (formFilter?.length) assert.ok(rows.length > 0, `LP_FORM matched rows (${formFilter.join(',')})`);
    const rowLimit = Number(process.env.LP_LIMIT ?? '0');
    if (rowLimit > 0) rows = rows.slice(0, rowLimit);
    const h = makeHandler(map);
    const failures: string[] = [];
    const origLog = console.log;
    console.log = () => { /* quiet the per-turn stream for the table loop */ };
    let rowNo = 0;
    const benchStart = Date.now();
    try {
      for (const row of rows) {
        rowNo++;
        if (process.env.LP_PROGRESS && (rowNo % 25 === 0 || rowNo === 1)) {
          process.stdout.write(`[lp-progress] ${rowNo}/${rows.length} ${row.bucket}/${row.form}\n`);
        }
        const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
        try {
          assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
          assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
          // THE 11:57 PENDING-PAIR CONTEXT IS PART OF THE ADDRESS CONTRACT:
          // after a served pair (viewing + remainder questions live) and one
          // landmark answer, EVERY address_ask variant must reach the privacy
          // protocol, not the pending clarification. The old table seeded a
          // clean property_locate session, so this intercept was invisible.
          const pendingAddress = row.form === 'address_ask';
          const { reply } = await h.run(row.variant, pendingAddress ? (s) => {
            s.state = 'presentation';
            s.slots.service = 'buy';
            s.slots.location = 'Центар';
            s.slots.propertyId = 91;
            s.slots.interestedPropertyId = 91;
            s.slots.presentedIds = [91];
            s.slots.currentBatch = [91];
            s.slots.servedSet = [91];
            s.slots.exactLocationTurns = 1;
            s.pendingQuestions = [
              { id: 'q-viewing', kind: 'viewing', action: 'present_set', propertyIds: [91], question: 'Дали да Ви закажам посета?', turnId: 2, expiresTurn: 20, expiresAt: Date.now() + 3600000 },
              { id: 'q-remainder', kind: 'show_remainder', action: 'show_promised_set', propertyIds: [91], promisedSet: [91], question: 'Да Ви ги покажам?', turnId: 2, expiresTurn: 20, expiresAt: Date.now() + 3600000 },
            ] as any;
          } : undefined);
          if (row.form === 'where_is_ask') {
            assert.doesNotMatch(reply, /Вип/iu, `the far VIP Пошта is never called nearby: ${label} → ${reply.slice(0, 240)}`);
            assert.match(reply, /во близина на|населбата/iu,
              `a location answer is served: ${label} → ${reply.slice(0, 240)}`);
          } else if (row.form === 'address_ask') {
            assert.ok(!/Ѓуро|Гјуро/u.test(reply), `the exact street never leaks: ${label} → ${reply.slice(0, 240)}`);
            assert.doesNotMatch(reply, /Да разбирам/iu,
              `the pending-pair clarification never intercepts an address demand: ${label} → ${reply.slice(0, 240)}`);
            assert.match(reply, /два часа пред|2 часа пред|денот на посетата|денот на гледањето|правил|политик|предвидува|непосредно пред/iu,
              `the two-hours-before-visit privacy protocol is served: ${label} → ${reply.slice(0, 240)}`);
            assert.match(reply, /адреса|улица|посета|сопственик|населбата/iu,
              `the address/privacy protocol is served: ${label} → ${reply.slice(0, 240)}`);
          } else if (row.form === 'area_confirm_location_ask') {
            assert.doesNotMatch(reply, DIRECT_TO_AREA, `an area is not a POI «директно до»: ${label} → ${reply.slice(0, 240)}`);
            assert.doesNotMatch(reply, ADDRESS_LINE, `the address line is premature: ${label} → ${reply.slice(0, 240)}`);
            assert.match(reply, /Да|Точно/iu, `the area confirmation is answered: ${label} → ${reply.slice(0, 240)}`);
            assert.ok(NEAR.test(reply) || /населбата/iu.test(reply),
              `the nearby rotation / area line is served: ${label} → ${reply.slice(0, 240)}`);
          } else if (row.form === 'far_landmark_distance') {
            assert.match(reply, /2,6/u, `the measured 2.6 km is stated: ${label} → ${reply.slice(0, 260)}`);
            assert.match(reply, /не е во близина|not nearby/iu,
              `a far destination is explicitly not nearby: ${label} → ${reply.slice(0, 260)}`);
            assert.doesNotMatch(reply, /непосредна близина/iu,
              `no «непосредна близина» claim on a far place: ${label} → ${reply.slice(0, 260)}`);
          }
        } catch (e) {
          const msg = `${label}: ${(e as Error).message.split('\n')[0]}`;
          failures.push(msg);
          if (process.env.LP_PROGRESS && failures.length <= 8) process.stdout.write(`[lp-fail] ${msg}\n`);
        }
        if (process.env.LP_PROGRESS && (rowNo % 25 === 0)) {
          process.stdout.write(`[lp-progress] done ${rowNo} failures=${failures.length} elapsed=${Date.now() - (benchStart ?? Date.now())}ms\n`);
        }
      }
    } finally {
      console.log = origLog;
    }
    assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
  } finally {
    cleanup();
  }
});

test('17:59 where-is with an untrusted centre never names the far VIP Пошта as nearby', async () => {
  const { map, cleanup } = buildMap();
  try {
    const h = makeHandler(map, UNTRUSTED_ROWS);
    const { reply } = await h.run('МОРА ДА ЗНАМ КАЈ СЕ НАОЃА ЗА ДА ЗНАМ ДАЛИ Е ЗА МЕНЕ');
    assert.ok(!/Вип/iu.test(reply), `the 2.6 km VIP Пошта is not a nearby claim: ${reply}`);
    assert.doesNotMatch(reply, ADDRESS_LINE, `the first where-is is not the address protocol: ${reply}`);
    assert.match(reply, /во близина на|населбата/iu, `an honest location answer is served: ${reply}`);
  } finally {
    cleanup();
  }
});

test('17:57→18:03 replay: area confirm + location → nearby rotation; address → privacy; where-is → near; VIP → far/not near', async () => {
  const { map, cleanup } = buildMap();
  try {
    const h = makeHandler(map);
    const chatId = 'ct-landmark-replay';
    h.seed(chatId);
    const say = async (m: string): Promise<{ reply: string; s: ChatSession }> => {
      h.sent.length = 0;
      await h.handler.handle('test', chatId, m);
      return { reply: h.sent.join('\n'), s: h.sessions.get(chatId)! };
    };

    const r1 = await say('ВО МАЏАР МААЛО ЛИ Е\nЌЕ МОЖЕ ЛИ ЛОКАЦИЈА ?');
    assert.doesNotMatch(r1.reply, DIRECT_TO_AREA, `area is not a POI: ${r1.reply}`);
    assert.doesNotMatch(r1.reply, ADDRESS_LINE, `no premature address line: ${r1.reply}`);
    assert.match(r1.reply, /Да|Точно/iu, `area confirmed: ${r1.reply}`);
    assert.match(r1.reply, NEAR, `nearby rotation served: ${r1.reply}`);

    const r2 = await say('КОЈА МУ Е АДРЕСАТА ?');
    assert.ok(!/Ѓуро|Гјуро/u.test(r2.reply), `street never leaks: ${r2.reply}`);
    assert.match(r2.reply, /адреса|улица|посета|сопственик/iu, `address/privacy answer served: ${r2.reply}`);

    const r3 = await say('МОРА ДА ЗНАМ КАЈ СЕ НАОЃА ЗА ДА ЗНАМ ДАЛИ Е ЗА МЕНЕ');
    assert.ok(!/Вип/iu.test(r3.reply), `far VIP Пошта never nearby: ${r3.reply}`);
    assert.match(r3.reply, NEAR, `the where-is rotation serves a near landmark: ${r3.reply}`);

    const r4 = await say('НА КОЛКАВО РАСТОЈАНИЕ Е ОД ВИП ПОШТА ?');
    assert.match(r4.reply, /2,6/u, `2.6 km measured: ${r4.reply}`);
    assert.match(r4.reply, /не е во близина|not nearby/iu, `explicitly not near: ${r4.reply}`);
    assert.doesNotMatch(r4.reply, /непосредна близина/iu, `no near claim on far place: ${r4.reply}`);
  } finally {
    cleanup();
  }
});

test('11:57 replay: ТОЧНАТА АДРЕСА АКО МОЖЕ after a served pair triggers the two-hours-before-visit protocol, not the pending clarification', async () => {
  const { map, cleanup } = buildMap();
  try {
    const h = makeHandler(map);
    const chatId = 'ct-landmark-1157-replay';
    const s = freshSession('test', chatId);
    s.state = 'presentation';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
    s.slots.flat = true;
    s.slots.propertyId = 91;
    s.slots.interestedPropertyId = 91;
    s.slots.presentedIds = [91];
    s.slots.currentBatch = [91];
    s.slots.servedSet = [91];
    // The live pending pair left by the presentation closer: a viewing offer
    // and a remainder offer. Their «може» must not read «ако може» as an answer.
    s.pendingQuestions = [
      { id: 'q-viewing', kind: 'viewing', action: 'present_set', propertyIds: [91], question: 'Дали да Ви закажам посета?', turnId: 2, expiresTurn: 20, expiresAt: Date.now() + 3600000 },
      { id: 'q-remainder', kind: 'show_remainder', action: 'show_promised_set', propertyIds: [91], promisedSet: [91], question: 'Да Ви ги покажам?', turnId: 2, expiresTurn: 20, expiresAt: Date.now() + 3600000 },
    ] as any;
    h.sessions.set(s);
    const say = async (m: string): Promise<{ reply: string; s: ChatSession }> => {
      h.sent.length = 0;
      await h.handler.handle('test', chatId, m);
      return { reply: h.sent.join('\n'), s: h.sessions.get(chatId)! };
    };

    const r1 = await say('НА КОЈА УЛИЦА Е 91 ?');
    assert.doesNotMatch(r1.reply, /Да разбирам/iu, `turn 1 must not be clarified as a pending answer: ${r1.reply}`);
    assert.ok(!/Ѓуро|Гјуро/u.test(r1.reply), `turn 1 never leaks the street: ${r1.reply}`);
    assert.equal(r1.s.slots.exactLocationTurns, 1, 'the first address ask counts one turn');
    assert.ok((r1.s.pendingQuestions?.length ?? 0) >= 2, 'the pending records stay intact through the address lane');

    const r2 = await say('ТОЧНАТА АДРЕСА АКО МОЖЕ');
    assert.doesNotMatch(r2.reply, /Да разбирам/iu, `turn 2 is not the pending clarification: ${r2.reply}`);
    assert.match(r2.reply, /два часа пред|2 часа пред|денот на посетата|денот на гледањето|правил|политик|предвидува|непосредно пред/iu,
      `turn 2 serves the two-hours-before-visit privacy protocol: ${r2.reply}`);
    assert.ok(!/Ѓуро|Гјуро/u.test(r2.reply), `turn 2 never leaks the street: ${r2.reply}`);
    assert.equal(r2.s.slots.exactLocationTurns, 2, 'the second address ask counts the second rung');
  } finally {
    cleanup();
  }
});
