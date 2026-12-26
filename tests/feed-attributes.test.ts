// The property card stores terrace / basement / AC, but until feed v11 the
// public-properties select never asked for them — so Lina always answered
// "немам податок" for questions the agency HAD answered on the card.
// These tests pin the feed keys to the feature phrases the replies use.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { absentFeaturePhrases, featurePhrases, mapRow, PropertyService } from '../src/data/properties';
import { findProjectRoot } from './helpers/project-root';

const feedRow = (extra: Record<string, unknown>) => ({
  evidenten_broj: '95',
  naslov: 'Стан 3-собен',
  adresa: 'ЦРВЕНА ВОДА',
  naselba: 'Центар',
  cena_eur: 204000,
  povrsina_m2: 74,
  servis: 'Продава',
  ...extra,
});

test('feed v11: terrace/basement/AC YES become answerable features', () => {
  const r = feedRow({ terasa: 'Да', podrum: 'Да', klima: 'Да' });
  const features = featurePhrases(r);
  assert.ok(features.includes('тераса'), features.join(' | '));
  assert.ok(features.includes('подрум'), features.join(' | '));
  assert.ok(features.includes('клима'), features.join(' | '));
});

test('feed v11: explicit NO is a known fact, not missing data', () => {
  const r = feedRow({ terasa: 'Не', podrum: 'Не', klima: 'Не' });
  const absent = absentFeaturePhrases(r);
  assert.ok(absent.includes('тераса'), absent.join(' | '));
  assert.ok(absent.includes('подрум'), absent.join(' | '));
  assert.ok(absent.includes('клима'), absent.join(' | '));
  assert.deepEqual(featurePhrases(r).filter(f => ['тераса', 'подрум', 'клима'].includes(f)), []);
});

test('feed v11: missing attributes are neither present nor absent', () => {
  const r = feedRow({});
  const both = [...featurePhrases(r), ...absentFeaturePhrases(r)];
  for (const f of ['тераса', 'подрум', 'клима']) {
    assert.ok(!both.includes(f), `${f} must stay unknown, got ${both.join(' | ')}`);
  }
});

test('feed v11: total_floors reaches Lina as the building storey count', () => {
  const p = mapRow(feedRow({ kat: 3, vkupno_katovi: 7 }));
  assert.ok(p);
  assert.equal(p!.floor, 3);
  assert.equal(p!.totalFloors, 7);
});

test('feed v11: "Не е наведено" storeys stay unknown (no 0-storey building)', () => {
  const p = mapRow(feedRow({ kat: 'Не е наведено', vkupno_katovi: 'Не е наведено' }));
  assert.ok(p);
  assert.equal(p!.floor, undefined);
  assert.equal(p!.totalFloors, undefined);
});

test('feed v11: a 0 total_floors from the old empty card is not a building', () => {
  const p = mapRow(feedRow({ kat: 0, vkupno_katovi: 0 }));
  assert.ok(p);
  assert.equal(p!.floor, 0, 'приземје is floor 0');
  assert.equal(p!.totalFloors, undefined, '0 storeys must stay unknown');
});

// The live query hides rows whose available_from is in the future; the feed's
// `taken` list carries them (operator brief 2026-12-22) so a taken rental is
// not indistinguishable from an EB that does not exist.
test('feed v12: `taken` rows parse with service and system release date', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    properties: [feedRow({})],
    taken: [
      { evidenten_broj: 61, servis: 'Издава', available_from: '2026-02-06' },
      { evidenten_broj: 70, servis: 'Продава', available_from: '2026-03-01' },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
  try {
    const svc = new PropertyService('http://fake-feed-v12');
    const live = await svc.getAll();
    assert.equal(live.length, 1, 'live list still parses');
    const rent = await svc.getTakenByEb(61);
    assert.equal(rent?.service, 'rent');
    assert.equal(rent?.availableFrom, '2026-02-06');
    const sale = await svc.getTakenByEb(70);
    assert.equal(sale?.service, 'buy');
    assert.equal(await svc.getTakenByEb(999), undefined, 'unknown EB stays missing');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// SELL reads the clean price field (`cista_cena_eur`); 0/null stays unknown
// (owner asked for clean price, never quoted the agency price). RENT clean
// price IS the agency rent price — the clean field is sell-only and ignored.
// Pinned here so a feed source regression cannot drop it.
test('feed v13: SELL cista_cena_eur maps to owner clean price and 0/null stays unknown', () => {
  assert.equal(mapRow(feedRow({ cista_cena_eur: 180000 }))!.cleanPrice, 180000);
  assert.equal(mapRow(feedRow({ cista_cena_eur: null }))!.cleanPrice, undefined);
  assert.equal(mapRow(feedRow({ cista_cena_eur: 0 }))!.cleanPrice, undefined);
});

test('feed v13: RENT clean price equals the agency rent price, ignoring cista_cena_eur', () => {
  assert.equal(mapRow(feedRow({ servis: 'Издава', cena_eur: 300, cista_cena_eur: null }))!.cleanPrice, 300);
  assert.equal(mapRow(feedRow({ servis: 'Издава', cena_eur: 300, cista_cena_eur: 280 }))!.cleanPrice, 300);
  assert.equal(mapRow(feedRow({ servis: 'Продава', cena_eur: 36000, cista_cena_eur: 35000 }))!.cleanPrice, 35000);
});

test('feed v13 source keeps clean price, yard fields and taken list', () => {
  const root = findProjectRoot(__dirname);
  const src = readFileSync(join(root, 'supabase/functions/public-properties/index.ts'), 'utf8');
  for (const needle of ['clean_price', 'cista_cena_eur', 'yard_area', 'dvor_m2', 'taken']) {
    assert.ok(src.includes(needle), `public-properties source must keep ${needle}`);
  }
});
