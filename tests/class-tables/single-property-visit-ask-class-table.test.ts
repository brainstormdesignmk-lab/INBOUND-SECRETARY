/**
 * CLASS single-property-visit-ask (the 10:17 runtime capture).
 *
 * The client asks when ONE property can be visited — by EB, "the 66", "66-от",
 * "it", "this one", "he", "the one I saw", "the one 66", or an explicit pair
 * "66 and 82". The property feed served the pair [82, 66]; the question names
 * EB 66 (or a deictic that resolves to the active/last-shown EB 66). The
 * resolved set is the named property, NOT the served pair, and the handler
 * continues the visit for the resolved set.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-single-property-visit-ask-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Property } from '../../src/data/properties';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, seedCards, makeClassHandler, numbersIn } from '../class-table-harness';

const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 82, id: 82, location: 'Центар', address: 'УЛ. Б 8', price: 141000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy' },
];

const rows = tableRows(loadTypoFile('single-property-visit-ask'));

// The served pair [82, 66], with EB 66 active/last shown — the exact context of
// the 10:17 capture. A deictic ("it", "this one", "he", "the one I saw") must
// resolve to EB 66; an explicit EB must resolve to that EB; an explicit pair
// resolves in the client's order.
function seedPairContext(s: ChatSession, eb = 66): void {
  seedCards(s, [82, 66]);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.propertyId = eb;
  s.slots.interestedPropertyId = eb;
  s.slots.askedEb = eb;
  s.slots.currentBatch = [82, 66];
  s.slots.presentedIds = [82, 66];
  s.slots.askedEbs = [82, 66];
  s.slots.describedEbs = [82, 66];
  s.slots.servedSet = [82, 66];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 82 },
    { type: 'property', propertyId: 66 },
  ];
  s.turnSeq = 7;
  s.pendingQuestions = [
    {
      id: 'q-stale-viewing',
      kind: 'viewing',
      action: 'book_visit',
      question: 'Посетата е за становите со Евидентни броеви 82 и 66. Дали сте согласни?',
      propertyIds: [82, 66],
      source: 'served_set',
      turnId: 6,
      expiresTurn: 16,
      expiresAt: Date.now() + 30 * 60_000,
    },
    {
      id: 'q-stale-remainder',
      kind: 'show_remainder',
      action: 'present_set',
      question: 'Има уште станови. Дали да ги покажам?',
      propertyIds: [88, 74],
      promisedSet: [88, 74],
      promisedAction: 'show_promised_set',
      source: 'promised_set',
      turnId: 6,
      expiresTurn: 16,
      expiresAt: Date.now() + 30 * 60_000,
    },
  ];
}

function expectedSet(variant: string): number[] {
  const nums = [...new Set(numbersIn(variant))];
  if (nums.length >= 2) return nums.slice(0, 2);
  if (nums.length === 1) return [nums[0]!];
  return [66];
}

test('single-property-visit-ask class table: the resolved set is the named property, never the served pair', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-single-visit', ROWS);
  const failures: string[] = [];
  const counterLines: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { counterLines.push(args.map(String).join(' ')); };
  try {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      counterLines.length = 0;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column matches the typed variant: ${label}`);
        const expectLang = row.bucket === 'english' ? 'English' : 'Macedonian';
        assert.equal(row.language, expectLang, `language column matches the bucket: ${label}`);
        const expected = expectedSet(row.variant);
        const { reply, s } = await h.run(seedPairContext, row.variant);
        const slotsAny = s.slots as any;
        assert.deepEqual(slotsAny.resolvedVisitSet, expected,
          `the resolved visit set is the named property: ${label} -> ${JSON.stringify(slotsAny.resolvedVisitSet)}`);
        assert.deepEqual(s.slots.visitEbs, expected,
          `the visit path carries the resolved set: ${label} -> ${JSON.stringify(s.slots.visitEbs)}`);
        assert.equal(s.slots.propertyId, expected[0],
          `the active property is the resolved subject: ${label}`);
        assert.ok(counterLines.some(l => l.includes('[single-property-visit] resolved:')),
          `the mechanism counter records the resolution: ${label} -> ${counterLines.join(' | ')}`);
        assert.ok(counterLines.some(l => l.includes('[single-property-visit] handler:')),
          `the mechanism counter records the handler subject: ${label} -> ${counterLines.join(' | ')}`);
        assert.ok(reply.length > 0, `the client gets an answer: ${label}`);
        if (expected.length === 1) {
          const eb = expected[0]!;
          const other = eb === 66 ? 82 : 66;
          assert.match(reply, new RegExp(`Евидентен број\\s+${eb}(?!\\d)`, 'u'),
            `the reply names the resolved EB ${eb}: ${label} -> ${reply.slice(0, 240)}`);
          assert.ok(!new RegExp(`(?<!\\d)${other}(?!\\d)`, 'u').test(reply),
            `the reply never names the other served-pair EB ${other}: ${label} -> ${reply.slice(0, 240)}`);
          assert.match(reply, /сопственик/iu, `the reply keeps the singular owner wording: ${label}`);
          assert.doesNotMatch(reply, /становите со Евидентни|Евидентни броеви/iu,
            `a single-property visit never uses the plural pair wording: ${label}`);
        } else {
          const [a, b] = expected;
          assert.match(reply, new RegExp(`Евидентни броеви\\s+${a}\\s+и\\s+${b}(?!\\d)`, 'u'),
            `the explicit pair reply keeps the client's order ${a} и ${b}: ${label} -> ${reply.slice(0, 240)}`);
        }
        const pendingIds = (s.pendingQuestions ?? []).flatMap(q => q.propertyIds);
        assert.ok(!pendingIds.includes(82) || expected.includes(82),
          `no stale served-pair pending question survives for a single EB 66: ${label} -> ${JSON.stringify(pendingIds)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('single-property-visit-ask replay [10:17]: «KOGA MOZE DA SE POSETI 66?» resolves EB 66, not the served pair', async () => {
  const h = makeClassHandler('single-visit-replay', ROWS);
  const { reply, s } = await h.run(seedPairContext, 'KOGA MOZE DA SE POSETI 66?');
  const slotsAny = s.slots as any;
  assert.deepEqual(slotsAny.resolvedVisitSet, [66], 'EB 66 is the resolved visit set');
  assert.deepEqual(s.slots.visitEbs, [66], 'the visit carries EB 66 only');
  assert.match(reply, /Евидентен број\s+66(?!\d)/u, `the reply names EB 66: ${reply}`);
  assert.ok(!/(?<!\d)82(?!\d)/u.test(reply), `the reply never names EB 82: ${reply}`);
  assert.doesNotMatch(reply, /становите со Евидентни|Евидентни броеви/iu,
    `the reply does not describe a pair: ${reply}`);
  assert.ok(!(s.pendingQuestions ?? []).some(q => q.kind === 'show_remainder' && q.propertyIds.includes(88)),
    'the stale interrupted-serve pending question is cleared');
});
