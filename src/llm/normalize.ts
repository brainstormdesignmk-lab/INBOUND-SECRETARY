// Input normalizer — transliterates Macedonian Latin into Cyrillic.
//
// WHY: every concept in deterministic.ts exists twice (Cyrillic + Latin
// alternations across ~40 regexes). That duplication already produced a real
// production bug (менаџер misspelled inside an alternation — invisible until
// a generated matrix test caught it). Normalizing input to ONE canonical
// script means every future regex is written once, in Cyrillic, and the
// entire homoglyph-typo class disappears structurally.
//
// USAGE CONTRACT (important):
//   - normalizeMc() LOWERCASES and returns the Cyrillic-canonical form.
//   - Detectors use it as a SECOND CHANCE: `re.test(text) || re.test(normalizeMc(text))`.
//     Raw text keeps priority so place-name extraction ("helen doron") stays in
//     the client's original script — landmark matching compares against POI
//     names that are often Latin-scripted.
//   - Never feed normalized text into EB-number parsing or reply strings:
//     "EB 78" would become "еб 78".

// Longest-match-first digraphs (ASCII typings users actually send).
const DIGRAPHS: Array<[string, string]> = [
  ['dzh', 'џ'], ['dž', 'џ'],
  ['gj', 'ѓ'], ['dj', 'ѓ'],
  ['kj', 'ќ'],
  // «ck» IS NOT A ќ DIGRAPH — deliberately: Macedonian Latin types ќ as kj AND
  // as a bare к (KATOLICKA, the town's own landmark, is ц+к, not ќ+к). Folding
  // ck→ќ turned every «katolicka» into «католиќка» and lost the place; the ONE
  // lexeme that needs the other reading (плаќа → «placka/plackam») carries its
  // own alias in NAG_PAY_STEM_RE, where the neighbourhood cannot be hit.
  ['lj', 'љ'], ['nj', 'њ'],
  ['zh', 'ж'], ['sh', 'ш'], ['ch', 'ч'],
];

const SINGLES: Record<string, string> = {
  a: 'а', b: 'б', c: 'ц', d: 'д', e: 'е', f: 'ф', g: 'г',
  h: 'х', i: 'и', j: 'ј', k: 'к', l: 'л', m: 'м', n: 'н',
  o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в',
  z: 'з',
  // Precomposed Latin diacritics → their Macedonian letters
  č: 'ч', ć: 'ќ', š: 'ш', ž: 'ж', đ: 'ѓ', ǵ: 'ѓ', ѐ: 'ѐ',
};

const MAX_DIGRAPH = Math.max(...DIGRAPHS.map(([k]) => k.length));

/**
 * Lowercase + transliterate any Macedonian-Latin text to Cyrillic.
 * Non-letter characters (digits, punctuation, emoji) pass through untouched;
 * unknown letters (q, w, x, y) are preserved verbatim.
 *
 * MEMOIZED at the exported boundary (see normalizeMc below). The detector
 * stack folds the SAME message dozens of times per turn — every `matchesBoth`
 * regex and every `extFires` family folds it again; the profiler showed ~5 000
 * folds per turn and ~50% of a test file's CPU. Caching a pure function is
 * behavior-preserving, and doing it HERE means the generated detector-ext
 * table (which must not be hand-edited) benefits without a single edit there.
 */
function normalizeMcRaw(text: string): string {
  const lower = text.toLowerCase().replace(/x/g, 'кс');
  let out = '';
  let i = 0;
  while (i < lower.length) {
    // Greedy digraph match first (dzh > zh; gj > g; ...)
    let matched = false;
    for (let len = Math.min(MAX_DIGRAPH, lower.length - i); len >= 2; len--) {
      const seg = lower.slice(i, i + len);
      const hit = DIGRAPHS.find(([k]) => k === seg);
      if (hit) {
        out += hit[1];
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const ch = lower[i];
    out += SINGLES[ch] ?? ch;
    i++;
  }
  return out;
}

const NORM_CACHE = new Map<string, string>();
const NORM_CACHE_MAX = 512;

/** The public fold: same output as normalizeMcRaw, memoized by input string.
 *  Long blobs are not cached (rare, and they would evict the hot entries). */
/**
 * THE OBSERVED TYPO FOLD — one shared reader for slips already seen in the
 * field, before any detector's regex runs. The same word in Cyrillic, Latin,
 * mixed case or inside a fused phrase lands on the canonical spelling:
 *   продаца / prodaca (sale verb, ц for в) → продава / prodava
 *   cate (where word, c for k) → kade
 * The fold is intentional word-level (not a general fuzzy rewrite): short
 * function words are never guessed, and the canonical detectors below still
 * decide the lane. Both spellings of the sale verb and the where word are
 * then seen by EVERY regex, Cyrillic and Latin alike.
 */
export function foldKnownTypos(text: string): string {
  // Case-preserving map for a same-length whole-token fold.
  const mapCase = (m: string, target: string): string =>
    [...target].map((ch, i) => {
      const src = m[i] ?? '';
      return src && src === src.toUpperCase() && src !== src.toLowerCase()
        ? ch.toUpperCase()
        : ch;
    }).join('');
  return String(text ?? '')
    .replace(/(?<![\p{L}])продац(?=[а-џ])/giu, 'продав')
    .replace(/(?<![\p{L}])prodac(?=[a-z])/giu, 'prodav')
    .replace(/(?<![\p{L}])cate(?![\p{L}])/giu, 'kade')
    // The same «where» slip written in Cyrillic (generated latin_to_cyrillic
    // row «цате» from «cate»): ц for к in the short function word only.
    .replace(/(?<![\p{L}])цате(?![\p{L}])/giu, m => (m[0] === 'Ц' ? 'Каде' : 'каде'))
    // THE «ДБЕ» SLIP (operator brief 2026-12-22, [17:34]: «ДБЕ СПАЛНИ»): the
    // numeral «две» typed with «б» for «в». Word-level only, both scripts; a
    // fused phrase folds after normalizeMc reaches the canonical spelling.
    .replace(/(?<![\p{L}])дбе(?![\p{L}])/giu, m => (m[0] === 'Д' ? 'Две' : 'две'))
    .replace(/(?<![\p{L}])dbe(?![\p{L}])/giu, m => (m[0] === 'D' ? 'Dve' : 'dve'))
    // THE «БО» SLIP (operator brief 2026-12-22, [17:36]: «БО БИЗБЕГОВО ИМАТЕ
    // НЕШТО?»): the preposition «во/vo» typed with «б/б». Standalone tokens
    // only — «боја» and other words are untouched.
    .replace(/(?<![\p{L}])бо(?![\p{L}])/giu, m => (m[0] === 'Б' ? (m[1] === 'О' ? 'ВО' : 'Во') : 'во'))
    .replace(/(?<![\p{L}])bo(?![\p{L}])/giu, m => (m[0] === 'B' ? (m[1] === 'O' ? 'VO' : 'Vo') : 'vo'))
    // THE «ШРО» SLIP (operator brief 2026-12-23, [20:27]: «ШРО Е СО НЕГО .
    // ПРОДАДЕН ИЛИ ?»): «што» typed with «р» for «т». Whole-token only and
    // case-preserving; the Latin standard/ambiguous transliterations land on
    // the same canonical «што» (shto, shro, sto, sro).
    .replace(/(?<![\p{L}])шро(?![\p{L}])/giu, m => mapCase(m, 'што'))
    .replace(/(?<![\p{L}])сро(?![\p{L}])/giu, m => mapCase(m, 'што'))
    .replace(/(?<![\p{L}])shro(?![\p{L}])/giu, m => mapCase(m, 'shto'))
    .replace(/(?<![\p{L}])sro(?![\p{L}])/giu, m => mapCase(m, 'sto'))
    // THE «В/Ц» SLIP (field capture 2026-12-31: «KOLKU VI E PROCIZIJATA ?»):
    // «провизија» typed with «ц» for «в». Stem-level and case-preserving so
    // every inflection (провизијата / провизија / провизии) folds to the
    // canonical word; Latin and Cyrillic both reach the canonical detector.
    .replace(/процизиј/giu, m => mapCase(m, 'провизиј'))
    .replace(/procizij/giu, m => mapCase(m, 'provizij'))
    // THE «Ш/С» SLIP (same capture: «TOGAS ?»): «тогаш» typed with final с.
    .replace(/(?<![\p{L}])тогас(?![\p{L}])/giu, m => mapCase(m, 'тогаш'))
    .replace(/(?<![\p{L}])togas(?![\p{L}])/giu, m => mapCase(m, 'togash'));
}

export function normalizeMc(text: string): string {
  if (text.length > 400) return normalizeMcRaw(text);
  const hit = NORM_CACHE.get(text);
  if (hit !== undefined) return hit;
  const out = normalizeMcRaw(text);
  if (NORM_CACHE.size >= NORM_CACHE_MAX) NORM_CACHE.clear();
  NORM_CACHE.set(text, out);
  return out;
}

/** THE ROUTE IDENTITY — one phrase, one key, with its word boundaries kept.
 *
 *  `normalizedKey` (store/capture.ts) strips ALL whitespace and punctuation,
 *  deliberately: capture dedupe must read «160 000» and «160000» as one phrase.
 *  Used as the ROUTE identity, the same rule fuses across words, and the 2026-11-30
 *  review found the case that makes it a defect: «за купување» (to buy) and
 *  «закупување» (to lease) are the same key, so the two opposite intents shared
 *  one route row and one training label.
 *
 *  This fold keeps the boundaries, folds both scripts to the classifier's own
 *  Cyrillic canonical form, and absorbs the ONE fusing case that is about a
 *  number rather than a word: a thousands group («160 000», «160.000»,
 *  «160,000») is joined. Everything else that differs by a space is a different
 *  phrase and stays a different identity.
 *
 *  Not memoized: it is called once per turn (the ledger/route lookup), not in
 *  the detector stack, and the extra cache would only hold per-message strings. */
export function routeNorm(text: string): string {
  return normalizeMc(text)
    // A thousands group, never a decimal: 1-3 digits, a space/dot/comma, three
    // digits. «45 м²» is untouched (only two digits), «2.5» is untouched (one).
    .replace(/(?<=\d)[\s.,\u00a0]+(?=\d{3}(?![\d]))/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Single-letter-typo fallback (edit distance ≤ 1 on long tokens).
//
// WHY: normalizeMc removes the script mismatch, but NOT typos — the poeKtino
// bug (21:39 transcript) showed a one-letter slip silently voids every regex.
// Fuzzing EVERY word is wrong ("да"→"дс" must never become agreement), so
// callers pass only LONG, unambiguous keywords (≥5 letters) whose distance-1
// neighborhood contains no other real word with a different intent.

const MIN_FUZZY_TOKEN = 5;

function editDistanceAtMost1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    // Damerau-style: an adjacent transposition ("посета"→"опсета") is ONE edit.
    // The swap CONSUMES the one-edit budget: the rest of the string must still
    // match ("одприлика" vs "документи" shares the од/до prefix swap but is a
    // different word — the old early `return true` after the swap matched the
    // first two letters and ignored the remaining eight, poisoning every
    // fuzzy arm with words that merely open with a transposition).
    let diff = -1;
    let swapped = false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        if (diff >= 0) {
          // Second difference: only a swap of the two differs-from positions
          // qualifies (a[i-1]…a[i] swapped), once, and the tail must match —
          // any further difference is 2+ edits.
          if (!swapped && diff === i - 1 && a[diff] === b[i] && a[i] === b[diff]) {
            swapped = true;
            diff = -1; // the swapped pair is consumed
            continue;
          }
          return false;
        }
        diff = i;
      }
    }
    return true; // 0 or 1 substitution, or one swap with a matching tail
  }
  // One insertion/deletion: walk both strings, skip at most one letter.
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  let i = 0, j = 0, skipped = false;
  while (i < s.length && j < l.length) {
    if (s[i] === l[j]) { i++; j++; continue; }
    if (skipped) return false;
    skipped = true;
    j++;
  }
  return true;
}

/**
 * True when any whitespace-separated token of `text` is within one single-
 * letter edit of one of `keywords` (single words, lower or upper case).
 * Each keyword is compared in THREE spaces against the matching space of the
 * token: raw (as typed), Cyrillic-folded (normalizeMc — covers Latin input
 * and Cyrillic typos), and the keyword's canonical Latin reverse-form (covers
 * digraph-forming typos like "kjpuvam" whose fold "ќпувам" loses a letter).
 */
const CYR_TO_LAT: Record<string, string> = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ѓ': 'gj', 'е': 'e',
  'ж': 'zh', 'з': 'z', 'ѕ': 'dz', 'и': 'i', 'ј': 'j', 'к': 'k', 'ќ': 'kj',
  'л': 'l', 'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p',
  'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c',
  'ч': 'ch', 'џ': 'dzh', 'ш': 'sh',
};

// The DIACRITIC-STRIPPED Latin users actually type: "prosiri" (не "proshiri"),
// "predlozi" (не "predlozhi"), "iznajmuvam". Distance-1 checks against the
// canonical digraph form alone would miss first-letter slips of these.
const CYR_TO_LAT_ASCII: Record<string, string> = {
  'ѓ': 'g', 'ж': 'z', 'ѕ': 'z', 'ќ': 'k', 'љ': 'l', 'њ': 'n',
  'ч': 'c', 'џ': 'd', 'ш': 's',
};

function toLatin(cyr: string, map: Record<string, string> = CYR_TO_LAT): string {
  let out = '';
  for (const ch of cyr) out += (map[ch] ?? CYR_TO_LAT[ch]) ?? ch;
  return out;
}

// The same keyword list is checked on every detector call (the class-table
// tests run hundreds of messages through the whole stack). The three folded
// forms of a keyword are pure and finite; cache them once per process instead
// of re-folding and re-transliterating the keyword lists on every call.
interface FuzzyKeywordForms { k: string; kc: string; kl: string; kla: string; }
const FUZZY_KEYWORD_CACHE = new Map<string, FuzzyKeywordForms>();
const FUZZY_KEYWORD_CACHE_MAX = 2048;
function fuzzyKeywordForms(k: string): FuzzyKeywordForms {
  const hit = FUZZY_KEYWORD_CACHE.get(k);
  if (hit) return hit;
  const kc = normalizeMc(k);
  const forms: FuzzyKeywordForms = { k, kc, kl: toLatin(kc), kla: toLatin(kc, CYR_TO_LAT_ASCII) };
  if (FUZZY_KEYWORD_CACHE.size >= FUZZY_KEYWORD_CACHE_MAX) FUZZY_KEYWORD_CACHE.clear();
  FUZZY_KEYWORD_CACHE.set(k, forms);
  return forms;
}

// The token split and its folded twin are pure per input text; detectors ask
// several fuzzy questions about the same message in one turn.
interface FuzzyTokens { raw: string[]; cyr: string[]; }
const FUZZY_TOKEN_CACHE = new Map<string, FuzzyTokens>();
const FUZZY_TOKEN_CACHE_MAX = 512;
function fuzzyTokens(text: string): FuzzyTokens {
  const cacheable = text.length <= 400;
  if (cacheable) {
    const hit = FUZZY_TOKEN_CACHE.get(text);
    if (hit) return hit;
  }
  const raw = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out: FuzzyTokens = { raw, cyr: raw.map(normalizeMc) };
  if (cacheable) {
    if (FUZZY_TOKEN_CACHE.size >= FUZZY_TOKEN_CACHE_MAX) FUZZY_TOKEN_CACHE.clear();
    FUZZY_TOKEN_CACHE.set(text, out);
  }
  return out;
}

export function fuzzyHasToken(text: string, keywords: string[]): boolean {
  const { raw, cyr } = fuzzyTokens(text);
  if (raw.length === 0) return false;
  for (const kw of keywords) {
    const k = kw.toLowerCase();
    if (k.length < MIN_FUZZY_TOKEN || /\s/.test(k)) continue;
    const { kc, kl, kla } = fuzzyKeywordForms(k);
    for (let i = 0; i < raw.length; i++) {
      if (editDistanceAtMost1(raw[i], k)          // Cyrillic token vs Cyrillic keyword
          || editDistanceAtMost1(cyr[i], kc)      // folded token vs folded keyword
          || editDistanceAtMost1(raw[i], kl)      // Latin token vs Latin keyword form
          || editDistanceAtMost1(raw[i], kla)) {  // …and the diacritic-stripped form
        return true;
      }
    }
  }
  return false;
}
