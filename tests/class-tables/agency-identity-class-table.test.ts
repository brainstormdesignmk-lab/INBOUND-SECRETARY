/**
 * CLASS — AGENCY IDENTITY («KOJA AGENCIJA BEVTE VIE ?», 2026-12-31 capture).
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-agency-identity-typos.json. The owner asks which
 * agency this is; Lina names the agency and repeats the pending ask. The owner
 * check stays open and the client hears nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { detectAgencyIdentityAsk, detectOwnerQaQuestion, detectOwnerVerdict, isOwnerQuestion, AGENCY_IDENTITY_ANSWER } from '../../src/llm/deterministic';

const rows = tableRows(loadTypoFile('agency-identity'));
const TERM = 'Четврток, 07.01.2027 во 17:00';
const BUY_78: Property = {
  eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640,
  cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy',
  createdAt: '2025-10-24T23:20:45.082631+00:00',
} as Property;

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = TERM;
  s.slots.ownerAskTime = TERM;
  s.slots.feeRejections = 2;
  s.slots.provisionRejections = 1;
}

test('agency-identity class table: every generated row names the agency and repeats the pending ask', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-agency-identity', [BUY_78]);
  const failures: string[] = [];
  let seq = 0;
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        assert.equal(detectAgencyIdentityAsk(row.variant), true, `${label}: agency identity detected`);
        assert.equal(isOwnerQuestion(row.variant), true, `${label}: owner question`);
        assert.equal(detectOwnerQaQuestion(row.variant), undefined, `${label}: not an owner-QA family`);
        assert.equal(detectOwnerVerdict(row.variant, TERM), undefined, `${label}: never a verdict`);
        const chatId = `ct-agency-identity-${++seq}`;
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const reply = res.replyText ?? '';
        assert.equal(res.effect, 'answered', `${label}: owner message must be answered: ${JSON.stringify(res)}`);
        assert.ok(reply.includes(AGENCY_IDENTITY_ANSWER), `${label}: names the agency: ${reply.slice(0, 320)}`);
        assert.match(reply, /Прашав дали/u, `${label}: pending ask repeated: ${reply.slice(0, 320)}`);
        assert.ok(reply.trim().endsWith('?'), `${label}: ends on the ask question: ${reply.slice(-120)}`);
        assert.equal(h.sent.join('\n').trim(), '', `${label}: the client hears nothing`);
        const live = h.sessions.get(chatId)!;
        assert.equal(live.state, 'owner_checking', `${label}: owner check state unchanged`);
        assert.equal(live.slots.feeRejections, 2, `${label}: fee counter unchanged`);
        assert.equal(live.slots.provisionRejections, 1, `${label}: provision counter unchanged`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('agency-identity reported replay: «KOJA AGENCIJA BEVTE VIE ?» answers the agency, not the visit fallback', async () => {
  const exact = 'KOJA AGENCIJA BEVTE VIE ?';
  assert.equal(detectAgencyIdentityAsk(exact), true);
  assert.equal(isOwnerQuestion(exact), true);
  const h = makeClassHandler('ct-agency-identity-replay', [BUY_78]);
  const chatId = 'ct-agency-identity-replay';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s);
  h.sessions.set(s);
  h.sent.length = 0;
  const res = await h.handler.ownerMessage(chatId, exact, { eb: 78 });
  const reply = res.replyText ?? '';
  assert.equal(res.effect, 'answered', `answered: ${JSON.stringify(res)}`);
  assert.ok(reply.includes(AGENCY_IDENTITY_ANSWER), `agency identity: ${reply}`);
  assert.match(reply, /Прашав дали/u, `pending ask repeated: ${reply}`);
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing');
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking');
});
