/**
 * Shared fixture for the five V1 continuation class tables (Classes 13–16):
 * two houses, a studio, two flats and three business premises, all in the
 * rent service. EB 50 is the house near the Catholic church; EB 62 is a house
 * in Taftalidze; EB 79/76/70 are the flats the reported capture wrongly
 * served; EB 42/58/59 are business premises that must never be served when
 * the context is rental.
 */
import type { Property } from '../../src/data/properties';
import { foldKnownTypos } from '../../src/llm/normalize';

export const V1_ROWS: Property[] = [
  { eb: 50, id: 50, location: 'Центар', address: 'Христо Смирненски 41', price: 300, bedrooms: 3, sqm: 74, size: '74 м²', service: 'rent', house: true, details: 'се издава куќа кај Католичка', features: ['двор'], lat: 41.9962, lon: 21.4147 },
  { eb: 62, id: 62, location: 'Тафталиџе', address: 'Тафталиџе', price: 450, bedrooms: 3, sqm: 100, size: '100 м²', service: 'rent', house: true, details: 'куќа', features: [], lat: 41.9983, lon: 21.3919 },
  { eb: 79, id: 79, location: 'Водно', address: 'Водно', price: 280, bedrooms: 2, sqm: 35, size: '35 м²', service: 'rent', details: 'стан', features: [], lat: 41.9905, lon: 21.4181 },
  { eb: 76, id: 76, location: 'Центар', address: 'Центар', price: 200, bedrooms: 1, sqm: 24, size: '24 м²', service: 'rent', studio: true, details: 'гарсоњера', features: [], lat: 41.9960, lon: 21.4172 },
  { eb: 70, id: 70, location: 'Центар', address: 'Центар', price: 350, bedrooms: 2, sqm: 39, size: '39 м²', service: 'rent', details: 'двособен стан', features: [], lat: 41.9983, lon: 21.4156 },
  { eb: 42, id: 42, location: 'Центар', address: 'Центар', price: 1000, bedrooms: 0, sqm: 126, size: '126 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 58, id: 58, location: 'Центар', address: 'Центар', price: 1200, bedrooms: 0, sqm: 118, size: '118 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 59, id: 59, location: 'Центар', address: 'Центар', price: 950, bedrooms: 0, sqm: 105, size: '105 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
];

export const V1_RENT_BATCH = [50, 79, 76, 70];

/** The 23:01–23:05 fixture: the same rent stock, but EB 50 is the cheap
 *  two-bedroom house near Universal Hall that the client saw on the site. */
export const UNIVERSAL_ROWS: Property[] = V1_ROWS.map(p => p.eb === 50 ? {
  ...p,
  bedrooms: 2,
  address: 'Булевар Илинден',
  details: 'се издава ефтина куќа кај Универзална Сала, Центар',
  landmark: 'Универзална Сала',
  landmarks: [{ type: 'landmark', landmark: 'Универзална Сала', distance_m: 350 }],
} : p);

export const UNIVERSAL_HOUSE_RECALL = 'ИМАВТЕ ЕДНА ЕФТИНА КАЈ УНИВЕРЗАЛНА НЕГДЕ';

export function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayIso(): string {
  return localIso(new Date());
}

export function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localIso(d);
}

/** Expected HH:MM for a today-visit / clock-followup lexicon variant. */
export function expectedTimeOf(variant: string): string {
  // The generated typo table includes the sanctioned «во → бо» slip
  // («бо 7», «bo 5»); fold known typos before deriving the expected clock.
  const l = foldKnownTypos(variant).toLowerCase();
  if (/17:30/.test(l) || /5\s*[:иi]\s*(?:30|пол|pol)/u.test(l)) return '17:30';
  if (/19:00/.test(l) || /(?:во|vo|at)\s*7(?!\d)/u.test(l)) return '19:00';
  if (/5\s*pm/u.test(l)) return '17:00';
  if (/(?:во|vo|at)\s*5(?!\d)/u.test(l)) return '17:00';
  if (/попладне|popladne|afternoon/u.test(l)) return '16:00';
  if (/наве[чц]|нае[чц]|nave[čc]|navece|navecer|evening/u.test(l)) return '19:00';
  if (/напладне|napladne|noon/u.test(l)) return '12:00';
  return '';
}

/** Visit-scheduling seed: one live house EB 50, fee agreed, contact known. */
export function visitSeed(s: any): void {
  s.state = 'visit_scheduling';
  s.slots.service = 'rent';
  s.slots.currentBatch = [50];
  s.slots.presentedIds = [50];
  s.slots.servedSet = [50];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 50 }];
  s.slots.visitWanted = true;
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.visitEbs = [50];
  s.slots.propertyId = 50;
  s.slots.interestedPropertyId = 50;
  s.slots.name = 'A';
  s.slots.phone = '070000000';
}

/** The recalled-house first turn used by the availability/info/place-stock rows. */
export const HOUSE_RECALL = 'ИМАШЕ ЕДНА КУЌА КАЈ КАТОЛИЧКА РЕОНОТ';
