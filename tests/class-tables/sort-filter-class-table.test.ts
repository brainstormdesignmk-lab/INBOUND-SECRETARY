/**
 * GAP 8 — THE SORT-AND-FILTER CLASS TABLE.
 *
 * A client who asks to sort or filter the batch on the table gets the SAME
 * cards re-ordered or narrowed — not a fresh search and not the old order.
 * The reported failure: «ПОДРЕДИ ПО ЦЕНА» / «САМО СО ПАРКИНГ» had no lane,
 * so the handler fell through to discovery/presentation and re-served the
 * batch in its original order (or asked a criterion the client had already
 * answered).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-sort-filter-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards, ebsIn } from '../class-table-harness';

const file = loadTypoFile('sort-filter');
const rows = tableRows(file);

const SEED = [74, 78, 84, 66];

function expectedFor(form: string, variant: string): number[] {
  if (form === 'sort_price_asc') return [66, 84, 78, 74];
  if (form === 'sort_price_desc') return [74, 78, 84, 66];
  if (form === 'sort_sqm_asc') return [84, 74, 66, 78];
  if (form === 'sort_sqm_desc') return [78, 66, 74, 84];
  if (form === 'filter_bedrooms') return [84];
  if (form === 'filter_price_max') return [66];
  if (form === 'filter_feature') return /(?:лифт|lift)/iu.test(variant) ? [78] : [74, 84];
  return [];
}

test('sort-filter class table: every sort/filter form re-orders or narrows the current batch', async () => {
  const h = makeClassHandler('ct-sort-filter');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const expected = expectedFor(row.form, row.variant);
      const { reply, s } = await h.run(seed => seedCards(seed, SEED), row.variant);
      assert.deepEqual(s.slots.currentBatch, expected,
        `currentBatch is the sorted/filtered set: ${label} → ${JSON.stringify(s.slots.currentBatch)}`);
      assert.deepEqual(ebsIn(reply), expected,
        `the reply serves the sorted/filtered cards: ${label} → ${reply.slice(0, 300)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('sort-filter reported replay: «ПОДРЕДИ ПО ЦЕНА» sorts the batch cheapest first', async () => {
  const h = makeClassHandler('ct-sort-filter-replay');
  const { reply, s } = await h.run(seed => seedCards(seed, SEED), 'ПОДРЕДИ ПО ЦЕНА');
  assert.deepEqual(s.slots.currentBatch, [66, 84, 78, 74], `cheapest first: ${JSON.stringify(s.slots.currentBatch)}`);
  assert.deepEqual(ebsIn(reply), [66, 84, 78, 74], `the reply lists the sorted cards: ${reply.slice(0, 300)}`);
});
