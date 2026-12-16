/**
 * THE COMPARISON-REQUEST CLASS TABLE.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-comparison-typos.json. The expected
 * resolution: the comparison/rate-table lane serves the price per m² for the
 * set (the marker's size when the phrase names one, the served set otherwise).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadTypoFile, tableRows, makeClassHandler, seedCards, RATE,
  detectScriptOf, numeralOf, ebsIn,
} from './class-table-harness';

const file = loadTypoFile('comparison');
const rows = tableRows(file);
const FORM_COUNT: Record<string, number> = { set_2: 2, set_3: 3, set_4: 4 };
const RATE_RE = (n: string) => new RegExp(n.replace('.', '[.\\s]?'), 'u');
const POOL4 = [74, 78, 84, 66];

test('comparison class table: every row serves the comparison list for its set', async () => {
  const h = makeClassHandler('ct-cmp');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const count = numeralOf(row.variant) ?? FORM_COUNT[row.form] ?? 4;
      const setEbs = POOL4.slice(0, count);
      const { reply } = await h.run(s => seedCards(s, setEbs), row.variant);
      assert.doesNotMatch(reply, /точните пресметки|Кој станови ги имате предвид/iu,
        `the comparison is answered, never abstained: ${label} → ${reply.slice(0, 240)}`);
      for (const eb of setEbs) {
        assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
          `EB ${eb} is in the comparison: ${label} → ${reply.slice(0, 280)}`);
        assert.ok(RATE_RE(RATE[eb]!).test(reply),
          `rate of EB ${eb}: ${label} → ${reply.slice(0, 280)}`);
      }
      for (const eb of POOL4.filter(n => !setEbs.includes(n))) {
        assert.doesNotMatch(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
          `EB ${eb} is outside the compared set: ${label}`);
      }
      assert.deepEqual(ebsIn(reply).sort((a, b) => a - b), [...setEbs].sort((a, b) => a - b),
        `exactly the compared set is served: ${label} → ${reply.slice(0, 280)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});
