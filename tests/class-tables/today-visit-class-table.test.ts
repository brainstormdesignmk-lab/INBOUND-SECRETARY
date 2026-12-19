/**
 * CLASS 13 — TODAY'S VISIT CLASS TABLE.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-today-visit-typos.json. "денес"/"денеска"/"today"
 * is today's date; a time or period completes the visit in ONE turn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { V1_ROWS, visitSeed, todayIso, expectedTimeOf } from './v1-fixture';

const rows = tableRows(loadTypoFile('today-visit'));

test('today-visit class table: today is today\'s date and today+time completes in one turn', async () => {
  const h = makeClassHandler('ct-today-visit', V1_ROWS);
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { reply, s } = await h.run(visitSeed, row.variant);
      const slots = s.slots as any;
      const proposal = slots.visitProposal;
      const memory = slots.visitDayMemory;
      assert.ok(proposal, `visitProposal recorded for ${label}; reply=${reply.slice(0, 120)}`);
      assert.equal(proposal.dateIso, todayIso(), `today's ISO date for ${label}`);
      assert.equal(proposal.dayLabel, 'today', `day label for ${label}`);
      assert.equal(memory?.dayLabel, 'today', `day memory recorded for ${label}`);
      assert.equal(memory?.dateIso, todayIso(), `day memory ISO for ${label}`);
      assert.ok(!/кој\s+ден/iu.test(reply), `the day is not asked again for ${label}: ${reply.slice(0, 160)}`);
      if (row.form === 'today') {
        assert.equal(proposal.oneTurn, false, `bare today does not claim one-turn for ${label}`);
      } else {
        const expectedTime = expectedTimeOf(row.variant);
        assert.ok(expectedTime, `expected time derived for ${label}`);
        assert.equal(proposal.time, expectedTime, `proposal time for ${label}`);
        assert.equal(proposal.oneTurn, true, `one-turn flag for ${label}`);
        assert.equal(proposal.operatorNotified, true, `operator notified for ${label}`);
        assert.ok(String(slots.visitTime ?? '').includes(expectedTime), `visitTime has ${expectedTime} for ${label}: ${slots.visitTime}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('today-visit reported replay: «ДЕНЕСКА ВО 5 И ПОЛ» records today 17:30 and completes in one turn', async () => {
  const h = makeClassHandler('ct-today-visit-replay', V1_ROWS);
  const { reply, s } = await h.run(visitSeed, 'ДЕНЕСКА ВО 5 И ПОЛ');
  const proposal = (s.slots as any).visitProposal;
  assert.ok(proposal, `proposal exists: ${reply.slice(0, 160)}`);
  assert.equal(proposal.dateIso, todayIso());
  assert.equal(proposal.dayLabel, 'today');
  assert.equal(proposal.time, '17:30');
  assert.equal(proposal.oneTurn, true);
  assert.equal(proposal.operatorNotified, true);
  assert.ok(!/кој\s+ден/iu.test(reply), `no day re-ask: ${reply}`);
});
