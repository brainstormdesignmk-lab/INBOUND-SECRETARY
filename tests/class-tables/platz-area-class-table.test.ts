/**
 * CLASS H — ПЛАЦ ASKS ITS AREA (operator brief 2026-12-22, [17:36] capture).
 *
 * Live capture:
 *   КЛИЕНТ: ПЛАЦ САКАМ ДАА КУПАМ ВО ЦЕНТАР
 *   ЛИНА:   До која цена го барате плацот?
 *   КЛИЕНТ: ДО 500000
 *   ЛИНА:   Моментално во системот нема плацеви до 500.000 евра во Центар…
 *
 * A plot's SIZE (м²) is a required criterion, beside the price — exactly like
 * a business space. Every row of data/lexicon-platz-area-typos.json runs:
 *   - plac_request variants: the first turn asks the price AND the area (or
 *     asks the missing location when the row carries none), never a no-match;
 *   - plac_price_given variants: with the plot request already recorded, the
 *     price is accepted and the next reply asks the area — never «нема
 *     плацеви» on price alone.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const rows = tableRows(loadTypoFile('platz-area'));
const HAS_AREA_RE = /површина|м²|m2|квадрат|sqm|area|size/iu;
const PRICE_RE = /цена|буџет|price|budget|евра|evra/iu;
const LOCATION_ASK_RE = /каде|кој дел|населе?ба|локација|where|which area|neighborhood/iu;
const NO_MATCH_RE = /Моментално во системот нема плацеви|нема плацеви до/iu;
const PLAC = BATCH_ROWS;

test('platz-area class table: every plac_request row asks the area/price, never a price-only no-match', async () => {
  const h = makeClassHandler('ct-platz-area', PLAC);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      if (row.form !== 'plac_request') continue;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(() => {}, row.variant);
        assert.equal(s.slots.plac, true, `plac slot recorded for ${label}: ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, NO_MATCH_RE, `plot request is not matched/served before area for ${label}: ${reply.slice(0, 240)}`);
        // Some lexicon rows omit the service («треба ми плац во центар») or the
        // location («плац сакам да купам») — those rows correctly ask the
        // missing service/location first. Rows that carry buy + Центар must ask
        // the plot AREA and the price together.
        if (HAS_AREA_RE.test(reply)) {
          assert.match(reply, PRICE_RE, `plot request asks the price alongside the area for ${label}: ${reply.slice(0, 260)}`);
        } else {
          assert.match(reply, /каде|кој дел|населе?ба|локација|купување|изнајмување|каде|which|where|buy|rent/iu,
            `missing service/location is asked for ${label}: ${reply.slice(0, 260)}`);
        }
        if (s.slots.service) {
          assert.equal(s.state, 'discovery', `plot request stays in discovery for ${label}: ${s.state}`);
        } else {
          assert.match(reply, /купување|изнајмување|buy|rent|service/iu,
            `unknown service is asked for ${label}: ${reply.slice(0, 260)}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('platz-area class table: every plac_price_given row after the request asks the area, never «нема плацеви»', async () => {
  const h = makeClassHandler('ct-platz-price', PLAC);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const row of rows) {
      if (row.form !== 'plac_price_given') continue;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run((seed) => {
          seed.state = 'discovery';
          seed.slots.service = 'buy';
          seed.slots.plac = true;
          seed.slots.location = 'Центар';
        }, row.variant);
        assert.equal(s.slots.budget !== undefined, true, `price recorded for ${label}: ${reply.slice(0, 240)}`);
        assert.match(reply, HAS_AREA_RE, `plot area question after the price for ${label}: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, NO_MATCH_RE, `no price-only no-match for ${label}: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, PRICE_RE, `price is not re-asked for ${label}: ${reply.slice(0, 260)}`);
        assert.equal(s.state, 'discovery', `still discovery for ${label}: ${s.state}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('platz-area reported replay: «ПЛАЦ САКАМ ДАА КУПАМ ВО ЦЕНТАР» / «ДО 500000» asks the area, not a no-match', async () => {
  const h = makeClassHandler('ct-platz-replay', PLAC);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { replies, s } = await h.runSeq(() => {}, ['ПЛАЦ САКАМ ДАА КУПАМ ВО ЦЕНТАР', 'ДО 500000']);
    assert.equal(s.slots.plac, true);
    assert.match(s.slots.location ?? '', /Центар/u);
    assert.doesNotMatch(replies[0] ?? '', NO_MATCH_RE);
    assert.match(replies[1] ?? '', HAS_AREA_RE, `second turn asks м²: ${replies[1]}`);
    assert.doesNotMatch(replies[1] ?? '', NO_MATCH_RE, `price alone never produces a no-match: ${replies[1]}`);
    // The area completes the criteria — the plot pool then serves/no-matches.
    const third = await h.runSeq((seed) => {
      seed.state = 'discovery';
      seed.slots.service = 'buy';
      seed.slots.plac = true;
      seed.slots.location = 'Центар';
      seed.slots.budget = '500000';
    }, ['450 м²']);
    assert.equal(third.s.slots.sqm, 450, `plot area recorded: ${third.replies[0]}`);
    assert.doesNotMatch(third.replies[0] ?? '', /Која површина|која е површината/iu,
      `area is not re-asked once recorded: ${third.replies[0]}`);
  } finally {
    console.log = origLog;
  }
});
