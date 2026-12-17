/**
 * CLASS 4 — COMPARISON LIST IS A REPLY, NOT A RECORD.
 * When a comparison / per-m² list is served, the handler records
 * comparisonList = {ids, type, state} on the session slots; the next turn's
 * «листата» resolves against that record, not the prose of the previous reply.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, ebsIn } from './class-table-harness';
import { makeSixHandler, seedSix } from './six-fixture';

const file = loadTypoFile('comparison-list');
const rows = tableRows(file);

test('class 4: the comparison-list class table records the served list for every request row', async () => {
  const { run } = makeSixHandler();
  for (const row of rows.filter(r => r.form === 'list_request')) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    // A numeral row («овие три по м²») names a set of three: seed three cards
    // so the set the client asked about exists (the two-card mismatch is the
    // existing clarify lane, not this class).
    const wantsThree = /три|tri|three|(?<!\d)3(?!\d)/iu.test(row.variant);
    const seedEbs = wantsThree ? [95, 77, 52] : [95, 77];
    const { reply, s } = await run(seed => seedSix(seed, seedEbs), row.variant);
    const ebs = ebsIn(reply);
    for (const eb of seedEbs) {
      assert.ok(ebs.includes(eb), `${row.variant} → serves the comparison ${JSON.stringify(seedEbs)}: ${reply}`);
    }
    assert.deepEqual(s.slots.comparisonList?.ids, seedEbs,
      `${row.variant} → comparisonList records ${JSON.stringify(seedEbs)}: ${JSON.stringify(s.slots.comparisonList)}`);
    assert.ok(s.slots.comparisonList?.type === 'per_m2' || s.slots.comparisonList?.type === 'comparison',
      `${row.variant} → list type recorded`);
    assert.ok(s.slots.comparisonList?.state === 'open' || s.slots.comparisonList?.state === 'updated',
      `${row.variant} → list state recorded`);
  }
});

test('class 4: «листата» resolves against the recorded comparison_list on every reference row', async () => {
  const { run } = makeSixHandler();
  for (const row of rows.filter(r => r.form === 'list_reference')) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    const { reply, s } = await run(seed => {
      seedSix(seed, [52, 54]);
      seed.slots.comparisonList = { ids: [95, 77], type: 'per_m2', state: 'open', updatedAt: Date.now() };
    }, row.variant);
    const ebs = ebsIn(reply);
    assert.ok(ebs.includes(95) && ebs.includes(77),
      `${row.variant} → resolves «листата» to the record [95,77]: ${reply}`);
    assert.deepEqual(s.slots.comparisonList?.ids, [95, 77], `${row.variant} → record unchanged`);
  }
});

test('class 4: the 22:57 replay records comparison_list = [95, 77] and the next «листата» resolves to it', async () => {
  const { run } = makeSixHandler();
  const { reply, s } = await run(seed => seedSix(seed, [95, 77]), 'ДАЈ МИ ЦЕНА ПО М2 НА СТАНОБИБЕ ШТО МИ ГИ ПОКАЖА');
  assert.deepEqual(s.slots.comparisonList?.ids, [95, 77], `recorded: ${JSON.stringify(s.slots.comparisonList)}`);
  assert.ok(ebsIn(reply).includes(95) && ebsIn(reply).includes(77), `reply: ${reply}`);
  const next = await run(seed => {
    seedSix(seed, [52, 54]);
    seed.slots.comparisonList = { ids: [95, 77], type: 'per_m2', state: 'open', updatedAt: Date.now() };
  }, 'ЛИСТАТА');
  assert.ok(ebsIn(next.reply).includes(95) && ebsIn(next.reply).includes(77),
    `«листата» resolves to the record: ${next.reply}`);
});
