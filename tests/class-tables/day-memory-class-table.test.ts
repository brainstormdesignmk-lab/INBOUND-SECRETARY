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

test('day-memory reported replay: «денес» said before is remembered on the next turn', async () => {
  const h = makeClassHandler('ct-day-memory-replay', V1_ROWS);
  const { s } = await h.run(seed => { visitSeed(seed); seed.state = 'visit_scheduling'; seed.slots.visitTime = undefined; }, 'ДЕНЕС');
  const mem = (s.slots as any).visitDayMemory;
  assert.equal(mem?.dayLabel, 'today', `memory recorded: ${JSON.stringify(mem)}`);
  assert.equal(mem?.dateIso, todayIso());
});
