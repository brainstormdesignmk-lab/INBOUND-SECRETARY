/**
 * CLASS — SEE-YOU-THERE DETERMINISTIC (the 09:41–09:42 capture).
 *
 * After the visit is booked (state pending) the client closed with «SE GLEDAME
 * TAMU». The deterministic answer is «Се гледаме! Точната адреса ќе Ви ја
 * испратиме 2 часа пред терминот.» and must be stored in bank_dynamic so it
 * serves without the LLM. Every row is structural form × lexicon variant ×
 * script × language × typo variant from
 * data/lexicon-see-you-there-deterministic-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { BankStore } from '../../src/store/bank';
import { setLearnedBank } from '../../src/data/responseBank';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('see-you-there-deterministic'));
const ANSWER = 'Се гледаме! Точната адреса ќе Ви ја испратиме 2 часа пред терминот.';

function seedPending(s: ChatSession): void {
  s.state = 'pending';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.name = 'Тест Клиент';
  s.slots.phone = '070123456';
}

test('see-you-there-deterministic class table: every closing gets the deterministic answer and stores it in bank_dynamic', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-see-you');
  const bank = new BankStore(h.db);
  setLearnedBank(bank);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedPending, row.variant);
        assert.equal(reply.trim(), ANSWER, `${label}: the deterministic see-you-there answer (not LLM prose): ${reply.slice(0, 260)}`);
        assert.equal(s.state, 'pending', `${label}: the booked state is unchanged`);
        const stored = h.db.db.prepare(
          `SELECT answer, state FROM bank_dynamic WHERE key = 'dynamic:see-you-there' AND msg = ?`,
        ).get(row.variant.trim()) as { answer: string; state: string } | undefined;
        assert.ok(stored, `${label}: the answer is stored in bank_dynamic for this phrasing`);
        assert.equal(stored!.answer, ANSWER, `${label}: the stored answer is the deterministic line`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
    setLearnedBank(undefined);
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('see-you-there-deterministic reported replay: «SE GLEDAME TAMU» → deterministic answer + bank recall, not the LLM', async () => {
  const h = makeClassHandler('ct-see-you-replay');
  const bank = new BankStore(h.db);
  setLearnedBank(bank);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const r = await h.run(seedPending, 'SE GLEDAME TAMU');
    assert.equal(r.reply.trim(), ANSWER, `the exact deterministic answer: ${r.reply}`);
    assert.ok(logs.some(l => /\[see-you-there\]/u.test(l)
      && /see-you-there resolved: the deterministic 'see you there' answer; not the LLM/u.test(l)),
      `the see-you-there counter is logged: ${logs.join('\n')}`);
    const recalled = bank.retrieveDynamicExact('SE GLEDAME TAMU', 'pending');
    assert.ok(recalled, 'the stored bank_dynamic row is recallable by exact phrasing');
    assert.equal(recalled!.answer, ANSWER, 'the recalled answer is the deterministic line');
  } finally {
    console.log = origLog;
    setLearnedBank(undefined);
  }
});
