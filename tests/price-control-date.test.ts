/**
 * «KONTROLA NA» — the last owner-control date rides every price change.
 *
 * The operator's 2026-12-29 rule: after the owner says the price changed, the
 * app must be updated immediately — agency price plus the control-date field
 * (`properties.control_date`, HTML date value YYYY-MM-DD) — no matter whether a
 * visit is ever arranged. The date travels: local price_changes row ->
 * /hermes/v1/work -> Hermes payload -> update-property-price edge function.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Db } from '../src/store/db';
import { PriceChangeStore, localControlDate } from '../src/store/priceChanges';
import { buildPriceChangeBody, priceChangeControlDate } from '../src/hermes/pricePayload';
import type { PriceChangeWork } from '../src/hermes/client';

test('PriceChangeStore: control_date defaults to the local day and can be set explicitly', () => {
  const db = new Db(':memory:');
  const store = new PriceChangeStore(db);
  const today = localControlDate();
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/u);
  const id1 = store.insert({ eb: 66, oldPrice: 137000, newPrice: 137700, chatId: 'c1', source: 'owner-class-price-change' });
  const id2 = store.insert({ eb: 78, oldPrice: 185000, newPrice: 185640, chatId: 'c2', controlDate: '2026-12-29' });
  const rows = store.listPending();
  const r1 = rows.find(r => r.id === id1)!;
  const r2 = rows.find(r => r.id === id2)!;
  assert.equal(r1.controlDate, today, 'a row without an explicit date stamps today');
  assert.equal(r2.controlDate, '2026-12-29', 'an explicit control date is preserved');
  // Invalid dates never poison the app field.
  const id3 = store.insert({ eb: 90, newPrice: 180000, controlDate: '29/12/2026' });
  const r3 = store.listPending().find(r => r.id === id3)!;
  assert.equal(r3.controlDate, today, 'a non-ISO value falls back to today');
  db.close();
});

test('Hermes price payload always carries control_date with the agency/clean price', () => {
  const row: PriceChangeWork = {
    id: 1, eb: 66, old_price: 137000, new_price: 137700,
    clean_old: 134300, clean_new: 135000, agency_percent: 2,
    control_date: '2026-12-29',
  };
  const body = buildPriceChangeBody(row);
  assert.equal(body.property_number, '66');
  assert.equal(body.price, 137700);
  assert.equal(body.clean_price, 135000);
  assert.equal(body.control_date, '2026-12-29');
  // A legacy row with no control_date still sends today (never omitted).
  const legacy: PriceChangeWork = { id: 2, eb: 53, old_price: 55000, new_price: 60000 };
  const body2 = buildPriceChangeBody(legacy);
  assert.equal(body2.clean_price, undefined, 'agency-only row omits clean_price');
  assert.equal(body2.control_date, localControlDate());
  assert.equal(priceChangeControlDate({ controlDate: '2026-12-28' }), '2026-12-28');
  assert.equal(priceChangeControlDate({ control_date: 'bad' }), localControlDate());
});

test('update-property-price edge function patches control_date, validates it and reports it', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'supabase/functions/update-property-price/index.ts'), 'utf8');
  assert.match(src, /control_date\?: unknown/u, 'accepts control_date in the body');
  assert.match(src, /kontrola_na/u, 'accepts the app label alias');
  assert.match(src, /control_date must be YYYY-MM-DD/u, 'validates ISO date');
  assert.match(src, /select=price,clean_price,control_date/u, 'reads the old control date for idempotency');
  assert.match(src, /oldControl !== newControl/u, 'a changed control date is a real write, even when prices match');
  assert.match(src, /patch\.control_date = newControl/u, 'patches the app column');
  assert.match(src, /control_date: newControl, old_control_date: oldControl/u, 'returns the field in the response/audit');
});
