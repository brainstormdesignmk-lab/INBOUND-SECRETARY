# The 2026-11-30 queue — runbook, order of work, and the gates

This file is the custody record for one week of work the owner ordered after the
classifier post-mortem. It exists so the same ground is not re-argued: every item
below is a **single** defect, with a reproduction, the change that fixes the
CAUSE, and the check that keeps it fixed.

The standing rules for this queue:

- **No new lanes.** Not one detector is added unless a failing eval row names it.
- **No training run** until the corpus is honest (items 1–3) and the eval set
  (item 4) exists. At 72 turns of traffic a model can only memorise; the gate
  refused correctly on 2026-11-30 04:17 and that refusal is the expected result.
- **A fix without a reproduction is a guess.** The reproduction is written first
  and it must FAIL before the change and pass after it.
- **A fix ships with its sibling cases.** If the identity folds two words into
  one, every reader of that identity is swept, not just the one the bug hit.
- Nothing here weakens an assertion. If an expectation was wrong, the
  expectation is corrected and the reason is written next to it.

## The queue (do them in this order)

| # | item | gate |
| - | ---- | ---- |
| 1 | commitment events never enter the corpus | `tests/route-corpus-quality.test.ts` |
| 2 | det-tier rows never enter the learning corpus | same file |
| 3 | route identity keeps word boundaries (and one script fold) | `tests/route-norm.test.ts` |
| 4 | the turn eval set, built from field data, in CI | `tests/turn-eval.test.ts` |
| 5 | BUG A — a multi-flat visit keeps every flat | `tests/fixtures/transcripts/*.txt` |
| 6 | BUG B — «ОВОЈ 73 ДАЛИ Е БЛИСКО ДО ЛИСКА?» is a distance ask | transcript fixture |
| 7 | BUG C — «НЕ САКАМ ДЕТАЛИ, САКАМ ПОСЕТА» is a visit request | transcript fixture |
| 8 | BUG D — the market band follows the flat on the table | transcript fixture |
| 9 | BUG E — the visits pane lists the scheduled ЕБs | TUI check + test |

### Item 1 — commitment events

**Defect.** `buildCorpus` mapped every clean row's event into a training label,
including `FEE_AGREED`, `CONTACT_PROVIDED`, `TIME_ACCEPTED`,
`VISIT_TIME_PROVIDED`. `RouteStore.upsertFromCorpus` refuses those events, but
the corpus is also the model trainer's input — and the 2026-11-30 rejected
artifact had built a `VISIT_TIME_PROVIDED` class from 11 such rows. The build
runbook (and `COMMITMENT_EVENTS`) say those events are never learned: a wrong
one is a false consent, not a misroute.

**Fix.** `buildCorpus` drops a commitment row entirely — it may teach neither
the event nor `UNKNOWN`. `corpusStats` gains a tally of what was dropped, so the
operator can see it rather than wonder where the rows went.

### Item 2 — the det tier

**Defect.** 57 of 72 ledger rows were decided by the deterministic tier, which
runs BEFORE the route/local tiers (`classify.ts` returns at the det seam). A
route row or a model class learned from a det verdict describes a turn the det
layer already answers: it inflates coverage/accuracy with traffic the model is
never asked about, and it is why the 43-row corpus looked like a corpus.

**Fix.** The learning corpus excludes `tier === 'det'` by default
(`includeDet: false`), the trainer refuses det rows it finds in a stale
`route-corpus.jsonl` unless `--include-det` is passed, and both print the count.

### Item 3 — the route identity

**Defect.** `normalizedKey` strips ALL whitespace and punctuation, by design,
for capture dedupe ("160 000" = "160000"). Used as the route identity it fuses
across words: `за купување` (to buy) and `закупување` (to lease) are the same
key, and `не сакам` / `несакам` collide with `несакам`-style words. Two opposite
intents then share one route row.

**Fix.** A separate `routeNorm` keeps word boundaries, folds both scripts to one
Cyrillic spelling, and is used by every reader of the route identity (ledger,
route table lookup, local model, outcome linker, review backfill). The capture
dedupe keeps `normalizedKey` — its fusing is intentional there and pinned by its
own tests.

### Item 4 — the turn eval set

**Defect.** There was no measured definition of "the appliance still routes the
turns it used to route". Every change was argued from a single transcript, and
the 1,063 distinct failure identities in the drift log / 299 fallthrough captures
were read by hand, once, and then forgotten.

**Contract.** `tests/fixtures/turn-eval.jsonl` holds real client turns with the
lane production served. `scripts/build-turn-eval.ts` generates it from the day
files (field chat ids only, deduped by text, context-free rows only — a row that
needs a session state the cold replay does not have is written to the
*unreproduced* report, never silently dropped). `scripts/turn-eval.ts` replays
every row cold through the shipped `InboundHandler` and reports the lane it
served; `tests/turn-eval.test.ts` asserts it in CI. A row is evidence, not a
wish: the expected lane is the one production logged, so the set is a
behavioural floor, not a model grade.

### Items 5–9 — the five field bugs

Each starts as a transcript in `tests/fixtures/transcripts/` with `# EXPECT`
lines that fail today, then the lane is repaired (not another predicate bolted
on top of the lane), then the fixture is added to
`tests/transcript-fixtures.test.ts` so it runs in CI.

- **A. multi-flat visit** — DONE (`tests/fixtures/transcripts/1904-multi-flat-visit.txt`).
  The client asked to see several flats. The promise and the owner thread were
  keyed to one `propertyId`, so the second flat's owner was never asked and the
  counter «во 6» never became 18:00. The subject of a visit is a SET.
  Landed: `rememberNamedVisitFlats` (the named set is remembered after
  `dropNegatedGeography`), the fee-agreement lane stores the term in
  `slots.visitTime`, `visitTermAsk` returns `termOnFileAsk` (a stored term is
  CONFIRMED as a rendered instant, never re-asked and never echoed raw), «да»
  to that confirmation starts the route (owner_checking), and the route asks one
  owner per stop. The harness now wires `handler.onOwnerAsk`, so a capture about
  owner threads shows the owner's inbox at all; the per-turn cap is per ЕБ
  (a route asks every stop in parallel).
- **B. closeness is distance** — DONE (`tests/fixtures/transcripts/1941-closeness-distance.txt`).
  «дали е блиско до Лиска» asks for the distance from EB 73 to Лиска; the lane
  only heard "оддалечено"/"колку е далеку". Landed: the CLOSE family
  (близ*/bliz*/близу/blizu) is an explicit distance cue, with the superlative
  «најблиску» excluded (that is the NEAREST_OF_SHOWN ranking) and a bare remark
  («OVA BESE BLISKU») still owned by NEAREST_OF_BATCH. The replay harness now
  wires the offline POI map like `src/tui/run.ts` does — without it every
  measurement lane fell through and the capture replayed as the very landmark
  line it was answered with.
- **C. details vs visit** — DONE (`tests/fixtures/transcripts/2012-details-vs-visit.txt`).
  «НЕ САКАМ ДЕТАЛИ, САКАМ ПОСЕТА» is a visit order. The details lane owned
  «детали» and answered with a description, and the classifier read the leading
  negation as REJECTED, so the pivot asked what he was looking for. Landed:
  `INFO_REFUSAL_RE` — a negated info noun (ne/не, nemam/немам, bez/без within
  three words) is a refusal, never a request; the visit-negation family now
  needs the negation to GOVERN the visit inside the same clause (clause
  punctuation ends the window), so refusing the card no longer reads as
  refusing the visit; and the REJECTED pivot stands down on a visit
  request/interest (a request is not a denial).
- **D. stale subject** — DONE (`tests/fixtures/transcripts/2008-stale-band-subject.txt`).
  The market band (the price context for a flat) was computed for a property
  that was no longer on the table: the chat searched Аеродром, moved to EB 73
  in Центар, and «КОЛКУ ОДАТ ЦЕНИТЕ ЗА СТАНОВИТЕ?» quoted Аеродром's band from
  `slots.location` (the OLD search). Landed: with no area named in the message,
  the flat under discussion owns the scope (`subjectArea` from the anchored row
  beats the inherited `slots.location`), the band names the area it measured,
  and a stale `poiAnchor` from the previous search no longer wins the
  measurement either.
- **E. visits pane** — NEXT — the TUI visits pane listed ЕБ 76 and 58, which were in a
  batch, instead of the visits that were actually scheduled.

## Done means

```
npm run typecheck
npm run test:c                      # the whole suite, compiled
npx tsx scripts/tui-frame-check.ts
npx tsx scripts/tui-pty-check.ts
npm run bank:audit-seeds
npm run eval:turns                  # the field floor
```

Any check that could not run is reported as not run — never as a pass.

RUN THE COMPILED SUITE AT `TEST_CONCURRENCY=4` ON A 4-CORE BOX. At the default
(`cores*2`, so 8) the two heaviest files (`stuck.test.ts`, `tui-pty-funnel`)
starve and the 300 s per-file watchdog kills them — a load artifact, not a
failure (both pass alone, and the whole suite is green at 4: 363 files, 2825
tests). Reach for `TEST_FILE_TIMEOUT` only to diagnose a file that really
hangs; never to make a slow file look green.

---

# The backlog sweep (2026-12-01) — working the 237 queued field lines

`data/turn-eval-backlog.jsonl` is the turn eval's work queue: real client lines
whose recorded lane the COLD replay does not reproduce. "Worked" here means
triaged by class, with the decisions written down — not re-read by hand.

## Result

| | before | after |
| --- | --- | --- |
| field lines collected from `data/route-drift-*` | 315 | 315 |
| pinned in `tests/fixtures/turn-eval.jsonl` | 78 | **125** |
| still queued | 237 | **190** |
| `npm run eval:turns` | 78/78 | **125/125** |

The 47 new rows are **reviewed decisions**, not new evidence: each is in
`tests/fixtures/turn-eval-reviewed.jsonl` with the lane a human decided is
correct and the reason (`why`), and the build pins the reviewed lane instead of
the recorded one. A reviewed row that stops reproducing is *not* pinned — it
returns to the queue and the build prints it as a STALE REVIEW, so a later
change cannot silently break a decision. `tests/turn-eval.test.ts` enforces the
other direction: every reviewed decision must be reasoned, dated and present in
the fixture with its reviewed label.

Why the recorded label needed reviewing at all: the drift label is **evidence,
not truth**. Six rows were logged as `FEE_PUSH`/`FEE_WHY`/`LANDMARK_LADDER`/
`POI_CONFIRM` before the pre-disclosure order existed; today's contract answers
the FIRST objection with the amount-free explanation (no rung) and starts the
ladder on the next one. `INFO_ASK`/`RECOMMEND_ASK` on a per-m² ask were logged
before the `SUBJECT_PER_M2` lane existed. Those are stale labels, and re-queuing
them every rebuild is how a queue gets ignored.

## The 190 that stay queued, by class (the honest remainder)

- **Needs session state the drift row does not carry** — `INFO_ASK` (31),
  `DESCRIBE_TABLE` (14), `POI_CONFIRM` (13), `AVAILABILITY_TABLE` (11),
  `PICK_DESCRIBED` (5), `DISTANCE_BATCH` (5), `VISIT_CANCEL` (4),
  `RECOMMEND_ASK` (4), `PLACE_RING_ROW` (4), `SLOT_TAKEN` (4),
  `PRICE_EXTREME_MORE_EMPTY` (3), `AVAILABILITY_PLURAL` (2), `PLACE_RING_ASK` (2),
  and the singletons. The row records `at/chatId/text/predicted/actual/kind` —
  **no presented property, no pending ask**. "НА КОЈ СПРАТ Е?" cannot be
  reproduced from a cold session because there is no flat to be on a floor of,
  and inventing one would make the eval assert fiction.
- **A lane change that predates today's contract** — `FEE_PUSH → FALLTHROUGH`
  (32): the objection is answered, the *address* is not. See the open item below.
- **Places where the current lane is not yet defendable** — `ENTHUSIASM → OFFTOPIC`
  («SUPER» answered as off-topic), `MARKET_MEMORY` (asserts the flat "was in our
  archive"), `PROPERTY_DESCRIPTION` («Ги исцрпивме сите опции» for a flat the
  client says he is looking at), and `INFO_ASK → PRICE_ASK` for
  «КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД КАТОЛИЧКА?» — a DISTANCE question answered with
  «кажете ми Евидентен број и ќе Ви ја соопштам цената». That last one is a real
  misroute and stays queued as a bug, not a label.

## Fixed while sweeping (each with a regression test)

1. **The pre-disclosure loop** (`tests/fee-nag-ladder.test.ts`, "e2e cold
   intake"). A first objection in the intake states was answered with the
   explanation — correct, no rung — but nothing marked the window as spent, so
   `midFunnelFeeObjection` kept firing: five identical «NAPLATUVATE ?» turns
   served five different `fee.why` variants and `feeRejections` stayed at 0.
   The explanation now records `slots.feeExplained` (a NEW, separate fact — see
   below), the arbiter reads the hesitation family once the fee is told, and the
   ladder climbs rungs 1→2→3→queued from the second objection on.
2. **`feeDisclosed` was the wrong fact to record.** `feeDisclosed && !service`
   is the LOST-MARKET signal that vetoes the ladder, so marking the intake
   explanation as a disclosure sent the next objection to the buy/rent greeting.
   `feeExplained` (the charge has been put to the client, amount-free) is now
   distinct from `feeDisclosed` (the sanctioned figure for a known market was
   served).
3. **A visit-fee complaint filed as the commission ask** (`detectProvisionAsk`).
   «500 DEN ZA POSETA NEMA NIKADE» matched the amount-first arm, which accepted a
   STATEMENT; the turn was answered with the commission terms — the §2 isolation
   breach from the other side. The arm now requires the question shape, and
   «нема никаде» joined the universal nag family (with the fee-referent guard, so
   «nema nikade stan vo aerodrom» stays a stock remark).

## FIXED — the untagged arm (2026-12-01, second pass)

The arm was `Responder.respond()` (`src/llm/respond.ts`, the
`session.state === 'closing'` branch): when no money lane claims a closing turn
it serves the disclosure — or, with a rung burned, the ladder — **deterministically**
(`source: 'deterministic'`, `bankKey: 'fee.ask.*'`). The handler copied only
`bankKey`, so the serve reached `routeLog` with no lane at all: the day files
recorded `ROUTE_UNKNOWN` and the eval saw FALLTHROUGH for a fee the appliance
had just quoted (the 32 `FEE_PUSH → FALLTHROUGH` rows).

What was fixed, each with the row that proved it:

1. **The serve now names its lane.** Next to the responder call the handler logs
   `FEE_ASK` for the disclosure and `FEE_PUSH` for a rung the responder serves.
   Both are registered in `ROUTE_LANES` (+ an `FEE_ASK` row in `ROUTING_ORDER`,
   placed after every fee/visit/agreement lane, because that is the executor's
   own condition: it only serves when nothing above claimed the turn).
2. **The claim was too narrow.** `midFunnelFeeObjection` asked
   `detectFeeNag(text, { feeContext: false })` — right for a bare «не знам»,
   wrong for a message that names the charge. «PARI ZA OTVARANJE NA STAN ?» and
   friends now reach `FEE_NAG_MIDFUNNEL` instead of the responder.
3. **The FSM's explanation legs logged nothing either.** The `fee.why` and
   `fee.rules` legs of the reply chain set the reply and the bank key and emitted
   no tag, so a correct explanation reached the day files as
   `ROUTE_UNKNOWN:unknown.fee.ask`. Both now log `FEE_WHY` / `FEE_RULES`.

Pinned by `tests/fee-nag-ladder.test.ts` → *"no fee turn is ever served without a
route lane"* (a `ROUTE_UNKNOWN` bucket entry is the arbiter's diagnostic address,
logged before a lane claims; what is forbidden is a turn whose ONLY address is
the bucket).

Effect on the eval: three previously pinned `FALLTHROUGH` rows became
addressable. Two are why-questions («zosto pari za poseta?», «IMATE NEKAKVA TAKSA
ZA POSETA?») and are pinned in the reviewed ledger as `FEE_WHY`; the third,
«DOBRO AJDE DA NE ZAMARAM . DOGOVORI MI KE PLATAM 500», is **consent plus a visit
command** answered with a fresh disclosure — a re-disclosure to a client who just
agreed. It stays in the queue as a defect, not a label.

## OPEN — the next two items

- **A consent + visit command gets the disclosure again** (`FEE_ASK` on
  «DOGOVORI MI KE PLATAM 500»). The fee-agreement lane should own it.

## FIXED — the distance ask with no subject flat

«КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД КАТОЛИЧКА?» names a destination and no flat, so every
measuring arm found no anchor and the block fell through to the price lane,
which asked for the EB in order to quote a **price** — the wrong quantity.

Narrowing `detectPriceAsk` on `isDistanceQuestion` was tried FIRST and reverted:
it also killed the price and per-m² lanes («kolku e cenata za 44 ?» and «КОЛКУ Е
ТОА ПОКВАДРАТ» both fell to the feed-error line), which is the lesson — the
downstream lane was right about its own sentences, and the missing claim was
upstream. The fix is the distance lane owning its own unanswerable case
(`noSubjectFlat`: a real place, no named flat, empty batch): it asks for the
Евидентен број in the distance lane's own words and logs
`DISTANCE_SUBJECT_ASK` (new `ROUTE_LANES` row + a `ROUTING_ORDER` row right
after `DISTANCE`, whose fires are the same three slot conditions).

Pinned by `tests/distance-question.test.ts` → *"a distance ask with a named place
and NO flat asks for the flat, never a price"*, which also re-checks that the
price lane keeps its own turn.

## OPEN — the last item

- **A consent + visit command gets the disclosure again** (`FEE_ASK` on
  «DOGOVORI MI KE PLATAM 500»). The fee-agreement lane should own it.

## FIXED — the eval can now replay a line that needs a presented property

The queue's biggest block was structural: a drift row records
`at/chatId/text/predicted/actual/kind` and **no session state**, so a class like
«НА КОЈ СПРАТ Е?» or «IMA LIFT ?» could only be replayed cold — with no flat for
the question to be about. Inventing one inside the eval would have asserted
fiction.

The reviewed ledger now accepts a `seed`: `TurnSeed` in `scripts/turnEvalLib.ts`
(`state`, `service`, `propertyId`, `interestedPropertyId`, `presentedIds`,
`currentBatch`, `feeDisclosed`, `feeRejections`, `location`). `replayTurn`
restores the slots onto a fresh session and still drives the REAL pipeline — no
reply, no lane and no history is copied in, so a seeded row asserts a serve, not
a transcript. The builder pins a seeded row only when it reproduces *with* its
seed, and the seed travels with the pinned row (otherwise `eval:turns` would
replay it cold and fail a decision the builder verified).

First class pinned this way: six `INFO_ASK` lines — «NA KOJ SPRAT E ?»,
«IMA LIFT ?», «kazi mi dali ima lift i na koj sprat e», «KAKO MU DOAGJA TOA PO
KVADRAT?», «DALI E POSLEDEN SPRAT ?», «PARKINGOT KAKO E RESEN ?» — each with
EB 79 seeded as the discussed/presented flat. **185 rows remain queued**, and the
classes that need a *pending ask* (not just a presented flat) still need a wider
seed shape; the mechanism is there for them now.

Eval: **130/130**, fixture rebuilt to 130 pinned (55 reviewed, 0 stale).

## FIXED — the [23:55–04:06] TUI capture (2026-12-01, third pass)

One live test session of the shipped TUI produced three defects; the drift row
`predicted=FALLTHROUGH actual=STOCK_ABSENCE_ASK` for the last turn was the
router being right to be suspicious.

1. **A size waiver cleared itself.** «НЕБИТНИ СЕ СПАЛНИТЕ / ЦЕНА ДО 150 000»
   armed `slots.sizeWaived` in `applySlots`, then the drained-area
   NEW-CRITERIA RELEASE block treated `es.sizeWaived` as a fresh criterion and
   set it back to `undefined` in the same turn. The re-search itself ran waived
   (the batch was found), but the funnel's ask no longer knew that and asked
   «Колку спални соби Ви се потребни…?» of the client who had just released the
   rooms. Clearing is the job of a NAMED size (bedrooms/м²) or a category pivot,
   exactly like `applySlots`' own retirement rule; the block now skips the turn
   that arms the waiver.
   Pinned by `tests/capture-2356-house-stock.test.ts` → *"[23:55] a size waiver
   on a drained area is not cleared by the release block"*.

2. **A stock question was answered as a place confirm.** «КАКВИ КУЌИ ИМАТЕ ВО
   БУТЕЛ ?» names a category, a have-verb and a place — the inventory family the
   ask belongs to — but every arm of that family fixed a wh-word («што …»), so
   nothing claimed it. Its trailing «?» then reached POI-CONFIRM, which measured
   the distance from Бутел to the flat on the table and recited the
   address-on-visit-day refusal. Two repairs, one cause:
   - the grammar now reads the type-named stock ask in all its word orders
     («какви/кои КУЌИ ИМАТЕ ВО X», «ИМАТЕ ЛИ КУЌИ ВО X», «Дали има КУЌИ во X»)
     — `INV_ASK_TYPE_PLACE_RE`, wired into `detectInventoryAsk`,
     `extractInventoryPlace` and `detectAreaHaveAsk`, so the place-CONFIRM lane
     stands down (§4c's "the guard is the criterion the message NAMES", here the
     category + the have-verb);
   - the stock-absence lane's `!areaExhausted` gate now yields when the message
     NAMES the exhausted area: naming it is not a request to leave it, so the
     honest stock answer keeps the turn (a `drugi/nemate?` re-search names no
     area and keeps its release lane). The router mirror reads the same rule.
   Pinned by the same test file → *"[23:56] «КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ ?» is
   answered as a stock question, never a place correction"* (the copy, the lane,
   and `slots.location` staying «Бутел» — the confirm lane had rewritten the
   context to the flat's own area).

3. **A booked visit evaporated in silence.** The owner never answered Turn 0;
   the reminder cap warned the operator with a false claim («Клиентот НЕ доби
   Turn 2 … ни Turn 3» — both turns were still a day of clock away) and then the
   disclosing turns came due and were withheld by the address gate… silently.
   The morning of the visit passed, the location hour passed, the visit hour
   passed, and the client — who had been told a visit was arranged at booking —
   heard nothing at all. Fixes:
   - the cap warning states what is true (the pings stop, the turns are BLOCKED
     and will not be sent unless the address is confirmed) and names the visit;
   - a withheld turn that has come DUE escalates to the operator once per turn
     (`ESC_BLOCKED_GATE`), with the standard turn label + visit hour + the note
     that the client is not getting that message, and the client gets ONE honest
     holding line per visit (the funnel's own «Терминот сè уште го проверувам со
     сопственикот», no street, no false confirmation);
   - the VISIT-END SWEEP moved in front of the address gate: it used to sit
     behind the gate's `continue`, so a withheld turn was never retired and the
     live table held `pending` Turn 2/3 rows for visits months old.
   Pinned by `tests/visit-protocol-audit.test.ts` → *"audit #3b: a withheld turn
   that falls due escalates, and the client is never left silent"*.

## FIXED — what the FULL GATE caught after those three (2026-12-01, fourth pass)

The full `test:c` run (the first one that exercised `7fb18a1`, `0b21c4e` and
`286f3e0` together) reported three failing files. Two were stale expectations
from those commits; the third was a live defect of exactly the kind §0 asks for.

1. **A bare hesitation was reading as a fee nag MID-FUNNEL (live defect).**
   `tests/vodno-seen-pair.test.ts` collapsed 4 of 6 tests: the client's
   «VIE IMAVTE EDEN STAN TAMU , NE ZNAM KOJ BROJ BESE» (a recall of WHICH flat)
   was answered with the fee rationale and the whole pair serve never happened.
   Cause: the 2026-12-01 backlog sweep dropped the context argument from
   `midFunnelFeeObjection`'s `detectFeeNag` call, so the predicate ran in its
   DEFAULT (fee) context — which turns arm 5 ("hesitation / non-acceptance",
   §2's `NEZNAM` rule) ON. That arm is right in a fee funnel (the only open
   question there IS the fee) and wrong before the fee was ever quoted, where a
   «не знам» is about whatever else was on the table. Fix: the lane asks the ONE
   predicate with `feeContext: false` — every referent-carrying arm (negated
   pay, charge pushback, the rhetorical challenge, the practice disapproval,
   the fee-sized complaint) still fires with the context off, so nothing said
   ABOUT the fee is lost; only the referent-free hesitation arm is. Pinned by
   `tests/vodno-seen-pair.test.ts` (all 6 green; the recall asks WHICH card).
   The 2026-12-01 sweep's own diagnosis ("with the doubt family switched off
   neither arm fired") was the misdiagnosis — recorded in the code comment.

2. **`tests/route-drift-day-replay.test.ts` pinned the OLD fall-through.**
   «kolku se razdaleceni od katolicka ?» with nothing to measure used to fall
   through to the price lanes (PRICE_ASK); `0b21c4e` gave the turn its own lane
   (`DISTANCE_SUBJECT_ASK`, the which-flat ask). The assertion now expects that
   lane and also checks mirror == serve. Comment in the test says why.

3. **`tests/router.test.ts` pinned FALLTHROUGH for two closing-state families.**
   Both predate the `FEE_ASK` row: the responder serves a closing turn
   deterministically and the handler now logs the lane, so the mirror predicts
   FEE_ASK where it used to predict nothing. The assertions were rewritten to
   what each test is actually for — the «inFORMiraj» test now pins
   `notEqual(…, 'DOCUMENTS_ASK')` (its stated intent) and the promoted-backlog
   line pins FEE_ASK, verified through the real handler (a closing session with
   EB 66/42 on the table serves the deterministic closing line and logs FEE_ASK).

KNOWN GAP (found while rewriting #3, not fixed here — CLOSED in the fifth pass
below): in `closing` the
agreement / contact-request family («STAPI VO KONTAKT I INFORMIRAJ ME»,
«informiraj me», «koga ke me informirate?») moves the session to
`contact_collection` and serves the contact ask with **no route lane at all**, so
the mirror's closing fallback reads those turns as FEE_ASK — a predicted lane the
executor never logs. The serve itself is correct (contact ask, fee-before-contact
order respected); what is missing is the tag. When the contact-ask serve gets its
lane, this row narrows and the router assertion for that family can pin a lane
instead of a negative.

Still open (unchanged at the time; CLOSED in the fifth pass below): a consent +
visit command («DOGOVORI MI KE PLATAM 500») gets the disclosure again — the
fee-agreement lane should own it.

## FIXED — the two KNOWN GAPs above (2026-12-01, fifth pass)

Both items left open by the fourth pass were the same disease in two places: a
correct serve with no lane, and a detector reading our own client's verb as our
own paperwork. Reproductions: `tests/contact-ask-lane.test.ts` (all four fail on
`ff54fc0`, pass after).

1. **The contact ask is a lane now (`CONTACT_ASK`).** In `closing`, any
   agreement opens contact collection — the classifier's deterministic
   `FEE_AGREED` (agreement, or an explicit fee commitment, with its nag /
   negated-pay / why overrides) — and the responder then serves the name+phone
   ask deterministically. That serve logged nothing, so the mirror's closing
   fallback (FEE_ASK) contradicted it on every such turn. `inbound.ts` now maps
   the responder's `contact.ask*` key to `CONTACT_ASK`, and `router.ts` carries
   ONE row for it: the classifier's closing gate, plus the state's own fallback
   (in `contact_collection` the responder answers whatever the SIMPLE_DISPATCH
   table did not claim — so the mirror asks that table first, and praise keeps
   ENTHUSIASM). The row sits after every fee lane and before FEE_ASK, so a
   disclosed fee with a plain «да» keeps FEE_AGREED_FIRST.

2. **A consent + visit command is not residue, and not paperwork.**
   «DOBRO AJDE DA NE ZAMARAM . DOGOVORI MI KE PLATAM 500» reached the money
   arbiter with money vocabulary and no money claim, so it was addressed
   `unknown.fee.command` — an unregistered tag on a turn whose serve was the
   contact ask. Consent is not a money failure: the bucket now excludes an
   explicit fee commitment (`detectFeePaymentAgreement`), and the lane above
   names the serve. The same message also hit the DOCUMENTS lane: the documents
   noun arm matched the ARRANGE VERB «договори» (`договор` + the plural `и`),
   so the commitment got the paperwork checklist. The arm now accepts the noun
   family only — `договор`, `договорот`, `договорите`, and the determiner frame
   («какви/кои/тие/овие/два/три/повеќе договори», «договори за купување…») —
   which is the same class as the `fakj`/`erot` collisions in §4.

Sibling sweep (the reason the mirror stopped lying):

- the second prediction after `loadProps` (`refinePrediction`) re-read the
  session the FSM had just mutated, so a closing→contact_collection turn was
  re-predicted from the NEW state (`PROXY_CONTACT`, a block that had already
  been skipped). It now predicts from the turn's ENTRY state and only replaces
  the prediction with a POOL-decided lane (`PLACE_RING_ASK`), which is the only
  fact the load adds.
- `DOCUMENTS_ASK`, `MORTGAGE_ASK` and `NEGOTIATE` allow `contact_collection` in
  `SIMPLE_DETECTORS`, but their mirror rows did not, so the mirror predicted a
  lower row while `dispatchSimple` served the lane. The rows now carry the
  executor's state list verbatim.

Verified: `tsc --noEmit`; `test:c` 365 files / 2838 pass / 0 fail (wall 2072 s);
`npm test` (tsx) 2838/2838; `tui-frame-check`; `tui-pty-check`;
`bank:audit-seeds` (0 contract violations, 0 offensive false positives).

---

# The street queue (2026-12-07) — the live audit's 17 findings

`npm run audit:streets` over the 44 live flats (verdicts:
`data/street-audit-2026-12-07.jsonl`) saw 32 distinct streets: 20 known to the
map, 17 with a settled area, 0 bound through a spelling fold; **17 violations,
23 warnings**. The eight `place-address` rows are NOT defects — «ТЦ ОЛИМПИКО»,
«БИСЕР», «ЧАИР», «КОЗЛЕ» are complexes/municipalities and must keep the place
lane.

The 17 are three causes and one decision. Work them in this order.

## S0 — FIXED while triaging: the house-number marker ate street names

**Defect.** `normalizeStreet` stripped a bare «бр» anywhere after whitespace
(`/(?:^|\s)бр\.?\s*/i`), so the feed's «КАЈ БРАНКА» (EB 85) normalized to
«кај анка», and a «БРАЌА …» street lost its first two letters — a key the map
can never hold. The audit surfaced it by printing a street string nobody wrote.

**Fix.** The marker must be followed by the house-number DIGIT
(`/(?:^|\s)(?:бр|br)\.?\s*(?=\d)/i`); Latin «br. 9» is the same marker in the
feed. Pinned in `tests/street-spellings.test.ts` → *the house-number marker
never eats the first letters of a street* (fails on the old regex on both
«КАЈ БРАНКА» and «БРАЌА МИЛАДИНОВИ 8»).

### S1 — two rows carry a placeholder instead of an address (data entry)

| EB | address | audit verdict |
| -- | ------- | ------------- |
| 56 | «НЕПОЗНАТА» | `street-unknown`, 0 map rows |
| 58 | «НЕПОЗНАТА» | `street-unknown`, 0 map rows |

**Action (operator/Ana):** type the real street on both cards. Nothing in the
product can infer it, and the audit must keep shouting until the field is true.

### S2 — six addresses are PLACE DESCRIPTIONS, not streets (feed shape)

| EB | address as typed | what it is |
| -- | ---------------- | ---------- |
| 41 | «ЃОРЧЕ КАЈ ПАЗАРЧЕТО» | landmark («Ѓорче» + «кај пазарчето») |
| 42 | «КАЈ КАТОЛИЧКА» | landmark |
| 46 | «ШАМПИОНЧЕ КАК КИПЕР МАРКЕТ» | landmark |
| 48 | «РУСКИТЕ ЗГРАДИ (КАЈ СИТИ МОЛ), КАРПОШ III» | complex + quarter |
| 69 | «СПРОТИ БРАЌА РИБАР» | landmark («спроти» = opposite) |
| 85 | «КАЈ БРАНКА» | landmark |

**Decision.** These rows are anchored by the landmark (the places lanes own
«во близина на …»); a street answer is not applicable, so the reader stays
silent and the funnel keeps asking. Do NOT teach the street reader to guess a
street behind a landmark — that is the [22:03] class of bug (a landmark phrase
answered as a place the client never asked about). **Action (operator/Ana):**
where the real street is known, put it in `adresa` and keep the landmark in the
description; otherwise leave it — an honest `street-unknown` is the correct
verdict. S2 closes when the card's address is a street, OR the operator records
the landmark here as the intended address for that card.

### S3 — five real streets have ONE map address row (map coverage)

| EB | address | map rows |
| -- | ------- | -------- |
| 38 | «РАМПА» | 1 (also verify: it reads like a landmark) |
| 59 | «ПАЛОМА БЈАНКА» | 1 |
| 70 | «ВЛАДИМИР ПОЛЕЖИНОВСКИ 23» | 1 |
| 79 | «ВЛАДИМИР НАЗОР бр.26-2» | 1 |
| 91 | «Гјуро Гјоновиќ Маџар Маало» | 1 |

**Decision.** A street's area is a consensus of its extent (both ends + middle);
one address row has no extent to sample, so the reader is right to refuse. The
fix is map data, not a lower threshold (a threshold of one would answer a
street's area from a single point and silently inherit that block's quarter).
**Action (map owner):** add the missing address rows for these keys; each
`street-unknown` clears as its rows arrive. S3 closes when `streetSampleRows`
returns ≥2 for every key above.

### S4 — three boulevards split across quarters (keep the question)

| EB | street | what the map says |
| -- | ------ | ----------------- |
| 73, 89 | «АСНОМ» | 110 address rows along the boulevard; 3 samples in >1 area |
| 75 | «КУЗМАН ЈОСИФОВСКИ ПИТУ» | split |
| 51 | «МАЈКА ТЕРЕЗА» | split |

**Decision — keep the question.** A boulevard that crosses quarters has no one
area; the funnel asks which part of the city instead of inventing one. The
where-is lane (2026-12-07) already names the quarters its samples cross. If a
row-specific answer is ever needed, the card's own `naselba` is the fact to use
(the operator sees it on the card) — never a centroid. No code change.

## Done means for this queue

- `npm run audit:streets` exits 0, or every remaining verdict has an accepted
exception written next to its EB above (the S2 landmark form).
- The audit is a work list, not a merge gate: it is not part of `npm test`.
- Evidence anchor: `data/street-audit-2026-12-07.jsonl` (44 rows).
