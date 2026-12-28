/**
 * CLASS — SERVED-SET PROPERTY QUERY (the 13:33 capture).
 *
 * «KOJ OD STANOVIVE IMA LIFT PARKING ILI GARAZA I PARNO?» asks WHICH OF THE
 * SERVED FLATS has the features. The served set is the source; the resolver
 * filters it and may never invent/serve a new set from the feed.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-served-set-property-query-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf, ebsIn } from '../class-table-harness';
import { matchClassVariant } from '../../src/llm/v1Classes';
import { normalizeMc } from '../../src/llm/normalize';

const SERVED = [76, 48, 52, 53, 54, 57, 58];
const ROWS: Property[] = [
  { eb: 76, id: 76, location: 'Центар', address: 'Центар', price: 200, bedrooms: 0, sqm: 24, size: '24 м²', service: 'rent', studio: true, features: [], lat: 41.998, lon: 21.43, details: 'гарсоњера' },
  { eb: 48, id: 48, location: 'Карпош III', address: 'Карпош III', price: 250, bedrooms: 3, sqm: 70, size: '70 м²', service: 'rent', features: ['лифт'], lat: 42.0, lon: 21.39, details: 'трисобен стан' },
  { eb: 52, id: 52, location: 'Аеродром', address: 'Аеродром', price: 290, bedrooms: 2, sqm: 60, size: '60 м²', service: 'rent', features: ['паркинг', 'лифт', 'парно'], lat: 41.98, lon: 21.46, details: 'двособен стан со паркинг' },
  { eb: 53, id: 53, location: 'Карпош', address: 'Карпош', price: 280, bedrooms: 2, sqm: 55, size: '55 м²', service: 'rent', features: ['лифт', 'парно'], lat: 42.0, lon: 21.38, details: 'двособен стан' },
  { eb: 54, id: 54, location: 'Аеродром', address: 'Аеродром', price: 320, bedrooms: 2, sqm: 65, size: '65 м²', service: 'rent', features: ['гаража', 'парно'], lat: 41.99, lon: 21.45, details: 'двособен стан со гаража' },
  { eb: 57, id: 57, location: 'Центар', address: 'Центар', price: 270, bedrooms: 1, sqm: 42, size: '42 м²', service: 'rent', features: ['тераса', 'клима'], lat: 41.997, lon: 21.43, details: 'еднособен стан' },
  { eb: 58, id: 58, location: 'Центар', address: 'Центар', price: 300, bedrooms: 1, sqm: 45, size: '45 м²', service: 'rent', features: ['подрум', 'наместен', 'реновиран'], lat: 41.996, lon: 21.42, details: 'еднособен стан' },
  // Distractors that are NOT in the served set (the new-set bug served these).
  { eb: 61, id: 61, location: 'Аеродром', address: 'Аеродром', price: 450, bedrooms: 4, sqm: 120, size: '120 м²', service: 'rent', features: ['паркинг', 'парно'], lat: 41.98, lon: 21.45, details: 'четирисобен стан' },
  { eb: 62, id: 62, location: 'Тафталиџе', address: 'Тафталиџе', price: 450, bedrooms: 2, sqm: 100, size: '100 м²', service: 'rent', house: true, features: ['лифт', 'паркинг', 'парно'], lat: 41.99, lon: 21.40, details: 'куќа за издавање' },
];

const rows = tableRows(loadTypoFile('served-set-property-query'));

function seedServed(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'rent';
  s.slots.budget = '300';
  s.slots.currentBatch = [76, 48, 52];
  s.slots.presentedIds = [...SERVED];
  s.slots.askedEbs = [...SERVED];
  s.slots.describedEbs = [...SERVED];
  s.slots.servedSet = [...SERVED];
  s.slots.propertyHistory = [...SERVED];
  s.slots.lastServedEntities = SERVED.map(id => ({ type: 'property' as const, propertyId: id }));
}

function featureTests(variant: string): Array<(p: Property) => boolean> {
  const probe = `${variant.toLowerCase()} ${normalizeMc(variant).toLowerCase()}`;
  const feats = (p: Property): string[] => p.features ?? [];
  const hasLift = (p: Property): boolean => feats(p).some(f => f.includes('лифт') || /lift/iu.test(f));
  const hasParking = (p: Property): boolean => feats(p).some(f => f.includes('паркинг') || /parking/iu.test(f));
  const hasGarage = (p: Property): boolean => feats(p).some(f => f.includes('гараж') || /garage|garaz/iu.test(f));
  const hasHeating = (p: Property): boolean => feats(p).some(f => f.startsWith('греење') || f.includes('парно') || f.includes('струја') || /heating/iu.test(f));
  const tests: Array<(p: Property) => boolean> = [];
  if (/лифт|lift/iu.test(probe)) tests.push(hasLift);
  const asksParking = /паркинг|parking/iu.test(probe);
  const asksGarage = /гараж|garage|garaz/iu.test(probe);
  if (asksParking && asksGarage) tests.push(p => hasParking(p) || hasGarage(p));
  else if (asksParking) tests.push(hasParking);
  else if (asksGarage) tests.push(hasGarage);
  if (/парно|греење|грејан|greenje|grejanje|heating|central heating/iu.test(probe)) tests.push(hasHeating);
  if (/терас|балкон|terrace|balcony/iu.test(probe)) tests.push(p => feats(p).some(f => f.includes('тераса') || f.includes('терас') || f.includes('балкон')));
  if (/подрум|сутерен|basement/iu.test(probe)) tests.push(p => feats(p).some(f => f.includes('подрум') || f.includes('сутерен')));
  if (/наместен|опремен|furnished/iu.test(probe)) tests.push(p => feats(p).some(f => f.includes('наместен') || f.includes('опремен')));
  if (/клима|air conditioning|climate/iu.test(probe)) tests.push(p => feats(p).some(f => f.includes('клима')));
  if (/реновиран|renovated/iu.test(probe)) tests.push(p => feats(p).some(f => f.includes('реновиран')) || /реновиран/iu.test(p.details ?? ''));
  assert.ok(tests.length > 0, `the variant names a feature criterion: ${variant}`);
  return tests;
}

function expectedEbs(variant: string): number[] {
  const tests = featureTests(variant);
  return SERVED.filter(eb => {
    const p = ROWS.find(x => x.eb === eb)!;
    return tests.every(t => t(p));
  });
}

test('served-set-property-query class table: every row filters the served set only', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-sspq', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet per-turn log */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const hit = matchClassVariant(row.variant, 'served-set-property-query');
        assert.ok(hit, `the class grammar matches the row itself: ${label}`);
        const expected = expectedEbs(hit!.variant);
        assert.ok(expected.length > 0, `the fixture has a served-set match for ${label} (${hit!.variant})`);
        const { reply, s } = await h.run(seedServed, row.variant);
        const got = ebsIn(reply);
        assert.deepEqual(got, expected,
          `the served-set filter replies with the matching served EBs for ${label}: ${reply.slice(0, 320)}`);
        for (const eb of got) {
          assert.ok(SERVED.includes(eb), `served-set only: EB ${eb} is not a served flat for ${label}`);
          assert.ok(![61, 62].includes(eb), `never the new-set distractor EB ${eb} for ${label}`);
        }
        assert.deepEqual(s.slots.servedSet, SERVED, `the served set is the source and survives for ${label}`);
        assert.doesNotMatch(reply, /Еве опции со паркинг/iu, `never a new feed set for ${label}: ${reply.slice(0, 220)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('served-set-property-query reported replay 13:33: lift + parking/garage + parno filters the served set', async () => {
  const h = makeClassHandler('ct-sspq-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedServed, 'KOJ OD STANOVIVE IMA LIFT PARKING ILI GARAZA I PARNO?');
    assert.deepEqual(ebsIn(reply), [52], `only the served flat with lift + parking + parno: ${reply.slice(0, 320)}`);
    assert.doesNotMatch(reply, /Евидентен број 61|Евидентен број 62/iu,
      `the new set (EB 62, EB 61) is never served: ${reply.slice(0, 320)}`);
    assert.doesNotMatch(reply, /Еве опции со паркинг/iu, `never the new-set opener: ${reply.slice(0, 240)}`);
    assert.deepEqual(s.slots.servedSet, SERVED, 'the served-set record survives the query');
  } finally {
    console.log = origLog;
  }
});
