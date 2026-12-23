// STEP 1 — ROUTING RECORDS AND OPERATOR CURATION.
//
// `routing_interactions` holds one client question per turn (text, state,
// slot signature, what was served, outcome signal). `router_decisions` holds
// one prediction per router per interaction. Every prediction starts as
// `candidate`.
//
// THE LABEL RULE: an outcome (clean / moved / repeat / corrected) is a SIGNAL
// on the interaction. It never changes `verification_status`. Only the
// operator's explicit action in `/curate` confirms, rejects, corrects,
// retracts, defers or batch-applies a rule. A correction creates a NEW
// verified row and links the rejected original through
// `corrected_by_decision_id`; nothing is overwritten.

import { Db } from './db';
import { routeNorm } from '../llm/normalize';

export type RouterKind = 'local' | 'remote';
export type VerificationStatus = 'candidate' | 'verified' | 'rejected';
export type CurationAction = 'confirm' | 'reject' | 'correct' | 'retract' | 'defer' | 'rule';

export interface RoutingInteractionInput {
  chatId: string;
  /** The classify-turn id (or the session turn number) this interaction belongs to. */
  turnId?: number;
  text: string;
  /** Defaults to routeNorm(text). */
  normalizedText?: string;
  fsmState: string;
  /** JSON of buildRouteSig(session, text). */
  slotSignature: string;
}

export interface RoutingInteractionRow {
  id: number;
  chatId: string;
  turnId: number;
  text: string;
  normalizedText: string;
  fsmState: string;
  slotSignature: string;
  servedCaseId: number | null;
  servedCaseVersion: number | null;
  servedAnswer: string | null;
  finalServingDecisionId: number | null;
  finalServingSource: string | null;
  outcome: string | null;
  outcomeAt: number | null;
  createdAt: number;
}

export interface RouterDecisionInput {
  interactionId: number;
  router: RouterKind;
  decision: string;
  caseId?: number;
  confidence?: number | null;
  alternatives?: unknown;
  ambiguityReason?: string | null;
  modelVersion?: string | null;
  downstreamValidation?: string | null;
  reachedCustomer?: boolean | null;
  customerFacingError?: boolean | null;
  createdAt?: number;
}

export interface RouterDecisionRow {
  id: number;
  interactionId: number;
  router: RouterKind;
  decision: string;
  caseId: number | null;
  confidence: number | null;
  alternatives: string | null;
  ambiguityReason: string | null;
  verificationStatus: VerificationStatus;
  verifiedLabel: string | null;
  verifiedBy: string | null;
  verifiedAt: number | null;
  rejectionReason: string | null;
  correctedByDecisionId: number | null;
  modelVersion: string | null;
  downstreamValidation: string | null;
  reachedCustomer: number | null;
  customerFacingError: number | null;
  deferredAt: number | null;
  curationNote: string | null;
  createdAt: number;
}

/** A decision joined to the interaction it belongs to — what `/curate` shows. */
export interface CurateCandidate extends RouterDecisionRow {
  chatId: string;
  text: string;
  normalizedText: string;
  fsmState: string;
  slotSignature: string;
  servedCaseId: number | null;
  servedCaseVersion: number | null;
  servedAnswer: string | null;
  finalServingDecisionId: number | null;
  finalServingSource: string | null;
  outcome: string | null;
  outcomeAt: number | null;
  interactionCreatedAt: number;
}

export interface CurationRuleRow {
  id: number;
  label: string;
  matchNorm: string;
  matchState: string | null;
  createdBy: string;
  appliedCount: number;
  createdAt: number;
}

export interface RoutingRecordStats {
  interactions: number;
  decisions: number;
  candidate: number;
  pending: number;
  deferred: number;
  verified: number;
  rejected: number;
  rules: number;
}

export const ABSTAIN_UNKNOWN = 'abstain_unknown';
export const ABSTAIN_AMBIGUOUS = 'abstain_ambiguous';

/** Valid verified labels. `route_to_case:<id>` is the case-base label; the
 *  current V1 event router uses `route_to_event:<EVENT>` until Step 3 promotes
 *  cases. Both abstention labels are first-class ground truth. */
export function isValidVerifiedLabel(label: string): boolean {
  const s = String(label ?? '').trim();
  return s === ABSTAIN_UNKNOWN
    || s === ABSTAIN_AMBIGUOUS
    || /^route_to_case:[1-9]\d*$/.test(s)
    || /^route_to_event:[A-Z][A-Z0-9_]*$/.test(s);
}

/** The label a classifier/action verdict stands for. */
export function decisionForEvent(event: string): string {
  return `route_to_event:${String(event).trim().toUpperCase()}`;
}

/** Extract the numeric case id from a `route_to_case:<id>` label. */
export function caseIdOfDecision(label: string): number | null {
  const m = /^route_to_case:([1-9]\d*)$/.exec(String(label ?? '').trim());
  return m ? Number(m[1]) : null;
}

function normalizeAlternatives(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

const INTERACTION_SELECT = `
  SELECT id, chat_id AS chatId, turn_id AS turnId, text,
         normalized_text AS normalizedText, fsm_state AS fsmState,
         slot_signature AS slotSignature, served_case_id AS servedCaseId,
         served_case_version AS servedCaseVersion, served_answer AS servedAnswer,
         final_serving_decision_id AS finalServingDecisionId,
         final_serving_source AS finalServingSource,
         outcome, outcome_at AS outcomeAt, created_at AS createdAt
  FROM routing_interactions`;

const DECISION_SELECT = `
  SELECT id, interaction_id AS interactionId, router, decision,
         case_id AS caseId, confidence, alternatives,
         ambiguity_reason AS ambiguityReason,
         verification_status AS verificationStatus,
         verified_label AS verifiedLabel, verified_by AS verifiedBy,
         verified_at AS verifiedAt, rejection_reason AS rejectionReason,
         corrected_by_decision_id AS correctedByDecisionId,
         model_version AS modelVersion,
         downstream_validation AS downstreamValidation,
         reached_customer AS reachedCustomer,
         customer_facing_error AS customerFacingError,
         deferred_at AS deferredAt, curation_note AS curationNote,
         created_at AS createdAt
  FROM router_decisions`;

const CANDIDATE_SELECT = `
  SELECT d.id, d.interaction_id AS interactionId, d.router, d.decision,
         d.case_id AS caseId, d.confidence, d.alternatives,
         d.ambiguity_reason AS ambiguityReason,
         d.verification_status AS verificationStatus,
         d.verified_label AS verifiedLabel, d.verified_by AS verifiedBy,
         d.verified_at AS verifiedAt, d.rejection_reason AS rejectionReason,
         d.corrected_by_decision_id AS correctedByDecisionId,
         d.model_version AS modelVersion,
         d.downstream_validation AS downstreamValidation,
         d.reached_customer AS reachedCustomer,
         d.customer_facing_error AS customerFacingError,
         d.deferred_at AS deferredAt, d.curation_note AS curationNote,
         d.created_at AS createdAt,
         i.chat_id AS chatId, i.text, i.normalized_text AS normalizedText,
         i.fsm_state AS fsmState, i.slot_signature AS slotSignature,
         i.served_case_id AS servedCaseId,
         i.served_case_version AS servedCaseVersion,
         i.served_answer AS servedAnswer,
         i.final_serving_decision_id AS finalServingDecisionId,
         i.final_serving_source AS finalServingSource,
         i.outcome, i.outcome_at AS outcomeAt,
         i.created_at AS interactionCreatedAt
  FROM router_decisions d
  JOIN routing_interactions i ON i.id = d.interaction_id`;

function assertLabel(label: string): string {
  const s = String(label ?? '').trim();
  if (!isValidVerifiedLabel(s)) {
    throw new Error(`invalid verified label: ${label} (expected route_to_case:<id>, route_to_event:<EVENT>, abstain_unknown, or abstain_ambiguous)`);
  }
  return s;
}

export class RoutingRecordStore {
  constructor(private db: Db) {}

  createInteraction(input: RoutingInteractionInput): number {
    const now = Date.now();
    const info = this.db.db.prepare(`
      INSERT INTO routing_interactions
        (chat_id, turn_id, text, normalized_text, fsm_state, slot_signature,
         created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.chatId,
      Math.max(0, Math.round(input.turnId ?? 0)),
      input.text,
      input.normalizedText ?? routeNorm(input.text),
      input.fsmState,
      input.slotSignature,
      now,
    );
    return Number(info.lastInsertRowid);
  }

  interactionById(id: number): RoutingInteractionRow | null {
    return (this.db.db.prepare(`${INTERACTION_SELECT} WHERE id = ?`).get(id) as RoutingInteractionRow | undefined) ?? null;
  }

  addDecision(input: RouterDecisionInput): number {
    if (input.router !== 'local' && input.router !== 'remote') {
      throw new Error(`invalid router: ${input.router}`);
    }
    const decision = String(input.decision ?? '').trim();
    if (!decision) throw new Error('decision must not be empty');
    const interaction = this.interactionById(input.interactionId);
    if (!interaction) throw new Error(`unknown routing interaction: ${input.interactionId}`);
    const now = input.createdAt ?? Date.now();
    const info = this.db.db.prepare(`
      INSERT INTO router_decisions
        (interaction_id, router, decision, case_id, confidence, alternatives,
         ambiguity_reason, verification_status, model_version,
         downstream_validation, reached_customer, customer_facing_error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'candidate', ?, ?, ?, ?, ?)
    `).run(
      input.interactionId,
      input.router,
      decision,
      input.caseId ?? caseIdOfDecision(decision),
      input.confidence ?? null,
      normalizeAlternatives(input.alternatives),
      input.ambiguityReason ?? null,
      input.modelVersion ?? null,
      input.downstreamValidation ?? null,
      input.reachedCustomer == null ? null : input.reachedCustomer ? 1 : 0,
      input.customerFacingError == null ? null : input.customerFacingError ? 1 : 0,
      now,
    );
    return Number(info.lastInsertRowid);
  }

  decisionById(id: number): RouterDecisionRow | null {
    return (this.db.db.prepare(`${DECISION_SELECT} WHERE id = ?`).get(id) as RouterDecisionRow | undefined) ?? null;
  }

  candidateById(id: number): CurateCandidate | null {
    return (this.db.db.prepare(`${CANDIDATE_SELECT} WHERE d.id = ?`).get(id) as CurateCandidate | undefined) ?? null;
  }

  /** Record what the turn actually served and which decision/source won. */
  setServed(interactionId: number, input: {
    servedAnswer: string;
    finalServingDecisionId?: number | null;
    finalServingSource?: string | null;
    servedCaseId?: number | null;
    servedCaseVersion?: number | null;
  }): boolean {
    return this.db.db.prepare(`
      UPDATE routing_interactions
      SET served_answer = ?, final_serving_decision_id = ?,
          final_serving_source = ?, served_case_id = ?, served_case_version = ?
      WHERE id = ?
    `).run(
      input.servedAnswer,
      input.finalServingDecisionId ?? null,
      input.finalServingSource ?? null,
      input.servedCaseId ?? null,
      input.servedCaseVersion ?? null,
      interactionId,
    ).changes > 0;
  }

  /** Record the outcome signal ONLY. It never changes a decision's
   *  verification_status: outcomes create candidates, not verified labels. */
  setOutcome(interactionId: number, outcome: string, at = Date.now()): boolean {
    return this.db.db.prepare(
      'UPDATE routing_interactions SET outcome = ?, outcome_at = ? WHERE id = ?',
    ).run(outcome, at, interactionId).changes > 0;
  }

  /** Candidates for `/curate`, newest decision first. Deferred rows are shown
   *  with a marker unless `includeDeferred` is false. */
  candidates(limit = 20, includeDeferred = true): CurateCandidate[] {
    const where = includeDeferred
      ? "WHERE d.verification_status = 'candidate'"
      : "WHERE d.verification_status = 'candidate' AND d.deferred_at IS NULL";
    return this.db.db.prepare(`${CANDIDATE_SELECT} ${where} ORDER BY d.id DESC LIMIT ?`)
      .all(Math.max(1, Math.min(500, Math.round(limit)))) as CurateCandidate[];
  }

  /** Recent decisions in any status (operator audit view). */
  recentDecisions(limit = 20): CurateCandidate[] {
    return this.db.db.prepare(`${CANDIDATE_SELECT} ORDER BY d.id DESC LIMIT ?`)
      .all(Math.max(1, Math.min(500, Math.round(limit)))) as CurateCandidate[];
  }

  stats(): RoutingRecordStats {
    const interactions = (this.db.db.prepare('SELECT COUNT(*) AS n FROM routing_interactions').get() as { n: number }).n;
    const rows = this.db.db.prepare(
      'SELECT verification_status AS status, COUNT(*) AS n, SUM(CASE WHEN deferred_at IS NOT NULL THEN 1 ELSE 0 END) AS deferred FROM router_decisions GROUP BY verification_status',
    ).all() as Array<{ status: string; n: number; deferred: number | null }>;
    const out: RoutingRecordStats = {
      interactions, decisions: 0, candidate: 0, pending: 0, deferred: 0,
      verified: 0, rejected: 0,
      rules: (this.db.db.prepare('SELECT COUNT(*) AS n FROM curation_rules').get() as { n: number }).n,
    };
    for (const r of rows) {
      out.decisions += r.n;
      if (r.status === 'candidate') {
        out.candidate += r.n;
        out.deferred += r.deferred ?? 0;
        out.pending += r.n - (r.deferred ?? 0);
      } else if (r.status === 'verified') out.verified += r.n;
      else if (r.status === 'rejected') out.rejected += r.n;
    }
    return out;
  }

  private logEvent(decisionId: number, action: CurationAction, label: string | null, reason: string | null, operator: string): void {
    this.db.db.prepare(
      'INSERT INTO curation_events (decision_id, action, label, reason, operator, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(decisionId, action, label, reason, operator, Date.now());
  }

  private requireDecision(id: number): RouterDecisionRow {
    const row = this.decisionById(id);
    if (!row) throw new Error(`unknown router decision: ${id}`);
    return row;
  }

  /** Operator confirms the router's own decision as the verified label. */
  confirm(id: number, operator = 'operator'): boolean {
    return this.db.db.transaction(() => {
      const row = this.requireDecision(id);
      if (row.verificationStatus !== 'candidate') return false;
      const label = assertLabel(row.decision);
      const now = Date.now();
      this.db.db.prepare(`
        UPDATE router_decisions
        SET verification_status = 'verified', verified_label = ?, verified_by = ?,
            verified_at = ?, rejection_reason = NULL, deferred_at = NULL,
            curation_note = NULL
        WHERE id = ?
      `).run(label, operator, now, id);
      this.logEvent(id, 'confirm', label, null, operator);
      return true;
    })();
  }

  /** Operator rejects the router's decision as wrong (no replacement label). */
  reject(id: number, reason = 'operator_rejected', operator = 'operator'): boolean {
    return this.db.db.transaction(() => {
      const row = this.requireDecision(id);
      if (row.verificationStatus === 'rejected') return false;
      const now = Date.now();
      this.db.db.prepare(`
        UPDATE router_decisions
        SET verification_status = 'rejected', verified_label = NULL,
            verified_by = ?, verified_at = ?, rejection_reason = ?,
            deferred_at = NULL
        WHERE id = ?
      `).run(operator, now, reason, id);
      this.logEvent(id, 'reject', null, reason, operator);
      return true;
    })();
  }

  /** Operator corrects to another label. The original is rejected and linked;
   *  the corrected decision is a NEW verified row on the same interaction. */
  correct(id: number, label: string, operator = 'operator', reason?: string): { oldId: number; newId: number } {
    const clean = assertLabel(label);
    return this.db.db.transaction(() => {
      const old = this.requireDecision(id);
      const now = Date.now();
      const rejectReason = reason ?? (clean.startsWith('route_to_case:')
        ? 'corrected_to_other_case'
        : clean.startsWith('abstain_')
          ? `should_have_${clean}`
          : 'operator_correction');
      const newInfo = this.db.db.prepare(`
        INSERT INTO router_decisions
          (interaction_id, router, decision, case_id, confidence, alternatives,
           ambiguity_reason, verification_status, verified_label, verified_by,
           verified_at, model_version, downstream_validation, reached_customer,
           customer_facing_error, created_at)
        VALUES (?, ?, ?, ?, NULL, ?, ?, 'verified', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        old.interactionId,
        old.router,
        clean,
        caseIdOfDecision(clean),
        old.alternatives,
        old.ambiguityReason,
        clean,
        operator,
        now,
        old.modelVersion,
        old.downstreamValidation,
        old.reachedCustomer,
        old.customerFacingError,
        now,
      );
      const newId = Number(newInfo.lastInsertRowid);
      this.db.db.prepare(`
        UPDATE router_decisions
        SET verification_status = 'rejected', verified_label = NULL,
            verified_by = ?, verified_at = ?, rejection_reason = ?,
            corrected_by_decision_id = ?, deferred_at = NULL
        WHERE id = ?
      `).run(operator, now, rejectReason, newId, id);
      this.logEvent(id, 'correct', clean, rejectReason, operator);
      return { oldId: id, newId };
    })();
  }

  /** Withdraw a verified label. The row stays as rejected audit history. */
  retract(id: number, reason = 'operator_retracted', operator = 'operator'): boolean {
    return this.db.db.transaction(() => {
      const row = this.requireDecision(id);
      if (row.verificationStatus !== 'verified') return false;
      const now = Date.now();
      this.db.db.prepare(`
        UPDATE router_decisions
        SET verification_status = 'rejected', verified_label = NULL,
            verified_by = ?, verified_at = ?, rejection_reason = ?,
            deferred_at = NULL
        WHERE id = ?
      `).run(operator, now, reason, id);
      this.logEvent(id, 'retract', null, reason, operator);
      return true;
    })();
  }

  defer(id: number, note: string | null = null, operator = 'operator'): boolean {
    return this.db.db.transaction(() => {
      const row = this.requireDecision(id);
      if (row.verificationStatus !== 'candidate') return false;
      this.db.db.prepare(
        'UPDATE router_decisions SET deferred_at = ?, curation_note = ? WHERE id = ?',
      ).run(Date.now(), note, id);
      this.logEvent(id, 'defer', null, note, operator);
      return true;
    })();
  }

  /** Batch rule: apply one label to every candidate decision whose
   *  interaction has the exact normalized text (and optional state). */
  applyRule(input: {
    label: string;
    text: string;
    state?: string | null;
    operator?: string;
  }): { ruleId: number; matched: number; applied: number; matchNorm: string; label: string } {
    const label = assertLabel(input.label);
    const matchNorm = routeNorm(input.text);
    if (!matchNorm) throw new Error('rule needs a non-empty question text');
    const operator = input.operator ?? 'operator';
    return this.db.db.transaction(() => {
      const rows = this.db.db.prepare(`
        SELECT d.id AS id, d.decision AS decision
        FROM router_decisions d
        JOIN routing_interactions i ON i.id = d.interaction_id
        WHERE d.verification_status = 'candidate'
          AND i.normalized_text = ?
          ${input.state ? 'AND i.fsm_state = ?' : ''}
        ORDER BY d.id ASC
      `).all(...(input.state ? [matchNorm, input.state] : [matchNorm])) as Array<{ id: number; decision: string }>;
      let applied = 0;
      for (const row of rows) {
        if (row.decision === label) {
          if (this.confirm(row.id, operator)) applied++;
        } else {
          this.correct(row.id, label, operator, 'batch_rule');
          applied++;
        }
        this.logEvent(row.id, 'rule', label, 'batch_rule', operator);
      }
      const info = this.db.db.prepare(`
        INSERT INTO curation_rules (label, match_norm, match_state, created_by, applied_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(label, matchNorm, input.state ?? null, operator, applied, Date.now());
      return { ruleId: Number(info.lastInsertRowid), matched: rows.length, applied, matchNorm, label };
    })();
  }

  rules(limit = 20): CurationRuleRow[] {
    return this.db.db.prepare(`
      SELECT id, label, match_norm AS matchNorm, match_state AS matchState,
             created_by AS createdBy, applied_count AS appliedCount,
             created_at AS createdAt
      FROM curation_rules ORDER BY id DESC LIMIT ?
    `).all(limit) as CurationRuleRow[];
  }

  events(decisionId: number, limit = 20): Array<{ id: number; action: string; label: string | null; reason: string | null; operator: string; createdAt: number }> {
    return this.db.db.prepare(`
      SELECT id, action, label, reason, operator, created_at AS createdAt
      FROM curation_events WHERE decision_id = ? ORDER BY id DESC LIMIT ?
    `).all(decisionId, limit) as never;
  }
}
