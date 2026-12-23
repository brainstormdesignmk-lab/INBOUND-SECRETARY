/**
 * CLASS J — A HOUSE SEARCH ANCHORED ON A PLACE (operator brief 2026-12-22,
 * [17:35] capture: «ЗА КУЌА СУМ ЗАИНТЕРЕСИРАН / САКАМ ДА КУПАМ НАКАЈ
 * ЛИСИЧЕ»).
 *
 * The place ring and every fallback tier must keep the category invariant: a
 * house search never serves an apartment because it stood closer to the place,
 * and a flat funnel never serves a house/плац. The fixture puts apartment
 * EB 55 in Влае (closest) and house EB 56/57/58 in Влае; EB 55 must never
 * appear in a house answer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const rows = tableRows(loadTypoFile('place-ring-house'));
const APT_EB_RE = /Евидентен број 55(?!\d)/u;
const HOUSE_EB_RE = /Евидентен број (?:56|57|58)(?!\d)/u;
const FEE_RE = /500 денар|Посетата е за|надоместок за посета/iu;

test('place-ring-house class table: every row locks house=true and never serves apartment EB 55', async () => {
  const h = makeClassHandler('ct-ring-house', BATCH_ROWS);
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
          seed.state = 'discovery';
          seed.slots.service = 'buy';
        }, row.variant);
        assert.equal(s.slots.house, true, `house slot set for ${label}: ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, APT_EB_RE, `apartment EB 55 excluded from a house search for ${label}: ${reply.slice(0, 300)}`);
        if (HOUSE_EB_RE.test(reply)) {
          assert.doesNotMatch(reply, /Станот под Евидентен број|Станот Евидентен број/iu,
            `a house card, never the apartment card, for ${label}: ${reply.slice(0, 260)}`);
        }
        assert.doesNotMatch(reply, FEE_RE, `no fee on a house search for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('place-ring-house reported replay: «САКАМ ДА КУПАМ КУЌА ВО БЛИЗИНА НА ВЛАЕ» never serves apartment EB 55', async () => {
  const h = makeClassHandler('ct-ring-house-replay', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((seed) => {
      seed.state = 'discovery';
      seed.slots.service = 'buy';
      seed.slots.bedrooms = 3;
      seed.slots.budget = '120000';
    }, 'САКАМ ДА КУПАМ КУЌА ВО БЛИЗИНА НА ВЛАЕ');
    assert.equal(s.slots.house, true);
    assert.doesNotMatch(reply, APT_EB_RE, `EB 55 is an apartment and must not be served: ${reply.slice(0, 400)}`);
    assert.match(reply, HOUSE_EB_RE, `a real Влае house is served instead: ${reply.slice(0, 400)}`);
    assert.doesNotMatch(reply, /Станот под Евидентен број 55/iu);
  } finally {
    console.log = origLog;
  }
});

test('place-ring-house category invariant: a flat funnel never serves a house or плац', async () => {
  const h = makeClassHandler('ct-ring-invariant', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((seed) => {
      seed.state = 'discovery';
      seed.slots.service = 'buy';
      seed.slots.house = false;
      seed.slots.bedrooms = 3;
      seed.slots.location = 'Влае';
      seed.slots.budget = '150000';
    }, 'СТАНОВИ ВО ВЛАЕ');
    assert.equal(s.slots.house, false);
    assert.doesNotMatch(reply, /Евидентен број (?:56|57|58|70|71|72)(?!\d)/u,
      `house/plac EBs excluded from a flat search: ${reply.slice(0, 400)}`);
  } finally {
    console.log = origLog;
  }
});
