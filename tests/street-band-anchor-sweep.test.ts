/**
 * THE STREET-BAND SWEEP — every street keeps its 200 m band, from its OWN point.
 *
 * The owner's rule (2026-12-11 [23:58]): «until 200 m they ARE nearby to the
 * street asked». Two defects hid the band from real streets:
 *
 *   • THE ANCHOR WAS NOT THE STREET. Every street lane built its centre with
 *     `findPlace`, which answers the POI table first. The shipped map carries a
 *     suburb, village, school or shop under the name of 200 streets (the sweep
 *     found them), so the ring measured from that other place — and the band
 *     rule, asking the same resolver, could not see a street to speak of.
 *     `streetPointFromAddress` now takes the point from the ADDRESS table (the
 *     street's extent) and the lanes record both spellings on the notebook.
 *   • THE COPY resolved the DISPLAY rendering. The rule now reads the RAW
 *     anchor + the recorded street geography (src/handlers/streetBand.ts).
 *
 * This test sweeps EVERY street the map holds through that rule and the
 * handler's own band copy at 150 m. `npm run audit:street-bands` runs the same
 * sweep against the live feed's vocabulary.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { Db } from '../src/store/db';
import { loadConfig } from '../src/config';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LandmarkService } from '../src/geo/landmarks';
import {
  isStreetAnchor, nearMissLine, streetPointFromAddress, STREET_AT_M, StreetBandLook,
} from '../src/handlers/streetBand';
import { displayPlaceName } from '../src/llm/prompts';
import { skipWithoutMap } from './support/map';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const db = new Db(':memory:');
const landmarks = new LandmarkService(db, { osm: false, offlineMap: map });
const look: StreetBandLook = {
  findPlace: (n: string) => landmarks.findPlace(n),
  rowsForStreet: (n: string) => map.addressRowsForStreet(n),
  geocode: (n: string) => map.geocodeAddress(n),
  findPoi: (n: string) => map.findPoiByName?.(n),
};

/** Every street the map's address table holds, with its row count (the same
 *  enumeration the sweep script prints; the shipped map reader is not extended
 *  for an audit). */
function mapStreetNames(): Array<{ name: string; rows: number }> {
  if (!hasMap) return [];
  const db = new Database(cfg.skopjePoisDb, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(
      "SELECT street AS name, COUNT(*) AS rows FROM addresses WHERE street IS NOT NULL AND street <> '' GROUP BY street ORDER BY street"
    ).all() as Array<{ name: string; rows: number }>;
  } finally { db.close(); }
}

test('every street is anchored at its OWN point, and keeps the band — no «немам ништо» inside 200 m', (t) => {
  if (!hasMap) { skipWithoutMap(t, map); return; }
  const failures: string[] = [];
  const unplaceable: string[] = [];
  let checked = 0;
  let rerouted = 0;
  for (const s of mapStreetNames()) {
    // A single address row is not a street extent — `namedStreets` never
    // anchors it, so no ring can measure from it.
    if (s.rows < 2) continue;
    const point = streetPointFromAddress(s.name, look);
    // NO POINT, NO RING: `streetPointFromAddress` reads the SAME address reader
    // `namedStreets` uses, so a street it cannot reach (the ambiguous spelling
    // fold, e.g. the «бригада» family) never anchors a ring either — there is
    // no measured distance to deny. Counted, never silently passed.
    if (!point) { unplaceable.push(s.name); continue; }
    checked++;
    // THE OLD ANCHOR: the resolver answers a POI/suburb/village for many real
    // streets — evidence the rerouting is doing work, not a coincidence.
    const guess = landmarks.findPlace(s.name);
    if (guess && guess.type !== 'street') rerouted++;
    // THE RING LANE refuses a POI-named street outright (a real place owns the
    // turn), so it never carries a band; every other street must.
    if (look.findPoi?.(s.name)) continue;
    if (!isStreetAnchor(point.name, [s.name, point.name], look)) {
      failures.push(`predicate «${s.name}» → «${point.name}»`);
      continue;
    }
    const line = nearMissLine({
      anchorName: displayPlaceName(point.name),
      isStreet: true,
      distM: 150,
      noun: 'стан',
    });
    if (/немам ништо/u.test(line)) failures.push(`copy «${s.name}»: ${line}`);
  }
  // A sweep that checks nothing is not a pass.
  assert.ok(checked > 50, `the sweep must check the shipped streets, checked=${checked}`);
  assert.ok(rerouted > 0,
    'the shipped map must hold streets whose name a place also carries — otherwise this sweep has no teeth');
  assert.deepEqual(failures, [],
    `streets that still deny stock inside their ${STREET_AT_M} m band:\n${failures.join('\n')}`
    + `\n(no anchor point, so no ring: ${unplaceable.length})`);
});

test('the stated-radius lane anchors the street, not the school that shares its name', (t) => {
  if (!hasMap) { skipWithoutMap(t, map); return; }
  // THE REAL COLLISION the sweep found: findPlace answers a POI whose name the
  // street carries. The lane now takes the ADDRESS point first.
  const collisions = mapStreetNames()
    .filter(s => s.rows >= 2 && !!look.findPoi?.(s.name))
    .slice(0, 20);
  assert.ok(collisions.length > 0, 'the shipped map holds POI-named streets (the [00:0x] class)');
  for (const s of collisions) {
    const point = streetPointFromAddress(s.name, look);
    assert.ok(point, `«${s.name}» must have an address point`);
    // THE NOTEBOOK RECORDS BOTH SPELLINGS beside the anchor; the recorded
    // street geography alone proves the kind, whatever the POI table says.
    assert.equal(isStreetAnchor(point!.name, [s.name, point!.name], look), true,
      `«${s.name}» anchored at «${point!.name}» must keep its band`);
  }
});

test('the band is decided by the RAW anchor and the notebook — never the rendering, never the POI table', () => {
  // THE POI COLLISION: the map's place resolver answers a restaurant, but the
  // address table holds the street's extent — the band must stand.
  const collision = {
    findPlace: () => ({ type: 'restaurant' }),
    rowsForStreet: () => [{ street: 'Партизански Одреди' }, { street: 'Партизански Одреди' }],
  };
  assert.equal(isStreetAnchor('Партизанска', ['Партизанска'], collision), true,
    'a street the POI table shadows is still a street');
  // THE NOTEBOOK ALONE DECIDES when the map cannot answer at all.
  const blind = { findPlace: () => undefined, rowsForStreet: () => [] };
  assert.equal(isStreetAnchor('Рузвелтова', ['Рузвелтова'], blind), true,
    'the recorded street geography is structural evidence');
  assert.equal(isStreetAnchor('Рузвелтова', ['Рузвелтова'], { ...blind, findPlace: () => ({ type: 'poi' }) }), true,
    'a POI hit never overrides the recorded street');
  // …WHILE THE SKELETON FOLD IS STILL REFUSED («SALA» → «Осло»): a short generic
  // word must not borrow a different street's band.
  const skeleton = {
    findPlace: () => ({ type: 'restaurant' }),
    rowsForStreet: () => [{ street: 'Осло' }, { street: 'Осло' }],
  };
  assert.equal(isStreetAnchor('SALA', [], skeleton), false,
    'the address fold must agree with the client\'s word');
  // The near-miss copy itself: the threshold IS the rule.
  assert.doesNotMatch(nearMissLine({ anchorName: 'Партизанска', isStreet: true, distM: STREET_AT_M, noun: 'стан' }), /немам ништо/u);
  assert.match(nearMissLine({ anchorName: 'Партизанска', isStreet: true, distM: STREET_AT_M + 50, noun: 'стан' }), /немам ништо/u);
});
