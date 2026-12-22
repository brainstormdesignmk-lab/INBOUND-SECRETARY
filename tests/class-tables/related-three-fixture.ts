/**
 * Shared fixture for the three new class tables (E last-one, F per-m² list,
 * G region filter). The flat numbers, prices, areas and coordinates are the
 * recorded [22:xx] capture rows, plus the far Vodno flat (51) that must stay
 * out of the two-region filter.
 */
import type { ChatSession } from '../../src/fsm/session';
import { Property } from '../../src/data/properties';

export const ALL7 = [95, 66, 77, 74, 84, 78, 51] as const;
export const PRIOR6 = [95, 66, 77, 74, 84, 51] as const;
export const LAST_EB = 78;

export const RATE_ALL: Record<number, string> = {
  95: '2.757', 66: '1.734', 77: '2.889',
  74: '2.639', 84: '2.438', 78: '2.256', 51: '1.394',
};

export const RELATED_ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'Ул. Буњаковец 8', price: 204000, bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', floor: 2, totalFloors: 5, lat: 41.9988, lon: 21.4215, details: 'Трисобен стан во центар, светол, со балкон.' },
  { eb: 66, id: 66, location: 'Центар', address: 'Ул. Рузвелтова 12', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', floor: 1, totalFloors: 4, lat: 41.9955, lon: 21.4230, details: 'Трисобен стан на Рузвелтова, подготвен за вселување.' },
  { eb: 77, id: 77, location: 'Центар', address: 'Ул. Буњаковец 14', price: 130000, bedrooms: 2, sqm: 45, size: '45 м²', service: 'buy', floor: 3, totalFloors: 5, lat: 41.9995, lon: 21.4190, details: 'Двособен стан во центар, реновиран.' },
  { eb: 74, id: 74, location: 'Центар', address: 'Ул. Рузвелтова 4', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', floor: 4, totalFloors: 6, lat: 41.9950, lon: 21.4170, details: 'Трисобен стан со паркинг близу Рузвелтова.' },
  { eb: 84, id: 84, location: 'Центар', address: 'Ул. Буњаковец 2', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', floor: 2, totalFloors: 4, lat: 41.9985, lon: 21.4155, details: 'Дневна и две спални, целосно наместен.' },
  { eb: 78, id: 78, location: 'Капиштец', address: 'Ул. Народен Фронт 23', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', floor: 5, totalFloors: 8, lat: 41.9965, lon: 21.4210, details: 'Трисобен стан близу Беверли Хилс, со лифт.' },
  { eb: 51, id: 51, location: 'Водно', address: 'Ул. Водно 1', price: 99000, bedrooms: 2, sqm: 71, size: '71 м²', service: 'buy', floor: 1, totalFloors: 3, lat: 41.9650, lon: 21.4050, details: 'Двособен стан на Водно, подалеку од центарот.' },
];

/** Six flats were already shown; the seventh (78) was promised as the last. */
export function seedLastOne(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [74, 51];
  s.slots.presentedIds = [...PRIOR6];
  s.slots.askedEbs = [...PRIOR6];
  s.slots.describedEbs = [...PRIOR6];
  s.slots.servedSet = [...PRIOR6];
  s.slots.propertyHistory = [...PRIOR6];
  s.slots.lastServedEntities = PRIOR6.map(id => ({ type: 'property' as const, propertyId: id }));
  s.slots.ladderQueue = [LAST_EB];
  s.slots.moreOfferPending = [LAST_EB];
}

/** The real [22:xx] bug state: seven presented, but only EB 78 was served last. */
export function seedRateListBug(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [...ALL7];
  s.slots.askedEbs = [...ALL7];
  s.slots.describedEbs = [...ALL7];
  s.slots.servedSet = [78];
  s.slots.propertyHistory = [...ALL7];
  s.slots.lastServedEntities = [{ type: 'property' as const, propertyId: 78 }];
  s.slots.comparisonList = { ids: [78], type: 'per_m2', state: 'open', updatedAt: Date.now() };
}

/** A fresh region-filter turn: service known, no cards yet. */
export function seedRegion(s: ChatSession): void {
  s.state = 'discovery';
  s.slots.service = 'buy';
  s.slots.flat = true;
  s.slots.house = false;
}
