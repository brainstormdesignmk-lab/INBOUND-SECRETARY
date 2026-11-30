/**
 * THE CLASSIFIER PANEL — the learning data and every classifier action, as a
 * service the bank:tui screen drives.
 *
 * Nothing here re-implements the learning loop: the train pass is
 * `runNightly` (the same function the nightly cron and `npm run route:nightly`
 * call), the publish is `publishModel`, the atom pull is `fetchAtomSnapshot`,
 * the fleet push is `scripts/deploy-atoms.sh`. The screen is a VIEW over this
 * class, so a press in the TUI and the CLI command write the same files — the
 * audit trail cannot diverge between the two entry points.
 *
 * What the operator asked for, and where it lives:
 *   - the number of TRAINING ROWS and their content → `rows()` / `summary()`
 *   - train on demand                              → `train()`
 *   - deploy the classifier to the atoms           → `deploy()`
 *   - read the atoms' ledgers, merge, train master → `mergeFromAtoms()`
 *   - publish the master for the next deploy       → `publish()`
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { Db } from '../store/db';
import { ClassifyTurnRow, ClassifyTurnStore } from '../store/classifyTurns';
import { MetaStore } from '../store/meta';
import { buildCorpus, corpusLabel, corpusRefusal, CorpusRefusal } from '../scripts/routeCorpus';
import { fetchAtomSnapshot, parseAtomSources } from './fleet';

/** The trainer's floor, mirrored for DISPLAY only — scripts/route-nightly.ts is
 *  where it is enforced (`RETRAIN_FLOOR`), and the panel never decides with
 *  this number: it passes it to the nightly, which applies its own. */
const RETRAIN_FLOOR = 30;
/** New labelled rows the nightly requires between attempts. A panel press is an
 *  explicit decision to train, so the panel releases this guard (minNew = 0) but
 *  still reports the CLI's value. */
const RETRAIN_MIN_NEW = 25;

type NightlyModule = {
  runNightly: (o: {
    dbPath: string; mergeFrom?: string[]; modelPath: string; minNew?: number;
    floor?: number; dryRun?: boolean; noTrain?: boolean;
    train?: (corpusPath: string, outPath: string) => number;
  }) => { labelled: number; linked: number; promoted: number; pruned: { retired: number; deleted: number }; retrain: string; note?: string };
  publishModel: (o: { modelPath: string; dir: string; push?: boolean }) =>
    { ok: boolean; dir: string; pushed: boolean; version?: string; rows?: number; note?: string };
};

/** scripts/ is outside the tsconfig rootDir (src), so the learning loop is
 *  loaded DYNAMICALLY. It is still the one implementation the CLI runs — a
 *  second copy here would fork the loop, which is the one thing this screen
 *  must never do. */
const NIGHTLY_SPEC = path.join(__dirname, '..', '..', 'scripts', 'route-nightly.ts');

/** One ledger row, as the operator reads it. `trainable` is the corpus
 *  eligibility of THIS row (the same predicates `buildCorpus` applies), so a
 *  row shown as excluded is excluded for a reason the screen can state. */
export interface ClassifierRowView {
  id: number;
  state: string;
  text: string;
  norm: string;
  event: string;
  label: string;
  outcome: string | null;
  tier: string;
  degraded: boolean;
  vetoed: boolean;
  trainable: boolean;
  /** WHY it is not in the corpus, when it is not. The screen used to say
   *  «НЕ се учи (degraded/veto/negative)» for every excluded row — a guess, and
   *  the wrong one for a det or commitment row. */
  trainRefusal?: CorpusRefusal;
  createdAt: number;
  sig: string;
}

export interface ClassifierSummary {
  db: string;
  /** Ledger rows that carry an outcome (the linker has run over them). */
  linked: number;
  /** Rows the corpus may actually learn from. */
  training: number;
  unlinked: number;
  byOutcome: Record<string, number>;
  modelPath: string;
  modelRows: number;
  modelClasses: number;
  trainedAt: number | null;
  lastAttemptRows: number | null;
  lastAttemptAt: number | null;
  /** The trainer's exit: 0 passed · 3 gate refused · anything else errored. */
  lastResult: number | null;
  rejectedFile: boolean;
  floor: number;
  minNew: number;
}

export interface TrainReport {
  ok: boolean;
  /** The nightly's verdict for this press. */
  outcome: string;
  note: string;
  training: number;
  modelRows: number;
  mergedFrom: string[];
  lines: string[];
}

export interface MergeReport {
  snapshots: string[];
  skipped: string[];
  train: TrainReport | null;
  lines: string[];
}

export class ClassifierPanel {
  private readonly modelPath: string;
  private readonly publishDir: string;
  private readonly atomConfigPath: string;
  private readonly floor: number;

  private nightlyModule: Promise<NightlyModule> | null = null;

  private nightly(): Promise<NightlyModule> {
    // LOADED WITH require, NOT import() (the compiled test gate): the spec is a
    // COMPUTED path, so a bundle has to resolve it at runtime — and the native
    // ESM loader refuses the .ts extension (`ERR_UNKNOWN_FILE_EXTENSION`) no
    // matter which tsx hook is registered, while the CJS require hook that both
    // tsx and the compiled runner install reads it fine. Same module, same one
    // implementation of the loop.
    return (this.nightlyModule ??= Promise.resolve(require(NIGHTLY_SPEC) as NightlyModule));
  }

  constructor(private readonly opts: {
    dbPath: string;
    projectRoot: string;
    modelPath?: string;
    publishDir?: string;
    atomConfigPath?: string;
    floor?: number;
    /** Test seam: the real trainer is a subprocess. */
    train?: (corpusPath: string, outPath: string) => number;
    /** Test seam: the real atom pull is SSH. */
    fetchAtom?: typeof fetchAtomSnapshot;
  }) {
    this.modelPath = opts.modelPath
      ?? (process.env.LINA_LOCAL_MODEL || path.join(opts.projectRoot, 'data', 'route-model.json'));
    this.publishDir = opts.publishDir
      ?? (process.env.LINA_MODEL_REPO || path.join(os.homedir(), 'lina-model'));
    this.atomConfigPath = opts.atomConfigPath ?? path.join(opts.projectRoot, 'scripts', 'atoms.conf');
    this.floor = opts.floor ?? RETRAIN_FLOOR;
  }

  get dir(): string { return this.publishDir; }

  summary(): ClassifierSummary {
    const db = new Db(this.opts.dbPath);
    try {
      const store = new ClassifyTurnStore(db);
      const meta = new MetaStore(db);
      const corpus = buildCorpus(store, { includeNegatives: true });
      const byOutcome: Record<string, number> = {};
      for (const r of corpus) byOutcome[r.outcome] = (byOutcome[r.outcome] ?? 0) + 1;
      const model = this.readModel();
      return {
        db: this.opts.dbPath,
        linked: corpus.length,
        training: corpus.length,
        unlinked: this.countUnlinked(db),
        byOutcome,
        modelPath: this.modelPath,
        modelRows: model.rows,
        modelClasses: model.classes,
        trainedAt: model.trainedAt,
        lastAttemptRows: meta.get('local.train.rows'),
        lastAttemptAt: meta.get('local.train.at'),
        lastResult: meta.get('local.train.result'),
        rejectedFile: fs.existsSync(`${this.modelPath}.next.rejected.json`),
        floor: this.floor,
        minNew: RETRAIN_MIN_NEW,
      };
    } finally {
      db.close();
    }
  }

  private countUnlinked(db: Db): number {
    const row = db.db.prepare('SELECT COUNT(*) AS n FROM classify_turns WHERE outcome IS NULL').get() as { n: number } | undefined;
    return row?.n ?? 0;
  }

  private readModel(): { rows: number; classes: number; trainedAt: number | null } {
    try {
      const j = JSON.parse(fs.readFileSync(this.modelPath, 'utf8')) as {
        trainedRows?: number; classes?: unknown[]; trainedAt?: string;
      };
      const at = j.trainedAt ? Date.parse(j.trainedAt) : NaN;
      return {
        rows: Number(j.trainedRows) || 0,
        classes: Array.isArray(j.classes) ? j.classes.length : 0,
        trainedAt: Number.isFinite(at) ? at : null,
      };
    } catch {
      return { rows: 0, classes: 0, trainedAt: null };
    }
  }

  /** The ledger, newest first, with the corpus verdict attached per row. */
  rows(limit = 400): ClassifierRowView[] {
    const db = new Db(this.opts.dbPath);
    try {
      const store = new ClassifyTurnStore(db);
      const linked = store.linkedSince(0, 50_000);
      const out: ClassifierRowView[] = linked.map((r: ClassifyTurnRow) => {
        // THE SAME PREDICATE THE CORPUS BUILDER USES (`corpusRefusal`), not a
        // copy of it: the screen said «trainable» for det and commitment rows
        // the trainer never saw, which is how 57 det rows made a 43-row corpus
        // look like learning data. Negatives stay as UNKNOWN examples here
        // because the panel's own summary/train pass includes them.
        const refusal = corpusRefusal(r);
        return {
          id: r.id, state: r.state, text: r.text, norm: r.norm, event: r.event,
          label: corpusLabel(r),
          // SQLite hands back 0/1 for the flag column; the view is typed boolean.
          outcome: r.outcome, tier: r.tier, degraded: !!r.degraded,
          vetoed: r.outcome === 'vetoed', trainable: refusal === undefined,
          ...(refusal ? { trainRefusal: refusal } : {}),
          createdAt: r.createdAt, sig: r.sig,
        };
      });
      out.sort((a, b) => b.id - a.id);
      return out.slice(0, limit);
    } finally {
      db.close();
    }
  }

  /** TRAIN NOW — one nightly pass with the min-new guard released (an operator
   *  press IS the decision to spend the CPU). The trainer's own floor still
   *  applies: below it there is nothing to learn from, and the gate still
   *  decides whether the new file replaces the servable one. */
  async train(mergeFrom: string[] = []): Promise<TrainReport> {
    const lines: string[] = [];
    const mod = await this.nightly();
    const r = mod.runNightly({
      dbPath: this.opts.dbPath,
      mergeFrom,
      modelPath: this.modelPath,
      minNew: 0,
      floor: this.floor,
      train: this.opts.train,
    });
    lines.push(`linked=${r.linked} promoted=${r.promoted} pruned(retired=${r.pruned.retired} deleted=${r.pruned.deleted}) labelled=${r.labelled}`);
    lines.push(r.retrain === 'passed'
      ? `PASSED — ${this.modelPath} replaced`
      : r.retrain === 'rejected'
        ? `GATE FAILED — live model untouched, ${path.basename(this.modelPath)}.next.rejected.json kept`
        : `${r.retrain}${r.note ? ` (${r.note})` : ''}`);
    const model = this.readModel();
    return {
      ok: r.retrain === 'passed', outcome: r.retrain, note: r.note ?? '',
      training: r.labelled, modelRows: model.rows, mergedFrom: mergeFrom, lines,
    };
  }

  /** READ THE ATOMS' LEDGERS, MERGE, TRAIN THE MASTER.
   *
   *  Each configured atom's `data/lina.db` is taken with SQLite's online backup
   *  over SSH (never a `cp` of a live WAL database) and passed to the same
   *  nightly pass as `--merge-from`. A configured-but-unreachable atom is
   *  reported, never silently dropped: a merge that quietly learned from two
   *  of three machines would look like a full refresh. */
  async mergeFromAtoms(only?: string[]): Promise<MergeReport> {
    const lines: string[] = [];
    const snapshots: string[] = [];
    const skipped: string[] = [];
    let atoms = parseAtomSources(this.readAtomConfig()).filter(a => a.configured);
    if (only && only.length > 0) atoms = atoms.filter(a => only.includes(a.id));
    if (atoms.length === 0) {
      return {
        snapshots, skipped,
        train: null,
        lines: ['no configured atom in scripts/atoms.conf' + (only?.length ? ` matching ${only.join(',')}` : '')],
      };
    }
    const fetch = this.opts.fetchAtom ?? fetchAtomSnapshot;
    for (const atom of atoms) {
      try {
        const snap = await fetch(atom, this.opts.projectRoot);
        snapshots.push(snap);
        lines.push(`${atom.id}: snapshot ${path.basename(snap)}`);
      } catch (e) {
        skipped.push(`${atom.id}: ${(e as Error).message}`);
        lines.push(`${atom.id}: SKIPPED — ${(e as Error).message}`);
      }
    }
    if (snapshots.length === 0) {
      return { snapshots, skipped, train: null, lines: [...lines, 'no atom ledger could be read — the master was NOT retrained'] };
    }
    const train = await this.train(snapshots);
    return { snapshots, skipped, train, lines: [...lines, ...train.lines] };
  }

  private readAtomConfig(): string {
    try { return fs.readFileSync(this.atomConfigPath, 'utf8'); }
    catch { return ''; }
  }

  /** PUBLISH the live model into the git working copy (and on to GitHub). */
  async publish(push: boolean): Promise<{ ok: boolean; version?: string; rows?: number; note?: string; dir: string }> {
    const { publishModel } = await this.nightly();
    return publishModel({ modelPath: this.modelPath, dir: this.publishDir, push });
  }

  /** DEPLOY the classifier (code + dist + the model file) to the atoms. The
   *  shell script is the single deploy path — it builds first and aborts the
   *  whole deploy on a compile error, so a broken tree never reaches a fleet. */
  deploy(dryRun = false): { ok: boolean; detail: string } {
    const script = path.join(this.opts.projectRoot, 'scripts', 'deploy-atoms.sh');
    if (!fs.existsSync(script)) return { ok: false, detail: `missing ${script}` };
    const args = [script, ...(dryRun ? ['--dry-run'] : [])];
    const res = spawnSync('bash', args, {
      cwd: this.opts.projectRoot, encoding: 'utf8', timeout: 300_000,
      env: { ...process.env },
    });
    const out = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim().split('\n');
    const tail = out.slice(-12).join('\n');
    const ok = res.status === 0;
    return { ok, detail: `${ok ? 'OK' : `exit ${res.status ?? '?'}`}\n${tail}` };
  }
}
