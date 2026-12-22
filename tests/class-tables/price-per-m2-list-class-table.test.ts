/**
 * CLASS F — PRICE-PER-M² LIST FOR ALL SERVED FLATS.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-price-per-m2-list-typos.json. Seven flats were
 * presented, but the bug state has servedSet=[78]. The turn must recover the
 * full served history (95,66,77,74,84,78,51), serve every rate line, and record
 * comparisonList.ids with all seven.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { ALL7, RATE_ALL, RELATED_ROWS, seedRateListBug } from './related-three-fixture';

const rows = tableRows(loadTypoFile('price-per-m2-list'));
const rateRe = (n: string) => new RegExp(n.replace('.', '[.\\s]?'), 'u');

test('price-per-m2-list class table: every row serves the rate for all seven served flats', async () => {
  const h = makeClassHandler('ct-rate-list', RELATED_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedRateListBug, row.variant);
        assert.doesNotMatch(reply, /точните пресметки|немам.*пресмет/iu,
          `the rates are computable for ${label}: ${reply.slice(0, 240)}`);
        for (const eb of ALL7) {
          assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
            `EB ${eb} is in the rate list for ${label}: ${reply.slice(0, 320)}`);
          assert.ok(rateRe(RATE_ALL[eb]!).test(reply),
            `rate ${RATE_ALL[eb]} for EB ${eb} in ${label}: ${reply.slice(0, 320)}`);
        }
        assert.deepEqual([...(s.slots.comparisonList?.ids ?? [])].sort((a, b) => a - b),
          [...ALL7].sort((a, b) => a - b),
          `comparisonList records all seven for ${label}: ${JSON.stringify(s.slots.comparisonList)}`);
        assert.ok(s.slots.comparisonList?.type === 'per_m2' || s.slots.comparisonList?.type === 'comparison',
          `list type recorded for ${label}`);
        assert.ok(s.slots.comparisonList?.state === 'open' || s.slots.comparisonList?.state === 'updated',
          `list state recorded for ${label}`);
        assert.deepEqual([...(s.slots.servedSet ?? [])].sort((a, b) => a - b),
          [...ALL7].sort((a, b) => a - b),
          `servedSet holds all seven for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('price-per-m2-list reported replay: the reported List F sentence serves all seven rates', async () => {
  const h = makeClassHandler('ct-rate-list-replay', RELATED_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedRateListBug, 'НАПРАВИ МИ ЛИСТА СО ЦЕНА ЗА М2 НА СТАНОВИВЕ');
    for (const eb of ALL7) {
      assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'), `replay EB ${eb}: ${reply.slice(0, 320)}`);
      assert.ok(rateRe(RATE_ALL[eb]!).test(reply), `replay rate for EB ${eb}`);
    }
    assert.deepEqual([...(s.slots.comparisonList?.ids ?? [])].sort((a, b) => a - b), [...ALL7].sort((a, b) => a - b));
  } finally {
    console.log = origLog;
  }
});
