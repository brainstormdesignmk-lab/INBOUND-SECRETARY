#!/usr/bin/env npx tsx
/**
 * build-turn-eval — generate the FIELD TURN EVAL SET from the day files.
 *
 *   npx tsx scripts/build-turn-eval.ts              # rebuild the fixture
 *   npx tsx scripts/build-turn-eval.ts --dry        # report only, write nothing
 *   npx tsx scripts/build-turn-eval.ts --days 14    # only recent day files
 *
 * Source: `data/route-drift-*.jsonl` — one row per turn the router's mirror and
 * the real serve disagreed on, written by the chat path itself. Only rows whose
 * chat id is a CLIENT's (`client-*`, a phone number, a Viber id with `@`) are
 * candidates: the same files also hold harness chat ids from the months before
 * the temp-dir seam, and a fixture's own line is not field evidence.
 *
 * The expectation is the lane family the SERVE logged, or `FALLTHROUGH` when
 * the serve reached no lane at all (`ROUTE_UNKNOWN:…`). Every candidate is then
 * replayed COLD through the shipped handler: a row the current pipeline
 * reproduces is pinned in `tests/fixtures/turn-eval.jsonl`; a row it does not is
 * written to `data/turn-eval-backlog.jsonl` with the lane it now serves. The
 * backlog is the work queue — nothing is silently deleted and nothing is
 * printed as a pass that did not run.
 *
 * THE REVIEWED LEDGER (`tests/fixtures/turn-eval-reviewed.jsonl`) — the answer
 * to "worked the backlog". A field row's label is EVIDENCE, not truth: when the
 * contract or the pipeline moves on (the nag order, the disclosure gate) the
 * recorded lane is stale and the row re-queues forever. A reviewed row pins the
 * lane a HUMAN decided is correct, with the reason, so the decision survives
 * every rebuild instead of being re-argued. A reviewed row that stops matching
 * its reviewed lane is NOT pinned — it lands in the backlog and is reported as
 * a stale review, so a later change cannot silently break a decision.
 */
import '../src/compat/node16';
import * as fs from 'fs';
import * as path from 'path';
import {
  EVAL_PATH, EVAL_BACKLOG_PATH, EVAL_REVIEWED_PATH, FALLTHROUGH, family, makeEvalRig,
  matchesExpectation, replayTurn, flushRouteDrift, loadReviewed, EvalRow,
} from './turnEvalLib';

interface DriftRow { at?: number; chatId?: string; text?: string; predicted?: string; actual?: string; kind?: string }

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const daysArg = args.indexOf('--days') !== -1 ? Number(args[args.indexOf('--days') + 1]) : undefined;

/** A FIELD chat id. Harness ids (`ladder-client`, `chain-78`, `burst-0005`, …)
 *  are lowercase words with digits and dashes; a client is a phone number, a
 *  Viber id (`client-1@koqo5`, `…@s.whatsapp.net`) or the transcript fixtures'
 *  own `client-N` convention. */
function isFieldChat(chatId: string | undefined): boolean {
  const id = (chatId ?? '').trim();
  if (!id) return false;
  if (/@/.test(id)) return true;
  if (/^client[-_]?\w*$/i.test(id)) return true;
  if (/^\+?\d{6,}$/.test(id)) return true;
  // A Cyrillic word id is how the field transcripts name a chat («католицка»).
  if (/^[\p{Script=Cyrillic}][\p{Script=Cyrillic} -]{2,}$/u.test(id)) return true;
  return false;
}

/** Lines that are not a client's turn: a pasted ЛИНА block, a directive, a
 *  fragment of a pasted TUI frame, a transcript dump. The box-drawing guard is
 *  not cosmetic: a captured screen («│[04:10] DOBRI SE I DVATA │ client-1») was
 *  recorded once as a drift row and the eval replayed the frame as if a client
 *  had typed it. */
function isClientLine(text: string): boolean {
  const t = text.trim();
  if (t.length < 2 || t.length > 200) return false;
  if (/[│┌┐└┘┬┴┼─━═]/u.test(t)) return false;
  if (/\bЛИНА\b|\bLINA\b/iu.test(t)) return false;
  if (/^!/.test(t)) return false;
  // A pasted block that carries a chat id inside it is a capture, not a turn.
  if (/\bclient-\d|@koqo|@s\.whatsapp/iu.test(t)) return false;
  return true;
}

function dayFiles(): string[] {
  const dir = path.join(process.cwd(), 'data');
  let names: string[];
  try { names = fs.readdirSync(dir).filter(n => /^route-drift-\d{4}-\d\d-\d\d\.jsonl$/.test(n)); }
  catch { return []; }
  const cutoff = daysArg && Number.isFinite(daysArg) ? Date.now() - daysArg * 86_400_000 : undefined;
  return names
    .filter(n => cutoff === undefined || Date.parse(n.slice('route-drift-'.length, -'.jsonl'.length)) >= cutoff)
    .sort()
    .map(n => path.join(dir, n));
}

interface Group { text: string; lanes: Map<string, { n: number; last: number }>; count: number; chat: string; first: number; last: number }

function collect(): Group[] {
  const groups = new Map<string, Group>();
  let seen = 0;
  let skippedChat = 0;
  let skippedText = 0;
  for (const file of dayFiles()) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let row: DriftRow;
      try { row = JSON.parse(line) as DriftRow; } catch { continue; }
      seen++;
      const text = (row.text ?? '').trim();
      if (!isFieldChat(row.chatId)) { skippedChat++; continue; }
      if (!isClientLine(text)) { skippedText++; continue; }
      const recorded = (row.actual ?? '').split(':')[0]!.trim().toUpperCase();
      if (!recorded) continue;
      const lane = recorded.startsWith('ROUTE_UNKNOWN') ? FALLTHROUGH : recorded;
      const at = Number(row.at) || 0;
      let g = groups.get(text);
      if (!g) {
        g = { text, lanes: new Map(), count: 0, chat: row.chatId ?? '', first: at, last: at };
        groups.set(text, g);
      }
      g.count++;
      const prev = g.lanes.get(lane);
      g.lanes.set(lane, { n: (prev?.n ?? 0) + 1, last: Math.max(prev?.last ?? 0, at) });
      g.first = Math.min(g.first || at, at || g.first);
      g.last = Math.max(g.last, at);
    }
  }
  console.log(`[turn-eval] read ${dayFiles().length} day file(s): ${seen} row(s), `
    + `${skippedChat} not a client chat, ${skippedText} not a client line`);
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

void (async () => {
  const groups = collect();
  if (groups.length === 0) {
    console.error('[turn-eval] no field turn in the day files — nothing to build');
    process.exit(2);
  }

  const reviewed = loadReviewed();
  const kept: EvalRow[] = [];
  const backlog: Array<EvalRow & { now: string[]; reviewed?: boolean }> = [];
  const staleReviews: string[] = [];
  let reviewedPinned = 0;
  const rig = makeEvalRig();
  try {
    for (const g of groups) {
      // The recorded lane is the LATEST one production served for this line: a
      // lane the field moved away from is history, not the current contract.
      const logged = [...g.lanes.entries()].sort((a, b) => b[1].last - a[1].last)[0]![0];
      const review = reviewed.get(g.text);
      const expect = review ? review.expect : logged;
      const lanes = await replayTurn(rig, g.text, review?.seed);
      const row: EvalRow = {
        text: g.text, expect, count: g.count, firstSeen: g.first, lastSeen: g.last, chat: g.chat,
        // The seed travels with the pinned row, or the eval would replay it cold
        // and fail on a decision the builder verified WITH its context.
        ...(review?.seed ? { seed: review.seed } : {}),
      };
      if (matchesExpectation(lanes, expect)) {
        kept.push(row);
        if (review) reviewedPinned++;
      } else {
        backlog.push({ ...row, now: lanes, ...(review ? { reviewed: true } : {}) });
        if (review) staleReviews.push(`reviewed ${expect} · now ${lanes.join(',') || FALLTHROUGH} · «${g.text.slice(0, 70)}»`);
      }
    }
  } finally {
    await flushRouteDrift();
    rig.close();
  }

  const pct = (n: number, d: number): string => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
  console.log(`[turn-eval] distinct field lines=${groups.length} · reproduced=${kept.length} (${pct(kept.length, groups.length)}) · backlog=${backlog.length}`);
  console.log(`[turn-eval] reviewed decisions on file=${reviewed.size} · pinned by review=${reviewedPinned}`);
  if (staleReviews.length) {
    console.log(`[turn-eval] ${staleReviews.length} REVIEWED ROW(S) NO LONGER REPRODUCE — the pipeline moved under a decision:`);
    for (const s of staleReviews.slice(0, 20)) console.log('  stale: ' + s);
  }
  const unused = [...reviewed.keys()].filter(t => !groups.some(g => g.text === t));
  if (unused.length) console.log(`[turn-eval] ${unused.length} reviewed row(s) have no field line any more: ${unused.slice(0, 5).map(t => `«${t.slice(0, 40)}»`).join(', ')}`);
  const byExpect: Record<string, number> = {};
  for (const r of kept) byExpect[r.expect] = (byExpect[r.expect] ?? 0) + 1;
  console.log('[turn-eval] lanes pinned: ' + Object.entries(byExpect).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}=${v}`).join(' '));
  for (const b of backlog.slice(0, 15)) {
    console.log(`  backlog: logged ${b.expect} · now ${b.now.join(',') || FALLTHROUGH} · «${b.text.slice(0, 70)}»`);
  }
  if (backlog.length > 15) console.log(`  … ${backlog.length - 15} more in ${path.relative(process.cwd(), EVAL_BACKLOG_PATH)}`);

  if (dry) {
    console.log('[turn-eval] --dry: nothing written');
    return;
  }

  const sorted = kept.sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
  fs.writeFileSync(EVAL_PATH, sorted.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(EVAL_BACKLOG_PATH, backlog.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  if (staleReviews.length) {
    console.log('[turn-eval] the reviewed ledger is in tests/fixtures/turn-eval-reviewed.jsonl — update it ONLY with a reason.');
  }
  void EVAL_REVIEWED_PATH;
  console.log(`[turn-eval] wrote ${sorted.length} row(s) → ${path.relative(process.cwd(), EVAL_PATH)}`);
  console.log(`[turn-eval] wrote ${backlog.length} backlog row(s) → ${path.relative(process.cwd(), EVAL_BACKLOG_PATH)}`);
  console.log('[turn-eval] the fixture is a FLOOR: run `npm run eval:turns` after any lane change.');
})().catch(e => { console.error(e); process.exit(1); });
