/**
 * GAP 6 — THE TRANSFER-TAX CLASS TABLE.
 *
 * The who-pays lane must recognise every form of the tax noun — inflections
 * (даноци, даночен, даночна, данок на пренос), the common typo «данак» and
 * the English «transfer tax» — and answer with the tax-specific key
 * `provision.who.danok.buy`. The reported failure: `provisionWhoKey` used the
 * narrow `/danok|danokot|данок|данокот/` regex, so «данак» / «даноци» /
 * «даночен» fell back to the generic who.buy copy.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-transfer-tax-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { detectProvisionWho } from '../../src/llm/deterministic';

const file = loadTypoFile('transfer-tax');
const rows = tableRows(file);

test('transfer-tax class table: every tax form is a who-pays question', async () => {
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      assert.equal(detectProvisionWho(row.variant), true,
        `detectProvisionWho fires for the tax form: ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('transfer-tax reported replay: «КОЈ ПЛАЌА ДАНАК?» answers the tax key, not the generic who.buy copy', async () => {
  const h = makeClassHandler('ct-transfer-tax');
  const { reply } = await h.run(() => {}, 'КОЈ ПЛАЌА ДАНАК?');
  assert.match(reply, /данок/iu, `the answer names the tax: ${reply}`);
  assert.match(reply, /(?:Град Скопје|купувач|регистрација)/iu, `the answer carries the tax-key copy: ${reply}`);
});
