/**
 * CLASS — ONE MORE TO SERVE (the [10:51] capture).
 *
 * Lina served EB 88 and EB 82 and offered the one remaining flat EB 75. The
 * client answered «ДАЈ ДА ГО ВИДАМ И ТРЕТИОТ» and got the two-question
 * clarification instead of the third flat. The offered third one must be
 * served as one card — never the ambiguous clarification, never «следните две».
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-one-more-to-serve-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

const THIRD_ROWS: Property[] = [
  { eb: 88, id: 88, location: 'Аеродром', address: 'Јане Сандански 25', price: 133000, bedrooms: 3, sqm: 68, size: '68 м²', service: 'buy', lat: 41.9884, lon: 21.4633 },
  { eb: 82, id: 82, location: 'Аеродром', address: 'Јане Сандански 35', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy', lat: 41.9882, lon: 21.4665 },
  { eb: 75, id: 75, location: 'Аеродром', address: 'Јане Сандански 10', price: 128000, bedrooms: 3, sqm: 65, size: '65 м²', service: 'buy', lat: 41.9880, lon: 21.4640 },
];

const ALL = [88, 82, 75];
const rows = tableRows(loadTypoFile('one-more-to-serve'));
const CLARIFY_RE = /Да разбирам|следните\s+(?:две|два)/iu;

function seedOneOffered(s: ChatSession): void {
  const expiresAt = Date.now() + 30 * 60_000;
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Аеродром';
  s.slots.currentBatch = [88, 82];
  s.slots.presentedIds = [88, 82];
  s.slots.askedEbs = [88, 82];
  s.slots.describedEbs = [88, 82];
  s.slots.servedSet = [88, 82];
  s.slots.propertyHistory = [88, 82];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 88 },
    { type: 'property', propertyId: 82 },
  ];
  s.slots.ladderQueue = [75];
  s.slots.moreOfferPending = [75];
  s.slots.batchRemainder = {
    n: 1, ids: [88, 82], noun: 'стан', plural: 'станови', pronoun: 'го', queue: [75],
  };
  s.turnSeq = 6;
  s.pendingActionProposal = {
    action: 'present_set',
    question: 'Има уште 1 стан кој одговара на Вашите барања. Дали би сакале да Ви го покажам?',
    chatId: s.chatId,
    turnId: 5,
    expiresTurn: 12,
    expiresAt,
    propertyIds: [75],
    promisedSet: [75],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
  s.pendingQuestions = [
    {
      id: 'q-5-viewing', kind: 'viewing', action: 'present_set',
      question: 'Дали сакате да закажеме посета за овие станови?',
      propertyIds: [88, 82], source: 'served_set',
      turnId: 5, expiresTurn: 12, expiresAt,
    },
    {
      id: 'q-5-remainder', kind: 'show_remainder', action: 'present_set',
      question: 'Има уште 1 стан кој одговара на Вашите барања. Дали би сакале да Ви го покажам?',
      propertyIds: [75], promisedSet: [75], promisedAction: 'show_promised_set', source: 'promised_set',
      turnId: 5, expiresTurn: 12, expiresAt,
    },
  ];
}

test('one-more-to-serve class table: every row serves the one remaining offered flat', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-one-more', THIRD_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedOneOffered, row.variant);
        assert.deepEqual(ebsIn(reply), [75],
          `the offered third flat is served as one card for ${label}: ${reply.slice(0, 300)}`);
        assert.deepEqual(s.slots.currentBatch, [75],
          `the served batch is the third flat for ${label}: ${JSON.stringify(s.slots.currentBatch)}`);
        assert.deepEqual([...(s.slots.servedSet ?? [])].sort((a, b) => a - b), [...ALL].sort((a, b) => a - b),
          `servedSet keeps all three flats for ${label}: ${JSON.stringify(s.slots.servedSet)}`);
        assert.notEqual(s.pendingActionProposal?.promisedAction, 'show_promised_set',
          `the remainder offer is consumed for ${label}: ${JSON.stringify(s.pendingActionProposal)}`);
        assert.equal(s.pendingActionProposal?.action, 'present_set',
          `the new one-card presentation is the live proposal for ${label}: ${JSON.stringify(s.pendingActionProposal)}`);
        assert.doesNotMatch(reply, CLARIFY_RE,
          `never the ambiguous clarification for ${label}: ${reply.slice(0, 300)}`);
        assert.match(reply, /тој еден што остана|уште еден|преостанат|третиот/iu,
          `the reply names the one remaining flat for ${label}: ${reply.slice(0, 260)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('one-more-to-serve reported replay: «ДАЈ ДА ГО ВИДАМ И ТРЕТИОТ» serves EB 75, not «следните две»', async () => {
  const h = makeClassHandler('ct-one-more-replay', THIRD_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedOneOffered, 'ДАЈ ДА ГО ВИДАМ И ТРЕТИОТ');
    assert.deepEqual(ebsIn(reply), [75], `the third flat is on the table: ${reply.slice(0, 300)}`);
    assert.deepEqual(s.slots.currentBatch, [75], `currentBatch is EB 75: ${JSON.stringify(s.slots.currentBatch)}`);
    assert.doesNotMatch(reply, CLARIFY_RE, `never the clarification: ${reply.slice(0, 300)}`);
    assert.match(reply, /тој еден што остана|уште еден|преостанат|третиот/iu,
      `the reply is count-aware: ${reply.slice(0, 260)}`);
    assert.notEqual(s.pendingActionProposal?.promisedAction, 'show_promised_set', 'the old remainder offer is consumed');
    assert.equal(s.pendingActionProposal?.action, 'present_set', 'the one-card presentation is the live proposal');
  } finally {
    console.log = origLog;
  }
});
