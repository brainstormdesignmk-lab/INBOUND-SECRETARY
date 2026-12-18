/**
 * INSPECTOR CLASS TABLE — THE CONTACT-OWNER ASK (Bug 1, the 17:46 class).
 *
 * The availability reply asks «Дали да го контактирам сопственикот…?» for
 * EB 95. The client answers with a contact-owner ask («ПРАШАЈ ЗА НЕГО»,
 * «прашај го», «ask about it», …) in Cyrillic, Latin or English, with every
 * typo variant from data/lexicon-answer-forms-typos.json. The pending
 * contact_owner proposal must resolve to contact_owner([95]), never fall to the
 * generic fallback.
 *
 * Written BEFORE the fix. On the current tree the contact_owner_ask form is
 * not recognised and the test fails.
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
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';

const cfg = loadConfig();
class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Дебар Маало', address: 'УЛ. ТЕСТ 95', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', yearBuilt: 2025 } as Property,
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. ТЕСТ 66', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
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
    const chatId = `ct-owner-ask-${++seq}`;
    const s = freshSession('test', chatId);
    s.state = 'closing';
    s.slots.service = 'buy';
    s.slots.propertyId = 95;
    s.slots.interestedPropertyId = 95;
    s.slots.presentedIds = [95];
    s.slots.servedSet = [95];
    s.slots.ownerContactPending = true;
    s.turnSeq = 3;
    s.pendingActionProposal = {
      action: 'contact_owner',
      question: 'Дали да го контактирам сопственикот за да ги потврдиме моменталната достапност и цената?',
      chatId,
      turnId: 3,
      expiresTurn: 12,
      expiresAt: Date.now() + 30 * 60_000,
      propertyIds: [95],
      recommended: 95,
      source: 'proposal',
    };
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { run };
}

const file = loadTypoFile('answer-forms');
const rows = tableRows(file).filter(r => r.form === 'contact_owner_ask');
const FALLBACK_CLOSING = /Мило ми е што Ве интересира недвижноста/iu;

test('contact-owner ask class table: every row resolves the pending contact_owner([95])', async () => {
  assert.ok(rows.length >= 40, `the class table must carry the full variant/typo grid (got ${rows.length})`);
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
        const { reply, s } = await h.run(row.variant);
        assert.ok(!FALLBACK_CLOSING.test(reply),
          `never the generic fallback: ${label} → ${reply.slice(0, 180)}`);
        assert.equal(s.pendingActionProposal?.answered, 'yes',
          `the pending proposal is answered: ${label}`);
        assert.match(reply, /Евидентен број 95(?!\d)/u,
          `the contact-owner reply names EB 95: ${label} → ${reply.slice(0, 180)}`);
        assert.match(reply, /сопственик/iu,
          `the contact-owner reply names the owner: ${label} → ${reply.slice(0, 180)}`);
        assert.equal(s.slots.ownerContactPending, false,
          `the owner-contact gate is closed after the ask: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('17:46 replay row: «ПРАШАЈ ЗА НЕГО» resolves contact_owner([95]), never fallback', async () => {
  const h = makeHandler();
  const { reply, s } = await h.run('ПРАШАЈ ЗА НЕГО');
  assert.ok(!FALLBACK_CLOSING.test(reply), `never the fallback line: ${reply}`);
  assert.equal(s.pendingActionProposal?.answered, 'yes');
  assert.match(reply, /сопственик[^\n]*Евидентен број 95|Евидентен број 95[^\n]*сопственик/iu,
    `the pending contact_owner resolves for EB 95: ${reply}`);
});

test('17:45→17:46 replay: the availability reply records typed contact_owner([95]) and «ПРАШАЈ ЗА НЕГО» resolves it', async () => {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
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
  const chatId = 'ct-owner-ask-replay';
  const s = freshSession('test', chatId);
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 95;
  s.slots.interestedPropertyId = 95;
  s.slots.presentedIds = [95];
  s.slots.currentBatch = [95];
  s.turnSeq = 1;
  sessions.set(s);
  sent.length = 0;
  await handler.handle('test', chatId, 'ДАЛИ СЕ ПРОДАВА УШТЕ ТОА ?');
  const afterAvailability = sessions.get(chatId)!;
  assert.equal(afterAvailability.pendingActionProposal?.action, 'contact_owner',
    `the availability reply records a typed contact_owner proposal: ${sent.join('\n').slice(0, 200)}`);
  assert.deepEqual(afterAvailability.pendingActionProposal?.propertyIds, [95]);
  sent.length = 0;
  await handler.handle('test', chatId, 'ПРАШАЈ ЗА НЕГО');
  const reply = sent.join('\n');
  assert.ok(!FALLBACK_CLOSING.test(reply), `never the fallback line: ${reply}`);
  assert.equal(sessions.get(chatId)!.pendingActionProposal?.answered, 'yes');
  assert.match(reply, /сопственик/iu, `the contact-owner action is served: ${reply}`);
  assert.match(reply, /Евидентен број 95(?!\d)/u, `for EB 95: ${reply}`);
});
