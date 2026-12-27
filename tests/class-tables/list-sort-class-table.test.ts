/**
 * CLASS 15 — LIST-SORT CLASS TABLE.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-list-sort-typos.json. The sort direction is
 * recognized, the current rental batch is sorted by the key in that
 * direction, the reply states the direction, and business premises from the
 * feed never enter a rental context.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards, ebsIn } from '../class-table-harness';
import { V1_ROWS, V1_RENT_BATCH } from './v1-fixture';

const rows = tableRows(loadTypoFile('list-sort'));

function expectedOrder(form: string, variant: string): number[] {
  const ids = [...V1_RENT_BATCH];
  const byId = new Map(V1_ROWS.map(p => [p.eb, p]));
  const key = form.startsWith('sqm') ? 'sqm' : form.startsWith('rate') ? 'rate' : 'price';
  const dir = form.endsWith('_desc') ? 'desc' : 'asc';
  const value = (id: number): number => {
    const p = byId.get(id)!;
    if (key === 'sqm') return p.sqm ?? Number.POSITIVE_INFINITY;
    if (key === 'rate') return p.price !== undefined && p.sqm ? p.price / p.sqm : Number.POSITIVE_INFINITY;
    return p.price ?? Number.POSITIVE_INFINITY;
  };
  ids.sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    if (av === bv) return 0;
    return dir === 'asc' ? av - bv : bv - av;
  });
  // A tie on the rate key keeps the original batch order (stable sort).
  return ids;
}

test('list-sort class table: every direction sorts the rental set and states the direction', async () => {
  const h = makeClassHandler('ct-list-sort', V1_ROWS);
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const expected = expectedOrder(row.form, row.variant);
      const { reply, s } = await h.run(seed => { seedCards(seed, V1_RENT_BATCH); seed.slots.service = 'rent'; }, row.variant);
      assert.deepEqual(s.slots.currentBatch, expected, `sorted batch for ${label}: ${JSON.stringify(s.slots.currentBatch)}`);
      assert.deepEqual(ebsIn(reply), expected, `the reply serves the sorted cards for ${label}: ${reply.slice(0, 240)}`);
      // The direction copy names the KEY it sorted by: an area sort says
      // «квадратура», a rate sort says «цена за квадрат», a price sort says
      // «скапо/ефтино» (the old expectation pinned the price copy for all keys).
      const desc = row.form.endsWith('_desc');
      const dirCopy = row.form.startsWith('sqm')
        ? (desc ? /од најголема до најмала квадратура/u : /од најмала до најголема квадратура/u)
        : row.form.startsWith('rate')
          ? (desc ? /по цена за квадрат опаѓачки/u : /по цена за квадрат растечки/u)
          : (desc ? /од најскапо до најевтино/u : /од најнајевтино до најскапо|од најевтино до најскапо/u);
      assert.match(reply, dirCopy, `direction is stated for ${label}: ${reply.slice(0, 160)}`);
      assert.ok(!ebsIn(reply).some(eb => [42, 58, 59].includes(eb)), `no business premises in a rental context for ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('list-sort reported replay: «ОД НАЈСКАПО ДО НАЈЕФТИНО» sorts the rental set descending', async () => {
  const h = makeClassHandler('ct-list-sort-replay', V1_ROWS);
  const { reply, s } = await h.run(seed => { seedCards(seed, V1_RENT_BATCH); seed.slots.service = 'rent'; }, 'NAPRАVI MI LISTA OD NAJSKAPO DO NAJEFTINO');
  const expected = expectedOrder('price_desc', 'NAPRАVI MI LISTA OD NAJSKAPO DO NAJEFTINO');
  assert.deepEqual(s.slots.currentBatch, expected);
  assert.deepEqual(ebsIn(reply), expected, `reply order: ${reply.slice(0, 240)}`);
  assert.match(reply, /од најскапо до најевтино/u, `direction copy: ${reply.slice(0, 120)}`);
});
