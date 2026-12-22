/**
 * CLASS G — REGION AS FILTER (Bunjakovets / Roosevelt).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-region-filter-typos.json. A named region/street is
 * a FILTER, not a discovery question and not a pair reply: the handler must
 * serve ALL matching options in the named region(s) at once (the six flats
 * around Bunjakovets/Roosevelt), and exclude the far Vodno flat (51).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { loadConfig } from '../../src/config';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { RELATED_ROWS, seedRegion } from './related-three-fixture';

const cfg = loadConfig();
const hasMap = !!cfg.skopjePoisDb && fs.existsSync(cfg.skopjePoisDb);
const rows = tableRows(loadTypoFile('region-filter'));
const REGION6 = [95, 66, 77, 74, 84, 78];
const DISCOVERY_RE = /колку соби|спални соби|колку евра|буџет|bedrooms|budget/iu;
const PAIR_RE = /Еве по една опција|по една опција близу|една опција на/iu;

test('region-filter class table: every row serves all six options in the named region(s), never a pair', { skip: !hasMap && 'no offline map' }, async () => {
  const h = makeClassHandler('ct-region-filter', RELATED_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedRegion, row.variant);
        for (const eb of REGION6) {
          assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
            `all region options include EB ${eb} for ${label}: ${reply.slice(0, 360)}`);
        }
        assert.doesNotMatch(reply, /Евидентен број 51(?!\d)/u,
          `far Vodno flat 51 is outside the region for ${label}: ${reply.slice(0, 360)}`);
        assert.doesNotMatch(reply, DISCOVERY_RE,
          `region is a filter, not a discovery ask, for ${label}: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, PAIR_RE,
          `region filter serves all options, not a pair, for ${label}: ${reply.slice(0, 260)}`);
        assert.match(reply, /Буњаковец|Рузвелтова/u,
          `reply names the region/street for ${label}: ${reply.slice(0, 260)}`);
        const rf = (s.slots as unknown as { regionFilter?: string[] }).regionFilter;
        assert.ok(Array.isArray(rf) && rf.length >= 1, `regionFilter slot recorded for ${label}`);
        assert.ok((s.slots.poiPlaces?.length ?? 0) >= 1, `region places recorded for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('region-filter reported replay: the reported full phrase serves all six region flats', { skip: !hasMap && 'no offline map' }, async () => {
  const h = makeClassHandler('ct-region-filter-replay', RELATED_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedRegion, 'ОКОЛУ БУЊАКОВЕЦ РЕОНОТ МИ Е ИНТЕРЕСЕН ИЛИ НА РУЗВЕЛТОВА');
    for (const eb of REGION6) {
      assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'), `replay EB ${eb}: ${reply.slice(0, 360)}`);
    }
    assert.doesNotMatch(reply, /Евидентен број 51(?!\d)/u);
    assert.doesNotMatch(reply, DISCOVERY_RE);
    const rf = (s.slots as unknown as { regionFilter?: string[] }).regionFilter;
    assert.ok(rf && rf.length === 2, `both regions recorded: ${JSON.stringify(rf)}`);
  } finally {
    console.log = origLog;
  }
});
