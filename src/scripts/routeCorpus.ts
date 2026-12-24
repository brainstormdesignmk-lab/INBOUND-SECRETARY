// THE OUTCOME LINKER + CORPUS BUILDER (Phase 1).
//
// Phase 0 records every verdict with its context signature; this module turns
// those rows into LABELLED ones by asking what happened next (routeOutcome.ts
// owns the rules). The corpus is the only thing a route table, an abstain
// threshold or a local model may be trained on.
//
// Two hard rules, both from the build runbook:
//   1. the model's own verdict is never a label — the outcome is;
//   2. unlinked rows are a work queue, never deleted.

import { Db } from '../store/db';
import { ClassifyTurnStore, ClassifyTurnRow, ClassifyTier } from '../store/classifyTurns';
import { classifyOutcome, isTeachable, OUTCOME_WINDOW_MS } from '../llm/routeOutcome';
import { COMMITMENT_EVENTS } from '../store/routes';
import { routeNorm } from '../llm/normalize';
import { buildRouteSig } from '../llm/routeSig';
import { freshSession } from '../fsm/session';

export interface LinkStats {
  scanned: number;
  linked: number;
  byOutcome: Record<string, number>;
  byTier: Record<string, number>;
}

/** A corpus row: the route identity plus the label the outcome justified. */
export interface CorpusRow {
  norm: string;
  state: string;
  /** The context signature, AS JSON — the field the trainer's feature builder
   *  parses (`parseRouteSig(row.sig)`). It was missing from this shape once, and
   *  the emitted JSONL therefore carried no sig at all: the trainer skipped
   *  EVERY row and reported «corpus too small (0 rows)» on a corpus that was
   *  not empty. A corpus without its signature is not a training corpus. */
  sig: string;
  sigKey: string;
  /** The recorded verdict event (kept for auditing). */
  event: string;
  /** THE TRAINING LABEL. Equal to `event` for a clean turn; `UNKNOWN` for the
   *  turns that failed to land (repeat/followup) when negatives are included.
   *  Keeping both fields means the corpus never loses what the tier actually
   *  decided, while the trainer gets a label it can learn a reject class from. */
  label: string;
  tier: ClassifyTier;
  outcome: string;
  createdAt: number;
  /** Set when the row came from the V1 validated class_examples export. */
  source?: 'enriched_exchange';
}

interface CorrectionRow { msg: string; created_at: number }

/** Join every unlinked verdict to (a) a same-question bank correction filed in
 *  the window and (b) the chat's next verdict. Idempotent: a linked row is
 *  never relinked unless `relink` is set. */
export function linkOutcomes(
  db: Db,
  store: ClassifyTurnStore,
  opts: { windowMs?: number; limit?: number; relink?: boolean } = {},
): LinkStats {
  const windowMs = opts.windowMs ?? OUTCOME_WINDOW_MS;
  const limit = opts.limit ?? 2_000;
  const stats: LinkStats = { scanned: 0, linked: 0, byOutcome: {}, byTier: {} };

  const rows = store.unlinked(0, limit);
  // Corrections are small and question-shaped; cache them once. A correction
  // carries no chat id (it is filed from the bank), so identity is the
  // normalized question + the time window — the same rule the capture dedupe
  // uses.
  const corrections = db.db.prepare(
    'SELECT msg, created_at FROM bank_corrections ORDER BY created_at DESC LIMIT 5000',
  ).all() as CorrectionRow[];

  for (const row of rows) {
    stats.scanned++;
    const next = store.nextAfter(row.chatId, row.createdAt);
    const corrected = corrections.some(c =>
      c.created_at >= row.createdAt && c.created_at <= row.createdAt + windowMs
      && routeNorm(c.msg) === row.norm,
    );
    const outcome = classifyOutcome(
      { event: row.event, state: row.state, createdAt: row.createdAt },
      next ? { event: next.event, state: next.state, createdAt: next.createdAt } : undefined,
      corrected,
      windowMs,
    );
    store.markOutcome(row.id, outcome);
    // STEP 2 — the outcome belongs to the routing interaction too, so `/curate`
    // can show the signal. It is ONLY a signal: router_decisions keeps its
    // verification_status unchanged (outcomes create candidates, never verified
    // labels). The routing row is joined through turn_id = classify_turns.id.
    try {
      db.db.prepare(
        'UPDATE routing_interactions SET outcome = ?, outcome_at = ? WHERE turn_id = ?',
      ).run(outcome, Date.now(), row.id);
    } catch { /* older DB without routing tables — classify ledger still links */ }
    stats.linked++;
    stats.byOutcome[outcome] = (stats.byOutcome[outcome] ?? 0) + 1;
    stats.byTier[row.tier] = (stats.byTier[row.tier] ?? 0) + 1;
  }
  return stats;
}

/** The teachable corpus: clean outcomes only, with the identity the route
 *  table keys on. Deterministic and remote rows are both included — the table
 *  must abstain on the former and replace the latter. */
export interface CorpusRules {
  /** Keep the turns that did not land, labelled UNKNOWN (the abstain class). */
  includeNegatives?: boolean;
  /** Keep rows the DETERMINISTIC tier decided. OFF by default — see
   *  `corpusRefusal`. */
  includeDet?: boolean;
  /** Keep rows whose verdict is a commitment event. OFF by default and there is
   *  no production caller that needs it: it exists so a diagnostic can count
   *  them. */
  includeCommitment?: boolean;
}

/** Why a linked row may NOT teach a route. One predicate, because a second copy
 *  of these rules is how the TUI came to label a row «trainable» that the corpus
 *  builder had already dropped (and vice versa). */
export type CorpusRefusal =
  | 'unlinked'
  | 'degraded'
  | 'vetoed'
  | 'commitment'
  | 'det'
  | 'not-teachable';

/** THE ONE ELIGIBILITY PREDICATE. `undefined` = this row is in the corpus.
 *
 *  • `degraded` — a timed-out remote call returns STAY, and `routeOutcome` /
 *    `classifyTurns` both say that STAY must never be read as a genuine stay.
 *  • `vetoed` — the operator's word: a wrong answer teaches NOTHING, not even
 *    the abstain class.
 *  • `commitment` — FEE_AGREED / CONTACT_PROVIDED / TIME_ACCEPTED /
 *    VISIT_TIME_PROVIDED advance the money ladder and the visit protocol; a
 *    wrong one is a false consent. `RouteStore` refuses them at the door and the
 *    build runbook says the model must never learn one — the corpus was the
 *    seam that let them through, and the 2026-11-30 rejected artifact had
 *    built a VISIT_TIME_PROVIDED class from eleven such rows.
 *  • `det` — the deterministic tier runs BEFORE the route and local tiers
 *    (`classify.ts` returns at the det seam), so a route row or a model class
 *    learned from a det verdict describes a turn neither tier is ever asked
 *    about. It inflates coverage with traffic the model cannot serve: 57 of the
 *    72 ledger rows were det, which is why 43 rows looked like a corpus.
 *  • `not-teachable` — repeat/followup/moved with negatives off. */
export function corpusRefusal(
  row: Pick<ClassifyTurnRow, 'outcome' | 'degraded' | 'event' | 'tier'>,
  rules: CorpusRules = {},
): CorpusRefusal | undefined {
  if (row.outcome === null || row.outcome === undefined) return 'unlinked';
  if (row.degraded) return 'degraded';
  if (row.outcome === 'vetoed') return 'vetoed';
  if (!rules.includeCommitment && COMMITMENT_EVENTS.has(row.event)) return 'commitment';
  if (!rules.includeDet && row.tier === 'det') return 'det';
  if (!rules.includeNegatives && !isTeachable(row.outcome as never)) return 'not-teachable';
  return undefined;
}

/** The label a kept row trains with: its event when the turn landed, UNKNOWN
 *  when it is a negative the caller asked to keep. */
export function corpusLabel(
  row: Pick<ClassifyTurnRow, 'outcome' | 'event'>,
): string {
  return isTeachable(row.outcome as never) ? row.event : 'UNKNOWN';
}

export interface CorpusSelection {
  rows: CorpusRow[];
  /** Rows that were linked but may not teach, by reason. Never silently lost. */
  dropped: Record<CorpusRefusal, number>;
}

export function selectCorpus(
  store: ClassifyTurnStore,
  opts: { sinceMs?: number; limit?: number } & CorpusRules = {},
): CorpusSelection {
  const since = opts.sinceMs ?? 0;
  const limit = opts.limit ?? 50_000;
  const dropped: Record<CorpusRefusal, number> = {
    unlinked: 0, degraded: 0, vetoed: 0, commitment: 0, det: 0, 'not-teachable': 0,
  };
  const rows: CorpusRow[] = [];
  for (const r of store.linkedSince(since, limit)) {
    const refusal = corpusRefusal(r, opts);
    if (refusal) { dropped[refusal]++; continue; }
    rows.push({
      norm: r.norm, state: r.state, sig: r.sig, sigKey: r.sigKey, event: r.event,
      // A NEGATIVE is a turn that did not land: the router should have
      // abstained, so the label is UNKNOWN, never the event it guessed.
      label: corpusLabel(r),
      tier: r.tier, outcome: r.outcome as string, createdAt: r.createdAt,
    });
  }
  return { rows, dropped };
}

export function buildCorpus(
  store: ClassifyTurnStore,
  opts: { sinceMs?: number; limit?: number } & CorpusRules = {},
): CorpusRow[] {
  return selectCorpus(store, opts).rows;
}

/** V1 class-level corpus export. It uses the EXISTING CorpusRow shape and the
 *  single `route_to_class:<class>` label namespace of the class-table training
 *  set (no second incompatible namespace). Only validated examples of active
 *  classes are exported; candidate paraphrases, rejected candidates and
 *  degraded classifier fallbacks are never labels here. */
export function selectClassCorpus(db: Db): CorpusRow[] {
  let rows: Array<Record<string, unknown>> = [];
  try {
    rows = db.db.prepare(`
      SELECT ce.* FROM class_examples ce
      WHERE ce.validated = 1
        AND EXISTS (
          SELECT 1 FROM conversation_classes cc
          WHERE cc.class = ce.class AND cc.subclass = ce.subclass AND cc.status = 'active'
        )
      ORDER BY ce.id ASC
    `).all() as Array<Record<string, unknown>>;
  } catch { return []; }
  return rows.map(r => ({
    norm: routeNorm(String(r.text ?? '')),
    state: String(r.state ?? ''),
    sig: String(r.sig ?? ''),
    sigKey: String(r.sig_key ?? ''),
    event: String(r.expected_label ?? ''),
    label: String(r.expected_label ?? ''),
    tier: 'local' as ClassifyTier,
    outcome: 'clean',
    createdAt: Number(r.created_at ?? 0),
    source: 'enriched_exchange' as const,
  })).filter(r => !!r.norm && !!r.label && !!r.sig);
}

/** All class replay/confusion test rows for candidate-model evaluation. */
export function selectClassReplayTests(db: Db): Array<{
  name: string; input: string; norm: string; state: string; sig: string;
  expectedLabel: string; sourceClass: string; kind: string;
}> {
  let rows: Array<Record<string, unknown>> = [];
  try {
    rows = db.db.prepare('SELECT * FROM class_replay_tests ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  } catch { return []; }
  return rows.map(r => {
    const ctx = (() => {
      try {
        const v = JSON.parse(String(r.context ?? '{}')) as { sig?: unknown };
        return v && typeof v === 'object' ? v : {};
      } catch { return {} as { sig?: unknown }; }
    })();
    const input = String(r.input_text ?? '');
    let sig = ctx.sig && typeof ctx.sig === 'object' ? JSON.stringify(ctx.sig) : '';
    // Legacy context-negative rows created before the context snapshot carried
    // a RouteSig still have state + slots + history; rebuild the same neutral
    // signature so the replay/confusion gate covers them instead of silently
    // dropping them from the suite.
    const legacyCtx = ctx as { state?: unknown; slots?: unknown; history?: unknown };
    if (!sig && typeof legacyCtx.state === 'string' && legacyCtx.slots && typeof legacyCtx.slots === 'object') {
      try {
        const s = freshSession('replay', 'legacy');
        s.state = legacyCtx.state as typeof s.state;
        s.slots = legacyCtx.slots as typeof s.slots;
        s.history = Array.isArray(legacyCtx.history)
          ? legacyCtx.history.map((h: any) => ({ role: h?.role === 'assistant' ? 'assistant' as const : 'user' as const, text: String(h?.text ?? '') })) as typeof s.history
          : [];
        sig = JSON.stringify(buildRouteSig(s, input));
      } catch { /* keep empty; row filtered below */ }
    }
    return {
      name: String(r.name ?? ''),
      input,
      norm: routeNorm(input),
      state: String(r.state ?? ''),
      sig,
      expectedLabel: String(r.expected_label ?? ''),
      sourceClass: String(r.class ?? ''),
      kind: String(r.kind ?? ''),
    };
  }).filter(r => !!r.norm && !!r.expectedLabel && !!r.sig);
}

export interface CorpusStats {
  total: number;
  byState: Record<string, number>;
  byEvent: Record<string, number>;
  byTier: Record<string, number>;
  byWeek: Record<string, number>;
  /** Coverage the route table could reach: distinct identities in the corpus. */
  distinctIdentities: number;
  /** Identities seen more than once — the only ones an exact-match table can
   *  ever serve from history. */
  repeatedIdentities: number;
}

export function corpusStats(rows: CorpusRow[]): CorpusStats {
  const byState: Record<string, number> = {};
  const byEvent: Record<string, number> = {};
  const byTier: Record<string, number> = {};
  const byWeek: Record<string, number> = {};
  const identities = new Map<string, number>();
  for (const r of rows) {
    byState[r.state] = (byState[r.state] ?? 0) + 1;
    byEvent[r.event] = (byEvent[r.event] ?? 0) + 1;
    byTier[r.tier] = (byTier[r.tier] ?? 0) + 1;
    const week = new Date(r.createdAt).toISOString().slice(0, 10);
    byWeek[week] = (byWeek[week] ?? 0) + 1;
    const id = `${r.norm}|${r.sigKey}`;
    identities.set(id, (identities.get(id) ?? 0) + 1);
  }
  let repeated = 0;
  for (const n of identities.values()) if (n > 1) repeated++;
  return {
    total: rows.length, byState, byEvent, byTier, byWeek,
    distinctIdentities: identities.size, repeatedIdentities: repeated,
  };
}

/** Rows whose outcome is linked — the corpus builder's input. */
export function linkedRows(store: ClassifyTurnStore, sinceMs = 0): ClassifyTurnRow[] {
  return store.linkedSince(sinceMs, 50_000);
}
