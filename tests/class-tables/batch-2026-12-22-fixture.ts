/**
 * Shared fixture for the 2026-12-22 class tables (Classes H–N).
 *
 * The rows are deliberately small and hand-checked:
 *   - EB 55 is an APARTMENT in Влае (3 bedrooms, 70 m², 40.000) — the row a
 *     house search near Влае must NEVER serve (Class J);
 *   - EB 56 is a HOUSE in Влае (3 bedrooms, 240 m², 40.000) — the cheap house
 *     near Влае that matches a 2-bedroom / 120.000 search (Classes J/K/L/M);
 *   - EB 57/58 are pricier houses in Влае (130.000 / 150.000) — the «поскапо»
 *     rows (Class M);
 *   - EB 59/60 are houses in Бутел (115.000 / 135.000);
 *   - EB 61/62 are houses in Визбегово (150.000 / 110.000);
 *   - EB 63 is a house in Центар (300.000);
 *   - EB 70/71 are плацеви in Центар (200.000 / 700.000) and EB 72 in Влае
 *     (350.000) — the plot area/price flow (Class H);
 *   - EB 80 is a house in Ново Лисиче (3 bedrooms, 100.000) — the live
 *     replay of the [17:34] «ДБЕ СПАЛНИ» capture (Class I).
 */
import { Property } from '../../src/data/properties';

export const BATCH_ROWS: Property[] = [
  { eb: 55, id: 55, uuid: 'apt-uuid-55', location: 'Влае', address: 'УЛ. ВЛАЕ 1', price: 40000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', house: false },
  { eb: 56, id: 56, uuid: 'house-uuid-56', location: 'Влае', address: 'УЛ. ВЛАЕ 2', price: 40000, bedrooms: 3, sqm: 240, size: '240 м²', service: 'buy', house: true, yardSqm: 200, features: ['двор', 'гаража'] },
  { eb: 57, id: 57, uuid: 'house-uuid-57', location: 'Влае', address: 'УЛ. ВЛАЕ 3', price: 130000, bedrooms: 3, sqm: 180, size: '180 м²', service: 'buy', house: true },
  { eb: 58, id: 58, uuid: 'house-uuid-58', location: 'Влае', address: 'УЛ. ВЛАЕ 4', price: 150000, bedrooms: 3, sqm: 200, size: '200 м²', service: 'buy', house: true },
  { eb: 59, id: 59, uuid: 'house-uuid-59', location: 'Бутел', address: 'УЛ. БУТЕЛ 1', price: 115000, bedrooms: 3, sqm: 220, size: '220 м²', service: 'buy', house: true },
  { eb: 60, id: 60, uuid: 'house-uuid-60', location: 'Бутел', address: 'УЛ. БУТЕЛ 2', price: 135000, bedrooms: 3, sqm: 200, size: '200 м²', service: 'buy', house: true },
  { eb: 61, id: 61, uuid: 'house-uuid-61', location: 'Визбегово', address: 'УЛ. ВИЗБЕГОВО 1', price: 150000, bedrooms: 3, sqm: 210, size: '210 м²', service: 'buy', house: true },
  { eb: 62, id: 62, uuid: 'house-uuid-62', location: 'Визбегово', address: 'УЛ. ВИЗБЕГОВО 2', price: 110000, bedrooms: 3, sqm: 190, size: '190 м²', service: 'buy', house: true },
  { eb: 63, id: 63, uuid: 'house-uuid-63', location: 'Центар', address: 'УЛ. ЦЕНТАР 1', price: 300000, bedrooms: 3, sqm: 300, size: '300 м²', service: 'buy', house: true },
  { eb: 70, id: 70, uuid: 'plac-uuid-70', location: 'Центар', address: 'УЛ. ПЛАЦ 1', price: 200000, sqm: 450, size: '450 м²', service: 'buy', plac: true },
  { eb: 71, id: 71, uuid: 'plac-uuid-71', location: 'Центар', address: 'УЛ. ПЛАЦ 2', price: 700000, sqm: 600, size: '600 м²', service: 'buy', plac: true },
  { eb: 72, id: 72, uuid: 'plac-uuid-72', location: 'Влае', address: 'УЛ. ПЛАЦ 3', price: 350000, sqm: 500, size: '500 м²', service: 'buy', plac: true },
  { eb: 80, id: 80, uuid: 'house-uuid-80', location: 'Ново Лисиче', address: 'УЛ. ЛИСИЧЕ 1', price: 100000, bedrooms: 3, sqm: 200, size: '200 м²', service: 'buy', house: true },
];
