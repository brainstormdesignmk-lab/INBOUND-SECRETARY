/** THE FEE LANE ENTRY CHECK (the 10:37 class).
 *
 * A fee lane may fire only when the MESSAGE is about the fee. The closing
 * state alone is not evidence: after a fee disclosure a client who asks for
 * more property details ("КАЖИ МИ НЕШТО ПОИШЕ", "tell me more", "кој кат е")
 * is not resisting the fee and must never receive the persuasion ladder.
 * One predicate, used by the responder's closing fallback (and by Fix 2's
 * resolver path) so the entry check is never duplicated or drifted.
 */
import {
  isFeeTraffic, isFeeFrame, detectFeeNag, detectFeeWhy, detectFeePaymentAgreement,
  detectFeeAnaphoricRefusal, detectFeeComplaint, detectFeeChargePushback,
  detectFeeRules, detectFeeScalingAsk, detectFeeTotalCost, detectFeeAcceptance,
  detectProvisionResistance, detectVisitInterest, detectVisitRequest, detectPropertyInterest,
} from './deterministic';
import { isFeeAmountClaim } from './moneyArbitration';

export function isFeeLaneContent(text: string): boolean {
  const flat = text.replace(/\n/g, ' ').trim();
  if (!flat) return false;
  // Commission-only resistance is the commission ladder's turn, never the
  // visit-fee pitch (AGENTS.md §2 isolation contract).
  if (detectProvisionResistance(flat)
    && !/(?:посет|poset|гледа|gleda|разглед|razgled|viewing|visit)/iu.test(flat)) return false;
  if (/^(?:да|da|не|ne|добро|dobro|ок|ok)[\s!.,]*$/iu.test(flat)) return true;
  if (detectVisitInterest(flat) || detectVisitRequest(flat) || detectPropertyInterest(flat)) return true;
  if (/(?<![\p{L}])(?:proveri|proverete|провери|проверете|poseti|посети|posetam|посетам|vidam|видам|gleda|гледа)(?![\p{L}])/iu.test(flat)) return true;
  return isFeeTraffic(flat)
    || isFeeFrame(flat)
    || detectFeeNag(flat)
    || detectFeeWhy(flat)
    || detectFeePaymentAgreement(flat)
    || isFeeAmountClaim(flat)
    || detectFeeAnaphoricRefusal(flat)
    || detectFeeComplaint(flat)
    || detectFeeChargePushback(flat)
    || detectFeeRules(flat)
    || detectFeeScalingAsk(flat)
    || detectFeeTotalCost(flat)
    || detectFeeAcceptance(flat);
}
