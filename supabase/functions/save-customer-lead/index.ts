// save-customer-lead — Supabase edge function for Hermes (operator brief
// 2026-12-22).
//
// A client who accepted «забележам критериуми и да Ве известам…» gave name +
// phone; Lina stores a lead_watches row locally and Hermes POSTs it here. This
// function inserts the row into the web app's customer_leads table (the /clients
// page), idempotently on the same client+phone+notes tuple so a retried push
// never duplicates a lead.
//
//   POST <this function URL>
//   x-api-key: <HERMES_API_KEY>
//   {
//     "client_name": "Иван Петров",
//     "client_phone": "070123456",
//     "service_type": "Купува",
//     "property_type": "Плац",
//     "room_type": "",
//     "preferred_neighborhoods": ["Центар"],
//     "min_price": null,
//     "max_price": 500000,
//     "min_area": 500,
//     "source": "Lina chat",
//     "notes": "…"
//   }
//
// Deploy: supabase functions deploy save-customer-lead

import { guard, json, logEvent, normalizePhone, restGet, restPost } from '../_shared/hermes.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*' } });

  const g = guard(req, 'POST');
  if (g instanceof Response) return g;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid json' }, 400);
  }

  const clientName = String(body.client_name ?? '').trim();
  const rawPhone = String(body.client_phone ?? '').trim();
  const clientPhone = normalizePhone(rawPhone) ?? rawPhone;
  if (!clientName) return json({ error: 'client_name is required' }, 400);
  if (!clientPhone) return json({ error: 'client_phone is required' }, 400);

  const notes = typeof body.notes === 'string' ? body.notes.slice(0, 2000) : '';
  const source = typeof body.source === 'string' && body.source.trim() ? body.source.slice(0, 100) : 'Lina chat';

  const intOrNull = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  };
  const neighborhoods = Array.isArray(body.preferred_neighborhoods)
    ? body.preferred_neighborhoods.map((x) => String(x)).filter(Boolean)
    : [];

  // Idempotency: the same client + phone + notes row (a retried Hermes pass)
  // returns the existing lead id instead of inserting a duplicate.
  try {
    const params = new URLSearchParams();
    params.set('select', 'id');
    params.set('client_phone', `eq.${clientPhone}`);
    params.set('client_name', `eq.${clientName}`);
    params.set('notes', `eq.${notes}`);
    params.set('limit', '1');
    const existing = await restGet(`/customer_leads?${params.toString()}`);
    if (existing?.[0]?.id) {
      return json({ id: existing[0].id, duplicate: true }, 200);
    }
  } catch (e) {
    // A lookup failure must not block the insert; the INSERT below is the goal.
    console.warn('[save-customer-lead] duplicate lookup failed:', e instanceof Error ? e.message : e);
  }

  const row: Record<string, unknown> = {
    client_name: clientName,
    client_phone: clientPhone,
    client_email: typeof body.client_email === 'string' ? body.client_email.slice(0, 200) : null,
    client_viber: typeof body.client_viber === 'string' ? body.client_viber.slice(0, 50) : null,
    service_type: typeof body.service_type === 'string' && body.service_type ? body.service_type : 'Купува',
    property_type: typeof body.property_type === 'string' && body.property_type ? body.property_type : 'Стан',
    room_type: typeof body.room_type === 'string' ? body.room_type : '',
    preferred_neighborhoods: neighborhoods,
    min_price: intOrNull(body.min_price),
    max_price: intOrNull(body.max_price),
    min_area: intOrNull(body.min_area),
    max_area: intOrNull(body.max_area),
    min_floor: intOrNull(body.min_floor),
    max_floor: intOrNull(body.max_floor),
    needs_garage: body.needs_garage === true,
    needs_elevator: body.needs_elevator === true,
    needs_yard: body.needs_yard === true,
    needs_parking: body.needs_parking === true,
    preferred_furnished: typeof body.preferred_furnished === 'string' ? body.preferred_furnished : null,
    status: typeof body.status === 'string' && body.status ? body.status : 'Нов',
    priority: typeof body.priority === 'string' && body.priority ? body.priority : 'Средно',
    source,
    notes,
    inquiry_date: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  try {
    const inserted = await restPost('customer_leads', row);
    const id = inserted?.[0]?.id ?? null;
    await logEvent({
      event_type: 'customer_lead_capture',
      status: 'processed',
      customer_lead_id: id,
      payload: {
        client_name: clientName,
        client_phone: clientPhone,
        property_type: row.property_type,
        service_type: row.service_type,
        neighborhoods,
      },
      note: 'lead captured by Lina and inserted into /clients',
      source: 'lina',
    }).catch(() => null);
    return json({ id, inserted: true }, 201);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await logEvent({
      event_type: 'customer_lead_capture',
      status: 'failed',
      payload: { client_name: clientName, client_phone: clientPhone },
      error_message: message.slice(0, 1000),
      source: 'lina',
    }).catch(() => null);
    return json({ error: 'insert failed', detail: message }, 500);
  }
});
