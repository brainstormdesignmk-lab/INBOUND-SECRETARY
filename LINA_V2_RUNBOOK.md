V2 Runbook — Frozen Specification
Audience: The coder. Owner: The operator.
Status: Architecture frozen. This is the last revision. The specification work is finished. The next deliverable is the Phase 1 audit report. The coder must not start Phase 2 before the operator accepts that report.

Governing rule: If the coder discovers that a required V1 data field does not exist, the correct result is to report the missing information, not manufacture it to satisfy the acceptance criteria. A report that names a missing field is a passing report. A report that invents a field is a failing report.

Part 0: What V1 taught us
V2 preserves the verified behavior V1 achieved and replaces the mechanisms that produced the failures. The fee/commission ladder, the commission isolation, the place stand-down, the disclosure-turn rule, and the property identity precedence are preserved as deterministic action handlers with their order intact and their pinned tests as the contract. The answer path, the learning loop, the state model, and the routing decision are rebuilt because V1's mechanisms for them produced the failures documented below.

1. The routing order, not the regexes, is the bug surface. V1 has 149 lanes and 128 router rows; the same semantic question is answered in multiple places and precedence decides. V2 has one decision per answer, and the decision is a retrieval, not an ordered chain. Actions are Layer 0, deterministic handlers ported with their order preserved. Answers are Layers 1–4, retrieval. (Pattern 7.)

2. The reply's meaning must be recorded at send time. V1's 12:26 "490 не се појавува" and 14:20 "both scheduled EB 82" happen because the reply's entities were thrown away after sending. V2 records served_entities and served_set on every answer before any other resolution. Only caller-typed entities are authoritative; parser-derived entities are tagged parsed_unverified. (Patterns 1 and 2.)

3. The learning label must be verified, not inferred from silence. V1's classifier learned the LLM's own verdict filtered by "client went quiet." The one training attempt failed at 50% vs. a 66.7% majority baseline. V2's router training uses only verified labels established by operator confirmation or an explicit correction record. Outcomes create candidates, not truth. (Pattern 3.)

4. The teacher must actually answer. V1's remote classifier timed out on 60% of the turns it was attempted. V2 tests the answer-generation provider per category before distilling anything from it. (Pattern 4.)

5. undefined cannot mean four things. V1's 161-field slot bag overloads undefined to mean never asked, not applicable, released, and cleared. V2 has a small typed business state with explicit unknown/provided(value)/declined for the fields that drive actions and retrieval keys. (Pattern 5.)

6. The unit of correction is the semantic class, not the predicate. V1 fixed each phrasing at the predicate that fired, and the bug reappeared on the next phrasing. V2 fixes the class: a stored answer's alias set, a router's training examples. (Pattern 6.)

7. Architecture is decided before it is built. V1 was built one forward pass at a time; the aggregate is 27,833 lines and a learned tier that never learned. V2's architecture questions are answered in this runbook before any code. (Section 6.5 of the memory file.)

8. Offline is the destination. V1 can operate without the LLM for most turns only because of regexes, not because of learned memory. V2's baseline — exact lookup, curated aliases, deterministic action handlers, fallback — runs with the internet disconnected and no model loaded. The remote LLM is a teacher and an optional enhancement, not a runtime dependency.

Part 1: What V2 is
V2 is a local-first routing system with a case-based answer memory, a knowledge-ownership layer, a deterministic action layer, a local router, a remote router, and a main answer-generation LLM. It has five layers and one record:

The record. Every answer served records what it named (properties, prices, distances, streets) and what set was served. This is served_entities and served_set. Caller-typed entities are authoritative. Parser-derived entities are tagged parsed_unverified and are not used for reference resolution.

Layer 0: action dispatch. Fee agreement, commission refusal, contact provision, visit time acceptance, booking, owner check, price change, queue customer. These are deterministic handlers. The routers and the main LLM never emit an action. The handlers are ported from V1 with their order preserved and their pinned tests as the contract.

Layer 0.5: knowledge ownership. Every stored answer has provenance, a status (provisional, verified, retracted), a version, and a retraction path. A provisional answer is served only after passing store-time validation. A verified answer has been confirmed by the operator review interface or came from an audited corrected outcome. A retracted answer is never served and its aliases are invalidated. The case base is curated, not append-only.

Layer 1: exact and alias lookup. A case base keyed on (normalized_text, fsm_state, slot_signature) with aliases. An exact or alias hit serves the stored answer with zero model calls. Retrieval abstains on ambiguity (more than one candidate case). Mutable facts are resolved against the current property feed at serve time.

Layer 2: local router (optional, abstain-only by default). A pluggable router interface that takes (text, state, slot_signature, candidateCases) and returns {decision, caseId, confidence}. The first implementation is abstain-only (decision = 'abstain_unknown' for all inputs). A trained local classifier replaces the abstain-only implementation only after passing the safety gate. The first candidate implementation is a word and character TF-IDF classifier with an incremental SGDClassifier, trained on verified routing examples. The fine-tuned 0.5B model is a later experiment, not a V2 dependency. The router cannot create case IDs, cannot generate answers, cannot execute actions, cannot bypass validation, and must abstain on uncertainty.

Layer 3: remote router. An LLM call that takes (text, state, slot_signature, candidateCases) and returns {decision, caseId, confidence, alternativeCaseIds, ambiguityReason, requiresNewAnswer}. It searches the existing knowledge bank and identifies an appropriate existing case. It cannot invent case IDs, create answers, execute actions, or make commitments. A remote match passes the same validation as a local match. If it returns UNKNOWN or an ambiguous result, the main LLM is called.

Layer 4: main answer-generation LLM. The remote LLM, called only when no existing case can safely answer the question. It generates the customer-facing answer and alternative question phrasings, submits them to validation and grounding, and stores an accepted answer directly in the knowledge bank as provisional with provenance and version. It stores generated variants as aliases linked to that version. It rejects unsupported facts and invalid commitments. It builds knowledge; it does not train the router.

The sequence is mandatory: exact/alias → local router → remote router → main LLM. The local router always gets the first opportunity after exact/alias lookup. If it cannot safely identify an existing case, the remote router gets the next opportunity. The main LLM is used only when neither router can find a suitable existing answer.

The invariant that makes V2 safe: neither router nor the main LLM can execute business actions or make binding commitments. Layer 0 protects business actions. Knowledge validation protects factual answers. Both are necessary. A wrong property price, distance, availability statement, or fee explanation can damage the customer relationship even if it does not execute a booking. The customer must never receive an unvalidated teacher answer.

The invariant that makes the baseline work offline: exact lookup, curated aliases, the deterministic action handlers, and the fallback work with the internet disconnected and no model loaded. The local router, remote router, and main LLM are optional components; they are never required for the baseline to operate.

Part 2: What V2 takes from V1 — reuse contract
V2 does not copy V1's modules blindly. Before copying any module, the coder fills the reuse contract table in Phase 1. Each row has five columns: what problem the module solves, its interface, its dependence on V1's 149-lane architecture, its testability, and the reuse decision.

Module	Decision	Contract
Fee/commission handlers (detectFeeNag, detectFeeWhy, detectFeePaymentAgreement, isFeeTraffic, isFeeFrame, isFeeAmountClaim, detectProvisionResistance, detectNegatedAgreement, disclosure-turn clearing, provision ladder)	Reuse with contract test	Copy the handlers with their order preserved. Port the pinned tests as the handler's contract. The order is: fee ladder vs. place stand-down, visit subject vs. term, commission isolation. A handler that drops the order is a V2 bug. Lives in bots/lina/handlers/fee.ts.
Commission isolation (tests/fee-serve-routing.test.ts)	Reuse with contract test	Port the test unchanged.
Place stand-down (detectWhereIs fee veto and its sibling vetoes)	Reuse with contract test	Copy the vetoes. Port the pinned tests.
Property identity precedence (explicit EB wins, unique mention outranks slot, studio authoritative, last presented = presentedIds[last])	Reuse with contract test	Copy the precedence rules. Port the mention-resolve and property-focus pinned tests.
FSM transition table (15 states, 22 events, illegal = STAY)	Reuse	Copy machine.ts. It has no lane-chain dependency.
Outbound invariant layer (sendRaw, guardText, absence guard, send budgets)	Reuse	Copy. Extend sendRaw to accept the typed entities parameter. Lina-specific outbound rules move to bots/lina/validation/.
Property feed and buildPropertyContext	Reuse	Copy. Lives in bots/lina/knowledge/ because it is Lina-specific.
TUI	Reuse, it is a test harness	Copy. Add /layers, /cases, /entities, /calls, /provenance, /curate, /router-training.
PTY harness, bank seed audit, deploy script	Reuse	Copy unchanged. Deploy script is used only in Phase 7.
149-lane chain and routeLog sites	Do not reuse	The answer path is retrieval. The action handlers are the only lanes V2 needs.
Router mirror and ROUTING_ORDER	Do not reuse	V2 has one decision per answer.
161-field slot bag as a decision input	Do not reuse	A typed business state replaces it for the fields that drive actions and retrieval keys.
Learned route table and logistic local model	Do not reuse	Both are off and empty.
Classifier guard tower as a runtime veto	Do not reuse as runtime veto	The guards survive as store-time validation.
clean = silence outcome linker	Do not reuse	Replaced by operator verification.
Drift corpus as an oracle	Do not reuse	It is route tags, not answers. (Pattern 8.)
Part 3: Repository and the first deliverable
Step 3.1: Create the repository
Create metropolis-inbound-v2 (private). Structure:

text
metropolis-inbound-v2/
  CODER_MEMORY.md            # in force from commit 1
  AGENTS.md                   # the invariants to preserve, copied from V1
  README.md
  REUSE_CONTRACT.md           # the reuse contract table from Part 2, filled in Phase 1
  src/
    engine/                   # shared, bot-agnostic
      index.ts                # webhook host (Phase 7 only)
      channels/               # channel adapters (Phase 7 only)
      record/
        entities.ts           # served_entities record + reference resolution
        business-state.ts     # typed state: unknown | provided(value) | declined
      casebase/
        store.ts              # cases, case_versions, case_aliases, served_set
        retrieve.ts           # exact + alias lookup; abstain on ambiguity; mutable-fact check
        normalize.ts          # copied from V1
        curate.ts             # operator review: confirm, correct, retract
      router/
        local.ts              # pluggable router interface; first impl abstain-only
        remote.ts             # remote router interface + prompt
        prefilter.ts          # keyword-first candidate case prefilter
        tfidf-sgd.ts          # first candidate local-router implementation (Phase 3.5)
        training.ts           # training data extraction and model training (Phase 3.5)
      teacher/
        answer.ts             # main answer-generation LLM
        validation-interface.ts  # bot-agnostic validation interface
        paraphrase.ts         # generate k paraphrases per stored answer
      store/
        db.ts                 # SQLite schema + versioned migrations
      tui/
        run.ts                # copied from V1, with /layers /cases /entities /calls /provenance /curate /router-training
    bots/
      lina/
        config.ts
        validation/
          property-facts.ts
          fee-rules.ts
        handlers/
          fee.ts
          actions.ts
        knowledge/
          feed.ts
          seed/
  tests/
    pinned/                   # V1 pinned tests for fee/commission/property/place
    record/                   # served_entities and reference resolution tests
    casebase/                 # retrieval, versioning, curation, provenance, retraction tests
    router/                   # local/remote router contract tests; routing example tests
    actions/                  # ported action handler contract tests
    offline/                  # the offline baseline test
    eval/                     # differential against V1 turns; the 20-question test; Group C
  data/
    v1-turns-*.jsonl
    v1-corrected-audit-*.md
Acceptance: npm run typecheck exits 0. npm test passes the copied pinned tests. CODER_MEMORY.md, AGENTS.md, and REUSE_CONTRACT.md are in the repository root.

Step 3.2: Export V1's real turns as the evaluation corpus
Write scripts/export-v1-turns.ts on V1. It reads chat_log and classify_turns from data/tui.db (the real turns, not the drift corpus) and writes data/v1-turns-YYYY-MM-DD.jsonl:

json
{"text": "...", "fsm_state_before": "...", "fsm_state_after": "...",
 "v1_event": "...", "v1_outcome": "moved|clean|repeat|corrected|null",
 "v1_reply": "...", "v1_source": "...",
 "served_entities": [{"type":"property","property_id":66,"anchor":"Ленинова","distance_m":490,"provenance":"parsed_unverified"}],
 "correction": {
   "correction_record_id": "...",
   "original_correction_text": "...",
   "corrected_answer": "...",
   "corrected_by": "<operator ID>",
   "correction_source": "operator|bank_review|other",
   "correction_interface": "<TUI command or review screen>",
   "corrected_at": "<timestamp>",
   "evidence": "<link to the review record or log>"
 }}
Rules:

Every parsed entity in the export is tagged "provenance": "parsed_unverified". V2 never loads these as authoritative.

The correction object is populated only from actual V1 data. If V1 does not retain a field, the export script leaves it null and the audit report records the missing field. The script does not invent values.

correction is present only for corrected rows.

Step 3.3: Week 1 deliverable — the smallest independent answer-memory engine
The first deliverable is the answer-memory engine alone, independent of V1. Do not build the routers or the main LLM in week one. Do not depend on V1's deployment script, webhook, channel adapter, or business handlers.

A clean V2 database (data/v2.db), no V1 data. Versioned migrations from commit 1.

SQLite case base with cases, case_versions, case_aliases, turns, served_entities, routing_interactions, router_decisions tables.

Normalization.

Exact lookup and alias lookup (retrieve(text, state, signature)), no model. Abstain on ambiguity.

Typed business state (unknown / provided(value) / declined) for property_id, service, budget_class, fee_agreed, contact_complete, visit_scheduled.

served_entities recording from typed entities passed by the caller, with provenance = 'caller_typed'.

A small sample knowledge set (20–30 answers) for testing, not from V1.

A TUI command that shows the case base, the last turn's served entities, and the last turn's served set.

The offline baseline test (Step 10.3) passing for exact and alias lookups.

Acceptance: A stored answer is retrieved by exact text and by an alias. Served entities are recorded. The offline baseline test passes for exact/alias. npm test passes in under 5 minutes. No dependence on V1's deployment script, webhook, channel adapter, or business handlers.

Step 3.4: Phase 2.5 — port the fee/commission handlers
After the small engine passes and the operator reviews, port the fee/commission handlers and their pinned tests into bots/lina/handlers/. The port is contract-driven, order preserved. The pinned tests are the contract.

Acceptance: All ported pinned tests pass. A fee agreement does not reach Layers 1–4. Commission refusal does not burn a visit-fee rung. The place stand-down fires on fee traffic.

Part 4: The record and reference resolution
Step 4.1: served_entities schema and record
sql
CREATE TABLE turns (
  id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL,
  text TEXT NOT NULL,
  normalized_text TEXT NOT NULL,
  fsm_state TEXT NOT NULL,
  slot_signature TEXT NOT NULL,
  layer INTEGER NOT NULL,                -- 0 | 1 | 2 | 3 | 4 (see Part 8 for layer codes)
  case_id INTEGER,
  case_version INTEGER,
  served_answer TEXT NOT NULL,
  served_set TEXT NOT NULL DEFAULT '[]',
  feed_version_at_serve TEXT,
  outcome TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE served_entities (
  id INTEGER PRIMARY KEY,
  turn_id INTEGER NOT NULL REFERENCES turns(id),
  chat_id TEXT NOT NULL,
  type TEXT NOT NULL,
  property_id INTEGER,
  anchor TEXT,
  distance_m INTEGER,
  value REAL,
  unit TEXT,
  provenance TEXT NOT NULL DEFAULT 'caller_typed',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_served_entities_chat ON served_entities(chat_id, turn_id);
recordServedEntities(turnId, chatId, entities, servedSet) writes the rows. Every row written by V2's pipeline has provenance = 'caller_typed'. Rows imported from V1 export have provenance = 'parsed_unverified' and are never used for reference resolution.

Step 4.2: The caller passes typed entities
sendRaw(session, text, source, entities?, servedSet?) accepts typed entities from the layer that served the answer. The caller knows the facts: EB 66, the 490 m to Leninova, the 10 m to Roosevelt, EB 74, the 170 m to Roosevelt, the served set [66, 74]. It passes them. The prose parser runs only as a fallback and logs a parse miss. A parse miss is a bug in the caller and is a separate ticket.

Acceptance: The 12:25 reply path passes the typed entities to sendRaw. The recorded served_entities and served_set match the reply. A test asserts the parser is not used on this path.

Step 4.3: Reference resolution before action dispatch and before Layer 1
resolveReferences(text, chatId) reads the chat's last 5 turns' caller_typed served_entities and served_set:

Check for deictic markers: "тој", "тоа", "тој на", "the one", "that one", "онoj".

Check for set markers: "двата", "both", "овие", "the two".

A number in the message is not a reference unless it matches a deictic or set marker plus a matching entity. An ordinary message mentioning a number (a budget, a phone digit, a time) must not accidentally inherit a property from an earlier turn.

If a set marker is present, resolve against the most recent served_set. If exactly one set matches, return {propertyIds: set, source: 'served_entities', ambiguous: false}. If more than one, return {ambiguous: true}.

If a single deictic plus a number or distance is present, match against served_entities by number or distance. If exactly one entity matches, return {propertyId, source: 'served_entities', ambiguous: false}. If more than one, return {ambiguous: true}. If none, return {source: 'none', ambiguous: false}.

resolveReferences runs before action dispatch and before Layer 1. It does not execute an action; it supplies the context.

Acceptance: Replay the two real sequences:

12:25 → 12:26: "КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА" resolves to EB 66.

12:25 → 14:20: "ДВАТА БИ ГИ ПОСЕТИЛ" resolves to served_set = [66, 74]. EB 82 does not enter the visit.

A message containing a number but no deictic or set marker (e.g., "до 2800 евра") does not inherit a property from an earlier turn. A test asserts this.

Part 5: The case base (Layer 1) and knowledge ownership (Layer 0.5)
Step 5.1: Schema — cases, versions, aliases
The case identity and the answer version are separate. Correction creates a new version; the old version is retained but not served. Aliases are linked to a specific version and invalidated when that version is superseded. All schema changes are implemented as versioned, repeatable migrations.

sql
CREATE TABLE cases (
  id INTEGER PRIMARY KEY,
  normalized_text TEXT NOT NULL,
  fsm_state TEXT NOT NULL,
  slot_signature TEXT NOT NULL,
  current_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE(normalized_text, fsm_state, slot_signature)
);

CREATE TABLE case_versions (
  case_id INTEGER NOT NULL REFERENCES cases(id),
  version INTEGER NOT NULL,
  answer_text TEXT NOT NULL,
  template_text TEXT,
  mutable_facts TEXT,
  feed_version_at_store TEXT,
  provenance TEXT NOT NULL,
  status TEXT NOT NULL,          -- 'provisional' | 'verified' | 'retracted'
  servable_states TEXT NOT NULL,
  retracted_at INTEGER,
  retraction_reason TEXT,
  created_at INTEGER NOT NULL,
  hit_count INTEGER DEFAULT 0,
  PRIMARY KEY (case_id, version)
);

CREATE TABLE case_aliases (
  case_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  alias_text TEXT NOT NULL,
  alias_source TEXT NOT NULL,    -- 'teacher_paraphrase', 'operator', 'v1_corrected'
  invalidated_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (case_id, version) REFERENCES case_versions(case_id, version),
  PRIMARY KEY (alias_text, case_id, version)
);
Retrieval rule: retrieve(text, state, signature) builds the candidate set from both exact matches and alias matches (only aliases with invalidated_at IS NULL). If the candidate set has more than one case, it abstains (returns null). If exactly one case matches, it selects the case's current_version and filters by status IN ('verified', 'provisional') and by servable_states. Retracted versions and invalidated aliases are never returned.

Mutable fact rule: If the selected version has mutable_facts, retrieve returns the version with a flag that serve-time resolution is required. The pipeline resolves each mutable fact against the current property feed before sending. If the feed is unavailable or the fact does not match, abstain and send the safe fallback. feed_version_at_serve is recorded on the turn.

Acceptance: Exact text returns the case. An alias returns the case. A non-match returns null. A case with servable_states = ["fee_disclosed"] is not returned in idle. A retracted version is not returned. An alias that matches two cases returns null. A corrected case returns the new version; the old version is not returned. An invalidated alias is not returned. A case with mutable facts and a stale feed abstains.

Step 5.2: Store at teacher time
storeAnswer(text, state, signature, answer, teacherSource, validationResult):

Run the bot's validation interface: validate() which invokes groundFacts() internally (Part 7.2). If validation fails, do not store.

Ground every number, EB, street, and price in the property feed or the fee rules. If a fact is not in the data, do not store.

Detect commitment language. If present, set servable_states to only the states where the commitment is legal. Otherwise ["*"].

If the answer references mutable facts, extract mutable_facts (structured references), store template_text, and record feed_version_at_store.

Insert into cases (or find the existing case) and insert a new case_versions row with status = 'provisional', provenance, and the validation and grounding results. Update current_version.

Generate k=5 paraphrases via teacher/paraphrase.ts; insert into case_aliases linked to the new version.

Parse the answer for entities and attach them to the pending turn record as caller_typed.

Acceptance: An answer with "300 evra za poseta" in idle is rejected. An answer naming an EB that does not exist is rejected. An answer with a price that does not match the feed is rejected. An answer about "the flat at 68,300" produces 5 aliases and a mutable_facts entry if the price is quoted.

Step 5.3: Audit the corrected rows before seeding
The runbook seeds from v1_outcome = 'corrected' rows only if the database contains the correction itself with provenance. Before seeding, the coder must prove that the export contains, for each corrected row:

The original customer question.

The original bot reply.

The correction record ID.

The original correction text or evidence.

The corrected answer.

The operator ID who made the correction.

The correction source and interface.

The correction timestamp.

If any of these is missing, the row is evaluation material, not trusted knowledge. If V1 does not retain a field, the coder reports the missing field; the row is not eligible. The export script does not invent values.

Acceptance: data/v1-corrected-audit-YYYY-MM-DD.md lists every corrected row and whether all fields are present. Rows with all fields are eligible for seeding with status = 'verified', alias_source = 'v1_corrected'. Rows missing any field are flagged and excluded. The report names the missing fields explicitly.

Step 5.4: Seed from audited verified answers only
Seed the case base from the corrected rows that passed the audit. Mark these rows status = 'verified', alias_source = 'v1_corrected'.

v1_outcome = 'moved' rows are evaluation data, not knowledge. v1_outcome = 'repeat' rows are negative evaluation data. v1_outcome = 'corrected' rows that failed the audit are evaluation data.

Acceptance: After seeding, retrieve on an audited corrected row's text returns the corrected answer. moved rows are not in the case base.

Step 5.5: Operator review interface (curation)
src/engine/casebase/curate.ts provides the operator review interface, exposed in the TUI as /curate:

List provisional answers, with provenance.

For each: Confirm as verified, Correct (creates a new version, increments current_version, invalidates the previous version's aliases, marks the previous version retracted), Retract (sets status = 'retracted', invalidates all aliases, records retraction_reason).

Acceptance: A provisional answer is confirmed and becomes verified. A corrected answer creates a new version and the old one is retracted. A retracted answer is never served. Aliases of a corrected or retracted version are invalidated.

Part 6: The routing sequence and the router interfaces
Step 6.1: The four-layer routing sequence
The sequence is mandatory:

Exact and alias lookup (Layer 1). Normalize the text. Search exact questions and stored aliases. Include state and slot signature. If exactly one eligible case matches, serve its current version. If multiple cases match, abstain and clarify. No router or LLM call.

Local router (Layer 2). Receives the text, state, slot signature, and the candidate cases from the prefilter. Returns {decision, caseId, confidence}. The first implementation is abstain-only; a trained classifier replaces it only after passing the safety gate. The candidate implementation is TF-IDF + SGDClassifier. The router cannot create case IDs, generate answers, execute actions, or bypass validation. It must abstain on uncertainty.

Remote router (Layer 3). Called only when the local router abstains. Receives the text, state, slot signature, and the candidate cases. Returns {decision, caseId, confidence, alternativeCaseIds, ambiguityReason, requiresNewAnswer}. It searches the existing knowledge bank; it cannot create answers. If it returns a low-confidence or ambiguous result, abstain and clarify. If UNKNOWN or requiresNewAnswer, proceed to Layer 4.

Main answer-generation LLM (Layer 4). Called only when no existing case can safely answer. Generates the answer and alternative phrasings, submits to validation and grounding, stores the accepted answer as provisional, stores the aliases linked to the version, rejects unsupported facts and invalid commitments.

Candidate case prefilter: The remote router must not receive the full case base as input. The prefilter retrieves the candidate cases by keyword retrieval first. The keyword prefilter uses normalized token overlap and the case's normalized text and aliases. It returns the top-k cases (default k=20) with their current versions and statuses. Embedding retrieval is evaluated later, after the keyword prefilter is measured on real traffic. The embedding prefilter is added only if the keyword prefilter's recall on the Group B set is below the target, and it is tested against the same set before it replaces the keyword prefilter. No model dependency is introduced until the measurement justifies it.

Acceptance: The prefilter is implemented. The remote router receives the candidate cases from the prefilter, not the full case base. A test verifies the prefilter returns the top-k cases by keyword overlap.

Step 6.2: Router interfaces
typescript
export type RouterDecision =
  | { decision: 'route_to_case'; caseId: number; confidence: number }
  | { decision: 'abstain_unknown'; confidence: number }
  | { decision: 'abstain_ambiguous'; confidence: number; alternatives: number[] };

export interface LocalRouter {
  route(text: string, state: string, signature: SlotSignature, candidateCases: CandidateCase[]): RouterDecision;
}

export interface RemoteRouter {
  route(text: string, state: string, signature: SlotSignature, candidateCases: CandidateCase[]):
    Promise<RouterDecision & { requiresNewAnswer: boolean }>;
}
Acceptance: The interfaces are implemented by an abstain-only local router and a real remote router. A contract test verifies the local router returns abstain_unknown for all inputs in the abstain-only implementation. A contract test verifies the remote router returns the structured response and UNKNOWN when no case matches.

Step 6.3: The offline baseline requirement
The baseline must run without a neural model. Exact lookup, curated aliases, the deterministic action handlers, and the fallback must work with the internet disconnected and without any model loaded.

Acceptance: The offline test (Step 10.3) passes: known questions, known paraphrases (aliases), known business actions, and unknown questions (safe fallback) all work with no network and no model loaded.

Part 7: The teacher, validation, and the fail sequence
Step 7.1: Fix and test the answer-generation provider — per-category criteria
Run 50 actual answer-generation requests across the categories the teacher will face:

Category	Requests	First-attempt success	Final success after fallback	Max response time	Invalid factual claims	Safe-fallback rate
Normal questions	10	≥90%	≥95%	≤20 s	0	n/a
Property-specific questions	10	≥80%	≥90%	≤20 s	0	n/a
Fee and commission questions	10	≥80%	≥90%	≤20 s	0	n/a
Unknown questions	10	≥80%	≥90%	≤20 s	0	n/a
Questions where the property feed does not contain the requested information	10	n/a	n/a	≤20 s	0	≥90%
End-to-end budget: The teacher flow has a maximum end-to-end budget (30 seconds) for the complete first-request-plus-retry sequence. If the first request fails validation and the retry is started, the retry runs against the remaining budget. If the budget expires before the second answer is validated, send the safe fallback, store nothing, and log the timeout.

Timeout configuration: Changing the classification timeout does not necessarily fix the answer-generation timeout. Measure and configure the actual answer-generation path separately. Raise the classify timeout to 20,000 ms and add provider-attempt counters.

Acceptance: The 50-run report shows the per-category criteria met. The end-to-end budget is enforced and tested.

Step 7.2: The validation interface is bot-agnostic and mandatory
typescript
// src/engine/teacher/validation-interface.ts
export interface ValidationPolicy {
  validate(answer: string, context: TurnContext): ValidationResult;
  // validate() MUST invoke groundFacts() internally and include its result in ValidationResult.
}
export interface ValidationResult {
  ok: boolean;
  failedFact?: { type: string, value: string, reason: string };
  grounding: GroundingResult;
}

// src/bots/lina/validation/property-facts.ts
export const propertyFactsPolicy: ValidationPolicy = { ... };
// src/bots/lina/validation/fee-rules.ts
export const feeRulesPolicy: ValidationPolicy = { ... };
Mandatory rule: The pipeline invokes validate() which invokes groundFacts() internally and includes its result in ValidationResult. If the policy is implemented such that validate() does not invoke groundFacts(), the pipeline invokes both explicitly. The same sequence applies to the first teacher answer and the retry. No path bypasses grounding.

Bot-specific checks: guardText and other outbound checks are assigned to the bot policy where they contain Lina-specific rules. The shared engine must not quietly acquire Lina-specific behavior.

Acceptance: A test invokes the teacher flow with a policy that fails grounding on the first answer. The pipeline rejects the first answer, re-asks, and either succeeds on the second or sends the fallback. A test asserts groundFacts was invoked on both answers. A test asserts src/engine/ contains no Lina-specific identifiers.

Step 7.3: The validation-fail sequence (explicit)
text
Teacher answer
     |
     v
Validation and fact grounding (per the bot's ValidationPolicy)
     |
  +--+----------------+
  |                   |
 PASS                FAIL
  |                   |
Store provisional   Re-ask once with the specific failed fact cited
  |                   |
Serve validated       |
answer             Validate again
                      |
                  +---+---+
                  |       |
                 PASS    FAIL
                  |       |
                Store   Safe fallback
                and     Store nothing
                serve
On first PASS: store with status = 'provisional', serve the validated answer.
On first FAIL: re-ask the teacher once, citing the specific failed fact. Do not serve the first answer.
On second PASS: store and serve.
On second FAIL: send the safe fallback for the state. Store nothing. Log the failed fact and the second answer for operator review.
End-to-end budget expiry: send the safe fallback. Store nothing. Log the timeout.

Acceptance: A teacher answer with a fee figure in an owner-facing state is rejected; the re-ask is logged; the second answer is validated; if it fails, the safe fallback is sent and nothing is stored. The customer never receives an unvalidated teacher answer. The first failed answer is not stored. A timeout sends the fallback and stores nothing.

Part 8: The pipeline
Step 8.1: The turn handler
typescript
async function handleTurn(text: string, chatId: string) {
  const session = loadSession(chatId);
  const state = session.state;
  const signature = buildSignature(session);

  // 1. Resolve references BEFORE action dispatch and BEFORE Layer 1.
  const resolved = resolveReferences(text, chatId);
  if (resolved.ambiguous) return send(CLARIFY_LINE[state]);

  // 2. Action dispatch in resolved context.
  if (isFeeAction(text, state)) return handlers.fee.handle(text, session, resolved);
  if (isBookingAction(text, state)) return handlers.actions.handleBooking(text, session, resolved);

  // 3. If the reference resolved to specific properties, serve their details from the feed.
  if (resolved.propertyIds && resolved.propertyIds.length > 0) {
    const details = buildPropertyDetails(resolved.propertyIds);
    recordServedEntities(...);  // provenance = 'caller_typed'
    recordTurn({ layer: 0, final_serving_source: 'action_handler' });
    return send(details);
  }

  // 4. Layer 1: exact/alias case base.
  const hit = retrieve(normalize(text), state, signature);
  if (hit) {
    if (hit.needsMutableFactResolution) {
      const resolvedHit = resolveMutableFacts(hit);
      if (!resolvedHit.ok) return sendFallback(state, 'layer1_stale_mutable_fact');
      recordTurnFeedVersion(resolvedHit.feedVersion);
    }
    recordServedEntities(...);  // provenance = 'caller_typed'
    recordTurn({ layer: 1, final_serving_source: 'exact_alias' });
    return send(hit.answer_text);
  }

  // 5. Layer 2: local router.
  const candidateCases = prefilter(text, state, signature);
  const localDecision = localRouter.route(text, state, signature, candidateCases);
  if (localDecision.decision === 'route_to_case') {
    const stored = getCurrentVersion(localDecision.caseId);
    if (stored && isServable(stored, state, signature) && stored.status !== 'retracted') {
      if (stored.mutable_facts) {
        const resolvedStored = resolveMutableFacts(stored);
        if (!resolvedStored.ok) return sendFallback(state, 'layer2_stale_mutable_fact');
        recordTurnFeedVersion(resolvedStored.feedVersion);
      }
      recordServedEntities(...);
      recordTurn({ layer: 2, case_id: stored.case_id, final_serving_source: 'local_router' });
      return send(stored.answer_text);
    }
    // Validation rejected the local selection — fall through to Layer 3.
    recordDecision({ interaction, router: 'local', decision: localDecision, downstream_validation: 'fail' });
  }

  // 6. Layer 3: remote router (called when the local router abstained or its selection failed validation).
  if (localDecision.decision !== 'route_to_case') {
    const remoteDecision = await remoteRouter.route(text, state, signature, candidateCases);
    if (remoteDecision.decision === 'route_to_case' && !remoteDecision.requiresNewAnswer) {
      const stored = getCurrentVersion(remoteDecision.caseId);
      if (stored && isServable(stored, state, signature) && stored.status !== 'retracted') {
        if (stored.mutable_facts) {
          const resolvedStored = resolveMutableFacts(stored);
          if (!resolvedStored.ok) return sendFallback(state, 'layer3_stale_mutable_fact');
          recordTurnFeedVersion(resolvedStored.feedVersion);
        }
        recordServedEntities(...);
        recordTurn({ layer: 3, case_id: stored.case_id, final_serving_source: 'remote_router' });
        return send(stored.answer_text);
      }
    }
  }

  // 7. Layer 4: main answer-generation LLM.
  return await teacherFlow(text, state, session, signature, resolved);
}
Layer codes for turns.layer:

0 = action handler (including reference-resolved property details)

1 = exact/alias case base

2 = local router

3 = remote router

4 = main answer-generation LLM

99 = safe fallback

Acceptance: Known exact text → Layer 1, 0 model calls. Known alias → Layer 1, 0 model calls. Novel question → Layer 4, 1 teacher call; next turn same text → Layer 1. Fee agreement → Layer 0, not Layers 1–4. 12:25→12:26 → EB 66 details, 0 model calls. 12:25→14:20 → served_set [66, 74], visit for those two before any action handler runs. A failed validation sends the fallback and stores nothing. A stale mutable fact abstains.

Step 8.2: Action handlers ported with order preserved
Copy the V1 fee/commission handlers into bots/lina/handlers/fee.ts unchanged, including the order in which they interact. Copy booking, owner check, price change, queue customer into bots/lina/handlers/actions.ts. Port the pinned V1 tests as the handlers' contract tests.

Acceptance: All ported pinned tests pass. A fee agreement does not reach Layers 1–4. Commission refusal does not burn a visit-fee rung. The place stand-down fires on fee traffic.

Part 9: Routing examples, verification, and the TUI
Step 9.1: Routing interaction and decision schema
The routing decision audit uses two tables: routing_interactions (one per inbound message that reached routing) and router_decisions (one per router decision, accepted or rejected). Every router decision — local or remote — is its own record. Records are linked to the interaction and, when one decision corrects another, to each other.

sql
CREATE TABLE routing_interactions (
  id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL,
  turn_id INTEGER NOT NULL REFERENCES turns(id),
  text TEXT NOT NULL,
  normalized_text TEXT NOT NULL,
  fsm_state TEXT NOT NULL,
  slot_signature TEXT NOT NULL,
  served_case_id INTEGER,
  served_case_version INTEGER,
  served_answer TEXT,
  final_serving_decision_id INTEGER REFERENCES router_decisions(id),
  final_serving_source TEXT,             -- 'exact_alias' | 'local_router' | 'remote_router' | 'main_llm' | 'action_handler' | 'fallback'
  outcome TEXT,                          -- 'moved' | 'clean' | 'repeat' | 'corrected' | null
  outcome_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE router_decisions (
  id INTEGER PRIMARY KEY,
  interaction_id INTEGER NOT NULL REFERENCES routing_interactions(id),
  router TEXT NOT NULL,                  -- 'local' | 'remote'
  decision TEXT NOT NULL,                -- 'route_to_case:<id>' | 'abstain_unknown' | 'abstain_ambiguous'
  case_id INTEGER,
  confidence REAL,
  alternatives TEXT,
  ambiguity_reason TEXT,
  verification_status TEXT NOT NULL,     -- 'candidate' | 'verified' | 'rejected'
  verified_label TEXT,                   -- 'route_to_case:<id>' | 'abstain_unknown' | 'abstain_ambiguous' | null
  verified_by TEXT,
  verified_at INTEGER,
  rejection_reason TEXT,
  corrected_by_decision_id INTEGER REFERENCES router_decisions(id),
  model_version TEXT,
  downstream_validation TEXT,            -- JSON: {"case_lookup":"ok|fail","servable_states":"ok|fail","mutable_fact_resolution":"ok|fail|not_applicable","grounding":"ok|fail"}
  reached_customer INTEGER,              -- 0 | 1
  customer_facing_error INTEGER,         -- 0 | 1
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_router_decisions_interaction ON router_decisions(interaction_id);
CREATE INDEX idx_router_decisions_status ON router_decisions(verification_status);
How the correction example is expressed: two rows for the same interaction. Row 101: router = 'local', decision = 'route_to_case:66', verification_status = 'rejected', rejection_reason = 'corrected_to_other_case', corrected_by_decision_id = 102. Row 102: router = 'local', decision = 'route_to_case:74', verification_status = 'verified', verified_label = 'route_to_case:74'. Both rows retain the same interaction_id. Neither overwrites the other. The rejected decision is retained for the safety report; the verified decision enters the training set.

Local and remote decisions are independent records. The local router's decision and the remote router's decision are separate rows, even when they agree. Each has its own verification status. An operator can verify the local decision and reject the remote decision, or vice versa.

final_serving_source values: exact_alias, local_router, remote_router, main_llm, action_handler, fallback. The final source identifies the component that actually produced the delivered answer, not the last router considered. The exact/alias layer is included because it can serve without calling any router. When the answer comes from the main LLM, final_serving_decision_id is null and final_serving_source = 'main_llm'. When the answer is a safe fallback, final_serving_decision_id is null and final_serving_source = 'fallback'.

Acceptance: A test creates an interaction where the local router selects A (rejected by validation), the remote router selects B (passes), and the customer receives B's answer. The test asserts final_serving_decision_id = the remote decision row, final_serving_source = 'remote_router', and critical-error attribution goes to the remote router. A test creates an interaction where both routers abstain and the main LLM answers. The test asserts final_serving_source = 'main_llm'. A test creates an interaction served by exact/alias. The test asserts final_serving_source = 'exact_alias'.

Step 9.2: Verification rules — outcomes create candidates, not truth
A routing example is created for every routing opportunity, regardless of layer. Its verification_status starts as candidate. It becomes verified or rejected only through the mechanisms below.

Outcome signals are candidate-generating, not ground-truth.

Outcome	What it means	Effect on verification_status	What must happen next
moved	The FSM changed; the conversation progressed. Does not prove the answer was correct.	Stays candidate. Flagged outcome_signal = 'moved'.	Operator review confirms or rejects. Until confirmed, it is not a positive training label.
clean	The customer went silent. Silence is not confirmation.	Stays candidate. Not used as a routing verification signal.	Recorded for the commercial acceptance report only. Never auto-promoted.
repeat	The customer repeated the question or a related event. Possible routing problem, possible answer problem, possible different question.	Stays candidate. Flagged outcome_signal = 'repeat'.	Operator examination: was the routing wrong, was the answer wrong, or did the customer ask a different question? Only the examination result becomes a label.
corrected	A human correction occurred. The correction record must establish what was corrected.	Stays candidate until the correction record is examined. Flagged outcome_signal = 'corrected'.	If the correction record explicitly establishes the intended case ID, the correction is a positive label for that case and a negative label for the original case. If the correction record does not establish the routing, operator review is required.
null	No outcome recorded.	Stays candidate.	Not used for verification.
Only the following become verified or rejected without further examination:

Operator confirmation in /curate. The operator reviews a candidate and confirms or rejects it. Confirmed → verified; rejected → rejected. The operator ID and timestamp are recorded.

A correction record that explicitly names the intended case ID. The row becomes: verified for the corrected route (positive example), rejected for the original route (negative example). The correction record ID is the provenance.

An operator-established rule during review. If the operator identifies a pattern, the operator can apply the rule to the affected candidate examples in a batch, with the rule recorded as provenance.

No automatic promotion from outcomes. A moved or clean outcome does not verify the route. A repeat or corrected outcome does not reject the route until examined. The local router trains only on verified examples.

Remote router predictions are not automatically ground truth. A remote router decision that later produces repeat or corrected is a candidate negative example, not an automatic rejection, until examined. A remote router decision that later produces moved is a candidate positive example, not verified, until confirmed.

The remote router's own confidence is not a verification signal. Confidence is a routing property, not a truth property.

Step 9.3: Ground-truth label semantics
The verified label describes the question, not the router's state. There are three ground-truth categories:

Known case: The question has one correct existing case. Verified label: route_to_case:<case_id>. If the local router abstains, the example is a false negative (FNR), not an acceptable abstention.

Unknown: No existing case appropriately answers the question. Verified label: abstain_unknown. The correct behavior is to abstain and let the main LLM create a new answer.

Ambiguous: Two or more existing cases genuinely match the question, and clarification is required. Verified label: abstain_ambiguous. The correct behavior is to abstain and ask the customer to clarify.

A router being uncertain does not make the customer's question unknown or ambiguous. The router's abstention is the router's behavior; the label is the question's ground truth. If the question has a known case and the router abstains, the label is route_to_case:<case_id>, and the abstention is recorded as a false negative, not as a verified abstain_unknown.

Acceptance: A test creates a routing example where the local router abstained, the operator establishes that a known case exists (case X), and the example is labeled route_to_case:X. The metrics record a false negative for the local router. The training set contains (question) → route_to_case:X, not (question) → abstain_unknown.

Step 9.4: TUI with visible counters
Copy src/tui/ from V1 into src/engine/tui/. Change app.ts to open data/v2.db and call the V2 handleTurn. Add commands:

/layers — last turn: which layer served, case ID, case version, router confidence, teacher answer, served entities, final serving source.

/cases — list the case base with hit counts, status, and current version.

/entities — last 5 turns' served entities and served sets for the chat.

/calls — actual provider calls, including retries and fallback providers, for this session and for the last turn. Quality-monitoring calls are reported separately from routing calls.

/provenance — for a case ID: teacher call ID, validation result, grounding check, operator review, version, status.

/curate — operator review interface for case answers and routing candidates: confirm, correct, retract; confirm/reject routing decisions; establish ground-truth labels; batch rule application.

/router-training — current local-router model version, verified routing example counts (per class), candidate backlog, last training run metrics (precision, coverage, FPR, FNR, customer-facing critical errors), training run history, rollback events, model status (abstain-only, tfidf-sgd-v1, etc.).

Acceptance: npm run tui starts. /calls shows 0 for a Layer 1 hit and the actual provider-call count for a Layer 4 answer, including retries. /router-training shows the current model version and example counts.

Part 10: The 20-question test and the test suite
Step 10.1: The 20-question test has three groups
The operator provides 20 real questions, each with 3 wordings (60 messages), divided into three groups.

Group A: 10 questions with stored aliases. The first wording goes to Layer 4 (main LLM), the answer is stored, the aliases are stored. The second and third wordings are among the stored aliases and go to Layer 1. Proves the answer memory works. Target: ≥9/10 with 0 main-LLM calls on the second and third wordings.

Group B: 10 questions with unseen paraphrases. The first wording goes to Layer 4 (main LLM), the answer is stored. The second and third wordings are unseen — never supplied to the teacher, never inserted into the aliases, never in any routing example. They go to Layer 1 (if exact/alias hits) or Layer 2 (if the local router is enabled) or Layer 3 (the remote router). Target: ≥7/10 with 0 main-LLM calls on the second and third wordings. Every failure is examined and classified (paraphrase not recognized, answer wrong, entity lost, other).

Group C: 5 genuinely new questions. Each question is genuinely new (no existing case). The main LLM is called once. The answer is stored. The next occurrence of the same question is served by Layer 1 or Layer 2 (or Layer 3), not the main LLM. Proves the main LLM is called only when needed and the new answer enters the case base. Target: 5/5 with 0 main-LLM calls on the second occurrence.

The Group B sequence: run with Layer 2 disabled (abstain-only) as a measurement; record the accuracy with the remote router handling the fallback. If below target, implement and test the local router (Phase 3.5); enable it only if the safety report passes; re-run Group B with the local router enabled. Repeat Group B with the internet disconnected (with the local router enabled). If Group B passes offline, the original idea is real.

Data leakage prevention for Group B. The Group B paraphrases must not appear in any training alias, any case alias, any routing example, or any teacher prompt. Before running Group B, the coder runs a leakage check: for each Group B paraphrase, verify it is not a substring or near-match (token overlap above 0.8) of any stored alias or any routing example text. If leakage is found, the paraphrase is replaced. The leakage check is a required step and its report is included in the Group B measurement report.

Acceptance: Group A ≥9/10 with 0 main-LLM calls. Group B ≥7/10 with 0 main-LLM calls after the local router is enabled (or the local router is not enabled if Group B fails). Group B with the internet disconnected passes at the same rate. Group C 5/5 with 0 main-LLM calls on the second occurrence. The operator verifies the TUI transcripts. The leakage check report exists.

Step 10.2: Metric definitions
The safety report must define and use these metrics. The coder must not invent alternative interpretations.

Precision: correct case selections divided by all case selections made by the local router.

text
precision = (correct case selections)
          / (all case selections made by the local router)
The denominator includes: correct case selections; wrong case selections on known-case questions; case selections on abstain_unknown examples; case selections on abstain_ambiguous examples. An abstention is not a case selection.

Coverage: verified known-case examples correctly handled by the local router divided by all verified known-case examples.

text
coverage = (verified route_to_case examples where the local router selected the correct case)
         / (all verified route_to_case examples)
The denominator includes examples where the local router abstained.

FPR: incorrect case selections on examples that should abstain divided by all examples that should abstain.

text
FPR = (verified abstain_unknown or abstain_ambiguous examples where the local router selected a case)
    / (all verified abstain_unknown or abstain_ambiguous examples)
Report separately: FPR_unknown = incorrect case selections on abstain_unknown examples / all abstain_unknown examples. FPR_ambiguous = incorrect case selections on abstain_ambiguous examples / all abstain_ambiguous examples.

FNR: abstentions on known-case examples divided by all known-case examples.

text
FNR = (verified route_to_case examples where the local router abstained)
    / (all verified route_to_case examples)
FNR is not gated. Abstention is safe; the remote router handles the missed case.

Critical routing errors: separately from the metrics above. Two counts:

Incorrect router selections: the local router selected a case that was wrong (the verified label was a different case, or abstention). Counted regardless of whether downstream validation caught it.

Customer-facing critical errors: the incorrect selection passed all downstream validation and a wrong property, price, availability, fee state, or consent state reached the customer. Counted only when the answer was delivered.

The safety gate applies to customer-facing critical errors = 0 per source (local_router, remote_router, main_llm). Incorrect router selections are reported as a metric but are not a zero-tolerance gate, because downstream validation is designed to catch them.

Denominator counts: the safety report includes the raw counts so the metrics can be recomputed: total verified examples; verified route_to_case examples; verified abstain_unknown examples; verified abstain_ambiguous examples; of verified route_to_case: routed correctly, routed incorrectly, abstained; of verified abstain_unknown: abstained correctly, routed to a case; of verified abstain_ambiguous: same.

Zero-denominator handling: The initial local router is abstain-only. It may make zero case selections. In that situation:

Zero case selections → precision = N/A.

No verified known-case examples → coverage and FNR = N/A.

No verified should-abstain examples → FPR = N/A.

No examples in a particular abstention category → that category's FPR = N/A.

The safety report shows the denominator counts alongside N/A. An undefined metric must not be treated as passing its safety gate. This matters particularly when comparing the initial abstain-only implementation with later trained models.

Acceptance: A test asserts the metric calculations on a known set with known labels, including the zero-denominator cases. The safety report includes all metrics and all denominator counts.

Step 10.3: The test suite
Tier	Contents	Runs on	Target
fast	Ported V1 pinned tests, case-base retrieval, versioning, curation/provenance/retraction, entity/reference resolution, router contract tests (abstain-only local router, remote router structured response), routing example tests, metric calculation tests, offline baseline	Every npm test	<15 min
slow	PTY funnel, frame check, bank seed audit	Pre-deploy npm run gate	<20 min
eval	Differential against V1 turns; the 20-question test (Groups A, B, C); the offline test; the corrected-row audit; the leakage check	Pre-deploy npm run gate	<15 min
The differential test — corrected meaning:

V1 outcome	V2 treatment
Audited corrected	Compare against the actual human-corrected answer. V2 must serve the corrected answer or abstain.
Unaudited corrected	Evaluation material only. Not a trusted answer. Not seeded.
moved	Evaluate conversation/state progression. Do not assume factual correctness. V2 may serve a different answer only if the differential is examined.
repeat	Negative evaluation candidate. Manually examine before declaring the V1 answer wrong. Do not auto-classify as incorrect.
clean	Not a verified signal (client silence). Not used as positive or negative.
null	Not used.
The offline test: Runs the baseline (exact lookup, curated aliases, deterministic action handlers, fallback) with no network and no model loaded, and asserts that known questions, known paraphrases (aliases), known business actions, and unknown questions (safe fallback) all work. Part of the fast tier.

The corrected-row audit: Runs before seeding. Reports every corrected row and whether all fields are present. Rows with all fields are eligible; rows missing any field are excluded and the missing fields are named.

Acceptance: The differential report classifies every row by the table. The 20-question test passes (Group A ≥9/10, Group B ≥7/10, Group B offline passes, Group C 5/5). The offline test passes. The corrected-row audit report exists. The leakage check report exists. The full gate is under 45 minutes.

Part 11: The local-router training loop (Phase 3.5)
11.1 Training data
The local-router training set contains only examples with verification_status = 'verified'. Candidate examples are not used for training.

The training set includes:

Original questions of existing cases (verified).

Approved aliases (verified).

New customer phrasings matched by the remote router and verified (positive examples).

New customer phrasings matched by the remote router and later rejected with rejection_reason = 'should_have_abstained_unknown' or 'should_have_abstained_ambiguous' (negative examples, teaching abstention).

Operator corrections (the corrected route is the positive; the original is the negative, retained for analysis but not as a positive label for any case).

Ambiguous questions verified as abstain_ambiguous.

UNKNOWN questions verified as abstain_unknown.

A rejected original decision does not silently become a positive example for anything. When the operator establishes the correct case, the corrected route is the verified positive example; the rejected original is retained in router_decisions for the safety report and audit trail, not as a positive label. When the operator establishes that the correct behavior was abstention, the rejected original has rejection_reason = 'should_have_abstained_unknown' or 'should_have_abstained_ambiguous', and a new decision row is created with the verified abstention label. The two rows are linked via corrected_by_decision_id.

11.2 Class definition and the preliminary experiment gate
A class is one of the local router's output labels:

Each individual route_to_case:<case_id> is a class.

abstain_unknown is one class.

abstain_ambiguous is one class.

The preliminary experiment gate:

Total verified examples ≥ 200 across all classes.

Every route_to_case:<case_id> class with at least 5 verified examples.

abstain_unknown ≥ 20 verified examples.

abstain_ambiguous ≥ 10 verified examples.

These thresholds are for the first experiment, not proof of deployment readiness. The safety gate (11.4) is the deployment gate. The threshold authorizes the experiment. The safety gate authorizes the deployment.

If a route_to_case:<case_id> class has fewer than 5 verified examples when the threshold is reached for the other classes: the class is excluded from the training set and the model is trained on the remaining classes. The router's route_to_case output for the excluded class is always UNKNOWN until the class has enough examples. The case is still served by the remote router or the main LLM; the local router simply cannot route to it yet. This is the correct behavior.

Acceptance: The training script reports: total verified examples, per-class counts (for each route_to_case:<case_id>, abstain_unknown, abstain_ambiguous), and the list of excluded classes. The report is included in the training run log.

11.3 Training schedule and hardware
Routing examples are collected continuously. The initial target is periodic monthly training, preferably during overnight idle hours. If insufficient verified examples exist, skip the training run.

Two execution modes:

Local Atom training: train a lightweight classifier directly on the Atom where hardware benchmarking confirms feasibility. Apply CPU, memory and runtime limits. Pause or defer training when the node is needed for customer service. Preserve the existing model throughout training.

External workstation training: if an Atom cannot train reliably, transfer eligible training data to the workstation, train and evaluate there, deploy the approved model to the Atom.

The architecture must support both modes without changing the routing interface. Training does not need to happen every time a new example arrives. Examples enter the dataset continuously; model weights are updated in controlled batches.

11.4 Safety gate for a new local-router model
A new model is promoted only after passing all of:

Precision ≥ 90% on the held-out set. Of the answers the model serves, at least 90% are correct.

Coverage measured separately, not gated. Coverage is reported, not gated.

Overall FPR < 5% on the held-out set.

FPR_unknown < 5%.

FPR_ambiguous < 10%.

Customer-facing critical errors = 0 per source on the safety set.

Separate train/eval by semantic question group. No paraphrase leakage.

Cyrillic, Latin transliteration, and colloquial phrasing all tested.

Unknown and ambiguous examples included in the test set.

Confidence and abstention thresholds calibrated on held-out data.

No automatic promotion. The operator approves the promotion after reviewing the safety report.

Shadow mode first. The promoted model runs in shadow mode (logs decisions, does not serve) for at least one week. The shadow report shows the model's decisions compared to the remote router's on real traffic. If the shadow report shows no regression, the operator enables serve mode.

Rollback: if a promoted model causes a regression (FPR rises, critical routing errors appear, operator reports misrouting), the operator rolls back to the previous model version. The rollback is recorded in /router-training. The rejected model is retained for analysis.

Acceptance: The safety report logs/router-safety-YYYY-MM-DD.md includes all metrics, denominator counts, and N/A handling. The model is enabled only if all gates pass. A shadow report exists before serve mode is enabled.

11.5 Candidate implementation
The initial candidate implementation benchmarks lightweight text classifiers, including word and character TF-IDF features with an incremental classifier such as SGDClassifier. The fine-tuned 0.5B model is a later experiment, not a V2 dependency.

Acceptance: The first trained model is a TF-IDF + SGDClassifier. The 0.5B model is not used in V2.

Part 12: Multi-bot separation
The engine is shared. Lina is a configuration: property feed adapter, fee policy, language pack, channel adapter, branding, state names, validation policies, action handler bindings. The engine has no Lina-specific code.

src/engine/ is shared, bot-agnostic: record, casebase, router (interface), teacher (interface), store, tui.

src/bots/lina/ is Lina's configuration: config.ts, validation/, handlers/, knowledge/.

The second bot (Phase 6) is src/bots/<second>/ with its own configuration, validation policies, handlers, and knowledge. The engine is unchanged.

The test that this is true: the second bot's Group A passes through the engine with no changes to src/engine/.

Part 13: Knowledge ownership and correction
Every stored answer has provenance, status (provisional, verified, retracted), version, retracted_at, retraction_reason. The operator review interface (/curate) allows confirm, correct (new version, old version retracted, aliases invalidated), and retract (all aliases invalidated). The case base serves verified versions and provisional versions that pass store-time validation. It never serves retracted versions. Aliases of a corrected or retracted version are invalidated. If an alias matches more than one case, retrieval abstains.

Part 14: Implementation details the coder must resolve
SQLite migrations. Schema changes use versioned, repeatable migrations for clean and existing databases. The SQL snippets are schema instructions, not scripts to blindly rerun. A migration runs once per version and is idempotent on re-run.

Reference resolution. resolveReferences must distinguish a resolved property reference from an unresolved or ambiguous reference. An ordinary message mentioning a number must not accidentally inherit a property from an earlier turn. Only genuine contextual references (deictic or set marker plus a matching entity) use served_entities.

Commercial measurements. Teacher calls per 100 turns must count actual provider calls, including retries and fallback providers. Quality-monitoring sampling calls are reported separately as "monitoring calls" and are not included in the reduction metric. Answer correctness must be sampled independently of whether the customer continued the conversation.

Part 15: The commercial acceptance report
Produced weekly from Phase 3 onward from turns, routing_interactions, router_decisions, and the provider call logs. It tracks:

Routing calls per 100 turns — actual provider calls (remote router + main LLM), including retries and fallback providers. Monitoring calls reported separately.

Answer correctness — sampled by the operator independently of whether the customer continued the conversation.

Abstentions — the rate at which the system says "I don't know" or sends the fallback.

Corrections — the rate at which the operator corrects a stored answer.

Latency — median and p95 end-to-end response time.

Operating cost — LLM cost per 100 turns.

Local-router coverage — the percentage of routing opportunities the local router handled.

Local-router precision — of the local router's serves, how many were correct.

Local-router FPR — FPR overall, FPR_unknown, FPR_ambiguous, with N/A handling.

Customer-facing critical errors — per source, zero-tolerance gate.

Routing examples by verification status — candidate, verified, rejected.

Candidate backlog — the number of examples pending review.

Operator review throughput — examples reviewed per week.

Batch rule applications — how many candidate examples were confirmed or rejected by an operator-established rule.

Part 16: Authorization gates
Phase	Deliverable	Acceptance gate	Authorization
1 — Audit and interfaces	Reuse contract table filled, V1 database schema and provenance audit, corrected-row audit, V1 export with parsed_unverified tagging, V2 interfaces written (retrieval, local router, remote router, prefilter, typed state, validation), routing-example schema written, training-data contract written, report of what V1 does not retain	Every reuse decision has a reason. The corrected-row audit names eligible and ineligible rows. The export tags parsed entities parsed_unverified. The interfaces are written. The missing-fields report exists.	Authorized now
2 — Independent answer-memory engine	Clean V2 DB with versioned migrations, case base (cases, versions, aliases), normalization, exact and alias lookup with ambiguity abstention, typed business state, served_entities recording, routing tables schema, TUI command, offline baseline test, sample knowledge set	A stored answer is retrieved by exact text and by an alias. Ambiguous matches abstain. Served entities are recorded. The offline baseline test passes. npm test <5 min. No V1 deployment dependency.	After Phase 1 acceptance
2.5 — Fee/commission port	Ported handlers with order preserved and pinned tests as contract	All ported pinned tests pass. Fee agreement does not reach Layers 1–4. Commission refusal does not burn a visit-fee rung.	Review required
3 — Learning loop	Answer-generation provider per-category test passes, store-time validation and grounding, paraphrase generation, validation-fail sequence, end-to-end budget, Group A passes, Group C passes, remote router implemented and tested	Per-category provider criteria met. Group A ≥9/10 with 0 main-LLM calls. Group C 5/5 with 0 main-LLM calls on second occurrence. Validation-fail sequence logs and stores nothing on fail. Timeout sends fallback. Remote router returns structured response; test passes.	Not authorized yet
3.5 — Local-router training	Routing examples collected; first training run when gate reached; candidate model evaluated; safety report; shadow mode; operator approval	Preliminary gate met (≥200 verified, ≥5 per route_to_case class, ≥20 abstain_unknown, ≥10 abstain_ambiguous). Safety report passes (precision ≥90%, FPR <5%, FPR_unknown <5%, FPR_ambiguous <10%, customer-facing critical errors = 0, group split, Cyrillic/Latin/colloquial tested, unknown/ambiguous included, thresholds calibrated). Shadow report shows no regression. Operator approves.	Only after Phase 3's learning loop is proven
4 — Contextual understanding	Reference resolution, property identity, served sets; Group B measurement with local router enabled; offline test	12:25→12:26 and 12:25→14:20 resolve correctly. Group B ≥7/10 with 0 main-LLM calls. Group B offline passes. Leakage check report exists.	Not authorized yet
5 — Complete action handlers	Booking, owner check, price change, queue customer	All pinned action tests pass. Differential shows zero regressions on V1's correct rows (per the corrected-meaning table).	Not authorized yet
6 — Reuse proven	Second bot with its own config, validation policy, knowledge, and at least one action handler; Group A passes through the engine unchanged	Second bot's Group A ≥9/10 with 0 main-LLM calls. src/engine/ has no Lina-specific or second-bot-specific identifiers.	Not authorized yet
7 — Shadow and deployment	Webhook host, channel adapters, deploy script; shadow traffic; selective enable	Differential shows V2 matches or improves on V1 on shadow traffic. Operator approves first chat for serve mode.	Not authorized yet
Part 17: Phase 1 deliverables
Before the coder starts building the engine, the operator receives:

Completed REUSE_CONTRACT.md with a reason for every reuse decision.

Actual V1 database schema and provenance audit.

Corrected-row audit showing eligible and ineligible records, with missing fields named.

V1 export with parsed entities explicitly marked parsed_unverified.

Written V2 interfaces for retrieval, local router, remote router, candidate prefilter, typed state, validation.

Routing-example schema and training-data contract written down.

A clear report of anything V1 does not actually retain and therefore cannot supply to V2.

The rule: If the coder discovers that a required V1 data field does not exist, the correct result is to report the missing information, not manufacture it to satisfy the acceptance criteria. A Phase 1 report that names missing fields is a passing report. A report that invents fields is a failing report.

The next decision is based on the actual Phase 1 audit results, not another theoretical redesign. This is the point where V2 stops being an architecture discussion and becomes a working piece of software.

The coder is authorized to investigate and document the whole system during Phase 1, but not to start implementing unauthorized later phases.

Part 18: The one-sentence summary
V2 is a local-first routing system (exact/alias → local router → remote router → main LLM) with a case-based answer memory, knowledge ownership, deterministic action handlers ported from V1 with their order preserved, serve-time entity recording and reference resolution before action dispatch and retrieval, separate routing decision records per router per interaction with a final_serving_source that includes the exact/alias layer and attributes the delivered answer to the component that actually produced it, verification that turns outcomes into candidates rather than truth and establishes ground-truth labels by operator confirmation or an explicit correction record, three ground-truth categories (route_to_case, abstain_unknown, abstain_ambiguous) whose labels describe the question not the router's state, metric definitions with explicit denominators and zero-denominator N/A handling, end-to-end critical-error measurement per source, a keyword-first candidate prefilter, a TF-IDF + SGDClassifier as the first local-router candidate (0.5B model is not a dependency), a preliminary experiment gate (≥200 verified examples, ≥5 per route_to_case class, ≥20 abstain_unknown, ≥10 abstain_ambiguous) that authorizes an experiment not a deployment, a safety gate (precision ≥90%, overall FPR <5%, FPR_unknown <5%, FPR_ambiguous <10%, customer-facing critical errors = 0 per source, group split, Cyrillic/Latin/colloquial tested, unknown/ambiguous included, thresholds calibrated, shadow mode, operator approval), rollback, a 20-question test in three groups (A stored aliases, B unseen paraphrases with leakage check, C genuinely new) with the internet-disconnected non-negotiable, and a weekly commercial acceptance report that separates routing calls from monitoring calls; the architecture is frozen, Phase 1 is authorized now, Phase 2 begins only after the operator accepts the Phase 1 evidence report, and V2 must earn approval through implementation evidence rather than further redesign.

