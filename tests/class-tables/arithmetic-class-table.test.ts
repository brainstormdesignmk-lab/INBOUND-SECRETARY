/**
 * GAP 7 — THE ARITHMETIC CLASS TABLE.
 *
 * A client who asks a simple arithmetic question about prices/percentages
 * gets the computed answer, not a search or a fallback. The reported failure:
 * «КОЛКУ Е 3% ОД 100000?» had no lane — the amount was read as a budget and
 * the turn fell into discovery.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-arithmetic-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const file = loadTypoFile('arithmetic');
const rows = tableRows(file);

function expectedFor(form: string, variant: string): number | undefined {
  const nums = [...variant.matchAll(/\d+(?:[.,]\d+)?/gu)].map(m => Number(m[0].replace(',', '.')));
  if (nums.length < 2 && form !== 'half_of') return undefined;
  const [a, b] = nums;
  if (form === 'percent_of') return (b! * a!) / 100;
  if (form === 'percent_add') return a! * (1 + b! / 100);
  if (form === 'percent_sub') return a! * (1 - b! / 100);
  if (form === 'divide') return a! / b!;
  if (form === 'multiply') return a! * b!;
  if (form === 'half_of') return a! / 2;
  return undefined;
}

function numberPattern(n: number): RegExp {
  const fixed = Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  const grouped = fixed.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
  const variants = [...new Set([fixed, grouped, grouped.replace(/\./gu, ' '), fixed.replace('.', ',')])];
  return new RegExp(`(?:${variants.map(v => v.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')})(?!\\d)`, 'u');
}

test('arithmetic class table: every arithmetic form returns the computed result', async () => {
  const h = makeClassHandler('ct-arithmetic');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const expected = expectedFor(row.form, row.variant);
      assert.ok(expected !== undefined, `the row carries computable numbers: ${label}`);
      const { reply } = await h.run(() => {}, row.variant);
      assert.match(reply, numberPattern(expected!),
        `the computed result ${expected} is served: ${label} → ${reply.slice(0, 300)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('arithmetic reported replay: «КОЛКУ Е 3% ОД 100000?» answers 3000', async () => {
  const h = makeClassHandler('ct-arithmetic-replay');
  const { reply } = await h.run(() => {}, 'КОЛКУ Е 3% ОД 100000?');
  assert.match(reply, /(?:^|[^\d])3[.\s]?000(?!\d)/u, `the answer is 3000: ${reply}`);
});
