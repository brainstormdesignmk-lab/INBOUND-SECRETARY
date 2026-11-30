/**
 * THE FIELD TURN EVAL IN CI (2026-11-30).
 *
 * `tests/fixtures/turn-eval.jsonl` is generated from the route-drift day files
 * (`npm run eval:turns:build`): real client lines, each pinned to the lane
 * family production served, replayed cold through the shipped handler.
 *
 * This test is the FLOOR the owner asked for: a lane change, a reordered
 * guard or a widened detector that re-routes the field's own turns fails here,
 * with the line printed. It does not grade the classifier — it does not need
 * one, and it must stay fast and offline.
 *
 * The set is built by pinning only the rows the pipeline reproduces, so a green
 * run means "every turn that was reproduced when the set was built is still
 * reproduced", never "production is right". The rows that did NOT reproduce are
 * in `data/turn-eval-backlog.jsonl` — the work queue, read by a human.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEvalRows, runEval, stratifiedSample } from '../scripts/turnEvalLib';

/** CI runs a STRATIFIED SAMPLE, not the whole floor: a cold replay is ~0.9 s
 *  (the detector stack folds every message through dozens of families), so the
 *  78-row set would add ~70 s to a suite that is already ~5 min. The sample
 *  takes one row from EVERY lane class in the fixture and asserts that no class
 *  was dropped, so it cannot silently stop checking a lane. The complete set is
 *  `npm run eval:turns` — part of the pre-deploy list in AGENTS §1. */
const CI_SAMPLE = 24;

test('the field turn eval: every pinned field line still routes as it was served', async () => {
  const rows = loadEvalRows();
  assert.ok(rows.length >= 50,
    `the eval fixture is too thin (${rows.length} rows) — rebuild it from the day files`);
  const sample = stratifiedSample(rows, CI_SAMPLE);
  const classes = new Set(rows.map(r => r.expect));
  assert.equal(new Set(sample.map(r => r.expect)).size, classes.size,
    'the CI sample must exercise every lane class in the fixture');
  const report = await runEval(sample);
  const failed = report.failures
    .map(f => `expected ${f.row.expect}, served ${f.lanes.join(',') || '(no lane)'} :: «${f.row.text.slice(0, 90)}»`)
    .join('\n  ');
  assert.deepEqual(report.failures, [], `a lane change re-routed the field's own turns:\n  ${failed}`);
  assert.equal(report.passed, report.total);
});
