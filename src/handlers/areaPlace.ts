// THE AREA A MAP POINT SITS IN — one reader for the handler, the street sweep
// and any future tool.
//
// The client names a landmark or a street; the funnel needs the FEED's word for
// the district it lies in (the cards, `locPrep` and the area asks all speak the
// bank's vocabulary). Three sources decide, in this order, and each one exists
// because a field capture proved the others wrong:
//
//   1. THE PLACE THAT IS ITSELF AN AREA («Водно»): the rows tagged with the
//      place's own name ARE the answer — a vote would hand a settlement to a
//      neighbouring tag.
//   2. THE MAP'S OWN QUARTER, when the feed uses it: OSM tags the city's
//      quarters as `suburb` rows, and around ТЦ Лептокарија the Центар rows
//      outvoted Карпош III, locking an anchored search to the wrong district.
//   3. THE FEED'S ADDRESS EVIDENCE: a row whose OWN ADDRESS names the place IS
//      the property at that place (the agency recorded it there), so its tag
//      outranks a neighbours' vote (ТЦ Олимпико).
//   4. THE NEIGHBOURS' VOTE among feed rows within AREA_DERIVE_M, ties to the
//      nearest row's area.
//
// This was `InboundHandler.areaAtPlace` / `mapAreaInFeed`. It is extracted so
// `scripts/sweep-feed-streets.ts` audits the streets through the SAME reader
// the funnel uses: a sweep with its own opinion would certify answers the bot
// never gives.

import { distM } from '../geo/precision';
import { areaKey, normalizeLocation, placeLooseKey } from '../data/properties';
import { displayAreaName } from '../llm/prompts';

/** The feed rows an area answer reads (Property is structurally assignable). */
export interface AreaFeedRow {
  location?: string | null;
  address?: string | null;
  lat?: number | null;
  lon?: number | null;
}

/** The one map capability this reader needs (`OfflineMapStore` and
 *  `LandmarkService` both satisfy it structurally). */
export interface AreaLabelSource {
  areaAt(lat: number, lon: number, maxM?: number): { name: string } | undefined;
}

/** How far a feed row may be from the point and still testify about its area.
 *  Beyond this radius nothing is assumed: a landmark two neighborhoods away is
 *  not evidence of an area. */
export const AREA_DERIVE_M = 1500;

/** The feed's own spelling of the map's quarter for a point, when the bank has
 *  a row tagged with it within the honest radius. Returns the COLUMN value
 *  ("Карпош III"), never the map's ("Карпош 3"). */
export function mapAreaInFeed(
  point: { lat: number; lon: number },
  rows: AreaFeedRow[],
  areas?: AreaLabelSource,
): string | undefined {
  const label = areas?.areaAt(point.lat, point.lon)?.name;
  if (!label) return undefined;
  // THE NUMERAL IS PART OF THE NAME (the [23:00] СЈО capture): `locMatches`
  // compares the words and drops the numeral, so the map's quarter «Карпош 1»
  // matched a feed row tagged «Карпош III» 1.2 km away. `areaKey` folds digits
  // and roman numerals to one key, so I/II/III/IV stay distinct and the feed's
  // parenthetical («Центар (населба)») still equals its bare form.
  const wanted = areaKey(label);
  const hit = rows.find(p => !!p.location
    && areaKey(p.location) === wanted
    && typeof p.lat === 'number' && typeof p.lon === 'number' && p.lat !== 0 && p.lon !== 0
    && distM(point.lat, point.lon, p.lat, p.lon) <= AREA_DERIVE_M);
  return hit?.location ?? undefined;
}

/** The area a map point sits in, in the FEED's vocabulary. `rows` is the feed's
 *  full stock list (the caller already has it for other decisions). */
export async function areaAtPlace(
  point: { lat: number; lon: number; name?: string },
  rows: AreaFeedRow[],
  areas?: AreaLabelSource,
): Promise<string | undefined> {
  try {
    const near = rows
      .filter(p => typeof p.lat === 'number' && typeof p.lon === 'number' && p.lat !== 0 && p.lon !== 0 && !!p.location)
      .map(p => ({ loc: p.location as string, addr: (p.address ?? '').trim(), d: distM(point.lat, point.lon, p.lat as number, p.lon as number) }))
      .filter(x => x.d <= AREA_DERIVE_M)
      .sort((a, b) => a.d - b.d);
    if (near.length === 0) return undefined;
    // A PLACE THAT IS ITSELF AN AREA (the [20:56] replay): «Водно» is one of
    // the feed's own locations, so the rows tagged «Водно» ARE the answer —
    // the vote must not hand the settlement to a neighbouring tag and say
    // «кај Водно (Центар)», inventing a district for a place the bank names
    // as an area itself.
    if (point.name) {
      const wanted = placeLooseKey(normalizeLocation(point.name)).trim();
      const self = near.find(x => placeLooseKey(normalizeLocation(displayAreaName(x.loc))).trim() === wanted);
      if (self) return self.loc;
    }
    // THE MAP'S OWN QUARTER (see mapAreaInFeed). Used only when the FEED itself
    // uses the area: the client's cards must speak the bank's vocabulary, and
    // a quarter the bank never tags must not replace the feed's own district.
    const mapTag = mapAreaInFeed(point, rows, areas);
    if (mapTag) return mapTag;
    // THE ADDRESS EVIDENCE (the [11:07] capture): a row whose OWN ADDRESS names
    // the place IS the property at that place — the agency recorded it there —
    // so its area tag outranks the neighbours' vote. ТЦ Олимпико: EB 62 sits
    // 247 m away with address "Тц Олимпико" and area "Тафталиџе", while two
    // Карпош III rows inside the 1.5 km ring won the vote — the funnel then
    // told the client his house was in Карпош III and served the Тафталиџе
    // card in the same breath. A place the addresses do not name keeps the
    // vote below (a landmark is not evidence of the nearest row's area).
    const placeWords = new Set(placeLooseKey(normalizeLocation(point.name ?? ''))
      .split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 5));
    if (placeWords.size > 0) {
      for (const x of near) {
        if (!x.addr) continue;
        const addrWords = placeLooseKey(normalizeLocation(x.addr)).split(/[^\p{L}\p{N}]+/u);
        if (addrWords.some(w => placeWords.has(w))) return x.loc;
      }
    }
    const votes = new Map<string, number>();
    for (const x of near) votes.set(x.loc, (votes.get(x.loc) ?? 0) + 1);
    let best = near[0].loc;
    let bestVotes = 0;
    for (const [loc, n] of votes) {
      // Ties resolve to the NEAREST row's area (near is distance-sorted).
      const nearer = near[0].loc === loc;
      if (n > bestVotes || (n === bestVotes && nearer)) { best = loc; bestVotes = n; }
    }
    return best;
  } catch { return undefined; }
}
