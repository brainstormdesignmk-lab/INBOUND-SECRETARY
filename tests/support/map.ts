/** THE SHIPPED MAP IS A FIXTURE IN CI, NOT AN OPTION.
 *
 *  A map-dependent test that skips on a missing DB is a check that silently
 *  stops checking — the same lesson as `/state`: the suite went green while
 *  every geo lane was unexercised. Locally, a checkout without the map may skip
 *  (the appliance owner can run the rest); in CI (or with `LINA_REQUIRE_MAP=1`
 *  to rehearse it) the absence is a FAILURE, naming the env var to set.
 *
 *  Usage: `if (skipWithoutMap(t, map)) return;`
 */
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

export function skipWithoutMap(
  t: TestContext,
  map: { available: boolean },
  label = 'the shipped Skopje map',
): boolean {
  if (map.available) return false;
  const required = !!process.env.CI || process.env.LINA_REQUIRE_MAP === '1';
  assert.ok(!required,
    `${label} is unavailable and map-dependent tests may not skip in CI`
    + ' (set SKOPJE_POIS_DB to the shipped skopje-pois.db; LINA_REQUIRE_MAP=1 repeats the rule locally)');
  t.skip(`${label} is unavailable in this checkout`);
  return true;
}
