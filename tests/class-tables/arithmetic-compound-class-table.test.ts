/**
 * CLASS 3 — ARITHMETIC COMPOUND REQUEST.
 *
 * A compound request joins TWO arithmetic parts with «I» / «AND» / «и» /
 * «плус» / «plus». Both parts are computed and both are in the reply; the
 * bot never answers only the second part.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-arithmetic-compound-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';

const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. 66', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 53, id: 53, location: 'Аеродром', address: 'УЛ. 53', price: 55000, bedrooms: 2, sqm: 44, size: '44 м²', service: 'buy' },
  { eb: 46, id: 46, location: 'Аеродром', address: 'УЛ. 46', price: 72000, bedrooms: 2, sqm: 43, size: '43 м²', service: 'buy' },
];

const SUM = 137000 + 55000 + 72000; // 264.000
const BASE = 72000;

function seedCompound(s: ChatSession): void {
  seedCards(s, [66, 53, 46]);
  s.slots.location = 'Аеродром';
  s.slots.propertyId = 46;
  s.slots.interestedPropertyId = 46;
  s.slots.recentServedEntities = [[
    { type: 'property', propertyId: 66 },
    { type: 'property', propertyId: 53 },
    { type: 'property', propertyId: 46 },
  ]];
}

function numberPattern(n: number): RegExp {
  const fixed = Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  const grouped = fixed.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
  const variants = [...new Set([fixed, grouped, grouped.replace(/\./gu, ' '), fixed.replace('.', ','), grouped])];
  return new RegExp(`(?:${variants.map(v => v.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')})(?!\\d)`, 'u');
}

function expectedPartFor(row: { form: string; variant: string }): { value: number; label: RegExp } {
  if (row.form === 'sum_and_percent') {
    const m = /(\d+(?:[.,]\d+)?)\s*%/u.exec(row.variant);
    const p = m ? Number(m[1]!.replace(',', '.')) : NaN;
    return { value: BASE * p / 100, label: new RegExp(`${p}\\s*%`, 'u') };
  }
  if (row.form === 'sum_and_subtract') return { value: BASE - 10000, label: /минус|minus/iu };
  if (row.form === 'sum_and_multiply') return { value: BASE * 2, label: /помнож|pomnoz|times|multiplied|пати|pati/iu };
  if (row.form === 'sum_and_divide') return { value: BASE / 2, label: /поделен|podelen|divided/iu };
  if (row.form === 'sum_and_root') return { value: Math.sqrt(9), label: /корен|koren|root/iu };
  return { value: NaN, label: /$^/u };
}

const file = loadTypoFile('arithmetic-compound');
const rows = tableRows(file);

test('arithmetic-compound class table: every compound row computes BOTH the sum and the second part', async () => {
  const h = makeClassHandler('ct-arith-compound', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const expected = expectedPartFor(row);
        assert.ok(Number.isFinite(expected.value), `the row carries a known second part: ${label}`);
        const { reply, s } = await h.run(seedCompound, row.variant);
        assert.match(reply, numberPattern(SUM),
          `the sum ${SUM} is in the reply: ${label} → ${reply.slice(0, 300)}`);
        assert.match(reply, numberPattern(expected.value),
          `the second part ${expected.value} is in the reply: ${label} → ${reply.slice(0, 300)}`);
        assert.match(reply, /Збирот на цените/iu, `the sum is labelled, not dropped: ${label} → ${reply.slice(0, 300)}`);
        assert.equal(s.slots.lastComputedResult?.value, expected.value, `the second result is stored: ${label}`);
        assert.equal(s.slots.feeRejections ?? 0, 0, `no visit-fee rung is burned: ${label}`);
        assert.equal(s.slots.provisionRejections ?? 0, 0, `no commission rung is burned: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('arithmetic-compound reported replay: all three reported phrasings return the sum AND the second part', async () => {
  const h = makeClassHandler('ct-arith-compound-replay', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  try {
    for (const [variant, part] of [
      ['PRESMETAJ MI ZBIR NA CENATA I 2% OD CENATA', 1440],
      ['KOLKU E ZBIROT NA CENATA I 10% OD CENATA', 7200],
      ['SUMM AND 2%', 1440],
    ] as const) {
      const { reply } = await h.run(seedCompound, variant);
      assert.match(reply, numberPattern(SUM), `sum in «${variant}»: ${reply.slice(0, 300)}`);
      assert.match(reply, numberPattern(part), `second part in «${variant}»: ${reply.slice(0, 300)}`);
      assert.match(reply, /Збирот на цените/iu, `sum copy in «${variant}»: ${reply.slice(0, 300)}`);
      assert.doesNotMatch(reply, /^[^;]*Резултатот е/iu, `never the single-result reply: ${reply.slice(0, 200)}`);
    }
  } finally {
    console.log = origLog;
  }
  assert.ok(logs.some(l => /\[arithmetic-compound\] sum 264\.000, .*1\.440/u.test(l)),
    `the mechanism counter names both results: ${logs.filter(l => l.includes('[arithmetic-compound]')).join(' | ')}`);
});

test('arithmetic-compound two-turn replay: quoting EB 46 then the compound request answers the served sum and 2% of EB 46', async () => {
  const h = makeClassHandler('ct-arith-compound-seq', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet this replay */ };
  let replies: string[] = [];
  try {
    const res = await h.runSeq(seedCompound, [
      'KOLKU E CENATA NA 46 ?',
      'PRESMETAJ MI ZBIR NA CENATA I 2% OD CENATA',
    ]);
    replies = res.replies;
  } finally {
    console.log = origLog;
  }
  assert.match(replies[0]!, /72\.000/u, `turn 1 quotes EB 46's price: ${replies[0]}`);
  assert.match(replies[1]!, numberPattern(SUM), `turn 2 carries the sum: ${replies[1]}`);
  assert.match(replies[1]!, numberPattern(1440), `turn 2 carries 2% of EB 46's price: ${replies[1]}`);
});
