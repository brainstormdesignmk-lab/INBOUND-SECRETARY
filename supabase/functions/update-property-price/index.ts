// update-property-price — Supabase edge function for Hermes.
//
// The price-sync pipeline: Lina records an owner-dictated price change locally
// (price_changes table), Hermes POSTs it here, and this function updates the
// property price with validation + an audit trail.
//
//   POST <this function URL>
//   x-api-key: <HERMES_API_KEY>
//   { "property_number": "53", "price": 60000, "clean_price": 58800, "control_date": "2026-12-29" }
//
// The app keeps three fields from the same owner correction:
//   price        — the client-facing final/agency price
//   clean_price  — the owner's clean figure (owner-only data, never client copy)
//   control_date — the app's «KONTROLA NA» field: the last date the property
//                  was controlled with the owner (ISO YYYY-MM-DD, the value
//                  HTML <input type="date"> reads)
// price/clean_price are optional independently: a legacy/agency-only row sends
// `price` only, a clean-only correction may send `clean_price` only. Each
// column is patched only when its supplied value actually differs from the
// current row. control_date is always applied when supplied (default: today),
// even when the prices are unchanged, because the owner contact happened.
//
// Deploy: supabase functions deploy update-property-price

import { guard, json, logEvent, resolveProperty, restGet, restPatch, restPost } from '../_shared/hermes.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } });

  const g = guard(req, 'POST');
  if (g instanceof Response) return g;

  let body: {
    property_number?: unknown; evidenten_broj?: unknown;
    cena_eur?: unknown; price?: unknown;
    clean_price?: unknown; cista_cena_eur?: unknown; cleanPrice?: unknown;
    control_date?: unknown; controlDate?: unknown; kontrola_na?: unknown; kontrolna_na?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  // Accept both naming conventions for the property number and the clean field.
  const propNum = String(body.property_number ?? body.evidenten_broj ?? '').trim();
  const rawPrice = body.price ?? body.cena_eur;
  const rawClean = body.clean_price ?? body.cista_cena_eur ?? body.cleanPrice;
  const rawControl = body.control_date ?? body.controlDate ?? body.kontrola_na ?? body.kontrolna_na;
  const hasPrice = rawPrice !== undefined && rawPrice !== null && rawPrice !== '';
  const hasClean = rawClean !== undefined && rawClean !== null && rawClean !== '';
  if (!propNum || propNum === '0') {
    return json({ error: 'property_number is required' }, 400);
  }
  if (!hasPrice && !hasClean) {
    return json({ error: 'price or clean_price is required' }, 400);
  }
  const newPrice = hasPrice ? Math.floor(Number(rawPrice)) : null;
  const newClean = hasClean ? Math.floor(Number(rawClean)) : null;
  if (hasPrice && (!Number.isFinite(newPrice) || (newPrice as number) <= 0)) {
    return json({ error: 'price must be a positive integer' }, 400);
  }
  if (hasClean && (!Number.isFinite(newClean) || (newClean as number) <= 0)) {
    return json({ error: 'clean_price must be a positive integer' }, 400);
  }
  // control_date: ISO YYYY-MM-DD (what the app's date input stores). Defaults to
  // today UTC when the caller omits it, so an owner price correction always
  // stamps the last-control field.
  let newControl = new Date().toISOString().slice(0, 10);
  if (rawControl !== undefined && rawControl !== null && rawControl !== '') {
    const control = String(rawControl).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(control) || Number.isNaN(Date.parse(`${control}T00:00:00Z`))) {
      return json({ error: 'control_date must be YYYY-MM-DD' }, 400);
    }
    newControl = control;
  }

  // Resolve property by property_number.
  const prop = await resolveProperty(null, propNum);
  if (!prop) {
    await logEvent({
      event_type: 'price_write',
      status: 'rejected',
      property_number: propNum,
      payload: { price: newPrice, clean_price: newClean, control_date: newControl },
      note: 'property not found',
      source: 'lina',
    });
    return json({ error: `no property with property_number ${propNum}` }, 404);
  }

  // Read the current values for the audit trail + idempotency.
  const rows = await restGet(`/properties?select=price,clean_price,control_date&id=eq.${prop.id}&limit=1`);
  const existing = rows?.[0];
  const oldPrice: number | null = existing?.price ?? null;
  const oldClean: number | null = existing?.clean_price ?? null;
  const oldControl: string | null = existing?.control_date ?? null;
  const priceChanged = hasPrice && oldPrice !== newPrice;
  const cleanChanged = hasClean && oldClean !== newClean;
  const controlChanged = oldControl !== newControl;

  if (!priceChanged && !cleanChanged && !controlChanged) {
    await logEvent({
      event_type: 'price_write',
      status: 'processed',
      property_id: prop.id,
      property_number: propNum,
      payload: {
        price: newPrice ?? oldPrice, old_price: oldPrice,
        clean_price: newClean ?? oldClean, old_clean_price: oldClean,
        control_date: newControl, old_control_date: oldControl,
      },
      note: 'unchanged',
      source: 'lina',
    });
    return json({
      property_number: propNum,
      price: newPrice ?? oldPrice, old_price: oldPrice,
      clean_price: newClean ?? oldClean, old_clean_price: oldClean,
      control_date: newControl, old_control_date: oldControl,
      unchanged: true,
    });
  }

  // Write only the columns that were supplied AND actually changed.
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (priceChanged) patch.price = newPrice;
  if (cleanChanged) patch.clean_price = newClean;
  if (controlChanged) patch.control_date = newControl;
  await restPatch('properties', `id=eq.${prop.id}`, patch);

  // Audit trail — best-effort. price_change_log.new_price is NOT NULL, so a
  // clean-only write records the unchanged published price alongside the clean
  // figures in the event payload.
  const auditedPrice = priceChanged ? newPrice : oldPrice;
  await restPost('price_change_log', {
    property_id: prop.id,
    property_number: propNum,
    old_price: oldPrice,
    new_price: auditedPrice,
    source: 'owner',
  }).catch(e => console.error('audit insert failed:', e.message));

  await logEvent({
    event_type: 'price_write',
    status: 'processed',
    property_id: prop.id,
    property_number: propNum,
    payload: {
      price: newPrice ?? oldPrice, old_price: oldPrice,
      clean_price: newClean ?? oldClean, old_clean_price: oldClean,
      control_date: newControl, old_control_date: oldControl,
      price_changed: priceChanged, clean_changed: cleanChanged, control_changed: controlChanged,
    },
    source: 'lina',
  });

  return json({
    property_number: propNum,
    price: newPrice ?? oldPrice, old_price: oldPrice,
    clean_price: newClean ?? oldClean, old_clean_price: oldClean,
    control_date: newControl, old_control_date: oldControl,
    price_changed: priceChanged, clean_changed: cleanChanged, control_changed: controlChanged,
  });
});
