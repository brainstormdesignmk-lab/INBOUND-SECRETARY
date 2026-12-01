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
import {
  loadEvalRows, loadReviewed, runEval, stratifiedSample, EVAL_REVIEWED_PATH,
} from '../scripts/turnEvalLib';

/** CI runs a STRATIFIED SAMPLE, not the whole floor: a cold replay is ~0.9 s
 *  (the detector stack folds every message through dozens of families), so the
 *  78-row set would add ~70 s to a suite that is already ~5 min. The sample
 *  takes one row from EVERY lane class in the fixture and asserts that no class
 *  was dropped, so it cannot silently stop checking a lane. The complete set is
 *  `npm run eval:turns` — part of the pre-deploy list in AGENTS §1. */
const CI_SAMPLE = 24;

/** THE REVIEWED LEDGER IS A DECISION, SO IT IS TESTED (2026-12-01). A row in
 *  `turn-eval-reviewed.jsonl` says "the recorded lane is stale; THIS lane is what
 *  the contract requires". The build pins such a row with the reviewed label, so
 *  the guarantee that has to hold is that the decision actually reached the
 *  fixture — a build that quietly dropped it (or pinned the old label) would
 *  leave the decision unenforced while both files still look plausible. The
 *  replay itself is covered by `npm run eval:turns` (the pre-deploy set). */
test('the reviewed ledger: every decision is reasoned, unique, and pinned in the fixture', () => {
  const reviewed = loadReviewed();
  if (reviewed.size === 0) return; // nothing reviewed yet — nothing to enforce
  assert.doesNotThrow(() => loadReviewed(EVAL_REVIEWED_PATH));
  const fixture = new Map(loadEvalRows().map(r => [r.text, r.expect]));
  const problems: string[] = [];
  for (const [text, row] of reviewed) {
    if (!row.why || row.why.trim().length < 20) problems.push(`no reason for «${text.slice(0, 50)}»`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.reviewed ?? '')) problems.push(`no review date for «${text.slice(0, 50)}»`);
    const pinned = fixture.get(text);
    if (pinned === undefined) problems.push(`reviewed but NOT in the fixture: «${text.slice(0, 50)}»`);
    else if (pinned !== row.expect) problems.push(`pinned as ${pinned}, reviewed as ${row.expect}: «${text.slice(0, 50)}»`);
  }
  assert.deepEqual(problems, [], `the reviewed ledger and the fixture disagree:\n  ${problems.join('\n  ')}`);
});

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

/** A SEEDED ROW IS CONTEXT, NOT A TRANSCRIPT (2026-12-01). The drift rows carry
 *  no session state, so a class like «НА КОЈ СПРАТ Е?» could only ever be
 *  replayed cold — with no flat for the question to be about. A reviewed row may
 *  now carry a `seed` (the property slots the field line already had) and the
 *  builder pins it WITH that context. What has to hold: the fixture carries the
 *  seed to the runner, and every seeded row still reproduces through the real
 *  pipeline (no reply or lane is replayed from a recording — see replayTurn). */
test('seeded rows: the context reaches the runner and the class still reproduces', async () => {
  const rows = loadEvalRows().filter(r => r.seed);
  if (rows.length === 0) return; // no seeded class yet — nothing to enforce
  for (const r of rows) {
    assert.ok(r.seed!.propertyId !== undefined || (r.seed!.presentedIds?.length ?? 0) > 0,
      `a seed must bind a flat: «${r.text.slice(0, 50)}»`);
  }
  const report = await runEval(rows);
  assert.deepEqual(report.failures.map(f => `${f.row.expect} · now ${f.lanes.join(',') || 'FALLTHROUGH'} · «${f.row.text.slice(0, 50)}»`), [],
    'a seeded row no longer reproduces with its own context');
});
