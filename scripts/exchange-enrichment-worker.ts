#!/usr/bin/env npx tsx
// exchange-enrichment-worker — the scheduled safety net for V1 class-level
// enrichment. Live turns already call LEARN_EXCHANGE automatically at close;
// this worker drains LLM-generated enrichment_queue rows that are still
// pending (for example after a crash or a failed live call). It is observable:
// `--status` prints the queue window, last run and last classifier batch.
//
//   npx tsx scripts/exchange-enrichment-worker.ts --db data/tui.db --status
//   npx tsx scripts/exchange-enrichment-worker.ts --db data/tui.db
//   npx tsx scripts/exchange-enrichment-worker.ts --db data/tui.db --id 1231
//   npx tsx scripts/exchange-enrichment-worker.ts --db data/tui.db --rollback 1
//
// Flags: --db <path> (or DB_PATH), --limit <n>, --window-hours <n> (default 48;
// --all disables the window), --dry-run, --id <enrichment_queue id>, --status.

import { Db } from '../src/store/db';
import { MetaStore } from '../src/store/meta';
import { EnrichmentStore } from '../src/store/enrichment';
import { ExchangeEnrichmentService } from '../src/learning/exchangeEnrichment';

const args = process.argv.slice(2);
const argOf = (name: string, fallback?: string): string | undefined => {
  const i = args.indexOf(name);
  return i !== -1 ? args[i + 1] : fallback;
};
const has = (name: string): boolean => args.includes(name);
const dbPath = argOf('--db', process.env.DB_PATH || 'data/tui.db')!;
const limit = Math.max(1, Math.min(500, Number(argOf('--limit', '50')) || 50));
const windowHours = Math.max(0.25, Number(argOf('--window-hours', '48')) || 48);
const statusOnly = has('--status');
const dryRun = has('--dry-run');
const allWindow = has('--all');
const singleId = argOf('--id');
const rollbackId = argOf('--rollback');

const db = new Db(dbPath);
const meta = new MetaStore(db);
const enrichment = new EnrichmentStore(db);
const svc = new ExchangeEnrichmentService({ db, enrichment });
const LLM_SQL = "(reply_source LIKE 'groq%' OR reply_source LIKE 'gemini%' OR reply_source LIKE 'llm%' OR reply_source = 'hybrid')";

function printStatus(): void {
  const now = Date.now();
  const lastRunAt = meta.get('exchange.worker.last_run_at');
  const lastRun = meta.getText('exchange.worker.last_run') ?? null;
  const lastClassifier = meta.getText('exchange.classifier.last_run') ?? null;
  const since = lastRunAt > 0 ? lastRunAt - 60_000 : now - windowHours * 3_600_000;
  const pendingWindow = db.db.prepare(`
    SELECT COUNT(*) AS n FROM enrichment_queue
    WHERE enriched = 0 AND review_status IN ('pending', 'queued') AND ${LLM_SQL} AND created_at >= ?
  `).get(since) as { n: number };
  const pendingAll = db.db.prepare(`
    SELECT COUNT(*) AS n FROM enrichment_queue
    WHERE enriched = 0 AND review_status IN ('pending', 'queued') AND ${LLM_SQL}
  `).get() as { n: number };
  const classes = db.db.prepare(`
    SELECT cc.class, cc.subclass, cc.status, cc.llm_free_eligible AS eligible,
           cc.canonical_answer_key AS answer_key, cc.updated_at,
           (SELECT COUNT(*) FROM class_examples ce WHERE ce.class = cc.class AND ce.subclass = cc.subclass AND ce.validated = 1) AS examples,
           (SELECT COUNT(*) FROM bank_variants bv WHERE bv.key = cc.canonical_answer_key AND bv.lifecycle = 'active') AS variants
    FROM conversation_classes cc ORDER BY cc.class, cc.subclass
  `).all() as Array<Record<string, unknown>>;
  const examples = db.db.prepare(`
    SELECT COUNT(*) AS total,
           SUM(CASE WHEN validated = 1 THEN 1 ELSE 0 END) AS validated,
           SUM(CASE WHEN validated = 1 AND batch_exported_at IS NULL THEN 1 ELSE 0 END) AS pending_export
    FROM class_examples
  `).get() as Record<string, number>;
  const replay = db.db.prepare('SELECT COUNT(*) AS n FROM class_replay_tests').get() as { n: number };
  const learnings = db.db.prepare(`
    SELECT status, COUNT(*) AS n FROM exchange_learnings GROUP BY status
  `).all() as Array<{ status: string; n: number }>;
  console.log(`[exchange:worker] db=${dbPath}`);
  console.log(`[exchange:worker] last_run_at=${lastRunAt ? new Date(lastRunAt).toISOString() : 'never'} window_hours=${windowHours} pending_llm_window=${pendingWindow.n} pending_llm_all=${pendingAll.n}`);
  console.log(`[exchange:worker] last_run=${lastRun ?? 'not recorded'}`);
  console.log(`[exchange:worker] classes=${classes.length} active=${classes.filter(c => c.status === 'active').length} examples_total=${examples?.total ?? 0} validated=${examples?.validated ?? 0} pending_export=${examples?.pending_export ?? 0} replay_tests=${replay.n} learnings=${JSON.stringify(learnings)}`);
  for (const c of classes) {
    console.log(`  class ${String(c.class)}/${String(c.subclass)} status=${String(c.status)} llm_free_eligible=${Number(c.eligible) === 1 ? 'yes' : 'no'} answer_key=${String(c.answer_key ?? 'none')} examples=${String(c.examples ?? 0)} variants=${String(c.variants ?? 0)}`);
  }
  console.log(`[exchange:worker] last_classifier_batch=${lastClassifier ?? 'not recorded'}`);
}

try {
  if (statusOnly) {
    printStatus();
    process.exit(0);
  }
  if (rollbackId != null) {
    const id = Number(rollbackId);
    const res = svc.rollbackLearning(id);
    console.log(`[exchange:worker] rollback learning=${id} ok=${res.ok}${res.class ? ` class=${res.class}/${res.subclass}` : ''}${res.reason ? ` reason=${res.reason}` : ''}`);
    process.exit(res.ok ? 0 : 2);
  }
  if (singleId != null) {
    const id = Number(singleId);
    const eq = enrichment.byId(id);
    if (!eq) { console.error(`[exchange:worker] enrichment_queue #${id} not found`); process.exit(2); }
    if (dryRun) {
      console.log(`[exchange:worker] dry-run id=${id} reply_source=${eq.replySource} enriched=${eq.enriched} review_status=${eq.reviewStatus ?? ''}`);
      process.exit(0);
    }
    const res = svc.learnQueuedEnrichment(id);
    console.log(`[exchange:worker] single id=${id} status=${res.status} idempotent=${res.idempotent} ok=${res.ok}${res.class ? ` class=${res.class}/${res.subclass}` : ''}${res.reason ? ` reason=${res.reason}` : ''}`);
    process.exit(res.ok ? 0 : 2);
  }

  const now = Date.now();
  const lastRunAt = meta.get('exchange.worker.last_run_at');
  const since = allWindow ? 0 : (lastRunAt > 0 ? lastRunAt - 60_000 : now - windowHours * 3_600_000);
  const pending = db.db.prepare(`
    SELECT id FROM enrichment_queue
    WHERE enriched = 0 AND review_status IN ('pending', 'queued') AND ${LLM_SQL} AND created_at >= ?
    ORDER BY id ASC LIMIT ?
  `).all(since, limit) as Array<{ id: number }>;
  console.log(`[exchange:worker] run since=${since ? new Date(since).toISOString() : 'all'} candidates=${pending.length} limit=${limit} dry_run=${dryRun}`);
  if (dryRun) {
    for (const row of pending) {
      const eq = enrichment.byId(row.id);
      console.log(`  [dry-run] queue=${row.id} chat=${eq?.chatId ?? ''} reply_source=${eq?.replySource ?? ''} user="${(eq?.userMsg ?? '').slice(0, 80)}"`);
    }
    process.exit(0);
  }
  let processed = 0;
  let active = 0;
  let candidate = 0;
  let rejected = 0;
  let skipped = 0;
  const summary: Array<{ id: number; status: string; class?: string; subclass?: string; idempotent?: boolean; reason?: string }> = [];
  for (const row of pending) {
    const res = svc.learnQueuedEnrichment(row.id);
    processed++;
    if (res.status === 'active') active++;
    else if (res.status === 'candidate' || res.status === 'quarantined') candidate++;
    else if (res.status === 'rejected') rejected++;
    else if (res.status === 'skipped') skipped++;
    const line = `queue=${row.id} status=${res.status}${res.idempotent ? ' (existing)' : ''}${res.class ? ` class=${res.class}/${res.subclass}` : ''}${res.reason ? ` reason=${res.reason}` : ''}`;
    console.log(`[exchange:worker] ${line}`);
    summary.push({ id: row.id, status: res.status, class: res.class, subclass: res.subclass, idempotent: res.idempotent, reason: res.reason });
  }
  const finishedAt = Date.now();
  meta.set('exchange.worker.last_run_at', finishedAt);
  meta.setText('exchange.worker.last_run', JSON.stringify({
    at: finishedAt, db: dbPath, since, candidates: pending.length,
    processed, active, candidate, rejected, skipped, summary,
  }));
  console.log(`[exchange:worker] done processed=${processed} active=${active} candidate=${candidate} rejected=${rejected} skipped=${skipped}`);
  process.exit(0);
} catch (e) {
  console.error('[exchange:worker] failed:', (e as Error).message);
  process.exit(1);
} finally {
  db.close();
}
