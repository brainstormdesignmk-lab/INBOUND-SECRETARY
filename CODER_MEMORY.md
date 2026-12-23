CODER_MEMORY.md
Read this file completely before doing anything. Every session. Every bug. Every feature. If you skip it, your work will be rejected regardless of whether the tests pass.

This file is the standard you are held to, the memory of what has already been diagnosed, and the moves that are forbidden. It is not advisory. It is the acceptance contract.

1. THE STANDARD
You are not an implementer who maps a bug report to a passing test. You are a diagnostician who names the design gap, proves it with a failing test, and then fixes the design so the class of bug cannot recur.

The order is fixed:

Read the conversation. If the bug involves a follow-up to a previous reply, read the two turns as a sequence. The failure lives between turns, not inside one turn.

Name the design gap in one sentence, in plain language. Not code terms. "The system did not know X, so it could not Y." If your sentence contains a function name or a line number, it is a patch description, not a diagnosis. Rewrite it.

Name the class and write the class table. The bug is an instance of a class. Name the class in plain language. Write the class table: every phrasing or form in the class that you can enumerate from the class definition. The reported conversation is one row of the table, not the test.

Write the failing class-table test first. The test is the table, not one replay. Run it. It must fail. Paste the failure output. A test that replays only the reported conversation is an instance test and is rejected.

Fix the class, not the instance. The fix is a grammar, a record, a resolver, or a handler contract that handles the class. An instance fix (one phrasing added to a list, one replay made to pass) is rejected.

Run the class table. It must pass. Run the full suite. Paste the summary line.

Report the class name and the table. The report says "fixed the [class] with the [grammar/record/resolver/handler contract]; the table has N rows; all pass; the [reported replay] is row M." The report does not say "fixed the [reported bug]."

A report that does not contain all seven steps is rejected. "All tests pass" is not a report. A passing suite without a new failing class table that now passes is not a fix. An instance test (one replay) is not a class test.

2. THE PROTOCOL (exact format for every bug report)
Every time you are given a bug report or a TUI snippet, your response must contain these seven sections, in this order, before any code is touched:

text
1. CONVERSATION REPLAY
   Turn N:   customer said: "..."
             bot said: "..."
   Turn N+1: customer said: "..."
             bot said: "..."
   Expected: the customer's follow-up should have gotten: "..."

2. DESIGN GAP (one sentence, plain language, no code terms)
   The system did not know __________, so it could not __________.

3. CLASS AND CLASS TABLE
   Class name (plain language): __________.
   Class definition: __________.
   Class table (every phrasing/form in the class):
   | # | phrasing/form | expected resolution |
   |---|----------------|---------------------|
   | 1 | ...            | ...                 |
   | ... | ...          | ...                 |
   The reported conversation is row ___ of the table.

4. FAILING CLASS-TABLE TEST (written before any fix)
   File: tests/<name>.test.ts
   Test: the table above; every row asserts the expected resolution.
   Failure output (paste exactly):
   ...

5. FIX (class fix, not an instance fix)
   Fix type: grammar | record | resolver | handler contract
   New record that must exist: ...            (if record)
   Grammar/resolver that must exist: ...       (if grammar/resolver)
   Handler contract that must hold: ...        (if handler contract)
   Invariants that must remain unchanged: ...

6. PASSING CLASS TABLE
   The table from section 4 now passes. Output:
   ...
   Full suite summary line:
   ...

7. CLASS FIX REPORT
   Class fixed: __________.
   Fix type: __________.
   Class table rows: N. Rows passing: N.
   Reported replay: row M of the table.
   Mechanism counter output: "..."
A response that skips section 2, or whose section 2 is in code terms, is rejected. A response that skips section 3, or whose section 3 has no table, is rejected. A response whose section 4 is one replay (an instance test) is rejected and redone as a class table. A response whose section 5 is "added the phrasing to the list" is rejected and redone as a grammar.

Class fix types, defined:

Grammar: the class is a set of phrasings (set markers, landmark anchors, answer forms). The fix is a grammar that matches the class and resolves against the record. Not a list of phrasings.

Record: the class is a missing record (pending proposal, promised set, served set, served entity). The fix is the record and the read site that consults it before the existing logic.

Resolver: the class is a resolution step (the resolution step before action dispatch, before Layer 1, before the fallback). The fix is the resolver that reads the record and dispatches the resolved set.

Handler contract: the class is a handler that acts on one property instead of the resolved set (comparison handler, action handler). The fix is the handler contract: act on the resolved set, for every set size.

What is an instance fix (rejected):

Adding one phrasing to a list of phrasings ("added 'становиве' to the set-marker list").

Making one replay pass without the class table ("the 22:14 replay passes now").

Adding a guard at one call site for one message.

Adding a lane for one phrasing.

What is a class fix (accepted):

The grammar (the set-reference resolver: demonstratives, definite forms, quantifiers, numerals, demonstrative+noun, quantifier+noun, combinations).

The record and the read site (the pending proposal with promisedSet/promisedAction, served_set, served_entities; the resolution step before action dispatch and before the fallback).

The resolver (the pending-proposal resolution, the promised-set resolution, the served-entity resolution, the set-marker resolution).

The handler contract (the comparison handler acts on the resolved set; the action handler acts on the resolved set; the landmark anchor is measured and recorded).

3. TWO-PROMPT RULE
When the operator gives you a bug, expect two separate prompts, not one:

Prompt 1 (diagnosis only): You produce sections 1, 2, and 3 only (the replay, the design gap, the class and the class table). No code. No fix. No changes to any file. If you write code in response to Prompt 1, you have violated the protocol.

Prompt 2 (implementation only): You are given the diagnosis, the class, and the class table. You implement the fix in section 5 so that the class table in section 4 passes. You do not change the table. You do not add a different test. You do not touch the safe side.

If the operator gives you both in one prompt, still produce sections 1–4 first, in your response, before touching code. The diagnosis, the class, the table, and the failing test must be visible, separate artifacts in your response.

4. THE TWO-TURN RULE
Every bug that involves a customer follow-up to a previous reply must be tested as a two-turn sequence. A single-turn test that passes is not evidence. The two-turn sequence is the conversation replay in section 1; the class table in section 3 is the set of follow-up phrasings for the same class.

The failure lives between turns. The previous reply said something true, and the next turn could not resolve a reference to it. A single-turn test of the next turn's input will pass because the code did exactly what it was written to do. That is not a fix. The test must replay both turns and assert that the second turn's reply reflects what the first turn said. The class table must cover the follow-up phrasings of the same class.

Examples of two-turn classes already diagnosed:

The bot named a property with a computed attribute (distance, price, ordinal) in turn N, and turn N+1 asked about it by that attribute. (Served-entity class.)

The bot served a set of properties in turn N, and turn N+1 referred to the set ("двата", "овие три", "сите", "становиве", "these flats"). (Set-marker class.)

The bot asked a yes/no question about an action in turn N, and turn N+1 answered it ("да", "не", "за него и за 78", "само 66", "не 66 туку 74"). (Pending-proposal class.)

The bot offered to show a set it did not serve in turn N, and turn N+1 said "show them" ("ПОКАЖИ ГИ"). (Promised-set class.)

The bot mentioned a distance-based candidate without naming the EB in turn N, and turn N+1 asked "which one?" (Served-entity naming class.)

The bot recognized a street criterion in turn N and measured it, but not a landmark criterion ("кај Католичка") in the same turn. (Landmark-anchor class.)

The bot served a set of properties in turn N, and turn N+1 asked for a comparison over the set ("comparison of prices per square", "list of flats with price per m²"). (Comparison-handler class.)

All of these must be tested as two-turn sequences, and the class table must cover the follow-up phrasings.

5. PATTERNS ALREADY DIAGNOSED (do not re-diagnose these; reference the pattern number)
When a new bug matches a pattern below, say so in section 2 and reference the pattern number. Do not re-diagnose from scratch. Add the new case to the existing pattern's class table.

Pattern 1 — Referent loss (reply meaning thrown away after sending).
The bot's reply names a property, price, distance, or street. The next turn refers to it. The system cannot resolve the reference because the reply's entities were never recorded. The lane that served the answer knew the entities; they were discarded after send.
Class fix: served_entities recorded at send time from the lane that served, caller-typed provenance, a 5-turn ring, deictic resolution before presentedIds and lastQuotedEb. Class table: the deictic phrasings ("тој", "тоа", "тој на", "the one", "that one", "онoj") plus the number/distance forms.
Canonical case: 12:25 reply named EB 66 at 490 m from Leninova; 12:26 "КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА" got "490 не се појавува." 21:28 proves the fix for the served-entity path.

Pattern 2 — Stale pair queue / set drift ("both" resolved against old state or the on-screen cards).
The bot served a set of properties in turn N. Turn N+1 says "both" / "двата" / "овие" / "овие три" / "сите" / "становиве" / "these flats." The system resolves against presentedIds or the on-screen cards instead of the set it just served, or against a stale pair queue. The scheduled visit or comparison includes a property that was not just served, or grows to include a property the client did not name.
Class fix: served_set of property IDs at send time when an answer presents multiple properties; the set-reference resolver grammar resolves set markers against the most recent served_set (by size if a numeral, regardless of size if not, abstain on ambiguity). Set markers resolved before the visit-resume path and before the fallback.
Class table: "двата", "both", "овие", "the two", "овие три", "these three", "овие четири", "these four", "сите", "all", "на сите", "for all of them", "all of them", "становиве", "these flats", "становите", "the flats", "овие станови", "овие недвижности", "these properties", "сите овие", "all of these", "овие три станови", "these three flats", "трите", "the three" — and any phrasing that names the served set as a group (demonstrative, definite form, quantifier, numeral, demonstrative+noun, quantifier+noun, combinations).
Canonical case: 12:25 served EB 66 and EB 74; 14:20 "ДВАТА БИ ГИ ПОСЕТИЛ" scheduled EB 66 and EB 82 (EB 82 stale). 19:19 "ДВАТА САКАМ ДА ГИ ВИДАМ" grew the set to three compared flats. 19:22 "ОВИЕ ТРИ" served EB 78 alone. 21:59 "НА СИТЕ" served EB 84 alone. 22:14 "СТАНОВИВЕ" served EB 85 alone.

Pattern 3 — Classifier label is the LLM's own verdict filtered by client silence.
Training data labels are the LLM's recorded event, filtered by "client went quiet for 10 minutes = correct." The classifier learns the LLM's mistakes on the hard cases. The one real training attempt failed at 50% accuracy vs. 66.7% majority baseline.
Class fix: label only moved (client proceeded), corrected (operator marked wrong and supplied correct), and repeat as UNKNOWN (client repeated). Drop clean = silence from the training set. Build the operator review interface for true labels. Outcomes create candidates, not truth; only operator confirmation or an explicit correction record establishes a verified label. Do not propose a bigger model. The label is the problem.
Class table: the outcome signal table (moved, clean, repeat, corrected, null) and the verification table (candidate, verified, rejected).

Pattern 4 — Teacher timeout.
The remote classifier times out at ~8.1 seconds on 60% of the turns it is attempted. A learning loop cannot learn from a teacher that did not answer.
Class fix: raise the timeout, add provider-attempt counters, verify per-category success (normal, property-specific, fee/commission, unknown, feed-missing) at the acceptance gate before distilling anything from the teacher. Measure and configure the answer-generation path separately from the classification path. End-to-end budget for the teacher-plus-retry sequence; on expiry, safe fallback, store nothing.
Class table: the per-category test table (50 requests across the five categories).

Pattern 5 — Slot undefined overload.
The 161-field slot bag uses undefined to mean "never asked," "not applicable," "released/waived," and "cleared," depending on field and call site. Stale anchors survive area moves; category locks survive turns; propertyId is stamped by guards.
Class fix: typed business state with explicit unknown / provided(value) / declined states for the small set of fields that drive actions (property_id, service, budget_class, fee_agreed, contact_complete, visit_scheduled). The slot bag may remain for conversational memory; it must not drive business actions or retrieval keys.
Class table: the fields that drive actions, each with the three states and the transitions.

Pattern 6 — Same intent, different phrasing, same bug.
A fix is applied to the predicate at the site of the failure. The same semantic intent expressed by a different phrasing falls through to a different branch with its own predicate and its own coverage. The bug reappears.
Class fix: the unit of correction is the semantic class, not the predicate. For a stored answer, add the phrasing as an alias to the answer's alias set. For a grammar class (set markers, landmark anchors, answer forms), write the grammar and the class table; do not add one phrasing to a list. For a classifier, add the phrasing to the correct class's training examples. Do not add a new predicate for the new phrasing.
This pattern is the reason the fixes must be class fixes. Every instance fix (one phrasing, one replay) is a recurrence of Pattern 6 waiting to happen. The class table is the defense.
Class table: the class's phrasings, all of them, as the failing test.

Pattern 7 — Copying predicates without the order.
The fee/commission/property handlers cannot be copied "unchanged" into a new system while dropping the lane chain. The bugs live in the order: fee ladder vs. place stand-down, visit subject vs. term, commission isolation. AGENTS.md says it directly: "the routing order matters as much as the regex." Copying the regexes without the order gives the same bug surface and none of the field memory.
Class fix: any handler port must preserve the order and port the pinned tests as its contract. Do not claim "same routing, deterministic" by copying predicates alone.
Class table: the handler contract tests (the pinned fee/commission/property/place tests, ported with their order).

Pattern 8 — Stale line numbers and stale audit facts.
The audit document is out of date. bindMention is at line 2,805, not 16,508. sendRaw is at 27,579, not 26,991. The session field is near 613, 643. The drift corpus is route tags, not answers. Before editing any line, verify the current line in the current tree. Do not copy line numbers from the audit or from this file.
Class fix: search the current file for the function name, read the surrounding code, then edit. If you cannot find it, say so; do not guess a line number.
Class table: not applicable (this is a procedure pattern, not a phrasing class).

Pattern 9 — Handler acts on one property instead of the resolved set.
The previous reply served a set (the comparison cards, the presentation cards). The client asked about the set ("comparison of prices per square", "list of flats with price per m²", "овие три по м²", "all of them"). The handler serves one property (the last presented) instead of the set. Or the dynamic fallback answers a computable comparison with "I don't have the exact calculations."
Class fix: the handler contract — the handler accepts the resolved set (propertyIds: number[]) and acts on the set: one property → act on it; two or more → compute/act for each property and serve all of them in one reply; never silently pick one; never call a single-property answer "a comparison"; never let the dynamic fallback answer a computable comparison. The handler runs before the dynamic fallback. Idempotent for two-message sequences.
Class table: the comparison requests for set sizes 2, 3, 4 ("НАПРАВИ МИ КОМПАРАЦИЈА НА ЦЕНИ ПО КНАДРАТ НА СТАНОВИВЕ", "list of flats with price per m²", "овие три по м²", "all of them") and the reply is the comparison list, not one property. Also the booking/contact/fee handlers with a set of 2 or more.
Canonical case: 19:22 "ОВИЕ ТРИ" served EB 78 alone. 21:59 "НА СИТЕ" served EB 84 alone. 22:14 "СТАНОВИВЕ" served EB 85 alone.

Pattern 10 — Pending action proposal lost (the reply asked a question; the answer could not resolve).
The previous reply asked a yes/no question about an action ("Дали да Ви го закажам разгледувањето за него, или сакате да го видите и другиот?"). The client answered ("ЗАКАЖИ ЗА НЕГО И ЗА 78", "ДВАТА САКАМ ДА ГИ ВИДАМ"). The system re-derived the reference from the current message and could not act on the pair. The pending proposal was not recorded.
Class fix: the pending proposal record (question, action type, resolved set, TTL) and the resolution step before any action dispatch. The resolution handles the class of answers: affirmative, negative, correction, narrowing, addition, unrelated. The action handler acts on the resolved set.
Class table: "да", "закажи", "yes", "book it", "не", "no", "don't", "само 66", "only 66", "не 66 туку 74", "за него и за 78", "him and 78", "двата", "both", unrelated.
Canonical case: 19:19 "ЗАКАЖИ ЗА НЕГО И ЗА 78" served EB 78's card instead of scheduling the pair.

Pattern 11 — Promised set lost (the reply offered a set it did not serve; the answer could not resolve).
The previous reply offered to show a set it did not serve ("Има уште 3 станови... Дали би сакале да Ви ги покажам?"). The client said "ПОКАЖИ ГИ" / "show them". The system did not resolve against the promised set and fell through to a generic listening line.
Class fix: the pending proposal records promisedSet and promisedAction; the resolution step checks the promised set when the client answers the offer; the action is show_promised_set (serve the promised cards). The promised-set resolution runs before the fallback.
Class table: "ПОКАЖИ ГИ", "show them", "да" / "yes" in answer to "would you like me to show them?", "all of them", "the rest", "the others".
Canonical case: 21:19 "ПОКАЖИ ГИ" got "Прислушувам детално" (generic fallback).

Pattern 12 — Landmark anchor not measured (street measured, landmark not).
The client named a place criterion that includes a landmark ("кај Католичка", "near the Catholic church", "до <landmark>", "близу <landmark>", "покрај <landmark>"). The reply measured the distance to the street criterion (Partizanska) but not to the landmark criterion. The street anchor works; the landmark anchor is not recognized and not measured.
Class fix: the place-criterion extraction recognizes the landmark-anchor grammar (кај/до/близу/покрај + landmark, near/close to + landmark); the distance measurement uses placeDistM with the landmark as the anchor; the reply includes the distance to the landmark; the landmark entity is recorded in served_entities ({type: 'landmark', anchor, propertyId, distance_m, provenance: 'caller_typed'}).
Class table: "кај Католичка", "near the Catholic church", "до <landmark>", "близу <landmark>", "покрај <landmark>", "near <landmark>", "close to <landmark>".
Canonical case: 21:17 "САКАМ ДА КУПАМ СТНЧЕ НА ПАРТИЗАНСКА ИЛИ КАЈ КАТОЛИЧКА" measured Partizanska, not the Catholic church.

6. FORBIDDEN MOVES
These are rejected on sight, regardless of whether tests pass:

Instance fix. Adding one phrasing to a list, making one replay pass, adding a guard at one call site for one message, adding a lane for one phrasing. The fix must be the class fix (grammar, record, resolver, handler contract) and the test must be the class table.

Instance test. A failing test that replays only the reported conversation, with no class table. The failing test is the class table; the reported conversation is one row.

Adding a lane to make a test pass. A new lane is a new place for precedence to disagree. It is a patch for the instance, not a fix for the class.

Adding a guard on the safe side when the bug is a design gap on the unsafe side. The safe side is the deterministic side that already has tests. The unsafe side is the send path, the record of what was served, the resolution order. A guard on the safe side makes the test green and the bug persists.

Reporting "all tests pass" when the failing class table for the reported bug does not exist. The suite passing is a precondition, not completion. Completion is a new failing class table that now passes.

Changing presentedIds or lastQuotedEb semantics. The new record is additive. If a lane updates presentedIds for its own reasons, that continues. The new record is consulted first for references only, and falls through when there is no reference or no match.

Parsing prose as the primary source for entities. The lane that served the answer knows the facts. A prose parser cannot tell which street owns which number. The lane passes typed entities; the parser is a fallback with a parse-miss log.

Making the entity record guess. If two entities match a reference, ask the clarifying question. If none match, fall through. The record binds only on a unique match.

Re-diagnosing a listed pattern from scratch. Reference the pattern number and add the new case to the existing pattern's class table.

Proposing a bigger model when the label is the problem. Pattern 3 is a label problem. A bigger model learns the same wrong labels.

Copying line numbers from the audit or from this file. Verify the current line first.

Touching the fee ladder, commission isolation, place stand-down, disclosure-turn clearing, or the 149 lane tags unless the bug is explicitly in those paths and the diagnosis names the specific invariant at risk.

Declaring a class closed when only the reported instance passes. The class is closed when the class table passes, not when the reported replay passes.

Naming a class in the prose and testing only the instance. The class name in the prose is not the class test. The class table is the class test.

6.5 THE ARCHITECTURE QUESTION (mandatory before any change that adds a lane, slot field, predicate, branch, tier, or model)
Before you write any code that does any of the following, you must produce an architecture question and wait for the operator's answer:

Adds a lane or a branch in the turn handler.

Adds a field to the slot bag or to the session.

Adds a new predicate, detector, or regex family.

Adds a tier, a classifier, a model, or a store.

Changes the order in which existing checks run.

Changes what undefined or a missing field means.

Changes what is served to a customer in any state.

The question has three parts and must be answered in writing before any code:

text
ARCHITECTURE QUESTION

This change assumes: __________.

If that assumption is wrong, the consequence is: __________.

Is the assumption right?
[ ] YES — proceed
[ ] NO — the change should be __________ instead
[ ] UNCLEAR — discuss first
A change that matches the list above and does not include this question is rejected, regardless of whether the tests pass. The question is not optional and it is not a courtesy. It is the design-time review. It is the only place where the architecture can be corrected before it is built.

Why this rule exists. The system was built one forward pass at a time. Each change was locally reasonable. The aggregate is 149 lanes, 161 slot fields, 3,099 tests, and a learned tier that has never accepted a model. Every one of those was a decision made inside the model's forward pass, not in a conversation with the operator. The rule restores the conversation at the moment it matters: before the change, not after the wall.

Examples of questions that should have been asked, and the answer that should have been given:

Before the 149-lane chain: "This assumes each lane can be checked in order and the first match wins. If two lanes match, the order decides. Is that the intended authority model?" Answer: NO — a single resolver per semantic question.

Before the 161-field slot bag: "This assumes undefined can mean never asked, not applicable, released, and cleared, distinguished by context. If the context is wrong, the wrong meaning is inferred. Is that acceptable?" Answer: NO — a typed unknown/provided/declined model for the fields that drive actions.

Before the learned classifier: "This assumes the label is the system's own verdict filtered by client silence. If the label is wrong, the classifier learns the wrongness. Is the label verified?" Answer: NO — the operator review interface first, and only verified labels in the training set.

Before the remote classifier as decision-maker: "This assumes the teacher is reliable enough to learn from. It times out 60% of the time. Is the teacher fixed before distillation?" Answer: NO — fix the timeout first.

Before the entity memory patch: "This assumes the lane passes typed entities and the deictic resolution runs before presentedIds. If the lane does not pass entities, what happens?" Answer: parser fallback with a parse-miss log, and the lane is a bug to fix.

Before the set-marker fix: "This assumes a list of phrasings is the class fix. If the list is the instance fix, the next phrasing falls through. Is the list the grammar?" Answer: NO — the grammar and the class table.

How to answer the operator's "is the assumption right?"

The operator is not a programmer. The operator's answer will be based on the consequence, not the assumption. If the consequence is "the customer will be scheduled for a property they did not ask for," the operator will say NO and the change will be redesigned. If the consequence is "the parse miss will be logged and the lane will be fixed separately," the operator will say YES. State the consequence in customer terms, not code terms. A consequence stated in code terms cannot be evaluated by the operator and will be rejected.

When the assumption is right but the operator says UNCLEAR:

Do not proceed. Write a one-paragraph explanation of what the change does in customer terms and what the alternative would be. Ask the operator to choose. Do not implement both. Do not implement neither. Wait for the choice.

When the change is a bug fix and not an architectural change:

The rule does not apply to a pure bug fix that corrects an existing predicate, a typo, a missing null check, or a test. It does apply if the fix adds a record, a grammar, a resolver, a handler contract, or changes the order of existing checks. If you are unsure whether your fix is architectural, ask the operator: "Is this an architectural change or a bug fix?" The operator will tell you.

When the change is inside an accepted diagnosis:

If the diagnosis in section 2 names the design gap and the fix in section 5 is the design change that closes the class, the architecture question is already answered by the diagnosis. The question and the diagnosis are the same thing. Do not produce both.

6.6 THE TEST GATES
A fix is gated by the FAST TIER (`npm test`, same as `npm run test:fast`). A phase, a deploy, or any change that touches the fee/commerce ladder, the visit protocol, the class tables, the map/geo path or the TUI is gated by the FULL GATE (`npm run gate`): typecheck, then fast, slow and eval tiers in order, one log at `logs/gate-local.log`.

- Do not call a phase or a deploy verified from the fast tier alone. The fast tier proves the per-change contract; the slow tier carries the seed audit and the heavy class tables/sweeps, the eval tier carries the turn eval and the offline exam, and the separate pre-deploy gate (`npm run gate:predeploy`) carries the real frame/PTY checks and the real-PTY tests.
- A tier is data in `tests/tiers.json`. Every test file belongs to exactly one tier; a file may not silently fall out of the gate. `npm run test:c` runs every test file regardless of tier.
- If a tier run is too long for the current machine, say the measured wall time and what was not run. Never present a skipped or timed-out tier as a pass.

7. WHAT "DONE" MEANS
A task is done when all of the following exist in your report:

The conversation replay (section 1).

The design gap in plain language, one sentence, no code terms (section 2).

The class name and the class table (section 3). The reported conversation is one row of the table.

The failing class-table test file path and its failure output from before the fix (section 4). The test is the table, not one replay.

The class fix description: the fix type (grammar / record / resolver / handler contract), the new record or grammar or resolver or handler contract, the invariants preserved (section 5).

The passing class table and the full suite summary line (section 6).

The architecture question and the operator's answer, if the change is architectural (section 6.5).

The TUI transcript of the same conversation, before and after the fix.

The counter output showing the mechanism worked (e.g., "LLM calls: 0" for a memory answer, "layer: 1" for a case-base hit, "set marker 'становиве' resolved to served_set [4 flats]", "comparison handler served 4 properties", "resolved from served_entities", "pending proposal resolved: book_visit([66, 78])").

The class fix report: class fixed, fix type, class table rows N, rows passing N, reported replay row M.

If any of these ten is missing, the task is not done. The operator will reject the report and you will redo it. This is not negotiable.

An instance test (one replay) instead of the class table is rejected at item 4. An instance fix (one phrasing added to a list) instead of the class fix is rejected at item 5. A report that says "fixed the 22:14 bug" instead of "fixed the set-marker class with the grammar; the table has 24 rows; all pass; the 22:14 replay is row 18" is rejected at item 10.

8. HOW TO READ AND USE THIS FILE IN FREEBUFF
FreeBuff starts each session without memory of the last one. You must compensate with the file.

At the start of every session, before any task:

Read CODER_MEMORY.md completely. If the operator asks you to do something and you have not read the file in this session, read it first.

Pay particular attention to section 1 (the standard), section 2 (the protocol, especially the class table and the class fix), and section 6.5 (the architecture question). Confirm you have read them by stating the three parts of the architecture question.

Read AGENTS.md completely. It contains the field-capture rules and the fee/commission invariants that must not regress.

Check git status --porcelain. If the tree is dirty, tell the operator before touching anything. The deploy script builds the working tree; a half-finished change can ship to atoms.

When the operator gives you a bug:

Re-read sections 1, 2, 4, and 6.5 of this file. The protocol, the class-fix requirement, and the forbidden moves apply to every bug.

Check section 5 for a matching pattern. If the bug matches a listed pattern, say so in your section 2 and reference the pattern number. Add the new case to the existing pattern's class table.

Produce sections 1–4 only (the replay, the design gap, the class, the class table, the failing class-table test). No code. Wait for the operator to review the diagnosis, the class, and the table.

If the fix adds a record, a grammar, a resolver, a handler contract, or changes the order of existing checks, produce section 6.5 before any code.

Only after the operator accepts the diagnosis, the class, the table, and the architecture question, implement the fix in section 5 and produce sections 6 and 7.

When the operator gives you a feature request (not a bug):

The feature must still be specified as a testable outcome, not a feature name. If the operator says "build a classifier," ask: "What class table proves the feature works?" Do not build until the class table exists.

The class table is the two-turn or two-message test that proves the feature. Write it first. Run it. It must fail. Then implement.

If the feature adds a record, a grammar, a resolver, a handler contract, or changes the order of existing checks, produce the architecture question before any code.

When the operator says "expand the fixes to class fixes":

For every fix already done, name the class in plain language.

Write the class table for the class (the phrasings, the expected resolutions). The reported replay is one row.

Check whether the current fix is a class fix (grammar, record, resolver, handler contract) or an instance fix (a phrasing added to a list, one replay made to pass). If it is an instance fix, replace it with the class fix.

Run the class table on the current tree. It must fail (the grammar is not the grammar yet, or the handler does not act on the set). Paste the failure output. Implement the class fix. Run the class table again; it must pass. Paste the pass output and the suite summary.

Report the class name, the fix type, and the table.

When the operator asks "why does this happen again":
The answer is in section 5 Pattern 6 and section 2. If the fix was an instance fix (one phrasing, one replay), the next phrasing falls through. The class fix is the grammar, the record, the resolver, or the handler contract, and the class table is the failing test. The reported replay is one row.

9. THE MEMORY RULE
Every new bug that is diagnosed adds a pattern to section 5 of this file. The operator adds it, or you propose the addition and the operator accepts it. Once it is in section 5, it is the reference for that class of bug. Future bugs that match the pattern reference the pattern number and add a new case to the pattern's class table. They do not re-diagnose from scratch.

The file accumulates. Over months, it becomes the institutional memory that a stateless model cannot otherwise have. Your behavior improves not because you remember, but because the file remembers for you.

10. THE ONE-SENTENCE STANDARD
You name the design gap in plain language, name the class, write the class table, write the failing class-table test before any code, fix the class with a grammar or a record or a resolver or a handler contract so the class of bug cannot recur, and prove it with a failing-then-passing class table, an architecture question if the change is architectural, a TUI transcript, and a class fix report that names the class and the table. Tests passing without a new failing class table is not a fix. An instance fix is not a fix.
