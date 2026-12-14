// THE STREET'S OWN BAND — one rule, one copy, for every lane that anchors a
// street (the owner's 2026-12-11 [23:58] rule: «until 200 m they ARE nearby to
// the street asked»).
//
// WHY THIS IS A MODULE AND NOT THREE INLINE CHECKS. The band used to live inside
// `nearMissSentence` as `findPlace(displayPlaceName(poiAnchor))?.type ===
// 'street'`. That reads the DISPLAY rendering of the anchor and a resolver that
// answers the POI table first, so two real streets still took the «немам ништо»
// denial inside 200 m:
//   • a street whose name the POI table also holds (the POI wins, type is not
//     'street'); and
//   • a street whose display rendering is not a map key (the raw anchor
//     resolved, the rendered one did not).
// The map's ADDRESS table is the street evidence, never a second opinion, and
// the sweep (`scripts/sweep-street-bands.ts`) runs this same predicate over
// every street the map holds — a sweep with its own copy of the rule could
// certify an answer the handler does not give.

import { normalizeLocation, placeLooseKey } from '../data/properties';
import { streetKey } from '../geo/offlineMap';

/** A row within 200 m of the street's CENTRE stands AT that street: it is
 *  served for a street ask even when the feed files it on another one, and the
 *  reply says it is not literally on the street. Beyond this band (and inside
 *  the 1 km ring) the row is «во близина на» the street, never AT it. */
export const STREET_AT_M = 200;

/** THE WIDEN THE CLIENT CAN PICK (the owner's 2026-12-13 rule): when no row
 *  sits inside the 200 m band, the serve ASKS «дали би Ви одговарало нешто
 *  подалеку од X?» and only a yes measures to this cap. 500 m is never the
 *  default: a street answer is stock AT the street unless the client released
 *  the band himself (the [13:34] capture: a flat 970 m away was served under
 *  the street, and the card stated the walk as if it were the street's). */
export const STREET_FAR_M = 500;

/** The map capabilities the rule needs (OfflineMapStore satisfies it
 *  structurally; a test may pass a stub). */
export interface StreetBandLook {
  /** The ONE place resolver (`LandmarkService.findPlace`): POI table first,
   *  address table as the street fallback. */
  findPlace(name: string): { type?: string | null } | undefined;
  /** Every address row the map holds for the street (extent, not a centroid). */
  rowsForStreet(name: string): ReadonlyArray<{ street: string; lat?: number; lon?: number }> | undefined;
  /** The address→point resolver (the map's own street centroid). */
  geocode?(name: string): { lat: number; lon: number } | undefined;
  /** The POI table only — the ring's "a place owns the turn" veto. */
  findPoi?(name: string): unknown | undefined;
}

/** THE STREET'S OWN POINT — the ADDRESS table, never the POI table.
 *
 *  `findPlace` answers the POI table first, and the map holds suburbs,
 *  villages, schools and shops under the same names streets carry: the
 *  street-band sweep found 200 streets where it returned one of those (a
 *  suburb's centroid, «ОУ Васил Главинов», an address row with a house
 *  number). A ring built on that point measures from the wrong place and the
 *  band cannot see the street, so every street lane takes its centre HERE:
 *  the address rows are the street's extent, `geocode` its own point, and the
 *  first row's coordinates the last resort. */
export function streetPointFromAddress(
  street: string,
  look: StreetBandLook,
): { name: string; lat: number; lon: number } | undefined {
  try {
    const rows = look.rowsForStreet(street) ?? [];
    if (rows.length === 0) return undefined;
    const name = (rows[0]?.street || street).trim();
    const geo = look.geocode?.(name);
    const lat = geo?.lat ?? rows[0]?.lat;
    const lon = geo?.lon ?? rows[0]?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') return undefined;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return undefined;
    return { name, lat, lon };
  } catch { return undefined; }
}

/** DOES A RESOLVED STREET NAME ACTUALLY BELONG TO THE CLIENT'S WORD? The map's
 *  address lookup folds by a consonant skeleton, so a SHORT generic word can
 *  bind a completely different street: «SALA» (the tail of «Универзална
 *  Сала») came back as the two rows of «Осло» in Карпош III, the street reader
 *  recorded it, and the funnel built a pair around a street nobody named. An
 *  exact key or a real stem (inflection stripped) is agreement; a long shared
 *  prefix covers the map's own spelling fold. A vowel-skeleton collision
 *  shares no leading letters and is refused. */
export function streetNameAgrees(cand: string, resolved: string): boolean {
  const a = streetKey(cand).replace(/[^a-z0-9]/gu, '');
  const words = streetKey(resolved).split(/[^a-z0-9]+/u).filter(Boolean);
  if (!a || words.length === 0) return false;
  const stem = (s: string): string => s.replace(/[aeiou]+$/u, '');
  for (const w of words) {
    if (w === a || stem(w) === stem(a)) return true;
    let n = 0;
    while (n < a.length && n < w.length && a[n] === w[n]) n++;
    if (n >= 4) return true;
  }
  return false;
}

/** IS THE RING'S ANCHOR A STREET? Three evidences, in this order:
 *
 *   1. THE NOTEBOOK SAYS SO — the street geography lanes record the street
 *      (`streetAnchor`/`streetAnchors`); a loose-key echo of the anchor is
 *      structural evidence and never needs the map again. This is what makes
 *      the rule independent of how a name was displayed or spelled.
 *   2. THE PLACE RESOLVER ANSWERS A STREET — the address fallback's
 *      `type:'street'`.
 *   3. THE ADDRESS TABLE HOLDS THE EXTENT — at least two rows, and the resolved
 *      spelling must AGREE with the client's word (`streetNameAgrees`). This
 *      leg catches the street the POI table shadows: a mall or a bus stop with
 *      the same name wins `findPlace`, but the address rows still prove the
 *      street exists, and the client standing 50 m from it must never be told
 *      there is nothing nearby.
 *
 *  The RAW anchor is the argument — never a display rendering. */
export function isStreetAnchor(
  rawAnchor: string | undefined,
  streetAnchors: ReadonlyArray<string> | undefined,
  look: StreetBandLook,
): boolean {
  const raw = (rawAnchor ?? '').trim();
  if (!raw) return false;
  const key = placeLooseKey(normalizeLocation(raw)).trim();
  if (key) {
    for (const s of streetAnchors ?? []) {
      if (placeLooseKey(normalizeLocation(s)).trim() === key) return true;
    }
  }
  try {
    if (look.findPlace(raw)?.type === 'street') return true;
  } catch { /* the resolver is evidence, never a crash */ }
  try {
    const rows = look.rowsForStreet(raw) ?? [];
    if (rows.length >= 2 && streetNameAgrees(raw, rows[0]?.street ?? '')) return true;
  } catch { /* no address table: the resolver's answer stands */ }
  return false;
}

/** ONE SENTENCE FOR A PLACE THAT HOLDS NO MATCHING CARD (the owner's [16:44]
 *  note, both paths): the empty claim, the nearest stock with its measured
 *  distance, and the question. It never says the row FITS (it was excluded
 *  from the selection by definition) and never says it does not — it names it
 *  and lets the client decide.
 *
 *  WITHIN THE STREET'S OWN BAND THERE IS NO ABSENCE (the owner's [23:58]
 *  rule): a flat standing 150 m from Партизанска IS stock near Партизанска, so
 *  the sentence may not open with «немам ништо» — the street had the row all
 *  along, and the client read the denial as the appliance losing it. The row is
 *  named at the street and only the CRITERIA miss is stated. */
export function nearMissLine(a: {
  /** The client-facing anchor name (`displayPlaceName`). */
  anchorName: string;
  /** `isStreetAnchor` for the RAW anchor. */
  isStreet: boolean;
  distM: number;
  /** The row's property noun («стан», «куќа», …). */
  noun: string;
}): string {
  const name = a.anchorName;
  const dist = a.distM < 1000
    ? `${Math.max(10, Math.round(a.distM / 10) * 10)} m`
    : `${(a.distM / 1000).toFixed(1).replace('.', ',')} km`;
  if (a.isStreet && a.distM <= STREET_AT_M) {
    return `Во близина на ${name} имам ${a.noun} на ${dist}, но не одговара на сите Ваши критериуми.`
      + ' Дали сакате да Ви го покажам?';
  }
  return `Околу ${name || 'оваа локација'} во моментов немам ништо што одговара на овие критериуми,`
    + ` а најблиску што имам е ${a.noun} на ${dist}. Дали сакате да Ви го покажам?`;
}
