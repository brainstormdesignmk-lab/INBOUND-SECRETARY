/**
 * CLASS — MISSING / TAKEN PROPERTY FOLLOW-UP (operator brief 2026-12-22).
 *
 * Two structural forms drive the whole table (data/lexicon-unavailable-followup-
 * typos.json): `missing_status_question` ("what about it / is it sold / I saw
 * it on the ad") and `release_date_question` ("when will it be free / from
 * which date"). Every row runs TWO turns through the real InboundHandler:
 *   turn 1 — ask about an EB that is not on the live page;
 *   turn 2 — the generated follow-up variant.
 *
 * Missing sale (EB 65): turn 1 serves one of the three operator variants, turn 2
 * answers with the sold-or-withdrawn sentence.
 * Taken rental (EB 61, future `available_from` 2026-02-06): turn 1 serves one
 * of the three taken variants, turn 2 gives the system release date 06.02.2026.
 *
 * The reported capture replay is the multi-EB named visit ("65 МИ СЕ ДОПАДНА И
 * 66 / САКАМ ДА ГИ ВИДАМ"): EB 65 is reported missing, EB 66 (live) still gets
 * the visit fee — one turn, no wrong fee for the ghost.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, POOL } from '../class-table-harness';
import { seedVariants } from '../../src/data/responseBank';

const TAKEN_EB = 61;
const MISSING_EB = 65;
const TAKEN_ROWS = [{ eb: TAKEN_EB, service: 'rent' as const, availableFrom: '2026-02-06' }];

const rows = tableRows(loadTypoFile('unavailable-followup'));
const MISSING_INITIAL_RE =
  /Евидентен број 65 (?:не постои во нашата база на податоци|не е активна понуда на агенцијата|го нема во системот на агенцијата)/u;
const SOLD_OR_WITHDRAWN_RE =
  /Недвижноста е продадена или тргната од агенциската понуда по желба на сопственикот\./u;
const TAKEN_INITIAL_RE =
  /Евидентен број 61 (?:е издаден во моментов|е зафатен моментално|не е слободен во моментов)/u;
const RELEASE_DATE_RE = /Евидентен број 61 ќе биде слободен од 06\.02\.2026/u;
const FEE_RE = /500 денар|Посетата е за|надоместок за посета/iu;

test('unavailable property copy: exactly three missing and three taken variants, frozen', () => {
  const missing = seedVariants('property.missing');
  const taken = seedVariants('property.taken');
  assert.equal(missing.length, 3, missing.join(' | '));
  assert.equal(taken.length, 3, taken.join(' | '));
  assert.equal(new Set(missing).size, 3, 'three distinct missing variants');
  assert.equal(new Set(taken).size, 3, 'three distinct taken variants');
  for (const v of missing) assert.match(v, /\{eb\}/u, v);
  for (const v of taken) assert.match(v, /\{eb\}/u, v);
  assert.equal(seedVariants('property.missing.followup').length, 1);
  assert.match(seedVariants('property.taken.release')[0] ?? '', /\{eb\}[\s\S]*\{date\}/u);
});

test('missing property initial notice: sale EB 65 not in feed is reported missing, no fee', async () => {
  const h = makeClassHandler('ct-unavail-missing', POOL, TAKEN_ROWS);
  const { replies, s } = await h.runSeq(() => {}, ['DALI E DOSTAPEN 65?']);
  assert.match(replies[0] ?? '', MISSING_INITIAL_RE, replies[0]);
  assert.doesNotMatch(replies[0] ?? '', FEE_RE, replies[0]);
  assert.equal(s.slots.unavailableProperty?.eb, MISSING_EB);
  assert.equal(s.slots.unavailableProperty?.kind, 'missing');
  assert.equal(s.slots.propertyId, undefined);
  assert.notEqual(s.state, 'closing');
});

test('taken rental initial notice: EB 61 with future available_from is "taken", no fee', async () => {
  const h = makeClassHandler('ct-unavail-taken', POOL, TAKEN_ROWS);
  const { replies, s } = await h.runSeq(() => {}, ['DALI E DOSTAPEN 61?']);
  assert.match(replies[0] ?? '', TAKEN_INITIAL_RE, replies[0]);
  assert.doesNotMatch(replies[0] ?? '', FEE_RE, replies[0]);
  assert.equal(s.slots.unavailableProperty?.eb, TAKEN_EB);
  assert.equal(s.slots.unavailableProperty?.kind, 'taken');
  assert.equal(s.slots.unavailableProperty?.releaseDate, '2026-02-06');
  assert.equal(s.slots.propertyId, undefined);
  assert.notEqual(s.state, 'closing');
});

test('unavailable follow-up class table: every generated variant reaches the missing/taken answer', async () => {
  const hMissing = makeClassHandler('ct-unavail-table-missing', POOL, TAKEN_ROWS);
  const hTaken = makeClassHandler('ct-unavail-table-taken', POOL, TAKEN_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);

        const miss = await hMissing.runSeq(() => {}, ['DALI E DOSTAPEN 65?', row.variant]);
        assert.match(miss.replies[0] ?? '', MISSING_INITIAL_RE, `missing notice for ${label}: ${miss.replies[0]}`);
        assert.match(miss.replies[1] ?? '', SOLD_OR_WITHDRAWN_RE,
          `sold/withdrawn follow-up answer for ${label}: ${(miss.replies[1] ?? '').slice(0, 240)}`);
        assert.doesNotMatch(miss.replies[1] ?? '', FEE_RE, `follow-up triggers no fee for ${label}`);

        const taken = await hTaken.runSeq(() => {}, ['DALI E DOSTAPEN 61?', row.variant]);
        assert.match(taken.replies[0] ?? '', TAKEN_INITIAL_RE, `taken notice for ${label}: ${taken.replies[0]}`);
        assert.match(taken.replies[1] ?? '', RELEASE_DATE_RE,
          `release-date follow-up answer for ${label}: ${(taken.replies[1] ?? '').slice(0, 240)}`);
        assert.doesNotMatch(taken.replies[1] ?? '', FEE_RE, `follow-up triggers no fee for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('reported replay: "65 МИ СЕ ДОПАДНА И 66 / САКАМ ДА ГИ ВИДАМ" reports 65 missing and keeps live 66', async () => {
  const h = makeClassHandler('ct-unavail-replay', POOL, TAKEN_ROWS);
  const { replies, s } = await h.runSeq(
    seed => { seed.slots.service = 'buy'; },
    ['65 МИ СЕ ДОПАДНА И 66\nСАКАМ ДА ГИ ВИДАМ'],
  );
  const reply = replies[0] ?? '';
  assert.match(reply, MISSING_INITIAL_RE, `EB 65 must be reported missing: ${reply.slice(0, 320)}`);
  assert.match(reply, /Евидентен број 66/u, `live EB 66 must be named: ${reply.slice(0, 320)}`);
  assert.doesNotMatch(reply, /Посетата е за станот со Евидентен број 65/u,
    `no visit subject for the ghost EB 65: ${reply.slice(0, 320)}`);
  assert.match(reply, /500 денар/u, `the visit fee is disclosed for EB 66: ${reply.slice(0, 400)}`);
  assert.equal(s.slots.propertyId, 66, 'anchor is the live EB 66, not the ghost 65');
  assert.equal(s.slots.interestedPropertyId, 66);
  assert.equal(s.slots.feeDisclosed, true, 'fee disclosed for the valid EB');
  assert.equal(s.slots.unavailableProperty?.eb, 65, 'ghost EB recorded for follow-ups');
  assert.equal(s.slots.unavailableProperty?.kind, 'missing');
});

test('reported replay: single missing visit ask gets the missing notice and no fee', async () => {
  const h = makeClassHandler('ct-unavail-visit-missing', POOL, TAKEN_ROWS);
  const { replies, s } = await h.runSeq(seed => { seed.slots.service = 'buy'; }, ['SAKAM DA JA VIDAM 65']);
  assert.match(replies[0] ?? '', MISSING_INITIAL_RE, replies[0]);
  assert.doesNotMatch(replies[0] ?? '', FEE_RE, replies[0]);
  assert.equal(s.slots.feeDisclosed, undefined);
  assert.equal(s.slots.propertyId, undefined);
  assert.equal(s.slots.unavailableProperty?.eb, 65);
});

test('reported replay: taken rental visit ask gets the taken notice and no fee', async () => {
  const h = makeClassHandler('ct-unavail-visit-taken', POOL, TAKEN_ROWS);
  const { replies, s } = await h.runSeq(seed => { seed.slots.service = 'rent'; }, ['SAKAM DA JA VIDAM 61']);
  assert.match(replies[0] ?? '', TAKEN_INITIAL_RE, replies[0]);
  assert.doesNotMatch(replies[0] ?? '', FEE_RE, replies[0]);
  assert.equal(s.slots.feeDisclosed, undefined);
  assert.equal(s.slots.propertyId, undefined);
  assert.equal(s.slots.unavailableProperty?.eb, TAKEN_EB);
  assert.equal(s.slots.unavailableProperty?.kind, 'taken');
});
