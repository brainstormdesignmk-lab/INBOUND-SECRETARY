// THE NIGHTLY LOOP (2026-11-28): link → promote → prune → gated retrain.
//
// The properties that matter, in the order they can hurt you:
//   1. a gate FAILURE never touches the servable model (the file `serve` loads);
//   2. a PASS replaces it atomically and records what is live in `meta`;
//   3. below the trainer's floor nothing is trained at all;
//   4. the pass is IDEMPOTENT — a second run links nothing, promotes nothing,
//      prunes nothing (the runbook's Phase-3 gate);
//   5. an ACTIVE route is never aged out; only a staged guess the traffic never
//      confirmed is, and a retired row is kept for its retention window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Db } from '../src/store/db';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { RouteStore } from '../src/store/routes';
import { MetaStore } from '../src/store/meta';
import { runNightly, publishModel, RETRAIN_FLOOR } from '../scripts/route-nightly';

const SIG = JSON.stringify({
  negated: false, digit: false, moneyWord: false, propertyOnTable: false,
  feeRung: false, awaiting: 'none', service: 'unknown',
});

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-'));
}

/** n unlinked verdicts, one per chat, so the linker has rows to work on. */
function seedVerdicts(dbPath: string, n: number): void {
  const db = new Db(dbPath);
  const store = new ClassifyTurnStore(db);
  for (let i = 0; i < n; i++) {
    store.insert({
      chatId: `c${i}`, state: 'discovery', text: `tekst ${i}`, norm: `tekst ${i}`,
      // Remote tier: the corpus excludes det rows by design, and these
      // fixtures are about linking/promoting/training mechanics.
      sig: SIG, sigKey: 'k', event: 'STAY', tier: 'remote',
    });
  }
  db.close();
}

/** A staged row with evidence (must be promoted) and an old staged row with
 *  none (must be pruned). */
function seedRoutes(dbPath: string): { promotedId: number } {
  const db = new Db(dbPath);
  const routes = new RouteStore(db);
  const ins = routes.upsertFromCorpus({
    norm: 'proba', state: 'discovery', sig: SIG, sigKey: 'k2', event: 'STAY', source: 'test',
  });
  assert.equal(ins.action, 'inserted');
  const promotedId = (ins as { action: 'inserted'; id: number }).id;
  for (let i = 0; i < RouteStore.PROMOTE_AFTER; i++) routes.recordShadow(promotedId, true);

  const old = Date.now() - 40 * 86_400_000;
  db.db.prepare(
    `INSERT INTO route_table (norm, state, sig, sig_key, event, source, lifecycle, created_at, updated_at)
     VALUES (?,?,?,?,?,?,'staged',?,?)`,
  ).run('star', 'discovery', SIG, 'k3', 'STAY', 'test', old, old);
  db.close();
  return { promotedId };
}

test('nightly: links, promotes, prunes, trains once, and is idempotent', () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'lina.db');
  const modelPath = path.join(dir, 'route-model.json');
  seedVerdicts(dbPath, 40);
  seedRoutes(dbPath);

  // The pass deletes its temporary corpus when it finishes, so the stub reads
  // it AT CALL TIME — the file's life is the trainer's life.
  const calls: Array<{ out: string; lines: string[] }> = [];
  const first = runNightly({
    dbPath, modelPath,
    // The real trainer would take seconds; this stub records the seam and
    // FAILS the gate (3 = rejected), which is the case that must not touch the
    // servable file.
    train: (corpus, out) => {
      calls.push({ out, lines: fs.readFileSync(corpus, 'utf8').split('\n').filter(Boolean) });
      return 3;
    },
  });

  assert.equal(first.linked, 40, `every unlinked verdict is linked, got ${first.linked}`);
  assert.equal(first.promoted, 1, 'the staged row with evidence is promoted');
  assert.equal(first.pruned.retired, 1, 'the unconfirmed old staged row is retired');
  assert.equal(first.retrain, 'rejected', 'a failing gate is reported as rejected');
  assert.equal(calls.length, 1, 'exactly one training attempt');
  assert.equal(calls[0]!.lines.length, 40, 'the corpus carries every labelled row');
  assert.ok((JSON.parse(calls[0]!.lines[0]!) as { sig?: string }).sig, 'and each row keeps its signature');
  assert.equal(fs.existsSync(modelPath), false,
    'A FAILED GATE MUST NEVER WRITE THE SERVABLE PATH');
  assert.equal(calls[0]!.out, `${modelPath}.next`, 'the trainer writes beside the model, never over it');

  const db = new Db(dbPath);
  const meta = new MetaStore(db);
  assert.equal(meta.get('local.train.result'), 3, 'the failed attempt is recorded');
  assert.equal(meta.get('local.train.rows'), 40, '…with the row count it was judged on');
  const promotedRow = new RouteStore(db).list('active')[0];
  assert.ok(promotedRow, 'the promoted route is active');
  db.close();

  // SECOND PASS: nothing to link, nothing to promote, nothing to prune, and the
  // attempt is not repeated on the same rows (no new labelled rows since).
  const second = runNightly({ dbPath, modelPath, train: () => { throw new Error('must not train twice on the same rows'); } });
  assert.equal(second.linked, 0, 'linking is idempotent');
  assert.equal(second.promoted, 0, 'promotion is idempotent');
  assert.equal(second.pruned.retired, 0, 'pruning is idempotent');
  assert.equal(second.retrain, 'skipped', `no new labelled rows → no retrain, got ${second.retrain} (${second.note})`);
});

test('nightly: below the trainer floor nothing is trained at all', () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'lina.db');
  seedVerdicts(dbPath, RETRAIN_FLOOR - 5);

  const r = runNightly({
    dbPath, modelPath: path.join(dir, 'm.json'),
    train: () => { throw new Error('must not train below the floor'); },
  });

  assert.equal(r.retrain, 'too-small', `got ${r.retrain} (${r.note})`);
  assert.equal(r.linked, RETRAIN_FLOOR - 5, 'the housekeeping still ran');
});

// MORE DATA LATER, FROM EVERY LEDGER: the bot writes data/lina.db and the TUI
// writes data/tui.db, and the model is one artifact. Each database alone is
// under the floor here; the union is over it — a loop that trained from "the
// database with the most rows" would never see the other half.
// ── THE ON-DEMAND MASTER: merge atom ledgers, publish the live model ────────

test('publish: writes the live model and a manifest, and refuses to publish less evidence', () => {
  const dir = tmpDir();
  const modelPath = path.join(dir, 'route-model.json');
  fs.writeFileSync(modelPath, JSON.stringify({
    classes: ['SEARCH_REQUESTED', 'STAY'], weights: [[1, 2, 3]], trainedRows: 40, trainedAt: '2026-11-29T04:17:00Z',
  }));
  const repo = path.join(dir, 'lina-model');

  const first = publishModel({ modelPath, dir: repo });
  assert.equal(first.ok, true, `the publish succeeds: ${first.note}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(repo, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  assert.equal(manifest.rows, 40);
  assert.deepEqual(manifest.classes, ['SEARCH_REQUESTED', 'STAY']);
  assert.equal(manifest.featureDim, 3, 'the manifest carries the feature width the atoms must match');
  assert.equal(manifest.modelVersion, first.version, 'the manifest names the exact bytes published');
  assert.equal(manifest.trainedAt, '2026-11-29T04:17:00Z');
  // The published file IS the servable artifact, byte for byte.
  assert.equal(fs.readFileSync(path.join(repo, 'route-model.json'), 'utf8'), fs.readFileSync(modelPath, 'utf8'));

  // A smaller corpus arriving late never downgrades the published brain.
  fs.writeFileSync(modelPath, JSON.stringify({ classes: ['STAY'], weights: [[1]], trainedRows: 10 }));
  const second = publishModel({ modelPath, dir: repo });
  assert.equal(second.ok, false);
  assert.match(second.note ?? '', /refusing to publish 10 rows over the 40/);
  const kept = JSON.parse(fs.readFileSync(path.join(repo, 'route-model.json'), 'utf8')) as { trainedRows?: number };
  assert.equal(kept.trainedRows, 40, 'the published model is untouched by the refusal');
});

test('publish: a missing model is a refusal, not a crash', () => {
  const r = publishModel({ modelPath: path.join(tmpDir(), 'nope.json'), dir: path.join(tmpDir(), 'repo') });
  assert.equal(r.ok, false);
  assert.match(r.note ?? '', /no model at/);
});

test('nightly: the corpus is the union of every database', () => {
  const dir = tmpDir();
  const primary = path.join(dir, 'lina.db');
  const secondary = path.join(dir, 'tui.db');
  const modelPath = path.join(dir, 'route-model.json');
  seedVerdicts(primary, 20);
  seedVerdicts(secondary, 25);

  // The CLI links every database before it trains; do the same here so the
  // secondary ledger has outcomes to teach from.
  runNightly({ dbPath: secondary, modelPath: path.join(dir, 'unused.json'), noTrain: true });

  const calls: string[] = [];
  const r = runNightly({
    dbPath: primary, modelPath, mergeFrom: [secondary],
    train: (_corpus, out) => { calls.push(out); return 3; },
  });

  assert.equal(r.labelled, 45, `the corpus is the union of both ledgers, got ${r.labelled}`);
  assert.equal(r.retrain, 'rejected',
    `each ledger is below the floor alone and the union is not, got ${r.retrain} (${r.note})`);
  assert.equal(calls.length, 1, 'the retrain attempt happened');
});

test('nightly: a passing gate replaces the model atomically and records what is live', () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'lina.db');
  const modelPath = path.join(dir, 'route-model.json');
  seedVerdicts(dbPath, 40);

  const r = runNightly({
    dbPath, modelPath,
    train: (_corpus, out) => {
      fs.writeFileSync(out, JSON.stringify({ classes: ['STAY', 'UNKNOWN'], trainedAt: Date.now(), trainedRows: 32 }), 'utf8');
      return 0;
    },
  });

  assert.equal(r.retrain, 'passed', `got ${r.retrain} (${r.note})`);
  assert.ok(fs.existsSync(modelPath), 'the servable model exists after a pass');
  assert.equal(fs.existsSync(`${modelPath}.next`), false, 'the staging file is gone');

  const db = new Db(dbPath);
  const meta = new MetaStore(db);
  assert.equal(meta.get('local.model.classes'), 2);
  assert.equal(meta.get('local.model.rows'), 32);
  assert.ok(meta.get('local.model.trainedAt') > 0, 'the served model is timestamped');
  assert.equal(meta.get('local.train.result'), 0);
  db.close();
});
