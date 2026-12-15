Runbook: Class-Fix Expansion with Lexicon, Typo, Script, and Language Variants — Complete
Audience: The coder. Owner: The operator.
Purpose: This is the complete instruction for Part B and Part C of the class-fix expansion. It covers the lexicon query, the typo generation, the script dimension (Cyrillic/Latin), the language dimension (Macedonian/English), the diacritic omission, the ambiguous transliteration, the class table construction, the failing test, the class fix, and the acceptance gates. It is written so that nothing is left for the operator to specify later.

Precondition: FIX_LEDGER.md exists and the operator has accepted it. The rows with "instance fix, class fix pending" are the work list. Do not start until the operator accepts the ledger.

The complete answer, up front: The class table is the failing test. The class table is built from structural forms × lexicon variants × script (Cyrillic, Latin) × language (Macedonian, English) × typo variants (diacritic omission, ambiguous transliteration, case folding, spacing, punctuation, common misspellings, numeral forms, colloquial forms). The lexicon is the V1 sources: the 244 detectors, the street feed, the landmark feed, the 1,106 bank seeds, the AGENTS.md field phrases, the drift log, the chat_log, the test fixtures. The coder writes scripts/build-lexicon.ts (the lexicon query and the transliteration table), scripts/generate-typos.ts (the typo rules), the lexicon files (data/lexicon-<class>.json), the typo files (data/lexicon-<class>-typos.json), the class table, the failing class-table test, the class fix (the grammar, the record, the resolver, or the handler contract), and the report (13 items). The operator accepts the ledger, answers the architecture question, and runs the TUI verification. The class is closed when the class table passes and the TUI verification passes.

Part 0: Why the lexicon, the typos, the script, and the language
The 22:14 bug was "становиве." The 21:17 bug was "кај Католичка." The 19:19 bug was "ЗАКАЖИ ЗА НЕГО И ЗА 78." Each was one variant of a class. The class table built from manual enumeration missed the next variant. The class table built from structural forms × lexicon variants × script × language × typo variants covers the class. The class table built from one phrasing, one script, or one language is an instance table and is rejected.

The two directions of the script: The client may type the Cyrillic form ("становиве") or the Latin form ("stanovive"). The resolver must match both. The class table has both directions: the Cyrillic form with the Cyrillic typo, the Cyrillic form with the Latin typo, the Latin form with the Latin typo, the Latin form with the Cyrillic typo, the Cyrillic form with the diacritic omission, the Latin form with the ambiguous transliteration.

The two languages: The client may type in Macedonian ("овие три") or in English ("these three"). The resolver must match both. The class table has the Macedonian rows and the English rows.

The typo rules: The diacritic omission ("ќ" → "к", "ѓ" → "г", "ѕ" → "з", "љ" → "л", "њ" → "н", "џ" → "џ", "ј" → "j"), the ambiguous transliteration ("ш" → "sh" or "s", "ч" → "ch" or "c", "ж" → "zh" or "z", "ѓ" → "gj" or "g", "ќ" → "kj" or "k", "ѕ" → "dz" or "z", "љ" → "lj" or "l", "њ" → "nj" or "n", "џ" → "dzh" or "dz"), the case folding ("СТАНОВИВЕ" → "становиве"), the spacing variants ("овие три" → "овиетри", "овие три"), the punctuation variants ("становиве?" → "становиве"), the common misspellings ("станови" → "станои", "недвижности" → "недвижнсти"), the numeral variants ("три" → "3", "три" → "трите"), the colloquial forms ("становиве" → "станови").

Part 1: The lexicon sources and the query script
1.1 The lexicon sources
Source	Path	What it holds	What it contributes
The 244 deterministic detectors	src/llm/deterministic.ts (13,393 lines)	The number words, the demonstratives, the quantifiers, the street and landmark names, the fee and commission vocabulary	The structural variants the detectors match
The street feed	namedStreets (the audit's §4.6)	The street names	The street-anchor terminals
The landmark feed	hermesLandmarks (the audit's §4.6)	The landmark names	The landmark-anchor terminals
The bank seeds	bank_examples, the 1,106 seed variants / 136 seed keys / 7 learned keys	The phrasings the bank has seen	The set-marker phrasings, the answer forms
AGENTS.md field phrases	AGENTS.md	The field phrases, the negation forms, the inflections	The answer forms, the negation forms, the inflections
The drift log	data/route-drift-*.jsonl (48 files, 190,431 lines)	The real phrasings that reached the router	The variants the customers actually use, the actual transliterations, the actual typos
The chat_log	data/tui.db chat_log (386 rows)	The real conversations	The variants the customers actually use, the actual transliterations, the actual typos
The test fixtures	tests/*.test.ts (411 files, 3,099 tests)	The variants the tests pin	The pinned phrasings
1.2 The lexicon query script
Write scripts/build-lexicon.ts. The script reads the lexicon sources and produces one lexicon file per class. The classes and their lexicon files:

Class	Lexicon file	Structural forms	Lexicon sources
Set markers	data/lexicon-set-markers.json	Demonstratives, definite forms, quantifiers, numerals, demonstrative+noun, quantifier+noun, combinations	The detectors, the bank seeds, the drift log, the chat log, the test fixtures
Landmark anchors	data/lexicon-landmarks.json	кај/до/близу/покрај + landmark, near/close to + landmark	The landmark feed, the street feed, the detectors, the drift log, the chat log, the test fixtures
Answer forms	data/lexicon-answer-forms.json	Affirmative, negative, correction, addition, unrelated	The detectors, the AGENTS.md field phrases, the drift log, the chat log, the test fixtures
Comparison requests	data/lexicon-comparison.json	Comparison phrasings over 2/3/4-property sets	The detectors, the drift log, the chat log, the test fixtures
Distance mentions	data/lexicon-distance.json	Distance phrasings with a property, an anchor, a distance	The detectors, the drift log, the chat log, the test fixtures
1.3 The transliteration table
The script includes the systematic transliteration table:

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
The standard table is the Cyrillic → Latin mapping. The variants table is the ambiguous transliterations the customers use (the lexicon query extracts the actual variants from the drift log and the chat log; the variants table is the systematic mapping). The DIACRITIC_OMISSION table is the Macedonian-specific diacritic omission.

1.4 The lexicon file format
json
{
  "class": "set-markers",
  "structural_forms": ["demonstrative", "definite", "quantifier", "numeral", "demonstrative+noun", "quantifier+noun", "combination"],
  "variants": {
    "cyrillic": {
      "demonstrative": ["овие", "тие", "ова", "тоа"],
      "definite": ["становите", "становиве", "недвижностите", "недвижностиве"],
      "quantifier": ["сите", "сите овие", "сите станови"],
      "numeral": ["два", "двата", "две", "двете", "три", "трите", "четири", "четирите"]
    },
    "latin": {
      "demonstrative": ["ovie", "tie", "ova", "toa"],
      "definite": ["stanovite", "stanovive", "nedviznostite", "nedviznostive"],
      "quantifier": ["site", "site ovie", "site stanovi"],
      "numeral": ["dva", "dvata", "dve", "dveste", "tri", "trite", "chetiri", "chetirite"]
    },
    "english": {
      "demonstrative": ["these", "those", "this", "that"],
      "definite": ["the flats", "the properties", "the listings"],
      "quantifier": ["all", "all of these", "all the flats"],
      "numeral": ["two", "both", "three", "four"]
    }
  },
  "transliteration": { "standard": { ... }, "variants": { ... } },
  "diacritic_omission": { "ќ": "к", "ѓ": "г", "ѕ": "з", "љ": "л", "њ": "н", "џ": "џ", "ј": "j" },
  "colloquial": ["овие 3", "овие трите", "сите 3", "станови", "становиве", "становите"],
  "inflections": ["-от/-та/-то", "-ов/-ва/-во", "-он/-на/-но", "-те/-ве/-не"]
}
1.5 The lexicon sources query rules
From the detectors: read the number words, the demonstratives, the quantifiers that the detectors match. Extract the literal terms, not the regexes.

From the street and landmark feed: read the street names and the landmark names. These are the landmark-anchor grammar's terminals.

From the bank seeds: read the seed variants. The set-marker phrasings and the answer forms in the seeds.

From AGENTS.md: read the field phrases. The negation forms, the inflections, the colloquial forms.

From the drift log and the chat_log: read the real phrasings. Filter to the phrasings that match the grammar's structural forms. Extract the actual transliterations and the actual typos the customers use.

From the test fixtures: read the variants the tests pin.

Do not invent variants. If a structural form has no variants in the lexicon sources, list the form once with the structural form as the variant. The lexicon is the source of the variants; the coder does not enumerate variants the lexicon does not hold. The transliteration table and the diacritic omission rules generate the systematic variants; the lexicon sources are the field's variants.

1.6 The lexicon acceptance
scripts/build-lexicon.ts exists and runs.

The lexicon files exist for each class.

Each lexicon file has the variants.cyrillic, variants.latin, variants.english, the transliteration, the diacritic_omission, the colloquial, the inflections.

The script reports the variants count per structural form per script per language.

Part 2: The typo and variant generation
2.1 The typo rules
Write scripts/generate-typos.ts. The script applies the following rules to each lexicon variant:

Rule	Example
Macedonian Cyrillic → Latin transliteration (standard)	"становиве" → "stanovive", "овие" → "ovie", "сите" → "site"
Macedonian Cyrillic → Latin transliteration (ambiguous)	"ш" → "s" or "sh", "ч" → "c" or "ch", "ж" → "z" or "zh", "ѓ" → "g" or "gj", "ќ" → "k" or "kj", "ѕ" → "z" or "dz", "љ" → "l" or "lj", "њ" → "n" or "nj", "џ" → "dz" or "dzh"
Latin → Cyrillic	"stanovive" → "становиве"
Diacritic omission	"ќ" → "к", "ѓ" → "г", "ѕ" → "з", "љ" → "л", "њ" → "н", "џ" → "џ", "ј" → "j"
Case folding	"СТАНОВИВЕ" → "становиве"
Spacing variants	"овие три" → "овиетри", "овие три"
Punctuation variants	"становиве?" → "становиве", "становиве!" → "становиве"
Common misspellings	"станови" → "станои", "становиве" → "становиве", "недвижности" → "недвижнсти"
Numeral word variants	"три" → "3", "три" → "трите", "два" → "2", "два" → "двата"
Combination typos	"овие три" → "овие 3", "овие трите", "овиетри"
Colloquial	"становиве" → "станови", "овие" → "овие"
2.2 The typo rules acceptance
scripts/generate-typos.ts exists and runs.

The typo variants file exists for each class (data/lexicon-<class>-typos.json).

The typo rules are applied to the lexicon variants; the result is the typo variants.

The script reports the typo variants count per structural form per script per language.

2.3 The typo rules limits
The typo rules are deterministic; they generate the variants the field has seen or the common misspellings. They do not generate every possible typo. If a typo variant is not in the lexicon sources and not generated by the rules, it is a new variant and a new row in the class table; the coder adds it to the lexicon file (as an "observed" variant) and the class table. The class table grows as the field observes new variants.

Part 3: The class table construction
3.1 The class table format
The class table is the structural forms × lexicon variants × script (Cyrillic, Latin) × language (Macedonian, English) × typo variants. The class table is the failing test.

text
| # | structural form | script | language | lexicon variant | typo variant | expected resolution |
|---|---|---|---|---|---|---|
| 1 | demonstrative | Cyrillic | Macedonian | овие | овие | resolves to served_set |
| 2 | demonstrative | Latin | Macedonian | овие | ovie | resolves to served_set |
| 3 | demonstrative | Latin | English | овие | these | resolves to served_set |
| 4 | definite | Cyrillic | Macedonian | становиве | становиве | resolves to served_set |
| 5 | definite | Latin | Macedonian | становиве | stanovive | resolves to served_set |
| 6 | definite | Latin | English | становиве | the flats | resolves to served_set |
| 7 | definite | Cyrillic | Macedonian | становиве | станоиве | resolves to served_set (diacritic omission? no — "становиве" has no diacritic; the diacritic omission applies to "ќ", "ѓ", "ѕ", "љ", "њ", "џ", "ј") |
| 8 | quantifier | Cyrillic | Macedonian | сите | сите | resolves to served_set |
| 9 | quantifier | Latin | Macedonian | сите | site | resolves to served_set |
| 10 | quantifier | Latin | English | сите | all | resolves to served_set |
| 11 | numeral | Cyrillic | Macedonian | три | 3 | resolves to served_set (size 3) |
| 12 | numeral | Latin | Macedonian | три | tri | resolves to served_set (size 3) |
| 13 | numeral | Latin | English | три | three | resolves to served_set (size 3) |
| ... | ... | ... | ... | ... | ... | ... |
3.2 The class table construction rules
The structural forms are the grammar's terminals. For the set-marker class: demonstratives, definite forms, quantifiers, numerals, demonstrative+noun, quantifier+noun, combinations. For the landmark-anchor class: кај/до/близу/покрај + landmark, near/close to + landmark. For the answer-forms class: affirmative, negative, correction, addition, unrelated. For the comparison-request class: comparison phrasings over 2/3/4-property sets. For the distance-mention class: distance phrasings with a property, an anchor, a distance.

The lexicon variants are the forms the V1 sources hold for each structural form, split by script (variants.cyrillic, variants.latin, variants.english).

The script is Cyrillic or Latin. The script column is the script the client typed.

The language is Macedonian or English. The language column is the language the client typed.

The typo variants are the forms the typo rules generate for each lexicon variant. The typo variant column is the form the client typed (the script variant, the diacritic omission, the misspelling, the spacing, the punctuation, the numeral form, the colloquial form).

The class table is the structural forms × the lexicon variants × the script × the language × the typo variants. A structural form with no variants in the lexicon is listed once (the structural form itself). A structural form with variants is listed with all the variants and their typo variants.

The reported replay is one row of the table. The row is marked reported replay in the table.

The expected resolution is the class's resolution (e.g., "resolves to served_set", "resolves to promised_set", "resolves to pending proposal", "measures the landmark distance", "serves the comparison list for the set").

3.3 The class table as the failing test
The class table is the failing test. The test file is tests/<class>-class-table.test.ts. The test has one assertion per row of the table. The test asserts the script and the language for each row, not only the resolution. The test is written before the fix. The test is run on the current tree. It must fail. Paste the failure output. Then the fix. Then the test passes. Paste the pass output.

The failing test must be the class table, not one replay. A test that replays only the reported conversation is an instance test and is rejected. The class table is the failing test.

Part 4: The class fix
The class fix is the grammar, the record, the resolver, or the handler contract that handles the class. The class fix is not one phrasing added to a list. The class fix must handle every row of the class table, including the Cyrillic, the Latin, the English, the diacritic omission, and the ambiguous transliteration.

4.1 The class fix types
Fix type	What it is	Example
Grammar	A resolver that matches the class's structural forms and resolves against the record	The set-reference resolver: demonstratives, definite forms, quantifiers, numerals, demonstrative+noun, quantifier+noun, combinations; the resolver matches the Cyrillic and the Latin forms, the Macedonian and the English forms; resolves against served_set (by size if numeral, regardless of size if not, abstain on ambiguity)
Record	A record that must exist and a read site that consults it	The pending proposal with promisedSet/promisedAction; the served_set; the served_entities
Resolver	A resolution step that reads the record and dispatches the resolved set	The resolution step before action dispatch, before Layer 1, before the fallback
Handler contract	A handler that acts on the resolved set	The comparison handler acts on the resolved set; the action handler acts on the resolved set; the landmark anchor is measured and recorded
4.2 The class fix for each class
Class	Class fix	Class fix type
Set markers (Pattern 2)	The set-reference resolver grammar (demonstratives, definite forms, quantifiers, numerals, demonstrative+noun, quantifier+noun, combinations), matching the Cyrillic and the Latin forms, the Macedonian and the English forms; resolves against served_set (by size if numeral, regardless of size if not, abstain on ambiguity)	Grammar + resolver
Landmark anchors (Pattern 12)	The landmark-anchor grammar (кај/до/близу/покрај + landmark, near/close to + landmark), matching the Cyrillic and the Latin forms; measures the distance with placeDistM; records the landmark entity	Grammar + handler contract
Answer forms (Pattern 10)	The pending proposal record (question, action type, resolved set, TTL) and the resolution step handles affirmative, negative, correction, addition, unrelated, matching the Cyrillic and the Latin forms; the action handler acts on the resolved set	Record + resolver + handler contract
Comparison requests (Pattern 9)	The comparison handler acts on the resolved set (compute the price per m² for each property in the set, serve the comparison list), matching the Cyrillic and the Latin forms; the handler runs before the dynamic fallback	Handler contract
Distance mentions (Pattern 1 + Pattern 4)	The reply names the EB in the text; the lane passes the typed entity (EB, anchor, distance) to served_entities; the served-entity resolution returns the EB	Record + resolver
Promised set (Pattern 11)	The pending proposal records promisedSet and promisedAction; the resolution step checks the promised set when the client answers the offer; the action is show_promised_set	Record + resolver
4.3 The class fix rules
The fix is the grammar, the record, the resolver, or the handler contract. Not one phrasing added to a list.

The fix must handle every row of the class table. If the class table has a row the fix does not handle, the fix is incomplete.

The fix must match both the Cyrillic and the Latin forms, and both the Macedonian and the English forms. The resolver's normalization is script-aware and language-aware.

The fix must not change the pinned tests. The pinned tests for the fee/commission/booking handlers are the contract.

The fix must be behind a flag or additive. The fix is additive to the record, the resolver, the grammar, or the handler contract. It does not touch the 149-lane chain, the router mirror, or ROUTING_ORDER.

The architecture question applies to each fix that adds a record, a grammar, a resolver, a handler contract, or changes the order of existing checks. Answer it before any code.

Part 5: The acceptance gates
5.1 The Part A gate (the ledger)
FIX_LEDGER.md exists.

Every bug fix from the previous months has a row.

Every row has the class (or "new class" with the pattern added to CODER_MEMORY.md section 5), the fix type, whether the class table exists, and the class-fix status.

The operator reviews FIX_LEDGER.md and accepts.

Do not start Part B until the operator accepts the ledger.

5.2 The Part B gate (the lexicon, the typos, the class table, the class fix)
scripts/build-lexicon.ts exists and runs.

The lexicon files exist for each class (data/lexicon-<class>.json).

scripts/generate-typos.ts exists and runs.

The typo files exist for each class (data/lexicon-<class>-typos.json).

The lexicon files have the variants.cyrillic, variants.latin, variants.english, the transliteration, the diacritic_omission, the colloquial, the inflections.

The class table is built from the structural forms × the lexicon variants × the script × the language × the typo variants.

The class table has the script and language columns.

The class table has the Cyrillic, the Latin, the English, the diacritic omission, and the ambiguous transliteration rows.

The class table is the failing test.

The failing test is run on the current tree and fails; paste the failure output.

The class fix is implemented (the grammar, the record, the resolver, or the handler contract).

The class table passes; paste the pass output.

The full suite passes; paste the summary line.

The ledger row is updated to "class fix" with the class table rows N, rows passing N, the reported replay row M.

The report includes the 13 items in Part 7.

5.3 The operator's TUI verification
For each class, the operator runs the TUI verification:

Set markers: run the 19:22, 21:59, 22:14 replays. The reply is the comparison list for the set, not one property. Run the variants from the class table in the TUI: the Cyrillic form ("становиве"), the Latin form ("stanovive"), the English form ("these flats"), the diacritic omission (if the form has a diacritic), the ambiguous transliteration ("stanovive" with "sh" → "s" or "sh"), the colloquial form ("станови"). Each resolves to the served set.

Landmark anchors: run the 21:17 replay. The reply measures Partizanska (street) and the Catholic church (landmark). Run the landmark variants in the TUI: the Cyrillic form ("кај Католичка"), the Latin form ("kaj Katolichka"), the English form ("near the Catholic church"), the diacritic omission, the ambiguous transliteration. Each measures the landmark distance.

Answer forms: run the 19:19 replay. The reply schedules the pair. Run the answer variants ("да", "не", "само 66", "за него и за 78", "двата") in the TUI, in the Cyrillic and the Latin forms. Each resolves against the pending proposal.

Comparison requests: run the 21:59 and 22:14 replays. The reply is the comparison list for the set. Run the comparison variants in the TUI, in the Cyrillic and the Latin forms. Each serves the comparison list.

Distance mentions: run the 21:25/21:28 replay. The reply names the EB; the follow-up resolves to the EB. Run the distance variants in the TUI, in the Cyrillic and the Latin forms. Each names the EB.

Promised set: run the 21:19 replay. The reply serves the promised cards, not "Прислушувам детално." Run the promised-set variants in the TUI, in the Cyrillic and the Latin forms. Each serves the promised set.

5.4 The one-sentence standard
You name the design gap in plain language, name the class, build the class table from the structural forms × the lexicon variants × the script × the language × the typo variants, write the failing class-table test before any code, fix the class with a grammar or a record or a resolver or a handler contract so the class of bug cannot recur, and prove it with a failing-then-passing class table, an architecture question if the change is architectural, a TUI transcript, and a class fix report that names the class and the table. Tests passing without a new failing class table is not a fix. An instance fix is not a fix. A class table built from manual enumeration is not a class table; the lexicon, the script, the language, and the typo rules are the source of the variants.

Part 6: The execution order
Part A: reconstruct FIX_LEDGER.md. The operator accepts.

Part B/C, record classes first: pending proposal (Pattern 10), promised set (Pattern 11), served set (Pattern 2), served entity (Pattern 1). The record is the foundation. For each: the lexicon query, the typo generation, the class table (structural forms × lexicon variants × script × language × typo variants), the failing test, the class fix, the passing test, the suite summary, the TUI verification, the report.

Part B/C, grammar classes second: set markers (Pattern 2), landmark anchors (Pattern 12), answer forms (Pattern 10). For each: the lexicon query, the typo generation, the class table, the failing test, the class fix (the grammar, matching the Cyrillic and the Latin forms), the passing test, the TUI verification, the report.

Part B/C, handler contract classes third: comparison handler (Pattern 9), action handler set contract, distance mentions (Pattern 1 + Pattern 4). For each: the class table, the failing test, the class fix (the handler contract, matching the Cyrillic and the Latin forms), the passing test, the TUI verification, the report.

The ledger update: every row with "instance fix, class fix pending" is now "class fix." The ledger is the record.

Part 7: The report format (13 items)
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

The mechanism counter output (e.g., "set marker 'становиве' resolved to served_set [4 flats]", "set marker 'stanovive' resolved to served_set [4 flats]", "set marker 'these flats' resolved to served_set [4 flats]", "landmark 'Католичка' measured: EB 78 at 300 m", "landmark 'Katolichka' measured: EB 78 at 300 m", "pending proposal resolved: book_visit([66, 78])").

Plus: the updated ledger row (class-fix status: class fix; class table rows N; rows passing N; reported replay row M).

Part 8: What not to do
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

Part 9: The one-page checklist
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
□ The report includes the 13 items in Part 7.
□ Repeat for each class, in the order: record classes first, grammar classes second, handler contract classes third.
The honest summary
The runbook is the complete Part B/C instruction: the class table is the structural forms × the lexicon variants × the script (Cyrillic, Latin) × the language (Macedonian, English) × the typo variants (diacritic omission, ambiguous transliteration, case folding, spacing, punctuation, common misspellings, numeral forms, colloquial forms). The lexicon is the V1 sources (the 244 detectors, the street feed, the landmark feed, the 1,106 bank seeds, the AGENTS.md field phrases, the drift log, the chat_log, the test fixtures). The typo variants are the rules applied to the lexicon variants: the standard and variant transliteration, the Latin → Cyrillic direction, the diacritic omission ("ќ" → "к", "ѓ" → "г", "ѕ" → "з", "љ" → "л", "њ" → "н", "џ" → "џ", "ј" → "j"), the ambiguous transliteration ("ш" → "sh" or "s", "ч" → "ch" or "c", "ж" → "zh" or "z", "ѓ" → "gj" or "g", "ќ" → "kj" or "k", "ѕ" → "dz" or "z", "љ" → "lj" or "l", "њ" → "nj" or "n", "џ" → "dzh" or "dz"), the case folding, the spacing, the punctuation, the common misspellings, the numeral forms, the colloquial forms.

The coder writes scripts/build-lexicon.ts and scripts/generate-typos.ts, the lexicon and typo files, the class table with the script and language columns, the failing class-table test, the class fix (matching the Cyrillic and the Latin forms, the Macedonian and the English forms), and the report (13 items). The operator accepts the ledger, answers the architecture question, and runs the TUI verification (including the script and language variants). The class is closed when the class table passes and the TUI verification passes. The class table built from manual enumeration is rejected; the lexicon, the script, the language, and the typo rules are the source of the variants.

Nothing is left for the operator to specify later. The runbook has the lexicon sources, the query script, the transliteration table, the diacritic omission rules, the ambiguous transliteration rules, the lexicon file format, the typo rules, the class table format with the script and language columns, the failing test, the class fix types, the acceptance gates, the TUI verification, the report format (13 items), the execution order, the forbidden moves, and the one-page checklist. The coder executes. The operator accepts the ledger, answers the architecture question, and runs the TUI verification. The class is closed when the class table passes and the TUI verification passes.

