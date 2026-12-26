/**
 * INSPECTOR CLASS TABLE — THE PENDING-PROPOSAL CLASS, contact_owner ACTION
 * (Pattern 10, the 09:13 bug).
 *
 * The reply asked a yes/no question: «Дали е тоа во ред со Вас?» about
 * contacting the owner for Евидентен број 95. The client answers in one of the
 * answer forms from data/lexicon-answer-forms.json (every variant × typo from
 * data/lexicon-answer-forms-typos.json). The expected resolution for the
 * contact_owner proposal seeded on [95]:
 *   affirmative → contact_owner({95}) dispatched
 *   negative    → proposal answered 'no', nothing dispatched
 *   correction  → contact_owner({the corrected EB})
 *   addition    → contact_owner(the deictic 95 plus the named EB(s))
 *   unrelated   → the proposal stays pending, nothing dispatched
 *
 * Written BEFORE any fix. On the current tree it must fail.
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
import { loadTypoFile, tableRows, detectScriptOf, numbersIn, ebsIn } from './class-table-harness';

const cfg = loadConfig();
class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'УЛ. ТЕСТ 95', price: 150000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy' } as Property,
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. ТЕСТ 66', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. ТЕСТ 74', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' } as Property,
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. ТЕСТ 78', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy' } as Property,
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
  const run = async (
    seed: (s: ChatSession) => void,
    message: string,
  ): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-owner-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  const say = async (chatId: string, message: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return sent.join('\n');
  };
  return { run, say, sessions };
}

/** The state after the 09:13 offer: the pending proposal asks to contact the
 *  owner for EB 95, and the client has not answered yet. */
function seedContactProposal(s: ChatSession): void {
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
    question: 'Треба да го контактирам сопственикот, да ја проверам моменталната достапност и цена. Ако е сè во ред, тогаш би го договориле терминот за посета. Дали е тоа во ред со Вас?',
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [95],
    recommended: 95,
    source: 'proposal',
  };
}

// The contact_owner action now runs the standard fee-first visit protocol:
// a contact request discloses the visit fee FIRST (never an owner contact
// before the fee, the old pre-fee owner-contact protocol is gone).
const FEE_RE = /(?:500\s*денари|10\s*евра)/iu;
const CONTACT_RE = /(?:сопственик|контактир|contact\p{L}*|will contact|check with the owner)/iu;
const bothRe = /both|двата|двете|dvata|dvete|обидвата|обидвата/iu;

function expectedAddition(variant: string): number[] {
  if (bothRe.test(variant) || /(?<![\p{L}\p{N}])2(?![\p{L}\p{N}])/u.test(variant)) return [95];
  const nums = numbersIn(variant);
  const lower = variant.toLowerCase();
  const deictic = /(?:него|nego|тој|toj|тоа|toa|оној|onoj)/u.test(lower)
    || /(?<![\p{L}\p{N}])(?:him|it|the\s+one|that\s+one|that\s+flat|the\s+flat)(?![\p{L}\p{N}])/u.test(lower)
    // A fused English addition («itand78») still carries the deictic pronoun
    // «it» — the spaced form «it and 78» already counted as deictic; the
    // compact check was missing it (product keeps 95 beside the added EB).
    || /(?:него|nego|him|theone|thatone)|(?:^|[^a-z])it(?:and|plus)\d/u.test(lower.replace(/\s+/gu, ''));
  return [...new Set(deictic ? [95, ...nums] : nums)].sort((a, b) => a - b);
}

/** The contact_owner proposal is resolved when the old proposal is answered,
 *  cleared, or SUPERSEDED by the fee-first fee_agreement proposal. */
function contactResolved(s: ChatSession): boolean {
  const prop = s.pendingActionProposal;
  return !prop || prop.answered === 'yes' || prop.action === 'fee_agreement';
}

const file = loadTypoFile('answer-forms');
const rows = tableRows(file).filter(r =>
  r.form === 'affirmative' || r.form === 'negative' || r.form === 'correction'
  || r.form === 'addition' || r.form === 'unrelated');

test('contact-owner pending-proposal class table: every answer form resolves the contact_owner proposal', async () => {
  const h = makeHandler();
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { reply, s } = await h.run(seedContactProposal, row.variant);
      const prop = s.pendingActionProposal;
      if (row.form === 'affirmative') {
        assert.ok(contactResolved(s), `affirmative resolves the proposal: ${label} → ${JSON.stringify(prop)}`);
        assert.match(reply, FEE_RE, `affirmative gets the visit-fee ask first: ${label} → ${reply.slice(0, 180)}`);
        assert.match(reply, /Евидентен број 95(?!\d)/u, `affirmative names EB 95: ${label} → ${reply.slice(0, 180)}`);
        assert.equal(s.slots.feeDisclosed, true, `the fee disclosure is recorded: ${label}`);
        assert.equal(s.slots.ownerContactPending, false, `the owner contact waits for the fee agreement: ${label}`);
        assert.ok((s.slots.visitEbs ?? []).includes(95), `the visit request is armed for EB 95: ${label}`);
        assert.doesNotMatch(reply, /е контактиран и чекам/u, `never the old pre-fee owner contact: ${label}`);
      } else if (row.form === 'negative') {
        assert.ok(prop, `the proposal is on file: ${label}`);
        assert.equal(prop.answered, 'no', `negative answers the proposal: ${label}`);
        assert.ok(!FEE_RE.test(reply), `negative must not fall into the fee ladder: ${label}`);
        assert.equal(s.slots.ownerContactPending, false, `negative dispatches no contact: ${label}`);
      } else if (row.form === 'correction') {
        const nums = numbersIn(row.variant);
        const want = nums[nums.length - 1];
        assert.ok(want !== undefined, `correction names an EB: ${label}`);
        assert.ok(contactResolved(s), `correction resolves the proposal: ${label} → ${JSON.stringify(prop)}`);
        assert.match(reply, FEE_RE, `correction gets the visit-fee ask first: ${label} → ${reply.slice(0, 180)}`);
        assert.ok(reply.includes(String(want)) || ebsIn(reply).includes(want),
          `correction names the corrected EB ${want}: ${label} → ${reply.slice(0, 180)}`);
        assert.deepEqual(s.slots.visitEbs, [want], `correction arms the visit for EB ${want}: ${label}`);
        assert.doesNotMatch(reply, /е контактиран и чекам/u, `never the old pre-fee owner contact: ${label}`);
      } else if (row.form === 'addition') {
        const allowed = new Set(expectedAddition(row.variant));
        assert.ok(contactResolved(s), `addition resolves the proposal: ${label} → ${JSON.stringify(prop)}`);
        assert.match(reply, FEE_RE, `addition gets the visit-fee ask first: ${label} → ${reply.slice(0, 180)}`);
        assert.ok(ebsIn(reply).every(n => allowed.has(n)),
          `addition names only the resolved set ${[...allowed].join(',')}: ${label} → ${JSON.stringify(ebsIn(reply))}`);
        assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [...allowed],
          `addition arms the visit for the resolved set ${[...allowed].join(',')}: ${label}`);
        assert.doesNotMatch(reply, /е контактиран и чекам/u, `never the old pre-fee owner contact: ${label}`);
      } else {
        assert.ok(prop, `unrelated leaves the proposal pending: ${label}`);
        assert.ok(prop.answered !== 'no' && prop.answered !== 'yes', `unrelated answers nothing: ${label}`);
        assert.ok(!FEE_RE.test(reply), `unrelated must not trigger the fee ladder: ${label}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('09:13 replay: the contact_owner question is recorded, and «ДА МОЖЕ, ПРОВЕРИ…» gets the fee-first visit ask', async () => {
  const h = makeHandler();
  const chatId = 'ct-owner-replay-0913';
  h.sessions.set(freshSession('test', chatId));
  const r1 = await h.say(chatId, 'МЕ ИНТЕРЕСИРА СТАНОТ СО ЕВИДЕНТЕН БРОЈ 95');
  assert.match(r1, /95/u, `turn 1 names EB 95: ${r1.slice(0, 160)}`);
  const r2 = await h.say(chatId, 'ДАЛИ Е ДОСТАПЕН УШТЕ И КОГА МОЖЕ ДА СЕ ВИДИ?');
  assert.ok(CONTACT_RE.test(r2), `turn 2 asks the owner-contact consent question: ${r2.slice(0, 200)}`);
  const s2 = h.sessions.get(chatId)!;
  assert.equal(s2.pendingActionProposal?.action, 'contact_owner',
    `turn 2 records the contact_owner proposal: ${JSON.stringify(s2.pendingActionProposal)}`);
  assert.deepEqual(s2.pendingActionProposal?.propertyIds, [95],
    `the proposal carries the resolved set [95]: ${JSON.stringify(s2.pendingActionProposal?.propertyIds)}`);
  const r3 = await h.say(chatId, 'ДА МОЖЕ, ПРОВЕРИ И КАЖИ МИ ШТО Е СО НЕГО');
  assert.match(r3, FEE_RE, `turn 3 discloses the visit fee first: ${r3.slice(0, 220)}`);
  assert.doesNotMatch(r3, /е контактиран и чекам/u, `no owner contact before the fee: ${r3.slice(0, 220)}`);
  const s3 = h.sessions.get(chatId)!;
  assert.ok(contactResolved(s3),
    `the proposal is resolved: ${JSON.stringify(s3.pendingActionProposal)}`);
  assert.equal(s3.slots.feeDisclosed, true, 'the fee disclosure is recorded');
  assert.equal(s3.slots.ownerContactPending, false, 'the owner contact waits for the fee agreement');
  assert.ok((s3.slots.visitEbs ?? []).includes(95), 'the visit is armed for EB 95');
});
