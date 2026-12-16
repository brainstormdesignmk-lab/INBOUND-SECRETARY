/**
 * THE SET-MARKER CLASS TABLE (Pattern 2 + Pattern 9).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-set-markers-typos.json. The expected
 * resolution: the marker names a size (2/3/4/5) or the served set ('any'),
 * and the rate answer serves exactly that set with every rate.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadTypoFile, tableRows, makeClassHandler, seedCards, RATE,
  detectScriptOf, numeralOf, ebsIn,
} from './class-table-harness';

const file = loadTypoFile('set-markers');
const rows = tableRows(file);
const RATE_RE = /(?:по\s*м|за\s*м|м[²2]|квадрат|per\s+(?:square\s+)?(?:m|metre|meter)|price\s+per|by\s+price\s+per)/iu;
const rateRe = (n: string) => new RegExp(n.replace('.', '[.\\s]?'), 'u');
const POOL5 = [74, 78, 84, 66, 90];

test('set-markers class table: every row resolves the served set it names', async () => {
  const h = makeClassHandler('ct-set');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const num = numeralOf(row.variant);
      if (row.form === 'numeral') {
        assert.ok(num !== undefined, `a numeral row carries a numeral value: ${label}`);
      }
      const expected = row.form === 'numeral' || row.form === 'combination' ? num : undefined;
      const setEbs = expected === undefined ? [74, 78, 84, 66] : POOL5.slice(0, expected);
      const suffix = RATE_RE.test(row.variant) ? ''
        : row.language === 'English' ? ' price per m²' : ' по м²';
      const { reply } = await h.run(s => seedCards(s, setEbs), row.variant + suffix);
      assert.doesNotMatch(reply, /Кој станови ги имате предвид|точните пресметки/iu,
        `the set is served, never abstained: ${label} → ${reply.slice(0, 240)}`);
      for (const eb of setEbs) {
        assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
          `EB ${eb} is in the served set: ${label} → ${reply.slice(0, 260)}`);
        assert.ok(rateRe(RATE[eb]!).test(reply),
          `rate of EB ${eb}: ${label} → ${reply.slice(0, 260)}`);
      }
      for (const eb of POOL5.filter(n => !setEbs.includes(n))) {
        assert.doesNotMatch(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
          `EB ${eb} is outside the named set: ${label}`);
      }
      assert.deepEqual(ebsIn(reply).sort((a, b) => a - b), [...setEbs].sort((a, b) => a - b),
        `exactly the named set is served: ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});
