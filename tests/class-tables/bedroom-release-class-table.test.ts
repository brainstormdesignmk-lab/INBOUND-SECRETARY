/**
 * GAP 3 — THE BEDROOM ASK + RELEASE-FORM CLASS TABLE.
 *
 * Both residential types (flat and house) must ask the bedrooms question, and
 * every release form the client can answer with must waive the size criterion
 * instead of re-asking it. The reported failure: `detectSizeWaived` missed
 * «сеедно», «нема врска», «како сакате», «по ваша желба», «не знам»,
 * «не сум сигурен», «не ми е гајле», «any», «whatever», «doesn't matter»,
 * «any number», «било која/кој».
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-bedroom-release-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { detectSizeWaived } from '../../src/llm/deterministic';

const file = loadTypoFile('bedroom-release');
const rows = tableRows(file);

function seedBedroomAsk(s: import('../../src/fsm/session').ChatSession): void {
  s.state = 'discovery';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.flat = true;
  s.history.push({ role: 'assistant', text: 'Колку спални соби би сакале да има станот?' });
}

test('bedroom-release class table: flat and house ask bedrooms; every release form waives size', async () => {
  const h = makeClassHandler('ct-bedroom-release');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      if (row.form === 'flat_bedrooms_ask' || row.form === 'house_bedrooms_ask') {
        const { reply, s } = await h.run(() => {}, row.variant);
        assert.equal(s.slots.service, 'buy', `the service is buy: ${label} → ${JSON.stringify(s.slots)}`);
        assert.match(reply, /(?:спални|bedroom)/iu,
          `the bedrooms question is asked: ${label} → ${reply.slice(0, 300)}`);
        continue;
      }
      if (row.form === 'release_clear') {
        assert.equal(detectSizeWaived(row.variant), true,
          `detectSizeWaived fires for the clear release form: ${label}`);
      }
      const { reply, s } = await h.run(seedBedroomAsk, row.variant);
      assert.equal(s.slots.sizeWaived, true,
        `the release form waives the size slot: ${label} → ${JSON.stringify(s.slots)}`);
      assert.doesNotMatch(reply, /(?:колку спални|how many bedrooms)/iu,
        `the funnel does not re-ask bedrooms: ${label} → ${reply.slice(0, 300)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('bedroom-release reported replay: «СЕЕДНО» after the bedrooms ask waives size', async () => {
  const h = makeClassHandler('ct-bedroom-release-replay');
  const { reply, s } = await h.run(seedBedroomAsk, 'СЕЕДНО');
  assert.equal(s.slots.sizeWaived, true, `sizeWaived is armed: ${JSON.stringify(s.slots)}`);
  assert.doesNotMatch(reply, /колку спални/iu, `bedrooms is not re-asked: ${reply}`);
});
