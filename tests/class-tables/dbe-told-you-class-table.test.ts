/**
 * CLASS I — THE «ДБЕ» TYPO AND THE TOLD-YOU CORRECTION (operator brief
 * 2026-12-22, [17:34] capture).
 *
 * Live capture:
 *   КЛИЕНТ: ДБЕ СПАЛНИ / ДО 120000
 *   ЛИНА:   Колку спални соби би биле идеални за куќата…   (bedrooms dropped)
 *   КЛИЕНТ: ДБЕ СПАЛНИ ТИ КАЖАВ
 *   ЛИНА:   …со колку спални соби…                          (bedrooms re-asked)
 *
 * Every row of data/lexicon-dbe-told-you-typos.json:
 *   - dbe_bedrooms: the slip «дбе» / «dbe» folds to «две» / «dve» and the
 *     room count lands in the notebook (две спални → 3-собен convention),
 *     with no bedroom question repeated;
 *   - dbe_told_you: the correction turn applies the criterion it REPEATS to
 *     the notebook before replying — the answer names the recorded criterion
 *     and never re-asks the bedrooms.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const rows = tableRows(loadTypoFile('dbe-told-you'));
const ASK_BEDROOMS_RE = /колку спални|со колку спални|каков распоред|how many bedrooms|which bedroom/i;
const BUDGET_ASK_RE = /цена|price|budget|буџет|износ/iu;
const CRITERIA_RE = /две спални|2 спални|3 спални|two bedrooms|120\.000|120000/iu;

test('dbe-told-you class table: every dbe_bedrooms row records 3 room-count and never drops the bedrooms', async () => {
  const h = makeClassHandler('ct-dbe-bedrooms', BATCH_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      if (row.form !== 'dbe_bedrooms') continue;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run((seed) => {
          seed.state = 'discovery';
          seed.slots.service = 'buy';
          seed.slots.house = true;
          seed.slots.location = 'Ново Лисиче';
        }, row.variant);
        // The room-count convention is the product's own: «спални» → bedrooms
        // + 1 (= 3 for две спални), while «соби» is the direct room count (= 2).
        const expectedRooms = /спалн|spaln|bedroom/i.test(row.variant) ? 3 : 2;
        assert.equal(s.slots.bedrooms, expectedRooms, `bedrooms recorded for ${label}: ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, ASK_BEDROOMS_RE, `bedrooms not re-asked for ${label}: ${reply.slice(0, 260)}`);
        assert.match(reply, BUDGET_ASK_RE, `the next missing criterion is the price for ${label}: ${reply.slice(0, 260)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('dbe-told-you class table: every dbe_told_you row applies its repeated criterion and never re-asks bedrooms', async () => {
  const h = makeClassHandler('ct-dbe-toldyou', BATCH_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const row of rows) {
      if (row.form !== 'dbe_told_you') continue;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run((seed) => {
          seed.state = 'discovery';
          seed.slots.service = 'buy';
          seed.slots.house = true;
          seed.slots.location = 'Ново Лисиче';
        }, row.variant);
        assert.equal(s.slots.bedrooms, 3, `repeated bedrooms applied for ${label}: ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, ASK_BEDROOMS_RE, `bedrooms not re-asked for ${label}: ${reply.slice(0, 260)}`);
        assert.match(reply, CRITERIA_RE, `the reply names the recorded criterion for ${label}: ${reply.slice(0, 260)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('dbe-told-you reported replay: the [17:34] capture keeps «две спални» and the price, no bedroom re-ask', async () => {
  const h = makeClassHandler('ct-dbe-replay', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { replies, s } = await h.runSeq(() => {}, [
      'ЗА КУЌА СУМ ЗАИНТЕРЕСИРАН\nСАКАМ ДА КУПАМ НАКАЈ ЛИСИЧЕ НЕКОЈА',
      'ДБЕ СПАЛНИ\nДО 120000',
      'ДБЕ СПАЛНИ ТИ КАЖАВ',
    ]);
    assert.equal(s.slots.bedrooms, 3, `bedrooms recorded from the typo turn: ${replies[1]}`);
    assert.equal(s.slots.budget, '120000', `budget recorded: ${(s.slots as { budget?: string }).budget}`);
    assert.equal(s.slots.house, true);
    assert.match(s.slots.location ?? '', /Лисиче/u);
    assert.doesNotMatch(replies[1] ?? '', ASK_BEDROOMS_RE, `typo turn does not re-ask bedrooms: ${replies[1]}`);
    assert.doesNotMatch(replies[2] ?? '', ASK_BEDROOMS_RE, `told-you turn does not re-ask bedrooms: ${replies[2]}`);
    // The criteria survive the correction turn in every lane (in discovery the
    // recall line names them; when stock is already on the table the turn must
    // still keep them without asking the bedrooms again).
    assert.equal(s.slots.bedrooms, 3);
    assert.equal(s.slots.budget, '120000');
    const recallH = makeClassHandler('ct-dbe-recall', BATCH_ROWS);
    const recall = await recallH.run((seed) => {
      seed.state = 'discovery';
      seed.slots.service = 'buy';
      seed.slots.house = true;
      seed.slots.location = 'Ново Лисиче';
    }, 'ДБЕ СПАЛНИ ТИ КАЖАВ');
    assert.match(recall.reply, /две спални/iu, `discovery recall names the recorded criterion: ${recall.reply}`);
    assert.doesNotMatch(recall.reply, ASK_BEDROOMS_RE);
  } finally {
    console.log = origLog;
  }
});
