// ROUTE COVERAGE (R1 part 1) — no lane the executor logs may sit outside the
// calibration registry, and no registry row may mirror an intent ROUTING_ORDER
// lacks. Reads the REAL inbound.ts text at test time, so the registry cannot
// go stale against the executor: a future "add one inline if in the middle of
// 7.5k lines" lands RED until its row exists — exactly the audit's rule
// (every lane is either mirrored or explicitly pending).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'fs';
import * as path from 'path';
import { ROUTE_LANES, ROUTING_ORDER, resolveIntent, laneForTag } from '../src/handlers/router';
import { SIMPLE_DETECTORS } from '../src/handlers/router';

// The REAL inbound.ts source is not emitted into dist-test by tsc (only .js
// is), so a plain __dirname join breaks the compiled test run with ENOENT.
// Walk up from this file's directory until the source exists — that finds the
// ROOT source tree under both tsx (tests/) and the compiled tree
// (dist-test/tests).
function findUpward(rel: readonly string[]): string {
  let dir = path.resolve(__dirname);
  for (let i = 0; i < 6 && dir !== path.dirname(dir); i++) {
    const candidate = path.join(dir, ...rel);
    if (existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  return path.join(__dirname, '..', ...rel); // legacy path — readFileSync throws its own clear ENOENT
}
const inboundSrc = readFileSync(findUpward(['src', 'handlers', 'inbound.ts']), 'utf8');

/** Lane tags logged by the executor: routeLog(chatId…, 'TAG[S][:fast]').
 *
 *  THE SUFFIX MAY BE LOWERCASE (the 2026-12-01 fix): the class used to be
 *  `[A-Z_0-9:.]`, so a tag quoted as `'FEE_NAG_MIDFUNNEL:fast'` — the actual
 *  spelling of every `:fast` / `:bank` / `:contact` tag — matched NOTHING and
 *  silently left the scan. 24 tags were invisible; 23 of them resolved through
 *  a base registry row, so the hole went unnoticed. FEE_NAG_MIDFUNNEL had no
 *  row at all, which is how the one lane the fee eval expects stayed unmirrored
 *  for its whole life. A tag is a tag whatever its suffix's case. */
const loggedTags = new Set<string>();
for (const m of inboundSrc.matchAll(/routeLog\(chatId,\s*text,\s*'([A-Z][A-Za-z0-9_:.]*)'/g)) {
  loggedTags.add(m[1]);
}
// The combined-fee ternary logs FEE_RULES / FEE_WHY / FEE_COMPLAINT on one line.
if (inboundSrc.includes("feeRulesQ ? 'FEE_RULES' : feeWhyFast ? 'FEE_WHY' : 'FEE_COMPLAINT'")) {
  ['FEE_RULES', 'FEE_WHY', 'FEE_COMPLAINT'].forEach(t => loggedTags.add(t));
}
// VARIABLE-intent sites (dispatchSimple, drift tags, PERSONAL:…, LANE_COLLISION:…,
// VISIT_CANCEL:<state>) interpolate instead of quoting — they are excluded from
// the static scan on purpose; their calibration lives in ROUTE_LANES rows like
// OFFTOPIC/DEFER/ESCALATION (the dispatchable intents) and the dynamic suffixes
// carry state context rather than lane identity.
for (const d of SIMPLE_DETECTORS) loggedTags.add(d.intent);

test('every lane tag the executor logs has a calibration row (mirrored or pending)', () => {
  // THE SAME RESOLVER THE RUNTIME USES (laneForTag): the executor logs
  // suffixed tags (`FEE_WHY:fast`, `REMARK:bank`, `FEE_PUSH:fast`) and the
  // registry may key the base name or the exact spelling. Asking
  // `ROUTE_LANES[tag]` directly made an aliased lane look unlabeled the moment
  // the scanner could finally SEE the tag — the audit's rule is one resolver
  // for both readers, so the test reads `laneForTag` too.
  const missing: string[] = [];
  for (const tag of loggedTags) {
    if (!laneForTag(tag)) missing.push(tag);
  }
  assert.deepEqual(missing, [], `unlabeled lane tags (add the ROUTE_LANES row): ${missing.join(', ')}`);
});

test('every mirrored row points at an intent ROUTING_ORDER actually contains', () => {
  const intents = new Set(ROUTING_ORDER.map(r => r.intent));
  const dangling: string[] = [];
  for (const [tag, row] of Object.entries(ROUTE_LANES)) {
    if (row && row.intent && !intents.has(row.intent)) dangling.push(`${tag}→${row.intent}`);
  }
  assert.deepEqual(dangling, [], `mirrored rows with no ROUTING_ORDER intent: ${dangling.join(', ')}`);
});

test('a MARKER is not backlog: it answers nothing, so it is never compared with a prediction', () => {
  // K(...) rows exist so the audit can tell "not a lane" from "a lane nobody
  // mirrored". Two rules keep that honest: a marker never carries an intent
  // (it is not mirrored), and it is never counted as backlog fuel (it can never
  // be promoted).
  const markers = Object.entries(ROUTE_LANES).filter(([, r]) => r?.marker);
  assert.ok(markers.length > 0, 'the marker kind exists and is used');
  for (const [tag, row] of markers) {
    assert.equal(row.intent, null, `${tag}: a marker is not a lane, so it has no intent`);
    assert.match(row.note, /^not a lane:/, `${tag}: the note says so, so the audit report is readable`);
  }
});

test('the pending backlog is explicit and finite (migration fuel, not a graveyard)', () => {
  // A MARKER IS NOT BACKLOG (2026-11-15): the filter excludes K(...) rows — a
  // readiness flag or a log-and-continue tag could never be promoted, and
  // counting it as "a lane nobody mirrored" inflated the backlog with work that
  // does not exist. The pending count is now the lanes that really wait.
  const pending = Object.entries(ROUTE_LANES).filter(([, r]) => !r || (!r.intent && !r.marker));
  // EXPECTATION FLIPPED — THE MIGRATION IS FINISHED (2026-11-15). The assertion
  // used to demand a NON-empty backlog ("it must exist until the migration
  // ends"), and the last five lanes just landed their rows: the place pivot and
  // the locate-reject (a resolved place each), the taken slot (the day
  // calendar) and the GOLEM pair (the size-down ladder's own pool). Each of
  // them needed one fact the router cannot compute, so `RouteEvidence` carries
  // those facts from the executor's probe and the row is the fact alone. With
  // nothing left to promote, a NEW pending lane is a regression, not fuel —
  // which is why the assertion is an equality against the empty list.
  assert.deepEqual(pending.map(([tag]) => tag), [],
    `a pending lane reappeared — every lane must carry a row or a marker: ${pending.map(([t]) => t).join(', ')}`);
  // THE CEILING MOVED WITH A REAL LANE, NOT WITH INFLATION: the place ring
  // (PLACE_RING_ASK / PLACE_RING_ROW, the [04:05] capture) used to log to the
  // enrichment table ONLY, so the calibration registry never saw the lane at
  // all — registering both arms is what pushed the count from 59 to 61. The
  // ceiling tracks the lanes that exist; it must keep FALLING as the migration
  // lands rows, so do not raise it again for a lane that is not new.
  // The ceiling tracks the lanes that EXIST: AREA_HAVE_SEARCH is a new lane
  // (the [19:46] capture — «а во која населба има?» had no owner, so the place
  // lane answered it with a landmark), so the ceiling moves by exactly that one
  // row. It must keep falling as those lanes are mirrored; never raise it for a
  // row that is not a new lane.
  // The ceiling moves ONLY with genuinely new lanes (see the note above):
  // INFO_ASK_PAIR_IDENTITY and INFO_ASK_PAIR are two new executors for the
  // [10:58] capture (82+75 named in one ask, only the first described; the
  // per-m² comparison answered for one flat), so the count goes 62 → 64 and
  // the ceiling 63 → 66. It must keep falling as those lanes are mirrored.
  // FIVE genuinely new executors landed together (the 2026-11-11 brief):
  // AVAILABILITY_PLURAL (an availability ask over several flats), BARE_EB_FOLLOWUP
  // («А 42?» about a shown flat), DISTANCE_MATRIX (several places × every flat),
  // SLOT_TAKEN (the hour the agency calendar already holds) and
  // PRICE_CHANGE_DISCLAIMER (a complaint after the owner moved the clean price).
  // None of them had a row before, so the count goes 63 → 68 and the ceiling
  // 66 → 71. It must keep falling as lanes are mirrored.
  // TWO genuinely new executors landed with the Phase 2/5 batch, so the
  // ceiling moves 71 → 73 for exactly those rows: OWN_CLAIM_EXPLAIN (a
  // challenge about our own earlier answer — explained from the turn record)
  // and SUBJECT_PER_M2 (the €/m² of the flat on the table). It must keep
  // falling as they are mirrored; never raise it for a row that is not a new
  // lane.
  // THE LAST-REPLY LANES NEEDED THE EVIDENCE CHANNEL (2026-11-15): address-why,
  // the nearby thread, the landmark ladder and the contact-after-fee hand-off
  // are gated on «what did SHE just say?», so they could not be mirrored from
  // (text, state, slots) alone — `RouteEvidence` now carries those four facts,
  // computed by the executor's own probe, and the backlog drops to nine.
  // THE COUNT FELL FOR REAL (2026-11-15): sixteen rows were promoted to M(...)
  // with their ROUTING_ORDER rows (agency identity, which-property, the pick
  // among presented cards, money clarify, location nag, the bare-EB follow-up,
  // the plural availability ack, remark, investment opinion, stock
  // contradiction, extreme price, contact mechanics, the area-availability ask,
  // the distance matrix, the owner-contact hold) and three markers moved to
  // K(...), so the backlog goes from 33 to 13. The ceiling moves DOWN with it —
  // it must keep falling as the evidence-dependent lanes (the last-reply
  // history, the day calendar, the map) land their rows.
  // FIVE LEFT (2026-11-15): the ring row and the extreme-price continuation came
  // off the SLOTS (no probe needed), and the ghost / feed-down pair came off a
  // single EB read. What remains is the place pivot and locate-reject (a map
  // resolution each), the taken-slot lane (the day calendar) and the GOLEM pair
  // (a ranked pool): each would re-run work the executor already does in the
  // same turn, which is exactly what the evidence channel's COST RULE forbids
  // without a measurement. The ceiling falls with the count, never against it.
  assert.ok(pending.length < 6, `backlog too large to be honest: ${pending.length}`);
});

// R1 part 2 — the three lanes that moved from dispatchSimple into the mirror.
test('the newly mirrored lanes resolve through ROUTING_ORDER on canonical texts', () => {
  // EXPECTATION CHANGED (with the RECOMMEND_ASK row, Phase 4): the executor's
  // recommend block (inbound.ts 10432) runs BEFORE dispatchSimple's COMPARISON,
  // and a replay of this exact text through the real handler logs
  // RECOMMEND_ASK (.bench/place-mirror.ts: pred=actual=RECOMMEND_ASK). COMPARISON
  // was the mirror's wish while the lane had no row — the probe, not the note,
  // decides which one is true.
  assert.equal(resolveIntent('I LI SVAKOJA KUKJA I STAN, KOJA E PODOBRA?', 'presentation'), 'RECOMMEND_ASK');
  assert.equal(resolveIntent('DALI STANOT IMA PARKING?', 'presentation'), 'FEATURE_ASK');
  // EXPECTATION FIXED (2026-11-13, with the money mirror): the executor serves
  // this turn from the ARBITER'S NAG CLAIM (inbound.ts 7285, before the fee.why
  // legs at 10118+) — the probe drove the real handler and the turn logged
  // FEE_PUSH:fast. The R1 expectation said FEE_WHY, i.e. the mirror predicted a
  // lane the executor never ran for this text. The universal-claim wording is a
  // NAG (§2 nag order); the why-word precedence rule only decides the LEADING-why
  // shape, which the row above pins separately.
  assert.equal(resolveIntent('NIKOJ NE ZEMA PARI ZA POSETA?', 'closing'), 'FEE_PUSH');
  // The same-word collision stays two-directional: provision wording must NOT
  // steal the bare WHY claim, and a genuine provision ask must NOT lose it.
  assert.equal(resolveIntent('KOLKU E PROVIZIJATA?', 'closing'), 'PROVISION_ASK');
  // THE DAY ANSWER IS SCHEDULING IN A LIVE ARRANGEMENT, NOBODY IN DISCOVERY
  // (the [10:25] V16K11 turn): «супер» alone is not enough — the state decides
  // whether the words answer the arrangement's own question.
  assert.equal(resolveIntent('ако може во ист ден би било супер', 'visit_scheduling'), 'VISIT_DAY_CHOICE');
  assert.notEqual(resolveIntent('ако може во ист ден би било супер', 'discovery'), 'VISIT_DAY_CHOICE');
});
