/**
 * CLASS — FEE-NAG NOT CAUGHT (the 09:17 capture).
 *
 * The client complained «PA TAKA TREB DA PLATAM MILIONI DODEKA DA SI NAJDAM
 * STAN ZA MENE»; the old "platam" agreement arm moved the funnel to contact
 * collection instead of answering the fee complaint with the deterministic
 * fee ladder. Every row is structural form × lexicon variant × script ×
 * language × typo variant from data/lexicon-fee-nag-not-caught-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { RESPONSE_BANK } from '../../src/data/responses';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('fee-nag-not-caught'));
const PERSUADE_BUY: string[] = RESPONSE_BANK['fee.persuade.1.buy'] ?? [];
const CONTACT_RE = /Вашето име|име и презиме|телефонскиот број|телефонски број|да стапам во комуникација/iu;

function seedFeeDisclosed(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.feeDisclosed = true;
  s.slots.feeRejections = undefined;
  s.slots.viewingFeeAgreed = undefined;
}

const inPersuadePool = (reply: string): boolean =>
  PERSUADE_BUY.some(line => reply.includes(line));

test('fee-nag-not-caught class table: every fee complaint is caught and answered with the deterministic fee-nag answer, not contact collection', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-fee-nag-not-caught');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedFeeDisclosed, row.variant);
        assert.ok(inPersuadePool(reply), `${label}: deterministic fee-ladder rung 1: ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, CONTACT_RE, `${label}: never the contact collection: ${reply.slice(0, 240)}`);
        assert.equal(s.slots.feeRejections, 1, `${label}: the complaint burns one fee rung`);
        assert.notEqual(s.state, 'contact_collection', `${label}: contact collection is not the answer`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-nag-not-caught reported replay: «PA TAKA TREB DA PLATAM MILIONI …» → deterministic fee-nag answer, not contact collection', async () => {
  const h = makeClassHandler('ct-fee-nag-not-caught-replay');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const r = await h.run(seedFeeDisclosed, 'PA TAKA TREB DA PLATAM MILIONI DODEKA DA SI NAJDAM STAN ZA MENE');
    assert.ok(inPersuadePool(r.reply), `the deterministic fee-ladder answer: ${r.reply.slice(0, 240)}`);
    assert.doesNotMatch(r.reply, CONTACT_RE, `not the contact ask: ${r.reply.slice(0, 240)}`);
    assert.equal(r.s.slots.feeRejections, 1, 'one fee rung burned');
    assert.ok(logs.some(l => /\[fee-nag-not-caught\]/u.test(l)
      && /fee-nag caught: the fee complaint; the deterministic fee-nag answer; not the contact collection/u.test(l)),
      `the fee-nag-not-caught counter is logged: ${logs.join('\n')}`);
  } finally {
    console.log = origLog;
  }
});
