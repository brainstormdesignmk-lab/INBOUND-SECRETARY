/**
 * THE SERVICE LEXICON — buy vs rent, one vocabulary for every reader.
 *
 * The two families were hand-written in `BUY_RE` / `RENT_RE` with no word
 * boundaries, so «скупо» («МНОГУ СКУПО») matched the buy stem «куп» and armed
 * service=buy on a VALUE COMPLAINT. Bounded matching fixes that by
 * construction: a stem only counts when it STARTS the word.
 *
 * Deliberate exclusions live here too, once:
 *   • «рентабил-» (profitable) is not rent — the stem carries the lookahead;
 *   • «рентa» as a car-rental word is still rent (it is the same money shape).
 */

import { NB, NA } from './text';
import { normalizeMc } from '../normalize';

/** Purchase side: копува/купи/купен + продава/продажба (the listing's side).
 *  «купатило» (bathroom) shares the letters «куп» but is not a purchase: the
 *  lookahead excludes the noun family without dropping the productive stem. */
const BUY_STEMS = ['куп(?!атил)', 'kup(?!atil)', 'продажб', 'prodazb', 'продава', 'prodava', 'продав', 'prodv',
  // English purchase words (the bedroom-release class table): «buy a flat»,
  // «looking for an apartment to buy», «purchase».
  'buy', 'buys', 'buying', 'purchase', 'purchas'];
/** Tenancy side: изнајмува/издава/кирија/наем + rent(-anje, -iranje). */
const RENT_STEMS = ['изнајм', 'iznajm', 'кириј', 'kirij', 'кирја', 'kirja', 'крија', 'krija',
  'издав', 'izdav', 'издад', 'izdad', 'наем', 'naem', 'rentanj', 'rentir'];
/** «рента» is rent; «рентабил-» is a yield word, not a tenancy. */
const RENT_LOOKAHEAD = '(?!абил|abil)';

/** Fused function words that can sit directly before the service verb in a
 *  token: «дакупам», «сакамдакупам», «даизнајмам». The class is the
 *  joined/separated spelling variation, not one keyword per surface form. */
const FUSED_PREFIXES = [
  'сакам', 'сакаме', 'сакаш', 'сакаат', 'сака',
  'sakam', 'sakame', 'sakas', 'sakaat', 'saka',
  'барам', 'бараме', 'бараш', 'бараат', 'бара',
  'baram', 'barame', 'baras', 'baraat', 'bara',
  'да', 'da',
];
const FUSED_PREFIX_CHAIN = `(?:${FUSED_PREFIXES.join('|')})*`;

/** A negated service mention is NOT a market statement: «не да изнајмам» in
 *  «сакам да купам, не да изнајмам» must not compete with the buy intent. */
const NEGATED_SERVICE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:не|ne|no|not|nemoj|немој)(?:\\s+|(?=[\\p{L}]))`
  + `(?:(?:сакам|sakam|сака|saka|да|da)\\s+)*(?:${FUSED_PREFIX_CHAIN})?`
  + `(?:${BUY_STEMS.join('|')}|${RENT_STEMS.join('|')}|рент|rent)${'\\p{L}'}*`,
  'giu',
);

/** Strip service words that sit directly under a negation, so the remaining
 *  positive market mention is read on its own. */
export function stripNegatedServiceWords(text: string): string {
  return text.replace(NEGATED_SERVICE_RE, ' ');
}

function alternation(stemList: readonly string[], lookahead = '', prefix = ''): string {
  return `${NB}${prefix}(?:${stemList.map((s) => `${s}\\p{L}*`).join('|')})${lookahead}${NA}`;
}

/** The whole buy / rent family as one bounded matcher. */
export function buyPattern(): RegExp {
  return new RegExp(alternation(BUY_STEMS, '', FUSED_PREFIX_CHAIN), 'iu');
}

export function rentPattern(): RegExp {
  // The «рент(абил)» family is inflected (`\p{L}*` AFTER the lookahead): a bare
  // `рент(?!абил)(?!\p{L})` refused the very word it was written for —
  // «РЕНТАЊЕ» — because the letter after the stem is not a word boundary.
  return new RegExp(
    `(?:${alternation(RENT_STEMS, '', FUSED_PREFIX_CHAIN)}|${NB}${FUSED_PREFIX_CHAIN}рент${RENT_LOOKAHEAD}\\p{L}*${NA}|${NB}${FUSED_PREFIX_CHAIN}rent${RENT_LOOKAHEAD}\\p{L}*${NA})`,
    'iu',
  );
}

/** Compiled once — `detectService` runs on every inbound message. */
export const BUY_RE = buyPattern();
export const RENT_RE = rentPattern();

/** Does the message name BOTH deals? (the «и купување и изнајмување» answer) */
export function readServiceWords(text: string): { buy: boolean; rent: boolean } {
  const probe = stripNegatedServiceWords(`${text}\n${normalizeMc(text)}`);
  return { buy: BUY_RE.test(probe), rent: RENT_RE.test(probe) };
}

/** The service the message names, when it names exactly one. */
export function readServiceWord(text: string): 'buy' | 'rent' | undefined {
  const { buy, rent } = readServiceWords(text);
  if (buy && rent) return undefined;
  if (buy) return 'buy';
  if (rent) return 'rent';
  return undefined;
}

/** The money cue words of a deal — «за продажба», «под кирија». */
export function dealCuePattern(): string {
  return `${NB}(?:за\\s+продажба|za\\s+prodazba|за\\s+изнајмување|za\\s+iznajmuvanje|под\\s+кирија|pod\\s+kirija|на\\s+продажба|na\\s+prodazba)${NA}`;
}
