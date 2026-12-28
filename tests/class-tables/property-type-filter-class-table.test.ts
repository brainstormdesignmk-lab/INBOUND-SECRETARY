/**
 * CLASS — PROPERTY TYPE FILTER (the 16:34 capture).
 *
 * A house search must serve houses and only houses: business premises and
 * flats at the same price must never leak in. The captured failure was the
 * house-rent discovery answer «500E KIRIJA», which served business EB 56.
 * The reverse type filter is also pinned: a business search serves only
 * business premises.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-property-type-filter-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

const rows = tableRows(loadTypoFile('property-type-filter'));

const ROWS: Property[] = [
  { eb: 50, id: 50, location: 'Центар', address: 'Центар 1', price: 450, bedrooms: 3, sqm: 74, size: '74 м²', service: 'rent', house: true, details: 'куќа' },
  { eb: 62, id: 62, location: 'Центар', address: 'Центар 2', price: 480, bedrooms: 4, sqm: 100, size: '100 м²', service: 'rent', house: true, details: 'куќа' },
  { eb: 56, id: 56, location: 'Центар', address: 'Центар 3', price: 450, bedrooms: 0, sqm: 60, size: '60 м²', service: 'rent', business: true, details: 'деловен простор' },
  { eb: 58, id: 58, location: 'Центар', address: 'Центар 4', price: 480, bedrooms: 0, sqm: 70, size: '70 м²', service: 'rent', business: true, details: 'деловен простор' },
  { eb: 70, id: 70, location: 'Центар', address: 'Центар 5', price: 450, bedrooms: 2, sqm: 39, size: '39 м²', service: 'rent', details: 'двособен стан' },
];

const HOUSES = [50, 62];
const BUSINESS = [56, 58];

function seedHouseDiscovery(s: ChatSession): void {
  s.state = 'discovery';
  s.slots.service = 'rent';
  s.slots.house = true;
  s.slots.location = 'Центар';
  // Two-or-more bedrooms (rooms 3..6) so BOTH fixture houses — EB 50 (3 rooms)
  // and EB 62 (4 rooms) — are eligible; exact-room matching is the separate
  // discovery-answer class contract, not this type-filter class.
  s.slots.bedroomsMin = 3;
  s.slots.bedroomsMax = 6;
  s.slots.bedroomsPlus = true;
}

function seedHouseCriteriaOnly(s: ChatSession): void {
  s.state = 'discovery';
  s.slots.service = 'rent';
  s.slots.location = 'Центар';
  s.slots.bedroomsMin = 3;
  s.slots.bedroomsMax = 6;
  s.slots.bedroomsPlus = true;
}

/** A show form names no budget: the standing cap is already on file. */
function seedHouseShowCriteria(s: ChatSession): void {
  seedHouseCriteriaOnly(s);
  s.slots.budget = '500';
}

function seedBusinessCriteria(s: ChatSession): void {
  s.state = 'discovery';
  s.slots.service = 'rent';
  s.slots.location = 'Центар';
  s.slots.sqm = 50;
  s.slots.budget = '500';
}

test('property-type-filter class table: house searches serve only houses and business searches serve only business premises', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-property-type-filter', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const seed = row.form === 'business_search_show'
          ? seedBusinessCriteria
          : row.form === 'house_rent_budget_in_funnel'
            ? seedHouseDiscovery
            : row.form === 'house_search_show'
              ? seedHouseShowCriteria
              : seedHouseCriteriaOnly;
        const { reply, s } = await h.run(seed, row.variant);
        const ebs = ebsIn(reply);
        if (row.form === 'business_search_show') {
          assert.equal(s.slots.business, true, `business type is locked for ${label}: ${JSON.stringify(s.slots)}`);
          assert.equal(s.state, 'presentation', `business search presents for ${label}: ${reply.slice(0, 300)}`);
          for (const eb of BUSINESS) {
            assert.ok(ebs.includes(eb), `business EB ${eb} is served for ${label}: ${reply.slice(0, 300)}`);
          }
          assert.ok(ebs.every(eb => BUSINESS.includes(eb)),
            `no house or flat is served for a business search for ${label}: ${JSON.stringify(ebs)}`);
        } else {
          assert.equal(s.slots.house, true, `house type is locked for ${label}: ${JSON.stringify(s.slots)}`);
          assert.equal(s.state, 'presentation', `house search presents for ${label}: ${reply.slice(0, 300)}`);
          for (const eb of HOUSES) {
            assert.ok(ebs.includes(eb), `house EB ${eb} is served for ${label}: ${reply.slice(0, 300)}`);
          }
          assert.ok(ebs.every(eb => HOUSES.includes(eb)),
            `only houses are served for a house search for ${label}: ${JSON.stringify(ebs)}`);
          assert.ok(!ebs.includes(56) && !ebs.includes(58),
            `no business premises leak into the house search for ${label}: ${JSON.stringify(ebs)}`);
          assert.ok(!ebs.includes(70), `no flat leaks into the house search for ${label}: ${JSON.stringify(ebs)}`);
        }
        assert.equal(s.slots.service, 'rent', `service stays rent for ${label}`);
        if (row.form !== 'business_search_show') {
          assert.equal(s.slots.budget, '500', `the 500 EUR cap is recorded for ${label}: ${String(s.slots.budget)}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('property-type-filter reported replay: 500E KIRIJA in a house funnel serves EB 50/62, never business EB 56', async () => {
  const h = makeClassHandler('ct-property-type-filter-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedHouseDiscovery, '500E KIRIJA');
    assert.equal(s.slots.house, true);
    assert.equal(s.slots.budget, '500', JSON.stringify(s.slots));
    assert.equal(s.state, 'presentation', reply.slice(0, 300));
    const ebs = ebsIn(reply);
    assert.ok(ebs.includes(50) && ebs.includes(62), `houses EB 50 + EB 62: ${reply.slice(0, 300)}`);
    assert.ok(!ebs.includes(56) && !ebs.includes(58), `no business premises: ${JSON.stringify(ebs)}`);
    assert.ok(!ebs.includes(70), `no flat: ${JSON.stringify(ebs)}`);
  } finally {
    console.log = origLog;
  }
});
