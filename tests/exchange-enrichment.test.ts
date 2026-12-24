// V1 class-level enrichment + LLM-free serving + trace visibility.
//
// The forensic fixture is a VACUUM INTO snapshot of data/tui.db (rows 662/665
// and their linked routing/classifier/enrichment records). Each test opens its
// own temp copy and clears ONLY the new learning tables so the checks start
// from a fresh, reproducible state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, pushHistory } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { EnrichmentStore } from '../src/store/enrichment';
import { RoutingRecordStore } from '../src/store/routingRecords';
import { BankStore } from '../src/store/bank';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';
import { setLearnedBank } from '../src/data/responseBank';
import { ExchangeEnrichmentService } from '../src/learning/exchangeEnrichment';
import { selectClassReplayTests } from '../src/scripts/routeCorpus';
import {
  exchangeTraceByChatLogId, formatTraceCompact, formatTraceDetail,
  exchangeTraceByEnrichmentId,
} from '../src/learning/exchangeTrace';


function findProjectRoot(from: string): string {
  let dir = from;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'src', 'bank', 'run.ts'))) return dir;
    const parent = path.resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`cannot find project root from ${from}`);
}
const ROOT = findProjectRoot(__dirname);
const FIXTURE = path.join(ROOT, 'data', 'tui.db');
const EX1_USER = 'МА НЕМОЈ МОЛИМ ТЕ';
const EX1_REPLY = 'Разбирам дека Ви е тешко да се согласите со условите. Сепак, ова е единствениот начин преку кој можеме да организираме посета на овој стан. Дали сакате да разгледаме некоја друга опција или да останеме во контакт за понатамошни прашања?';
const EX2_USER = 'ИНТЕРЕСЕН ВИ Е КОНЦЕПТОВ ЗА РАБОТА';
const EX2_REPLY = 'Многу ми е драго што Ви се допаѓа нашиот пристап. Јас сум тука за да Ви помогнам да заштедите значително при купувањето. Бидејќи купувачите кај нас не плаќаат провизија, единствениот трошок е симболични 500 денари (10 евра) за организација на посетата. Дали се согласувате со овој услов за да можеме да продолжиме?';

setLearnedBank({
  variants: () => [], addVariant: () => false, addExample: () => false,
  metric: () => {}, retrieve: () => undefined,
} as any);

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('LLM must not be called on the LLM-free path'); }
}
class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://feed-not-used'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  get healthy(): boolean { return true; }
}

/** VACUUM INTO gives a consistent single-file snapshot of the WAL-mode fixture. */
function copyFixtureDb(): { dir: string; dbPath: string; db: Db } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exchange-enrich-'));
  const dbPath = path.join(dir, 'fixture.db');
  const src = new Database(FIXTURE, { readonly: true, fileMustExist: true });
  try { src.exec(`VACUUM INTO '${dbPath.replace(/'/g, "''")}'`); } finally { src.close(); }
  const db = new Db(dbPath);
  clearLearning(db);
  return { dir, dbPath, db };
}

function clearLearning(db: Db): void {
  db.db.exec(`
    DELETE FROM exchange_learnings;
    DELETE FROM class_replay_tests;
    DELETE FROM class_examples;
    DELETE FROM conversation_classes;
    DELETE FROM bank_variants WHERE key LIKE 'class.%';
    DELETE FROM bank_examples WHERE key LIKE 'class.%';
    DELETE FROM meta WHERE key IN ('exchange.classifier.last_run', 'exchange.worker.last_run', 'exchange.worker.last_run_at');
    UPDATE enrichment_queue SET enriched = 0, review_status = 'pending', review_reason = NULL, review_key = NULL, bank_key = CASE WHEN id IN (1231,1233) THEN NULL ELSE bank_key END WHERE id IN (1231,1233);
  `);
}

function cleanup(dir: string): void { fs.rmSync(dir, { recursive: true, force: true }); }

function makeHandler(db: Db, chatId: string, slotSetup: (s: ReturnType<typeof freshSession>) => void = () => {}) {
  const sessions = new SessionStore(db);
  const bank = new BankStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const props = new FakeProps([]);
  const llm = new FailingLlm();
  const handler = new InboundHandler({
    cfg, db, sessions, bank,
    classifier: new Classifier(llm, cfg, props),
    responder: new Responder(llm, cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: undefined,
    enrichment: new EnrichmentStore(db),
    routingRecords: new RoutingRecordStore(db),
  });
  const s = freshSession('test', chatId);
  slotSetup(s);
  sessions.set(s);
  return { handler, sessions, sent, chatId };
}

test('forensic trace for chat_log 662/665: remote timeout, degraded STAY, no remote label, Groq answer, pending enrichment', () => {
  const { dir, db } = copyFixtureDb();
  try {
    const t = exchangeTraceByChatLogId(db, 662)!;
    assert.ok(t, 'trace 662 exists');
    assert.equal(t.routing.layer, 'fallback');
    assert.equal(t.routing.selectedLabel, 'STAY');
    assert.equal(t.routing.status, 'timeout');
    assert.equal(t.routing.degraded, true);
    assert.equal(t.routing.proposedLabel, null, 'timeout produced no remote label');
    assert.equal(t.routing.provider, 'not recorded');
    assert.equal(t.routing.model, 'remote_classifier');
    assert.equal(t.routing.durationMs, 8058);
    assert.equal(t.answer.source, 'groq');
    assert.equal(t.enrichment.status, 'pending');
    assert.deepEqual(t.sourceIds, {
      chatLogId: 662, enrichmentQueueId: 1231, routingInteractionId: 78,
      routerDecisionId: 40, classifyTurnId: 407,
    });
    const compact = formatTraceCompact(t);
    for (const needle of ['ROUTING', 'layer: fallback', 'selected: STAY', 'result: timeout', 'degraded: yes',
      'remote proposed: none', 'model: remote_classifier', 'ANSWER GENERATION', 'source/provider: groq',
      'ENRICHMENT', 'status: pending']) {
      assert.ok(compact.includes(needle), `compact trace must include ${needle}`);
    }
    assert.ok(!/routing[\s\S]{0,200}provider\/?[^:]*: groq/i.test(compact.split('ANSWER GENERATION')[0]!), 'Groq is never shown as the router');
    const detail = formatTraceDetail(t);
    assert.ok(detail.includes('source records: classify_turns=407'));
    assert.ok(detail.includes('routing_interactions=78 · router_decisions=40'));
    assert.ok(detail.includes('source records: chat_log=662'));
    assert.ok(detail.includes('queue=1231'));
    // second forensic example
    const t2 = exchangeTraceByChatLogId(db, 665)!;
    assert.equal(t2.routing.status, 'timeout');
    assert.equal(t2.routing.selectedLabel, 'STAY');
    assert.equal(t2.answer.source, 'groq');
    assert.equal(t2.enrichment.status, 'pending');
    assert.equal(t2.sourceIds.enrichmentQueueId, 1233);
    assert.equal(t2.sourceIds.routingInteractionId, 81);
    assert.equal(t2.sourceIds.classifyTurnId, 410);
    assert.equal(t2.sourceIds.routerDecisionId, 43);
  } finally { db.close(); cleanup(dir); }
});

test('LEARN_EXCHANGE example 1: active class, reusable answer, labelled example, variants, confusions, provenance, no fabricated consent, idempotent', () => {
  const { dir, db } = copyFixtureDb();
  try {
    const svc = new ExchangeEnrichmentService({ db });
    const r = svc.learnByEnrichmentId(1231, { mode: 'operator' });
    assert.equal(r.ok, true);
    assert.equal(r.status, 'active');
    assert.equal(r.idempotent, false);
    assert.equal(r.class, 'fee-resistance');
    assert.equal(r.subclass, 'viewing-fee-condition');
    assert.equal(r.answerKey, 'class.fee-resistance.viewing-fee-condition');
    assert.deepEqual(r.sourceRecordIds, {
      chatLogId: 662, answerMessageId: 662, enrichmentQueueId: 1231,
      routingInteractionId: 78, routerDecisionId: 40, classifyTurnId: 407,
    });
    assert.equal(r.counts?.stored, 1);
    assert.equal(r.counts?.active, 1);
    const cc = db.db.prepare("SELECT * FROM conversation_classes WHERE class='fee-resistance' AND subclass='viewing-fee-condition'").get() as any;
    assert.equal(cc.status, 'active');
    assert.equal(cc.llm_free_eligible, 1);
    assert.equal(cc.canonical_answer_key, 'class.fee-resistance.viewing-fee-condition');
    assert.equal(cc.canonical_answer, EX1_REPLY);
    const prov = JSON.parse(cc.provenance);
    assert.equal(prov.sourceRecordIds.chatLogId, 662);
    assert.equal(prov.sourceRecordIds.enrichmentQueueId, 1231);
    const variants = db.db.prepare("SELECT key,text,lifecycle,source,note FROM bank_variants WHERE key='class.fee-resistance.viewing-fee-condition'").all() as any[];
    assert.equal(variants.length, 1);
    assert.equal(variants[0].text, EX1_REPLY);
    assert.equal(variants[0].lifecycle, 'active');
    assert.equal(variants[0].source, 'exchange-learn:client-1@eishc:662');
    assert.equal(JSON.parse(variants[0].note).routingInteractionId, 78);
    const example = db.db.prepare("SELECT * FROM bank_examples WHERE key='class.fee-resistance.viewing-fee-condition' AND msg=?").get(EX1_USER) as any;
    assert.ok(example, 'customer phrase stored in bank_examples under class key');
    const original = db.db.prepare("SELECT * FROM class_examples WHERE class='fee-resistance' AND kind='original'").get() as any;
    assert.equal(original.text, EX1_USER);
    assert.equal(original.expected_label, 'route_to_class:fee-resistance');
    assert.equal(original.validated, 1);
    assert.equal(original.label_confidence, 'operator_validated');
    const op = JSON.parse(original.provenance);
    assert.equal(op.historicalClassifier.usedAsLabel, false, 'degraded STAY classifier never used as label');
    assert.equal(op.historicalClassifier.degraded, true);
    assert.equal(op.sourceRecordIds.classifyTurnId, 407);
    assert.ok(!db.db.prepare("SELECT 1 FROM class_examples WHERE expected_label LIKE '%STAY%' OR expected_class='STAY'").get(), 'no STAY training label');
    const paraphrases = db.db.prepare("SELECT * FROM class_examples WHERE class='fee-resistance' AND kind='paraphrase'").all() as any[];
    assert.ok(paraphrases.length >= 2);
    for (const p of paraphrases) assert.equal(p.validated, 0, 'generated paraphrases are candidates, not trusted labels');
    for (const cls of ['fee-acceptance', 'fee-explanation', 'commission-resistance', 'fee-hesitation', 'conversation-close', 'fee-practice-disapproval', 'property-interest', 'agency-concept-approval']) {
      const c = db.db.prepare("SELECT * FROM class_examples WHERE kind='confusion' AND expected_class=? AND class='fee-resistance'").get(cls) as any;
      assert.ok(c, `confusion negative for ${cls}`);
      assert.equal(c.expected_label, `route_to_class:${cls}`);
      assert.equal(c.validated, 1);
    }
    const ctxNeg = db.db.prepare("SELECT * FROM class_examples WHERE kind='context_negative' AND class='fee-resistance'").get() as any;
    assert.ok(ctxNeg);
    assert.equal(ctxNeg.expected_label, 'abstain_unresolved');
    const tests = db.db.prepare("SELECT * FROM class_replay_tests WHERE class='fee-resistance'").all() as any[];
    assert.ok(tests.some(t => t.kind === 'original' && t.input_text === EX1_USER));
    assert.ok(tests.some(t => t.kind === 'context_negative' && t.expected_label === 'abstain_unresolved'));
    assert.ok(tests.some(t => t.kind === 'confusion'));
    const learning = db.db.prepare('SELECT * FROM exchange_learnings WHERE id=?').get(r.learningId) as any;
    assert.equal(learning.status, 'active');
    assert.equal(learning.chat_id, 'client-1@eishc');
    assert.equal(learning.inbound_message_id, 662);
    assert.equal(learning.enrichment_queue_id, 1231);
    assert.equal((db.db.prepare('SELECT enriched FROM enrichment_queue WHERE id=1231').get() as any).enriched, 1);
    assert.ok(r.steps!.some(s => s.includes('answer stored')));
    assert.ok(r.steps!.some(s => s.includes('enrichment active')));
    // No fabricated consent / commitment in stored answer or state.
    assert.ok(!/(?:се\s+согласивте|ве\s+очекувам|ќе\s+платите)/iu.test(EX1_REPLY));
    assert.equal(r.replay?.passed ?? svc.replayClassTests().passed > 0, true);
    const before = db.db.prepare(`SELECT
      (SELECT COUNT(*) FROM class_examples) ce, (SELECT COUNT(*) FROM class_replay_tests) rt,
      (SELECT COUNT(*) FROM bank_variants WHERE key LIKE 'class.%') bv,
      (SELECT COUNT(*) FROM bank_examples WHERE key LIKE 'class.%') be,
      (SELECT COUNT(*) FROM conversation_classes) cc,
      (SELECT COUNT(*) FROM exchange_learnings) el`).get() as any;
    const r2 = svc.learnByEnrichmentId(1231, { mode: 'operator' });
    assert.equal(r2.idempotent, true);
    assert.equal(r2.status, 'active');
    assert.equal(r2.learningId, r.learningId);
    const after = db.db.prepare(`SELECT
      (SELECT COUNT(*) FROM class_examples) ce, (SELECT COUNT(*) FROM class_replay_tests) rt,
      (SELECT COUNT(*) FROM bank_variants WHERE key LIKE 'class.%') bv,
      (SELECT COUNT(*) FROM bank_examples WHERE key LIKE 'class.%') be,
      (SELECT COUNT(*) FROM conversation_classes) cc,
      (SELECT COUNT(*) FROM exchange_learnings) el`).get() as any;
    assert.deepEqual(after, before, 'second press creates no duplicates');
    const t = exchangeTraceByChatLogId(db, 662)!;
    assert.equal(t.enrichment.status, 'active');
    assert.equal(t.enrichment.classInfo?.class, 'fee-resistance');
    assert.equal(t.enrichment.classInfo?.subclass, 'viewing-fee-condition');
    assert.equal(t.enrichment.classInfo?.active, true);
    assert.equal(t.enrichment.classInfo?.llmFreeEligible, true);
    assert.equal(formatTraceDetail(t).includes('LLM-free eligible: yes · active: yes'), true);
    assert.equal(t.enrichment.reason, 'operator-selected exchange; independent validation passed; active for LLM-free serving');
  } finally { db.close(); cleanup(dir); }
});

test('LEARN_EXCHANGE example 2: positive agency-concept class stored/active with provenance', () => {
  const { dir, db } = copyFixtureDb();
  try {
    const svc = new ExchangeEnrichmentService({ db });
    const r = svc.learnByEnrichmentId(1233, { mode: 'operator' });
    assert.equal(r.ok, true);
    assert.equal(r.status, 'active');
    assert.equal(r.class, 'agency-concept-approval');
    assert.equal(r.subclass, 'positive-concept');
    assert.equal(r.answerKey, 'class.agency-concept-approval.positive-concept');
    assert.deepEqual(r.sourceRecordIds, {
      chatLogId: 665, answerMessageId: 665, enrichmentQueueId: 1233,
      routingInteractionId: 81, routerDecisionId: 43, classifyTurnId: 410,
    });
    const v = db.db.prepare("SELECT text, lifecycle FROM bank_variants WHERE key='class.agency-concept-approval.positive-concept'").get() as any;
    assert.equal(v.text, EX2_REPLY);
    assert.equal(v.lifecycle, 'active');
    const ex = db.db.prepare("SELECT * FROM class_examples WHERE class='agency-concept-approval' AND kind='original'").get() as any;
    assert.equal(ex.text, EX2_USER);
    assert.equal(ex.expected_label, 'route_to_class:agency-concept-approval');
    assert.equal(JSON.parse(ex.provenance).sourceRecordIds.chatLogId, 665);
    const t = exchangeTraceByEnrichmentId(db, 1233)!;
    assert.equal(t.enrichment.status, 'active');
    assert.equal(t.enrichment.classInfo?.class, 'agency-concept-approval');
    assert.equal(t.enrichment.classInfo?.active, true);
    const replay = svc.replayClassTests();
    assert.equal(replay.failed.length, 0);
    assert.ok(replay.passed >= 17);
  } finally { db.close(); cleanup(dir); }
});

test('automatic live path: valid activates; invalid answer, invalid state change, ambiguity and unresolved stay non-active', () => {
  {
    const { dir, db } = copyFixtureDb();
    try {
      const svc = new ExchangeEnrichmentService({ db });
      const ok = svc.learnExchange('client-1@eishc', 662, 662, { mode: 'auto' });
      assert.equal(ok.status, 'active', 'valid automatic exchange becomes active after independent checks');
      assert.equal(ok.class, 'fee-resistance');
    } finally { db.close(); cleanup(dir); }
  }
  {
    const { dir, db } = copyFixtureDb();
    try {
      db.db.prepare('UPDATE chat_log SET reply_text=? WHERE id=662').run(
        'Да, се согласувам, ќе платите провизија и закажано е. Дали сте задоволни со условите?');
      const svc = new ExchangeEnrichmentService({ db });
      const r = svc.learnExchange('client-1@eishc', 662, 662, { mode: 'auto' });
      assert.equal(r.status, 'rejected');
      assert.equal(r.ok, false);
      assert.ok(r.reason && r.reason.length > 0);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM conversation_classes WHERE status='active'").get() as any).n, 0);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM bank_variants WHERE key LIKE 'class.%'").get() as any).n, 0);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM class_examples").get() as any).n, 0);
      assert.equal((db.db.prepare('SELECT status FROM exchange_learnings LIMIT 1').get() as any).status, 'rejected');
    } finally { db.close(); cleanup(dir); }
  }
  {
    const { dir, db } = copyFixtureDb();
    try {
      db.db.prepare("UPDATE chat_log SET state_after='presentation' WHERE id=662").run();
      const svc = new ExchangeEnrichmentService({ db });
      const r = svc.learnExchange('client-1@eishc', 662, 662, { mode: 'auto' });
      assert.equal(r.status, 'rejected');
      assert.match(r.reason ?? '', /invalid state change/);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM conversation_classes WHERE status='active'").get() as any).n, 0);
    } finally { db.close(); cleanup(dir); }
  }
  {
    const { dir, db } = copyFixtureDb();
    try {
      const now = Date.now();
      const text = 'НЕ САКАМ ДА ПЛАЌАМ ЗА ПОСЕТА, НЕ МИ СЕ ДОПАЃА ВАШИОТ ПРИСТАП';
      db.db.prepare(`INSERT INTO chat_log (id, chat_id, at, state_before, state_after, source, user_text, reply_text)
        VALUES (9001, 'ambiguous-chat', ?, 'closing', 'closing', 'groq', ?, ?)`).run(now, text, EX1_REPLY);
      const svc = new ExchangeEnrichmentService({ db });
      const r = svc.learnExchange('ambiguous-chat', 9001, 9001, { mode: 'auto' });
      assert.equal(r.status, 'candidate');
      assert.match(r.reason ?? '', /ambiguous/i);
      assert.equal(r.class, undefined, 'ambiguity never forces a class');
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM conversation_classes WHERE status='active'").get() as any).n, 0);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM class_examples").get() as any).n, 0);
    } finally { db.close(); cleanup(dir); }
  }
  {
    const { dir, db } = copyFixtureDb();
    try {
      const now = Date.now();
      db.db.prepare(`INSERT INTO chat_log (id, chat_id, at, state_before, state_after, source, user_text, reply_text)
        VALUES (9002, 'unknown-chat', ?, 'closing', 'closing', 'groq', 'АБВГД ШТО Е ОВА НЕШТО', ?)`).run(now, EX1_REPLY);
      const svc = new ExchangeEnrichmentService({ db });
      const r = svc.learnExchange('unknown-chat', 9002, 9002, { mode: 'auto' });
      assert.equal(r.status, 'candidate', 'no valid class becomes a candidate, not active');
      assert.equal(r.class, 'unclassified');
      assert.ok(r.subclass?.startsWith('candidate-'));
      const cc = db.db.prepare("SELECT status, llm_free_eligible FROM conversation_classes WHERE class='unclassified'").get() as any;
      assert.equal(cc.status, 'candidate');
      assert.equal(cc.llm_free_eligible, 0);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM class_examples WHERE validated=1 AND class='unclassified'").get() as any).n, 0);
    } finally { db.close(); cleanup(dir); }
  }
});

test('LLM-free serving: learned class answer serves with FailingLlm, keeps state/consent untouched; ambiguous/unvalidated falls back', async () => {
  const { dir, db } = copyFixtureDb();
  try {
    const svc = new ExchangeEnrichmentService({ db });
    const learned = svc.learnByEnrichmentId(1231, { mode: 'operator' });
    assert.equal(learned.status, 'active');
    const h = makeHandler(db, 'llm-free-chat', s => {
      s.state = 'closing';
      s.slots = { service: 'buy', feeDisclosed: true, viewingFeeAgreed: false, feeRejections: 0 } as any;
      pushHistory(s, { role: 'assistant', text: 'Имам добра вест: купувачите не плаќаат провизија, само 500 денари (10 евра) за посета. Дали се согласувате со овој услов?' }, cfg.maxHistory);
    });
    await h.handler.handle('test', h.chatId, EX1_USER);
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0], EX1_REPLY, 'canonical active class answer served without an LLM');
    const s = h.sessions.get(h.chatId)!;
    assert.equal(s.state, 'closing', 'state unchanged');
    assert.equal(s.slots.viewingFeeAgreed, false, 'no fee consent fabricated');
    assert.equal(s.slots.feeRejections, 0, 'frozen fee protocol ladder untouched');
    assert.equal(s.history[s.history.length - 1]!.text, EX1_REPLY);
    const ri = db.db.prepare("SELECT * FROM routing_interactions WHERE chat_id=? ORDER BY id DESC LIMIT 1").get(h.chatId) as any;
    assert.ok(ri);
    assert.equal(ri.final_serving_source, 'class_answer');
    const cl = db.db.prepare("SELECT * FROM chat_log WHERE chat_id=? ORDER BY id DESC LIMIT 1").get(h.chatId) as any;
    assert.equal(cl.source, 'class_answer');
    assert.equal(cl.user_text, EX1_USER);
    // Same phrase outside fee context (presentation, no fee history) must NOT serve the fee class.
    const h2 = makeHandler(db, 'llm-free-plain', s => {
      s.state = 'presentation';
      s.slots = { service: 'buy' } as any;
    });
    await h2.handler.handle('test', h2.chatId, EX1_USER);
    assert.notEqual(h2.sent[0], EX1_REPLY, 'context-negative phrase does not use the fee class answer');
    // An unresolved valid class (NEZNAM has no active answer) falls back to normal path.
    const h3 = makeHandler(db, 'llm-free-other', s => {
      s.state = 'closing';
      s.slots = { service: 'buy', feeDisclosed: true, viewingFeeAgreed: false, feeRejections: 0 } as any;
      pushHistory(s, { role: 'assistant', text: 'Само 500 денари (10 евра) за посета. Дали се согласувате?' }, cfg.maxHistory);
    });
    await h3.handler.handle('test', h3.chatId, 'НЕЗНАМ');
    assert.notEqual(h3.sent[0], EX1_REPLY);
    assert.equal(h3.sessions.get(h3.chatId)!.slots.viewingFeeAgreed, false);
    // Example 2 learned answer also serves LLM-free in closing context.
    const learned2 = svc.learnByEnrichmentId(1233, { mode: 'operator' });
    assert.equal(learned2.status, 'active');
    const h4 = makeHandler(db, 'llm-free-concept', s => {
      s.state = 'closing';
      s.slots = { service: 'buy', feeDisclosed: true, viewingFeeAgreed: false, feeRejections: 0 } as any;
      pushHistory(s, { role: 'assistant', text: 'Купувачите не плаќаат провизија; 500 денари (10 евра) за посета. Дали се согласувате?' }, cfg.maxHistory);
    });
    await h4.handler.handle('test', h4.chatId, EX2_USER);
    assert.equal(h4.sent[0], EX2_REPLY);
    assert.equal(h4.sessions.get(h4.chatId)!.slots.viewingFeeAgreed, false);
  } finally { db.close(); cleanup(dir); }
});

test('rollback deactivates the class without touching existing routing/fee behaviour', () => {
  const { dir, db } = copyFixtureDb();
  try {
    const svc = new ExchangeEnrichmentService({ db });
    const learned = svc.learnByEnrichmentId(1231, { mode: 'operator' });
    assert.equal(learned.status, 'active');
    const rb = svc.rollbackLearning(learned.learningId!);
    assert.equal(rb.ok, true);
    const cc = db.db.prepare("SELECT status, llm_free_eligible FROM conversation_classes WHERE class='fee-resistance'").get() as any;
    assert.equal(cc.status, 'rolled_back');
    assert.equal(cc.llm_free_eligible, 0);
    assert.equal((db.db.prepare("SELECT COUNT(*) n FROM bank_variants WHERE key LIKE 'class.fee-resistance.%' AND lifecycle='active'").get() as any).n, 0);
    const t = exchangeTraceByChatLogId(db, 662)!;
    assert.equal(t.enrichment.classInfo?.active, false);
    assert.notEqual(t.enrichment.status, 'active');
    const sess = freshSession('test', 'rb-chat');
    sess.state = 'closing';
    sess.slots = { service: 'buy', feeDisclosed: true, viewingFeeAgreed: false, feeRejections: 0 } as any;
    pushHistory(sess, { role: 'assistant', text: 'Само 500 денари (10 евра) за посета. Дали се согласувате?' }, cfg.maxHistory);
    assert.equal(svc.serveClassAnswer(sess, EX1_USER), undefined, 'rolled back class is not served');
  } finally { db.close(); cleanup(dir); }
});

test('trace distinguishes remote success, override, local, deterministic, invalid and keeps router separate from answer provider', () => {
  const { dir, db } = copyFixtureDb();
  try {
    const now = Date.now();
    const insert = (id: number, opt: {
      tier: string; event: string; provider: string | null; latency: number | null;
      degraded: number; router: string; decision: string | null; confidence: number | null;
      alternatives: string | null; rejection: string | null; finalSource: string | null;
      verification?: string;
    }): void => {
      const chatId = `syn-${id}`, text = `syn text ${id}`, reply = `syn reply ${id}`;
      db.db.prepare(`INSERT INTO chat_log (id, chat_id, at, state_before, state_after, source, user_text, reply_text)
        VALUES (?, ?, ?, 'closing', 'closing', 'groq', ?, ?)`).run(id, chatId, now + id, text, reply);
      db.db.prepare(`INSERT INTO routing_interactions
        (id, chat_id, turn_id, text, normalized_text, fsm_state, slot_signature, served_answer,
         final_serving_decision_id, final_serving_source, outcome, created_at)
        VALUES (?, ?, ?, ?, ?, 'closing', '{}', ?, ?, ?, 'clean', ?)`)
        .run(id, chatId, id, text, text, reply, id, opt.finalSource, now + id);
      db.db.prepare(`INSERT INTO router_decisions
        (id, interaction_id, router, decision, confidence, alternatives, verification_status,
         rejection_reason, model_version, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'remote_classifier', ?)`)
        .run(id, id, opt.router, opt.decision, opt.confidence, opt.alternatives,
          opt.verification ?? 'candidate', opt.rejection, now + id);
      db.db.prepare(`INSERT INTO classify_turns
        (id, chat_id, state, text, norm, sig, sig_key, event, tier, provider, latency_ms, attempts, degraded, outcome, created_at)
        VALUES (?, ?, 'closing', ?, ?, '{}', 'syn', ?, ?, ?, ?, 1, ?, 'clean', ?)`)
        .run(id, chatId, text, text, opt.event, opt.tier, opt.provider, opt.latency, opt.degraded, now + id);
    };
    // 9101 remote success
    insert(9101, { tier: 'remote', event: 'VISIT_INTEREST', provider: 'gemini', latency: 120, degraded: 0,
      router: 'remote', decision: 'route_to_event:VISIT_INTEREST', confidence: 0.91,
      alternatives: JSON.stringify([{ label: 'STAY', score: 0.05 }]), rejection: null,
      finalSource: 'remote_router', verification: 'candidate' });
    // 9102 remote proposed class label overridden by action handler
    insert(9102, { tier: 'remote', event: 'VISIT_INTEREST', provider: 'gemini', latency: 140, degraded: 0,
      router: 'remote', decision: 'route_to_class:fee-resistance', confidence: 0.88,
      alternatives: null, rejection: 'policy guard overrode remote label',
      finalSource: 'action_handler', verification: 'candidate' });
    // 9103 remote invalid/unusable result
    insert(9103, { tier: 'remote', event: 'STAY', provider: 'gemini', latency: 150, degraded: 0,
      router: 'remote', decision: '', confidence: null, alternatives: null,
      rejection: 'invalid decision string', finalSource: 'remote_router' });
    // 9104 local classifier
    insert(9104, { tier: 'local', event: 'STAY', provider: 'local_model', latency: 12, degraded: 0,
      router: 'local', decision: 'route_to_event:STAY', confidence: 0.77,
      alternatives: null, rejection: null, finalSource: 'local_router' });
    // 9105 deterministic
    insert(9105, { tier: 'det', event: 'STAY', provider: null, latency: 1, degraded: 0,
      router: 'deterministic', decision: 'route_to_event:STAY', confidence: null,
      alternatives: null, rejection: null, finalSource: 'action_handler' });

    const remote = exchangeTraceByChatLogId(db, 9101)!;
    assert.equal(remote.routing.layer, 'remote');
    assert.equal(remote.routing.status, 'success');
    assert.equal(remote.routing.proposedLabel, 'route_to_event:VISIT_INTEREST');
    assert.equal(remote.routing.selectedLabel, 'VISIT_INTEREST');
    assert.equal(remote.routing.provider, 'gemini');
    assert.equal(remote.routing.model, 'remote_classifier');
    assert.equal(remote.routing.confidence, '0.91');
    assert.match(remote.routing.alternatives, /STAY/);
    assert.match(remote.routing.reason, /final selected label VISIT_INTEREST matches/);
    assert.equal(remote.answer.source, 'groq', 'answer provider is separate from router provider');
    const detail = formatTraceDetail(remote);
    assert.ok(detail.includes('provider: gemini'));
    assert.ok(detail.includes('source/provider: groq'));

    const override = exchangeTraceByChatLogId(db, 9102)!;
    assert.equal(override.routing.proposedLabel, 'route_to_class:fee-resistance');
    assert.equal(override.routing.selectedLabel, 'VISIT_INTEREST');
    assert.equal(override.routing.layer, 'deterministic');
    assert.match(override.routing.reason, /differs/);
    assert.match(override.routing.reason, /policy guard overrode remote label/);
    assert.match(override.routing.reason, /final serving source action_handler/);
    assert.ok(formatTraceCompact(override).includes('remote proposed'));

    const invalid = exchangeTraceByChatLogId(db, 9103)!;
    assert.equal(invalid.routing.layer, 'fallback');
    assert.equal(invalid.routing.status, 'invalid');
    assert.equal(invalid.routing.proposedLabel, null, 'invalid result never shown as a remote label');
    assert.equal(invalid.routing.selectedLabel, 'STAY');

    const local = exchangeTraceByChatLogId(db, 9104)!;
    assert.equal(local.routing.layer, 'local');
    assert.equal(local.routing.status, 'success');
    assert.equal(local.routing.provider, 'local_model');
    assert.equal(local.routing.selectedLabel, 'STAY');

    const det = exchangeTraceByChatLogId(db, 9105)!;
    assert.equal(det.routing.layer, 'deterministic');
    assert.equal(det.routing.status, 'success');
    assert.equal(det.routing.provider, 'not applicable');
    assert.equal(det.routing.degraded, false);
    assert.equal(det.routing.proposedLabel, null);
  } finally { db.close(); cleanup(dir); }
});

test('training export uses route_to_class namespace, validated active rows only, marks next batch, and classifier batch never auto-promotes', () => {
  const { dir, dbPath, db } = copyFixtureDb();
  try {
    const svc = new ExchangeEnrichmentService({ db });
    assert.equal(svc.learnByEnrichmentId(1231, { mode: 'operator' }).status, 'active');
    assert.equal(svc.learnByEnrichmentId(1233, { mode: 'operator' }).status, 'active');
    const outDir = path.join(dir, 'training');
    const build = spawnSync('npx', ['tsx', 'scripts/build-class-table-training-set.ts', '--db', dbPath, '--out', outDir], { encoding: 'utf8', cwd: ROOT });
    assert.equal(build.status, 0, build.stderr || build.stdout);
    const jsonlPath = path.join(outDir, 'class-table-training-set.jsonl');
    const rows = fs.readFileSync(jsonlPath, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    const enriched = rows.filter((r: any) => r.source === 'enriched_exchange');
    const validatedActive = (db.db.prepare(`SELECT COUNT(*) n FROM class_examples ce WHERE ce.validated=1 AND EXISTS (SELECT 1 FROM conversation_classes cc WHERE cc.class=ce.class AND cc.subclass=ce.subclass AND cc.status='active')`).get() as any).n;
    // Identical shared confusion texts for the same neighbour label dedupe once.
    const distinctKeys = new Set((db.db.prepare(`SELECT ce.expected_label || char(0) || ce.text AS k FROM class_examples ce WHERE ce.validated=1 AND EXISTS (SELECT 1 FROM conversation_classes cc WHERE cc.class=ce.class AND cc.subclass=ce.subclass AND cc.status='active')`).all() as any[]).map(r => r.k));
    assert.equal(enriched.length, distinctKeys.size);
    assert.equal(validatedActive, 33);
    assert.ok(enriched.length >= 18);
    assert.ok(enriched.some((r: any) => r.verified_label === 'route_to_class:fee-resistance'));
    assert.ok(enriched.some((r: any) => r.verified_label === 'route_to_class:agency-concept-approval'));
    assert.ok(enriched.some((r: any) => r.verified_label === 'abstain_unresolved'));
    assert.ok(enriched.some((r: any) => r.verified_label === 'route_to_class:fee-acceptance'), 'confusion negatives exported with neighbour label');
    for (const r of enriched) {
      assert.ok(!/STAY/.test(String(r.verified_label)), 'degraded STAY never exported as class label');
      assert.ok(r.provenance && r.provenance.includes('class_examples:'));
      assert.ok(r.slot_signature && r.state);
      assert.ok(r.source_record_ids && r.source_record_ids.chatLogId);
      assert.ok(r.label_confidence);
    }
    assert.equal((db.db.prepare('SELECT COUNT(*) n FROM class_examples WHERE validated=1 AND batch_exported_at IS NULL').get() as any).n, 0, 'validated rows marked entered next batch');
    // Candidate paraphrase never exported.
    const para = db.db.prepare("SELECT id FROM class_examples WHERE kind='paraphrase' AND validated=0").all() as any[];
    assert.ok(para.length > 0);
    const exportedProv = new Set(enriched.map((r: any) => r.provenance));
    for (const p of para) assert.ok(!exportedProv.has(`${dbPath}#class_examples:${p.id}`));
    // Classifier batch uses existing trainer, keeps servable model absent/untouched, records outcome in meta.
    const modelPath = path.join(dir, 'route-model.json');
    const corpusOut = path.join(dir, 'class-corpus.jsonl');
    const batch = spawnSync('npx', ['tsx', 'scripts/exchange-classifier-batch.ts', '--db', dbPath, '--model', modelPath, '--corpus-out', corpusOut], { encoding: 'utf8', cwd: ROOT });
    assert.ok([0, 3].includes(batch.status ?? -1), batch.stderr || batch.stdout);
    assert.ok(batch.stdout.includes('[exchange-classifier]'), batch.stdout);
    assert.ok(!fs.existsSync(modelPath), 'training never replaces/creates the servable model without explicit promotion');
    assert.ok(fs.existsSync(corpusOut), 'class corpus written in existing CorpusRow format');
    const metaRow = db.db.prepare("SELECT value FROM meta WHERE key='exchange.classifier.last_run'").get() as any;
    assert.ok(metaRow);
    const meta = JSON.parse(metaRow.value);
    assert.ok(['passed', 'rejected', 'error'].includes(meta.outcome));
    assert.equal(meta.promoted, false);
    assert.equal(meta.rows, validatedActive);
    assert.match(meta.rollback, /untouched/);
  } finally { db.close(); cleanup(dir); }
});

test('live closeTurn auto hook runs the same central operation, rejects invalid answers, and never learns class_answer/' + ' deterministic turns', () => {
  const turnCtx = (chatId: string, text: string, reply: string, source: string, at: number) => ({
    audit: {
      at, chatId, channel: 'test', text, stateBefore: 'closing', stateAfter: 'closing',
      lanes: [], facts: [], replies: [reply], source,
    },
  });
  const callClose = (handler: InboundHandler, ctx: unknown): void => {
    (handler as unknown as { closeTurn(c: unknown): void }).closeTurn(ctx);
  };
  {
    const { dir, db } = copyFixtureDb();
    try {
      const h = makeHandler(db, 'client-1@eishc', s => {
        s.state = 'closing';
        s.slots = { service: 'buy', feeDisclosed: true, viewingFeeAgreed: false, feeRejections: 0 } as any;
      });
      callClose(h.handler, turnCtx('client-1@eishc', EX1_USER, EX1_REPLY, 'groq', Date.now()));
      const row = db.db.prepare('SELECT status, class, subclass, enrichment_queue_id FROM exchange_learnings ORDER BY id DESC LIMIT 1').get() as any;
      assert.ok(row, 'live closeTurn wrote a learning');
      assert.equal(row.status, 'active', 'valid live LLM exchange activates after independent validation');
      assert.equal(row.class, 'fee-resistance');
      const cl = db.db.prepare("SELECT id, source FROM chat_log WHERE chat_id='client-1@eishc' ORDER BY id DESC LIMIT 1").get() as any;
      assert.equal(cl.source, 'groq');
      assert.ok(Number(cl.id) > 662);
    } finally { db.close(); cleanup(dir); }
  }
  {
    const { dir, db } = copyFixtureDb();
    try {
      const h = makeHandler(db, 'client-1@eishc', s => { s.state = 'closing'; });
      callClose(h.handler, turnCtx('client-1@eishc', EX1_USER, 'Ок.', 'groq', Date.now()));
      const row = db.db.prepare('SELECT status, reason FROM exchange_learnings ORDER BY id DESC LIMIT 1').get() as any;
      assert.ok(row);
      assert.equal(row.status, 'rejected', 'invalid live answer is rejected, not active');
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM conversation_classes WHERE status='active'").get() as any).n, 0);
      assert.equal((db.db.prepare("SELECT COUNT(*) n FROM bank_variants WHERE key LIKE 'class.%'").get() as any).n, 0);
    } finally { db.close(); cleanup(dir); }
  }
  {
    const { dir, db } = copyFixtureDb();
    try {
      const h = makeHandler(db, 'client-2@eishc', s => { s.state = 'closing'; });
      callClose(h.handler, turnCtx('client-2@eishc', EX2_USER, EX2_REPLY, 'class_answer', Date.now()));
      callClose(h.handler, turnCtx('client-2@eishc', EX2_USER, EX2_REPLY, 'deterministic', Date.now() + 1));
      assert.equal((db.db.prepare('SELECT COUNT(*) n FROM exchange_learnings').get() as any).n, 0, 'non-LLM answers are never auto-learned');
    } finally { db.close(); cleanup(dir); }
  }
});

test('scheduled worker CLI: --status observable, --id learns through the shared service, --rollback deactivates, counts unchanged on rerun', () => {
  const { dir, dbPath, db } = copyFixtureDb();
  try {
    const status1 = spawnSync('npx', ['tsx', 'scripts/exchange-enrichment-worker.ts', '--db', dbPath, '--status'], { encoding: 'utf8', cwd: ROOT });
    assert.equal(status1.status, 0, status1.stderr || status1.stdout);
    assert.match(status1.stdout, /pending_llm_window=\d+/);
    assert.match(status1.stdout, /last_run_at=never/);
    assert.match(status1.stdout, /last_classifier_batch=not recorded/);
    const run = spawnSync('npx', ['tsx', 'scripts/exchange-enrichment-worker.ts', '--db', dbPath, '--id', '1231'], { encoding: 'utf8', cwd: ROOT });
    assert.equal(run.status, 0, run.stderr || run.stdout);
    assert.match(run.stdout, /status=active/);
    assert.match(run.stdout, /class=fee-resistance\/viewing-fee-condition/);
    const status2 = spawnSync('npx', ['tsx', 'scripts/exchange-enrichment-worker.ts', '--db', dbPath, '--status'], { encoding: 'utf8', cwd: ROOT });
    assert.equal(status2.status, 0);
    assert.match(status2.stdout, /classes=1 active=1/);
    assert.match(status2.stdout, /class fee-resistance\/viewing-fee-condition status=active llm_free_eligible=yes/);
    // Legacy context-negative rows with sig:null are rebuilt from state+slots for the confusion gate.
    db.db.prepare("UPDATE class_replay_tests SET context = json_set(context, '$.sig', NULL) WHERE kind='context_negative'").run();
    const replayRows = selectClassReplayTests(db);
    assert.equal(replayRows.length, 18, 'all replay/confusion rows including legacy context negatives are evaluated');
    assert.ok(replayRows.every(r => r.sig && r.sig.includes('"service"')), 'legacy context negative sig rebuilt');
    const rerun = spawnSync('npx', ['tsx', 'scripts/exchange-enrichment-worker.ts', '--db', dbPath, '--id', '1231'], { encoding: 'utf8', cwd: ROOT });
    assert.equal(rerun.status, 0, rerun.stderr || rerun.stdout);
    assert.match(rerun.stdout, /status=active idempotent=true/);
    assert.equal((db.db.prepare('SELECT COUNT(*) n FROM exchange_learnings').get() as any).n, 1, 'rerun does not duplicate records');
    assert.equal((db.db.prepare('SELECT COUNT(*) n FROM class_examples').get() as any).n, 19, 'rerun does not duplicate examples');
    const learning = db.db.prepare('SELECT id FROM exchange_learnings LIMIT 1').get() as any;
    const rb = spawnSync('npx', ['tsx', 'scripts/exchange-enrichment-worker.ts', '--db', dbPath, '--rollback', String(learning.id)], { encoding: 'utf8', cwd: ROOT });
    assert.equal(rb.status, 0, rb.stderr || rb.stdout);
    assert.match(rb.stdout, /rollback learning=\d+ ok=true/);
    const status3 = spawnSync('npx', ['tsx', 'scripts/exchange-enrichment-worker.ts', '--db', dbPath, '--status'], { encoding: 'utf8', cwd: ROOT });
    assert.match(status3.stdout, /active=0/);
    assert.equal((db.db.prepare("SELECT COUNT(*) n FROM bank_variants WHERE key LIKE 'class.%' AND lifecycle='active'").get() as any).n, 0);
  } finally { db.close(); cleanup(dir); }
});
