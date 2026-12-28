// THE CLEAN PRICE — the owner's own figure, and the ONLY price Lina may ask an
// owner about.
//
// The public price (the feed's `cena_eur`, what the client saw on the website
// or in an ad) is the FINAL price: the owner's clean price plus the agency
// commission, rounded UP to 500 €. Ana's import pipeline computes it
// (`outbound_final/property-intelligence.js`, `calculateSellingPrice`):
//
//   commission = Math.round(clean * agencyPercent / 100)   // agencyPercent default 2
//   finalPrice = clean + commission
//   selling    = Math.ceil(finalPrice / 500) * 500          // round UP to 500 €
//
// When an owner corrects the clean price, the final price MUST be recomputed
// with that same arithmetic — a second, "close enough" formula would put two
// different prices on one appliance. `roundUpTo500` and `computeFinalFromClean`
// are the single implementation here, and the tests pin them against Ana's
// worked examples (126 001 → 126 500, 126 501 → 127 000).
//
// RENT is not marked up at all: the monthly rent IS the price the client sees,
// and the rent commission (50 % under 1.000 €, one month at 1.000 €+) is the
// separate fee ladder, never a price bump. The clean price field is SELL-only:
// for rent the clean price is the agency rent price (`cena_eur`) itself, and a
// clean price value in the feed must not override it. A corrected clean rent
// therefore becomes the new monthly rent unchanged.
//
// Owner-only discipline: the owner is communicated with the CLEAN price (sell:
// clean price field; rent: agency rent price because they are the same), and
// the client is communicated with the AGENCY price field (`cena_eur`). The
// clean price must never reach a client sentence — a client sees the
// final/agency price and the provision ladder, nothing else.

/** Ana's default agency percentage when the property carries none. */
export const DEFAULT_AGENCY_PERCENT = 2;

/** Round UP to the nearest 500 € — Ana's `roundUpTo500` (126 001 → 126 500). */
export function roundUpTo500(n: number): number {
  return Math.ceil(n / 500) * 500;
}

export interface FinalPrice {
  /** The agency commission in €, as Ana computes it. */
  commission: number;
  /** clean + commission (before the 500 € rounding). */
  finalPrice: number;
  /** What the client sees: the final price rounded UP to 500 €. */
  sellingPrice: number;
  agencyPercent: number;
}

/** The FINAL (client-facing) price from an owner's clean price — Ana's logic. */
export function computeFinalFromClean(
  cleanPrice: number,
  agencyPercent: number = DEFAULT_AGENCY_PERCENT,
): FinalPrice | undefined {
  const clean = Number(cleanPrice);
  if (!Number.isFinite(clean) || clean <= 0) return undefined;
  const pct = Number.isFinite(Number(agencyPercent)) && Number(agencyPercent) >= 0
    ? Number(agencyPercent)
    : DEFAULT_AGENCY_PERCENT;
  const commission = Math.round(clean * (pct / 100));
  const finalPrice = clean + commission;
  return { commission, finalPrice, sellingPrice: roundUpTo500(finalPrice), agencyPercent: pct };
}

/** CLASS owner-price-change: the operator's exact agency formula — clean +
 *  Math.round(clean * pct / 100), with NO 500 € rounding. The feed's public
 *  price field for this class is the exact sum (182,000 + 2% = 185,640), while
 *  `computeFinalFromClean`/`roundUpTo500` stay untouched for the existing
 *  import arithmetic pinned by the clean-price tests. */
export function exactFinalFromClean(
  cleanPrice: number,
  agencyPercent: number = DEFAULT_AGENCY_PERCENT,
): number | undefined {
  const clean = Number(cleanPrice);
  if (!Number.isFinite(clean) || clean <= 0) return undefined;
  const pct = Number.isFinite(Number(agencyPercent)) && Number(agencyPercent) >= 0
    ? Number(agencyPercent)
    : DEFAULT_AGENCY_PERCENT;
  return clean + Math.round(clean * (pct / 100));
}

const eur = (n: number): string => n.toLocaleString('mk-MK');

/** THE OWNER-FACING CLEAN PRICE FOR A PROPERTY.
 *
 *  SELL: only the clean price field (`cleanPrice`) — never fall back to the
 *  agency price, because the owner must not hear the client-facing figure.
 *  RENT: the clean price IS the agency rent price (`price`); the clean field is
 *  sell-only and ignored for rent. */
export function ownerCleanPriceOf(
  prop: { service?: 'buy' | 'rent'; price?: number; cleanPrice?: number } | undefined,
): number | undefined {
  if (!prop) return undefined;
  if (prop.service === 'rent') return prop.price ?? prop.cleanPrice;
  return prop.cleanPrice;
}

/** The owner-ask half that confirms the clean price. Appended to the FIRST
 *  availability ask only — a second/third turn already asked it. Empty when the
 *  property has no clean price on file (never a made-up figure). */
export function buildOwnerCleanPriceQuestion(cleanPrice?: number, service?: 'buy' | 'rent'): string {
  if (cleanPrice === undefined || !Number.isFinite(cleanPrice) || cleanPrice <= 0) return '';
  return service === 'rent'
    ? `Дали останува договорената чиста месечна кирија за Вас од ${eur(cleanPrice)} евра?`
    : `Дали останува договорената чиста цена за Вас од ${eur(cleanPrice)} евра?`;
}

/** THE OWNER CLEAN-PRICE HALF, WITH AN OPEN QUESTION WHEN THE FIELD IS EMPTY.
 *  The clean price field is new and may still be null; the owner is then asked
 *  for his clean price directly instead of being shown the agency price. */
export function buildOwnerCleanPriceAsk(cleanPrice?: number, service?: 'buy' | 'rent'): string {
  const known = buildOwnerCleanPriceQuestion(cleanPrice, service);
  if (known) return known;
  return service === 'rent'
    ? 'Која е Вашата чиста месечна кирија за овој имот?'
    : 'Која е Вашата чиста цена за овој имот?';
}

/** THE PRICE-CHANGE NOTICE — served to the client at arranging time, before the
 *  visit is locked. It names both figures (what he saw on the ad, what stands
 *  now) and asks whether he still wants the visit, so he decides instead of
 *  discovering the new price at the door. */
export function buildPriceChangeNotice(eb: number, oldPrice?: number, newPrice?: number): string {
  const now = newPrice !== undefined ? `, актуелната цена е ${eur(newPrice)} евра` : '';
  const before = oldPrice !== undefined
    ? `Цената за Евидентен број ${eb} е променета — на огласот беше ${eur(oldPrice)} евра${now}.`
    : `Цената за Евидентен број ${eb} е променета${now ? `:${now.replace(/^,/, '')}` : ''}.`;
  return `${before} Дали сè уште сакате посета?`;
}

/** THE OWNER'S-PRICE DISCLAIMER (owner-dictated wording, verbatim). Served when
 *  a client complains about a price that moved between the ad and the owner's
 *  confirmation — owners may reprice or change terms without telling the
 *  agency, so the system carries the last contact's data until the client asks
 *  us to verify the property. */
export const PRICE_CHANGE_DISCLAIMER =
  'Сопствениците на недвижностите го задржуваат правото за промена на цената и условите без знаење на агенцијата. Сè додека одредена недвижност не се провери по барање на клиент, системот ги има податоците од последниот контакт со сопственикот, кои може да имаат различна состојба и вредности од моменталната.';
