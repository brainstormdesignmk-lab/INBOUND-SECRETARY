// THE FAMILY OWNERSHIP MATRIX — every route family's owner, in one place.
//
// The fee family's matrix lives in route-fee-ownership.test.ts. This file pins
// the owners the 2026-12-04 family probe exercised, and the corrections that
// probe forced:
//   • a PLURAL address ask is the PAIR lane, never the singular EXACT_ADDRESS
//     ladder (the executor serves one location line per flat);
//   • a place confirm the map/feed can answer is POI_CONFIRM, never the
//     location nag that runs later in the executor;
//   • a bare place confirm over a pair is WHICH_OF_BATCH_PLACE, never the
//     batch tail (the 17:27 contradiction);
//   • a bare «ДАЈ МИ ЛОКАЦИЈА» over a pair is PAIR_LOCATION, not the funnel's
//     card re-serve;
//   • an inflected loan ask is MORTGAGE_ASK, never the flat's price facet.
//
// `ev` is the evidence the handler's own probe supplies; a unit harness
// without it predicts one lane lower by design, so the cases that need it
// carry it here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveClaims, resolveRoute, type RouteEvidence, type RouteSlots } from '../src/handlers/router';

const S = (x: Partial<RouteSlots>): RouteSlots => x as RouteSlots;

interface Case {
  id: string;
  text: string;
  state: string;
  slots: RouteSlots;
  ev?: RouteEvidence;
  owner: string;
  /** Rows that must NOT claim the turn — the corrected predecessor. */
  absent?: string[];
}

const CASES: Case[] = [
  {
    id: 'plural-address-is-the-pair-lane',
    text: 'NA KOJA ADRESA SE STANOVIVE?',
    state: 'presentation',
    slots: S({ currentBatch: [66, 95], presentedIds: [66, 95] }),
    ev: { pairAsk: true, pairLocIntent: true },
    owner: 'PAIR_LOCATION',
    absent: ['EXACT_ADDRESS'],
  },
  {
    id: 'place-confirm-beats-the-location-nag',
    text: 'DALI E VO CENTAR?',
    state: 'property_query',
    slots: S({ propertyId: 66, presentedIds: [66] }),
    ev: { poiConfirm: true },
    owner: 'POI_CONFIRM',
    absent: ['LOCATION_NAG'],
  },
  {
    id: 'bare-place-confirm-over-a-pair-is-per-row',
    text: 'VO CENTAR E?',
    state: 'property_locate',
    slots: S({ currentBatch: [66, 95], presentedIds: [66, 95] }),
    owner: 'WHICH_OF_BATCH_PLACE',
  },
  {
    id: 'bare-location-command-over-a-pair',
    text: 'DAJ MI LOKACIJA',
    state: 'property_locate',
    slots: S({ currentBatch: [66, 95], presentedIds: [66, 95] }),
    ev: { pairAsk: true, pairLocIntent: true },
    owner: 'PAIR_LOCATION',
  },
  {
    id: 'distance-ask-owns-the-measurement',
    text: 'KOLKU E DALEKU OD KATOLICKA?',
    state: 'property_query',
    slots: S({ propertyId: 66, presentedIds: [66] }),
    owner: 'DISTANCE',
  },
  {
    id: 'inflected-loan-ask-is-financing',
    text: 'KOLKU E KREDITOT?',
    state: 'property_query',
    slots: S({ propertyId: 66, presentedIds: [66] }),
    owner: 'MORTGAGE_ASK',
    absent: ['INFO_ASK'],
  },
  {
    id: 'deictic-availability-asks-for-identity',
    text: 'DALI TOJ STANOT VO MADJAR MAALO E USTE NA PRODAZBA?',
    state: 'discovery',
    slots: S({}),
    owner: 'PROPERTY_ID_REQUESTED',
  },
  {
    id: 'provision-ask-owns-the-commission-question',
    text: 'KOLKU E PROVIZIJATA?',
    state: 'closing',
    slots: S({}),
    owner: 'PROVISION_ASK',
  },
  {
    id: 'price-freshness-beats-info-and-fee',
    text: 'A DALI MU E USTE TAA CENA?',
    state: 'closing',
    slots: S({ presentedIds: [66] }),
    owner: 'PRICE_FRESHNESS',
  },
  {
    id: 'info-facet-owns-a-stored-fact',
    text: 'DALI IMA LIFT?',
    state: 'property_query',
    slots: S({ propertyId: 66 }),
    owner: 'INFO_ASK',
  },
  {
    id: 'documents-lane-is-not-the-price-facet',
    text: 'KOI DOKUMENTI TREBAAT?',
    state: 'property_query',
    slots: S({ propertyId: 66 }),
    owner: 'DOCUMENTS_ASK',
  },
  {
    id: 'bye-beats-the-fee-catch-all',
    text: 'NE FALA CAO',
    state: 'closing',
    slots: S({}),
    owner: 'BYE',
  },
  {
    id: 'business-budget-is-its-own-lane',
    text: 'KOLKU CINI DELOVEN PROSTOR?',
    state: 'discovery',
    slots: S({}),
    owner: 'BUSINESS_BUDGET_ASK',
  },
];

for (const c of CASES) {
  test(`family ownership: ${c.id}`, () => {
    const claims = resolveClaims(c.text, c.state, c.slots, c.ev);
    assert.ok(claims.length > 0, `${c.id}: no row claims this turn`);
    assert.equal(claims[0], c.owner,
      `${c.id}: the owner is ${claims[0]}, expected ${c.owner} (claims: ${claims.join(' | ')})`);
    for (const absent of c.absent ?? []) {
      assert.ok(!claims.includes(absent),
        `${c.id}: ${absent} must stand down for this turn (claims: ${claims.join(' | ')})`);
    }
    const resolved = resolveRoute(c.text, c.state, c.slots, c.ev);
    assert.equal(resolved.intent, c.owner, `${c.id}: route and claims disagree on the owner`);
    assert.equal(resolved.authorized, true,
      `${c.id}: the owner is a fast-path lane and must authorize the turn`);
  });
}
