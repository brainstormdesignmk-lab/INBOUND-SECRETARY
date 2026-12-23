/**
 * THE AREA-CRITERION GRAMMAR (Pattern 12, the 09:14 bug).
 *
 * «во <area>» / «на <area>» / «in <area>» is a criterion on WHERE the flat
 * IS. It is not a landmark anchor: «кај/до/близу/покрај/наспроти/спроти/околу
 * <landmark>», «во близина на <landmark>», «near/close to <landmark>» is a
 * measured POINT. The class table lives in
 * tests/area-criterion-class-table.test.ts and data/lexicon-area-criterion*.json.
 *
 * The matcher is structural: an area preposition (in either script, with the
 * spacing typo fused or spaced) governed by a known area name (feed naselba or
 * an ad-defined micro-area), compared through canonicalFold + a small
 * per-token edit distance so the standard and ambiguous transliterations and
 * the common spelling slips resolve to the SAME area.
 */
import { canonicalFold, ambiguousFold, diacriticFold } from './variants';
import { normalizeMc, foldKnownTypos } from './normalize';

const AREA_PREPS = new Set(['во', 'на', 'ин']); // canonicalFold also folds vo→во, na→на, in→ин
const LANDMARK_PREPS = new Set([
  'кај', 'kaj', 'до', 'do', 'близу', 'blizu', 'покрај', 'pokraj',
  'наспроти', 'nasproti', 'спроти', 'sproti', 'околу', 'okolu',
  'near', 'close', 'близина', 'blizina',
]);

function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i, ...Array(n).fill(0)];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[n]!;
}

/** Transliteration-neutral spelling for area comparison: дз/дж are how Latin
 *  «dz/dž» land on Cyrillic, and all denote џ; they are the same sound. */
function areaToken(s: string): string {
  return s.replace(/дз|дж/gu, 'џ');
}

/** Compact fold that keeps the area prepositions intact: canonicalFold drops a
 *  «в» between vowels, so a fused «имавтевоМаџарМаало» would lose its «во». */
function areaCompactFold(text: string): string {
  const folded = ambiguousFold(diacriticFold(normalizeMc(String(text ?? '').toLowerCase())));
  return areaToken(folded.replace(/[^\p{L}\p{N}]+/gu, ''));
}

function tokenMatch(got: string, want: string): boolean {
  if (got === want) return true;
  if (got.length < 4 || want.length < 4) return false;
  // A trailing inflection is a DIFFERENT place (Маџар Маало is not Маџари).
  if (got.startsWith(want) || want.startsWith(got)) return false;
  if (Math.abs(got.length - want.length) > 2) return false;
  const limit = want.length >= 5 ? 2 : 1;
  return editDistance(areaToken(got), areaToken(want)) <= limit;
}

function tokensOf(s: string): string[] {
  return canonicalFold(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function compactOf(tokens: string[]): string {
  return tokens.join('');
}

/**
 * Resolve the area a message names with an area criterion to one of
 * `candidates` (the feed's and ads' own area names). Undefined when the
 * message carries no area criterion (a landmark anchor, a bare mention, a
 * different question). The returned string is the candidate verbatim.
 */
export function matchAreaCriterion(text: string, candidates: readonly string[]): string | undefined {
  // THE OBSERVED TYPO FOLD (Class H/M, operator brief 2026-12-22): «бо Маџар
  // Маало» / «bo Madzhar Maalo» is «во Маџар Маало», the same area criterion.
  // Fold the known slips BEFORE tokenising so the preposition slot sees «во».
  const folded = foldKnownTypos(String(text ?? ''));
  const toks = tokensOf(folded);
  if (toks.length === 0) return undefined;
  // A near phrase makes its complement a landmark: «во близина на Центар»
  // never names the area Центар. Guarded here so no lane can forget it.
  if (/(?:^|\s)(?:во\s+близина\s+на|vo\s+blizina\s+na)(?=\s|$)/iu.test(canonicalFold(folded).toLowerCase())) {
    return undefined;
  }
  const compact = compactOf(toks);
  const seen = new Set<string>();
  for (const cand of candidates) {
    const c = cand.trim();
    if (!c) continue;
    const cToks = tokensOf(c);
    if (cToks.length === 0 || seen.has(cToks.join(' '))) continue;
    seen.add(cToks.join(' '));
    // SPACED: an area preposition directly before the candidate's tokens.
    for (let i = 0; i < toks.length; i++) {
      if (!AREA_PREPS.has(toks[i]!)) continue;
      if (i > 0 && LANDMARK_PREPS.has(toks[i - 1]!)) continue;
      if (i > 0 && (toks[i - 1] === 'близина' || toks[i - 1] === 'blizina')) continue;
      if (i + cToks.length >= toks.length + 1) continue;
      const slice = toks.slice(i + 1, i + 1 + cToks.length);
      if (slice.length === cToks.length && slice.every((t, k) => tokenMatch(t, cToks[k]!))) {
        return c;
      }
    }
    // FUSED SPACING: «воМаџарМаало», «inMadzirMaalo», «воЦентар». Only when
    // the message carries NO standalone preposition token: compacting a spaced
    // phrase would blur «во Дебар Маало» into a fake fused match. A fused
    // sentence may carry more words after the area, so test each punctuation
    // clause and accept a candidate that starts right after the fused prep.
    const cc = areaCompactFold(c);
    if (cc.length >= 4 && !toks.some(t => AREA_PREPS.has(t))) {
      const clauseCompacts = [folded, ...folded.split(/[.!?;\n]+/u)];
      for (const clause of clauseCompacts) {
        const compactArea = areaCompactFold(clause);
        for (const prep of AREA_PREPS) {
          let from = 0;
          for (;;) {
            const at = compactArea.indexOf(prep, from);
            if (at < 0) break;
            from = at + 1;
            const rest = compactArea.slice(at + prep.length);
            if (rest.length === 0) continue;
            const limit = cc.length >= 8 ? 2 : cc.length >= 5 ? 1 : 0;
            if (Math.abs(rest.length - cc.length) <= limit && editDistance(rest, cc) <= limit) {
              return c;
            }
            // A fused clause can continue after the area name («имавте…воМаџарМаало…»):
            // the candidate is a prefix of the tail, never a mid-word fragment.
            const dRest = rest.slice(0, cc.length);
            if (Math.abs(dRest.length - cc.length) <= limit && editDistance(dRest, cc) <= limit) {
              return c;
            }
          }
        }
      }
    }
  }
  return undefined;
}
