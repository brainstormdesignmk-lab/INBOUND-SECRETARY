import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, loadTypoFile, tableRows } from './class-table-harness';
import { parseBareNumber, resolveBareAnswer } from '../src/llm/bareNumber';

const file = loadTypoFile('bare-numbers');
const rows = tableRows(file);

test('bare-numbers class table: parse and context resolution cover all rows', () => {
  assert.ok(rows.length >= 50, `expected >=50 generated rows, got ${rows.length}`);
  for (const r of rows) {
    assert.notEqual(parseBareNumber(r.variant), undefined, `bare parse: ${r.variant}`);
    if (r.form === 'visit_time_bare') {
      const res = resolveBareAnswer(r.variant, 'visit_time');
      assert.ok(res, `visit_time resolution: ${r.variant}`);
      assert.match(res!.value, /^\d{2}:00$/, `clock shape (${r.variant}): ${res!.value}`);
    } else {
      const res = resolveBareAnswer(r.variant, 'budget');
      assert.ok(res && /^\d+$/.test(res.value), `budget resolution: ${r.variant}`);
    }
  }
});

test('bare-numbers class table: every visit-time variant answers the hour question and never re-asks', async () => {
  const { run } = makeClassHandler('bare-numbers');
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try {
    for (const r of rows) {
      if (r.form !== 'visit_time_bare') continue;
      const { reply, s } = await run(seed => {
        seed.state = 'visit_scheduling';
        seed.slots.visitWanted = true;
        seed.slots.visitDayChoice = 'same';
        seed.slots.visitEbs = [63, 89];
        seed.slots.propertyId = 63;
        seed.pendingQuestion = { action: 'visit_time', question: 'Во колку часот точно?' };
      }, r.variant);
      assert.doesNotMatch(reply, /Во колку часот/iu, `must not re-ask hour (${r.variant}): ${reply}`);
      assert.match(reply, /18:00/u, `resolved 6 → 18:00 (${r.variant}): ${reply}`);
      assert.equal(s.slots.visitTime, '18:00', `visitTime (${r.variant})`);
      assert.equal(s.pendingQuestion, undefined, `pending cleared (${r.variant})`);
      assert.equal(s.state, 'owner_checking', `owner check state (${r.variant})`);
      assert.ok(logs.some(l => l.includes('[bare-number] pending action=visit_time')), 'mechanism log');
      assert.ok(logs.some(l => l.includes('visitTime=18:00 state=owner_checking')), 'slot log');
    }
  } finally {
    console.log = orig;
  }
});

test('bare-numbers class table: the 13:40 replay «6» gives 18:00, not the hour question again', async () => {
  const { run } = makeClassHandler('bare-numbers-1340');
  const { reply, s } = await run(seed => {
    seed.state = 'visit_scheduling';
    seed.slots.visitWanted = true;
    seed.slots.visitDayChoice = 'same';
    seed.slots.visitEbs = [63, 89];
    seed.slots.propertyId = 63;
    seed.pendingQuestion = { action: 'visit_time', question: 'Во колку часот точно?' };
  }, '6');
  assert.equal(s.slots.visitTime, '18:00');
  assert.equal(s.state, 'owner_checking');
  assert.match(reply, /18:00/u);
  assert.match(reply, /63/u);
  assert.match(reply, /89/u);
  assert.doesNotMatch(reply, /Во колку часот/u);
});

test('bare-numbers class table: budget context keeps its own slot, never visitTime', async () => {
  const { run } = makeClassHandler('bare-numbers-budget');
  const { reply, s } = await run(seed => {
    seed.state = 'discovery';
    seed.pendingQuestion = { action: 'budget', question: 'Кој е Вашиот буџет?' };
  }, '20');
  assert.equal(s.slots.budget, '20');
  assert.equal(s.slots.visitTime, undefined);
  assert.match(reply, /20/u);
});
