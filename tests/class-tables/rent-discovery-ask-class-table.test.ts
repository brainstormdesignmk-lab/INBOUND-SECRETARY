/**
 * GAP 2 — THE RENT DISCOVERY ASK CLASS TABLE.
 *
 * A rent search asks for the MONTHLY rent, never a purchase price. The
 * reported failure: business rent asked «До која цена…» and house rent used
 * the purchase `discovery.ask.budget.house` copy; only the flat-rent key had
 * monthly-rent wording. Business rent must also ask the m² (it already does).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-rent-discovery-ask-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const file = loadTypoFile('rent-discovery-ask');
const rows = tableRows(file);

test('rent-discovery-ask class table: rent asks monthly rent (and m² for business)', async () => {
  const h = makeClassHandler('ct-rent-ask');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { reply, s } = await h.run(() => {}, row.variant);
      assert.equal(s.slots.service, 'rent', `the service is rent: ${label} → ${JSON.stringify(s.slots)}`);
      assert.match(reply, /(?:месечн|кирија|monthly|rent)/iu,
        `the ask names the monthly rent: ${label} → ${reply.slice(0, 300)}`);
      assert.doesNotMatch(reply, /(?:до која цена|куповна цена|purchase price|up to which price)/iu,
        `the ask never uses purchase-price wording: ${label} → ${reply.slice(0, 300)}`);
      if (row.form === 'business_rent') {
        assert.match(reply, /(?:м²|m²|квадрат|square met)/iu,
          `business rent asks the area in m²: ${label} → ${reply.slice(0, 300)}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('rent-discovery-ask reported replay: business rent asks m² and monthly rent, not purchase price', async () => {
  const h = makeClassHandler('ct-rent-ask-replay');
  const { reply } = await h.run(() => {}, 'САКАМ ДА ИЗНАЈМАМ ДЕЛОВЕН ПРОСТОР ВО ЦЕНТАР');
  assert.match(reply, /(?:м²|m²|квадрат)/iu, `m² is asked: ${reply}`);
  assert.match(reply, /(?:месечн|кирија)/iu, `monthly rent is asked: ${reply}`);
  assert.doesNotMatch(reply, /до која цена/iu, `purchase wording is absent: ${reply}`);
});
