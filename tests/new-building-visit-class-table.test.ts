/**
 * INSPECTOR CLASS TABLE — THE NEW-BUILDING CRITERION + VISIT CONDITIONS
 * (Bug 2, the 17:48 class).
 *
 * The client asks for a flat in Маџар Маало, in a new(er) building, and in the
 * same breath asks for the visit conditions. Every row is one structural form
 * × lexicon variant × script × language × typo variant from
 * data/lexicon-new-building-visit-typos.json:
 *
 *   new_building_criterion  → only the new-building flat IN Маџар Маало (EB 91),
 *                             never the old one (EB 92), another area (EB 43)
 *                             or another neighbourhood (EB 50);
 *   visit_conditions_ask    → the reply also states the visit conditions
 *                             (500 денари / 10 евра for buy), feeRejections 0;
 *   area_stock_with_...     → the reported replay shape does both at once.
 *
 * Written BEFORE the fix. On the current tree the stock-absence lane serves
 * unrelated rows and ignores both criteria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
import { LlmClient } from '../src/llm/types';
import { loadTypoFile, tableRows, detectScriptOf, ebsIn } from './class-table-harness';

const cfg = loadConfig();
class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = [
  { eb: 91, id: 91, location: 'Центар', address: 'Ѓуро Гјонович 10, Маџар Маало', details: 'Стан во Маџар Маало во нова зграда. Две спални соби.', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', yearBuilt: 2024 } as Property,
  { eb: 92, id: 92, location: 'Центар', address: 'Ѓуро Гјонович 18, Маџар Маало', details: 'Стан во Маџар Маало, стара зграда.', price: 128000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', yearBuilt: 1975 } as Property,
  { eb: 43, id: 43, location: 'Маџари', address: 'Кипер Маркет', details: 'Стан во Маџари во нова зграда.', price: 68300, bedrooms: 2, sqm: 48, size: '48 м²', service: 'buy', yearBuilt: 2023 } as Property,
  { eb: 50, id: 50, location: 'Дебар Маало', address: 'Дебар Маало 5', details: 'Стан во Дебар Маало, нова зграда.', price: 160000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy', yearBuilt: 2024 } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[] = ROWS) {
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
    landmarks: new LandmarkService(db, { osm: false }),
  });
  let seq = 0;
  const run = async (message: string): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-newbuild-${++seq}`;
    const s = freshSession('test', chatId);
    s.state = 'closing';
    s.slots.service = 'buy';
    s.slots.propertyId = 95;
    s.slots.interestedPropertyId = 95;
    s.slots.presentedIds = [95];
    s.turnSeq = 3;
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { run };
}

const file = loadTypoFile('new-building-visit');
const rows = tableRows(file);
const ONLY_91 = (reply: string, label: string) => {
  const ebs = ebsIn(reply);
  assert.ok(ebs.includes(91), `EB 91 (new build, Маџар Маало) must be served: ${label} → ${reply.slice(0, 240)}`);
  assert.ok(ebs.every(n => n === 91),
    `never the old/other-area/other-neighbourhood rows: ${label} → ebs=${JSON.stringify(ebs)} reply=${reply.slice(0, 240)}`);
};
const CONDITIONS = /(?:500\s*денари|10\s*евра|условите|услови|condition|terms)/iu;

test('new-building/visit class table: every row honours the criterion and the conditions ask', async () => {
  assert.ok(rows.length >= 100, `the class table must carry the full variant/typo grid (got ${rows.length})`);
  const h = makeHandler();
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        let message: string;
        if (row.form === 'new_building_criterion') {
          message = `КАЖИ МИ ЕДЕНА СТАН ИМАВТЕ ВО МАЏАР МААЛО. ${row.variant}.`;
        } else if (row.form === 'visit_conditions_ask') {
          message = `КАЖИ МИ ЕДЕНА СТАН ИМАВТЕ ВО МАЏАР МААЛО. ВО НОВА ЗГРАДА БЕШЕ. ${row.variant}?`;
        } else {
          message = row.variant;
        }
        const { reply, s } = await h.run(message);
        ONLY_91(reply, label);
        if (row.form !== 'new_building_criterion') {
          assert.match(reply, CONDITIONS, `the visit conditions are stated: ${label} → ${reply.slice(0, 260)}`);
        }
        assert.equal(s.slots.feeRejections ?? 0, 0, `a conditions answer burns no fee rung: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('17:48 replay: Маџар Маало + new building + visit conditions serves EB 91 and the conditions', async () => {
  const h = makeHandler();
  const { reply, s } = await h.run(
    'КАЖИ МИ ЕДЕНА СТАН ИМАВТЕ ВО МАЏАР МААЛО. ВО ПОНОВА ЗГРАДА БЕШЕ И КАЖИ МИ КОИ ВИ СЕ УСЛОВИТЕ ЗА ПОСЕТА?');
  ONLY_91(reply, '17:48');
  assert.match(reply, /500\s*денари|10\s*евра/u, `the visit fee is disclosed as the condition: ${reply}`);
  assert.equal(s.slots.feeRejections ?? 0, 0);
});

test('new-building absence: no new-build flat in Маџар Маало says so, never serves the old flat as new', async () => {
  const h = makeHandler(ROWS.filter(p => p.eb !== 91));
  const { reply } = await h.run(
    'КАЖИ МИ ЕДЕНА СТАН ИМАВТЕ ВО МАЏАР МААЛО. ВО ПОНОВА ЗГРАДА БЕШЕ И КАЖИ МИ КОИ ВИ СЕ УСЛОВИТЕ ЗА ПОСЕТА?');
  assert.match(reply, /(?:немам|нема|не\s+имам)/iu, `the absence is stated: ${reply}`);
  assert.ok(!/Евидентен број 92(?!\d)/u.test(reply), `the old flat is never served as the new-build answer: ${reply}`);
  assert.match(reply, /500\s*денари|10\s*евра/u, `the visit conditions are still answered: ${reply}`);
});
