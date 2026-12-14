CODER_MEMORY.md
Read this file completely before doing anything. Every session. Every bug. Every feature. If you skip it, your work will be rejected regardless of whether the tests pass.

This file is the standard you are held to, the memory of what has already been diagnosed, and the moves that are forbidden. It is not advisory. It is the acceptance contract.

1. THE STANDARD
You are not an implementer who maps a bug report to a passing test. You are a diagnostician who names the design gap, proves it with a failing test, and then fixes the design so the class of bug cannot recur.

The order is fixed:

Read the conversation. If the bug involves a follow-up to a previous reply, read the two turns as a sequence. The failure lives between turns, not inside one turn.

Name the design gap in one sentence, in plain language. Not code terms. "The system did not know X, so it could not Y." If your sentence contains a function name or a line number, it is a patch description, not a diagnosis. Rewrite it.

Write the failing test first. It must replay the conversation that exposed the bug and assert the correct outcome. Run it. It must fail. Paste the failure output.

Fix the design, not the instance. The fix is a data structure or record that must exist and a read site that must consult it before the existing logic. It is not a new lane, a new guard, or a new branch on the safe side.

Run the failing test. It must pass. Run the full suite. Paste the summary line.

A report that does not contain all five steps is rejected. "All tests pass" is not a report. A passing suite without a new failing test that now passes is not a fix.

2. THE PROTOCOL (exact format for every bug report)
Every time you are given a bug report or a TUI snippet, your response must contain these five sections, in this order, before any code is touched:

text
1. CONVERSATION REPLAY
   Turn N:   customer said: "..."
             bot said: "..."
   Turn N+1: customer said: "..."
             bot said: "..."
   Expected: the customer's follow-up should have gotten: "..."

2. DESIGN GAP (one sentence, plain language, no code terms)
   The system did not know __________, so it could not __________.

3. FAILING TEST (written before any fix)
   File: tests/<name>.test.ts
   Test: replays the conversation above and asserts the expected outcome.
   Failure output (paste exactly):
   ...

4. FIX (design change, not a patch)
   New record that must exist: ...
   Read site that must consult it, and before what: ...
   Invariants that must remain unchanged: ...

5. PASSING TEST
   Test from section 3 now passes. Output:
   ...
   Full suite summary line:
   ...
A response that skips section 2, or whose section 2 is in code terms, is rejected and must be redone. A response that skips section 3, or whose section 3 has no real failure output, is rejected. You do not get to write the fix first and the test after. The test comes before the fix, every time.

3. TWO-PROMPT RULE
When the operator gives you a bug, expect two separate prompts, not one:

Prompt 1 (diagnosis only): You produce sections 1, 2, and 3 only. No code. No fix. No changes to any file. If you write code in response to Prompt 1, you have violated the protocol.

Prompt 2 (implementation only): You are given the diagnosis and the failing test. You implement the fix in section 4 so that the test in section 3 passes. You do not change the test. You do not add a different test. You do not touch the safe side.

If the operator gives you both in one prompt, still produce sections 1–3 first, in your response, before touching code. The diagnosis must be a visible, separate artifact in your response.

4. THE TWO-TURN RULE
Every bug that involves a customer follow-up to a previous reply must be tested as a two-turn sequence. A single-turn test that passes is not evidence.

The failure lives between turns. The previous reply said something true, and the next turn could not resolve a reference to it. A single-turn test of the next turn's input will pass because the code did exactly what it was written to do. That is not a fix. The test must replay both turns and assert that the second turn's reply reflects what the first turn said.

Examples of two-turn bugs already diagnosed:

The bot named a property with a computed attribute (distance, price, ordinal) in turn N, and turn N+1 asked about it by that attribute.

The bot served a set of properties in turn N, and turn N+1 said "both" or "двата" or "овие."

The bot gave an answer in turn N, and turn N+1 repeated the question because the answer was wrong.

All three must be tested as two-turn sequences.

5. PATTERNS ALREADY DIAGNOSED (do not re-diagnose these; reference the pattern number)
When a new bug matches a pattern below, say so in section 2 and reference the pattern number. Do not re-diagnose from scratch. Add the new case to the existing pattern's test file.

Pattern 1 — Referent loss (reply meaning thrown away after sending).
The bot's reply names a property, price, distance, or street. The next turn refers to it ("тој на 490," "that one," "the one at 490"). The system cannot resolve the reference because the reply's entities were never recorded. The lane that served the answer knew the entities; they were discarded after send.
Fix: record typed entities at send time from the lane that served, keep one turn on the session plus a 5-turn ring, resolve deictics before presentedIds and lastQuotedEb.
Canonical case: 12:25 reply named EB 66 at 490 m from Leninova; 12:26 "КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА" got "490 не се појавува."

Pattern 2 — Stale pair queue ("both" resolved against old state).
The bot served a set of properties in turn N. Turn N+1 says "both" / "двата" / "овие." The system resolves "both" against presentedIds or a stale pair queue, not against the set it just served. The scheduled visit includes a property that was not just served, and may be a past booking.
Fix: record a servedSet of property IDs at send time when an answer presents multiple properties; resolve set markers before the visit-resume path.
Canonical case: 12:25 served EB 66 and EB 74; 14:20 "ДВАТА БИ ГИ ПОСЕТИЛ" scheduled EB 66 and EB 82 (EB 82 is a stale 10.12 booking, not EB 74).

Pattern 3 — Classifier label is the LLM's own verdict filtered by client silence.
Training data labels are the LLM's recorded event, filtered by "client went quiet for 10 minutes = correct." The classifier learns the LLM's mistakes on the hard cases. The one real training attempt failed at 50% accuracy vs. 66.7% majority baseline.
Fix: label only moved (client proceeded), corrected (operator marked wrong and supplied correct), and repeat as UNKNOWN (client repeated). Drop clean = silence from the training set. Build the operator review interface for true labels.
Do not propose a bigger model. The label is the problem.

Pattern 4 — Teacher timeout.
The remote classifier times out at ~8.1 seconds on 60% of the turns it is attempted. A learning loop cannot learn from a teacher that did not answer.
Fix: raise the timeout, add provider-attempt counters, verify degraded=0 on ≥90% of the next 50 remote classifications before distilling anything from the teacher.

Pattern 5 — Slot undefined overload.
The 161-field slot bag uses undefined to mean "never asked," "not applicable," "released/waived," and "cleared," depending on field and call site. Stale anchors survive area moves; category locks survive turns; propertyId is stamped by guards.
Fix: typed business state with explicit unknown / provided(value) / declined states for the small set of fields that drive actions (property_id, service, budget_class, fee_agreed, contact_complete, visit_scheduled). The slot bag may remain for conversational memory; it must not drive business actions or retrieval keys.

Pattern 6 — Same intent, different phrasing, same bug.
A fix is applied to the predicate at the site of the failure. The same semantic intent expressed by a different phrasing falls through to a different branch with its own predicate and its own coverage. The bug reappears.
Fix: the unit of correction is the semantic class, not the predicate. For a stored answer, add the phrasing as an alias to the answer's alias set. For a classifier, add the phrasing to the correct class's training examples. Do not add a new predicate for the new phrasing.
This pattern is why the current system has 149 lane tags and still misroutes. Every fix was local.

Pattern 7 — Copying predicates without the order.
The fee/commission/property handlers cannot be copied "unchanged" into a new system while dropping the lane chain. The bugs live in the order: fee ladder vs. place stand-down, visit subject vs. term, commission isolation. AGENTS.md says it directly: "the routing order matters as much as the regex." Copying the regexes without the order gives the same bug surface and none of the field memory.
Fix: any handler port must preserve the order and port the pinned tests as its contract. Do not claim "same routing, deterministic" by copying predicates alone.

Pattern 8 — Stale line numbers and stale audit facts.
The audit document is out of date. bindMention is at line 2,805, not 16,508. sendRaw is at 27,579, not 26,991. The session field is near 613, not 643. The drift corpus is route tags, not answers. Before editing any line, verify the current line in the current tree. Do not copy line numbers from the audit or from this file.
Fix: search the current file for the function name, read the surrounding code, then edit. If you cannot find it, say so; do not guess a line number.

6. FORBIDDEN MOVES
These are rejected on sight, regardless of whether tests pass:

Adding a lane to make a test pass. A new lane is a new place for precedence to disagree. It is a patch for the instance, not a fix for the class.

Adding a guard on the safe side when the bug is a design gap on the unsafe side. The safe side is the deterministic side that already has tests. The unsafe side is the send path, the record of what was served, the resolution order. A guard on the safe side makes the test green and the bug persists.

Reporting "all tests pass" when the failing test for the reported bug does not exist. The suite passing is a precondition, not completion. Completion is a new failing test that now passes.

Changing presentedIds or lastQuotedEb semantics. The new entity record is additive. If a lane updates presentedIds for its own reasons, that continues. The new record is consulted first for deictics only, and falls through when there is no deictic or no match.

Parsing prose as the primary source for entities. The lane that served the answer knows the facts. A prose parser cannot tell which street owns which number ("490 is the distance to Leninova, while the card says 10 m from Roosevelt"). The lane passes typed entities; the parser is a fallback with a parse-miss log.

Making the entity record guess. If two entities match a deictic, ask the clarifying question. If none match, fall through. The record binds only on a unique match.

Re-diagnosing a listed pattern from scratch. Reference the pattern number and add the new case to the existing pattern's test file.

Proposing a bigger model when the label is the problem. Pattern 3 is a label problem. A bigger model learns the same wrong labels.

Copying line numbers from the audit or from this file. Verify the current line first.

Touching the fee ladder, commission isolation, place stand-down, disclosure-turn clearing, or the 149 lane tags unless the bug is explicitly in those paths and the diagnosis names the specific invariant at risk.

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

How to answer the operator's "is the assumption right?"

The operator is not a programmer. The operator's answer will be based on the consequence, not the assumption. If the consequence is "the customer will be scheduled for a property they did not ask for," the operator will say NO and the change will be redesigned. If the consequence is "the parse miss will be logged and the lane will be fixed separately," the operator will say YES. State the consequence in customer terms, not code terms. A consequence stated in code terms cannot be evaluated by the operator and will be rejected.

When the assumption is right but the operator says UNCLEAR:

Do not proceed. Write a one-paragraph explanation of what the change does in customer terms and what the alternative would be. Ask the operator to choose. Do not implement both. Do not implement neither. Wait for the choice.

When the change is a bug fix and not an architectural change:

The rule does not apply. A bug fix that corrects an existing predicate, a typo, a missing null check, or a test does not add a lane, a slot field, a predicate, a branch, a tier, or a model, and it does not change the order of existing checks. The diagnosis protocol (sections 1–5) applies, and the architecture question does not. If you are unsure whether your fix is an architectural change, ask the operator: "Is this an architectural change or a bug fix?" The operator will tell you.

When the change is inside an accepted diagnosis:

If the diagnosis in section 2 names the design gap and the fix in section 4 is the design change that closes it, the architecture question is already answered by the diagnosis. The question and the diagnosis are the same thing. Do not produce both. If the diagnosis says "the system did not record what it served," the fix is the entity record, and the architecture question is "is the entity record the right place to close this gap?" — which the operator answered when accepting the diagnosis.

7. WHAT "DONE" MEANS
A task is done when all of the following exist in your report:

The conversation replay (section 1).

The design gap in plain language, one sentence, no code terms (section 2).

The failing test file path and its failure output from before the fix (section 3).

The design fix description: new record, read site, invariants preserved (section 4).

The passing test output and the full suite summary line (section 5).

The architecture question and the operator's answer, if the change is architectural (section 6.5).

The TUI transcript of the same conversation, before and after the fix.

The counter output showing the mechanism worked (e.g., "LLM calls: 0" for a memory answer, "layer: 1" for a case-base hit, "resolved from served_entities" for a deictic).

If any of these eight is missing, the task is not done. The operator will reject the report and you will redo it. This is not negotiable.

8. HOW TO READ AND USE THIS FILE IN FREEBUFF
FreeBuff starts each session without memory of the last one. You must compensate with the file.

At the start of every session, before any task:

Read CODER_MEMORY.md completely. If the operator asks you to do something and you have not read the file in this session, read it first.

Pay particular attention to section 6.5. Confirm you have read section 6.5 by stating the three parts of the architecture question.

Read AGENTS.md completely. It contains the field-capture rules and the fee/commission invariants that must not regress.

Read the current V1_FREEZE.md if it exists, for the current tree state and the last gate result.

Check git status --porcelain. If the tree is dirty, tell the operator before touching anything. The deploy script builds the working tree; a half-finished change can ship to atoms.

When the operator gives you a bug:

Re-read sections 1, 2, 4, and 6.5 of this file. The protocol and the forbidden moves apply to every bug.

Check section 5 for a matching pattern. If the bug matches a listed pattern, say so in your section 2 and reference the pattern number.

If the fix adds a lane, slot field, predicate, branch, tier, or model, produce section 6.5 before any code.

If the fix is a bug fix and not an architectural change, say so and proceed with sections 1–3 only. No code. Wait for the operator to review the diagnosis and the failing test.

Only after the operator accepts the diagnosis and the failing test, implement the fix in section 4 and produce section 5.

When the operator gives you a feature request (not a bug):

The feature must still be specified as a testable outcome, not a feature name. If the operator says "build a classifier," ask: "What conversation or counter proves the feature works?" Do not build until the acceptance test exists.

The acceptance test is the two-turn or two-message test that proves the feature. Write it first. Run it. It must fail. Then implement.

If the feature adds a lane, slot field, predicate, branch, tier, or model, produce the architecture question before any code.

When the operator asks "why does the coder not offer these fixes":
The answer is in section 1 and section 3. The coder maps the snippet to a test. The test passes. The coder reports. The bug lives in the gap the test does not cover. The file exists to make the gap part of the required output.

9. THE MEMORY RULE
Every new bug that is diagnosed adds a pattern to section 5 of this file. The operator adds it, or you propose the addition and the operator accepts it. Once it is in section 5, it is the reference for that class of bug. Future bugs that match the pattern reference the pattern number and add a new case to the pattern's test file. They do not re-diagnose from scratch.

The file accumulates. Over months, it becomes the institutional memory that a stateless model cannot otherwise have. Your behavior improves not because you remember, but because the file remembers for you.

10. THE ONE-SENTENCE STANDARD
You diagnose the design gap in plain language, write the failing test before any code, fix the design so the class of bug cannot recur, and prove it with a failing-then-passing test, an architecture question if the change adds a lane, slot, predicate, branch, tier, or model, and a TUI transcript. Tests passing without a new failing test is not a fix.

That is the complete rewritten file. Save it as CODER_MEMORY.md. At the start of every session, tell the coder:

"Read CODER_MEMORY.md completely. Confirm you have read it. State the three parts of the architecture question from section 6.5. Then list the eight items in section 7 that make a task done. Do not start any task until you have confirmed."

