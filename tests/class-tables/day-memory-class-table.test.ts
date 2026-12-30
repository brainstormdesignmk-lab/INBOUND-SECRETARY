/**
 * DAY MEMORY CLASS TABLE.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-day-memory-typos.json. A day said in the chat is
 * remembered (visitDayMemory); a later clock follow-up merges with the
 * remembered day; a day confirmation keeps the already-given clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards } from '../class-table-harness';
import { V1_ROWS, visitSeed, todayIso, tomorrowIso, expectedTimeOf } from './v1-fixture';
import { hasDayWord } from '../../src/llm/deterministic';
import { hasClockHint } from '../../src/visits/time';

const rows = tableRows(loadTypoFile('day-memory'));

test('day-memory class table: day statements are memorized and clock follow-ups complete the visit', async () => {
  const h = makeClassHandler('ct-day-memory', V1_ROWS);
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      if (row.form === 'day_statement') {
        const { s } = await h.run(seed => { seedCards(seed, [50]); seed.slots.service = 'rent'; }, row.variant);
        const mem = (s.slots as any).visitDayMemory;
        assert.ok(mem, `day memory recorded for ${label}`);
        const l = row.variant.toLowerCase();
        if (/утре|utre|tomorrow/u.test(l)) {
          assert.equal(mem.dayLabel, 'tomorrow', `tomorrow label for ${label}`);
          assert.equal(mem.dateIso, tomorrowIso(), `tomorrow ISO for ${label}`);
        } else if (/петок|petok|friday/u.test(l)) {
          assert.match(String(mem.dayLabel), /петок|friday/iu, `friday label for ${label}`);
          assert.equal(new Date(`${mem.dateIso}T12:00:00`).getDay(), 5, `friday ISO for ${label}: ${mem.dateIso}`);
        } else {
          assert.equal(mem.dayLabel, 'today', `today label for ${label}`);
          assert.equal(mem.dateIso, todayIso(), `today ISO for ${label}`);
        }
      } else if (row.form === 'clock_followup') {
        const { s } = await h.run(seed => {
          visitSeed(seed);
          seed.slots.visitTime = 'денес';
          seed.slots.visitDayMemory = { dateIso: todayIso(), dayLabel: 'today', phrase: 'денес', recordedAt: Date.now() };
        }, row.variant);
        const proposal = (s.slots as any).visitProposal;
        const expected = expectedTimeOf(row.variant);
        assert.ok(proposal, `clock follow-up completes proposal for ${label}; vt=${(s.slots as any).visitTime}`);
        assert.equal(proposal.time, expected, `time for ${label}`);
        assert.equal(proposal.dayLabel, 'today', `remembered day kept for ${label}`);
        assert.equal(proposal.oneTurn, true, `one-turn for ${label}`);
      } else if (row.form === 'route_clock_followup') {
        // The route clock rows are exercised with a live route in the dedicated
        // route-day test below (a 7-day-ahead route, today's 18:00 booking in
        // another chat); the generic table seeds no route plan.
        continue;
      } else if (row.form === 'owner_day_only') {
        // The [01:17]/[01:20] class: during an owner exchange a day-only
        // counter is a NEW day proposal and must not inherit the refused clock.
        const { s } = await h.run(seed => {
          visitSeed(seed);
          seed.state = 'owner_checking';
          seed.slots.visitTime = 'Петок, 23.10.2026 во 18:00';
          seed.slots.ownerAskTime = 'Петок, 23.10.2026 во 18:00';
          seed.slots.ownerCounterTime = 'Петок, 23.10.2026 во 18:00';
        }, row.variant);
        const vt = s.slots.visitTime ?? '';
        assert.ok(hasDayWord(vt), `owner day-only keeps the day word for ${label}: ${JSON.stringify(vt)}`);
        assert.equal(hasClockHint(vt), false, `owner day-only must not inherit the refused clock for ${label}: ${JSON.stringify(vt)}`);
        assert.ok(!/18:00/u.test(vt), `refused clock must not survive for ${label}: ${JSON.stringify(vt)}`);
      } else {
        const { s } = await h.run(seed => {
          visitSeed(seed);
          seed.slots.visitTime = 'денеска во 17:30';
        }, row.variant);
        const proposal = (s.slots as any).visitProposal;
        assert.ok(proposal, `day confirmation completes proposal for ${label}`);
        assert.equal(proposal.time, '17:30', `existing clock kept for ${label}`);
        assert.equal(proposal.dayLabel, 'today', `day confirmation label for ${label}`);
        assert.equal(proposal.oneTurn, true, `one-turn for ${label}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('day-memory route clock follow-up: a route-day clock resolves on the route day, not today, and keeps answered stops', async () => {
  const h = makeClassHandler('ct-route-clock');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const day = new Date();
    day.setDate(day.getDate() + 7);
    day.setHours(0, 0, 0, 0);
    // A finalized visit at 18:00 TODAY in another chat (the live id 33 row).
    const today18 = new Date();
    today18.setHours(18, 0, 0, 0);
    h.db.db.prepare(
      `INSERT INTO appointments (chat_id, client_name, client_phone, property_id, service, viewing_fee, status, time, visit_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('other-chat', 'Other', '070000001', 77, 'buy', '500 ден', 'finalized', 'today 18:00', today18.getTime(), Date.now());
    const seedRoute = (s: any): void => {
      s.state = 'visit_scheduling';
      s.slots.service = 'buy';
      s.slots.visitWanted = true;
      s.slots.viewingFeeAgreed = true;
      s.slots.feeDisclosed = true;
      s.slots.name = 'Dfgdg';
      s.slots.phone = '078987675';
      s.slots.visitEbs = [66, 78];
      s.slots.propertyId = 78;
      s.slots.interestedPropertyId = 78;
      s.slots.currentBatch = [66, 78];
      s.slots.presentedIds = [66, 78];
      s.slots.visitPlan = {
        dayMs: day.getTime(),
        targetHour: 17,
        term: 'Четврток во 17:00',
        roundAt: Date.now() - 60_000,
        stops: [
          { eb: 66, status: 'counter', hours: [18], askedHour: 18, asks: 1, askedAt: Date.now() },
          { eb: 78, status: 'asked', askedHour: 17, asks: 1, askedAt: Date.now() },
        ],
      };
    };
    const routeRows = rows.filter(r => r.form === 'route_clock_followup');
    assert.ok(routeRows.length >= 12, `route clock rows=${routeRows.length}`);
    for (const r of routeRows) {
      const { reply, s } = await h.run(seedRoute, r.variant);
      assert.doesNotMatch(reply, /веќе зафатен/u,
        `today's 18:00 booking is not a conflict on the route day (${r.variant}): ${reply.slice(0, 260)}`);
      const plan = s.slots.visitPlan;
      assert.ok(plan, `the route stays alive (${r.variant})`);
      assert.equal(new Date(plan!.dayMs).toDateString(), day.toDateString(),
        `the route day is kept, never moved to today/tomorrow (${r.variant}): ${new Date(plan!.dayMs).toDateString()}`);
      assert.equal(plan!.targetHour, 18, `target hour moves to 18:00 (${r.variant})`);
      const stop66 = plan!.stops.find(st => st.eb === 66);
      const stop78 = plan!.stops.find(st => st.eb === 78);
      assert.equal(stop66?.status, 'counter', `EB 66 answered stop is kept (${r.variant})`);
      assert.deepEqual(stop66?.hours, [18], `EB 66 counter hour is kept (${r.variant})`);
      assert.equal(stop78?.status, 'asked', `EB 78 asked stop is kept (${r.variant})`);
      assert.equal(stop78?.askedHour, 17, `EB 78 asked hour is kept (${r.variant})`);
    }
    const captured = await h.run(seedRoute, 'MOZE VO 6');
    assert.doesNotMatch(captured.reply, /веќе зафатен/u, `captured MOZE VO 6 is not a false slot conflict: ${captured.reply.slice(0, 260)}`);
    assert.equal(new Date(captured.s.slots.visitPlan!.dayMs).toDateString(), day.toDateString(), 'captured route day kept');
    assert.equal(captured.s.slots.visitPlan!.targetHour, 18, 'captured route hour 18:00');
  } finally {
    console.log = origLog;
  }
});

test('day-memory reported replay: «денес» said before is remembered on the next turn', async () => {
  const h = makeClassHandler('ct-day-memory-replay', V1_ROWS);
  const { s } = await h.run(seed => { visitSeed(seed); seed.state = 'visit_scheduling'; seed.slots.visitTime = undefined; }, 'ДЕНЕС');
  const mem = (s.slots as any).visitDayMemory;
  assert.equal(mem?.dayLabel, 'today', `memory recorded: ${JSON.stringify(mem)}`);
  assert.equal(mem?.dateIso, todayIso());
});
