V2 Runbook — Complete, Frozen, with Class-Fix Protocol, Lexicon, Typos, Script, and Language
Audience: The coder. Owner: The operator.
Status: Architecture frozen. This is the single governing specification for V2. It consolidates the four-layer local-first routing architecture, the case base, the knowledge ownership, the deterministic action handlers, the verification rules, the metric definitions, the safety gate, the class-fix protocol, the lexicon, the typos, the script and language dimensions, the resolution architecture, the tests, the report format, and the authorization boundaries. Nothing is left for the operator to specify later. The coder executes; the operator accepts the Phase 1 evidence report, answers the architecture question, and runs the TUI verification.

Precondition for starting: CODER_MEMORY.md is in force. Every change follows the class-fix protocol, the two-prompt rule, the two-turn rule, the architecture question, and the acceptance gate. If the coder has not read the file this session, the session does not start. The Phase 1 evidence report must be accepted by the operator before Phase 2 begins.

Governing rule: If the coder discovers that a required V1 data field does not exist, the correct result is to report the missing information, not manufacture it to satisfy the acceptance criteria. A Phase 1 report that names missing fields is a passing report. A report that invents fields is a failing report.

Part 0: What V1 taught us
V2 preserves the verified behavior V1 achieved and replaces the mechanisms that produced the failures. The fee/commission ladder, the commission isolation, the place stand-down, the disclosure-turn rule, and the property identity precedence are preserved as deterministic action handlers with their order intact and their pinned tests as the contract. The answer path, the learning loop, the state model, and the routing decision are rebuilt because V1's mechanisms for them produced the failures documented below.

1. The routing order, not the regexes, is the bug surface. V1 has 149 lanes and 128 router rows; the same semantic question is answered in multiple places and precedence decides. V2 has one decision per answer, and the decision is a retrieval, not an ordered chain. Actions are Layer 0, deterministic handlers ported with their order preserved. Answers are Layers 1–4, retrieval. (Pattern 7.)

2. The reply's meaning must be recorded at send time. V1's 12:26 "490 не се појавува" and 14:20 "both scheduled EB 82" and 22:14 "становиве → EB 85 alone" happen because the reply's entities and set and offer were thrown away after sending. V2 records served_entities, served_set, and pendingProposal (with promisedSet and promisedAction) on every answer before any other resolution. Only caller-typed entities are authoritative; parser-derived entities are tagged parsed_unverified. (Patterns 1, 2, 10, 11.)

3. The learning label must be verified, not inferred from silence. V1's classifier learned the LLM's own verdict filtered by "client went quiet." The one training attempt failed at 50% vs. a 66.7% majority baseline. V2's router training uses only verified labels established by operator confirmation or an explicit correction record. Outcomes create candidates, not truth. (Pattern 3.)

4. The teacher must actually answer. V1's remote classifier timed out on 60% of the turns it was attempted. V2 tests the answer-generation provider per category before distilling anything from it. (Pattern 4.)

5. undefined cannot mean four things. V1's 161-field slot bag overloads undefined to mean never asked, not applicable, released, and cleared. V2 has a small typed business state with explicit unknown/provided(value)/declined for the fields that drive actions and retrieval keys. (Pattern 5.)

6. The unit of correction is the semantic class, not the predicate. V1 fixed each phrasing at the predicate that fired, and the bug reappeared on the next phrasing. V2 fixes the class: the class table is the failing test, the fix is the grammar, the record, the resolver, or the handler contract. (Pattern 6.)

7. Architecture is decided before it is built. V1 was built one forward pass at a time; the aggregate is 27,833 lines and a learned tier that never learned. V2's architecture questions are answered in this runbook before any code. (Section 6.5 of the memory file.)

8. Offline is the destination. V1 can operate without the LLM for most turns only because of regexes, not because of learned memory. V2's baseline — exact lookup, curated aliases, deterministic action handlers, fallback — runs with the internet disconnected and no model loaded. The remote LLM is a teacher and an optional enhancement, not a runtime dependency.

9. The set-marker, landmark-anchor, answer-form, comparison-request, distance-mention, and promised-set classes are grammar classes. They are fixed by a grammar (the set-reference resolver, the landmark-anchor grammar, the answer-form grammar, the comparison-handler contract, the distance-mention record, the promised-set record), not by adding one phrasing to a list. The class table is the structural forms × the lexicon variants × the script × the language × the typo variants. (Patterns 1, 2, 9, 10, 11, 12.)

Part 1: What V2 is
V2 is a local-first routing system with a case-based answer memory, a knowledge-ownership layer, a deterministic action layer, a local router, a remote router, and a main answer-generation LLM. It has five layers, one record, one resolver, and one class-fix protocol.

The record. Every answer served records what it named (properties, prices, distances, streets, landmarks) and what set was served and what proposal was made. This is served_entities, served_set, and pendingProposal. Caller-typed entities are authoritative. Parser-derived entities are tagged parsed_unverified and are not used for reference resolution.

Layer 0: action dispatch. Fee agreement, commission refusal, contact provision, visit time acceptance, booking, owner check, price change, queue customer, comparison. These are deterministic handlers. The routers and the main LLM never emit an action. The handlers are ported from V1 with their order preserved and their pinned tests as the contract. The handler set contract: one property → act on it; two or more → act on each (never silently pick one, never let the set grow, never serve a card instead of the action, never call a single-property answer "a comparison", never let the dynamic fallback answer a computable comparison).

Layer 0.5: knowledge ownership. Every stored answer has provenance, a status (provisional, verified, retracted), a version, and a retraction path. A provisional answer is served only after passing store-time validation. A verified answer has been confirmed by the operator review interface or came from an audited corrected outcome. A retracted answer is never served and its aliases are invalidated. The case base is curated, not append-only.

Layer 1: exact and alias lookup. A case base keyed on (normalized_text, fsm_state, slot_signature) with aliases. An exact or alias hit serves the stored answer with zero model calls. Retrieval abstains on ambiguity (more than one candidate case). Mutable facts are resolved against the current property feed at serve time.

Layer 2: local router (optional, abstain-only by default). A pluggable router interface that takes (text, state, slot_signature, candidateCases) and returns {decision, caseId, confidence}. The first implementation is abstain-only. A trained local classifier replaces the abstain-only implementation only after passing the safety gate. The first candidate implementation is a word and character TF-IDF classifier with an incremental SGDClassifier, trained on verified routing examples. The fine-tuned 0.5B model is a later experiment, not a V2 dependency. The router cannot create case IDs, cannot generate answers, cannot execute actions, cannot bypass validation, and must abstain on uncertainty.

Layer 3: remote router. An LLM call that takes (text, state, slot_signature, candidateCases) and returns {decision, caseId, confidence, alternativeCaseIds, ambiguityReason, requiresNewAnswer}. It searches the existing knowledge bank and identifies an appropriate existing case. It cannot invent case IDs, create answers, execute actions, or make commitments. A remote match passes the same validation as a local match. If it returns UNKNOWN or an ambiguous result, the main LLM is called.

Layer 4: main answer-generation LLM. The remote LLM, called only when no existing case can safely answer the question. It generates the customer-facing answer and alternative question phrasings, submits them to validation and grounding, and stores an accepted answer directly in the knowledge bank as provisional with provenance and version. It stores generated variants as aliases linked to that version. It rejects unsupported facts and invalid commitments. It builds knowledge; it does not train the router.

The sequence is mandatory: exact/alias → local router → remote router → main LLM. The local router always gets the first opportunity after exact/alias lookup. If it cannot safely identify an existing case, the remote router gets the next opportunity. The main LLM is used only when neither router can find a suitable existing answer.

The resolver. resolveReferences(text, chatId) is the class-aware resolver. It has four paths, in this order: the served-entity path (deictic and distance mention), the pending-proposal path (answer to a previous yes/no action proposal), the promised-set path (answer to a previous offer to show a set), and the set-marker path (reference to a set the previous reply served). It runs before action dispatch, before Layer 1, and before the fallback. It uses the lexicon and the typo rules and the script and language normalization.

The invariant that makes V2 safe: neither the router nor the main LLM can execute business actions or make binding commitments. Layer 0 protects business actions. Knowledge validation protects factual answers. Both are necessary. A wrong property price, distance, availability statement, or fee explanation can damage the customer relationship even if it does not execute a booking. The customer must never receive an unvalidated teacher answer.

The invariant that makes the baseline work offline: exact lookup, curated aliases, the deterministic action handlers, and the fallback work with the internet disconnected and no model loaded. The local router, remote router, and main LLM are optional components; they are never required for the baseline to operate.

Part 2: What V2 takes from V1 — reuse contract
V2 does not copy V1's modules blindly. Before copying any module, the coder fills the reuse contract table in Phase 1. Each row has five columns: what problem the module solves, its interface, its dependence on V1's 149-lane architecture, its testability, and the reuse decision.

Module	Decision	Contract
Fee/commission handlers (detectFeeNag, detectFeeWhy, detectFeePaymentAgreement, isFeeTraffic, isFeeFrame, isFeeAmountClaim, detectProvisionResistance, detectNegatedAgreement, disclosure-turn clearing, provision ladder)	Reuse with contract test	Copy the handlers with their order preserved. Port the pinned tests as the handler's contract. The order is: fee ladder vs. place stand-down, visit subject vs. term, commission isolation. A handler that drops the order is a V2 bug. Lives in bots/lina/handlers/fee.ts.
Commission isolation (tests/fee-serve-routing.test.ts)	Reuse with contract test	Port the test unchanged.
Place stand-down (detectWhereIs fee veto and its sibling vetoes)	Reuse with contract test	Copy the vetoes. Port the pinned tests.
Property identity precedence (explicit EB wins, unique mention outranks slot, studio authoritative, last presented = presentedIds[last])	Reuse with contract test	Copy the precedence rules. Port the mention-resolve and property-focus pinned tests.
FSM transition table (15 states, 22 events, illegal = STAY)	Reuse	Copy machine.ts. It has no lane-chain dependency.
Outbound invariant layer (sendRaw, guardText, absence guard, send budgets)	Reuse	Copy. Extend sendRaw to accept the typed entities, set, and proposal parameters. Lina-specific outbound rules move to bots/lina/validation/.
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
        proposal.ts           # pendingProposal with promisedSet and promisedAction
      casebase/
        store.ts              # cases, case_versions, case_aliases, served_set
        retrieve.ts           # exact + alias lookup; abstain on ambiguity; mutable-fact check
        normalize.ts          # copied from V1 + script/language normalization
        curate.ts             # operator review: confirm, correct, retract
      resolver/
        resolve.ts            # the four resolution paths (served-entity, pending-proposal, promised-set, set-marker)
        set-markers.ts        # the set-reference resolver grammar
        landmarks.ts          # the landmark-anchor grammar
        answer-forms.ts       # the answer-form grammar
        normalize-script.ts   # the transliteration table, the diacritic omission, the ambiguous transliteration, the script/language normalization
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
          comparison.ts       # the comparison handler (price per m² list, comparison of prices per square)
        knowledge/
          feed.ts
          seed/
  scripts/
    build-lexicon.ts          # the lexicon query and the transliteration table
    generate-typos.ts         # the typo rules
  tests/
    pinned/                   # V1 pinned tests for fee/commission/property/place
    record/                   # served_entities, served_set, pendingProposal tests
    resolver/                 # the four resolution paths tests
    class-tables/             # the class tables for the set-marker, landmark-anchor, answer-forms, comparison, distance-mention, promised-set classes
    router/                   # local/remote router contract tests; routing example tests
    actions/                  # ported action handler contract tests
    offline/                  # the offline baseline test
    eval/                     # differential against V1 turns; the 20-question test; Group C
  data/
    v1-turns-*.jsonl
    v1-corrected-audit-*.md
    lexicon-*.json
    lexicon-*-typos.json
Acceptance: npm run typecheck exits 0. npm test passes the copied pinned tests. CODER_MEMORY.md, AGENTS.md, REUSE_CONTRACT.md, scripts/build-lexicon.ts, and scripts/generate-typos.ts are in the repository root or the scripts directory.

Step 3.2: Export V1's real turns as the evaluation corpus
Write scripts/export-v1-turns.ts on V1. It reads chat_log and classify_turns from data/tui.db and writes data/v1-turns-YYYY-MM-DD.jsonl. Every parsed entity is tagged parsed_unverified. The correction object is populated only from actual V1 data; if V1 does not retain a field, the export script leaves it null and the audit report records the missing field.

Step 3.3: Week 1 deliverable — the smallest independent answer-memory engine
The first deliverable is the answer-memory engine alone, independent of V1: a clean V2 database with versioned migrations; the case base (cases, case_versions, case_aliases, turns, served_entities, routing_interactions, router_decisions); normalization (including the script and language normalization); exact and alias lookup with ambiguity abstention; the typed business state; served_entities recording from typed entities passed by the caller; a small sample knowledge set; a TUI command that shows the case base, the last turn's served entities, and the last turn's served set; the offline baseline test passing for exact and alias lookups. No dependence on V1's deployment script, webhook, channel adapter, or business handlers.

Acceptance: A stored answer is retrieved by exact text and by an alias. Served entities are recorded. The offline baseline test passes for exact/alias. npm test passes in under 5 minutes.

Step 3.4: Phase 2.5 — port the fee/commission/booking/comparison handlers
Port the fee/commission handlers and their pinned tests into bots/lina/handlers/fee.ts, the booking/owner-check/price-change/queue-customer handlers into bots/lina/handlers/actions.ts, and the comparison handler into bots/lina/handlers/comparison.ts. The port is contract-driven, order preserved. The handler set contract: one property → act on it; two or more → act on each (never silently pick one, never let the set grow, never serve a card instead of the action, never call a single-property answer "a comparison", never let the dynamic fallback answer a computable comparison). The comparison handler runs before the dynamic fallback.

Acceptance: All ported pinned tests pass. A fee agreement does not reach Layers 1–4. Commission refusal does not burn a visit-fee rung. The place stand-down fires on fee traffic. The comparison handler serves the comparison list for the set.

Part 4: The record and reference resolution
Step 4.1: served_entities, served_set, pendingProposal schema and record
sql
CREATE TABLE turns (
  id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL,
  text TEXT NOT NULL,
  normalized_text TEXT NOT NULL,
  fsm_state TEXT NOT NULL,
  slot_signature TEXT NOT NULL,
  layer INTEGER NOT NULL,                -- 0 | 1 | 2 | 3 | 4 | 99
  case_id INTEGER,
  case_version INTEGER,
  served_answer TEXT NOT NULL,
  served_set TEXT NOT NULL DEFAULT '[]',
  feed_version_at_serve TEXT,
  final_serving_source TEXT,             -- 'exact_alias' | 'local_router' | 'remote_router' | 'main_llm' | 'action_handler' | 'fallback'
  outcome TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE served_entities (
  id INTEGER PRIMARY KEY,
  turn_id INTEGER NOT NULL REFERENCES turns(id),
  chat_id TEXT NOT NULL,
  type TEXT NOT NULL,                    -- 'property' | 'price' | 'distance' | 'street' | 'landmark'
  property_id INTEGER,
  anchor TEXT,
  distance_m INTEGER,
  value REAL,
  unit TEXT,
  provenance TEXT NOT NULL DEFAULT 'caller_typed',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_served_entities_chat ON served_entities(chat_id, turn_id);

CREATE TABLE pending_proposals (
  id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL,
  turn_id INTEGER NOT NULL REFERENCES turns(id),
  question TEXT NOT NULL,
  action TEXT NOT NULL,                  -- 'book_visit' | 'contact_owner' | 'fee_agreement' | 'visit_time' | 'compare_properties' | 'present_set' | 'show_promised_set'
  resolved_set TEXT NOT NULL,            -- JSON: {propertyIds: [66, 78], recommended: 66, alternative: 78, all: [66, 74, 78]}
  promised_set TEXT,                     -- JSON: the offered set (IDs or criteria)
  promised_action TEXT,                  -- 'show_promised_set'
  source TEXT NOT NULL,                  -- 'served_entities' | 'served_set' | 'comparison'
  ttl_turns INTEGER NOT NULL DEFAULT 5,
  answered_at INTEGER,
  answer_text TEXT,
  answer_resolution TEXT,                -- JSON: the resolved action + set after the answer
  superseded_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_pending_chat ON pending_proposals(chat_id, answered_at);
recordServedEntities(turnId, chatId, entities, servedSet) writes the rows. Every row written by V2's pipeline has provenance = 'caller_typed'. Rows imported from V1 export have provenance = 'parsed_unverified' and are never used for reference resolution.

Step 4.2: The caller passes typed entities, the set, and the proposal
sendRaw(session, text, source, entities?, servedSet?, proposal?) accepts typed entities, the served set, and the pending proposal from the layer that served the answer. The caller knows the facts: EB 66, the 490 m to Leninova, the 10 m to Roosevelt, EB 74, the 170 m to Roosevelt, the served set [66, 74], the proposal question and its resolved set. It passes them. The prose parser runs only as a fallback and logs a parse miss. A parse miss is a bug in the caller and is a separate ticket.

Acceptance: The 12:25 reply path passes the typed entities and the served set to sendRaw. The 19:19 reply path passes the typed proposal with its resolved set and promised set. A test asserts the parser is not used on these paths.

Step 4.3: The resolver runs before action dispatch and before Layer 1
resolveReferences(text, chatId) reads the chat's last 5 turns' caller_typed served_entities and served_set and the chat's unanswered pendingProposal. It has four paths, in this order:

Served-entity path. Check for deictic markers ("тој", "тоа", "тој на", "the one", "that one", "онoj") and for distance or attribute mentions ("на 490 м", "at 490 m", "300 m from the Catholic church"). Match against served_entities. If exactly one entity matches, return the property ID. If more than one, return {ambiguous: true}. If none, fall through.

Pending-proposal path. Check for an unanswered pendingProposal. Resolve the client's answer: affirmative ("да", "закажи", "сакам", "yes", "book it") → dispatch the action with the pending set plus named additions; negative ("не", "не сакам", "no") → mark answered negative, no action; correction or narrowing ("само 66", "не 66 туку 74") → resolve the current references against the pending set, dispatch the corrected set; addition ("за него и за 78") → dispatch the pending set plus the named addition; unrelated → leave pending until expiry or supersession. The answer forms are matched by the answer-form grammar (Part 6.3).

Promised-set path. Check for a pendingProposal with promisedSet and promisedAction. If the client's message is an affirmative reference to the offer ("ПОКАЖИ ГИ", "show them", "да", "yes" in response to "would you like me to show them?", "all of them", "the rest", "the others"), dispatch show_promised_set (serve the promised cards). The promised-set resolution runs before the fallback.

Set-marker path. Check for a set marker ("двата", "both", "овие", "the two", "овие три", "these three", "овие четири", "these four", "сите", "all", "на сите", "for all of them", "all of them", "становиве", "these flats", "становите", "the flats", "овие станови", "овие недвижности", "these properties", "сите овие", "all of these", "овие три станови", "these three flats", "трите", "the three", plus the Latin transliterations, the English forms, the diacritic omissions, the ambiguous transliterations, the colloquial forms). Match against the set-reference resolver grammar (Part 6.1). Resolve against the most recent served_set: by size if a numeral is present, regardless of size if not, abstain on ambiguity. If no served_set exists, or the size does not match, or there are multiple candidate sets, return {ambiguous: true}.

resolveReferences runs before action dispatch and before Layer 1. It does not execute an action; it supplies the context. The result is passed to the action handler as resolved.

Acceptance: Replay the reported replays as rows of the class tables:

12:25 → 12:26: "КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА" resolves to EB 66.

12:25 → 14:20: "ДВАТА БИ ГИ ПОСЕТИЛ" resolves to served_set = [66, 74]. EB 82 does not enter the visit.

19:19: "ЗАКАЖИ ЗА НЕГО И ЗА 78" resolves to book_visit([66, 78]).

19:22: "КОЛКУ БИ ДОШЛЕ ОВИЕ ТРИ СТАНА ПО М2" resolves "овие три" to [66, 74, 78].

21:17: "САКАМ ДА КУПАМ СТНЧЕ НА ПАРТИЗАНСКА ИЛИ КАЈ КАТОЛИЧКА" measures Partizanska and the Catholic church.

21:19: "ПОКАЖИ ГИ" resolves to the promised set of 3 more flats.

21:59: "НА СИТЕ" resolves to the served set; the comparison handler serves the full list.

22:14: "НАПРАВИ МИ КОМПАРАЦИЈА НА ЦЕНИ ПО КНАДРАТ НА СТАНОВИВЕ" resolves "становиве" to the served set (4 flats); the comparison handler serves all 4.

A message containing a number but no deictic, set marker, or pending proposal (e.g., "до 2800 евра") does not inherit a property from an earlier turn.

Part 5: The case base and knowledge ownership
Step 5.1: Schema — cases, versions, aliases
The case identity and the answer version are separate. Correction creates a new version; the old version is retained but not served. Aliases are linked to a specific version and invalidated when that version is superseded. All schema changes are versioned, repeatable migrations.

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
  status TEXT NOT NULL,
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
  alias_source TEXT NOT NULL,
  invalidated_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (case_id, version) REFERENCES case_versions(case_id, version),
  PRIMARY KEY (alias_text, case_id, version)
);
Retrieval rule: retrieve(text, state, signature) builds the candidate set from both exact matches and alias matches (only aliases with invalidated_at IS NULL). If the candidate set has more than one case, it abstains (returns null). If exactly one case matches, it selects the case's current_version and filters by status IN ('verified', 'provisional') and by servable_states. Retracted versions and invalidated aliases are never returned.

Mutable fact rule: If the selected version has mutable_facts, retrieve returns the version with a flag that serve-time resolution is required. The pipeline resolves each mutable fact against the current property feed before sending. If the feed is unavailable or the fact does not match, abstain and send the safe fallback. feed_version_at_serve is recorded on the turn.

Step 5.2: Store at teacher time
storeAnswer(text, state, signature, answer, teacherSource, validationResult):

Run the bot's validation interface: validate() which invokes groundFacts() internally (Part 7.2). If validation fails, do not store.

Ground every number, EB, street, landmark, and price in the property feed or the fee rules. If a fact is not in the data, do not store.

Detect commitment language. If present, set servable_states to only the states where the commitment is legal. Otherwise ["*"].

If the answer references mutable facts, extract mutable_facts (structured references), store template_text, and record feed_version_at_store.

Insert into cases (or find the existing case) and insert a new case_versions row with status = 'provisional', provenance, and the validation and grounding results. Update current_version.

Generate k=5 paraphrases via teacher/paraphrase.ts; insert into case_aliases linked to the new version.

Parse the answer for entities and attach them to the pending turn record as caller_typed.

Step 5.3: Audit the corrected rows before seeding
The runbook seeds from v1_outcome = 'corrected' rows only if the database contains the correction itself with provenance. Before seeding, the coder must prove that the export contains, for each corrected row: the original customer question, the original bot reply, the correction record ID, the original correction text or evidence, the corrected answer, the operator ID who made the correction, the correction source and interface, and the correction timestamp. If any of these is missing, the row is evaluation material, not trusted knowledge. If V1 does not retain a field, the coder reports the missing field; the row is not eligible. The export script does not invent values.

Acceptance: data/v1-corrected-audit-YYYY-MM-DD.md lists every corrected row and whether all fields are present. Rows with all fields are eligible for seeding with status = 'verified', alias_source = 'v1_corrected'. Rows missing any field are flagged and excluded. The report names the missing fields explicitly.

Step 5.4: Seed from audited verified answers only
Seed the case base from the corrected rows that passed the audit. Mark these rows status = 'verified', alias_source = 'v1_corrected'. v1_outcome = 'moved' rows are evaluation data, not knowledge. v1_outcome = 'repeat' rows are negative evaluation data. v1_outcome = 'corrected' rows that failed the audit are evaluation data.

Step 5.5: Operator review interface (curation)
src/engine/casebase/curate.ts provides the operator review interface, exposed in the TUI as /curate: list provisional answers with provenance; Confirm as verified, Correct (creates a new version, increments current_version, invalidates the previous version's aliases, marks the previous version retracted), Retract (sets status = 'retracted', invalidates all aliases, records retraction_reason).

Part 6: The routing sequence, the resolver grammar, and the handler contract
Step 6.1: The four-layer routing sequence
The sequence is mandatory:

Exact and alias lookup (Layer 1). Normalize the text. Search exact questions and stored aliases. Include state and slot signature. If exactly one eligible case matches, serve its current version. If multiple cases match, abstain and clarify. No router or LLM call.

Local router (Layer 2). Receives the text, state, slot signature, and the candidate cases from the prefilter. Returns {decision, caseId, confidence}. The first implementation is abstain-only; a trained classifier replaces it only after passing the safety gate. The candidate implementation is TF-IDF + SGDClassifier. The router cannot create case IDs, generate answers, execute actions, or bypass validation. It must abstain on uncertainty.

Remote router (Layer 3). Called only when the local router abstains. Receives the text, state, slot signature, and the candidate cases. Returns {decision, caseId, confidence, alternativeCaseIds, ambiguityReason, requiresNewAnswer}. If it returns a low-confidence or ambiguous result, abstain and clarify. If UNKNOWN or requiresNewAnswer, proceed to Layer 4.

Main answer-generation LLM (Layer 4). Called only when no existing case can safely answer. Generates the answer and alternative phrasings, submits to validation and grounding, stores the accepted answer as provisional, stores the aliases linked to the version, rejects unsupported facts and invalid commitments.

Candidate case prefilter: The remote router must not receive the full case base as input. The prefilter retrieves the candidate cases by keyword retrieval first. It returns the top-k cases (default k=20) with their current versions and statuses. Embedding retrieval is evaluated later, after the keyword prefilter is measured on real traffic.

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
Step 6.3: The set-reference resolver grammar
The set-reference resolver grammar matches the set-marker class. The structural forms: demonstratives ("овие", "тие", "ова", "тоа", "these", "those", "this", "that"); definite forms ("становите", "становиве", "недвижностите", "недвижностиве", "предлозите", "предлозиве", "the flats", "the properties", "the listings"); quantifiers ("сите", "сите овие", "сите станови", "all", "all of them", "all of these", "all the flats"); numerals ("два", "двата", "две", "двете", "три", "трите", "четири", "четирите", "пет", "петте", "two", "both", "three", "four", "five", "3", "4", "5"); demonstrative+noun ("овие станови", "тие станови", "овие недвижности", "тие недвижности", "овие предлози", "тие предлози", "these flats", "those flats", "these properties", "those properties", "these listings", "those listings"); quantifier+noun ("сите станови", "сите недвижности", "сите предлози", "all the flats", "all the properties", "all the listings"); combinations ("овие три", "овие три станови", "трите станови", "сите три", "сите овие", "сите овие три", "these three", "the three", "all three", "all of these", "these three flats").

The resolver normalizes the text: the Cyrillic and the Latin forms are normalized to the canonical form; the Macedonian and the English forms are normalized to the canonical form; the diacritic omission and the ambiguous transliteration are normalized to the canonical form; the case folding, the spacing, the punctuation, and the common misspellings are normalized. The normalized text is matched against the grammar. The resolved set is matched against the most recent served_set (by size if a numeral, regardless of size if not, abstain on ambiguity).

Step 6.4: The landmark-anchor grammar
The landmark-anchor grammar matches the landmark-anchor class: "кај <landmark>", "до <landmark>", "близу <landmark>", "покрај <landmark>", "near <landmark>", "close to <landmark>", "next to <landmark>". The landmark names come from the landmark feed (hermesLandmarks). The distance measurement uses placeDistM with the landmark as the anchor. The reply includes the distance to the landmark ("EB 78 е 300 m од Католичката црква"). The served_entities record includes the landmark entity ({type: 'landmark', anchor: 'Католичка', propertyId: 78, distance_m: 300, provenance: 'caller_typed'}).

Step 6.5: The answer-form grammar
The answer-form grammar matches the pending-proposal class: affirmative ("да", "закажи", "сакам", "може", "ok", "yes", "book it"), negative ("не", "не сакам", "no", "don't"), correction ("само 66", "only 66", "не 66 туку 74"), narrowing ("само 66", "only 66"), addition ("за него и за 78", "him and 78", "и 78", "and 78"), set markers ("двата", "both", "овие", "the two"), unrelated (a message not about the proposal). The answer forms are matched by the answer-form grammar; the normalized text is matched against the grammar; the answer is resolved against the pending proposal.

Step 6.6: The pending-proposal action types
The pending proposal record has the action types: book_visit, contact_owner, fee_agreement, visit_time, compare_properties, present_set, show_promised_set. The record has the promisedSet and the promisedAction (the offered set and the action the reply offered). The promisedSet is either the property IDs (if the reply knows them) or the criteria the promised set matches, to be resolved at show time.

Step 6.7: The handler set contract
Every handler that takes a property reference (handleBooking, handleContactOwner, handleFeeAgreement, the visit-resume path, the comparison handler, the action handlers) accepts propertyIds: number[] and acts on the set: one property → act on it; two or more → schedule / contact / apply the fee / compute the comparison for each property in the set and serve all of them in one reply; never silently pick one; never let the set grow to include a property the client did not name; never serve a card instead of the action; never call a single-property answer "a comparison"; never let the dynamic fallback answer a computable comparison. Ambiguous → ask the client to clarify. Empty → use the pending proposal's set (the pending-proposal path) or ask the client which property.

The comparison handler is a handler that acts on the resolved set (the price-per-m² list, the comparison of prices per square). The handler runs before the dynamic fallback.

Step 6.8: The offline baseline requirement
The baseline must run without a neural model. Exact lookup, curated aliases, the deterministic action handlers, and the fallback must work with the internet disconnected and without any model loaded.

Part 7: The teacher, validation, and the fail sequence
Step 7.1: Fix and test the answer-generation provider — per-category criteria
Run 50 actual answer-generation requests across the categories: normal questions, property-specific questions, fee and commission questions, unknown questions, and questions where the property feed does not contain the requested information. Measure first-attempt success rate, final success rate after provider fallback, median and maximum response time, invalid factual claims, and safe-fallback rate for unavailable information. The acceptance gate is ≥90% valid answers on the first four categories and a safe fallback on the fifth. The classify timeout is raised from 8,000 ms to 20,000 ms and provider-attempt counters are added. The end-to-end budget (30 seconds) for the complete first-request-plus-retry sequence; on expiry, safe fallback, store nothing, log the timeout.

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
The pipeline invokes validate() which invokes groundFacts() internally. If the policy is implemented such that validate() does not invoke groundFacts(), the pipeline invokes both explicitly. The same sequence applies to the first teacher answer and the retry. No path bypasses grounding. guardText and other outbound checks are assigned to the bot policy where they contain Lina-specific rules. The shared engine must not quietly acquire Lina-specific behavior.

Step 7.3: The validation-fail sequence (explicit)
text
Teacher answer
     |
     v
Validation and fact grounding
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

Part 8: The pipeline
Step 8.1: The turn handler
typescript
async function handleTurn(text: string, chatId: string) {
  const session = loadSession(chatId);
  const state = session.state;
  const signature = buildSignature(session);

  // 1. Resolve references BEFORE action dispatch and BEFORE Layer 1.
  const resolved = resolveReferences(text, chatId);  // the four paths: served-entity, pending-proposal, promised-set, set-marker
  if (resolved.ambiguous) return send(CLARIFY_LINE[state]);

  // 2. Action dispatch in resolved context.
  if (isFeeAction(text, state)) return handlers.fee.handle(text, session, resolved);
  if (isBookingAction(text, state)) return handlers.actions.handleBooking(text, session, resolved);
  // ...other action handlers...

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
    recordDecision({ interaction, router: 'local', decision: localDecision, downstream_validation: 'fail' });
  }

  // 6. Layer 3: remote router.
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
Layer codes for turns.layer: 0 = action handler, 1 = exact/alias case base, 2 = local router, 3 = remote router, 4 = main answer-generation LLM, 99 = safe fallback.

Step 8.2: final_serving_source values
The final_serving_source values are: exact_alias, local_router, remote_router, main_llm, action_handler, fallback. The exact/alias layer is included because it can serve without calling any router. The final source identifies the component that actually produced the delivered answer, not the last router considered. The final_serving_decision_id on routing_interactions references the decision that produced the delivered answer.

Part 9: Routing examples, verification, and the TUI
Step 9.1: Routing interaction and decision schema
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
  outcome TEXT,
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
  verified_label TEXT,
  verified_by TEXT,
  verified_at INTEGER,
  rejection_reason TEXT,
  corrected_by_decision_id INTEGER REFERENCES router_decisions(id),
  model_version TEXT,
  downstream_validation TEXT,
  reached_customer INTEGER,
  customer_facing_error INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_router_decisions_interaction ON router_decisions(interaction_id);
CREATE INDEX idx_router_decisions_status ON router_decisions(verification_status);
How the correction example is expressed: two rows for the same interaction. Row 101: router = 'local', decision = 'route_to_case:66', verification_status = 'rejected', rejection_reason = 'corrected_to_other_case', corrected_by_decision_id = 102. Row 102: router = 'local', decision = 'route_to_case:74', verification_status = 'verified', verified_label = 'route_to_case:74'. Both rows retain the same interaction_id. Neither overwrites the other.

Step 9.2: Verification rules — outcomes create candidates, not truth
A routing example is created for every routing opportunity, regardless of layer. Its verification_status starts as candidate. It becomes verified or rejected only through: operator confirmation in /curate; a correction record that explicitly names the intended case ID; an operator-established rule during review. No automatic promotion from outcomes. A moved or clean outcome does not verify the route. A repeat or corrected outcome does not reject the route until examined. Remote router predictions are not automatically ground truth. The remote router's own confidence is not a verification signal.

Outcome signal table:

Outcome	What it means	Effect on verification_status	What must happen next
moved	The FSM changed; the conversation progressed. Does not prove the answer was correct.	Stays candidate.	Operator review confirms or rejects.
clean	The customer went silent. Silence is not confirmation.	Stays candidate. Not used as a routing verification signal.	Recorded for the commercial acceptance report only.
repeat	The customer repeated the question or a related event.	Stays candidate.	Operator examination: was the routing wrong, was the answer wrong, or did the customer ask a different question?
corrected	A human correction occurred.	Stays candidate until the correction record is examined.	If the correction record explicitly establishes the intended case ID, the correction is a positive label for that case and a negative label for the original case.
null	No outcome recorded.	Stays candidate.	Not used for verification.
Step 9.3: Ground-truth label semantics
The verified label describes the question, not the router's state. Three ground-truth categories: Known case (verified label route_to_case:<case_id>; if the local router abstains, the example is a false negative, not an acceptable abstention); Unknown (abstain_unknown; no existing case appropriately answers the question); Ambiguous (abstain_ambiguous; two or more existing cases genuinely match, and clarification is required). A router being uncertain does not make the customer's question unknown or ambiguous.

Step 9.4: TUI with visible counters
Commands: /layers (last turn: which layer served, case ID, case version, router confidence, teacher answer, served entities, final serving source), /cases (list the case base with hit counts, status, and current version), /entities (last 5 turns' served entities and served sets for the chat), /calls (actual provider calls, including retries and fallback providers, for this session and for the last turn; quality-monitoring calls are reported separately), /provenance (for a case ID: teacher call ID, validation result, grounding check, operator review, version, status), /curate (operator review interface for case answers and routing candidates: confirm, correct, retract; confirm/reject routing decisions; establish ground-truth labels; batch rule application), /router-training (current local-router model version, verified routing example counts per class, candidate backlog, last training run metrics, training run history, rollback events, model status).

Part 10: The 20-question test and the test suite
Step 10.1: The 20-question test has three groups
Group A: 10 questions with stored aliases. The first wording goes to Layer 4, the answer is stored, the aliases are stored. The second and third wordings are among the stored aliases and go to Layer 1. Target: ≥9/10 with 0 main-LLM calls on the second and third wordings.

Group B: 10 questions with unseen paraphrases. The first wording goes to Layer 4, the answer is stored. The second and third wordings are unseen — never supplied to the teacher, never inserted into the aliases, never in any routing example. Target: ≥7/10 with 0 main-LLM calls on the second and third wordings. The Group B sequence: run with Layer 2 disabled (abstain-only) as a measurement; if below target, implement and test the local router (Phase 3.5); enable it only if the safety report passes; re-run Group B with the local router enabled. Repeat Group B with the internet disconnected. Data leakage prevention: the Group B paraphrases must not appear in any training alias, any case alias, any routing example, or any teacher prompt; before running Group B, the coder runs a leakage check; the leakage check report is included.

Group C: 5 genuinely new questions. Each question is genuinely new (no existing case). The main LLM is called once. The answer is stored. The next occurrence of the same question is served by Layer 1 or Layer 2 (or Layer 3), not the main LLM. Target: 5/5 with 0 main-LLM calls on the second occurrence.

Step 10.2: Metric definitions
Precision: correct case selections divided by all case selections made by the local router. The denominator includes: correct case selections; wrong case selections on known-case questions; case selections on abstain_unknown examples; case selections on abstain_ambiguous examples. An abstention is not a case selection.

Coverage: verified known-case examples correctly handled by the local router divided by all verified known-case examples.

FPR: incorrect case selections on examples that should abstain divided by all examples that should abstain. Report separately: FPR_unknown, FPR_ambiguous, overall FPR.

FNR: abstentions on known-case examples divided by all known-case examples. FNR is not gated.

Critical routing errors: two counts. (1) Incorrect router selections: the local router selected a case that was wrong, counted regardless of whether downstream validation caught it. (2) Customer-facing critical errors: the incorrect selection passed all downstream validation and a wrong property, price, availability, fee state, or consent state reached the customer, counted only when the answer was delivered. The safety gate applies to customer-facing critical errors = 0 per source (local_router, remote_router, main_llm).

Zero-denominator handling: zero case selections → precision = N/A; no verified known-case examples → coverage and FNR = N/A; no verified should-abstain examples → FPR = N/A; no examples in a particular abstention category → that category's FPR = N/A. The safety report shows the denominator counts alongside N/A. An undefined metric must not be treated as passing its safety gate.

Denominator counts: the safety report includes the raw counts so the metrics can be recomputed.

Step 10.3: The test suite
Tier	Contents	Runs on	Target
fast	Ported V1 pinned tests, case-base retrieval, versioning, curation/provenance/retraction, entity/reference resolution, the class tables (set-marker, landmark-anchor, answer-forms, comparison-request, distance-mention, promised-set), router contract tests, routing example tests, metric calculation tests, offline baseline	Every npm test	<15 min
slow	PTY funnel, frame check, bank seed audit	Pre-deploy npm run gate	<20 min
eval	Differential against V1 turns; the 20-question test (Groups A, B, C); the offline test; the corrected-row audit; the leakage check	Pre-deploy npm run gate	<15 min
The differential test — corrected meaning:

V1 outcome	V2 treatment
Audited corrected	Compare against the actual human-corrected answer. V2 must serve the corrected answer or abstain.
Unaudited corrected	Evaluation material only. Not a trusted answer. Not seeded.
moved	Evaluate conversation/state progression. Do not assume factual correctness.
repeat	Negative evaluation candidate. Manually examine before declaring the V1 answer wrong.
clean	Not a verified signal (client silence). Not used as positive or negative.
null	Not used.
The offline test: Runs the baseline (exact lookup, curated aliases, deterministic action handlers, fallback) with no network and no model loaded. Part of the fast tier.

The corrected-row audit: Runs before seeding. Reports every corrected row and whether all fields are present.

Part 11: The lexicon, the typos, the script, and the language
Step 11.1: The lexicon sources
Source	Path	What it holds	What it contributes
The 244 deterministic detectors	src/llm/deterministic.ts (V1; V2 ports the detectors the action handlers use)	The number words, the demonstratives, the quantifiers, the street and landmark names	The structural variants the detectors match
The street feed	namedStreets (V1; V2's bots/lina/knowledge/feed.ts)	The street names	The street-anchor terminals
The landmark feed	hermesLandmarks (V1; V2's bots/lina/knowledge/feed.ts)	The landmark names	The landmark-anchor terminals
The bank seeds	bank_examples, the 1,106 seed variants	The phrasings the bank has seen	The set-marker phrasings, the answer forms
AGENTS.md field phrases	AGENTS.md	The field phrases, the negation forms, the inflections	The answer forms, the negation forms, the inflections
The drift log	data/route-drift-*.jsonl (48 files, 190,431 lines)	The real phrasings	The variants the customers use, the actual transliterations, the actual typos
The chat_log	data/tui.db chat_log (386 rows)	The real conversations	The variants the customers use, the actual transliterations, the actual typos
The test fixtures	tests/*.test.ts (411 files, 3,099 tests)	The variants the tests pin	The pinned phrasings
The V2 case base	cases, case_aliases, the teacher paraphrases	The phrasings the case base has seen	The variants the case base has seen
The V2 routing examples	routing_interactions, router_decisions	The verified routing decisions	The verified variants
The V2 operator corrections	/curate decisions	The corrected answers and routes	The corrected variants
Step 11.2: The lexicon query script
Write scripts/build-lexicon.ts. The script reads the lexicon sources and produces one lexicon file per class: data/lexicon-set-markers.json, data/lexicon-landmarks.json, data/lexicon-answer-forms.json, data/lexicon-comparison.json, data/lexicon-distance.json.

The lexicon file format:

json
{
  "class": "set-markers",
  "structural_forms": ["demonstrative", "definite", "quantifier", "numeral", "demonstrative+noun", "quantifier+noun", "combination"],
  "variants": {
    "cyrillic": { "demonstrative": [...], "definite": [...], "quantifier": [...], "numeral": [...] },
    "latin": { "demonstrative": [...], "definite": [...], "quantifier": [...], "numeral": [...] },
    "english": { "demonstrative": [...], "definite": [...], "quantifier": [...], "numeral": [...] }
  },
  "transliteration": { "standard": { ... }, "variants": { ... } },
  "diacritic_omission": { "ќ": "к", "ѓ": "г", "ѕ": "з", "љ": "л", "њ": "н", "џ": "џ", "ј": "j" },
  "colloquial": [...],
  "inflections": ["-от/-та/-то", "-ов/-ва/-во", "-он/-на/-но", "-те/-ве/-не"]
}
Step 11.3: The transliteration table and the diacritic omission
typescript
const TRANSLITERATION = {
  standard: {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ѓ': 'gj', 'е': 'e',
    'ж': 'zh', 'з': 'z', 'ѕ': 'dz', 'и': 'i', 'ј': 'j', 'к': 'k', 'л': 'l',
    'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p', 'р': 'r',
    'с': 's', 'т': 't', 'ќ': 'kj', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c',
    'ч': 'ch', 'џ': 'dzh', 'ш': 'sh',
  },
  variants: {
    'ѓ': ['gj', 'g'], 'ќ': ['kj', 'k'], 'ж': ['zh', 'z'], 'ч': ['ch', 'c'],
    'ш': ['sh', 's'], 'љ': ['lj', 'l'], 'њ': ['nj', 'n'], 'џ': ['dzh', 'dz'],
    'ѕ': ['dz', 'z'],
  },
};
const DIACRITIC_OMISSION = {
  'ќ': 'к', 'ѓ': 'г', 'ѕ': 'з', 'љ': 'л', 'њ': 'н', 'џ': 'џ', 'ј': 'j',
};
Step 11.4: The typo rules
Write scripts/generate-typos.ts. The script applies the rules to each lexicon variant: the standard transliteration; the ambiguous transliteration; the Latin → Cyrillic; the diacritic omission; the case folding; the spacing variants; the punctuation variants; the common misspellings; the numeral word variants; the combination typos; the colloquial. The typo files: data/lexicon-<class>-typos.json.

Step 11.5: The class table construction
The class table is the structural forms × lexicon variants × script (Cyrillic, Latin) × language (Macedonian, English) × typo variants. The class table is the failing test. The class table has the script and language columns and the Cyrillic, Latin, English, diacritic omission, and ambiguous transliteration rows. The reported replay is one row of the table. The test asserts the script and the language for each row.

Class table files: tests/class-tables/set-markers-class-table.test.ts, tests/class-tables/landmark-anchors-class-table.test.ts, tests/class-tables/answer-forms-class-table.test.ts, tests/class-tables/comparison-class-table.test.ts, tests/class-tables/distance-mentions-class-table.test.ts, tests/class-tables/promised-set-class-table.test.ts.

Step 11.6: The lexicon acceptance
scripts/build-lexicon.ts exists and runs; the lexicon files exist for each class; each lexicon file has the variants.cyrillic, variants.latin, variants.english, the transliteration, the diacritic_omission, the colloquial, the inflections; the script reports the variants count per structural form per script per language; the lexicon query reads the V1 sources and the V2 sources.

scripts/generate-typos.ts exists and runs; the typo files exist for each class; the typo rules are applied to the lexicon variants; the script reports the typo variants count per structural form per script per language.

Part 12: The local-router training loop (Phase 3.5)
12.1 Training data
The local-router training set contains only examples with verification_status = 'verified'. Candidate examples are not used for training. The training set includes: original questions of existing cases (verified); approved aliases (verified); new customer phrasings matched by the remote router and verified (positive); new customer phrasings matched by the remote router and later rejected with rejection_reason = 'should_have_abstained_unknown' or 'should_have_abstained_ambiguous' (negative, teaching abstention); operator corrections (the corrected route is the positive; the original is the negative, retained for analysis); ambiguous questions verified as abstain_ambiguous; UNKNOWN questions verified as abstain_unknown.

A rejected original decision does not silently become a positive example for anything. When the operator establishes the correct case, the corrected route is the verified positive example; the rejected original is retained in router_decisions for the safety report and audit trail, not as a positive label. When the operator establishes that the correct behavior was abstention, the rejected original has rejection_reason = 'should_have_abstained_unknown' or 'should_have_abstained_ambiguous', and a new decision row is created with the verified abstention label. The two rows are linked via corrected_by_decision_id.

12.2 Class definition and the preliminary experiment gate
A class is one of the local router's output labels: each individual route_to_case:<case_id> is a class; abstain_unknown is one class; abstain_ambiguous is one class. The preliminary experiment gate: total verified examples ≥ 200; every route_to_case:<case_id> class with at least 5 verified examples; abstain_unknown ≥ 20; abstain_ambiguous ≥ 10. These thresholds authorize the experiment, not deployment. Classes with fewer than 5 verified examples are excluded from the training set; the local router abstains on them until they have enough examples.

12.3 Training schedule and hardware
Routing examples are collected continuously. The initial target is periodic monthly training, preferably overnight idle hours. If insufficient verified examples exist, skip the training run. Two execution modes: local Atom training (train on the Atom where hardware benchmarking confirms feasibility; apply CPU, memory, and runtime limits; pause or defer training when the node is needed for customer service; preserve the existing model throughout training); external workstation training (transfer eligible training data to the workstation, train and evaluate there, deploy the approved model to the Atom). The architecture supports both modes without changing the routing interface.

12.4 Safety gate for a new local-router model
A new model is promoted only after passing all of: precision ≥ 90% on the held-out set; coverage measured separately, not gated; overall FPR < 5%; FPR_unknown < 5%; FPR_ambiguous < 10%; customer-facing critical errors = 0 per source on the safety set; separate train/eval by semantic question group (no paraphrase leakage); Cyrillic, Latin transliteration, and colloquial phrasing all tested; unknown and ambiguous examples included in the test set; confidence and abstention thresholds calibrated on held-out data; no automatic promotion (the operator approves the promotion after reviewing the safety report); shadow mode first (the promoted model runs in shadow mode for at least one week; the shadow report shows the model's decisions compared to the remote router's on real traffic; if the shadow report shows no regression, the operator enables serve mode).

Rollback: if a promoted model causes a regression (FPR rises, critical routing errors appear, operator reports misrouting), the operator rolls back to the previous model version. The rollback is recorded in /router-training. The rejected model is retained for analysis.

12.5 Candidate implementation
The initial candidate implementation benchmarks lightweight text classifiers, including word and character TF-IDF features with an incremental classifier such as SGDClassifier. The fine-tuned 0.5B model is a later experiment, not a V2 dependency.

Part 13: Multi-bot separation
The engine is shared. Lina is a configuration: property feed adapter, fee policy, language pack, channel adapter, branding, state names, validation policies, action handler bindings. The engine has no Lina-specific code. src/engine/ is shared, bot-agnostic. src/bots/lina/ is Lina's configuration. The second bot (Phase 6) is src/bots/<second>/ with its own configuration, validation policies, handlers, and knowledge. The engine is unchanged. The test that this is true: the second bot's Group A passes through the engine with no changes to src/engine/.

Part 14: Knowledge ownership and correction
Every stored answer has provenance, status (provisional, verified, retracted), version, retracted_at, retraction_reason. The operator review interface (/curate) allows confirm, correct (new version, old version retracted, aliases invalidated), and retract (all aliases invalidated). The case base serves verified versions and provisional versions that pass store-time validation. It never serves retracted versions. Aliases of a corrected or retracted version are invalidated. If an alias matches more than one case, retrieval abstains.

Part 15: The commercial acceptance report
Produced weekly from Phase 3 onward from turns, routing_interactions, router_decisions, and the provider call logs. It tracks: routing calls per 100 turns (actual provider calls, including retries and fallback providers; monitoring calls reported separately); answer correctness (sampled by the operator independently of whether the customer continued the conversation); abstentions (the rate at which the system says "I don't know" or sends the fallback); corrections (the rate at which the operator corrects a stored answer); latency (median and p95 end-to-end response time); operating cost (LLM cost per 100 turns); local-router coverage; local-router precision; local-router FPR (overall, FPR_unknown, FPR_ambiguous, with N/A handling); customer-facing critical errors (per source, zero-tolerance gate); routing examples by verification status (candidate, verified, rejected); candidate backlog; operator review throughput; batch rule applications.

Part 16: The architecture question (mandatory before any change that adds a lane, slot field, predicate, branch, tier, or model)
Before you write any code that does any of the following, you must produce an architecture question and wait for the operator's answer: adds a lane or a branch in the turn handler; adds a field to the slot bag or to the session; adds a new predicate, detector, or regex family; adds a tier, a classifier, a model, or a store; changes the order in which existing checks run; changes what undefined or a missing field means; changes what is served to a customer in any state.

The question has three parts and must be answered in writing before any code:

text
ARCHITECTURE QUESTION

This change assumes: __________.

If that assumption is wrong, the consequence is: __________.

Is the assumption right?
[ ] YES — proceed
[ ] NO — the change should be __________ instead
[ ] UNCLEAR — discuss first
A change that matches the list above and does not include this question is rejected, regardless of whether the tests pass. The question is not optional and it is not a courtesy. It is the design-time review. The operator answers on the consequence, not the assumption. The consequence is stated in customer terms, not code terms. A consequence stated in code terms cannot be evaluated by the operator and will be rejected.

When the change is a bug fix and not an architectural change: the rule does not apply to a pure bug fix that corrects an existing predicate, a typo, a missing null check, or a test. It does apply if the fix adds a record, a grammar, a resolver, a handler contract, or changes the order of existing checks.

When the change is inside an accepted diagnosis: if the diagnosis in section 2 names the design gap and the fix in section 5 is the design change that closes the class, the architecture question is already answered by the diagnosis. Do not produce both.

Part 17: The class-fix protocol
Every resolution, handler, and grammar change is a class fix. The protocol:

Read the conversation. Two turns as a sequence.

Name the design gap in plain language. One sentence, no code terms.

Name the class. One of: the set-reference class, the pending-proposal class, the promised-set class, the served-entity class, the landmark-anchor class, the comparison-handler class, the action-handler-set class.

Build the class table from the lexicon. The class table is the structural forms × the lexicon variants × the script × the language × the typo variants. The reported replay is one row of the table.

Write the failing class-table test first. The test is the class table, not one replay. Run it on the current tree. It must fail. Paste the failure output.

Fix the class. The fix is the grammar, the record, the resolver, or the handler contract. Not one phrasing added to a list.

Run the class table. It must pass. Run the full suite. Paste the pass output and the suite summary.

Report the class name and the table. The report says "fixed the [class] with the [grammar/record/resolver/handler contract]; the table has N rows; all pass; the [reported replay] is row M." The report does not say "fixed the [reported bug]."

What is an instance fix (rejected): adding one phrasing to a list of phrasings; making one replay pass without the class table; adding a guard at one call site for one message; adding a lane for one phrasing.

What is a class fix (accepted): the grammar (the set-reference resolver, the landmark-anchor grammar, the answer-form grammar); the record and the read site (the pending proposal with promisedSet/promisedAction, the served_set, the served_entities); the resolver (the resolution step before action dispatch and before Layer 1); the handler contract (the comparison handler acts on the resolved set; the action handler acts on the resolved set; the landmark anchor is measured and recorded).

Part 18: The authorization boundaries
Phase	Deliverable	Acceptance gate	Authorization
1 — Audit and interfaces	Reuse contract table filled, V1 database schema and provenance audit, corrected-row audit, V1 export with parsed_unverified tagging, V2 interfaces written (retrieval, local router, remote router, prefilter, typed state, validation), routing-example schema written, training-data contract written, class-fix protocol written, lexicon and typo scripts written, the lexicon files and typo files exist, report of what V1 does not retain	Every reuse decision has a reason. The corrected-row audit names eligible and ineligible rows. The export tags parsed entities parsed_unverified. The interfaces are written. The class-fix protocol is written. The lexicon and typo scripts exist and run. The lexicon files and typo files exist. The missing-fields report exists.	Authorized now
2 — Independent answer-memory engine	Clean V2 DB with versioned migrations, case base (cases, versions, aliases), normalization, exact and alias lookup with ambiguity abstention, typed business state, served_entities recording, served_set recording, pendingProposal recording, routing_interactions, router_decisions, TUI command, offline baseline test, sample knowledge set, the class tables in the fast tier	A stored answer is retrieved by exact text and by an alias. Ambiguous matches abstain. Served entities, served set, pending proposal are recorded. The class tables pass for the set-marker, landmark-anchor, answer-forms, comparison-request, distance-mention, promised-set classes. The offline baseline test passes. npm test <5 min. No V1 deployment dependency.	After Phase 1 acceptance
2.5 — Fee/commission/booking/comparison port	Ported handlers with order preserved and pinned tests as contract; the handler set contract (one property → act on it; two or more → act on each; never silently pick one; never let the set grow; never serve a card instead of the action; never call a single-property answer "a comparison"; never let the dynamic fallback answer a computable comparison); the comparison handler runs before the dynamic fallback	All ported pinned tests pass. Fee agreement does not reach Layers 1–4. Commission refusal does not burn a visit-fee rung. The comparison handler serves the comparison list for the set. The class tables for the comparison-request class pass.	Review required
3 — Learning loop	Answer-generation provider per-category test passes, store-time validation and grounding, paraphrase generation, validation-fail sequence, end-to-end budget, Group A passes, Group C passes, remote router implemented and tested	Per-category provider criteria met. Group A ≥9/10 with 0 main-LLM calls. Group C 5/5 with 0 main-LLM calls on second occurrence. Validation-fail sequence logs and stores nothing on fail. Timeout sends fallback. Remote router returns structured response; test passes.	Not authorized yet
3.5 — Local-router training	Routing examples collected; first training run when gate reached; candidate model evaluated; safety report; shadow mode; operator approval	Preliminary gate met (≥200 verified, ≥5 per route_to_case class, ≥20 abstain_unknown, ≥10 abstain_ambiguous). Safety report passes (precision ≥90%, FPR <5%, FPR_unknown <5%, FPR_ambiguous <10%, customer-facing critical errors = 0, group split, Cyrillic/Latin/colloquial tested, unknown/ambiguous included, thresholds calibrated). Shadow report shows no regression. Operator approves.	Only after Phase 3's learning loop is proven
4 — Contextual understanding	Reference resolution, property identity, served sets; the four resolution paths (served-entity, pending-proposal, promised-set, set-marker) implemented; the landmark-anchor grammar implemented; the class tables pass; Group B measurement with local router enabled; offline test	12:25→12:26 and 12:25→14:20 resolve correctly. The 19:19, 19:22, 21:17, 21:19, 21:59, 22:14 replays resolve correctly. The class tables pass for the set-marker, landmark-anchor, answer-forms, comparison-request, distance-mention, promised-set classes. Group B ≥7/10 with 0 main-LLM calls. Group B offline passes. Leakage check report exists.	Not authorized yet
5 — Complete action handlers	Booking, owner check, price change, queue customer, the comparison handler	All pinned action tests pass. The differential shows zero regressions on V1's correct rows (per the corrected-meaning table). The class tables for the comparison-request class pass.	Not authorized yet
6 — Reuse proven	Second bot with its own config, validation policy, knowledge, and at least one action handler; Group A passes through the engine unchanged	Second bot's Group A ≥9/10 with 0 main-LLM calls. src/engine/ has no Lina-specific or second-bot-specific identifiers.	Not authorized yet
7 — Shadow and deployment	Webhook host, channel adapters, deploy script; shadow traffic; selective enable	Differential shows V2 matches or improves on V1 on shadow traffic. Operator approves first chat for serve mode.	Not authorized yet
Part 19: The report format (13 items)
For each class, the report includes:

The class name in plain language.

The design gap in plain language, one sentence, no code terms.

The class table (rows N, structural forms N, lexicon variants N, script N, language N, typo variants N, the reported replay as row M).

The lexicon query script path (scripts/build-lexicon.ts) and the lexicon file path (data/lexicon-<class>.json).

The typo generation script path (scripts/generate-typos.ts) and the typo file path (data/lexicon-<class>-typos.json).

The transliteration table (the standard and the variants) and the diacritic omission rules.

The failing class-table test (file path, the failure output before the fix).

The class fix (fix type: grammar/record/resolver/handler contract; the grammar, the record, the resolver, or the handler contract; the invariants preserved; the script-aware and language-aware normalization).

The passing class table (the pass output after the fix).

The full suite summary line.

The architecture question and the operator's answer (if the change is architectural).

The TUI transcript of the reported replay before and after the fix; the TUI transcript of the script and language variants.

The mechanism counter output (e.g., "set marker 'становиве' resolved to served_set [4 flats]", "set marker 'stanovive' resolved to served_set [4 flats]", "set marker 'these flats' resolved to served_set [4 flats]", "landmark 'Католичка' measured: EB 78 at 300 m", "pending proposal resolved: book_visit([66, 78])").

Plus: the updated ledger row (if the ledger is used) or the updated routing-example verification status (if the V2 verification is used).

Part 20: What not to do
Do not start Part B before the operator accepts FIX_LEDGER.md.

Do not guess a class or a fix type in the ledger. If the git log or the test does not say, mark the row "unknown" and ask the operator.

Do not add one phrasing to a list and call it a class fix. The class fix is the grammar, the record, the resolver, or the handler contract.

Do not build the class table from manual enumeration. The class table is the structural forms × the lexicon variants × the script × the language × the typo variants.

Do not invent variants the lexicon does not hold. If a structural form has no variants in the lexicon, list the form once. The transliteration table and the diacritic omission rules generate the systematic variants; the lexicon sources are the field's variants.

Do not skip the script dimension or the language dimension. The class table has the script and language columns; the test asserts them; the resolver matches both.

Do not skip the diacritic omission or the ambiguous transliteration. The typo rules cover them.

Do not declare a class closed when only the reported replay passes. The class is closed when the class table passes and the TUI verification passes.

Do not touch the 149-lane chain, the router mirror, or ROUTING_ORDER. The fixes are additive.

Do not change the pinned tests for the fee/commission/booking handlers.

Do not change the class tables after writing them. They are the acceptance criteria.

Do not skip the TUI verification. The operator runs the TUI for each class.

Do not start Phase 2 before the operator accepts the Phase 1 evidence report.

Do not start Phase 3 before Phase 2 passes.

Do not start Phase 3.5 before Phase 3's learning loop is proven.

Do not start Phases 4–7 without authorization.

Part 21: The one-page checklist
□ CODER_MEMORY.md read and confirmed; the three parts of the architecture question stated; the ten items in section 7 listed.
□ FIX_LEDGER.md reconstructed and accepted by the operator.
□ scripts/build-lexicon.ts written and run; lexicon files exist for each class; the transliteration table and the diacritic omission rules are in the script.
□ scripts/generate-typos.ts written and run; typo files exist for each class.
□ The lexicon files have the variants.cyrillic, variants.latin, variants.english, the transliteration, the diacritic_omission, the colloquial, the inflections.
□ The class table for the first class (the record classes first) built from the structural forms × the lexicon variants × the script × the language × the typo variants.
□ The class table has the script and language columns and the Cyrillic, Latin, English, diacritic omission, and ambiguous transliteration rows.
□ The failing class-table test written and run on the current tree; the failure output pasted.
□ The class fix implemented (the grammar, the record, the resolver, or the handler contract), matching the Cyrillic and the Latin forms.
□ The class table passes; the pass output pasted.
□ The full suite passes; the summary line pasted.
□ The architecture question answered by the operator (if the change is architectural).
□ The TUI verification run by the operator; the transcript before and after; the script and language variants run.
□ The mechanism counter output pasted.
□ The ledger row updated to "class fix" with the class table rows N, rows passing N, reported replay row M.
□ The report includes the 13 items in Part 19.
□ Repeat for each class, in the order: record classes first, grammar classes second, handler contract classes third.
□ Phase 1 evidence report accepted by the operator before Phase 2 begins.
Part 22: The one-sentence summary
V2 is a local-first routing system (exact/alias → local router → remote router → main LLM) with a case-based answer memory, knowledge ownership, deterministic action handlers ported from V1 with their order preserved and the handler set contract (one property → act on it; two or more → act on each; never silently pick one; never let the set grow; never serve a card instead of the action; never call a single-property answer "a comparison"; never let the dynamic fallback answer a computable comparison), a class-aware resolver with four paths (served-entity, pending-proposal, promised-set, set-marker) that runs before action dispatch and before Layer 1, serve-time entity/set/proposal recording (caller-typed authoritative; parser-derived parsed_unverified), the pending proposal with promisedSet/promisedAction and the seven action types, the set-reference resolver grammar (demonstratives, definite forms, quantifiers, numerals, demonstrative+noun, quantifier+noun, combinations, matching Cyrillic and Latin, Macedonian and English, with the transliteration table and the diacritic omission and the ambiguous transliteration), the landmark-anchor grammar, the answer-form grammar, the comparison handler (acts on the resolved set, runs before the dynamic fallback), the class-fix protocol (the class table is the structural forms × the lexicon variants × the script × the language × the typo variants; the reported replay is one row; the failing test is the class table; the fix is the grammar/record/resolver/handler contract; the report names the class and the table), the lexicon query script and the typo generation script, the verification rules (outcomes create candidates, not truth; only operator confirmation or an explicit correction record establishes a verified label), the separate routing decision records per router per interaction with final_serving_decision_id and final_serving_source (including exact_alias), the three ground-truth categories, the metric definitions with the corrected denominators and zero-denominator N/A handling, the end-to-end critical-error measurement per source, the keyword-first prefilter, the TF-IDF + SGDClassifier as the first local-router candidate (the 0.5B model is not a dependency), the preliminary experiment gate, the safety gate (precision ≥ 90%, overall FPR < 5%, FPR_unknown < 5%, FPR_ambiguous < 10%, customer-facing critical errors = 0 per source, separate train/eval by semantic question group, Cyrillic/Latin/colloquial tested, unknown/ambiguous included, thresholds calibrated, no auto-promotion, shadow mode first, operator approval), rollback, the 20-question test in three groups (A stored aliases, B unseen paraphrases with leakage check and the internet-disconnected non-negotiable, C genuinely new), the commercial acceptance report (routing calls separated from monitoring calls), the knowledge ownership, the multi-bot separation, the architecture question, the class-fix protocol, and the authorization boundaries; Phase 1 is authorized now, Phase 2 begins only after the operator accepts the Phase 1 evidence report, Phase 3.5 only after Phase 3's learning loop is proven, and V2 must earn approval through implementation evidence rather than further redesign.

