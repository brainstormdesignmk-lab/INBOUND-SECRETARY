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
