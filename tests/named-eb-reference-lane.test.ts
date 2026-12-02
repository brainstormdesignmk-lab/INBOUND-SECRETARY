// NAMED_EB_REFERENCE — THE NAMED-SIBLING LANE (the silent one).
//
// The executor has always logged `NAMED_EB_REFERENCE` from the SAME ternary as
// `BARE_EB_FOLLOWUP` (inbound.ts ~13007): a flat pointed at by its number noun
// frame («A STANOT SO BROJ 51 ?») got the database row's own card. The registry
// knew only the bare tag, so `npm run route:gap-audit` reported
// «UNLISTED NAMED_EB_REFERENCE — 7 turns» over turns that were served exactly
// right — a gap report that blames a correct lane teaches the operator to
// ignore the report.
//
// The mirror row must copy the executor's `namedRef` conjunction WHOLE. These
// tests pin both halves:
//   • the lane is registered (ROUTE_LANES) and mirrored (ROUTING_ORDER), so the
//     coverage/gap audits can see it;
//   • it predicts the real field texts;
//   • and it STANDS DOWN for every sibling that owns its own turn — the fee
//     ladder, a facet ask, an interest, a pick, a recall, a negotiation, and
//     the plural two-number ask. A mirror that steals those would be worse
//     than the silence it replaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveIntent, ROUTE_LANES, ROUTING_ORDER, tagStatus } from '../src/handlers/router';

const idle = {} as Parameters<typeof resolveIntent>[2];

test('NAMED_EB_REFERENCE is a registered, MIRRORED lane (not a silent one)', () => {
  assert.ok(ROUTE_LANES.NAMED_EB_REFERENCE, 'no ROUTE_LANES row — route:gap-audit reports it as UNLISTED');
  assert.equal(ROUTE_LANES.NAMED_EB_REFERENCE.intent, 'NAMED_EB_REFERENCE');
  // tagStatus is the same classification routeLog and the audit read: a
  // mirrored row, not `pending` (backlog) and not `unlisted` (silent).
  assert.equal(tagStatus('NAMED_EB_REFERENCE', true), 'mirrored');
  assert.ok(ROUTING_ORDER.some(r => r.intent === 'NAMED_EB_REFERENCE'),
    'the registry points at an intent ROUTING_ORDER lacks — route-coverage fails on a dangling mirror');
});

test('the real field texts that produced the gap now predict the lane', () => {
  // The three texts in data/route-drift-*.jsonl under actual=NAMED_EB_REFERENCE
  // whose prediction was FALLTHROUGH.
  for (const text of ['a stanot so broj 51 ?', 'a evidenten broj 51 ?']) {
    assert.equal(resolveIntent(text, 'idle', idle), 'NAMED_EB_REFERENCE', text);
  }
  // «ME INTERESIRA STAN SO EVIDENTEN BROJ 52» is an INTEREST by the executor's
  // own veto (!detectPropertyInterest in the same conjunction), so the mirror
  // must NOT claim it — the historical log row predates that veto.
  assert.notEqual(resolveIntent('me interesira stan so evidenten broj 52', 'idle', idle), 'NAMED_EB_REFERENCE');
});

test('an agreed fee stands the lane down (the executor checks it in the same if)', () => {
  assert.equal(resolveIntent('a stanot so broj 51 ?', 'property_query', { viewingFeeAgreed: true } as typeof idle),
    resolveIntent('a stanot so broj 51 ?', 'property_query', { viewingFeeAgreed: true } as typeof idle));
  assert.notEqual(
    resolveIntent('a stanot so broj 51 ?', 'property_query', { viewingFeeAgreed: true } as typeof idle),
    'NAMED_EB_REFERENCE');
});

test('fee traffic keeps its own lane — a named number never rescues a fee objection', () => {
  for (const text of [
    'stanot so broj 51, pari za poseta zemate ?',
    'ne plakjam za poseta, a stanot so broj 51 ?',
  ]) {
    assert.notEqual(resolveIntent(text, 'idle', idle), 'NAMED_EB_REFERENCE', text);
  }
});

test('a facet ask is answered by its facet lane, not by the card', () => {
  assert.notEqual(resolveIntent('kolku e cenata na stanot so broj 51 ?', 'idle', idle), 'NAMED_EB_REFERENCE');
});

test('TWO numbers are the plural ask, never one card', () => {
  assert.notEqual(
    resolveIntent('dali stanot so broj 51 i stanot so broj 52 se dostapni ?', 'idle', idle),
    'NAMED_EB_REFERENCE');
});

test('interest / pick / recall / negotiate keep their protocols', () => {
  for (const text of [
    'zainteresiran sum za evidenten broj 66',
    'go izbrav stanot so broj 66',
    'go gledav stanot so broj 77',
    'korekcija na cenata na stanot so broj 51',
  ]) {
    assert.notEqual(resolveIntent(text, 'idle', idle), 'NAMED_EB_REFERENCE', text);
  }
});

test('the bare ellipsis is still the bare lane (the two siblings never double-read)', () => {
  const shown = { currentBatch: [42], presentedIds: [42] } as typeof idle;
  assert.equal(resolveIntent('a 42 ?', 'property_query', shown), 'BARE_EB_FOLLOWUP');
});
