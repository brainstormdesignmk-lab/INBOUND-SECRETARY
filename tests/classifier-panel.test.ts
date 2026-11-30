/**
 * THE CLASSIFIER PANEL (bank:tui column 5) — the data the operator reads and
 * the actions he presses must be the SAME ones the CLI runs.
 *
 * The screen is not tested here (blessed needs a pty, and the pty fleet checks
 * own that); what is pinned is the service behind it: the training-row count,
 * a row's training eligibility, the train press (through runNightly, with the
 * trainer seam), the publish refusal, and the atom merge.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Db } from '../src/store/db';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { ClassifierPanel } from '../src/bank/classifier';

const tmpDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'lina-clf-'));

function seed(dbPath: string): void {
  const db = new Db(dbPath);
  try {
    const store = new ClassifyTurnStore(db);
    // Remote tier: a det verdict is never corpus material (the det layer runs
    // before the route/model tiers), so the teachable fixture must be one the
    // model could actually be asked about.
    const clean = store.insert({
      chatId: 'c1', state: 'presentation', text: 'БАРАМ ТРОСОБЕН СТАН',
      norm: 'барам трособен стан', sig: '{"service":"buy"}', sigKey: 'k1',
      event: 'SEARCH_REQUESTED', tier: 'remote',
    });
    store.markOutcome(clean, 'clean');
    // …and the two shapes that must stay out of the corpus even though they
    // landed: a deterministic decision, and a commitment event.
    const det = store.insert({
      chatId: 'c4', state: 'presentation', text: 'ЗДРАВО',
      norm: 'здраво', sig: '{}', sigKey: 'k4',
      event: 'STAY', tier: 'det',
    });
    store.markOutcome(det, 'clean');
    const commitment = store.insert({
      chatId: 'c5', state: 'fee', text: 'ДОБРО СЕ СОГЛАСУВАМ',
      norm: 'добро се согласувам', sig: '{"feeRung":true}', sigKey: 'k5',
      event: 'FEE_AGREED', tier: 'remote',
    });
    store.markOutcome(commitment, 'clean');
    const repeat = store.insert({
      chatId: 'c2', state: 'presentation', text: 'КУЌА СО ДВОР',
      norm: 'kukja so dvor', sig: '{"house":true}', sigKey: 'k2',
      event: 'STAY', tier: 'remote',
    });
    store.markOutcome(repeat, 'repeat');
    const degraded = store.insert({
      chatId: 'c3', state: 'presentation', text: 'ДВОСОБЕН',
      norm: 'dvosoben', sig: '{"bedrooms":2}', sigKey: 'k3',
      event: 'DETAILS_PROVIDED', tier: 'remote', degraded: true,
    });
    store.markOutcome(degraded, 'clean');
  } finally {
    db.close();
  }
}

test('the panel reports the corpus and marks each ledger row trainable or not', () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'ledger.db');
  seed(dbPath);
  const panel = new ClassifierPanel({ dbPath, projectRoot: process.cwd(), modelPath: path.join(dir, 'model.json') });
  const s = panel.summary();
  // buildCorpus(includeNegatives) keeps the repeat as an UNKNOWN example and
  // drops the degraded call (a degraded STAY is not a verdict).
  assert.equal(s.training, 2, 'two rows reach the corpus');
  assert.equal(s.unlinked, 0);
  assert.deepEqual(s.byOutcome, { clean: 1, repeat: 1 });

  // The ledger view keeps every linked row (the operator must SEE why one
  // never trains); the corpus count above is what the trainer receives.
  const rows = panel.rows();
  assert.equal(rows.length, 5, 'every linked row stays visible, including the excluded ones');
  const byState = new Map(rows.map(r => [r.text, r]));
  assert.equal(byState.get('БАРАМ ТРОСОБЕН СТАН')?.trainable, true, 'a clean turn teaches its event');
  assert.equal(byState.get('КУЌА СО ДВОР')?.trainable, false, 'a repeat is a negative example');
  assert.equal(byState.get('КУЌА СО ДВОР')?.label, 'UNKNOWN', 'a negative teaches the reject class');
  const degradedRow = byState.get('ДВОСОБЕН');
  assert.equal(degradedRow?.trainable, false, 'a degraded call is not learnable at all');
  assert.equal(degradedRow?.degraded, true, 'the reason is visible on the row');

  // The exclusions the screen used to hide behind one grey row.
  const detRow = byState.get('ЗДРАВО');
  assert.equal(detRow?.trainable, false, 'the deterministic tier already answered this turn');
  assert.equal(detRow?.trainRefusal, 'det', 'and the reason is stated, not guessed');
  const commitmentRow = byState.get('ДОБРО СЕ СОГЛАСУВАМ');
  assert.equal(commitmentRow?.trainable, false, 'a commitment event is never learned');
  assert.equal(commitmentRow?.trainRefusal, 'commitment');
});

test('TRAIN press runs the nightly pass (min-new released) and replaces the model on a gate pass', async () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'ledger.db');
  const modelPath = path.join(dir, 'model.json');
  seed(dbPath);
  let trained = 0;
  const panel = new ClassifierPanel({
    dbPath, projectRoot: process.cwd(), modelPath, floor: 2,
    // The fixture's corpus is 2 rows (one positive, one UNKNOWN negative).
    train: (_corpus, out) => {
      trained++;
      fs.writeFileSync(out, JSON.stringify({ trainedRows: 2, classes: ['SEARCH_REQUESTED', 'UNKNOWN'], trainedAt: new Date().toISOString() }), 'utf8');
      return 0;
    },
  });
  const r = await panel.train();
  assert.equal(trained, 1, 'the trainer ran once');
  assert.equal(r.ok, true, `training passed: ${r.lines.join(' | ')}`);
  assert.equal(r.outcome, 'passed');
  assert.equal(r.training, 2);
  assert.equal(r.modelRows, 2);
  assert.ok(fs.existsSync(modelPath), 'the servable model exists after a pass');
  assert.equal(panel.summary().lastResult, 0, 'the gate verdict is recorded');
});

test('PUBLISH refuses a corpus smaller than the one already published', async () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'ledger.db');
  const modelPath = path.join(dir, 'model.json');
  const publishDir = path.join(dir, 'published');
  seed(dbPath);
  fs.writeFileSync(modelPath, JSON.stringify({ trainedRows: 2, classes: ['A'], weights: [[]] }), 'utf8');
  fs.mkdirSync(publishDir, { recursive: true });
  fs.writeFileSync(path.join(publishDir, 'manifest.json'), JSON.stringify({ rows: 5 }), 'utf8');
  const panel = new ClassifierPanel({ dbPath, projectRoot: process.cwd(), modelPath, publishDir });
  const refused = await panel.publish(false);
  assert.equal(refused.ok, false, 'a smaller corpus never downgrades the fleet');
  assert.match(refused.note ?? '', /refusing to publish 2 rows over the 5 rows/u);
  fs.writeFileSync(modelPath, JSON.stringify({ trainedRows: 9, classes: ['A'], weights: [[]] }), 'utf8');
  const ok = await panel.publish(false);
  assert.equal(ok.ok, true, `a bigger corpus publishes: ${ok.note ?? ''}`);
  assert.equal(ok.rows, 9);
});

test('MERGE ATOMS reads each configured atom ledger and trains the master on the union', async () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'ledger.db');
  const atomDb = path.join(dir, 'atom01.db');
  seed(dbPath);
  seed(atomDb);
  const conf = path.join(dir, 'atoms.conf');
  fs.writeFileSync(conf, 'atom01|10.0.0.1|atom|ATOM01_KEY|/srv/lina|primary\n', 'utf8');
  let trainedWith = -1;
  const panel = new ClassifierPanel({
    dbPath, projectRoot: process.cwd(), modelPath: path.join(dir, 'model.json'), floor: 2,
    atomConfigPath: conf,
    fetchAtom: async () => atomDb,
    train: (_corpus, out) => {
      trainedWith = 1;
      fs.writeFileSync(out, JSON.stringify({ trainedRows: 4, classes: ['A'] }), 'utf8');
      return 0;
    },
  });
  const report = await panel.mergeFromAtoms();
  assert.deepEqual(report.snapshots, [atomDb], 'the atom ledger joined the pass');
  assert.equal(report.skipped.length, 0);
  assert.equal(trainedWith, 1, 'the master retrained on the union');
  assert.equal(report.train?.mergedFrom.length, 1);
});

test('an unreachable atom is reported, never silently dropped', async () => {
  const dir = tmpDir();
  const dbPath = path.join(dir, 'ledger.db');
  seed(dbPath);
  const conf = path.join(dir, 'atoms.conf');
  fs.writeFileSync(conf, 'atom01|10.0.0.1|atom|ATOM01_KEY|/srv/lina|primary\n', 'utf8');
  const panel = new ClassifierPanel({
    dbPath, projectRoot: process.cwd(), modelPath: path.join(dir, 'model.json'), floor: 2,
    atomConfigPath: conf,
    fetchAtom: async () => { throw new Error('host unreachable'); },
    train: () => 0,
  });
  const report = await panel.mergeFromAtoms();
  assert.equal(report.snapshots.length, 0);
  assert.equal(report.train, null, 'no retrain over a merge that read nothing');
  assert.match(report.lines.join('\n'), /atom01: SKIPPED — host unreachable/u);
});
