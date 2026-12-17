/**
 * ANCHOR NAME RULES (Classes 2 and 3 — mixed anchor and primary anchor).
 *
 * The map's OSM import carries geocoder placeholders ("Прашка 24а тука
 * некаде") and house-number viewpoints ("Teodosij Gologanov 63", "Prashka
 * 24a"). They are not anchor names a client was given:
 *
 *   - the uncertainty marker ("тука некаде" = "somewhere around here") must
 *     never reach a reply as part of an anchor name;
 *   - a house-number point ("<street> <number>") is a SECONDARY location
 *     reference when the client named the street itself. It never replaces the
 *     street anchor and never prints as "N m from <street> <number>".
 */

/** The geocoder uncertainty marker in both scripts. */
const UNCERTAIN_MARKER_RE = /\s*(?:тука\s*некаде|tuka\s*nekade|tuka\s*negde)(?=[\s.,;:!?)]|$)\s*/iu;

/** Does this anchor name carry the geocoder uncertainty marker? */
export function hasUncertainMarker(name: string): boolean {
  return UNCERTAIN_MARKER_RE.test(String(name ?? ''));
}

/** The display name without the uncertainty marker (trimmed, collapsed). */
export function cleanAnchorName(name: string): string {
  return String(name ?? '')
    .replace(UNCERTAIN_MARKER_RE, ' ')
    .replace(/\s+/gu, ' ')
    .replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/gu, '')
    .trim();
}

/** A house-number point: a name ending in a house number ("Прашка 24а",
 *  "Prashka 24a", "Митрополит Теодосиј Гологанов 96"). A street name that
 *  itself carries a number ("11 Октомври", "Кеј 13 Ноември") is excluded: the
 *  number must carry an optional letter suffix and stand after a word. */
export function isHouseNumberPoint(name: string): boolean {
  const clean = cleanAnchorName(name);
  if (!clean) return false;
  if (/^\d{1,2}\s+\p{L}/u.test(clean)) return false; // date-named street
  // The spacing typo fuses the number to the street («Прашка24а»).
  return /\p{L}[\p{L}.'-]*\s*\d{1,4}\s*[а-яa-z]?(?:\s*\/\s*\d+)?$/iu.test(clean);
}

/** The street part of a house-number point ("Прашка 24а" → "Прашка"). */
export function houseNumberStreet(name: string): string {
  const clean = cleanAnchorName(name);
  if (!isHouseNumberPoint(clean)) return '';
  return clean.replace(/\s*\d{1,4}\s*[а-яa-z]?(?:\s*\/\s*\d+)?\s*$/iu, '').trim();
}

/** Is this name a house-number point for the given street? */
export function isHousePointOf(name: string, street: string): boolean {
  const streetPart = houseNumberStreet(name);
  if (!streetPart || !street.trim()) return false;
  const a = streetPart.toLowerCase();
  const b = street.trim().toLowerCase();
  return a === b || a.includes(b) || b.includes(a);
}

/** Is a place name unfit to be a primary anchor at all? */
export function isUnusableAnchorName(name: string): boolean {
  return !cleanAnchorName(name);
}
