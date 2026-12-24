#!/usr/bin/env npx tsx
// exchange:classifier-batch — BATCH training/evaluation for validated class
// examples collected by LEARN_EXCHANGE. It is deliberately separate from the
// TUI button and from the enrichment worker: enrichment stores material
// immediately, classifier retraining happens here in batches.
//
//   npx tsx scripts/exchange-classifier-batch.ts --db data/tui.db --dry-run
//   npx tsx scripts/exchange-classifier-batch.ts --db data/tui.db
//   npx tsx scripts/exchange-classifier-batch.ts --db data/tui.db --promote
//
// Uses the EXISTING trainer (scripts/train-route-model.ts) and the existing
// CorpusRow format via selectClassCorpus(). Candidate output is a `.next` file
// by default; the servable model is NEVER replaced by training success alone.
// Promotion is an explicit flag, requires the trainer gate + the replay /
// confusion regression suite to pass without regressing against the current
// model, and keeps a timestamped backup for rollback.

import { spawnSync } from 'child_process';
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs';
import path from 'path';
import { Db } from '../src/store/db';
import { MetaStore } from '../src/store/meta';
import { parseRouteSig } from '../src/llm/routeSig';
import { predictLocal, validateModel, type LocalModel } from '../src/llm/localModel';
import { selectClassCorpus, selectClassReplayTests } from '../src/scripts/routeCorpus';

const args = process.argv.slice(2);
const argOf = (name: string, fallback?: string): string | undefined => {
  const i = args.indexOf(name);
  return i !== -1 ? args[i + 1] : fallback;
};
const dbPath = argOf('--db', process.env.DB_PATH || 'data/tui.db')!;
const modelPath = argOf('--model', process.env.LINA_LOCAL_MODEL || 'data/route-model.json')!;
const corpusOut = argOf('--corpus-out', 'data/exchange-class-corpus.jsonl')!;
const dryRun = args.includes('--dry-run');
const promoteRequested = args.includes('--promote');
const floor = Number(argOf('--floor', '30'));
const nextPath = `${modelPath}.next`;
const rejectedPath = `${modelPath}.next.rejected.json`;

function loadModel(file: string): LocalModel | null {
  if (!existsSync(file)) return null;
  try { return validateModel(JSON.parse(readFileSync(file, 'utf8'))); } catch { return null; }
}

function replayScore(model: LocalModel, tests: ReturnType<typeof selectClassReplayTests>, floorConf: number): {
  total: number; correct: number; accuracy: number; confusionTotal: number; confusionCorrect: number;
  confusionAccuracy: number; failures: Array<{ name: string; expected: string; predicted: string; confidence: number }>;
} {
  let correct = 0;
  let confusionTotal = 0;
  let confusionCorrect = 0;
  const failures: Array<{ name: string; expected: string; predicted: string; confidence: number }> = [];
  for (const t of tests) {
    const sig = parseRouteSig(t.sig);
    if (!sig) continue;
    const pred = predictLocal(model, t.norm, sig);
    const predicted = pred.confidence >= floorConf ? pred.event : '(abstained)';
    const ok = predicted === t.expectedLabel;
    if (ok) correct++;
    if (t.kind === 'confusion' || t.kind === 'context_negative') {
      confusionTotal++;
      if (ok) confusionCorrect++;
    }
    if (!ok && failures.length < 12) failures.push({ name: t.name, expected: t.expectedLabel, predicted, confidence: pred.confidence });
  }
  const total = tests.length;
  return {
    total, correct, accuracy: total ? correct / total : 0,
    confusionTotal, confusionCorrect, confusionAccuracy: confusionTotal ? confusionCorrect / confusionTotal : 0,
    failures,
  };
}

const db = new Db(dbPath);
const meta = new MetaStore(db);
let exitCode = 0;
try {
  const rows = selectClassCorpus(db);
  const replayTests = selectClassReplayTests(db);
  const pending = db.db.prepare(`
    SELECT COUNT(*) AS n FROM class_examples ce
    WHERE ce.validated = 1 AND ce.batch_exported_at IS NULL
      AND EXISTS (SELECT 1 FROM conversation_classes cc WHERE cc.class = ce.class AND cc.subclass = ce.subclass AND cc.status = 'active')
  `).get() as { n: number };
  console.log(`[exchange-classifier] db=${dbPath} validated_active_rows=${rows.length} pending_export=${pending.n} replay_tests=${replayTests.length}`);
  if (dryRun) {
    console.log('[exchange-classifier] dry-run: no trainer run, no files written, no model change.');
  } else if (rows.length < floor) {
    console.log(`[exchange-classifier] skipped: corpus too small (${rows.length} < floor ${floor}) — enrichment continues collecting.`);
    meta.setText('exchange.classifier.last_run', JSON.stringify({
      at: Date.now(), outcome: 'too-small', rows: rows.length, floor,
      replayTests: replayTests.length, promoted: false,
    }));
    exitCode = 2;
  } else {
    writeFileSync(corpusOut, rows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
    console.log(`[exchange-classifier] wrote corpus ${rows.length} row(s) → ${corpusOut}`);
    // Snapshot mtimes so stale artifacts from an earlier run cannot be mistaken
    // for this run's result.
    const before = Date.now();
    const res = spawnSync('npx', ['tsx', 'scripts/train-route-model.ts', '--corpus', corpusOut, '--out', nextPath],
      { encoding: 'utf8' });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    const trainerStatus = typeof res.status === 'number' ? res.status : 1;
    const freshFile = (file: string): boolean => {
      try { return existsSync(file) && statSync(file).mtimeMs >= before - 1000; } catch { return false; }
    };
    const trainerPassed = trainerStatus === 0 && freshFile(nextPath);
    const trainerRejected = trainerStatus === 3;
    const currentModel = loadModel(modelPath);
    const candidateModel = trainerPassed ? loadModel(nextPath) : null;
    const currentScore = currentModel ? replayScore(currentModel, replayTests, 0.72) : null;
    const candidateScore = candidateModel ? replayScore(candidateModel, replayTests, 0.72) : null;
    if (trainerPassed && candidateScore) {
      console.log(`[exchange-classifier] gate PASSED; candidate replay accuracy=${(candidateScore.accuracy * 100).toFixed(1)}% (${candidateScore.correct}/${candidateScore.total}) confusion=${(candidateScore.confusionAccuracy * 100).toFixed(1)}% (${candidateScore.confusionCorrect}/${candidateScore.confusionTotal})`);
    } else if (trainerRejected) {
      console.log(`[exchange-classifier] gate FAILED by trainer; candidate rejected at ${rejectedPath}`);
    } else {
      console.log(`[exchange-classifier] trainer ended status=${trainerStatus}; no candidate produced`);
    }
    if (currentScore) {
      console.log(`[exchange-classifier] current model replay accuracy=${(currentScore.accuracy * 100).toFixed(1)}% confusion=${(currentScore.confusionAccuracy * 100).toFixed(1)}%`);
    } else {
      console.log(`[exchange-classifier] current model: none at ${modelPath} (nothing to regress against)`);
    }
    if (candidateScore?.failures.length) {
      console.log('[exchange-classifier] candidate replay failures:');
      for (const f of candidateScore.failures) {
        console.log(`  - ${f.name}: expected=${f.expected} predicted=${f.predicted} conf=${f.confidence.toFixed(2)}`);
      }
    }
    const regressions = trainerPassed && candidateScore && currentScore
      ? (candidateScore.correct < currentScore.correct || candidateScore.confusionCorrect < currentScore.confusionCorrect)
      : false;
    const replayPass = !!candidateScore
      && candidateScore.accuracy >= 0.95
      && candidateScore.confusionAccuracy >= 0.95
      && !regressions;
    let outcome: 'passed' | 'rejected' | 'error';
    let promoted = false;
    if (trainerPassed && replayPass && candidateModel) {
      outcome = 'passed';
      if (promoteRequested) {
        const backup = `${modelPath}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
        if (existsSync(modelPath)) copyFileSync(modelPath, backup);
        renameSync(nextPath, modelPath);
        promoted = true;
        console.log(`[exchange-classifier] PROMOTED candidate → ${modelPath}${existsSync(backup) ? ` (rollback backup ${backup})` : ''}`);
      } else {
        console.log(`[exchange-classifier] candidate kept at ${nextPath}; NOT promoted (promotion requires --promote and a separate pass).`);
      }
    } else {
      outcome = trainerRejected || (trainerPassed && !replayPass) ? 'rejected' : 'error';
      if (trainerPassed && candidateModel && !replayPass) {
        // A candidate that passes the trainer but fails the replay/confusion
        // regression suite must never stay at the `.next` path where a later
        // publish/nightly step could pick it up.
        try {
          writeFileSync(rejectedPath, readFileSync(nextPath, 'utf8'));
          rmSync(nextPath, { force: true });
        } catch { /* best effort: report below */ }
        console.log(`[exchange-classifier] replay regression suite FAILED — candidate rejected at ${rejectedPath}; servable model untouched.`);
      } else {
        console.log('[exchange-classifier] no promotion; servable model untouched.');
      }
    }
    if (trainerRejected) exitCode = 3;
    else if (outcome === 'rejected' || outcome === 'error') exitCode = 3;
    meta.setText('exchange.classifier.last_run', JSON.stringify({
      at: Date.now(), outcome, rows: rows.length, floor,
      trainerStatus, candidatePath: outcome === 'passed' && !promoted ? nextPath : (outcome === 'rejected' ? rejectedPath : null),
      candidateReplay: candidateScore ? {
        total: candidateScore.total, correct: candidateScore.correct,
        accuracy: Number(candidateScore.accuracy.toFixed(4)),
        confusionTotal: candidateScore.confusionTotal, confusionCorrect: candidateScore.confusionCorrect,
        confusionAccuracy: Number(candidateScore.confusionAccuracy.toFixed(4)),
      } : null,
      currentReplay: currentScore ? {
        total: currentScore.total, correct: currentScore.correct,
        accuracy: Number(currentScore.accuracy.toFixed(4)),
        confusionTotal: currentScore.confusionTotal, confusionCorrect: currentScore.confusionCorrect,
        confusionAccuracy: Number(currentScore.confusionAccuracy.toFixed(4)),
      } : null,
      regressions, replayPass, promoted,
      rollback: promoted ? `restore backup ${modelPath}.bak-* or delete ${modelPath}` : 'servable model untouched',
    }));
    console.log(`[exchange-classifier] outcome=${outcome} promoted=${promoted} rollback=${promoted ? 'backup kept' : 'servable model untouched'}`);
  }
} catch (e) {
  console.error('[exchange-classifier] failed:', (e as Error).message);
  exitCode = 1;
} finally {
  db.close();
}
process.exit(exitCode);
