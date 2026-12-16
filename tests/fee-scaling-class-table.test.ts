/**
 * THE FEE-SCALING / FEE-ARITHMETIC CLASS TABLE.
 *
 * Confirmed agency policy (AGENTS.md §2 + src/llm/prompts.ts buildFeePerProperty
 * + the fee handlers): the viewing fee is PER PROPERTY, not per visit —
 *   500 denars (10 EUR) for a BUY viewing, 300 denars (5 EUR) for a RENT viewing;
 *   the buyer pays 0% agency commission.
 * So N flats = N × 500 denars (buy): 2=1.000, 3=1.500, 4=2.000, 5=2.500,
 * 10=5.000, 20=10.000. There is no cap or discount in the policy.
 *
 * Every row starts with the fee already on the table and a STALE landmark
 * anchor from an earlier turn ("Трговски центар Капитол"). The expected
 * resolution is the fee-arithmetic answer — never a place answer about the
 * stale anchor, and the stale anchor is cleared when the fee topic is handled.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadTypoFile, tableRows, makeClassHandler, detectScriptOf,
} from './class-table-harness';
import type { ChatSession } from '../src/fsm/session';
import * as det from '../src/llm/deterministic';
import {
  detectFeePerPropertyAsk, feeArithmeticCount, detectWhereIs,
  isWhereLandmarkQuestion, isFeeTraffic,
} from '../src/llm/deterministic';

const file = loadTypoFile('fee-scaling');
const rows = tableRows(file);

const STRUCTURAL_FORMS = [
  'if_i_look_at_n_flats', 'n_flats_total', 'how_much_for_n_flats',
  'n_times_fee', 'for_n_flats_how_much', 'each_flat', 'per_flat',
  'per_visit', 'for_the_visit', 'n_visits',
];

const WORD_COUNTS: Record<string, number> = {
  два: 2, две: 2, двата: 2, двете: 2, dva: 2, dve: 2, dvata: 2, dvete: 2,
  two: 2, both: 2,
  три: 3, трите: 3, tri: 3, trite: 3, three: 3,
  четири: 4, четирите: 4, chetiri: 4, chetirite: 4, four: 4,
  пет: 5, петте: 5, pet: 5, pette: 5, five: 5,
  десет: 10, десетте: 10, deset: 10, desette: 10, ten: 10,
  дваесет: 20, дваесетте: 20, dvaeset: 20, dvaesette: 20, twenty: 20,
};
const COMPACT_WORD_COUNTS: Array<[string, number]> = Object.entries(WORD_COUNTS)
  .sort((a, b) => b[0].length - a[0].length);

/** Independent expected count (not the product predicate under test). */
function expectedCountOf(variant: string): number | undefined {
  const low = variant.toLowerCase();
  const digit = low.match(/(?<![\d.,])(2|3|4|5|10|20)(?![\d.,])/u);
  if (digit) return Number(digit[1]);
  const tokens = low.replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean);
  for (const token of tokens) {
    if (WORD_COUNTS[token] !== undefined) return WORD_COUNTS[token];
  }
  // Fused spacing typo: "ifilookattenflats" / "акоразгледамдесетстана".
  const compact = low.replace(/[^\p{L}\p{N}]+/gu, '');
  for (const [word, value] of COMPACT_WORD_COUNTS) {
    if (compact.includes(word)) return value;
  }
  return undefined;
}

function totalRe(total: number): RegExp {
  const sep = String(total).replace(/\B(?=(\d{3})+(?!\d))/g, '[.,\\s\\u00a0]?');
  return new RegExp(`(?<!\\d)${sep}(?!\\d)`, 'u');
}

/** The live pre-bug state: fee context + the stale Capitol landmark cluster. */
function seedFeeContext(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.location = 'Аеродром';
  s.slots.sqm = 50;
  s.slots.bedrooms = 2;
  s.slots.budget = '130000';
  s.slots.presentedIds = [74, 78, 84];
  s.slots.currentBatch = [];
  s.slots.poiAnchor = 'Трговски центар Капитол';
  s.slots.poiArea = 'Аеродром';
  s.slots.poiNearestM = 831;
  s.slots.poiNearestId = 84;
  s.slots.poiNearestEb = 84;
  s.slots.compareEbs = [84, 74, 78];
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.visitWanted = true;
  s.slots.visitEbs = [78, 84];
  s.slots.pairNearMiss = { name: 'Трговски центар Капитол', eb: 84, d: 831, noun: 'двособен стан' };
  s.slots.pairNearMissSaid = true;
  s.slots.feeDisclosed = true;
}

function checkFeeReply(label: string, variant: string, reply: string, s: ChatSession, expectedRejections = 0): void {
  const count = expectedCountOf(variant);
  const total = count && count > 1 ? count * 500 : undefined;
  assert.match(reply, /(?<!\d)500(?!\d)/u, `the 500-denar per-property rate is stated: ${label} → ${reply.slice(0, 260)}`);
  assert.match(reply, /(?:за секое разгледување|по недвижност|секој стан|секоја посета)/iu,
    `the per-property rule is stated: ${label} → ${reply.slice(0, 260)}`);
  assert.match(reply, /0%/u, `the 0% buyer commission is stated: ${label} → ${reply.slice(0, 260)}`);
  if (total !== undefined) {
    assert.match(reply, totalRe(total),
      `total ${total} for count ${count} is stated: ${label} → ${reply.slice(0, 260)}`);
  }
  assert.doesNotMatch(reply, /Капитол|Capitol|Трговски центар|830\s*m|најблиску што имам|немам ништо/iu,
    `no place answer about the stale anchor: ${label} → ${reply.slice(0, 260)}`);
  assert.equal(s.slots.poiAnchor, undefined, `stale poiAnchor cleared: ${label}`);
  assert.equal(s.slots.poiArea, undefined, `stale poiArea cleared: ${label}`);
  assert.equal(s.slots.pairNearMiss, undefined, `stale pairNearMiss cleared: ${label}`);
  assert.equal(s.slots.budget, '130000', `fee arithmetic does not overwrite the budget: ${label}`);
  assert.equal(s.slots.bedrooms, 2, `fee arithmetic does not overwrite bedrooms: ${label}`);
  // The class-table rows start with no rung burned; the 13:25 replay already
  // burned rung 1 on the pushback turn before the arithmetic turn, and asserts
  // the arithmetic itself adds NONE (expectedRejections = 1 passes through).
  assert.equal(s.slots.feeRejections ?? 0, expectedRejections, `arithmetic burns no fee rung: ${label}`);
  assert.equal(s.state, 'closing', `fee context stays closing: ${label}`);
}

test('fee-scaling class: forms, rules, numbers and amounts are covered', () => {
  assert.equal(file.class, 'fee-scaling');
  assert.deepEqual(Object.keys(file.variants).sort(), ['cyrillic', 'english', 'latin']);
  // The generated table has every structural form in every script/language.
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of STRUCTURAL_FORMS) {
      assert.ok((file.variants[bucket]?.[form]?.length ?? 0) > 0, `rows exist for ${bucket}/${form}`);
    }
  }
  for (const rule of ['canonical', 'translit_standard', 'translit_ambiguous', 'latin_to_cyrillic',
    'diacritic_omission', 'case', 'spacing', 'punctuation', 'misspelling', 'numeral', 'colloquial']) {
    assert.ok(rows.some(r => r.rules.includes(rule)), `class table covers typo rule ${rule}`);
  }
  const counts = new Set<number>();
  const amounts = new Set<number>();
  for (const row of rows) {
    const c = expectedCountOf(row.variant);
    if (c !== undefined) counts.add(c);
    for (const n of row.variant.match(/\d+(?:[.,]\d+)?/gu) ?? []) {
      const v = Number(n.replace(',', ''));
      if ([500, 1000, 2500, 5000, 10000, 1500, 2000].includes(v)) amounts.add(v);
    }
  }
  for (const n of [2, 3, 4, 5, 10, 20]) assert.ok(counts.has(n), `class table covers number ${n}`);
  for (const a of [500, 1000, 2500, 5000, 10000]) assert.ok(amounts.has(a), `class table covers amount ${a}`);
  const reported = rows.find(r => r.variant.replace(/\s+/gu, ' ').trim().toUpperCase()
    === 'АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?');
  assert.ok(reported, 'the reported 13:25 row is one row of the class table');
  assert.equal(expectedCountOf(reported!.variant), 10);
});

test('fee-scaling class table: every row serves the fee-arithmetic answer and clears the stale anchor', async () => {
  const h = makeClassHandler('ct-fee-scale');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      assert.equal(detectWhereIs(row.variant), undefined, `place lane stood down on ${label}`);
      assert.equal(isWhereLandmarkQuestion(row.variant), false, `landmark lane stood down on ${label}`);
      const { reply, s } = await h.run(seedFeeContext, row.variant);
      checkFeeReply(label, row.variant, reply, s);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-scaling predicate pins: class forms match, pinned non-fee shapes stay out', () => {
  const scaling = [
    'АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?',
    'ако посетам десет стана', 'колку за 10 станови', '10 × 500',
    'за 10 станови колку', '10 flats 5000', 'if i look at ten flats',
    '500 per flat', '500 по стан', 'each flat 500', '500 for the visit',
    '500 за посетата', '10 visits 5000', '500 за секоја посета',
  ];
  for (const t of scaling) {
    assert.equal(detectFeePerPropertyAsk(t), true, `fee-scaling grammar missed: ${t}`);
    assert.equal(isFeeTraffic(t), true, `fee traffic missed: ${t}`);
    assert.equal(detectWhereIs(t), undefined, `place lane did not stand down: ${t}`);
    assert.equal(isWhereLandmarkQuestion(t), false, `landmark lane did not stand down: ${t}`);
  }
  const nonFee = [
    'KOLKU E CENATA ZA 3 STANA ?', '1000 kvadrata za dva stana',
    'do 1000 evra za stan', 'za 500 stan', '500 evra po stan',
    'za sekoj stan 1000 evra', '20 evra po kvadrat',
    'nekoj stan po 1500 denari', '500 denari?',
    'SKAPO E TOA . ZA SEKOJ STAN PO 300DEN',
    'koja e podobra vrednost megu dvete ?',
  ];
  for (const t of nonFee) {
    assert.equal(detectFeePerPropertyAsk(t), false, `property/complaint shape pulled into fee arithmetic: ${t}`);
  }
  assert.equal(feeArithmeticCount('АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?'), 10);
  assert.equal(feeArithmeticCount('20 visits 10000'), 20);
  assert.equal(feeArithmeticCount('if i look at ten flats'), 10);
  assert.equal(feeArithmeticCount('АКО ПОСЕТАМ 82 ?'), undefined);
  assert.equal(typeof (det as Record<string, unknown>).detectFeeScalingAsk, 'function',
    'the named fee-scaling predicate exists');
});

test('13:25 replay: fee pushback then "АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?" serves 5.000 and clears Capitol', async () => {
  const h = makeClassHandler('ct-fee-replay');
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(' ');
    if (line.includes('[fee-scaling]')) logs.push(line);
    orig(...args);
  };
  let replies: string[];
  let s: ChatSession;
  try {
    const out = await h.runSeq(seed => {
      seedFeeContext(seed);
      // The live pre-turn state at 13:25: the fee was disclosed, the fee
      // question stood at closing, and no rung had burned before turn N.
      seed.slots.viewingFeeAgreed = undefined;
      seed.slots.feeDisclosed = true;
      seed.slots.feeRejections = undefined;
    }, ['НЕ ГО ОЧЕКУВАВ ОВА ОД ВАС', 'АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?']);
    replies = out.replies;
    s = out.s;
  } finally {
    console.log = orig;
  }
  assert.ok(replies[0], 'turn N must answer');
  assert.equal(s.slots.feeRejections, 1, 'turn N (the pushback) burns rung 1');
  checkFeeReply('13:25 replay', 'АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?', replies[1]!, s, 1);
  assert.equal(s.slots.feeRejections, 1, 'the arithmetic turn does not add another rung');
  assert.match(replies[1]!, totalRe(5000), `the reported arithmetic gives 5.000: ${replies[1]}`);
  assert.ok(logs.some(l => l.includes('predicate matched')), `mechanism log: predicate matched (${logs.join(' | ')})`);
  assert.ok(logs.some(l => l.includes('place lane stood down')), `mechanism log: place lane stood down (${logs.join(' | ')})`);
  assert.ok(logs.some(l => l.includes("stale anchor 'Трговски центар Капитол' cleared on fee topic")),
    `mechanism log: stale anchor cleared (${logs.join(' | ')})`);
});
