/**
 * THE STREET FEED (Class 1 — the two-street resolution class).
 *
 * A client names a street by its short form ("Гологанов"), its official map
 * name ("Митрополит Теодосиј Гологанов"), a Latin transliteration
 * ("Gologanov", "Mitropolit Teodosij Gologanov"), or a diacritic-omitted /
 * ambiguous spelling ("Praska" for "Прашка"). The map's address table holds
 * the official name; the house-number viewpoints ("Teodosij Gologanov 63",
 * "Прашка 24а тука некаде") are POIs, not the street.
 *
 * This module is the ONE feed of street aliases: the handler asks it for the
 * canonical map name and for every street a message names, in the client's
 * order. Matching uses the shared class fold (`canonicalFold`), so case,
 * punctuation, script, diacritic omission and ambiguous transliteration all
 * meet the same key.
 */
import { canonicalFold, tokenMatches, tokensOf } from '../llm/variants';

export interface StreetFeedEntry {
  /** The official name the map's address table files the street under. */
  canonical: string;
  /** The name the reply shows when the street is named back. */
  display: string;
  /** Short, full, Latin and diacritic/ambiguous spellings of the one street. */
  aliases: string[];
}

export const STREET_FEED: StreetFeedEntry[] = [
  {
    canonical: 'Митрополит Теодосиј Гологанов',
    display: 'Гологанов',
    aliases: [
      'Гологанов',
      'Митрополит Теодосиј Гологанов',
      'Митр. Теодосиј Гологанов',
      'Теодосиј Гологанов',
      'Mitropolit Teodosij Gologanov',
      'Mitropolit Teodosij Gologanov',
      'Teodosij Gologanov',
      'Teodosij Gologanov',
      'Gologanov',
      'Митрополит Теодосиј Гологанов',
    ],
  },
  {
    canonical: 'Прашка',
    display: 'Прашка',
    aliases: [
      'Прашка',
      'Prashka',
      'Praska',
      'Праска',
    ],
  },
];

/** The class fold key (scripts, ambiguous transliteration, diacritic omission). */
function feedKey(s: string): string {
  return canonicalFold(String(s ?? '')).replace(/[^\p{L}\p{N}]+/gu, '');
}

/** The plain raw key: lowercase, punctuation/spacing folded only. Needed for
 *  fused spacing typos: canonicalFold drops «в» between vowels, so the fused
 *  «наГологановилинаПрашка» would otherwise lose the «в» of Гологанов. */
function rawKey(s: string): string {
  return String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const FEED_INDEX = new Map<string, StreetFeedEntry>();
for (const entry of STREET_FEED) {
  const all = [entry.canonical, entry.display, ...entry.aliases];
  for (const alias of all) {
    for (const k of [feedKey(alias), rawKey(alias)]) {
      if (k && !FEED_INDEX.has(k)) FEED_INDEX.set(k, entry);
    }
  }
}

/** The feed entry a single candidate names (short/full/Latin/typo forms). */
export function streetFeedEntryFor(cand: string): StreetFeedEntry | undefined {
  return FEED_INDEX.get(feedKey(cand)) ?? FEED_INDEX.get(rawKey(cand));
}

/** The official map street name for any feed spelling, or undefined. */
export function streetFeedCanonical(cand: string): string | undefined {
  return streetFeedEntryFor(cand)?.canonical;
}

/** The reply's display name for a feed spelling, or undefined. */
export function streetFeedDisplay(cand: string): string | undefined {
  return streetFeedEntryFor(cand)?.display;
}

/** EVERY street-feed entry a message names, in the client's order (deduped).
 *  Matching is a compact scan (spaces and punctuation folded away) so the
 *  spacing typo «нагологановилинапрашка» still resolves both streets, and the
 *  longest alias wins at the same position. */
export function streetFeedMatchesInText(text: string): StreetFeedEntry[] {
  const compact = feedKey(text);
  const raw = rawKey(text);
  if (!compact && !raw) return [];
  const hits: Array<{ at: number; entry: StreetFeedEntry }> = [];
  const haveTokens = tokensOf(text);
  const tokenOffsets: number[] = [];
  let off = 0;
  for (const t of haveTokens) { tokenOffsets.push(off); off += t.length; }
  for (const entry of STREET_FEED) {
    const canonKeys = [...new Set([entry.canonical, ...entry.aliases].map(feedKey).filter(Boolean))]
      .sort((a, b) => b.length - a.length);
    const rawKeys = [...new Set([entry.canonical, ...entry.aliases].map(rawKey).filter(Boolean))]
      .sort((a, b) => b.length - a.length);
    let at = -1;
    for (const k of canonKeys) {
      const pos = compact.indexOf(k);
      if (pos >= 0 && (at < 0 || pos < at)) at = pos;
    }
    for (const k of rawKeys) {
      const pos = raw.indexOf(k);
      if (pos >= 0 && (at < 0 || pos < at)) at = pos;
    }
    // One-letter / word-family typo of a street alias («Гологнов» for
    // «Гологанов»): the same shared token fold the class grammars use.
    if (at < 0) {
      const aliasKeys = [...new Set([entry.canonical, ...entry.aliases].map(feedKey).filter(Boolean))];
      for (const alias of aliasKeys) {
        const want = tokensOf(alias);
        if (want.length === 0 || want.length > haveTokens.length) continue;
        for (let i = 0; i + want.length <= haveTokens.length && at < 0; i++) {
          let ok = true;
          for (let j = 0; j < want.length; j++) {
            if (!tokenMatches(haveTokens[i + j]!, want[j]!)) { ok = false; break; }
          }
          if (ok) at = tokenOffsets[i] ?? i;
        }
        if (at >= 0) break;
      }
    }
    if (at >= 0) hits.push({ at, entry });
  }
  hits.sort((a, b) => a.at - b.at);
  const out: StreetFeedEntry[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    if (seen.has(h.entry.canonical)) continue;
    seen.add(h.entry.canonical);
    out.push(h.entry);
  }
  return out;
}
