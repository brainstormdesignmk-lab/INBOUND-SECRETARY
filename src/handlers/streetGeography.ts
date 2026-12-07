// ONE STREET READER FOR THE FUNNEL AND THE SWEEP.
//
// The street→area answer was built in `InboundHandler`, and any audit written
// beside it would have been a second opinion: the sweep could certify a street
// the handler refuses (or miss one it serves) because the two sampled
// differently. This module is the ONE definition of
//   rows → samples → areas → consensus,
// with the map and the feed's area reader injected, so
// `scripts/sweep-feed-streets.ts` and the live discovery hook read a street
// through the same code.

import { streetSampleRows } from '../geo/streetArea';
import { areaKey } from '../data/properties';

/** The one map capability a street answer needs (`OfflineMapStore` satisfies
 *  it structurally). */
export interface StreetRowSource {
  addressRowsForStreet(street: string): Array<{ street: string; housenumber: string; lat: number; lon: number }>;
}

export interface StreetEvidence {
  /** Every address row the map holds for the street (extent, not a centroid). */
  rows: Array<{ street: string; housenumber: string; lat: number; lon: number }>;
  /** The rows actually sampled — both ends and the middle. */
  samples: Array<{ street: string; housenumber: string; lat: number; lon: number }>;
  /** The area each sample produced, in the FEED's vocabulary. */
  areas: Array<string | undefined>;
  /** The strict consensus, or undefined when the street is split/unknown. */
  area?: string;
}

/** THE STREET'S AREA IS A CONSENSUS, NEVER A CENTROID.
 *
 *  The answer is accepted only when at least TWO rows produced an area and
 *  every one of them agrees (parenthetical variants of one tag are the same
 *  area through `areaKey`). A street that straddles two areas — or whose
 *  samples disagree for any reason — returns undefined and the funnel keeps
 *  asking, exactly as before. This is the difference between reading a street
 *  and guessing a district. */
export function streetAreaConsensus(areas: Array<string | undefined>): string | undefined {
  const found = areas.filter((a): a is string => !!a && !!a.trim());
  if (found.length < 2) return undefined;
  const wanted = areaKey(found[0]!);
  if (!found.every(a => areaKey(a) === wanted)) return undefined;
  // Prefer the feed's bare spelling when both forms were produced; the
  // parenthetical ("Центар (населба)") is an internal tag, not an answer.
  return found.map(a => a.trim()).sort((a, b) => a.length - b.length)[0];
}

/** Read one street name: the map's rows, three samples, the feed's areas, the
 *  strict consensus. `areaAt` is the product's own reader (see
 *  handlers/areaPlace.ts), never a parallel implementation. */
export async function streetEvidence(
  street: string,
  map: StreetRowSource,
  areaAt: (lat: number, lon: number) => Promise<string | undefined>,
): Promise<StreetEvidence> {
  const rows = map.addressRowsForStreet(street);
  if (rows.length < 2) return { rows, samples: [], areas: [] };
  const samples = streetSampleRows(rows);
  const areas: Array<string | undefined> = [];
  for (const row of samples) areas.push(await areaAt(row.lat, row.lon));
  return { rows, samples, areas, area: streetAreaConsensus(areas) };
}
