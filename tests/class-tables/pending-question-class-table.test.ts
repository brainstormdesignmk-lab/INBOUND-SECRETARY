/**
 * INCIDENT A CLASS TABLE — SHORT ANSWERS AGAINST PENDING QUESTIONS.
 *
 * The previous reply asked TWO questions in one message:
 *   1. a viewing question over the presented pair [84, 66];
 *   2. a remainder offer for the next two flats [promised set].
 *
 * A short answer must be resolved against those pending questions before
 * unrelated triggers, bank retrieval, or the LLM fallback can act:
 *   • one pending question → resolve that question;
 *   • two plausible targets → execute nothing, preserve context, ask ONE
 *     short clarification naming both alternatives;
 *   • an explicit target (show / viewing) → execute only that target;
 *   • an ambiguous answer must never trigger a fee, commission, booking,
 *     or serve the learned fee-objection bank answer.
 *
 * The original sequence is row 1. The table is the failing test; it is
 * written BEFORE any fix and MUST fail on the current tree.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, ChatSession } from '../../src/fsm/session';
import { BankStore } from '../../src/store/bank';
import { setLearnedBank } from '../../src/data/responseBank';
import { Property } from '../../src/data/properties';
import { makeClassHandler, ebsIn } from '../class-table-harness';

const BANK_EXAMPLE = 'NE SAKAM DA PLAKJAM ZA DA VIDAM STAN\nKAJ GO IMA OVA BE';
const BANK_WRONG = 'Ја разбирам Вашата реакција, но ова е наш стандарден трошок за организација на термини.';

const ROWS: Property[] = [
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy' },
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. А 1', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
  { eb: 51, id: 51, location: 'Центар', address: 'УЛ. Д 5', price: 150000, bedrooms: 3, sqm: 75, size: '75 м²', service: 'buy' },
  // A second stock group for the supersede row (2-bedroom, distinct EBs).
  { eb: 61, id: 61, location: 'Центар', address: 'УЛ. Е 1', price: 100000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy' },
  { eb: 62, id: 62, location: 'Центар', address: 'УЛ. Е 2', price: 130000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy' },
  { eb: 63, id: 63, location: 'Центар', address: 'УЛ. Е 3', price: 150000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy' },
  { eb: 64, id: 64, location: 'Центар', address: 'УЛ. Е 4', price: 170000, bedrooms: 2, sqm: 68, size: '68 м²', service: 'buy' },
  { eb: 65, id: 65, location: 'Центар', address: 'УЛ. Е 5', price: 180000, bedrooms: 2, sqm: 70, size: '70 м²', service: 'buy' },
] as Property[];

const sorted = (xs: number[] | undefined): number[] => [...(xs ?? [])].sort((a, b) => a - b);

function bankMetrics(ctx: ReturnType<typeof makePendingHandler>): { hits: number; learned: number } {
  const r = ctx.h.db.db.prepare(
    `SELECT COALESCE(SUM(hits), 0) AS hits, COALESCE(SUM(learned_serves), 0) AS learned FROM bank_metrics`,
  ).get() as { hits: number; learned: number };
  return { hits: r.hits, learned: r.learned };
}

function makePendingHandler(prefix: string, rows: Property[] = ROWS) {
  const h = makeClassHandler(prefix, rows);
  const bank = new BankStore(h.db);
  bank.addExample('learn.sakam-plakjam-vidam', BANK_EXAMPLE);
  bank.addVariant('learn.sakam-plakjam-vidam', BANK_WRONG);
  setLearnedBank(bank);
  const handler = h.handler as unknown as {
    handle(channel: string, chatId: string, text: string): Promise<void>;
  };
  let seq = 0;
  const newSession = (seed: (s: ChatSession) => void): string => {
    const chatId = `${prefix}-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    h.sessions.set(s);
    return chatId;
  };
  const say = async (chatId: string, message: string): Promise<{ reply: string; s: ChatSession }> => {
    await handler.handle('test', chatId, message);
    const s = h.sessions.get(chatId)!;
    return { reply: (s.lastTurn?.replies ?? []).join('\n'), s };
  };
  return { h, bank, newSession, say };
}

/** The reported presentation turn: criteria complete → cards + closer + remainder offer. */
async function startTwoQuestions(
  ctx: ReturnType<typeof makePendingHandler>,
): Promise<{
  chatId: string;
  reply: string;
  before: ChatSession;
  presentedPair: number[];
  promised: number[];
}> {
  const chatId = ctx.newSession((s) => {
    s.state = 'discovery';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
  });
  const first = await ctx.say(chatId, 'TROSOBEN DO 190000');
  assert.match(first.reply, /посет|закаж|организирам/iu,
    `fixture presents the viewing question: ${first.reply}`);
  assert.match(first.reply, /следните\s+(?:две|два)/iu,
    `fixture appends the next-pair offer: ${first.reply}`);
  const promised = [
    ...(first.s.pendingActionProposal?.promisedSet
      ?? first.s.slots.ladderQueue
      ?? []),
  ];
  return {
    chatId,
    reply: first.reply,
    before: first.s,
    presentedPair: [...(first.s.slots.currentBatch ?? [])],
    promised,
  };
}

function assertClarification(reply: string, label: string): void {
  assert.ok(reply.trim().length > 0, `non-empty clarification: ${label}`);
  assert.equal((reply.match(/\?/gu) ?? []).length, 1,
    `exactly one short clarification question: ${label} → ${reply}`);
  assert.match(reply, /посет|разгледувањ|закаж/iu,
    `clarification names the viewing alternative: ${label} → ${reply}`);
  assert.match(reply, /следните\s+(?:две|два)|покажам|видите/iu,
    `clarification names the next-pair alternative: ${label} → ${reply}`);
  assert.doesNotMatch(reply, /провизиј|стандарден\s+трошок|0\s*%|реакција/iu,
    `never the fee-objection bank answer: ${label} → ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број/iu,
    `clarification serves no cards: ${label} → ${reply}`);
}

function assertNoActionAndContextPreserved(
  ctx: ReturnType<typeof makePendingHandler>,
  chatId: string,
  before: ChatSession,
  label: string,
): void {
  const after = ctx.h.sessions.get(chatId)!;
  assert.equal(after.state, 'presentation', `state preserved: ${label}`);
  assert.deepEqual(after.slots.currentBatch, before.slots.currentBatch,
    `pair on the table preserved (no silent ladder advance): ${label}`);
  assert.deepEqual(after.slots.presentedIds, before.slots.presentedIds,
    `presented set preserved: ${label}`);
  assert.deepEqual(after.slots.ladderQueue, before.slots.ladderQueue,
    `remainder queue preserved: ${label}`);
  assert.equal(after.slots.service, 'buy', `service preserved: ${label}`);
  assert.equal(after.slots.bedrooms, 3, `bedrooms preserved: ${label}`);
  assert.equal(after.slots.budget, '190000', `budget preserved: ${label}`);
  assert.equal(after.slots.location, 'Центар', `location preserved: ${label}`);
  assert.equal(after.slots.visitEbs, undefined, `no visit set: ${label}`);
  assert.notEqual(after.slots.visitWanted, true, `no visit booked: ${label}`);
  assert.equal(after.slots.feeDisclosed, undefined, `no fee disclosure: ${label}`);
  assert.equal(after.slots.feeRejections ?? 0, 0, `no fee rung burned: ${label}`);
  assert.equal(after.slots.provisionRejections ?? 0, 0, `no commission rung burned: ${label}`);
  const appts = (ctx.h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments').get() as { c: number }).c;
  assert.equal(appts, 0, `no appointment created: ${label}`);
}

function seedTwoQuestionsDirect(s: ChatSession, promised: number[]): void {
  s.state = 'presentation';
  s.turnSeq = 2;
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.bedrooms = 3;
  s.slots.budget = '190000';
  s.slots.currentBatch = [84, 66];
  s.slots.presentedIds = [84, 66];
  s.slots.ladderQueue = [...promised];
  s.pendingActionProposal = {
    action: 'present_set',
    question: 'Дали некој од овие предлози Ви одговара? Ако да, можам веднаш да организирам посета.\n\nИма уште 3 станови кои одговараат на Вашите барања. Дали би сакале да ги видите следните две?',
    chatId: s.chatId,
    turnId: 1,
    expiresTurn: 6,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...promised],
    promisedSet: [...promised],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
}

test('Incident A row 1: the original two-question sequence clarifies and resumes', async () => {
  const ctx = makePendingHandler('ct-pq-original');
  const { chatId, before, presentedPair, promised } = await startTwoQuestions(ctx);
  assert.equal(presentedPair.length, 2, 'the pair on the table is two flats');
  assert.ok(promised.length >= 2, `the remainder promise has rows: ${JSON.stringify(promised)}`);
  const metricsBefore = bankMetrics(ctx);
  const { reply } = await ctx.say(chatId, 'SAKAM');
  assertClarification(reply, 'SAKAM after two questions');
  assertNoActionAndContextPreserved(ctx, chatId, before, 'SAKAM after two questions');
  const metricsAfter = bankMetrics(ctx);
  assert.equal(metricsAfter.hits, metricsBefore.hits,
    'the wrong learned bank answer is not counted as a bank hit');
  assert.equal(metricsAfter.learned, metricsBefore.learned,
    'the wrong learned bank answer is not counted as a learned serve');

  // Resume: choose the next-pair offer explicitly.
  const next = await ctx.say(chatId, 'POKAZHI GI');
  const expectedNext = promised.slice(0, 2);
  assert.deepEqual(sorted(ebsIn(next.reply)), sorted(expectedNext),
    `clarification resumes the next-pair route with the preserved promise: ${next.reply}`);
  assert.equal(next.s.slots.service, 'buy', 'service survives clarification');
  assert.equal(next.s.slots.bedrooms, 3, 'bedrooms survive clarification');
  assert.equal(next.s.slots.budget, '190000', 'budget survives clarification');
  assert.equal(next.s.slots.location, 'Центар', 'location survives clarification');
  assert.equal(next.s.slots.visitEbs, undefined, 'choosing show does not arm a visit');
});

test('Incident A row 2: clarification then viewing resumes the presented pair', async () => {
  const ctx = makePendingHandler('ct-pq-view');
  const { chatId, before, presentedPair, promised } = await startTwoQuestions(ctx);
  const { reply } = await ctx.say(chatId, 'SAKAM');
  assertClarification(reply, 'SAKAM before choosing viewing');
  assertNoActionAndContextPreserved(ctx, chatId, before, 'SAKAM before choosing viewing');

  const next = await ctx.say(chatId, 'SAMO POSETA');
  assert.deepEqual(sorted(next.s.slots.visitEbs), sorted(presentedPair),
    `viewing resumes the presented pair [${presentedPair.join(', ')}]: ${next.reply}`);
  for (const eb of ebsIn(next.reply)) {
    assert.ok(!promised.includes(eb), `viewing reply serves no next-pair card: EB ${eb} → ${next.reply}`);
  }
  assert.equal(next.s.slots.service, 'buy', 'service survives viewing resume');
  assert.equal(next.s.slots.bedrooms, 3, 'bedrooms survive viewing resume');
  assert.equal(next.s.slots.budget, '190000', 'budget survives viewing resume');
  assert.equal(next.s.slots.location, 'Центар', 'location survives viewing resume');
});

test('Incident A class table: ambiguous short answers ask one clarification and execute nothing', async () => {
  const ambiguous = [
    'DA', 'SAKAM', 'MOZE', 'AJDE', 'DOBRO', 'SE SOGLASUVAM', 'OK', 'YES',
    'NE', 'NE FALA', 'NE SAKAM', 'NO',
  ];
  const ctx = makePendingHandler('ct-pq-ambiguous');
  const failures: string[] = [];
  for (const answer of ambiguous) {
    const { chatId, before } = await startTwoQuestions(ctx);
    const metricsBefore = bankMetrics(ctx);
    try {
      const { reply } = await ctx.say(chatId, answer);
      assertClarification(reply, answer);
      assertNoActionAndContextPreserved(ctx, chatId, before, answer);
      const metricsAfter = bankMetrics(ctx);
      assert.equal(metricsAfter.hits, metricsBefore.hits,
        `no learned bank hit for ambiguous answer: ${answer}`);
      assert.equal(metricsAfter.learned, metricsBefore.learned,
        `no learned bank serve for ambiguous answer: ${answer}`);
    } catch (e) {
      failures.push(`${JSON.stringify(answer)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} ambiguous rows failed:\n${failures.join('\n')}`);
});

test('Incident A class table: explicit show targets serve the next pair, explicit viewing targets open the visit', async () => {
  const showRows = ['POKAZHI GI', 'SLEDSNITE DVE', 'SHOW THEM', 'NEXT TWO', 'DA, POKAZHI GI', 'NE POSETA, POKAZHI GI', 'SAMO SLEDSNITE DVE'];
  const visitRows = ['SAMO POSETA', 'DA, SAMO POSETA', 'NE POKAZHI GI, SAMO POSETA'];
  const ctx = makePendingHandler('ct-pq-explicit');
  const failures: string[] = [];
  for (const answer of showRows) {
    const { chatId, promised } = await startTwoQuestions(ctx);
    try {
      const { reply, s } = await ctx.say(chatId, answer);
      const expectedNext = promised.slice(0, 2);
      assert.deepEqual(sorted(ebsIn(reply)), sorted(expectedNext),
        `explicit show serves the next pair: ${answer} → ${reply}`);
      assert.equal(s.slots.visitEbs, undefined, `explicit show does not arm a visit: ${answer}`);
      assert.equal(s.slots.feeDisclosed, undefined, `explicit show does not disclose a fee: ${answer}`);
      assert.equal(s.slots.service, 'buy', `preferences preserved: ${answer}`);
      assert.equal(s.slots.bedrooms, 3, `preferences preserved: ${answer}`);
      assert.equal(s.slots.budget, '190000', `preferences preserved: ${answer}`);
      assert.equal(s.slots.location, 'Центар', `preferences preserved: ${answer}`);
    } catch (e) {
      failures.push(`${answer}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  for (const answer of visitRows) {
    const { chatId, presentedPair, promised } = await startTwoQuestions(ctx);
    try {
      const { reply, s } = await ctx.say(chatId, answer);
      assert.deepEqual(sorted(s.slots.visitEbs), sorted(presentedPair),
        `explicit viewing resolves the presented pair: ${answer} → visitEbs=${JSON.stringify(s.slots.visitEbs)} reply=${reply}`);
      for (const eb of ebsIn(reply)) {
        assert.ok(!promised.includes(eb), `viewing reply serves no next-pair card: ${answer} → EB ${eb}`);
      }
      assert.equal(s.slots.service, 'buy', `preferences preserved: ${answer}`);
      assert.equal(s.slots.bedrooms, 3, `preferences preserved: ${answer}`);
      assert.equal(s.slots.budget, '190000', `preferences preserved: ${answer}`);
      assert.equal(s.slots.location, 'Центар', `preferences preserved: ${answer}`);
    } catch (e) {
      failures.push(`${answer}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} explicit-target rows failed:\n${failures.join('\n')}`);
});

test('Incident A class table: unrelated answer preserves pending context without executing an action', async () => {
  const ctx = makePendingHandler('ct-pq-unrelated');
  const { chatId, before, promised } = await startTwoQuestions(ctx);
  const { reply, s } = await ctx.say(chatId, 'KOJA E POVRSINATA NA 66?');
  assert.match(reply, /79|м²|m2|квадрат/iu, `the property question is answered: ${reply}`);
  assert.equal(s.state, 'presentation', 'unrelated turn leaves the state');
  assert.deepEqual(s.slots.currentBatch, before.slots.currentBatch, 'pair on table preserved');
  assert.deepEqual(s.slots.presentedIds, before.slots.presentedIds, 'presented set preserved');
  assert.deepEqual(s.slots.ladderQueue, before.slots.ladderQueue, 'remainder queue preserved');
  assert.equal(s.slots.visitEbs, undefined, 'unrelated turn arms no visit');
  assert.equal(s.slots.feeDisclosed, undefined, 'unrelated turn discloses no fee');
  // The pending offers still survive for a later explicit answer.
  const next = await ctx.say(chatId, 'POKAZHI GI');
  assert.deepEqual(sorted(ebsIn(next.reply)), sorted(promised.slice(0, 2)),
    `pending remainder survives the unrelated turn: ${next.reply}`);
});

test('Incident A class table: single pending question resolves directly (viewing)', async () => {
  // Two matching flats only: the presentation still asks the viewing question,
  // but there is no remainder offer, so exactly one target is pending.
  const twoRows = ROWS.filter(r => r.eb === 84 || r.eb === 66);
  const ctx = makePendingHandler('ct-pq-single-view', twoRows);
  const makeCtx = async (answer: string) => {
    const chatId = ctx.newSession((s) => {
      s.state = 'discovery';
      s.slots.service = 'buy';
      s.slots.location = 'Центар';
    });
    const first = await ctx.say(chatId, 'TROSOBEN DO 190000');
    assert.doesNotMatch(first.reply, /Има уште/iu,
      `fixture has no remainder offer: ${first.reply}`);
    assert.match(first.reply, /посет|закаж|организирам/iu,
      `fixture asks the viewing question: ${first.reply}`);
    const before = first.s;
    const { reply, s } = await ctx.say(chatId, answer);
    return { reply, s, before };
  };
  const failures: string[] = [];
  // One pending viewing question: SAKAM / DA resolve it.
  for (const answer of ['SAKAM', 'DA', 'MOZE']) {
    try {
      const { reply, s } = await makeCtx(answer);
      assert.deepEqual(sorted(s.slots.visitEbs), sorted([84, 66]),
        `single viewing question resolves ${answer} to the presented pair: reply=${reply}`);
      // The CORRECT fee disclosure itself mentions the buyer's 0% commission
      // («не плаќате агенциска провизија»); the wrong learned answer is the
      // fee-objection text, so pin its phrases and the required fee amount.
      assert.doesNotMatch(reply, /реакција|стандарден\s+трошок/iu, `never the wrong learned fee-objection answer: ${answer}`);
      assert.match(reply, /500\s*ден|надомест/iu, `serves the real visit-fee disclosure: ${answer}`);
      assert.match(reply, /\?/u, `fee disclosure asks for agreement: ${answer}`);
    } catch (e) {
      failures.push(`${answer}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  // One pending viewing question: NE declines it without fee/booking.
  try {
    const { reply, s } = await makeCtx('NE');
    assert.equal(s.slots.visitEbs, undefined, `NE declines the viewing: reply=${reply}`);
    assert.equal(s.slots.feeDisclosed, undefined, `NE does not disclose a fee: reply=${reply}`);
    assert.equal(s.slots.feeRejections ?? 0, 0, `NE burns no fee rung: reply=${reply}`);
  } catch (e) {
    failures.push(`NE: ${(e as Error).message.split('\n')[0]}`);
  }
  assert.equal(failures.length, 0, `${failures.length} single-viewing rows failed:\n${failures.join('\n')}`);
});

test('Incident A class table: single pending offer resolves directly (remainder)', async () => {
  const ctx = makePendingHandler('ct-pq-single-remainder');
  const promised = [51, 78, 74];
  const makeCtx = async (answer: string) => {
    const chatId = ctx.newSession((s) => {
      seedTwoQuestionsDirect(s, promised);
    });
    const before = ctx.h.sessions.get(chatId)!;
    const { reply, s } = await ctx.say(chatId, answer);
    return { reply, s, before };
  };
  const failures: string[] = [];
  for (const answer of ['DA', 'SAKAM', 'MOZE', 'POKAZHI GI', 'SLEDSNITE DVE']) {
    try {
      const { reply, s } = await makeCtx(answer);
      assert.deepEqual(sorted(ebsIn(reply)), sorted(promised.slice(0, 2)),
        `single remainder offer resolves ${answer} to the next pair: ${reply}`);
      assert.equal(s.slots.visitEbs, undefined, `remainder answer arms no visit: ${answer}`);
      assert.equal(s.slots.feeDisclosed, undefined, `remainder answer discloses no fee: ${answer}`);
    } catch (e) {
      failures.push(`${answer}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  for (const answer of ['NE', 'NE SAKAM', 'NE FALA']) {
    try {
      const { reply, s } = await makeCtx(answer);
      const before = s.slots.currentBatch;
      assert.equal(s.slots.visitEbs, undefined, `declining the offer arms no visit: ${answer}`);
      assert.equal(s.slots.feeDisclosed, undefined, `declining the offer discloses no fee: ${answer}`);
      assert.equal(s.slots.feeRejections ?? 0, 0, `declining the offer burns no fee rung: ${answer}`);
      assert.doesNotMatch(reply, /не ја закажувам посетата/iu,
        `declining the next-pair offer is not answered as a viewing refusal: ${answer} → ${reply}`);
    } catch (e) {
      failures.push(`${answer}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} single-remainder rows failed:\n${failures.join('\n')}`);
});

test('Incident A class table: a new search supersedes old pending questions', async () => {
  const ctx = makePendingHandler('ct-pq-superseded');
  const chatId = ctx.newSession((s) => {
    s.state = 'discovery';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
  });
  const first = await ctx.say(chatId, 'TROSOBEN DO 190000');
  const oldBatch = [...(first.s.slots.currentBatch ?? [])];
  const oldPromised = [...(first.s.pendingActionProposal?.promisedSet ?? first.s.slots.ladderQueue ?? [])];
  assert.ok(oldPromised.length > 0, 'fixture has an old remainder offer');

  const second = await ctx.say(chatId, 'DVOSOBEN DO 190000');
  const newBatch = [...(second.s.slots.currentBatch ?? [])];
  const newPromised = [...(second.s.pendingActionProposal?.promisedSet ?? second.s.slots.ladderQueue ?? [])];
  assert.ok(newPromised.length > 0, `new search has a remainder offer: ${second.reply}`);
  assert.ok(newBatch.every(id => !oldBatch.includes(id)),
    `new search replaced the batch: old=${JSON.stringify(oldBatch)} new=${JSON.stringify(newBatch)}`);
  assert.ok(newPromised.every(id => !oldPromised.includes(id)),
    `new promise replaced the old one: old=${JSON.stringify(oldPromised)} new=${JSON.stringify(newPromised)}`);

  // The old two questions are gone: a short answer can only refer to the new
  // two questions, never silently serve the old promised set.
  const beforeAnswer = second.s;
  const { reply, s } = await ctx.say(chatId, 'SAKAM');
  assertClarification(reply, 'SAKAM after superseding search');
  assert.equal(s.state, 'presentation', 'superseded state preserved');
  assert.deepEqual(s.slots.currentBatch, beforeAnswer.slots.currentBatch,
    'new batch preserved while clarifying');
  assert.deepEqual(s.slots.ladderQueue, beforeAnswer.slots.ladderQueue,
    'new remainder preserved while clarifying');
  for (const eb of ebsIn(reply)) {
    assert.ok(!oldPromised.includes(eb), `old promised card EB ${eb} is not served: ${reply}`);
  }
});

test('Incident A class table: expired pending questions execute nothing', async () => {
  const ctx = makePendingHandler('ct-pq-expired');
  const { chatId, promised } = await startTwoQuestions(ctx);
  // Expire both the proposal and the one-turn promise via silence > TTL.
  const s = ctx.h.sessions.get(chatId)!;
  s.lastInboundAt = Date.now() - 31 * 60_000;
  s.turnSeq = (s.turnSeq ?? 0) + 10;
  ctx.h.sessions.set(s);
  const { reply, s: after } = await ctx.say(chatId, 'DA');
  assert.equal(after.slots.visitEbs, undefined, `expired offer does not arm a visit: ${reply}`);
  assert.equal(after.slots.feeDisclosed, undefined, `expired offer does not disclose a fee: ${reply}`);
  assert.equal(after.slots.feeRejections ?? 0, 0, `expired offer burns no fee rung: ${reply}`);
  for (const eb of ebsIn(reply)) {
    assert.ok(!promised.includes(eb), `expired offer serves no promised card: EB ${eb} → ${reply}`);
  }
  const appts = (ctx.h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments').get() as { c: number }).c;
  assert.equal(appts, 0, 'expired offer creates no appointment');
  assert.doesNotMatch(reply, /провизиј|реакција/iu,
    `expired answer does not fall into the fee bank answer: ${reply}`);
});
