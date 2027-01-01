/**
 * CLASS — FEE-NAG DETERMINISTIC (the 09:08–09:09 capture).
 *
 * The client challenged the disclosed fee: «OD KADE OVA SEGA ?». The fee-nag
 * has a deterministic fee-ladder answer; the LLM is not needed. Every row is
 * structural form × lexicon variant × script × language × typo variant from
 * data/lexicon-fee-nag-deterministic-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { RESPONSE_BANK } from '../../src/data/responses';
import { detectFeeNag, isFeeTraffic } from '../../src/llm/deterministic';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('fee-nag-deterministic'));
const PERSUADE_BUY: string[] = RESPONSE_BANK['fee.persuade.1.buy'] ?? [];
const RULE_HOLD: string[] = RESPONSE_BANK['fee.rule.hold'] ?? [];
const CONTACT_RE = /Вашето име|име и презиме|телефонскиот број|телефонски број/iu;

function seedFeeDisclosed(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.feeDisclosed = true;
  s.slots.feeRejections = undefined;
  s.slots.viewingFeeAgreed = undefined;
}

const inPersuadePool = (reply: string): boolean =>
  PERSUADE_BUY.some(line => reply.includes(line)) || reply.includes(PERSUADE_BUY[0] ?? '\u0000');

test('fee-nag-deterministic class table: every generated variant is answered by the deterministic fee ladder, not the LLM', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-fee-nag-det');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedFeeDisclosed, row.variant);
        assert.ok(reply.trim().length > 0, `${label}: a reply is served`);
        assert.ok(inPersuadePool(reply), `${label}: rung 1 is the deterministic fee-ladder persuasion (not LLM prose): ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, CONTACT_RE, `${label}: a fee nag never moves to contact collection: ${reply.slice(0, 240)}`);
        assert.equal(s.slots.feeRejections, 1, `${label}: exactly one rung burned on the fee ladder`);
        assert.equal(s.state, 'closing', `${label}: the funnel stays on the fee question`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-nag-deterministic reported replay: «OD KADE OVA SEGA ?» → deterministic fee-ladder answer, not the LLM', async () => {
  const h = makeClassHandler('ct-fee-nag-det-replay');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const one = await h.run(seedFeeDisclosed, 'OD KADE OVA SEGA ?');
    assert.ok(inPersuadePool(one.reply), `the fee-ladder rung 1 answer: ${one.reply.slice(0, 240)}`);
    assert.doesNotMatch(one.reply, CONTACT_RE, 'not contact collection');
    assert.equal(one.s.slots.feeRejections, 1, 'one rung burned');
    assert.ok(logs.some(l => /\[fee-nag-deterministic\]/u.test(l)
      && /fee-nag resolved: the deterministic fee-nag answer; not the LLM/u.test(l)),
      `the fee-nag counter is logged: ${logs.join('\n')}`);
    logs.length = 0;
    const seq = await h.runSeq(seedFeeDisclosed, ['OD KADE OVA SEGA ?', 'OD KADE OVA ?']);
    assert.ok(inPersuadePool(seq.replies[0]!), `first nag = rung 1: ${seq.replies[0]}`);
    assert.ok(RULE_HOLD.some(line => seq.replies[1]!.includes(line)),
      `second nag = the agency rule, not the same copy again: ${seq.replies[1]}`);
    assert.equal(seq.s.slots.feeRejections, 2, 'each nag burns exactly one rung');
    // A strange reaction and a why-pay question are answered by the
    // deterministic fee ladder (the FailingLlm would throw if the LLM ran).
    for (const message of ['DRZI TOJ STAV, AMA CUDNO MI E', 'WHY DO I PAY FOR A VISIT', 'CUDNO MI E']) {
      logs.length = 0;
      const r = await h.run(seedFeeDisclosed, message);
      assert.ok(r.reply.trim().length > 0, `${message}: a reply is served`);
      assert.ok(r.reply.includes(PERSUADE_BUY[0] ?? '\u0000') || inPersuadePool(r.reply),
        `${message}: deterministic fee-ladder rung 1, not LLM prose: ${r.reply.slice(0, 240)}`);
      assert.doesNotMatch(r.reply, CONTACT_RE, `${message}: never contact collection`);
      assert.equal(r.s.slots.feeRejections, 1, `${message}: exactly one rung burned`);
      assert.ok(logs.some(l => /the deterministic fee-nag answer/u.test(l)),
        `${message}: the deterministic fee-nag answer is logged: ${logs.join('\n')}`);
    }
  } finally {
    console.log = origLog;
  }
});

test('fee-nag-deterministic reported replay: «OD KADE SEGA OVAA GLUPOST» burns one rung, never a property listing', async () => {
  const message = 'OD KADE SEGA OVAA GLUPOST';
  assert.equal(detectFeeNag(message), true, 'the dismissal challenge is fee resistance');
  assert.equal(isFeeTraffic(message), true, 'the challenge is fee traffic, not a place question');
  // Structural sibling: a different dismissal noun the lexicon does not carry.
  assert.equal(detectFeeNag('OD KADE SEGA OVAA BESMISLICA'), true, 'the productive source-challenge grammar fires');
  assert.equal(isFeeTraffic('OD KADE SEGA OVAA BESMISLICA'), true, 'unseen dismissal wording is fee traffic');

  const h = makeClassHandler('ct-fee-nag-glupost');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const r = await h.run(seedFeeDisclosed, message);
    assert.ok(inPersuadePool(r.reply), `rung 1 fee-ladder answer: ${r.reply.slice(0, 240)}`);
    assert.doesNotMatch(r.reply, CONTACT_RE, 'never contact collection');
    assert.doesNotMatch(r.reply, /Евидентен број/u, 'never a property listing');
    assert.equal(r.s.slots.feeRejections, 1, 'exactly one rung burned');
    assert.equal(r.s.state, 'closing', 'the funnel stays on the fee question');
    assert.ok(logs.some(l => /FEE_PUSH:fast|deterministic fee-nag answer/u.test(l)),
      `the fee lane is logged: ${logs.join('\n')}`);
  } finally {
    console.log = origLog;
  }
});
