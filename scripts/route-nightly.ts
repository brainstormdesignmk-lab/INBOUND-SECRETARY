#!/usr/bin/env npx tsx
// route:nightly — THE LEARNING LOOP'S CLOCK.
//
//   npx tsx scripts/route-nightly.ts                  # do the pass
//   npx tsx scripts/route-nightly.ts --dry-run        # report, change nothing
//   npx tsx scripts/route-nightly.ts --no-train       # link/promote/prune only
//   npx tsx scripts/route-nightly.ts --install-cron   # one marked line, nothing else
//   npx tsx scripts/route-nightly.ts --remove-cron    # drop that one line
//
// THE ON-DEMAND MASTER (V1 of the fleet, see docs/classifier-learning-federation.md):
//   npx tsx scripts/route-nightly.ts --merge-from /tmp/atom-a.db --merge-from /tmp/atom-b.db
//       # link the copies, train on the union, run the gate
//   npx tsx scripts/route-nightly.ts --publish ~/lina-model --push
//       # copy the LIVE model + manifest into a git working copy and push it
//
// Atoms are autonomous: each runs this same script on its own database and
// trains its own model. The workstation is the master only because the operator
// brings the atoms' ledgers back here on demand (`--merge-from`) and re-deploys
// the resulting model. Nothing is pulled automatically.
//
// One pass, per database (DB_PATH, --db, or every existing data/*.db):
//   1. LINK     — every unlinked verdict gets its outcome (what happened next);
//   2. PROMOTE  — staged routes with shadow evidence and no miss become active;
//   3. PRUNE    — a staged guess the traffic never confirmed ages out, retired
//                 rows are deleted after retention (their evidence is in
//                 route_corrections); ACTIVE rows are never aged out;
//   4. RETRAIN  — only when there are new labelled rows since the last attempt
//                 AND the corpus clears the trainer's floor. The trainer writes
//                 `<model>.next`; a GATE PASS renames it over the servable file,
//                 a gate FAIL leaves the servable file untouched and keeps
//                 `<model>.next.rejected.json`. A model can therefore only get
//                 better in production by passing a test, and it can be rolled
//                 back by deleting one file.
//
// WHAT THIS JOB IS NOT: it touches no map, no search, no landmark and no bank
// reply. The no-cron policy (scripts/cron-policy.ts) is about the MAP; this is
// the classifier's own ledger, and its only writes are route_table,
// route_corrections, classify_turns.outcome, meta and the model file.

import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Db } from '../src/store/db';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { RouteStore } from '../src/store/routes';
import { MetaStore } from '../src/store/meta';
import { linkOutcomes, buildCorpus } from '../src/scripts/routeCorpus';

/** The trainer's own floor: below this it refuses (exit 2). Retraining under it
 *  would just burn a subprocess, so the loop does not try. */
export const RETRAIN_FLOOR = 30;
/** New labelled rows required between attempts. A retrain on every message
 *  would waste CPU and produce a model that moves under the operator's feet. */
export const RETRAIN_MIN_NEW = 25;

export type RetrainOutcome = 'skipped' | 'too-small' | 'passed' | 'rejected' | 'error' | 'disabled';

export interface NightlyResult {
  db: string;
  labelled: number;
  linked: number;
  promoted: number;
  pruned: { retired: number; deleted: number };
  retrain: RetrainOutcome;
  note?: string;
}

export interface NightlyOptions {
  dbPath: string;
  /** Other ledgers whose rows join the training corpus. The model is ONE
   *  artifact for the whole installation — the bot writes `data/lina.db` and
   *  the TUI writes `data/tui.db` — so training on whichever database happens
   *  to hold more rows would silently ignore the other half of the traffic,
   *  and "more data later" would be a promise the loop could not keep. */
  mergeFrom?: string[];
  modelPath: string;
  dryRun?: boolean;
  noTrain?: boolean;
  floor?: number;
  minNew?: number;
  now?: number;
  /** Test seam: the real one spawns `scripts/train-route-model.ts`. */
  train?: (corpusPath: string, outPath: string) => number;
}

function spawnTrainer(corpusPath: string, outPath: string): number {
  const res = spawnSync('npx', ['tsx', 'scripts/train-route-model.ts', '--corpus', corpusPath, '--out', outPath],
    { encoding: 'utf8' });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  return typeof res.status === 'number' ? res.status : 1;
}

/** ONE PASS over one database. Pure enough to test: the trainer is injectable. */
export function runNightly(opts: NightlyOptions): NightlyResult {
  const now = opts.now ?? Date.now();
  const floor = opts.floor ?? RETRAIN_FLOOR;
  const minNew = opts.minNew ?? RETRAIN_MIN_NEW;
  const db = new Db(opts.dbPath);
  try {
    const ledger = new ClassifyTurnStore(db);
    const routes = new RouteStore(db);
    const meta = new MetaStore(db);

    const link = linkOutcomes(db, ledger, { limit: 5_000 });
    const promoted = opts.dryRun ? 0 : routes.promoteEligible();
    const pruned = opts.dryRun ? { retired: 0, deleted: 0 } : routes.prune({ now });

    // THE CORPUS IS THE UNION OF EVERY DATABASE'S LEDGER (see `mergeFrom`).
    // Ledger rows are never pruned — only route rows are — so this is the whole
    // accumulated history, and every retrain learns from ALL of it, not just
    // the rows that arrived since the last pass.
    const corpusOf = (dbPath: string): ReturnType<typeof buildCorpus> => {
      if (path.resolve(dbPath) === path.resolve(opts.dbPath)) {
        return buildCorpus(ledger, { includeNegatives: true });
      }
      const other = new Db(dbPath);
      try { return buildCorpus(new ClassifyTurnStore(other), { includeNegatives: true }); }
      finally { other.close(); }
    };
    const rows = [opts.dbPath, ...(opts.mergeFrom ?? [])].flatMap(corpusOf);
    const labelled = rows.length;

    let retrain: RetrainOutcome = 'skipped';
    let note: string | undefined;
    const lastRows = meta.get('local.train.rows');
    const newSince = labelled - lastRows;

    if (opts.noTrain) {
      retrain = 'disabled';
    } else if (labelled < floor) {
      retrain = 'too-small';
      note = `${labelled} labelled < floor ${floor}`;
    } else if (newSince < minNew) {
      retrain = 'skipped';
      note = `${newSince} new labelled < ${minNew}`;
    } else if (opts.dryRun) {
      retrain = 'skipped';
      note = 'dry run';
    } else {
      const corpusPath = path.join(os.tmpdir(), `lina-corpus-${now}-${process.pid}.jsonl`);
      fs.writeFileSync(corpusPath, rows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
      const nextPath = `${opts.modelPath}.next`;
      const run = opts.train ?? spawnTrainer;
      let code = 1;
      try { code = run(corpusPath, nextPath); } catch { code = 1; }

      // The ATTEMPT is recorded whether it passed or not: a rejection must not
      // be re-attempted every night against the same rows.
      meta.set('local.train.rows', labelled);
      meta.set('local.train.at', now);
      meta.set('local.train.result', code);
      meta.setText('local.train.db', path.resolve(opts.dbPath));

      if (code === 0) {
        // ATOMIC REPLACE: same directory, one rename — a reader never sees a
        // half-written model.
        fs.renameSync(nextPath, opts.modelPath);
        let classes = 0;
        let trainedRows = 0;
        try {
          const j = JSON.parse(fs.readFileSync(opts.modelPath, 'utf8')) as { classes?: unknown[]; trainedRows?: number };
          classes = Array.isArray(j.classes) ? j.classes.length : 0;
          trainedRows = Number(j.trainedRows) || 0;
        } catch { /* the file is the trainer's; a parse miss must not break the pass */ }
        meta.set('local.model.classes', classes);
        meta.set('local.model.rows', trainedRows);
        meta.set('local.model.trainedAt', now);
        retrain = 'passed';
      } else if (code === 3) {
        retrain = 'rejected';
      } else {
        retrain = 'error';
      }
      note = `trainer exit ${code}`;
      try { fs.unlinkSync(corpusPath); } catch { /* temp file */ }
    }

    return { db: opts.dbPath, labelled, linked: link.linked, promoted, pruned, retrain, note };
  } finally {
    db.close();
  }
}

// ── cron: ONE marked line, nothing else ─────────────────────────────────────
// The map policy (scripts/cron-policy.ts) forbids MAP jobs. This is not one, so
// it is installed by its own marker and by nothing else: no line is ever removed
// except the one carrying `# LINA_LEARN`.
const CRON_MARKER = '# LINA_LEARN';

function cronLine(): string {
  const cwd = process.cwd();
  return `17 4 * * * cd ${cwd} && npx tsx scripts/route-nightly.ts >> logs/route-nightly.log 2>&1 ${CRON_MARKER}`;
}

export interface PublishResult {
  ok: boolean;
  dir: string;
  pushed: boolean;
  version?: string;
  rows?: number;
  note?: string;
}

function gitIn(cwd: string, args: string[]): { ok: boolean; out: string } {
  const res = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return { ok: res.status === 0, out: `${res.stdout ?? ''}${res.stderr ?? ''}`.trim() };
}

/** PUBLISH THE LIVE MODEL INTO A GIT WORKING COPY (the V1 backup/deploy path).
 *
 *  The model is the artifact the fleet runs, so it is published AS THE FILE the
 *  appliance loads — byte for byte, with a manifest carrying its sha256, the row
 *  count, the class list, the feature width and the code sha it was trained by.
 *  `--push` commits and pushes that working copy; without it the files are only
 *  written, so the operator can inspect the diff first.
 *
 *  ONE REFUSAL: a model trained on FEWER rows than the one already published is
 *  never written over it. Publishing is how an atom gets its brain back; a
 *  smaller corpus arriving late must not silently downgrade the fleet.
 */
export function publishModel(opts: { modelPath: string; dir: string; push?: boolean }): PublishResult {
  const dir = path.resolve(opts.dir);
  let raw: string;
  try { raw = fs.readFileSync(opts.modelPath, 'utf8'); }
  catch { return { ok: false, dir, pushed: false, note: `no model at ${opts.modelPath}` }; }
  let model: { classes?: string[]; trainedRows?: number; trainedAt?: string; weights?: unknown };
  try { model = JSON.parse(raw) as typeof model; }
  catch { return { ok: false, dir, pushed: false, note: 'the model file is not JSON' }; }

  const version = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  const rows = typeof model.trainedRows === 'number' ? model.trainedRows : 0;
  const manifestPath = path.join(dir, 'manifest.json');
  let prev: { rows?: number } = {};
  try { prev = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { rows?: number }; }
  catch { /* first publish into this directory */ }
  if (typeof prev.rows === 'number' && rows < prev.rows) {
    return {
      ok: false, dir, pushed: false, version, rows,
      note: `refusing to publish ${rows} rows over the ${prev.rows} rows already published`,
    };
  }

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'route-model.json'), raw, 'utf8');
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' });
  const manifest = {
    schema: 1,
    modelVersion: version,
    rows,
    classes: Array.isArray(model.classes) ? model.classes : [],
    featureDim: Array.isArray(model.weights) && Array.isArray(model.weights[0])
      ? (model.weights[0] as unknown[]).length : null,
    trainedAt: model.trainedAt ?? null,
    publishedAt: new Date().toISOString(),
    publishedBy: os.hostname(),
    codeSha: (head.stdout ?? '').trim() || null,
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  let pushed = false;
  if (opts.push) {
    const add = gitIn(dir, ['add', '-A']);
    if (!add.ok) return { ok: false, dir, pushed, version, rows, note: `git add failed: ${add.out}` };
    const commit = gitIn(dir, ['commit', '-m', `model ${version} (${rows} rows)`]);
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.out)) {
      return { ok: false, dir, pushed, version, rows, note: `git commit failed: ${commit.out}` };
    }
    const push = gitIn(dir, ['push']);
    if (!push.ok) return { ok: false, dir, pushed, version, rows, note: `git push failed: ${push.out}` };
    pushed = true;
  }
  return { ok: true, dir, pushed, version, rows };
}

/** Read the crontab, and SAY whether the read was trustworthy. An empty result
 *  means "no crontab yet" only when the command says so (`no crontab for …`);
 *  any other failure must ABORT — writing a crontab we could not read would
 *  replace every unrelated job on the machine with our one line. */
function readCrontab(): { text: string; ok: boolean } {
  const res = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  const text = res.stdout ?? '';
  const stderr = res.stderr ?? '';
  if (res.status === 0) return { text, ok: true };
  if (res.error || !/no crontab/i.test(stderr)) return { text, ok: false };
  return { text: '', ok: true };
}

function writeCrontab(text: string): void {
  const body = text.trim() === '' ? '' : `${text.replace(/\n*$/, '\n')}`;
  const res = spawnSync('crontab', ['-'], { input: body, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`crontab write failed: ${res.stderr || res.status}`);
}

function installCron(): number {
  fs.mkdirSync(path.join(process.cwd(), 'logs'), { recursive: true });
  const { text: current, ok } = readCrontab();
  if (!ok) {
    console.error('[route:nightly] REFUSING to write: `crontab -l` failed, so the existing crontab could not be read.');
    console.error('[route:nightly] Install this line by hand instead:');
    console.error(`  ${cronLine()}`);
    return 1;
  }
  if (current.split('\n').some(l => l.includes(CRON_MARKER))) {
    console.log(`[route:nightly] cron already installed (${CRON_MARKER})`);
    return 0;
  }
  const next = `${current.replace(/\n*$/, '')}${current.trim() ? '\n' : ''}${cronLine()}\n`;
  writeCrontab(next);
  console.log(`[route:nightly] installed: ${cronLine()}`);
  return 0;
}

function removeCron(): number {
  const { text: current, ok } = readCrontab();
  if (!ok) {
    console.error('[route:nightly] REFUSING to write: `crontab -l` failed — nothing was touched.');
    return 1;
  }
  const kept = current.split('\n').filter(l => l.trim() !== '' && !l.includes(CRON_MARKER));
  writeCrontab(kept.join('\n'));
  console.log(`[route:nightly] removed ${CRON_MARKER} line(s); ${kept.length} unrelated line(s) untouched`);
  return 0;
}

// ── CLI ─────────────────────────────────────────────────────────────────────
const isMain = (process.argv[1] ?? '').replace(/\\/g, '/').endsWith('scripts/route-nightly.ts');
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--install-cron')) process.exit(installCron());
  if (args.includes('--remove-cron')) process.exit(removeCron());

  const dryRun = args.includes('--dry-run');
  const noTrain = args.includes('--no-train');
  const dbArg = args.indexOf('--db') !== -1 ? args[args.indexOf('--db') + 1] : undefined;
  const modelPath = process.env.LINA_LOCAL_MODEL || path.join(process.cwd(), 'data', 'route-model.json');
  // ON-DEMAND MASTER ENRICHMENT: read-only copies of the atoms' ledgers join the
  // corpus for this pass. They are linked here too (their own cron already does
  // it, but a copy taken before the last link must not shrink the corpus).
  const mergeFrom: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--merge-from' && args[i + 1]) mergeFrom.push(args[i + 1]!);
  }
  const publishDir = args.indexOf('--publish') !== -1 ? args[args.indexOf('--publish') + 1] : undefined;
  const pushDir = args.includes('--push');

  const base = dbArg ? [dbArg]
    : process.env.DB_PATH ? [process.env.DB_PATH]
    : ['data/lina.db', 'data/tui.db'].filter(f => fs.existsSync(f));
  const candidates = [...new Set([...base, ...mergeFrom])];
  if (candidates.length === 0) {
    console.error('[route:nightly] no database found (looked for data/lina.db, data/tui.db)');
    process.exit(2);
  }

  // Phase 1 — housekeeping on every database; NO training yet (the model is
  // global and must be trained from the database that actually has the rows).
  const passes: NightlyResult[] = [];
  for (const dbPath of candidates) {
    const r = runNightly({ dbPath, modelPath, dryRun, noTrain: true });
    passes.push(r);
    console.log(`[route:nightly] ${dbPath}${dryRun ? ' (dry run)' : ''}: linked=${r.linked} promoted=${r.promoted} `
      + `pruned(retired=${r.pruned.retired} deleted=${r.pruned.deleted}) labelled=${r.labelled}`);
  }

  // Phase 2 — the retrain, from the database with the most labelled rows.
  const best = passes.reduce((a, b) => (b.labelled > a.labelled ? b : a));
  if (noTrain) {
    console.log('[route:nightly] --no-train: no model pass');
  } else {
    const r = runNightly({
      dbPath: best.db, modelPath, dryRun,
      mergeFrom: passes.filter(p => p.db !== best.db).map(p => p.db),
    });
    const label = r.retrain === 'passed'
      ? `PASSED — ${modelPath} replaced (${r.note})`
      : r.retrain === 'rejected'
        ? `gate FAILED — ${modelPath} untouched, ${modelPath}.next.rejected.json kept (${r.note})`
        : `${r.retrain}${r.note ? ` (${r.note})` : ''}`;
    console.log(`[route:nightly] retrain from ${best.db}: ${label}`);
    if (r.retrain === 'passed') process.exitCode = 0;
  }

  // Phase 3 — the on-demand publish: the LIVE model, as the file the appliance
  // loads, into a git working copy (and on to GitHub with --push).
  if (publishDir) {
    const pub = publishModel({ modelPath, dir: publishDir, push: pushDir });
    console.log(pub.ok
      ? `[route:nightly] published ${pub.version} (${pub.rows} rows) → ${pub.dir}${pub.pushed ? ' (pushed)' : ''}`
      : `[route:nightly] publish REFUSED/FAILED: ${pub.note}`);
    if (!pub.ok) process.exitCode = 1;
  }
}
