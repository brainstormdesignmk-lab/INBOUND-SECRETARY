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
  detectVisitConditionsAsk, detectAvailabilityAsk,
} from './deterministic';
import { isFeeAmountClaim } from './moneyArbitration';

export function isFeeLaneContent(text: string, opts: { termsOnTable?: boolean } = {}): boolean {
  // Preserve message boundaries: a TUI flush joins separate client messages
  // with a newline. A fee predicate must match ONE message line, never a
  // sentence assembled from two unrelated lines.
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
  if (lines.length === 0) return false;
  return lines.some(line => isFeeLaneLine(line, opts));
}

function isFeeLaneLine(text: string, opts: { termsOnTable?: boolean } = {}): boolean {
  const flat = text.trim();
  if (!flat) return false;
  // A VISIT-TERMS ask is the disclosure's turn too (Class B): the client asks
  // what the conditions of the visit are, and the closing fallback promise is
  // not an answer. The deictic follow-up («POJASNI GI») binds to the record
  // (`termsOnTable`), so a bare imperative with no visit context is untouched.
  if (detectVisitConditionsAsk(flat, opts)) return true;
  // A pure AVAILABILITY question in the closing state is not fee content:
  // «DALI E SEUSTE DOSTAPEN ?» asks whether the flat is free, not whether the
  // client accepts the fee. The visit-interest arm below reads «дали …
  // достапен» as a desire to view; without this veto an empty-feed closing
  // turn served the fee disclosure instead of an honest answer.
  const visitIntent = /(?:zakazi|закажи|dogovori|договори|rezerviraj|резервирај|organiziraj|организирај|poseti|посети|poset(?:am|il|ila|it|i|ime|av|at)|посет(?:ам|ил|ила|ит|и|име|ав|ат)|vidam|видам|videl|видел|videla|видела|pogled|поглед|gleda|гледа|razgled|разглед)/iu;
  if (detectAvailabilityAsk(flat) && !visitIntent.test(flat)
    && !detectFeeNag(flat) && !isFeeTraffic(flat) && !isFeeFrame(flat)) return false;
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
