/**
 * CLASS 6 — THE SET REFERENCE «тие кај Прашка» NOT RESOLVED.
 * The set-reference resolver handles set marker + place criterion, resolves
 * the place against the property feed / the served set, and passes the non-
 * empty set X to handleListAppend.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, ebsIn } from './class-table-harness';
import { makeSixHandler, seedSix } from './six-fixture';

const file = loadTypoFile('set-reference-plus-place');
const rows = tableRows(file);

const byBucket = (b: 'cyrillic' | 'latin' | 'english', cyr: string, lat: string, eng: string): string =>
  b === 'english' ? eng : b === 'latin' ? lat : cyr;

const appendFor = (b: 'cyrillic' | 'latin' | 'english'): string =>
  byBucket(b, ' стави ги во листата', ' stavi gi vo listata', ' add them');

const isGologanov = (v: string): boolean => /гологан|gologan/iu.test(v);
const isPrashka = (v: string): boolean => /прашк|prashk|prask|праск/iu.test(v);

test('class 6: the set-reference-plus-place class table resolves the set X and appends it', async () => {
  const { run } = makeSixHandler();
  for (const row of rows) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    let msg = '';
    if (row.form === 'set_marker') {
      const crit = byBucket(row.bucket, 'кај Прашка', 'kaj Prashka', 'near Prashka');
      msg = `${row.variant} ${crit}${appendFor(row.bucket)}`;
    } else if (row.form === 'place_criterion') {
      const marker = byBucket(row.bucket, 'тие', 'tie', 'those');
      msg = `${marker} ${row.variant}${appendFor(row.bucket)}`;
    } else {
      msg = `${row.variant}${appendFor(row.bucket)}`;
    }
    const { reply, s } = await run(seed => seedSix(seed, [52, 54]), msg);
    const ebs = ebsIn(reply);
    assert.ok(ebs.includes(52), `${msg} → set X includes EB 52 (near Gologanov/Prashka): ${reply}`);
    if (isPrashka(row.variant) || row.form === 'set_marker' || /Прашка|Prashka/iu.test(msg)) {
      assert.ok(ebs.includes(54), `${msg} → set X includes EB 54 (on Prashka): ${reply}`);
    }
    assert.ok(s.slots.comparisonList && s.slots.comparisonList.ids.length >= 2,
      `${msg} → resolved set X passed to handleListAppend: ${JSON.stringify(s.slots.comparisonList)}`);
    assert.ok(s.slots.comparisonList!.ids.includes(52),
      `${msg} → record includes EB 52: ${JSON.stringify(s.slots.comparisonList)}`);
    if (isGologanov(row.variant)) {
      assert.ok(ebs.includes(52), `${msg} → Gologanov criterion resolves EB 52: ${reply}`);
    }
  }
});

test('class 6: the 22:58 set reference resolves «тие кај Прашка» to the 22:42 served set and is passed as set X', async () => {
  const { run } = makeSixHandler();
  const { reply, s } = await run(seed => {
    seedSix(seed, [52, 54]);
    seed.slots.comparisonList = { ids: [95, 77], type: 'per_m2', state: 'open', updatedAt: Date.now() };
  }, 'И ТИЕ КАЈ ПРАШКА СТАВИ ГИ ВО ЛИСТАТА');
  const ebs = ebsIn(reply);
  assert.ok(ebs.includes(52) && ebs.includes(54), `«тие кај Прашка» resolves EB 52, 54: ${reply}`);
  assert.ok(s.slots.comparisonList?.ids.includes(52) && s.slots.comparisonList?.ids.includes(54),
    `set X reached handleListAppend: ${JSON.stringify(s.slots.comparisonList)}`);
});
