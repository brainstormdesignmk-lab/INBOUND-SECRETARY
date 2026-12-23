import { Property, locMatches, sqmOfRow } from '../data/properties';
import { LeadCriteria, LeadWatchInput, LeadWatchRow, LeadWatchStore } from '../store/leadWatches';

/** CLIENT CAPTURE + WATCH (operator brief 2026-12-22).
 *
 *  A client who accepts «да ги забележам Вашите критериуми и да Ве известам…»
 *  gives name + phone; the criteria are recorded as a watch. When a matching
 *  property appears, the client gets EXACTLY these three lines and the public
 *  property link (the operator's copy, newline-separated):
 *
 *    NESTO STO MOZEBI KE ODGOVARA NA VASITE BARANJA
 *    NOVA NEDVIZNOST VO SKLAD NA VASITE KRITERIUMI
 *    RAZGLEDAJTE, MOZEBI KE VI SE DOPADNE .
 *    <link>
 */

export const LEAD_MATCH_LINES = [
  'NESTO STO MOZEBI KE ODGOVARA NA VASITE BARANJA',
  'NOVA NEDVIZNOST VO SKLAD NA VASITE KRITERIUMI',
  'RAZGLEDAJTE, MOZEBI KE VI SE DOPADNE .',
] as const;

export const DEFAULT_LEAD_SITE_URL = 'https://www.metropolis-realestate.de5.net';

/** The public link of a property in the operator's web app. The feed's own
 *  `url` wins (absolute or root-relative); otherwise the `property/<uuid>`
 *  route with the site base. */
export function leadPropertyLink(p: Property, siteUrl = DEFAULT_LEAD_SITE_URL): string | undefined {
  const base = (siteUrl || DEFAULT_LEAD_SITE_URL).replace(/\/+$/, '');
  // THE OPERATOR'S LINK IS THE PUBLIC SITE + /property/<uuid> (the client's
  // notice must open the live page, not a preview/feed URL): the uuid wins;
  // a stored url is only a fallback for legacy rows without a uuid.
  if (p.uuid) return `${base}/property/${encodeURIComponent(p.uuid)}`;
  const raw = p.url?.trim();
  if (raw) {
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.startsWith('/')) return `${base}${raw}`;
  }
  return undefined;
}

/** The exact notification message for one property (3 lines + link). */
export function leadMatchMessage(p: Property, siteUrl = DEFAULT_LEAD_SITE_URL): string | undefined {
  const link = leadPropertyLink(p, siteUrl);
  if (!link) return undefined;
  return [...LEAD_MATCH_LINES, link].join('\n');
}

function priceCeiling(c: LeadCriteria): number | undefined {
  const raw = c.budget ?? '';
  const m = raw.match(/\d[\d.\s]*/);
  if (!m) return undefined;
  const n = Number(m[0].replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function priceFloor(c: LeadCriteria): number | undefined {
  const raw = c.priceMin ?? '';
  const m = raw.match(/\d[\d.\s]*/);
  if (!m) return undefined;
  const n = Number(m[0].replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Does one property satisfy the watch's criteria? Pure; mirrored by the
 *  handler's search filters (type category, service, bedrooms incl. the studio
 *  flag, m², price ceiling/floor, named neighborhoods, yard). */
export function watchMatchesProperty(watch: Pick<LeadWatchRow, 'criteria'>, p: Property): boolean {
  const c = watch.criteria ?? { areas: [] };
  if (c.service && p.service && p.service !== c.service) return false;
  // Category: plac / business / house / гarsonjera / apartment (never cross).
  if (c.plac) {
    if (p.plac !== true) return false;
  } else if (c.business) {
    if (p.business !== true) return false;
  } else if (c.house) {
    if (p.house !== true) return false;
  } else if (c.garsonjera) {
    if (p.house === true || p.plac === true || p.business === true) return false;
    // The feed's studio flag is authoritative; legacy rows without it fall
    // back to the one-bedroom count.
    if (p.studio !== true && p.bedrooms !== 1) return false;
  } else if (c.residential) {
    if (p.house !== true && p.business !== true && p.plac !== true) return false;
  } else if (c.bedrooms !== undefined || c.bedroomsMin !== undefined || p.house === false) {
    if (p.house === true || p.plac === true || p.business === true) return false;
  }
  if (c.bedrooms !== undefined) {
    if (p.house !== true && p.business !== true && p.plac !== true && p.bedrooms !== c.bedrooms) return false;
  }
  if (c.bedroomsMin !== undefined && c.bedroomsMax !== undefined) {
    const n = p.bedrooms ?? 0;
    if (p.house !== true && p.business !== true && p.plac !== true && (n < c.bedroomsMin || n > c.bedroomsMax)) return false;
  }
  if (c.sqm !== undefined) {
    const m2 = sqmOfRow(p);
    if (m2 !== undefined && m2 < c.sqm) return false;
  }
  if (c.yard && !(p.yardSqm && p.yardSqm > 0) && !p.features?.includes('dvor')) return false;
  const ceiling = priceCeiling(c);
  if (ceiling !== undefined && typeof p.price === 'number' && p.price > ceiling) return false;
  const floor = priceFloor(c);
  if (floor !== undefined && typeof p.price === 'number' && p.price < floor) return false;
  if ((c.areas?.length ?? 0) > 0) {
    if (!p.location) return false;
    if (!c.areas.some(a => locMatches(a, p.location as string))) return false;
  }
  return true;
}

/** THE EXACT NOTICE for an eligible property — a matched watch. */
export function leadPrettyCriteria(c: LeadCriteria): string {
  const bits: string[] = [];
  if (c.plac) bits.push('плац');
  else if (c.business) bits.push('деловен простор');
  else if (c.house) bits.push('куќа');
  else if (c.garsonjera) bits.push('гарсоњерија');
  if (c.bedrooms !== undefined) bits.push(`${c.bedrooms} спални`);
  if (c.sqm !== undefined) bits.push(`${c.sqm} м²`);
  if (c.areas?.length) bits.push(c.areas.join(', '));
  if (c.budget) bits.push(`до ${c.budget}`);
  return bits.join(', ');
}

/** The lead-watch pass: find fresh matches for every watch and send the exact
 *  notice ONCE per property (notified_ebs dedupe). Pure side effects are the
 *  store update and the injected send — the handler never calls the network. */
export async function runLeadWatchPass(opts: {
  store: LeadWatchStore;
  properties: { candidates: (q: Record<string, unknown>) => Promise<Property[]> };
  send: (chatId: string, text: string) => Promise<void>;
  onMatch?: (watch: LeadWatchRow, p: Property) => void;
  siteUrl?: string;
  log?: (line: string) => void;
}): Promise<{ watches: number; sent: number; matched: number }> {
  const { store, properties, send } = opts;
  const siteUrl = opts.siteUrl ?? DEFAULT_LEAD_SITE_URL;
  const log = opts.log ?? ((line: string) => console.log(line));
  const watches = store.listAll();
  if (watches.length === 0) return { watches: 0, sent: 0, matched: 0 };
  const all = await properties.candidates({ exclude: [] });
  let sent = 0;
  let matched = 0;
  for (const watch of watches) {
    for (const p of all) {
      if (watch.notifiedEbs.includes(p.eb)) continue;
      if (!watchMatchesProperty(watch, p)) continue;
      matched += 1;
      const message = leadMatchMessage(p, siteUrl);
      if (!message) continue;
      try {
        await send(watch.chatId, message);
        store.markNotified(watch.id, p.eb);
        sent += 1;
        log(`[lead-watch] sent chat=${watch.chatId} eb=${p.eb} lead=${watch.id}`);
        opts.onMatch?.(watch, p);
      } catch (err) {
        log(`[lead-watch] send failed chat=${watch.chatId} eb=${p.eb}: ${(err as Error).message}`);
      }
    }
  }
  return { watches: watches.length, sent, matched };
}

/** Map the session's slots + captured name/phone to a LeadWatchInput. */
export function leadInputFromSlots(
  chatId: string,
  name: string,
  phone: string,
  slots: {
    service?: string;
    house?: boolean;
    plac?: boolean;
    business?: boolean;
    garsonjera?: boolean;
    residential?: boolean;
    yard?: boolean;
    bedrooms?: number;
    bedroomsMin?: number;
    bedroomsMax?: number;
    sqm?: number;
    budget?: string;
    priceMin?: string;
    sqmRate?: number;
    location?: string;
    leadCriteriaAreas?: string[];
    anywhere?: boolean;
    poiPlaces?: Array<{ name: string }>;
    poiAnchor?: string;
  },
): LeadWatchInput {
  // THE CLIENT'S NAMED AREAS: the live location slot (when no anywhere
  // waiver), else the criteria snapshot saved before a bare «да/може» let the
  // exhausted-area lane widen to the city. The feed's « (населба)» suffix is
  // display decoration, never part of the neighborhood name.
  const stripAreaSuffix = (a: string): string =>
    a.replace(/\s*\((?:населба|naselba|општина|opstina)\)\s*$/iu, '').trim();
  const areas: string[] = [];
  const rawAreas = slots.location && !slots.anywhere
    ? slots.location.split(',')
    : (slots.leadCriteriaAreas ?? []);
  for (const part of rawAreas) {
    const a = stripAreaSuffix(part);
    if (a && !areas.includes(a)) areas.push(a);
  }
  for (const pl of slots.poiPlaces ?? []) {
    const a = stripAreaSuffix(pl.name ?? '');
    if (a && !areas.includes(a)) areas.push(a);
  }
  if (slots.poiAnchor) {
    const a = stripAreaSuffix(slots.poiAnchor);
    if (a && !areas.includes(a)) areas.push(a);
  }
  const num = (v: string | undefined): number | null => {
    const m = String(v ?? '').match(/\d[\d.\s]*/);
    if (!m) return null;
    const n = Number(m[0].replace(/[^\d]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const budget = slots.budget ?? slots.priceMin;
  const criteria: LeadCriteria = {
    service: slots.service === 'rent' ? 'rent' : slots.service === 'buy' ? 'buy' : undefined,
    house: slots.house,
    plac: slots.plac,
    business: slots.business,
    garsonjera: slots.garsonjera,
    residential: slots.residential,
    yard: slots.yard,
    bedrooms: slots.bedrooms,
    bedroomsMin: slots.bedroomsMin,
    bedroomsMax: slots.bedroomsMax,
    sqm: slots.sqm,
    budget: slots.budget,
    priceMin: slots.priceMin,
    sqmRate: slots.sqmRate,
    areas,
  };
  const propertyType = slots.plac ? 'Плац' : slots.business ? 'Деловен простор'
    : slots.house === true ? 'Куќа' : slots.garsonjera ? 'Гарсоњера' : 'Стан';
  const roomType = slots.bedrooms !== undefined ? `${slots.bedrooms} спални`
    : (slots.bedroomsMin !== undefined && slots.bedroomsMax !== undefined)
      ? `${slots.bedroomsMin}–${slots.bedroomsMax} спални`
      : slots.garsonjera ? 'Гарсоњера' : '';
  return {
    chatId,
    name: name.trim(),
    phone: phone.trim(),
    service: slots.service === 'rent' ? 'Изнајм (Кирија)' : 'Купува',
    propertyType,
    roomType,
    neighborhoods: areas,
    minPrice: num(slots.priceMin),
    maxPrice: num(slots.budget),
    minArea: slots.sqm ?? null,
    criteria,
  };
}

/** The customer_leads row the web app (/clients) expects — field names match
 *  the existing CustomerLeads page columns. */
export function customerLeadPayload(w: LeadWatchRow): Record<string, unknown> {
  const c = w.criteria;
  return {
    client_name: w.name,
    client_phone: w.phone,
    service_type: w.service || 'Купува',
    property_type: w.propertyType || 'Стан',
    room_type: w.roomType || '',
    preferred_neighborhoods: w.neighborhoods,
    min_price: w.minPrice,
    max_price: w.maxPrice,
    min_area: w.minArea,
    max_area: null,
    needs_yard: !!c.yard,
    preferred_furnished: null,
    status: 'Нов',
    priority: 'Средно',
    source: 'Lina chat',
    notes: `Забележани критериуми (chat ${w.chatId}): ${leadPrettyCriteria(c) || 'без дополнителни детали'}`,
  };
}
