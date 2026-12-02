// THE UNIVERSAL CHARGE CLAIM — «никoj ne naplakja» / «samo vie» (§2 nag list).
//
// Two defects met on one line, and both are pinned here:
//
//  1. DEAD CODE in `midFunnelFeeObjection` (inbound.ts ~1555). Its first guard
//     opened with `!nagInAnyShape(text) ||`, so a message whose CONTEXT-FREE nag
//     read was false bailed out before the referent conjunction below it — the
//     negated-pay / charge-pushback arms could never be reached, and the guard's
//     own `!nagInAnyShape(text) && …` could never be true. Objections that name
//     the charge but not the visit noun fell through to the `fee.why` leg, which
//     serves the rationale WITHOUT recording `feeExplained` (the §2
//     re-disclosure loop). The turn eval pinned it: «PA NE ZNAM / NIKOJ NE
//     NAPLAKJA» expected FEE_NAG_MIDFUNNEL, served FEE_WHY.
//  2. NO FEE REFERENT for a universal claim. It carries a charge verb and no
//     fee NOUN, so `isFeeTraffic`'s `money || visit` precondition refused it —
//     turning the fee gates (and the lanes that stand down on fee traffic)
//     blind to it.
//
// The fix is one predicate (`detectFeeUniversalClaim`) read by both, built on
// the nag grammar. The tests below pin the predicate, the lane, and — just as
// important — the turns it must NOT claim: a hesitation about a PLACE stays a
// where-is question, and the post-disclosure universal claim stays the fee.why
// rationale (the [22:26] contract).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFeeUniversalClaim, isFeeTraffic, detectFeeNag, detectFeeWhy,
} from '../src/llm/deterministic';
import { resolveIntent } from '../src/handlers/router';

const cold = {} as Parameters<typeof resolveIntent>[2];

test('the universal claim is recognised in both scripts and every spelling', () => {
  for (const text of [
    'nikoj ne naplakja',
    'НИКОЈ НЕ НАПЛАЌА',
    'pa ne znam\nnikoj ne naplakja',
    'samo vie naplakjate',
    'site drugi ne plakjaat',
    'na drugo mesto ne naplakjaat',
    'никoj ne zema pari',
  ]) {
    assert.equal(detectFeeUniversalClaim(text), true, text);
  }
});

test('a MERE hesitation or a payment method is not a universal claim', () => {
  for (const text of [
    // The Водно lesson: a bare «ne znam» about a PROPERTY number is not fee
    // resistance — the fee-context gate exists for exactly this.
    'ne znam koj broj bese',
    'VIE IMAVTE EDEN STAN TAMU, NE ZNAM KOJ BROJ BESE',
    // A payment method is not a refusal and definitely not a market claim.
    'ne mozam da platam so karticka',
  ]) {
    assert.equal(detectFeeUniversalClaim(text), false, text);
  }
});

test('the claim IS fee traffic even with no fee noun in it', () => {
  assert.equal(isFeeTraffic('nikoj ne naplakja'), true);
  // …and the place lanes still keep their own turns (the precondition that
  // made isFeeTraffic noun-gated in the first place).
  assert.equal(isFeeTraffic('ne znam kade e stanot'), false);
});

test('a cold fee objection is the MID-FUNNEL lane, not the why leg that never closes the window', () => {
  // The executor serves `midFunnelFeeObjection` before the why legs; the mirror
  // must predict that same lane or every such turn writes a drift row.
  assert.equal(resolveIntent('pa ne znam\nnikoj ne naplakja', 'idle', cold), 'FEE_NAG_MIDFUNNEL');
  assert.equal(resolveIntent('ne plakjam za poseta', 'discovery', cold), 'FEE_NAG_MIDFUNNEL');
});

test('AFTER the disclosure the universal claim is the rationale again (the [22:26] pin)', () => {
  // The owner's own capture: «nikoj ne naplakja» answers the consent ask as an
  // ARGUMENT about the practice — rationale, no rung, the funnel stays put.
  // The mid-funnel lane is pre-disclosure only, so this must not move.
  assert.equal(resolveIntent('nikoj ne naplakja', 'closing', { feeDisclosed: true } as typeof cold), 'FEE_WHY');
  // …and once a rung is burned, the ladder owns it.
  assert.equal(resolveIntent('pa ne znam\nnikoj ne naplakja', 'closing', { feeRejections: 1 } as typeof cold), 'FEE_PUSH');
});

test('a dissociation: the detector family itself is unchanged', () => {
  // detectFeeWhy still reads the practice ARGUMENT (the [22:26] rationale the
  // deterministic tests pin); the LANE decision is what moved, and only
  // pre-disclosure. A future sweep must not "fix" the why detector and break
  // the post-disclosure serve.
  assert.equal(detectFeeWhy('nikoj ne naplakja'), true);
  // detectFeeNag keeps its fee-context distinction: a bare hesitation is a nag
  // only inside a fee funnel (the caller's `feeContext`), never by itself.
  assert.equal(detectFeeNag('pa ne znam'), true);
  assert.equal(detectFeeNag('pa ne znam', { feeContext: false }), false);
});

test('the place-hesitation lane survives the fee sweep', () => {
  assert.equal(resolveIntent('ne znam kade e stanot', 'idle', cold), 'WHERE_IS');
});
