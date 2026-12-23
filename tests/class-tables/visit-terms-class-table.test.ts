/**
 * CLASS B — VISIT-TERMS QUESTION AND ITS DEICTIC FOLLOW-UP.
 *
 * The reported capture (state closing, service buy, EB 66 on the table):
 *   [10:19] KOI TI SE USLOVITE ZA POSETATA ? -> closing fallback promise
 *   [10:20] POJASNI GI                        -> the same promise again
 *
 * A client asks what the conditions of the visit are ("кои се условите за
 * посетата", "what are the terms of the visit"), and then points back at the
 * explanation with an elliptical follow-up ("појасни ги", "explain them").
 * Every row must get the visit-terms disclosure (the visit fee 500/10 or
 * 300/5 EUR and the buyer's 0% commission), never the closing fallback line
 * that only promises to explain the terms, and no fee rung may be burned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import { FALLBACKS } from '../../src/llm/prompts';

const TERMS_ASK = 'KOI TI SE USLOVITE ZA POSETATA ?';

const EXPLICIT_ROWS: Array<{ n: number; variant: string; note?: string }> = [
  { n: 1, variant: 'KOI TI SE USLOVITE ZA POSETATA ?', note: 'reported replay turn 1' },
  { n: 2, variant: 'Кои се условите за посетата?' },
  { n: 3, variant: 'Кои ти се условите за посета?' },
  { n: 4, variant: 'Какви се условите за посета?' },
  { n: 5, variant: 'Кажи ми ги условите за посетата.' },
  { n: 6, variant: 'Условите за посета?' },
  { n: 7, variant: 'Услови за посета?' },
  { n: 8, variant: 'Што е условот за посета?' },
  { n: 9, variant: 'Кои се условите за разгледување?' },
  { n: 10, variant: 'кои се условите за посета на станот' },
  { n: 11, variant: 'Што треба да знам за посетата?' },
  { n: 12, variant: 'What are the terms of the visit?' },
  { n: 13, variant: 'What are the visit terms?' },
  { n: 14, variant: 'What are the conditions for the visit?' },
  { n: 15, variant: 'Visit conditions?' },
  { n: 16, variant: 'Explain the visit terms.' },
  { n: 17, variant: 'kakvi se uslovite za poseta?' },
  { n: 18, variant: 'koi se uslovite za posetata?' },
  { n: 19, variant: 'uslovite za poseta' },
  { n: 20, variant: 'uslovi za poseta?' },
  { n: 21, variant: 'koi ti se uslovite za posetata?' },
  { n: 22, variant: 'услови за посетата?' },
  { n: 23, variant: 'what do I need to know about the visit?' },
];

const FOLLOWUP_ROWS: Array<{ n: number; variant: string; note?: string }> = [
  { n: 24, variant: 'POJASNI GI', note: 'reported replay turn 2' },
  { n: 25, variant: 'Појасни ги.' },
  { n: 26, variant: 'Објасни ги.' },
  { n: 27, variant: 'ОБЈАСНИ ГИ' },
  { n: 28, variant: 'Кажи ми ги.' },
  { n: 29, variant: 'Разјасни ги.' },
  { n: 30, variant: 'Кои се тие услови?' },
  { n: 31, variant: 'Кои услови?' },
  { n: 32, variant: 'Какви услови?' },
  { n: 33, variant: 'explain them' },
  { n: 34, variant: 'explain' },
  { n: 35, variant: 'what are the terms?' },
];

const TERMS_SIGNAL = /(?:500\s*денари|10\s*евра)/u;
const AGREEMENT_SIGNAL = /(?:услов|услови|condition|terms|согласувате)/iu;

function seed(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 66;
  s.slots.interestedPropertyId = 66;
  s.slots.presentedIds = [66];
  s.slots.currentBatch = [66];
  s.slots.servedSet = [66];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 66 }];
  s.turnSeq = 5;
}

function assertTermsReply(reply: string, label: string, s: ChatSession): void {
  assert.match(reply, TERMS_SIGNAL, `the visit fee is disclosed: ${label} -> ${reply.slice(0, 260)}`);
  assert.match(reply, AGREEMENT_SIGNAL, `the terms/agreement frame is present: ${label} -> ${reply.slice(0, 260)}`);
  assert.ok(reply !== FALLBACKS.closing, `never the closing fallback promise: ${label} -> ${reply.slice(0, 260)}`);
  assert.ok(!/Пред да го повикам сопственикот, сакам да Ви ги појаснам условите/iu.test(reply),
    `the promise is not the answer: ${label} -> ${reply.slice(0, 260)}`);
  assert.equal(s.state, 'closing', `the answer does not move the funnel: ${label}`);
  assert.equal(s.slots.feeRejections ?? 0, 0, `no fee rung is burned: ${label}`);
}

test('visit-terms class table: explicit terms questions state the visit terms', async () => {
  const h = makeClassHandler('ct-visit-terms');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of EXPLICIT_ROWS) {
      const label = `row ${row.n} ${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run(seed, row.variant);
        assertTermsReply(reply, label, s);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('visit-terms class table: the deictic follow-up after the terms reply still resolves to the terms', async () => {
  const h = makeClassHandler('ct-visit-terms-follow');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of FOLLOWUP_ROWS) {
      const label = `row ${row.n} ${JSON.stringify(row.variant)}`;
      try {
        const { replies, s } = await h.runSeq(seed, [TERMS_ASK, row.variant]);
        assertTermsReply(replies[0]!, `${label} (turn 1)`, s);
        assertTermsReply(replies[1]!, `${label} (turn 2)`, s);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('visit-terms reported replay: the promised-terms closing line then «POJASNI GI» states the terms', async () => {
  const h = makeClassHandler('ct-visit-terms-replay');
  // The session state right after the reported fallback promise: the bot's last
  // line named «условите за посетата» and the client answers «POJASNI GI».
  const seedPromise = (s: ChatSession): void => {
    seed(s);
    s.history = [
      { role: 'user', text: 'KOI TI SE USLOVITE ZA POSETATA ?' },
      { role: 'assistant', text: FALLBACKS.closing },
    ];
  };
  const { reply, s } = await h.run(seedPromise, 'POJASNI GI');
  assertTermsReply(reply, 'reported POJASNI GI after the promise', s);

  const { replies } = await h.runSeq(seed, ['KOI TI SE USLOVITE ZA POSETATA ?', 'POJASNI GI']);
  assertTermsReply(replies[0]!, 'reported terms ask', s);
  assertTermsReply(replies[1]!, 'reported follow-up', s);
});

test('visit-terms rent service: the terms answer names the rent visit fee (300 денари / 5 евра)', async () => {
  const h = makeClassHandler('ct-visit-terms-rent', [
    { eb: 79, id: 79, location: 'Центар', address: 'УЛ. Р 1', price: 300, bedrooms: 2, sqm: 50, size: '50 м²', service: 'rent' } as never,
  ]);
  const seedRent = (s: ChatSession): void => {
    seed(s);
    s.slots.service = 'rent';
    s.slots.propertyId = 79;
    s.slots.interestedPropertyId = 79;
    s.slots.presentedIds = [79];
    s.slots.currentBatch = [79];
    s.slots.servedSet = [79];
    s.slots.lastServedEntities = [{ type: 'property', propertyId: 79 }];
  };
  const { replies, s } = await h.runSeq(seedRent, ['KOI TI SE USLOVITE ZA POSETATA ?', 'POJASNI GI']);
  for (const reply of replies) {
    assert.match(reply, /(?:300\s*денари|5\s*евра)/u, `the rent visit fee is disclosed: ${reply.slice(0, 260)}`);
    assert.ok(!/(?:500\s*денари|10\s*евра)/u.test(reply), `never the buy fee on a rent session: ${reply.slice(0, 260)}`);
    assert.ok(!/Пред да го повикам сопственикот, сакам да Ви ги појаснам условите/iu.test(reply),
      `never the promise line: ${reply.slice(0, 260)}`);
  }
  assert.equal(s.slots.feeRejections ?? 0, 0, 'no fee rung is burned');
  assert.equal(s.state, 'closing', 'the answer does not move the funnel');
});
