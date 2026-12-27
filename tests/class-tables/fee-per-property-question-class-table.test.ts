/**
 * CLASS — FEE-PER-PROPERTY QUESTION (the [22:15] capture).
 *
 * After the visit-fee ladder reached rung 3 (`feeRejections = 3`), the client
 * asked the neutral arithmetic question «DALI ZA SEKOJ STAN TREBA 500 DEN ZA
 * POSETA ?». The handler climbed to rung 4 and queued the chat (the graceful
 * close) instead of answering the per-property arithmetic.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-fee-per-property-question-typos.json. The fee
 * context is at rung 3; the answer must be the per-property rule (buy 500
 * denars / 10 EUR, rent 300 denars / 5 EUR), the rung counter must stay at 3,
 * and the chat must stay open in closing — never queued and never the graceful
 * close.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, POOL } from '../class-table-harness';
import { detectFeePerPropertyAsk } from '../../src/llm/deterministic';

const rows = tableRows(loadTypoFile('fee-per-property-question'));
const STRUCTURAL_FORMS = [
  'buy_per_flat_question', 'rent_per_flat_question',
  'per_property_question', 'per_visit_or_flat',
];

function seedRung3(service: 'buy' | 'rent'): (s: ChatSession) => void {
  return (s: ChatSession) => {
    s.state = 'closing';
    s.slots.service = service;
    s.slots.location = 'Центар';
    s.slots.feeDisclosed = true;
    s.slots.feeRejections = 3;
    s.slots.visitWanted = true;
    s.slots.visitEbs = [74];
    s.slots.propertyId = 74;
    s.slots.interestedPropertyId = 74;
    s.slots.askedEb = 74;
    s.slots.presentedIds = [74];
    s.slots.currentBatch = [74];
    s.slots.servedSet = [74];
    s.slots.lastServedEntities = [{ type: 'property', propertyId: 74 }];
    s.turnSeq = 7;
  };
}

function expectedService(form: string): 'buy' | 'rent' {
  return form === 'rent_per_flat_question' ? 'rent' : 'buy';
}

test('fee-per-property-question class table: every row answers the arithmetic at rung 3 without climbing or queuing', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const file = loadTypoFile('fee-per-property-question');
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of STRUCTURAL_FORMS) {
      assert.ok((file.variants[bucket]?.[form]?.length ?? 0) > 0, `rows exist for ${bucket}/${form}`);
    }
  }
  const h = makeClassHandler('ct-fee-per-property-question', POOL);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        assert.equal(detectFeePerPropertyAsk(row.variant), true, `detector owns the row for ${label}`);
        const service = expectedService(row.form);
        const { reply, s } = await h.run(seedRung3(service), row.variant);
        if (service === 'rent') {
          assert.match(reply, /(?<!\d)300(?!\d)/u, `the rent per-property rate is stated for ${label}: ${reply.slice(0, 260)}`);
          assert.match(reply, /5 евра/u, `the rent EUR rate is stated for ${label}: ${reply.slice(0, 260)}`);
        } else {
          assert.match(reply, /(?<!\d)500(?!\d)/u, `the buy per-property rate is stated for ${label}: ${reply.slice(0, 260)}`);
          assert.match(reply, /10 евра/u, `the buy EUR rate is stated for ${label}: ${reply.slice(0, 260)}`);
          assert.match(reply, /0%/u, `the 0% buyer commission is stated for ${label}: ${reply.slice(0, 260)}`);
        }
        assert.match(reply, /за секое разгледување|по недвижност/u,
          `the per-property rule is stated for ${label}: ${reply.slice(0, 260)}`);
        assert.match(reply, /[?？]/u, `the answer still asks for agreement for ${label}: ${reply.slice(0, 260)}`);
        assert.equal(s.slots.feeRejections, 3, `rung 3 is preserved for ${label}: ${reply.slice(0, 220)}`);
        assert.equal(s.state, 'closing', `the chat stays open for ${label}: ${reply.slice(0, 220)}`);
        assert.doesNotMatch(reply, /Ќе ги имам во предвид|пријатен ден|Разбирам\./iu,
          `never the graceful close for ${label}: ${reply.slice(0, 220)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-per-property-question reported replay: the [22:15] question answers 500/10/0% and does not queue', async () => {
  const h = makeClassHandler('ct-fee-per-property-replay', POOL);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(
      seedRung3('buy'),
      'DALI ZA SEKOJ STAN TREBA 500 DEN ZA POSETA ?',
    );
    assert.match(reply, /(?<!\d)500(?!\d)/u, `the 500-denar per-property rate: ${reply.slice(0, 260)}`);
    assert.match(reply, /10 евра/u, `the 10-EUR rate: ${reply.slice(0, 260)}`);
    assert.match(reply, /0%/u, `the 0% buyer commission: ${reply.slice(0, 260)}`);
    assert.match(reply, /за секое разгледување|по недвижност/u, `the per-property rule: ${reply.slice(0, 260)}`);
    assert.equal(s.slots.feeRejections, 3, 'the neutral arithmetic question burns no rung');
    assert.equal(s.state, 'closing', 'the chat is not queued');
    assert.doesNotMatch(reply, /Ќе ги имам во предвид|пријатен ден|Разбирам\./iu,
      `never the graceful close: ${reply.slice(0, 220)}`);
  } finally {
    console.log = origLog;
  }
});
