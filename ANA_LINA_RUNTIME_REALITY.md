# ANA-LINA — RUNTIME REALITY

**Supplementary audit: LLM usage, deployment, learning pipeline, observability, and the gate chronology**

Date: 2026-12-12
Repository: `inbound_final` (LINA inbound appliance)
Local HEAD: `7cb2056da9f75d32795785fe4f62ebb7e3e9f0ac` (`main`, 2026-12-11 19:59)
Mode: **read-only.** No source, configuration, database, test or deployment file was modified by this audit. The only file added is this document.

Evidence classes used below:

- **[C]** executable source in the working tree, with file:line.
- **[CFG]** configuration actually resolved by `loadConfig()` on this workstation (key names inspected; secret values never read or printed).
- **[DB]** measured queries against local SQLite (`data/tui.db`, `data/lina.db`, `data/atoms/atom01/lina.db.copy`).
- **[LOG]** measured counts from `data/tui.log`, `logs/route-nightly.log`, `logs/gate*.log`.
- **[U]** unknown from this machine; the exact check that would settle it is given.

The headline caveat: **no production host is reachable from this box.** The live atom (`atom01`, `192.168.1.11`) has no deployment log, no process, and no database here. Everything measured below is either code/config or the **TUI experiment's** own runtime record (`data/tui.db`, `data/tui.log`). The TUI is not production; it is the same pipeline driven from a workstation. Where a production fact cannot be established, this document says so instead of inferring it.

---

## 0. The five answers in brief

| Question | Answer |
| --- | --- |
| Is the LLM used on every customer message? | **No — not in the runtime evidence available.** In the measured TUI window (2026-11-28 → 2026-12-11, 240 recorded classify turns) 195 turns were resolved deterministically with **zero** model calls, 45 reached the remote classifier (18 answered, **27 failed after ~8.1 s and degraded to `STAY`**), and **0** LLM prose responses were generated in December. Across the longer turn-log (2026-11 → 2026-12, 741 turns) there were 247 classify calls (0.33/turn) and 17 respond calls over the whole log. A message can cost 0, 1, or (rarely) up to 4 logical model calls; most cost 0. |
| Which commit is deployed, with which flags/models/DB? | **UNKNOWN.** The local tree is at `7cb2056` plus uncommitted changes. Deployment is by `rsync` of the **working tree's build** to the atom, then a git-bundle `reset --mixed` that points the atom's HEAD at local `main`; there is no deploy record here and no atom access. Locally resolved config: `LINA_ROUTES=off`, `LINA_LOCAL=off`, provider `hybrid`, Gemini `gemini-3.6-flash`, Groq prose `qwen/qwen3.8-27b`, Groq classify `openai/gpt-oss-20b`, 3 Gemini keys / 1 Groq key, `DB_PATH` present and resolving to `data/lina.db`. The TUI uses `data/tui.db`. The atom's own env (and therefore its exact DB) is unreadable from here. |
| Did the learning loop ever accept a model or promote a route? | **No.** `data/route-model.json` does not exist; only `data/route-model.json.next.rejected.json` (117,865 bytes) does. `route_table` has 0 rows. Every nightly run in `logs/route-nightly.log` reports `promoted=0`; the single training attempt (2026-11-30, 43 rows) failed the gate (coverage 22.2 %, accuracy 50.0 %, safe 50.0 %, majority baseline 66.7 %) and exited 3. Labels are the system's own outcome links, not verified customer meaning. |
| Can a turn be reconstructed? | **Partly.** Message, state before/after, lane, source, bank key, target EB, final reply, classify tier/provider/latency/attempts/outcome are recorded. Missing: the applied event after guards (only the pre-seam classifier event is stored), LLM-vs-deterministic disagreement, slot diffs, named vetoes/overrides, per-turn total model calls, responder/arbiter latency (console only), raw model JSON. |
| Why did the audit say tests were still running and later say 3,099 passed? | The “still running” sentence was written **mid-run** in the audit's limitations section and never updated. The run finished afterwards: `logs/gate-local.log` (mtime 2026-12-12 12:46) ends `# tests 3099 / # pass 3099 / # fail 0 / TEST_EXIT=0`, then `FRAME_EXIT=0`, `PTY_EXIT=0`, `AUDIT_EXIT=0`, `GATE_DONE`. An earlier full run, `logs/gate.log` (2026-12-11 23:13), passed 3,096. See §5. |

---

## 1. Runtime LLM usage

### 1.1 The five distinct kinds of model call

The pipeline does not have one “LLM step”; it has five logical call sites on the request path, plus offline scripts. A **logical call** can become several **provider requests** because the Gemini pool rotates keys and falls back to Groq.

| # | Kind | Where | When it runs | Logical calls |
| --- | --- | --- | --- | --- |
| 1 | Remote classification | `src/llm/classify.ts:1164` (`classify`), reached from `src/handlers/inbound.ts:16472` | Only after `deterministicClassify` returns nothing (`inbound.ts:16443`) and neither the learned route nor the local model supplied a verdict | 1 |
| 2 | Dynamic answer generation | `src/llm/respond.ts:446` (`dynamicAnswer`), and `inbound.ts:7086` (`tryLearnedServe` → `responder.tryDynamic`) for a genuine miss | Novel question with no deterministic lane and no stored answer; only when `shouldTryDynamic` allows it | 1 |
| 3 | Money arbitration | `src/llm/arbiterLlm.ts`, invoked at `src/llm/respond.ts:420` | Fee/commission residue where the lane cannot decide deterministically; the arbiter picks one key from a closed menu | ≤ 1 |
| 4 | Prose generation | `src/llm/respond.ts` (the single `.complete(` site in that file), after `escalate` (`respond.ts:385`) | Lane asks `Responder.respond` and the deterministic answer is not enough | ≤ 1 |
| 5 | Offline enrichment/generation | `src/scripts/enrichBank.ts` (2 sites), `src/scripts/generateResponses.ts`, `src/bank/loopB.ts` | Cron / manual operators, **not** per inbound message | n/a |

`escalate` runs the three escalation calls under **one shared deadline/budget** (`respond.ts:391`), so they are alternatives more often than additions: if the dynamic answer serves, prose is not attempted; if prose serves, dynamic did not. The theoretical per-message ceiling is therefore **4** logical calls (remote classify + arbiter + dynamic + prose), but that combination requires every tier to miss and every escalation to run. The learned-serve generation call cannot be added to that total: when it produces an answer it returns and serves the turn before classification (`inbound.ts:16458`).

There are 12 `.complete(` call sites in `src/` in total: 2 in `enrichBank.ts`, 2 in `rotatingClient.ts`, 2 in `hybridClient.ts`, and 1 each in `generateResponses.ts`, `respond.ts`, `dynamicFallback.ts`, `classify.ts`, `arbiterLlm.ts`, `loopB.ts`. The client wrappers are transport, not decision points.

### 1.2 Calls per execution path

| Execution path | Classify | Generation | Arbiter | Prose | Total (logical) |
| --- | --- | --- | --- | --- | --- |
| Greeting / fast deterministic lane | 0 | 0 | 0 | 0 | **0** |
| Exact bank answer, template/stock/place row | 0 | 0 | 0 | 0 | **0** |
| Learned recall (`dynamic-recall`) | 0 | 0 | 0 | 0 | **0** |
| Novel miss served by learned generation (`tryLearnedServe`) | 0 | 1 | 0 | 0 | **1** |
| Deterministic classifier resolves the event | 0 | 0 | 0 | 0 | **0** |
| Deterministic classifier abstains → remote classify | 1 | 0 | 0 | 0 | **1** |
| Remote classify (or lane) → `Responder.respond`, deterministic answer sufficient | 0–1 | 0 | 0 | 0 | **0–1** |
| Responder escalates to dynamic answer | 0–1 | 1 | 0 | 0 | **1–2** |
| Responder escalates to money arbiter then prose | 0–1 | 0 | 1 | 1 | **2–3** |
| Worst case (all tiers miss) | 1 | 1 | 1 | 1 | **4** logical |

The key architectural fact is at `src/handlers/inbound.ts:16443–16476`: the remote classifier is behind a deterministic gate, and the route/local tiers are tried first inside that gate. `tryLearnedServe` deliberately runs **before** the classifier (`inbound.ts:16458`) and can generate and store one answer without any classifier call.

### 1.3 What the runtime actually recorded

Two independent records exist.

**A. `data/tui.log` — console instrumentation, 2026-08-13 → 2026-12-11 18:56.**

| Line | Whole log | Nov 2026 | Dec 2026 |
| --- | --- | --- | --- |
| `[turn]` (turn audit added in Nov) | 741 | 501 | 240 |
| `[timing] classify` (remote classifier entries) | 558 | 217 | 30 |
| `[timing] det-classify` | 1,393 | — | — |
| `[timing] respond` (prose) | 17 | 9 | **0** |
| `[timing] dynamic` | 17 | — | 5 |
| `[timing] arbiter` | **0** | 0 | 0 |
| `learned-recall` | 34 | — | — |

The log predates the turn-audit line: 311 of the 558 classify lines sit in Aug–Oct, where no `[turn]` denominator exists. The only period where both counters exist is Nov–Dec: **247 classify lines / 741 turns = 0.33 per turn**, and in December **30 / 240 = 0.125 per turn**.

Provider retry noise is substantial and is visible only in this log: `[rotate]` 771, `[gemini] attempt` 1,071, `[classify] LLM failed` 113, `[hybrid] primary LLM failed` 205, `[respond] LLM failed` 51. These are attempts/failures, not turn counts; they show that a “call” can be several provider requests.

**B. `data/tui.db` — the verdict ledger (`classify_turns`, written 2026-11-28 → 2026-12-11, 240 rows).**

| Tier | Provider | Rows | Avg latency | Max attempts | Degraded |
| --- | --- | --- | --- | --- | --- |
| deterministic | — | 195 | 197 ms | 0 | 0 |
| remote | *(none — failed)* | **27** | **8,178 ms** | 0 | **27** |
| remote | `gemini:1` | 11 | 2,183 ms | 1 | 0 |
| remote | `gemini:2` | 5 | 2,509 ms | 1 | 0 |
| remote | `gemini:3` | 2 | 3,945 ms | 1 | 0 |

So of 240 turns that reached the classify seam:

- **195 (81.3 %) were decided with zero model calls.**
- **45 (18.8 %) attempted the remote classifier.**
- Of those 45, **18 (40 %) got an answer**; **27 (60 %) failed** after ~8.1 s (the 8,000 ms `CLASSIFY_TIMEOUT_MS`, `src/config.ts:148`) and were recorded `degraded=1`, with `provider` empty and `attempts=0`.
- The degraded verdicts were `STAY` on 26 turns and `SEEN_PROPERTY` on 1 — i.e. the timeout degrades to “no move”, which is a serviceable fallback but is also a user-visible 8-second stall.

The 240 ledger rows are fewer than the 366 turns in the same date span because fast paths return before the classify seam; the remaining ~126 turns never asked a classifier at all.

Outcome distribution (linked later by the nightly): `moved` 82, `followup` 55, `clean` 49, `NULL` 40, `repeat` 14; `corrected`/`vetoed` did not occur in this window.

**C. `chat_log` — the durable transcript, 2026-11-27 → 2026-12-11, 386 rows.**

Sources: `deterministic` 329, `deterministic:fast` 28, `deterministic:scheduling` 11, `dynamic` 7, `deterministic:place-ring` 4, `fallback` 3, `deterministic:place-ring-row` 2, `dynamic-recall` 1, `deterministic:place-stock` 1. **Zero direct `gemini:*`/`groq` prose sources in this table.** The console log does contain a handful (`src=gemini:1` ×5, `gemini:2` ×2, `gemini:3` ×2, `groq` ×1, plus `src=dynamic` ×50), which is consistent with the chat log recording the *first* write of a turn while `source`/`lanes` can be overwritten by later sends — a known observability wrinkle (§4).

### 1.4 Resolving the discrepancy

Both statements contain a truth, but they are about different things.

1. **The owner is right that model-backed behaviour is always reachable.** Every reply is produced by a pipeline that *can* call a model; the operator sees the remote classifier's latency and occasional prose in the console, and the atom also runs a daily **enrichment** job (`src/scripts/enrichBank.ts`) which is LLM-backed but not per message.
2. **The audit is right that the model is not the decision-maker for most messages.** In the only two weeks with both a ledger and a turn denominator, 81.3 % of classify-seam turns were deterministic and 0 LLM prose turns occurred in December.
3. **The remote classifier is not merely “a fallback that usually works” in this window.** It was attempted on 18.8 % of turns and **failed 60 % of those attempts**, always timing out at ~8.1 s and degrading to `STAY`. A user who watches the console sees repeated `[gemini] attempt failed` / `[hybrid] primary LLM failed` lines and long pauses; that experience can easily be described as “the LLM is used on every message”, but the ledger's `tier` column falsifies the count.
4. **The older build classified far more.** 311 classify lines sit in Aug–Oct, before the turn audit existed. The deterministic stack has grown since; the current rate is the December one (12.5 % of turns), not the four-month average.

No production statistic is asserted here. To measure the live atom with the same infrastructure (no code change):

```bash
ssh atom01 'cd /home/atom/Documents/PROJECTS/LINA && \
  sqlite3 data/lina.db "select tier, provider, count(*) from classify_turns group by 1,2;" && \
  sqlite3 data/lina.db "select count(*) from sessions;" && \
  grep -c "\[timing\] classify" logs/lina-stdout.log && \
  grep -c "\[timing\] respond" logs/lina-stdout.log'
```

If `classify_turns` does not exist on the atom, the deployed build predates the ledger (the table is created by `Db`, and the ledger write is `recordClassifyTurn`, `inbound.ts:2226`, called unconditionally because `shouldRecordTurn()` returns `true` — `src/llm/enrichPolicy.ts:39`).

---

## 2. Actual deployment

### 2.1 The local tree that any deploy would ship

`git rev-parse HEAD` = `7cb2056…` (“Re-centre a stated radius on the street or place the card-state message names”, 2026-12-11 19:59, `main`).

`git status --porcelain`:

```
 M AGENTS.md
 M src/handlers/focus.ts
 M src/handlers/inbound.ts
 M src/handlers/router.ts
 M src/llm/prompts.ts
 M tests/capture-0846-street-list.test.ts
 M tests/capture-1717-street-radius-ring.test.ts
 M tests/findplace-anchor-sweep.test.ts
 M tests/property-focus.test.ts
 M tests/street-in-locate.test.ts
?? ANA_LINA_FORENSIC_ARCHITECTURE_AUDIT.md
?? tests/capture-1956-street-nearby.test.ts
?? tests/street-reader-sweep.test.ts
```

The uncommitted source changes are the street/radius/focus work (radius re-centring, place-focus, prompt wording, router selection) plus their tests. They are **not** committed, and they are **in the build** if a build/deploy is run from this tree. This is central to “is the audited code the deployed code?”: the audited code is the **working tree**, not commit `7cb2056`.

### 2.2 How deployment works

`scripts/deploy-atoms.sh` establishes the contract:

- Builds `dist/` **on the workstation first**; a compile error aborts before any atom is touched (`deploy-atoms.sh:66–68`).
- `rsync` ships code + `dist/` only. Atom state (`data/*.db`, `~/.lina/lina.env`, logs, learned files) is excluded (`deploy-atoms.sh:3–12`; `scripts/rsync-exclude.txt`).
- The atom's bot is `node dist/index.js`, started by `@reboot` with `nohup`; **no pm2**, and the fleet policy is **NO CRONS** (`deploy-atoms.sh:3–19`; `scripts/atoms.conf`).
- After the rsync, the script ships a git bundle of local `main` and runs `git fetch … && git reset --mixed FETCH_HEAD && git update-ref refs/remotes/origin/main …` (`deploy-atoms.sh:160–193`). The **index/HEAD move; the worktree is rsync's**. The atom's `git log` therefore names local `main` at deploy time, but the files on disk are whatever the workstation built — including uncommitted changes.
- With `--with-db` (added 2026-11-17) it stages a `.backup` of workstation `data/tui.db` and installs it as the atom's `data/tui.db` during the restart (`deploy-atoms.sh:23–27, 71–107, 239–267, 326–330`). Only bank tables are described as shared; sessions/history stay local (`src/bank/tui.ts:992`).

The only atom-specific data on this machine is the **2026-09-26 snapshot** `data/atoms/atom01/` (`collect-meta.json` records `atomId`, `host`, `collectedAt` — **no commit hash**). `scripts/collect-atoms.sh` pulls `data/lina.db` backups only.

### 2.3 Which commit is deployed — UNKNOWN

There is no deployment log in `logs/` (the only files are test/gate/enrich/route logs), no pm2 process on this box, and no network/SSH operation was performed by this audit. The atom's HEAD is whatever `main` was at the last successful `deploy-atoms.sh` run; the atom's files are whatever the workstation's working tree built at that moment. The two can disagree even when `git log` looks right.

Exact checks that would settle it (read-only):

```bash
ssh atom01 'cd /home/atom/Documents/PROJECTS/LINA && \
  git rev-parse --short HEAD && git status --porcelain | head -20 && \
  grep -E "^(DB_PATH|LINA_ROUTES|LINA_LOCAL|LINA_LOCAL_MODEL|LLM_PROVIDER|GEMINI_MODEL|GROQ_MODEL)=" ~/.lina/lina.env && \
  ls -l --time-style=full-iso dist/index.js data/lina.db data/tui.db && \
  ps -o lstart= -p "$(pgrep -f "node .*dist/index.js" | head -1)"'
```

The atom's `~/.lina/lina.env` must be read on the atom; it is not in this repository and was not read here.

### 2.4 Configuration actually resolved on this workstation

`loadConfig()` was evaluated directly (`npx tsx`), without printing any secret:

| Setting | Resolved value | Source |
| --- | --- | --- |
| `LINA_ROUTES` | **`off`** | default when unset, `src/config.ts:138`; the env file has no `LINA_*` key at all |
| `LINA_LOCAL` | **`off`** | default when unset, `src/config.ts:142` |
| `LINA_LOCAL_MODEL` | *(unset)* → `data/route-model.json` | `src/config.ts:146` |
| LLM provider | `hybrid` | env key `LLM_PROVIDER` is present; resolved value |
| Gemini model | `gemini-3.6-flash` | `GEMINI_MODEL`, `src/config.ts:171` |
| Gemini classify model | `gemini-3.6-flash` | `GEMINI_MODEL_CLASSIFY` |
| Groq prose model | `qwen/qwen3.8-27b` | `GROQ_MODEL` |
| Groq classify model | `openai/gpt-oss-20b` | `GROQ_MODEL_CLASSIFY` |
| Gemini key pool | **3 keys** | `GEMINI_API_KEY*` count in `~/.lina/lina.env` |
| Groq key | **1 key present** | `GROQ_API_KEY` count |
| `DB_PATH` | present; resolves to `data/lina.db` | env key + `src/config.ts:180` |
| Classify timeout | 8,000 ms | default, `src/config.ts:148` |
| Respond timeout | 30,000 ms | default, `src/config.ts:149` |

The env file is `~/.lina/lina.env` (mode 600, outside the repo) and is loaded by `dotenv` with an absolute path in `src/config.ts:7`; real process env wins over the file. No keys or secret values are reproduced here.

Because `LINA_ROUTES` and `LINA_LOCAL` are absent from the env **names**, both tiers are `off` regardless of what a trained model or route table might contain. That is the strongest local evidence that the learning loop cannot affect replies here.

### 2.5 Which database is used by the live service vs the TUI

**TUI — settled:** `src/tui/app.ts:192` opens `new Db('data/tui.db')` with the explicit comment “separate DB — never pollutes production counters”. Sessions, appointments, bank and chat log for the TUI live there. This audit's measured `data/tui.db` has 146 sessions, 386 chat_log rows, 240 classify turns, 457 events, 2 appointments, 29 `bank_dynamic`, 21 `bank_examples`.

**Live service — the code opens exactly one DB:** `src/index.ts:37` `const db = new Db(cfg.dbPath)`, and every store (sessions, appointments, bank, enrichment, classify turns, routes) is constructed on that same `db` (`src/index.ts:37–107`). On this workstation `cfg.dbPath` resolves to **`data/lina.db`**. The workstation copy of `data/lina.db` has all tables at 0 rows because the production writer is not running here.

**The atom is UNKNOWN, and the deploy contract is ambiguous.** `deploy-atoms.sh` says the atom is a consumer of `data/tui.db` and installs the workstation brain as `data/tui.db`; but `src/index.ts` never opens `data/tui.db` — it opens `cfg.dbPath`. Two readings are possible:

1. the atom's `DB_PATH` points at `data/tui.db`, in which case the pushed brain is the live bank and sessions live in `tui.db`; or
2. the atom's `DB_PATH` points at `data/lina.db`, in which case the pushed `tui.db` is consumed only by bank-review tooling, and the live bank is `lina.db`.

The 2026-09-26 snapshot supports reading 2 at that date: `data/atoms/atom01/lina.db.copy` has `bank_variants=57`, `bank_examples=5`, `enrichment_queue=22`, `sessions=0`, `events=0`, `appointments=0`, and **no** `classify_turns`, `route_table` or `chat_log` tables. If the service had used `tui.db`, those bank rows would not be in `lina.db`.

This is a genuine deployment-contract defect candidate (a brain file pushed to a path the service may never open). It is **not** declared a bug here because the atom env cannot be read; the check is in §2.3 and the decisive comparison is `data/lina.db` vs `data/tui.db` row counts/mtimes on the atom after the next message.

### 2.6 Is the audited code the deployed code?

**No proof, and a structural reason it may not be.** The audit covers the working tree with uncommitted street/radius changes. A deploy builds from that tree and rsyncs the result, so the deployed `dist/` includes uncommitted code; the atom's HEAD is then set to `main` (`7cb2056`), which does **not** contain those changes. A later `git status` on the atom will show them as differences from HEAD, and a reader who trusts HEAD will misidentify the running code. That is exactly the failure mode `deploy-atoms.sh` says it fixed for stale HEADs, reintroduced from the opposite direction by building a dirty tree.

If the last deploy ran before 2026-12-11 19:59, the atom runs code older than `7cb2056`. If it ran after, it runs `7cb2056` + dirty changes. **UNKNOWN**; `dist/index.js` mtime + a hash comparison against a local clean build would settle it.

---

## 3. The learning pipeline

### 3.1 Stage by stage

| Stage | Mechanism | Does it run? | Evidence |
| --- | --- | --- | --- |
| Customer message → deterministic classifiers | `deterministicClassify`, `inbound.ts:16443` | **Yes**, always first | 195/240 ledger rows `tier=det`, avg 197 ms |
| → remote classifier (if determinism abstains) | `Classifier.classify` → `llm.complete` | **Yes, but often fails** | 45 remote rows: 18 answered, 27 degraded at ~8.1 s |
| Verdict record → ledger | `recordClassifyTurn`, `inbound.ts:2226`; `shouldRecordTurn()` returns `true` | **Yes**, every classify-seam turn | 240 rows, 2026-11-28 → 2026-12-11 |
| Ledger → outcome linker | `linkOutcomes` in `src/scripts/routeCorpus.ts`, run by `scripts/route-nightly.ts` | **Yes — on the workstation**, nightly 04:17 | `logs/route-nightly.log` mtime 2026-12-10 04:17; crontab line present |
| → corpus rows | `buildCorpus`; only `outcome='clean'` is teachable (`isTeachable`) | **Yes** | `linked` 0–44 per run; `data/lina.db` always 0 (production DB not here), `data/tui.db` 5–44 |
| → training | `scripts/train-route-model.ts`, floor 30 labelled / 25 new | **Attempted once, then refused** | 2026-11-30: rows=43, train=30, cal=4, test=9; later runs “too-small (7–9 labelled < floor 30)” |
| → model artifact | writes `data/route-model.json` | **Never accepted** | No `data/route-model.json`; only `.next.rejected.json` (117,865 B, 2026-11-30) |
| → runtime load (local tier) | `tryLocalClassify` only if `LINA_LOCAL=serve`; `loadLocalModel(cfg.localModelPath)` | **No** | `LINA_LOCAL=off`; file absent anyway |
| → route promotion | `RouteStore.promoteEligible`: staged rows with `shadow_hits >= 3` and `shadow_misses = 0` become active | **No** | `route_table` 0 rows; every nightly line `promoted=0`; `LINA_ROUTES=off` |
| → runtime route serve | `tryRouteClassify` returns immediately when `routesMode === 'off'` (`inbound.ts:2263–2266`) | **No** | config off; no active rows |

### 3.2 The one real training attempt

`logs/route-nightly.log` (2026-11-30 04:17 run):

```
[route:train] rows=43 train=30 cal=4 test=9 classes=5
[route:train] temperature=4.00 (fitted on 4 rows)
  coverage=22.2% accuracy=50.0% safe=50.0% served=2
  majority baseline: "UNKNOWN" accuracy=66.7% cost=0.33/row
[route:train] FAILS the gate — accuracy 50.0% < 95%; safe accuracy 50.0% < 99%
[route:train] wrote …/data/route-model.json.next.rejected.json (115 KB)
[route:nightly] retrain from data/tui.db: gate FAILED — data/route-model.json untouched …
```

The gate is not a formality: the model was **worse than always answering `UNKNOWN`** (50 % vs 66.7 %). The trainer correctly refused to install it. Later nightly runs had fewer than the 30-label floor and did not train at all. No model has ever been accepted, so “production accepted a trained local model” is false on every piece of evidence on this machine.

### 3.3 Labels: system verdicts, not verified meaning

`src/llm/routeOutcome.ts` is explicit: the classifier's own verdict is **not** a label; the label is what happened next.

- `clean` — no further turn from this chat inside the 10-minute window (`OUTCOME_WINDOW_MS`). The answer landed **by silence**.
- `repeat` — the same event answered again; the question was not understood.
- `moved` — the FSM state changed; the funnel advanced.
- `followup` — a different event inside the window; no teaching signal.
- `corrected` — a **human bank correction** matched the question inside the window; the only signal that the answer was wrong rather than merely unacknowledged.

Only `clean` is teachable (`isTeachable`), and the corpus label is the turn's `event` for clean rows, `UNKNOWN` otherwise (`corpusLabel`, `routeCorpus.ts:151`). So:

- Labels encode **the system's own next state transition or the client's silence**, not a human-verified reading of the customer's meaning.
- In the measured window only 49/240 turns were `clean`; 40 were still `NULL` (unlinked), 14 `repeat`, 55 `followup`, 82 `moved`; **zero `corrected`**. The training set is therefore small, self-referential, and biased toward turns where the client stopped writing.
- Human verification exists only in the separate bank-review path (`data/tui.db` `bank_*` tables, `bank:tui`), not in route labels.

This is the correct design given the constraints, but it means a model that passes this gate would learn to imitate the current pipeline's routing, not “customer meaning”. It also explains why the gate is strict and why the pipeline remains deterministic-first.

### 3.4 Why production will not self-improve

- `LINA_ROUTES` and `LINA_LOCAL` are `off`; promotion and serving require `serve` **and** evidence (`shadow_hits >= 3`, `shadow_misses = 0`).
- The atom fleet is **NO CRONS** by policy (`deploy-atoms.sh:3–19`); `route-nightly` is scheduled only on the workstation. The atom accumulates ledger/enrichment rows and the workstation collects them (`collect-atoms.sh`), so nothing on the atom links, trains or promotes.
- Even on the workstation the trainer refuses below 30 labelled rows and the only real attempt failed; the nightly log has no accepted model.
- The production DB question in §2.5 means the ledger the nightly reads (`data/tui.db` on the workstation) may not be the DB the live service writes (`lina.db` on the atom). If so, the learning loop is reading a different corpus from the one production generates. This must be verified before trusting any future “promoted” count.
- The newest entry in `logs/route-nightly.log` is 2026-12-10 04:17. The 04:17 cron line is installed, but no run is recorded for 2026-12-11 or 2026-12-12 — the machine may have been asleep at 04:17, or the job did not fire. The loop is therefore “scheduled and usually daily”, not “proven to run every night”.

---

## 4. Runtime observability

### 4.1 What is recorded per turn

**`TurnAudit`** (`src/handlers/turn.ts:38–75`) is scoped per turn in `AsyncLocalStorage` and holds:

`at`, `chatId`, `channel`, `text` (raw inbound), `stateBefore`, `stateAfter`, `predicted` (shadow router), `authorized` (lane the fast path may take), `lanes[]` (every lane that logged itself), `source` (bank/deterministic/llm/…, first write wins), `bankKey`, `targetEb`, `facts[]`, `replies[]` (every text sent, in order), `previous` (previous turn's record).

**`chat_log`** (`data/tui.db`) persists a subset durably: `chat_id, at, state_before, state_after, source, bank_key, lanes, user_text, reply_text, ms`.

**`classify_turns`** persists the classify seam: `chat_id, state, text, norm, sig, sig_key, event, tier, provider, latency_ms, attempts, degraded, outcome, outcome_at, created_at`.

### 4.2 Reconstruction scorecard

| Question | Reconstructable? | From |
| --- | --- | --- |
| Original customer message | **Yes**, verbatim | `chat_log.user_text`, `classify_turns.text`, `TurnAudit.text` |
| Previous conversation state | **Yes** | `chat_log.state_before`; `TurnAudit.previous` |
| LLM verdict | **Partly** — event + provider + latency, only when the remote call succeeded | `classify_turns.event/provider/latency_ms` |
| Deterministic verdict | **Yes** when it decided (`tier=det` + event); **no explicit “det gave up” row** when the remote path ran | `classify_turns`; `detGaveUp` is in-memory only |
| Final event (after guards/FSM) | **No** | ledger stores the pre-seam classifier event; guards run after `recordClassifyTurn` (`inbound.ts:16476` then “2) Slots + FSM transition”) |
| Overrides and vetoes | **No structured record** | only console warnings and the linker's `outcome='vetoed'` (0 in this window) |
| Slot changes | **No diff**; only state before/after and `targetEb` | `chat_log`, `TurnAudit.stateAfter/targetEb` |
| Selected lane | **Yes** for lanes that logged; source may be first-write-only | `chat_log.lanes/source`, `TurnAudit.lanes/predicted/authorized` |
| Model calls and latency | **Partial**: classify latency/attempts; respond/dynamic/arbiter only in console `[timing]` lines; no per-turn total | `classify_turns`; `data/tui.log` |
| Final response | **Yes** — every text sent this turn, joined with `—` in one durable row | `chat_log.reply_text`; `TurnAudit.replies` |

### 4.3 What is missing, precisely

1. **The applied event.** `classify_turns.event` is the classifier's verdict at the seam, before `applySlots` and the FSM guards. A turn whose event was rewritten by a guard is indistinguishable from one that was not. `chat_log.state_after` shows the effect, not the decision.
2. **Deterministic-vs-LLM disagreement.** When both run there is no field recording the deterministic hypothesis alongside the remote verdict; `tier` records only which tier decided.
3. **Guard/veto trace.** The guard tower's individual refusals (`FEE_AGREED` rewrite, protocol-state pins, absence-claim guard) are console warnings, not rows.
4. **Slot diffs.** No per-turn `slots.before/after`; only the FSM state and `targetEb`.
5. **Per-turn model-call count.** `classify_turns` covers the classifier only; `respond`/`dynamic`/`arbiter` are separate console lines with no turn id (the `[turn]` line comes after). Provider attempts are not recorded for escalation calls.
6. **Raw model output.** The parsed event/provider/latency survive; the JSON verdict and any retry text do not.
7. **Reply boundaries are collapsed.** `chat_log.reply_text` is `audit.replies.join('\n—\n')` (`inbound.ts:7718`): every text sent is durable, but a turn that sent two messages is indistinguishable from one message containing the separator unless the lane sequence is read.

### 4.4 What can be measured with existing infrastructure

No new instrumentation is needed for the questions that matter most:

```sql
-- classification mix and cost, by week
select strftime('%Y-%W', created_at/1000, 'unixepoch') wk,
       tier, provider, count(*) n,
       round(avg(latency_ms)) avg_ms,
       sum(degraded) degraded
from classify_turns group by wk, tier, provider order by wk;

-- how often the remote tier fails outright
select count(*) total,
       sum(case when degraded=1 then 1 else 0 end) failed,
       round(100.0*sum(case when degraded=1 then 1 else 0 end)/count(*),1) pct
from classify_turns where tier='remote';

-- outcome mix the trainer sees
select coalesce(outcome,'NULL') outcome, count(*)
from classify_turns group by 1 order by 2 desc;

-- lane mix and latency from the durable transcript
select source, count(*) n, round(avg(ms)) avg_ms
from chat_log group by source order by n desc;
```

Console counters for the parts the ledger does not cover:

```bash
grep -c '\[timing\] respond' data/tui.log      # 17 total, 0 in December
grep -c '\[timing\] dynamic' data/tui.log      # 17 total
grep -c '\[timing\] arbiter' data/tui.log      # 0
grep -c '\[classify\] LLM failed' data/tui.log # 113
grep -o 'src=[a-z0-9:]*' data/tui.log | sort | uniq -c | sort -rn
```

---

## 5. Reconciling the audit chronology

### 5.1 Timeline

| Time (local) | Event | Evidence |
| --- | --- | --- |
| 2026-12-11 19:59 | HEAD `7cb2056` committed | `git log` |
| 2026-12-11 23:13 | Earlier full gate finishes: **3,096 tests, 3,096 pass, 0 fail**, `GATE_EXIT=0` | `logs/gate.log` mtime; tail |
| 2026-12-12 (mid-day) | Audit written; §1.1 says “The background gate run had not finished” while `npm test` was still running | `ANA_LINA_FORENSIC_ARCHITECTURE_AUDIT.md:52`; gate log at that moment had not printed `# tests` |
| 2026-12-12 12:46 | Full gate finishes: **3,099 tests, 3,099 pass, 0 fail**, `TEST_EXIT=0`, `FRAME_EXIT=0`, `PTY_EXIT=0`, `AUDIT_EXIT=0`, `GATE_DONE` | `logs/gate-local.log:31705–31777`, mtime |
| after 12:46 | Audit's §0 verification paragraph and closing section updated to “passed, 3,099” | audit doc lines 35, 736 |

The count differs between the two runs (3,096 → 3,099); the later tree contains the two new street/radius test files. No saved log contains the intermediate “3,097 with one failure” run mentioned in the audit's line 35; only the 3,096 and 3,099 passing logs exist. That does not affect the conclusion: the authoritative run is the later one.

### 5.2 The exact successful run and its tree

- Log: `logs/gate-local.log`, 1,973,550 bytes, mtime **2026-12-12 12:46:23**.
- Sequence: typecheck → `npm test` (`# tests 3099`, `# pass 3099`, `# fail 0`) → `TEST_EXIT=0` (line 31713) → `FRAME_EXIT=0` (31724) → `PTY_EXIT=0` (31764) → `AUDIT_EXIT=0` (31776) → `GATE_DONE` (31777).
- Tree: HEAD `7cb2056` + the 10 modified files + 3 untracked files listed in §2.1. That is the same tree this audit inspected; no source/config/test file changed since.
- The pty check ran the shipped entry point (`src/tui/run.ts`) under a real pty; the seed audit swept 136 seed keys / 1,106 variants / 7 learned keys with 0 contract violations and 0 offensive false positives.

### 5.3 The stale sentence

`ANA_LINA_FORENSIC_ARCHITECTURE_AUDIT.md:52` still reads:

> “The background gate run had not finished; no performance or accuracy claim is made from it.”

This was true when written and is now obsolete. The same document's §0 (line 35) and closing section record the completed run. There is **no contradiction in the evidence** — only one un-updated limitation bullet. The phrase “no performance or accuracy claim is made from it” also remains correct in spirit: the gate proves correctness, not production performance; none of the measured runtime claims in this document come from that gate.

A reader of the earlier audit should treat line 52 as superseded by line 35 and by `logs/gate-local.log`.

---

## 6. Limitations of this audit

1. **No production access.** The atom was not contacted; its commit, env, DB, logs and process were not inspected. Every statement about “live deployment” is conditional on that gap. `atom01` is listed in `scripts/atoms.conf` as “first clone, live”, but that is configuration, not proof of what runs today.
2. **No deployment record.** `deploy-atoms.sh` writes no log file, and no pm2/journal capture exists here. The deployed commit and whether the working tree's uncommitted changes shipped are **UNKNOWN**.
3. **TUI is not production.** The 240-row ledger and 741-turn log come from the workstation TUI (`data/tui.db`, `data/tui.log`), driven by the operator's test chat. They are the best measured runtime evidence available, not production traffic.
4. **Ledger window is short.** `classify_turns` starts 2026-11-28; the log's older months have no turn denominator. Rates quoted for Dec (30/240 classify, 0 respond) are the most recent and most relevant, but they are two weeks.
5. **The “3,097 with one failure” run has no saved log.** Only 3,096 and 3,099 passing runs are evidenced. The audit's line 35 mention cannot be independently timestamped from `logs/`.
6. **No secrets were read.** The env file's key names and key counts were inspected; values (including `DB_PATH`, `LLM_PROVIDER`, model names) were resolved through `loadConfig()` only for non-secret settings. No API key was printed.
7. **No new test run was made by this audit.** It is read-only; the suite the owner reports running in the background was not used as evidence. The saved `logs/gate-local.log` is cited.
8. **The `tui.db` vs `lina.db` deploy ambiguity is unresolved** (§2.5). It is stated as an open deployment-contract question, not as a proven defect.

---

## 7. WHAT DOES ANA-LINA ACTUALLY DO WHEN A CUSTOMER SENDS ONE MESSAGE IN THE LIVE DEPLOYMENT?

As far as the evidence on this machine can establish, and with the atom-specific unknowns marked:

1. **Ingress.** The message arrives on the Viber/relay webhook and enters `InboundHandler`. The process opens **one** database, `cfg.dbPath` (`src/index.ts:37`); on the workstation that is `data/lina.db`, on the atom it is whatever `DB_PATH` says (unverified). The TUI's `data/tui.db` is a separate DB.

2. **Fast deterministic lanes answer first.** Greetings, exact bank variants, place templates/stock, and learned recall all run before any classifier. These paths make **zero model calls** and return through `sendRaw` (`inbound.ts:26991`). In the measured window this covers roughly a third of turns, plus the deterministic classifier's own lane.

3. **The deterministic classifier tries next.** `deterministicClassify` (`inbound.ts:16443`) extracts an event from regex detectors and slots. It resolved **195 of 240** classified turns (81.3 %) with **zero model calls**, at ~197 ms average. Its verdict is recorded in `classify_turns` before any guard runs.

4. **Only if determinism abstains does a model get asked to classify.** The learned route tier (`LINA_ROUTES=off`) and local model tier (`LINA_LOCAL=off`, no model file) are skipped. The remote classifier is called once (Gemini `gemini-3.6-flash`, with Groq `openai/gpt-oss-20b` as fallback; key rotation can turn one logical call into several provider requests). In the measured window this happened on **45 of 240 turns (18.8 %)**; **18 answered** (2.2–3.9 s) and **27 timed out at ~8.1 s and degraded to `STAY`** — a visible eight-second stall ending in “no move”.

5. **A learned answer can pre-empt the classifier.** For a genuine question the deterministic stack cannot route, `tryLearnedServe` (`inbound.ts:7086`) may recall a stored answer (**0 model calls**) or generate and store one (**1 model call**). This is the only model call that can happen before classification.

6. **If the chosen lane needs prose, `Responder.escalate` runs under one shared budget.** At most three logical calls: money arbitration (only for a fee/commission residue, and only when the arbiter menu applies), dynamic answer generation (only when the bank allows it), and prose. In the whole TUI log there were **17 prose calls and 0 arbiter calls**; in December there were **0 prose calls**. Most lanes return a bank/deterministic/`sendRaw` answer without reaching this stage.

7. **The reply is sent and recorded.** `sendRaw` writes each text into the in-memory `TurnAudit.replies`; at the turn-end seam the handler appends one `chat_log` row with `replies.join('\n—\n')` (`inbound.ts:7703, 7718`). The classifier ledger row (tier, provider, latency, attempts, degraded) was already written. The turn ends with the FSM state and any target EB recorded.

8. **Nothing is learned into production.** The nightly linker runs on the **workstation**, not the atom (fleet policy: no crons). It marks outcomes (`clean` only when the client goes silent for 10 minutes; `moved`/`repeat`/`followup` otherwise), builds a corpus, and attempts training above 30 labels. The single attempt trained on 43 rows and failed the gate (**50 % accuracy / 50 % safe vs 95 % / 99 %; worse than the 66.7 % majority baseline**), writing `route-model.json.next.rejected.json`. No `route-model.json` exists, `route_table` is empty, `promoted=0` in every nightly line, and both serving flags are `off`. Even a passing model would not serve until `LINA_LOCAL=serve`; even a promoted route would not fire until `LINA_ROUTES=serve`.

**Therefore, per incoming message, the actual model-call count is:**

- **0** on the majority path (fast lane, bank/template/recall, deterministic classification);
- **1** when determinism abstains and the remote classifier is attempted (40 % answered, 60 % timed out in the measured window);
- **1** when a novel miss is generated and stored by the learned-serve lane;
- **2–3** when a lane escalates through dynamic answer and/or arbiter and prose;
- **4** only in the pathological case where every tier misses and all escalation steps run.

The owner's statement that “the LLM is used on every customer message” is **not supported by the runtime record**: the LLM is *available* on every message, and its failures are visible on many messages, but the decision on the large majority of messages is deterministic and costs zero model calls. The single most user-visible LLM behaviour in the measured window was not generation — it was the remote classifier **timing out at 8 seconds on 27 of 240 turns**.

The production caveat is honest and decisive: the atom's commit, env flags, DB and logs were not reachable. If the live atom runs an older build with `LINA_LOCAL`/`LINA_ROUTES` enabled, or without the ledger, the measured rates would not apply. The three commands in §2.3 and §1.4 would settle it without changing a line of code.
