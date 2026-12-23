/**
 * POI-WISH CURRENCY CLASS TABLE.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-poi-wish-currency-typos.json. A money or size tail
 * (Latin `do 250 evra` included) must never become a place wish; the control
 * pair below pins that real landmarks still resolve.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';
import { extractPoiWish, extractPoiWishCandidates } from '../src/llm/deterministic';
import fs from 'node:fs';
import path from 'node:path';

const file = loadTypoFile('poi-wish-currency');
const rows = tableRows(file);
const FORMS = ['do_n_evra', 'around_n_evra', 'do_n_denari', 'do_n_square', 'do_n_evra_q'];

test('poi-wish-currency class coverage: every form has rows in every bucket', () => {
  assert.equal(file.class, 'poi-wish-currency');
  assert.deepEqual(Object.keys(file.variants).sort(), ['cyrillic', 'english', 'latin']);
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of FORMS) {
      assert.ok((file.variants[bucket]?.[form]?.length ?? 0) > 0, `rows exist for ${bucket}/${form}`);
    }
  }
  const lexPath = path.resolve(process.cwd(), 'data/lexicon-poi-wish-currency.json');
  const lex = JSON.parse(fs.readFileSync(lexPath, 'utf8')) as { structural_forms: string[] };
  assert.deepEqual(lex.structural_forms, FORMS);
});

test('poi-wish-currency class table: money and size tails never become a place', () => {
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      assert.equal(extractPoiWish(row.variant), undefined, `no place wish for ${label}`);
      assert.deepEqual(extractPoiWishCandidates(row.variant), [], `no place candidates for ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('poi-wish-currency control: a real landmark after the same preposition still resolves', () => {
  assert.equal(extractPoiWish('do Katolichka'), 'Katolichka');
  assert.equal(extractPoiWish('до Католичка'), 'Католичка');
  assert.equal(extractPoiWish('do 250 evra'), undefined);
});
