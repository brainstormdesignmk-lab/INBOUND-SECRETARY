import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, loadTypoFile, tableRows } from './class-table-harness';
import { parseBareNumber, resolveBareAnswer } from '../src/llm/bareNumber';
import type { Property } from '../src/data/properties';

const file = loadTypoFile('bare-numbers');
const rows = tableRows(file);

test('bare-numbers class table: parse and context resolution cover all rows', () => {
  assert.ok(rows.length >= 50, `expected >=50 generated rows, got ${rows.length}`);
  for (const r of rows) {
    assert.notEqual(parseBareNumber(r.variant), undefined, `bare parse: ${r.variant}`);
    if (r.form === 'visit_time_bare') {
      const res = resolveBareAnswer(r.variant, 'visit_time');
      assert.ok(res, `visit_time resolution: ${r.variant}`);
      assert.match(res!.value, /^\d{2}:\d{2}$/, `clock shape (${r.variant}): ${res!.value}`);
    } else {
      const res = resolveBareAnswer(r.variant, 'budget');
      assert.ok(res && /^\d+$/.test(res.value), `budget resolution: ${r.variant}`);
    }
  }
});

test('bare-numbers class table: every visit-time variant completes the day and asks the owner', async () => {
  const { run, handler } = makeClassHandler('bare-numbers');
  const asks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, question) => { asks.push(`${eb}:${question}`); };
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try {
    for (const r of rows) {
      if (r.form !== 'visit_time_bare') continue;
      const want = resolveBareAnswer(r.variant, 'visit_time');
      assert.ok(want, `resolution: ${r.variant}`);
      asks.length = 0;
      logs.length = 0;
      const { reply, s } = await run(seed => {
        seed.state = 'visit_scheduling';
        seed.slots.visitWanted = true;
        seed.slots.visitDayChoice = 'same';
        seed.slots.visitEbs = [63, 89];
        seed.slots.propertyId = 63;
        seed.slots.interestedPropertyId = 63;
        seed.slots.visitTime = 'понеделник';
        seed.pendingQuestion = { action: 'visit_time', question: 'Во колку часот точно?' };
      }, r.variant);
      assert.doesNotMatch(reply, /Во колку часот/iu, `must not re-ask hour (${r.variant}): ${reply}`);
      assert.doesNotMatch(reply, /Забележав термин/u,
        `no canned ack without an owner ask (${r.variant}): ${reply}`);
      assert.match(reply, /Во ред|потврд/iu, `dispatched ack (${r.variant}): ${reply}`);
      assert.match(reply, /63/u, `route names EB 63 (${r.variant}): ${reply}`);
      assert.match(reply, /89/u, `route names EB 89 (${r.variant}): ${reply}`);
      assert.equal(s.slots.visitTime, `понеделник ${want!.value}`,
        `day and clock kept (${r.variant}): ${s.slots.visitTime}`);
      assert.equal(s.pendingQuestion, undefined, `pending cleared (${r.variant})`);
      assert.equal(s.state, 'owner_checking', `owner check state (${r.variant})`);
      assert.equal(asks.length, 1, `the first owner is actually asked (${r.variant}): ${asks.join(' | ')}`);
      assert.ok(asks[0]!.includes(`во ${want!.value}`),
        `owner receives the resolved clock (${r.variant}): ${asks[0]}`);
      assert.ok(s.slots.visitPlan && s.slots.visitPlan.stops.length === 2,
        `route plan exists (${r.variant})`);
      const firstStop = s.slots.visitPlan?.stops.find(stop => stop.eb === 63);
      assert.equal(firstStop?.status, 'asked', `first route stop is asked (${r.variant})`);
      assert.ok(logs.some(l => l.includes('[bare-number] pending action=visit_time')), 'mechanism log');
      assert.ok(logs.some(l => l.includes(`visitTime=понеделник ${want!.value} state=owner_checking`)),
        `slot log (${r.variant}): ${logs.filter(l => l.includes('[bare-number]')).join(' | ')}`);
    }
  } finally {
    console.log = orig;
  }
});

test('bare-numbers class table: the 13:40 replay «6» gives 18:00 and asks the owner', async () => {
  const { run, handler } = makeClassHandler('bare-numbers-1340');
  const asks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, question) => { asks.push(`${eb}:${question}`); };
  const { reply, s } = await run(seed => {
    seed.state = 'visit_scheduling';
    seed.slots.visitWanted = true;
    seed.slots.visitDayChoice = 'same';
    seed.slots.visitEbs = [63, 89];
    seed.slots.propertyId = 63;
    seed.slots.interestedPropertyId = 63;
    seed.slots.visitTime = 'понеделник';
    seed.pendingQuestion = { action: 'visit_time', question: 'Во колку часот точно?' };
  }, '6');
  assert.equal(s.slots.visitTime, 'понеделник 18:00');
  assert.equal(s.state, 'owner_checking');
  assert.equal(asks.length, 1, 'the owner is asked instead of a canned ack');
  assert.match(asks[0]!, /во 18:00/u, `owner ask carries 18:00: ${asks[0]}`);
  assert.match(reply, /63/u);
  assert.match(reply, /89/u);
  assert.doesNotMatch(reply, /Во колку часот/u);
});

test('bare-numbers class table: a bare hour without a stored day asks the day, never owner_checking', async () => {
  const { run, handler } = makeClassHandler('bare-numbers-no-day');
  const asks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, question) => { asks.push(`${eb}:${question}`); };
  const { reply, s } = await run(seed => {
    seed.state = 'visit_scheduling';
    seed.slots.visitWanted = true;
    seed.slots.visitDayChoice = 'same';
    seed.slots.visitEbs = [63, 89];
    seed.slots.propertyId = 63;
    seed.pendingQuestion = { action: 'visit_time', question: 'Во колку часот точно?' };
  }, '4');
  assert.equal(s.state, 'visit_scheduling', 'no owner check without a complete term');
  assert.equal(asks.length, 0, 'no owner is asked without a day');
  assert.match(reply, /16:00/u, `the hour he named is echoed: ${reply}`);
  assert.match(reply, /ден/iu, `the missing half is the day: ${reply}`);
  assert.doesNotMatch(reply, /Во колку часот/u, `the hour is not re-asked: ${reply}`);
});

test('bare-numbers class table: hour first asks the day, then the day answer asks the owner', async () => {
  const { runSeq, handler } = makeClassHandler('bare-numbers-hour-first');
  const asks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, question) => { asks.push(`${eb}:${question}`); };
  const { replies, s } = await runSeq(seed => {
    seed.state = 'visit_scheduling';
    seed.slots.visitWanted = true;
    seed.slots.visitDayChoice = 'same';
    seed.slots.visitEbs = [63, 89];
    seed.slots.propertyId = 63;
    seed.slots.interestedPropertyId = 63;
    seed.pendingQuestion = { action: 'visit_time', question: 'Во колку часот точно?' };
  }, ['4', 'PONEDELNIK']);
  assert.match(replies[0]!, /16:00/u, `hour stored before asking the day: ${replies[0]}`);
  assert.match(replies[0]!, /ден/iu, `day is asked: ${replies[0]}`);
  assert.equal(s.state, 'owner_checking');
  assert.equal(s.slots.visitTime, 'понеделник 16:00');
  assert.equal(asks.length, 1, `owner asked after the late day: ${asks.join(' | ')}`);
  assert.ok(asks[0]!.includes('во 16:00'), `owner ask carries the stored hour: ${asks[0]}`);
});

test('bare-numbers class table: reported [21:29] day then 4 asks the owners on Monday 16:00', async () => {
  const REPORTED_ROWS: Property[] = [
    { eb: 95, id: 95, location: 'Центар', address: 'Ул 95', price: 204000, sqm: 74, service: 'buy', bedrooms: 3, lat: 41.99, lon: 21.43 } as Property,
    { eb: 69, id: 69, location: 'Центар', address: 'Ул 69', price: 180000, sqm: 60, service: 'buy', bedrooms: 2, lat: 41.98, lon: 21.44 } as Property,
  ];
  const { runSeq, handler } = makeClassHandler('bare-numbers-2129', REPORTED_ROWS);
  const asks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, question) => { asks.push(`${eb}:${question}`); };
  const { replies, s } = await runSeq(seed => {
    seed.state = 'visit_scheduling';
    seed.slots.visitWanted = true;
    seed.slots.visitDayChoice = 'same';
    seed.slots.visitDayAsked = true;
    seed.slots.visitEbs = [95, 69];
    seed.slots.propertyId = 95;
    seed.slots.interestedPropertyId = 95;
    seed.slots.currentBatch = [95, 69];
    seed.slots.presentedIds = [95, 69];
    seed.slots.viewingFeeAgreed = true;
    seed.slots.feeDisclosed = true;
    seed.slots.service = 'buy';
    seed.pendingQuestion = { action: 'visit_time', question: 'Кој термин би Ви одговарал за посета?' };
  }, ['PONEDELNIK', '4']);
  assert.match(replies[1]!, /Во ред — ја договарам посетата за Понеделник/u, replies[1]);
  assert.match(replies[1]!, /95/u, replies[1]);
  assert.match(replies[1]!, /69/u, replies[1]);
  assert.doesNotMatch(replies[1]!, /Забележав термин/u, replies[1]);
  assert.equal(s.state, 'owner_checking');
  assert.equal(s.slots.visitTime, 'понеделник 16:00');
  assert.equal(asks.length, 1, `first owner is asked: ${asks.join(' | ')}`);
  assert.match(asks[0]!, /^95:/u, `first route stop is EB 95: ${asks[0]}`);
  assert.match(asks[0]!, /Понеделник, \d{2}\.\d{2}\.\d{4} во 16:00/u, asks[0]);
  assert.deepEqual(s.slots.visitPlan?.stops.map(stop => [stop.eb, stop.status]),
    [[95, 'asked'], [69, 'pending']], 'one owner at a time route');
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
