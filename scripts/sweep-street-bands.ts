// sweep-street-bands — EVERY street the map holds must keep its own 200 m band.
//
// The owner's rule (2026-12-11 [23:58]): «until 200 m they ARE nearby to the
// street asked». A row 150 m from the street wants the band copy («Во близина
// на X имам … на 150 m, но …»), never the «немам ништо» denial. Two things
// decide that, and the sweep tests BOTH for every street the map files:
//
//   1. THE ANCHOR IS THE STREET'S OWN POINT. The lanes used `findPlace()`,
//      which answers the POI table first — so a suburb, village, school or shop
//      sharing the street's name became the ring's centre (the sweep found 200
//      such streets). The street lanes now take the point from the ADDRESS
//      table (`streetPointFromAddress`), and this sweep proves it for every
//      street: the address rows exist, the point exists, and the anchor is a
//      street to `isStreetAnchor`.
//   2. THE COPY INSIDE THE BAND NAMES THE ROW, never the absence.
//
// The ring lane refuses a name the POI table itself holds (a real place owns
// the turn — streetStockReply's veto), so those streets are counted separately
// and are NOT band violations. The stated-radius lane still answers them, and
// it must anchor the street point, which the sweep checks too.
//
// Usage: npm run audit:street-bands
// Exit code: 0 = every street keeps its band, 1 = at least one violation, or
//            the map cannot be read (a clean report is never faked; the feed is
//            optional vocabulary and its failure is noted).

import '../src/compat/node16';
import Database from 'better-sqlite3';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LandmarkService } from '../src/geo/landmarks';
import {
  isStreetAnchor, nearMissLine, streetPointFromAddress, STREET_AT_M, StreetBandLook,
} from '../src/handlers/streetBand';
import { displayPlaceName } from '../src/llm/prompts';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

interface Violation {
  street: string;
  kind: 'point' | 'predicate' | 'copy';
  detail: string;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  if (!map.available) {
    console.error(`[sweep-bands] ✗ the offline map is not at ${cfg.skopjePoisDb} — nothing to check against`);
    process.exit(1);
  }

  const db = new Db(':memory:');
  const landmarks = new LandmarkService(db, { osm: false, offlineMap: map });
  const look: StreetBandLook = {
    findPlace: (n: string) => landmarks.findPlace(n),
    rowsForStreet: (n: string) => map.addressRowsForStreet(n),
    geocode: (n: string) => map.geocodeAddress(n),
    findPoi: (n: string) => map.findPoiByName?.(n),
  };

  // THE CLIENT'S OWN FORMS: the feed writes the short spelling («Партизанска»,
  // «Ул. Рузвелтова») while the map files the official one. The ring can be
  // anchored from either. The map's list is read from its address table
  // directly: the enumeration is the audit's, not a new capability of the
  // shipped map reader.
  const mapDb = new Database(cfg.skopjePoisDb, { readonly: true, fileMustExist: true });
  const mapStreets = mapDb.prepare(
    "SELECT street AS name, COUNT(*) AS rows FROM addresses WHERE street IS NOT NULL AND street <> '' GROUP BY street ORDER BY street"
  ).all() as Array<{ name: string; rows: number }>;
  mapDb.close();
  const streetSet = new Set<string>();
  for (const s of mapStreets) streetSet.add(s.name);
  let feedNote = 'skipped';
  try {
    const res = await fetch(cfg.propertyDataUrl);
    if (res.ok) {
      const body = (await res.json()) as { properties?: Record<string, unknown>[] } | Record<string, unknown>[];
      const rows = Array.isArray(body) ? body : (body.properties ?? []);
      for (const r of rows) {
        const raw = str(r.adresa) || str(r.address);
        const street = raw.replace(/[\s,]*\d.*$/u, '').replace(/[.,;]+$/u, '').trim();
        if (street.length >= 4) streetSet.add(street);
      }
      feedNote = `${rows.length} feed row(s)`;
    } else {
      feedNote = `HTTP ${res.status} (map streets only)`;
    }
  } catch (e) {
    feedNote = `unreachable (${(e as Error).message}) — map streets only`;
  }

  const violations: Violation[] = [];
  let placeable = 0;
  let unplaceable = 0;
  let poiShadowed = 0;
  let rerouted = 0;
  const reroutedSample: string[] = [];
  for (const street of [...streetSet].sort((a, b) => a.localeCompare(b, 'mk'))) {
    // THE POINT THE STREET LANES ANCHOR: the address table, never the POI table.
    const point = streetPointFromAddress(street, look);
    if (!point) { unplaceable++; continue; }
    placeable++;
    // WHERE `findPlace` WOULD HAVE PUT THE RING (the old anchor): a non-street
    // answer is the defect this sweep exists for, so it is counted as evidence.
    const guess = landmarks.findPlace(street);
    if (guess && guess.type !== 'street') {
      rerouted++;
      if (reroutedSample.length < 5) reroutedSample.push(`«${street}» → «${guess.name}» (${guess.type ?? 'no type'})`);
    }
    // THE RING LANE REFUSES A POI-NAMED STREET (a real place owns the turn).
    if (look.findPoi?.(street)) { poiShadowed++; continue; }
    // THE ANCHOR FORM THE LANES STORE, with both spellings on the notebook.
    const anchors = [street, point.name];
    if (!isStreetAnchor(point.name, anchors, look)) {
      violations.push({
        street,
        kind: 'predicate',
        detail: `anchor «${point.name}» is not a street to the band rule`,
      });
      continue;
    }
    // …AND THE COPY A BAND ROW GETS (150 m is inside the band by definition).
    const line = nearMissLine({
      anchorName: displayPlaceName(point.name),
      isStreet: true,
      distM: 150,
      noun: 'стан',
    });
    if (/немам ништо/u.test(line)) {
      violations.push({ street, kind: 'copy', detail: line });
    }
  }

  for (const v of violations) console.log(`  ✗ ${v.kind.toUpperCase()} «${v.street}»: ${v.detail}`);
  if (reroutedSample.length) {
    console.log(`  ! findPlace would have anchored ${rerouted} street(s) at a non-street (now rerouted): ${reroutedSample.join('; ')}`);
  }
  console.log(
    `[sweep-bands] ${streetSet.size} street mention(s) (map ${mapStreets.length} + feed forms, ${feedNote}); `
    + `${placeable} placeable from the address table, ${unplaceable} with no address point, `
    + `${poiShadowed} POI-shadowed (the ring lane refuses them by design); `
    + `${violations.length} violation(s) — a row within ${STREET_AT_M} m must never be told «немам ништо».`,
  );
  map.close();
  process.exit(violations.length ? 1 : 0);
}

main().catch((e) => {
  console.error('[sweep-bands] fatal:', (e as Error).message);
  process.exit(1);
});
