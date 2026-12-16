/**
 * THE LANDMARK-ANCHOR GRAMMAR (Pattern 12).
 *
 * A client names a point anchor with a proximity preposition:
 *   кај/до/близу/покрај + landmark, near/close to + landmark
 * in Cyrillic, Latin, or English, with case/punctuation/diacritic/ambiguous
 * transliteration variants. The grammar extracts the preposition + anchor;
 * the handler resolves the anchor against the map and measures the distance.
 */
import { canonicalFold, tokensOf } from './variants';

export interface LandmarkAnchorMatch {
  prep: string;
  anchor: string;
  form: string;
  script: 'Cyrillic' | 'Latin';
}

interface PrepDef {
  form: string;
  keys: string[];
}

const PREPS: PrepDef[] = [
  { form: 'kaj+landmark', keys: ['кај', 'kaj'] },
  { form: 'do+landmark', keys: ['до', 'do'] },
  { form: 'blizu+landmark', keys: ['близу', 'blizu'] },
  { form: 'pokraj+landmark', keys: ['покрај', 'pokraj'] },
  { form: 'near+landmark', keys: ['near', 'next to', 'beside'] },
  { form: 'close_to+landmark', keys: ['close to', 'close'] },
];

// Filler words that may sit between the preposition and the anchor name.
const SKIP = new Set([
  'на', 'во', 'na', 'vo', 'the', 'a', 'an', 'to', 'the', 'кај', 'kaj',
]);
// Grammar tail words: a sentence after the anchor (verb/ask/price) ends it.
const STOP = new Set([
  'i', 'и', 'ili', 'или', 'or', 'so', 'со', 'za', 'за', 'do', 'до', 'od', 'од',
  'e', 'е', 'se', 'се', 'dali', 'дали', 'sakam', 'сакам', 'baram', 'барам',
  'ima', 'има', 'ima?', 'ли', 'li', 'ne', 'не', 'moze', 'може', 'daj', 'дај',
  'pokazi', 'покажи', 'kade', 'каде', 'koj', 'кој', 'koja', 'која', 'sto', 'што',
  'kolku', 'колку', 'koga', 'кога', 'zosto', 'зошто', 'which', 'what', 'where',
  'how', 'why', 'is', 'are', 'near', 'close', 'flat', 'flats', 'apartment',
]);

function hasCyrillic(s: string): boolean {
  return /[\u0400-\u04FF]/u.test(s);
}

export function resolveLandmarkAnchor(text: string): LandmarkAnchorMatch | undefined {
  if (!text || !text.trim()) return undefined;
  const raw = String(text);
  const tokens = tokensOf(raw);
  if (tokens.length < 2) return undefined;
  for (const prep of PREPS) {
    for (const key of prep.keys) {
      const want = tokensOf(key);
      if (want.length === 0) continue;
      for (let i = 0; i + want.length < tokens.length; i++) {
        let ok = true;
        for (let j = 0; j < want.length; j++) {
          if (tokens[i + j] !== want[j]) { ok = false; break; }
        }
        if (!ok) continue;
        // Collect the anchor words after the preposition.
        const out: string[] = [];
        for (let k = i + want.length; k < tokens.length; k++) {
          const t = tokens[k]!;
          if (SKIP.has(t) && out.length === 0) continue;
          if (STOP.has(t)) break;
          if (/^\d/u.test(t)) break;
          out.push(t);
          if (out.length >= 4) break;
        }
        if (out.length === 0) continue;
        return {
          prep: key,
          anchor: out.join(' '),
          form: prep.form,
          script: hasCyrillic(raw) ? 'Cyrillic' : 'Latin',
        };
      }
    }
  }
  return undefined;
}

/** The client's raw anchor phrase (for the map lookup): the words after the
 *  preposition as typed (normalized to the canonical fold only for matching). */
export function landmarkAnchorKey(text: string): string | undefined {
  const m = resolveLandmarkAnchor(text);
  return m ? canonicalFold(m.anchor) : undefined;
}
