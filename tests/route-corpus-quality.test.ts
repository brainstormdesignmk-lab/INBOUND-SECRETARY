/**
 * WHAT MAY BECOME A TRAINING LABEL (2026-11-29).
 *
 * The ledger records every verdict; the corpus turns a linked row into a label.
 * Two shapes must never reach the trainer, and both were missing:
 *
 *   1. a DEGRADED call — a remote timeout returns STAY, and classifyTurns says
 *      in writing that this STAY must never be read as a genuine stay. If the
 *      client then went quiet the row was linked 'clean', and the corpus taught
 *      STAY as a real answer to whatever he had said;
 *   2. a VETOED turn — the operator read the answer and knows it was wrong. The
 *      corpus learns routes, not sentences, so this is the one signal that can
 *      contradict a 'clean' outcome. It must teach NOTHING (not the event, not
 *      an abstain example), and `--clear` must return it to the queue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Db } from '../src/store/db';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { buildCorpus } from '../src/scripts/routeCorpus';

const SIG = JSON.stringify({
  negated: false, digit: false, moneyWord: false, propertyOnTable: false,
  feeRung: false, awaiting: 'none', service: 'unknown',
});

function fresh(): ClassifyTurnStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-quality-'));
  return new ClassifyTurnStore(new Db(path.join(dir, 'lina.db')));
}

function add(store: ClassifyTurnStore, text: string, event: string, tier: 'det' | 'remote', degraded = false): number {
  return store.insert({
    chatId: 'c1', state: 'idle', text, norm: text, sig: SIG, sigKey: 'k',
    event, tier, degraded,
  });
}

test('a degraded remote STAY is never a training label', () => {
  const store = fresh();
  const real = add(store, 'zdravo', 'STAY', 'remote', false);
  const timedOut = add(store, 'status', 'STAY', 'remote', true);
  store.markOutcome(real, 'clean');
  store.markOutcome(timedOut, 'clean');

  const corpus = buildCorpus(store, { includeNegatives: true });
  assert.equal(corpus.length, 1, `only the real verdict teaches: ${JSON.stringify(corpus.map(r => r.norm))}`);
  assert.equal(corpus[0]!.norm, 'zdravo');
  assert.equal(corpus[0]!.label, 'STAY');
});

test('a vetoed turn teaches nothing at all, and clearing it returns it to the queue', () => {
  const store = fresh();
  const id = add(store, 'sakam da kupam stan kaj beverli hils', 'SEARCH_REQUESTED', 'det');
  store.markOutcome(id, 'clean');
  assert.equal(buildCorpus(store, { includeNegatives: true }).length, 1,
    'the landed turn is teachable before the veto');

  assert.equal(store.veto(id), true);
  assert.equal(buildCorpus(store, { includeNegatives: true }).length, 0,
    'a refused turn is neither a positive nor an abstain example');
  assert.deepEqual(store.vetoed().map(r => r.id), [id], 'the operator can see what he refused');

  assert.equal(store.clearVeto(id), true);
  assert.equal(store.vetoed().length, 0);
  // A cleared veto is UNLINKED, so the next nightly pass relinks it from the
  // chat's real next move rather than trusting the old reading.
  assert.equal(store.byId(id)!.outcome, null);
  assert.equal(buildCorpus(store, { includeNegatives: true }).length, 0,
    'unlinked rows are not in the corpus until they are linked again');
});

test('clearing a turn that was never vetoed changes nothing', () => {
  const store = fresh();
  const id = add(store, 'zdravo', 'STAY', 'det');
  store.markOutcome(id, 'clean');
  assert.equal(store.clearVeto(id), false);
  assert.equal(store.byId(id)!.outcome, 'clean', 'a linked outcome is not erased by a stray clear');
});
