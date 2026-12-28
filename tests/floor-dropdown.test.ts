// BUG 3 — THE FLOOR DROPDOWN VALUES (web app + public-properties + inbound).
//
// The property form only offered приземје, 1..30, последен and недефиниран, so
// an operator could not enter the two real non-numbered storeys сутерен and
// поткровје. They are encoded in the numeric floor column as sentinels:
//   сутерен  → -1
//   поткровје → -2
// The public-properties edge function translates the sentinels back to the
// Macedonian labels (`kat`), and the inbound mapper/answers understand them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { mapRow } from '../src/data/properties';
import { buildInfoAnswer, detectInfoFacets } from '../src/llm/infoAnswer';
import { buildMoreInfoAnswer } from '../src/llm/moreInfo';
import {
  FLOOR_ATTIC,
  FLOOR_BASEMENT,
  FLOOR_GROUND,
  FLOOR_LAST,
  floorToSelect,
  selectToFloor,
} from '../../../../PROJECTS/realestate_app_lovable/src/lib/propertyForm';

// Use cwd, not import.meta.url: the compiled test runner bundles to dist-test/
// under CommonJS, where import.meta.url is undefined and would point at the
// wrong tree even if present. The test runner always runs from the repo root.
const ROOT = process.cwd();
const WEB_APP = '/home/metropolis3/Documents/PROJECTS/realestate_app_lovable';

/** Extract the exported feedStoreyLabel from an edge-function source and run
 *  it directly — the Deno file cannot be imported into Node because it calls
 *  serve() and imports a remote URL at module top level. */
function loadEdgeStoreyLabel(file: string): (floor: unknown) => unknown {
  const src = fs.readFileSync(file, 'utf8');
  const m = /export function feedStoreyLabel\(floor: unknown\): unknown \{[\s\S]*?\n\}/u.exec(src);
  assert.ok(m, `${file} carries the feedStoreyLabel helper`);
  const js = m[0]
    .replace(/^export /u, '')
    .replace('(floor: unknown): unknown', '(floor)');
  const fn = new Function(`${js}; return feedStoreyLabel;`)() as
    (floor: unknown) => unknown;
  return fn;
}

test('web property form: сутерен and поткровје are real dropdown values with sentinel round-trip', () => {
  assert.equal(FLOOR_BASEMENT, 'сутерен');
  assert.equal(FLOOR_ATTIC, 'поткровје');
  assert.deepEqual(selectToFloor('сутерен'), { floor: -1, is_last_floor: false });
  assert.deepEqual(selectToFloor('поткровје'), { floor: -2, is_last_floor: false });
  assert.deepEqual(selectToFloor('приземје'), { floor: 0, is_last_floor: false });
  assert.deepEqual(selectToFloor('последен'), { floor: null, is_last_floor: true });
  assert.deepEqual(selectToFloor('3'), { floor: 3, is_last_floor: false });
  assert.equal(floorToSelect(-1), 'сутерен');
  assert.equal(floorToSelect(-2), 'поткровје');
  assert.equal(floorToSelect(0), 'приземје');
  assert.equal(floorToSelect(3), '3');
  assert.equal(floorToSelect('сутерен'), 'сутерен');
  assert.equal(floorToSelect('поткровје'), 'поткровје');
  assert.equal(floorToSelect(-1, true), FLOOR_LAST, 'the last-floor flag still wins');

  // The dropdown in the real view renders BOTH new options with the constants.
  const view = fs.readFileSync(
    path.join(WEB_APP, 'src/components/PropertyDetailView.tsx'), 'utf8');
  const importBlock = /import\s*\{([^}]*)\}\s*from\s*"@\/lib\/propertyForm"/su.exec(view)?.[1] ?? '';
  assert.ok(importBlock.includes('FLOOR_BASEMENT') && importBlock.includes('FLOOR_ATTIC'),
    'the view imports both floor constants from the one form mapping');
  assert.match(view, /<SelectItem value=\{FLOOR_BASEMENT\}>Сутерен<\/SelectItem>/u);
  assert.match(view, /<SelectItem value=\{FLOOR_ATTIC\}>Поткровје<\/SelectItem>/u);
});

test('public-properties edge function (both copies) emits the Macedonian storey labels', () => {
  for (const file of [
    path.join(ROOT, 'supabase/functions/public-properties/index.ts'),
    path.join(WEB_APP, 'supabase/functions/public-properties/index.ts'),
  ]) {
    const src = fs.readFileSync(file, 'utf8');
    assert.match(src, /kat:\s*feedStoreyLabel\(p\.floor\)/u,
      `${file} must route kat through feedStoreyLabel`);
    const label = loadEdgeStoreyLabel(file);
    assert.equal(label(-1), 'сутерен', `${file}: -1 → сутерен`);
    assert.equal(label(-2), 'поткровје', `${file}: -2 → поткровје`);
    assert.equal(label(0), 0, `${file}: приземје stays 0`);
    assert.equal(label(3), 3, `${file}: a normal storey stays numeric`);
  }
});

test('built web app bundle (when present) contains both new floor options', () => {
  const distIndex = path.join(WEB_APP, 'dist/index.html');
  if (!fs.existsSync(distIndex)) return; // clean checkout: no local build artifact
  const html = fs.readFileSync(distIndex, 'utf8');
  const m = /src="\/assets\/(index-[^"]+\.js)"/u.exec(html);
  assert.ok(m, 'dist/index.html references the built entry bundle');
  const bundle = path.join(WEB_APP, 'dist/assets', m[1]!);
  assert.ok(fs.existsSync(bundle), `the served bundle exists: ${bundle}`);
  const js = fs.readFileSync(bundle, 'utf8');
  assert.ok(js.includes('Сутерен') && js.includes('Поткровје'),
    'the built bundle served to the browser contains Сутерен and Поткровје (run the web app build after source edits)');
});

test('inbound reads the sentinel storeys and answers them correctly', () => {
  const row = (over: Record<string, unknown>) => ({
    evidenten_broj: '53', naslov: 'Ул. Тест 1', naselba: 'Аеродром',
    cena_eur: 55000, povrsina_m2: 44, tip_na_sobi: 'Двособен', servis: 'Купување',
    ...over,
  });
  assert.equal(mapRow(row({ kat: 'сутерен' }))!.floor, -1);
  assert.equal(mapRow(row({ kat: 'поткровје' }))!.floor, -2);
  assert.equal(mapRow(row({ kat: -1 }))!.floor, -1);
  assert.equal(mapRow(row({ kat: -2 }))!.floor, -2);
  assert.equal(mapRow(row({ kat: 'приземје' }))!.floor, 0);

  const basement = mapRow(row({ kat: 'сутерен' }))!;
  const attic = mapRow(row({ kat: 'поткровје' }))!;
  const facets = detectInfoFacets('NA KOJ KAT E ?')!;
  assert.equal(facets.floor, true);
  assert.equal(buildInfoAnswer(basement, facets), 'Се наоѓа во сутерен.');
  assert.equal(buildInfoAnswer(attic, facets), 'Се наоѓа во поткровје.');
  assert.match(buildMoreInfoAnswer(attic, { facets: ['floor'] }), /Се наоѓа во поткровје\./u);
  assert.equal(mapRow(row({ kat: 'поткровје', vkupno_katovi: 'поткровје' }))!.totalFloors, undefined,
    'a storey label is never the building height');
});
