/**
 * CLASS K — «ВО КОЈА НАСЕЛБА ИМАТЕ ДОБРИ КУЌИ НА ПРОДАЖБА» (operator brief
 * 2026-12-22, [17:35] capture).
 *
 * The old answer served ONE pair from one neighborhood. The contract now:
 * an inventory list grouped by neighborhood — every neighborhood that holds
 * matching stock with its count and price range, no cards, `anywhere` set,
 * and a question offering to show options in one of the listed areas.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const rows = tableRows(loadTypoFile('which-neighborhood'));
const PAIR_RE = /Еве два предлога|Еве една опција|Еве по една опција|two (?:options|suggestions)/iu;
const CARD_RE = /Евидентен број \d+.*(?:се наоѓа|Цената е)/su;
const QUESTION_END_RE = /\?\s*$/u;

test('which-neighborhood class table: every row lists the neighborhoods with count and price range, not one pair', async () => {
  const h = makeClassHandler('ct-which-nb', BATCH_ROWS);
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
        }, row.variant);
        for (const area of ['Влае', 'Бутел', 'Визбегово', 'Центар']) {
          assert.match(reply, new RegExp(area, 'u'), `neighborhood list names ${area} for ${label}: ${reply.slice(0, 400)}`);
        }
        assert.match(reply, /Влае\s*[—–-]\s*3 опции/u, `count 3 for Влае for ${label}: ${reply.slice(0, 400)}`);
        assert.match(reply, /Влае\s*[—–-]\s*3 опции\s*\(40\.000[–-]150\.000 евра\)/u,
          `price range 40.000–150.000 for Влае for ${label}: ${reply.slice(0, 400)}`);
        assert.match(reply, /Бутел\s*[—–-]\s*2 опции/u, `count 2 for Бутел for ${label}: ${reply.slice(0, 400)}`);
        assert.match(reply, /Визбегово\s*[—–-]\s*2 опции/u, `count 2 for Визбегово for ${label}: ${reply.slice(0, 400)}`);
        assert.match(reply, /Центар\s*[—–-]\s*1 опција/u, `count 1 for Центар for ${label}: ${reply.slice(0, 400)}`);
        assert.doesNotMatch(reply, PAIR_RE, `not a single pair for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, CARD_RE, `no property cards in an inventory list for ${label}: ${reply.slice(0, 300)}`);
        assert.match(reply.trim(), QUESTION_END_RE, `ends with a question for ${label}: ${reply.slice(-120)}`);
        assert.equal(s.slots.anywhere, true, `anywhere set for ${label}`);
        assert.equal(s.slots.location, undefined, `no single location locked for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('which-neighborhood reported replay: [17:35] capture lists every neighborhood holding houses for sale', async () => {
  const h = makeClassHandler('ct-which-nb-replay', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((seed) => {
      seed.state = 'presentation';
      seed.slots.service = 'buy';
      seed.slots.house = true;
      seed.slots.bedrooms = 3;
      seed.slots.budget = '120000';
    }, 'ВО КОЈА НАСЕЛБА ИМАТЕ ДОБРИ КУЌИ НА ПРОДАЖБА');
    assert.match(reply, /Влае/u, `lists Влае: ${reply.slice(0, 400)}`);
    assert.match(reply, /Визбегово/u, `lists Визбегово: ${reply.slice(0, 400)}`);
    assert.doesNotMatch(reply, PAIR_RE, `not the old single pair: ${reply.slice(0, 300)}`);
    assert.doesNotMatch(reply, /Евидентен број 56/u, `inventory list serves no card: ${reply.slice(0, 300)}`);
    assert.match(reply.trim(), QUESTION_END_RE);
    assert.equal(s.slots.anywhere, true);
  } finally {
    console.log = origLog;
  }
});
