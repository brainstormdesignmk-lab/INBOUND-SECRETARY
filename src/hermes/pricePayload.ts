import { localControlDate } from '../store/priceChanges';
import type { PriceChangeWork } from './client';

/** The app's «KONTROLA NA» date for one queued price change. New rows always
 *  carry control_date; a legacy pending row falls back to today (the day the
 *  sync happens), never to an empty value (the edge function would reject it
 *  or leave the field untouched, which is the bug the operator reported). */
export function priceChangeControlDate(row: { control_date?: string | null; controlDate?: string | null }): string {
  const raw = typeof row.control_date === 'string' ? row.control_date.trim()
    : typeof row.controlDate === 'string' ? row.controlDate.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/u.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) return raw;
  return localControlDate();
}

/** The exact JSON body Hermes POSTs to `update-property-price`: public agency
 *  price, optional clean price, and the last-control date. One builder shared
 *  by the script and the tests so the field cannot silently drop. */
export function buildPriceChangeBody(row: PriceChangeWork): Record<string, unknown> {
  const body: Record<string, unknown> = {
    property_number: String(row.eb),
    price: row.new_price,
  };
  if (row.clean_new != null) body.clean_price = row.clean_new;
  body.control_date = priceChangeControlDate(row);
  return body;
}
