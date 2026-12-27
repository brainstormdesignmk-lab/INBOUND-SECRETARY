/**
 * CLASS — «THE NEXT TWO» WHEN THERE IS ONLY ONE (the [10:37] capture, row 844).
 *
 * Lina served EB 42 and EB 59 and offered ONE remaining flat EB 57. The
 * client's ambiguous short answer «DA» was answered «… или да ги покажам
 * следните две?» — a pair that did not exist. The clarification must be
 * count-aware: for one remaining flat it asks about that one, never «двете».
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-the-next-two-when-there-is-one-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

const REMAINDER_ROWS: Property[] = [
  { eb: 42, id: 42, location: 'Центар', address: 'Центар', price: 1000, bedrooms: 0, sqm: 126, size: '126 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 59, id: 59, location: 'Центар', address: 'Центар', price: 950, bedrooms: 0, sqm: 105, size: '105 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 57, id: 57, location: 'Центар', address: 'Строг Центар', price: 1000, bedrooms: 0, sqm: 95, size: '95 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
];

const rows = tableRows(loadTypoFile('the-next-two-when-there-is-one'));
const PAIR_RE = /следните\s+(?:две|два)|(?<![\p{L}])(?:две|два|двете|двата)(?![\p{L}])/iu;

function seedOneRemainder(s: ChatSession): void {
  const expiresAt = Date.now() + 30 * 60_000;
  s.state = 'presentation';
  s.slots.service = 'rent';
  s.slots.business = true;
  s.slots.location = 'Центар';
  s.slots.currentBatch = [42, 59];
  s.slots.presentedIds = [42, 59];
  s.slots.askedEbs = [42, 59];
  s.slots.describedEbs = [42, 59];
  s.slots.servedSet = [42, 59];
  s.slots.propertyHistory = [42, 59];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 42 },
    { type: 'property', propertyId: 59 },
  ];
  s.slots.ladderQueue = [57];
  s.slots.moreOfferPending = [57];
  s.slots.batchRemainder = {
    n: 1, ids: [42, 59], noun: 'деловен простор', plural: 'деловни простори', pronoun: 'го', queue: [57],
  };
  s.turnSeq = 5;
  s.pendingActionProposal = {
    action: 'present_set',
    question: 'Има уште 1 деловен простор кој одговара на Вашите барања. Дали би сакале да Ви го покажам?',
    chatId: s.chatId,
    turnId: 4,
    expiresTurn: 12,
    expiresAt,
    propertyIds: [57],
    promisedSet: [57],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
  s.pendingQuestions = [
    {
      id: 'q-4-viewing', kind: 'viewing', action: 'present_set',
      question: 'Дали сакате да закажеме посета за овие деловни простори?',
      propertyIds: [42, 59], source: 'served_set',
      turnId: 4, expiresTurn: 12, expiresAt,
    },
    {
      id: 'q-4-remainder', kind: 'show_remainder', action: 'present_set',
      question: 'Има уште 1 деловен простор кој одговара на Вашите барања. Дали би сакале да Ви го покажам?',
      propertyIds: [57], promisedSet: [57], promisedAction: 'show_promised_set', source: 'promised_set',
      turnId: 4, expiresTurn: 12, expiresAt,
    },
  ];
}

function assertCountAwareClarification(reply: string, label: string): void {
  assert.ok(reply.trim().length > 0, `non-empty clarification for ${label}`);
  assert.equal((reply.match(/\?/gu) ?? []).length, 1,
    `exactly one clarification question for ${label}: ${reply}`);
  assert.match(reply, /посет|разгледувањ|закаж/iu,
    `the clarification names the viewing alternative for ${label}: ${reply}`);
  assert.match(reply, /покажам|видите/iu,
    `the clarification names the show alternative for ${label}: ${reply}`);
  assert.match(reply, /еден|една|едно|третиот/iu,
    `the clarification names the ONE remaining property for ${label}: ${reply}`);
  assert.doesNotMatch(reply, PAIR_RE,
    `the clarification never promises a pair when one remains for ${label}: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број/u,
    `the clarification serves no cards for ${label}: ${reply}`);
}

test('the-next-two-when-there-is-one class table: every ambiguous answer with one remainder asks about the one, never the pair', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-next-two-one', REMAINDER_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedOneRemainder, row.variant);
        assertCountAwareClarification(reply, label);
        assert.equal(s.state, 'presentation', `state preserved for ${label}`);
        assert.equal(s.pendingQuestions?.length, 2, `both pending questions preserved for ${label}`);
        assert.deepEqual(s.slots.servedSet, [42, 59], `no card served for ${label}`);
        assert.equal(ebsIn(reply).length, 0, `no card in reply for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('the-next-two-when-there-is-one negative: refusing one remaining offer never says «следните станови»', async () => {
  const h = makeClassHandler('ct-next-two-one-neg', REMAINDER_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seed => {
      seedOneRemainder(seed);
      // One pending remainder offer only: the client's «не» declines that one.
      seed.pendingQuestions = seed.pendingQuestions?.filter(q => q.kind === 'show_remainder');
    }, 'НЕ');
    assert.match(reply, /еден што остана/u, `the refusal names the single remaining flat: ${reply}`);
    assert.doesNotMatch(reply, PAIR_RE, `never the pair wording for one remaining offer: ${reply}`);
    assert.equal(s.pendingQuestions, undefined, 'the one remaining offer is declined');
    assert.equal(s.pendingActionProposal, undefined, 'the one remaining offer proposal is cleared');
  } finally {
    console.log = origLog;
  }
});

test('the-next-two-when-there-is-one reported replay: the [10:37] «DA» with one remainder asks about that one', async () => {
  const h = makeClassHandler('ct-next-two-one-replay', REMAINDER_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedOneRemainder, 'DA');
    assertCountAwareClarification(reply, 'reported DA');
    assert.equal(s.pendingQuestions?.length, 2, 'the clarification preserves both pending questions');
    assert.equal(s.state, 'presentation', 'the state is preserved');
  } finally {
    console.log = origLog;
  }
});
