/**
 * CLASS — MULTIPLE QUESTIONS ALL ANSWERED (the 20:35–20:54 capture).
 *
 * «KLIMA PARNO ?» asks two features in one breath; the reply must answer BOTH
 * in the order asked. On EB 53 (no air conditioning, city heating) the answer is
 * «Нема клима. Има парно.». A follow-up that asks only heating answers only
 * heating.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-multiple-questions-all-answered-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import {
  loadTypoFile, tableRows, detectScriptOf, makeClassHandler,
} from '../class-table-harness';

const rows = tableRows(loadTypoFile('multiple-questions-all-answered'));

/** EB 53's public-add facts: city heating yes, air conditioning no. */
const ROWS: Property[] = [
  {
    eb: 53, id: 53, location: 'Аеродром', address: 'Ул. ТЦ Бисер 2',
    price: 55000, bedrooms: 2, sqm: 44, size: '44 м²', service: 'buy',
    features: ['парно'], noFeatures: ['клима'],
  } as unknown as Property,
];

function seedBound(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.propertyId = 53;
  s.slots.interestedPropertyId = 53;
  s.slots.currentBatch = [53];
  s.slots.presentedIds = [53];
  s.slots.describedEbs = [53];
}

test('multiple-questions-all-answered class table: every asked feature is answered in asked order', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-multi-q', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply } = await h.run(seedBound, row.variant);
        const hasClimate = /нема\s+клима/iu.test(reply);
        const hasHeating = /има\s+парно/iu.test(reply);
        if (row.form === 'heating_followup') {
          assert.ok(hasHeating, `${label}: the heating question is answered: ${reply}`);
          assert.ok(!hasClimate, `${label}: the unasked climate is not answered: ${reply}`);
        } else {
          assert.ok(hasClimate, `${label}: climate is answered: ${reply}`);
          assert.ok(hasHeating, `${label}: heating is answered: ${reply}`);
          const idxClimate = reply.search(/нема\s+клима/iu);
          const idxHeating = reply.search(/има\s+парно/iu);
          if (row.form === 'feature_pair_swapped') {
            assert.ok(idxHeating < idxClimate,
              `${label}: heating was asked first and is answered first: ${reply}`);
          } else {
            assert.ok(idxClimate < idxHeating,
              `${label}: climate was asked first and is answered first: ${reply}`);
          }
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('multiple-questions-all-answered reported replay: «KLIMA PARNO ?» → «Нема клима. Има парно.»', async () => {
  const h = makeClassHandler('ct-multi-q-replay', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const first = await h.run(seedBound, 'KLIMA PARNO ?');
    assert.equal(first.reply.trim(), 'Нема клима. Има парно.',
      `the exact captured answer, in asked order: ${first.reply}`);
    assert.ok(logs.some(l => /\[multiple-questions\]/u.test(l) && /2\/2/u.test(l)),
      `the answered counter is logged: ${logs.join('\n')}`);
    logs.length = 0;
    const second = await h.run(seedBound, 'A PARNO ?');
    assert.match(second.reply, /Има парно/u, `the heating follow-up is answered: ${second.reply}`);
    assert.doesNotMatch(second.reply, /клима/iu, `the unasked climate is not repeated: ${second.reply}`);
  } finally {
    console.log = origLog;
  }
});
