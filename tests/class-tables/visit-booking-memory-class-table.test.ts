/**
 * CLASS — LIVE VISIT BOOKING MEMORY (the 2026-12-29 capture, client-1@iiiob).
 *
 * While a visit arrangement is live (visitWanted / visitEbs / viewingFeeAgreed
 * / a visit-window state), the client's visit term and visit-order turns belong
 * to the visit lanes before the property/helpful/interrupted-serve/promised-set
 * lanes: the date is remembered, the named set is re-bound, the state is not
 * demoted to presentation, and a stale promised-set card offer cannot steal the
 * fee-agreement "DA".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { POOL, makeClassHandler } from '../class-table-harness';

const ROWS: Property[] = [
  ...POOL,
  { eb: 69, id: 69, location: 'Центар', address: 'УЛ. Е 6', price: 97000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy' },
  { eb: 82, id: 82, location: 'Аеродром', address: 'УЛ. Ж 7', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy' },
  { eb: 75, id: 75, location: 'Аеродром', address: 'УЛ. З 8', price: 138000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy' },
  { eb: 87, id: 87, location: 'Центар', address: 'УЛ. И 9', price: 120000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy' },
  { eb: 51, id: 51, location: 'Центар', address: 'УЛ. Ј 10', price: 118000, bedrooms: 2, sqm: 58, size: '58 м²', service: 'buy' },
  { eb: 38, id: 38, location: 'Карпош', address: 'УЛ. К 11', price: 110000, bedrooms: 2, sqm: 52, size: '52 м²', service: 'buy' },
  { eb: 37, id: 37, location: 'Центар', address: 'УЛ. Л 12', price: 125000, bedrooms: 2, sqm: 62, size: '62 м²', service: 'buy' },
  { eb: 85, id: 85, location: 'Центар', address: 'УЛ. М 13', price: 128000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy' },
  { eb: 88, id: 88, location: 'Центар', address: 'УЛ. Н 14', price: 130000, bedrooms: 2, sqm: 66, size: '66 м²', service: 'buy' },
];

const FEE_ASK = 'Имам добра вест за Вас: при купување преку Метрополис, Вие не плаќате никаква агенциска провизија (0%). '
  + 'Единствениот трошок што го имате е симболична сума од 500 денари (10 евра) за организирање на разгледувањето. '
  + 'Дали се согласувате со ова за да можеме да го договориме терминот?';

/** The live client-1 session at 10:41 local: two flats [66,69] asked for a
 *  visit on one day, contact known, fee agreed, and a stale card promise left
 *  over from an interrupted serve. */
function seedLiveBooking(s: ChatSession): void {
  s.state = 'visit_scheduling';
  s.turnSeq = 40;
  const sl = s.slots;
  sl.service = 'buy';
  sl.location = 'Центар';
  sl.visitEbs = [66, 69];
  sl.visitWanted = true;
  sl.visitDayAsked = true;
  sl.propertyId = 66;
  sl.interestedPropertyId = 66;
  sl.currentBatch = [66, 69];
  sl.presentedIds = [66, 69, 82, 75];
  sl.askedEbs = [69, 66];
  sl.servedSet = [66, 69];
  sl.lastServedEntities = [{ type: 'property', propertyId: 66 }, { type: 'property', propertyId: 69 }];
  sl.viewingFeeAgreed = true;
  sl.feeDisclosed = true;
  sl.name = 'Dfgdg';
  sl.phone = '078968756';
  sl.visitTime = 'SAKAM DA GI VIDAM 66 I 69';
  seedStalePromise(s);
}

function seedStalePromise(s: ChatSession): void {
  const exp = Date.now() + 30 * 60_000;
  s.pendingActionProposal = {
    action: 'present_set',
    question: 'Има уште 9 станови од претходната листа — да ги покажам?',
    chatId: s.chatId,
    turnId: 40,
    expiresTurn: 60,
    expiresAt: exp,
    propertyIds: [37, 85, 88],
    promisedSet: [37, 85, 88],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
  s.pendingQuestions = [{
    id: 'pq-remainder', kind: 'show_remainder', action: 'present_set',
    question: 'Има уште 9 станови од претходната листа — да ги покажам?',
    propertyIds: [37, 85, 88], promisedSet: [37, 85, 88],
    promisedAction: 'show_promised_set', turnId: 40, expiresTurn: 60, expiresAt: exp,
  }];
  s.interruptedServe = {
    state: 'paused', kind: 'list_serve', interruptedAt: Date.now(), interruptedBy: 'visit',
    pendingProposal: {
      action: 'present_set',
      question: 'Има уште 9 станови од претходната листа — да ги покажам?',
      propertyIds: [37, 85, 88], promisedSet: [37, 85, 88],
      promisedAction: 'show_promised_set', source: 'promised_set',
    },
    promisedSet: [37, 85, 88], promisedAction: 'show_promised_set',
    servedSet: [66, 69], leftoverSet: [37, 85, 88], remainingSet: [37, 85, 88],
    nextTwo: [37, 85], resumeCommands: ['prodolzi', 'продолжи'], updatedAt: Date.now(),
  };
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nextMonthDay(day: number, month: number): Date {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const cand = new Date(now.getFullYear(), month - 1, day);
  if (cand.getTime() < today.getTime()) cand.setFullYear(cand.getFullYear() + 1);
  return cand;
}

/** Friday at the asked clock, as the parser resolves it: today when today is
 *  Friday and the hour is still ahead, otherwise the next Friday. The old
 *  `|| 7` always skipped today, so the test failed on Friday itself. */
function nextFriday(hour = 18): Date {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0);
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 7);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

const MK_MONTHS = ['јануари', 'февруари', 'март', 'април', 'мај', 'јуни', 'јули', 'август', 'септември', 'октомври', 'ноември', 'декември'];

test('[2026-12-29 capture] live visit date «NA VTORI JANUAR VO 6 DVATA STANA» is remembered, the set survives, and the stale card promise is not served', async () => {
  const h = makeClassHandler('ct-visit-book-cal', ROWS);
  const exp = nextMonthDay(2, 1);
  const weekend = exp.getDay() === 0 || exp.getDay() === 6;
  const { reply, s } = await h.run(seedLiveBooking, 'NA VTORI JANUAR VO 6 DVATA STANA');
  assert.doesNotMatch(reply, /немам (?:стан|соодветна опција)|во понудата/iu,
    `the date is not a stock/address miss: ${reply.slice(0, 200)}`);
  assert.doesNotMatch(reply, /Евидентен број (?:37|85|88)/u, 'the stale promised set is not served');
  assert.notEqual(s.state, 'presentation', 'the live booking is not demoted to presentation');
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the visit set [66,69] survives');
  assert.equal(s.slots.visitWanted, true, 'the plural visit wish stays');
  assert.equal(s.slots.visitDayMemory?.dateIso, isoOf(exp), `the date is memorized as ${isoOf(exp)}`);
  assert.notEqual(s.pendingActionProposal?.promisedAction, 'show_promised_set', 'the stale promised card offer is cleared');
  if (weekend) {
    assert.equal(s.state, 'visit_scheduling', 'a weekend date stays in visit_scheduling');
    assert.match(reply, /Сабота и недела не работиме/u, 'the working-hours protocol is named');
  } else {
    assert.equal(s.state, 'owner_checking', 'a weekday date+clock starts the owner ask for the set');
    assert.match(reply, /66/u, 'the reply names the visit set');
    assert.ok((s.slots.visitTime ?? '').length > 0, 'the term is stored');
  }
});

test('[2026-12-29 capture] «ISTI DEN» answers the one-day-or-several question and keeps the live booking, not new cards', async () => {
  const h = makeClassHandler('ct-visit-book-same', ROWS);
  const { reply, s } = await h.run(seedLiveBooking, 'ISTI DEN');
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the visit set survives');
  assert.equal(s.slots.visitWanted, true, 'the visit wish stays');
  assert.equal(s.slots.visitDayChoice, 'same', 'same-day choice recorded');
  assert.equal(s.state, 'visit_scheduling', 'stays in visit scheduling');
  assert.doesNotMatch(reply, /Евидентен број/u, `no new cards are served: ${reply.slice(0, 200)}`);
  assert.doesNotMatch(reply, /немам соодветна/iu, 'not a no-option miss');
});

test('[2026-12-29 capture] day-only calendar date «NA 2 JANUAR» is memorized and keeps the booking; the clock is asked (or the weekend protocol named)', async () => {
  const h = makeClassHandler('ct-visit-book-day', ROWS);
  const exp = nextMonthDay(2, 1);
  const weekend = exp.getDay() === 0 || exp.getDay() === 6;
  const { reply, s } = await h.run(seedLiveBooking, 'NA 2 JANUAR');
  assert.doesNotMatch(reply, /немам (?:стан|соодветна опција)|во понудата/iu, `not a stock miss: ${reply.slice(0, 200)}`);
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the visit set survives');
  assert.equal(s.slots.visitDayMemory?.dateIso, isoOf(exp), `the date is memorized as ${isoOf(exp)}`);
  assert.equal(s.state, 'visit_scheduling', 'a day-only date stays in visit_scheduling');
  if (weekend) assert.match(reply, /Сабота и недела не работиме/u, 'weekend protocol named');
  else assert.match(reply, /часот/u, `the exact clock is asked: ${reply.slice(0, 200)}`);
});

test('[2026-12-29 capture] «VRATI SE NA POSETATA NA 66 I 69» re-binds the live set and discloses the fee instead of a no-option miss', async () => {
  const h = makeClassHandler('ct-visit-book-back', ROWS);
  const { reply, s } = await h.run(seed => {
    seedLiveBooking(seed);
    seed.slots.viewingFeeAgreed = false;
    seed.slots.feeDisclosed = false;
  }, 'VRATI SE NA POSETATA NA 66 I 69');
  assert.doesNotMatch(reply, /немам соодветна опција|немам стан/iu, `not a no-option miss: ${reply.slice(0, 200)}`);
  assert.match(reply, /66/u, 'the reply names EB 66');
  assert.match(reply, /69/u, 'the reply names EB 69');
  assert.match(reply, /500\s*денари/u, `the fee is disclosed for the named set: ${reply.slice(0, 240)}`);
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the named set is the visit set');
  assert.equal(s.slots.visitWanted, true, 'the visit wish stays');
  assert.equal(s.state, 'closing', `the fee question is the state: ${s.state}`);
  assert.notEqual(s.pendingActionProposal?.promisedAction, 'show_promised_set', 'the stale promised cards are cleared');
  assert.doesNotMatch(reply, /Евидентен број (?:37|85|88)/u, 'the stale promised set is not served');
});

test('[2026-12-29 capture] «TERMINOT VO PETOK VO 6» starts the route for [66,69] on the next Friday instead of a no-option miss', async () => {
  const h = makeClassHandler('ct-visit-book-friday', ROWS);
  const fri = nextFriday();
  const { reply, s } = await h.run(seed => {
    seedLiveBooking(seed);
    seed.slots.visitTime = undefined;
  }, 'TERMINOT VO PETOK VO 6');
  assert.doesNotMatch(reply, /немам (?:стан|соодветна опција)|во понудата/iu, `not a no-option miss: ${reply.slice(0, 200)}`);
  assert.equal(s.state, 'owner_checking', `the route asks the owners: ${s.state}`);
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the visit set survives');
  const plan = s.slots.visitPlan;
  assert.ok(plan, `a route plan exists: ${reply.slice(0, 200)}`);
  assert.equal(plan!.dayMs, new Date(fri.getFullYear(), fri.getMonth(), fri.getDate()).getTime(), 'the plan day is the next Friday');
  assert.equal(plan!.targetHour, 18, 'vo 6 is 18:00');
  assert.deepEqual(plan!.stops.map(st => st.eb).sort((a, b) => a - b), [66, 69], 'the two flats are the stops');
  assert.match(reply, /Петок,\s*\d{2}\.\d{2}\.\d{4}/u, `the term is relayed canonically: ${reply.slice(0, 240)}`);
});

test('[2026-12-29 capture] a weekday month-name date with a clock starts the owner route and records the date', async () => {
  const h = makeClassHandler('ct-visit-book-weekday', ROWS);
  const now = new Date();
  let target: Date | undefined;
  for (let off = 1; off <= 60 && !target; off++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + off);
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) target = d;
  }
  assert.ok(target, 'a weekday candidate exists');
  const phrase = `NA ${target!.getDate()} ${MK_MONTHS[target!.getMonth()]} VO 6`;
  const { reply, s } = await h.run(seed => {
    seedLiveBooking(seed);
    seed.slots.visitTime = undefined;
  }, phrase);
  assert.doesNotMatch(reply, /немам (?:стан|соодветна опција)|во понудата/iu, `not a no-option miss: ${reply.slice(0, 200)}`);
  assert.equal(s.state, 'owner_checking', `the route asks the owners: ${reply.slice(0, 200)}`);
  assert.equal(s.slots.visitDayMemory?.dateIso, isoOf(target!), `the date is memorized as ${isoOf(target!)}`);
  const plan = s.slots.visitPlan;
  assert.ok(plan, 'a route plan exists');
  assert.equal(plan!.dayMs, new Date(target!.getFullYear(), target!.getMonth(), target!.getDate()).getTime(), 'the plan day is the named date');
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the visit set survives');
});

test('[2026-12-29 capture] fee agreement «DA» is not stolen by a stale promised-set card offer', async () => {
  const h = makeClassHandler('ct-visit-book-fee-da', ROWS);
  const { reply, s } = await h.run(seed => {
    seedLiveBooking(seed);
    seed.state = 'closing';
    seed.slots.viewingFeeAgreed = false;
    seed.slots.feeDisclosed = true;
    seed.slots.visitDayChoice = 'same';
    seed.history = [
      { role: 'user', text: 'DOGOVORI ZA 66 I 69' },
      { role: 'assistant', text: FEE_ASK },
    ];
  }, 'DA');
  assert.equal(s.slots.viewingFeeAgreed, true, 'DA is the fee agreement');
  assert.doesNotMatch(reply, /Евидентен број (?:37|85|88)/u, `no stale promised cards: ${reply.slice(0, 220)}`);
  assert.doesNotMatch(reply, /следните опции/u, 'no stale card list is served');
  assert.ok(['contact_collection', 'visit_scheduling', 'owner_checking'].includes(s.state),
    `the funnel moves to contact or scheduling, not presentation: ${s.state}`);
  assert.notEqual(s.pendingActionProposal?.promisedAction, 'show_promised_set', 'the stale promise is gone');
  assert.deepEqual(s.slots.visitEbs, [66, 69], 'the visit set survives');
});
