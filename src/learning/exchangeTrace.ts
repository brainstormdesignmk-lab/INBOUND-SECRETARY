/**
 * Per-turn trace for the Bank TUI: who routed the turn, who generated the
 * answer, and whether the exchange has become reusable class-level knowledge.
 *
 * Sources are the existing V1 records only:
 *   chat_log / enrichment_queue / routing_interactions / router_decisions /
 *   classify_turns, plus the new class registry rows linked by exchange_learnings.
 * Missing fields are reported as `not recorded` / `not applicable`; the trace
 * never derives the router provider from the answer provider.
 */
import { Db } from '../store/db';
import { CONVERSATION_CLASSES, classKey } from './exchangeClasses';

export type RoutingLayer = 'deterministic' | 'local' | 'remote' | 'fallback' | 'none' | 'unknown';
export type RoutingStatus = 'success' | 'timeout' | 'error' | 'invalid' | 'fallback' | 'not_recorded';

export interface ChatLogLinkRow {
  id: number;
  chatId: string;
  at: number;
  ms: number | null;
  stateBefore: string;
  stateAfter: string;
  source: string | null;
  bankKey: string | null;
  userText: string;
  replyText: string;
}

export interface EnrichmentQueueLinkRow {
  id: number;
  chatId: string;
  state: string;
  eventType: string;
  userMsg: string;
  replyText: string;
  replySource: string;
  bankKey: string | null;
  createdAt: number;
  enriched: number;
  reviewStatus: string | null;
  reviewReason: string | null;
}

export interface RoutingInteractionLinkRow {
  id: number;
  chatId: string;
  turnId: number;
  text: string;
  fsmState: string;
  slotSignature: string;
  servedAnswer: string | null;
  finalServingDecisionId: number | null;
  finalServingSource: string | null;
  outcome: string | null;
  createdAt: number;
}

export interface RouterDecisionLinkRow {
  id: number;
  interactionId: number;
  router: string;
  decision: string;
  confidence: number | null;
  alternatives: string | null;
  rejectionReason: string | null;
  curationNote: string | null;
  verificationStatus: string;
  verifiedLabel: string | null;
  modelVersion: string | null;
  createdAt: number;
}

export interface ClassifyTurnLinkRow {
  id: number;
  chatId: string;
  state: string;
  text: string;
  sig: string;
  sigKey: string;
  event: string;
  tier: string;
  provider: string | null;
  latencyMs: number | null;
  attempts: number | null;
  degraded: number;
  outcome: string | null;
  createdAt: number;
}

export interface ExchangeLearningRow {
  id: number;
  chatId: string;
  inboundMessageId: number;
  answerMessageId: number | null;
  enrichmentQueueId: number | null;
  class: string | null;
  subclass: string | null;
  status: string;
  reason: string | null;
  answerKey: string | null;
  sourceRecordIds: string;
  counts: string;
  steps: string;
  provenance: string;
  createdAt: number;
  updatedAt: number;
}

export interface LinkedExchangeRecords {
  chat: ChatLogLinkRow;
  enrichmentQueue: EnrichmentQueueLinkRow | null;
  routingInteraction: RoutingInteractionLinkRow | null;
  routerDecision: RouterDecisionLinkRow | null;
  classifyTurn: ClassifyTurnLinkRow | null;
  learning: ExchangeLearningRow | null;
}

function safeAll<T = Record<string, unknown>>(db: Db, sql: string, ...args: unknown[]): T[] {
  try { return db.db.prepare(sql).all(...args) as T[]; } catch { return []; }
}

function safeGet<T = Record<string, unknown>>(db: Db, sql: string, ...args: unknown[]): T | undefined {
  try { return db.db.prepare(sql).get(...args) as T | undefined; } catch { return undefined; }
}

export function getChatLogRow(db: Db, chatLogId: number): ChatLogLinkRow | null {
  const r = safeGet<Record<string, unknown>>(db, 'SELECT * FROM chat_log WHERE id = ?', chatLogId);
  if (!r) return null;
  return {
    id: Number(r.id),
    chatId: String(r.chat_id ?? ''),
    at: Number(r.at ?? 0),
    ms: r.ms === null || r.ms === undefined ? null : Number(r.ms),
    stateBefore: String(r.state_before ?? ''),
    stateAfter: String(r.state_after ?? ''),
    source: r.source == null ? null : String(r.source),
    bankKey: r.bank_key == null ? null : String(r.bank_key),
    userText: String(r.user_text ?? ''),
    replyText: String(r.reply_text ?? ''),
  };
}

function mapEnrichment(r: Record<string, unknown> | undefined): EnrichmentQueueLinkRow | null {
  if (!r) return null;
  return {
    id: Number(r.id),
    chatId: String(r.chat_id ?? ''),
    state: String(r.state ?? ''),
    eventType: String(r.event_type ?? ''),
    userMsg: String(r.user_msg ?? ''),
    replyText: String(r.reply_text ?? ''),
    replySource: String(r.reply_source ?? ''),
    bankKey: r.bank_key == null ? null : String(r.bank_key),
    createdAt: Number(r.created_at ?? 0),
    enriched: Number(r.enriched ?? 0),
    reviewStatus: r.review_status == null ? null : String(r.review_status),
    reviewReason: r.review_reason == null ? null : String(r.review_reason),
  };
}

function mapInteraction(r: Record<string, unknown> | undefined): RoutingInteractionLinkRow | null {
  if (!r) return null;
  return {
    id: Number(r.id),
    chatId: String(r.chat_id ?? ''),
    turnId: Number(r.turn_id ?? 0),
    text: String(r.text ?? ''),
    fsmState: String(r.fsm_state ?? ''),
    slotSignature: String(r.slot_signature ?? ''),
    servedAnswer: r.served_answer == null ? null : String(r.served_answer),
    finalServingDecisionId: r.final_serving_decision_id == null ? null : Number(r.final_serving_decision_id),
    finalServingSource: r.final_serving_source == null ? null : String(r.final_serving_source),
    outcome: r.outcome == null ? null : String(r.outcome),
    createdAt: Number(r.created_at ?? 0),
  };
}

function mapDecision(r: Record<string, unknown> | undefined): RouterDecisionLinkRow | null {
  if (!r) return null;
  return {
    id: Number(r.id),
    interactionId: Number(r.interaction_id ?? 0),
    router: String(r.router ?? ''),
    decision: String(r.decision ?? ''),
    confidence: r.confidence == null ? null : Number(r.confidence),
    alternatives: r.alternatives == null ? null : String(r.alternatives),
    rejectionReason: r.rejection_reason == null ? null : String(r.rejection_reason),
    curationNote: r.curation_note == null ? null : String(r.curation_note),
    verificationStatus: String(r.verification_status ?? ''),
    verifiedLabel: r.verified_label == null ? null : String(r.verified_label),
    modelVersion: r.model_version == null ? null : String(r.model_version),
    createdAt: Number(r.created_at ?? 0),
  };
}

function mapClassify(r: Record<string, unknown> | undefined): ClassifyTurnLinkRow | null {
  if (!r) return null;
  return {
    id: Number(r.id),
    chatId: String(r.chat_id ?? ''),
    state: String(r.state ?? ''),
    text: String(r.text ?? ''),
    sig: String(r.sig ?? ''),
    sigKey: String(r.sig_key ?? ''),
    event: String(r.event ?? ''),
    tier: String(r.tier ?? ''),
    provider: r.provider == null ? null : String(r.provider),
    latencyMs: r.latency_ms == null ? null : Number(r.latency_ms),
    attempts: r.attempts == null ? null : Number(r.attempts),
    degraded: Number(r.degraded ?? 0),
    outcome: r.outcome == null ? null : String(r.outcome),
    createdAt: Number(r.created_at ?? 0),
  };
}

function mapLearning(r: Record<string, unknown> | undefined): ExchangeLearningRow | null {
  if (!r) return null;
  return {
    id: Number(r.id),
    chatId: String(r.chat_id ?? ''),
    inboundMessageId: Number(r.inbound_message_id ?? 0),
    answerMessageId: r.answer_message_id == null ? null : Number(r.answer_message_id),
    enrichmentQueueId: r.enrichment_queue_id == null ? null : Number(r.enrichment_queue_id),
    class: r.class == null ? null : String(r.class),
    subclass: r.subclass == null ? null : String(r.subclass),
    status: String(r.status ?? 'pending'),
    reason: r.reason == null ? null : String(r.reason),
    answerKey: r.answer_key == null ? null : String(r.answer_key),
    sourceRecordIds: String(r.source_record_ids ?? '{}'),
    counts: String(r.counts ?? '{}'),
    steps: String(r.steps ?? '[]'),
    provenance: String(r.provenance ?? '{}'),
    createdAt: Number(r.created_at ?? 0),
    updatedAt: Number(r.updated_at ?? 0),
  };
}

/** Load the linked ledger rows for one chat_log turn. The links use the
 *  existing keys first (routing_interactions.chat_id/text + time, then
 *  turn_id/final_serving_decision_id); nearest-by-time is the fallback. */
export function loadLinkedExchangeRecords(db: Db, chat: ChatLogLinkRow): LinkedExchangeRecords {
  let eqRow = safeGet<Record<string, unknown>>(db, `
    SELECT * FROM enrichment_queue
    WHERE chat_id = ? AND user_msg = ?
    ORDER BY ABS(created_at - ?) ASC, id DESC LIMIT 1
  `, chat.chatId, chat.userText, chat.at);
  if (!eqRow && chat.replyText) {
    eqRow = safeGet<Record<string, unknown>>(db, `
      SELECT * FROM enrichment_queue
      WHERE chat_id = ? AND reply_text = ?
      ORDER BY ABS(created_at - ?) ASC, id DESC LIMIT 1
    `, chat.chatId, chat.replyText, chat.at);
  }

  let riRow = safeGet<Record<string, unknown>>(db, `
    SELECT * FROM routing_interactions
    WHERE chat_id = ? AND text = ?
    ORDER BY ABS(created_at - ?) ASC, id DESC LIMIT 1
  `, chat.chatId, chat.userText, chat.at);
  if (!riRow) {
    riRow = safeGet<Record<string, unknown>>(db, `
      SELECT * FROM routing_interactions
      WHERE chat_id = ? AND ABS(created_at - ?) <= 10000
      ORDER BY ABS(created_at - ?) ASC, id DESC LIMIT 1
    `, chat.chatId, chat.at, chat.at);
  }
  const interaction = mapInteraction(riRow);

  let decRow: Record<string, unknown> | undefined;
  if (interaction?.finalServingDecisionId != null) {
    decRow = safeGet<Record<string, unknown>>(db, 'SELECT * FROM router_decisions WHERE id = ?', interaction.finalServingDecisionId);
  }
  if (!decRow && interaction) {
    decRow = safeGet<Record<string, unknown>>(db, 'SELECT * FROM router_decisions WHERE interaction_id = ? ORDER BY id DESC LIMIT 1', interaction.id);
  }

  let turnRow: Record<string, unknown> | undefined;
  if (interaction && interaction.turnId > 0) {
    turnRow = safeGet<Record<string, unknown>>(db, 'SELECT * FROM classify_turns WHERE id = ?', interaction.turnId);
  }
  if (!turnRow) {
    turnRow = safeGet<Record<string, unknown>>(db, `
      SELECT * FROM classify_turns
      WHERE chat_id = ? AND text = ?
      ORDER BY ABS(created_at - ?) ASC, id DESC LIMIT 1
    `, chat.chatId, chat.userText, interaction?.createdAt ?? chat.at);
  }

  const learnRow = safeGet<Record<string, unknown>>(db, `
    SELECT * FROM exchange_learnings
    WHERE chat_id = ? AND (inbound_message_id = ? OR answer_message_id = ?)
    ORDER BY id DESC LIMIT 1
  `, chat.chatId, chat.id, chat.id);

  return {
    chat,
    enrichmentQueue: mapEnrichment(eqRow),
    routingInteraction: interaction,
    routerDecision: mapDecision(decRow),
    classifyTurn: mapClassify(turnRow),
    learning: mapLearning(learnRow),
  };
}

export function exchangeTraceByChatLogId(db: Db, chatLogId: number): ExchangeTrace | null {
  const chat = getChatLogRow(db, chatLogId);
  if (!chat) return null;
  return buildExchangeTrace(db, loadLinkedExchangeRecords(db, chat));
}

export function exchangeTraceByEnrichmentId(db: Db, enrichmentId: number): ExchangeTrace | null {
  const eq = mapEnrichment(safeGet<Record<string, unknown>>(db, 'SELECT * FROM enrichment_queue WHERE id = ?', enrichmentId));
  if (!eq) return null;
  let chat = safeGet<Record<string, unknown>>(db, `
    SELECT * FROM chat_log
    WHERE chat_id = ? AND user_text = ?
    ORDER BY ABS(at - ?) ASC, id DESC LIMIT 1
  `, eq.chatId, eq.userMsg, eq.createdAt);
  if (!chat && eq.replyText) {
    chat = safeGet<Record<string, unknown>>(db, `
      SELECT * FROM chat_log
      WHERE chat_id = ? AND reply_text = ?
      ORDER BY ABS(at - ?) ASC, id DESC LIMIT 1
    `, eq.chatId, eq.replyText, eq.createdAt);
  }
  if (!chat) {
    chat = safeGet<Record<string, unknown>>(db, `
      SELECT * FROM chat_log
      WHERE chat_id = ? AND ABS(at - ?) <= 60000
      ORDER BY ABS(at - ?) ASC, id DESC LIMIT 1
    `, eq.chatId, eq.createdAt, eq.createdAt);
  }
  if (!chat) {
    // Trace can still show the queue row's pending status without a chat row.
    const synthetic: ChatLogLinkRow = {
      id: 0, chatId: eq.chatId, at: eq.createdAt, ms: null,
      stateBefore: eq.state, stateAfter: eq.state, source: eq.replySource,
      bankKey: eq.bankKey, userText: eq.userMsg, replyText: eq.replyText,
    };
    const linked = loadLinkedExchangeRecords(db, synthetic);
    linked.enrichmentQueue = eq;
    return buildExchangeTrace(db, linked);
  }
  const row: ChatLogLinkRow = {
    id: Number(chat.id),
    chatId: String(chat.chat_id ?? ''),
    at: Number(chat.at ?? 0),
    ms: chat.ms == null ? null : Number(chat.ms),
    stateBefore: String(chat.state_before ?? ''),
    stateAfter: String(chat.state_after ?? ''),
    source: chat.source == null ? null : String(chat.source),
    bankKey: chat.bank_key == null ? null : String(chat.bank_key),
    userText: String(chat.user_text ?? ''),
    replyText: String(chat.reply_text ?? ''),
  };
  return buildExchangeTrace(db, { ...loadLinkedExchangeRecords(db, row), enrichmentQueue: eq });
}

export interface RoutingTrace {
  layer: RoutingLayer;
  selectedLabel: string | null;
  proposedLabel: string | null;
  finalLabel: string | null;
  provider: string;
  model: string;
  status: RoutingStatus;
  degraded: boolean;
  confidence: string;
  alternatives: string;
  reason: string;
  overrideReason: string | null;
  durationMs: number | null;
  finalServingSource: string | null;
  historicalRouter: string | null;
  verificationStatus: string | null;
  verifiedLabel: string | null;
  sourceIds: {
    classifyTurnId: number | null;
    routingInteractionId: number | null;
    routerDecisionId: number | null;
  };
}

export interface AnswerGenerationTrace {
  source: string;
  provider: string;
  model: string;
  result: string;
  durationMs: number | null;
  sourceIds: {
    chatLogId: number | null;
    enrichmentQueueId: number | null;
  };
}

export type EnrichmentStatusView =
  | 'not enriched' | 'pending' | 'stored' | 'active'
  | 'candidate' | 'rejected' | 'quarantined' | 'rolled_back';

export interface ClassVisibilityTrace {
  class: string | null;
  subclass: string | null;
  canonicalAnswerKey: string | null;
  canonicalAnswer: string | null;
  approvedVariants: number;
  stagedVariants: number;
  classifierExamples: number;
  validatedPositiveExamples: number;
  confusionNegatives: number;
  contextNegatives: number;
  candidateParaphrases: number;
  llmFreeEligible: boolean;
  active: boolean;
  nextTrainingBatch: {
    state: 'none' | 'pending' | 'exported';
    count: number;
    exportedAt: number | null;
  };
  replayTests: number;
}

export interface EnrichmentTrace {
  status: EnrichmentStatusView;
  reason: string | null;
  stored: boolean;
  active: boolean;
  learningId: number | null;
  enrichmentQueueId: number | null;
  classInfo: ClassVisibilityTrace | null;
}

export interface ExchangeTrace {
  chatLogId: number;
  chatId: string;
  routing: RoutingTrace;
  answer: AnswerGenerationTrace;
  enrichment: EnrichmentTrace;
  sourceIds: {
    chatLogId: number;
    enrichmentQueueId: number | null;
    routingInteractionId: number | null;
    routerDecisionId: number | null;
    classifyTurnId: number | null;
  };
  stateBefore: string;
  stateAfter: string;
}

function labelFromDecision(decision: string | null): string | null {
  if (!decision) return null;
  const s = decision.trim();
  return s || null;
}

/** Compare route labels across namespaces for equality only; display keeps the
 *  exact stored label (for example `route_to_event:STAY` or
 *  `route_to_class:fee-resistance`). */
function sameRouteLabel(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const norm = (s: string): string => s.trim().replace(/^route_to_(?:event|case|class):/, '').toUpperCase();
  return norm(a) === norm(b);
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

const REMOTE_TIMEOUT_MS = 8000;

export function buildExchangeTrace(db: Db, rec: LinkedExchangeRecords): ExchangeTrace {
  const { chat, enrichmentQueue, routingInteraction, routerDecision, classifyTurn, learning } = rec;
  const degraded = classifyTurn?.degraded === 1;
  const tier = classifyTurn?.tier ?? null;
  const finalSource = routingInteraction?.finalServingSource ?? null;
  const decisionRaw = routerDecision?.decision ?? null;
  const decisionLabel = labelFromDecision(decisionRaw);
  const classifyEvent = classifyTurn?.event ?? null;
  const finalLabel = classifyEvent ?? decisionLabel;
  const remoteDecision = routerDecision?.router === 'remote';
  const latency = classifyTurn?.latencyMs ?? null;

  let layer: RoutingLayer = 'none';
  let status: RoutingStatus = 'not_recorded';
  let proposedLabel: string | null = null;
  let selectedLabel: string | null = finalLabel;
  let reason = '';
  let overrideReason: string | null = null;

  if (!classifyTurn && !routerDecision) {
    layer = 'none';
    status = 'not_recorded';
    selectedLabel = null;
    reason = 'no classifier turn or router decision is linked to this exchange';
  } else if (degraded) {
    layer = 'fallback';
    const timeout = typeof latency === 'number' && latency >= REMOTE_TIMEOUT_MS;
    status = timeout ? 'timeout' : 'error';
    selectedLabel = classifyEvent ?? finalLabel;
    reason = `remote ${timeout ? 'timeout' : 'error'} (degraded=1${latency != null ? `, ${latency} ms` : ''}); `
      + `${selectedLabel ?? 'fallback'} fallback; no remote label`;
  } else if (tier === 'det') {
    layer = 'deterministic';
    status = 'success';
    selectedLabel = classifyEvent ?? decisionLabel;
    reason = `deterministic classifier selected ${selectedLabel ?? 'unknown'}`;
  } else if (tier === 'route') {
    layer = 'deterministic';
    status = 'success';
    selectedLabel = classifyEvent ?? decisionLabel;
    reason = `exact route table selected ${selectedLabel ?? 'unknown'}`;
  } else if (tier === 'local') {
    layer = 'local';
    status = 'success';
    selectedLabel = classifyEvent ?? decisionLabel;
    reason = `local classifier selected ${selectedLabel ?? 'unknown'}${finalSource ? ` (final serving source ${finalSource})` : ''}`;
  } else if (tier === 'remote') {
    if (!routerDecision || !decisionRaw || !decisionLabel) {
      layer = 'fallback';
      status = 'invalid';
      selectedLabel = classifyEvent ?? finalLabel;
      reason = `remote classifier returned an invalid/unusable result; fallback ${selectedLabel ?? 'none'}`;
    } else {
      proposedLabel = decisionRaw.trim();
      status = 'success';
      selectedLabel = finalLabel ?? proposedLabel;
      if (finalSource === 'local_router') layer = 'local';
      else if (finalSource === 'action_handler' || finalSource === 'exact_alias') layer = 'deterministic';
      else layer = 'remote';
      if (!sameRouteLabel(proposedLabel, selectedLabel)) {
        overrideReason = routerDecision.rejectionReason || routerDecision.curationNote || null;
        reason = `remote classifier proposed ${proposedLabel}; final selected label ${selectedLabel} differs`
          + `${finalSource ? ` (final serving source ${finalSource})` : ''}`
          + `; override reason: ${overrideReason ?? 'not recorded'}`;
      } else {
        reason = `remote classifier proposed ${proposedLabel}; final selected label ${selectedLabel} matches`
          + `${finalSource ? ` (final serving source ${finalSource})` : ''}`;
      }
    }
  } else {
    layer = 'unknown';
    status = 'not_recorded';
    reason = 'recorded tier is not recognized; no usable routing decision';
  }

  const provider = classifyTurn?.provider
    ?? (tier === 'det' || tier === 'route' ? 'not applicable' : 'not recorded');
  const model = routerDecision?.modelVersion
    ?? (classifyTurn ? 'not recorded' : 'not recorded');
  const confidence = routerDecision?.confidence != null ? String(routerDecision.confidence) : 'not recorded';
  let alternatives = 'not recorded';
  if (routerDecision?.alternatives) {
    const alt = parseJson<unknown>(routerDecision.alternatives, null);
    if (Array.isArray(alt) && alt.length > 0) {
      alternatives = alt.map(a => {
        if (typeof a === 'string') return a;
        if (a && typeof a === 'object') {
          const o = a as { label?: unknown; score?: unknown };
          return `${String(o.label ?? '?')}${o.score != null ? ` (${Number(o.score).toFixed(2)})` : ''}`;
        }
        return String(a);
      }).join(', ');
    }
  }

  const routing: RoutingTrace = {
    layer,
    selectedLabel,
    proposedLabel,
    finalLabel: selectedLabel,
    provider,
    model,
    status,
    degraded,
    confidence,
    alternatives,
    reason,
    overrideReason,
    durationMs: latency,
    finalServingSource: finalSource,
    historicalRouter: routerDecision?.router ?? null,
    verificationStatus: routerDecision?.verificationStatus ?? null,
    verifiedLabel: routerDecision?.verifiedLabel ?? null,
    sourceIds: {
      classifyTurnId: classifyTurn?.id ?? null,
      routingInteractionId: routingInteraction?.id ?? null,
      routerDecisionId: routerDecision?.id ?? null,
    },
  };

  const answerSource = chat.source || enrichmentQueue?.replySource || 'unknown';
  const answer: AnswerGenerationTrace = {
    source: answerSource,
    provider: answerSource,
    model: 'not recorded',
    result: chat.replyText ? 'answer recorded' : 'no answer recorded',
    durationMs: chat.ms,
    sourceIds: {
      chatLogId: chat.id || null,
      enrichmentQueueId: enrichmentQueue?.id ?? null,
    },
  };

  const classRow = learning?.class
    ? safeGet<Record<string, unknown>>(db, 'SELECT * FROM conversation_classes WHERE class = ? AND subclass = ?', learning.class, learning.subclass ?? '')
    : undefined;
  const classInfo = buildClassVisibility(db, learning, classRow);

  let statusView: EnrichmentStatusView;
  let reasonView: string | null = null;
  let stored = false;
  let active = false;
  let learningId: number | null = null;
  if (learning) {
    learningId = learning.id;
    statusView = learning.status as EnrichmentStatusView;
    reasonView = learning.reason;
    const counts = parseJson<Record<string, unknown>>(learning.counts, {});
    stored = counts.stored === true || !!learning.answerKey;
    active = learning.status === 'active' && !!classInfo?.active;
  } else if (enrichmentQueue) {
    if (enrichmentQueue.enriched === 0) {
      statusView = 'pending';
      reasonView = `queued in enrichment_queue #${enrichmentQueue.id} (reply_source ${enrichmentQueue.replySource}) — not yet processed by LEARN_EXCHANGE`;
    } else {
      statusView = 'stored';
      reasonView = `legacy enrichment_queue #${enrichmentQueue.id} is digested (enriched=1) without class-level routing knowledge — not active for LLM-free serving`;
    }
  } else {
    statusView = 'not enriched';
    reasonView = 'no enrichment_queue or exchange_learnings record is linked to this turn';
  }

  return {
    chatLogId: chat.id,
    chatId: chat.chatId,
    routing,
    answer,
    enrichment: {
      status: statusView,
      reason: reasonView,
      stored,
      active,
      learningId,
      enrichmentQueueId: enrichmentQueue?.id ?? null,
      classInfo,
    },
    sourceIds: {
      chatLogId: chat.id,
      enrichmentQueueId: enrichmentQueue?.id ?? null,
      routingInteractionId: routingInteraction?.id ?? null,
      routerDecisionId: routerDecision?.id ?? null,
      classifyTurnId: classifyTurn?.id ?? null,
    },
    stateBefore: chat.stateBefore,
    stateAfter: chat.stateAfter,
  };
}

function buildClassVisibility(
  db: Db,
  learning: ExchangeLearningRow | null,
  classRow: Record<string, unknown> | undefined,
): ClassVisibilityTrace | null {
  if (!learning?.class) return null;
  const cls = learning.class;
  const sub = learning.subclass ?? '';
  const def = CONVERSATION_CLASSES[classKey(cls, sub)];
  const answerKey = learning.answerKey ?? (classRow?.canonical_answer_key == null ? null : String(classRow.canonical_answer_key));
  const variants = answerKey
    ? safeAll<{ lifecycle: string; text: string }>(db, 'SELECT lifecycle, text FROM bank_variants WHERE key = ?', answerKey)
    : [];
  const approvedVariants = variants.filter(v => v.lifecycle === 'active');
  const stagedVariants = variants.filter(v => v.lifecycle === 'staged');
  const examples = safeAll<{ kind: string; validated: number; expected_class: string; batch_exported_at: number | null }>(
    db,
    'SELECT kind, validated, expected_class, batch_exported_at FROM class_examples WHERE class = ? AND subclass = ?',
    cls, sub,
  );
  const validated = examples.filter(e => e.validated === 1);
  const validatedPositive = validated.filter(e => e.expected_class === cls && (e.kind === 'original' || e.kind === 'paraphrase'));
  const confusionNegatives = validated.filter(e => e.kind === 'confusion');
  const contextNegatives = validated.filter(e => e.kind === 'context_negative');
  const candidateParaphrases = examples.filter(e => e.kind === 'paraphrase' && e.validated === 0);
  const pendingBatch = validated.filter(e => e.batch_exported_at == null);
  const maxExported = validated.reduce((m, e) => Math.max(m, e.batch_exported_at ?? 0), 0);
  const replayTests = safeAll<{ id: number }>(db, 'SELECT id FROM class_replay_tests WHERE class = ? AND subclass = ?', cls, sub).length;
  const canonicalAnswer = classRow?.canonical_answer == null
    ? (approvedVariants[0]?.text ?? null)
    : String(classRow.canonical_answer);
  const llmFreeEligible = classRow?.llm_free_eligible === 1 && (def?.llmFreeEligible ?? false);
  const active = classRow?.status === 'active' && llmFreeEligible && approvedVariants.length > 0;
  return {
    class: cls,
    subclass: sub,
    canonicalAnswerKey: answerKey,
    canonicalAnswer,
    approvedVariants: approvedVariants.length,
    stagedVariants: stagedVariants.length,
    classifierExamples: validated.length,
    validatedPositiveExamples: validatedPositive.length,
    confusionNegatives: confusionNegatives.length,
    contextNegatives: contextNegatives.length,
    candidateParaphrases: candidateParaphrases.length,
    llmFreeEligible,
    active,
    nextTrainingBatch: {
      state: validated.length === 0 ? 'none' : pendingBatch.length > 0 ? 'pending' : 'exported',
      count: pendingBatch.length > 0 ? pendingBatch.length : validated.length,
      exportedAt: maxExported > 0 ? maxExported : null,
    },
    replayTests,
  };
}

function msText(ms: number | null): string {
  return ms == null || !Number.isFinite(ms) ? 'not recorded' : `${ms} ms`;
}

function yesNo(v: boolean): string {
  return v ? 'yes' : 'no';
}

/** Compact lines for the conversation/detail pane. Explicit labels, no colour
 *  or glyph dependency. */
export function formatTraceCompact(trace: ExchangeTrace): string {
  const r = trace.routing;
  const a = trace.answer;
  const e = trace.enrichment;
  const proposed = r.proposedLabel
    ? r.proposedLabel
    : (r.degraded || r.status === 'timeout' || r.status === 'error' || r.status === 'invalid' || r.status === 'fallback')
      ? 'none'
      : 'not applicable';
  const c = e.classInfo;
  const bare = !c
    && r.layer === 'none' && r.status === 'not_recorded'
    && r.provider === 'not recorded' && r.model === 'not recorded';
  if (bare) {
    const shortReason = e.reason && e.reason.length > 70
      ? `${e.reason.slice(0, 67)}…`
      : (e.reason ?? 'not recorded');
    return [
      `ROUTING: none · result ${r.status}`,
      `ANSWER GENERATION: ${a.source} · model ${a.model}`,
      `ENRICHMENT: ${e.status} — ${shortReason}`,
    ].join('\n');
  }
  const lines = [
    'ROUTING',
    `layer: ${r.layer} · result: ${r.status}`,
    `degraded: ${yesNo(r.degraded)} · duration: ${msText(r.durationMs)}`,
    `selected: ${r.selectedLabel ?? 'none'} · remote proposed: ${proposed}`,
    `final label: ${r.finalLabel ?? 'none'} · serving: ${r.finalServingSource ?? 'not recorded'}`,
    `provider: ${r.provider} · model: ${r.model}`,
    'ANSWER GENERATION',
    `source/provider: ${a.source} · model: ${a.model}`,
    `result: ${a.result} · duration: ${msText(a.durationMs)}`,
    'ENRICHMENT',
    `status: ${e.status}${c ? ` · class: ${c.class}/${c.subclass}` : ''}`,
    ...(c ? [
      `answer ref: ${c.canonicalAnswerKey ?? 'not recorded'}`,
      `LLM-free eligible: ${yesNo(c.llmFreeEligible)} · active: ${yesNo(c.active)}`,
      `variants: ${c.approvedVariants} approved · examples: ${c.classifierExamples}`,
      `next training batch: ${c.nextTrainingBatch.state}${c.nextTrainingBatch.state !== 'none' ? ` (${c.nextTrainingBatch.count})` : ''}`,
    ] : []),
    `reason: ${e.reason ?? 'not recorded'}`,
  ];
  return lines.join('\n');
}

/** Detailed lines when the operator requests the full turn trace. */
export function formatTraceDetail(trace: ExchangeTrace): string {
  const r = trace.routing;
  const a = trace.answer;
  const e = trace.enrichment;
  const c = e.classInfo;
  const confAlt = r.confidence === 'not recorded' && r.alternatives === 'not recorded'
    ? ['confidence/alternatives: not recorded']
    : [`confidence: ${r.confidence}`, `alternatives: ${r.alternatives}`];
  const lines = [
    'ROUTING',
    `layer: ${r.layer} · status: ${r.status}`,
    `degraded: ${yesNo(r.degraded)} · duration: ${msText(r.durationMs)}`,
    `selected: ${r.selectedLabel ?? 'none'} · remote proposed: ${r.proposedLabel ?? 'none'}`,
    `final label: ${r.finalLabel ?? 'none'} · source: ${r.finalServingSource ?? 'not recorded'}`,
    `provider: ${r.provider}`,
    `model: ${r.model}`,
    ...confAlt,
    `router field: ${r.historicalRouter ?? 'not recorded'} · verify: ${r.verificationStatus ?? 'not recorded'}`,
    ...(r.verifiedLabel ? [`verified label (curation): ${r.verifiedLabel}`] : []),
    ...(r.overrideReason ? [`override reason: ${r.overrideReason}`] : []),
    `source records: classify_turns=${r.sourceIds.classifyTurnId ?? 'not recorded'}`,
    `routing_interactions=${r.sourceIds.routingInteractionId ?? 'not recorded'} · router_decisions=${r.sourceIds.routerDecisionId ?? 'not recorded'}`,
    `reason: ${r.reason}`,
    'ANSWER GENERATION',
    `source/provider: ${a.source} · model: ${a.model}`,
    `result: ${a.result} · duration: ${msText(a.durationMs)}`,
    `source records: chat_log=${a.sourceIds.chatLogId ?? 'not recorded'} · queue=${a.sourceIds.enrichmentQueueId ?? 'not recorded'}`,
    'ENRICHMENT',
    `status: ${e.status} · stored: ${yesNo(e.stored)} · active for LLM-free serving: ${yesNo(e.active)}`,
    `reason: ${e.reason ?? 'not recorded'}`,
    `source records: exchange_learnings=${e.learningId ?? 'not recorded'}`,
    `chat_log=${trace.sourceIds.chatLogId} · routing_interactions=${trace.sourceIds.routingInteractionId ?? 'not recorded'}`,
    `router_decisions=${trace.sourceIds.routerDecisionId ?? 'not recorded'} · classify_turns=${trace.sourceIds.classifyTurnId ?? 'not recorded'}`,
    `enrichment_queue=${trace.sourceIds.enrichmentQueueId ?? 'not recorded'}`,
  ];
  if (c) {
    lines.push(
      'CLASS',
      `class/subclass: ${c.class}/${c.subclass}`,
      `canonical answer ref: ${c.canonicalAnswerKey ?? 'not recorded'}`,
      `canonical answer: ${c.canonicalAnswer ?? 'not recorded'}`,
      `approved answer variants: ${c.approvedVariants}${c.stagedVariants ? ` · staged: ${c.stagedVariants}` : ''}`,
      `classifier examples: ${c.classifierExamples} validated (${c.validatedPositiveExamples} positive, ${c.confusionNegatives} confusion negatives, ${c.contextNegatives} context negatives)${c.candidateParaphrases ? ` · ${c.candidateParaphrases} paraphrase candidates` : ''}`,
      `LLM-free eligible: ${yesNo(c.llmFreeEligible)} · active: ${yesNo(c.active)} · replay tests: ${c.replayTests}`,
      `next training batch: ${c.nextTrainingBatch.state}${c.nextTrainingBatch.state !== 'none' ? ` (${c.nextTrainingBatch.count} examples${c.nextTrainingBatch.exportedAt ? `, exported ${new Date(c.nextTrainingBatch.exportedAt).toISOString().slice(0, 19)}` : ', not yet exported'})` : ''}`,
      `state: ${trace.stateBefore} → ${trace.stateAfter}`,
    );
  } else {
    lines.push(`state: ${trace.stateBefore} → ${trace.stateAfter}`);
  }
  return lines.join('\n');
}
