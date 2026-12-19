/**
 * CLASS 16 — PLACE-STOCK CLASS TABLE.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-place-stock-typos.json. After the house near the
 * Catholic church is on the table, an availability or information question
 * answers THAT house (EB 50) and never falls into the discovery path.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards } from '../class-table-harness';
import { V1_ROWS, HOUSE_RECALL } from './v1-fixture';

const rows = tableRows(loadTypoFile('place-stock'));

test('place-stock class table: availability and information answer the resolved house, not discovery', async () => {
  const h = makeClassHandler('ct-place-stock', V1_ROWS);
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { replies, s } = await h.runSeq(
        seed => { seedCards(seed, [79, 76, 70]); seed.slots.service = 'rent'; },
        [HOUSE_RECALL, row.variant],
      );
      const reply = replies[1] ?? '';
      assert.equal(s.slots.propertyId, 50, `specific property resolved to EB 50 for ${label}`);
      assert.ok(!/спални соби|колку евра|буџет|bedrooms|rent budget/iu.test(reply), `discovery path not taken for ${label}: ${reply.slice(0, 220)}`);
      if (row.form === 'availability') {
        assert.match(reply, /сè уште|активна|достапн|слободн|available|free/iu, `availability answered for ${label}: ${reply.slice(0, 200)}`);
        assert.match(reply, /сопственик|owner/iu, `owner confirmation named for ${label}: ${reply.slice(0, 220)}`);
      } else {
        assert.match(reply, /Евидентен број 50|EB 50|ЕБ 50/iu, `house information served for ${label}: ${reply.slice(0, 220)}`);
        assert.match(reply, /74/iu, `house size in the information for ${label}: ${reply.slice(0, 220)}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('place-stock reported replay: the combined recall+availability answers the house availability', async () => {
  const h = makeClassHandler('ct-place-stock-replay', V1_ROWS);
  const { reply, s } = await h.run(
    seed => { seedCards(seed, [79, 76, 70]); seed.slots.service = 'rent'; },
    'ИМАШЕ ЕДНА КУЌА КАЈ КАТОЛИЧКА РЕОНОТ . ДАЛИ Е СЛОБОДНА',
  );
  assert.equal(s.slots.propertyId, 50);
  assert.match(reply, /сè уште|активна|достапн/iu, `availability answered: ${reply.slice(0, 200)}`);
  assert.ok(!/спални соби|колку евра|буџет/iu.test(reply), `no discovery ask: ${reply.slice(0, 200)}`);
});
