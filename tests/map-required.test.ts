// THE MAP IS REQUIRED IN CI. Every geo lane (distance, landmark, where-is,
// quarters, pins) is skipped without `skopje-pois.db`, so a CI run without the
// map used to report a green suite in which none of them executed. This guard
// makes the absence a LOUD failure there, and leaves a local checkout free to
// skip (with the reason printed by `skipWithoutMap`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import { loadConfig } from '../src/config';
import { OfflineMapStore } from '../src/geo/offlineMap';

test('CI runs with the shipped offline map — a missing DB fails, never skips', () => {
  const required = !!process.env.CI || process.env.LINA_REQUIRE_MAP === '1';
  if (!required) return; // logged by the map-dependent tests' own skip reason
  const cfg = loadConfig();
  assert.ok(process.env.SKOPJE_POIS_DB,
    'CI must set SKOPJE_POIS_DB to the shipped skopje-pois.db (a skipped geo test is not a check)');
  assert.ok(cfg.skopjePoisDb && fs.existsSync(cfg.skopjePoisDb),
    `SKOPJE_POIS_DB points at no file: ${cfg.skopjePoisDb}`);
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  assert.ok(map.available, 'the shipped map opens read-only');
  const street = map.addressRowsForStreet('Партизански одреди');
  assert.ok(street.length > 0, 'the map carries the street address rows the street lanes measure');
});
