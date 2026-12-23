# Working rules for Lina (inbound_final)

This file is the standing contract for anyone (human or agent) changing this
repo. It is deliberately the FIRST thing to read: most of it is written in blood
from real field incidents, and every rule here has a test behind it.

## 0. The owner's standing directive (do not make them repeat it)

> Address limitations FULLY and fix them the harder, right way — for appliance
> reliability and future maintenance. No half-assed job because it is easier.
> No shortcuts, no patches. Straight, clean, bulletproof code, no matter the
> time.

**PROFESSIONAL GRADE IS THE FLOOR, NOT THE GOAL.** A green test suite does not
make a partial implementation done. Build the full spec — calibration, explicit
abstain classes, versioned feature layouts, cost-weighted gates — or mark the
clause OPEN in `docs/classifier-build-runbook.md` and say so out loud. "It
passes the tests" is never a reason to ship the smaller version: this repo is
an appliance, and the parts that rot quietly are the parts that were cut short.

Concretely, that means:

- When a bug is found in a code path you are touching, FIX the cause — including
  the sibling cases. If a refusal shape is broken, sweep the whole family. If a
  lexicon stem misfires, sweep the whole lexicon against the shipped copy.
- Never weaken an assertion, skip a test, swallow an error or add a suppression
  to make a check green. If an expectation was wrong (a typo in the test, a
  phrase that only one bank variant uses), fix the EXPECTATION and say why in a
  comment.
- Verify the artifact through the interface the user/operator actually uses —
  for the TUI that is a real terminal (see §3), not a mock of one.
- Report what did NOT work as a limitation. Never present an unrun or failed
  check as a pass.
- **NEVER LEAVE A NAMED FIX FOR LATER (the owner, 2026-11-29, third time).**
  When a defect has been diagnosed, fix it in the SAME pass — including the
  sibling cases — or say plainly in the reply that it is OPEN, why it cannot be
  fixed safely yet, and what the exact next step is. Offering the owner a
  "suggestion" for work HE ALREADY ASKED FOR is not a delivered item: it reads
  as a promise to do later what he was told to do now. Before starting a fix,
  read this bullet; before declaring the work done, re-read the reply being
  prepared and confirm that every item the owner named is either fixed and
  verified or explicitly OPEN with a reason — never quietly deferred.

## 0a. The work order: "do it" means ALL of it

The owner has said this twice and it is not negotiable:

- **"DO IT" = every item on the list AND everything that surfaces while working.**
  A defect found in the middle of a task is part of the task — fix it in the
  same pass, with its regression test, before you report anything.
- **NO "NOT DONE" LIST.** An open item in a report is a broken promise, not
  honesty. The report may only contain what shipped, what was checked, and what
  is genuinely blocked on an outside fact (a host that is off, a key that does
  not exist) — never something that was simply left for later.
- **ASK DURING THE WORK, NOT AFTER IT.** If the owner's decision is needed, ask
  at the moment it comes up, keep working on everything that does not depend on
  it, and finish the rest as soon as the answer lands.
- **RUN THE GATES ONCE.** Batch the fixes, then run the full gate set once at the
  end. Re-running the whole suite after every small edit is an hour burned per
  round trip — iterate with the one affected file, then gate once.
- A worker, not a philosopher: state the finding in one sentence, fix it, show
  the check.

## 1. Verification before declaring anything done

THE GATE IS SPLIT BY MOMENT, NOT BY COVERAGE. Every file and every assertion
still runs before a deploy; the per-change run is the FAST TIER of the SHARDED
runner (`tests/tiers.json`), so a fix is gated by the fast tier and a phase is
gated by the full gate. There is no second test implementation: all three tiers
run through `scripts/test-run.mjs` (one process per file, esbuild bundle, one
TAP file per file, map REQUIRED).

```bash
npm run typecheck                       # tsc --noEmit
npm test                                # FAST tier (same as test:fast): the per-change gate
npm run test:changed                    # DEFAULT narrow loop: diff-reaching tests + smoke
npm run test:slow                       # SLOW tier: class tables, sweeps, seed audit
npm run test:eval                       # EVAL tier: V1 turn eval + offline exam
npx tsx scripts/tui-frame-check.ts      # headless layout/painter invariants (predeploy tier)
npx tsx scripts/tui-pty-check.ts        # the REAL TUI under a REAL pty (predeploy tier)
npm run bank:audit-seeds                # contracts + offensive false positives (also in slow tier)
npm run exam:offline -- --strict        # the free-mode measurement (also in eval tier)
```

Before a deploy, or whenever the owner asks for the authoritative run:

```bash
npm run gate                            # typecheck + fast + slow + eval; writes logs/gate-local.log
npm run gate:predeploy                  # real TUI frame/PTY checks + PTY tests; writes logs/predeploy-gate-local.log
```

`npm test` IS the fast tier now (not the old serial `tsx --test` path).
`scripts/release-gate.sh` runs typecheck, then fast, slow and eval in that
order under one exit status, streaming every step into `logs/gate-local.log`
with the legacy `*_EXIT=N` markers. The runner is the same execution model for
every tier (one process per file, same esbuild `require.main` define), just
with one TAP file per file so parallel output cannot shred a failure. Do NOT
quote the old 839 s / 14 min figure: that was 276 files with the geo lanes not
enforced.

`tests/tiers.json` is the DATA that defines the tiers. Each test file belongs
to exactly one tier: slow, eval and predeploy name their files, and fast
includes `tests/**/*.test.ts` minus those files. A file in a tier that names
`checks` or `commands` (the TUI frame check and real-PTY check in `predeploy`,
`bank:audit-seeds` in `slow`, the offline exam in `eval`) runs after its test
files only when they all passed. The predeploy tier is separate because a real
terminal under the loaded batch pool times out without a code defect. Never
make a tier green by dropping a file: run `npm run test:c` or `npm run gate`
for the whole suite.

### The fast loop (do NOT spend 5 minutes per fix)

```bash
npm run test:smoke                                     # ~30 s  grammar/lexicon/router core
npm run test:t -- tests/<the files you touched>.test.ts # seconds, exactly those files
npm run test:changed                                    # only the tests the diff reaches (+ smoke)
npm run test:integration                               # handler + sqlite + geo + net
npm run test:c                                         # ALL files, sharded, ignores tier split
npm test                                                # fast tier only (tests/tiers.json)
npm run test:fast                                       # same as npm test
```

All levels run through `scripts/test-run.mjs`: esbuild bundles the selected
files (one invocation, the `require.main` define keeps CLI bodies from running),
then each FILE runs in its own process with its own TAP file under
`.bench/tap/` — so a parallel run can never shred a `not ok` block between two
files' output, which is why the gate used to be run serially at ~55 min. The
runner also kills any file that goes SILENT for `TEST_FILE_TIMEOUT` (default
300 s) after its first completed test and reports it FAILED, so a hang cannot
wedge the gate. Before that first result a single long sweep test gets 900 s:
the TAP header is not progress (street-band-anchor-sweep prints it at once and
then works for 150-510 s), and a file that produced zero passing subtests is
FAILED, so a crash cannot read as green. A tier may set its own
`fileCeilingSeconds` in `tests/tiers.json` (slow uses 5400 s for the 641-row
answer-forms table and the landmark table under 8-way contention); the idle
watchdog still kills a real hang, and `TEST_FILE_CEILING` overrides the tier
value.
`TEST_CONCURRENCY=n` sets files in flight (default `cores*2`; measured at 7.6x
of the 8 slots, so raising it further buys little).

`--changed` follows STATIC relative imports upward from `git diff <base>` (plus
untracked files) and runs every test that reaches a changed file, plus the
smoke set — a one-file leaf fix is seconds, while a core file (`inbound.ts`) is
most of the suite because almost every handler test imports it. Runtime paths
(the classifier's `require(scripts/route-nightly.ts)`) are not in the graph, so
the smoke set is the floor, never a single guessed file.

`npm run test:profile` runs the full suite and writes `.bench/test-profile.json`
(per-file wall time) — use it to pick the next target instead of guessing.

THE TIERS ARE DATA, NOT PROSE: `tests/tiers.json` names the slow and eval
files (fast is the remainder) and the non-test checks each tier runs. The gate
and `test:c` always run every tier's files; adding a file to a tier is a
measurement from `npm run test:profile`, never a convenience. `scripts/test-slow.json`
is the legacy pre-tier list kept for `--skip-slow`; the new gate reads
`tests/tiers.json`. The PTY funnel alone boots the real TUI for minutes under
the loaded pool and MUST run before a deploy, together with the full gate.

Every one of these must pass. `npm run bank:audit-seeds` also runs the P5
offensive sweep over all seeds and learned variants.

BATCH THE FIXES, ONE GATE (owner's standing rule, 2026-12-09): when a batch of
related defects is on the table, implement ALL of them first, then run the gate
ONCE over the whole batch. Do not run the full gate after each individual fix —
a green run on half the batch proves nothing about the other half, and a second
full run wastes an hour. Targeted tests while iterating are fine; a fix ships on
the fast tier, and the AUTHORITATIVE phase run is one full `npm run gate` at the
end, on every fix that ships together.

MAP-DEPENDENT TESTS MUST NOT SKIP IN CI. `tests/support/map.ts`
(`skipWithoutMap`) turns a missing `skopje-pois.db` into a FAILURE whenever `CI`
is set or `LINA_REQUIRE_MAP=1`, and `tests/map-required.test.ts` asserts the env
var and the street rows the geo lanes need. A green suite whose geo checks all
skipped is the `/state` lesson one level up: locally skipping is fine, CI must
set `SKOPJE_POIS_DB`.

THE DEPLOY GATE IS ONE COMMAND: `npm run gate` (`scripts/release-gate.sh`)
refuses to start without a real map (process env, else `~/.lina/lina.env`),
exports `LINA_REQUIRE_MAP=1`, then runs typecheck, the fast tier, the slow tier
(which carries `bank:audit-seeds`) and the eval tier under one exit status,
streaming to `logs/gate-local.log`. The real TUI frame/PTY checks and PTY tests
are the separate pre-deploy gate (`npm run gate:predeploy`, script
`scripts/predeploy-gate.sh`), run on the deploy host where the loaded batch pool
cannot time out a real terminal.
`.github/workflows/deploy-gate.yml`
runs that same script on the appliance's SELF-HOSTED runner — a GitHub-hosted
runner cannot build this checkout (`src/geo` is an untracked symlink into the
maps repo and the DB is not in git), so the workflow re-links the geo checkout
and calls the gate instead of re-listing its checks.

When the question is "are the LLMs actually connected?" (the answer lives
outside the repo — see §6), run the LIVE check instead of inferring it from the
code. It needs keys + network, so it is deliberately NOT part of `npm test`:

```bash
npm run llm:live-check:fast   # config, every Gemini key, Groq, all brain modes
npm run llm:live-check        # + the shipped TUI under a pty (/status, /brain …)
```

It asserts each Gemini key individually, the hybrid/gemini/groq clients, and the
REAL `Responder` escalation path in every `/brain` mode (free mode still
escalates to a real brain — that is the knowledge-based dispatch contract). A
429 is reported as a spent quota window (the key is valid, rotation skips it),
never as a missing LLM.

## 1b. A green gate is not a deploy — the boxes follow every fix

THE HABIT (owner's instruction, 2026-11-24): after a fix LANDS on the
workstation, ship it to atom01 (live) and T60 (standby) the same session. The
fleet serves its own `dist/` copy, so a fix that is only in this tree is not
deployed — and a box left three weeks behind looks healthy from `/health` while
answering with old copy. (atom4 is the RELAY — never deploy LINA there.)

```bash
npm run atoms:status                     # what each box actually runs
# 1) MAP DATA FIRST (maps-realestate repo), so the restart in step 2 boots onto it:
#    cp a timestamped backup, rsync data/skopje-pois.db to each box, then verify
#    the sha256 AND `select value from meta where key='map_version'` remotely.
# 2) then the code — both scripts build dist/ here, rsync, restart, verify /health:
npm run atoms:deploy                     # atom01
npm run t60:deploy                       # T60 standby
```

- Order matters: a running bot holds the DB open, so swap the file first and let
  the deploy's restart reopen it.
- Prove it by CONTENT, never by timestamp: `sha256sum dist/index.js` on the box
  must equal the workstation's, the new code's own strings must be present in
  `dist/`, and the boot line must print the new `[offline-map] N POIs / M
  addresses`. "rsync ok (0 entries changed)" is not that proof — the count is
  only itemized on `--dry-run`.
- Map CODE ships inside `dist/geo/*.js` (a symlink resolves at build time); the
  `maps-realestate/src/geo` on a box is a link target for `link-geo.js`, not the
  runtime path, so a stale copy there does not make the bot answer from it.
- Both `SKOPJE_POIS_DB` paths point at each box's own `maps-realestate/data/` —
  a map deploy that lands anywhere else is invisible to the bot.
- Push `main` on both repos once the gate is green: an unpushed commit exists on
  one disk only, and the boxes are deployed by script, so nobody else can fetch it.

## 2. The two money ladders (the most expensive area to get wrong)

There are TWO independent money topics, each with its own four rungs, counter
and copy:

| topic | counter | rungs |
| --- | --- | --- |
| visit fee (500 ден buy / 300 ден rent) | `slots.feeRejections` | `fee.ask.*` → `fee.persuade.1.*` → `fee.rule.hold` → `fee.decide` |
| rent commission (50% under 1.000 €, one month at 1.000 €+) | `slots.provisionRejections` | `provision.persuade.1.rent` → `provision.rule.hold` → `provision.decide` |

THE ISOLATION CONTRACT: resisting the commission never burns a visit-fee rung,
and resisting the fee never burns a commission rung. Tests:
`tests/fee-serve-routing.test.ts` (`e2e isolation`, `commission refusal shapes`).

NAG ORDER (both fees, one rule): a nag is ANY resistance — charge accusation
("PARI ZEMATE ZA POSETA ?"), value complaint ("MNOGU NEKAKO 500DEN…"),
universal/"only you" ("NIKOJ NE NAPLATUVA…"), refusal, or a charge question.
Each nag burns exactly ONE rung on that fee's own counter:
1 → `fee.persuade.1.<service>`, 2 → `fee.rule.hold`, 3 → `fee.decide`,
4 → `fee.graceful.close` + queue. Complaints and "nobody charges but you" are
NAGS (they used to be free fee.why answers, which stalled the ladder forever).
A RHETORICAL CHALLENGE is a nag too: `KAJ SE VIDELO PARI ZA OTVARANJE STAN`
(place-word + attribution verb — каде/кај/од каде + виде/гледа/пишува/чита/најде
— beside fee traffic), `KADE PISE DEKA SE PLATKA ZA POSETA`, and a money noun
+ viewing noun with no charge verb at all (`PARI ZA OTVARANJE STAN`).
THE LOCATION LANES STAND DOWN ON FEE TRAFFIC (`isFeeTraffic`): a каде-shaped fee
challenge is NOT a place question — the [22:03] capture read the clause as a
place ("VIDELO PARI ZA OTVARANJE STAN"), missed the lookup, and answered with a
landmark + maps pin for a place the client never asked about. `detectWhereIs`
and `isWhereLandmarkQuestion` return undefined/false on fee traffic; genuine
where-is / landmark questions (`KADE SE NAOGJA GEOLOSKI ZAVOD?`) are untouched.
THE WHY-WORD DECIDES THE LANE BY POSITION: a why-word that LEADS is the
explanation lane (`zosto barate pari za poseta?` → `fee.why`, no rung), while a
why-word TRAILING an accusation is the accusation itself
(`PARI ZA POSETA ZEMATE ? ZOSTO?` → nag, rung 1). The client named the money
first and appended the why as an afterthought.
THE BARE CHARGE QUESTION COUNTS (the [13:09] capture): «NAPLATUVATE ?» — the
whole message is the 2nd-person charge verb and a question mark — is a nag and
climbs rung 1. Families that demand an object noun or a negation miss it, and
the funnel re-serves the SAME fee.ask disclosure (the re-disclosure bug). The
arm is whole-message anchored, so a longer sentence keeps its own lane, and a
payment-METHOD ask («плаќате со картичка?») stays out.
EVERYTHING NON-POSITIVE CLIMBS TO THE END (the [22:0x] field rule, buy AND
rent): a bare hesitation (`NEZNAM`, `OVA NE GO OCEKUVAV`, `ne sum siguren`,
`se mislam`, `ne znam dali da platam`) burns rung 1 — before this it was
answered with the `fee.ask.*` copy AGAIN (the re-disclosure bug) and burned
nothing. MID-ORDER EXITS: a POSITIVE ("DOBRO, SE SOGLASUVAM SO USLOVITE") goes
to contact collection (`contact_collection` + the contact ask) and never burns a
rung; a goodbye ("NE FALA, CAO") runs the bye protocol. Scheduling/location
hesitations are NOT resistance: a timing word (`ne znam koga ke mozam`), a day
word or a каде-word (`ne znam kade e stanot`) keeps its own lane.
PRACTICE DISAPPROVAL IS A NAG (the [23:12] capture): a dislike verb plus a
POLICY noun (`NE MI SE DOPAGJA VAKOV PRINCIP NA RABOTA`, `не ми се допаѓа
вашиот пристап`, `не ми е ок оваа политика`) burns a rung — the client is
rejecting the fee MODEL. A dislike with no policy noun is about a PROPERTY
(`ne mi se dopagja stanot`) and keeps its lane, and a policy ASSERTION
(`тоа се правилата на агенцијата`) is still the `fee.rules` explanation — no
rung (pinned in `tests/fee-serve-routing.test.ts`, the [12:40] e2e).
THE PER-VISIT MATHS QUESTION CLIMBS ONCE THE LADDER IS CLIMBING (the [19:40]
capture): «ZA SEKOJ STAN STO KE SE POSETI PO 500 ?» is `detectFeePerPropertyAsk`
(a per-unit marker + a viewing anchor + a fee-sized figure, currency optional).
On a FRESH question it gets `buildFeePerProperty` — rule confirmed, the client's
own sum named, no rung burned. Once `slots.feeRejections >= 1` it is just
another nag: the lane serves the rung ALONE (no maths prefix) so rung 3 is the
binary decision, never a re-explanation of terms the client already rejected.
The price lanes are vetoed on it (`isFeeTraffic`/`isFeeFrame`/per-property /
fee-amount) — the field answered this very message with `price.negotiate`.
NO PIVOT OUT OF A NAG: `detectCheaperSearch` is vetoed on `detectFeeNag`, so a
fee objection can never be answered with a cheaper-property pair — the [23:12]
burst pivoted to EB 56 + EB 42 instead of finishing the ladder with the binary
question (`fee.decide`: book under these conditions or not — your call).
NOT nags: positive consent, a neutral how-much/why question (`kolku e za
poseta?`, `zosto naplatuvate?` — including the normalised `зосто` spelling),
`prv pat slusam`, the surprise reaction (`OVA E NESTO NOVO` stays on
fee.why — it is not resistance), and A STOCK/SHOW COMMAND (`ПОКАЖИ ГИ
СИТЕ`, `ПОКАЖИ УШТЕ ШТО ИМА`, `САКАМ ДА ГИ ВИДАМ СИТЕ`): «покажи» is also a
viewing noun and «сите» a universal word, so the universal arm read a show
command as the "all agencies show for free" claim and burned visit-fee rung 1
instead of serving the batch. `detectMoreStockRequest` is the veto, in
detectFeeNag itself (the [08:19] capture's sibling).
THE FEE-EXISTENCE QUESTION IS NOT A RUNG, in EVERY spelling of the charge: a
HAVE-word beside a fee noun (`ИМАТЕ НАПЛАТА ЗА ПОСЕТА?`, `има ли такса?`) is the
[01:23] explanation lane (fee.why), never persuasion. `наплата` is the everyday
charge NOUN and it also carries the charge STEM, so the nag arm read the
question as an accusation until the noun joined the existence frame — and
`detectProvisionAsk` stands down on the frame, so the commission lane can never
answer the visit fee. One-letter slips of the long fee nouns (`НАПЛАА` =
наплата) are read by `fuzzyHasToken` (edit distance ≤1, tokens ≥5 letters) inside
the same frame; the NEGATED frame (`НЕ ТРЕБА НАПЛАТА/ТАКСА`, `НЕ САКАМ
НАПЛАТА`) is a REFUSAL that climbs the ladder. Noun endings, never the bare
stem: `наплат…` also spells the verb, and `naplatuvate za stanot?` is a
property question.
A NEGATED AGREEMENT IS NEVER FEE CONSENT: `detectFeePaymentAgreement` refuses
negated-red phrases ("не ви е во ред, пари за посета земате зошто" contains
"во ред" and used to read as the yes → a resisting client pushed into contact
collection, the rent-capture class).
`detectFeeNag` is the one predicate (grammar families: stems + `\p{L}*`
inflections after `normalizeMc`, so word order, clitics and script do not
matter); both handler legs (fast path + FSM leg) must route through it, and the
classifier must never let a nag stand as `FEE_AGREED`.
THE DISCLOSURE TURN IS NEVER CONSENT: a visit command ("KONTAKTIRAJTE GO",
"DOGOVORI MI") is also an agreement token, so the turn that serves any
`fee.ask.*` clears `viewingFeeAgreed`. Without that, the client's next message —
even a fee question — jumped straight to contact collection (the rent capture).
THE VISIT IS THE FLATS THE CLIENT NAMED (the [06:33] capture): «BI GI POSETIL 57
I 59 AKO SE SLOBODNI» was answered with «Посетата е за становите со Евидентни
броеви 57, 42 и 59 … За 3 недвижности тоа е вкупно 900 денари» — two asked for,
three served, because the set was `currentBatch + presentedIds`. A client who
names numbers has CHOSEN the partner of a pair is not his. `namedVisitEbs`
(`src/llm/deterministic.ts`) is the one extractor and `multiVisitEbs` (handler)
the one build, used by BOTH the fee subject line and `startChainIfNeeded`: the
named flats (his order) when he named any — one name is a ONE-FLAT visit — else
the whole batch, capped at four. A number is a flat only when it is ON SCREEN
and carries no unit (евра/денари/м²/спални), no clock and no thousands group, so
«до 57 000 евра» names nothing to visit. Several properties mean several OWNERS:
`pluralizeOwnerRefs` in `src/llm/prompts.ts` turns the served disclosure's «да
го исконтактирам сопственикот» into «да ги исконтактирам сопствениците» (the
object marker «го»→«ги» too) while keeping the bank's wording verbatim — the
one fact a multi-flat visit adds. Pinned in `tests/visit-named-ebs.test.ts`
(it swept EVERY `fee.ask.rent` variant, not one rotation).
THE NAMED SET IS REMEMBERED (`slots.visitEbs`, the [11:18] V16K11 capture):
«DOGOVORI MI DA GI POSETAM 82 I 77» is answered by the FEE disclosure and then
by contact collection, so three turns later the client says only «AJDE
DOGOVORI MI ZA OVIE DVA» — no number in his message. Without the memory the set
fell back to `currentBatch + presentedIds` and the route asked the owners of
84, 82, 77 AND 53 for a two-flat visit that then never closed. Rules, all in
`multiVisitEbs` (the one build, used by the fee subject line AND
`startChainIfNeeded`): a naming is stored in his own order; a deictic plural
(«овие два», «тие две») resolves to the stored set while those flats are still
on screen; «сите што ми ги покажа» is the ONE phrase that widens to every card
shown; with nothing named and nothing remembered the visit is `currentBatch`
(the pair on the table), never every card ever presented. A MID-ROUTE RENAMING
rebuilds the stops to the new list (narrowing runs BEFORE the term restart, so
the restart asks the new first stop; the answers of a flat that stays are
kept), and the pair-identity lane stands down while a route is running and the
message carries a term (`narrowingRoute`, applied in BOTH the executor and the
`infoPairIdentity` probe — the router mirror). Two ЕВ numbers never eat the
clock beside them: «82 I 77, CETVRTOK VO 17:00» matched the digit-minutes arm
with hour 82, the rejected match skipped «VO 17:00», and the day-alone rule
invented 12:00. Pinned in `tests/visit-deictic-named.test.ts`. A PLAN ALREADY ON FILE is repaired
by the operator tool, not by hand: once every stop has an owner answer the chain
has no verdict left to advance it, so `npx tsx scripts/visit-plan-repair.ts
--chat <id> --ebs 82,77` rebuilds the stops to the named set (keeping the
answers of a flat that stays) and runs the product's own `finishChain` to solve
and serve the route — the same transition a last verdict would have run.

## 2b. Two room categories, one cap EACH (`slots.categoryBudgets`)

«DVOSOBEN MOZE DO 90000 I TROSOBEN DO 150000» is not "2 rooms + budget". The
[19:14] capture served two ДВОСОБНИ, one of them 110.000 — 20.000 over the cap
the client had named FOR THAT CATEGORY (the 150.000 of the трисобен leg had
become the only budget, and the second category was dropped).

- `detectCategoryBudgets` (`src/llm/deterministic.ts`) pairs each figure with
  the category BY POSITION — each category owns the text up to the next one and
  takes its first figure; a figure BEFORE the first category belongs to it, and
  an already-capped category hands its stretch figure to the next uncapped one
  (the reversed «do 90000 dvosoben» order). One source of truth: the money scan
  (`collectMoneyMentions`) is the SAME one `detectBudget` uses.
- It lands as `slots.categoryBudgets` (room → its own cap), with
  `bedroomsMin/Max` + `bedroomsAlt` carrying the categories and `slots.budget`
  holding the HIGHEST cap so every other lane keeps one honest figure. An exact
  room count or a plain range retires the split (`applySlots`).
- SERVE: `categoryPairQueue` interleaves one card per category per batch, each
  filtered by ITS OWN cap, nearest to the named place first (inside each
  category), and the nearer of the two leads. A drained category hands the
  batch to the survivor (two cards a turn).
- HONESTY: the drain sentence is decided where the batch is carved
  (`categoryDrainNote`) and applied at the send choke, so no serve lane can drop
  it; when every category is drained in the area the turn offers BOTH pivots —
  «друга населба или во друга категорија». Figures come from the slots, never
  hardcoded. Pinned in `tests/category-budget-pairs.test.ts`.
- TWO TRUTHS, TWO SENTENCES (the [03:45] capture): a category the client has
  NEVER seen a card of, in THIS geography, is a gap in the system — «Моментално
  во системот нема двособни до 120.000 евра во Аеродром — Ви покажувам
  трoсобни» at the START of the serve; «Тоа е сè што имав двособни до 120.000
  евра …» is for one that WAS shown and has now run out. `slots.categoriesServed`
  therefore carries `categoriesServedGeo` (location + place anchor): a pair
  served in Центар says nothing about the stock around a landmark named next,
  and without the key the wording lied in both directions. The drain key
  (`categoryDrainedTold`) includes the same geography, so the line is spoken
  once per fact, not once per chat.
- THE SAME SENTENCE COVERS EVERY CATEGORY (`noStockLine`, the [03:45] rule
  applied to every type): a plain single-category miss is a system gap too,
  never the old generic «немам недвижност што одговара на Вашите критериуми». The subject is the client's
  OWN category with its own money — «нема двособни до 120.000 евра», «нема
  трoсобни …», «нема гарсоњери до 300 евра месечно», «нема куќи со две спални
  до 500 евра месечно», «нема плацеви од 300 м² до 30.000 евра», «нема деловни
  простори од 50 м² до 1.000 евра месечно» — and a per-category cap
  (`categoryBudgets`) outranks the single budget for its own tier. Every
  criterion the client stated is in the sentence (a house's спални, a plot's
  м²): the absence is scoped by what emptied the pool, never by less. The area comes from the search
  (location, or the place anchor, never when `anywhere`), and the exits are the
  client's real ones: another neighbourhood only when he pinned one, the price
  only when he gave one, and always the register offer (never drop the lead).
  `fresh` is the truth switch, not styling: it declines when the tier WAS on the
  table here, so the drained family answers instead.
- THE NOTEBOOK IS WRITTEN BY EVERY SERVE (`noteCategoriesOnTable` in
  `loadProps`), not only by the pair lane: «was this category on the table?» is
  a fact about the table, and the single-category answer reads the same record
  the pair contract lives by. Pinned in `tests/no-stock-named-family.test.ts`
  (one tier shown → «Уште?» is the drained family, while a tier this geography
  never served is named — even in the same search).
- THE THREE-ROOM PLURAL IS «трoсобни» (a LATIN o), the owner's own spelling —
  never «трисобни» (`roomCategoryLabel`). Pinned in
  `tests/capture-0342-tier-serve.test.ts`.

Rules for touching this area:

- A refusal aimed at the commission must be detected by the COMMISSION detector
  (`detectProvisionResistance`), in every word order and script — including
  refusals that carry no pay verb at all (`NE SAKAM PROVIZIJA`,
  `ПРОВИЗИЈАТА НЕ ЈА ПРИФАЌАМ`). The commission noun is the object; do not lean
  on the fee-side negated-pay family (`detectNegatedFeePay` only knows fee
  objects: надомест/посета/такса).
- A NEGATED complaint is agreement, not resistance (`провизијата НЕ Е висока`) —
  strip the negated span before the complaint arm.
- The commission tier rule (`1.000 €` threshold, `50%`) is the only sanctioned
  figure in that family. `provision.rule.hold` may contain NO digit at all.
- Copy assertions in tests are CONTRACT-level (sanctioned figure present, ends
  with a question, forbidden claims absent) — never "the sentence I saw last
  week". Bank variants rotate; pinning one wording makes a false failure.
- THE ASK FAMILIES THAT ROTATE WORDINGS, matched as families and not pins:
  `both.ask.type` asks the category as the noun «тип недвижност» OR by
  enumerating it («барате стан, куќа, деловен простор или плац?») — a pin on
  «тип» failed on a good variant; `discovery.ask.location.any` asks «во кој дел
  од градот» / «во која населба» OR «одредена локација во градот», so a pin on
  the first two nouns fails too. Match `/тип|стан, куќа|деловен простор или
  плац/` and `/дел од градот|населба|локациј|градот/`; a NEGATIVE assertion
  must use the same family or it silently stops checking.

## 2c. Alternative budget: one up to X OR two up to Y (`slots.countBudget`)

«MOZE SO EDNA DO 80000 ILI DVE DO 140000» is TWO money rules, not one: a single
card up to 80.000, or TWO cards whose TOTAL stays inside 140.000. `detectBudget`
keeps the largest figure, so the old read made 140.000 "the budget" — the [20:08]
serve paired a 133.000 трисобен with a 55.000 двособен, and the next «DRUGO NESTO
IMA, OSVEN OVIE DVA?» refilled with a 110.000 row because 110.000 ≤ 140.000
looked like a criteria fit.

- `detectCountBudget` (`src/llm/deterministic.ts`) splits the message at the OR
  marker: a count (една/еден/1, две/два/2) AND money on BOTH sides. One side
  without money is the room RANGE («edna ili dve»), never money. The money scan
  is `collectMoneyMentions` — the SAME one `detectBudget` uses.
- `slots.budget` keeps `single` (the STRICTER figure), so every single-card lane
  — pool, pivots, price answers — is honest by construction; the pair total
  rides `slots.countBudget` and is applied where a batch is carved
  (`fitCountBudgetPair` in `loadProps`): a row too rich for THIS pair stays
  queued for a later one.
- THE WHOLE FAMILY VETOES, not the sentence: a count-budget message is never a
  bedroom count (`detectBedrooms`) and never a room range
  (`detectBedroomsRange`); and it is never a counter-offer (`detectNegotiate`,
  whose modal bridge now also carries the cap-word guard B8 shares with B1/B2).
  Without those three the money never reaches the slots at all — the [20:08]
  capture was answered with the fixed-price owner pitch.
- WHICH AXIS THE COUNTS COUNT IS A SESSION DECISION
  (`InboundHandler.countBudgetNamesRooms`), never the words alone: «so edna do X
  ili so dve do Y» means one bedroom / two bedrooms in this market AND one flat
  / two flats in [20:08]. With the size axis still OPEN (no `bedrooms`, no
  `bedroomsMin/Max`, no waiver, no studio/plac/business/yard) the counts ARE the
  two room categories and land in `slots.categoryBudgets` (§2b) — one of each,
  each inside ITS OWN cap, nearest first — and NEVER in `countBudget` (a pair
  TOTAL is a different money rule and must not cap every single card twice).
  The counts are BEDROOMS and the feed's axis is ROOMS: «една спална» is a
  ДВОСОБЕН (2 rooms), «две спални» a ТРИСОБЕН (3) — `roomsFromBedrooms` states
  that convention ONCE for the short forms, exactly as `detectBedrooms` applies
  it inline (the трисобен EB 66 answered «SO DVE SPALNI»). The SINGLE-count
  sibling («MOZE SO EDNA DO 100 000» answering «колку спални?») banks
  `slots.bedrooms` through `detectBareBedroomCount`, same predicate, same
  convention — read as a cap alone, the size slot stayed empty and the funnel
  asked again.
  The [09:46] capture: «MOZE SO EDNA DO 100 000 ILI SO DVE DO 150 000» answered
  the funnel's «колку спални соби?» and, read as flats, left the size slot empty
  so the funnel asked the SAME question again. A `SPALNI BILO KOLKU` waive (same
  message or an earlier turn) or an already-banked room criterion keeps the
  FLAT reading — the [20:08] contract. A property/option noun on the count
  («MOZE EDEN STAN DO 80000», «DAJ MI DVE OPCII») means QUANTITY, never size.
  Pinned in `tests/counted-room-pairs.test.ts` (both axes) next to
  `tests/count-budget-pair.test.ts`.
- SWEEP EVERY SIZE ANSWER, not the one in the bug report:
  `tests/size-answer-sweep.test.ts` drives each captured answer shape through
  the real handler (bare counts «2»/«DVA» and «daj so edna», the plus-notation
  «2+1»/«1+1»/«3+1», rooms named directly «DVE SOBI»/«2 SOBI», the adjectives
  «DVOSOBEN»/«TROSOBNI», ranges «EDNA ILI DVE», the studio «GARSONJERA», and
  the waivers «SPALNI BILO KOLKU»/«NEBITNO») and asserts BOTH that the size
  axis LANDED and that the question never comes back. It is a family test: a
  new answer shape belongs there, or the next capture re-opens the loop. The
  negative assertion matches the QUESTION (`колку спални` / `спални соби…?`),
  never the words alone — every card description says «две спални соби», and the
  waiver ACK says «големината не е проблем».
- WHEN THE MONEY IS SPENT the turn says it with HIS two figures
  (`countBudgetDrainedLine`), offers the pricier pair (they match the
  characteristics; they are simply above his money) and names the third way out
  (change the request/neighbourhood). Options come only AFTER the ask.
- The pricier/similar serve never inherits the anchor's room count when size was
  waived (`slots.sizeWaived`), and when NOTHING is pricier it says so and serves
  the closest same-characteristics rows instead of going silent.
- THE UPWARD ASK IS THE WHOLE INFLECTED FAMILY: `detectBudgetUpAsk` matches the
  `поскап-` / `poskap-` stem (`поскапо`, `ПОСКАПИ`, `поскап`), not only the
  neuter singular. The [14:41] capture's «ПОСКАПИ ТРОСОБНИ?» was the same ask
  and fell through to the ordinary ring serve («најблиску 1,2 km», Водно) while
  3-room flats 688–734 m away sat above the cap. A pricier ask lifts the money,
  keeps the place ring, and serves the near above-budget pair
  (`tests/budget-up.test.ts`, the [14:41] e2e).
- An answer that NAMES another neighbourhood re-runs the PRIMARY request THERE
  (area = the named one, budget = the primary one), never a silent city-wide
  widen.
- Pinned in `tests/count-budget-pair.test.ts`.

## 2d. A purchase cap is read AT ITS MAGNITUDE — never as an Евидентен број

The [20:11] price sweep (`tests/price-answer-sweep.test.ts`) over the captured
price answers (84 distinct messages) found two defects in one area:

- A BUY cap typed in SMALL EUROS dead-ended the funnel: «DO 200 EVRA» was banked
  as 200 €, the pool had nothing under 200 and the turn answered a NO-MATCH for
  money the client never meant. `purchaseBudgetMagnitude` (`deterministic.ts`)
  scales a euro figure below `PURCHASE_MIN_PLAUSIBLE_EUR` (10.000) by 1000 on a
  PURCHASE — and only then: RENT keeps its literal hundreds (250–1300 € a month
  is the real band, and the same words are CORRECT there), a figure with NO euro
  marker is never touched («100000», «200 ILJADI», «до 100.000»), and the rule is
  idempotent (a scaled figure is over the floor). `extractSlots` applies it to
  the WHOLE money family (budget, `countBudget` pair, `categoryBudgets` caps)
  when the message itself names the purchase; `applyPurchaseMagnitude` applies it
  again in the handler once the SESSION service is known — the buy intent usually
  arrived in an EARLIER turn, which is exactly the capture's shape.
- «KE DADAM 400 E» / «400 E» was read as ЕВИДЕНТЕН БРОЈ 400 — «400 моментално го
  нема во нашата понуда» — for a client naming his own price. The lone market «E»
  is a currency token now, in BOTH readers: the money scan
  (`collectMoneyMentions`) and the EB grammar (`UNIT_TAIL` in `ebNumber.ts`). It
  counts ONLY clause-final (`[eEеЕ](?!\s*[\p{L}\p{N}])`): the copula («DA, 63 E
  TAA» = "63 IS that") and a per-² rate («1286E PO M2») stay non-money, and the
  63 there is still an EB.
- NO figure is ever read as a fraction of a stored/asked budget — the sweep pins
  verbatim reads for every captured shape, so a new shape goes in that file.

## 2e. TWO MARKETS IN ONE SEARCH — rent AND buy, one card each (the [19:19] batch)

«DO 150000 ZA KUPUVANJE» then «DO 350 ZA IZNAJMUVANJE» are TWO caps, not a
correction: the second used to overwrite the first, so the funnel listed sale
flats inside the buy cap and the rent ask then had to be answered by the LLM
(the rows were in the DB the whole time).

- `slots.dualService` + `slots.rentBudget` + `slots.buyBudget` carry the pair;
  every serve is ONE rent card and ONE buy card, each under ITS OWN cap, in the
  pinned area. `slots.budget` is never shared across the two markets.
- A later message that NAMES one market («ZA IZNAJMUVANJE ?») NARROWS the
  search to that leg, hands that leg's own cap over as `slots.budget` and
  retires `dualService` — deterministic, from the DB, never an LLM round trip
  (the source stamp is asserted: an in-DB answer must not be `gemini:*`).
- `captureDualBudgets` is a PURE-DELIVERY reader, and the purity test reads the
  MESSAGE (`extractSlots(text)` + `areaNamed(text)`), NEVER the event: the
  classifier's `SEARCH_REQUESTED` event echoes the session's armed criteria
  (budget, service, bedrooms, garsonjera), so an event-side test swallowed
  «SPALNI BILO KOLKU» (a waiver with no money) and lost the waiver, and a
  message-side test that missed the feed-resolved AREA (extractSlots carries no
  location) swallowed «KIRIJA DO 350E VO CENTAR» and lost the whole search
  geography — the discovery re-asked the area the client had just named and the
  pricier/elsewhere pivots ranked the entire city (the [20:33] regression, a
  деловен простор served inside a Центар rent funnel).
- Pinned in `tests/dual-rent-buy-serve.test.ts` (one test per captured turn,
  including the place+budget message) and `tests/drugo-pivot.test.ts` (the
  drained-pool pivot keeps the area).

## 2f. A YES IS NEVER A WHY — and the arrange VERB is not a contract NOUN

The [19:34] capture: after two nags the client conceded — «STOM TAKA RABOTITE
DOGOVORI TOA E TOA» ("since that's how you work, arrange it, that's it"). The
why-family word inside that sentence made BOTH fee.why legs (fast + FSM) serve a
FOURTH explanation, and the legitimate contact ask never ran.

- Consent outranks the explanation lane everywhere a why-word gates a serve:
  `detectFeeWhy(text) && !detectFeePaymentAgreement(text)`. The same veto sits
  in the router mirror so the predicted intent matches the executor
  (tests/route-coverage.test.ts fails a tag with no calibration row).
- `detectFeePaymentAgreement` reads the concessive yes — a concession clause
  («штом/кога така работите» … договори/«тоа е тоа»), an agreeing opener plus
  the arranging imperative («ок, договори»), and the bare imperative on the deal
  («договори го», «ќе се договориме»). A VISIT COMMAND IS EXCLUDED
  (`VISIT_COMMAND_OBJECT_RE`): «DOGOVORI MI DA GO VIDAM 70» stays the visit lane,
  which owns the fee-first ordering.
- `ARRANGE_VERB_RE` is the shared verb reader, and the documents lane consults
  it: «договори тоа» is not a «договор». Before that, the consent turn was
  answered with the ID-papers lecture (`DOCUMENTS_ASK`), because the two share
  the stem. Only an explicit paperwork token («…, кои документи ми требаат?»)
  keeps the documents lane.
- **A VISIT REQUEST IS NOT MERE INTEREST — the fee-agreement gate asks
  `detectVisitRequest`, never `detectVisitInterest`.** «70 BI SAKAL DA GO
  POSETAM» after the disclosure IS the yes (the [19:32] capture), but «PA VIDI
  STO E SO NEGO / ZAINTERESIRAN SUM» only says he is interested: the broad
  predicate (which also fires on the grammar's bare «види» and on the typo
  fallbacks) turned that tail into consent and jumped to the contact ask. Both
  contracts are pinned — `tests/dual-rent-buy-serve.test.ts` and the older
  `tests/tui-captures-mining.test.ts` — and the split between them is exactly
  the REQUEST verb/noun family: the poseta verbs, «(би) го видам/погледнам/
  разгледам», the arrange imperatives, the viewing-noun asks.
- **«КОЈА АГЕНЦИЈА СТЕ ВИЕ?» IS ANSWERED ON BOTH SIDES, AND ONLY THE STILL-OPEN
  QUESTION IS REPEATED (the [19:36] capture).** Client and owner both asked it
  mid ping-pong and both heard the funnel's next line instead — the client the
  patience line, the owner the term re-asked — which reads as a bot that
  ignores people. `AGENCY_IDENTITY_ANSWER` names Метрополис and the interrupted
  question follows; the OWNER's leg is `ownerQuestionReply` (a question from
  the owner is answered, never parsed as a verdict). Repeat the LAST assistant
  turn's own question only: `lastAskedQuestion` over the whole history re-asked
  a term the client had already given («MOZAM VO VTORNIK VO 6» →
  owner_checking), so when that turn asked nothing the state's standing line
  (`patience.line`) says where the deal really stands.
  Pins: `tests/dual-rent-buy-serve.test.ts`, `tests/owner-relay.test.ts`.

## 2g. THE TURN RECORD: per-turn values and ONE audit (proposal Phase 2)

`src/handlers/turn.ts` owns the per-turn context. Three values used to be
FIELDS on the `InboundHandler` instance — `lastUserText`, `detGaveUp`,
`feeServiceHint` — and the TUI runs ONE handler for EVERY chat: the per-chat
queue only serializes turns INSIDE one chat, so two clients mid-turn (both
waiting on a classifier) overwrote each other's values and a lane could answer
flow A from flow B's message. The values now live in an `AsyncLocalStorage`
record created once per turn (`startTurn` + `runInTurn` in `processMessage`),
and the handler's accessors kept every one of the ~120 call sites unchanged.
NEVER reintroduce a per-turn field on the handler; read `this.turn.*`.

The same record is the AUDIT, and it is written at the seams that can lie:

- `sendRaw` appends EVERY delivered text (`audit.replies`, in order) — the one
  function that hands bytes to the transport, so the record cannot disagree
  with the client (the proposal's claim G). A new send path must go through it.
- `routeLog` records `predicted` (the shadow router) and every actual `lane`,
  which is why 117 call sites did not need a new signature.
- `closeTurn` stamps `stateBefore → stateAfter`, `targetEb`, and stores the
  record on the session: `lastTurn` (one deep) plus `recentTurns` (the last
  FIVE — the wrong answer and the client's challenge to it were four turns
  apart in the [12:26]–[12:35] chain). It rides every `sessions.set()` and
  survives restarts.
- `noteTurnFact(audit, key, value)` records the figures an answer leaned on
  (`price=`, `sqm=`, `perM2=`, `availability=`) — a claim the client can point
  at must be in the record or the explanation lane has nothing truthful.

Pins: `tests/turn-context.test.ts` (two chats interleaved on one handler; the
record equals what was delivered; the next turn carries the previous one).

## 2h. AVAILABILITY IS A COLUMN, NEVER A PRESENCE TEST

`Property.dostapnoOd` ← the feed's `dostapno_od` (mapped from `available_from`
by the public-properties edge function, which defaults it to „Веднаш“). The
appliance used to DROP that field and answer availability from "the row exists
in our database" — a hedge („би треало сè уште да е слободна, бидејќи сè уште
постои во нашата база“) that called a live in-feed property (EB 44) archived
while the feed said „Веднаш“.

- `availabilityOf(p)` is the ONE reader: `now` / `from` (the `when` carries its
  own preposition) / `unknown`. `unknown` is not `now` — an empty column hands
  the confirmation to the owner, it never invents a promise.
- `buildAvailabilityClaim(p, { recent })` builds the claim from that state and
  rotates honest phrasings (repeat-avoidance is part of the ack contract).
- The bank pool `availability.ack` is RETIRED, not merely unused: its 35
  variants (two gender pools) all justified availability by database presence.
  The keys are gone from `src/data/responses.ts`, the generator, the pool
  contracts and `DATA_DRIVEN_KEYS`, and `availability.claim` is registered as a
  CODE-owned key (`src/store/bank.ts`, `src/bank/codeSource.ts`) so the review
  screen names `buildAvailabilityClaim` instead of offering an edit. Do not
  route a new lane back to it, and do not resurrect the pool: the same text
  under a new key is the same defect.

## 2i. A FILTER IS NOT A REGISTRY — and an ABSENCE CLAIM IS NEVER A GUESS

The [12:26] capture: «околу 130000 беше» was answered «Токму во близина на
Скопје Север моментално немам недвижност што одговара точно на тие
податоци» — and then listed EB 44, in that area, at that price. The query
behind it was FILTERED (radius + segment + price band); a zero result means
"no row survived my filter", never "we hold nothing".

- `buildLocateLandmarkFallback(place, area, { inPlaceCount })`: when the offered
  cards stand in the named place, the sentence says so («имам понуди во X»);
  otherwise the miss is about the DESCRIPTION («точно таква недвижност»), never
  about the stock. A new absence line must pass the same test: WHAT was filtered
  — if the same sentence lists the row it denied, the filter was the problem.

## 2j. ANSWERING IS NOT FUNNEL MOVEMENT (proposal Phase 5)

A factual question is ANSWERED and the funnel does not move: no `state` change,
no `ownerContactPending`, no fee. Three lanes exist because of this rule:

- `SUBJECT_PER_M2` — «kolku bi mu dosla cenata po kvadrat?» about the flat on
  the table is ARITHMETIC (`pricePerM2`: 137.000 ÷ 79 = 1.734 €/м²), never the
  neighbourhood band (`detectSubjectPerM2Ask` excludes market asks, and any
  figure in the message is a cap, not a question).
- `OWN_CLAIM_EXPLAIN` — a challenge about OUR OWN words («зошто ми кажа дека е
  стара понуда…», «па зошто уште ја имате во понуда на страницата») is
  answered FROM THE TURN RECORD: it quotes what was actually said, reads the
  subject from the challenged sentence (the first Евидентен број it named — not
  the batch tail), checks the live feed, and admits the error only when the
  record shows we made one (`detectOwnClaimChallenge`; money words are a veto,
  and the price-freshness arm yields to it).
- `AVAILABILITY_WHICH` — an availability ask with two flats on the table and no
  identity signal is the QUESTION («за која од двете?»), never a guess between
  them.

`detectAvailabilityAsk` also reads the typed present-tense sale stem
(`продааа/prodaa`) — «дали се продааа уште?» used to fall to the nearby-thread
lane and be answered with a LOCATION.

Pins: `tests/claim-chain-eb44.test.ts` (all five rules, driven through
`InboundHandler.handle`), `tests/capture-0855-availability-lane.test.ts`.

## 3. TUI rendering: one emulator, two harnesses

`src/tui/terminal.ts` is the ONLY screen model. Both render checks use it:

- `scripts/tui-frame-check.ts` — headless: the real `buildLayout()`/`FramePainter`
  over fake streams (no scroll, pane integrity, resize, wait window, heal).
- `scripts/tui-pty-check.ts` + `tests/tui-pty-funnel.test.ts` — the SHIPPED entry
  point (`src/tui/run.ts`) under a real pty via `script(1)`, keystrokes in, the
  emulated screen asserted (boot, key routing, raw mode, the funnel end to end).

Do not write assertions against raw ANSI bytes: a frame can contain the right
text in the wrong row, or wrap the bottom row and scroll the physical screen.
Assert on `Terminal` state (`rowsText`, `paneText`, `paneCollapsed`, `scrolls`).

Hard-won details, all pinned by tests — do not "simplify" them away:

- The emulator MUST carry incomplete escape sequences across `write()` calls and
  decode UTF-8 incrementally: a pty splits sequences/runes across chunks, and a
  parser without the carry buffer prints the tail of `\x1b(B` as text, wraps the
  row and reports a phantom SCROLL (it reported 85 of them once).
- `paneText(label)` locates columns by its OWN label position (the layout puts a
  client list to the left of the chat) and strips scrollbar bones from line ends.
- Measure the no-scroll invariant from the app's first frame
  (`Terminal.scrolls` before/after boot): what a shell or the runtime printed
  before blessed took the screen over is not a frame defect.
- Reads must happen on a SETTLED frame (`PtySession.waitQuiet`) — a reply caught
  mid-repaint is half a block and produces a false rendering bug.
- Turn waits key off the reply's own character, not a counter: at 80 columns the
  top bar's `испратено: N` is truncated and the chat pane scrolls.
- Any wide/ambiguous-width rune reaching the screen wraps its row (the frame
  check's `hasWideGlyph` guard exists for the `⏳ клиентот пишува…` incident).

A CRASH MUST HAND THE TERMINAL BACK (the operator's "it froze — I cannot start a
new chat"). blessed runs in RAW MODE on the ALTERNATE screen; a clean `quit()`
calls `screen.destroy()`, but a crash — `uncaughtException`, or an
`unhandledRejection`, which Node 18 turns into an exit — walks out of the
process with the tty still raw: the last frame stays on screen, every keystroke
goesto a tty nobody reads, and only `reset` gets the shell back. That is the
symptom; the process, not the paint, is what died. `src/tui/run.ts` installs both
handlers BEFORE `app.start()`, and the farewell is printed from the `exit` hook —
AFTER blessed's own teardown, or its `\x1b[H\x1b[2J` wipes the message — with
`fs.writeSync(1, …)` because `process.stdout.write` + `process.exit` can drop the
bytes on a pty. `TUI_FAULT=uncaught|rejection` is a check-only switch that makes
this path testable; `tests/tui-crash-restore.test.ts` drives it on a real pty and
asserts the emulator is left with no alternate screen, a visible cursor and a
non-zero exit. Every fire-and-forget async call in the key path is guarded too
(`sendInput`) — `/status` and `/audit` fetch the feed, and a timeout there used to
reject out of the keypress and take the whole TUI down.
A NEW CHAT MUST OPEN FROM ANY MODE: `startNewClient` used to return unless the
mode was `chat`, so [F1]/[Space] was a DEAD KEY while a menu or the name prompt
was open (Escape got out, which is why it read as intermittent). It now closes
the menu / restarts the prompt and always ends in the naming prompt, and the
pty funnel presses [F1] after a full conversation (`scripts/tui-pty-funnel.ts`).
A SHRUNK PANE MUST NOT PAINT PAST ITS CONTENT: blessed keeps `childBase` against
a `baseLimit` refreshed only at render, so a new client's three-line pane against
the previous client's sixty painted BLANK rows — a half-drawn screen that looks
frozen. `setPaneScroll` (src/tui/paint.ts) zeroes the base before positioning;
`setScrollPerc` alone is a no-op when the percentage does not change. Pinned in
`tests/tui-paint.test.ts` (and it fails without the reset).

THE NOTEBOOK IS READABLE FROM THE TERMINAL (`/state`, alias `/slots`): the pty
check used to assert COPY only, so a correct sentence with a wrong counter was
invisible — the atom-side (handler) tests saw `slots`, the real-TUI test could
not. `/state` renders exactly three short rows from the live `SessionStore`:```
[slots] state=<fsm state> svc=<service>
[slots] fee=<feeRejections> prov=<provisionRejections> agreed=<yes|no>
[slots] route=<N>stops|live|- def=<deferred EBs|->
[slots] any=<anywhere> bud=<budget> loc=<location>
[slots] eb=<anchor> ghost=<lastGhostEb> shown=<presentedIds count>
[slots] visit=<visitTime> name=<y|n>
[slots] exh=<area+alt> owner=<pend|-> queue=<y|n> bye=<y|n>
[slots] dump=<path>
```

Keep every row SHORT (48 columns, `STATE_ROW_MAX_WIDTH`; a 24-row terminal
leaves the chat pane ~10 rows, so a taller dump scrolls the newest reply and its
own first rows off) and never wrap a value: the harness asserts these rows, so a
scrolled-away counter is a check that silently stops checking. The funnel asserts `fee=4` after the ladder (three
  rungs + the [22:03] challenge) and `any=true bud=80000` after the discovery pass.
  Read a specific chat BY ID (`/state client-N`): a late owner notice can move
  the ACTIVE chat, and a bare `/state` then reads the owner's notebook — the
  anchor burst once read `fee=0` from the owner thread instead of the anchor's
  `fee=1`. `route=` is a SUMMARY on purpose —
`2stops` / `live` (being negotiated) / `-`, plus the deferred flats, because a
route whose hours are printed there would wrap; the hours live in the plan event
and in `/state full`.

THE OWNER PANE NEVER STEALS THE CLIENT'S KEYBOARD (the seventh report of "the
owner chat freezes after the first contact", [21:16] in the [21:10] batch).
[F3] owner mode is a SIMULATION switch: the operator is the client by trade and
steps into the owner's chair only to answer an ask. After the verdict lands and
the LAST check closes, `ownerAnswer` hands the keyboard back on its own
(`ownerModeAfterVerdict`, `tests/tui-owner-mode-return.test.ts`); a check that is
still open keeps it, and a verdict that did NOT land keeps it too (the operator
must be able to retype). And a line typed in owner mode when NOTHING is open is
not swallowed any more: it prints «линијата се праќа како КЛИЕНТ» and goes down
the client lane, because the old behaviour — «нема активна проверка» into the
owner pane and the message dropped — is exactly what an operator reads as a
frozen app.

## 4. The strike classifier must never fire on our own copy

`classifyOffensive` runs deterministically on every inbound message; a hit spends
a strike and serves the professional-tone warning instead of the funnel. So a
lexicon stem that matches ordinary client words is an appliance defect:

- `'fakj'` matched `прифаќам` → `prifakjam` (severity-3 sexual strike for saying
  "I don't accept the commission"). `'erot'` matched `менаџерот` → `menadzEROT`.
- New stems that are convertible into innocent words (prefixes, inflections,
  multi-word phrases) need `boundary: true`, and then every real surface form
  gets its own stem — the boundary guard rejects embedded occurrences.
- `tests/offensive-lexicon-audit.test.ts` sweeps the whole bank + curated client
  vocabulary; `npm run bank:audit-seeds` sweeps seeds + learned variants. Add the
  new word to the curated lists when you add a guard.
- A FAMILY IS THE WHOLE CASE LADDER, NOT THE NOMINATIVE. The [11:57] capture
  «MA IDI U PICKU MATER» — the hardest thing a client can type — was served the
  neighbourhood-exhaustion line: the `pick` morphology row listed `picka/picki/
  picke` but not the ACCUSATIVE `picku` (the object of «у пичку»), and the mother
  word had no severity-3 row at all (`jebem ti`/`materina` were severity-2 heavy
  insults). The pick family now carries `picku/picko/pickom/pickama/pickami/
  picketina/pickiste`, and `S0c3` enumerates the mother-curse phrases
  (`idi u picku mater`, `u picku materinu`, `jebem ti majku`, `majcinu ti`,
  `idi u materinu`, …). When a row is a NOUN FAMILY, add the case ladder; when it
  is a CURSE IDIOM, enumerate the phrases — a single short phrase is too easy to
  embed, so `S0c3` is `boundary: true` against exactly that (unbounded «u mater»
  fired inside «U MATERIJALU E OPISANO»).
- SEVERITY DOES NOT CHANGE THE OUTCOME (every offence is a strike, one rung at a
  time), so a missing row is not cosmetic — it is a curse answered as business
  copy. The e2e pin lives in `tests/stuck.test.ts` (the insult-protocol block):
  a curse mid-funnel must leave `state` untouched and serve the rebuff.

## 4b. Property identity: the mention binder and "last shown"

A client names a property by ANYTHING (type noun, price, m², landmark, EB) —
never only by EB. Three rules, all pinned in `tests/mention-resolve.test.ts`
(the [23:09] capture: EB 70 ДВОСОБЕН + EB 76 Гарсоњера, "GARSONJERAVA KAJ SE
NAOGJA TOCNO?" answered with the OTHER property's landmark):

1. THE FEED'S `studio` FLAG IS AUTHORITATIVE for the Гарсоњера type
   (`isStudio`): `mentions.bedrooms === 1` is only the LEGACY fallback for rows
   imported before the flag. A STUDIO carries NO room count, so scoring the
   type noun on the bedrooms guess marked the real гapсоњера negative and
   left the mention unbound.
2. THE TYPE ADJECTIVE IS INFLECTED: `двособен → двособниот/двособна`, so the
   room-count match is `соб` + inflections, not the bare nominative `собен`.
   Without it "KADE E DVOSOBNIOT STAN ?" yielded no signal at all.
3. "THE LAST SHOWN" MEANS THE LAST PRESENTED — `presentedIds[last]`, never the
   tail of a feed-ordered filter. The WHERE_IS lane built `shown` by filtering
   the feed, so its fallback could be a card from the TOP of the batch.
   Every other site in `inbound.ts` already read `presentedIds[last]`.

## 4c. Discovery: a released criterion is an ANSWER, never a blank

`buildDiscoveryAsk` only asks for what is still missing — so when the client
RELEASES a criterion, the answer must land in a slot or the funnel asks the
SAME question again (the [23:47]/[23:48] capture: "во кој дел од градот?" →
"NEBITNO KADE" → "дали веќе имате избрано одредена населба?" → "BILO KOJA").

- `slots.anywhere` = `detectAnywhere` — BUILT from `grammar.ts`
  (`buildAnywhereSlots` + `buildAnywhereBareSlots`), never enumerated at the
  call site: the adverb slot (`било каде/кај/где`, `каде и да е`, `секаде`,
  `во секој дел`, `по цел град`, `anywhere`), the quantifier slot
  (`во/по/низ` + `секој/секоја/секое/цел/целиот/целата` + place noun), the
  wh+`било` slot in either order (`било која`, `која било`, `која и да е`),
  and the predicate slot (`не ми е битно/важно/гајле`, `нема врска`, `сеедно`,
  `се е еднакво`, `свеедно`, `не сум ограничен`, `без ограничување/преференца`)
  with an optional governing preposition. The noun-elided ANSWER shapes
  (`NEBITNO`, `BILO KOJA`, `SEEDNO`) are the BARE builder. Latin is normalised,
  but a spelling it cannot map must still fire — test both raw and normalised.
- Inflect the stems: `or()` boundary-guards every alternative, so a bare stem
  (`политик`) never matches `политика`. Build slots as `stem + \p{L}*`
  (`buildFeePracticeDislikeSlots` does), or enumerate the inflected forms.
- The guard is the criterion the dismissal NAMES: `небитно колку соби` is the
  size waive, `bilo koja cena` releases the price, `bilo koja kukja` / `bilo
  koj stan` release the TYPE. None of them says the area is free; marking them
  `anywhere` silently skips the location ask.
- With `anywhere` true the location AND bedrooms questions are skipped and the
  presentation is city-wide, ordered from the most popular neighbourhoods.
- A DISCOVERY ANSWER IS NOT A VISIT WISH (the [10:14] capture, 2026-12-05):
  «ПА ВИДИ , НАЈДОБРО Е ДА Е ОКОЛУ РУЗВЕЛТОВА ИЛИ ЛЕПТОКАРИЈА» answers «во
  која населба?». The filler «ПА ВИДИ» carries the bare seeing verb the broad
  visit-interest predicate fires on, so the visit gate's flatless branch asked
  «Дали го знаете Евидентен број на тој стан?» — the already-seen protocol over
  a criteria answer — and the next bubble «ДО 190 000» continued a hunt that
  never started. The gate stands down in discovery with nothing on the table
  and on every show-more command (`detectMoreStockRequest`), so the criteria
  funnel takes the area the client named and asks the next criterion. Pinned
  in tests/discovery-area-answer.test.ts.
- A PLACE NAMED AS THE AREA ANSWER IS READ THROUGH THE MAP, not only feed
  vocabulary: `areaAnswerPlaces()` strips only the ANSWER FRAME (label
  «населба/дел/реон», copula «тоа е», filler «идеално би било») and hands the
  remainder to the SAME `placesWish` arbitration; `areaAtPlace()` then writes
  the map's quarter in the FEED's spelling (`mapAreaInFeed`). The map is the
  authority for the quarter: «ТЦ Лептокарија» (42.00351, 21.39796) is
  **Карпош 3** at 188 m — the bus stop 340 m south is Тафталиџе — never
  Аеродром. A place the feed never files still lands, because the PIN comes
  from the map, not from a row's `location`.
- A SEARCH WISH IS NOT A SEEN LISTING (the [13:05] capture, 2026-12-05):
  «ГЛЕДАВ СТАН ДА КУПАМ ДЕНОВИВЕ» means "I have been looking at flats to buy
  these days" — the sighting verb is about the ACTIVITY. TWO producers used to
  claim that turn: `detectSeenProperty` (the classifier's SEEN_PROPERTY
  override) and `detectSeenListingRecall` (the archive lane). Each had its own
  reading, the classifier one had no veto, and the session entered
  `property_locate` asking for the Евидентен број of a flat the client had
  never seen; later messages («НЕ СУМ РАЗГЛЕДАЛ КАЈ ВАС…», a named place) got
  the same ask and it could not leave seen-mode. ONE predicate now feeds both:
  `isSearchNotSeenRecall` (deterministic.ts). A market wish (да купам/да
  изнајмам/купувам/барам) with no OUR-listing marker (кај вас / на вашиот
  сајт / вашиот оглас) and no memory ANCHOR (determiner/unit or a price) is a
  SEARCH; a denial of seeing is the opposite of a recall and always wins. The
  anchors keep the pinned recalls («имавте една куќа», «… за 1000 евра
  кирија»), the marker keeps «видов куќа на вашиот сајт». The locate funnel
  also exits when nothing is on the table and the turn is a new market /
  show-me / no-seen message. Pinned in
  tests/locate-escape-new-search.test.ts.
- A PLACE'S CLASS WORD IS NOT ITS IDENTITY (the [13:05] third turn): the
  client said «БУЊАКОВЕЦ ПАЗАРЧЕТО» for the map's «Пазарче Буњаковец» — the
  class noun is in FRONT there, like a mall's, so the head is «Буњаковец» and
  the tail drop needs the market family to carry the inflected
  «пазарче/пазарчето». `PLACE_VENUE_WORDS` now lists the market nouns and
  `PLACE_CLASS_FAMILIES` the inflected forms; the class tail still drops only
  when the row declares that class, so «ВОЕНА БОЛНИЦА» keeps its refusal. A
  natural word order is never a different place.
- A STREET IS GEOGRAPHY, NOT A LANDMARK (2026-12-05, «ЛЕНИНОВА» /
  «РУЗВЕЛТОВА»): the map's `addresses` table is the street's extent
  (`addressRowsForStreet`, both scripts through `streetKey`). The area is the
  strict `streetAreaConsensus` of `areaAtPlace` at THREE rows — both ends and
  the middle, never one centroid, because a long street crosses quarters
  (Рузвелтова sits between Тафталиџе and Карпош 1). At least two samples must
  produce an area and ALL must agree (  `areaKey`, so «Центар (населба)» ≡
  «Центар»); a split or unknown street stays the funnel's question. The street
  fills `slots.location` ONLY and is never a `poiAnchor` (the discovery
  funnel's answer is the AREA, never the street — tests/street-area-answer).
  A street the client NAMES AS HIS SEARCH, however, is a first-class search
  geography (2026-12-10 owner rule: «make every street like a landmark, not a
  neighbourhood»): it is named back in the serve, one leg per street
  (`slots.streetAnchors`), and never replaced by its area. Only the house
  number stays unspoken. Pinned in tests/capture-0846-street-list.test.ts and
  tests/capture-1429-referent-and-streets.test.ts.
- A STREET NAMED BESIDE A PLACE IS STILL A SEARCH GEOGRAPHY (2026-12-09,
  «РУЗВЕЛТОВА ИЛИ ЛЕПТОКАРИЈА»): `slots.streetAnchor` records every named
  street (never echoed). The street fills the area only when the funnel owes
  one; beside a place, its own stock's feed area becomes the SECOND geography
  (`areaAlternative`). The intake used to require `wishPlaces.length === 0`, and
  the beside-place assignment then overwrote the slot — the street vanished
  twice. Rows whose address IS the street are unioned into the pool and into
  the market-price sample regardless of the place's area lock (identity, not
  geometry); a split street uses its rows' filing, never a centroid consensus.
  THE STREET LEG IS MEASURED AS A LINE, NOT AS THE AREA'S CENTROID: the pair
  leg `poiPlaces[].street` draws only rows on the street (identity, never a
  district mate), and carries NO distance claim («на 300 м од Центар» would
  measure a district centroid). Its VISIBLE name is the STREET itself, like a
  landmark leg (2026-12-10 owner rule) — the opener says «на Рузвелтова», and
  a named street's own rows are never dropped. The leg is never called empty by
  the area's name. Pinned in tests/street-beside-place.test.ts and
  tests/capture-1429-referent-and-streets.test.ts.
- THE CLASS LIVES ON THE PLACE, NOT ON THE OBJECT COPY. `placeDistM` asks the
  map by name when a place arrives without `type` (a session persisted before
  the street class, or a slot that keeps only `{name,lat,lon}`) and caches the
  verdict. Without it a restart turned the boulevard back into one pin and
  ranked a flat 300 m off it ahead of one ON it. Pinned in
  tests/street-distance.test.ts («a persisted anchor without its row class…»).
- ONE STREET READER, THREE LANES. `handlers/streetGeography.ts` is the only
  rows → samples → areas → consensus definition (`streetEvidence`), and
  `handlers/areaPlace.ts` is the only feed-area reader — the discovery answer,
  the locate where-is and `scripts/sweep-feed-streets.ts` all call them, so the
  sweep can never certify an answer the bot does not give. The candidate list
  is one builder (`streetCandidates`); it STRIPS SENTENCE PUNCTUATION first,
  because «КАДЕ Е ЛЕНИНОВА?» put the «?» on the last word and every trailing
  window then failed the consumers' «?!,;:» filter.
- STREET IN THE CARD STATES (the 2026-12-07 capture): a client holding a card
  asking «ДАЛИ ИМАТЕ СТАН НА ЛЕНИНОВА?» was answered by the availability lane
  («станот сè уште е активен… да го контактирам сопственикот?») about the flat
  on the table. `streetStockReply` owns that turn: it matches the feed rows by
  their OWN address (`streetKey`), narrows by service/category/budget, and
  opens with the AREA — the street is never repeated (privacy). Nothing on the
  street is «немам…»; an empty criteria match is its own honest line. It runs
  only in locate/presentation/property_query/closing, never in discovery (the
  funnel's street-area answer owns that) and never for a scheduling message
  («ДОЈДИ НА ЛЕНИНОВА 12» keeps its visit lane and is never echoed).
- A STREET WHERE-IS ANSWERS GEOGRAPHY: «КАДЕ Е ЛЕНИНОВА?» returns the street's
  area (or, for a split extent, the quarters its samples cross) — never a pin,
  never a house number, never an EB invitation. A message naming a FLAT or an
  EB keeps the privacy ladder, and a POI with the same name stays a POI.
- STREET SPELLINGS ARE FOLDED, EXACT KEY FIRST: `addressRowsForStreet` reads
  the exact `streetKey` first and only then the sound skeleton
  (`streetSkeleton`, `soundKey` per word). The fold is accepted only for the
  ONE street a skeleton names (`pickFoldedStreetKey`): 39 of the map's 817
  street skeletons collide, so uniqueness is what keeps «Баница»/«Банатска»
  apart. A known exact key is never re-read through the fold. Pinned in
  tests/street-spellings.test.ts.
- THE STREET SWEEP (`npm run audit:streets`, data/street-audit-*.jsonl):
  classifies every feed street as `street-unknown` (<2 map rows),
  `street-split` (samples disagree), `street-unresolved` (no sample produced
  an area) or `area-drift` (warning: the street's consensus contradicts the
  row's `naselba`), plus `place-address` for complexes. A clean report is
  never faked: no feed/map → exit 1. Pinned in tests/street-audit.test.ts.
  Its live findings are an OPERATOR QUEUE, not a merge gate: the 2026-12-07
  run (17 issues over 44 flats) is triaged in docs/fix-runbook-2026-11-30.md →
  "The street queue (2026-12-07)" — placeholders → data entry, landmark
  phrases → the place lane (the street reader must not guess behind one),
  one-row streets → map coverage, split boulevards → keep the question.
  THE HOUSE-NUMBER MARKER NEEDS ITS DIGIT: `normalizeStreet` strips «Бр.» /
  «br.» only when a number follows; as a free stem it turned «КАЈ БРАНКА»
  into «кај анка» and would turn «БРАЌА …» into «аќа …».

### A €/м² CEILING IS A SEARCH, NOT A VALUE JUDGMENT (the [14:23] capture)

«ПРОВЕРИ ТРОСОБНИ СТАНОВИ ВО АЕРОДРОМ ДО 1800Е ЗА М2» was answered with a
comparison of the two flats already on the table plus the clientela close. The
cause was in the detector: `detectValueAsk`'s RATE arm read the «ЗА М2» of a
CEILING as a price yardstick, so `choiceAboutTable` claimed the turn and the
funnel never saw the criteria. A figure beside the rate unit is a SEARCH
CRITERION — every caller passes
`detectValueAsk(text, { rateCeiling: detectSqmRate(text) !== undefined })`, and
one predicate then serves the executor (`choiceAboutTable`), the recommend
block and the routing mirror. Assessment words (`vrednost`, `isplati`) and a
bare «koja e cenata za m2?» keep ranking. Pinned in
`tests/capture-1423-1545.test.ts`.

THE SAME CEILING STANDS THE PRICE LANE DOWN (the [21:19] capture):
«ЦЕНА ДО 2000Е ЗА КВАДРАТ» — the client ANSWERING the funnel's budget
question — carries «ЦЕНА» but no total budget, so the fast PRICE_ASK branch (and
its FSM leg, and the router row) asked «За кое конкретно станува збор? Кажете
ми Евидентен број…» mid-discovery, for a listing the client had never named.
All three readers require `detectSqmRate(text) === undefined`: a rate is the
money ANSWER (`buildDiscoveryAsk` already counts it as one), and a bare
«КОЛКУ Е ЦЕНАТА?» keeps the Евидентен-број invite. Pinned in
`tests/capture-2118-table-and-rate.test.ts`.

## 4c-ter. The landmark ring NAMES the distance — it never hides the stock

The owner's rule, verbatim: *"NEAR means until 1 km from the mentioned
landmark — a property 1.5 km away is NOT near the landmark"* — **and** the
field example: *"NEAR KAPITOL — AERODROM IS NASELBA IN QUESTION. BEVERLI HILS —
KAPISTEC. IF THERE ARE MULTIPLE SHE SERVES A PAIR"*.

- The ring (`LANDMARK_NEAR_M`, 1000 m) decides what may be CALLED «близу до
  X». A card beyond it must never ride a «близу» opener or a «најблиските
  опции до X» sentence.
- Nothing inside the ring is not an empty answer: when the anchor's own
  naselba still holds in-criteria rows farther out, the turn states
  «немам недвижност во непосредна близина на X — најблиску што имам е на
  2,0 km» and PROPOSES them (`slots.poiAutoArea` keeps the pool inside that
  naselba), each card carrying its own measured distance; two or more ride as
  the usual pair.
- The binary question («подалеку во истата населба, или друга?») is only for
  an anchor whose own naselba has NOTHING (`poiTooFarAsk`).
- The naselba is the ANCHOR's, in the feed's vocabulary (`poiArea`, else
  `areaAtPlace`) — never the search's area lock (`location`), which may be a
  district the client named two turns ago.
- A widen the client PICKS is named in the opener, so it may never serve the
  other side's rows (`no cross-side fallback`), and the opener's own offer
  («можам да барам и во друга населба») is a live widen answer
  (`detectOtherAreaWiden`), not a subject change.
- THE RING IS SYMMETRIC: it decides what may be CALLED «близу до X», and it
  never justifies hiding stock. A place whose ring holds ONLY rows the
  criteria removed is not called empty: the opener names the nearest such row
  with its own measured distance («…немам ништо што одговара на овие
  критериуми, а најблиску што имам е двособен стан на 340 m. Дали сакате да
  Ви го покажам?»), arms it as a one-turn promise (`pendingOffer.kind =
  'show'`, answered by the `SHOW_PENDING` lane) and serves it ONLY on that yes,
  introduced as the near-miss it is. The single-place lane (a measured row
  served by the last-resort guard) introduces the card without ever claiming
  «одговара на Вашите критериуми». The [16:44] field note: «STAN 54 IS
  DVOSOBEN … BUT SHE SAID SHE HAS NO PROPERTIES NEAR LEPTOKARIJA» — the ring
  said «nothing near» over a flat 300 m from ТЦ Лептокарија.

## 4c-ter-2. A stated radius IS the ring, and a named street IS a geography

The [18:28] capture, verbatim: *"SHE SAID THAT SHE HAS PROPERTIES FURTHER THAN
1KM FROM PARTIZANSKA BUT HAD MESSED UP WHILE SHOWING THEM"*. Three turns of
«ДО 2KM» were answered with the 1 km paragraph and nothing was ever shown.

- **A STATED RADIUS IS A SEARCH CONSTRAINT, NOT A MEASUREMENT.** «ДО 2KM
  РАСТОЈАНИЕ», «ДО 2 км», «до 1,5 km», «SITE STO SE DO 2KM OD X» all carry the
  distance NOUN, and `isDistanceQuestion` therefore read the turn as «how far
  is it» — the reply was «Булевар Партизански Одреди се наоѓа на околу 790
  метри од ЕБ 52» instead of the flats inside 2 km. `detectStatedRadiusM`
  (`src/llm/deterministic.ts`) is the ONE reader; a message with its own
  interrogative or distance adjective («КОЛКУ СЕ ОДДАЛЕЧЕНИ ДО 2KM?», «дали е
  блиску») is still a measurement. A bare «на 2 km од…» / «подалеку од 1km»
  is NOT a radius.
- The radius lives in `slots.poiRadiusM` (metres, written once per turn) and
  `ringRadiusM(slots)` is the ONLY radius the ring logic may read — the pool's
  `nearRing`, the kept/far split, `nearRingRow`, the ring rescue and the two
  locate lanes. `poiWidenAskLine` PRINTS that number: it may never say «(до 1
  km)» to a client who asked for 2 km.
- **A STREET WITH A STATED RADIUS IS A RING, NOT AN IDENTITY LEG.** The street
  leg measures by `recallStreetMatches` (the row's address must BE the street),
  which is right for «на Рузвелтова» and impossible for a boulevard the feed
  files nothing on: `location` stayed empty, the funnel asked «во која
  населба?» on every turn, and 200 m / 1,4 km flats were never shown.
  `anchorStatedRadiusStreet` anchors the street's own map point, and `poiOnly`
  may accept a `street` hit ONLY on that path — a street point never answers
  «во близина на» without a radius.
- **THE RADIUS NEVER LOCKS AN AREA.** The ring is a measurement (§4c-ter), so a
  Козле anchor must not withhold a Центар flat standing 1,4 km from the same
  boulevard.
- **THE RING MOVES WITH A PLACE NAMED IN A CARD STATE** (the 2026-12-11 [17:17]
  capture): after «Најблиску до Ленинова имам на 1,2 km», «ПОКАЖИ МИ ШТО ИМАШ
  ДО 2КМ ОД ЛЕНИНОВА» was answered «На таа улица немам објавено недвижност».
  `streetStockReply` is the OWN-ADDRESS lane by design, so it STANDS DOWN on a
  stated radius (§4c-ter-2: the radius is the measurement); the MORE_STOCK
  carve then calls `reanchorStatedRadius`, which re-centres the ring on the
  place THIS message names (street first, then a wish, then `fromPlaceWish` —
  the wish extractor's openers do not include «од»), clears the area lock and
  the old place's geometry, names the radius in the opener («Еве ги опциите во
  радиус од 2 km од X:»), and `cardAnchor` may carry a STREET centre only when
  a radius is stated. Pinned in tests/capture-1717-street-radius-ring.test.ts,
  including the POI sibling («… ДО 2КМ ОД СИТИ МОЛ»).
- **THE RADIUS IS A CRITERION FOR THE WHOLE SEARCH** (the [17:17] follow-up):
  the next «ПОКАЖИ ГИ УШТЕ» was carved with no anchor — `dropNonPoiAnchor`
  forgot every street at the turn boundary, so `poiRadiusM` survived with no
  centre: the ladder carved an unmeasured city pool under the «радиус од 2 km
  од Ленинова» opener (nothing bounded it), and the cards lost their
  «… m од Ленинова» line.
  `dropNonPoiAnchor` forgets CITIES only; a street anchor is a landmark-like
  geography. Every carve applies `insideStatedRing` (`loadProps` for the
  presentation ladder, `moreStockBatch` for closing/owner_checking), and
  `poolSignature` includes `poiRadiusM` and the street slots so a same-turn
  re-read cannot reuse an unringed pool.
- **EVERY NAMED STREET IS A LANDMARK-LIKE GEOGRAPHY** (the owner's 2026-12-11
  rule; the [19:56] capture): stock within the street's own band, measured FROM
  THE STREET'S LINE, is NEAR BY — 200 m (`STREET_AT_M`), or 500 m
  (`STREET_FAR_M`) only when the client said yes to «нешто подалеку од X?»; a
  stated radius is the client's own band. `streetStockReply` resolves the street through the
  shared `namedStreets` reader (the short form «ПАРТИЗАНСКА» reaches «Булевар
  Партизански Одреди»; the old exact-key-only loop fell to the generic
  fallback), serves the ring through `serveBatch` with the street as the card
  anchor, and applies the FUNNEL'S criteria (a flat search never gets a
  house/office/plot; the room band and the budget hold). The card's distance is
  the LINE measure (`cardAnchor.distanceM` → `placeDistM`), never the straight
  line to one representative point. When the criteria empty the ring, the
  nearest excluded row is NAMED with its measured distance (`nearMissSentence`,
  the offer armed) — never a plain «немам». The absence line belongs only to a
  street whose ring is empty. THE OWNER SAID «SHE SAYS SHE HAS ONE», so the
  promise must be cashable: a question pointing at the promised row («КОЈ Е ТОЈ
  НА 50М ОД ПАРТИЗАНСКА?») names it under `PLACE_RING_ROW` — the same intent as
  the ring's measured row — with the same distance, and makes it the flat under
  discussion. Pinned in tests/capture-1956-street-nearby.test.ts and the
  rewritten street-in-locate/capture-0846 contracts.
- **THE CLOSEST NAMED STREET OWNS THE ROW, AND EVERY CARD NAMES IT** (the
  owner's 2026-12-13 rule; the [09:33]/[09:35] capture): when the client asks
  about two streets, a row belongs to the CLOSEST one (an address on a street
  is identity and wins), never to whichever leg still needs a card. EB 66
  stands 130 m from Булевар Партизански Одреди and 970 m from Ленинова, so it
  is the boulevard's — the card said «970 m од Ленинова» because the
  category×place lane still measured the street from its PIN. The rule lives
  in ONE reader, `streetPairGeometry` (`src/handlers/inbound.ts`): the line
  distance, the owner vote and the band cap (`capOf`). `placePairQueue`, the
  category×place queue and the shared `streetBandAsks` all read it. Any later
  batch of a street search (the pricier/cheaper pivot, the widen, the FSM
  carve) gives each card the closest asked street via `streetCardAnchor` —
  measured on the line — because those lanes carry no `pairStreetOf` and used
  to serve cards with no geography at all. A street is never another card's
  «also near» anchor (that is the pin distance the band rule forbids). Pinned
  in tests/capture-0933-closest-asked-street.test.ts.
- **ONE STREET READER, EVERY LANE** (the sweep): `namedStreets` is the ONLY
  place a message's words become a street. THE PRICE BAND scopes to the street
  an ask names — «КОЛКУ ОДАТ ЦЕНИТЕ ЗА СТАНОВИТЕ НА РУЗВЕЛТОВА?» measures the
  rows FILED ON Рузвелтова («На Рузвелтова, … 1.734 евра за м²»), never the
  district's wider spread — and keeps the street on file for the «таму»
  follow-up. THE DISCOVERY/PAIR INTAKE reads the street even when an area is
  named beside it (the old `!namedArea` gate dropped «НА РУЗВЕЛТОВА ИЛИ ВО
  АЕРОДРОМ»'s street): the area keeps the lock, the street's own rows join the
  pool by identity (`poolStreetNames`) and lead it, and a place pair answers it
  via `pairStreetNames`. The second, dead reader (`areaAnswerStreet`) is gone.
  Pinned in tests/street-reader-sweep.test.ts.
- **A NAMED STREET IS A LOCATION ANSWER** (`locationCriterionKnown`) — the
  owner's 2026-12-10 rule: every street is a landmark-like search geography.
  Without it the discovery ask repeated forever over a street the client had
  named twice.
- **A CRITERION FILED AS «STAY» STILL COUNTS.** «DVOSOBEN ILI TROSOBEN» and
  «STAN SAKAM DA KUPAM NA PARTIZANSKA» arrive as fieldless STAYs while
  `applySlots` records the criteria; every discovery arm keyed on the EVENT TYPE
  then declined, and the responder's generic ask went out — «Во ред, ги
  забележав Вашите критериуми.», twice, with the search complete and nothing
  served. `turnCarriedCriteria` (radius, or `extractSlots` non-empty) lets such
  a STAY be served, and a complete SEARCH_REQUESTED in discovery moves to
  `presentation` like DETAILS_PROVIDED already did.
- THE DEMONSTRATIVE IS NOT PART OF A PLACE NAME: «КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД
  РУЗВЕЛТОВА ОВИЕ ?» glued «ОВИЕ» to the street, the lookup failed and the turn
  said «Не можам да го пронајдам тоа место». `DISTANCE_TAIL_DEMONSTRATIVES` is
  trimmed in `pickDistancePlace`; the confirm lane's
  `POI_CONFIRM_TAIL_WORDS` is a different vocabulary and must stay separate.
- **THE SUBJECT PHRASE ENDS THE PLACE** (the 2026-12-11 [08:06] capture):
  «СПОРЕДИ МИ РАСТОЈАНИЕ ДО РУЗВЕЛТОВА НА ОВИЕ 4 СТАН ШТО МИ ГИ ПОКАЖА И
  ЦЕНА ПО КВАДРАТ» captured «РУЗВЕЛТОВА НА ОВИЕ 4 СТАН …» as the destination;
  the quantity guard saw the count `4` and rejected the whole tail, so no place
  resolved and the no-place arm answered ONE flat's own landmark roster. A tail
  ends at the demonstrative or the property noun (`DISTANCE_SUBJECT_PHRASE_RE`),
  a dangling preposition is trimmed, and a trailing EB frame («ЖЕЛЕЗНИЧКА Е 75»)
  is cut there too — before the cap guard, which must judge the tail's ENDS
  (`^\d`, `\d$`, money/unit words), never merely «contains a digit»: a NUMBER
  INSIDE a name («Кеј 13 Ноември», «ТЦ 26 Јули») is part of the name.
- **«ОВИЕ 4 СТАН» IS THE WHOLE SHOWN SET** (the same capture): the batch arm
  measured `currentBatch` (the LAST pair) for a client who pointed at all four
  cards. `detectShownBatchCount` reads the count attached to the demonstrative
  and the arm (and its router probe) sizes the set from `presentedIds`. The
  answer measures every row and states the price rate per row (`€, м², €/м²`);
  a row with no map point is NAMED as unmeasured, never silently dropped.

## 4c-quater. The remainder is a QUESTION, and the promise is the batch

The owner's 2026-11-30 note on «Уште 2 станови одговараат на барањето —
кажете „уште“ и ги покажувам»: *"I DONT LIKE THIS / IF THERE ARE MORE SHE
SHOULD SAY: IMA USTE NEDVIZNOSTI KOI ODGOVARAAT NA VASITE BARANJA. DALI BI
SAKALE DA VIDITE ZA STO SE RABOTI. VARIATIONS IF THERE ARE MANY … RANDOM FOR
VARIATIONS"*.

- The note states the REMAINDER (`Има уште N станови кои одговараат на Вашите
  барања.`) and asks ONE of four rotating yes/no shapes (random, never a fixed
  script): «Дали би сакале да го/ги видите за што се работи?», «Дали би
  сакале да Ви го/ги покажам?», «Дали би сакале да продолжам со листата?»,
  «Дали да Ви го/ги презентирам?». The pronoun follows the card (го/ја/ги).
  Never a command word the client must repeat back.
- THE PROMISE IS THE BATCH: `batchRemainder.queue` holds the ladder rows the
  note counted, `moreOfferPending` arms them for exactly the next reply
  (`moreOfferInbound` — a later reply clears it), and a bare «ДА», «ПОКАЖИ ГИ»,
  «ДА, ПОКАЖИ» or «ПРОДОЛЖИ СО ЛИСТАТА» answers the offer (`detectShowRemaining`,
  gated on the arm at the router; `detectMoreStockRequest` also knows
  «покажи ги и останатите» without any state). THE WORDING IS NOT THE CLASS
  (the owner's 2026-12-05 sweep): show/give/present verbs in every inflection
  («покажи/дај/презентирај/кажи»), the seeing ask («дај да видам што имаш»,
  «сакам да видам сè што има»), the rest/other objects, «што имаш?», «што
  друго има», «ајде погоди ме», «ги сите» as the object, both scripts and
  one-letter slips (`fuzzyHasToken`) are ONE family. The whole-list page
  («ПОКАЖИ ГИ СИТЕ СТАНОВИ») is the separate price-list lane; a re-show
  («уште еднаш»), an availability question, a feature ask about one flat
  («што има станот»), a rejection («дај други» after a dislike) and a WIDEN
  ANSWER («DAJ MI STO IMAS PODALEKU», «друга населба» — the widen lanes own
  them; the [03:45] capture's farther pair was swallowed when this family
  claimed it) are vetoed. The lane serves THOSE rows — a carve that comes back empty must
  never turn the promise into «нема».
- ONE OFFER PER MESSAGE: when the opener already asks the near-miss question,
  the remainder is stated as a COUNT only (no second «Дали…?»).
- A COUNT-ONLY NOTE IS STILL ORDERABLE (the 2026-12-07 [15:11] capture): with
  no second question there is no armed promise, so «ДАЈ ГИ И ТИЕ 2» fell to the
  counter-offer grammar, whose bare «2» read as a bid — the owner-price pitch
  answered a request for two rows the appliance had just counted.
  `detectRemainderOrder` owns the explicit order (a show/give verb LEADS, plus
  «тие/тиеве» or the count) and the MORE_STOCK row fires on it while
  `ladderQueue` has rows — no arm needed; the NEGOTIATE fast path and row veto
  it for exactly that stock. Pinned in
  tests/capture-tui-2026-12-07-cbscl.test.ts.
- A SEE-ASK IS A SHOW-ASK (the 2026-12-11 [08:01] capture): «АЈДЕ ДА ВИДАМ ШТО
  СЕ ТИЕ ДВА» answered «Има уште 2 станови … Дали да Ви ги презентирам?» and
  was six words long, so the whole-message whitelist refused it and the turn
  was classified INTERESTED on the flat on the table — the client was quoted
  the VISIT FEE for a flat he already had instead of seeing the two promised
  rows. `SHOW_REFERENT_RE` (interrogative + copula + «тие/тиеве/овие» [+ count])
  is the same answer, and `detectRemainderOrder` accepts the see-ask lead
  («ајде да видам») with the «тие» referent for a count-only note. The PAIR IS
  THE CARVE'S: the ladder's order, the per-landmark rotation and its drain
  notes live in `loadProps`/`moreStockBatch`, so a promise must never be served
  directly over them (tests/two-landmark-interleave.test.ts); `moreOfferPending`
  stays the fallback for an empty carve.
- THE LAST ONE NEEDS NO ARM (the [21:35] capture, 2026-12-02): «POKAZI MI GO I
  POSLEDNIOT» answered her own «Има уште еден стан» note and fell through every
  lane — `FALLTHROUGH`, classifier timeout, a model answer that asked for the
  owner (blocked in `presentation`), so the guard's state fallback said
  «Направив избор на неколку интересни варијанти… дали да одбереме термин за
  нивна посета?» over a flat that was never shown. The referent is the LADDER's
  remainder, not the promise's one turn, so `detectLastOneAsk` reads the family
  («покажи ми го и последниот», «и последниот», «дај ми го последниот», «дај ги
  последните», «последниот што го имате») and the MORE_STOCK row fires on it with
  `presentedIds` — no `moreOfferPending` needed. Siblings: the SINGULAR remainder
  object («покажи ми го останатиот», «преостанатата куќа») joins
  `detectMoreStockRequest`'s show-the-rest family. Not this family: a TOP-FLOOR
  question («DALI E NA POSLEDNIOT?», «POSLEDEN SPRAT?») and «последен пат».
  A batch of ONE is introduced in the singular («Еве го станот во Аеродром:»),
  never as «еве ги следните опции».

## 4c-quinquies. A quoted €/м² figure names its row

The [16:58]–[17:00] field burst: «цените варираат од 1.986 до 2.296 евра за
м²» around ТЦ Лептокарија, then «KOJ TI E ZA 1986 E ZA M2?» answered EB 73
(1.944, Ново Лисиче) and «NA KOLKAVO RASTOJANIE E OD LEPTOKARIJA?» answered
6,7 km — the operator's «SHE SHOULD GIVE NEAR LEPTOKARIJA NOT NOVO LISICE —
NON SENCE».

- A band states figures FROM ROWS without naming them, so the band's own rows
  are kept (`slots.lastBandRows`) and a follow-up €/м² figure that matches one
  of them names THAT row (`subjectFromQuotedFigure`) — never the last card on
  the table. The resolved row becomes the subject (`propertyId`), so the next
  distance question measures the flat the figure belongs to.
- The figure must carry the rate unit (`за/по м²`, `за квадрат`, both scripts);
  a bare number is not an identity.

## 4c-street. `atPlace` reads the STREET, and a visit term is answered where it lands

Two field turns from the [21:10]–[21:44] batch, both pinned in
`tests/batch-2110.test.ts`:

- A ROW ON THE NAMED STREET IS AT THE NAMED PLACE. The locate ring's `atPlace`
  first only asked `textNamesPlace(address+naselba, place.name)` — a
  contiguous token run, so «ЦРНОГОРСКА АМБАСАДА» (two tokens) never matched a
  гарсоњера whose address is «ул. Црногорска 3». The row was then measured
  geometrically (1,1 km) and a client RECALLING that flat («ИМАВТЕ ЕДНА ЕВТИНА
  ГАРСОЊЕРА КАЈ ЦРНОГОРСКА АМБАСАДА») was told «немам недвижност во непосредна
  близина». `recallStreetMatches` (`src/data/properties.ts`) is the shared
  reader: it drops venue nouns (амбасада, црква, хотел, маркет…), needs a
  five-letter street token, and matches the ADDRESS/label only — never the ad
  prose, and it needs a STREET FORM on one side (ул./улица/булевар/плоштад/кеј)
  — «Скопјанка» used as an address is a LABEL, not a street, and treating it as
  one made a row 1,5 km from ТЦ Скопјанка count as being AT the mall and stop
  the ring stating its measured distance (pinned by
  `tests/capture-0414-four-turns.test.ts`). Use it wherever a sentence claims a
  property IS at a place.
- A VISIT TERM IS ANSWERED WHERE IT LANDS. When the client asks to see several
  flats from `property_locate`, `visitWanted` is the standing evidence that a
  viewing is under way, and the states that own the term (closing /
  visit_scheduling / owner_checking) are not necessarily the state he is in. A
  day+time there must run the scheduling lane's own three outcomes (weekend →
  agency hours, vague hour → confirm, exact → route/owner check), and
  «КОГА БИ МОЖЕЛО?» must get the TERM ASK, never another card. The [21:29]
  capture: «MOZAM VO PETOK VO 5» re-served EB 76 after rerouting the client to
  «стан во близина на Универзална Сала» — the answer to Lina's own question
  read as a new search.

- A STREET IS NOT A LANDMARK. `LandmarkService.findPlace()` answers a bare
  street from the address table as `{type:'street'}` (the [10:02] ПАРТИЗАНСКА
  fix, pinned by `tests/capture-1002-partizanska.test.ts`). That fallback is for
  DISTANCE/reference answers only: every ANCHOR reader must refuse it through
  `poiOnly()` (`resolvePlace` and its callers, the where-landmark lane), and
  the street lanes must ask the POI table directly
  (`offlineMap.findPoiByName`) instead of `findPlace`. Both halves matter: a
  street hit in the anchor reader made «ЛЕНИНОВА»/«РУЗВЕЛТОВА» a POI anchor
  and the funnel echoed the exact street it must keep secret (the 2026-12-07
  captures), while `findPlace`'s address fallback also runs `geocodeAddress` —
  the trusted-coords where-is must stay DB-only
  (`tests/phase13-whereis-live.test.ts`). The address fallback is the row's
  own `street` class: `poiOnly()` refuses it on the handler side and the
  LLM-less responder's card pin refuses the same string (the responder never
  sees the handler's private helper). Every ANCHOR reader passes through it — the
  mention descriptor and «таму» hold, `cardAnchor`, `areaRing`, the POI-confirm
  probe and its executor answer, the close-remark and recall anchors, the
  presentation opener, `poiPlaceOf`, the pair/neighbourhood ordering and the
  alternative-area map pin — while DISTANCE/reference reads (a card's measured
  distance clause, the where-is place answer) still accept a street. A session
  persisted with a street anchor is repaired at the turn boundary
  (  `dropNonPoiAnchor`). Pins: `tests/street-area-answer.test.ts`,
  `tests/street-in-locate.test.ts`, `tests/discovery-area-answer.test.ts`,
  `tests/findplace-anchor-sweep.test.ts`.

  A STREET'S DISTANCE IS A LINE, NOT THE REPRESENTATIVE POINT.
  `findPlace(name, center)` answers a street with ONE point (the address
  table's ББ centroid / first building) and its `center` is a POI tie-break
  only. Булевар Партизански Одреди is 5,5 km with 126 address rows, and that
  point is ~1,8 km from its west end and ~3,7 km from its east end — so every
  place→distance read goes through `placeDistM`, which measures a
  `type:'street'` hit with `OfflineMapStore.streetDistanceM` (nearest address
  row, exact key) and marks it approximate («околу»); POIs, suburbs and
  anaphoric served landmarks keep their resolved point. The matrix, batch,
  single-flat, place-where and feed-landmark-claim lanes all use the helper.
  Pinned by `tests/street-distance.test.ts` (the old path reports «1,8
  километри» for a flat standing on the boulevard).

  THE SAME ROWS ANSWER «ВО КОЈА НАСЕЛБА»: `placeWhereAnswer` uses
  `streetQuarters`, which samples the street's own address rows along its
  dominant axis (both ends included — house-number strings put «177» before
  «2» and skip whole ends) and names every distinct OSM quarter. A boulevard
  that runs through Ѓорче Петров, Карпош 4, Тафталиџе and Центар must not be
  filed under the representative point's single district. The where-is PIN
  follows the same rule (`streetPointNear`): it lands on the address row
  nearest the property under discussion, never the representative point.
  Pinned in the same test file.

THE AUDIT THAT FOLLOWED, AND THE FOUR RULES IT LEFT BEHIND (each failed before
its fix, each pinned in `tests/batch-2110.test.ts`):

- **A term is never a bid, in ANY state where cards are on the table.** The
  term lane first covered `property_locate` only, so «MOZAM VO PETOK VO 5» in
  `presentation`/`property_query` reached the NEGOTIATE fast lane and the clock
  «5» became a PRICE counter-offer («да го контактирам сопственикот за да му
  го пренесам Вашиот предлог?»). `visitTermInLocate` now accepts all three
  states, and that fast lane vetoes both the predicate and any day+clock
  sentence — a number in a term is a CLOCK.
- **The CLITIC is a deictic too.** «ПРОВЕРИ ГО И 94», «ПОСЕТИ ЈА И 82»: only
  the stressed pronouns (него/неа/тоа/овие…) were listed, so the pair held the
  named flat alone. `DEICTIC_CLITIC_RE` (го/ја) counts ONLY beside «и <number>»
  — alone it points at the flat the sentence itself names («да го видам станот
  94»), which must stay ONE flat.
- **The referent is the flat ON THE TABLE.** `deicticSecondFlat` used to read
  the tails of `askedEbs`/`presentedIds` first, so with 91 described and 85
  asked about earlier, «ПРОВЕРИ ЗА НЕГО И ЗА 94» opened [85, 94] — the reply
  named a flat the client never mentioned. `propertyId` is the subject the last
  turn described and is read first; the tails stay the fallback.
- **A PRONOUN + «и <NUMBER>» IS A SET — in every family, through ONE reader.**
  «ДАЛИ Е ДОСТАПЕН И 94», «КОЛКУ Е ЦЕНАТА ЗА НЕГО И ЗА 94», «ЗА НЕГО И ЗА 94»
  all point a pronoun at the flat the previous turn described and name a second
  beside it. The named-EB bind moves `propertyId` to the named number early in
  the turn, so any reader that asks the SLOT afterwards sees only the number
  the client typed: the availability ack answered 94 alone, the price facet
  lane priced 94 alone, the visit set took an older ask as the referent. The
  bind now records the pre-bind subject in the TURN context
  (`TurnContext.subjectBeforeBind`, AsyncLocalStorage — never a handler field,
  see `turn.ts`), and `subjectBesideNamed` is the ONE reader the three families
  share (visit set → `deicticSecondFlat`, availability → `availabilityReply`,
  price → the INFO_ASK facet lane; the shared conjunction is
  `CLITIC_SECOND_NUMBER_RE`, which must consume the space after BOTH scripts'
  prepositions — the Latin «I ZA 94» arm was broken by exactly that). The
  conjunction is the trigger: a bare number («дали е достапен 94?», «колку
  чини 94?») stays one flat. Add the fourth family to this reader, not to its
  own slot walk.

- **THE DEICTIC MAY BE A NOUN, AND THE CONJUNCTION MAY CARRY WORDS.** The
  [11:22] turn — «Е ОДЛИЧНО ПРОВЕРИ ЗА ГАРСОЊЕРАВА И ПРОВЕРИ ЗА ЕВ БР 50» —
  refers to the flat with a DEMONSTRATIVE TYPE NOUN («гарсоњерава», «станот»,
  «куќата») and puts the check verb between «и» and the number. Neither was in
  the reader: `DEICTIC_TYPE_NOUN_RE` (property type noun + demonstrative/
  definitive ending, both scripts) now counts as the deictic, and
  `CLITIC_SECOND_NUMBER_RE` allows up to five non-digit word tokens between the
  conjunction and the number. Both flats are now recognised (`visitEbs`
  carries 76 AND 50, pinned in `tests/field-1122-check-pair.test.ts`).
  And a CHECK WITH A NUMBER IS A STAY, NOT A PRESENTATION: the deterministic
  classifier reads the type noun as a fresh search, so `transition()` asked for
  a presentation and the serve printed a relaxed «немам гарсоњера» intro plus an
  unrelated card although the pair was recognised. The transition now stays in
  the closing/fee seam, which answers the flats he named. `detectVisitInterest`
  is excluded — a viewing wish books, and its own lane owns that turn.
- **The pair queue measures identity, not only geometry.** `distTo` in
  `placePairQueue` asked `textNamesPlace` alone, so a row whose ADDRESS is the
  third place («ул. Буњаковец 6») could be filtered out of its own place's
  queue and the serve silently answered for two of the three places he named.
  Every "is this row AT that place" reader pairs `textNamesPlace` with
  `recallStreetMatches` — sweep the family when you touch one.

## 4c-bis. A banked answer may never borrow a term

The learned bank stores sentences, and `retrieveDynamic()` is a fuzzy,
STATE-AGNOSTIC match — so a stored sentence has to be true for ANY client. A
calendar entry never is. The [01:51] capture: «KOMPLICIRANI STE» during term
negotiation was answered by generated prose promising the owner would be asked
about «четврток во 17:00», the row was banked, and any later complaint scoring
0.55 against that phrasing could be told about someone else's Thursday.

- `pinsBorrowedCommitment(answer, userMsg)` in `src/llm/dynamicFallback.ts` is
  the ONE reader: a day (`понеделник…недела`, `денес`, `утре`, Latin + inflected)
  or a clock (`17:00`, `10.11`, `во 6`, `околу 17 часот`) in the answer is a
  violation UNLESS the client's own message names it. Comparison is canonical:
  the day maps to mon…sun, the hour to a bucket where `6` ≡ `18:00` (a client
  writing «во 6» means the afternoon). Durations, units and floors are not
  appointments (`во 5 минути`, `на 5 кат`, `за 3 дена`).
- It runs at generation, on recall AND in the nightly row audit — so a row
  stored before the rule stops serving instead of being purged by hand.
- The live half is closed too: `Responder.escalate()` refuses prose that pins a
  borrowed term while `inProtocolState(session)`, and the escalation door now
  asks `dynamicAllowedHere()` — the visit/fee/contact ladder is answered by its
  own copy, never by a paraphrase (a paraphrase is exactly how the term was
  invented). Echoing a time the CLIENT named stays legal.
- Pinned in `tests/dynamic-borrowed-time.test.ts` (including the e2e that a
  `visit_scheduling` turn can never serve the promised term).

## 4d. One gate for the advice lanes — deny by default

Every pre-classifier lane that answers with ADVICE PROSE (off-topic, defer,
negotiate, comparison, feature, neighbourhood, documents, mortgage) was, one
capture at a time, found claiming a SEARCH. Those vetoes used to be eight
separate copies inside the detectors, so a lane added tomorrow inherited
nothing and re-opened the hole (the [22:34] class, then [01:48]).

The policy is now ONE table — `ADVICE_GATES` + `adviceLaneAdmits(intent, text)`
in `src/llm/deterministic.ts` — consulted in BOTH places a lane can fire:

- `dispatchSimple` applies it BEFORE the detector runs, so a lane added to
  `SIMPLE_DETECTORS` with no row and no veto of its own is still kept off a
  search turn;
- each detector calls it itself, so the `inbound.ts` fast paths, the
  `ROUTING_ORDER` mirror and `isGenuineQuestion` see the same policy.

Members are shared predicates, never lanes' private checks:
`needsAskShape` (`hasAskShape`), `standsDownOnSpecs: 'always' | 'unlessAsk'`
(`carriesSearchSpecs` → `extractSlots`, the funnel's own parser),
`standsDownOnStockSearch` (`isStockSearch`), `standsDownOnRecommendAsk`
(`detectRecommendAsk`), `standsDownOnInventoryAsk` (`detectInventoryAsk`).

- **DEFAULT IS DENY.** An intent with no row is treated as an advice lane.
- A lane that legitimately OWNS spec-bearing turns declares `exempt` **and says
  why** (`PROVISION_ASK`, `PROVISION_WHO`, `FEE_WHY`, `ESCALATION`,
  `WORKDAYS_QUESTION`, `SCHEDULING_FLEX`). An exemption is a decision a reviewer
  can argue with, never an absence of code — the money and hours protocols name
  amounts by design (see §2).
- Lane grammar that is about THAT lane stays in the lane (`BANK_PLACE_RE` — a
  bank is also a place; `DOCUMENTS_NEGATED_RE` — a negated paperwork mention;
  `DISCUSSED_PROPERTY_RE` — a question about the flat on the table). Moving
  those into the table would hide lane meaning in a policy flag.
- Pins: `tests/advice-lanes-search-answers.test.ts` proves the inheritance with
  a fake lane pushed into `SIMPLE_DETECTORS` (it must NOT answer a search) and
  a row for every real one; `tests/place-inventory-ask.test.ts` pins the
  inventory family.

THE INVENTORY ASK CARRIES A QUALIFIER ([01:36], the RENT sibling): «STO IMATE
POVOLNO VO TOJ REON?» missed the family because the grammar demanded the
preposition immediately after the have-verb, so the AREA-ADVICE lane claimed the
turn on the word «реон» and answered a rent search with a philosophy paragraph.
`INVENTORY_ASK_RE` and `INVENTORY_VERB_RE` share one qualifier gap (`INV_GAP`,
no clause punctuation, ≤20 chars); the place reference after the preposition is
still required, so the shape stays a have-ask about a place.
THE PROXIMITY OPENER IS TYPED BY HUMANS: «OKOU BUNJAKOVEC» («околу» with the л
dropped) must name the place, or the funnel asks for a location the client just
gave and the next turn («во тој реон») has no referent. The dirty spellings live
in ONE Cyrillic-canonical family (`PROXIMITY_OPENER_SRC`) and every reader of
the wish uses it — including the whole-word veto that runs BEFORE the extractor
(`окоу` is what normalizeMc folds «OKOU» to); a word list that knows only
«околу» kills the message before any regex sees it. Latin forms are NOT listed
in the extractor: the raw pass runs first and would return «KAPITOL BISER»
where every caller expects the folded tail.
THE INVENTORY ASK IS A SEARCH ([01:48]): «ШТО ИМАТЕ ВО ТОЈ РЕОН?» after «SAKAM
DA KUPAM STAN VO BLIZINA NA ZELEZNICKA» asks WHAT IS AVAILABLE there — the
show-me family, never an essay about neighbourhood character.
`detectInventoryAsk` (what-word × have-verb × a demonstrative place reference or
a feed area) feeds `detectSeeOffers`, and both AREA-ADVICE and OFFTOPIC stand
down on it.

A TYPED ANSWER TO A REMEMBERED INVENTORY ASK IS A SERVE ([02:16]): «ШТО ИМАТЕ
ВО БУЊАКОВЕЦ?» remembers the place (`slots.inventoryPending`), and the next
message — «SAKAM DA IZNAJMAM STAN VO BUNJAKOVEC» — has service + TYPE + the
place, which is enough to present a pair ranked from it and ask THAT type's
characteristics (спални + цена for стан/куќа, м² + цена for деловен простор/плац).
Two traps, both fixed and pinned in `tests/inventory-type-ask.test.ts`:
- the event is `INTENT_DECLARED`, so the turn never entered the presentation
  composition branch — it fell through to the LLM-less fallback, which served
  cards with NO anchor, NO distance and NO question. The branch now also admits
  the `seeOffers` lane; ANY future lane that sets `next = 'presentation'` must
  check it reaches a composition site, not the fallback.
- the protocol ask beside the cards is `buildDiscoveryAsk(session.slots)` — the
  shared type-aware builder — never a hard-coded «колку спални + цена на станот»
  pair, which asked a ДУЌАН for bedrooms.

AN UNKNOWN TYPE IS NEVER NAMED (the [04:17] capture): «ZDRAVO. STO IMATE VO
BUNJAKOVEC?» names a PLACE and nothing else, and the service ask defaulted to
the `.stan` bank batch — «Дали станот го барате за да го купите или сакате да го
земете под закуп?» asked about an apartment the client never mentioned.

THE TYPE IS KNOWN TWO WAYS, and the flat is a real category (it just has no
flag of its own):

- a POSITIVE category flag — `house` (a `yard` wish implies one), `business`,
  `plac`;
- FLAT EVIDENCE — `flat` (the handler records `detectFlat(text)`: стан/станот/
  станови/апартман/гарсоњера, with a TRAILING boundary so «станбена површина»
  is not a flat), `garsonjera`, `house === false`, or any bedroom count (only a
  residential unit has спални).

`slots.flat` is reconciled ONCE per turn in `inbound.ts` (after `applySlots`,
before the FSM block): a positive category on file retires it, otherwise the
message's own flat word sets it. Without that slot «MI TREBA STAN» and «STO
IMATE VO BUNJAKOVEC?» were the same message, so the same apartment wording
served both the right case and the guess.

WHAT AN UNKNOWN TYPE DOES NOW:

- the MARKET ask is the type-neutral one (`discovery.ask.service.any`: «Дали Ве
  интересира купување на недвижност или претпочитате изнајмување?»), whose
  variants are validated to name no property type — a flat is not a safe default
  either, the client may want a shop or a plot;
- the LOCATION ask is neutral too (`discovery.ask.location.any`);
- THE STOCK-AT-A-PLACE ASK OWES THE TYPE (`slots.inventoryPending`, the [02:15]
  family): «Кој тип недвижност Ве интересира — стан, куќа, деловен простор или
  плац?» (`both.ask.type`), with the type-specific pair HELD BACK — «колку
  спални» is a question a дуќан never has, and a price cap is worded per
  category;
- ANY OTHER FUNNEL KEEPS ITS RESIDENTIAL SEQUENCE unchanged. An area + budget
  search is already inside it, and a type question there re-asks what the client
  does not treat as missing — the [13:44] capture answered «EDNA» to a type
  question and the funnel re-asked (the loop class).

Pins: `tests/respond.test.ts` (the builder: neutral market/location, the type
ask only on `inventoryPending`, no collateral on house/flat), and
`tests/landmark-intake-discovery.test.ts` (the exact capture end to end: market →
type → flat, plus the anchor path unchanged). Bank keys are added to BOTH
`src/data/responses.ts` and the generator spec (`src/scripts/generateResponses.ts`)
with a ban list, so a regeneration cannot reintroduce a type word.

NOT EVERY EDGE INTO `presentation` IS A REFINEMENT. The FSM also lands there on
`presentation.STAY`, `presentation.REJECTED`, `property_query.REJECTED`,
`closing.REJECTED` — no `DETAILS_PROVIDED`/`SEARCH_REQUESTED` event, so the
composition branch is skipped and the turn falls to `Responder`. With a brain up
that is the LLM's turn; with every brain DOWN the code-built fallback served the
batch with no place, no distance and no question (the audit probe's
`HMMM INTERESNO` after an anchored serve). The fallback is now a composition
site in its own right: the handler wires `setPlaceResolver` (its own
`landmarks.findPlace`) into the responder ONCE in the constructor, the fallback
passes that pin to `buildPropertyCards` (so every card states its measured
distance) and appends `missingCriteriaAsk(session.slots)`. Pins:
`tests/presentation-fallback-anchored.test.ts`. When you add a lane that sets
`next = 'presentation'`, ask TWO questions: does a composition branch take it,
and does the fallback still name the place if every brain is down?

A PLACE NAMED IN A SEARCH MUST SURVIVE TO `slots.poiAnchor` ON *EVERY* PATH.
The [01:48] capture lost «VO BLIZINA NA ZELEZNICKA» because the DETERMINISTIC
classify path built its own event and dropped the wish the LLM path carried —
the resolver was already right, the anchor simply never got there. When a
place-shaped fix is made, check both classify paths (`classify.ts` deterministic
core + the LLM-down recompute), not just `resolvePlace`.

LATIN ARMS GO ON THE RAW TEXT: `normalizeMc` is PHONETIC («STO IMAS» → «сто
имас», s→с not ш), so a grammar matched only on the fold is blind to Latin
typing. Match the raw text first, then the fold — the same reason
`SEE_OFFERS_RE` carries its own Latin arms.

## 4h. THE OWNER IS A PARTY, NOT A CONFIRMATION BUTTON (the [20:16]–[20:33] batch)

The visit ping-pong ran four defects in one session; each is now a rule:

- **ONE missing-fact line per turn, IN ROTATION.** `INFO_NO_DATA_LINES` holds the
  two ways of saying the same thing and `noDataLine()` advances one per miss.
  The old constant glued them («Немам информација во системот; немам податок во
  базата — …»), which reads like two admissions in one breath. Never concatenate
  variants of one theme; rotate them.
- **«ISTO VREME» REUSES THE CLOCK, IT DOES NOT ASK AGAIN.** «CETVRTOK ISTO VREME
  MOZE ?» names the DAY and reuses the HOUR in play. `detectSameTimeReference` +
  `mergeVisitTerm` (visits/time.ts) are the ONE merge for every reader
  (visit_scheduling, time_confirm, both owner_checking legs); the donor chain is
  `ownerCounterTime → ownerTime → visitTime`, so the client only ever moves one
  field and the owner's ping carries both.
- **A DAY-ONLY SLOT + A BARE HOUR IS A COMPLETE TERM.** The exact-hour ask leaves
  «Четврток» in `slots.visitTime`; the client's «6» must reach the owner as
  «Четврток, 05.11.2026 во 18:00», never as a day with no clock. `applySlots`
  owns the raw day-first concatenation — do not canonicalize it in the
  classifier (that destroyed «VO PONEDENIK MOZAM POPLADNE» + «OKOLU 6»).
- **THE OWNER TYPES IN A WINDOW, LIKE THE CLIENT.** The plain-text owner channel
  arms `ownerTyping` (`ownerTypingDelayMs`): a follow-up inside the window
  REPLACES the verdict and resets the timer, and Lina relays the final word
  ONCE. Applying the first sentence instantly relayed half a thought and left
  the next one dead.
- **THE OWNER'S CHANNEL STAYS LIVE WHILE THE TERM IS UNSETTLED.** After the
  first verdict the check is consumed; `InboundHandler.ownerFollowup` re-opens
  it (owner_checking / time_confirm → `applyOwnerVerdict`) so a correction
  reaches the client instead of «нема активна проверка за овој клиент».
  Outside those states it returns false and the console says so.
  Pins: `tests/owner-window-same-time.test.ts`.
- **THE OWNER'S DAY SURVIVES HIS NEXT SENTENCE (the [10:24] capture).** An owner
  answers a clock re-ask in TWO messages — «PETOK», then «OKOLU 5 MOZAM» — so the
  second verdict is a DAY-LESS clock. It used to be dated to TODAY by the display
  normalizer and relayed as «Има друг предлог: Вторник, 03.11.2026 во 17:00» (a
  weekday and a date he never said), while the RAW «Околу 5» was written to
  `slots.ownerTime` / `ownerCounterTime` — the term the client accepts AND the
  term the next owner ping calls "refused" (the [17:45] class, made permanent).
  One rule: `mergeOwnerTerm` (prompts.ts) donates the most specific day on the
  table — the owner's own last named day (`slots.ownerClockDay`), then the day of
  the term he is answering (`ownerAskTime`), then `visitTime` — and the handler
  STORES the canonical dated term. `normalizeOwnerTime` itself never dates an
  undated phrase. Only when NEITHER party named a day does the clock keep its
  next occurrence (`dateOwnerClock`, the [13:16/13:20] contract: his hour must
  still reach the client, not trigger a second question) — today is never used
  against a day somebody named. The TUI mirrors the ACTUAL relay text through
  `onOwnerRelay`, so the operator pane can no longer echo a term the client did
  not receive. Pins: `tests/owner-day-carry.test.ts`.
- **THE DAY IS SETTLED AT EVERY SEAM, NOT ONLY AT THE STORE (the data/tui.db
  day audit).** Replaying the captured sessions showed the same class in the
  paths the first fix did not own: `appointments.time` = «Во 17:00»,
  `visit_confirmed` / `agent_assigned` payloads = «Во 17:00», and the
  `time_confirm` task prompt relaying `slots.ownerTime` verbatim — a visit no
  human could date. `confirmVisit` now computes TWO forms from ONE merge
  (`mergeOwnerTerm(slot, [ownerClockDay, ownerAskTime, visitTime])`):
  `recordTime` — the slot in its own shape ([20:31] stores «UTRE POPLADNE OKOLU
  16» verbatim; the scheduler parses it against its own clock) with a missing
  day donated — goes to the appointment row, `markFinalized` and
  `visits.arrange`; `displayTime` (`normalizeOwnerTime(recordTime)`) — named day
  + date + 24h — goes to the client confirmation and both owner event
  payloads. `stateTask('time_confirm')` merges at read time for slots stored
  before the merge existed. Date the READER, never rewrite the slot, and never
  bake a date into the record: a term that already names its day passes through
  untouched. When adding a relay, ask: does this string name a DAY, or only an
  hour?
- **A GREETING FROM THE OWNER IS GREETED BACK, NOT CALLED «НЕ РАЗБРАВ» (the
  [23:40] capture).** He opened the chat with «ZDRAVO» and heard «Не разбрав.
  Евидентен број 54 — дали недвижноста е достапен…». A courtesy is not an
  unintelligible answer: the same seam (`ownerQuestionReply`) now answers it
  with «Здраво!» + the pending ask, and the client still hears nothing. The
  greeting arm must run BEFORE the verdict guard — «DOBRO VECER» carries
  «вечер», which the owner parser reads as a vague clock, so the guard ate the
  greeting. A greeting whitelist is a WHOLE-DAY list: the evening forms
  («добро вечер», «добро попладне», «добро ноќ», `dobro vece[r]`) are part of it,
  or the same defect returns after 18:00.
- **A CLAUSE IS NEVER A NAME — and a question is answered even while the
  contact is being collected (the [02:31] regression, found by a whole-suite
  run that a single-file run did not reproduce).** After the visit agreement
  the chat sits in `contact_collection`; the client wrote «ako nema lift» and
  `detectContact` mined the first two words as the person «Ako Nema», stored
  it, and asked for a phone — the appointment carried a name nobody has and
  the client's question died. Two rules: `detectContact` refuses a sentence
  (a `?`, a conditional/question word, a wanting/availability verb, a
  property/feature noun, or more than three content words), while the phone it
  carries still counts; and a FEATURE ask in `contact_collection` is ANSWERED
  (`FEATURE_OWNER_CHECK`) with the pending contact ask appended, so the turn
  ends on the question the funnel still needs. Pins:
  `tests/deterministic.test.ts` (the detector) and `tests/fee-serve-routing.ts`
  («ako nema lift» after the visit agreement).
- **A FEMININE SUBJECT TAKES A FEMININE ADJECTIVE — and the sentence's subject
  DECIDES it.** `buildOwnerAskAgain` names «недвижноста» whenever no
  `propertyTypeDef` is passed (which is every TUI re-ask), yet defaulted to the
  masculine «достапен»: «дали недвижноста е достапен». The gender comes from the
  branch that builds the subject, never from a default: the feminine is the
  fallback, and a caller that brings its own definite noun («станот», «плацот»)
  brings its own adjective.
- **A QUESTION FROM THE OWNER IS ANSWERED, NEVER PARSED (the [09:57]/[10:02]
  capture).** A stranger being asked for a viewing checks the request first:
  «TOA E DENES TAKA ?», «DALI PRASUVATE ZA DENES ?». Without a guard the day
  word inside them parsed as a COUNTER («Денес») and one was RELAYED to the
  client as a refusal plus a fictitious alternative the owner never gave — a
  fabricated term is the worst output this channel can produce. Rule: in
  `owner_checking`/`time_confirm`, when the text is a QUESTION (`isOwnerQuestion`)
  and carries no proposal (`detectOwnerVerdict` returns undefined for it), the
  OWNER gets an answer built from the session — the term actually asked for
  (dated, and a «is that today?» answered by FACT, never by echoing his word),
  the flat, and the client's own ask again — and the CLIENT hears NOTHING until
  the owner gives a term or declines. A proposing question («MOZE VO SABOTA ?»)
  is still a verdict. Pins: `tests/owner-relay.test.ts` (the [09:57] test).
- **THE AVAILABILITY HALF IS NOT THE TERM HALF (the [23:41] capture).** The
  owner ask is COMPOUND — «дали е достапна… и дали го прифаќате терминот за
  посета?» — and «DOSTAPNA E DA» answers only the first half. Parsed as a full
  «ok» it closed the deal: the client got «Договорена посета … Вторник,
  10.11.2026 во 17:30», the Turn-0 address confirmation went to the owner, and
  the owner had never agreed to that term. Rules:
  - `isOwnerAvailabilityOnly` (an availability STEM — достап/dostap, слобод/
    slobod — plus no term acceptance, no clock, no day, no day-part) is NOT a
    verdict: `detectOwnerVerdict` returns undefined for it. The bare «да» in
    «DOSTAPNA E DA» echoes the availability yes/no; it is not consent to the
    term.
  - The owner is ANSWERED by the same seam (`ownerQuestionReply` →
    `buildOwnerAvailabilityAck`) — a POOL, not one sentence:
    `owner.availability.ack.term` (a term is on the table: confirm the
    availability, ask whether it suits, invite another proposal) and
    `owner.availability.ack.noterm` (nobody named one: ask which term). Seeds
    are HAND-WRITTEN in `FIXED_SEEDS` (`{prop}` = the flat, `{term}` = the
    RENDERED term), and both keys carry a `POOL_CONTRACTS` entry, so a learned
    or reworded variant can never drop the availability or the open question
    and re-open this bug. The code-built sentence is only the empty-bank
    fallback. The pending check stays open; nothing reaches the client, no
    agent is assigned, no appointment is finalized. THE CHAT WITH THE OWNER IS
    NOT FINISHED UNTIL A TIME AND DATE ARE DEFINED.
  - THE OWNER PANE HAS ITS OWN REPEAT MEMORY (`InboundHandler.ownerRecent`,
    bounded, per chat). Every OWNER-facing pool — `owner.ask`,
    `vague.time.owner`, `owner.availability.ack.*` — draws `recent` from it.
    `assistantTexts(session)` is the CLIENT's history: filling an owner pool
    from it suppressed variants the owner never read and repeated ones he did.
    The owner is one human re-reading the same pane at every viewing, so a
    fixed sentence is a script; four availability answers in a row use four
    different variants (`tests/owner-relay.test.ts`, the rotation test).
  - `npm run bank:audit-seeds` sweeps BOTH seed layers now (generated
    `RESPONSE_BANK` and hand-written `FIXED_SEEDS`) for the P1 contracts and
    the P5 offensive false positives — frozen policy copy served by
    `pickVariant` was previously outside the audit.
  - CONSENT MUST NAME ITS OBJECT (the [23:41] rule, at the VERDICT level). `ok`
    means "agrees to the term on the table"; there is no room for a bare `ok`.
    `applyOwnerVerdict` no longer falls back to `session.slots.visitTime` (the
    CLIENT's proposal) when the verdict carries no term — an ambiguous `ok`
    takes the AVAILABILITY lane (ack + term question, nothing booked). A
    producer that means "yes to 17:30" says 17:30: the TUI shortcut
    `/owner <eb> ok` stamps the pending term (`DeferredOwnerAgent.simulate`),
    and the API accepts `confirm_time` and refuses (409) a term that is not the
    one asked. One apply per verdict object (`appliedVerdicts`, identity keyed)
    so a transport that resolves the check AND asks for the reply text cannot
    answer the same half-answer twice.
  - THE OWNER CHANNEL IS TRANSPORT, NOT A SECOND BRAIN
    (`POST /hermes/v1/owners/:chatId/reply`). A channel that holds the owner's
    conversation relays his RAW message; Lina answers through the same seam as
    the operator pane (`ownerMessage` → `detectOwnerVerdict` /
    `ownerQuestionReply`) and returns `reply_text` to deliver. No parser and no
    copywriter on the other machine: two grammars diverge invisibly, and a
    second copywriter stops the owner pool from rotating. `message_id` makes
    the seam idempotent (`meta`-backed), so a retried webhook answers with the
    SAME sentence instead of taking a second turn.
  - `GET /hermes/v1/work` carries `deliver_text` (Lina's already-composed ask)
    plus the owner's name/phone; `deliver_text: null` means the check was
    re-armed AFTER the owner spoke, so there is nothing to send.
    `owner_check_requested` means WAITING — it is settled when the check is
    answered or superseded, so the queue never lists closed checks or answered
    local checks. A verdict with no pending check is a 409 and writes NO
    `owner_check_result` event (a stray event used to sit in the bus forever).
  - A NEGATED availability («NE E DOSTAPNA», «не е слободна») is a REFUSAL and
    can never set `agree` — the agreement family matches the bare predicate
    inside the negation, so it used to LOCK the visit on the exact opposite
    answer. It parses as a bare counter (the client is asked for another term).
  - The `ok` branch refuses to confirm with NO term on the table at all (an
    empty `ownerTime` + no `visitTime`): it asks HIM for the term instead of
    sending a «Договорена посета …» with a blank term.
  - A QUESTION is still a question («DALI E SLOBODNA ?» keeps the [09:57]
    lane) — the availability ack is for a STATEMENT only.
  Pins: `tests/owner-relay.test.ts` (the [23:41] and [09:57 sibling] tests),
  `tests/hermesApi.test.ts` (the transport seam, idempotency, `confirm_time`).

### A SOLVED ROUTE IS IN ACCEPTANCE, WHATEVER STATE A LATE OWNER LINE LEFT (the [15:45] capture)

`visitPlan.assignments` is written by `finishChain` one line before the client
is put in `time_confirm` and asked to accept the route. An owner follow-up then
re-opened `owner_checking` (`ownerFollowup`) although a solved route has no
`asked` stop for `applyChainVerdict` to move — the chat sat in the patience lane
with the route on the table, the client's «ДА ВИ РЕКОВ ДЕКА Е ВО РЕД» was not
an acceptance, the FIRST owner was re-armed at the OLD hour (the reversed
connect question) and no visit was booked. Three rules:

- `ownerFollowup` re-opens `time_confirm` ONLY when a stop is still `asked`
  (or no route exists); a duplicate verdict leaves the state alone.
- `processTurn` restores `time_confirm` at the turn boundary whenever
  `assignments` are on file (any pre-booking state), so the classifier's
  time_confirm overrides (TIME_ACCEPTED / counter) own the message.
- `ASSENT_HOUR_RE` (visits/time.ts) reads the «ќе може да 7» frame as a clock,
  so a client moving the route to 19:00 is a COUNTER: the owner is re-asked at
  19:00 with the date, never at the old hour, and the money/room tail veto still
  keeps «може да 5 стана» a stock answer.

Pinned in `tests/capture-1423-1545.test.ts`.

## 4i. THE SERVICE QUESTION PRESUMES NO PROPERTY TYPE (the [21:20] capture)

«ZDRAVO , STO IMATE INTERESNO OKOLU KAPITOL MOL ?» was answered «Дали барате
СТАН за купување или за изнајмување?» — the client named a PLACE, never a flat.
The bank copy was already clean ("…купување или изнајмување на недвижност?");
the leak is the GENERATED path (badge `dynamic`), where an LLM writes the
sentence. **Prompt wording is not a guard** — this is why the same class keeps
returning: every brain that improvises re-opens it.

- **A POST-CONDITION, not a prompt sentence.** `validateDynamicAnswer` now
  takes `{ typeKnown }` and REJECTS any candidate that asks the service
  question (купување/изнајмување, either order, both scripts) while naming a
  property type — the turn degrades to the clean deterministic line. The same
  check runs on RECALL (`recallDynamic`, the exact-recall lane in `inbound.ts`),
  so rows stored before the rule existed can never serve.
- **THE CLIENT OWNS THE TYPE.** `typeEstablished(slots, userMsg)` is true only
  when `applySlots` set one (`flat/house/business/plac/garsonjera/yard`) or the
  client's own message names it — then «станот» is legitimate and the answer
  passes untouched.
- **WHOLE WORDS.** `PROPERTY_TYPE_NOUN_RE` is boundary-guarded both ways: a
  place word is not a type, and «стандард», «станбена површина», «станар» are
  not types. Latin forms (`stan/stanot/stance/kukj/lokal/plac`) count — the
  field typing is Latin (`MI TREBA STANCE KAJ KAPITOL MOL`).
- **THE CATEGORY QUESTION IS NOT THIS.** «барате стан, куќа, деловен простор
  или плац?» enumerates every type and is sanctioned (§4); only a SERVICE ask
  that singles out one type is the defect. The service is asked first, the
  category after it.
- **AND NO OTHER INVENTED FACT.** The same post-condition refuses the rest of
  the property data: rooms (`двособен`, «со две спални»), area (квадрати),
  year of build and the floor — row facts exactly like the price. The honest
  miss («немам податок … ќе го прашам сопственикот») is the only shape a
  generated answer may use for a datum it does not own.
- **SWEEPING STORED ROWS.** `dynamicRowViolations(row)` is the single predicate
  over a stored `bank_dynamic` row (its `msg` is the client turn, so a type
  presumption is judged against the question that produced it). Recall refuses
  bad rows anyway, but the nightly digest would fold them into `bank_variants`
  first — so `npm run bank:audit-dynamic` reports them and
  `npm run bank:audit-dynamic -- --apply` deletes them.
  Pins: `tests/dynamic-fallback.test.ts` ([21:20]).

## 4g. ONE FLAT IS A RATE, NOT A MARKET BAND (the EB reader)

The [20:11] capture: «KOLKU DOAGJA CENA PO KVADRAT ZA 53?» asked EB 53's own
rate and was answered with Аеродром's €/m² band. The band lane already carried
the right guard — «a named property owns its lane» — but the reader behind it
(`inferPropertyId`) vetoed the WHOLE MESSAGE as soon as a unit word appeared:
`…|м2|м²|kvadrat|евра|спални|(?:до|околу|под)\s*\d{2,3}\b…`. The very word
«kvadrat» that ASKS for the rate destroyed the number that names the flat.

- **`src/llm/ebNumber.ts` is the ONE reader** (`ebNumbersInText` /
  `firstEbNumber`): a number with a UNIT after it, behind a CAP/comparison word,
  or inside a thousands figure is a criterion; a free number is a listing. The
  judgement is LOCAL to the number, so «STAN 53, 50 M2, DO 90000 EVRA» names 53.
  `inferPropertyId`, `collectMentionedEbs` and the market-band veto all consult
  it — a second copy of this grammar is what produced the bug.
- **THE FOLD IS MANDATORY HERE, not a second chance.** This reader answers with
  a NUMBER, so «raw first, fold else» keeps the raw form's false positive:
  «12 SPALNI» read as EB 12 because the Latin unit word missed the
  Cyrillic-canonical unit list. Normalize once; the digits pass through.
- **A NAMED FLAT IS NEVER A MARKET LEVEL.** `detectMarketPriceAsk` returns false
  when the message names a flat, so the mirror (router) and the executor agree —
  the band lane owns the CATEGORY («ceni po kvadrat za stanovi», «kako se
  dvizat cenite vo Аеродром»), the info lane owns one flat's price ÷ м².
  Pins: `tests/eb-number.test.ts`, `tests/market-price.test.ts` ([20:11] e2e).
- **SWEEP THE GUARD FAMILY, NOT THE SENTENCE.** Any lane that guards on
  «a named property» (`inferPropertyId(...) === undefined`) inherits this reader;
  when it changes, rerun the classify/route-corpus suites, not just the lane.

## 4e. A CLOCK IS NEVER A PLACE (the visit ping-pong)

The [00:59] capture: the owner countered «Петок 18:00», the client answered
«DALI KE MOZE PORANO MALCE . NAKAJ 5 ?» (an hour earlier — around 5), and Lina
served the property's landmark + a maps pin. Two rules keep that from returning:

- **«накај/nakaj N» IS A CLOCK on BOTH sides.** The owner parser has read
  «NAKAJ 4» since [17:45]; the client detector did not, so the turn carried no
  time, the slot stayed empty and the owner was never asked. The prefix lives in
  `visits/time.CLOCK_RE`, `hasClockHint` and `detectVisitTime`'s `VISIT_TIME_RE`
  — one family, three readers, never re-declared. A digit after «накај» is never
  a place: `detectSurroundingsAsk` stands down on it (and on any earlier/later
  word carrying an hour), because «накај» is also a SIDE trigger.
- **The client's counter keeps the OWNER'S DAY.** `counterMergedTerm` in
  `llm/classify.ts` is the ONE merge for `time_confirm` and both
  `owner_checking` legs: a bare clock (or an hour adjustment) takes the day from
  `slots.ownerTime` first, then from a day-only stored slot — a stored CLOCK
  never resurrects. The owner is re-asked with the client's hour, and the
  follow-up names his refused term (that is why 18:00 must appear in the ask).

## 4e-bis. THE VISIT'S SUBJECT AND ITS TERM SURVIVE EVERY LANE (the [09:51] capture)

The comparison closed on «…да Ви го закажам разгледувањето за него»; the client
answered «ЗАКАЖИ ЗА НЕГО И ЗА 91», then «ЗА СРЕДА ВО 6», then «ЗА 66 И ЗА 91 ТИ
РЕКОВ». The reply named EB 91 alone, the term died, the pair got a details
card, and only EB 66's owner was ever asked. Four rules, all pinned in
`tests/capture-0952-visit-pair-and-term.test.ts`:

- **«НЕГО» IS THE FLAT THE OFFER NAMED, NOT THE SLOT THAT WAS LIVE.** A table
  comparison marks its best rate; `bestRateEb` is that one arithmetic, and the
  TABLE_COMPARE lane writes it to `propertyId` so the deictic reader resolves
  it. The booking verbs (`закажи/zakazi/организира/резервира`) are in
  `DEICTIC_FLAT_VERB_RE` — «закажи за него и за 91» names two flats exactly as
  «посети го и 91» does.
- **A RESTATED VISIT SET IS A DECISION, NEVER A DETAILS CARD.**
  `visitSetRestated` is the one predicate (live `visitWanted`, >= 2 remembered
  flats, every number he names belongs to that set) and stands down BOTH
  identity gates (executor + router probe) and the pair frame. The money or the
  contact gate owns the turn; `repairPairReply` must never append «немам
  податок» lines to a booking.
- **A TERM GIVEN WHILE ANOTHER LANE ANSWERS IS STILL THE VISIT'S TERM.**
  `rememberVisitTerm` runs AFTER `applySlots` (never before: a pre-empted write
  makes the classifier's event look like an echo and a mid-route change falls
  to a patience line) and stores `detectVisitTime` whenever the visit is live —
  fee on the table, contact collection, any scheduling state. A PARTIAL term
  never replaces a complete one on file (the classifier already merged «OD 5»
  into the stored day and «ISTO VREME» into the stored clock).
- **THE TERM ON FILE IS CONFIRMED AFTER THE CONTACT, NOT RE-ASKED.** In a
  plural visit `visitTermAsk` reads `termOnFileAsk` BEFORE the day-shape
  question: a day he already named is the route's day, and his yes starts it.
  `startChainIfNeeded` then asks ONE owner at a time, and every verdict releases
  the next stop (EB 91 must be asked after EB 66).

## 4f. ROOMS ARE NOT BEDROOMS, AND A RECALL IS NOT A SEARCH

The [09:07–09:11] capture ran three defects in a row, each one a WRONG SUBJECT:

- **THE FEED'S ROOM COUNT IS NOT A BEDROOM COUNT.** `tip_na_sobi` carries ROOMS
  (еднособен / двособен / трисобен = дневна + спални) — the same convention
  `slots.bedrooms` uses («две спални» → 3). Copy that quotes it as bedrooms is
  off by one: EB 66, a трисобен with две спални, answered «Има 3 спални соби.»
  (`infoAnswer.bedroomPhrase` now speaks `rooms − 1`, and a гарсоњера / еднособен
  is named as having no separate bedroom). Every site that speaks the count does
  this — the inventory labels did it right all along, which is how the info lane
  stood out.
- **A SIZE-ONLY RECALL IS A DESCRIPTION, NOT A NEW SEARCH.** «IMAVTE EDEN STAN
  KAJ СЈО SO DVE SPALNI?» names a LANDMARK + size and no price. The seen-listing
  lane demanded a remembered price, so the shape fell to the locate funnel —
  which, with his SEARCH budget (120.000) below the flat he meant (145.000), had
  nothing to serve and answered an owner-consult line plus a criteria ask. The
  lane now owns `landmark + size` as well as `area/landmark + remembered price`:
  rows with THAT room count at THAT place, nearest first WITHIN the size tier
  (`roomTier`), the session's own service instead of re-asking buy-or-rent, and
  `buildAboveBudgetNote` when the rows cost more than the search cap — hidden
  behind the budget it claims the flat does not exist, silently served it
  claims it fits. A self-describing recall also owns the turn when cards are
  already on the table: he is naming a DIFFERENT listing.
  THE SIZE LEG REQUIRES THE LANDMARK, NOT JUST A NEIGHBOURHOOD: «со две
  спални во Маџар маало, за купување» with no money is a SEARCH awaiting its
  price — the [madjari] money-anchor gate asks for it and serves nothing
  (`tests/locate-money-anchor.test.ts`). Кај/до/близу + a map row is one-place
  reading; a bare area keeps the funnel.
- **THE FLAT UNDER DISCUSSION OWNS ITS OWN NUMBERS.** «66 DALI E DOSTAPEN USTE?»
  pins 66; the next turn's distance question named no EB, so the DISTANCE_BATCH
  arm answered with the two cards of the OLD batch and stamped the nearest of
  THEM onto the slots — the client had to say «TE PRASAV ZA 66» twice. The batch
  is the subject only while nothing else is: no flat under discussion, or the
  discussed one IS in the batch (the two-card comparison the arm exists for).
  A single-flat distance that has more than one card behind it NAMES the flat
  («…со Евидентен број 66»); one card needs no number.

## 4i. A PLACE'S CLASS IS NOT ITS NAME — but the row must carry it (the [01:05] KAPITOL MOL batch)

«ZDRAVO. MI TREBA STANCE KAJ KAPITOL MOL» produced «На кој дел од градот …?» —
about a mall the map holds THREE times («ТЦ Капитол», «Трговски центар
Капитол», «Shopping Center Capitol Mall»). `data/place-misses-2026-11-03.jsonl`
records the exact death: `{"text":"капитол мол","refused":"Kupi Moment
Capitol Mall"}`. Three layers, all fixed in `src/handlers/inbound.ts`:

- **THE CLASS TAIL** (`PLACE_CLASS_FAMILIES` + `placeClassFamily`): the noun a
  client TACKS ONTO a name (мол/mall, маркет, хотел, болница, училиште, црква,
  парк, кафе, аптека, банка, станица) is a class word, and the map rarely
  stores it («ТЦ» / «трговски центар» / «Mall» are one class, three spellings).
  It may be dropped from the CLIENT'S run ONLY when the map row DECLARES the
  same class — one of its own words is in the family, OR the row's OSM `type`
  is (a mall filed as «Олимпико» with no class word in its name still declares
  `mall`). That is what keeps the old refusals: «ВОЕНА БОЛНИЦА» still never
  reaches «Воена академија …» (no hospital word, a `School` type) and «ВЕРО
  ЦЕНТАР» never reaches the shop «Веро 9» (a `Supermarket` declares the market
  family, not the mall). A blanket drop of institution nouns is how that
  refusal was born in the first place — do not reintroduce it.
  THE TYPE IS WIRED END TO END: `OfflineMapStore.findPoiByName` /
  `findPoisByName` / `findPoiByNameLoose` return the row's `type`,
  `LandmarkService.findPlace` / `findPlaceLoose` pass it through, and
  `poiNameCoversClientWords(client, name, type)` reads it. Do not drop the
  column again on the way out — a name-only guard silently loses the class for
  every brand-only row.
- **THE LEADING CLASS RUN** (`leadingVenueRun`): the head test already skips
  the map's leading venue words (the identity of «Shopping Center Bunjakovec»
  is «Bunjakovec»), but the contiguity walk allowed only ONE skipped map word,
  so any client word sitting further in was unreachable — even bare «капитол»
  never bound «Трговски центар Капитол». Slice the leading run, BUT only as far
  as the client did not say those words, or a row stops binding its own name
  («Трговски центар Капитол», «Центар за ментално здравје» — the 27/5992
  self-bind regressions the map-wide sweep catches immediately).
- **THE LOOKUP MUST BE ASKED WITHOUT IT**: `resolvePlace` appends every try with
  its class tail removed, because `findPoisByName` needs the row to CONTAIN the
  whole phrase and no row contains «капитол мол». The coverage guard still
  signs off on whatever comes back, so the trim can never bind a different
  place.

Pinned in `tests/place-class-tail.test.ts` (guard units + the e2e capture);
the map-wide sweeps in `tests/place-bind-sweep.test.ts` and
`tests/place-coverage-sweep.test.ts` are the regression fence for any future
tweak of this guard.

THE SWEEP IS A COMMAND, NOT AN INVESTIGATION: `npm run place:misses -- --sweep`
replays every captured class-tail miss through the shipped handler and prints
the place each one binds (or the honest unbound list). Run it after touching
the guard or the class vocabulary. Current state (2026-11-03): kapitol mol →
ТЦ Капитол, бисер и капитол мол → ТЦ Бисер, дајмонд мол → Diamond Mall, чаим
беут ѓамија → Чазим Беут Ѓамија, zeleznicka/зелезницка stanica → the station,
komercjalna banka → Комерцијална Банка; the centar family binds the AREA and
must never bind a mall. Still unbound and NOT closable: «ок хоттел» (the map
holds no ОК Хотел row) and «вардрска 1 - кон центар» (a street, not a place).

TWO GUARD RULES FOUND BY THAT SWEEP — do not lose them:
- THE SLIP BUDGET OPENS AT FOUR LETTERS (`oneSlip`): «чаим» IS «Чазим» (the
  mosque's own name). The old five-letter floor required a real row to be
  refused because 4 of its 5 letters were right. First letter must still
  agree, and three-letter names (KAM/KAN) stay exact.
- THE SOUND KEY MAY NOT CARRY A SHORT WORD ALONE: `canonicalWordKey` folds
  vowels and k/c, so «чаим» and «KAM» are both «km» — the extractor's second
  candidate bound a SUPERMARKET for a mosque. A key-only match now needs a
  word of five letters or more, or a run whose other words carry the context;
  a lone short word must be the word itself.

### 4e. The place survives WHOEVER answers the turn

The funnel's slot binding (`applySlots`) runs on the CLASSIFIER path. Every lane
that answers EARLIER returns before it — the learned/dynamic serve at the top of
`processMessage` (`tryLearnedServe`) is the big one — so a place the client named
in THAT message used to vanish together with the answer.

The [22:58] capture: «STO IMTE INTERESNO KAJ KAPITOL MOL ?» → a learned
`[dynamic]` intro (correct prose, the operator kept it) → «ZA KUPUVANJE SUM» →
«Кажете ми во која населба или дел од градот…». The client was asked for the area
he had just named. THIS is why the same landmark bug kept returning after each
fix: every earlier repair landed in `applySlots` / the discovery intake, which
that lane never reaches.

Rules:

- `tryLearnedServe` binds the named place before it returns: `poiAnchor`, the
  area (via `areaAtPlace`) when the location is void or the anchor CHANGED (a new
  place is a new geography), and `inventoryPending` for a stock-at-a-place ask —
  the same two effects the discovery intake applies. An echo of the same place
  costs nothing; a new one clears the pair queues carved for the old one.
- When adding any lane that sends a reply BEFORE `applySlots`, ask what slot the
  turn would have written and write it there too. The place is the one that is
  silently lost (nothing throws; the next turn just asks again).
- The have-ask family reads **«кај»** as well as «во/на» (`INV_ASK_KAJ_RE` +
  `INV_PLACE_KAJ_RE`) and tolerates the dropped-vowel verb («IMTE»): «што имате
  кај X» is the most natural stock-at-a-place phrasing in Macedonian, and it was
  not an inventory ask at all. A pronoun tail («кај вас/нас») is not a place.

### 4f. A learned place answer is stored TWICE — prose and a `{place}` template

A generated answer that names a place is true only for that place: «Во близина
на Капитол Мол имаме одлични понуди…» is right for Капитол and a fabricated
location for Ѓорче. `bank_dynamic` therefore keeps, beside the verbatim
`answer`:

- `tmpl` — the same sentence with its place span replaced by `{place}`
  (`PLACE_SLOT` in `src/llm/placeTemplate.ts`),
- `place` — the anchor it was written for,
- `hits` — CLEAN serves: the promotion counter.

Rules:

- `placeTemplateFrom` refuses a DISTRICT-BOUND sentence: an answer naming a
  FEED AREA (`KNOWN_NEIGHBORHOODS`, shared with `detectInventoryAsk` — one list,
  no second copy) is never templated, or one district's stock claim would be
  handed to a place in another one. Such a row keeps verbatim-only recall,
  exactly as before the template layer existed.
- `tryPlaceInventoryServe` renders the template with the map's name for the
  place the CURRENT client named and passes the SAME `validateDynamicAnswer`
  gate a fresh generation does. It runs before the learned lane, and it writes
  the anchor + `inventoryPending` FIRST — so the follow-up asks the TYPE, never
  the neighbourhood.
- B — after `PLACE_PROMOTE_AFTER` (3) clean serves the template joins the copy
  layer under `PLACE_TEMPLATE_KEY` (`discovery.place.inventory`), so it survives
  the dynamic store's FIFO purge and serves places that never had a row.
- A CORRECTION INVALIDATES THE TEMPLATE: `updateDynamicAnswer` / `rewriteDynamic`
  clear `tmpl`/`place` and reset `hits`. The operator said the prose was wrong,
  so its templated copy is wrong too.
- Never template a sentence whose FACTS ride the place (availability, price,
  stock counts): that is the data-driven class, and `FORBIDDEN_FACTS` already
  refuses such prose at generation.
- NO STOCK CLAIM IN THE PLACE PROSE (the [20:38] owner rule): «Имаме одлични
  опции во регионот околу Беверли Хилс» was the FIRST sentence a client heard
  and it asserts inventory nobody has looked at — it reads as «we have something
  special everywhere». `assertsStockAtPlace` refuses such a template at serve
  time AND at backfill time, and `place.stock.ask` carries the owner's plain
  shape only: the place acknowledged neutrally, the market question
  («дали Ве интересира купување на недвижност или претпочитате
  изнајмување?») — no hype, no claim. A test pins every seed variant.

Tests: `tests/place-template-serve.test.ts` (the slot + district guard, the
reworded serve, the 3-serve promotion at a new place, the correction reset) and
`tests/dynamic-fallback.test.ts` (the generate seam stores the template).

### 4g. The order is the owner's: define the ask, THEN serve the pair

Every landmark, every opening (the [17:43] rule, restated at [20:39]): market →
TYPE → the category's own criteria → the pair. A pair on the table before the
criteria are named is the defect, twice captured:

- the category-ask lane gated on an ARMED SLOT, so «STANCE SAKAM DA ZEMAM» — the
  plural the field writes, which `detectPropertyTypeWord` knew and `detectFlat`
  did not — armed nothing, fell through to the serve lane, and got the cards
  with «колку спални / која цена» AFTER them. The lane now keys off the WORD (the
  same predicate the serve lane trusts) and writes the slot itself, so the two
  lanes can never disagree about whether the client named a category.
- a stock ask whose CATEGORY is already on file and whose criteria are missing
  (`stockAskWithType`) is answered with `buildDiscoveryAsk` — never a pair.
- the same applies to the PLURAL of a category noun: «stance», «stancevi»,
  «станови» are the field's spellings of «стан», and a detector that knows the
  category word but not its plural arms nothing (`detectFlat` now carries them).

Tests: `tests/inventory-type-ask.test.ts` (the [20:39] chain end to end, the
plural detector, no card before the criteria).

### 4h. The landmark lookup is paid ONCE, and the suite budget depends on it

The geo layer is a hot path, and it used to be quadratic in the wrong places:
«STO IMATE KAJ KAPITOL MOL» cost **18.5 s per turn, every turn** (measured), and
the test suite inherited it (files with place traffic took minutes each). Two
causes, both now contracts:

- **PER-ROW FACTS ARE DERIVED ONCE PER STORE** (`poiRows()` + the lazy accessors
  in `src/geo/offlineMap.ts`: `catOf`, `isShop`, `isTransit`, `isResidential`,
  `tokensOf`, `phoneOf`, `canonSetOf`, `typoWords*`). Healed name, folded and
  transliterated forms, category, tenant/transit/residential flags, token /
  phonetic / canonical / typo keys are properties of the ROW, never of the
  needle. A name pass must not run its own `SELECT … FROM pois` and must not
  re-derive a row it can ask for.
- **RANKS ARE ROW-WIDE, NOT PAIRWISE.** `matchRank` / `partOfVenue` scored
  inside the sort comparator re-tokenize every candidate O(n log n) times; they
  are computed once per candidate (the `scored` array).
- `findPoiByName` is MEMOIZED, misses included (a place the map does not hold
  stays a miss), and hands out copies so no caller mutates the cache.
- `pruneOutsideBbox()` must invalidate the index — any future writer of `pois`
  calls `invalidatePoiIndex()`.
- The `/tmp/landmark-debug.log` trail is opt-in (`LINA_LANDMARK_DEBUG`); it used
  to be an unconditional `appendFileSync` on every match (28 MB of runtime
  side effect on this box).
- `toLatin`/`toCyrillic`/`translitToLatin` use module-level lookup tables (they
  built/linear-scanned per call, and `soundKey` runs them over every map word).

Bound, stated plainly: the first DEEP lookup in a process (one the cheap
substring pass cannot answer — «KAPITOL MOL» is one, its spelling only meets
the map in the canonical pass) pays ~1.4 s to derive the key families for all
5.992 rows; after that a lookup is ~1 ms and a whole turn ~190 ms. That one-time
cost is per process, which is invisible in the running appliance but is paid
once per test bundle. Persisting the derived keys in the DB is the next step if
that bound ever matters (it would need a staleness check against `pois`).

Tests: `tests/place-lookup-cache.test.ts` (one row-set read, the index built in
one place, 20 cached lookups under the ceiling, copies, a remembered miss, the
answers unchanged).

### 4j. NEAR IS ONE KILOMETRE — and the ring ASKS, it never decides

The owner's number, for every type and both markets: a property may be called
«близу до X» only within **1 km** of X; 1,5 km is not near. `LANDMARK_NEAR_M`
(now 1000) is the ONE radius — the anchored serve, the cross-place queue and
the locate ring all read it.

- **NOTHING IN THE RING → ONE QUESTION, NO CARDS.** The turn names the place,
  states the MEASURED distance to the nearest option and asks exactly one
  binary question: «подалеку во истата населба, или во друга населба?»
  (`slots.poiTooFarAsk` / `poiTooFarAnchor`, `detectSameAreaWiden` vs
  `detectExplicitWiden`). The pick releases the ring (`slots.poiWidenScope` =
  `'area'` / `'city'`), the next batch is drawn from that side, and the opener
  SAYS which widen it was — a far card never wears the plain «до X». A NEW place
  clears the pick: a widen released for one place says nothing about another.
- **THE RING IS PER CARD.** A pair at 250 m + 1,8 km is not a near pair; the
  far row waits for the widen like the client asked.
- **THE CLIENT'S FARTHER ASK RELEASES THE RING — EVEN WITH NO ASK OPEN.**
  «DAJ MI STO IMAS PODALEKU» after a near pair (`detectSameAreaWiden` with an
  anchor, no new area in the message) IS the same-naselba widen: the pool is
  re-drawn from the anchor's own naselba with the 1 km bound lifted, and the
  batch says «Тоа е сè што имав двособни до 120.000 евра … понатаму ги
  покажувам трoсобни» before it serves the 1,4 km card. Two traps this rule
  closes: the criteria-done lane claims the more-verb («STO IMAS») and answers
  «Ги исцрпивме …» while the card exists, and `nearRing` measures the WHOLE
  pool — one near row that can never serve (over its category's cap) kept the
  ring armed and cut the far stock, so the widen branch is checked BEFORE the
  nearRing arm in `loadProps`.
- **A CROSS-PLACE SEARCH IS NOT ONE RING.** «воена болница ИЛИ City Mall»,
  «Универзална, Буњаковец, Католичка, Собрание»: each named place is measured
  separately (`placePairQueue`) and the pool is measured against the NEAREST
  named place, never against the first — otherwise the second place's stock is
  cut out of the pool and the rotation reports it empty.
- **EVERY PLACE THE MESSAGE NAMES IS KEPT AT INTAKE** (the 2026-12-07 [15:08]
  capture): «ТРОСОБЕН МИ ТРЕБА КАЈ КАПИТОЛ ИЛИ КАЈ ЛИСКА» still owed the
  service, so the discovery block that writes `poiPlaces` never ran and
  `applySlots` stored the event's ONE anchor — the pair served two cards
  around Капитол and never measured Лиска. The slot applier now reads the
  message's own list (`placesWish`, ≥2) and keeps it; a single place retires
  an old pair. The pair then answers one card per place, and a place with no
  matching card is SAID (`pairEmpty` — the near-miss/absent line), never
  skipped.
- **AN ADDRESS THAT NAMES THE PLACE *IS* THE PLACE.** A flat on «Ул. Буњаковец
  8» measured 1,4 km from the map's Буњаковец pin (a long street has ONE point)
  and under this ring became «nothing near Буњаковец». Address identity beats
  point geometry.
- **A BARE CLASS NOUN IS NEVER A PLACE** (`refusesGenericNeedle`): «болница»,
  «мол», «црква», «училиште», «амбасада», «аптека»… name a KIND — the map
  refuses them instead of guessing the shortest row of that kind, and
  `NOT_A_PLACE_ALONE` refuses the closed-class words («други», «секој», «прв»)
  the same way. Two words, or one word that IS the institution's name
  («Собрание», the Assembly — one building), still resolve. «воена болница» is
  the HOSPITAL row (ГОБ 8-ми Септември), never the bus stop of that name.

Tests: `tests/place-ring-widen.test.ts` (the ask, the two picks, the
once-spent ask, «DRUGI» while it is open), `tests/capture-0342-tier-serve.test.ts`
(the farther ask with no ask open — the same-naselba serve and the drain
wording), `tests/place-class-noun-veto.test.ts`,
`tests/place-pairs.test.ts` (the per-place rotation), `tests/place-no-stock.test.ts`,
`tests/landmark-intake-discovery.test.ts` (the address identity and the echo
that walks on after the pick).

## 4k. THE TERM IS RENDERED, NEVER ECHOED (the [18:49]/[18:52] batch)

The visit ping-pong produced two defects in one exchange:

- **«PA NEKA BIDE 5» IS A CLOCK.** The client answered the exact-hour ask
  («Во колку часот планирате да дојдете?») with a consent frame and a naked
  digit. `CLOCK_RE` wants a preposition and `HOUR_WORD_RE` wants the hour noun,
  so the whole term question came back. The family lives in
  `visits/time.ASSENT_HOUR_RE` and is read by the detector, `hasClockHint`
  (the merge gate) and `parseVisitDateTime` — one pattern, three readers. The
  visit window decides AM/PM (5 → 17:00), and a money/room tail («neka bide 5
  iljadi», «neka bide 5 spalni») is vetoed inside the regex.
- **A STORED TERM IS SHOWN IN CANONICAL FORM.** The owner panel read
  «Клиентот не е во можност за посета во Среда во 6» — the raw counter with a
  naked hour, because the refused half used `mkTimePhrase` while the new half
  used `normalizeOwnerTime`. `prompts.renderVisitTerm` is now the ONE renderer
  for every term shown to a person (owner panel AND client panel): translit,
  then the day+clock resolution; a day-less phrase keeps its own form (the
  [10:24] rule). A relay never composes a term from a raw slot.
  Pins: `tests/visit-assent-hour.test.ts`, `tests/visit-term-rendered.test.ts`.

## 4l. THE CATEGORY IS NEVER THE DEFAULT (the [19:06]/[19:07] capture)

«MI TREBA NESTO INTERESNO KAJ CITY MOL» → «PA DA KUPAM BI SAKAL» was answered
with «Колку спални соби би Ви одговарале во станот?» — a flat nobody named —
and the correction «SAKAM DUKJAN DA ZEMAM , NE STAN» was answered with the SAME
bedroom question, because «NE STAN» armed the flat flag and vetoed
`detectBusiness`.

- **THE TYPE IS ASKED WHEREVER THE FUNNEL STANDS.** `typeHeld = !typeKnown` in
  `buildDiscoveryAsk` (it used to be scoped to `slots.inventoryPending`).
  Bedrooms, м² and the price wording are category-specific, so none of them may
  be asked before the category is on file. The AREA question is type-NEUTRAL and
  keeps firing — only its category-worded form is held back. The [13:44] loop is
  still safe: a bare «EDNA» supplies `flatEvidence`, so `typeKnown` is true and
  the type question can never follow it.
- **A NEGATED CATEGORY IS NOT THE CATEGORY.**
  `deterministic.stripNegatedCategoryWords` removes a category word behind a
  correction negation («ne/не/namesto/наместо/без» + optional want-verb/clitic)
  and every category reader (`detectFlat`, `detectBusiness`, `detectHouse`,
  `detectPlac`) must read the stripped text. Symmetric on purpose: «NE SAKAM
  DUKJAN, BARAM STAN» releases the business category the same way.
  Pins: `tests/type-unknown-ask-and-correction.test.ts`.
- **A RESIDENTIAL UNION IS A FAMILY, NOT A ROOM COUNT.** «dvosoben ili kukja»
  (`slots.residential`) asks for a flat OR a house: `poolHouse()` returns
  `'both'`, the criteria-type guard keeps the house, and the stored-room lock
  must keep both the house and the flat with NO room tag (the wildcard
  `candidates()` already admits). A STUDIO is still a known one-room home and
  still fails a 2-room ask; a plain room search keeps the strict reading. The
  V16K11 capture lost the flat at the room lock after the type guard had kept
  it — pinned by `tests/stock-absence-ask.test.ts`.

## 4m. A NAMED ЕВИДЕНТЕН БРОЈ IS NOT AN AMOUNT (the [19:12] capture)

«ZNACI KOLKU PARI TREBA DA IMAM SO MENE ZA DA GO IZNAJMAM 57 ?» was answered
with a visit-fee pitch. Three causes, all in the money lane:

- `detectTotalCostAsk` bailed on ANY digit, so the Евидентен број in the same
  sentence discarded the question. It now strips EB references with the shared
  `EB_NUMBER_SOURCE` reader first — an EB is a LISTING, not a price.
- The «колку пари треба да ИМАМ со мене» shape (the have-family) was missing
  from the grammar; it is anchored on the bring-with phrase, so a count
  question («колку спални треба да има станот») can never read as money.
- The lane's anchor came from session subjects only. `firstEbNumber(text)` is
  now read FIRST (still verified against the feed: rent + a real price), so the
  flat the client names in the question is the subject of the arithmetic.
  Pins: `tests/rent-cash-math-named-eb.test.ts`.

## 4n. A RECALL CAN NAME TWO LISTINGS, AND A PRICE IS NEVER AN ЕВИДЕНТЕН БРОЈ (the [22:26] capture)

One chat, six turns, one root cause per turn:

- «IMAVTE EDNA GARSONJERA … OKOLU 200E ILI KUKJA … ZA 250» names TWO
  descriptions. `extractSlots` merges them (one set of flags, the LAST price),
  so the serve answered with the куќа alone. `splitRecallCategories` splits on
  the client's own «или/ili», keeps each half's category AND price, and the
  recall lane serves one locked row per half — each half's category is a LOCK
  (a гарсоњера half never comes back as a three-room flat that costs the same).
  A half we do not hold is NAMED as missing.
- A GLUED CURRENCY IS A PRICE: «200E» in `ebNumber.ts` (`GLUED_UNIT_TAIL`, no
  «\s*» prefix) — «200E DALI E DOSTAPNA» was read as Евидентен број 200 and
  answered «200 не се наоѓа во моменталната понуда». The SPACED «63 E TAA»
  copula keeps its number.
- An availability ask about a flat ON THE TABLE (`AVAILABILITY_TABLE`) is the
  ack + the owner question for THAT flat, never a fresh criteria grill. It
  stands down on an EB, a room count, a plural type noun or an inventory ask —
  those are searches with their own lanes.
- TWO FLATS ON THE TABLE → the availability ack NAMES its Евидентен број
  (`availabilityReply`); a bare «сè уште е достапна» belongs to no flat, and the
  client then has to ask «KOJ BROJ E?».
- «KOJ BROJ E?» is the which-property family (`detectWhichPropertyAsk`), and
  the info ask BY PRONOUN («KAZI MI INFORMACII ZA NEJZE») is the describe lane:
  the card plus the confirm question «Дали ова е недвижноста што ја баравте?».
  The pronoun's GENDER picks the row (`pickByReferentGender`).
- «KAKO KE GO KONTAKTIRAS AKO NE ZNAES KOJ BROJ E ?» is a CHALLENGE, not a
  deferral: `detectDefer` refuses any second-person contact verb (its subject
  is HER), and `detectContactMechanicsChallenge` answers with the number she
  holds + the mechanism.
- HER ORIGIN IS A BOUNDARY (`personal.ts` kind `origin`): «OD KOE SELO SI?» gets
  the owner's one wording — «Од каде сум и што сум не би требало да Ве
  интересира … Тука сум за да Ви помогнам во изборот на недвижност. Повелете.»
- The sexual-demand family («da mi popusis…») is a severity-3 row; the bare
  verb is never listed (попуст/пуши are ordinary words), and smoking contexts
  are excluded.
  Pins: `tests/capture-2226-bunjakovec.test.ts`.

## 4s. The shared lexicon: one word family, one definition

`src/llm/lexicon/` owns every word family that more than one detector needs:
`property.ts` (the categories), `service.ts` (buy/rent), `memory.ts` (past,
sighting, the ad noun, the ad's own «пишуваше»), `place.ts` (point vs area),
`commitment.ts` (the client CHOSE — see §4s-bis), `text.ts` (the regex
primitives `or`/`stems`/`NB`/`NA`). A detector that answers "which category is
this / which deal / what does «беше» mean / is this a point?" IMPORTS from here.
It does not spell the words out again — the pre-existing copies had already
drifted, and each drift was a lane answering the wrong question for one
spelling:

- `HOUSE_RE` knew «куќ/кука/вила» and NOT latin `kukj*`, while the memory lane
  accepted `kuk*` — «kukja» was a house for one reader and nothing for another;
- three copies of the flat vocabulary: strict (`станче/станцеви`), loose
  (`стан\p{L}*` — also «станбен», «стандарт») and the negated-span stripper
  (no «апартман» at all);
- `BUY_RE` had no word boundary, so «МНОГУ СКУПО» matched the stem «куп» and
  armed `service=buy` on a value complaint;
- the router's plural list and `hasMarketTypePlural` disagreed about
  «плацеви»/«простори».

READINGS — the same table, four named questions. Use the one that matches the
decision, never "whatever regex I had":

- **LOOSE** (`looseTypePattern`) — "is this message about a стан?" (mention,
  prose). Stems + forms, inflected. Matches «станбена површина».
- **FORM** (`typeFormPattern` / `typeFormAlternation`) — "did the client NAME
  the category?". Every category lock, funnel slot and negated-span stripper.
  Enumerated surface forms, whole word, plus the `formStems` that are
  identity-safe (`куќ`, `kukj`, `куч`, `stn` — a doubled-letter typo like «KUKJAA»
  stays a house). «стан» is deliberately NOT a form stem: it builds «станбен».
- **SINGULAR** (`typeSingularAlternation`) — one listing. The unit-less recall
  arms only (`«имавте куќИ»` is a market question, `«една куќа»` is a recall).
- **PLURAL** (`typePluralAlternation`) — the market signal.

A form belongs to EXACTLY ONE of singular/plural, and both are subsets of
`forms`; `tests/lexicon-agreement.test.ts` enforces the partition. Do not DERIVE
one from the other: deriving plural as `forms − singularForms` read the definite
singular «СТАНОВ» as a plural, and an ordinary «STO MOZES DA MI KAZES ZA STANOV?»
was answered with the €/m² market band.

GUARDS THAT LIVE IN THE MODULE (encode them once, never locally):

- `place.ts`: a landmark preposition must be followed by a NON-NUMERIC word
  («до 130.000 евра» is a PRICE) and never by the AGENCY pronoun («кај вас/нас»
  is a memory anchor, not a place on the map).
- `service.ts`: `рент` carries its own lookahead («рентабил» is a yield word)
  and is inflected AFTER it — `рент(?!абил)(?!\p{L})` refused «РЕНТАЊЕ».
- `property.ts`: a `subNouns` entry keeps the copy honest — a message that says
  «локал» is answered with «локал», not «деловен простор».

THE CONTRACT TEST is behavioural, not textual: every vector of every family is
driven through EVERY consumer (`detectHouse`, `detectFlat`, `detectBusiness`,
`detectService`, `detectRecallCategory`, `detectSeenListingRecall`, the place
predicate) and must get the same verdict. Add the new word to the family's list
when a capture introduces it; the sweep then proves every consumer sees it.

## 4s-bis. The [10:0x] batch: the choice, the ad said it, the remembered price

Three field defects that all came from a word class the appliance did not know.
Each fix lives in the LEXICON first, never at the call site.

1. A VISIT TERM IS A DAY **AND** A CLOCK (`isCompleteVisitTerm`,
   `missingTermPiece` in `src/visits/time.ts`). A day-only answer
   («MOZAM VO PONEDELNIK»), a clock-only answer, a busy REASON («CEL DEN SUM NA
   RABOTA») and a pure refusal («NE MOZAM VO VTORNIK») are NOT terms: Lina asks
   the CLIENT for the missing half (`vague.time`) and never hands an undefined
   sentence to the owner. «RABOTA» is edit-distance 1 from «SABOTA» — the
   `DAY_LOOKALIKE_RE` guard keeps a workday reason from reading as a Saturday.
2. A PRICE THE CLIENT REMEMBERS IS A CHARACTERISTIC, NOT A CEILING
   (`withinRememberedPrice` in `src/data/properties.ts`): «MALA BESE, OKOLU
   30.000» recalls a listing NEAR that money (symmetric ±60%) and must never
   serve a 99.000 flat that merely fits a budget. A BUDGET is the other shape —
   a one-sided ceiling (`withinBudgetCeiling`, 1.3×). Both lanes that serve a
   recall (area-anchored and landmark-anchored) filter through them, and the
   description lane stands down for a recall that already carries its figure.
3. THE AD SPOKE (`MEMORY_AD_SAID` in `lexicon/memory.ts`): «PISUVASE VO
   BLIZINA NA CRNOGORSKA AMBASADA» is the client QUOTING the listing, so the
   sentence is a recall even with no category noun and no sighting verb. The
   arm needs the narration verb plus a place or a money figure — «пишува» alone
   is not a recall.

THE CHOICE IS AN EVENT OF ITS OWN (`lexicon/commitment.ts`,
`detectPropertySelection`): «GO IZBRAV STANOT», «SE ODLUCIV ZA STANOT», «TOJ E
MOJOT IZBOR», «KE GO ZEMAM» match NO interest word and NO visit verb, so they
used to fall through the funnel and a client who had just decided was asked how
many bedrooms he wants. The protocol is the owner's, verbatim:

    ВИ ЧЕСТИТАМ НА ИЗБОРОТ  …  па објаснување на надоместот за посета

so a commitment is served `choice.congrats` + `fee.ask.<service>` in ONE turn,
state `closing`, the flat bound as `interestedPropertyId`, `feeDisclosed` set and
`viewingFeeAgreed` CLEARED (the disclosure turn is never consent, §2). It burns
NO rung — only resistance climbs. Guessed forms are part of the family too:
`normalizeMc` folds `c` to «ц», so «odluciv» arrives as «одлуцив» and that
spelling is listed beside «одлучив» (the same rule as «privlachn» beside
«привлачн»). A QUESTION («ДАЛИ ДА ГО ЗЕМАМ?») and a NEGATION («НЕ ИЗБРАВ») are
not commitments — `questionedSelectionPattern` / `negatedSelectionPattern`
carry that, and interest («ми се допаѓа») keeps `property.liked` with the fee
coming later.

## 4s-ter. The [11:47]–[12:00] batch: the answer is already on the table

Six defects, one pattern: the turn had everything it needed and asked again, or
answered from the wrong row. Pinned in `tests/field-1200-market-fee-visit.test.ts`.

1. A BARE WHEN-QUESTION IS THE VISIT PROTOCOL's. `detectVisitTimingQuestion`
   demands a visit reference in the sentence — «КОГА БИ МОЖЕЛО ?» has none
   (the visit IS the subject; a card is on the table), so the line fell to the
   model. The bare arm (`кога` + at most «би/па/тоа/ќе/е» + `може/можело`) is
   part of the family, and the lane answers `visit.confirm.ask` — stored copy,
   no LLM, no money.
2. A VISIT WITH A COUNT IS A VISIT COUNT, NOT BEDROOMS. `feeArithmeticCount`
   reads the count in digits AND words, with the object optional when a visit
   verb carries the figure («АКО ПОСЕТАМ 3», «АКО ПОСЕТАМ ТРИ», «ЗА ТРИ
   ПОСЕТИ»). A figure outside 1–9 is an Евидентен број, and a money word keeps
   the amount lanes. The same message must never reach the bare-bedroom branch
   in `detectBedrooms` — it did, and «АКО ПОСЕТАМ 3 ?» silently moved the
   session's size criterion to 4 rooms while the fee question died. A count
   question after the disclosure is ARITHMETIC: it serves the total
   (`buildFeePerProperty`, 3 × 500 = 1.500), burns no rung, and never asks for
   a name and phone.
3. THE NAG'S OWN WORDS ARE AN ANSWER. The told-you lane apologised, read the
   notebook back and then asked «купи или изнајми?» — the exact question
   «КУПУВАЊЕ ТИ КАЖАВ ПРЕЕСКА» had just answered. A market named inside the
   nag is applied BEFORE the recall (`detectService` → slot, `serviceInferred`
   cleared), so the follow-up ask is the next missing criterion.
4. A PURCHASE-SIZED BUDGET IS A MARKET ANSWER. `serviceCriterionKnown` reads a
   budget at or above `PURCHASE_MIN_PLAUSIBLE_EUR` as «buy» even when the
   market slot came from a served row (`serviceInferred`, the [10:16] pin) — no
   rent is 160.000, so the figure is the client's own evidence and the funnel
   must not ask the market again.
5. A MALL IS THE LANDMARK, NOT THE SHOP NAMED AFTER IT. «Капитол» matched
   «Трговски центар Капитол» (mall) and «Ramstore - Kapitol» (supermarket);
   the shortest-name tie-break answered «Растојанието до Ramstore - Kapitol».
   `findPoiByNameCore` now drops CONTAINS-tier rows when a mall-class row also
   matches (never an exact/prefix hit, and never when the query asks for the
   tenant class with a market/pharmacy word). The acknowledged abbreviation is
   the same place: `marketAbbreviationForms` tries «ТЦ X» ↔ «Трговски центар
   X», so the bus stop filed as «ТЦ Капитол» can no longer answer for the mall.
6. THE 1 KM RING IS A SEARCH OFFER, NOT AN ANSWER. «ДВАТА БИ ГИ ПОСЕТИЛ АКО СЕ
   ДОСТАПНИ НОРМАЛНО ?» and «НА КОЕ РАСТОЈАНИЕ СЕ ОД КАПИТОЛ ?» were both
   answered «немам недвижност во непосредна близина … да Ви покажам подалеку?».
   The ring ask (`poiTooFarAsk`) now stands down for a visit intent/request, a
   distance question and fee traffic — the lane answers an empty SEARCH; the
   question stays armed for the next stock message.

Three consequences the full gate then taught us, all pinned by the suites named
next to them:

- A COUNT IS NOT A FEE QUESTION BY ITSELF. «двата/двете» is also the client's
  word for the pair on the table, so the count lane requires the visit anchor
  the arithmetic family uses (`namesVisitAnchor`, the `FEE_PER_VIEW_ANCHOR_RE`
  family). Without it, «koja e podobra vrednost megu dvete ?» in `closing`
  answered 1.000 денари for two visits instead of ranking the flats
  (`tests/recommend-value.test.ts`).
- «ТРГОВСКИ ЦЕНТАР» IS A BUILDING, NOT THE DISTRICT. «Центар» is a feed area,
  so the mall's own name read as a district claim («borrowed area: Центар»),
  which refused the operator's place prose AND its `{place}` template
  (`feedAreasIn` consumes the shopping-centre phrase before any area may claim
  the word; `tests/place-template-serve.test.ts`). A neighbourhood is never
  «трговски»; venue names that merely CONTAIN an area word stay district-bound
  on purpose — refusing a template is the safe direction.
- A TAUGHT PLACE IS RETRIEVED BY PLACE, NOT BY SPELLING. A row taught while
  the lookup answered the stop carries «ТЦ Капитол», and the resolve now names
  the mall «Трговски центар Капитол»; `placeTemplateAnswer` tries
  `marketAbbreviationForms` too, so the operator's stored prose keeps serving
  across the renaming (`tests/place-template-backfill.test.ts`). New rows store
  the resolved (long) name, so copy, anchor and map agree.

## A NASELBA is an AREA, and the map is its own witness

The offline map files a neighbourhood as an OSM settlement row (`suburb`,
`neighbourhood`, `quarter`, `hamlet`, `village`, `locality`) pinned at its
centroid: «Центар» [suburb], «Скопје Север» [suburb], «Карпош 3» [suburb].
Reading one as a POI produced a tautology the owner caught: «KADE E CENTAR?» →
«Центар се наоѓа во Центар» — `areaAt()` returns the settlement a point sits
in, and a suburb's centroid sits in that suburb.

- `isSettlementPlace(type)` in `src/handlers/inbound.ts` is the ONE class test
  (the same shape as `isCityLevelPlace`); the row TYPE decides, never the name
  (the map also carries «Centar Bar» and a bus station called «Скопје Север»).
- `placeWhereAnswer` answers a settlement row as «<name> е населба во Скопје»
  and keeps «се наоѓа во <quarter>» for a real landmark; the distance line to a
  discussed property is unchanged.
- The FEED is the area vocabulary (`Скопје Север` is one of its 15 locations),
  so `detectLocation` hears it before any landmark binding — a naselba mention
  banks `slots.location`, and no lane logs it as a place miss.
- THE AREA ANSWERS ITS OWN NAME (the [07:16] «KARPOS» capture): a client typing
  the area — «KARPOS», the Serbian/ASCII spelling with s for ш — was answered
  with «Карпош 3» [mall], 1 km away, and every distance in the funnel was then
  measured from a shopping centre. Every row NAMED AFTER the area (the mall, the
  bus stops, «Хотел Карпош») matched the needle as a word PREFIX, and the
  prefix tier hands the winner to `typeRank`, where a mall (8) beats a suburb
  (100). The lookup now orders by TWO keys before significance:
  `wholeNameOf()` — the row's whole name IS the client's words, folded with the
  resolver's own `phoneticWordKeys` (which is what bridges «KARPOS» ↔ «Карпош»)
  — and then the settlement row over a POI of the same name. Neither key widens
  a candidate set: naming the mall («ТЦ КАРПОШ 3») still keeps the mall, and
  «Бисер» still prefers the mall to the travel agency beside it.
- A NUMBER IS A DISCRIMINATOR: `phoneticWordKeys` keeps digit tokens, so
  «KARPOS 3» names the quarter. Dropping «3» answered the bare «Карпош» — the
  wrong quarter of the same municipality.
- «МАЃАР» IS NOT BOUND IN THE MAP LAYER, AND THAT IS THE DECISION (the
  2026-11-16 replay): the letter table reads a keyboard's «dj» as ѓ, so «маѓар»
  is how «Маџар» arrives, and the map files BOTH «Маџари» [suburb, Гази Баба]
  and «Маџир Маало» [suburb, Центар] under џ. Two attempts were tried and BOTH
  re-anchored the [04:14] capture («IMASE EDEN STAN KAJ VAS VO MADJAR MAALO»):
  a ѓ→џ fold in `soundKey`/`phoneticWordKeys` (the bare word then matched both
  rows, the shorter won) and a bounded alias to «Маџари» (the same anchor, one
  layer higher). The client's phrase names the QUARTER the FEED knows, so the
  AREA vocabulary owns it and a POI anchor in Гази Баба is the bug — see
  `tests/naselba-not-a-landmark.test.ts`, which now pins the REFUSAL so the next
  attempt cannot silently re-anchor it. A gap the map must not close is still a
  documentable gap: the digest shows the client's own line (see `PlaceMiss.said`)
  so the operator reads «MADJAR MAALO» and knows it is an area, not a suburb.
- The class lives in the GEO layer (`isSettlementType`/`SETTLEMENT_TYPES` in
  `src/geo/offlineMap.ts`); `isSettlementPlace` in the handler delegates, because
  the ranking needs the same list.
- Pinned in `tests/naselba-not-a-landmark.test.ts` (class, map rows, the
  tautology's e2e, the landmark that keeps its line, "no miss is written", the
  area-name family, and the e2e where «KADE E KARPOS ?» answers the naselba).

## AN OFFER IS A PROMISE: the question LINA asks defines what a bare «да» means

The [05:58] capture: the client asked the subject's rate («KOLKU BI MU DOSLA
CENATA PO KVADRAT?»), she answered with 1.986 €/м² AND offered «Дали сакате да
го споредам со останатите понуди во истата населба?», he said «DA MOZE» — and
the turn asked for his name and phone. The yes had a REFERENT (her own
question) and the drained-pool escape
(`next==='presentation' && props.length===0 && detectAgreement` →
`contact_collection`) read it as visit consent instead.

- `slots.pendingOffer?: { kind: 'compare'; eb: number }` is the promise, and it
  lives EXACTLY ONE REPLY: `processTurn` reads it into `promisedOffer` and clears
  the slot at the turn boundary, so an unrelated turn expires it and the next
  «да» is a fresh yes. Every offer-making lane records its own kind here — a new
  offer without a slot is the same bug with different words.
- The consuming lane (`RATE_COMPARE`, `src/handlers/inbound.ts` ~8621) runs
  BEFORE the fee-agreement arm and before the drained-pool escape, so no state
  can reinterpret an answer that already has a referent. It stands down on
  money traffic, a visit request/interest, a place or exact-address question and
  a cheaper search: those are new decisions, not answers to the offer.
- The COMPARISON is the subject's own market: same service, same category from
  the row's OWN columns (house/office/plot, the `studio` flag or «гарсоњер» in
  the ad, and the room count) and the same area. NOT `isSmallUnit` — a 35 м²
  ДВОСОБЕН is a two-bedroom flat by area, and the size reading emptied the very
  comparison the capture asked for. Copy: `buildRateComparison` (4 cheapest,
  every figure price ÷ м², no invented market), and it ends with a TWO-WAY
  question (a cheaper card, or book the subject) so the next bare «да» again
  has an unambiguous referent.
- `ROUTE_LANES.RATE_COMPARE` + the `ROUTING_ORDER` row mirror the lane from
  slots + text alone (the promise IS the evidence), placed before
  `FEE_AGREED_FIRST` exactly as the executor orders them.
- Pinned in `tests/capture-0558-rate-compare.test.ts`: the offer is recorded,
  «DA MOZE» serves the comparison with no name/phone and no `viewingFeeAgreed`,
  the promise expires on an unrelated turn, and an area with no peers names the
  absence instead of inventing a market.

## 4d. A sound skeleton is not identity; the client's answers are not places

The [22:17] capture: «ГЛЕДАВ ЕДЕН СТАН КАЈ ВАС НА САЈТ КАЈ СЈО ТРОСОБЕН /
НЕМОЖАМ ДА СЕ СЕТАМ НА БРОЈЧЕТО» was answered «…во близина на Бариста Кафе».
Three independent layers had to fail for that to be possible, and all three are
now guarded — pin the family, not the one word:

- THE MAP REFUSES THE CLIENT'S RECALL/ANSWER VOCABULARY (`refusesGenericNeedle`,
  `src/geo/offlineMap.ts`): број/бројче/бројчето, цифра, адреса, влез, кат/
  катче, спрат, ден, сетам/сеќавам/паметам, не можам — plus the ordinal family
  (`ORDINAL_STEM_RE`: петтиот/вториот…). They are words a client APOLOGISES with
  («I can't remember the number»), never venues. Word-exact: «Петар» and
  «Седмица» keep resolving.
- THE COVERAGE GUARD STOPS TRUSTING A SHORT SOUND KEY (`poiNameCoversClientWords`,
  `src/handlers/inbound.ts`): `soundKey('БРОЈЧЕТО') === soundKey('Barista') ===
  'brst'`, and a key match alone signed the café off. A key-only match now needs
  a key of ≥5 letters, a multi-word run, or VOWELS ARE THE ONLY DIFFERENCE
  (`vowelKey`) — «OLYMPICO» ↔ «Олимпико» is one name in two scripts, while
  «БРОЈЧЕТО»/«Barista» agree on the key but not on their consonants.
- THE FLAT THE CLIENT APPENDS IS NOT PART OF THE PLACE: `stripTrailingPropertySpec`
  («СЈО ТРОСОБЕН» → «СЈО») before the lookup, and the guard is handed the
  STRIPPED name (only the client's own place words), never the full phrase.
- A PLACE THE CLIENT NAMED MUST BE USED, NEVER A PLACE HE DID NOT (owner's
  2026-11-24 field rule). Pinned in `tests/recall-word-not-a-place.test.ts`
  (map veto + real names, the guard bridges, the strip, the [22:17] e2e, the
  recall line after a served batch).

## 4e. THE PAIR IS THE SUBJECT (location and availability)

The [22:51]–[22:55] capture, three answers to one pair of flats:

- A PLURAL LOCATION ASK OWES ONE LINE PER FLAT: «НА КОЈА АДРЕСА СЕ СТАНОВИВЕ?»
  («these flats») was answered for ONE of them, and the client had to push. The
  pair comes from `currentBatch`/`presentedIds` (presentation order, never a
  feed slice) via `pairFlats()`; each line is built by `locationLineFor()` from
  that row's OWN nearest landmark + pin, labelled by its Евидентен број. The
  privacy contract is unchanged: turn-1 approximation for every flat, never the
  street.
- «А ДРУГИОТ?» IS THE OTHER CARD, NOT MORE-NEARBY: `detectOtherFlatAsk` (the
  definite forms only — «друго»/«други станови» are search wishes) and the
  target is the pair member the chat is NOT already answering about
  (`propertyId` first, then interest/asked). Before this it matched
  NEARBY_THREAD and rotated the SAME flat's landmarks (EB 66 → «Crescendo
  School»), so the other flat was never described.
- THE PLURAL COPULA IS «СЕ», NOT «Е»: «DOSTAPNI LI SE USTE ?» is availability —
  the adjective list had no plural and every copula slot was built on «е», so
  the question fell to NEARBY_THREAD and got a landmark (Неуромедика). Plural
  adjectives + `COPULA_PL` slots live in `buildAvailabilitySlots()`
  (`src/llm/grammar.ts`), every slot demanding a question marker (Q, TIME or
  LI) so «становите се продадени» stays an assertion. The pair lane then serves
  BOTH rows and the per-property fee, as `AVAILABILITY_PLURAL` always did.
- A PAIR REFERENCE IS A LOCATION TURN ONLY WHEN NOTHING ELSE OWNS IT: a facet
  ask that also names the pair («КОЛКУ М2 ИМААТ ДВАТА ДУЌАНИ?») keeps its facet
  lane — the handler vetoes any info facet, digits, money/area/floor words, and
  positive evaluation.
- Lanes: `EXACT_ADDRESS_PAIR`, `PAIR_LOCATION`, `PAIR_OTHER_LOCATION` /
  `EXACT_ADDRESS_OTHER` (all registered in `ROUTE_LANES`, mirrored by
  `PAIR_LOCATION`/`PAIR_OTHER_LOCATION` in `ROUTING_ORDER`). Pinned in
  `tests/capture-2251-pair-address-and-availability.test.ts`.

## 4d. Owner rounds: the subject is a STOP, the status is a WAIT

- **ONE OWNER AT A TIME** (the owner's 2026-12-07 protocol: «FIRST SHE ASKS THE
  FIRST OWNER AND CHATS WITH HIM … OK HE ASKS THE SECOND ONE»). `advanceChain`
  asks the first stop and `break`s; every verdict re-enters the chain and
  releases the NEXT question, so two owners are never in flight. A test or a
  fixture that expects all asks in one burst is testing the retired protocol:
  drive the round (`answerAll` in `tests/multi-visit-set.test.ts`, and
  `!owner-reply <eb> <verdict>` in the transcript fixtures) — never assert the
  burst. Pins: `tests/field-1713-kapitol-visit.test.ts`,
  `tests/multi-visit-set.test.ts` and the [19:04] multi-flat fixture.
- THE OWNER'S ANSWER BELONGS TO A STOP, NOT TO THE CHAT (`ownerSubjectEb`).
  The [06:34] capture died here: every owner seam resolved its subject from the
  chat's `propertyId`, which points at ONE stop — the first owner who answered.
  Every later owner's verdict was filed on an already-answered stop and
  dropped, so the ping-pong stopped after one reply and the route never reached
  the client. The pending stop (chat + EB) is the authority now: the open-
  question lookup first, the chat's current property only as the last resort.
  `ownerMessage`/`ownerMessageOnce`/`ownerQuestionReply` all take that subject,
  and the TUI's `/owner <eb>` accepts ANY member of `pendingEbs`. Pinned in
  `tests/field-0634-parallel-owner-answers.test.ts` (second answer lands on his
  own stop; the route reaches the client only when the LAST owner answers).
- THE STATUS BUMP IS FOR A REAL WAIT, NEVER FOR THE MILLISECOND BEFORE THE
  ROUTE: `routeStatusLine` speaks once per `plan.roundAt` + 10 min
  (`ROUTE_STATUS_MIN_WAIT_MS`) and not again inside 20 min
  (`ROUTE_STATUS_MIN_GAP_MS`). A round is stamped when its questions go out, so
  a fast round never produces a status followed immediately by its own result
  (that pairing broke `tests/deferred-second-day.test.ts`). The line names the
  flats still out and the day/hour the client gave — never a fabricated hour.
  IT MEASURES FROM THE LAST ROUTE STATEMENT, NOT FROM THE LAST STATUS LINE:
  `routeProgressLine` stamps the same clock (`slots.routeStatusAt`), because
  `advanceChain` calls both on one verdict and two independent clocks sent the
  progress sentence and then «Сè уште ги чекам одговорите од сопствениците на…»
  a millisecond later — the same news twice. The status line is for a round that
  went QUIET (nobody answered, so no progress line exists), and the timer's own
  pass is `routeStatusTick(chatId)` so a check can run it after ageing the round
  instead of sleeping ten minutes. Both cases pinned in
  `tests/capture-2145-visit-route-progress.test.ts`.
- AN «ОК» IS NOT SILENCE (the [21:45] capture, 2026-12-02): «PETOK VO 5» over two
  flats, the owner of the first confirmed 17:00 fifty-seven seconds later, and
  the chat then said NOTHING until the other owner's thirty-minute window
  expired. The operator's report was «AFTER HE SAYS OK SHE FREEZES». While any
  stop is still being checked, `routeProgressLine` names AT ONCE what each owner
  said (confirmed hour, counter, or «not that day») and the flat still out — one
  statement per new state (`plan.progressKey`), never a second question. A test
  helper that drives a route must therefore ignore the progress line (`ќе Ве
  известам веднаш`) and keep answering until the round's own sentence (the offer
  or the miss) arrives. Pinned in `tests/capture-2145-visit-route-progress.test.ts`.
- A CHECK THE PROCESS DOES NOT HOLD IS STILL A CHECK (the operator pane). The
  [21:45] pane printed «нема активна проверка за овој клиент» three times in a
  row while both stops were `asked`: it read `DeferredOwnerAgent.pending`, the
  IN-PROCESS promise map, and a check outlives that map (a restart, or a request
  another process asked) — the `owner_check_requested` row on the events bus is
  the authority. `InboundHandler.pendingOwnerEbs` is therefore memory ∪ bus and
  every owner seam reads it (`/owner <eb>`, `ownerSubjectEb`, the patience copy,
  the pane's plain text). Delivery is `ownerVerdict` (applied | relayed | none;
  `relayed` settles the bus request) and `/owner` shortcuts adopt through
  `ownerAdopt`, so the funnel still relays after a restart instead of refusing.
  WITH SEVERAL OPEN CHECKS THE PANE NEVER ASKS FOR A NUMBER (the [13:53]/[13:58]
  capture: «Отворени проверки: 51, 91 — напишете го бројот пред одговорот»,
  printed for the sixth time, and the operator's «да» never entered — «SHE MUST
  NOT ASK FROM THE OWNER TO TYPE THE NUMBER OF THE PROPERTY»). A number he TYPES
  still routes (`namedOpenEb` in `src/tui/owner.ts` — a leading number or an EB
  marker, and only for a flat that is really waiting), and when he types none the
  subject is the check ASKED LAST (`ownerLastAskedEb`: the bus rows are
  ask-ordered by `createdAt`, then the plan's last open stop) — the operator
  answers the message in front of him, not a database form. The applied row
  names the ЕB so a wrong target is visible. The term parsed is the STOP's
  (`ownerAskTerm`), never the chat's `visitTime`, which on a route is the
  client's start hour. Pinned in `tests/owner-pane-bus-check.test.ts`.
- THE ANNOUNCED ORDER IS THE ASK ORDER: the promise names the stops in the
  plan's own sequence (`routeHold`), so «66, 82» means 66 was asked the client's
  hour and 82 the next one. A sorted list put the flats in an order nobody is
  asked in, and the operator read the second stop's 18:00 as «owner 1 was asked
  for 6».
- ONE NUMBER BESIDE ONE PRONOUN IS TWO FLATS (the [13:53] capture): «ПА ДА ВИДИ
  ЗА НЕГО , И ЗА 91» = «then that one, and 91». Every visit reader counts
  NUMBERS, so `namedVisitEbs` saw [91], the trip was one stop and the fee named
  only 91 — the flat the chat had just discussed (51) left the protocol the
  client had asked for. `deicticSecondFlat` supplies the referent (a viewing
  verb must be present, and the referent is the most recent flat this chat
  discussed — `askedEbs`, then the last presented card — that is not the named
  one), and both the plural gate and `multiVisitEbs` read it. The verb
  requirement is what keeps «ТОА Е СКАПО ЗА 91» a judgement rather than a second
  viewing. Pinned in `tests/visit-deictic-named.test.ts`.
- A PALATAL IS ONE LETTER, NOT TWO — and that is the scale half of the same
  story. «њ»/«љ»/«џ» transliterate to the DIGRAPHS `nj`/`lj`/`dž`, so a client's
  single substituted Cyrillic letter costs two Latin edits: «ЗЊЛЕНО» (з-њ-л-е-н-о)
  is ONE slip from «зелено» but «znjleno» is two from «zeleno», and the map
  refused the whole phrase. `foldPalatalDigraphs` (geo/offlineMap) folds them
  back to one letter before the distance is measured, so the budget stays one
  slip and the SCALE is right; the handler's coverage guard (`oneSlip`) folds the
  same way, so binding and refusal cannot disagree. Pinned in
  `tests/place-typo-budget-and-pair.test.ts` (both directions, and the pairs the
  fold must NOT connect: «маџар»/«марјан», «центарот»/«центар»).
- A SLIP BUDGET IS ONE EDIT PER WORD, FROM FOUR LETTERS, FIRST LETTER EQUAL.
  It stays one: a two-edit allowance was implemented for the [13:31] «ЗЊЛЕНО
  ПАЗАРШЕ» capture and MEASURED WRONG — two edits inside a six-letter word is a
  third of it, and the map's own contract test caught both failures («центарот»
  bound «Трговски Центар Буњаковец» through the article, and «MADJAR MAALO»
  anchored «Марјан-Кооп» — the same four-of-six letters a genuine typo shares).
  THE REAL BLOCKER IN THAT CAPTURE IS THE TRANSLITERATION, NOT THE DISTANCE:
  «ЗЊЛЕНО» is ONE Cyrillic slip from «зелено» (`е`→`њ`), but «њ» expands to the
  DIGRAPH `nj`, so the Latin words compared are «znjleno» (7) and «zeleno» (6) —
  two edits. The general repair (fold a palatal's digraph before counting slips)
  belongs in `wordsAlmostEqual`, in the maps checkout; until it ships, a spelling
  the field repeats is written down in `PLACE_CANON`, and a reviewed row never
  asks the coverage guard's letter-level question (`poiNameCoversClientWords`
  would refuse it, and one comment there says why). With the row named, the pair
  anchors on BOTH places the message said and ЕБ 51 enters the radius.
  Pinned in `tests/place-typo-budget-and-pair.test.ts` (both halves: the budget
  stays one, and the reviewed spelling binds in every script and case).
- THE PAIR IS THE CONTRACT, NOT THE LUCKY HALF: when a message names two places
  («ОКОЛУ ДРЖАВНА БОЛНИЦА ИЛИ ЗЕЛЕНО ПАЗАРЧЕ»), both must anchor. The capture
  served «најблиските опции до Клинички центар» — one place, half the question —
  because the second name failed to resolve and nothing else was tried.

## 4e. Recall: the property he already saw answers his question

- WHEN THE CLIENT RECALLS A PROPERTY BY ANYTHING HE REMEMBERS (type, price,
  landmark, «оној со…»), the answer is the card, not the area question —
  `detectSeenListingRecall` (arm a2: a memory verb + a category + a money
  figure). The lane re-reads `slots.recallQuery`, which every serve site
  stamps, so the recap survives a turn that moved the conversation on.
- «НЕ МУ ГО ПАМТАМ БРОЈЧЕТО» IS NOT A NEW SEARCH (`detectForgotNumber`,
  FORGET_VERB × NUMBER_NOUN × FORGOT_CLAUSE): it re-serves the remembered card
  with its EB and prefixes a short reassurance. It only fires while the hunt is
  still a hunt (`idle`, `discovery`, `presentation`, `property_locate`,
  `property_query`) — in a booking chat the lost number is about the visit.
- A RECALL IS NOT A NAG: `detectToldYouNag` vetoes listing recalls and the
  forgot-number shapes, or the client saying «веќе ми го покажавте» would burn
  a fee rung.
- Pinned in `tests/field-0648-seen-listing-recall.test.ts`.

## 4f. One typo in a name the map spells several times

- `typoBest` refuses a tie between different ids («KAM»/«KAN» is ambiguity,
  not a typo). The [05:51] capture showed the other shape: «кај
  КАТОЛИШЧКА» is one extra ш on «Католичка црква», and the map holds several
  rows of that family, so the tie rule answered MISS for a place the corrected
  spelling resolves to exactly one row. `correctedTypoNeedle` rebuilds the
  needle in the tied rows' own spelling — every token preserved (a dropped «5»
  names a different place), every tied row must agree on the word (disagreement
  is ambiguity), and at least one word must differ UNDER THE CANONICAL FOLD.
  A CASE FOLD IS NOT A TYPO: «KAPITOL MOL» → «Capitol Mall» counted as a
  correction and answered the mall by its English alias instead of «Трговски
  центар Капитол» (six landmark/template suites caught it). Only then is the
  corrected spelling put to the exact pass. Pinned in `tests/offlineMap.test.ts`
  («miss-recovery allows one slip per word»).

## 4g. A landmark line is a DIRECTION: who may anchor it

The [10:24] capture answered «Тоа се наоѓа во близина на ПЗУ Аптека Линцура 2»
— a pharmacy in the flat's own ground floor, 1 m from the pin. It won because
significance rank sorted before distance and nothing higher-ranked stood inside
the 200 m ring. The owner's rule: **a pharmacy is not a well-known place and it
can be closed tomorrow** — the line must name a place a client recognises and
will still find.

- `admitsLandmarkClaim` (`src/geo/offlineMap.ts`) is the ONE test, and every
  claim site applies it: the feed roster (`feedRosterSlots`), the map-scan
  rotation (`nearbyLandmarks`) and the import-time resolver (`resolve`, the pass
  that MINTS a roster). It replaces the `POI_PRIORITY`/`PERMANENCE`/
  `effectivePriority` tables, which read like that rule but were **never called
  by anyone** — dead code, deleted rather than left to mislead the next reader.
- DURABLE public classes need no evidence at all (review counts are meaningless
  for a municipal kindergarten, and a church/park/market/mall/hall outlives
  every tenant). GEOGRAPHIC LABELS are refused whatever the evidence says
  («во близина на Центар» says nothing when you are IN Центар). A TRANSIENT
  business (pharmacy, bank, hotel, cafe, clinic, gym) needs
  `KNOWN_PLACE_MIN_REVIEWS` (20) Google reviews — a storefront nobody reviewed
  is not an anchor. A place the map cannot measure is not refused: only a
  measured row can be refused for what it is.
- THE ROSTER IS JUDGED AT ITS OWN PIN by the rows carrying THAT name within
  40 m — never by `findPoiByName`, which prefers the shorter name and can hand
  back a twin filed under another type (the same «Рамстор - Сити Мол» is a
  `Supermarket` with no reviews AND the `Shopping mall` with 329). A
  NEIGHBOUR'S evidence is not the entry's: the pharmacy shares its 40 m ring
  with a restaurant and a grocery.
- THE RESOLVER'S FILTER IS UNCONDITIONAL: when nothing in the ring is a place a
  client navigates by, the honest answer is the neighbourhood line, never the
  best of the refused ones.
- Pinned in `tests/landmark-claim-relevance.test.ts` (unit rule + e2e on the
  [10:24] roster, plus the evidenced-pharmacy case — the rule refuses a nameless
  branch, not the class).

## 4h. The claim rule holds for EVERY reader, and a link NAMES the place

The [12:27–12:28] capture showed the [10:24] fix was only half applied:

```
[12:27] «КАДЕ ТОЧНО СЕ НАОЃА ?»      → «во близина на Kindergarten …» + ?q=41.99727,21.41594
[12:28] «НА КОЛКАВО РАСТОЈАНИЕ Е ОД ГРАДИНКАВА ?»
                                        → «Не, тоа е на 1,6 километри од Меморијален
                                           центар на холокаустот…»
[12:27] «Еве ги деталите…»           → «…во близина на ПЗУ Аптека Линцура 2…»
```

- THE ENTRY'S OWN CLASS DECIDES DURABILITY — a twin donates its EVIDENCE, never
  its class (the owner's «rule for all properties», and the EB 53 sibling of the
  [12:27] capture). `isShopLevelPlace` stays a CLASS test (a shop/boutique first
  word, the small-shop types; markets and pharmacies are deliberately NOT
  shop-level — «кај Тинекс» / «кај аптеката» are how Skopje gives directions,
  and an evidenced pharmacy IS a landmark, pinned in
  `tests/landmark-claim-relevance.test.ts`). What brokers an unevidenced
  storefront is the claim rule in `feedRosterSlots`: the map may hold TWO rows
  for one place — the pharmacy (12 reviews) and a row typed «Shopping mall»
  carrying the same name (a data error) — and the mall's durable class used to
  lend its immunity to the pharmacy, so «Аптека Бисер» walked into the card. The
  entry's own declared type decides durability; same-name twins only supply the
  best review count. No declared type → the map's type, as before.
- THE NAME IS RENDERED FOR THE CLIENT, EVERYWHERE
  (`displayPlaceName`): the map/feed holds Latin names, so every copy site —
  the card, the «каде?» answer, the MEASUREMENT answer (`placeLabel`) — renders
  them the same way, or one flat is named two ways in one chat. The fold is a
  MACEDONIAN transliteration («Kocho Racin» → Кочо Рацин, «Madzari» → Маџари)
  and is right for names the map carries in that spelling; for an ENGLISH name
  it would mangle the word («Мусиц», «Елизабетх», «Цресцендо» — the owner's
  «Crescendo School of Music & Ballet» note), so an English name takes the
  ENGLISH path: `ENGLISH_PHRASES` for the constructs English builds head-last
  («School of Music & Ballet» → «училиште за музика и балет», «Head Office» →
  «седиште», «Apart House» → «апартманска куќа»), `ENGLISH_WORDS` for the
  descriptor vocabulary, then `englishFold` for the proper nouns (th→т, ck→к,
  ph→ф, soft c→с). English is a RULE (the name is English when it carries an
  English descriptor or construct), never a list of the names that were seen.
  Latin diacritics are folded to their base letter first («Viola Kapištec» →
  «Виола Капиштец», never «Капиšтец»), a run of x is one «кс» («Cineplexx» →
  «Цинеплекс»), and the shipped map is swept in the test: every PURE-LATIN
  name renders Latin-free, except the long English prose the render cap
  (`PLACE_RENDER_MAX_UNKNOWN`) refuses on purpose. Slots and matching keep the
  original spelling; this is rendering only.
- THE SCREEN IS AT THE SERVICE DOOR, NOT AT THE REPLY. Every builder prints
  `landmarks[0]`, and the stored roster is ranked by DISTANCE at import, so the
  pharmacy in the flat's own building survives forever. `PropertyService.
  setLandmarkScreen` (installed ONCE by the `InboundHandler` constructor, backed
  by `LandmarkService.screenFeedLandmarks`) filters the roster, on the way out of
  the feed: no builder can forget the rule, and no lane can disagree with
  another about the same flat. `getAll()` follows the literal rule — *a fetch
  filters, a cache read must not*. That is why the install is at CONSTRUCTION,
  not per turn: the feed's first fetch, a prefetch and the TUI card all read the
  service before any turn runs. And even then the service re-screens on READ
  (`cacheRows()`, one memoised screening per row per screen generation), so a
  cache filled before the install — or the stale-cache fallback when the feed is
  down — cannot hand a reply builder the raw roster. Distances on the surviving entries are
  RE-MEASURED from the row's own centre (the stored `distance_m` is the
  import-time number, not evidence); when nothing survives, the map's own ring
  rotation takes the card's line; an unmeasurable row (no map, no centre) is
  left exactly as the feed wrote it.
- A MEASUREMENT ASK IS NEVER A PLACE CONFIRM. `isPoiConfirmQuestion` refuses a
  distance question (the confirm lane claims any place word plus a trailing
  «?»; its extraction then built the candidate out of the QUESTION —
  «КОЛКАВО РАСТОЈАНИЕ Е ОД» — and the map's fuzzy pass bound that to the
  Holocaust memorial centre). `extractPoiConfirmPlace` refuses a candidate
  carrying distance vocabulary as the second layer.
- A DESTINATION NAMED BY ITS CLASS IS THE PLACE THE CHAT JUST SERVED.
  `placeTypesFromNoun` (`src/llm/lexicon/place.ts`) maps the client's own word
  (градинкава, училиштето, аптекава, молот …) to the map type, and the distance
  lane binds it to the served rotation slot carrying that type — the «-ва/-та»
  form to the one just named, else the nearest. The rotation now carries each
  slot's `type` (`nearbyLandmarkTypes`) for exactly this; a real NAME is still
  the map search's job, so a phrase with a name in it binds to nothing.
- A LANDMARK LINK CARRIES BOTH THE CARD AND THE PIN, CARD FIRST
  (`landmarkLink`). A bare `?q=lat,lon` names nothing (a dropped pin in a
  courtyard is not the kindergarten — the owner's [12:27] verdict), and a card
  alone shows no point (the 2026-10-13 complaint). Each form is emitted on its
  own line: the canonical `/maps/place/…` URL when the capture script stored
  one, else the `?cid=` deep-link from the POI's `place_id`, then the 44-char
  ASCII coordinate pin. A landmark with no identity keeps the pin; a stored
  `?q=` place_url is NOT a card (it is the pin in another coat), so the `cid`
  is preferred.
- EVERY ROTATION WRITE WRITES THE WHOLE ROTATION. `nearbyLandmarks` is the
  chat's memory of what it served, so a lane that pre-resolves it for the
  follow-up «каде?» must write `nearbyLandmarkCoords`, `nearbyLandmarkPlaceIds`
  AND `nearbyLandmarkTypes` beside it — seven pre-resolve sites used to write
  names only, which served a cardless pin and left the class anaphor unbound.
  The guard is structural (every `nearbyLandmarks = <var>.map(…)` in
  `inbound.ts` must be followed by both arrays), because these sites grow.
- Pinned in `tests/capture-1227-landmark-anaphor.test.ts` (the detector vetoes,
  the class-rule e2e, the render rule over the whole shipped map,
  the class vocabulary, the two-turn e2e, the shared screen, the rotation-write
  sweep, and the handler actually installing the screen) and
  `tests/where-is-reply.test.ts` / `tests/twin-centre.test.ts` (link form, card
  first).

## 4d. A DEADLINE THAT ONLY ABANDONS A PROMISE IS NOT A DEADLINE

The 2026-12-07 TUI log, after the 08:55 greeting turn had already been
answered, showed a provider ladder still running detached:

```
[gemini] attempt 1 failed: This operation was aborted   08:58:21
[gemini] attempt 2 failed: …                             08:59:22
[gemini] attempt 3 failed: …                             09:00:23
[rotate] backend #1 failed
… the second key repeats 09:01:23 – 09:03:24
```

`classify()` raced the call against `classifyTimeoutMs` (8 s) and moved on, but
the CLIENT kept its own 3 × 60 s retries per key and `RotatingClient` kept
trying the next key: ~6 minutes of work for a turn that was over. Same shape in
`Responder`, which had no budget at all.

- `CompleteOpts.deadlineAt` is an ABSOLUTE epoch-ms budget threaded through
  every layer. `GeminiClient` caps its per-attempt abort timer by it, refuses to
  start an attempt once it is spent, and never sleeps past it; `GroqClient`
  refuses to start and passes `timeout` to the SDK; `RotatingClient` stops
  rotating and `HybridClient` does not fall back when the budget is gone.
- `GeminiClient` is 2 attempts × 25 s (not 3 × 60 s): the live keys answer in
  2.6–7.7 s, so a stalled endpoint must cost one failover delay, not minutes.
- The caller still RACES its own budget (`withDeadline`), because a backend that
  ignores `deadlineAt` must never hold a client waiting — and it passes the same
  absolute value down, so both halves agree.
- The budgets are config, never literals in a client: `CLASSIFY_TIMEOUT_MS`
  (8 s, verdict → STAY + `degraded`) and `RESPOND_TIMEOUT_MS` (30 s, turn → the
  code-built answer). Every model call of one responder turn shares the
  responder deadline: the arbiter menu pick, the dynamic generation and the
  prose call.
- Pinned in `tests/llm-deadline.test.ts`: the abort is bounded by the deadline
  (and no second attempt opens), rotation never touches the next key, and the
  classifier hands its own budget to the leaf.

## 4e. A GREETING IS NEVER SMALL TALK

`GREETING_ONLY_RE` is the shared whitelist for what a "pure" hello is: the
classifier's greeting ownership, the handler's reset consumer and the owner
re-open. The 2026-12-07 [08:55] capture `ЗДРАВО КАКО СТЕ` matched it and was
still answered by the off-topic redirect, because `detectOfftopic` also fired on
its «како сте» arm and OFFTOPIC is the FIRST simple fast-path row — it runs
BEFORE the classifier, so the greeting lane never saw the turn.

- `detectOfftopic` stands down when `GREETING_ONLY_RE` matches: the fix lives in
  the shared predicate, so the router mirror and the executor agree by
  construction. Small talk proper («ШТО ПРАВИШ?», «КОЈ СИ ТИ?») still
  redirects.
- The whitelist carries the SPACED forms — `добро\s*утро` / `добро\s*вечер` /
  `добро\s*попладне` (the fused `доброутро` alone left «ДОБРО УТРО» unknown).
- Pinned in `tests/greeting-misroute.test.ts`: the predicates and the served
  copy end to end through `InboundHandler` (greeting opener, never
  `offtopic.redirect`, and no model call).

## 5. Tests and expectations

- Every fix ships with a regression test that FAILS before it and passes after.
- Prefer e2e tests that drive `InboundHandler` (the real pipeline) over unit
  tests of a detector in isolation; the routing order matters as much as the
  regex.
- Assert server-side state (`sessions.get(chatId).slots.*`) AND the served copy.
- Departures from production speed (0 ms typing windows, 1 ms send delay) are
  documented in the harness as speed knobs, never behaviour knobs.
- When a test fails, read the failure: the last two mis-fires in this repo were
  a typo in a test string (`PLALKA`) and a collapse-comparison without case
  folding (capital `Дали`), not product bugs. Fix the test with a comment.
- A COPY ASSERTION ON ROTATING COPY IS CASE-INSENSITIVE (`i` on the regex) when
  the pinned phrase can START A SENTENCE: `tests/visit-day-plan.test.ts` failed
  roughly one run in three because one `clock.ask` variant renders «Во колку
  часот точно?» and the assertion was `/во колку|…/u`. A copy rotation is never
  a state bug, and a suite that is green only on some rotations is not a gate.
  Assert the CLASS (an ask that names the hour, a figure, a question mark), not
  the capitalisation of a bank variant.

### 4p. PROPERTY FOCUS: SUBJECT × PREDICATE × CERTAINTY (proposal Phase 3)

`src/handlers/focus.ts` is the ONE resolution of "what is this turn about?":
`resolvePropertyFocus(text, slots)` returns `{ predicate, certainty, eb,
candidates, source }`, and `detectFocusPredicate` reads what is being asked
(availability / perM2 / price / location / area / rooms / floor / features /
documents). It exists because every identity defect (44/54/63) was the same
bug: a lane answered a predicate about the wrong flat, or the right flat with
the wrong predicate, because five sites each re-derived "which flat?" from the
nearest field.

- CERTAINTY IS THE CONTRACT: `bound` → answer about that flat; `ambiguous` →
the message names something that could be either of the flats on the table, so
ASK which (never a silent tail pick); `none` → nothing to be about, so ask or
answer a market-level question. The €/m² lane obeys this: with no bound subject
it serves `focusClarifyAsk`, never a city-wide band dressed as the flat's rate.
- PRECEDENCE: a named EB (including the «ЕБ 66» form the mention resolver owns)
> the card just SERVED (`presentedIds[last]`) > the slot pointers > the batch
tail. A stale pointer must never outrank the card on screen ([04:15]).
- Detectors normalise first (`normalizeMc`) and match STEMS (`достап`, `цен`),
never nominatives: a Latin-only stem list missed «DOSTAPEN», and `цена` missed
«цени». Both are the §4c rule, learned again.
- Migrating a pinned lane onto focus is its own slice with its own gate: the
availability-table lane still resolves its target inline, because its
`bindMention` result (`mb.prop`, descriptor-bound) is richer than the focus
module — that migration is Phase 4 slice 1, not a side effect of this file.

### 4q. THE SHADOW ROUTER: a lane that serves must be a lane that predicts (Phase 4)

The corpus is now a ROUTER instrument, not only a copy instrument: replaying
`tests/corpus/turns.jsonl` printed the drift log for five of nine turns. The
executor served `AVAILABILITY_TABLE`, `OWN_CLAIM_EXPLAIN`, `SUBJECT_PER_M2` and
`FEE_PUSH` while the mirror predicted `FALLTHROUGH` / `MARKET_PRICE` /
`PROPERTY_DESCRIPTION`. Both shapes are defects with different names — a serving
path with NO `ROUTE_LANES` row is a GAP, a row that names the wrong lane is a
DRIFT — and both train the operator to ignore the log.

- A mirrored lane's registry row is `M(...)`; `P(...)` means "pending migration"
  and makes every turn it serves re-report as a gap. Promoting a row is part of
  adding its `ROUTING_ORDER` row, not a follow-up.
- THE MIRROR GETS THE EXECUTOR'S MEMORY: `RouteSlots` may carry
  `mirrorPriorUserText` and `mirrorLastTargetEb`, set at the predict call from
  the session's own history. A continuation turn («околу 130000 беше» after
  «гледав една куќа … на сајт») is served from that memory, so a prediction made
  from the current sentence alone is wrong by construction. These fields are
  never read by a serving path.
- PRECEDENCE FOLLOWS THE EXECUTOR'S OWN LINE ORDER: own-claim (5409) before the
  remembered-property flow (8821), per-m² (5572) before the market band (5894),
  the fee ladder (7282) before every location/description row. A LEADING WHY is
  the explanation lane, not a rung (§2) — `FEE_WHY` owns «NIKOJ NE ZEMA PARI ZA
  POSETA?» and the ladder row refuses it.
- The corpus declares the prediction (`predicted`) for every case, compared
  through `ROUTE_LANES` normalisation (`FEE_PUSH:fast` → `FEE_PUSH`). A new
  capture adds the lane AND the prediction it must come from.
- A `P(...)` ROW IS NOT A FIX — it is a visible backlog entry, and it makes
  EVERY correct turn of that lane log a gap (`predicted=FALLTHROUGH
  actual=FEE_PER_PROPERTY:fast` filled the field logs for weeks). Promoting it
  is the same slice as adding its `ROUTING_ORDER` row.
- THE `:fast` ALIAS IS PART OF THE ROW. `routeLog` resolves the tag the
  executor actually logged, and it does NOT strip the suffix: every fast lane
  needs its own `'TAG:fast': M(intent, …)` entry. With the intent row but no
  alias, the lookup finds no mirror row at all (`actualMirror === null`) and a
  perfect prediction still reads as a GAP — so both halves are pinned together
  (`tests/router.test.ts`, the per-property arithmetic test).
- A DIAGNOSTIC MARKER IS NOT A LANE: `ROUTE_UNKNOWN:…` is skipped and so is
  `LANE_COLLISION:<a>|<b>` — the collision is an event, and the lane the
  arbiter then serves is tagged right after it in the same turn. Comparing the
  marker with the prediction recorded a gap on every turn that had a collision
  to report.
- THE TURN RECORD IS CLIPPED (600 chars, `clip()` in `src/handlers/turn.ts`)
  and that is a storage guard, never a copy rule: a corpus case whose served
  variant runs longer agrees with its record as a PREFIX. The harness compares
  on those terms (`recordAgrees`), so a long variant cannot flake as
  «the record and the served text disagree».

SLICE 2 — THE MONEY FAMILY. The fee legs are ONE region with a fixed order
(feeAmount 7111 → provision 7212 → clarify 7242 → nag 7285 → agreement 7397 →
first-time 10118 → why 10152 → complaint 10161 → surprise 10167), and each leg
logs its OWN tag for the same words. The mirror now carries a row per leg
(`FEE_AMOUNT_ASK`, `FEE_AGREED_FIRST`, `FEE_FIRST_TIME`, `FEE_SURPRISE`,
`FEE_RULES`, `FEE_COMPLAINT`, `PROVISION_WHO`, `BYE`) with the executor's own
gates, and `.bench/money-mirror.ts` (a probe that drives the REAL handler and
compares `lastTurn.predicted` with `lastTurn.lanes`) shows 16/16 canonical money
turns predicting what was served. Two rules the probe produced:

- The feeAmount predicate is ONE function (`isFeeAmountClaim` in
  `src/llm/moneyArbitration.ts`) read by the arbiter AND the mirror row: it owns
the question shapes AND the amount-first statement («5 EVRA ZA POSETA?», which
used to fall to `unknown.fee.ask` with no lane at all), but NOT resistance —
with the wider predicate the claim (strength 7) outranked the nag (6) and a
complaint got a second disclosure.
- `detectFeeNag` now enforces the isolation contract at its own boundary: a
  message whose only money object is the COMMISSION («NE SAKAM PROVIZIJA»,
  «KOJ JA PLAKJA PROVIZIJATA?») is commission traffic and never a visit-fee
  rung; and a neutral WHO-PAYS question («koј (ја/го/ги) плаќа …») is a request
  to be informed, not resistance — §2's neutral-ask family, extended to the
  payer shape (`NAG_PAYER_ASK_RE`, also honoured by `detectFeeChargePushback`,
  whose charge-verb + money-noun arm used to read it as an accusation).
- `LOC_CONFIRM_QUESTION_RE`'s preposition arm requires the preposition to OPEN
  its clause (message start, after punctuation, or after a confirmation
  filler): «KAKVI SE PRAVILATA NA AGENCIJATA?» matched the bare «на … ?» shape,
  `fsmRequired` forced the FSM path and the CLASSIFIER answered a fee-rules
  question with no lane tag at all.

SLICE 3 — THE PRICE ANSWERS. The money ladder is not the only lane that talks
about a number: `INFO_ASK` (the 7837–8130 block) quotes the flat on the table,
the freshness lane hedges the quoted price, the rent-math lane adds the
commission and deposit, and the plain price ask answers a cold «KOLKU E
CENATA?». Replaying them through the real handler (`.bench/price-mirror.ts`,
throwaway) showed the mirror claiming a MARKET BAND for the first three — the
market arm has an INNER gate the row never carried (inbound.ts 5691):

- `MARKET_PRICE` opens the band only when the scope is IN THE MESSAGE (a city,
  an area, a numbered sub-area), the category rides in the plural («станови»),
  or there is NO anchored flat to speak for. «KOLKU MU E KIRIJA ?» on a shown
  flat is a question about THAT flat — the arm stands down, the INFO block
  answers. The mirror now reads `detectLocation(t, [])` (the detector's own
  known-neighbourhood pool; a place only the FEED knows is a known limit) and
  `isMarketRentWordAsk`.
- A NAMED AREA IS THE MARKET'S QUESTION (the 2026-12-07 TUI chat): the per-м²
  SUBJECT arm stands down when the message names an area —
  `detectSubjectPerM2Ask` reads `detectLocation` (static pool), and the handler
  adds the feed's own `areaLocs` for a micro-area only the rows know. «колку
  одат становите по квадрат во Аеродром и Ново Лисиче» is the BAND, never «за
  која недвижност / Евидентен број». And a GENERAL CLARIFICATION IS AN ANSWER:
  «те прашувам општо» / «не прашувам за конкретен стан» after a subject
  clarify re-enters the market lane (`detectGeneralMarketClarify`) and serves
  the stored scope or the city — never the buy/rent opener.
- `PRICE_EVAL_EXPENSIVE` is predicted by CALLING THE ARBITER
  (`arbitrateMoney(...).lane === 'expensive'`), not by re-deriving its evidence
  boundary (explicit price noun + property on the table + property_query/
  presentation + non-question + no other claim). One decision, one place.
- `PRICE_FRESHNESS`, `RENT_TERMS`, `RENT_MATH`, `PRICE_ASK` and
  `PRICE_CHANGE_DISCLAIMER` each carry the executor's own gate, including its
  vetoes (`detectPriceAsk` matches on the currency word alone, `MONEY`
  arbiter claims, fee traffic). `NEGOTIATE` moved ABOVE `INFO_ASK`: the
  executor serves it at 7665, so a «DALI E VOZMOZNA KORENCIJA NA CENATA ?» with
a flat on the table is a pushback, never a fact ask.
- `PRICE_EVAL_EXPENSIVE_UNWIRED` stays `P(...)` ON PURPOSE: it logs and FALLS
  THROUGH (7072) — a data-collector record, never a serve, so a mirror row for
  it would predict an answer that never happens.

SLICE 4 — THE SOCIAL AND SIMPLE LANES. A farewell, a soft decline, a patience
line, a glossary ask and an attendance question are all "simple" lanes, and
all five used to be `P(...)`. Each one now carries the executor's gate, and the
slice replayed them through `.bench/price-mirror.ts` (5/6 exact, the sixth a
wording the detector does not claim at all — parity, not drift):

- `AGENT_ATTENDANCE_ASK` (4518) is SLOT-AWARE: the bare «ТИ ЌЕ ДОЈДЕШ СО МЕНЕ?»
  is a viewing question only with a flat on the table (the executor's own
  `attendanceContext`), and the row gives a question with no context nothing —
  exactly what the executor does.
- `EXIT_CHECK` (9951) fires ONCE per session (`slots.exitCheckServed`).
  `EXIT_CHECK_REPEAT` stays `P(...)` because it LOGS AND FALLS THROUGH to the
  farewell lanes: the answering lane is `BYE`/`SOFT_REFUSAL`, and a row for the
  repeat would predict an answer that never happens.
- `SOFT_REFUSAL` (9989) sits BELOW `BYE` (9969), and `WAITING` (10262) copies
  both halves of its gate (the state exclusion AND "a flat is on the table") —
  widening either one turns every «cekam» in a visit funnel into a patience
  line.
- `GLOSSARY` (7699) must beat the info block (which answered «sto znaci
  suteren?» with the flat's floor line, the [08:52] transcript), so its row sits
  between `NEGOTIATE` and `INFO_ASK`; `PROXY_CONTACT` (8342) is never served in
  `closing` — there the fee protocol owns the contact.

TWO ALIASES ARE REGISTRY WORK, NOT ROW WORK. `WAITING:fast` needed its own
registry key: the executor logs the suffix, and an unregistered `:fast` tag made
every correct patience line read as a route GAP.

THE PRE-SERVE GUESS IS NOT A LANE (`routeLog`). The classifier records its guess
BEFORE the deterministic block runs, and the guess is `ROUTE_UNKNOWN:<class>`.
Comparing it to the prediction persisted a GAP for every correctly served price
turn (`predicted=INFO_ASK, actual=ROUTE_UNKNOWN:unknown.property-price.ask`), so
the gap log — the mirror backlog — filled with turns that were served right. A
`ROUTE_UNKNOWN` tag now returns before any comparison: it carries no lane
information in either direction. Pinned in `tests/router.test.ts` ('a
ROUTE_UNKNOWN guess never records a gap, whatever the prediction').

SLICE 5 — THE DESCRIBE FAMILY, first row: `INFO_ASK_YEAR` (8040–8049). A COLD
year/renovation ask has no flat to read, so the executor serves the
property-agnostic miss line under its own tag while the mirror predicted
`INFO_ASK` — a GAP on a correct serve, every time. The row sits INSIDE the info
block and before `INFO_ASK`, copies the facet parse, and stands down when a flat
is bound (`propertyId` / `interestedPropertyId` / `presentedIds` /
`describedEbs` / an EB in the text), which is exactly when the executor serves
the fact under `INFO_ASK`. KNOWN LIMIT, in the row's comment: the executor's
`infoProp` also consults the FEED, so a stale slot (a row the feed dropped) is
still predicted `INFO_ASK`. Verified by replay, not by reading:
`.bench/year-mirror.ts` (3 cold shapes → `INFO_ASK_YEAR`, bound → `INFO_ASK`),
pinned in `tests/router.test.ts` ('a cold year/renovation ask is INFO_ASK_YEAR').
Same slice, two more rows verified by replay (`.bench/place-mirror.ts`):

- `RECOMMEND_ASK` (10432) — a judgment over the flats already discussed, in the
  six states the executor admits. KNOWN LIMIT in the row: the executor also
  admits a doubt phrase that `choiceAboutTable` saves from the FSM path, which
  needs the mention binder; the mirror cannot read that.
- `ENTHUSIASM` (10196) — praise of a flat on the table: `detectPositiveEval` +
  a bound flat + `state !== closing || ownerContactPending`, predicted LAST but
  one so every fee/visit/price/where lane above claims first (that is exactly
  why the executor's own veto list exists — the ORDER does the excluding).
  Two wrong drafts were caught by the probe before they shipped: `detectEyeCatch`
  instead of `detectPositiveEval` (fires on «ova mi fati oko», which the
  executor does NOT serve) and a slot-only binding test (the executor's branch
  needs the flat on the table). Both are the reason a row is never written from
  a comment.

TWO LANES DELIBERATELY STAY `P(...)` BECAUSE THEIR GATE IS DATA, NOT TEXT —
written down instead of guessed:

- `POI_CONFIRM` (6861): served only when the MAP resolves the named place.
  `isPoiConfirmQuestion` is a wording test that fires on «ova mi fati oko, kolku
  e?» (it matched), so a mirror row would predict a lane the executor skips.
- `WHERE_LANDMARK` and `AREA_OF_PLACE` were filed here too, and the filing went
  STALE: each branch gained an honest MISS arm («тоа место го немам во мојата
  евиденција» / the place-exists-but-far line), so the map decides the WORDING
  and the wording test decides the LANE. Both are mirrored now, pinned in
  `tests/router.test.ts` — including the precedence that matters: a где-question
  about a place she NAMED is not the property rotation, so both rows sit before
  `WHERE_IS`. The lesson is in the mechanism: **a `P(...)` note is a claim about
  the executor as it was that day** — when a branch gains a miss arm, the note
  is a lie until someone re-reads it. `route:health`'s GAP count was the tell.The rest of the family (`INFO_ASK_PAIR`, `INFO_ASK_PAIR_IDENTITY`,
`INFO_ASK_FLOORS`, `MORE_STOCK`, `DISTANCE_BATCH`) stays `P(...)`:
each gate is a multi-clause condition over
the batch, the referent and the criteria parse, and each one gets its own
replayed slice — a `P(...)` row with an honest note is a labelled backlog, a
mirror row guessed from a comment is a lie the drift log then repeats.

SLICE 6 — THE LOCATE FUNNEL, AND THE LIFT THAT MADE IT POSSIBLE. The funnel's
two pure text gates (`BARE_REFUSAL_ONLY_RE`, `pickDescribed`) lived as
module-local consts in `inbound.ts`, which the router cannot import (inbound →
router is the edge; the reverse is a cycle). That is why the three locate lanes
sat in `P(...)` for so long: a mirror row could only have been a SECOND COPY of
the gate. They now live in `src/handlers/locate-pick.ts` and BOTH sides import
them — the regex and the picker moved without a byte of change.

The rule this establishes: **when a lane is unmirrorable because its gate is
private to the executor, lift the gate — do not paraphrase it.** A paraphrase is
the drift the log then repeats; a lift is one predicate with two readers.

Promoted by this slice (`tests/router.test.ts`):

- `PICK_DESCRIBED` — by Евидентен број (only when it IS in `describedEbs`) or by
  ordinal. KNOWN LIMIT: the executor also admits a DETAIL mention («онаа со
  дворот» → `pickByDetail`), which needs the described ROWS; that turn is
  predicted one row lower.
- `LOCATE_CONTINUE` — a BARE «не» over a described batch. «NE FALA» keeps the
  farewell lane, which is the whole reason the gate is a bare-refusal regex: the
  bye lanes read a plain «NE» as goodbye and closed the chat with offers
  unexplored (the [10:01] capture).
- `LOCATE_WIDEN` — the exhausted-area question's «да» (`describedEbs` +
  `areaExhausted`), never a plain agreement: `MORE_STOCK` (9548) already vetoes
  `detectAgreement`, so «да» can only mean the widen.

ORDERING: the rows sit right after `DESCRIBE_TABLE` and in the executor's own
line order (pick 9489 → widen 9813 → bare refusal 9790). The executor's locate
block runs BEFORE the bye/soft-refusal lanes (9976/9996), which is why «не» with
a batched hunt is the funnel's answer and not the farewell.

THE FLIP — WHAT "AUTHORITATIVE" MEANS, and where it stops. A mirrored row that
nothing reads is telemetry: the prediction was written by
`routeLog(..., 'predict')`, the served lane by `routeLog(...)`, and comparing
them was the operator's job. `routedLane()` (`inbound.ts`, reading
`currentTurnAudit()?.predicted`) makes the branch ASK the router:

```
if (routedLane() === 'LOCATE_WIDEN') { …serve the widen… }
```

For a flipped lane the two sides are one predicate with two readers, so drift is
impossible by construction rather than by discipline. Two branches are flipped
today (`LOCATE_WIDEN`, `LOCATE_CONTINUE`). `PICK_DESCRIBED` is NOT, and the
reason is the rule that governs the rest of the backlog: **flip only where the
mirror reproduces the gate EXACTLY.** `pickByDetail` matches a DETAIL mention
(«онаа со дворот») against the described ROWS' own fields; the mirror cannot
read the feed, so its row documents the limit. Flipping there would drop a
served answer to make a log tidy — the wrong trade, and the same wall the four
map/feed lanes hit (see the evidence-channel note below).

The residual risk of a flip is the mirror becoming STRICTER than the executor
for an unlisted reason; that shows up as a turn that serves one row lower, never
as a wrong answer, and `route:gap-audit`/`route:health` measure it.

SLICE 7 — `MORE_STOCK`, AND THE TWO WALLS THE SWEEP HIT. `MORE_STOCK` is the
first NON-locate lane flipped: its gate is eleven text/slot vetoes plus the
`extractSlots` criteria parse, all of which the router can evaluate, so the row
is the executor's own conjunction and the branch reads `routedLane()`. The
test's negatives are the lane's whole reason to exist: the VISIT verb inside
«сакам да видам уште», and a NEW criterion («уште нешто до 300 евра»), which is
a fresh search rather than a re-serve.

The sweep also found two lanes that CANNOT be flipped from text alone, which is
why they stay pending instead of getting a guessed row:

- `DISTANCE_BATCH` (5296): one measured line per flat requires
  `landmarks.findPlace(place, {lat,lon})` per row — a MAP call per candidate.
  Its text half is trivial; its gate is the hit, exactly like `POI_CONFIRM`.
- The FEE LEGS (`FEE_RULES`/`FEE_WHY`/`FEE_COMPLAINT` at 10551, and the FSM leg
  in `moneyArbitration.ts`): the fast path computes ONE tag from three booleans
  and serves from the same block, so flipping is not a one-line swap — it is
  splitting that block into three router-gated branches, in the money area §2
  calls the most expensive to get wrong, and it must land with the fee isolation
  tests in the same gate. Deliberately not attempted in this batch: a rushed
  split there is the one change that could burn a rung on the wrong fee.

STILL PENDING, with the reason each needs its own slice: `INFO_ASK_PAIR*` and
`INFO_ASK_FLOORS` (the pair/batch referent and its criteria parse), `MORE_STOCK`
(9520: an eleven-clause veto list plus a criteria veto built from
`extractSlots`), `DISTANCE_BATCH` (a measured line per row), `LANDMARK_LADDER`
and `LOCATE_REJECT_PLACE` (both read the last ASSISTANT line, which the mirror
has no channel for — the same reason `POI_CONFIRM`/`WHERE_LANDMARK` stay out),
`PLACE_PIVOT` (the whole `slotsComplete` conjunction), `SLOT_TAKEN`,
`CHAIN_READY`, `PROPERTY_CHOICE`, `FEE_PER_PROPERTY`, `GOLEM_*`.

THE MAP/FEED CHANNEL IS A DESIGN DECISION, and it is written down here rather
than half-built: the four data-gated lanes (`POI_CONFIRM`, `WHERE_LANDMARK`,
`AREA_OF_PLACE`, `PRICE_AVG_NASELBA`) need a value the mirror cannot compute
from (text, state, slots) — a `landmarks.findPlace` hit, a named-landmark match
inside the row, a resolved area polygon, or "the feed has rankable per-m²
rows". The honest shapes, in ascending cost:

1. **A post-prediction refinement** — REJECTED BY MEASUREMENT, not by taste:
   the refine call sits at 12292, and `POI_CONFIRM` (6883), `WHERE_LANDMARK`
   (5071), `AREA_OF_PLACE` (5018/5028) and `PRICE_AVG_NASELBA` (6188) all run
   BEFORE it. A prediction written after the lane already served is not a
   prediction — it would make a wrong first guess invisible instead of right.
2. **A cheap-text-gated async probe before the predict** — the shape to build.
   At the predict seam the executor awaits `routeEvidence(session, text)`, which
   NO-OPS unless the lane's own cheap wording test fires (`isPoiConfirmQuestion`,
   the каде-shape, the «населба»+superlative shape) and then performs the ONE
   lookup that lane needs. Turns that never reach these lanes pay nothing, which
   is the property a blanket up-front evidence object cannot have (it would pay
   a map/feed lookup on all ~127 k turns a month).
3. A mirror row that calls the map itself — still rejected: geo I/O inside a
   pure function makes `resolveIntent` untestable without a database.

What is LEFT for the channel, after `WHERE_LANDMARK`/`AREA_OF_PLACE` turned out
to be text-only: `POI_CONFIRM` (the answer exists only when the map or the
neighbourhood match produces it — 6861), `PRICE_AVG_NASELBA` (the feed must hold
rankable per-м² rows — 6188), `DISTANCE_BATCH` (one `findPlace` per candidate
row), `INFO_ASK_PAIR` and `INFO_ASK_FLOORS` (the feed's EB list plus the rows'
own facts). Five lanes, ~7 k turns a month — the channel is still the next
batch, and it is a predicate-plus-probe job, not forty more rows.

THE CHANNEL IS BUILT (Phase 4, evidence batch). `RouteEvidence` lives in
`router.ts`; `resolveIntent`/`refinePrediction` take it as an optional last
argument and every row receives it as a fourth parameter. The executor fills it
in `InboundHandler.probeRouteEvidence` at the PREDICT SEAM, once per turn, and
the SAME object is passed to the refined prediction after `loadProps`, so the
two predictions can never disagree about the facts they were given.

Properties of the design, each pinned by construction rather than by hope:

- `POI_CONFIRM` is mirrored on it: the probe replicates the block's own chain
  (scheduling veto → area-probe veto → anchor on the table → a non-city map hit
  or a neighbourhood reading), so the mirror and the executor answer the same
  question with the same inputs. Its row refuses itself when no evidence was
  supplied, which is why a unit test can never get a confident wrong answer.
- The probe is GATED ON THE LANE'S OWN WORDING TEST, so a turn that cannot reach
the lane does no map/feed work at all — the cost property that makes an
up-front evidence object unacceptable here (~127 k turns/month).
- THE ROUTER STAYS PURE: no map or feed call inside `resolveIntent`, so the
  mirror is still testable without a database. The probe is the executor's half
  of the contract.

FIVE LANES RIDE THE CHANNEL NOW, each with the replica written where the gate
actually lives:

- `POI_CONFIRM` — scheduling veto → area-probe veto → table anchor → non-city
  map hit or neighbourhood reading.
- `DISTANCE_BATCH` — the ask's place extraction, the EB-named-here veto, the
  batch-subject rule, the singular-ask guard, then a count of the flats whose
  coordinates actually `findPlace`-resolve against the place. Two is the lane.
- `INFO_ASK_PAIR_IDENTITY` — the two-numeral cheap gate, the veto list, then
  `collectMentionedEbs` ≥ 2 and both rows present. The numeral gate is what
  keeps the feed lookup off ordinary turns.
- `INFO_ASK_PAIR` / `INFO_ASK_FLOORS` — the INFO block's entry conjunction plus
  the pair resolution (named EBs, else the «двата/спредба» referent over the
  table). THIS IS THE ONE COPY in the probe (`infoPair`/`infoFloors`), written
  down as such: the block's entry is ~40 lines of prose-heavy predicate, and
  splitting it is its own slice. A miss here predicts one lane lower and shows
  as a gap, never as a wrong answer.

`PRICE_AVG_NASELBA` IS MIRRORED TOO, and the lift is the interesting part. Its
gate read `q.mode`, `areaNames`, `segment` AND `rows`, with `rows`/`perM2Rankable`
bound in the market band's own scope — so a probe would have been a second copy
of the price query layer. The predicates now live in `src/handlers/priceScope.ts`
(`priceTypeOk`, `priceRoomOk`, `priceRateOk`, `priceSegment`, `perM2RankableOf`,
`areaNamesOf`, `naselbaComparisonGate`, plus `priceTypeSources` for the reply
LABELS) and BOTH sides import them: the extreme block calls the same functions
it used to inline, and `probeRouteEvidence` calls them behind a cheap gate
(`detectPriceExtremeAsk` + the naselba word) so the feed query never runs on an
ordinary turn.

THE PATTERN, now used three times and worth stating once: a lane is unmirrorable
for exactly one of two reasons — its gate needs a FACT (→ `RouteEvidence`, the
probe computes it) or its gate is tangled with the executor's scope (→ lift the
predicates into a module both sides import). Neither is ever solved by a
paraphrase in the row: that is the guessed row this file keeps refusing.

### 5a. THE TURN CORPUS — five dimensions, not prose (proposal Phase 1)

A prose assertion ("the reply sounds like availability") cannot catch a turn
that answers correctly and quietly moves the funnel. Every captured field turn
gets a line in `tests/corpus/turns.jsonl`, replayed by
`tests/turn-corpus.test.ts` on the REAL pipeline, and each line declares:

| dimension | what it pins |
| --- | --- |
| `intent` | the lane(s) `routeLog` must record for the turn |
| `target` | the Евидентен број the answer must be about |
| `facts` | literals from the data that must appear |
| `prohibited` | regexes that must never match — the defect's own signature |
| `stateDelta` | the FSM state and the money counters after the turn |

The engine also enforces the §2g contract on every case: the audit record must
exist and must carry the text the client actually received.

Rules:

- **THE FILE IS APPEND-ONLY, AND IT IS COMMITTED THE MOMENT IT EXISTS.** A new
  capture is a new line. Never `parse`+`stringify` the file, never reformat it,
  never "tidy" the header: a re-serialiser turns `\s` into `\\s`, reorders keys
  and rewrites escapes, and a re-authored header is invented prose wearing the
  original's clothes. This rule is written in blood — the first corpus was
  created untracked, its 24-line header was re-authored from memory and its rows
  were round-tripped by a script; the original header is now unrecoverable (the
  file was never committed, and no dangling blob contains it).
  `tests/data-append-only.test.ts` pins the shipped three-line header byte for
  byte and requires every non-comment line to parse on its own, so a rewrite
  fails there instead of in a capture six weeks later.
- A new capture is a new JSONL line, never a new test file, and never a change
  to `tests/helpers/turn-corpus.ts`.
- `intent` names the LIVE tag from `routeLog`, not a wish. When the engine says
"expected lane X, logged nothing", the serving path is untagged — tag it at the
site that answers (the [12:26] locate re-rank arm was exactly that), never
downgrade the case.
- `stateDelta.state` may be a named state instead of `unchanged`: the locate
re-rank serve legitimately enters `property_locate`, and the availability ack on
a single card moves to `closing` because its own tail asks the owner question.
What such a case still pins is what must NOT happen (no fee rung, no fee copy).
- A case that fails is a finding, not a flake: fix the cause in the handler, or
fix the expectation with a comment saying which contract makes it the truthful
one (the [12:31] case's lane is `AVAILABILITY_TABLE`, because that describe-one-
card-already-shown lane owns the turn).

## 5b. THE REVIEW GATE, THE EXAM, AND THE RELEASE DRILLS (Phases 6–8)

### Phase 6 — the learning loop stores nothing it may serve unreviewed

An answer the LLM writes is stored in `bank_dynamic` with `reviewed = 0`. It IS
served to the client whose question produced it (that is the live turnaround),
and it may NOT be recalled for anyone else until a human approves the row:

```bash
npm run bank:review-dynamic                 # the queue
npm run bank:review-dynamic -- approve 42   # recallable from now on
npm run bank:review-dynamic -- reject 42    # retired, kept as audit history
```

Why the gate exists, in one line: `validateDynamicAnswer` is *hygiene* (no
invented EB, no borrowed place, no promise), not *truth*, and a stored row is
served to a client who never saw the question it was written for. `data/tui.db`
held 24 such rows, reusable immediately.

- The flag records WHOSE words they are: a row seeded by an operator or a tool
  (`addDynamic` without `unreviewed`) is trusted and `reviewed = 1`; only the LLM
  path passes the flag. That is why 47 existing seeds did not need updating, and
  why an operator writing a variant is not asked to approve her own sentence.
- The column DEFAULT is 1 for exactly one reason: every row that existed before
  the gate was already serving, and silently emptying the recall bank on deploy
  is a behaviour change no review covers. New model rows set 0 explicitly.
- `retrievePlaceTemplate` is gated on the SAME flag: a `{place}` template is a
  sentence another client will read (rendered for a different place), so an
  unreviewed row may not offer one. Pinned in
  `tests/dynamic-review-gate.test.ts` and `tests/dynamic-fallback.test.ts`.

### Phase 7 — "free" is measured, never asserted

`npm run exam:offline` replays the corpus turns plus the everyday battery through
the REAL handler with a brain that fails on every call (429), each turn in a
fresh session, and prints: code share, bank share, **LLM calls per 100 turns**,
silent turns, audit coverage, lanes per 100. `--strict` fails the run when silent
> 5% or code+bank < 80%. The classification is honest by construction: a
`dynamic-recall` row counts as BANK (a human approved it), and a served reply
with no `source` counts as a MISS, never as code.

### Phase 8 — the three drills the suite was missing

`tests/release-gate.test.ts` drives the real handler under the conditions the
appliance actually meets:

1. **Parallel chats.** Two chats interleaved: services, areas and budgets stay
   per session, fee rungs are per session, and each `lastTurn` carries its OWN
   text — the per-turn context (not an instance field) is what makes that true.
2. **Degraded feed.** The feed throws. The client still receives a sentence, no
   EB/price/area is invented, and the turn is audited.
   **This drill found a real defect and it is fixed:** a feed failure inside the
   mention binder threw out of `processTurn`, and `enqueue`'s catch only logged
   `[pipeline] …` — the client got SILENCE and the turn left no record.
   `processMessage` now catches a failed turn and serves `FEED_UNAVAILABLE_LINE`
   through `serveOutage` (only when the turn produced no reply), so a failure is
   an outage with an honest sentence, never an empty chat.
3. **Restart / rollback.** A mid-funnel session (state, service, area, budget,
   flat, fee rungs, audit) is read back by a NEW `SessionStore` over the same
   SQLite file; a session that is not in the file starts at rung zero with no
   flat, instead of pretending progress that a restart lost.

## 6. Data and environment

- THE DAY FILES ARE FIELD EVIDENCE, AND A TEST RUN MUST NOT TOUCH THEM.
  `src/store/routeDrift.ts` AND its sibling `src/store/placeMisses.ts` default to
  `data/` for the app and to a per-process OS temp dir when `node:test` marks the
  worker (`NODE_TEST_CONTEXT`), so `npm test` / `test:c` / the replay benches
  never append to `data/`. The pty check drives the SHIPPED entry point out of a
  temp cwd, and that cwd alone used to be the whole isolation — an accident, not
  a rule. `LINA_DATA_DIR` makes it a CONTRACT: both stores resolve
  explicit `LINA_DATA_DIR` → `NODE_TEST_CONTEXT` temp dir → `cwd/data`, and
  `scripts/tui-pty-funnel.ts` sets it to the harness's own `data/` (measured:
  a full pty run leaves the operator's day files at the same row count; the
  writer of the live rows is the running app, `tsx src/tui/run.ts`, not a
  harness). Before
  that, every test that drove `InboundHandler` without `setRouteDriftDir` wrote
  its harness turns there (`invest-cyr`, `closing-digress`, `negated-agree-e2e`
  in the day files) and `scripts/route-gap-audit.ts` counted fixtures as a field
  backlog — the "69 unmirrored turns a day" on `PRICE_EVAL_EXPENSIVE_UNWIRED`
  were three test sentences. `tests/price-eval-residual.test.ts` pins the
  isolation.
- THE PLACE-MISS DIGEST HAS THREE LANES, AND BOTH TOOLS MUST AGREE ON THEM.
  `data/place-misses-*.jsonl` records every candidate the place-wish extractor
  produced, so ~82% of the HISTORICAL corpus is INTENT VOCABULARY, not a missing
  place (`EDNA`, `SAKAM DA IZNAJMAM STAN`, `KOLKU MU E KIRIJATA`). One row per
  gap and the lane split live in `src/store/placeMisses.ts`
  (`placeMissKey`/`groupPlaceMisses`/`looksPlaceShaped`/`looksLikeProbeName`)
  and BOTH readers use them — `scripts/route-gap-audit.ts` (the digest) and
  `scripts/place-misses.ts` (the paste-ready alias suggestions). A second copy
  of the fold is how two reports start disagreeing about the same corpus, and
  an alias generated for «EDNA» is that same bug with a commit behind it. The
  shape rule is REPORT-SIDE ONLY — no lane may ever read it. Fold: case, script
  (`toCyrillic`), punctuation, spacing. Not folded: spelling — `soundKey`
  already absorbs a misspelling at resolution time, so a verbatim repeat is a
  missing POI, and the bare adjective stays its own row. Pinned in
  `tests/place-misses.test.ts`.
  THE RECORDER REFUSES A ROW THAT NAMES NOTHING. The report side can label
  noise, but the file still grew by ~18k such rows, so `recordPlaceMiss` now
  drops a row whose EVERY word is request/quantity vocabulary, and drops probe
  rows. The guard is the CONSERVATIVE half of `looksPlaceShaped` on purpose: a
  mixed phrase («MADJAR MAALO SO DVE») is still written, because the place in it
  is a real alias to learn (the map spells it «Маџир Маало») — losing a gap is
  worse than one noisy row.
  …AND THE HEAD WORD DECIDES WHAT A NAME IS (the 2026-12-03 audit). The guard
  above only asked "is EVERY word request vocabulary?", so the client's
  GRAMMAR still ranked as a map gap: 33 of the 74 "names the map does not know"
  were «KAJ» (141 turns), «ЗДРАВО» (39, which the fuzzy lookup bound to the bar
  «Bidi Zdrav»), «SEGA»/«SEGA NEKOJ» (35/25, from the extractor's «до» opener
  reading «PRV PAT DO SEGA …» as a place tail), «AKO SI CELOSNO POSVETENA» (26),
  «DUKJAN»/«APARTMAN» (10/5 — the client's CATEGORY) — 467 of the list's 754
  turns. ONE predicate now answers it for all three readers
  (`lexicon/place.ts: looksLikePlaceName`): a `/command` is not a place; the
  OPENERS are peeled (`кај`, `до`, `во близина на` — an opener INTRODUCES a
  name, so «КАЈ БИСЕР АЕРОДРОМ» is «БИСЕР АЕРОДРОМ»); the FIRST word must be
  able to head a name (function words, ask/see/want verbs, greetings, question
  words, time adverbs, quantifiers never do — EXACT match only, so «Дојранска»
  and «Солид» survive); a bare PROPERTY noun is the category the funnel asks
  about, not a name; and a needle that is all ask grammar names nothing. A POI
  CLASS noun is deliberately NOT in that last rule («амбасадата») —
  `placeTypesFromNoun` exists to read a destination named by its type.
  The readers: `resolvePlace` (may this needle be offered to the map at all? —
  it returns undefined WITHOUT recording, because a guess that failed is not a
  map gap), `recordPlaceMiss`/`namesNoPlace` (may it be written?) and
  `looksPlaceShaped` (which lane?). The vocabulary moved here too, so the
  extractor, the recorder and the digest cannot disagree: `PLACE_ASK_WORDS`
  (was `LIST_CLAUSE_WORD`) and `PLACE_REQUEST_WORDS` (re-exported by the store
  as `PLACE_MISS_INTENT_WORDS`). One-sided on purpose: a mixed phrase keeps its
  name («ДИМИТАР МИЛАДИНОВ СЕГА», «MADJAR MAALO SO DVE»). Pinned in
  `tests/place-miss-intent-not-a-name.test.ts` against the corpus's own rows
  (removing the rule re-writes «SEGA | SEGA NEKOJ | SEGA NEKOJ MI | SEGA NEKOJ
  MI BAA» for the one field line).
  THERE IS A PROBE LANE, NOT A GAP. The sweeps write `NEPOSTOECHKO MESTO XYZ`
  on purpose (`непостоечко` = "nonexistent"); 125 such rows sat in the map-gap
  list. `PLACE_MISS_PROBE_WORDS`/`looksLikeProbeName` put them in their own
  count in both tools.
  A NAME THE MAP BINDS **TODAY** IS HISTORY, NOT A GAP. A miss row says a turn
  failed on that day; the audit must ask today's map before calling it unknown,
  or `центар`/`скопје север` (both NASELBAS — see §4g) rank beside
  `црногорска амбасада` forever. ONE call answers it for both tools:
  `OfflineMapStore.todayBinding()` — the RESOLVER's own answer (with the
  extractor's opener stripped: «KAJ SKOPJE SEVER»), plus the coverage guard
  `mapNameCoversClientWords` on the row it chose. Not "any row that happens to
  cover": «KARPOS» also covers «Карпош 3», and reporting the mall as the target
  of an area name is the same class of lie as the gap itself. Not a bare
  `findPoiByName` hit either, which always answers: it read «амбасадата» as
  «Паркинг на амбасадата на САД».
  THE COVERAGE GUARD FOLDS LIKE THE RESOLVER (every client word in the row, and
  the row OPENS with one — or with a separator-declared alias tail, «Управа за
  јавни приходи - УЈП»): the word fold is `canonicalWordKey` — the handler's own
  key — not `toCyrillic` and not the phonetic keys, or a name that RESOLVES is
  reported as a gap forever («KARPOS» → «Карпош», «БРОЗ КАФЕ» → «Broz Cafe»:
  the sound skeleton folds кафе/kafe/cafe onto one key, the phonetic one does
  not);
  the head words lose a leading filler/opener («PA AERODROM», «KAJ …») because
  that word is not part of the name; and a bare tail is NOT an alias — «тобако
  РАМПА» is a kiosk named after the area. For an alias PROPOSAL the looser
  `mapNameOpensWithClientWord` may be used, never a one-slip guess: the patch
  used to re-parse suggestion STRINGS and emitted
  `[/KAJ SKOPJE SEVER/iu, 'СВР Скопје - ЕИК']` — a police station as an alias
  for a neighbourhood. Suggestions are typed (`Suggestion`) so a hint can never
  become a write.
  ONE NAME IS ONE FINDING. The group key carries the refused row as well (two
  different findings), so «ујп» sat in two groups and the digest counted it on
  BOTH sides of the ledger. Every count and every JSON lane dedupes by
  `distinctPlaceMissNames` (busiest group per name) and must add up to the
  header; the operator CLI re-derived the grouping itself and reported the same
  279 groups as 273 vs 278 distinct names — it now calls `groupPlaceMisses` too.
  THE INTENT LIST IS DATA, AND A LIVE REPLAY KEEPS EXTENDING IT
  (`PLACE_MISS_INTENT_WORDS`): the answer/discourse frame («МОЖЕ», «СЛИЧНО»,
  «ПОЗНАТО», «БРОЈОТ», «HMMM INTERESNO»), a time clause («PRED NEKOE VREME»),
  and a criterion or conjunction appended to an area («CENTAR . SPALNI»,
  «капитол и бисер» — TWO places, which can never bind as one). Add the word
  when the replay shows it; on the 2026-11-16 corpus the place-shaped list fell
  from 48 names to 3, and all three then turned out to be fold or lane bugs.
  EVERY UNKNOWN SHOWS THE LINE THAT PRODUCED IT (`PlaceMiss.said`): a phrase
  cannot be triaged alone — «зулуфтар» ranked as the top map gap for three
  weeks and was a HARNESS FIXTURE (`tests/leptokarija-anchored.ts` asks «VO KOJA
  NASELBA E ZULUFTAR»; its runs predate the temp-dir seam), while «БРОЗ КАФЕ»
  and «МАЃАР» were places the map already held. The handler records the message
  it is answering (`resolvePlace(name, said)` — never a stored anchor, which has
  no line any more), the digest prints it, and a row without one says «not
  captured» rather than guessing. That is how the next three-week "gap" is
  answered in one reading instead of a probe script.
  A DATA-DIR SEAM IS READ AT WRITE TIME, NEVER AT IMPORT. A script's
  `process.env.LINA_DATA_DIR = …` runs AFTER its hoisted imports, so an
  import-time capture sent probe rows into the LIVE day files (three rows in
  `place-misses-2026-11-16.jsonl`; `routeDrift.ts` has the same shape).
  `setPlaceMissDir`/`setRouteDriftDir` remain the explicit override;
  `clearPlaceMissDirOverride`/`clearRouteDriftDirOverride` return to the env.
- A `K(...)` REGISTRY ROW IS A MARKER, NOT BACKLOG, AND THE AUDIT MUST SAY SO.
  Markers (`PRICE_EVAL_EXPENSIVE_UNWIRED`, `CHAIN_READY`, `EXIT_CHECK_REPEAT`)
  log and fall through; `routeLog` refuses to write a drift row for one, so a
  marker tag in a day file was written BEFORE the marker rule and is history.
  `tagStatus(tag, producible)` in `src/handlers/router.ts` is the one
  classification (mirrored / residual / pending / unlisted / history) used by
  the audit, and `mirroredPct` divides by mirrored+pending only: a residual or a
  retired tag was never a prediction the mirror could get right or wrong.
- Secrets live in `~/.lina/lina.env` (mode 600), never in the repo; a `.env` in
  CWD trips a Node-18 loader bug. `lina.env.example` documents every key.
- `src/config.ts` loads that ONE file (`dotenv.config` with an absolute path) on
  every entry point, whatever the cwd; real process env (pm2/systemd) wins over
  it. So a rule that greps this repo for `.env`/`GROQ_API_KEY` proves NOTHING
  about whether the keys exist — if a report says "no LLM keys", verify with
  `npm run llm:live-check:fast` and `grep -c '^GROQ_API_KEY=' ~/.lina/lina.env`,
  not by listing the project directory.
- The TUI's brain chooser has four modes — `hybrid` (default: Gemini pool →
  Groq), `gemini` (the rotating pool only), `groq` (Groq only), `free` (no LLM
  for known answers; novelty still escalates to the real boot brain). `/status`
  must show `config: …/lina.env (loaded)` and `llm: gemini=N keys, groq=yes`;
  when it shows a key count of 0 the process env is wrong, not the code.
- The offline map DB resolves through the `src/geo` symlink (`canonicalPoisDb`),
  so the answer follows the geo code, not the cwd. A stale copy in `data/` was a
  silent landmark-quality bug once — do not reintroduce one.
- Long copy, prices and counts are data: quota numbers, fees and the commission
  tier live in the bank/constraints, never hardcoded in a handler.
- THE BRAIN FLOWS DOWN FROM THE WORKSTATION. `data/tui.db` is AUTHORED here
  (the TUI edits it, the owner reviews it); the worker and the standby are
  consumers. Push it with `npm run atoms:deploy -- --with-db` and
  `npm run t60:deploy -- --with-db`. Both take a `sqlite3 .backup` snapshot (a
  `cp` of a WAL database silently drops the newest learned sentences), install
  only while no bot holds the old file, and verify the installed sha256 — an
  install that matched nothing once still reported healthy because the row
  counts were equal, so counts are not proof, the sha is. What an atom LEARNED
  still never flows up on its own: `collect-atoms.sh` pulls it for review, and
  `--with-db` refuses to overwrite an atom that is ahead of the snapshot unless
  `--force-db` says so on purpose.
- **THE APPLIANCE RUNS NODE 16 ON A 32-BIT ATOM — CODE FOR THAT, NOT FOR THIS
  MACHINE.** The dev box and CI here are newer (18/64-bit), so a green
  `npm test` proves nothing about the box that answers clients. `package.json`
  keeps `engines.node >= 16.20.0`; never raise it to buy an API, and never add
  a dependency without checking its own `engines` (a Node-18 package is not
  installable on the appliance).
  - No API newer than Node 16.20: `structuredClone` (17), global `fetch` (18),
    `Array.prototype.findLast`/`findLastIndex` (18), `Object.hasOwn` and
    `Error.cause` (16.9 — fine, but do not assume 16.0), `AbortSignal.timeout`
    (17.3), `Array.fromAsync`. `Array.prototype.at`/`String.prototype.at` are
    16.6+, so they are allowed — read the minor version before leaning on one.
    When a helper is missing, write the plain loop; a polyfill added for one
    call site is how a second dialect of the codebase starts.
  - The 32-bit address space is the other half: 2 GB of heap, and a V8 heap
    that dies at ~1.4–1.6 GB with real field data. Every feed read, sort and
    batch must stay streaming or per-row — never materialise a second full copy
    of the properties table (or of a day file) to sort/filter it.
  - `tsc` targets what `target` says, not what Node can run: `--noEmit` passes
    while the runtime still lacks the method. Verify a release on the box (or
    with `npx -p node@16 node dist/index.js`) before calling it deployed.

## 4o. THE BATCH IS COMPARED, NEVER RE-SERVED (the [09:41]–[09:51] batch)

Over ONE pair of cards (EB 91, ad «Маџар Маало»; EB 74, ad «Дебар Маало») the
client asked three questions and got the same pair back twice:

- **«KOJ OD NIV E VO MADJAR MAALO?» IS A COMPARISON.** No lane owned a question
  that DISCRIMINATES the offered rows by place, so the recall path read the place
  as a new search and re-served both. `detectWhichOfBatchPlace` (data/properties)
  is the ONE detector: which-word + batch reference (`od niv/ovie/tie`) + a place
  phrase — a bare search («koj stan e vo centar?») and a nearest-ask are excluded
  by construction. The answer is PER ROW from each row's OWN words: the flat that
  IS there is named (and becomes `slots.propertyId`), every other row is said
  where it really stands via `adArea(p)` — the area the ad itself names, never the
  feed's municipality. This matters because «Маџар Маало» canonicalises to
  «Центар», and `inArea`'s naselba leg would then match EVERY Центар row.
  `isAdDefinedArea` decides which of the two legs is honest.
- **A SINGULAR DISTANCE ASK IS ABOUT THE FLAT UNDER DISCUSSION.** «NA KOLKAVO
  RASTOJANIE **E** OD …» (one flat) after a two-card serve answered BOTH rows and
  stamped the nearest onto the slots, so the discussed flat lost its anchor. The
  batch arm is now gated by `distanceAskIsPlural` — the PLURAL form
  («… **SE** OD …», «dvata/ovie») keeps the per-row comparison, the singular one
  falls through to the single-flat arm, which NAMES the EB when several cards
  have been shown.
- **THE COMMISSION ASK IS NEVER A FUNNEL POSITION.** «KOLKU VI E PROVIZIJATA ?»
  in `property_locate` was skipped by the state gate and the cards were served
  again. `SIMPLE_DETECTORS`'s PROVISION_ASK row now allows EVERY client-side
  state — and the ROUTING_ORDER mirror carries the executor's own list, because a
  narrower gate there predicts FALLTHROUGH for a turn the lane really serves.
Pins: `tests/capture-0941-batch.test.ts`, `tests/route-coverage.test.ts`.

## 4p. THE SUBJECT IS THE FLAT THE CLIENT NAMED, AND ITS OWN AREA IS NEVER A LANDMARK (the [09:03]–[09:12] burst)

```
[09:11] na kolkavo rastojanie e 84 od crnogorska ambasada ?
[09:11] ЛИНА: Црногорска Амбасада се наоѓа на 140 метри … од недвижноста со
                Евидентен број 84 што ја разгледуваме (во Центар).        ✔
[09:12] moram da znam kaj se naogja za da odlucam da go posetam
[09:12] ЛИНА: Евидентен број 85 се наоѓа во близина на Градинка «Буба Мара 1»
                https://maps.google.com/?q=41.98410,21.47862             ✘
```

- **A PURPOSE CLAUSE IS NOT A PLACE.** «za da odlucam da go posetam» (why he
  wants to know) was read as the place name, so the where-is lane never reached
  its generic branch and the junk place fell into the "unknown place → last
  card" fallback. `detectWhereIs` cuts a bare «да/da» (with or without «за/za»)
  clause after the line scope (`PURPOSE_CLAUSE_RE`), and names that merely begin
  with the syllables (Даут пашин амам, Даме Груев) survive the lookahead.
- **ONE SUBJECT CHAIN, EVERY BRANCH.** A flat the client NAMED outranks the
  batch tail: named EB (this message or the last 3 user messages) → `askedEb` →
  `propertyId` → last card PRESENTED → `interestedPropertyId`, applied by ONE
  closure (`subjectOf`) in the WHERE_IS lane for the generic branch AND the
  place-miss fallbacks. Two branches with two fallbacks is how «go posetam»
  became EB 85 after the client had written 84 three times.
- **A NEIGHBOURHOOD THE CARD ALREADY NAMES IS NOT A LANDMARK.** «Станот под
  Евидентен број 82 е трисобен стан во Аеродром. … Се наоѓа на 490 m од
  Аеродром.» is a tautology measured to the district centroid — the same family
  as «890 m од Скопје» (the city-not-a-landmark rule, `tests/city-not-a-landmark.test.ts`). `buildPropertyCard` drops an
  anchor (and a first landmark) whose name resolves to the row's own `location`,
  marker- and case-proof («Аеродром (општина)»). A CROSS-place distance stays:
  «290 m од Буњаковец» for a flat in Центар is real information.
- **THE DISTANCE IS DROPPED FOR THE AREA THE CARD ITSELF SITS IN.** Equality on
  `location` alone missed the nested case: a flat in Ново Лисиче measured «830 m
  од Аеродром», the municipality it belongs to. The rule is ONE function,
  `anchorIsOwnArea` in `src/llm/ownArea.ts`, because TWO serve sites build
  anchors: the handler's pair/place queues (which mark what they store in the
  session) and the responder's LLM-less fallback (which pins the session anchor
  itself — its place resolver therefore carries the map row's `type`, not just
  its coordinates). Only a RESIDENTIAL AREA anchor can swallow a distance
  (`isSettlementType`): the map stores settlements as POINTS, so containment is
  a point-to-point test, never an invented polygon, and a facility anchor
  (ТЦ Џевахир, a school) always keeps its distance. THE ANCHOR MUST ALSO BE
  NEAR: `dAnchor <= OWN_AREA_RADIUS_M` (1,5 km) AND the row's own centre no
  farther than the anchor's. Without the radius, a flat in Центар lost its real
  «4,1 km од Аеродром» because Центар is *by definition* nearer Центар — every
  anchor farther away than the flat's own naselba counted as its district. The
  mark travels on the anchor object itself (`slots.pairAnchorOf`,
  `pairAlsoNearOf`) and `pairBatchMeta` must SPREAD it (`{ ...a, name }`) — a
  rebuilt `{ name, lat, lon }` silently dropped it and the card measured the
  district again.
- **THE NEAR-BY READ IS NOT BEHIND THE QUESTION GATE.** «sto ima vo negova
  blizina drugo?» is a genuine question, so the old `skipInterceptors` gate let
  it fall to the funnel, which served a flat from the stale place anchor. The
  NEARBY_ASK interceptor runs ungated (like the where-is lane) and reads the
  same `subjectOf` chain, and the router's WHERE_IS row no longer vetoes a
  nearby ask only when interceptors are skipped — the mirror predicts the lane
  the executor really runs (`tests/route-drift-day-replay.test.ts`).
- **DAY NAMES IN TESTS ARE DATA.** «ВТОРНИК ВО 14:00» is TODAY every Tuesday, so
  a "next day" scenario collapsed onto the first day (`tests/deferred-second-day.test.ts`,
  `tests/chain-gap-and-deferral.test.ts`). Derive the days as the next WORKING
  days (Mon–Fri, `isWeekendTerm`) and build the copy from them.

Pinned in `tests/discussed-subject-own-place.test.ts` (7 of its 9 cases fail
on the old code).

## 4r. Helpful mode: a remembered listing is ANSWERED with the listing, and a question family is a LEXICON

The owner's standing protocol, written down after the [06:46] capture so it does
not have to be repeated:

> When the client names a listing he has ALREADY SEEN — category, place, deal,
> price, size, "bese", "vidov", "na vasiot sajt" — she gives him THAT listing
> back. She never answers a recollection with the new-search questionnaire
> («колку спални соби… кој е максималниот буџет»).

The lane is `SEEN_LISTING_RECALL` (inbound.ts, the `0-c)` block). Its rules:

1. **The trigger is the INTENT, not a memory field.** It used to require a
   remembered price or size, so «имавте куќа во Скопје Север на продажба» — a
   complete description — fell out of the lane into the discovery grill. A
   recall scoped by an AREA owns the turn outright; size and price only refine
   the serve (a LANDMARK anchor keeps the place lane — see the anchor rule
   below).
2. **The deal is answered from the feed when the feed knows it — inside the
   lane.** If every match at that anchor is one service, adopt it and serve;
   outside a lane that has already claimed the turn, never write a criterion
   the client did not state (`slots.service` stays undefined — the [11:29]/СЈО
   pins). Only a genuinely two-deal pool earns «продажба или изнајмување?».
3. **A recall outranks a property DESCRIPTION — when it can serve it.**
   `detectPropertyDescription()` reads «куќа …» as the client's own listing and
   runs the locate-specs ask, so an AREA-anchored recall vetoes it; a
   LANDMARK-anchored one («имавте една гарсоњера кај Црногорска амбасада?»)
   must leave the turn to the place lane, whose answer is the availability of
   the one row standing there (the [11:29] cold pin). A blanket veto here cost
   exactly that turn.
4. **One match is one listing.** A plural lead («имам недвижности што
   одговараат») over a single card buries the fact that this IS the house he saw.

**A WIDER LEXICON MUST NOT SWALLOW A LANE THAT ANSWERS BETTER.** Widening the
recall trigger broke ten pinned turns in one run; the narrowing below is the
rule (each line is a test):

- **The ANCHOR decides which lane owns a price-less recall.** `кај/до/близу`
  (or «таму») names a POINT: the place lane ranks the rows there, probes the
  price («по која цена беше») and binds the single match for the availability
  turn. A bare «во + area» names a district no other lane reads — that is the
  shape the recall lane serves. `this.landmarkAnchoredClause()` is the ONE
  predicate (three consumers: the one-place reading, the description
  precedence, and the recall gate).
- **«имавте» alone is not a recollection.** A category with no unit and no
  MEMORY marker (`беше/имаше/bese/imase`) is the stock question about a place.
- **A sighting verb owns its DIRECT object.** «видов к‹уќа›» is a recall;
  «go gledav OGLASOT ZA stan vo karpos» is the number-first locate funnel (the
  flat is the ad's subject, not the verb's object).
- **«уште активен?» needs the AD noun** (`оглас/oglas`) to be a recall; the same
  question about the batch on the table belongs to the availability lane.

**THE LEXICON RULE (applies to every detector, not just this one):** a question
family is a LIST of wordings, never one sentence. When a fix recognises a
wording, the same commit must enumerate its siblings — every past tense
(`имавте/имаше/имавме/беше/bese/imase`), every sighting verb
(`видов/видев/гледав/најдов/vidov/gledav`), every word order, both scripts, both
the unit-ful and the unit-less form, and the follow-up half («уште ли стои
огласот», «дали е се уште активен», «seuste aktivna»). Inflect the stems
(`\p{L}*`), never the bare nominative — §4b-2. And ship the SWEEP: a test that
drives the real handler for every variant and names the one that regressed
(`tests/field-0646-recall-variants.test.ts`). A fix that pins a single sentence
is not a fix, and a lane whose trigger is narrower than the intent silently
donates the turn to a generic lane that always has something fluent to say —
which is invisible in the transcript and in the log.

## 4t. A TYPE IS A CATEGORY, NOT A PRICE BAND (the [18:51] and [23:26] captures)

The client asked for a HOUSE he had seen; the batch served a гарсоњера 24 м², a
двособен and a house — every category in that part of town. The owner's rule is
one sentence: **once a type is chosen, only that type may be served, until the
client asks for another.** The type therefore lives in the SESSION
(`namedCategory` / `rememberCategory` / `categoryPredicate` / `categoryLock`) and
is installed on the data service for the turn, so `candidates()`,
`closestMatches()` and every lane that builds its own batch inherit it.

- THE MESSAGE'S OWN CATEGORY LANDS FIRST — ONLY FOR A RECALL. A client who
  types «една кућа за издавање … дали се издава уште тоа?» in one message
  declared the type and asked the question together. A SEARCH is not a recall
  (the [02:16] order): its turn still owes the м²/price questions, so its type is
  applied by `applySlots` and locks from the NEXT turn. Pinned in
  `tests/house-type-lock.test.ts`.
- TWO CATEGORIES IN ONE MESSAGE IS A UNION, NEVER A CHOICE (the [22:26]
  contract, `tests/capture-2226-bunjakovec.test.ts`): «гарсоњера … ИЛИ КУЌА»
  is two pools served together, not a question back to the client.
- THE MARKET NAMED IN THE SAME MESSAGE LANDS TOO (`slots.service`, clearing
  `serviceInferred`/`bothServices`).
- THE LOCK FOLLOWS A MID-TURN PIVOT. The lock is installed at the TURN BOUNDARY
  from the slots as they were, and the release block may change the category
  during the turn (a bedroom/sqm pivot retires the studio ask). The re-search then
  runs under the OLD lock and excludes exactly the rows the pivot asked for —
  «а со една спална нешто» was answered «нема двособни» while the city had three.
  Re-derive it (`setTypeLock(categoryLock(session))`) before the re-search; the
  [23:26] replay in `tests/stuck.test.ts` pins both halves (release the area,
  and the pivot's new category must be servable).
- A NEW ASK OWES ITS CRITERIA FIRST (the [03:52] V16K11 capture): «SAKAM DA
  IZNAJMAM DUKJAN VO BLIZINA NA BUNJAKOVEC ILI CITI MOL» stated a WISH and
  named a place, so the anchored-ENTRY serve (place named into an empty chat)
  answered it with a pair and the seen-property closer — «Дали некој од овие е
  тој што го видовте?» asked of a client who had seen nothing. The owner's rule:
  м² and price FIRST, then the pair, then the next pair. The serve stands down
  while `missingCriteriaAsk()` still returns a question (`detectCriteriaStatement`
  reads the wish — its type list carries the colloquial business nouns
  дукјан/дукан/lokal, or «сакам dukjan» never looked like a requirements
  statement at all). A STOCK ask («ИМАТЕ ОБЈАВЕНО ЕДНА КУЌА … КАЈ ОЛИМПИКО»,
  the [11:07] capture) keeps its immediate serve AND its seen-property closer —
  that client is asking about a listing we published. Both legs pinned in
  `tests/capture-0352-new-ask.test.ts` (and the [11:07] leg in
  `tests/locate-landmark.test.ts`).
- NO ABSENCE CLAIM OVER A CARD THAT STANDS NEARBY (the [03:52] follow-up):
  a place is called empty only when the nearest card really is elsewhere (the
  ТЦ Џевахир case, 4,5 km — that sentence keeps its exact wording and its pin).
  Inside the `PAIR_NEAR_BAND_M` band (2 km, twice the honest walk ring) the
  `pairBatchMeta` lead names the MEASURED distance instead — «Најблиску до X
  имам на 1,2 km:» — because «Околу X во моментов немам ништо» followed by a
  card 1,2 km away reads as «we have nothing around X» while we are serving it.
  Pinned in `tests/place-pairs.test.ts` (fails on the old text).
- THE LINE IS THE ASK, NEVER THE PLACE. The anchored-entry serve stands down
  for a message that is an ACQUISITION WISH (`detectAcquisitionWish`: сакам /
  барам / ми треба / купувам / изнајмувам, with the negated span stripped) while
  `missingCriteriaAsk()` still owes something — in EVERY category (flat, house,
  plot, studio), not only business. It keeps its immediate serve, and its
  seen-property closer, for a message about a listing the client already knows
  (`detectPublishedListingAsk`: објавено / на сајт / ми покажавте / «имате … кај»
  / the past-tense memory «… ОКОЛУ 400 ЕВРА БЕШЕ»). A search that arrives with
  its criteria is served at once but closes with the OFFER question
  (`buildSearchMatchCards`: PRESENTATION_CLOSERS, singular
  PROPERTY_QUERY_CLOSERS for one card) — never «што го видовте?» plus the
  Евидентен број invite.
- A ГАРСОЊЕРА IS A STUDIO, NOT «any flat». The old arm
  (`!house && !business && !plac`) let a трисобен ride in beside the гapсоњера
  and a recall of one came back «која од двете е таа?» (the [04:04] capture,
  `tests/fixtures/transcripts/0404-embasada-prodva.txt`). The identity is the
  PROPERTY layer's own — `isSmallUnit`: the feed `studio` flag, «гарсоњер» in
  the ad, or a unit ≤ 35 м² (a row imported before the flag is still a studio; a
  трисобен never is). `isStudio` (mentionResolve) is the mention scorer's reading
  of the same identity. **A serve lock must never be narrower than the pool it
  filters** — narrowing this arm to the flag alone dead-ended legacy studios in
  «нема гарсоњери». Positive pin: `tests/house-type-lock.test.ts`.

## 4j. A STOCK QUESTION IS ANSWERED, NEVER BILLED (the live V16K11 chat)

The first real Viber conversation (2026-11-25, `V16K11`) ran:

```
klient: mi treba stan pod kirija / centar
klient: dvosoben ili kukja moze do 300 evra
LINA:   <куќата EB 50 only — no flat, and «следниве опции» in the plural>
klient: stance nema?                  ← «isn't there a flat?»
LINA:   Посетата е за куќата со Евидентен број 50 … 300 денари … согласувате?   ← the fee
```

Two rules came out of it, both class-level:

- **THE EITHER/OR IS A UNION.** «стан или куќа», «за живеење», and the room
  adjective with the либо connective («dvosoben ili kukja») are `residential`:
  the pool is both RESIDENTIAL types (`poolHouse` → `'both'`), ranked by the
  money and the place. A room adjective is a ROOM COUNT, not a type noun —
  without the union read only the house word survived, the pool ran
  houses-only, and the flat the client named first was never a candidate.
  Guards, all pinned in `tests/stock-absence-ask.test.ts`:
  - a LATER single type retires the union (the same message's own house word
    must not — `applySlots` retired `residential` on `ev.house` in the same
    breath it armed it);
  - `dvosoбna kukja` (no connective) stays a house;
  - the CRITERIA-TYPE GUARD (apartment-shaped searches never serve a house)
    stands down for `residential`, or the union's own pool is emptied.
- **A STOCK QUESTION IS NOT A PICK.** `detectStockAbsenceAsk` — a TYPE noun in
  an existence frame («има ли / дали има / нема ли / имате ли»), asked as a
  question (a `?` or the `ли/li` particle) — owns the turn. It answers what the
  asked type has under the client's own criteria, and when it has none, says
  «…немам» and names the closest honest option plus the card already on the
  table. It NEVER discloses the fee, never burns a rung (a question about the
  goods is not fee resistance) and never lets the classifier read it as a
  choice of whatever was served (the live turn quoted a viewing for a flat the
  client had asked about). Standing down: dismissives («nema veze»), statements
  of correction («nema stan, sakam kukja»), where-is, and the caught
  contradiction lane (`detectStockContradiction`). A гарсоњера ask is a STUDIO
  answer (`isSmallUnit`), never a двособен.

### A RELEASED CRITERION LEAVES ITS SLOT — and a money objection is answered where it lands

The 2026-11-26 live V16K11 replay (the real chat, turn by turn, against the
shipped build) found four more members of the §4c family. All are pinned:

- **THE WAIVER KNOWS THE DEGREE ADVERB.** «spalnite ne se **tolku** bitni» is a
  size waiver — the client had answered «dvosoben» and then released the rooms.
  `buildSizeWaivedSlots` knew «nebitni se spalnite» / «spalnite ne se bitni» but
  not one adverb («толку/многу/повеќе/посебо/превише/баш»), so nothing was
  recorded, and the funnel asked for bedrooms again. The plural adjectives
  («vazni», «bitni») are entries of their own — the singular-only list missed
  every noun-in-plural sentence.
- **A WAIVER IS NOT A «SHOW ME».** The same words sat in `SEE_OFFERS_RE`, and
  that lane's `!detectSeeOffers` veto then blocked the new-criteria path, so the
  release fell through to the exhausted line. The waiver family owns those
  words; the show-me lane does not.
- **THE RELEASE MUST CLEAR THE STORED CRITERION.** Arming `sizeWaived` while
  `slots.bedrooms` stayed 2 kept the pool filtered on the very criterion the
  client dropped (the same single house, then «ги исцрпивме»). The arming turn
  clears `bedrooms`/ranges and the ladder key — only when the same message did
  not name a size again, and only on the turn that ARMS it (a ladder walk like
  «DRUGO» must never clear it).
- **A MONEY OBJECTION MID-FUNNEL IS ANSWERED, NOT PIVOTED.** «ne sakam da
  plakjam za otvaranje na stan» in DISCOVERY was classified REJECTED and
  answered «Кажете ми што барате — куќа, деловен простор или нешто друго?».
  The order is the [09:0x] contract: until the fee was DISCLOSED the client is
  owed the explanation (`fee.why`, no rung, funnel keeps its state) —
  `midFunnelFeeObjection` in both the fast and the FSM leg; the ladder owns
  every nag after that. A REQUEST is never a denial: «moze i drugi opcii» is a
  more-options ask (`OTHER_OPTION_NOUN_RE`) and never a direction pivot.
- **WHO PAYS THE AGENCY IS ITS OWN ANSWER.** «kako nemam provizija? koj ve
  plakja vas?» was answered with the buyer's lawyer/notary/tax list — the one
  thing he did not ask. `detectProvisionAgencyWho` + `provisionWhoKey` (ONE
  resolver for the three sites that used to carry their own ternary) serve
  `provision.who.agency.buy/.rent/.both`: the owner pays on a sale (buyer 0%),
  the tenant pays the rent commission (50% under 1.000 €, one month at 1.000 €+,
  the only sanctioned figures). The lawyer/notary/tax questions keep
  `provision.who.buy/.rent/.danok.buy`.
- **«A KADE IMA?» IS THE SHORT «ВО КОЈА НАСЕЛБА ИМА?».** After the exhausted
  line the client asks WHERE there is stock; only the long shape matched
  `detectWhichAreaHas`, so the short one repeated the dead end. `WHERE_HAS_RE`
  (end-anchored — «kade ima park?» names something else and stays out) owns it,
  and the [19:46] lane answers with the areas that hold the stock.
- **A BATCH ON THE TABLE IS NEVER AN EMPTY SYSTEM.** A size-waived search
  carries no room tier, so `servedTierHere/servedEver` read «nothing of this
  category was ever shown» and the turn said «Моментално во системот нема
  станови до 300 евра во Центар» with two Центар cards on the screen. A flat
  card carries a room count, so any tier served means flats were served;
  `systemHoldsNothing` is the ONE reader for both call sites.

- **THE OWNER'S INTERNAL NOTE NEVER REACHES THE CLIENT.** An ad description
  carried «35.000 чисти бара 2%» and the card read it out verbatim
  («Во описот е наведено: …»). `OWNER_NOTE_RE` in `conversationalDetails` drops
  those sentences (amount + «чисти», «бара N%», «N% провизија», the announcing
  meta clause) and keeps the property's real facts beside them.

- **THE TRANSCRIPT OUTLIVES THE SESSION.** `sessions` is ONE row per chat and
  the idle sweeper deletes it — a restart left the live conversation
  unreviewable (the operator could not be shown the chat they asked for). Every
  turn is now appended to `chat_log` from `closeTurn` (the same audit `sendRaw`
  feeds: the text actually sent), 120-day retention,
  `npx tsx scripts/chat-dump.ts <chatId>` prints it. **Each row also carries the
  turn's duration** (`ms`, added to an existing table with `ALTER TABLE` so an
  appliance's turns are kept): the operator's other complaint about the same
  chat was «she took 3–7 minutes per answer», and after a restart there was no
  evidence of WHICH turn was slow. The dump renders it beside the reply and
  marks anything over 5 s `⚠ БАВНО`. Tests:
  `tests/chat-transcript.test.ts`, `tests/size-waiver-release.test.ts`,
  `tests/owner-note-leak.test.ts`, and the added cases in
  `tests/capture-1946-which-area.test.ts` / `tests/fee-serve-routing.test.ts`.

### A place claim is grounded in the row, never in the model

A reply may name a landmark only if the property row carries it. The responder
seam cuts invented proximity claims deterministically (`PROXIMITY_CLAIM`,
`placeGrounding`, `groundPlaceClaims`, `PlaceClaimVeto`) — the EB 50 house in
Центар was given «во непосредна близина на Аеродромска Црква» by the LLM while
its row listed a pharmacy 94 m away; `tests/respond.test.ts`. The enrichment
gate refuses the same claim at the bank (`replyIsClean`: a capitalised place
name after a proximity frame is property-row data, not agency prose — «Вашиот»
exempt), `tests/enrichment-strict.test.ts`. So a poisoned answer is not banked,
and the one row that had slipped into the queue (853) was rejected as
`invented-place (landmark not in the property row)`.

### An answer to her own question is never praise — and nothing moves the funnel backward

Two defects in one live turn (V16K11, [10:23]–[10:25]):

```
[10:23] ЛИНА:  Дали би сакале да ги посетиме сите недвижности во ист ден,
              или да ги распоредиме во различни денови?
[10:25] КЛИЕНТ: ако може во ист ден би било супер
[10:25] ЛИНА:  Многу ми е мило што Ви се допадна токму оваа недвижност!
              Сакате ли да организирам средба…?          ← property.liked
```

- **THE ANSWER TO THE QUESTION SHE JUST ASKED IS THE SCHEDULING LANE'S.**
  «супер» is approval vocabulary, so the ENTHUSIASM fast lane claimed the turn
  and served the visit offer the arrangement had already passed. A day answer
  (`detectVisitDayChoice`) in any live arrangement state (`VISIT_WINDOW_STATES`)
  is now claimed before every informational lane: the choice is stored and the
  TERM is asked (`visitTermAsk`). `visitTermAsk` also refuses to ask the day
  question once a choice exists — a volunteered «ајде во ист ден» is the same
  answer, and the old `visitDayAsked` gate served the question after storing
  the choice.
- **NO LANE WRITES `closing` OVER A LATER STATE.** The same turn wrote
  `session.state = 'closing'` on `visit_scheduling`: the collected name/phone
  and the chosen flats stayed in the slots while the machine went back to the
  fee, and the next message was asked to agree to the fee a second time (the
  [10:26] replay). `PRE_ARRANGEMENT_STATES` is the only set a praise/enthusiasm
  turn may promote from (`idle/intent/discovery/property_locate/
  property_query/presentation/closing`); `contact_collection`,
  `visit_scheduling`, `owner_checking`, `time_confirm`, `pending`, `queued` are
  never demoted — a lane that wants to change them moves them FORWARD or leaves
  them alone.
- Tests: `tests/visit-day-plan.test.ts` («a day answer in a live arrangement is
  scheduled, not praised (state kept)», «a volunteered day choice is never
  followed by the day question»). Both fail before the fix: the first on
  `property.liked` and on `state === 'closing'`, the second on the day question
  coming back.
- **TEST COPY IS PINNED AS A STEM, NOT A WORD** (the same sweep): four
  assertions spelled the fee framing «симболичн», which is the short form
  (симболична/симболични) and never matches «симболичен» — the very wording the
  rent copy uses, so `tests/fee-serve-routing.test.ts` passed or failed on which
  bank variant was served. They are `/симболич\p{L}*/` now, and the positive one
  also accepts the verb «филтрираме» (same framing as the noun «филтер»).

## A set is answered for every member, and a comparison is arithmetic

The [09:14]–[09:27] V16K11 turns (one client, five defects). Each rule below is
pinned by `tests/capture-0924-v16k11.test.ts`, which drives the real handler:

- **EVERY NUMBER HE TYPES IS A MEMBER OF THE SET, INCLUDING THE GONE ONE.**
  «ДАЛИ УШТЕ ВИ СЕ ПРОДАВААТ 66 И 65 ?» — 66 was in the feed, 65 was not, so
  `namedPair` (feed-filtered) dropped to one, the plural lane's `rows.length >= 2`
  failed, and the turn answered ONE-flat availability. The set is read with the
  shared number grammar (`ebNumbersInText`), the rows that exist are answered
  from their own columns, and each missing number gets the bank's not-found line
  (first sentence only — the answer continues into the fee question). The
  evidence probe sets `availabilityPair` on two typed numbers for the same
  reason, or the mirror reports a drift on a correct serve.
- **A DEFINITE PLURAL IS THE SET ON THE TABLE.** «KOLKU SE PO KVADRAT
  STANOVIVE ?» answered one flat's rate (the focus module picks a single
  subject). When the message is a plural (`detectPluralFlatAsk`) and names no
  EB, the €/м² answer is ONE LINE PER FLAT on the table, each with its own
  price ÷ м².
- **A COMPARISON IS ARITHMETIC OVER THE ROWS HE CAN SEE.** «NAPRAJ MI SPOREDBA
  SO PONUDENITE PRETHODNO» reached the place ring and got «немам недвижност во
  близина на Сити Мол» — a stock search for a question about numbers already on
  screen. `detectComparisonRequest` reads the EXPLICIT command family (`споредб`,
  `спореди`, `сравни`, `пореди`) — deliberately narrower than `detectComparison`,
  whose comparative adjectives belong to the value-ranking lane («која е подобра
  вредност?» must not become a table diff) — and `buildTableComparison` serves
  price, м² and
  €/м² per shown flat, marks the best rate, and asks one way forward. Never
  fires for a named EB, fee traffic, a search/widen or a visit request. THE SET
  IS THE WHOLE CHAT (`perM2TableSet(session, { scope: 'chat' })`), with NO
  `.slice()`: the [21:09] capture dropped EB 82 — a flat with a booked viewing —
  from «становите што ги разгледавме» only because the union of described and
  served ids was cut to three. The plural rate ask («становиве») keeps the
  PAGE scope, where «these» means the batch on the table.
- **A REQUEST FOR THE FLAT'S FACTS IS THE CARD, NEVER THE FEE.** «КОИ
  ИНФОРМАЦИИ МОЖЕТЕ ДА МИ КАЖЕТЕ ЗА 66 ?» put «да ми кажете» between the modal
  and its object and named the flat by NUMBER — neither shape was in the
  describe family, so the turn fell to the closing lane and served the 500
  денари disclosure as if he had agreed to a visit. Both are in
  `REFERENT_INFO_ASK_RE` now (verb stems `мож/моз` + `каж/каз`, because
  `normalizeMc` folds a typed «MOZETE» to «мозете»), and the EB is a referent.
- **«ИЛИ ТОА Е ТОА?» CONFIRMS THE SET — it is not a search and not a promise.**
  Nothing claimed it, so the LLM invented «Сакате ли да Ве контактирам веднаш
  штом се појави нова соодветна понуда?» — a sentence the funnel then re-served
  and the owner has removed from the protocol. `detectSetConfirmationAsk` reads
  the alternative tail (`или тоа е тоа`, `тоа е сè`, `дали тоа е се`), the lane
  confirms the flats from the LAST REPLIES' own cards (never `currentBatch`,
  which this turn's `loadProps` has already rebuilt) and asks for the visit.
- **A ROUTE'S STATUS LINE MUST NOT WAIT FOR ANOTHER VERDICT** (the [09:04]
  capture: one owner said «ВО 6 МОЖАМ» and the client heard nothing until the
  next owner replied). `routeStatusLine` is throttle-gated (10 min wait, one
  line per 20) and was only called from `advanceChain` — i.e. on an answer.
  `armRouteStatusTimer` calls the same gated line when a round goes quiet, so
  the wait is reported once per round (the per-answer bump was tried first and
  reverted: it broke the pinned «one bump per round» contract in
  `tests/field-0634-parallel-owner-answers.test.ts`).

## The owner channel is the client channel (order + antiban window)

Two owner-side rules from the same V16K11 route, both pinned in
`tests/capture-0900-owner-channel.test.ts`:

- **THE CLIENT'S ORDER OPENS THE ROUTE.** He answered «ПОНЕДЕЛНИК 6» (18:00) for
  a pair and the owner of the FIRST flat was asked about 19:00 while 18:00 went
  to the second. An unknown hour is free, so the first question of a round is
  his own hour on the FIRST flat in HIS order (`planAsks` walks the stop array,
  which the handler builds from the cards he saw), then one hour per following
  flat, ascending, never over an occupied hour. `prefer` (a deferred flat's own
  earlier answer) still wins for that flat.
- **A REPEATED OWNER SENTENCE INSIDE THE TYPING WINDOW IS ONE MESSAGE.** «ВО 6
  МОЖАМ» arrived twice and was applied twice («одговор примен: counter (ВО 6)»
  ×2). `ownerMessage` now keeps the client's antiban rule: the same normalised
  sentence for the same flat inside `ownerTypingDelayMs` answers with the FIRST
  outcome and is marked `replay` — a transport retry never takes a second turn
  of the conversation. The window key is per (chat, flat): two owners are never
  each other's duplicate, and **a repeated insult is never a replay** — the
  abuse ladder must climb 1 → 2 → 3 on every message (`effect === 'offended'`
  is excluded from the fold).
