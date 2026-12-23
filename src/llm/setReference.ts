/**
 * THE SET-REFERENCE GRAMMAR (Pattern 2 + Pattern 9).
 *
 * A client points at the set of flats the last answer served in ANY of the
 * structural forms of the class: demonstrative, definite form, quantifier,
 * numeral, demonstrative+noun, quantifier+noun, and their combinations, in
 * Cyrillic, Latin, or English, with case folding, punctuation, a fused space
 * or a common slip. The resolver returns the SIZE the marker names ('any' or
 * a numeral's value); the caller resolves that against `servedSet`.
 *
 * This is the grammar; the variant tables live in data/lexicon-set-markers*.json
 * and `src/llm/variantGrammar.ts`. Neither the handler nor a lane keeps its
 * own marker regex.
 */
import { matchVariantPhrase, tokensOf, tokenMatches, expectedTokens, canonicalFold } from './variants';
import { SET_MARKER_CLASS, numeralSize } from './variantGrammar';

export type SetMarkerSize = number | 'any';

export interface SetMarkerMatch {
  size: SetMarkerSize;
  form: string;
  matched: string;
  /** True for markers strong enough to answer a visit/proposal reference
   *  (plural demonstrative, definite plural, quantifier, numeral, both). The
   *  bare singular demonstratives (ова, тоа, this, that) are only valid in a
   *  set question and never arm a visit on their own. */
  strong: boolean;
}

interface Entry {
  phrase: string;
  form: string;
  size: SetMarkerSize | 'numeral';
  strong: boolean;
  order: number;
}

let ENTRIES: Entry[] | undefined;

/** Every structural form's phrases, built from the word classes. */
function buildEntries(): Entry[] {
  const L = SET_MARKER_CLASS.lexical;
  const entries: Entry[] = [];
  let order = 0;
  const add = (phrase: string, form: string, size: SetMarkerSize | 'numeral', strong: boolean): void => {
    const p = phrase.trim();
    if (!p) return;
    entries.push({ phrase: p, form, size, strong, order: order++ });
  };

  const numerals = [...L.cyrillic.numeral ?? [], ...L.latin.numeral ?? [], ...L.english.numeral ?? []];
  const demos = [...L.cyrillic.demonstrative ?? [], ...L.latin.demonstrative ?? [], ...L.english.demonstrative ?? []];
  const quants = [...L.cyrillic.quantifier ?? [], ...L.latin.quantifier ?? [], ...L.english.quantifier ?? []];
  const defs = [...L.cyrillic.definite ?? [], ...L.latin.definite ?? [], ...L.english.definite ?? []];
  const demoNames = [...L.cyrillic['demonstrative+noun'] ?? [], ...L.latin['demonstrative+noun'] ?? [], ...L.english['demonstrative+noun'] ?? []];
  const quantNames = [...L.cyrillic['quantifier+noun'] ?? [], ...L.latin['quantifier+noun'] ?? [], ...L.english['quantifier+noun'] ?? []];
  const combos = [...L.cyrillic.combination ?? [], ...L.latin.combination ?? [], ...L.english.combination ?? []];

  // The SPECIFIC forms first (combination > demonstrative/quantifier+noun >
  // numeral > definite/quantifier/demonstrative). The resolver returns the
  // first match, so "овие три" must hit combination (size 3) before "овие".
  for (const p of combos) add(p, 'combination', 'numeral', true);
  for (const p of demoNames) add(p, 'demonstrative+noun', 'any', true);
  for (const p of quantNames) add(p, 'quantifier+noun', 'any', true);
  for (const p of numerals) add(p, 'numeral', 'numeral', true);
  for (const p of defs) add(p, 'definite', 'any', true);
  for (const p of quants) add(p, 'quantifier', 'any', true);
  for (const p of demos) {
    // Singular demonstratives (ова, тоа, this, that) are set markers only in
    // a set question — never a strong visit/proposal reference.
    const singular = /^(?:ова|тоа|this|that)$/iu.test(p.trim());
    add(p, 'demonstrative', 'any', !singular);
  }
  // The colloquial bare noun ("станови", "недвижности", "stanovi") is the
  // same set in a rate question, but never a strong visit/proposal marker.
  for (const p of ['станови', 'недвижности', 'stanovi', 'nedviznosti']) {
    add(p, 'definite', 'any', false);
  }
  // "all three", "these three flats" and other English combinations are in the
  // combination list above; a bare "<demo> <numeral>" from the English bucket
  // is covered too (the lexicon stores it).
  return entries;
}

function entries(): Entry[] {
  if (!ENTRIES) ENTRIES = buildEntries();
  return ENTRIES;
}

/** The size of a phrase that carries a numeral ("these three" → 3). */
function sizeOf(phrase: string): SetMarkerSize {
  for (const t of tokensOf(phrase)) {
    const n = numeralSize(t);
    if (n !== undefined) return n;
  }
  return 'any';
}

/** A DIGIT numeral is a set marker only as its own number: not the digit of a
 *  percent («2%», «2 %»), a decimal/thousands figure («2.740», «2,5», «12»)
 *  or a square-metre unit («м2», «m2»). tokensOf() drops «%» and «.», so
 *  «KOLKU E 2% OD CENATA ?» tokenized to «2» and armed a size-2 set marker on
 *  a price-arithmetic question. Word numerals («два», «three») are unaffected,
 *  and the fused combo «овие3» keeps matching because «3» is not unit-attached. */
function hasStandaloneDigit(text: string, digit: string): boolean {
  const esc = digit.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const re = new RegExp(
    `(?<![\\d.,])${esc}(?![\\d%².,])(?!\\s*%)(?<!м${esc})(?<!m${esc})`,
    'u',
  );
  return re.test(text);
}

function matchEntry(text: string, e: Entry): boolean {
  for (const wt of tokensOf(e.phrase)) {
    if (/^\d+$/u.test(wt) && !hasStandaloneDigit(text, wt)) return false;
  }
  if (e.size === 'numeral') {
    // A numeral phrase matches when its numeral token matches and any other
    // tokens of the phrase match too.
    if (matchVariantPhrase(text, e.phrase)) return true;
    return false;
  }
  return matchVariantPhrase(text, e.phrase);
}

/**
 * Resolve the set marker in `text`:
 *   { size: 3, form: 'combination', ... }  for "овие три" / "these three"
 *   { size: 'any', ... }                   for "сите" / "all of them" / "становиве"
 *   undefined                              when the text names no set.
 */
export function resolveSetMarker(text: string): SetMarkerMatch | undefined {
  if (!text || !text.trim()) return undefined;
  for (const e of entries()) {
    if (!matchEntry(text, e)) continue;
    const size: SetMarkerSize = e.size === 'numeral' ? sizeOf(e.phrase) : e.size;
    console.log(`[set-ref] marker='${text.trim().slice(0, 60)}' form=${e.form} size=${size} phrase='${e.phrase}'`);
    return { size, form: e.form, matched: e.phrase, strong: e.strong };
  }
  return undefined;
}

/** The marker size only (the handler's `setMarkerSize`). */
export function setMarkerSizeOf(text: string): SetMarkerSize | undefined {
  return resolveSetMarker(text)?.size;
}

/** The strong-marker predicate (the old SERVED_SET_MARKER_RE): a plural set
 *  reference for visit/proposal answers, never a bare singular demonstrative. */
export function isStrongSetMarker(text: string): boolean {
  const m = resolveSetMarker(text);
  return !!m && m.strong;
}

/** Resolve a marker against a served-set record: the pending proposal's set
 *  first (when it matches the size), else the newest served set of the same
 *  size; 'any' requires exactly ONE candidate set (abstain on ambiguity). */
export function resolveSetAgainstRecord(
  text: string,
  candidates: number[][],
): { size: SetMarkerSize; ids: number[]; form: string } | undefined {
  const m = resolveSetMarker(text);
  if (!m) return undefined;
  const unique: number[][] = [];
  const push = (ids?: number[]): void => {
    if (!ids || ids.length === 0) return;
    const set = [...new Set(ids)];
    if (!unique.some(s => s.join(',') === set.join(','))) unique.push(set);
  };
  for (const c of candidates) push(c);
  if (m.size === 'any') {
    return unique.length === 1 ? { size: m.size, ids: unique[0]!, form: m.form } : undefined;
  }
  const hit = unique.find(s => s.length === m.size);
  return hit ? { size: m.size, ids: hit, form: m.form } : undefined;
}

// Re-export the helpers the class-table tests use to assert script/language.
export { tokenMatches, expectedTokens };
