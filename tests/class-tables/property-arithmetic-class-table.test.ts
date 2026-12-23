/**
 * CLASS A — ARITHMETIC OVER THE FLAT'S OWN FIGURES (anaphoric arithmetic base).
 *
 * The reported capture:
 *   [10:17] KOLKU E 2% OD CENATA ?  -> "Станот со Евидентен број 66 чини 137.000 евра."
 *   [10:17] 2% OD NEGOVATA CENA     -> closing fallback (no calculation)
 *
 * A client asks a calculator question whose BASE is not typed in the message
 * ("цената", "неговата цена", "its price", "киријата", "цената на 66"). Every
 * row is one structural operation × base phrasing × script × language. The
 * two-turn sequence first gets the flat's price quoted by the bot (so the
 * referent is on the record), then asks the calculation. The reply must carry
 * the computed number, never the bare price and never the closing fallback,
 * and the turn must not move the funnel or burn a fee rung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, POOL } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';

const ROWS: Property[] = [
  ...POOL,
  { eb: 79, id: 79, location: 'Центар', address: 'УЛ. Р 1', price: 300, bedrooms: 2, sqm: 50, size: '50 м²', service: 'rent' } as Property,
];

interface Row {
  n: number;
  variant: string;
  eb: number;
  service: 'buy' | 'rent';
  expected: number;
  /** The price the first turn must put on the record. */
  basePrice: number;
  note?: string;
}

const TABLE: Row[] = [
  { n: 1, variant: 'KOLKU E 2% OD CENATA ?', eb: 66, service: 'buy', expected: 2740, basePrice: 137000, note: 'reported replay turn 1' },
  { n: 2, variant: '2% OD NEGOVATA CENA', eb: 66, service: 'buy', expected: 2740, basePrice: 137000, note: 'reported replay turn 2' },
  { n: 3, variant: 'КОЛКУ Е 2% ОД ЦЕНАТА?', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 4, variant: 'колку е 2% од цената', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 5, variant: '2% од неговата цена', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 6, variant: 'колку се 2 проценти од цената', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 7, variant: '2 отсто од цената', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 8, variant: '2 posto od cenata', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 9, variant: '10% ОД ЦЕНАТА', eb: 66, service: 'buy', expected: 13700, basePrice: 137000 },
  { n: 10, variant: 'Колку е 10% од цената на станот?', eb: 66, service: 'buy', expected: 13700, basePrice: 137000 },
  { n: 11, variant: 'колку е 2% од нејзината цена', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 12, variant: 'what is 2% of the price?', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 13, variant: '2% of its price', eb: 66, service: 'buy', expected: 2740, basePrice: 137000 },
  { n: 14, variant: 'how much is 10 percent of the price', eb: 66, service: 'buy', expected: 13700, basePrice: 137000 },
  { n: 15, variant: 'half of the price', eb: 66, service: 'buy', expected: 68500, basePrice: 137000 },
  { n: 16, variant: 'половина од цената', eb: 66, service: 'buy', expected: 68500, basePrice: 137000 },
  { n: 17, variant: 'колку е цената плус 10%', eb: 66, service: 'buy', expected: 150700, basePrice: 137000 },
  { n: 18, variant: 'цената минус 10%', eb: 66, service: 'buy', expected: 123300, basePrice: 137000 },
  { n: 19, variant: 'price divided by 2', eb: 66, service: 'buy', expected: 68500, basePrice: 137000 },
  { n: 20, variant: 'колку е цената поделена на 2', eb: 66, service: 'buy', expected: 68500, basePrice: 137000 },
  { n: 21, variant: 'колку е цената помножена со 2', eb: 66, service: 'buy', expected: 274000, basePrice: 137000 },
  { n: 22, variant: '2% од цената на 66', eb: 78, service: 'buy', expected: 2740, basePrice: 185000, note: 'the base names EB 66 while EB 78 is on the table' },
  { n: 23, variant: '2% од киријата', eb: 79, service: 'rent', expected: 6, basePrice: 300, note: 'rent base resolves the rent' },
  { n: 24, variant: 'half od cenata', eb: 66, service: 'buy', expected: 68500, basePrice: 137000 },
];

function numRe(n: number): RegExp {
  const fixed = Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  const grouped = fixed.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
  const variants = [...new Set([fixed, grouped, grouped.replace(/\./gu, ' '), fixed.replace('.', ',')])];
  const alt = variants.map(v => v.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|');
  return new RegExp(`(?<![\\d.,])(?:${alt})(?![\\d])`, 'u');
}

const FALLBACK_PROMISE = /Пред да го повикам сопственикот, сакам да Ви ги појаснам условите/iu;

function seedRow(eb: number, service: 'buy' | 'rent') {
  return (s: ChatSession): void => {
    s.state = 'closing';
    s.slots.service = service;
    s.slots.propertyId = eb;
    s.slots.interestedPropertyId = eb;
    s.slots.presentedIds = [eb];
    s.slots.currentBatch = [eb];
    s.slots.servedSet = [eb];
    s.slots.lastServedEntities = [{ type: 'property', propertyId: eb }];
    s.turnSeq = 5;
  };
}

test('property-arithmetic class table: every anaphoric arithmetic row computes from the flat on the table', async () => {
  const h = makeClassHandler('ct-prop-arith', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of TABLE) {
      const label = `row ${row.n} ${JSON.stringify(row.variant)}`;
      try {
        // Turn 1: the bot quotes the flat's price (the referent the calculation points at).
        // Row 22 asks for the named EB 66's price in the calculation itself, so its
        // first turn quotes EB 78's price to prove the named base wins.
        const turn1 = `KOLKU E CENATA NA ${row.eb} ?`;
        const { replies, s } = await h.runSeq(seedRow(row.eb, row.service), [turn1, row.variant]);
        assert.match(replies[0]!, numRe(row.basePrice), `turn 1 quotes the base price: ${label} -> ${replies[0]}`);
        const reply = replies[1]!;
        assert.match(reply, numRe(row.expected), `computed result ${row.expected} is served: ${label} -> ${reply.slice(0, 300)}`);
        assert.ok(!FALLBACK_PROMISE.test(reply), `never the closing fallback promise: ${label} -> ${reply.slice(0, 200)}`);
        assert.equal(s.state, 'closing', `the answer does not move the funnel: ${label}`);
        assert.equal(s.slots.feeRejections ?? 0, 0, `no fee rung is burned: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('property-arithmetic reported replay: «KOLKU E 2% OD CENATA?» then «2% OD NEGOVATA CENA» answer 2.740', async () => {
  const h = makeClassHandler('ct-prop-arith-replay', ROWS);
  const { replies } = await h.runSeq(seedRow(66, 'buy'), [
    'KOLKU E CENATA NA 66 ?',
    'KOLKU E 2% OD CENATA ?',
    '2% OD NEGOVATA CENA',
  ]);
  assert.match(replies[0]!, /137\.000/u, `the price is quoted first: ${replies[0]}`);
  assert.match(replies[1]!, numRe(2740), `2% of 137.000 is 2.740: ${replies[1]}`);
  assert.match(replies[2]!, numRe(2740), `2% of its price is 2.740: ${replies[2]}`);
  assert.ok(!FALLBACK_PROMISE.test(replies[2]!), `never the closing fallback: ${replies[2]}`);
});
