/**
 * CLASS — VISIT CALENDAR TERM (the 2026-12-29 capture).
 *
 * The client said «NA VTORI JANUAR VO 6 DVATA STANA». A month-name calendar
 * date is a DATE, never an area: it resolves to the next occurrence (year
 * rollover), is remembered in visitDayMemory, and acts as a visit term — a
 * weekend date gets the working-hours protocol, a day-only date asks only the
 * clock, a weekday date with a clock starts the owner ask. The visit set and
 * the booking stay live on every row.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-visit-calendar-term-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { V1_ROWS, visitSeed, todayIso } from './v1-fixture';
import { parseVisitDateTime, hasClockHint, namesADay, isWeekendTerm } from '../../src/visits/time';
import { detectVisitTime, hasDayWord } from '../../src/llm/deterministic';

const rows = tableRows(loadTypoFile('visit-calendar-term'));

const MONTHS: Array<[string, number]> = [
  ['јануари', 1], ['јануар', 1], ['january', 1], ['januari', 1], ['januar', 1],
  ['февруари', 2], ['февруар', 2], ['february', 2], ['fevruari', 2], ['fevruar', 2],
  ['март', 3], ['march', 3], ['mart', 3],
  ['мај', 5], ['may', 5], ['maj', 5],
];
const ORDINALS: Array<[string, number]> = [
  ['second', 2], ['втори', 2], ['втор', 2], ['vtori', 2], ['vtor', 2],
  ['first', 1], ['први', 1], ['прв', 1], ['prvi', 1], ['prv', 1],
  ['third', 3], ['трети', 3], ['трет', 3], ['treti', 3], ['tret', 3],
  ['fourth', 4], ['четврти', 4], ['четврт', 4], ['цетврти', 4], ['цетврт', 4], ['cetvrti', 4], ['chetvrti', 4], ['cetvrt', 4],
  ['fifth', 5], ['петти', 5], ['пети', 5], ['petti', 5], ['peti', 5],
  ['eighth', 8], ['осми', 8], ['osmi', 8],
];

/** Test-local reading of the day/month the variant names (independent of the
 *  code under test, so a green table proves the parser read the same date). */
function dayMonthOf(variant: string): { day: number; month: number; year?: number } {
  let t = variant.toLowerCase().replace(/[?!.,]/gu, ' ').replace(/\s+/gu, ' ').trim();
  // diacritic-omitted ј typed as latin j next to cyrillic letters.
  t = t.replace(/j(?=[\u0400-\u04FF])/gu, 'ј').replace(/(?<=[\u0400-\u04FF])j/gu, 'ј');
  let month = 0;
  let monthIdx = -1;
  let monthLen = 0;
  for (const [name, num] of MONTHS) {
    const at = t.indexOf(name);
    if (at >= 0 && (monthIdx < 0 || at < monthIdx)) {
      month = num; monthIdx = at; monthLen = name.length;
    }
  }
  assert.ok(month > 0, `test reader found a month in ${JSON.stringify(variant)}`);
  const yearMatch = /(20\d{2})/u.exec(t);
  const year = yearMatch ? Number(yearMatch[1]) : undefined;
  const prefix = t.slice(0, monthIdx).trim();
  const suffix = t.slice(monthIdx + monthLen).trim();
  let day = 0;
  const preDigit = /(\d{1,2})(?:st|nd|rd|th)?\s*$/u.exec(prefix);
  if (preDigit) {
    day = Number(preDigit[1]);
  } else if (year && /^(\d{1,2})(\d{4})/u.exec(suffix)) {
    day = Number((/^(\d{1,2})(\d{4})/u.exec(suffix))![1]);
  } else if (/^(\d{1,2})(?!\d)/u.exec(suffix)) {
    day = Number((/^(\d{1,2})(?!\d)/u.exec(suffix))![1]);
  }
  if (!day) {
    for (const [word, num] of ORDINALS) if (t.includes(word)) { day = num; break; }
  }
  assert.ok(day >= 1 && day <= 31, `test reader found a day in ${JSON.stringify(variant)}`);
  return { day, month, year };
}

function expectedDateOf(variant: string, now = new Date()): Date {
  const { day, month, year } = dayMonthOf(variant);
  if (year) return new Date(year, month - 1, day);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const cand = new Date(now.getFullYear(), month - 1, day);
  if (cand.getTime() < today.getTime()) cand.setFullYear(cand.getFullYear() + 1);
  return cand;
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('visit-calendar-term class table: a month-name date is a visit date, remembered, and the booking set stays live', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-visit-cal', V1_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const expect = expectedDateOf(row.variant);
        const expectIso = isoOf(expect);
        const weekend = expect.getDay() === 0 || expect.getDay() === 6;
        const { reply, s } = await h.run(visitSeed, row.variant);
        const slots = s.slots as any;
        assert.doesNotMatch(reply, /немам (?:стан|соодветна опција)|во понудата/iu,
          `${label}: the date is not an area/stock miss: ${reply.slice(0, 180)}`);
        assert.equal(slots.visitDayMemory?.dateIso, expectIso,
          `${label}: visitDayMemory records ${expectIso}: ${JSON.stringify(slots.visitDayMemory)}`);
        assert.deepEqual(slots.visitEbs, [50], `${label}: the visit set stays live`);
        assert.ok(!reply.includes('Евидентен број'), `${label}: no card was served instead of the date`);
        if (row.form === 'date_with_clock') {
          if (weekend) {
            assert.equal(s.state, 'visit_scheduling', `${label}: weekend stays in visit_scheduling`);
            assert.match(reply, /Сабота и недела не работиме/u, `${label}: weekend protocol named: ${reply.slice(0, 180)}`);
          } else {
            assert.equal(s.state, 'owner_checking', `${label}: weekday date+clock starts the owner ask`);
            assert.ok(hasClockHint(slots.visitTime ?? ''), `${label}: the clock is stored`);
            assert.ok((slots.visitTime ?? '').length > 0, `${label}: visitTime recorded`);
            assert.doesNotMatch(reply, /Сабота и недела/u, `${label}: no weekend protocol on a weekday`);
          }
        } else {
          assert.equal(s.state, 'visit_scheduling', `${label}: a day-only date keeps visit_scheduling`);
          if (weekend) {
            assert.match(reply, /Сабота и недела не работиме/u, `${label}: weekend protocol named`);
          } else {
            // The vague-time bank variants ask the clock in two wordings
            // («Во колку часот точно?» / «Во колку?»): both name the clock ask.
            assert.match(reply, /(?:часот|во колку)/iu, `${label}: the exact clock is asked: ${reply.slice(0, 180)}`);
          }
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('visit-calendar-term grammar parity: month-name dates parse, name a day, carry no phantom clock, and check weekends', () => {
  const now = new Date(2026, 11, 29, 10, 0, 0); // Tue 29 Dec 2026
  const jan2 = parseVisitDateTime('НА ВТОРИ ЈАНУАРИ ВО 6', now);
  assert.ok(jan2, 'date with clock parses');
  assert.equal(jan2!.getFullYear(), 2027, 'year rolls over to the next occurrence');
  assert.equal(jan2!.getMonth(), 0, 'January');
  assert.equal(jan2!.getDate(), 2, '2nd');
  assert.equal(jan2!.getHours(), 18, 'bare 6 is 18:00 inside the visit window');
  assert.equal(jan2!.getMinutes(), 0);
  const dayOnly = parseVisitDateTime('втори јануари', now);
  assert.ok(dayOnly, 'day-only calendar date parses');
  assert.equal(dayOnly!.getDate(), 2);
  assert.equal(dayOnly!.getHours(), 12, 'a day alone defaults to midday');
  const explicit = parseVisitDateTime('2 јануари 2027 во 17:30', now);
  assert.ok(explicit, 'explicit year parses');
  assert.equal(explicit!.getFullYear(), 2027);
  assert.equal(explicit!.getHours(), 17);
  assert.equal(explicit!.getMinutes(), 30);
  const english = parseVisitDateTime('on january 2 at 5', now);
  assert.ok(english, 'English month-first parses');
  assert.equal(english!.getDate(), 2);
  assert.equal(english!.getHours(), 17);
  const fused = parseVisitDateTime('навторијануариво6', now);
  assert.ok(fused, 'fused spacing parses');
  assert.equal(fused!.getHours(), 18);

  assert.equal(hasClockHint('втори јануари'), false, 'a day-only calendar date carries no phantom clock (на 2)');
  assert.equal(hasClockHint('на втори јануари во 6'), true, 'date+clock carries a clock');
  assert.equal(namesADay('втори јануари'), true, 'calendar date names a day');
  assert.equal(hasDayWord('NA VTORI JANUAR VO 6'), true, 'hasDayWord accepts a calendar date');
  assert.ok(detectVisitTime('NA VTORI JANUAR VO 6'), 'detectVisitTime accepts a calendar date');
  assert.ok(detectVisitTime('NA VTORI JANUAR'), 'detectVisitTime accepts a day-only calendar date');
  assert.equal(isWeekendTerm('NA VTORI JANUAR VO 6', now), true, '2 Jan 2027 is a Saturday');
  assert.equal(isWeekendTerm('2 март 2027', now), false, '2 Mar 2027 is a Tuesday');
  void todayIso;
});
