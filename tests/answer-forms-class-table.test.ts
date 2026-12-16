/**
 * THE ANSWER-FORMS CLASS TABLE (Pattern 10 + Pattern 11).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-answer-forms-typos.json, answered against the
 * 19:19 pending proposal: book_visit([66, 78]), recommended 66.
 *
 * Expected resolution per form:
 *   affirmative → visitEbs [66, 78], visitWanted true
 *   negative    → proposal answered 'no', no visit set
 *   correction  → visitEbs [the corrected EB]
 *   addition    → the deictic (recommended 66) plus the named EB(s), or the pair
 *   unrelated   → the proposal stays pending, nothing armed
 *   promised_answer → the promised set ([78, 84]) is served
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadTypoFile, tableRows, makeClassHandler, seedProposal, seedPromised,
  detectScriptOf, numbersIn, ebsIn,
} from './class-table-harness';

const file = loadTypoFile('answer-forms');
const rows = tableRows(file);
const sorted = (xs: number[] | undefined): number[] => [...(xs ?? [])].sort((a, b) => a - b);
const bothRe = /both|двата|двете|dvata|dvete|obidvata|обидвата/iu;

function expectedAddition(variant: string): number[] {
  if (bothRe.test(variant) || /(?<![\p{L}\p{N}])2(?![\p{L}\p{N}])/u.test(variant)) return [66, 78];
  const nums = numbersIn(variant);
  const lower = variant.toLowerCase();
  const compact = lower.replace(/\s+/gu, '');
  const deictic = /(?:него|nego|тој|toj|тоа|toa|оној|onoj)/u.test(lower)
    || /(?<![\p{L}\p{N}])(?:him|it|the\s+one|that\s+one|that\s+flat|the\s+flat)(?![\p{L}\p{N}])/u.test(lower)
    || /(?:него|nego|him|theone|thatone)/u.test(compact)
    || /(?:^|[^a-z])it(?:and|plus)\d/u.test(compact);
  const set = deictic ? [66, ...nums] : nums;
  return [...new Set(set)].sort((a, b) => a - b);
}

test('answer-forms class table: every row resolves against the pending proposal', async () => {
  const h = makeClassHandler('ct-ans');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { s } = await h.run(seedProposal, row.variant);
      const prop = s.pendingActionProposal;
      if (row.form === 'affirmative') {
        assert.deepEqual(sorted(s.slots.visitEbs), [66, 78],
          `affirmative arms the proposal pair: ${label} → visitEbs=${JSON.stringify(s.slots.visitEbs)}`);
        assert.equal(s.slots.visitWanted, true, `affirmative banks the visit: ${label}`);
      } else if (row.form === 'negative') {
        assert.ok(prop, `the proposal is on file: ${label}`);
        assert.equal(prop.answered, 'no', `negative answers the proposal: ${label}`);
        assert.equal(s.slots.visitEbs, undefined, `negative schedules nothing: ${label}`);
      } else if (row.form === 'correction') {
        const nums = numbersIn(row.variant);
        const want = nums[nums.length - 1];
        assert.ok(want !== undefined, `correction names an EB: ${label}`);
        assert.deepEqual(sorted(s.slots.visitEbs), [want],
          `correction narrows to the named EB: ${label} → visitEbs=${JSON.stringify(s.slots.visitEbs)}`);
      } else if (row.form === 'addition') {
        assert.deepEqual(sorted(s.slots.visitEbs), expectedAddition(row.variant),
          `addition resolves deictic + named EBs: ${label} → visitEbs=${JSON.stringify(s.slots.visitEbs)}`);
      } else if (row.form === 'promised_answer') {
        // Expected resolution for the promised-answer rows is asserted in the
        // dedicated promised-set test below.
        continue;
      } else {
        assert.ok(prop, `unrelated leaves the proposal pending: ${label}`);
        assert.notEqual(prop.answered, 'no', `unrelated answers nothing: ${label}`);
        assert.equal(s.slots.visitEbs, undefined, `unrelated arms nothing: ${label}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('answer-forms class table: promised-set answers serve the promised cards', async () => {
  const h = makeClassHandler('ct-prom');
  const failures: string[] = [];
  const promisedRows = rows.filter(r => r.form === 'promised_answer');
  for (const row of promisedRows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { reply } = await h.run(seedPromised, row.variant);
      assert.deepEqual(sorted(ebsIn(reply)), [78, 84],
        `promised_answer serves the promised set: ${label} → ${reply.slice(0, 160).replace(/\n/gu, ' ')}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});
