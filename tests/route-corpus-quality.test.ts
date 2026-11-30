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

/** A teachable row is a REMOTE-tier one by default: the det tier is excluded
 *  from the corpus on purpose (see the two tests at the end), so seeding these
 *  fixtures as det would now test the exclusion instead of the rule in hand. */
function add(store: ClassifyTurnStore, text: string, event: string, tier: 'det' | 'remote' = 'remote', degraded = false): number {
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
  const id = add(store, 'sakam da kupam stan kaj beverli hils', 'SEARCH_REQUESTED');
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

test('a commitment event is never a training label — not even UNKNOWN', () => {
  // THE 2026-11-30 REJECTED ARTIFACT built a VISIT_TIME_PROVIDED class from
  // eleven commitment rows. The store refuses those events at its own door; the
  // corpus is the seam that let them reach the trainer anyway.
  const store = fresh();
  const feeAgreed = add(store, 'DOBRO SE SOGLASUVAM', 'FEE_AGREED');
  const visitTime = add(store, 'VO 6 KE DOJDAM', 'VISIT_TIME_PROVIDED');
  const clean = add(store, 'BARAM TROSODEN', 'SEARCH_REQUESTED');
  for (const id of [feeAgreed, visitTime, clean]) store.markOutcome(id, 'clean');

  const corpus = buildCorpus(store, { includeNegatives: true });
  assert.deepEqual(corpus.map(r => r.event), ['SEARCH_REQUESTED'],
    'only the non-commitment turn may teach');

  // …and a commitment turn that FAILED to land teaches nothing either: it is
  // not an abstain example, because the abstain would be learned on the shape
  // of a consent order.
  const store2 = fresh();
  const failed = add(store2, 'DOBRO SE SOGLASUVAM', 'FEE_AGREED');
  store2.markOutcome(failed, 'repeat');
  assert.equal(buildCorpus(store2, { includeNegatives: true }).length, 0,
    'a commitment turn is dropped before the negative mapping');
});

test('the det tier never enters the learning corpus (it runs before the model)', () => {
  const store = fresh();
  const deterministic = add(store, 'ZDRAVO', 'STAY', 'det');
  const remote = add(store, 'BARAM TROSODEN', 'SEARCH_REQUESTED', 'remote');
  store.markOutcome(deterministic, 'clean');
  store.markOutcome(remote, 'clean');

  assert.deepEqual(buildCorpus(store, { includeNegatives: true }).map(r => r.norm), ['BARAM TROSODEN'],
    'a det verdict describes a turn the route/model tiers are never asked about');
  // A diagnostic may ask for them explicitly; the production callers never do.
  assert.equal(buildCorpus(store, { includeNegatives: true, includeDet: true }).length, 2);
});

test('clearing a turn that was never vetoed changes nothing', () => {
  const store = fresh();
  const id = add(store, 'zdravo', 'STAY');
  store.markOutcome(id, 'clean');
  assert.equal(store.clearVeto(id), false);
  assert.equal(store.byId(id)!.outcome, 'clean', 'a linked outcome is not erased by a stray clear');
});
