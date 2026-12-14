# ANA-LINA FORENSIC ARCHITECTURE AUDIT

**Subject:** `metropolis-inbound-lina` (working tree of `secretaries/inbound_final`)
**Audit type:** read-only forensic investigation. No source, config, test, database or runtime state was modified.
**Date:** 2026-12-12
**Evidence base:** executable source in the working tree, the local SQLite database `data/tui.db`, AGENTS.md field-capture rules, and a full gate run executed during this session.
**Tree state:** the working tree is dirty (uncommitted changes in `src/handlers/inbound.ts`, `src/handlers/router.ts`, `src/llm/prompts.ts`, `AGENTS.md`, and several tests). All references below are to the working tree as audited, not to the last commit.

> **Reading convention.** Every claim carries an evidence tag:
> **[V-C]** verified by reading executable code; **[V-R]** verified by executing code, a database query, or a replay; **[PARTIAL]** implemented in some paths only; **[PLANNED]** described but not implemented; **[DEAD]** no production caller found; **[UNKNOWN]** could not be established.
> Line numbers are those of the working tree at audit time. Where a line number would go stale within hours (the tree is under active edit), the function name is the durable reference.

---

## 0. EXECUTIVE SUMMARY

Ana-Lina is **not** a conventional intent-classifier chatbot, and it is **not** primarily an LLM agent. It is a **deterministic-first, tiered routing appliance wrapped around a legalistic finite-state machine**, with an LLM used (a) as a last-resort *labeler* for messages the deterministic layer cannot classify and (b) as a guarded prose generator for answers the bank cannot serve.

The observable architecture is five decision layers stacked in a fixed precedence:

1. **A deterministic classifier** — a large library of ~244 exported regex/lexical detectors (`src/llm/deterministic.ts`, 13,393 lines) plus `buildEvent()` — decides most turns with no model call. In the local ledger, 195 of 240 recorded verdicts (81.25%) are `tier=det` **[V-R]**.
2. **A learned answer bank / template store** answers recurring questions verbatim before any classifier is consulted **[V-C]**.
3. **An exact-match learned route table** (`route_table`, `src/store/routes.ts`, `src/llm/routeServe.ts`) — keyed on `(normalized text, FSM state, context signature)`; it can only emit five "safe" events and cannot emit money/contact events. In this deployment it is inert: the table has **0 rows** and `LINA_ROUTES` defaults to `off` **[V-R, V-C]**.
4. **A local trained model** (multinomial logistic regression, 1,856 hashed features, temperature-calibrated, with a trained UNKNOWN class) — `src/llm/localModel.ts`. In this deployment it is inert: `LINA_LOCAL` defaults to `off` and no `data/route-model.json` exists (only `data/route-model.json.next.rejected.json`) **[V-C, V-R]**.
5. **A remote LLM classifier** (`Classifier.classify`, `src/llm/classify.ts:1164`) returns a strict JSON event. It is followed by a **tower of deterministic guards that can rewrite or veto its verdict** (`src/llm/classify.ts` ~1200–1600) **[V-C]**.

After the event is chosen, **one** component changes the FSM state — `transition(before, ev)` in `src/fsm/machine.ts`, called at `src/handlers/inbound.ts:17159` — but the event itself can be **rewritten at several seams before and after classification** (mention binding at the event seam, ~16508; dual-budget capture; mixed-parse seam; late-anchor promotion; FSM-leg overrides). The reply is then selected by a monolithic lane chain of ~19,000 lines (`InboundHandler.processTurn`, starting `src/handlers/inbound.ts:8270`) with **149 `routeLog(...)` call sites** (109 registered lane tags) **[V-R]**.

Three consequences dominate the architecture:

- **There is no single decision authority.** Precedence, not ownership, decides. The same semantic question ("is this a fee refusal?", "which property is being discussed?", "is this a place question?") is answered by multiple independent predicates in different files, and their disagreement is resolved by branch order.
- **The learned tiers learn from the system's own prior verdicts, filtered by behavioural heuristics — not from verified customer intent.** The corpus label is the recorded event of the non-deterministic tier; the outcome linker decides teachability from what the client did next and from operator vetoes (`src/scripts/routeCorpus.ts`, `src/llm/routeOutcome.ts`) **[V-C]**. This is a closed feedback loop around the remote LLM, not ground truth.
- **The 161-field slot bag is the real state model**, not the 15-state FSM. Most conversational memory, all funnel progression nuance, and many one-turn promises live in slots mutated across dozens of lanes; `undefined` is overloaded to mean "never asked", "not applicable", "released/waived" and "cleared", depending on field and call site **[V-C, PARTIAL]**.

**Verification status at audit time:** the full AGENTS §1 gate was executed against this working tree and passed: `npm run typecheck` exit 0; `npm test` exit 0 (**3,099 tests, 3,099 pass, 0 fail**); `scripts/tui-frame-check.ts` exit 0; `scripts/tui-pty-check.ts` exit 0; `npm run bank:audit-seeds` exit 0 (0 contract violations, 0 offensive false positives across 1,106 seed variants / 136 seed keys / 7 learned keys). An earlier run in this session recorded 3,097 tests with one failure from an expectation that the working tree has since updated; the successful run above is the one that covers the audited tree.

---

## 1. SCOPE, METHOD AND EVIDENCE GRADING

### 1.1 What was investigated

- The complete inbound path: transport → per-chat queue → turn context → notice/echo filters → insult protocol → tier ladder → event seam → slot application → FSM transition → lane dispatch → reply composition → outbound guards → persistence.
- Every classifier implementation actually present: deterministic rules, remote LLM JSON classifier, exact route table, local linear model.
- Training and evaluation code: ledger, outcome linker, corpus builder, trainer, nightly job, route-table lifecycle.
- State and slots, business events and their side effects, tests, and documented field incidents in `AGENTS.md`.

### 1.2 What was not done

- No production traffic was inspected; the local `data/tui.db` is a TUI/experiment database, not the live Viber database. Counts from it describe *this box*, not the agency's production history.
- No live LLM calls were made during the audit (the live-check requires keys and network and is deliberately outside the test suite).
- The background gate run had not finished; no performance or accuracy claim is made from it.

### 1.3 Grading vocabulary used throughout

| Tag | Meaning |
|---|---|
| **[V-C]** | Established by reading executable code paths, not comments. |
| **[V-R]** | Established by running a command, query or replay and observing the result. |
| **[PARTIAL]** | Implemented on some paths; sibling paths still bypass it. |
| **[PLANNED]** | Present as design/comment/schema but no working production path. |
| **[DEAD]** | No caller reachable from an entry point. |
| **[UNKNOWN]** | Evidence insufficient; stated explicitly rather than guessed. |

---

## 2. SYSTEM INVENTORY (PART 1)

### 2.1 Entry points and transports

| Entry | File | Evidence |
|---|---|---|
| HTTP server / Viber webhook host | `src/index.ts` (Express app; `new InboundHandler` at :118, `app.listen` at :190) | [V-C] |
| Viber message adapter | `src/channels/viber.ts:80` → `pipeline.handle('viber', senderId, text, …)` | [V-C] |
| Relay adapter (phone bridge) | `src/channels/relay.ts:135` → same handler | [V-C] |
| TUI (operator console) | `package.json:44` `"tui": "tsx src/tui/run.ts"`; input dispatch at `src/tui/app.ts:1043` | [V-C] |
| Simulation harness | `src/sim/run.ts:111,127` | [V-C] |
| CLI/support jobs | `scripts/` (124 files), e.g. `route-nightly.ts`, `train-route-model.ts`, `tui-pty-check.ts` | [V-C] |

Serialization: `InboundHandler.handle` (`src/handlers/inbound.ts:7061`) nulls a per-turn memo and enqueues the message on a **per-chat promise chain** (`enqueue`, chain map at ~2290), so two messages in one chat cannot interleave **[V-C]**. Per-turn values that used to be instance fields live in an `AsyncLocalStorage` record (`src/handlers/turn.ts`), because one handler serves every chat in the TUI **[V-C]**.

### 2.2 Module inventory (primary files)

| Concern | File (lines) | Role |
|---|---|---|
| Turn orchestration | `src/handlers/inbound.ts` (27,245) | Monolithic executor: filters, tier ladder, 149 lane-log sites, slot mutation, reply selection, persistence side effects |
| Routing mirror | `src/handlers/router.ts` (2,156) | 128 ordered `ROUTING_ORDER` rows, lane registry (109 entries), 14 `SIMPLE_DETECTORS`, drift logging |
| Deterministic NLP | `src/llm/deterministic.ts` (13,393) | ~244 exported `detect*/extract*/is*/has*` predicates; `buildEvent` |
| Remote classifier | `src/llm/classify.ts` (1,800) | `Classifier` (:363), `deterministicClassify` (:508), `classify` (:1164), post-parse guard tower |
| Local model | `src/llm/localModel.ts` (307), `localFeatures.ts` (99), `localClassify.ts` (98) | Trained linear router tier |
| Route table | `src/store/routes.ts` (248), `src/llm/routeServe.ts` (87), `routeSig.ts` (145) | Exact-identity learned routes, lifecycle, commitment ban |
| Ledger | `src/store/classifyTurns.ts` (203) | Every verdict with context signature and outcome |
| Corpus/training | `src/scripts/routeCorpus.ts` (~260), `src/llm/routeOutcome.ts`, `scripts/train-route-model.ts` (153), `scripts/route-nightly.ts` (395) | Outcome linking → corpus → routes/model |
| FSM | `src/fsm/machine.ts` (226), `src/fsm/session.ts` (774) | 15 states, 22 events, transition table; slots and session persistence |
| Money arbitration | `src/llm/moneyArbitration.ts` (373) | Deterministic money-lane claim resolver with evidence and strength |
| Response generation | `src/llm/respond.ts` (706), `src/llm/prompts.ts` (2,753) | Guarded LLM prose, persona system prompt, code-built builders, fallbacks |
| Learned answers | `src/bank/*`, `bank_dynamic` table | Variant selection, dynamic generate-and-store |
| Outbound | `InboundHandler.sendRaw` (`inbound.ts:26991`) | Last gate before bytes: absence-claim guard, send budgets, history/session writes |
| Persistence | `src/store/db.ts` (421) | better-sqlite3 schema and migrations |

### 2.3 Persistence tables (measured on `data/tui.db`)

| Table | Rows | Purpose |
|---|---|---|
| `sessions` | 146 | One JSON `ChatSession` per chat |
| `chat_log` | 386 | Durable per-turn transcript written in `closeTurn` |
| `classify_turns` | 240 | Classifier ledger (`det=195`, `remote=45`; 0 `route`/`local`) |
| `route_table` | **0** | Learned routes (none promoted in this DB) |
| `route_corrections` | 0 | Human route corrections |
| `bank_dynamic` | 29 | Generated-and-stored answers |
| `bank_examples` | 21 | Labeled examples |
| `events` | 457 | Business event bus (`visit_plan`, `owner_check_*`, `price_changed`, …) |
| `appointments` | 2 | Booked visits |
| `customers` | 1 | Queued fee-refused leads |
| Other | — | `owners`, `agents`, `agent_visits`, `price_changes`, `address_changes`, `blocklist`, `escalations`, `enrichment_queue`, `visit_turns`, bank tables |

### 2.4 Background / asynchronous processes

| Process | File | What it does | Runtime status |
|---|---|---|---|
| Nightly route job | `scripts/route-nightly.ts` | Link outcomes, build corpus, seed/promote routes, optionally train | [PLANNED] in effect here: `route_table` empty, no model file [V-R] |
| Enrichment queue | `src/scripts/enrichBank.ts`, cron scripts | Generate bank variants; strict Gemini-only client (`createLlmStrict`) | [V-C] |
| Hermes (prices, addresses, landmarks) | `src/scripts/hermes.ts`, `hermesLandmarks.ts` | Applies owner-dictated changes to the public app | [V-C] |
| Capture / drift files | `src/store/routeDrift.ts`, `data/route-drift-YYYY-MM-DD.jsonl` | Day-rotated JSONL of router mirror divergences; 48 files present, latest 2026-12-12 | [V-R] |
| Backups | `scripts/backup.ts`, `backup.sh` | Local DB/artifact backup | [V-C] |

### 2.5 Dependency map

```mermaid
flowchart TD
  T[Transport<br/>Viber / Relay / TUI / Sim] --> Q[InboundHandler.handle<br/>per-chat queue]
  Q --> PM[processMessage<br/>notice filter + TurnContext]
  PM --> PT[processTurn<br/>echo filter, session load, guards]
  PT --> DET[Classifier.deterministicClassify<br/>detectors + buildEvent]
  PT --> BANK[Learned bank / place templates]
  PT --> ROUTE[RouteStore exact match<br/>SAFE events only]
  PT --> LOCAL[Local logistic model<br/>UNKNOWN abstain]
  PT --> REMOTE[Remote LLM classifier<br/>JSON event + guard tower]
  DET --> EV{Event seam<br/>mention bind, budgets,<br/>promotions, overrides}
  BANK --> EV
  ROUTE --> EV
  LOCAL --> EV
  REMOTE --> EV
  EV --> SLOTS[applySlots<br/>161-field SlotData]
  EV --> FSM[transition<br/>src/fsm/machine.ts]
  SLOTS --> LANES[Lane dispatch chain<br/>149 routeLog sites]
  FSM --> LANES
  LANES --> REPLY[Reply: bank variant /<br/>code builder / Responder]
  REPLY --> GUARD[guardText + absence guard<br/>sendRaw]
  GUARD --> OUT[Outbound message]
  LANES --> DB[(SQLite<br/>sessions, chat_log,<br/>events, appointments,<br/>customers, price_changes)]
  REPLY --> DB
  LANES --> LEDGER[(classify_turns)]
  LEDGER --> NIGHT[Nightly linker/corpus]
  NIGHT --> ROUTE
  NIGHT --> LOCAL
```

---

## 3. ACTUAL ARCHITECTURE

### 3.1 The shape in one paragraph

Inbound text enters through a transport adapter and is serialized per chat. A turn object is opened (audit record, state-before). Two cheap filters drop machine notices and echoed screen frames. The handler then loads the session, performs a set of turn-boundary repairs (restoring a solved visit plan, consuming one-turn promises, dropping a city anchor, installing the category type lock). The **insult protocol** runs before anything else conversational. A fee fast-path and a bank-backed `dispatchSimple` table answer some turns with no classifier. Otherwise `Classifier.deterministicClassify` tries to produce an event; if it abstains, the handler tries the learned bank, then the place-template store, then (in order) the route table, the local model, and finally the remote LLM. The resulting event is **rewritten** by a series of seams (mention binder, availability promotion, dual/category budget capture, late-anchor promotion). `applySlots` lands fields into a 161-field slot bag; `transition` moves the FSM. A ~19k-line lane chain then dispatches on text, state, slots and loaded properties, chooses a reply from the response bank, a code builder, or the guarded LLM responder, and `sendRaw` performs final textual invariants before the transport. `closeTurn` writes the turn record to `sessions` and the durable `chat_log`.

### 3.2 The decision ladder (exact order)

```mermaid
flowchart LR
  A[Inbound] --> B{Notice? echo?}
  B -- yes --> X[drop]
  B -- no --> C[Insult protocol]
  C --> D{Fee fast path /<br/>dispatchSimple}
  D -- hit --> R[serve · no classifier]
  D -- miss --> E{detClassify}
  E -- event --> H[event seam]
  E -- undefined --> F{Bank / template}
  F -- hit --> R
  F -- miss --> G{Route table<br/>active + safe?}
  G -- hit --> H
  G -- miss --> I{Local model<br/>conf >= floor?}
  I -- hit --> H
  I -- miss --> J[Remote LLM classifier]
  J --> K[Guard tower<br/>rewrites STAY/ID/etc.]
  K --> H
  H --> L[applySlots + transition]
  L --> M[Lane dispatch → reply]
```

Evidence: tier chain at `src/handlers/inbound.ts:16443–16474`; route candidate and local verdict at ~2240–2280 and 16466–16470; `LINA_ROUTES`/`LINA_LOCAL` defaults `off` at `src/config.ts:138–147`; route serves only `lifecycle='active'` + `SAFE_EVENTS` (`src/llm/routeServe.ts` `servable`); local abstains on `UNKNOWN` and non-safe events and below the confidence floor (`src/llm/localClassify.ts:56–94`).

### 3.3 Two facts that reframe the whole system

1. **The deterministic tier is not a fallback; it is the primary classifier.** It returns an event for the large majority of turns. The LLM classifier is reached only when the deterministic core returns `undefined` — and the handler records that fact (`detGaveUp`), which also feeds the learning-capture loop **[V-C]**.
2. **The optional learned tiers cannot make the decisions that matter.** Both the route table and the local model refuse the entire "commitment" family — `FEE_AGREED`, `CONTACT_PROVIDED`, `TIME_ACCEPTED`, `VISIT_TIME_PROVIDED` — at multiple layers (`SAFE_EVENTS` in `src/store/routes.ts`; `COMMITMENT_EVENTS` refused at the route door; `localDecision` checks `SAFE_EVENTS`). Money and consent therefore remain permanently in the hand-written layer, by design **[V-C]**.

---

## 4. COMPLETE MESSAGE LIFECYCLE (PART 2)

### 4.1 Stage table

| # | Stage | File / function | Input → Output | Can change decision? | Can override others? | Can trigger business action? |
|---|---|---|---|---|---|---|
| 1 | Reception | `src/channels/viber.ts:80`, `relay.ts:135`, `tui/app.ts:1043` → `InboundHandler.handle` (`inbound.ts:7061`) | transport payload → `(channel, chatId, text, opts)` | no | no | no |
| 2 | Serialization | `handle` → `enqueue` per chat | message → ordered promise | no (prevents interleaving) | no | no |
| 3 | Turn open | `processMessage` (`inbound.ts:7621`) → `startTurn` (`handlers/turn.ts`) | message → `TurnContext` (state before, previous turn) | no | no | no |
| 4 | Machine-text filter | `isNonClientNotice` (`inbound.ts:7629`) | text → drop / continue | **yes** (drops turn) | yes | no |
| 5 | Screen-echo filter | `looksLikeScreenEcho` (`inbound.ts:8284`) | text → drop / continue | **yes** | yes | no |
| 6 | Session load + turn-boundary repairs | `processTurn` (`inbound.ts:8270`ff): radius write, visit-plan restore, pending-offer consume, `dropNonPoiAnchor`, category type lock | session → repaired session | yes (state/type/geography) | yes | indirectly |
| 7 | Insult protocol | `detectOffensive` (`strikes.ts:74`), handler block at `inbound.ts:8596–8666` | text → warning / strike / termination | **yes** (owns the turn) | yes | strike write, possible terminate |
| 8 | Pre-classifier fast paths | fee fast path (~16380), `dispatchSimple` (`router.ts:2132`, 14 detectors) | text + state → reply or continue | **yes** | yes | sometimes (bank identity) |
| 9 | Deterministic classification | `Classifier.deterministicClassify` (`classify.ts:508`) → core (:519) → `extractSlots` + `buildEvent` | text + state + properties → `Classified` or `undefined` | **yes** (primary) | yes (and later guards override it in places) | yes, via event |
| 10 | Learned serve | `tryPlaceInventoryServe`, `tryLearnedServe` (`inbound.ts:7090`+) | text + state + bank → reply or continue | **yes** (early return) | yes | stores/updates dynamic bank |
| 11 | Route tier | `tryRouteClassify` (~2244) → `findRoute`/`routeVerdict` (`routeServe.ts`) | text + session → safe event or `undefined` | yes | no (abstains) | no (commitments banned) |
| 12 | Local tier | `tryLocalClassify` (~2260) → `localVerdict` (`localClassify.ts:75`) | text + sig → safe event above floor or `undefined` | yes | no | no |
| 13 | Remote classifier | `Classifier.classify` (`classify.ts:1164`) | system prompt + state + last 8 history + text → JSON → `Classified` | **yes** | yes | yes, via event |
| 14 | Post-classifier repairs | Guard tower `classify.ts` ~1200–1600; handler seams `inbound.ts:16508–16720` (mention bind, availability promotion, deferred-ish guards) | event → rewritten event | **yes** | **yes** (detectors override LLM) | yes |
| 15 | Slot application | `applySlots` (`inbound.ts:24606`) | event + raw text → slot mutations | **yes** (state of funnel) | yes | yes (sets `viewingFeeAgreed`, clears/locks geography) |
| 16 | Business-budget captures | `captureDualBudgets`, `captureCategoryBudgets`, `captureCountBudget`, `applyPurchaseMagnitude` (`inbound.ts:16600–16720`) | text + event → slot writes | yes | yes (re-assert after slots) | no |
| 17 | FSM transition | `transition(before, ev)` (`machine.ts`; call at `inbound.ts:17159`) | state + event → next state; illegal → STAY | **yes** (single writer) | no (but event was rewritten before it) | yes (state is business state) |
| 18 | Lane dispatch | `processTurn` giant chain (~17,200–26,900); 149 `routeLog` tags | state + slots + text + pool → reply text / side effects | **yes** | yes (lane order) | **yes** (appointments, events, customers, price changes) |
| 19 | Reply composition | bank `pickVariant`, code builders (`prompts.ts`), `Responder.respond` (`respond.ts:605`) with `SYSTEM_PROMPT` (:1887), `stateTask`, property JSON, last 10 history | facts → prose | yes | guarded | no (prose cannot create events) |
| 20 | Outbound invariants | `sendRaw` (`inbound.ts:26991`): absence-claim guard, send budgets, category/remainder notes, history and session write | text → delivered text | **yes** (can rewrite/deny) | yes | send counters, session write |
| 21 | Turn close | `closeTurn` (~7695): audit record, `recentTurns` ring (5), `chat_log.append` | audit → persisted turn | no | no | durable transcript |

### 4.2 Sequence diagram (representative turn: a novel question reaching the LLM)

```mermaid
sequenceDiagram
  participant C as Client
  participant H as InboundHandler
  participant D as Deterministic
  participant B as Bank/Templates
  participant R as Route/Local tiers
  participant L as Remote LLM
  participant S as Slots+FSM
  participant RSP as Responder
  participant DB as SQLite

  C->>H: text
  H->>H: notice/echo filters, boundary repairs
  H->>H: insult protocol
  H->>D: deterministicClassify
  D-->>H: undefined (novel)
  H->>B: place inventory / learned recall
  B-->>H: miss
  H->>R: route lookup, local predict
  R-->>H: abstain (off / no row / low confidence)
  H->>L: classify JSON (state + last 8 msgs)
  L-->>H: {event, fields}
  H->>H: guard tower rewrites (STAY/ID/seen/availability…)
  H->>H: mention bind + budget captures
  H->>S: applySlots + transition
  H->>H: lane dispatch
  H->>RSP: respond (persona + state task + property JSON + last 10 msgs)
  RSP-->>H: prose | veto | fallback
  H->>H: guardText, place grounding, absence guard, budgets
  H->>C: message
  H->>DB: sessions.set, chat_log, events/appointments
```

### 4.3 Alternative and fallback paths

| Condition | Path taken | Evidence |
|---|---|---|
| Non-client machine text | Dropped before session read; no state, no counter, no event | `isNonClientNotice`, `inbound.ts:7629` [V-C] |
| Painted TUI frame delivered as input | Dropped, `ECHO_IGNORED` logged | `looksLikeScreenEcho`, `inbound.ts:8284` [V-C] |
| Insult lexicon hit | Warning copy, strike count; strike 3 terminates | `inbound.ts:8596–8666` [V-C] |
| Greeting only in `idle`/`intent` | Deterministic STAY, no LLM | `classify.ts:535` [V-C] |
| Known bank question | Variant served; no classifier | `dispatchSimple`, `tryLearnedServe` [V-C] |
| Place-inventory question | Template store answer, validated | `tryPlaceInventoryServe` [V-C] |
| Remote classifier timeout/error | `{type:'STAY'}` + `degraded=true`; ledger marks it | `withDeadline` + catch in `classify.ts:1181–1210` [V-C] |
| All Gemini keys refused | Rotating → Hybrid → Groq; each fails → throw → STAY or respond fallback | `rotatingClient.ts`, `hybridClient.ts` [V-C] |
| LLM prose rejected by guard | Code-built fallback line per state | `guardText` returning `FALLBACKS[state]`; `respond.ts` catch [V-C] |
| Internal exception mid-turn | `serveOutage` sends `FEED_UNAVAILABLE_LINE` if nothing was sent | `processMessage` catch, `serveOutage` [V-C] |
| Outbound over 100/hr or monthly cap | Send suppressed | `sendRaw` checks `canSend` and `monthly_initiated` [V-C] |

---

## 5. LLM ARCHITECTURE (PART 3)

### 5.1 Is the LLM called for every message?

**No.** The LLM classifier is called only when the deterministic tier returns `undefined` and the bank/template/route/local tiers all abstain (`inbound.ts:16443–16474`) **[V-C]**. The measured local ledger: 195/240 verdicts `det` (81.25%), 45/240 `remote` (18.75%), 0 `route`, 0 `local` **[V-R]**.

### 5.2 Providers, models, fallbacks

| Role | Primary | Fallback | Config |
|---|---|---|---|
| Classify | Gemini `gemini-3.6-flash` (default `GEMINI_MODEL_CLASSIFY`) | Groq `openai/gpt-oss-20b` (default `GROQ_MODEL_CLASSIFY`) | `src/config.ts:130–160`; `factory.ts` |
| Respond | Gemini `gemini-3.6-flash` (default `GEMINI_MODEL`) | Groq `qwen/qwen3.6-27b` (default `GROQ_MODEL`) | same |
| Gemini pool | RotatingClient over every `GEMINI_API_KEY`, `_2`, `_3`, `_N` | on failure next key; all fail → outer Hybrid → Groq | `factory.ts` `buildGeminiPool`; `rotatingClient.ts` [V-C] |
| Enrichment | Strict Gemini-only pool, throws if empty | **no fallback by design** | `createLlmStrict`, `factory.ts` [V-C] |

`LLM_PROVIDER` selects `hybrid` (default), `gemini`, `groq`. A spent deadline is explicitly **not** allowed to trigger a provider fallback (`hybridClient.ts`), so a timed-out classify does not silently spend Groq **[V-C]**.

### 5.3 Call sites per inbound turn

There are **12** `.complete(` call sites in `src/` (source grep) **[V-R]**. A single turn can reach at most: classify (1) → dynamic generation (1) → LLM money arbiter (1) → prose response (1) = **up to 4 model calls**, each of which may internally try several keys/backends. Most turns make **zero**. Measured frequencies are not available in the ledger (it records classify calls only) — **[UNKNOWN]** for the distribution.

### 5.4 Prompts

**Classifier prompt** (`CLASSIFY_SYSTEM`, `classify.ts:129–171`): strict JSON schema with 16 event values plus fields (`service`, `location`, `bedrooms`, `sqm`, `business`, `house`, `budget`, `propertyId`, `visitTime`, `name`, `phone`, `reason`, `offensive`, `offenseLevel`), per-event rules, and a state-disambiguation hint. Message list: system prompt, `CURRENT STATE: <state>`, last **8** history messages, then the user text (`classify.ts:1164–1172`). `temperature = cfg.classifyTemp` (default 0.2), `maxTokens = 300`, JSON mode, 8 s deadline (config `classifyTimeoutMs`).

Representative structure (redacted — no keys appear in prompts):

```json
{"event":"FEE_REFUSED","service":null,"location":null,"budget":null,
 "propertyId":null,"offensive":false,"offenseLevel":0,
 "reason":"client rejects the viewing fee"}
```

**Responder prompt** (`respond.ts:466–475`): `SYSTEM_PROMPT` (2,753-line persona/policy document beginning at `prompts.ts:1887`), a second system message containing `CURRENT STATE TASK` + optional "answer ALL properties" rule + `RELEVANT PROPERTY DATA (JSON)` built by `buildPropertyContext`, last **10** history messages, user text. Temperature `cfg.personaTemp` (0.8), `maxTokens` 1024, 30 s deadline.

The persona prompt hardcodes agency policy figures (commission 50%/0%, viewing fees 300/500) — note that the **handler** reads the same figures from its bank/constraints; this is a duplication, not the source of truth for deterministic serves **[V-C]**.

### 5.5 What the LLM returns, and how it is validated

- **Classifier:** one JSON event plus fields. `parseClassified` (`classify.ts:184`) strips to the outermost braces, rejects unknown event names (→ `STAY`), clamps bedrooms 1–10 and sqm 10–5000, requires a digit in `budget`, validates phone/name/time, and **downgrades** `CONTACT_PROVIDED` without name+phone or `VISIT_TIME_PROVIDED` without a valid time to `STAY` **[V-C]**.
- **Responder:** free prose, then `guardText` (`respond.ts:116`) enforces: URL stripping; Cyrillic ratio ≥30% or fallback; fee mention only in allowed states; owner-contact/phone ask only in allowed states; terminology (`ID` → `Евидентен број`); punctuation/casing repairs; price unit repair; script sanitization; "junk pivot" cut; truncated-ending rejection. `groundPlaceClaims` removes proximity claims unsupported by the property record. `inProtocolState` + `pinsBorrowedCommitment` veto prose that invents a visit term **[V-C]**.

### 5.6 Can LLM output directly influence business events?

**The classifier's event can, yes — through the FSM and the lanes.** `FEE_AGREED` sets `viewingFeeAgreed` (`inbound.ts:17567`), `CONTACT_PROVIDED` can move to contact collection, `VISIT_TIME_PROVIDED` to visit scheduling. The code mitigates this with the guard tower, the disclosure-turn consent rule, and the commitment ban on learned tiers. There is **no independent confirmation step** before the classifier's commitment event is applied; the protection is the deterministic predicates that rewrite it **[V-C]**.

The **prose** LLM cannot create events. `Responder.respond` returns text only and is called inside lanes that have already decided the state **[V-C]**.

### 5.7 Can LLM output be overridden?

**Yes, at two levels.** Within `classify()`: bare-number override, `SEEN_PROPERTY` guards 1/1b/2/3, availability-with-known-EB promotion, price-with-known-EB promotion, funnel-slip guard, seen-property override (all in `classify.ts` between ~1210 and ~1600) **[V-C]**. In the handler: mention binding and availability promotion at the event seam (~16508), late-anchor/street promotion (~17120), FSM-leg overrides. The guards' own comments state the rule: "LLM verdicts never override detectors."

### 5.8 Retries and malformed output

- **Retries:** provider-level (RotatingClient key rotation, HybridClient Gemini→Groq), bounded by `deadlineAt`. No retry of the same backend for the same request was found **[V-C]**.
- **Malformed JSON:** `cleanJson` + `JSON.parse` in a try/catch → `STAY`; the turn continues deterministically, and the ledger records `degraded` only for transport failure, not for malformed JSON — a JSON parse failure is therefore indistinguishable from a legitimate STAY in the ledger **[V-C, limitation]**.
- **Contradictory content:** handled by the guard tower (e.g., non-numeric `propertyId`, capped price mistaken for EB, `SEEN_PROPERTY` on a greeting).

---

## 6. SYSTEM CLASSIFIER: CRITICAL INVESTIGATION (PART 4)

### 6.1 A. Classifier identity

There are **four** things that a reader could call "the classifier", and conflating them is the main source of confusion in this codebase:

| # | Component | Mechanism | Classes | Trained? | Runtime default |
|---|---|---|---|---|---|
| 1 | Deterministic classifier (`Classifier.deterministicClassify`) | Hand-written regex/lexicon detectors + `buildEvent` | 22 FSM event types (mostly `DETAILS_PROVIDED`, `SEARCH_REQUESTED`, `PROPERTY_ID_REQUESTED`, `STAY`) | no | **always on** |
| 2 | Remote classifier (`Classifier.classify`) | Generative LLM prompted to emit JSON | same 22 (schema lists 16 conversational ones) | pretrained externally; not fine-tuned in-repo | on (when tier 1 abstains) |
| 3 | Route table (`RouteStore`) | Exact-match memoization on `(norm, state, sigKey) → event` | 5 safe events | "trained" by corpus ingestion (no gradients) | **off**, 0 rows |
| 4 | Local model (`localModel.ts`) | Multinomial logistic regression over 1,856 features (3/4/5-gram hashes + signature flags), softmax, temperature scaling, class weighting, trained `UNKNOWN` | safe events + `UNKNOWN` | yes, batch, offline | **off**, no weight file |

The **only machine-learned model in the repository** is #4. It is a linear bag-of-character-n-grams model — no embeddings, no neural network, no semantic representation **[V-C]**. The deterministic layer is **rule-based scoring/pattern matching**, not statistical classification. The remote LLM is a pretrained generative model used as a zero-shot labeler.

### 6.2 B. Training source (trace of the actual pipeline)

```mermaid
flowchart LR
  A[Every verdict] --> B[(classify_turns<br/>event, tier, sig, state, text)]
  B --> C[linkOutcomes<br/>src/scripts/routeCorpus.ts]
  C --> D{next turn within 10 min?<br/>bank correction?}
  D -->|correction| E[corrected]
  D -->|no next| F[clean]
  D -->|same event| G[repeat]
  D -->|state changed| H[moved]
  D -->|other event| I[followup]
  F --> J[selectCorpus<br/>drops det, degraded, vetoed,<br/>commitments, non-teachable]
  G --> J
  I --> J
  J -->|clean| K[label = recorded event]
  J -->|negative with --with-negatives| L[label = UNKNOWN]
  K --> M[route table / local model]
  L --> M
```

- **Label provenance:** the corpus label is `row.event` for clean turns and `'UNKNOWN'` for negatives (`corpusLabel`, `routeCorpus.ts`). `row.event` is whatever tier decided — in practice the **remote LLM's JSON verdict** (deterministic rows are refused) **[V-C]**.
- **Outcome provenance:** `classifyOutcome` (`routeOutcome.ts`) uses (a) operator bank corrections matched by normalized question within the window, (b) the chat's next verdict within 10 minutes, and (c) state change. "Clean" means *the client did not immediately continue in a way the system reads as a repeat or correction*; it is a behavioural proxy, not confirmed intent **[V-C]**.
- **Explicit refusals:** `degraded`, `vetoed`, commitment events, `det` tier, and non-teachable outcomes never enter the corpus (`corpusRefusal`) **[V-C]**.
- **Human signal:** only the operator's `veto` (and, for routes, manual promotion/freeze) — there is no interface in which a human labels the intended event **[V-C]**.

### 6.3 C. Training process

- **Batch, offline.** `scripts/train-route-model.ts` reads JSONL produced by `route:corpus`, fits weights, fits temperature on the last 10% of train, evaluates on the last 20% by time, and writes `data/route-model.json`. It exits 3 if the gate fails (≥95% overall, ≥99% safe, cost better than majority baseline at non-zero coverage) **[V-C]**.
- **Nightly job** (`scripts/route-nightly.ts`) links outcomes, builds the corpus, seeds route rows, and can train; the corpus builder is also invoked from the classifier review bank (`src/bank/classifier.ts:161`) **[V-C]**.
- **No online learning.** Nothing updates weights during a conversation. The only per-turn learning writes are: ledger rows, route shadow counts, dynamic bank examples, and enrichment capture **[V-C]**.
- **Versioning:** model file carries `version: 2`, `featureVersion`, `trainedAt`, `trainedRows`, `classes`, weights, temperature. Feature layout is explicitly versioned (bucket ranges baked into weights) **[V-C]**. There is **no** model registry, no A/B routing, no automatic rollback. A rejected artifact exists (`data/route-model.json.next.rejected.json`, 117 KB) showing the gate did reject at least one trained model **[V-R]**.
- **Contradictions:** route identity conflicts freeze both rows and file a correction (`RouteStore.upsertFromCorpus`); the local model simply learns a distribution over contradictory labels. There is no per-example adjudication **[V-C]**.
- **Can a new cycle degrade?** The trainer's gate is a guard, but evaluation is on a temporal slice of the same ledger; there is no production canary. A model passing the gate can still be worse on traffic the ledger under-represents — **UNKNOWN**, not measured.

### 6.4 D. Runtime operation

| Question | Answer |
|---|---|
| Does it run on every message? | Deterministic: yes. Route/local/remote: only after the previous tier abstains. |
| Is output used? | Yes when a tier returns a verdict; route/local only for safe events. |
| Competes with LLM? | Route and local run **before** the remote classifier; if either serves, the remote call is skipped (`inbound.ts:16466–16470`). |
| Can it override LLM? | It prevents the LLM from being called; the handler's later guards can also rewrite an LLM verdict. |
| Does it predict a route or understand meaning? | The route table predicts only an event label for an exact identity. The local model predicts a label from character n-grams + 7 signature flags. Neither builds slots or reasons about meaning; `applySlots` re-extracts slots deterministically afterwards. |
| Confidence used? | Local: yes, `localConfidenceFloor` (default 0.72). Route: none (exact identity). Deterministic: none. Remote: none (temperature only). |
| Low confidence? | Local abstains → remote. Route mismatch → abstain. Remote degraded → `STAY` + `degraded`. |
| Disagreement route/local vs LLM? | In serve mode the cheaper tier wins by precedence; the remote verdict is never computed, so no comparison exists at runtime. In shadow mode the remote still serves and agreement is counted (`noteRouteShadow`, `noteLocalShadow`). |

### 6.5 E. Learning quality — does it learn customer meaning?

**It learns to reproduce the existing system's decisions, not customer meaning.** Evidence:

1. The label is the recorded verdict (`corpusLabel`), and the corpus excludes the deterministic tier — so the model's target is exactly the remote LLM's behaviour on the subset of traffic the rules could not handle **[V-C]**.
2. The "clean" filter is behavioural (no immediate follow-up), which cannot distinguish "understood" from "client gave up" — the source comment for the operator veto acknowledges this ("the client ignored the bad answer and went quiet ('clean'), and the event is then taught as correct", `classifyTurns.ts`) **[V-C]**.
3. The features have no semantics: character n-grams and seven binary/ordinal flags (`negated`, `digit`, `moneyWord`, `propertyOnTable`, `feeRung`, `awaiting`, `service`). There is no representation of entities, properties, or dialogue acts beyond those flags **[V-C]**.
4. Circularity is partially bounded: commitment events are excluded, and route/local can only emit five safe labels. So the loop cannot teach itself consent — but it can absolutely teach itself a wrong *search/stay* reading **[V-C]**.

### 6.6 F. Current performance — measured facts only

| Artifact | Status |
|---|---|
| Accuracy/precision/recall/confusion matrix from this deployment | **None exists** — no evaluated model file, no corpus export, no metrics JSON in `data/` **[V-R]** |
| Classifier-vs-LLM comparison | Only shadow counters (`local.shadow.agree/disagree` in `meta`) and route shadow columns; `route_table` is empty and the local tier is off, so no data **[V-R]** |
| Calibration | Temperature fitting exists in code; no artifact to inspect **[V-C]** |
| Regression tests | Existence of tiers, refusal rules, corpus eligibility, route lifecycle, outcome classification are covered (see §10); **not** accuracy on real conversations |
| Real-conversation evaluation | `scripts/build-turn-eval.ts` exists; no eval results in the repo **[UNKNOWN]** |
| Ledger facts | 240 rows: 195 det, 45 remote; 71 STAY, 44 SEARCH_REQUESTED, 44 DETAILS_PROVIDED; 4 FEE_AGREED, 2 FEE_REFUSED **[V-R]** (local DB, not production) |

---

## 7. DECISION AUTHORITY AND DUPLICATION (PART 5)

### 7.1 Authority matrix

| Decision | Components involved | Primary authority | Other overrides | Evidence |
|---|---|---|---|---|
| Customer intent (event) | deterministicClassify; remote classify; guard tower; handler event seam; router mirror (audit only) | deterministic tier when it returns; otherwise remote | guard tower, mention binding, availability/price promotions, late-anchor promotion, FSM-leg rewrites | `inbound.ts:16443–16720`, `classify.ts:1164–1600` |
| Conversation lane (reply) | `processTurn` chain (149 tags); `moneyArbitration`; `router.resolveRoute` (prediction only) | the first matching branch in the chain | the money arbiter's `lane` inside fee branches; responder branch order | `inbound.ts` lane chain; `moneyArbitration.ts:222` |
| FSM state | `transition` | `machine.ts` table | event rewriting before it; direct `session.state =` assignments in a few lanes exist (`inbound.ts` e.g. property_locate identity path) | `machine.ts`; `inbound.ts:16520` |
| Visit-fee acceptance | classifier `FEE_AGREED`; `detectFeePaymentAgreement`; disclosure-turn clearing; handler lane at 12544/15644/20539/21125 | lanes + detectors | LLM verdict can be accepted if detectors do not veto | `inbound.ts:17567`, `20539`, `21125`; `classify.ts` |
| Visit-fee refusal / nag | `detectFeeNag`, `detectNegatedAgreement`, `detectFeePaymentAgreement`, `arbitrateMoney` `nag` claim, FSM-leg rung, fast-path rung | whichever branch runs first; counters are the state | classifier `FEE_REFUSED`; router `isFeeTraffic` vetoes | `moneyArbitration.ts:270–330`; `inbound.ts:17596,20115,23689` |
| Commission acceptance/refusal | `detectProvisionResistance`, `provisionRejections`, `provisionLadder`, `provisionKeyFor` | provisioning lanes | classifier/lane order | `inbound.ts:23632–23675`; `prompts.ts:1842` |
| Location reference | `detectWhereIs`, `isWhereLandmarkQuestion`, `extractPoiWish`, `namedStreets`, `areaAtPlace`, feed `locMatches` | multiple independent detectors per lane | fee-traffic stand-down; street-as-line rule | AGENTS §2; `inbound.ts` street block ~16906 |
| Property reference | `inferPropertyId`, `resolveBarePid`, `bindMention`, `lastHistoryEb`, `presentedIds`, `focus.ts` | mention binder at the event seam for a unique mention; explicit EB always wins | earlier slot stamps, LLM `propertyId`, named-on-table bind | `inbound.ts:16508`; `mentionResolve` tests |
| Contact-collection entry | `FEE_AGREED` event; agreement lanes; `contactAfterFee`; `detectContact` | agreement lane | classifier; contact detector; fee disclosure clearing | `inbound.ts:12544–12600`, `20539` |
| Discovery progression / asks | `buildDiscoveryAsk`, `slotsComplete`, `missingCriteriaAsk`, released-criterion slots | slots + ask builder | lanes that bypass (`detectMoreOptions`, inventory ask) | `prompts.ts` builders; AGENTS §4c |
| Slot updates | `applySlots` + ~dozens of lane-local writes | `applySlots` for the event's fields; lanes for memory/promises | every lane that writes `session.slots.*` | `inbound.ts:24606`; grep shows widespread writes |
| Business side effects | lane handlers: `queueCustomer`, `appointments.insert`, `events.insert`, `priceChanges.insert` | the lane that reaches the condition | no central authorization layer | `inbound.ts:23495`, `23707`, `22989` |

### 7.2 Duplication inventory (verified)

| Semantic decision | Where it is implemented more than once | Consequence |
|---|---|---|
| "Is this about the fee?" | `isFeeTraffic`, `isFeeFrame`, `detectFeeNag`, `detectFeeWhy`, `detectFeeAmountClaim`, `detectFeePaymentAgreement`, `FEE_RE` in `guardText`, `FEE_STATES` in the arbiter | A sentence can be fee traffic for one predicate and not another; branch order decides |
| "Did the client agree to the fee?" | `detectAgreement`, `detectFeePaymentAgreement`, classifier `FEE_AGREED`, `EXPLICIT_FEE_ACCEPT_RE`, FSM `FEE_AGREED` row | Documented false consents and the disclosure-turn rule exist precisely because these disagree |
| "Which property?" | `inferPropertyId`, `resolveBarePid`, `bindMention`, `detectNamedEbReference`, `namedOnTableEb`, `lastHistoryEb`, `pickDescribed`, feed `locMatches` | Multiple binders with different precedence; mention tests pin several historical failures |
| "Is this a place question?" | `detectWhereIs`, `isWhereLandmarkQuestion`, `detectPoiConfirm`, `detectSurroundingsAsk`, `extractAreaOfPlaceQuestion`, `isKadeTocno` | The [22:03] capture arose from one predicate reading a fee challenge as a place |
| "Is this a street?" | `namedStreets` (canonical), legacy `wants('улица')` readers, `detectAddressAsk`, street pin type check in `Responder` | Sweep work in the working tree moved several readers; siblings remain text-wildcard based |
| "Is this a nag?" | `arbitrateMoney` claim, fast-path `detectFeeNag`, FSM-leg rung, classifier `FEE_REFUSED` | The three ladder branches must agree or a rung is burned twice / not at all |
| "Contact vs consent" | `detectContact`, `detectContactRequest`, classifier `CONTACT_*`, `contactAfterFee` | Multiple entries to contact collection |
| Money copy | Persona prompt figures, bank constraints, `feeLadder`/`provisionLadder`, lane literals | Data drift risk; AGENTS explicitly bans hardcoding |

### 7.3 Branch-order dependencies (explicit)

- `ROUTING_ORDER` is **the** precedence list for the audit mirror, and `tests/router.test.ts` pins critical precedences; the executor chain is separate and only approximately mirrored — drift is logged to `data/route-drift-*.jsonl` **[V-C, V-R]** (48 files; 2026-12-12 has 444 bytes).
- `resolveRoute` short-circuits at the first matching row; `resolveClaims` (audit only) returns every claim. Thus the mirror itself documents multi-claim ambiguity **[V-C]**.
- Inside `processTurn`, the fee fast path precedes classification; the learned bank precedes the route/local/remote tiers; the mention binder precedes `applySlots`; dual-budget capture precedes `applySlots`, while count-budget and purchase-magnitude run **after** it. Reordering any of these changes behavior **[V-C]**.
- `guardText`'s pivot cut is state-sensitive (presentation/locate vs others), and the truncated-ending repair has a whitelist — both are branch-order sensitive on the **output** side **[V-C]**.

### 7.4 Can components produce conflicting answers?

Yes, by construction. Examples:

- The classifier may return `FEE_AGREED`; `detectFeePaymentAgreement` may refuse it; the disclosure-turn rule clears the flag; the lanes may still serve the contact ask depending on order (`inbound.ts:17567`, `20539`, `21125`).
- `detectWhereIs` may claim a fee-challenge question as a place unless `isFeeTraffic` stands it down (AGENTS §2; router imports both).
- The mention binder can rewrite an availability ask to `PROPERTY_ID_REQUESTED` for a different property than the slot/LLM stamp — the "unique mention outranks slot" rule (`inbound.ts:16508` comment).

---

## 8. CONVERSATION STATE AND SLOT MODEL (PART 6)

### 8.1 The session record

`ChatSession` (`src/fsm/session.ts:643`):

| Field | Type | Purpose |
|---|---|---|
| `chatId`, `channel` | string | identity |
| `state` | 15-value `State` | FSM state |
| `slots` | `SlotData` (**161 fields**) | the real working memory |
| `strikes` | number | abuse protocol |
| `lastInboundAt`, `lastOutboundAt`, `outboundCount` | number | send budgets (100/hr) |
| `history` | `{role,text}[]` | last N messages (N = `maxHistory`, pushed by `pushHistory`) |
| `returnState`, `createdAt`, `terminatedAt`, `resetGreeting`, `resetFromTerminated` | misc | reset/termination behavior |
| `lastTurn` | `TurnAudit` | previous turn: text, lane(s), source, replies, state before/after, target EB |
| `recentTurns` | `TurnAudit[]` (max 5) | the explanation lane's memory |

Persistence: one row per chat, JSON blob (`sessions.data`), written by `SessionStore.set` on every outbound (`sendRaw`) and many lane updates. `resetToIdle` clears slots, history, strikes, state. There is **no slot versioning and no event sourcing**; only the turn audit and `chat_log` are append-only **[V-C]**.

### 8.2 Slot model — structure, types and semantics

The interface declares **161 fields** **[V-R, grep count]**. They fall into families (not exhaustive listing; these are the fields read in this audit):

| Family | Representative fields | Type | Populated by | Cleared by |
|---|---|---|---|---|
| Market | `service`, `serviceInferred`, `bothServices`, `dualService`, `rentBudget`, `buyBudget`, `dualEmptyLeg`, `dualDrained` | `'buy'|'rent'`, booleans, money strings | `applySlots`, dual-budget capture, both-services rule | new declaration, reset |
| Geography | `location`, `areaAlternative`, `poiAnchor`, `poiArea`, `poiPlaces[]`, `poiRadiusM`, `poiNearestM`, `poiNearestId`, `poiTooFarAsk`, `poiWidenScope`, `poiAutoArea`, `pairAnchorOf`, `pairAlsoNearOf`, `streetAnchor`, `namedStreets[]` | strings/numbers/arrays | `applySlots`, late-anchor block, intake street block | area change, `dropNonPoiAnchor`, reset |
| Size/type | `bedrooms`, `bedroomsMin`, `bedroomsMax`, `bedroomsAlt`, `sqm`, `sqmRate`, `business`, `house`, `residential`, `garsonjera`, `plac`, `yard`, `sizeWaived`, `pricePriority` | numbers/booleans | `extractSlots`/`applySlots` | explicit retirement rules, reset |
| Money | `budget`, `priceMin`, `priceMax?`, `budgetBefore…` semantics via captures | strings | classifier event, `detectBudget`, captures | new budget, reset |
| Property | `propertyId`, `interestedPropertyId`, `presentedIds[]`, `currentBatch[]`, `lastPrice`, `lastQuotedEb`, `lastReplyNamedFloor` | numbers/arrays | binder, presentation lanes, `pushHistory` hook | rebind, reset |
| Fee/commission | `viewingFeeAgreed`, `feeTold`, `feeRejections`, `provisionRejections`, `addressProtocolEb`, `addressProtocolIndex` | booleans/numbers | agreement lanes, ladder, protocol | disclosure turn, reset |
| Visit | `visitPlan`, `visitWanted`, `visitTime`, `ownerTime`, `ownerCounterTime`, `ownerConditionsPending`, `ownerTenantAsk`, `ownerStrikes`, `queueAfterContact` | structured/free text | owner/visit lanes | booking, reset |
| Promises/memory | `pendingOffer`, `inventoryPending`, `moreOfferPending`, `moreOfferInbound`, `batchRemainder`, `categoryDrainNote`, `placeCategoryNote`, `areaExhausted`, `alternativesExhausted`, `waiverAcked`, `generatedAnswers` | mixed | lanes | consumed / reset |

**Tri-state semantics:** only a few fields distinguish "not provided" from "explicitly waived". `anywhere=true`, `sizeWaived=true`, `pricePriority=true` are explicit releases; `undefined` otherwise means "not yet provided/unknown". There is **no general three-valued type**, no provenance, and no "explicitly declined" marker per field. This is the single most consequential state-model limitation **[V-C, PARTIAL]**.

### 8.3 Lifecycle questions

| Question | Answer | Evidence |
|---|---|---|
| Can customers change their mind? | Yes for market, budget, location, type — each has explicit retirement/override rules, but the rules are field-specific and numerous | `applySlots` comments and code |
| Can a new answer override an old one? | Yes; budget/location/type writes replace. Some fields require explicit comparisons (e.g., "a figure that merely restates the budget is not a correction") | `budgetBeforeTurn`, `anchorBeforeTurn` local reads |
| Can previous answers leak? | Yes — documented cases: old anchor surviving an area move ([04:14]), stale pair queue, category lock from a previous turn, `propertyId` stamping by guards. Mitigations are per-lane, not systemic | `applySlots` anchor rules; AGENTS cities |
| Can a slot be accidentally reset? | Yes — any lane setting `undefined`; `resetToIdle` clears everything; sessions expire by TTL (`isExpired`) | `session.ts` |
| Can the bot re-ask something already provided? | Yes — `buildDiscoveryAsk` only asks for missing slots, but the "missing" test is per-field and a release without a slot write re-asks (the [23:47] class) | AGENTS §4c |
| How are "there/that one/the other" resolved? | Through `propertyId`/`interestedPropertyId`/`presentedIds[last]`, `lastQuotedEb`, `recentTurns`, and history regex fallbacks; explicit rules like "last shown = last presented" | `mentionResolve`, `lastHistoryEb`, `pickDescribed` |
| Is history authoritative? | No; slots and `lastTurn`/`recentTurns` are the decision inputs; history is a bounded prompt/memory aid and a fallback for a few regexes | `history.slice(-8)` in classify, `slice(-10)` in respond |
| Is the state machine explicit or distributed? | The **transition table is explicit** (15 states × 22 events, illegal = STAY). The **conversation policy** is distributed across the lane chain, which can assign `session.state` directly in a few places (e.g., the deictic availability path) | `machine.ts`; `inbound.ts:16520` |

---

## 9. BUSINESS EVENTS AND SIDE EFFECTS (PART 7)

### 9.1 Event construction

| Event | Constructed by | Authorizing conditions | Multiple paths? | Confirmation? | Reversible? | Idempotent? | Audited? |
|---|---|---|---|---|---|---|---|
| `FEE_AGREED` | Remote classifier; deterministic `detectFeePaymentAgreement`; agreement lanes | Fee disclosure served (or closing/presentation), non-negated, not a visit order; disclosure turn clears the flag | **yes** (classifier + detectors + lanes) | No explicit confirmation step; the next lane asks for contact | Flag can be cleared by later refusal; appointment not yet booked | Flag write is idempotent | Ledger, chat_log, `[turn]` line |
| `FEE_REFUSED` / nag rung | Classifier; `detectFeeNag`; `arbitrateMoney`; fast path; FSM leg | One rung per nag; 4th → graceful close | **yes** (three ladder branches) | No | Rung counter can be reset by `undefined` on a new funnel | Each nag increments once per branch; double-burn risk if branches disagree | Ledger, `slots`, chat_log |
| `PROVISION_*` refusal | `detectProvisionResistance`; provision lanes | Commission topic in a fee state; negated complaint excluded | yes (claim + lane) | No | counter reset | per-turn increment | Ledger, chat_log |
| Contact collection entry | `FEE_AGREED`, agreement lanes, `contactAfterFee` | Fee agreed, property chosen | **yes** | Asks name+phone | No (can abandon) | No (new turn) | chat_log, sessions |
| Appointment booking | Lane at `inbound.ts:23495` → `appointments.insert` | Contact complete, owner OK, time confirmed | one central insert, multiple lane entrances | Visit protocol (owner check + time confirm) | Status can change; row remains | Not idempotent by construction; no unique key cited | `events` (`visit_confirmed`), `appointments`, chat_log |
| Owner check request | `events.insert('owner_check_requested')` (2 sites) | Visit time proposed | 2 sites | Owner verdict required | Event status | Event rows are separate | events |
| Price change | `priceChanges.insert` (`22989`, `23009`) | Owner-dictated change, confirmed | 2 sites | Owner confirmation path | New row, not update | No unique constraint observed | price_changes, events (`price_changed`) |
| Address correction | `addressChanges` store | Owner confirmation (Turn 0) | 1 path | Owner confirmation | New row | — | address_changes |
| Queue customer | `queueCustomer` (`23707`) | 3× fee refusal, exhausted options, 3× commission refusal | 4 call sites | No | Status can be re-engaged | `customers` insert per call — possible duplicates | customers, `customer_reengage` event |
| Escalation | `ESCALATE` event lane | Client asks for manager / complex matter | classifier + detectors | — | `resolved` flag | — | escalations |

`sessions`, `chat_log` and `classify_turns` are written on essentially every turn; they are the audit spine **[V-C, V-R]**.

### 9.2 Constructor and side-effect map

```mermaid
flowchart TD
  CLS[Classifier / detectors] -->|FEE_AGREED| FLAG[slots.viewingFeeAgreed]
  CLS -->|CONTACT_PROVIDED| CONTACT[lane: contact record]
  CLS -->|VISIT_TIME_PROVIDED| VISIT[visit scheduling]
  FLAG --> CONTACT
  CONTACT --> APP[appointments.insert]
  APP --> EV1[events: visit_confirmed / agent_assigned / visit_plan]
  OWNER[Owner verdict lanes] --> EV2[events: owner_check_result]
  OWNER --> PRICE[price_changes.insert]
  OWNER --> ADDR[address_changes]
  LADDER[Fee/commission ladder] --> QUEUE[customers.insert via queueCustomer]
  LADDER --> EV3[events: customer_reengage]
  TURN[Every turn] --> SESS[sessions.set]
  TURN --> LOG[chat_log.append]
  TURN --> LEDGER[classify_turns.insert]
```

### 9.3 Can ambiguous language trigger a business event?

**Yes, and it has.** The repository's own field-capture rules document false consents and misroutes (fee agreement on a disclosure turn, provision refusal read as a strike, practice dislike read as a property rejection). The mitigations are deterministic vetoes, not an authorization gate. The route/local tiers cannot emit commitments, but the remote classifier can, and the handler applies its event unless a detector rewrites it **[V-C]**.

Idempotency is not systemic: appointment insertion has no demonstrated unique key; `queueCustomer` can be called from four sites; ladder counters live in slots whose reset clears them. Reversibility is partial (status flags, new rows), with no compensating-event model.

---

## 10. TESTING AND REGRESSION INFRASTRUCTURE (PART 8)

### 10.1 Suite mechanics

- `npm test` = `tsx --test tests/*.test.ts` (authoritative). Locally: **411** `tests/*.test.ts` files, **4,233** `it(`/`test(` occurrences **[V-R]**. (The repository index reported 355 detected test files; the difference is the index's own detection/dedup, not the suite.) The audited full run executed **3,099 tests, all passing** (`logs/gate-local.log`: `# tests 3099`, `# pass 3099`, `# fail 0`, `TEST_EXIT=0`).
- `npm run test:fast` / `test:c`: esbuild-bundle each file and run `node --test`; `test:fast` omits the PTY funnel file.
- `scripts/tui-frame-check.ts`: headless real layout/painter over fake streams, asserting `Terminal` state invariants (scrolls, pane integrity, resize).
- `scripts/tui-pty-check.ts` + `tests/tui-pty-funnel.test.ts`: the shipped TUI under a real pty (`script(1)`), keystrokes in, emulated screen asserted; `/state` (alias `/slots`) renders three live counters.
- `npm run bank:audit-seeds`: bank contracts + offensive sweep over seeds/learned variants.

### 10.2 Test inventory by purpose

| Group | Examples | Tests what | Does **not** test | External services | Runs in suite? |
|---|---|---|---|---|---|
| Fee/commission ladders | `fee-serve-routing.test.ts`, 32 files reference ladder counters/keys | Rung order, isolation, refusal shapes, copy contracts | Full ladder from every entry phrase in every state | no | yes |
| Router mirror | `router.test.ts`, `route-coverage.test.ts`, `route-drift*.test.ts` | Precedence, tag coverage vs `ROUTE_LANES`, gap classification | That the executor chain equals the mirror (drift is logged, not asserted) | no | yes (drift replay file-dependent) |
| Classifier tiers | `route-table.test.ts`, `route-corpus*.test.ts`, `route-outcome.test.ts`, `classifier-review` tests | Commitment ban, eligibility/corpus refusals, outcome rules, survivor lifecycle | Model accuracy; runtime tier behaviour on real traffic | no | yes |
| PTY / TUI | `tui-pty-funnel.test.ts`, `bank-dynamic-tui.test.ts`, `tui-crash-restore.test.ts` | Boot, key routing, raw mode, counters via `/state`, real terminal rendering | Browser/webhook transport | uses `script(1)` (local) | yes, long (~60 s) |
| Language/Macedonian | many capture tests | Exact field phrases, negation, script variants | Generative robustness beyond enumerated phrases | no | yes |
| Context/referents | `mention-resolve.test.ts`, `house-recall-locate.test.ts`, `two-flat-claims.test.ts` | Binder precedence, "last shown", studio flag, inflections | Cross-session references | no | yes |
| Ambiguity/negation | `classify*.test.ts`, fee tests | Negated agreement, negated complaint, charge questions | Statistical ambiguity | no | yes |
| E2E pipeline | capture suites and fee-serve e2e | `InboundHandler` with real stores, served copy + `slots` assertions | Production LLMs (llms are stubbed/fake in most) | no | yes |
| Live LLM | `npm run llm:live-check(:fast)` scripts | Real keys, providers, brain modes, TUI status | Not part of CI | **yes** (keys + network) | no |

Fixtures: only **6** files under `tests/fixtures` **[V-R]**; most tests build sessions inline. There is no golden-transcript corpus checked into the repo of the size implied by the captures; the durable transcripts live in `chat_log` and `data/`.

### 10.3 Do tests prove obsolete paths cannot execute?

Partially:

- `route-coverage.test.ts` fails a lane tag logged by the executor that is neither mirrored nor pending in `ROUTE_LANES` — this prevents silent unlabeled lanes **[V-C]**.
- `route-family-ownership.test.ts` / `fee-serve-routing.test.ts` pin ownership of the fee/commission families.
- The PTY funnel asserts the real `/state` counters (`fee=4`, `any=true bud=80000` per AGENTS), which catches counter regressions invisible to copy assertions.
- **Not covered:** the executor chain's order itself. The mirror is a prediction; divergence is recorded to `route-drift` files but does not fail a test unless a replay test consumes that day's file. Thus a corrected lane can be bypassed by an earlier branch and the suite can remain green **[V-C]**.

---

## 11. BUG RECURRENCE INVESTIGATION (PART 9)

The following five classes are **documented in this repository** (AGENTS.md and test names) and were re-verified in code. For each: the original problem, the correction, and the sibling paths that can still reproduce it.

### Class 1 — The fee ladder is implemented three times

- **Original:** a fee objection was answered with a fee explanation instead of burning a rung; the ladder stalled. Field evidence: AGENTS §2 ("complaints and 'nobody charges but you' are NAGS… which stalled the ladder forever").
- **Correction:** one predicate `detectFeeNag` (grammar families over normalized text) and one rule that each nag burns exactly one rung on its own counter; `arbitrateMoney` gained a `nag` claim with state/`feeTold` standing; the fast path and the FSM leg were routed through the predicate.
- **Sibling paths still capable:** (a) the remote classifier can still emit `FEE_REFUSED`/`FEE_AGREED` and is only corrected by detectors; (b) the FSM-leg rung (`inbound.ts:20115`, counter write at `23689`) and the fast-path rung (`17596`) are separate code; (c) `detectNegatedAgreement`/`detectFeePaymentAgreement` are separate predicates with their own boundaries. A phrasing that satisfies the lane's local test but not `detectFeeNag` (or vice versa) burns zero or two rungs. **Why the correction does not cover it:** the three branches share the counter but not the predicate invocation; only `detectFeeNag` was unified, and only where it is called.

### Class 2 — Location lanes answering fee challenges

- **Original:** `[22:03]` capture — `VIDELO PARI ZA OTVARANJE STAN` was read as a place and answered with a landmark and a maps pin (AGENTS §2).
- **Correction:** `isFeeTraffic` stand-down inside `detectWhereIs` and `isWhereLandmarkQuestion`; the router imports the same predicate.
- **Sibling paths:** `detectPoiConfirm`, `detectSurroundings`, `extractAreaOfPlaceQuestion`, the classifier's bare-number guard (`!isWhereLandmarkQuestion`), and `Responder`'s place grounding all test place-ness at different points. A fee challenge that carries a place-shaped noun but does not satisfy `isFeeTraffic` can still reach the place resolver through a different detector. **Why:** the veto was added at two predicates, not at the place-resolution boundary.

### Class 3 — The classifier learns its own decisions

- **Original:** route/local tiers were proposed to reduce LLM cost; the trainer would have learned from recorded verdicts without outcome filtering.
- **Correction:** Phase-0 ledger, Phase-1 outcome linker, refusals (`det=off`, `degraded`, `vetoed`, commitment), exact-identity route table, shadow promotion.
- **Sibling paths:** (a) dynamic bank answers are generated by the same LLM and stored after structural validation — not intent-verified; (b) `bank_examples` labels come from operator review, but the corpus path does not use them; (c) route shadow agreement compares against the remote verdict, i.e., agreement with the same oracle it is meant to replace. **Why:** the corrections filter *which* self-decisions are learned but do not supply an independent label.

### Class 4 — Property identity resolved differently per lane

- **Original:** the [23:09] capture — a studio question answered with the other property's landmark; the mention binder scored `mentions.bedrooms === 1` while the feed's `studio` flag was authoritative, and the type adjective was not inflected (AGENTS §4b).
- **Correction:** three rules — feed `studio` authoritative, `соб` + inflections, "last shown" = `presentedIds[last]`.
- **Sibling paths:** `focus.ts` (`resolvePropertyFocus`), `locate-pick.ts` (`pickDescribed`), `inferPropertyId`, `namedOnTableEb`, and the event-seam binder each resolve references. The AGENTS rule fixes the binder and the WHERE_IS fallback; other resolvers still have their own scoring. **Why:** property identity has no single resolver by design; each lane needed the same three rules, and the tests pin only the paths that were fixed.

### Class 5 — A released discovery criterion re-asks the same question

- **Original:** the [23:47]/[23:48] capture — "NEBITNO KADE" then "BILO KOJA" produced the same location question again (AGENTS §4c).
- **Correction:** `slots.anywhere` built from grammar slots (`buildAnywhereSlots`, `buildAnywhereBareSlots`), plus size/price/type release rules keyed on the named criterion.
- **Sibling paths:** `buildDiscoveryAsk`, `missingCriteriaAsk`, category release, budget release, `slotsComplete`. The anywhere builder covers location and (with `anywhere`) bedrooms; a release of another axis (e.g., "bilo koja cena") has its own predicate. A new release phrasing that the builder's grammar does not map still re-asks. **Why:** the fix is a grammar builder for one axis, not a general "released criterion" representation in the slot model.

### Class 6 (bonus) — Street handling is split between "anchor" and "distance reference"

- **Original:** a street was treated as a landmark anchor, so cards were measured from the wrong geometry; later, a named street was dropped one line after intake (AGENTS §4x/§4c-ter; current working-tree changes).
- **Correction:** streets become `namedStreets`/`streetAnchor`; distance is the line measure (`placeDistM`); a bare street is never a card anchor in the responder.
- **Sibling paths:** direct `wants('улица')` readers, address-protocol lanes, `resolvePlace` type checks, and price-band/area-intake readers (the working tree sweeps the latter). **Why:** the concept "street" is consumed by many features; the sweep is incremental and the canonical accessor is not enforced by types.

---

## 12. QUANTITATIVE METRICS (PART 10)

All counts are **measured** unless marked estimate. Commands used: `wc -l`, `grep -c`, SQLite `count(*)`, and directory listings.

| Metric | Value | Definition / source |
|---|---|---|
| Main executor size | 27,245 lines | `src/handlers/inbound.ts` |
| Deterministic NLP size | 13,393 lines | `src/llm/deterministic.ts` |
| Exported detector/helper functions | 244 | lines starting `export function detect|extract|is|has` in `deterministic.ts` |
| Routing predicate rows | **128** | `ROUTING_ORDER` entries, `router.ts:291–1523` |
| Lane registry entries | **109** | keys of `ROUTE_LANES`, `router.ts:1777–1990` |
| `SIMPLE_DETECTORS` | **14** | `router.ts:1991–2130` |
| Executor lane log sites | **149** | `routeLog(` occurrences in `inbound.ts` |
| FSM states | **15** | `State` union, `machine.ts` |
| FSM event types | **22** | `EventType` union, `machine.ts` |
| Slot fields | **161** | `SlotData` interface, `session.ts:9` |
| Direct `.complete(` call sites | **12** | grep over `src/` (excl. tests) |
| Max model calls per inbound turn | **4** (estimate from call graph: classify, dynamic, arbiter, prose) | code path analysis |
| `events.insert` sites in the executor | **8** | grep; 9 distinct event types across `src/` |
| Appointment insert sites | **1** | `inbound.ts:23495` |
| Queue-customer call sites | **4** | `inbound.ts:17668, 20120, 23651, 23692` |
| Fee rung increment sites | **3** | `17596`, `20115`, `23689` |
| Provision rung increment sites | **1** | `23648` |
| Classifier ledger rows (local DB) | **240** | `classify_turns` |
| — by tier | det 195 / remote 45 | SQL group-by |
| — top events | STAY 71, SEARCH_REQUESTED 44, DETAILS_PROVIDED 44, VISIT_TIME 18, INTENT 17, INTERESTED 15, CONTACT 14 | SQL |
| Route table rows | **0** | `route_table` |
| Dynamic bank rows | 29 | `bank_dynamic` |
| Bank examples | 21 | `bank_examples` |
| Chat log rows | 386 | `chat_log` |
| Sessions | 146 | `sessions` |
| Business events | 457 | `events` |
| Appointments | 2 | `appointments` |
| Test files | **411** | `tests/*.test.ts` |
| Test declarations | **4,233** | grep `it(|test(` |
| Fee/commission-related test files | **32** | grep ladder keys/counters |
| Route/classifier test files | 10 classifier-store/model; 16 router/route-named | file-name/content grep |
| Drift files | 48 | `data/route-drift-*.jsonl` |
| Commits / contributors | 324 / 1 human | repository summary (not re-measured) |
| Local model artifact | **absent** | only `data/route-model.json.next.rejected.json` |
| Training corpus file | **absent** | `data/route-corpus.jsonl` not present |

**Estimates are labelled.** There is no measured latency, accuracy, coverage or cost figure in this audit; the ledger records per-row `latency_ms`, but no aggregate was computed and the DB is not production.

---

## 13. VERIFIED FINDINGS

Ordered by architectural weight, each with evidence.

1. **The system is deterministic-first, not LLM-first.** `deterministicClassify` runs before every learned tier and returns an event for most traffic; the LLM classifier is a fallback. [V-C, V-R]
2. **The learned tiers are inert in this deployment.** `LINA_ROUTES=off`, `LINA_LOCAL=off`, `route_table` empty, no model artifact. Any claim that the system "currently learns from conversations at runtime" is false for this tree. [V-C, V-R]
3. **The only trained model is a linear n-gram classifier over 1,856 hashed features with a trained UNKNOWN class and temperature scaling.** No embeddings, no neural net, no semantic parsing. [V-C]
4. **Training labels are the system's own prior verdicts, filtered by behavioural outcomes and operator veto.** The corpus excludes the deterministic tier and commitment events; it does not contain human-verified intent. [V-C]
5. **`transition` is the only FSM writer, but it does not own the decision.** The event is rewritten before it by the guard tower, the mention binder, budget captures and promotions; a few lanes also assign `session.state` directly. [V-C]
6. **The real state is the 161-field slot bag.** `undefined` conflates "not asked", "unknown", "not applicable" and "released"; only a handful of fields have explicit waive semantics. [V-C, PARTIAL]
7. **The reply layer is a 19k-line ordered chain with 149 `routeLog` call sites.** Its precedence is mirrored (not enforced) by 128 router rows; divergence is logged to daily JSONL, not asserted. [V-C, V-R]
8. **The LLM classifier's output is heavily vetoed.** The guard tower can replace `SEEN_PROPERTY`, `PROPERTY_ID_REQUESTED`, `STAY`, and criteria-bearing openers; prose is post-filtered by `guardText`, place grounding, protocol vetoes and the absence guard. [V-C]
9. **Business side effects are not centrally authorized.** Appointments, customers, price changes, address changes and events are written from lane code with per-lane conditions; no idempotency keys or compensating events were found for appointments/customers. [V-C]
10. **Consent is the highest-risk surface.** `FEE_AGREED` can originate from the remote classifier and multiple detectors; the mitigations are per-predicate vetoes and the disclosure-turn rule, not a confirmation gate. [V-C]
11. **The test suite is large and unusually strong on field phrases, but it does not prove the executor chain matches its mirror**, nor does it measure classifier accuracy on real traffic. [V-C, V-R]
12. **The fee ladder and the strike lexicon have both produced documented false positives/false consents**, and the fixes are predicate-level, leaving sibling readers. [V-C + AGENTS captures]
13. **The outbound path has real invariants** (false-absence guard, fee/owner-contact guards, language guard, send budgets) and is the best-defended boundary in the system. [V-C]
14. **Observability is substantial**: ledger, turn audit, `chat_log`, route drift, enrichment queue, `/state` counters. This is an asset, not a gap. [V-C, V-R]

---

## 14. UNKNOWNS AND MISSING EVIDENCE

| Unknown | Why it matters | What is missing |
|---|---|---|
| Production traffic distribution and classifier accuracy | Determines whether the deterministic layer covers 60% or 95% | No production ledger export; local DB only |
| How often the remote classifier is contradicted by the guard tower | Measures the LLM's real authority | Guards do not emit a counter; only console comments |
| Latency per turn and per tier | Operator complaints cite minutes per answer | Ledger has per-row `latency_ms`; no aggregate computed; no production sample |
| Whether `route_table` has ever been populated in production | The lifecycle code is elaborate; local DB is empty | No production DB access |
| Whether the nightly job runs successfully | The learning loop may be dormant | Cron install scripts exist; runtime status not verified |
| Appointment/customer duplicate rates | Idempotency risk | No uniqueness evidence; DB sample too small (2/1 rows) |
| Model quality of the local tier | It could be excellent or untrained | Rejected artifact only; no accepted weights or eval report |
| Behaviour of the real Viber transport under failure | Outage path exists but was not exercised | No live keys/network in this audit |
| Whether all `ROUTE_LANES` pending entries are intentionally pending | Calibration backlog size | Registry counts them, but no audit report was generated |
| Full effect of uncommitted working-tree changes | The audit includes them; they are not in the last commit | No commit boundary was established |

Test-suite status: the full gate completed and **passed** on the audited tree — typecheck 0; `npm test` 3,099/3,099 with 0 failures (`TEST_EXIT=0`); frame check 0 (`FRAME_EXIT=0`); PTY check 0 (`PTY_EXIT=0`); bank audit 0 (`AUDIT_EXIT=0`). This was a full re-run after the working-tree fixes; it is the run relied on in this audit.

---

## 15. WHAT AN INDEPENDENT ARCHITECT MUST KNOW BEFORE RECOMMENDING CHANGES

**The system's identity.** It is an appliance built around a legalistic FSM and a hand-written language layer. The LLM is a *fallback labeler and guarded copywriter*. Any recommendation that starts from "replace the classifier with an LLM" or "let the LLM decide intent" inverts the architecture and discards the parts that currently keep it safe: the deterministic commitment vetoes, the disclosure-turn rule, the ladder isolation, and the outbound guards.

**There is no single decision authority, and adding one is not a small refactor.** The event is chosen by a tier, rewritten by a guard tower, rewritten again at a handler seam, applied to slots by a 161-field mutator, transitioned by one function, and then interpreted by a 19k-line ordered chain. The precedence is the contract; the router mirror documents it but does not enforce it. A "single decision object" design would have to absorb: the mention binder, budget captures, category locks, anchor survival rules, fee ladder standing rules, and the classifier's guard tower — or explicitly delegate them, with tests that prove the delegation.

**The learned tiers are scaffolding, not production learning.** They are off, empty, and (for the local model) have no accepted weights. Their design is conservative and well-tested at the rule level (commitment ban, exact identity, abstain class), but their training signal is the system's own decisions filtered by behavioural proxies. Do not describe the system as "self-learning" without that qualifier.

**State is the weakest structural element.** 161 fields, overloaded `undefined`, per-lane clearing, no provenance, no slot versioning, no event sourcing beyond the turn audit. Many documented bugs are state-lifecycle bugs (stale anchor, stale pair, released criterion re-asked, one-turn promises). Any redesign should start here: a typed, provenance-carrying slot model with explicit "released" and "declined" values, and a single writer per field family.

**The highest-risk area is consent.** `FEE_AGREED` and contact collection are reachable from a generative classifier, several regex families, and multiple lanes. The current defenses are good but local. A confirmation gate (or a rule that only a deterministic predicate may emit a commitment event, with the LLM limited to proposing) would be a targeted architectural change with a clear safety argument.

**What is sound and should be preserved:** the explicit FSM transition table; the deterministic detector library and its field-phrase tests; the response bank with variant rotation; the outbound invariant layer (`sendRaw`, `guardText`, absence guard, send budgets); the ledger/turn-audit/chat-log observability; the PTY and frame harnesses; the commitment ban and exact-identity rule in the learned tiers; and the AGENTS.md practice of pinning every field capture with a regression test.

**What is unfinished:** production promotion of the route table and local model; the drift→corpus loop in production; a general released-criterion representation; a single property resolver; a single fee/consent authority; and an evaluation harness that measures tier accuracy on real conversations. None of these should be started before the state model and the consent authority are decided, because both determine what "correct" means for every other component.

**Do not infer from comments.** This codebase's comments are unusually rich and unusually honest about past bugs, but several describe intended behaviour that is implemented only on one branch. The authoritative sources are: `machine.ts` for transitions, `routeServe.ts`/`localClassify.ts` for what the learned tiers may emit, `corpusRefusal` for what may be learned, `sendRaw` for what may be sent, and the tests named in §10 for what is actually pinned.
