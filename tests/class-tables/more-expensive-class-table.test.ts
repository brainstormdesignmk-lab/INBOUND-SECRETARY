/**
 * CLASS M — «МОЖЕ И ПОСКАПО НЕШТО ВО БУТЕЛ ИЛИ ВИЗБЕГОВО» / «ПОСКАПО ТИ
 * РЕКОВ» (operator brief 2026-12-22, [17:36] capture).
 *
 * The old lane answered the old cap no-match again (the told-you turn even
 * re-quoted «до 120.000 евра») and ignored the named neighborhoods. The
 * contract now:
 *   - the old cap moves to `priceMin` (the floor), `budget` is cleared,
 *     `budgetWaived` + `priceExtended` + `priceExtendedFrom` are recorded;
 *   - the reply serves rows STRICTLY ABOVE the old cap (never the same
 *     no-match, never «До која цена»);
 *   - when the phrase names places, only those neighborhoods are searched;
 *   - the told-you correction applies the same extension with no re-ask.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const rows = tableRows(loadTypoFile('more-expensive'));
const OLD_CAP_ASK_RE = /До која цена|максималниот буџет|кој е буџетот|what is your budget|price range/iu;
const NO_MATCH_RE = /Моментално во системот нема куќи|Во моментов немам поскапи опции/iu;
const BUTEL_RE = /Бутел/u;
const VIZ_RE = /Визбегово/u;

test('more-expensive class table: every row lifts the old cap to priceMin and serves rows above it', async () => {
  const h = makeClassHandler('ct-more-expensive', BATCH_ROWS);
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
          seed.slots.house = true;
          seed.slots.bedrooms = 3;
          seed.slots.budget = '120000';
        }, row.variant);
        assert.equal(s.slots.budget, undefined, `budget cleared for ${label}: ${reply.slice(0, 240)}`);
        assert.equal(s.slots.priceMin, '120000', `old cap becomes the floor slot for ${label}`);
        assert.equal(s.slots.priceExtended, true, `priceExtended recorded for ${label}`);
        assert.equal(s.slots.priceExtendedFrom, '120000', `priceExtendedFrom recorded for ${label}`);
        assert.equal(s.slots.budgetWaived, true, `budgetWaived recorded for ${label}`);
        assert.doesNotMatch(reply, OLD_CAP_ASK_RE, `old cap is not re-asked for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, NO_MATCH_RE, `the old impossible no-match is not repeated for ${label}: ${reply.slice(0, 300)}`);
        if (row.form === 'more_expensive_with_places') {
          // The structural form's variants name different places: the full
          // phrase has Бутел или Визбегово, but there are also «поскапо во
          // Визбегово», «поскапо нешто во Бутел» and «...во Бутел или Влае».
          // Expect the places the ROW names, and never the unnamed ones.
          const wantsButel = /бутел|butel/i.test(row.variant);
          const wantsViz = /визбег|vizbeg/i.test(row.variant);
          const wantsVlae = /влае|vlae/i.test(row.variant);
          if (wantsButel) assert.match(reply, BUTEL_RE, `named Бутел is searched for ${label}: ${reply.slice(0, 400)}`);
          if (wantsViz) assert.match(reply, VIZ_RE, `named Визбегово is searched for ${label}: ${reply.slice(0, 400)}`);
          if (wantsVlae) assert.match(reply, /Влае/u, `named Влае is searched for ${label}: ${reply.slice(0, 400)}`);
          if (!wantsVlae) assert.doesNotMatch(reply, /Влае/u, `unnamed Влае is excluded for ${label}: ${reply.slice(0, 300)}`);
          if (!wantsViz) assert.doesNotMatch(reply, /Визбегово/u, `unnamed Визбегово is excluded for ${label}: ${reply.slice(0, 300)}`);
          if (!wantsButel) assert.doesNotMatch(reply, /Бутел/u, `unnamed Бутел is excluded for ${label}: ${reply.slice(0, 300)}`);
          if (wantsButel || wantsViz) {
            assert.match(reply, /Евидентен број (?:60|61|57|58)(?!\d)/u,
              `a pricier house in the named areas is served for ${label}: ${reply.slice(0, 400)}`);
          }
        } else {
          assert.match(reply, /Евидентен број (?:57|58|60|61)(?!\d)/u,
            `a really pricier option is served for ${label}: ${reply.slice(0, 400)}`);
          assert.doesNotMatch(reply, /Евидентен број (?:55|56|59|62)(?!\d)/u,
            `rows at or under the old cap are excluded for ${label}: ${reply.slice(0, 300)}`);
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

test('more-expensive reported replay: [17:36] «МОЖЕ И ПОСКАПО НЕШТО ВО БУТЕЛ ИЛИ ВИЗБЕГОВО» serves the named areas, not the old cap', async () => {
  const h = makeClassHandler('ct-more-expensive-replay', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((seed) => {
      seed.state = 'presentation';
      seed.slots.service = 'buy';
      seed.slots.house = true;
      seed.slots.bedrooms = 3;
      seed.slots.budget = '120000';
    }, 'МОЖЕ И ПОСКАПО НЕШТО ВО БУТЕЛ ИЛИ ВИЗБЕГОВО');
    assert.equal(s.slots.budget, undefined);
    assert.equal(s.slots.priceMin, '120000');
    assert.equal(s.slots.priceExtended, true);
    assert.match(s.slots.location ?? '', /Бутел/u, `named areas recorded: ${s.slots.location}`);
    assert.match(s.slots.location ?? '', /Визбегово/u, `named areas recorded: ${s.slots.location}`);
    assert.match(reply, BUTEL_RE);
    assert.match(reply, VIZ_RE);
    assert.match(reply, /Евидентен број (?:60|61)(?!\d)/u, `serves pricier named-area rows: ${reply.slice(0, 400)}`);
    assert.doesNotMatch(reply, OLD_CAP_ASK_RE, `no old-cap re-ask: ${reply.slice(0, 300)}`);
    assert.doesNotMatch(reply, /до 120\.000 евра/iu, `the rejected cap is never quoted again: ${reply.slice(0, 300)}`);
  } finally {
    console.log = origLog;
  }
});

test('more-expensive told-you replay: «ПОСКАПО ТИ РЕКОВ» extends without warning/re-ask', async () => {
  const h = makeClassHandler('ct-more-expensive-toldyou', BATCH_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((seed) => {
      seed.state = 'presentation';
      seed.slots.service = 'buy';
      seed.slots.house = true;
      seed.slots.bedrooms = 3;
      seed.slots.budget = '120000';
      seed.slots.presentedIds = [56];
    }, 'ПОСКАПО ТИ РЕКОВ');
    assert.equal(s.slots.budget, undefined);
    assert.equal(s.slots.priceMin, '120000');
    assert.equal(s.slots.priceExtended, true);
    assert.doesNotMatch(reply, OLD_CAP_ASK_RE);
    assert.doesNotMatch(reply, NO_MATCH_RE);
    assert.match(reply, /Евидентен број (?:57|58|60|61)(?!\d)/u);
  } finally {
    console.log = origLog;
  }
});
