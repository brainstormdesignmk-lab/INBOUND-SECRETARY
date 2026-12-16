import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, loadTypoFile, tableRows } from './class-table-harness';
import { detectFeeAcceptance, extractNamedEbs } from '../src/llm/deterministic';

const file = loadTypoFile('fee-acceptance');
const rows = tableRows(file);

test('fee-acceptance class table: acceptance and booking forms cover the lexicon', () => {
  assert.ok(rows.length >= 50, `expected >=50 generated rows, got ${rows.length}`);
  for (const r of rows) {
    if (r.form === 'acceptance_bare' || r.form === 'acceptance_plus_booking') {
      assert.equal(detectFeeAcceptance(r.variant), true, `acceptance must fire: ${r.variant}`);
    }
    if (/63/.test(r.variant) && /89/.test(r.variant)) {
      assert.deepEqual(extractNamedEbs(r.variant).slice(0, 2), [63, 89], `EB set parse: ${r.variant}`);
    }
  }
});

test('fee-acceptance class table: all generated rows accept and book without a fee pitch', async () => {
  const { run } = makeClassHandler('fee-acceptance');
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try {
    for (const r of rows) {
      if (!/63/.test(r.variant) || !/89/.test(r.variant)) continue;
      if (r.form === 'booking_requests' || r.form === 'eb_sets') continue;
      const { reply, s } = await run(seed => {
        seed.state = 'closing';
        seed.slots.feeDisclosed = true;
        seed.slots.viewingFeeAgreed = false;
        seed.slots.feeRejections = 1;
        seed.slots.propertyId = 63;
        seed.slots.visitEbs = [63, 89];
        seed.slots.presentedIds = [63, 89];
      }, r.variant);
      assert.doesNotMatch(reply, /500 денари|единствен трошок|отворени повторно|Го разбирам Вашиот став/iu,
        `no fee pitch on acceptance (${r.variant}): ${reply}`);
      assert.match(reply, /63|89/iu, `booking answer names the resolved EBs (${r.variant}): ${reply}`);
      assert.match(reply, /час|термин|посет/iu, `booking answer schedules (${r.variant}): ${reply}`);
      assert.equal(s.slots.viewingFeeAgreed, true, `viewingFeeAgreed (${r.variant})`);
      assert.deepEqual((s.slots.visitEbs ?? []).slice(0, 2), [63, 89], `visitEbs (${r.variant})`);
      assert.equal(s.slots.feeRejections, 1, `fee rung must not burn on acceptance (${r.variant})`);
      assert.equal(s.state, 'visit_scheduling', `booking state (${r.variant})`);
      assert.ok(logs.some(l => l.includes('[fee-acceptance] acceptance recognized')), 'mechanism log');
      assert.ok(logs.some(l => l.includes('[fee-acceptance] booking handler resolved set: {63, 89}')), 'resolved-set log');
      assert.ok(logs.some(l => l.includes('fee pitch not served on acceptance')), 'pitch log');
    }
  } finally {
    console.log = orig;
  }
});

test('fee-acceptance class table: the 13:36 replay resolves 63 and 89', async () => {
  const { run } = makeClassHandler('fee-acceptance-1336');
  const { reply, s } = await run(seed => {
    seed.state = 'closing';
    seed.slots.feeDisclosed = true;
    seed.slots.propertyId = 63;
    seed.slots.visitEbs = [63, 89];
    seed.slots.presentedIds = [63, 89];
  }, 'DOBRO KOGA MOZE DA GI VIDAM 63 I 89 ?');
  assert.equal(s.slots.viewingFeeAgreed, true);
  assert.deepEqual(s.slots.visitEbs, [63, 89]);
  assert.equal(s.state, 'visit_scheduling');
  assert.doesNotMatch(reply, /500 денари|единствен трошок|Го разбирам Вашиот став/iu, reply);
  assert.match(reply, /63/u);
  assert.match(reply, /89/u);
});
