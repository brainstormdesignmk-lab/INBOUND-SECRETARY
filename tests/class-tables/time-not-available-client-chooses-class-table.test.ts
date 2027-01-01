/**
 * CLASS — TIME NOT AVAILABLE, CLIENT CHOOSES (the 21:11 capture).
 *
 * After the owners cannot be linked, the stale refused term (31.12.2026 18:00)
 * must be cleared and the client's own new choice must own the next turn:
 * day+time starts a new route on that day/hour, ack+choice does the same, a
 * bare day asks for the clock and then starts the route on the follow-up hour,
 * and an availability statement asks day+time with no stale term repeated.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-time-not-available-client-chooses-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

const rows = tableRows(loadTypoFile('time-not-available-client-chooses'));
const STALE = 'Четврток, 31.12.2026 во 18:00';
/** Next Friday as this class's parser resolves a weekday word
 *  (`nextWeekdayMs(5, now)`): strictly after today, so a Friday run still
 *  targets the following week. The old fixed 01.01.2027 passed only on that
 *  date. */
function nextFridayAt(_hour: number): number {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
  return d.getTime();
}
const FRIDAY = nextFridayAt(18);
const FRIDAY_17 = nextFridayAt(17);

async function waitFor(pred: () => boolean, ms = 300): Promise<void> {
  const start = Date.now();
  while (!pred() && Date.now() - start < ms) await new Promise(r => setTimeout(r, 5));
}

function seedReask(s: ChatSession): void {
  s.state = 'visit_scheduling';
  s.slots.service = 'buy';
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.currentBatch = [84, 74];
  s.slots.presentedIds = [84, 74];
  s.slots.askedEbs = [84, 74];
  s.slots.describedEbs = [84, 74];
  s.slots.servedSet = [84, 74];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 84 },
    { type: 'property', propertyId: 74 },
  ];
  s.slots.visitEbs = [84, 74];
  s.slots.visitWanted = true;
  s.slots.feeDisclosed = true;
  s.slots.viewingFeeAgreed = true;
  s.slots.name = 'Dfgdg';
  s.slots.phone = '078987867';
  s.slots.visitTime = STALE;
  s.slots.ownerAskTime = STALE;
  s.slots.visitProposal = {
    dateIso: '2026-12-31', time: '18:00', dayLabel: 'Четврток',
    oneTurn: false, canonical: STALE, recordedAt: Date.now() - 60_000, operatorNotified: true,
  };
  s.slots.visitDayAsked = true;
  s.slots.visitDayChoice = 'same';
  s.slots.visitTermReaskArmed = true;
}

test('time-not-available-client-chooses class table: the client new term owns the next route with no stale 18:00 repeated', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-time-choose');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        if (row.form === 'new_day_and_time' || row.form === 'ack_and_choose') {
          const { s, replies } = await h.runSeq(seedReask, [row.variant]);
          await waitFor(() => !!s.slots.visitPlan && s.state === 'owner_checking');
          const plan = s.slots.visitPlan;
          assert.ok(plan, `${label}: a new route starts on the chosen day/hour; state=${s.state}; reply=${replies.join('\n').slice(0, 240)}`);
          assert.equal(plan!.dayMs, FRIDAY, `${label}: the plan day is Friday 01.01.2027`);
          assert.equal(plan!.targetHour, 18, `${label}: the target hour is 18:00`);
          assert.deepEqual(plan!.stops.map(x => x.eb), [84, 74], `${label}: the route covers both flats`);
          assert.equal(s.state, 'owner_checking', `${label}: the owner check starts on the new term`);
          assert.ok(!(s.slots.visitTime ?? '').includes('31.12'), `${label}: the stale 31.12 term is cleared: ${s.slots.visitTime}`);
          assert.ok(!(s.slots.ownerAskTime ?? '').includes('31.12'), `${label}: the stale owner ask term is cleared: ${s.slots.ownerAskTime}`);
          assert.equal(s.slots.visitTermReaskArmed, undefined, `${label}: the re-ask arm is consumed`);
        } else if (row.form === 'new_day_only') {
          // The bare-day turn alone: it must ask the clock with no stale term
          // and no owner ask yet. The follow-up hour («VO 5» → Friday 17:00) is
          // exercised per lexicon variant in the replay test below.
          const { reply: first, s } = await h.run(seedReask, row.variant);
          assert.ok(first.trim().length > 0, `${label}: the bare day gets a reply`);
          assert.match(first, /час|кога|термин/iu, `${label}: the reply asks for the clock: ${first.slice(0, 260)}`);
          assert.doesNotMatch(first, /31\.12|18:00/u, `${label}: the stale term is never repeated: ${first.slice(0, 260)}`);
          assert.equal(s.slots.visitPlan, undefined, `${label}: no owner is asked before the hour is chosen`);
          assert.equal(s.slots.visitChosenDayMs, FRIDAY, `${label}: the chosen day is remembered for the clock answer`);
          assert.equal(s.state, 'visit_scheduling', `${label}: no route starts before the hour is chosen`);
        } else {
          const { reply, s } = await h.run(seedReask, row.variant);
          assert.ok(reply.trim().length > 0, `${label}: the availability statement gets a reply`);
          assert.match(reply, /ден|час|кога|термин/iu, `${label}: the client is asked for day and time: ${reply.slice(0, 260)}`);
          assert.doesNotMatch(reply, /31\.12|18:00/u, `${label}: the stale term is never repeated: ${reply.slice(0, 260)}`);
          assert.equal(s.state, 'visit_scheduling', `${label}: no route starts on an availability statement`);
          assert.equal(s.slots.visitPlan, undefined, `${label}: no owner is asked yet`);
          assert.ok(!(s.slots.visitTime ?? '').includes('31.12'), `${label}: the stale visitTime is cleared: ${s.slots.visitTime}`);
          assert.ok(!(s.slots.ownerAskTime ?? '').includes('31.12'), `${label}: the stale ownerAskTime is cleared: ${s.slots.ownerAskTime}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('time-not-available-client-chooses replay: no-link clears 18:00, «DOSTAPEN E» asks the day/time, «PETOK» then «VO 5» builds the Friday 17:00 route', async () => {
  const h = makeClassHandler('ct-time-choose-replay');
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => { asks.push({ eb, q }); };
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const chatId = 'time-choose-replay';
    const { freshSession } = await import('../../src/fsm/session');
    const s = freshSession('test', chatId);
    seedReask(s);
    h.sessions.set(s);
    const send = async (text: string): Promise<string> => {
      h.sent.length = 0;
      await h.handler.handle('test', chatId, text);
      return h.sent.join('\n');
    };
    const r1 = await send('DOSTAPEN E');
    assert.match(r1, /ден|час|кога|термин/iu, `turn 1 asks day and time: ${r1.slice(0, 260)}`);
    assert.doesNotMatch(r1, /31\.12|18:00/u, `turn 1 never repeats the stale 18:00: ${r1.slice(0, 260)}`);
    assert.ok(!(h.sessions.get(chatId)?.slots.visitTime ?? '').includes('31.12'), 'turn 1 clears the stale visitTime');
    await send('PETOK');
    const r2 = await send('VO 5');
    const live = h.sessions.get(chatId)!;
    await waitFor(() => !!live.slots.visitPlan && live.state === 'owner_checking');
    assert.ok(live.slots.visitPlan, `the Friday 17:00 route starts: reply=${r2.slice(0, 240)}`);
    assert.equal(live.slots.visitPlan!.dayMs, FRIDAY_17, 'the route day is Friday');
    assert.equal(live.slots.visitPlan!.targetHour, 17, 'the route target is 17:00');
    assert.ok(asks.length >= 1, 'the first owner is asked on the new term');
    assert.match(asks[0]!.q, /01\.01\.2027|Петок/u, `the owner ask uses the new day: ${asks[0]?.q}`);
  } finally {
    console.log = origLog;
  }
});
