/**
 * CLASS — FEE SURPRISE (the 12:19 capture).
 *
 * The fee was disclosed and the client reacted with «OVA NESTO NOVO ?» — the
 * surprise at learning visits cost money. The reply must be the fee.why
 * rationale (the time-waster filter), never a new property batch and never a
 * second fee disclosure. Per AGENTS §2 a surprise is NOT fee resistance: it
 * does not burn a rung on the visit-fee ladder.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-fee-surprise-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { RESPONSE_BANK } from '../../src/data/responses';
import { detectFeeSurprise, detectFeeNag } from '../../src/llm/deterministic';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('fee-surprise'));
const FEE_WHY: string[] = RESPONSE_BANK['fee.why'] ?? [];
const RATIONALE_RE = /филт|селект|селекц|вистинск|сериоз(?:н|ен)|искрен/iu;

function seedFeeDisclosed(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.feeDisclosed = true;
  s.slots.feeRejections = undefined;
  s.slots.viewingFeeAgreed = undefined;
}

test('fee-surprise class table: every generated variant takes the fee.why explanation, never a property listing or a fee rung', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-fee-surprise');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        assert.equal(detectFeeSurprise(row.variant), true, `${label}: detected as fee surprise`);
        assert.equal(detectFeeNag(row.variant), false, `${label}: a surprise is not a fee nag`);
        const { reply, s } = await h.run(seedFeeDisclosed, row.variant);
        assert.ok(reply.trim().length > 0, `${label}: a reply is served`);
        // Contract-level copy check (AGENTS §2): the bank rotates fee.why
        // variants and some valid rationale wording does not use the literal
        // filter/selection words, so membership in the fee.why pool OR the
        // rationale marker is the real contract — not one remembered sentence.
        assert.ok(FEE_WHY.includes(reply) || RATIONALE_RE.test(reply),
          `${label}: fee.why rationale served: ${reply.slice(0, 260)}`);
        // fee.why rationale never re-states the fee figures (its instruction
        // says БЕЗ износи); a second disclosure would carry the amount.
        assert.ok(!reply.includes('500 денари') && !reply.includes('10 евра'),
          `${label}: never a second fee disclosure: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, /Евидентен број/u, `${label}: never a property listing: ${reply.slice(0, 260)}`);
        assert.equal(s.slots.feeRejections, undefined, `${label}: no fee rung is burned`);
        assert.equal(s.state, 'closing', `${label}: the funnel stays on the fee question`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-surprise reported replay: after fee disclosure «OVA NESTO NOVO ?» gets fee.why, never prepared properties', async () => {
  const h = makeClassHandler('ct-fee-surprise-replay');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const r = await h.run(seedFeeDisclosed, 'OVA NESTO NOVO ?');
    assert.ok(RATIONALE_RE.test(r.reply), `fee.why rationale: ${r.reply.slice(0, 280)}`);
    assert.doesNotMatch(r.reply, /Евидентен број|Еве ги сличните/iu, `no property cards: ${r.reply.slice(0, 280)}`);
    assert.ok(!r.reply.includes('500 денари') && !r.reply.includes('10 евра'), 'no second fee disclosure');
    assert.equal(r.s.slots.feeRejections, undefined, 'no fee rung burned');
    assert.equal(r.s.state, 'closing');
    assert.ok(logs.some(l => /FEE_SURPRISE|fee-surprise/u.test(l)), `the fee-surprise lane is logged: ${logs.join('\n')}`);
    // The bare surprise with no copula is a structural sibling of the known form.
    assert.equal(detectFeeSurprise('OVA NESTO NOVO'), true);
    assert.equal(detectFeeSurprise('is this something new?'), true);
    // Outside fee context the old property-search contract stays: a property ask
    // is not a fee surprise.
    assert.equal(detectFeeSurprise('imate nesto novo vo karpos?'), false);
    assert.equal(detectFeeSurprise('dajte mi nesto novo'), false);
    // The bank carries the rationale pool the lane serves.
    assert.ok(FEE_WHY.some(v => RATIONALE_RE.test(v)), 'fee.why pool has rationale variants');
  } finally {
    console.log = origLog;
  }
});

test('fee-surprise “what is this now” family (live [19:57]): every phrasing takes fee.why, no rung', async () => {
  const h = makeClassHandler('ct-fee-surprise-what-now');
  const rows = [
    'ШТО Е СЕГА ПА ОВА ?',
    'ШТО Е ОВА ПА СЕГА ?',
    'ШТО Е СЕГА ОВА ?',
    'ШТО Е ОВА СЕГА ?',
    'што е па ова?',
    'што е тоа сега',
    'STO E SEGA PA OVA ?',
    'STO E OVA PA SEGA ?',
    'sto e sega ova',
    'what is this now?',
    'what is that now',
    'what is this again?',
  ];
  for (const message of rows) {
    assert.equal(detectFeeSurprise(message), true, `${message}: detected as fee surprise`);
    assert.equal(detectFeeNag(message), false, `${message}: never a fee nag`);
    const { reply, s } = await h.run(seedFeeDisclosed, message);
    assert.ok(FEE_WHY.includes(reply) || RATIONALE_RE.test(reply),
      `${message}: fee.why rationale served: ${reply.slice(0, 260)}`);
    assert.ok(!reply.includes('500 денари') && !reply.includes('10 евра'),
      `${message}: never a second fee disclosure: ${reply.slice(0, 260)}`);
    assert.doesNotMatch(reply, /Евидентен број/u, `${message}: never a property listing: ${reply.slice(0, 260)}`);
    assert.equal(s.slots.feeRejections, undefined, `${message}: no fee rung is burned`);
    assert.equal(s.state, 'closing', `${message}: the funnel stays on the fee question`);
  }
});
