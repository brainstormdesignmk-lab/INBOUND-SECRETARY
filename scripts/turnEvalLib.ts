/**
 * THE TURN EVAL — one library behind the build, the runner and the CI test.
 *
 * WHAT IT IS: the field's own client lines, replayed COLD through the shipped
 * `InboundHandler` (no LLM, no network, one in-memory DB, one fresh session per
 * row), asserting the lane family production logged for that line.
 *
 * WHY IT EXISTS: every fix in this repo was argued from a single pasted
 * transcript, and the 189k drift rows / the place-miss file were read once by
 * hand and forgotten. A change that re-routes a hundred field turns had no way
 * to say so. This is the measured floor: if the appliance still routes the
 * lines the fields sent, this file says so in seconds; when it does not, it
 * names the line.
 *
 * WHERE THE EXPECTATION COMES FROM — and what it is NOT. The label is the lane
 * the SERVE logged in `data/route-drift-*.jsonl` (the same file the router's
 * own audit reads), for rows whose chat id is a client's. It is evidence, not
 * truth: production can be wrong. So the build pins only the rows that the
 * CURRENT pipeline reproduces cold — the disagreements are written to the
 * backlog report and are the work queue. The set is therefore a behavioural
 * floor (a regression canary with field provenance), never a model grade.
 *
 * Nothing here is a test-only path: the handler, the detectors and the route log
 * are exactly what `src/tui/run.ts` boots.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { LlmClient } from '../src/llm/types';
import { Property, PropertyService, mapRow } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { recordRouteDrift, routeDriftDir, setRouteDriftDir, flushRouteDrift } from '../src/store/routeDrift';

const ROOT = path.join(__dirname, '..');
export const EVAL_PATH = path.join(ROOT, 'tests', 'fixtures', 'turn-eval.jsonl');
export const EVAL_FEED_PATH = path.join(ROOT, 'tests', 'fixtures', 'pty-feed.json');
export const EVAL_BACKLOG_PATH = path.join(ROOT, 'data', 'turn-eval-backlog.jsonl');
/** THE REVIEWED LEDGER — committed, because a decision is source, not data. */
export const EVAL_REVIEWED_PATH = path.join(ROOT, 'tests', 'fixtures', 'turn-eval-reviewed.jsonl');

/** A human decision about a field line the recorded lane gets wrong (see
 *  build-turn-eval: the label is evidence, not truth). `expect` is the lane the
 *  reviewed contract requires; `why` is mandatory — a decision without a reason
 *  is the thing this file exists to prevent. */
/** THE SESSION A LINE NEEDS, WHEN THE FIELD LINE ALREADY HAD ONE (the 2026-12-01
 *  sweep). A drift row records `at/chatId/text/predicted/actual/kind` and NOTHING
 *  else — no presented flat, no pending ask — so a class like «НА КОЈ СПРАТ Е?»
 *  (INFO_ASK against a flat on screen) cannot be replayed cold: there is no flat
 *  for the question to be about. A seed is the hand-written context a reviewed
 *  decision supplies, and it is the MINIMUM needed to reproduce the serve — the
 *  property slots only, never the state machine's own history (a seeded turn
 *  must still be served by the pipeline, not replayed from a recorded reply). */
export interface TurnSeed {
  /** FSM state the turn arrives in. */
  state?: string;
  service?: 'buy' | 'rent';
  /** The flat under discussion / the one the client showed interest in. */
  propertyId?: number;
  interestedPropertyId?: number;
  /** The cards the client has been shown (what «последно покажаното» means). */
  presentedIds?: number[];
  currentBatch?: number[];
  /** Fee facts, when the class needs the disclosure already served. */
  feeDisclosed?: boolean;
  feeRejections?: number;
  location?: string;
}

export interface ReviewedRow { text: string; expect: string; why: string; reviewed: string; seed?: TurnSeed }

export function loadReviewed(file = EVAL_REVIEWED_PATH): Map<string, ReviewedRow> {
  const out = new Map<string, ReviewedRow>();
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as ReviewedRow;
    out.set(row.text, row);
  }
  return out;
}

/** The lane the funnels serve when NO deterministic lane claimed the turn. The
 *  drift file records it as `ROUTE_UNKNOWN:…`, i.e. the classifier/remote tier
 *  had to answer. An eval row with this expectation asserts that the deterministic
 *  layers STILL abstain. */
export const FALLTHROUGH = 'FALLTHROUGH';

export interface EvalRow {
  /** The client's own words, as the drift day file recorded them (≤ 80 chars). */
  text: string;
  /** Lane family (the tag before `:`) or `FALLTHROUGH`. */
  expect: string;
  /** How many field rows shared this (text, lane). */
  count: number;
  firstSeen: number;
  lastSeen: number;
  /** One chat id that produced it — provenance, never used for identity. */
  chat: string;
  /** The context the line needs, when it is not a cold-start line. */
  seed?: TurnSeed;
}

export const family = (tag?: string): string => (tag ?? '').split(':')[0]!;

/** Deterministic mode: no model, so a replay is exact and free. A lane that
 *  genuinely needs the remote classifier must abstain here — that is what the
 *  `FALLTHROUGH` expectation is for.
 *
 *  It returns a canned `STAY` instead of throwing. A throw is not free: the
 *  handler catches it, prints a stack, and tsx resolves that stack through the
 *  inline source map — measured at ~1 s per turn, which is why the first eval
 *  run took 92 s for 78 rows. `STAY` is exactly what the degraded fallback
 *  produces, so the REACHED state is identical and a turn is ~10 ms. */
export class EvalNoLlm implements LlmClient {
  async complete(): Promise<string> {
    return JSON.stringify({ event: 'STAY', offensive: false, offenseLevel: 0, reason: 'turn-eval: no model' });
  }
}

class EvalProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://eval-fixture-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async locations(): Promise<string[]> {
    return [...new Set(this.rows.map(r => (r.location ?? '').trim()).filter(Boolean))];
  }
  get healthy(): boolean { return true; }
}

/** The shipped feed snapshot the pty funnel uses (`tests/fixtures/pty-feed.json`).
 *  Deliberately NOT the live feed: CI has no network, and a lane that only
 *  reproduces against today's stock is not a stable floor. */
export function loadEvalFeed(file = EVAL_FEED_PATH): Property[] {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { properties?: Record<string, unknown>[] };
  return (raw.properties ?? []).map(mapRow).filter((r): r is Property => !!r);
}

export interface EvalRig {
  handler: InboundHandler;
  sessions: SessionStore;
  sent: string[];
  /** Restore the process-wide drift dir and drop the in-memory DB. */
  close: () => void;
}

/** ONE handler for the whole run (the day-replay test builds one per turn and
 *  pays ~30 ms of store setup each; the eval set is ~300 rows). Each row gets a
 *  FRESH session under its own chat id, which is exactly the cold start. */
export function makeEvalRig(): EvalRig {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'eval', send: async (_c: string, t: string) => { sent.push(t); } });
  const props = new EvalProps(loadEvalFeed());
  const llm = new EvalNoLlm();
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, props),
    responder: new Responder(llm, cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, {
      osm: false,
      offlineMap: new OfflineMapStore(cfg.skopjePoisDb),
    }),
  });
  // The eval's own turns must never land in the field's day files.
  const previousDriftDir = routeDriftDir();
  setRouteDriftDir(fs.mkdtempSync(path.join(os.tmpdir(), 'turn-eval-drift-')));
  return {
    handler, sessions, sent,
    close: () => { setRouteDriftDir(previousDriftDir); db.close(); },
  };
}

let evalSeq = 0;

/** The handler logs every turn to stdout (`[route?]`, `[timing]`, …). Over 317
 *  rows that is thousands of lines in the CI log, so a run captures them and
 *  keeps a ring for the failure message — the lines are not SWALLOWED, they are
 *  attached to the row that threw. */
async function captured<T>(fn: () => Promise<T>, sink: string[]): Promise<T> {
  const outWrite = process.stdout.write.bind(process.stdout);
  const errWrite = process.stderr.write.bind(process.stderr);
  const cap = (chunk: unknown): boolean => {
    sink.push(String(chunk));
    if (sink.length > 80) sink.shift();
    return true;
  };
  process.stdout.write = cap as typeof process.stdout.write;
  process.stderr.write = cap as typeof process.stderr.write;
  try { return await fn(); } finally {
    process.stdout.write = outWrite;
    process.stderr.write = errWrite;
  }
}

/** Replay ONE line cold and return the lane families the serve logged, in
 *  order. `FALLTHROUGH` is returned as an empty list. */
export async function replayTurn(rig: EvalRig, text: string, seed?: TurnSeed): Promise<string[]> {
  const chatId = `eval-${++evalSeq}`;
  const session = freshSession('eval', chatId);
  // A SEEDED ROW STILL GOES THROUGH THE PIPELINE (see TurnSeed): only the slots
  // the field line already had are restored. No reply, no lane and no history is
  // copied in — otherwise the eval would assert a transcript, not a serve.
  if (seed) {
    if (seed.state) session.state = seed.state as typeof session.state;
    if (seed.service) session.slots.service = seed.service;
    if (seed.propertyId !== undefined) session.slots.propertyId = seed.propertyId;
    if (seed.interestedPropertyId !== undefined) session.slots.interestedPropertyId = seed.interestedPropertyId;
    if (seed.presentedIds) session.slots.presentedIds = [...seed.presentedIds];
    if (seed.currentBatch) session.slots.currentBatch = [...seed.currentBatch];
    if (seed.feeDisclosed !== undefined) session.slots.feeDisclosed = seed.feeDisclosed;
    if (seed.feeRejections !== undefined) session.slots.feeRejections = seed.feeRejections;
    if (seed.location) session.slots.location = seed.location;
  }
  rig.sessions.set(session);
  const before = rig.sent.length;
  const log: string[] = [];
  try {
    await captured(() => rig.handler.handle('eval', chatId, text), log);
  } catch (e) {
    throw new Error(`turn-eval: the handler threw on «${text.slice(0, 60)}»: ${(e as Error).message}\n${log.slice(-20).join('')}`);
  }
  const after = rig.sessions.get(chatId);
  const lanes = (after?.lastTurn?.lanes ?? [])
    .filter(t => !t.startsWith('ROUTE_UNKNOWN') && !t.startsWith('LANE_COLLISION'))
    .map(family);
  // A turn that produced neither a reply nor a lane is a harness failure, not a
  // lane question. (An ECHO_IGNORED turn is a real lane with no reply: the
  // handler answered the echo BY ignoring it — `reply=0` there is correct.)
  if (rig.sent.length === before && lanes.length === 0) {
    throw new Error(`turn-eval: no reply and no lane for «${text.slice(0, 60)}»\n${log.slice(-20).join('')}`);
  }
  return lanes;
}

/** Does the replay match the recorded expectation? A row may legitimately serve
 *  more than one lane (a batch + a description), so the recorded lane has to be
 *  PRESENT, not first. */
export function matchesExpectation(lanes: readonly string[], expect: string): boolean {
  if (expect === FALLTHROUGH) return lanes.length === 0;
  return lanes.includes(expect);
}

/** A STRATIFIED SAMPLE — one row from every lane class per round, in file
 *  order, until `size`. The CI test uses it because a cold replay costs ~0.9 s
 *  (the detector stack folds a message dozens of times), so the whole 78-row
 *  floor is ~70 s of a suite that is already ~5 min. The sample still touches
 *  EVERY class in the fixture: a lane that disappears from the set fails the
 *  test's own coverage assertion, so the sampling can never hide a lost class.
 *  `npm run eval:turns` runs the full set (pre-deploy). */
export function stratifiedSample(rows: readonly EvalRow[], size: number): EvalRow[] {
  const byExpect = new Map<string, EvalRow[]>();
  for (const r of rows) {
    const list = byExpect.get(r.expect) ?? [];
    list.push(r);
    byExpect.set(r.expect, list);
  }
  const groups = [...byExpect.values()].sort((a, b) => b.length - a.length);
  const out: EvalRow[] = [];
  for (let i = 0; out.length < size; i++) {
    let added = false;
    for (const g of groups) {
      if (!g[i]) continue;
      out.push(g[i]!);
      added = true;
      if (out.length >= size) break;
    }
    if (!added) break;
  }
  return out;
}

export function loadEvalRows(file = EVAL_PATH): EvalRow[] {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as EvalRow);
}

export interface EvalFailure { row: EvalRow; lanes: string[] }

export interface EvalReport {
  total: number;
  passed: number;
  failures: EvalFailure[];
  /** Rows per expected lane — the report's shape, so a lane that silently
   *  disappears from the set (a lost class) is visible. */
  byExpect: Record<string, number>;
}

export async function runEval(rows: readonly EvalRow[]): Promise<EvalReport> {
  const rig = makeEvalRig();
  const failures: EvalFailure[] = [];
  const byExpect: Record<string, number> = {};
  let passed = 0;
  try {
    for (const row of rows) {
      byExpect[row.expect] = (byExpect[row.expect] ?? 0) + 1;
      const lanes = await replayTurn(rig, row.text, row.seed);
      if (matchesExpectation(lanes, row.expect)) passed++;
      else failures.push({ row, lanes });
    }
  } finally {
    await flushRouteDrift();
    rig.close();
  }
  return { total: rows.length, passed, failures, byExpect };
}

/** Exported for the generator: the drift writer is fire-and-forget, and a
 *  generator that reads its own writes must flush through this. */
export { recordRouteDrift, flushRouteDrift };
