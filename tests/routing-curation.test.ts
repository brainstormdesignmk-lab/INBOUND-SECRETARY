// STEP 1 — routing records and the operator's /curate interface.
//
// Contract pinned here:
//   • every client turn creates one routing_interaction; a router prediction
//     is a CANDIDATE row in router_decisions;
//   • an outcome signal (clean/moved/repeat/corrected) NEVER verifies a label;
//   • only operator actions in /curate confirm/reject/correct/retract/defer or
//     batch-apply a rule;
//   • a correction adds a NEW verified row and links the rejected original;
//   • the training-set builder reads ONLY verified rows (no stale fallback);
//   • /curate renders outcome, router, decision, confidence, alternatives and
//     the served answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { Db } from '../src/store/db';
import { RoutingRecordStore, decisionForEvent, isValidVerifiedLabel } from '../src/store/routingRecords';
import { runCurateCommand, formatCandidate } from '../src/tui/curate';
import { loadConfig } from '../src/config';
import { SessionStore } from '../src/fsm/session';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { linkOutcomes } from '../src/scripts/routeCorpus';

function seed(store: RoutingRecordStore, text: string, opts: { router?: 'local' | 'remote'; decision?: string; state?: string; outcome?: string } = {}) {
  const interactionId = store.createInteraction({
    chatId: `chat-${text.slice(0, 8)}`,
    text,
    fsmState: opts.state ?? 'discovery',
    slotSignature: '{"service":"buy"}',
  });
  const decisionId = store.addDecision({
    interactionId,
    router: opts.router ?? 'remote',
    decision: opts.decision ?? 'route_to_event:SEARCH_REQUESTED',
    confidence: 0.82,
    alternatives: [{ label: 'STAY', score: 0.18 }],
    modelVersion: 'test-router',
  });
  store.setServed(interactionId, {
    servedAnswer: 'Еве ги најблиските опции.',
    finalServingDecisionId: decisionId,
    finalServingSource: 'remote_router',
  });
  if (opts.outcome) store.setOutcome(interactionId, opts.outcome);
  return { interactionId, decisionId };
}

test('routing schema: an interaction and its decision start as candidate', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { interactionId, decisionId } = seed(store, 'BARAM DVOСОБЕН');
  const interaction = store.interactionById(interactionId);
  assert.equal(interaction?.servedAnswer, 'Еве ги најблиските опции.');
  assert.equal(interaction?.finalServingSource, 'remote_router');
  const decision = store.decisionById(decisionId);
  assert.equal(decision?.verificationStatus, 'candidate');
  assert.equal(decision?.verifiedLabel, null);
  assert.equal(decision?.confidence, 0.82);
  assert.match(decision?.alternatives ?? '', /STAY/);
});

test('outcome signal NEVER changes verification_status', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { decisionId } = seed(store, 'KOLKU E CENA', { outcome: 'clean' });
  const row = store.decisionById(decisionId);
  assert.equal(row?.verificationStatus, 'candidate', 'clean outcome must not verify a route');
  assert.equal(row?.verifiedLabel, null);
  const candidate = store.candidateById(decisionId);
  assert.equal(candidate?.outcome, 'clean');
});

test('confirm verifies the router own decision and records an event', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { decisionId } = seed(store, 'BARAM STAN');
  assert.equal(store.confirm(decisionId), true);
  const row = store.decisionById(decisionId);
  assert.equal(row?.verificationStatus, 'verified');
  assert.equal(row?.verifiedLabel, 'route_to_event:SEARCH_REQUESTED');
  assert.equal(row?.verifiedBy, 'operator');
  assert.equal(store.events(decisionId)[0]?.action, 'confirm');
  assert.equal(store.confirm(decisionId), false, 'a verified row is not a candidate');
});

test('reject records the reason and leaves no verified label', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { decisionId } = seed(store, 'BARAM STAN');
  assert.equal(store.reject(decisionId, 'wrong_answer'), true);
  const row = store.decisionById(decisionId);
  assert.equal(row?.verificationStatus, 'rejected');
  assert.equal(row?.verifiedLabel, null);
  assert.equal(row?.rejectionReason, 'wrong_answer');
  assert.equal(store.reject(decisionId, 'again'), false);
});

test('correct rejects the original and adds a NEW linked verified row', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { interactionId, decisionId } = seed(store, 'BARAM STAN');
  const res = store.correct(decisionId, 'route_to_event:DETAILS_PROVIDED');
  assert.notEqual(res.newId, decisionId);
  const old = store.decisionById(decisionId);
  const fresh = store.decisionById(res.newId);
  assert.equal(old?.verificationStatus, 'rejected');
  assert.equal(old?.verifiedLabel, null);
  assert.equal(old?.correctedByDecisionId, res.newId);
  assert.equal(fresh?.verificationStatus, 'verified');
  assert.equal(fresh?.verifiedLabel, 'route_to_event:DETAILS_PROVIDED');
  assert.equal(fresh?.interactionId, interactionId);
  const verified = store.recentDecisions(10).filter(r => r.verificationStatus === 'verified');
  assert.equal(verified.length, 1);
});

test('retract withdraws a verified label but keeps the audit row', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { decisionId } = seed(store, 'BARAM STAN');
  store.confirm(decisionId);
  assert.equal(store.retract(decisionId, 'operator_changed_mind'), true);
  const row = store.decisionById(decisionId);
  assert.equal(row?.verificationStatus, 'rejected');
  assert.equal(row?.verifiedLabel, null);
  assert.equal(row?.rejectionReason, 'operator_changed_mind');
  assert.equal(store.events(decisionId)[0]?.action, 'retract');
});

test('defer keeps a candidate out of the pending list until reviewed', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { decisionId } = seed(store, 'BARAM STAN');
  assert.equal(store.defer(decisionId, 'need field context'), true);
  assert.equal(store.decisionById(decisionId)?.verificationStatus, 'candidate');
  assert.ok(store.decisionById(decisionId)?.deferredAt);
  assert.equal(store.candidates(10, false).length, 0);
  assert.equal(store.candidates(10, true).length, 1);
  assert.equal(store.stats().pending, 0);
  assert.equal(store.stats().deferred, 1);
});

test('batch rule applies exact-question label to every candidate and links corrections', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const a = seed(store, 'BARAM STAN', { decision: 'route_to_event:SEARCH_REQUESTED' });
  const b = seed(store, 'BARAM STAN', { decision: 'route_to_event:STAY' });
  const other = seed(store, 'BARAM KUKJA');
  const res = store.applyRule({ label: 'route_to_event:SEARCH_REQUESTED', text: 'baram stan' });
  assert.equal(res.matched, 2);
  assert.equal(res.applied, 2);
  assert.equal(store.decisionById(a.decisionId)?.verificationStatus, 'verified');
  assert.equal(store.decisionById(b.decisionId)?.verificationStatus, 'rejected');
  const bNew = store.decisionById(b.decisionId)?.correctedByDecisionId;
  assert.ok(bNew && bNew !== b.decisionId, 'mismatching candidate gets a new verified row');
  assert.equal(store.decisionById(bNew)?.verifiedLabel, 'route_to_event:SEARCH_REQUESTED');
  assert.equal(store.decisionById(other.decisionId)?.verificationStatus, 'candidate', 'other question unchanged');
  assert.equal(store.rules(5).length, 1);
  assert.equal(store.rules(5)[0]?.appliedCount, 2);
});

test('invalid labels are refused', () => {
  assert.equal(isValidVerifiedLabel('route_to_case:12'), true);
  assert.equal(isValidVerifiedLabel('route_to_event:SEARCH_REQUESTED'), true);
  assert.equal(isValidVerifiedLabel('abstain_unknown'), true);
  assert.equal(isValidVerifiedLabel('abstain_ambiguous'), true);
  assert.equal(isValidVerifiedLabel('SEARCH_REQUESTED'), false);
  assert.equal(isValidVerifiedLabel('route_to_case:0'), false);
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const { decisionId } = seed(store, 'X');
  assert.throws(() => store.correct(decisionId, 'bad-label'), /invalid verified label/);
});

test('the outcome linker attaches the signal to the interaction and never verifies the decision', () => {
  const db = new Db(':memory:');
  const records = new RoutingRecordStore(db);
  const turns = new ClassifyTurnStore(db);
  const { interactionId, decisionId } = seed(records, 'KOLKU E CENA');
  const turnId = turns.insert({
    chatId: 'chat-KOLKU E', state: 'presentation', text: 'KOLKU E CENA',
    norm: 'колку е цена', sig: '{}', sigKey: 'k1', event: 'SEARCH_REQUESTED', tier: 'remote',
  });
  db.db.prepare('UPDATE routing_interactions SET turn_id = ? WHERE id = ?').run(turnId, interactionId);
  const stats = linkOutcomes(db, turns);
  assert.equal(stats.linked, 1);
  assert.ok(records.interactionById(interactionId)?.outcome, 'interaction carries the outcome signal');
  const decision = records.decisionById(decisionId);
  assert.equal(decision?.verificationStatus, 'candidate', 'outcome never verifies a label');
  assert.equal(decision?.verifiedLabel, null);
});

test('/curate listing shows outcome, router, decision, confidence, alternatives and served answer', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  seed(store, 'BARAM STAN', { outcome: 'repeat', decision: 'route_to_event:STAY' });
  const list = runCurateCommand(store, '/curate');
  assert.match(list, /outcome=repeat/);
  assert.match(list, /router=remote/);
  assert.match(list, /decision=route_to_event:STAY/);
  assert.match(list, /conf=0\.82/);
  assert.match(list, /alt: .*STAY/);
  assert.match(list, /served\[remote_router\]:/);
  const row = store.candidates(10)[0]!;
  assert.match(formatCandidate(row), /BARAM STAN/);
});

test('/curate confirm / correct / reject / defer / retract / rule commands dispatch', () => {
  const db = new Db(':memory:');
  const store = new RoutingRecordStore(db);
  const a = seed(store, 'P1');
  const b = seed(store, 'P2');
  const c = seed(store, 'P3');
  const d = seed(store, 'P4');
  seed(store, 'P5');
  assert.match(runCurateCommand(store, `/curate confirm ${a.decisionId}`), /confirmed/);
  assert.match(runCurateCommand(store, `/curate correct ${b.decisionId} abstain_unknown`), /new verified decision/);
  assert.match(runCurateCommand(store, `/curate reject ${c.decisionId} bad_route`), /rejected/);
  assert.match(runCurateCommand(store, `/curate defer ${d.decisionId} later`), /deferred/);
  assert.match(runCurateCommand(store, `/curate show ${a.decisionId}`), /events: confirm/);
  assert.match(runCurateCommand(store, `/curate retract ${a.decisionId} changed`), /retracted/);
  assert.match(runCurateCommand(store, '/curate rule abstain_ambiguous P5'), /matched=1/);
  assert.match(runCurateCommand(store, '/curate rules'), /abstain_ambiguous/);
  assert.match(runCurateCommand(store, '/curate correct 99999 route_to_event:STAY'), /ERROR/);
});

test('a real handler turn writes a candidate routing interaction and a served answer', async () => {
  const cfg = loadConfig({ routesMode: 'off' });
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async () => { /* sink */ } });
  const properties = {
    getAll: async () => [],
    getById: async () => undefined,
    getByEb: async () => undefined,
    getAllEbs: async () => new Set<number>(),
    healthy: true,
  } as unknown as PropertyService;
  const routingRecords = new RoutingRecordStore(db);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: {
      deterministicClassify: async () => undefined,
      classify: async () => ({ event: { type: 'DETAILS_PROVIDED' }, offensive: false, offenseLevel: 0, tier: 'remote' }),
    } as never,
    responder: new Responder({ complete: async () => 'ok' } as never, cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
    classifyTurns: new ClassifyTurnStore(db),
    routingRecords,
  });
  await handler.handle('test', 'curate-chat', 'QWE RTY');
  const rows = routingRecords.candidates(10);
  assert.equal(rows.length, 1, 'one candidate decision from the remote classifier');
  const row = rows[0]!;
  assert.equal(row.router, 'remote');
  assert.equal(row.decision, decisionForEvent('DETAILS_PROVIDED'));
  assert.equal(row.outcome, null);
  assert.equal(row.verificationStatus, 'candidate');
  assert.ok(row.servedAnswer && row.servedAnswer.length > 0, 'served answer recorded at sendRaw');
  assert.equal(row.finalServingSource, 'remote_router');
});

test('training-set builder merges class tables and ONLY verified router_decisions (no stale fallback)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'curate-train-'));
  const dbPath = path.join(dir, 'router.db');
  const db = new Db(dbPath);
  const store = new RoutingRecordStore(db);
  const good = seed(store, 'BARAM DVOСОБЕН СТАН');
  store.confirm(good.decisionId);
  const pending = seed(store, 'BARAM KUKJA');
  const bad = seed(store, 'BARAM PLAC');
  store.reject(bad.decisionId, 'wrong');
  const corrected = seed(store, 'KOLKU E CENA');
  store.correct(corrected.decisionId, 'route_to_event:PRICE_ASK');
  db.close();

  execFileSync('npx', ['tsx', 'scripts/build-class-table-training-set.ts', '--db', dbPath, '--out', dir], {
    cwd: process.cwd(), encoding: 'utf8', timeout: 120_000,
  });
  const rows = fs.readFileSync(path.join(dir, 'class-table-training-set.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map(l => JSON.parse(l) as Record<string, unknown>);
  // Contract changed with the class-table work: the builder now merges the four
  // sources (class tables, verified routing examples, verified case aliases,
  // operator corrections) instead of emitting verified router rows alone. The
  // verified-row slice must still contain ONLY confirmed/corrected decisions —
  // a candidate or rejected row must never become training data.
  const verifiedRows = rows.filter(r => r.source === 'verified_routing_example');
  assert.equal(verifiedRows.length, 2, 'one confirmed + one corrected verified row');
  assert.ok(verifiedRows.every(r => r.verified_label === 'route_to_event:SEARCH_REQUESTED' || r.verified_label === 'route_to_event:PRICE_ASK'));
  assert.ok(rows.some(r => r.source === 'class_table'), 'class table examples included');
  assert.ok(rows.some(r => r.source === 'operator_correction'), 'operator corrections included');
  assert.ok(verifiedRows.some(r => r.text === 'BARAM DVOСОБЕН СТАН'), 'confirmed question included');
  assert.ok(verifiedRows.some(r => r.text === 'KOLKU E CENA'), 'corrected question included with its new label');
  assert.ok(!rows.some(r => r.text === 'BARAM KUKJA'), 'candidate is not training data');
  assert.ok(!rows.some(r => r.text === 'BARAM PLAC'), 'rejected is not positive training data');
  const report = fs.readFileSync(path.join(dir, 'class-table-training-set-report.md'), 'utf8');
  assert.match(report, /class-table-training-set\.jsonl/);
  assert.match(report, /verified_routing_example/);
  assert.match(report, /Candidate backlog \(not in training\): 1/);
  // Two rejected rows: the explicitly rejected one + the rejected original of
  // the correction (the corrected row is the verified positive).
  assert.match(report, /Rejected decisions \(audit\/negatives, not in training\): 2/);
  assert.match(report, /New classes present: yes/);
});
