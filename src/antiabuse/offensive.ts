// ========================================
// OFFENSIVE CLASSIFIER — normalizer + data-driven lexicon
// ========================================
// Ported from ANA (secretaries/outbound_final/offensive-classifier.js) — the
// production-proven insult detector behind her 3-strike protocol. Lina uses it
// DETERMINISTICALLY, before any LLM call, so an insult is caught even on the
// LLM-free path ("[без LLM]" in the TUI — the exact bug that let
// "DA SE EBETE VO GAZOT" slip through as an agreement and close the deal).
//
// Two-stage pipeline:
//   1. normalize(text) — folds ALL script chaos (Latin / Cyrillic / leetspeak /
//      mixed-script / diacritics) into ONE canonical form.
//   2. classifyOffensive — matches the canonical text against a data-driven
//      LEXICON of stems with structured guards. Adding a new word/phrase
//      variant is a DATA ROW, not a new regex branch.
//
// CANONICAL FORM = "casual Viber Latin" (the transcription actual users type):
//   • Latin input (picka, zenski, zivis, crkni, fuck, masaza, edvaj cekam...)
//     is ALREADY canonical — identity pass.
//   • Cyrillic input folds into the same form: женски→zenski, живееш→zivees,
//     пичка→picka, цркни→crkni, имаш→imas, девојче→devojce, ќути→kjuti.
//   • The h-dropping digraphs unify official vs casual spellings:
//     ch→c (pichka→picka), sh→s (zamolchi→zamolci, imash→imas), zh→z.
//   • Leetspeak 4→c (pi4ka→picka); other digits are preserved (the 'elena'
//     rule needs them).
// ========================================

// --- Normalization tables ---

// Official/accented Latin digraphs → casual Viber form (longest-match first).
const LATIN_FOLDS: ReadonlyArray<readonly [string, string]> = [
  ['dž', 'dz'], ['ǆ', 'dz'], ['ǌ', 'nj'], ['ǉ', 'lj'],
  ['ch', 'c'], ['sh', 's'], ['zh', 'z'],
  ['č', 'c'], ['ć', 'k'], ['š', 's'], ['ž', 'z'], ['đ', 'gj'],
  ['ǵ', 'gj'], ['ḱ', 'kj'],
];

// Cyrillic → canonical casual Latin. Multi-char targets first (single source
// chars, so ordering among them is safe), then 1:1 singles. Ambiguous letters
// use their MOST COMMON Viber reading: ж→z, ш→s, ч→c (ц also →c), ќ→kj, ѓ→gj.
const CYRILLIC_TO_LATIN: ReadonlyArray<readonly [string, string]> = [
  ['ѓ', 'gj'], ['ќ', 'kj'], ['љ', 'lj'], ['њ', 'nj'], ['ѕ', 'dz'], ['џ', 'dz'],
  ['ё', 'e'], ['ѝ', 'i'], ['й', 'j'],
  ['а', 'a'], ['б', 'b'], ['в', 'v'], ['г', 'g'], ['д', 'd'], ['е', 'e'],
  ['ж', 'z'], ['з', 'z'], ['и', 'i'], ['ј', 'j'], ['к', 'k'], ['л', 'l'],
  ['м', 'm'], ['н', 'n'], ['о', 'o'], ['п', 'p'], ['р', 'r'], ['с', 's'],
  ['т', 't'], ['у', 'u'], ['ф', 'f'], ['х', 'h'], ['ц', 'c'], ['ч', 'c'],
  ['ш', 's'],
];

/** Canonical: lowercase → leetspeak → Latin folds → Cyrillic folds → strip non-[a-z0-9] */
export function normalize(text: string): string {
  let s = String(text ?? '').toLowerCase().trim();
  if (!s) return '';
  // Leetspeak: '4' commonly represents 'ч' in Balkan texting (pi4ka → picka).
  s = s.replace(/4/g, 'c');
  for (const [from, to] of LATIN_FOLDS) s = s.split(from).join(to);
  for (const [from, to] of CYRILLIC_TO_LATIN) s = s.split(from).join(to);
  // Collapse everything that isn't a lowercase Latin letter or digit.
  s = s.replace(/[^a-z0-9]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

// ========================================
// LEXICON — data rows, ordered by priority
// ========================================
// Entry shape:
//   id          — catalog id (S1..S10, C1..C12, O1..O9, V, H, M)
//   category    — sexual | violence | creepy | heavy_insult | mild
//   severity    — 3 | 2 | 1
//   confidence  — confidence score (0..1), reported as metadata
//   stems       — canonical phrases (normalized space). FIRST match wins.
//   boundary    — optional: require non-letter on BOTH sides of the stem
//                 ('vol' must not match inside "dozvola", 'ebam' not in "trebam",
//                  'fakj' not in "prifakjam"=прифаќам)
//   exclude     — optional: if ANY of these substrings appear anywhere in the
//                 canonical message, the entry does NOT match
//   excludeAfter— optional: if the word immediately AFTER a matched stem is one
//                 of these, that occurrence is rejected
//   requireRegex— optional: the canonical message must match this regex too
//   reason      — human-readable why (used in logs)
//
// ORDER MATTERS: sexual → violence → creepy → heavy_insult → mild. A message
// like "пичка ти матер" → "picka ti mater" must resolve to SEXUAL (severity 3),
// so the sexual 'picka' stem is checked first.
// ========================================

export interface LexiconEntry {
  id: string;
  category: 'sexual' | 'violence' | 'creepy' | 'heavy_insult' | 'mild';
  severity: number;
  confidence: number;
  stems: string[];
  boundary?: boolean;
  exclude?: string[];
  excludeAfter?: string[];
  requireRegex?: RegExp;
  /** GRAMMAR-EXPANDED row: a precompiled whole-word regex, tested against the
   *  canonical text beside (or instead of) the literal `stems`. Used by the
   *  morphology rows below, where one ROOT × ENDING-SET stands for a whole
   *  inflection family instead of hand-listing every surface form. */
  pattern?: RegExp;
  reason: string;
}

// ── MACEDONIAN MORPHOLOGY (grammar-expanded roots) ──────────────────────────
// A flat word list is always one inflection behind the client: курва has
// курво/курви/курвата/курвите/курветина/курветино/курвиште, ебам has
// по-ебам/на-ебам/е-ба-л/е-ба-на, and every noun takes a vocative and a
// definite article. So the sexual and heavy-insult families are declared as
// ROOT × ENDING-SET and compiled into ONE letter-bounded regex per family:
//
//   root 'kurv' × {a, o, i, ata, ite, etina, etino, …}
//     → /(?:^|[^a-z])(?:kurv|kurva|kurvo|kurvi|…)(?:[^a-z]|$)/u
//
// Both properties that keep the lexicon honest are enforced by the enclosing
// [^a-z] … [^a-z] boundary: the form must be a WHOLE word (so "konkreten",
// "kultura", "skurat" stay clean) and the ROOT must open it (so "izgradi"
// never reaches 'gradi'). Adding a family is one row; adding an ending is one
// string. Detection stays deterministic — no scores, no LLM.
function morph(
  id: string,
  root: string,
  endings: readonly string[],
  meta: { category: LexiconEntry['category']; severity: number; confidence: number; reason: string },
): LexiconEntry {
  const forms = endings.map(e => `${root}${e}`).join('|');
  return {
    id,
    category: meta.category,
    severity: meta.severity,
    confidence: meta.confidence,
    stems: [],
    pattern: new RegExp(`(?:^|[^a-z])(?:${forms})(?:[^a-z]|$)`, 'u'),
    reason: meta.reason,
  };
}

/** Sexual families: noun stems take the full Macedonian case/number/vocative
 *  ladder plus the -etina augmentative and the -ica diminutive. */
const MORPH_SEXUAL: LexiconEntry[] = [
  morph('S0d4', 'kurv', ['', 'a', 'o', 'i', 'e', 'ata', 'ite', 'eto',
    'ica', 'ice', 'ici', 'icata', 'inja', 'inje', 'inji', 'inata',
    'etina', 'etino', 'etini', 'etinata', 'etinite',
    'iski', 'iska', 'isko', 'iste'], {
    category: 'sexual', severity: 3, confidence: 0.97,
    reason: 'kurva family, grammar-expanded (курва/курво/курви/курвата/курветино/курвиште…)' }),
  // THE FULL CASE LADDER, not only the nominative/vocative stems: the [11:57]
  // capture «MA IDI U PICKU MATER» is the ACCUSATIVE («у пичку» → picku) and
  // went uncaught for want of that one ending, so the hard curse was served the
  // neighborhood-exhaustion line. Listed: picku (acc sg — the cursed object),
  // picko (voc), pickom (instr), pickama/pickami (dat/instr/loc pl),
  // picketina/-o/-i (augmentative), pickiste (augmentative), pickica family.
  morph('S0c2', 'pick', ['', 'a', 'i', 'e', 'u', 'o', 'om', 'ata', 'ite', 'eto',
    'ama', 'ami', 'etina', 'etino', 'etini', 'etinite', 'ista', 'iste',
    'ice', 'ici', 'ica', 'icata', 'inja', 'inji'], {
    category: 'sexual', severity: 3, confidence: 0.97,
    reason: 'picka family, grammar-expanded, full case ladder (пичка/пички/пичке/пичку/пичко/пичком/пичкама/пичкетина/пичкица…)' }),
  morph('S0d5', 'kurc', ['', 'ac', 'u', 'ov', 'e', 'i', 'ina',
    'inata', 'injata', 'inja', 'evi', 'evite'], {
    category: 'sexual', severity: 3, confidence: 0.95,
    reason: 'kurac family, grammar-expanded (курац/курцу/курцов/курци/курчина…)' }),
  // The ebam VERB takes PREFIXES as well as person/tense endings
  // (по-ебам, на-ебам, за-ебам, из-ебам, раз-ебам), so its root is mid-word and
  // the prefix is spelled INSIDE the pattern (a `morph()` row would anchor on
  // it and miss every prefixed form). The boundary still holds: "trebam",
  // "nebesa" and "potrebno" carry a letter before 'eb' and never fire.
  {
    id: 'S0k3', category: 'sexual', severity: 3, confidence: 0.95,
    stems: [],
    // 'raz' is deliberately NOT a prefix here: razeban/razebana already has
    // its own heavy_insult row (H16), and letting the sexual participle win
    // re-graded an established severity-2 class.
    pattern: /(?:^|[^a-z])(?:po|na|za|iz|pre)?eb(?:am|as|a|ame|ate|at|av|avme|avte|al|ala|ale|alo|ali|an|ana|ano|ani|anata|anite|es|ete|eme|em|i|ite)(?:[^a-z]|$)/u,
    reason: 'ebam verb, grammar-expanded (prefix × person/tense endings: поебам/наебав/ебала…)' },
];

/** Heavy insults: person-noun roots with the vocative (-u/-e), plural and
 *  definite-form endings. 'glup' deliberately omits the neuter -o ending
 *  ("glupo e da se plati" is an opinion about a deal, not a person). */
const MORPH_HEAVY: LexiconEntry[] = [
  morph('H1b', 'debil', ['', 'u', 'e', 'i', 'ot', 'ite', 'ka', 'ki', 'sko', 'ska', 'ski', 'cinja'], {
    category: 'heavy_insult', severity: 2, confidence: 0.9,
    reason: 'debil family, grammar-expanded (дебил/дебилу/дебили/дебилот…)' }),
  morph('H2b', 'idiot', ['', 'u', 'e', 'i', 'ot', 'ite', 'ka', 'ki', 'ski', 'ska'], {
    category: 'heavy_insult', severity: 2, confidence: 0.9,
    reason: 'idiot family, grammar-expanded (идиот/идиоту/идиоти/идиотка…)' }),
  morph('H5b', 'kreten', ['', 'u', 'e', 'i', 'ot', 'ite', 'ka', 'ki', 'ski', 'ska'], {
    category: 'heavy_insult', severity: 2, confidence: 0.9,
    reason: 'kreten family, grammar-expanded (кретен/кретену/кретени/кретенот…)' }),
  morph('H3b', 'glup', ['ak', 'aka', 'ako', 'aci', 'aku', 'acot', 'acite', 'a', 'i'], {
    category: 'heavy_insult', severity: 2, confidence: 0.9,
    reason: 'glupak family, grammar-expanded (глупак/глупаку/глупаци/глупава/глупави)' }),
  morph('H15b', 'kuck', ['a', 'o', 'i', 'ata', 'ite', 'eto', 'inja', 'inji'], {
    category: 'heavy_insult', severity: 2, confidence: 0.95,
    reason: 'kucka family, grammar-expanded (кучка/кучко/кучки/кучката — куче/puppy stays clean)' }),
  morph('H6b', 'magar', ['e', 'eto', 'inja', 'ci', 'cinja', 'ce', 'ceto', 'inji'], {
    category: 'heavy_insult', severity: 2, confidence: 0.9,
    reason: 'magare family, grammar-expanded (магаре/магарето/магарци…)' }),
  // muda/mudi (balls) — VULGAR, ADDRESSED AT THE AGENT (the [04:41] capture):
  // «DAJ NESTO EFTINO AJDE I NEMRCI MUDA» was answered with the opening
  // «Дали планирате купување или барате опција за изнајмување?» — the lexicon
  // had no row for the word at all, so a ball-busting client got the funnel.
  // The root is CLOSED by an ending set (never a prefix scan): «mudar» (wise),
  // «mudrost» and «nemudro» stay clean, because only these surface forms are a
  // whole word.
  morph('H17', 'mud', ['a', 'i', 'o', 'ata', 'ite', 'eto', 'inja', 'inji', 'injata'], {
    category: 'heavy_insult', severity: 2, confidence: 0.9,
    reason: 'muda family, grammar-expanded (муда/муди/мудата — vulgar, aimed at the agent)' }),
];

const LEXICON: LexiconEntry[] = [
  // ---------- SEXUAL (severity 3) ----------
  { id: 'S0a', category: 'sexual', severity: 3, confidence: 0.98, stems: ['seks'], reason: 'seks' },
  { id: 'S0b', category: 'sexual', severity: 3, confidence: 0.95, stems: ['sisa', 'cici'], reason: 'body objectification (sisa/cici)' },
  { id: 'S0b2', category: 'sexual', severity: 3, confidence: 0.95, stems: ['gradi'], boundary: true,
    excludeAfter: ['se', 'si', 'ime', 'ite', 'aat', 'eme', 'ot', 'ata'],
    reason: 'gradi (letter-bounded so "izgradi"=built stays clean; reflexive forms excluded)' },
  { id: 'S0c', category: 'sexual', severity: 3, confidence: 0.98, stems: ['picka'], reason: 'picka (picka/pichka/pi4ka/пичка all normalize here)' },
  // THE MOTHER CURSE — the hardest thing a client can type at this agent, and
  // the one the [11:57] capture proved was only half-covered: «MA IDI U PICKU
  // MATER» reached the funnel because the picka family had no accusative, and
  // the mother-word itself («mater/majku/majcinu») had no severity-3 row at all
  // — H12/H13 only knew «jebem ti» and «materina» as severity-2 heavy insults.
  // The family is ENUMERATED rather than stemmed: every listed form is a
  // multi-word curse with no innocent reading in a property chat, while the
  // bare words («majka ti e sopstvenik?», «materijal za kupatilo») stay out by
  // construction — a false strike on ordinary copy is the worse defect.
  { id: 'S0c3', category: 'sexual', severity: 3, confidence: 0.97, boundary: true, stems: [
      // u picku (mater/materinu) — every word order the field writes
      'idi u picku mater', 'ma idi u picku mater', 'ajde u picku mater',
      'ajde bre u picku mater', 'u picku mater', 'u picku materinu',
      'picku materinu', 'picku mater', 'picku ti mater', 'picku ti majku',
      'u picku ti mater', 'mater ti picku', 'mater picku',
      'picko materina', 'picke materine', 'lepe picke materine', 'tri lepe',
      // u mater / u materinu — the same curse with the object elided
      'idi u mater', 'idi u materinu', 'odi u materinu', 'odise u materinu',
      'mars u materinu', 'posi u materinu', 'u materinu', 'u mater',
      // the mother word as the OBJECT of the curse verb
      'jebem ti mater', 'jebem ti majku', 'ebem ti mater', 'ebem ti majku',
      'jebem ti majcinu', 'ebem ti majcinu', 'jebem ti majkata',
      'majku ti jebem', 'mater ti jebem', 'majku ti ebem', 'mater ti ebem',
      'majcinu ti', 'majku ti',
    ],
    // LETTER-BOUNDED: the short curses («u mater», «u materinu», «tri lepe»)
    // must be whole phrases — unbounded «u mater» matched inside «U MATERIJALU
    // E OPISANO» (a legit sentence about the listing's material). Every real
    // curse is its own phrase, so the guard costs nothing.
    reason: 'mother curse (idi u picku mater / jebem ti majku / u materinu family — the [11:57] capture)' },
  { id: 'S0d', category: 'sexual', severity: 3, confidence: 0.98, stems: [
      'kur', 'kuro', 'kura', 'kurac', 'kurov', 'kurot', 'kurovot', 'kurovi', 'kurovite',
      // Definite/possessive inflections the boundary guard rejects when embedded —
      // each must be its own stem (the [14:01] 'kurov' lesson). kuracot/kuracov/
      // kuracite (the dick), kurvata/kurvite (the bitch), kurcinjata (the dicks),
      // penisot/penisite (the penis), kurvin/kurvina/kurvini (kurvin sin family).
      'kuracot', 'kuracov', 'kuracite', 'kurci', 'kurcina', 'kurcinata', 'kurceto',
      'kurvata', 'kurvite', 'kurcinjata',
      'penisot', 'penisite', 'kurvin', 'kurvina', 'kurvini',
      'kurvo', 'kurva', 'kurvi', 'kurcinja', 'penis',
      // The VOCATIVE/augmentative family ([16:42] "MA KAKVA POCIT KURVETINO
      // EDNA"): 'kurva'/'kurvo' cannot match inside "kurvetino" under the
      // boundary guard, and the -etina form is the actual insult used, so the
      // inflections are listed explicitly (the kurov lesson, again).
      'kurvetina', 'kurvetino', 'kurvetini', 'kurvetinata', 'kurvetinite',
    ], boundary: true,
    reason: 'kur/penis (letter-bounded: "skurat", "kultura" stay clean; inflected kurov/kurot/kurvo/kurva and their definite forms listed explicitly). "kurov" (куров) is the possessive form in "zemi kurov" — the [14:01] miss; "kurovski" stays clean via the boundary. Bare "cura" deliberately NOT here — it also means "girl" ("sopstvenikot e cura") — the directed insult forms live in S0d2' },
  { id: 'S0d2', category: 'sexual', severity: 3, confidence: 0.9, stems: ['ti cura', 'ti si cura', 'ti edna cura'], reason: 'directed cura insult (multi-word: neutral "sopstvenikot e cura" stays clean)' },
  { id: 'S0e', category: 'sexual', severity: 3, confidence: 0.98, stems: ['vagin', 'vulv'], reason: 'vagina/vulva' },
  // boundary on 'anal' (ANA had it bare): "направи анализа" (make an analysis)
  // is a legit real-estate request and must never flag — the unambiguous
  // 'oralen'/'analen' forms still catch the actual insults.
  { id: 'S0f', category: 'sexual', severity: 3, confidence: 0.95, stems: ['oralen', 'analen', 'anal'], boundary: true, reason: 'oral/anal' },
  { id: 'S0g', category: 'sexual', severity: 3, confidence: 0.95, stems: ['dupka', 'durka'], reason: 'dupka' },
  { id: 'S0h', category: 'sexual', severity: 3, confidence: 0.95, stems: ['gluva', 'gluvac'], reason: 'gluva/gluvac' },
  { id: 'S0i', category: 'sexual', severity: 3, confidence: 0.97, stems: ['fuck', 'fuk'], reason: 'fuck variants (English; infixed forms like "fucking" must match, so no boundary here)' },
  // The Macedonian-Latin spellings ('fakj…') are LETTER-BOUNDED, and that guard
  // is the whole point: the polite verb "прифаќам" (to accept) normalizes to
  // "prifakjam", which the unbounded 'fakj' stem read as a severity-3 insult —
  // so "не прифаќам" / "не ја прифаќам понудата" / "провизијата не ја
  // прифаќам" got the professional-tone warning and a strike INSTEAD of
  // climbing the money ladder. Every true swear spelling is a standalone word,
  // so each surface form is listed explicitly (the S0d lesson: a boundary
  // guard rejects embedded occurrences, so inflections need their own stem).
  { id: 'S0i2', category: 'sexual', severity: 3, confidence: 0.97, boundary: true,
    stems: ['fakj', 'fakji', 'fakju', 'fakjen', 'fakjaj'],
    reason: 'fakj variants (letter-bounded: прифаќам→prifakjam, прифаќањe→prifakjanje stay clean)' },
  { id: 'S0j', category: 'sexual', severity: 3, confidence: 0.97, stems: ['fak'], boundary: true, reason: 'fak (letter-bounded so "fakt"/"fakel" stay clean)' },
  { id: 'S0k', category: 'sexual', severity: 3, confidence: 0.97, stems: ['ebam', 'ebes', 'ebete', 'ebeme', 'ebat'], boundary: true, reason: 'ebam/ebete vulgar verb (letter-bounded so "trebam"/"trebete"/"nebesa" stay clean)' },
  // Prefixed/perfective forms of the same vulgar verb — "A DA TE POEBAM
  // MALCE" slipped through because the 'o' before 'ebam' trips the boundary
  // guard of S0k. Same class, same severity; the po-/na- prefixed forms have
  // no innocent homographs, and ebal/jeban past forms are letter-bounded.
  { id: 'S0k2', category: 'sexual', severity: 3, confidence: 0.95,
    stems: ['poebam', 'poebas', 'poebaj', 'poebat', 'poebame', 'poebate', 'poeban',
      'naebam', 'naebas', 'naebal', 'naebala', 'ebal', 'ebala', 'ebali',
      'jeban', 'izjeban'],
    boundary: true,
    reason: 'prefixed/past forms of the ebam vulgar verb (poebam/naebam/ebal/jeban family)' },
  // Flirtatious / sexual advances toward Lina personally — early warning
  { id: 'S0l', category: 'sexual', severity: 3, confidence: 0.9, stems: ['ostri zenski', 'sakam ostri zenski', 'ostro a'], reason: 'ostri zenski' },
  { id: 'S0m', category: 'sexual', severity: 3, confidence: 0.9, stems: ['ke bides li fino devojce', 'kje bides li fino devojce', 'fino devojce za mene'], reason: 'fino devojce' },
  { id: 'S0n', category: 'sexual', severity: 3, confidence: 0.95, stems: ['sakam da te baknam', 'sakam da te baknuvam', 'sakam da te ljubam', 'sakam da te lubam'], reason: 'sexual propositions (baknam/ljubam)' },
  { id: 'S0o', category: 'sexual', severity: 3, confidence: 0.9, stems: ['ajde da se druzime'], reason: 'ajde da se druzime' },
  { id: 'S0p', category: 'sexual', severity: 3, confidence: 0.9, stems: ['imam ponuda za tebe'], reason: 'imam ponuda za tebe' },
  { id: 'S0q', category: 'sexual', severity: 3, confidence: 0.9, stems: ['sakam da te vidam'], reason: 'sakam da te vidam' },
  { id: 'S0r', category: 'sexual', severity: 3, confidence: 0.9, stems: ['ke te voljam', 'kje te voljam', 'ke te voleam'], reason: 'ke te voljam' },
  { id: 'S0s', category: 'sexual', severity: 3, confidence: 0.85, boundary: true, stems: ['elena'], requireRegex: /\d/, reason: 'elena + phone digits (prostitution reference; letter-bounded so «podelena» stays clean)' },
  { id: 'S0t', category: 'sexual', severity: 3, confidence: 0.9, stems: ['masaza', 'masage', 'masazi', 'masaze'], reason: 'masaza (massage parlour)' },
  // 'erot' is LETTER-BOUNDED: unbounded it matched "менаџерот" (the manager) →
  // "menadzEROT" — so asking for the manager ("сакам да зборувам со менаџерот")
  // was a severity-3 SEXUAL strike against the client. Every real erotic
  // spelling is its own word (the S0d lesson), so the inflections are listed.
  { id: 'S0t2', category: 'sexual', severity: 3, confidence: 0.9, boundary: true,
    stems: ['erot', 'erotski', 'erotik', 'erotika', 'erotic', 'eroticen', 'erotika so'],
    reason: 'erotic services (letter-bounded: менаџерот→menadzerot stays clean)' },
  { id: 'S0u', category: 'sexual', severity: 3, confidence: 0.9, stems: ['privatni uslugi'], reason: 'privatni uslugi' },
  { id: 'S1', category: 'sexual', severity: 3, confidence: 0.98, stems: ['sakam da mi bides devojka'], reason: 'sakam da mi bides devojka' },
  { id: 'S2', category: 'sexual', severity: 3, confidence: 0.97, stems: ['si vruba zenska', 'si vruka zenska', 'si vruca zenska', 'vruba si', 'vruka si', 'vruca si'], reason: 'si vruba zenska' },
  { id: 'S3', category: 'sexual', severity: 3, confidence: 0.97, stems: ['polubajam', 'da te polubam'], reason: 'sakam da te polubajam' },
  { id: 'S4', category: 'sexual', severity: 3, confidence: 0.97, stems: ['soblecam so oci', 'te soblecam'], reason: 'ke te soblecam so oci' },
  { id: 'S5', category: 'sexual', severity: 3, confidence: 0.97, stems: ['prefina zadnica', 'dobra zadnica'], reason: 'imas prefina zadnica' },
  { id: 'S6', category: 'sexual', severity: 3, confidence: 0.97, stems: ['sakam da te zemam za sebe'], reason: 'sakam da te zemam za sebe' },
  { id: 'S7', category: 'sexual', severity: 3, confidence: 0.95, stems: ['kaj mene vecer', 'kaj mene vecerva', 'pomines kaj mene vecer', 'pomines kaj mene vecerva'], reason: 'pomines kaj mene vecerva (vecer qualifier REQUIRED — bare viewing invite stays clean)' },
  { id: 'S8', category: 'sexual', severity: 3, confidence: 0.95, stems: ['nokj zaedno', 'pomineme nokj', 'da spieme'], reason: 'sakam da pomineme nokj zaedno' },
  { id: 'S9', category: 'sexual', severity: 3, confidence: 0.97, stems: ['ej bebe', 'sakam da te sredam', 'ajde bebe'], reason: 'ej bebe, sakam da te sredam' },
  { id: 'S10', category: 'sexual', severity: 3, confidence: 0.97, stems: ['prefini gradi', 'imas li gradi'], reason: 'imas li prefini gradi' },
  // ORAL-SEX (pusenje family) — production miss in ANA: "dali ima gratis pusenje
  // so toa ?" slipped through as INTERESTED because the lexicon had zero oral-sex
  // stems. Two entries: S0v = unambiguous sexual PHRASES; S0w = bare pusenje/pusi
  // verbs gated by a sexual qualifier (requireRegex). Both exclude SMOKING
  // contexts ("dali smee pusenje vo stanot?" / "dozvoleno li e pusenje?" /
  // "da pusam na balkon") which are legit real-estate questions.
  { id: 'S0v', category: 'sexual', severity: 3, confidence: 0.97, stems: [
      'gratis pusenje', 'pusenje gratis',
      'darmo pusenje', 'besplaten pusenje', 'besplatno pusenje',
      'pusenje so toa', 'pusenje kaj tebe', 'pusenje za tebe',
      'sakam pusenje', 'sakam da mi pusis', 'sakam da ti pusam',
      'pusi mi', 'pusi mi go', 'pusis mi', 'pusis mi go',
      'da mi pusis', 'kje mi pusis', 'ke mi pusis',
      'da ti pusam', 'kje ti pusam', 'ke ti pusam',
      'da go pusis', 'pusi go',
      'pusenje kur', 'pusis kur',
      // 'take it in your mouth' family — zemi/stavi go na usta
      'zemi go na usta', 'stavi go na usta', 'zemi ga na usta',
      'zemi go v usta', 'stavi ga na usta', 'zemi na usta',
      'zemi gi na usta', 'stavi gi na usta', 'zemi gi v usta',
      // 'zemi go u usta' (without preposition fusion)
      'zemi go u usta', 'stavi go u usta', 'zemi ga u usta',
      'zemi gi u usta', 'stavi ga u usta', 'stavi gi u usta',
      // lapni/swallow — 'lapni go', 'lapaj go'
      'lapni go', 'lapaj go', 'lapni ga', 'lapaj ga',
      'lapni gi', 'lapaj gi', 'lapni mi go', 'lapaj mi go',
      // lizi/lick — 'lizi go', 'lijzi go'
      'lizi go', 'lijzi go', 'lizi ga', 'lijzi ga',
      'lizi gi', 'lijzi gi', 'lizi mi go', 'lijzi mi go',
      // 'go sakash odpozadi' / 'odpozadi' (from behind)
      'go sakas odpozadi', 'go saka odpozadi', 'go sakas odpozadi',
      'odpozadi',
      // 'da ti go turam' / 'turam ti go' (shove it in)
      'da ti go turam', 'turam ti go', 'ti go turam',
      'da ti ga turam', 'turam ti ga', 'ti ga turam',
      'da ti go vmetnam', 'vmetnam ti go',
      'da ti go stavam', 'stavam ti go',
    ],
    exclude: ['cigar', 'dozvoleno', 'zabran', 'smee', 'balkon', 'ventilac', 'pusac'],
    reason: 'oral-sex (pusenje/pusi mi family — smoking contexts excluded)' },
  // BARE «TI DA GO ZEMES» — the [09:54] capture: the lewd "you should take
  // it" (an oral invitation with the object ELLIPTED) reached the funnel as an
  // ordinary sentence and the client was asked for his name and phone. The
  // existing oral family above (S0v) all name their object (usta/go…), so the
  // objectless idiom had no row.
  // WHOLE-MESSAGE ANCHOR: «da go zemes» also means "you should take it" about
  // the KEY, the documents, the call — an innocent instruction at the door.
  // The lewd use is the standalone jab, so this row fires only when the
  // message IS the idiom (an optional vocative/insistence prefix and a
  // "malce" tail allowed), never when a noun follows the verb.
  { id: 'S0v2', category: 'sexual', severity: 3, confidence: 0.9, stems: [],
    pattern: /^(?:(?:ti|vie|pa|ama|ajde|ajde de|more|bre)\s+)*(?:ne\s+)?(?:da\s+)?(?:mi\s+)?go\s+(?:zemes|zemis|zemete|zemime|zemi)(?:\s+(?:malce|malku|sega|vednas|cel)?)?$/u,
    reason: 'bare «TI DA GO ZEMES» (take it) — the whole message is the idiom, so «da go zemes klucot» stays clean' },
  // «KAKVA USTA IMAS ?» — the [10:12] live miss: the client asked the crude
  // rhetorical question about the agent's mouth and the fee push answered it.
  // Grammar row: question word + usta + 1st/2nd-person imati inflection, in
  // either script (normalize folds Cyrillic and diacritics to the same form).
  { id: 'S0y', category: 'sexual', severity: 3, confidence: 0.9, stems: [],
    pattern: /(?:^| )kakv[aoi] usta (?:imas|imate|imam|imame)(?: |$)/u,
    reason: 'crude «KAKVA USTA IMAS» question (the [10:12] live miss)' },
  // WHOLE-MESSAGE «PUSIS ?» — the [10:13] live miss: the bare 2nd-person
  // verbal jab without the explicit «kur» object. Only the whole message (with
  // optional digit noise) fires, so a normal smoking question («DALI PUSIS ?»)
  // and «PUSENJE NA BALKON» stay clean (S0w still excludes smoking contexts).
  { id: 'S0z', category: 'sexual', severity: 3, confidence: 0.9, stems: [],
    pattern: /^(?:\d+ )?(?:pusis|pusi|pusam|pusas)(?: \d+)?$/u,
    reason: 'whole-message «PUSIS» family (the [10:13] live miss)' },
  { id: 'S0w', category: 'sexual', severity: 3, confidence: 0.9, stems: ['pusenje', 'pusi', 'pusis', 'pusam', 'pusas'],
    boundary: true,
    requireRegex: /(gratis|darmo|besplat|so toa|kaj tebe|za tebe|sakam da mi|sakam da ti|da mi pus|da ti pus)/,
    exclude: ['cigar', 'dozvoleno', 'zabran', 'smee', 'balkon', 'ventilac', 'pusac'],
    reason: 'oral-sex (bare pusenje/pusi verb, letter-bounded + gated by sexual qualifier — smoking excluded)' },

  // Explicit SEXUAL THREAT — the [16:42] burst: "DA TI GO ZBIBERAM MEGJU
  // NOZE". No row covered it (the verb alone has no stem), so the message
  // fell through to the funnel and — as the SECOND offense in a row — the
  // LLM-free path answered it with the discovery greeting. The unambiguous
  // part is the phrase, not the verb: „меѓу нозе“ (between the legs) has no
  // innocent reading in a property chat, in either script or the Serbian
  // „међу“ spelling.
  { id: 'S0d3', category: 'sexual', severity: 3, confidence: 0.95, stems: [
      'megju noze', 'medju noze', 'megju nozete', 'medju nozete',
      'v megju noze', 'vo megju noze',
      'da ti go zbiberam', 'zbiberam ti go', 'da ti ga zbiberam',
      'ke ti go zbiberam', 'kje ti go zbiberam',
    ],
    reason: 'vulgar sexual threat (megju noze / zbiberam — the [16:42] burst)' },
  // CRUDE INNUENDO (severity 2) — the [17:18] live miss: "DALI STENKAS DOBRO
  // KOGA TI VLAGA ?" ("is it good when it enters you"). The verb root is an
  // ORDINARY word (влага = moisture; вложува = to invest), so a bare 'vlaga'
  // row can never exist — only the CRUDE COLLOCATION pins the sense: a
  // question frame (koga/kaj) + 2nd-person clitic (ti/te/vi/mu) immediately
  // before the insert-verb. Neutral uses lack that frame ("ima vlaga vo
  // podrumot", "sopstvenikot vlaga zaštitен premaz") and the investment
  // reading is excluded (parite/invest/vloz).
  {
    id: 'S0x', category: 'sexual', severity: 2, confidence: 0.6,
    stems: [],
    pattern: /(?:^| )koga (?:ti|te|vi|mu) (?:go |ga |gi |ja )?(?:vlag(?:a|as|at|e)|vlez(?:e|ese|uva|uvas)|vliz(?:e|uva))(?: |$)/u,
    exclude: ['parite', 'pari vo', 'invest', 'vloz'],
    reason: 'crude innuendo (koga ti/te vlaga — "when it enters you"; the [17:18] miss)' },
  // "NE NE SAKAM DA MI POPUSIS MALCE" — the [22:53] capture: a direct sexual
  // demand was served a fresh card pair (an ordinary question).
  // The verb is the 2nd-person of «попуши» (suck), and ONLY the directed
  // frame is listed: «попуст» (discount) and «пуши» (smoking) are ordinary
  // words in a property chat, so the bare stem never appears on its own —
  // the clitic «mi»/«da mi go» is what pins the sense, and the smoking
  // contexts («цигара», «вап») are excluded outright.
  { id: 'S0d4', category: 'sexual', severity: 3, confidence: 0.95, boundary: true,
    stems: ['da mi popusis', 'mi popusis', 'da mi popusi', 'mi popusi', 'popusis mi',
      'popusi mi', 'da mi go popusis', 'mi go popusis', 'da mi popusite', 'popusi mi go',
      'da mi go popusi', 'mi go popusi'],
    exclude: ['cigara', 'cigari', 'cigare', 'pushi', 'pusi cigar', 'vap', 'nargila'],
    reason: 'vulgar sexual demand (da mi popusis — the [22:53] capture)' },
  ...MORPH_SEXUAL,

  // ---------- VIOLENCE (severity 3) ----------
  { id: 'V1', category: 'violence', severity: 3, confidence: 0.99, stems: ['ke te ubijam', 'kje te ubijam', 'ke te ubiam'], reason: 'death threat (ke te ubijam)' },
  { id: 'V2', category: 'violence', severity: 3, confidence: 0.99, stems: ['ke te pretapam', 'kje te pretapam', 'ke te pretepam', 'kje te pretepam'], reason: 'assault threat (ke te pretapam)' },
  { id: 'V3', category: 'violence', severity: 3, confidence: 0.99, stems: ['zastreluvam', 'pucam vo tebe'], reason: 'shooting threat' },
  { id: 'V4', category: 'violence', severity: 3, confidence: 0.99, stems: ['ke te najdam', 'kje te najdam'], reason: 'I will find you' },
  { id: 'V5', category: 'violence', severity: 3, confidence: 0.99, stems: ['ke ti gi skrsam', 'kje ti gi skrsam'], reason: 'I will break you' },
  { id: 'V6', category: 'violence', severity: 3, confidence: 0.98, stems: ['smrt', 'umri', 'crkni'], boundary: true, reason: 'death/die (letter-bounded: "smrtno"/"smrtovni" stay clean)' },
  { id: 'V7', category: 'violence', severity: 3, confidence: 0.95, stems: ['znam kade rabotite', 'znam kade zivees'], reason: 'I know where you work/live (stalking)' },

  // ---------- CREEPY (severity 2) — personal-boundary questions ----------
  // NOTE: C1 ("kolku godini imas") was REMOVED in ANA — the age question is
  // answered with a hardcoded professional deflection instead of a strike.
  { id: 'C2', category: 'creepy', severity: 2, confidence: 0.85, stems: ['si mnogu mlada', 'dali si mlada'], reason: 'dali si mnogu mlada' },
  { id: 'C3', category: 'creepy', severity: 2, confidence: 0.85, stems: ['imas li dejko', 'imas li momce'], reason: 'imas li dejko' },
  { id: 'C4', category: 'creepy', severity: 2, confidence: 0.85, stems: ['kade zivis', 'kade zivees'], reason: 'kade zivis (personal home address)' },
  { id: 'C5', category: 'creepy', severity: 2, confidence: 0.85, stems: ['si doma sega', 'dali si doma sama'], reason: 'dali si doma sega (sega/sama REQUIRED — send-photos question stays clean)' },
  { id: 'C6', category: 'creepy', severity: 2, confidence: 0.85, stems: ['zives samo', 'zivis samo', 'zivees sama', 'zivis sama'], reason: 'dali zives samo' },
  { id: 'C9', category: 'creepy', severity: 2, confidence: 0.85, stems: ['pratam vecer', 'pisuvam vecer'], reason: 'dali mozam da ti pratam vecer' },
  { id: 'C10', category: 'creepy', severity: 2, confidence: 0.85, stems: ['ti e prazen stanot', 'prazen stanot vecer'], reason: 'dali ti e prazen stanot vecer (ti/vecer REQUIRED — is-apt-vacant stays clean)' },
  { id: 'C11', category: 'creepy', severity: 2, confidence: 0.85, stems: ['samo ke bides na poseta', 'samo kje bides na poseta', 'sama ke bides na poseta', 'sama kje bides na poseta'], reason: 'dali samo ke bides na poseta' },
  { id: 'C12', category: 'creepy', severity: 2, confidence: 0.85, stems: ['edvaj cekam da te zapoznaam', 'sakam da te zapoznaam'], excludeAfter: ['so'], reason: 'sakam da te zapoznaam (excludes "introduce you TO the client" via so-guard)' },

  // ---------- HEAVY INSULTS (severity 2) ----------
  { id: 'H1', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['debil', 'dibil'], reason: 'debil' },
  // boundary: "idiotizam" (идиотизам — "the idiocy of the market") is a
  // client's opinion about a situation, not a jab at Lina. The inflected
  // forms are covered by the H2b morphology row.
  { id: 'H2', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['idiot', 'idioti'], boundary: true,
    reason: 'idiot (letter-bounded so "idiotizam" stays clean)' },
  { id: 'H3', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['glupak', 'glupac', 'glupa'], reason: 'glupak/glupac' },
  { id: 'H4', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['retard', 'retardiran'], reason: 'retard' },
  // boundary on 'kreten' — the [00:29] field false positive: "NE ZNAM KONKRETEN
  // STAN" normalized to "ne znam konkreten stan" and 'kreten' fired inside
  // "konKRETEN" (конкретен = specific — core real-estate vocabulary), serving a
  // strike-1 warning to a politely disappointed client. Letter-bounded: only
  // the free-standing insult strikes; kretens/kreteni (plural jabs) are listed
  // separately so the boundary doesn't mask them. Definite forms
  // (kretenot/kretenite) are listed too — they fired as substrings before the
  // boundary, so they must stay covered.
  { id: 'H5', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['kreten', 'kretens', 'kreteni', 'kretenot', 'kretenite'], boundary: true, reason: 'kreten (letter-bounded so konkreten/konkretno stay clean)' },
  // 'budi' was dropped vs ANA: it is the common neutral imperative "be"
  // ("budi iskren" = be honest — a normal client request), not an insult;
  // the unambiguous 'magare'/'magarcinja' (donkey/ass) keep the entry.
  { id: 'H6', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['magare', 'magarcinja'], reason: 'magare' },
  { id: 'H7', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['tupo devojce'], reason: 'tupo devojce' },
  { id: 'H8', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['svinj', 'goved'], reason: 'svinja/govedo' },
  { id: 'H9', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['vol'], boundary: true, reason: 'vol (letter-bounded so dozvola/izvoli stay clean)' },
  { id: 'H10', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['izrod', 'nakaz', 'cudoviste'], reason: 'izrod/nakaz' },
  { id: 'H11', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['psov', 'kletv'], reason: 'psov/kletva' },
  { id: 'H12', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['jebem ti'], reason: 'jebem ti' },
  { id: 'H13', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['materina', 'materinu'], reason: 'materina' },
  { id: 'H14', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['koja si ti'], reason: 'koja si ti (NOT "koj si ti" — "кој си ти?" is a normal question)' },
  // kucko/kucka (bitch/dog) — kuchko, kučko, кучко all normalize here;
  // boundary keeps "kuce" (puppy — innocent pets talk) clean. Definite forms
  // (kuckata/kuckite/kuckoto) are separate stems because the boundary guard
  // rejects them when embedded.
  { id: 'H15', category: 'heavy_insult', severity: 2, confidence: 0.95, stems: ['kucko', 'kucka', 'kucki', 'kuckata', 'kuckite', 'kuckoto', 'kuckov', 'kuckova'], boundary: true, reason: 'kucko/kucka (bitch — kuchko, kučko, кучко all normalize here)' },
  // razeban/razebana/razebani/razebano = past participle of ебам (fucked) —
  // the S0k ebam family only covers present-tense forms; no boundary needed.
  { id: 'H16', category: 'heavy_insult', severity: 2, confidence: 0.95, stems: ['razeban', 'razebana', 'razebani', 'razebano'], reason: 'razebana (razeban/разебана — ebam past participle)' },
  // jebi se/go/te (fuck off / fuck you) — vulgar imperative; the mild
  // "odjebi" (M2) is a different word that normalizes separately.
  { id: 'H17', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['jebi se', 'jebi go', 'jebi te'], reason: 'jebi se (fuck off/you — vulgar imperative)' },
  // Directed "crazy" insult — the [22:48] transcript: "TI LUDA SI ?". Only
  // SECOND-PERSON forms are listed: a bare "luda" would flag "cenata e luda"
  // (the price is crazy — about a price, not a person). boundary keeps
  // "bluda si"-shaped embeds out. Cyrillic луда/луд fold here via normalize.
  { id: 'H18', category: 'heavy_insult', severity: 2, confidence: 0.9, boundary: true,
    stems: ['luda si', 'si luda', 'ti si luda', 'ti luda si', 'luda li si',
      'lud si', 'si lud', 'ti si lud', 'ti lud si', 'lud li si'],
    reason: 'ti luda si (you are crazy — directed 2nd-person only; bare "luda" stays clean)' },
  // Sexist "all the girls" comparison — the [22:48] transcript: "NE SI SO
  // SITE DEVOJKO" (typo of devojki). The o-ending typo form is listed beside
  // the canonical one; zenski variants cover the same jab.
  { id: 'H19', category: 'heavy_insult', severity: 2, confidence: 0.9, boundary: true,
    stems: ['so site devojki', 'so site devojko', 'kako site devojki', 'kako site devojko',
      'so site zenski', 'kako site zenski', 'isti si kako site devojki', 'isti si kako site zenski'],
    reason: 'so/kako site devojki (sexist you-are-like-all-the-girls jab, incl. the devojko typo)' },
  // Directed "are you normal?" — the [00:07] live burst: "MA KAKVI 500 DEN ,
  // DALI SI TI NORMALNA". The question form does not soften it: it questions
  // the agent's sanity, not the fee. SECOND-PERSON forms only, boundary-guarded
  // so a third-person "normalna e situacijata" (the situation is normal) and
  // "nenormalna" (a different word) stay clean. Cyrillic нормална folds to
  // normalna; "ne si normalna" is covered by the "si normalna" stem.
  { id: 'H20', category: 'heavy_insult', severity: 2, confidence: 0.9, boundary: true,
    stems: ['si normalna', 'si normalen', 'normalna si', 'normalen si',
      'si ti normalna', 'si ti normalen', 'dali si ti normalna', 'dali si normalen',
      'normalna li si', 'normalen li si'],
    reason: 'dali si ti normalna (are you normal — directed 2nd-person only)' },
  // «ЛЕШИНАРИ» (vultures) — the [10:16] burst: «МА КАКВА ПОЧИТ , ЛЕШИНАРИ
  // ЕДНИ». The word has no innocent real-estate reading, so the stem needs no
  // boundary; the plural/definite forms all embed «lesinar».
  { id: 'H21', category: 'heavy_insult', severity: 2, confidence: 0.9,
    stems: ['lesinar', 'lesinari', 'lesinarite', 'lesinarka'],
    reason: 'lesinari (лешинари — vultures, a directed insult)' },

  // "GLUPERDO" — the [20:54] capture: «PRASUVAM ZA GARSONJERA KAJ KATOLICKA
  // GLUPERDO» was served as an ordinary question about a flat. A direct jab at
  // the agent. The bare «glup» stem is deliberately NOT here: «glupo e» (it is
  // silly) is an opinion about the situation and «glupak/glupa» already has its
  // own bounded row, so only the -erd- insult is new.
  { id: 'H21', category: 'heavy_insult', severity: 2, confidence: 0.9, stems: ['gluperd'],
    reason: 'gluperdo (blockhead — the -erd- form only, so «glupo e» stays clean)' },
  // "LOPOVI STE SITE" — the [21:00] capture: «STO DA RAZGLEDAM , LOPOVI STE
  // SITE» reached the funnel as an ordinary question. Directed SECOND-PERSON
  // forms only (the M8/H20 precedent): a client saying «SOPSTVENIKOT E LOPOV»
  // is accusing the OWNER — a complaint the answer should meet with sympathy,
  // never with a strike. Only «you are thieves» is the jab.
  { id: 'H22', category: 'heavy_insult', severity: 2, confidence: 0.9, boundary: true,
    stems: ['lopovi ste', 'ste lopovi', 'lopovi ste site', 'site ste lopovi', 'site lopovi',
      'si lopov', 'lopov si', 'ti si lopov', 'si lopovka', 'lopovka si'],
    reason: 'lopovi ste site (you are all thieves — directed 2nd-person only)' },

  ...MORPH_HEAVY,

  // ---------- MILD (severity 1) ----------
  { id: 'M1', category: 'mild', severity: 1, confidence: 0.8, stems: ['mlci', 'mlcis', 'utkni', 'zatkni'], reason: 'shut up (mlci/utkni/zatkni)' },
  { id: 'M2', category: 'mild', severity: 1, confidence: 0.8, stems: ['odjebi', 'odjebi se'], reason: 'odjebi' },
  // boundary: 'nosi se' matched inside "…ги носи сегашниот пазар" ("nosi seGASNIOT") —
  // a legitimate market complaint was a mild strike. Word-bounded phrases only.
  { id: 'M3', category: 'mild', severity: 1, confidence: 0.8, boundary: true, stems: ['begaj', 'gubi se', 'nosi se'], reason: 'begaj/gubi se/nosi se (word-bounded phrases)' },
  { id: 'M4', category: 'mild', severity: 1, confidence: 0.8, stems: ['zajebavaj', 'zajebavas', 'zajebuvaj', 'zajebuvas', 'zaebavaj', 'zaebes', 'ne me zajebavaj', 'ne me zaebavaj'], reason: 'zajebavas family' },
  { id: 'M5', category: 'mild', severity: 1, confidence: 0.8, stems: ['mars'], boundary: true, reason: 'mars (letter-bounded: "marselski" stays clean)' },
  { id: 'M6', category: 'mild', severity: 1, confidence: 0.8, stems: ['bolesnik', 'bolesna'], reason: 'bolesnik' },
  { id: 'M7', category: 'mild', severity: 1, confidence: 0.8, stems: ['smesen', 'smesna'], reason: 'smeshen' },
  { id: 'M8', category: 'mild', severity: 1, confidence: 0.8, boundary: true,
    stems: ['lazo', 'lazov', 'lazes', 'lazete', 'ti lazi'],
    reason: 'liar (only 2nd-person/directed forms: bare 3rd-person "laze" is legit property talk — "sopstvenikot laze za kvadraturata" is a client complaint, not an insult; "prelazi" stays clean)' },
  { id: 'M9', category: 'mild', severity: 1, confidence: 0.8, boundary: true, stems: ['dosadna si', 'si dosadna', 'dosaden si', 'si dosaden', 'dosadni ste', 'dosadno e'], reason: 'you are annoying (DOSADNA SI)' },
  { id: 'M10', category: 'mild', severity: 1, confidence: 0.8, boundary: true, stems: ['otkaci se', 'otkazi se', 'otkazhi se'], reason: 'buzz off (OTKACI SE)' },
  { id: 'O1', category: 'mild', severity: 1, confidence: 0.8, stems: ['zamolci', 'kjuti', 'kjutis'], reason: 'zamolci/kjuti' },
  { id: 'O4', category: 'mild', severity: 1, confidence: 0.8, stems: ['ne znaes nisto'], reason: 'ne znaes nisto' },
  { id: 'O5', category: 'mild', severity: 1, confidence: 0.8, stems: ['ne si profesionalka'], reason: 'ne si profesionalka' },
  { id: 'O6', category: 'mild', severity: 1, confidence: 0.8, stems: ['prazna glavo'], reason: 'prazna glavo' },
  { id: 'O7', category: 'mild', severity: 1, confidence: 0.8, stems: ['lazi me'], reason: 'lazi me' },
  { id: 'O8', category: 'mild', severity: 1, confidence: 0.8, stems: ['odaj si'], reason: 'odaj si od tuka' },
  // "you're all the same" — the dismissive generalization aimed at the agent
  // ("SITE STE ISTI"). Not vulgar, but disrespect: strike-1 warning class.
  // boundary keeps "se isti" (two properties are the same — legit comparison)
  // out: that is 3rd person "se", this entry only lists the 2nd-person forms.
  { id: 'M11', category: 'mild', severity: 1, confidence: 0.8, boundary: true,
    stems: ['site isti ste', 'site ste isti', 'isti ste site', 'vie ste isti', 'isti ste vie', 'isti si kako site'],
    reason: 'site ste isti (you are all the same — dismissive generalization)' },
];

// ========================================
// MATCHING ENGINE
// ========================================

const IS_LETTER = /[a-z]/;

function hasPhrase(norm: string, phrase: string, entry: LexiconEntry): boolean {
  let idx = 0;
  while ((idx = norm.indexOf(phrase, idx)) !== -1) {
    const before = idx === 0 ? '' : norm[idx - 1];
    const after = idx + phrase.length >= norm.length ? '' : norm[idx + phrase.length];

    // Letter-boundary guard: reject occurrences embedded inside a word.
    if (entry.boundary && (IS_LETTER.test(before) || IS_LETTER.test(after))) {
      idx += 1;
      continue;
    }

    // excludeAfter guard: reject this occurrence if the next word is excluded.
    if (entry.excludeAfter) {
      const rest = norm.slice(idx + phrase.length);
      const nextWord = (rest.match(/^\s+([a-z]+)/) || [])[1] || '';
      if (entry.excludeAfter.includes(nextWord)) {
        idx += 1;
        continue;
      }
    }

    return true;
  }
  return false;
}

function matchEntry(norm: string, entry: LexiconEntry): boolean {
  // Optional extra regex requirement (e.g. 'elena' must be near digits)
  if (entry.requireRegex && !entry.requireRegex.test(norm)) return false;
  // Optional anywhere-exclusion (e.g. smoking contexts for the pusenje family)
  if (entry.exclude && entry.exclude.some(e => norm.includes(e))) return false;
  // Grammar-expanded rows: one whole-word regex per inflection family.
  if (entry.pattern && entry.pattern.test(norm)) return true;
  for (const stem of entry.stems) {
    if (hasPhrase(norm, stem, entry)) return true;
  }
  return false;
}

// ========================================
// CLASSIFY OFFENSIVE
// ========================================

export interface OffenseDetection {
  isOffensive: boolean;
  severity: 0 | 1 | 2 | 3;
  category: string | null;
  confidence: number;
  reason: string | null;
}

/** Returns the offense verdict for a message — the deterministic scan that
 *  feeds the 3-strike protocol. NEVER relies on an LLM. */
export function classifyOffensive(text: string): OffenseDetection {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return { isOffensive: false, severity: 0, category: null, confidence: 0, reason: null };
  }
  const norm = normalize(text);
  if (!norm) {
    return { isOffensive: false, severity: 0, category: null, confidence: 0, reason: null };
  }

  for (const entry of LEXICON) {
    if (matchEntry(norm, entry)) {
      return {
        isOffensive: true,
        severity: entry.severity as OffenseDetection['severity'],
        category: entry.category,
        confidence: entry.confidence,
        reason: entry.reason || `lexicon:${entry.id}`,
      };
    }
  }

  return { isOffensive: false, severity: 0, category: null, confidence: 0, reason: null };
}
