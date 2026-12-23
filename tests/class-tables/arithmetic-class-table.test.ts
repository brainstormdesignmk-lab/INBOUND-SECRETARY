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
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, POOL } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';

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

// ── CLASS A PHASE 2 — the whole arithmetic class, not only the 2%-of-price
// shape. The base can be explicit, contextual (the flat on the table), the
// PREVIOUS COMPUTED RESULT, a named EB set, or absent/ambiguous (which must
// clarify, never guess). Radial operations (root, power) and explicit sums
// belong to the same calculator lane.

const PHASE2_ROWS: Property[] = [
  ...POOL.filter(p => p.eb !== 84),
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. Ц 1', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy' } as Property,
  { eb: 69, id: 69, location: 'Центар', address: 'УЛ. А 1', price: 99000, bedrooms: 2, sqm: 51, size: '51 м²', service: 'buy' } as Property,
  { eb: 75, id: 75, location: 'Карпош', address: 'УЛ. Б 1', price: 154000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy' } as Property,
];

interface Phase2Row {
  n: number;
  form: string;
  variant: string;
  turns: string[];
  seed: (s: ChatSession) => void;
  expected?: number;
  clarify?: RegExp;
  note?: string;
}

function seedClosing(property?: number, presented: number[] = property ? [property] : []): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    s.state = 'closing';
    s.slots.service = 'buy';
    if (property !== undefined) {
      s.slots.propertyId = property;
      s.slots.interestedPropertyId = property;
    }
    if (presented.length > 0) {
      s.slots.presentedIds = [...presented];
      s.slots.currentBatch = [...presented];
      s.slots.servedSet = [...presented];
      s.slots.lastServedEntities = presented.map(eb => ({ type: 'property' as const, propertyId: eb }));
    }
    s.turnSeq = 5;
  };
}

const FALLBACK_PROMISE = /Пред да го повикам сопственикот, сакам да Ви ги појаснам условите/iu;
const QUOTE_84 = 'KOLKU E CENATA NA 84 ?';
const COMPUTED_1 = '117630+450678 E ?';
const phase2: Phase2Row[] = [
  { n: 1, form: 'explicit-percent', variant: 'КОЛКУ Е 3% ОД 100000?', turns: ['КОЛКУ Е 3% ОД 100000?'], seed: seedClosing(), expected: 3000 },
  { n: 2, form: 'explicit-percent', variant: 'kolku e 3% od 100000', turns: ['kolku e 3% od 100000'], seed: seedClosing(), expected: 3000 },
  { n: 3, form: 'explicit-percent', variant: 'how much is 3% of 100000', turns: ['how much is 3% of 100000'], seed: seedClosing(), expected: 3000 },
  { n: 4, form: 'explicit-percent', variant: 'КОЛКУ Е 3% ОД 100.000?', turns: ['КОЛКУ Е 3% ОД 100.000?'], seed: seedClosing(), expected: 3000 },
  { n: 5, form: 'explicit-percent', variant: '2% OD 137000', turns: ['2% OD 137000'], seed: seedClosing(), expected: 2740 },
  { n: 6, form: 'explicit-plus-percent', variant: '100000 плус 10%', turns: ['100000 плус 10%'], seed: seedClosing(), expected: 110000 },
  { n: 7, form: 'explicit-plus-percent', variant: '100000 plus 10%', turns: ['100000 plus 10%'], seed: seedClosing(), expected: 110000 },
  { n: 8, form: 'explicit-minus-percent', variant: '100000 минус 10%', turns: ['100000 минус 10%'], seed: seedClosing(), expected: 90000 },
  { n: 9, form: 'explicit-minus-percent', variant: '100000 minus 10%', turns: ['100000 minus 10%'], seed: seedClosing(), expected: 90000 },
  { n: 10, form: 'explicit-sum', variant: '117630+450678 E ?', turns: [COMPUTED_1], seed: seedClosing(), expected: 568308 },
  { n: 11, form: 'explicit-sum', variant: '100000 + 25000 ?', turns: ['100000 + 25000 ?'], seed: seedClosing(), expected: 125000 },
  { n: 12, form: 'explicit-divide', variant: '110 / 2', turns: ['110 / 2'], seed: seedClosing(), expected: 55 },
  { n: 13, form: 'explicit-divide', variant: '110 поделено на 2', turns: ['110 поделено на 2'], seed: seedClosing(), expected: 55 },
  { n: 14, form: 'explicit-multiply', variant: '9 * 3', turns: ['9 * 3'], seed: seedClosing(), expected: 27 },
  { n: 15, form: 'explicit-half', variant: 'half of 137000', turns: ['half of 137000'], seed: seedClosing(), expected: 68500 },
  { n: 16, form: 'explicit-half', variant: 'половина од 137000', turns: ['половина од 137000'], seed: seedClosing(), expected: 68500 },
  { n: 17, form: 'power', variant: '9^2', turns: ['9^2'], seed: seedClosing(), expected: 81 },
  { n: 18, form: 'power', variant: '9^2=', turns: ['9^2='], seed: seedClosing(), expected: 81 },
  { n: 19, form: 'power', variant: '2^3 ?', turns: ['2^3 ?'], seed: seedClosing(), expected: 8 },
  { n: 20, form: 'root', variant: 'KOLKU E KOREN OD 9', turns: ['KOLKU E KOREN OD 9'], seed: seedClosing(), expected: 3 },
  { n: 21, form: 'root', variant: 'KVADRATEN KOREN OD 9', turns: ['KVADRATEN KOREN OD 9'], seed: seedClosing(), expected: 3 },
  { n: 22, form: 'root', variant: 'квадратен корен од 9', turns: ['квадратен корен од 9'], seed: seedClosing(), expected: 3 },
  { n: 23, form: 'root', variant: 'square root of 9', turns: ['square root of 9'], seed: seedClosing(), expected: 3 },
  { n: 24, form: 'root', variant: 'what is the square root of 9?', turns: ['what is the square root of 9?'], seed: seedClosing(), expected: 3 },
  { n: 25, form: 'contextual-bare-percent', variant: 'KOLKU E 10%', turns: [QUOTE_84, 'KOLKU E 10%'], seed: seedClosing(84), expected: 11700 },
  { n: 26, form: 'contextual-bare-percent', variant: '20% OD VREDNOSTA', turns: [QUOTE_84, '20% OD VREDNOSTA'], seed: seedClosing(84), expected: 23400 },
  { n: 27, form: 'contextual-bare-percent', variant: '2% OD TOA E ?', turns: [QUOTE_84, '2% OD TOA E ?'], seed: seedClosing(84), clarify: /резултат|претходн|сума|број/iu, note: 'no computed result yet: a price quote is not the computed-result referent' },
  { n: 28, form: 'computed-referent', variant: '2% OD TOA E ?', turns: [COMPUTED_1, '2% OD TOA E ?'], seed: seedClosing(), expected: 11366.16 },
  { n: 29, form: 'computed-referent', variant: '2% од тоа', turns: [COMPUTED_1, '2% од тоа'], seed: seedClosing(), expected: 11366.16 },
  { n: 30, form: 'computed-referent', variant: '2% of that', turns: [COMPUTED_1, '2% of that'], seed: seedClosing(), expected: 11366.16 },
  { n: 31, form: 'computed-referent', variant: 'half of that', turns: [COMPUTED_1, 'half of that'], seed: seedClosing(), expected: 284154 },
  { n: 32, form: 'computed-referent', variant: '10% od toa', turns: [COMPUTED_1, '10% od toa'], seed: seedClosing(), expected: 56830.8 },
  { n: 33, form: 'named-eb-sum', variant: 'KOLKU E ZBIROT NA CENATA NA 84 + 66', turns: ['KOLKU E ZBIROT NA CENATA NA 84 + 66'], seed: seedClosing(), expected: 254000 },
  { n: 34, form: 'named-eb-sum', variant: 'PRESMETAJ MI KOLKU BI KOSTALE DVATA STANA ZAEDNO : 84 I 66', turns: ['PRESMETAJ MI KOLKU BI KOSTALE DVATA STANA ZAEDNO : 84 I 66'], seed: seedClosing(84), expected: 254000, note: 'live capture: the fee per-property gate used to swallow this sum' },
  { n: 35, form: 'named-eb-sum', variant: 'KOLKU E ZBIROT NA CENATA NA 69 + 75', turns: ['KOLKU E ZBIROT NA CENATA NA 69 + 75'], seed: seedClosing(), expected: 253000 },
  { n: 36, form: 'named-eb-sum', variant: 'sum of the prices of 69 and 75', turns: ['sum of the prices of 69 and 75'], seed: seedClosing(), expected: 253000 },
  { n: 37, form: 'named-eb-sum', variant: 'збир на цените на 69 и 75', turns: ['збир на цените на 69 и 75'], seed: seedClosing(), expected: 253000 },
  { n: 38, form: 'served-set-sum', variant: 'MI TREBA ZBIROT NA NIVNITE CENI', turns: ['MI TREBA ZBIROT NA NIVNITE CENI'], seed: seedClosing(undefined, [69, 75]), expected: 253000 },
  { n: 39, form: 'served-set-sum', variant: 'sum of their prices', turns: ['sum of their prices'], seed: seedClosing(undefined, [69, 75]), expected: 253000 },
  { n: 40, form: 'ambiguous-base', variant: '2% OD CENATA', turns: ['2% OD CENATA'], seed: seedClosing(undefined, [69, 75]), clarify: /69[\s\S]*75|75[\s\S]*69/iu, note: 'two flats on the table: name the EBs, do not pick the last one' },
  { n: 41, form: 'absent-base', variant: 'KOLKU E 10%', turns: ['KOLKU E 10%'], seed: seedClosing(), clarify: /сума|основа|цена|вредност|број/iu },
  { n: 42, form: 'absent-computed', variant: '2% OD TOA E ?', turns: ['2% OD TOA E ?'], seed: seedClosing(), clarify: /резултат|претходн|сума|број/iu },
  { n: 43, form: 'absent-set', variant: 'MI TREBA ZBIROT NA NIVNITE CENI', turns: ['MI TREBA ZBIROT NA NIVNITE CENI'], seed: seedClosing(), clarify: /станови|цени|број/iu },
  { n: 44, form: 'absent-named-eb', variant: 'KOLKU E ZBIROT NA CENATA NA 84 + 999', turns: ['KOLKU E ZBIROT NA CENATA NA 84 + 999'], seed: seedClosing(), clarify: /999|не постои|нема|број/iu, note: 'an absent named EB is never silently dropped from a sum' },
];

test('arithmetic class table (Phase 2): explicit, contextual, computed, set, ambiguous and absent bases', async () => {
  const h = makeClassHandler('ct-arith-p2', PHASE2_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of phase2) {
      const label = `row ${row.n} ${row.form} ${JSON.stringify(row.variant)}`;
      try {
        const { replies, s } = await h.runSeq(row.seed, row.turns);
        const reply = replies[replies.length - 1]!;
        if (row.expected !== undefined) {
          assert.match(reply, numberPattern(row.expected), `expected ${row.expected}: ${label} -> ${reply.slice(0, 320)}`);
          assert.ok(!FALLBACK_PROMISE.test(reply), `never the closing fallback: ${label} -> ${reply.slice(0, 240)}`);
        } else {
          assert.ok(row.clarify, `clarify expectation: ${label}`);
          assert.match(reply, row.clarify!, `clarifies the base: ${label} -> ${reply.slice(0, 320)}`);
          assert.match(reply, /[?？]/u, `clarification is a question: ${label} -> ${reply.slice(0, 240)}`);
          assert.doesNotMatch(reply, /Евидентен број/u, `clarification is not a card serve: ${label} -> ${reply.slice(0, 240)}`);
        }
        assert.equal(s.state, 'closing', `the answer does not move the funnel: ${label}`);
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

test('arithmetic class table (Phase 2): the computed-result replay is typed, not a price quote guess', async () => {
  const h = makeClassHandler('ct-arith-p2-replay', PHASE2_ROWS);
  const { replies, s } = await h.runSeq(seedClosing(), [COMPUTED_1, '2% OD TOA E ?']);
  assert.match(replies[0]!, /568\.308/u, `sum is 568.308: ${replies[0]}`);
  assert.match(replies[1]!, numberPattern(11366.16), `2% of 568.308 is 11.366,16: ${replies[1]}`);
  assert.equal(s.slots.lastComputedResult?.value, 11366.16, 'the latest computed result is stored as a typed slot');
  assert.equal(s.slots.lastComputedResult?.expression, '2% of 568308', 'the typed result keeps the expression it came from');
});
