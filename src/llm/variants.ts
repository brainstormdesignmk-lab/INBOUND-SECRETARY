/**
 * THE SCRIPT / LANGUAGE / TYPO FOLD — one table for every class grammar.
 *
 * The V1 detectors each matched one spelling. A client typing the same word in
 * the other script (Latin "stanovive"), with the diacritic dropped ("кука" for
 * "куќа"), with the ambiguous transliteration ("s" for "ш", "c" for "ч"),
 * in another case ("СТАНОВИВЕ"), with a stray punctuation mark, with a fused
 * space ("овиетри"), with a common slip ("станоиве"), or in English ("these
 * flats") fell through the one arm that was written for the other spelling.
 *
 * This module is the single fold every class grammar reads. It is additive:
 * no existing detector changes its own normalization; the class grammars
 * (set markers, answer forms, comparison, landmark anchors, distance) use it.
 */
import { normalizeMc, foldKnownTypos } from './normalize';

export const TRANSLITERATION = {
  standard: {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ѓ': 'gj', 'е': 'e',
    'ж': 'zh', 'з': 'z', 'ѕ': 'dz', 'и': 'i', 'ј': 'j', 'к': 'k', 'л': 'l',
    'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p', 'р': 'r',
    'с': 's', 'т': 't', 'ќ': 'kj', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c',
    'ч': 'ch', 'џ': 'dzh', 'ш': 'sh',
  } as Record<string, string>,
  variants: {
    'ѓ': ['gj', 'g'], 'ќ': ['kj', 'k'], 'ж': ['zh', 'z'], 'ч': ['ch', 'c'],
    'ш': ['sh', 's'], 'љ': ['lj', 'l'], 'њ': ['nj', 'n'], 'џ': ['dzh', 'dz'],
    'ѕ': ['dz', 'z'],
  } as Record<string, string[]>,
};

export const DIACRITIC_OMISSION: Record<string, string> = {
  'ќ': 'к', 'ѓ': 'г', 'ѕ': 'з', 'љ': 'л', 'њ': 'н', 'џ': 'џ', 'ј': 'j',
};

/** The AMBIGUOUS (short) transliteration a client types when they drop the h
 *  of a digraph: ш→s, ч→c, ж→z, ѓ→g, ќ→k, ѕ→z, љ→l, њ→n, џ→dz. */
const AMBIGUOUS_LATIN: Record<string, string> = {
  'ѓ': 'g', 'ќ': 'k', 'ж': 'z', 'ч': 'c', 'ш': 's',
  'љ': 'l', 'њ': 'n', 'џ': 'dz', 'ѕ': 'z',
};

/** Cyrillic → Latin, standard (digraph) table. */
export function toLatinStandard(text: string): string {
  let out = '';
  for (const ch of text.toLowerCase()) out += TRANSLITERATION.standard[ch] ?? ch;
  return out;
}

/** Cyrillic → Latin, ambiguous (h-less) table. */
export function toLatinAmbiguous(text: string): string {
  let out = '';
  for (const ch of text.toLowerCase()) out += AMBIGUOUS_LATIN[ch] ?? TRANSLITERATION.standard[ch] ?? ch;
  return out;
}

/** Latin → Cyrillic (the inverse direction of the standard table). */
export function toCyrillicLatin(text: string): string {
  return normalizeMc(text);
}

/** Diacritic omission on Cyrillic (ќ→к, ѓ→г, ѕ→з, љ→л, њ→н, ј→j). */
export function diacriticFold(text: string): string {
  let out = '';
  for (const ch of text.toLowerCase()) out += DIACRITIC_OMISSION[ch] ?? ch;
  return out;
}

/** The ambiguous-letter fold (ш/с, ч/ц, ж/з share one key). */
export function ambiguousFold(text: string): string {
  return text
    .replace(/ш/gu, 'с')
    .replace(/ч/gu, 'ц')
    .replace(/ж/gu, 'з');
}

/**
 * The canonical match key for any client text.
 *   1. lowercase; 2. Latin → Cyrillic (normalizeMc, digraph-aware);
 *   3. diacritic omission; 4. ambiguous letters folded together.
 * The same function is applied to the client text AND to every grammar word,
 * so "stanovive", "становиве", "СТАНОВИВЕ", "становiве" all meet one key.
 */
export function canonicalFold(text: string): string {
  const lowered = String(text ?? '').toLowerCase();
  // The common slip «в» between two vowels drops on BOTH sides (станови ↔
  // станои, овие ↔ оие, ова ↔ оа), so the typo and the canonical word meet.
  const vDrop = normalizeMc(lowered).replace(/([аеиоу])в(?=[аеиоу])/gu, '$1');
  return ambiguousFold(diacriticFold(vDrop));
}

/** Split a folded text into word tokens (letters/digits only). The observed
 *  field-typo fold runs for EVERY class: «дбе»→«две», «бо»→«во», «cate»→«kade»,
 *  «процизиј»→«провизиј» reach all 94 class grammars, not only hand-written
 *  detectors. */
export function tokensOf(text: string): string[] {
  return canonicalFold(foldKnownTypos(String(text ?? ''))).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** The compact key: folded text with all separators removed. Used for the
 *  spacing variant ("овиетри" is "овие" + "три"). */
export function compactFold(text: string): string {
  return tokensOf(text).join('');
}

/** Single edit distance ≤ 1 (substitution, insertion, deletion, transposition). */
export function editDistanceAtMost1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diff = -1;
    let swapped = false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        if (diff >= 0) {
          if (!swapped && diff === i - 1 && a[diff] === b[i] && a[i] === b[diff]) {
            swapped = true;
            diff = -1;
            continue;
          }
          return false;
        }
        diff = i;
      }
    }
    return true;
  }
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

/** One token matches one grammar token: equal keys, or one slip on a long
 *  token (≥4 letters). Short function words (да, не, all, три) stay exact so a
 *  stray slip can never turn "не" into "да". */
function sameDigitRuns(a: string, b: string): boolean {
  const da = a.match(/\d+/gu) ?? [];
  const db = b.match(/\d+/gu) ?? [];
  return da.length === db.length && da.every((d, i) => d === db[i]);
}

/** Common Macedonian definite/plural/case endings stripped for the shared
 *  word-family fallback. Only long stems (≥5 letters after stripping) join, so
 *  short function words never merge. */
const FAMILY_SUFFIXES = ['ите', 'ата', 'ето', 'ото', 'ава', 'ова', 'иве', 'ови', 'еви', 'иот', 'та', 'те', 'от', 'то', 'ва', 'во', 'и', 'а', 'е', 'о', 'у'];
function familyForms(token: string): string[] {
  const out = [token];
  if (token.length >= 6) {
    for (const suffix of FAMILY_SUFFIXES) {
      if (token.endsWith(suffix) && token.length - suffix.length >= 5) {
        const stem = token.slice(0, -suffix.length);
        if (!out.includes(stem)) out.push(stem);
      }
    }
  }
  return out;
}

/** Same word family: one token is an inflected form of the other
 *  (адреса ↔ адресата, посета ↔ посетата, улица ↔ улицата). */
export function sameWordFamily(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5) return false;
  const fa = familyForms(a);
  const fb = familyForms(b);
  return fa.some(x => fb.includes(x));
}

export function tokenMatches(typed: string, expectedKey: string): boolean {
  if (!typed || !expectedKey) return false;
  if (typed === expectedKey) return true;
  // THE WORD-FAMILY FALLBACK (all 102 classes): the class lexicons list one
  // surface form; a client inflecting the same noun/adjective reaches it too
  // (адреса/адресата, улица/улицата, посета/посетата). Digit runs still must
  // agree first so a price cannot morph into another price.
  if (sameDigitRuns(typed, expectedKey) && sameWordFamily(typed, expectedKey)) return true;
  // A DIFFERENT NUMBER IS NEVER A ONE-CHARACTER TYPO: «500e» must not match
  // «300e» and «70» must not match «69». When the digit runs agree, a fused
  // typo row such as «91нееземенбопредвид» still needs its one-slip letter
  // correction; numeral-word/digit equivalence is handled by the class matcher.
  if ((/\d/u.test(typed) || /\d/u.test(expectedKey)) && !sameDigitRuns(typed, expectedKey)) return false;
  // A dropped letter on a 4-letter marker ("оие" for "овие") is still a
  // slip; short function words (да, не, all) stay exact.
  if (expectedKey.length < 4 || typed.length < 3) return false;
  // Short words stay first-letter exact: a fuzzy match across the whole word
  // would turn unrelated short words into each other ("усте" → "суре").
  // On long tokens (≥6 letters) a first-letter slip is still one edit — this
  // is the SAME typo family the shared fuzzy reader allows for every class:
  // «адресата» ↔ «адресата» with the opening letter mistyped still matches.
  if (typed[0] !== expectedKey[0] && (typed.length < 6 || expectedKey.length < 6)) return false;
  // A short word is not a dropped-letter typo of its plural/extension
  // ("flat" is not "flats", "the flat" is not "the flats").
  if (Math.abs(typed.length - expectedKey.length) === 1) {
    const [s, l] = typed.length < expectedKey.length ? [typed, expectedKey] : [expectedKey, typed];
    if (s.length <= 5 && l.startsWith(s)) return false;
  }
  return editDistanceAtMost1(typed, expectedKey);
}

const TOKENS_CACHE = new Map<string, string[]>();
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function expectedTokens(phrase: string): string[] {
  const hit = TOKENS_CACHE.get(phrase);
  if (hit) return hit;
  const out = tokensOf(phrase);
  if (TOKENS_CACHE.size > 1024) TOKENS_CACHE.clear();
  TOKENS_CACHE.set(phrase, out);
  return out;
}


/** The fused-spacing fold used by class matching: separators removed, the
 *  observed field slips applied (including a slip fused into a longer token:
 *  «odcatepocnuvame» → «odkadepocnuvame», «…procizija» → «…provizija»), then
 *  the one canonical fold. Both text and grammar phrase go through it, so a
 *  spacing+misspelling row compares equal to its canonical row. */
export function fusedFold(text: string): string {
  const fused = String(text ?? '').replace(/[^\p{L}\p{N}]+/gu, '');
  const fixed = foldKnownTypos(fused)
    .replace(/cate/giu, 'kade')
    .replace(/цате/giu, 'каде');
  return canonicalFold(fixed);
}

/**
 * True when `phrase` (any script, any case, punctuation/spacing/letter slip)
 * occurs in `text`. Handles:
 *   • exact word sequence in the canonical fold;
 *   • one-slip token match on long words (станоиве);
 *   • the fused spacing variant (овиетри).
 */
const TEXT_TOKENS_CACHE = new Map<string, string[]>();
function matchTokens(text: string): string[] {
  const hit = TEXT_TOKENS_CACHE.get(text);
  if (hit) return hit;
  const out = tokensOf(text);
  if (TEXT_TOKENS_CACHE.size > 512) TEXT_TOKENS_CACHE.clear();
  TEXT_TOKENS_CACHE.set(text, out);
  return out;
}

export function matchVariantPhrase(text: string, phrase: string): boolean {
  const want = expectedTokens(phrase);
  if (want.length === 0) return false;
  const have = matchTokens(text);
  if (have.length === 0) return false;
  if (want.length === 1) {
    if (have.some(t => tokenMatches(t, want[0]!))) return true;
  } else {
    for (let i = 0; i + want.length <= have.length; i++) {
      let ok = true;
      for (let j = 0; j < want.length; j++) {
        if (!tokenMatches(have[i + j]!, want[j]!)) { ok = false; break; }
      }
      if (ok) return true;
    }
  }
  // The fused spacing variant: compare compact keys (only for phrases long
  // enough to avoid a coincidental run of letters).
  const wantCompact = want.join('');
  if (wantCompact.length >= 4) {
    const haveCompact = have.join('');
    // A fused-spacing match must start and end on a token boundary. «васите
    // станови» compacts to «васитестанови», which CONTAINS «ситестанови»
    // inside the first token — that is the letters of «васите», not the
    // quantifier «сите». Fused spacing is «овиетри» (a whole token equal to
    // the phrase), never an interior substring of another word.
    const starts = new Set<number>();
    const ends = new Set<number>();
    let off = 0;
    for (const t of have) {
      starts.add(off);
      off += t.length;
      ends.add(off);
    }
    let from = 0;
    for (;;) {
      const at = haveCompact.indexOf(wantCompact, from);
      if (at === -1) break;
      if (starts.has(at) && ends.has(at + wantCompact.length)) return true;
      from = at + 1;
    }
    // one slip on the fused form (whole-text shape, as before) — but a
    // DIFFERENT number never rides a letter slip (no 500e→300e hijack).
    if (sameDigitRuns(haveCompact, wantCompact)
      && haveCompact.length <= wantCompact.length + 1
      && haveCompact.length >= wantCompact.length - 1
      && editDistanceAtMost1(haveCompact, wantCompact)) return true;
  }
  // FUSED + TYPO (spacing removed and a field slip fused into the run): fold
  // both whole strings after separator removal, so «…процизија», «odcate…»,
  // «цате…» compare on the same canonical spelling. Whole-string only — a
  // phrase fused inside unrelated words never matches.
  const haveFused = fusedFold(text);
  const wantFused = fusedFold(phrase);
  if (haveFused === wantFused) return true;
  // The one-slip fused branch keeps the short-phrase guard of the compact
  // branch above: a two/three-letter answer («no») never fuzzes into a longer
  // word («нова» canonicalizes to «ноа» with the в dropped).
  if (Math.min(haveFused.length, wantFused.length) >= 4
    && sameDigitRuns(haveFused, wantFused)
    && Math.abs(haveFused.length - wantFused.length) <= 1
    && editDistanceAtMost1(haveFused, wantFused)) return true;
  return false;
}

export function matchAnyVariant(text: string, phrases: readonly string[]): string | undefined {
  for (const p of phrases) if (matchVariantPhrase(text, p)) return p;
  return undefined;
}
