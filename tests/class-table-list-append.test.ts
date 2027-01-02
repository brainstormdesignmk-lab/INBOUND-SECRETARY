/**
 * CLASS 5 — LIST-APPEND ACTION HAS NO HANDLER.
 * handleListAppend: resolve the set X (the properties near Прашка), add X to
 * the comparison-list record, serve the updated list; an empty set X keeps
 * the list unchanged and offers the search expansion. Runs before the
 * place-resolution fallback.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalFold } from '../src/llm/variants';
import { loadTypoFile, tableRows, detectScriptOf, ebsIn } from './class-table-harness';
import { makeSixHandler, seedSix } from './six-fixture';
import { detectListAppendAction } from '../src/llm/listAppend';

const file = loadTypoFile('list-append');
const rows = tableRows(file);
const cf = (s: string): string => canonicalFold(s).replace(/\s+/gu, '');

const seedList = (s: import('../src/fsm/session').ChatSession, ebs = [95, 77]): void => {
  seedSix(s, [52, 54]);
  s.slots.comparisonList = { ids: [...ebs], type: 'per_m2', state: 'open', updatedAt: Date.now() };
};

const targetFor = (bucket: 'cyrillic' | 'latin' | 'english'): string =>
  bucket === 'english' ? 'those near Prashka' : bucket === 'latin' ? 'tie kaj Prashka' : 'тие кај Прашка';

const emptyTargetFor = (bucket: 'cyrillic' | 'latin' | 'english'): string =>
  bucket === 'english' ? 'those near Bitola' : bucket === 'latin' ? 'tie kaj Bitola' : 'тие кај Битола';

test('class 5: the list-append class table adds the resolved set X and serves the updated list', async () => {
  const { run } = makeSixHandler();
  for (const row of rows) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    const msg = `${row.variant} ${targetFor(row.bucket)}`;
    const { reply, s } = await run(seedList, msg);
    const ebs = ebsIn(reply);
    for (const eb of [95, 77, 52, 54]) {
      assert.ok(ebs.includes(eb), `${msg} → updated list serves EB ${eb}: ${reply}`);
    }
    assert.deepEqual(s.slots.comparisonList?.ids, [95, 77, 52, 54],
      `${msg} → comparisonList is [95,77,52,54]: ${JSON.stringify(s.slots.comparisonList)}`);
    assert.ok(s.slots.comparisonList?.state === 'updated', `${msg} → state is updated`);
    assert.ok(!cf(reply).includes(cf('околу Прашка моментално немаме друга опција')),
      `${msg} → must not fall to the place-resolution answer: ${reply}`);
  }
});

test('class 5: an empty set X acknowledges the list is unchanged and offers the search expansion', async () => {
  const { run } = makeSixHandler();
  for (const row of rows) {
    const msg = `${row.variant} ${emptyTargetFor(row.bucket)}`;
    const { reply, s } = await run(seedList, msg);
    const out = cf(reply);
    assert.ok(out.includes(cf('листата останува иста')), `${msg} → acknowledges unchanged list: ${reply}`);
    assert.ok(out.includes(cf('прошириме пребарувањето')), `${msg} → offers search expansion: ${reply}`);
    assert.deepEqual(s.slots.comparisonList?.ids, [95, 77], `${msg} → record unchanged`);
  }
});

test('class 5: ordinary English address asks are never a list-append action', () => {
  // «add» folds into адд and is a substring of address (аддресс), «give» folds
  // into гие and contains ги — the old compact fallback read both as an append
  // verb + plural pronoun and served the comparison table instead of the
  // address privacy protocol.
  for (const t of [
    'give me the address', 'GIVE ME THE ADDRESS', 'give me the address?',
    'can you give me the exact address', 'givemetheaddress', 'canyougivemetheexactaddress',
    'what is the address of the flat', 'address please',
  ]) {
    assert.equal(detectListAppendAction(t), false, `address ask is not list-append: ${t}`);
  }
  for (const t of ['стави ги во листата', 'додај ги', 'add them', 'put them in the list', 'ставигиволистата']) {
    assert.equal(detectListAppendAction(t), true, `real append action still detected: ${t}`);
  }
});

test('class 5: the 22:57 → 22:58 → 22:59 three-turn sequence serves EB 95, 77, 52, 54', async () => {
  const { runSeq } = makeSixHandler();
  const { replies, s } = await runSeq(seed => {
    seedSix(seed, [95, 77]);
    seed.slots.comparisonList = { ids: [95, 77], type: 'per_m2', state: 'open', updatedAt: Date.now() };
  }, [
    'ДАЈ МИ ЦЕНА ПО М2 НА СТАНОБИБЕ ШТО МИ ГИ ПОКАЖА',
    'И ТИЕ КАЈ ПРАШКА СТАВИ ГИ ВО ЛИСТАТА',
  ]);
  const reply = replies[replies.length - 1] ?? '';
  const ebs = ebsIn(reply);
  for (const eb of [95, 77, 52, 54]) assert.ok(ebs.includes(eb), `22:59 serves EB ${eb}: ${reply}`);
  assert.deepEqual(s.slots.comparisonList?.ids, [95, 77, 52, 54],
    `record after append: ${JSON.stringify(s.slots.comparisonList)}`);
  assert.ok(!cf(reply).includes(cf('околу Прашка моментално немаме друга опција')),
    `22:59 must not ignore the list request: ${reply}`);
});
