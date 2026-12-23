/**
 * CLASS L — «БО БИЗБЕГОВО ИМАТЕ НЕШТО?» (operator brief 2026-12-22, [17:36]
 * capture).
 *
 * The old lane answered with the city-wide no-match («Моментално во системот
 * нема куќи…») and lost the named neighborhood. The contract now:
 *   - every row searches Визбегово with the current criteria;
 *   - when Визбегово holds matching stock, the card(s) are served;
 *   - when it holds none, the reply says so, offers the neighborhoods that DO
 *     hold matching stock, ends with a question, sets `anywhere`, and never
 *     re-asks the criteria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const rows = tableRows(loadTypoFile('neighborhood-search'));
const VIZ = 'Визбегово';
const MATCH_EB_RE = /Евидентен број 62(?!\d)/u;
const CRITERIA_ASK_RE = /колку спални|колку евра|буџет|каде сакате|во која населба|which neighborhood|how many bedrooms|your budget/iu;
const QUESTION_END_RE = /\?\s*$/u;

test('neighborhood-search class table: every row finds Визбегово stock under the carried criteria', async () => {
  const h = makeClassHandler('ct-nb-search', BATCH_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run((seed) => {
          seed.state = 'presentation';
          seed.slots.service = 'buy';
          seed.slots.house = true;
          seed.slots.bedrooms = 3;
          seed.slots.budget = '120000';
        }, row.variant);
        assert.match(reply, MATCH_EB_RE, `Визбегово house EB 62 served for ${label}: ${reply.slice(0, 400)}`);
        assert.match(reply, new RegExp(VIZ, 'u'), `reply names ${VIZ} for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, CRITERIA_ASK_RE, `criteria are not re-asked for ${label}: ${reply.slice(0, 300)}`);
        assert.equal(s.slots.location, VIZ, `location locked to ${VIZ} for ${label}: ${s.slots.location}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('neighborhood-search class table: with no matching stock in Визбегово every row names the area, offers Бутел and asks a question', async () => {
  // Extra cheap 3-bedroom house in Бутел (EB 65): under the 80.000 cap
  // Визбегово holds nothing, Бутел holds EB 65.
  const rowsWithButel = [
    ...BATCH_ROWS,
    { eb: 65, id: 65, uuid: 'house-uuid-65', location: 'Бутел', address: 'УЛ. БУТЕЛ 3', price: 80000, bedrooms: 3, sqm: 180, size: '180 м²', service: 'buy' as const, house: true },
  ];
  const h = makeClassHandler('ct-nb-search-empty', rowsWithButel);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run((seed) => {
          seed.state = 'presentation';
          seed.slots.service = 'buy';
          seed.slots.house = true;
          seed.slots.bedrooms = 3;
          seed.slots.budget = '80000';
        }, row.variant);
        assert.match(reply, /Визбегово/u, `names the asked area for ${label}: ${reply.slice(0, 300)}`);
        assert.match(reply, /немам|нема/iu, `says there is no matching stock for ${label}: ${reply.slice(0, 300)}`);
        assert.match(reply, /Бутел/u, `offers Бутел as the neighborhood with matching stock for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, /Евидентен број 65/u, `no card in the no-stock offer for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, /Моментално во системот/u, `not the old city-wide no-match for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, CRITERIA_ASK_RE, `criteria not re-asked for ${label}: ${reply.slice(0, 300)}`);
        assert.match(reply.trim(), QUESTION_END_RE, `ends with a question for ${label}: ${reply.slice(-120)}`);
        assert.equal(s.slots.anywhere, true, `anywhere set for ${label}`);
        assert.equal(s.slots.location, undefined, `location cleared for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('neighborhood-search reported replay: «БО БИЗБЕГОВО ИМАТЕ НЕШТО ?» searches Визбегово, not the whole city', async () => {
  const h = makeClassHandler('ct-nb-search-replay', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((seed) => {
      seed.state = 'presentation';
      seed.slots.service = 'buy';
      seed.slots.house = true;
      seed.slots.bedrooms = 3;
      seed.slots.budget = '120000';
    }, 'БО БИЗБЕГОВО ИМАТЕ НЕШТО ?');
    assert.match(reply, MATCH_EB_RE, `serves the Визбегово house EB 62: ${reply.slice(0, 400)}`);
    assert.equal(s.slots.location, VIZ);
    assert.doesNotMatch(reply, /Моментално во системот/u);
  } finally {
    console.log = origLog;
  }
});
