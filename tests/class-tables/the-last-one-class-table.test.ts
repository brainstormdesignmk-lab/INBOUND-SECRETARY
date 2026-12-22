/**
 * CLASS E — "THE LAST ONE".
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-the-last-one-typos.json. Six flats were served and
 * the seventh (EB 78) was the promised last one. The turn must serve EB 78,
 * repeat the FULL seven-flat list, and grow servedSet to all seven.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { ALL7, LAST_EB, RELATED_ROWS, seedLastOne } from './related-three-fixture';

const rows = tableRows(loadTypoFile('the-last-one'));
const EXHAUSTED_RE = /исцрпив|сите достапни опции|тие се сите|нема повеќе опции/iu;
const ebNamed = (reply: string, eb: number) =>
  new RegExp(`(?:Евидентен број|ЕБ|EB)\\s*${eb}(?!\\d)`, 'u').test(reply);

test('the-last-one class table: every row serves the last flat and grows the full list to seven', async () => {
  const h = makeClassHandler('ct-last-one', RELATED_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedLastOne, row.variant);
        for (const eb of ALL7) {
          assert.ok(ebNamed(reply, eb), `reply names EB ${eb} for ${label}: ${reply.slice(0, 300)}`);
        }
        assert.deepEqual(s.slots.currentBatch, [LAST_EB], `the new batch is the last flat for ${label}`);
        assert.ok(s.slots.presentedIds?.includes(LAST_EB), `presentedIds grows for ${label}`);
        assert.deepEqual([...(s.slots.servedSet ?? [])].sort((a, b) => a - b), [...ALL7].sort((a, b) => a - b),
          `servedSet is the full seven-flat list for ${label}: ${JSON.stringify(s.slots.servedSet)}`);
        assert.equal(s.slots.moreOfferPending, undefined, `the promise is consumed for ${label}`);
        assert.doesNotMatch(reply, EXHAUSTED_RE, `no exhausted line for ${label}: ${reply.slice(0, 220)}`);
        // The previously shown flats are compact list lines, never fresh cards.
        for (const eb of ALL7.filter(n => n !== LAST_EB)) {
          assert.doesNotMatch(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
            `old EB ${eb} is not re-served as a new card for ${label}: ${reply.slice(0, 300)}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('the-last-one reported replay: «ДАЈ ГО И ПОСЛЕДНИОТ» serves EB 78 and all seven', async () => {
  const h = makeClassHandler('ct-last-one-replay', RELATED_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedLastOne, 'ДАЈ ГО И ПОСЛЕДНИОТ');
    assert.deepEqual(s.slots.currentBatch, [78]);
    assert.deepEqual([...(s.slots.servedSet ?? [])].sort((a, b) => a - b), [...ALL7].sort((a, b) => a - b));
    for (const eb of ALL7) assert.ok(ebNamed(reply, eb), `replay names EB ${eb}: ${reply.slice(0, 300)}`);
  } finally {
    console.log = origLog;
  }
});
