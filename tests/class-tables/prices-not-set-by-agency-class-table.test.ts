/**
 * CLASS — PRICES NOT SET BY THE AGENCY (the 10:45 capture, Class I).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-prices-not-set-by-agency-typos.json. A negative
 * price evaluation («СКАПИ СЕ ЦЕНИВЕ») gets the agency-does-not-set-prices
 * copy: never the exhausted-options reply, never a criteria ask and never the
 * "look in another part of the city" drift.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards } from '../class-table-harness';

const rows = tableRows(loadTypoFile('prices-not-set-by-agency'));

const AGENCY_PRICE_RE = /Агенцијата не ги формира цените на недвижностите/u;
const EXHAUSTED_DRIFT_RE = /исцрпивме|исцрпени|моментално расположливи опции|друг дел од градот|друга населба|another part of the city|exhausted|no other options/iu;
const CRITERIA_ASK_RE = /спални соби|колку соби|колку евра|буџет|кои се Вашите барања|во кој дел од градот|на која локација|bedrooms|budget|which part of the city|what area/iu;

test('prices-not-set-by-agency class table: every negative price evaluation serves the owner-set-price copy', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-prices-not-set');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply } = await h.run(seed => {
          seedCards(seed, [74, 78]);
          seed.state = 'presentation';
          seed.slots.location = 'Центар';
        }, row.variant);
        assert.match(reply, AGENCY_PRICE_RE, `the agency-does-not-set-prices copy for ${label}: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, EXHAUSTED_DRIFT_RE, `not the exhausted/drift reply for ${label}: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, CRITERIA_ASK_RE, `no criteria ask for ${label}: ${reply.slice(0, 260)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('prices-not-set-by-agency reported replay: «СКАПИ СЕ ЦЕНИВЕ» is the owner-set-price answer', async () => {
  const h = makeClassHandler('ct-prices-not-set-replay');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply } = await h.run(seed => {
      seedCards(seed, [74, 78]);
      seed.state = 'presentation';
      seed.slots.location = 'Маџар Маало';
    }, 'СКАПИ СЕ ЦЕНИВЕ');
    assert.match(reply, AGENCY_PRICE_RE, `the field row gets the owner-set-price copy: ${reply.slice(0, 300)}`);
    assert.doesNotMatch(reply, EXHAUSTED_DRIFT_RE, `not the exhausted reply: ${reply.slice(0, 300)}`);
    assert.doesNotMatch(reply, CRITERIA_ASK_RE, `no criteria ask: ${reply.slice(0, 300)}`);
  } finally {
    console.log = origLog;
  }
});
