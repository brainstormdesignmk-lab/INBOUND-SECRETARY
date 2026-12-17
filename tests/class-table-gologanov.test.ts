/**
 * CLASS 1 — GOLOGANOV NOT RECOGNIZED AS A STREET (the two-street resolution
 * class). The class table is the generated table: street-feed variants ×
 * two-street phrasings × script × language × typo variants. Gologanov is the
 * short name of Митрополит Теодосиј Гологанов, and a two-street request
 * measures BOTH streets and serves the nearest flat on each leg.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalFold } from '../src/llm/variants';
import { loadTypoFile, tableRows, detectScriptOf, ebsIn } from './class-table-harness';
import { makeSixHandler, seedSix } from './six-fixture';

const file = loadTypoFile('gologanov');
const rows = tableRows(file);
const cf = (s: string): string => canonicalFold(s);
const hasG = (s: string): boolean => /гологан|gologan/iu.test(s);
const hasP = (s: string): boolean => /прашк|prashk|prask|праск/iu.test(s);
const TAIL = ' ДО 3000Е ЗА М2 БИЛО КОЛКУ СПАЛНИ';

test('class 1: the Gologanov class table resolves every script, language and typo row', async () => {
  const { run } = makeSixHandler();
  for (const row of rows) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    const { reply, s } = await run(seed => seedSix(seed, []), `${row.variant}${TAIL}`);
    const out = cf(reply);
    const anchors = cf([...(s.slots.streetAnchors ?? []), s.slots.streetAnchor ?? ''].join(' '));
    // A «?» typo variant is the question audit's clarify turn («Дали да ги
    // видите сите?»): the street resolver still records the anchor, while the
    // card-serving turn names it in the copy.
    const clarify = out.includes(cf('дали да ги видите сите'));
    if (hasG(row.variant)) {
      assert.ok(anchors.includes(cf('гологанов')), `${row.variant} → resolver records Гологанов: ${anchors}`);
      if (!clarify) assert.ok(out.includes(cf('гологанов')), `${row.variant} → reply must name Гологанов: ${reply}`);
    }
    if (hasP(row.variant)) {
      assert.ok(anchors.includes(cf('прашка')), `${row.variant} → resolver records Прашка: ${anchors}`);
      if (!clarify) assert.ok(out.includes(cf('прашка')), `${row.variant} → reply must name Прашка: ${reply}`);
    }
    if (row.form === 'street_pair' || row.form === 'street_full') {
      assert.ok(anchors.includes(cf('гологанов')), `${row.variant} → pair/full records Гологанов: ${anchors}`);
    }
    if (row.form === 'street_pair' && hasP(row.variant)) {
      assert.ok(anchors.includes(cf('прашка')), `${row.variant} → pair records Прашка: ${anchors}`);
    }
    // A «?» typo variant is the question audit's clarify turn; on the rows that
    // serve cards the copy must not carry the geocoder marker either way.
    assert.ok(!out.includes(cf('тука некаде')), `${row.variant} → no uncertainty marker: ${reply}`);
  }
});

test('class 1: the 22:41 replay measures BOTH Gologanov and Prashka and serves the nearest on each leg', async () => {
  const { run } = makeSixHandler();
  const msg = 'САКАМ ДА КУПАМ СТАН НА ГОЛОГАНОВ ИЛИ НА ПРАШКА\nДО 3000Е ЗА М2\nБИЛО КОЛКУ СПАЛНИ';
  const { reply, s } = await run(seed => seedSix(seed, []), msg);
  const out = cf(reply);
  assert.ok(out.includes(cf('гологанов')), `reply must name Gologanov: ${reply}`);
  assert.ok(out.includes(cf('прашка')), `reply must name Prashka: ${reply}`);
  assert.ok(!out.includes(cf('тука некаде')), `reply must not carry the geocoder marker: ${reply}`);
  const ebs = ebsIn(reply);
  // EB 52 is on Gologanov (96), EB 54 is on Prashka (24): one leg each.
  assert.ok(ebs.includes(52), `reply must serve the Gologanov leg (EB 52): ${reply}`);
  assert.ok(ebs.includes(54), `reply must serve the Prashka leg (EB 54): ${reply}`);
  assert.ok(s.slots.streetAnchors?.some(a => /гологан/iu.test(a) || /gologan/iu.test(a))
    || /гологан/iu.test(s.slots.streetAnchor ?? ''), 'streetAnchors records Gologanov');
  assert.ok(s.slots.streetAnchors?.some(a => /прашк|prashk/iu.test(a))
    || /прашк/iu.test(s.slots.streetAnchor ?? ''), 'streetAnchors records Prashka');
});
