// THE FEE FAMILY'S OWNERSHIP MATRIX — the multi-claim turns, made explicit.
//
// The probe that motivated this file (2026-12-04) found 14/21 corpus turns
// claimed by more than one ROUTING_ORDER row. For the fee family that is not
// an accident to be "fixed" by deleting rows: the detectors are deliberately
// broad (a charge question and a commission ask share the viewing vocabulary),
// and precedence is what makes the winner stable. What was missing was a test
// that says WHICH row owns each turn and which claims are merely preempted.
//
// The prediction-vs-authorization split is the second half: the owner predicts
// the lane; `authorized` says whether the FAST PATH may take it. `FEE_WHY` is
// the only fee row whose two answers differ — when `fsmRequired` is true the
// FSM's why leg serves the turn, so the row predicts FEE_WHY and refuses the
// fast path. A reorder that lets a preempted claim own a turn fails here first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveClaims, resolveIntent, resolveRoute, type RouteSlots } from '../src/handlers/router';
import { detectProvisionAsk } from '../src/llm/deterministic';
import { runCorpusCase } from './helpers/turn-corpus';

const NONE = {} as RouteSlots;
const PRESENTED = { presentedIds: [66] } as RouteSlots;

interface Case {
  id: string;
  text: string;
  state: string;
  slots: RouteSlots;
  /** Every row that fires, in precedence order; the FIRST is the owner. */
  claims: string[];
  /** May the fast path take the turn? False = the executor's own gate owns it. */
  authorized: boolean;
}

const CASES: Case[] = [
  {
    id: 'fee-rules-beats-the-catch-all',
    text: 'KAKVI SE PRAVILATA NA AGENCIJATA?',
    state: 'closing', slots: NONE,
    claims: ['FEE_RULES', 'FEE_ASK'], authorized: true,
  },
  {
    id: 'amount-ask-beats-provision-and-catch-all',
    text: '5 EVRA ZA POSETA?',
    state: 'closing', slots: NONE,
    claims: ['FEE_AMOUNT_ASK', 'PROVISION_ASK', 'FEE_ASK'], authorized: true,
  },
  {
    id: 'nag-beats-why',
    text: 'NIKOJ NE ZEMA PARI ZA POSETA?',
    state: 'closing', slots: NONE,
    claims: ['FEE_PUSH', 'FEE_WHY'], authorized: true,
  },
  {
    id: 'per-property-beats-catch-all',
    text: '500 DEN PO STAN?',
    state: 'closing', slots: NONE,
    claims: ['FEE_PER_PROPERTY', 'FEE_ASK'], authorized: true,
  },
  {
    id: 'visit-count-beats-catch-all',
    text: 'АКО ПОСЕТАМ 3 ?',
    state: 'closing', slots: NONE,
    claims: ['FEE_PER_PROPERTY', 'FEE_ASK'], authorized: true,
  },
  {
    id: 'rhetorical-challenge-beats-catch-all',
    text: 'KAJ SE VIDELO PARI ZA OTVARANJE STAN',
    state: 'closing', slots: NONE,
    claims: ['FEE_PUSH', 'FEE_ASK'], authorized: true,
  },
  {
    id: 'freshness-beats-info-and-catch-all',
    text: 'A DALI MU E USTE TAA CENA?',
    state: 'closing', slots: PRESENTED,
    claims: ['PRICE_FRESHNESS', 'INFO_ASK', 'FEE_ASK'], authorized: true,
  },
  {
    id: 'fsm-served-why-predicts-but-does-not-authorize',
    text: 'ИМАТЕ НАПЛАТА ЗА ПОСЕТА?',
    state: 'closing', slots: NONE,
    claims: ['FEE_WHY'], authorized: false,
  },
];

for (const c of CASES) {
  test(`fee ownership: ${c.id}`, () => {
    const claims = resolveClaims(c.text, c.state, c.slots);
    assert.deepEqual(claims, c.claims,
      `${c.id}: the claim set changed — a new row fires or a detector broadened/narrowed`);
    // THE OWNER IS THE FIRST CLAIM, and it is the only row the hot path reads.
    assert.equal(resolveIntent(c.text, c.state, c.slots), c.claims[0],
      `${c.id}: the owner is not the highest-precedence claim`);
    const resolved = resolveRoute(c.text, c.state, c.slots);
    assert.equal(resolved.intent, c.claims[0], `${c.id}: route and claims disagree on the owner`);
    assert.equal(resolved.authorized, c.authorized,
      `${c.id}: prediction and authorization must stay separate`);
  });
}

test('fee ownership: the FSM-served why is predicted and refused, not dropped', () => {
  // The [14:24] split, as a unit: `fires` names the lane for the audit;
  // `authorize` is the fast intercept's `!fsmRequired` gate. Before this the
  // mirror predicted FALLTHROUGH and a correct FSM serve logged as drift.
  const r = resolveRoute('ИМАТЕ НАПЛАТА ЗА ПОСЕТА?', 'closing');
  assert.equal(r.intent, 'FEE_WHY');
  assert.equal(r.authorized, false);
  assert.equal(r.rule?.authorize?.('ИМАТЕ НАПЛАТА ЗА ПОСЕТА?', 'closing', NONE), false);
});

test('fee ownership: a LEADING why about a charge verb is fee.why, not the commission ask', () => {
  // The ownership probe found the sibling of [14:24]: the commission detector
  // claimed the charge-verb + viewing shape even when the why-word LEADS, so
  // the fast provision lane and the FSM why leg both served the turn. §2's
  // position rule makes the leading why the explanation lane, full stop.
  assert.equal(detectProvisionAsk('ZOSTO NAPLATUVATE ZA POSETA?'), false,
    'a leading why must stand the commission ask down');
  const r = resolveRoute('ZOSTO NAPLATUVATE ZA POSETA?', 'closing');
  assert.equal(r.intent, 'FEE_WHY');
  // `fsmRequired` is true for the charge+visit shape, so the prediction must
  // not authorize the fast path: the FSM why leg is the one that serves it.
  assert.equal(r.authorized, false);
});

test('fee ownership e2e: the leading-why charge question serves ONE rationale', async () => {
  // BEFORE the stand-down the real handler logged BOTH PROVISION_ASK and
  // FEE_WHY for this sentence — commission terms first, rationale second. The
  // lane list is the defect's signature; the reply is the rationale either way
  // because it is the last send, which is exactly why the copy assertion alone
  // would have missed it.
  const run = await runCorpusCase({
    id: 'leading-why-charge-verb',
    capture: 'ownership probe 2026-12-04',
    setup: { state: 'closing' },
    turns: ['ZOSTO NAPLATUVATE ZA POSETA?'],
    intent: ['FEE_WHY'],
  });
  const lanes = [...new Set(run.loggedLanes.map(t => t.split(':')[0]!))];
  assert.deepEqual(lanes, ['FEE_WHY'], 'one question, one lane');
  assert.ok(run.reply.trim().length > 0, 'the turn still answers');
});
