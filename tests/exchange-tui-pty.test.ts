// Real Bank TUI acceptance for the two forensic exchanges:
//   chat_log 662 / enrichment_queue 1231  (МА НЕМОЈ МОЛИМ ТЕ)
//   chat_log 665 / enrichment_queue 1233  (ИНТЕРЕСЕН ВИ Е КОНЦЕПТОВ ЗА РАБОТА)
// The test runs the SHIPPED entry point under a real pty, inspects the compact
// and detailed routing/answer/enrichment trace, presses L (LEARN THIS EXCHANGE)
// once for each exchange, checks the idempotent second press, and verifies the
// stored class-level records and provenance in the database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { Db } from '../src/store/db';
import { PtySession } from '../src/tui/pty';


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
const EX2_USER = 'ИНТЕРЕСЕН ВИ Е КОНЦЕПТОВ ЗА РАБОТА';
const EX1_REPLY = 'Разбирам дека Ви е тешко да се согласите со условите. Сепак, ова е единствениот начин преку кој можеме да организираме посета на овој стан. Дали сакате да разгледаме некоја друга опција или да останеме во контакт за понатамошни прашања?';
const EX2_REPLY = 'Многу ми е драго што Ви се допаѓа нашиот пристап. Јас сум тука за да Ви помогнам да заштедите значително при купувањето. Бидејќи купувачите кај нас не плаќаат провизија, единствениот трошок е симболични 500 денари (10 евра) за организација на посетата. Дали се согласувате со овој услов за да можеме да продолжиме?';

function prepareDb(): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exchange-tui-pty-'));
  const dbPath = path.join(dir, 'fixture.db');
  const src = new Database(FIXTURE, { readonly: true, fileMustExist: true });
  try { src.exec(`VACUUM INTO '${dbPath.replace(/'/g, "''")}'`); } finally { src.close(); }
  const db = new Db(dbPath);
  try {
    db.db.exec(`
      DELETE FROM exchange_learnings;
      DELETE FROM class_replay_tests;
      DELETE FROM class_examples;
      DELETE FROM conversation_classes;
      DELETE FROM bank_variants WHERE key LIKE 'class.%';
      DELETE FROM bank_examples WHERE key LIKE 'class.%';
      DELETE FROM meta WHERE key IN ('exchange.classifier.last_run', 'exchange.worker.last_run', 'exchange.worker.last_run_at');
      UPDATE enrichment_queue SET enriched = 0, review_status = 'pending', review_reason = NULL, review_key = NULL, bank_key = NULL WHERE id IN (1231,1233);
    `);
  } finally { db.close(); }
  return { dir, dbPath };
}

test('real bank:tui PTY: trace 662/665, T detail, L learns both forensic exchanges, second L is idempotent', { timeout: 90_000 }, async () => {
  const { dir, dbPath } = prepareDb();
  const pty = PtySession.start({
    command: `node ${JSON.stringify(path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'))} ${JSON.stringify(path.join(ROOT, 'src', 'bank', 'run.ts'))} --db ${JSON.stringify(dbPath)}`,
    cwd: ROOT,
    env: { ...process.env, TERM: 'xterm-256color' },
    cols: 120,
    rows: 40,
  });
  try {
    // Boot on the newest enrichment row. Operator live captures keep adding
    // rows above the forensic pair (#1231/#1233), so the number of Down
    // presses is data: read it from the copied fixture instead of assuming a
    // fixed offset (it was 7 when #1240 was newest; later captures added more).
    await pty.waitForScreen(t => t.text().includes('ENRICHMENT (') && /#\d+\s+ENRICHMENT/.test(t.text()), {
      timeoutMs: 45_000, label: 'bank TUI booted with forensic enrichment rows',
    });
    let rowsAbove1233 = 0;
    {
      const countDb = new Database(dbPath, { readonly: true, fileMustExist: true });
      try {
        rowsAbove1233 = (countDb.prepare('SELECT COUNT(*) AS c FROM enrichment_queue WHERE id > 1233').get() as any).c;
      } finally { countDb.close(); }
    }
    // Move in 10-row pages (PgDn), then the remainder one row at a time. The
    // fixture now carries ~100 live capture rows above #1233; a per-row Down
    // loop queued faster than the TUI could repaint and stalled before the
    // target (2026-12-28 suite run selected #1311 after 95 Downs). PgDn is the
    // app's own navigation ([6~) and reaches the same row in ~10 keys.
    for (let n = rowsAbove1233; n > 0; ) {
      if (n >= 10) { await pty.key('\x1b[6~'); n -= 10; }
      else { await pty.key('\x1b[B'); n -= 1; }
    }
    await pty.waitForScreen(t => t.text().includes('#1233  ENRICHMENT') && t.text().includes('duration: 8034 ms') && t.text().includes('status: pending'), {
      timeoutMs: 20_000, label: 'forensic row 1233 selected with compact trace',
    });
    let text = pty.terminal.text();
    assert.ok(text.includes('ROUTING'));
    assert.ok(text.includes('ANSWER GENERATION'), 'answer generation block visible in conversation detail');
    assert.ok(text.includes('source/provider: groq'), 'Groq visible as the answer provider');
    assert.ok(text.includes('layer: fallback'), 'fallback layer visible');
    assert.ok(text.includes('selected: STAY'), 'degraded STAY label visible');
    assert.ok(text.includes('result: timeout'), 'remote timeout visible');
    assert.ok(text.includes('degraded: yes'), 'degraded flag visible');
    assert.ok(text.includes('ENRICHMENT'), 'enrichment block visible');
    // The routing block must not name Groq as the router.
    const routingPart = text.split('ANSWER GENERATION')[0]!;
    const compactRouting = routingPart.slice(Math.max(0, routingPart.lastIndexOf('ROUTING')));
    assert.ok(compactRouting.includes('ROUTING'));
    assert.ok(!/routing[\s\S]{0,300}groq/i.test(compactRouting), 'Groq is not shown as the routing provider');

    // T expands the detailed trace for #1233 (timeout, no remote label, source ids).
    await pty.key('t');
    await pty.waitForScreen(t => t.text().includes('remote proposed: none') && t.text().includes('classify_turns=410') && t.text().includes('routing_interactions=81') && t.text().includes('router_decisions=43'), {
      timeoutMs: 8_000, label: 'detailed trace for 665',
    });
    await pty.waitQuiet();
    text = pty.terminal.text();
    assert.ok(text.includes('router field: remote'));
    assert.ok(text.includes('duration: 8034 ms'));

    // One action learns exchange #1233 (agency concept class).
    await pty.key('l');
    await pty.waitForScreen(t => t.text().includes('LEARN THIS EXCHANGE #1233: active') && t.text().includes('agency-concept-approval'), {
      timeoutMs: 15_000, label: 'LEARN THIS EXCHANGE activates 1233',
    });
    {
      const vdb = new Database(dbPath, { readonly: true, fileMustExist: true });
      try {
        const cc = vdb.prepare("SELECT status, canonical_answer_key FROM conversation_classes WHERE class='agency-concept-approval'").get() as any;
        assert.equal(cc.status, 'active');
        assert.equal(cc.canonical_answer_key, 'class.agency-concept-approval.positive-concept');
        const v = vdb.prepare("SELECT text FROM bank_variants WHERE key='class.agency-concept-approval.positive-concept' AND lifecycle='active'").get() as any;
        assert.equal(v.text, EX2_REPLY);
        const ex = vdb.prepare("SELECT expected_label, source_chat_log_id FROM class_examples WHERE kind='original' AND class='agency-concept-approval'").get() as any;
        assert.equal(ex.expected_label, 'route_to_class:agency-concept-approval');
        assert.equal(ex.source_chat_log_id, 665);
        assert.equal((vdb.prepare('SELECT enriched FROM enrichment_queue WHERE id=1233').get() as any).enriched, 1);
      } finally { vdb.close(); }
    }

    // Move down two rows (1232, then 1231) to chat_log 662.
    await pty.waitQuiet();
    for (let i = 0; i < 2; i++) { await pty.key('\x1b[B'); await pty.waitQuiet(80, 1000); }
    await pty.waitForScreen(t => t.text().includes('duration: 8058 ms') && t.text().includes('status: pending') && t.text().includes(EX1_USER), {
      timeoutMs: 10_000, label: 'forensic row 1231 selected after Down',
    });
    await pty.key('t'); // expand detail for 1231
    await pty.waitForScreen(t => t.text().includes('remote proposed: none') && t.text().includes('classify_turns=407') && t.text().includes('routing_interactions=78') && t.text().includes('router_decisions=40'), {
      timeoutMs: 8_000, label: 'detailed trace for 662',
    });
    await pty.waitQuiet();
    text = pty.terminal.text();
    assert.ok(text.includes('ANSWER GENERATION'));
    assert.ok(text.includes('source/provider: groq'));
    assert.ok(text.includes('model: remote_classifier'));
    assert.ok(text.includes('chat_log=662'));
    assert.ok(text.includes('queue=1231'));
    assert.ok(text.includes('ENRICHMENT · pending'), 'pending enrichment until L processes this row');

    await pty.key('l');
    await pty.waitForScreen(t => t.text().includes('LEARN THIS EXCHANGE #1231: active') && t.text().includes('fee-resistance'), {
      timeoutMs: 15_000, label: 'LEARN THIS EXCHANGE activates 1231',
    });
    // Collapse back to the compact trace: it now shows active class visibility.
    await pty.key('t');
    await pty.waitForScreen(t => t.text().includes('fee-resistance/viewing-fee-condition') && t.text().includes('LLM-free eligible: yes') && t.text().includes('variants: 1'), {
      timeoutMs: 8_000, label: 'compact active class-level visibility after learning',
    });
    {
      const vdb = new Database(dbPath, { readonly: true, fileMustExist: true });
      try {
        const cc = vdb.prepare("SELECT status, canonical_answer_key, provenance FROM conversation_classes WHERE class='fee-resistance'").get() as any;
        assert.equal(cc.status, 'active');
        assert.equal(cc.canonical_answer_key, 'class.fee-resistance.viewing-fee-condition');
        const prov = JSON.parse(cc.provenance);
        assert.deepEqual(prov.sourceRecordIds, {
          chatLogId: 662, answerMessageId: 662, enrichmentQueueId: 1231,
          routingInteractionId: 78, routerDecisionId: 40, classifyTurnId: 407,
        });
        const v = vdb.prepare("SELECT text FROM bank_variants WHERE key='class.fee-resistance.viewing-fee-condition' AND lifecycle='active'").get() as any;
        assert.equal(v.text, EX1_REPLY);
        const ex = vdb.prepare("SELECT expected_label, validated FROM class_examples WHERE kind='original' AND class='fee-resistance'").get() as any;
        assert.equal(ex.expected_label, 'route_to_class:fee-resistance');
        assert.equal(ex.validated, 1);
        const countsBefore = vdb.prepare(`SELECT
          (SELECT COUNT(*) FROM class_examples) ce, (SELECT COUNT(*) FROM class_replay_tests) rt,
          (SELECT COUNT(*) FROM bank_variants WHERE key LIKE 'class.%') bv,
          (SELECT COUNT(*) FROM bank_examples WHERE key LIKE 'class.%') be`).get() as any;
        // The detail now shows the class-level visibility after refresh.
        assert.equal(countsBefore.bv, 2);
        // Second L must be idempotent.
        await pty.key('l');
        await pty.waitForScreen(t => t.text().includes('LEARN THIS EXCHANGE #1231: active') && t.text().includes('already learned'), {
          timeoutMs: 10_000, label: 'second L is idempotent',
        });
        const countsAfter = vdb.prepare(`SELECT
          (SELECT COUNT(*) FROM class_examples) ce, (SELECT COUNT(*) FROM class_replay_tests) rt,
          (SELECT COUNT(*) FROM bank_variants WHERE key LIKE 'class.%') bv,
          (SELECT COUNT(*) FROM bank_examples WHERE key LIKE 'class.%') be`).get() as any;
        assert.deepEqual(countsAfter, countsBefore, 'second L creates no duplicates');
      } finally { vdb.close(); }
    }
    await pty.waitQuiet();
    const finalText = pty.terminal.text();
    assert.ok(finalText.includes('ENRICHMENT'));
  } finally {
    await pty.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
