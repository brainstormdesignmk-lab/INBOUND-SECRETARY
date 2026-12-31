import '../compat/node16';

import { Service } from '../fsm/machine';
import { LANDLORD_DATA } from './landlords';
import { stripPoiAnnotation, FEED_LANDMARK_MAX_M } from '../geo/landmarks';
import { allowedLandmarkUrl, distM } from '../geo/precision';
import { identityKey, streetKey } from '../geo/offlineMap';
import { compactFold } from '../llm/variants';

// How a property's coordinates were obtained. Determines whether the
// runtime may TRUST them as the search center:
//   stored / google_cached          — trusted (real geocode)
//   osm_building / osm_interpolated — trusted (exact/interpolated building)
//   osm_low_confidence              — NEVER trusted (neighborhood centroid etc.)
//   osm_street_anchor               — NEVER trusted (STREET centroid: the
//                                     address resolved to the middle of a
//                                     street, not to the building — the
//                                     EB 85 class, whose «КАЈ БРАНКА» address
//                                     landed near the town centre while the
//                                     feed records it in Ново Лисиче)
export type GeoSource =
  | 'stored' | 'google_cached'
  | 'osm_building' | 'osm_interpolated'
  | 'osm_street_anchor' | 'osm_low_confidence';

// v2: THE IDENTITY IS "evidenten_broj" (EB). The feed's "id" is a UUID and
// must NOT be used for lookups — it only builds deep links.
/** A property that is STILL IN THE SYSTEM but OFF THE LIVE PAGE (a rental
 *  with a future release date — the web app's `available_from` date picker).
 *  The live feed filters these rows out, so the feed carries them in a
 *  separate `taken` list. Without it a taken rental and a property that does
 *  not exist are indistinguishable. */
export interface TakenProperty {
  eb: number;
  service?: Service;
  availableFrom?: string;  // ISO YYYY-MM-DD from the system
}

export interface Property {
  eb: number;              // Евидентен број — THE identity
  id: number;              // alias of eb (kept for existing code)
  uuid?: string;           // feed id (UUID) — only for the deep link
  address: string;
  price?: number;          // cena_eur — the FINAL (client-facing) price
  /** THE OWNER'S CLEAN PRICE — the figure the owner is communicated with.
   *  SELL: read ONLY from the clean price field (`cista_cena_eur` / aliases),
   *  which is lower by 2 % than the agency price; absent on rows imported
   *  before the field existed (then the owner is asked for it directly, never
   *  a made-up figure). RENT: equal to the agency rent price (`price`) — the
   *  clean price field is sell-only and ignored for rent. NEVER served to a
   *  client: a client sees `price` (the agency field) and the provision
   *  ladder. The basis of the final price is commission + round-up to 500 —
   *  see src/pricing/cleanPrice.ts. */
  cleanPrice?: number;
  /** The agency percentage Ana applied (feed `agency_percent`); 2 % default. */
  agencyPercent?: number;
  priceLabel?: string;     // optional display label
  location?: string;       // naselba
  // NEW — coordinates now flow through the runtime. public-properties selects
  // lat/lon/geo_source/geocoded_at and the feed mapper copies them here so
  // resolveSearchCenter() can serve a TRUSTED center instead of re-geocoding
  // the address text on every ask.
  lat?: number;
  lon?: number;
  geo_source?: GeoSource | null;
  geocoded_at?: string;
  bedrooms?: number;       // from tip_na_sobi
  sqm?: number;            // povrsina_m2 as a number (business spaces have no bedrooms — size matters)
  /** STRUCTURED storey data from the feed (public-properties returns `kat` and
   *  `vkupno_katovi` — filled by hand entry AND by Ana's import). The unit's
   *  floor and the BUILDING's storey count are different facts: a client may
   *  ask either one, and "е на последен кат?" needs both. `details` stays the
   *  fallback for rows whose ad text names the floor only. */
  floor?: number;          // kat — which floor the unit sits on (0 = приземје)
  totalFloors?: number;    // vkupno_katovi — storeys in the building
  /** Година на изградба — the feed's `godina_na_gradba` (DB `year_built`).
   *  Optional on purpose: the column is NULL for most rows, and a year answer
   *  must never be invented (`buildInfoAnswer` says the datum is missing). */
  yearBuilt?: number;
  /** Реновиран — the feed's `renoviran` (DB `renovation_year`). The feed emits
   *  the string „Не е наведено“ when empty, so it parses to undefined. */
  renovationYear?: number;
  /** Двор (м²) from the feed's `dvor_m2` (the card's „Двор“ number). A value
   *  > 0 IS the yard and its size; the feed emits 0 for "no yard", so 0 is
   *  never a size. */
  yardSqm?: number;
  size?: string;           // povrsina_m2
  business?: boolean;      // деловен простор/канцеларија/локал — the structured tip_na_nedviznina column, or (legacy rows) no bedroom type at all
  house?: boolean;         // куќа — the feed marks houses only in the opis text ("Се продава куќа…")
  plac?: boolean;          // плац/земјиште — land plot rows (no bedrooms, opis/address name the land)
  /** The feed's STUDIO category ("Гарсоњера") — a KNOWN one-room home that
   *  carries NO numeric room count. Without this flag the row rode the
   *  unknown-bedroom wildcard and answered a multi-room ask (the [22:29]
   *  trosoben capture: EB 63/80, both гарсоњери, were presented as the
   *  "closest" options for a 3-room search). `bedrooms` stays undefined on
   *  purpose: buildPropertyCard infers the гарсоњера noun from the size when
   *  no count is recorded, and that wording must not change. */
  studio?: boolean;
  features?: string[];     // garaza, lift, greenje, dvor, parking, opremenost (per feed napomena)
  /** Features the feed marks as EXPLICITLY ABSENT ("Не"/"Нема"). The feed's
   *  `lift: "Не"` is a known fact ("no lift"), not missing data — answering
   *  "not in the data" for it was the [10:39] "85 DALI E SO LIFT?" bug. */
  noFeatures?: string[];
  details?: string;        // opis
  gmaps?: string;
  /** Approximate public location ("во близина на Градежен Факултет") — the
   *  resolver's answer, stamped onto the property before it reaches any reply
   *  builder. The EXACT street must never be shown to the client. */
  landmark?: string;
  /** ДОСТАПНО ОД — the feed's own availability column (`dostapno_od`, mapped
   *  from `available_from` by the public-properties edge function, which
   *  defaults it to „Веднаш“). The app used to IGNORE this field entirely and
   *  answer «би требало сè уште да е слободна, бидејќи сè уште постои во нашата
   *  база» — a guess dressed as a fact, and the [12:35] field capture is exactly
   *  that sentence over EB 44 while the feed said „Веднаш“. Availability is a
   *  FACT WITH A SOURCE; see availabilityOf(). */
  dostapnoOd?: string;
  /** WHEN THE PROPERTY ENTERED THE AGENCY SYSTEM — the feed's `created_at`
   *  (`properties.created_at`, the date the owner gave cooperation consent).
   *  The owner's «КОГА СМЕ КОМУНИЦИРАЛЕ ЗА СТАНОТ?» is answered with THIS
   *  date; a missing value stays undefined (never invented). */
  createdAt?: string;
  /** RANKED approximate-location list, resolved ONCE at ANA's import and stored
   *  next to the property in Supabase (a `landmarks` JSONB column). Each entry
   *  is a PUBLIC place with its distance from the address — the 100m…1000m
   *  rings are just the distances, not separate lookups. Lina picks the
   *  nearest VALID entry (rotating by EB hash for variety) and falls back to
   *  the deterministic table when the field is empty. Never a street name. */
  landmarks?: FeedLandmark[];
  /** Ranking policy used to create the stored landmarks list; missing means legacy. */
  landmark_policy_version?: number;
  url?: string;
  service?: Service;       // Продава -> buy, Издава -> rent
  landlordName?: string;
  raw?: Record<string, unknown>;
}

function num(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  const n = Number(String(v).replace(/\s/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** One entry of the feed's ranked landmark list (Supabase `landmarks` JSONB). */
export interface FeedLandmark {
  landmark: string;
  type?: string;
  distance_m?: number;
  maps_url?: string;
}

/** Parse the feed's `landmarks` column defensively — garbage rows are dropped,
 *  not thrown. The street-name guard runs later at pick time (defense in
 *  depth); here we only keep well-shaped entries.
 *
 *  Two CONTRACT rules are enforced here as well, because this is the single
 *  door every consumer reads through (the chat rotation, mentionResolve, the
 *  cards) and a stored list must not be able to smuggle a defect past it:
 *    1. The `(type, distance)` annotation is metadata the enricher used to echo
 *       into the NAME ("AgroTehnA - Head Office (Shopping mall, 257м"); it is
 *       stripped whenever old rows surface it.
 *    2. A claim beyond FEED_LANDMARK_MAX_M is dropped. Legacy rows written
 *       when the enricher's radius was 2 km carry 600 m–1.2 km entries, and
 *       serving those as "во близина на …" is simply false.
 *    3. FEED HYGIENE (the fix list, item 4), applied on the way in so no
 *       consumer has to know the rules:
 *         • ONE PLACE, ONE ANCHOR — a duplicate of an entry already in the
 *           list is dropped (identityKey: name order/script/noise free), so
 *           the rotation can never spend two slots on one place;
 *         • the link must be an ALLOWED form (?cid= card, coordinate pin,
 *           stored canonical /maps/place/…) — a banned name-search URL
 *           (`/maps/search/?api=1&query=…`) is dropped HERE rather than
 *           emitted, and the reply's own link builder then re-derives the
 *           link from the landmark's coordinates/place_id. */
function parseFeedLandmarks(v: unknown): FeedLandmark[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: FeedLandmark[] = [];
  const seen = new Set<string>();
  for (const e of v) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    // A SHOP IS NOT A LANDMARK, AND A SHOP INSIDE A MALL IS THE MALL (the
    // owner's rule, the EB 53 capture: «во близина на Butik Galion» — a
    // boutique inside ТЦ Бисер, typed «Shopping mall» by the feed, in the first
    // rotation slot). The entry is KEPT here — the resolver is the layer that
    // can look the complex up in the map and serve «ТЦ Бисер» in its place
    // (landmarks.feedRosterSlots / resolve step 1); dropping it at the reader
    // would silently lose the nearest complex instead of naming it.
    const name = stripPoiAnnotation(str(o.landmark));
    if (!name || name.length > 80) continue;
    const key = identityKey(name) || name.toLowerCase();
    if (!key || seen.has(key)) continue;
    const d = Number(o.distance_m);
    const distance_m = Number.isFinite(d) && d >= 0 ? d : undefined;
    if (distance_m != null && distance_m > FEED_LANDMARK_MAX_M) continue;
    seen.add(key);
    out.push({
      landmark: name,
      type: str(o.type) || undefined,
      distance_m,
      maps_url: allowedLandmarkUrl(str(o.maps_url)) || undefined,
    });
  }
  return out.length > 0 ? out : undefined;
}

function str(v: unknown): string {
  return String(v ?? '').trim();
}

function parseService(raw: unknown): Service | undefined {
  const s = str(raw).toLowerCase();
  if (s.includes('издава') || s.includes('iznajm') || s.includes('rent')) return 'rent';
  if (s.includes('продава') || s.includes('prodaz') || s.includes('buy') || s.includes('sale')) return 'buy';
  return undefined;
}

function parseBedrooms(raw: unknown): number | undefined {
  const m = str(raw).match(/(\d+)(?:[.,](\d+))?/);
  if (!m) return undefined;
  const v = parseFloat(`${m[1]}.${m[2] ?? '0'}`);
  return Math.max(1, Math.round(v));
}

/** The feed's STUDIO category — the `tip_na_sobi` column literally says
 *  "Гарсоњера". Deliberately NOT inferred from size: the live feed has 35 м²
 *  2-собен and 8 м² 3-собен rows that a ≤35 м² rule would mislabel a studio
 *  and drop from the room searches they legitimately answer. */
function isStudio(r: Record<string, unknown>): boolean {
  return /гарсоњер|garsonjer|студио|studio/i.test(str(r.tip_na_sobi));
}

/** A property is COMMERCIAL either by its STRUCTURED type column
 *  (`tip_na_nedviznina` = "Деловен простор") or, legacy, by having NO bedroom
 *  type — the feed used to mark деловен простор/канцеларија/локал that way
 *  ("Нема податок"/empty).
 *  THE TYPE COLUMN WINS (the [20:58] business capture): EB 42 КАЈ КАТОЛИЧКА
 *  (126 м², 1.000 €) carries tip_na_nedviznina "Деловен простор" but a
 *  tip_na_sobi of "3-собен" (the agency fills the room field with the layout),
 *  so the bedroom-only rule mapped it as a 3-bedroom FLAT: it vanished from
 *  the business pool (the client's pair near Католичка came back as EB 59 +
 *  EB 57) and could be served to a family looking for three rooms. */
function isBusiness(r: Record<string, unknown>): boolean {
  if (/деловен|deloven|канцелари|kancelari|локал|lokal|дуќан|dukjan|office/i.test(str(r.tip_na_nedviznina))) {
    return true;
  }
  const tip = str(r.tip_na_sobi).toLowerCase().replace(/\s+/g, ' ');
  return tip === '' || tip === 'нема податок' || tip === 'нема' || tip === 'не е наведено';
}

/** A HOUSE (куќа) — the feed carries houses as ordinary bedroom rows and marks
 *  them only in the opis text ("Се продава куќа…", "Се издава Куќа…"). The
 *  STRUCTURED columns count too (the V16K11 live capture): a row titled
 *  „Куќа Повеќе соби" with tip_na_nedviznina „Куќа" (EB 55, Влае) mapped as
 *  a bedroom-less apartment wildcard and was presented to a 1-bedroom
 *  apartment buyer — the type fields must win over a detail-less opis.
 *  CAVEAT: naslov/adresa matching is passive-safe (opis first) so an ad
 *  whose TEXT references a house (“стан во куќа” in the opis) still lands
 *  apartment — only a row that is house-typed AND detail-less flips. */
function isHouse(r: Record<string, unknown>): boolean {
  if (/(куќ|кука|house|kukja|kuka)/i.test(str(r.opis))) return true;
  // Structured type columns: tip_na_nedviznina is the feed's own category
  // ("Куќа"), naslov/adresa the agency's title ("Куќа Повеќе соби"). Checked
  // only when the opis names NO property type at all — when the opis DOES
  // name one, the legacy rule above stands verbatim (no behavior change for
  // any row with a type-bearing opis).
  const typed = `${str(r.tip_na_nedviznina)} ${str(r.naslov)} ${str(r.adresa)}`;
  return /(куќ|кука|house|kukja|kuka)/i.test(typed);
}

/** A LAND PLOT (плац/земјиште) — the feed carries land rows as bedroom-less
 *  rows whose address/title names the land ("Плац за градење…"). Must be
 *  checked BEFORE isBusiness: both are bedroom-less, but a land row is NOT
 *  commercial premises. A land word in the OPIS alone counts only on a
 *  bedroom-less row — "куќа со плац од 500 м²" is a house ad naming its
 *  yard plot, never a land listing. */
function isPlac(r: Record<string, unknown>): boolean {
  const LAND = /(плац|plac|земјишт|zemji[sš]t|zemi[sš]t)/i;
  if (LAND.test(`${str(r.adresa)} ${str(r.naslov)}`)) return true;
  return LAND.test(str(r.opis)) && isBusiness(r);
}

/**
 * Feed features -> clean Macedonian phrases. The feed stores "Лифт: Да",
 * "Греење: Струја" — a bare "Клуч: Вредност" list that reads as noise
 * ("Одлики: Лифт: Да"). We render real phrases instead, so both the
 * code-built cards AND the LLM context get "лифт, греење на струја…".
 */
export function featurePhrases(r: Record<string, unknown>): string[] {
  const out: string[] = [];
  const v = (k: string) => str(r[k]).toLowerCase();
  const yes = (k: string) => {
    const x = v(k);
    return !!x && x !== 'не' && x !== 'нема' && x !== 'не е наведено';
  };
  if (yes('garaza')) out.push('гаража');
  if (yes('lift')) out.push('лифт');
  const g = v('greenje');
  if (yes('greenje')) {
    if (g.includes('струја')) out.push('греење на струја');
    else if (g.includes('парно')) out.push('парно');
    else if (g.includes('дрва')) out.push('греење на дрва');
    else out.push(`греење на ${g}`);
  }
  if (yes('dvor')) out.push('двор');
  // Terrace/basement/AC were stored by the agency card but the feed never
  // selected them (v11 does), so "има ли тераса / подрум / клима" had no data.
  if (yes('terasa')) out.push('тераса');
  if (yes('podrum')) out.push('подрум');
  if (yes('klima')) out.push('клима');
  const pk = v('parking');
  if (yes('parking')) {
    if (pk.includes('приватен')) out.push('приватен паркинг');
    else if (pk.includes('јавен')) out.push('јавен паркинг');
    else out.push(pk);
  }
  const op = v('opremenost');
  if (yes('opremenost')) out.push(op === 'наместен' ? 'наместен' : op); // keep "делумно наместен" intact
  return out;
}

/** The features the feed KNOWS ARE ABSENT (`lift: "Не"`, `dvor: "Не"` …).
 *  `yes()` in featurePhrases treats "Не"/"Нема" as "no feature"; without
 *  this second reading the yes/no ask cannot tell "no lift" from "not
 *  recorded", and both got the owner-relay line. */
export function absentFeaturePhrases(r: Record<string, unknown>): string[] {
  const out: string[] = [];
  const no = (k: string) => {
    const x = str(r[k]).trim().toLowerCase();
    return x === 'не' || x === 'нема';
  };
  if (no('garaza')) out.push('гаража');
  if (no('lift')) out.push('лифт');
  if (no('dvor')) out.push('двор');
  if (no('terasa')) out.push('тераса');
  if (no('podrum')) out.push('подрум');
  if (no('klima')) out.push('клима');
  return out;
}

/** Macedonian-aware title case — the feed stores addresses in ALL CAPS.
 *
 *  A BARE ROMAN NUMERAL keeps its capitals. The lowercase pass turned the
 *  feed's own neighbourhood naming ("КАРПОШ III") into "Карпош Iii", which is
 *  why normalizeLocation has always restored numerals afterwards — the ADDRESS
 *  path (titleCase on `adresa`) never did, so any address carrying a numeral
 *  was displayed mangled (EB 48: "Руските згради (кај Сити Мол), Карпош III").
 *  One rule, both paths: a token that is nothing but numeral letters and was
 *  written in caps stays as written. */
export function titleCase(s: string): string {
  return s.replace(/(^|\s)(\S+)/gu, (_, sp: string, word: string) => {
    if (/^[IVXLCDM]+$/.test(word)) return sp + word;
    return sp + word.toLowerCase().replace(/^(\p{L})/u, c => c.toUpperCase());
  });
}

// The agency feed was typed in lossy Latin (ž->z, č->c, š->s, ќ->k) and then
// converted back to Cyrillic with a naive per-letter map, producing corrupted
// words: "ziveese"->"зивеесе", "cist"->"цист", "masina"->"масина",
// "moznost"->"мозност". The corruption is NOT invertible per letter (з/ц/с
// are legitimately common), so we fix the KNOWN garbled words word-level —
// valid words like "за"/"соба"/"одлична" are never touched.
const MK_GARBLED: Array<[string, string]> = [
  // longer first — "авионцето" before the standalone "авионце"
  ['авионцето', 'авиончето'],
  ['авионце', 'авионче'],
  ['зивеесе', 'живееше'],
  ['одлицна', 'одлична'],
  ['фризидер', 'фрижидер'],
  ['земјистето', 'земјиштето'],
  ['игралиста', 'игралишта'],
  ['југосвовенска', 'југословенска'],
  ['масина', 'машина'],
  ['комсии', 'комшии'],
  ['сематски', 'шематски'],
  ['наплака', 'наплаќа'],
  ['мозност', 'можност'],
  ['месеца', 'месеци'],
  ['мњсеци', 'месеци'],
  ['спаизи', 'спални'],
  ['маџери', 'маџари'],
  ['усте', 'уште'],
  ['цист', 'чист'],
  ['ке', 'ќе'],
  // Acronyms the agency typed lowercase — always re-uppercased.
  ['асном', 'АСНОМ'],
  ['дупот', 'ДУП-от'],
];

// Unicode-aware word boundaries (JS \b only knows ASCII).
const MK_GARBLED_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${MK_GARBLED.map(([g]) => g).join('|')})(?![\\p{L}\\p{N}])`,
  'giu',
);

/** Fix feed-text corruption (lossy Latin->Cyrillic) word by word, keeping the
 *  matched token's casing (ЦИСТ -> ЧИСТ, Цист -> Чист, цист -> чист).
 *  Acronym entries (АСНОМ, ДУП-от) always render in their fixed case. */
export function cleanMacedonian(text: string): string {
  if (!text) return text;
  return text.replace(MK_GARBLED_RE, (m) => {
    const entry = MK_GARBLED.find(([g]) => g === m.toLowerCase());
    if (!entry) return m;
    const fix = entry[1];
    if (fix !== fix.toLowerCase()) return fix; // АСНОМ / ДУП-от — fixed case
    const allCaps = m === m.toUpperCase() && m !== m.toLowerCase();
    if (allCaps) return fix.toUpperCase();
    const first = m.charAt(0);
    if (first !== first.toLowerCase() && first === first.toUpperCase()) {
      return fix.charAt(0).toUpperCase() + fix.slice(1);
    }
    return fix;
  });
}

// The feed's FULL vocabulary. 'osm_street_anchor' used to be missing here, so
// the value was dropped on import and the row's street-centroid point then
// passed for a trusted, building-level geocode (the resolver only distrusted
// the explicit 'osm_low_confidence').
const GEO_SOURCES = new Set(['stored', 'google_cached', 'osm_building', 'osm_interpolated', 'osm_street_anchor', 'osm_low_confidence']);

/** A storey number from the feed: 3, "3", "3 кат", "приземје" → 0, and the
 *  payload's "Не е наведено" / empty / null → undefined. Shared by `kat`
 *  (unit floor) and `vkupno_katovi` (building storeys) so the two can never
 *  drift apart in parsing. */
function parseStorey(v: unknown): number | undefined {
  const valid = (n: number): boolean => Number.isFinite(n) && (n >= 0 || n === -1 || n === -2);
  if (typeof v === 'number') return valid(v) ? v : undefined;
  const s = str(v).trim().toLowerCase();
  if (!s || s.includes('не е наведено')) return undefined;
  if (s.includes('сутерен') || s.includes('suteren')) return -1;
  if (s.includes('поткров') || s.includes('potkrov')) return -2;
  if (s.startsWith('призем') || s.startsWith('prizem')) return 0;
  const m = s.match(/-?\d{1,3}/);
  if (!m) return undefined;
  const n = Number(m[0]);
  return valid(n) ? n : undefined;
}

/** The property's system-entry date (created_at) from the feed/raw row, or
 *  undefined when the feed did not carry it — never a guess. */
export function propertyEnteredAt(p: Property | undefined): string | undefined {
  if (!p) return undefined;
  const raw = p.raw as Record<string, unknown> | undefined;
  const fromRaw = raw ? (str(raw.created_at) || str(raw.createdAt) || str(raw.entered_at) || str(raw.owner_consent_at)) : '';
  const v = str(p.createdAt) || fromRaw;
  return v || undefined;
}

// Exported for tests — the feed→Property contract (0 м² = missing) is pinned.
export function mapRow(r: Record<string, unknown>): Property | null {
  const eb = Math.floor(Number(str(r.evidenten_broj)));
  if (!Number.isFinite(eb) || eb <= 0) return null;
  const lat = num(r.lat);
  const lon = num(r.lon);
  const geoRaw = str(r.geo_source).trim();
  const policyRaw = r.landmark_policy_version;
  const policyNum = Number(policyRaw);
  const landmarkPolicyVersion = policyRaw != null && Number.isSafeInteger(policyNum) && policyNum >= 0
    ? policyNum : undefined;
  const service = parseService(r.servis);
  const price = num(r.cena_eur);
  // The clean price sits in its own graph field (added with the owner's
  // 2026-11-11 brief). SELL reads only that field (lower by 2 % than the
  // agency price); RENT clean price IS the agency rent price and the clean
  // field is ignored. Accept the column names the app/feed may use until the
  // graph settles; a missing sell value stays undefined (owner is asked for
  // the clean price, never quoted the agency price).
  const cleanField = num(r.cista_cena_eur) ?? num(r.owner_price_eur) ?? num(r.clean_price_eur);
  const prop: Property = {
    eb,
    id: eb,
    uuid: typeof r.id === 'string' ? r.id : undefined,
    address: cleanMacedonian(titleCase(str(r.adresa) || str(r.naslov))) || `Имот ЕБ ${eb}`,
    price,
    cleanPrice: service === 'rent' ? price : cleanField,
    agencyPercent: num(r.agency_percent) ?? num(r.provizija_procent),
    priceLabel: str(r.cena_label) || undefined,
    // The feed leaves a few rows area-less; their own address/ad text names
    // the neighborhood, and an area-less row is invisible to every area-scoped
    // band/extreme ask (feedArea below is the same rule for direct callers).
    location: str(r.naselba) || deriveAreaFromText(`${str(r.adresa)} ${str(r.opis)}`),
    lat: lat !== undefined ? lat : undefined,
    lon: lon !== undefined ? lon : undefined,
    geo_source: lat !== undefined && lon !== undefined && GEO_SOURCES.has(geoRaw)
      ? geoRaw as GeoSource : undefined,
    geocoded_at: str(r.geocoded_at) || undefined,
    // The availability column the feed already emits (see Property.dostapnoOd).
    // Accept both spellings until the graph settles; an absent value stays
    // undefined so availabilityOf() can say "no datum" instead of guessing.
    dostapnoOd: str(r.dostapno_od) || str(r.available_from) || undefined,
    createdAt: str(r.created_at) || str(r.createdAt) || str(r.entered_at) || str(r.owner_consent_at) || undefined,
    bedrooms: isBusiness(r) ? undefined : parseBedrooms(r.tip_na_sobi),
    // povrsina_m2 = 0 means MISSING (the scraper writes 0 when the ad has no
    // area). A 0 m² property does not exist — treat as absent so the card
    // never prints "Има 0 м² деловна површина" (the EB 57 transcript bug).
    sqm: num(r.povrsina_m2) || undefined,
    // kat / vkupno_katovi are the feed's structured columns (public-properties
    // maps `floor` and `total_floors` to them). "Не е наведено" is a STRING in
    // that payload, so it must parse to undefined, not NaN/0.
    floor: parseStorey(r.kat) ?? parseStorey(r.floor),
    // Construction/renovation years are REAL columns (year_built /
    // renovation_year) that the feed already emits as godina_na_gradba /
    // renoviran — the mapper ignored them, so a year question could only ever
    // fall through to the LLM (and got a generic pitch).
    yearBuilt: num(r.godina_na_gradba) ?? num(r.year_built),
    renovationYear: num(r.renoviran) ?? num(r.renovation_year),
    // 0 storeys is not a building — the old card wrote 0 for an empty
    // "Кат на објект". Keep it unknown so the answer never says "0 ката".
    totalFloors: (() => {
      const n = parseStorey(r.vkupno_katovi) ?? parseStorey(r.total_floors);
      return n !== undefined && n > 0 ? n : undefined;
    })(),
    yardSqm: (() => {
      const n = num(r.dvor_m2);
      return n !== undefined && n > 0 ? n : undefined;
    })(),
    business: isBusiness(r) && !isPlac(r),
    house: isHouse(r) && !isPlac(r),
    plac: isPlac(r),
    studio: isStudio(r) && !isPlac(r) ? true : undefined,
    size: (num(r.povrsina_m2) ?? 0) > 0 ? `${r.povrsina_m2} м²` : undefined,
    features: featurePhrases(r),
    noFeatures: absentFeaturePhrases(r),
    details: cleanMacedonian(str(r.opis)) || undefined,
    gmaps: str(r.gmaps) || undefined,
    landmarks: parseFeedLandmarks(r.landmarks),
    landmark_policy_version: landmarkPolicyVersion,
    url: str(r.url) || undefined,
    service,
    raw: r,
  };
  const li = LANDLORD_DATA.get(prop.eb);
  if (li) prop.landlordName = li.name;
  return prop;
}

// --- Macedonian Latin<->Cyrillic location matching ---------------------------
// Clients write in Latin script ("CENTAR", "KAPISTEC", "DEBAR MAALO") while the
// feed stores Cyrillic ("Центар", "Капиштец"). A plain substring compare fails
// across scripts — the reason searches returned 0 despite matching offers.
// We compare canonical KEYS: the raw string plus its transliterations.

const MK_LAT2CYR: Array<[string, string]> = [
  ['lj', 'љ'], ['nj', 'њ'], ['dj', 'ѓ'], ['gj', 'ѓ'], ['kj', 'ќ'],
  ['zh', 'ж'], ['ch', 'ч'], ['dz', 'џ'], ['sh', 'ш'],
  ['a', 'а'], ['b', 'б'], ['v', 'в'], ['g', 'г'], ['d', 'д'], ['e', 'е'],
  ['z', 'з'], ['i', 'и'], ['j', 'ј'], ['k', 'к'], ['l', 'л'], ['m', 'м'],
  ['n', 'н'], ['o', 'о'], ['p', 'п'], ['r', 'р'], ['s', 'с'], ['t', 'т'],
  ['u', 'у'], ['f', 'ф'], ['h', 'х'], ['c', 'ц'], ['y', 'ј'],
];

// Loose Latin→Cyrillic: "dj" → "џ" (Skopje informal Latin uses "dj" for both ѓ
// and џ — "madjari" = Маџари, not Маѓари). Used alongside MK_LAT2CYR in
// locKeys so both interpretations are tried.
const MK_LAT2CYR_LOOSE: Array<[string, string]> = [
  ['lj', 'љ'], ['nj', 'њ'], ['dj', 'џ'], ['gj', 'ѓ'], ['kj', 'ќ'],
  ['zh', 'ж'], ['ch', 'ч'], ['dz', 'џ'], ['sh', 'ш'],
  ['a', 'а'], ['b', 'б'], ['v', 'в'], ['g', 'г'], ['d', 'д'], ['e', 'е'],
  ['z', 'з'], ['i', 'и'], ['j', 'ј'], ['k', 'к'], ['l', 'л'], ['m', 'м'],
  ['n', 'н'], ['o', 'о'], ['p', 'п'], ['r', 'р'], ['s', 'с'], ['t', 'т'],
  ['u', 'у'], ['f', 'ф'], ['h', 'х'], ['c', 'ц'], ['y', 'ј'],
];

const MK_CYR2LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'gj', е: 'e', ж: 'zh', з: 'z',
  ѕ: 'dz', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', ќ: 'kj', у: 'u', ф: 'f', х: 'h',
  ц: 'c', ч: 'ch', џ: 'dz', ш: 'sh',
};

// Informal Skopje Latin: ш->s ("kapistec" for Капиштец), ќ->k, ѓ->g, ч->c.
const MK_LOOSE: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'g', е: 'e', ж: 'z', з: 'z',
  ѕ: 'dz', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', ќ: 'k', у: 'u', ф: 'f', х: 'h',
  ц: 'c', ч: 'c', џ: 'dz', ш: 's',
};

function latToCyr(s: string, table: Array<[string, string]> = MK_LAT2CYR): string {
  const low = s.toLowerCase();
  let out = '';
  let i = 0;
  while (i < low.length) {
    const pair = low.slice(i, i + 2);
    const hit = table.find(([k]) => k === pair);
    if (hit) { out += hit[1]; i += 2; continue; }
    const single = table.find(([k]) => k === low[i]);
    out += single ? single[1] : low[i];
    i += 1;
  }
  return out;
}

function cyrToLat(s: string, table: Record<string, string>): string {
  let out = '';
  for (const ch of s.toLowerCase()) out += table[ch] ?? ch;
  return out;
}

// Common Latin misspellings / Skopje typing confusions → canonical Cyrillic.
// "u" vs "v" (у/в), "dj" vs "dz" (ѓ/џ), informal abbreviations.
// Comprehensive Latin → Cyrillic aliases for ALL Skopje neighborhoods.
// Covers: standard transliteration, informal variants, u/v confusion, dj/dz confusion,
// short forms, common misspellings, and TYPED TYPOS (missing/extra/wrong letters).
// Comprehensive Latin → Cyrillic aliases for ALL Skopje neighborhoods.
// Covers: standard transliteration, informal variants, u/v confusion, dj/dz confusion,
// short forms, common misspellings, and TYPED TYPOS (missing/extra/wrong letters).
const LAT_ALIASES: Record<string, string> = {
  'centar': 'центар', 'tsentar': 'центар', 'center': 'центар',
  'cenar': 'центар', 'cntar': 'центар', 'cnetar': 'центар',
  'cenatar': 'центар', 'sentar': 'центар', 'zentar': 'центар',
  'karpos': 'карпош', 'karposh': 'карпош', 'karpossh': 'карпош',
  'karpos III': 'карпош iii', 'karpos3': 'карпош iii', 'karpos ii': 'карпош ii',
  'karps': 'карпош', 'karpoo': 'карпош', 'karpso': 'карпош',
  'karposhe': 'карпош', 'krapos': 'карпош', 'karpossho': 'карпош',
  'aerodrom': 'аеродром', 'aerodrom skopje': 'аеродром', 'aerdrom': 'аеродром',
  'aerodr': 'аеродром', 'aerodromm': 'аеродром', 'aerodroom': 'аеродром',
  'kisela voda': 'кисела вода', 'kisela': 'кисела вода', 'kisela-voda': 'кисела вода',
  'kiselavoda': 'кисела вода', 'kisla voda': 'кисела вода', 'kisela vod': 'кисела вода',
  'kissela': 'кисела вода', 'kisella': 'кисела вода', 'kapishtec': 'капиштец',
  'kapistec': 'капиштец', 'kapishtets': 'капиштец', 'kapistets': 'капиштец',
  'kapishtez': 'капиштец', 'kapistez': 'капиштец', 'kapishtezc': 'капиштец',
  'kappishtec': 'капиштец', 'cair': 'чаир', 'chair': 'чаир',
  'chayir': 'чаир', 'cahir': 'чаир', 'chayr': 'чаир',
  'cairr': 'чаир', 'chayri': 'чаир', 'caeri': 'чаир',
  'taftalidze': 'тафталиџе', 'taftalidje': 'тафталиџе', 'taftalidge': 'тафталиџе',
  'taftaldze': 'тафталиџе', 'taftalide': 'тафталиџе', 'taftalizhe': 'тафталиџе',
  'taftalidzhe': 'тафталиџе', 'madjari': 'маџари', 'madzhari': 'маџари',
  'madzari': 'маџари', 'majiari': 'маџари', 'madari': 'маџари',
  'madiari': 'маџари', 'madjri': 'маџари', 'majari': 'маџари',
  'madjarii': 'маџари', 'mdjari': 'маџари',
  // NOT Маџари (the [20:15] capture): "MADJAR MAALO" is the CENTRE
  // neighbourhood the feed's own customer info names on EB 91 ("Стан во
  // Маџар Маало", location=Центар). Mapping it to Маџари answered a
  // Дебара-Маало/Маџари confusion instead of the EB 91 the client meant;
  // the bare 'маало/maalo' token is a generic suffix, handled below.
  'madjar maalo': 'центар', 'madjari maalo': 'центар',
  'маџар маало': 'центар', 'маџари маало': 'центар',
  'vlae': 'влае',
  'vlae skopje': 'влае', 'vlaje': 'влае', 'vlajе': 'влае',
  'vlaj': 'влае', 'vlaee': 'влае', 'novo lisice': 'ново лисиче',
  'novo lisitche': 'ново лисиче', 'novo-lisice': 'ново лисиче', 'novo lisiche': 'ново лисиче',
  'novo lissice': 'ново лисиче', 'lisice': 'лисиче', 'lisitche': 'лисиче',
  'lisiche': 'лисиче', 'lissice': 'лисиче', 'lisicee': 'лисиче',
  'vodno': 'водно', 'vodno skopje': 'водно', 'vodnoo': 'водно',
  'vodnno': 'водно', 'kozle': 'козле', 'kozle skopje': 'козле',
  'kozzle': 'козле', 'kozlee': 'козле', 'kozlе': 'козле',
  'skopje sever': 'скопје север', 'skopje-sever': 'скопје север', 'sever': 'скопје север',
  'skopje severr': 'скопје север', 'skopjee sever': 'скопје север', 'skopje svr': 'скопје север',
  'debar maalo': 'дебар маало', 'debar-maalo': 'дебар маало', 'debar': 'дебар маало',
  'debaar': 'дебар маало', 'debar malo': 'дебар маало', 'debar maallo': 'дебар маало',
  'debar maalо': 'дебар маало', 'debar maao': 'дебар маало', 'gazi baba': 'гази баба',
  'gazi-baba': 'гази баба', 'gazii baba': 'гази баба', 'gazi babа': 'гази баба',
  'gazibaba': 'гази баба', 'gazi babbа': 'гази баба', 'butel': 'бутел',
  'butel skopje': 'бутел', 'buutel': 'бутел', 'butell': 'бутел',
  'buttel': 'бутел', 'ilinden': 'илинден', 'ilindenn': 'илинден',
  'ilindan': 'илинден', 'iliden': 'илинден', 'saraj': 'сарай',
  'saray': 'сарай', 'sarrai': 'сарай', 'saraaj': 'сарай',
  'saraji': 'сарай',  'djorce petrov': 'ѓорче петров', 'gorce petrov': 'ѓорче петров',
  // "gjorce" (the [13:48] capture "NESTO VO GJORCE IMA?"): the most common
  // informal latinization of ѓ (gj) was the ONE variant missing here — the
  // ask never resolved the area and the funnel served a city-wide pool
  // (a Влае house answered a Gjorce apartment conversation).
  'gjorce': 'ѓорче петров', 'gjorce petrov': 'ѓорче петров', 'gjorcepetrov': 'ѓорче петров',
  'gjorge': 'ѓорче петров', 'gjorge petrov': 'ѓорче петров', 'gjortse': 'ѓорче петров',
  'gjorcee': 'ѓорче петров', 'gjorcee petrov': 'ѓорче петров', 'gjorce pertov': 'ѓорче петров',
  'gjorce petrovv': 'ѓорче петров', 'gjorche petrov': 'ѓорче петров', 'gjordje petrov': 'ѓорче петров',
  'djorcepetrov': 'ѓорче петров', 'djorcee petrov': 'ѓорче петров', 'djorche petrov': 'ѓорче петров',
  'gorche petrov': 'ѓорче петров', 'djorce petrovv': 'ѓорче петров', 'dordje petrov': 'ѓорче петров',
  'dorce petrovv': 'ѓорче петров', 'djorce pertov': 'ѓорче петров', 'djorcee': 'ѓорче петров',
  'gorche': 'ѓорче петров', 'dorce': 'ѓорче петров', 'autokomanda': 'автокоманда',
  'autokomnada': 'автокоманда', 'avtokomanda': 'автокоманда', 'auto komanda': 'автокоманда',
  'avtokmmanda': 'автокоманда', 'avtokomannda': 'автокоманда', 'autokomanada': 'автокоманда',
  'avtokmanda': 'автокоманда', 'autokomandaa': 'автокоманда', 'avtokomandaa': 'автокоманда',
  'auto-komanda': 'автокоманда', 'autokkomanda': 'автокоманда', 'crnice': 'црниче',
  'crnise': 'црниче', 'crnishe': 'црниче', 'crnicee': 'црниче',
  'crnnice': 'црниче', 'crnisee': 'црниче', 'crniche': 'црниче',
  'crniice': 'црниче', 'radishani': 'радишани', 'radisani': 'радишани',
  'radishanii': 'радишани', 'radishany': 'радишани', 'hrom': 'хром',
  'hroom': 'хром', 'hromm': 'хром', 'hrom skopje': 'хром',
  'zelezara': 'железара', 'zelezara skopje': 'железара', 'zelezarra': 'железара',
  'zeleezara': 'железара', 'zelezaraa': 'железара', 'zelezzara': 'железара',
  'shuto orizari': 'шуто оризари', 'shuto-orizari': 'шуто оризари', 'shuto': 'шуто оризари',
  'shuto orizarii': 'шуто оризари', 'shuto orizarri': 'шуто оризари', 'shutoo orizari': 'шуто оризари',
  'przhino': 'пржино', 'przino': 'пржино', 'przhno': 'пржино',
  'przhinno': 'пржино', 'momin potok': 'момин поток', 'momin-potok': 'момин поток',
  'momin potokk': 'момин поток', 'momin pootok': 'момин поток', 'mominn potok': 'момин поток',
  'beg': 'бег', 'beg skopje': 'бег', 'beeg': 'бег',
  'begg': 'бег', 'zlokukani': 'злокуќани', 'zlokutcani': 'злокуќани',
  'zlokuqani': 'злокуќани', 'vizbegovo': 'визбегово', 'vizbeg': 'визбегово',
  'vizbeegovo': 'визбегово', 'vizbeggovo': 'визбегово', 'dracevo': 'драчево',
  'drachevo': 'драчево', 'drachevо': 'драчево', 'draceevо': 'драчево',
  'dracevо': 'драчево', 'drachevoo': 'драчево', 'dracevvo': 'драчево',
  'dracevoo': 'драчево', 'singelik': 'сингелиќ', 'singelic': 'сингелиќ',
  'singelik skopje': 'сингелиќ', 'singellik': 'сингелиќ', 'singelikk': 'сингелиќ',
  'novo madjari': 'ново маџари', 'novo madzhari': 'ново маџари', 'novo-madjari': 'ново маџари',
  'novo madari': 'ново маџари', 'novo madjri': 'ново маџари', 'novo madjarii': 'ново маџари',
  'novo majari': 'ново маџари',
};

/** Canonical matching keys: raw + transliterations, lowercased, single-spaced. */
// A location ask runs locMatches against EVERY known neighborhood; the query
// side would otherwise re-transliterate the same message dozens of times per
// turn. The key set is pure per input string, so cache it (bounded).
const LOC_KEYS_CACHE = new Map<string, Set<string>>();
const LOC_KEYS_CACHE_MAX = 4096;
function locKeys(s: string): Set<string> {
  const cached = LOC_KEYS_CACHE.get(s);
  if (cached) return cached;
  const low = s.toLowerCase().trim().replace(/\s+/g, ' ');
  const keys = new Set<string>([low]);
  keys.add(cyrToLat(low, MK_CYR2LAT));   // "капиштец" -> "kapishtec"
  keys.add(cyrToLat(low, MK_LOOSE));     // "капиштец" -> "kapistec"
  const fromLat = latToCyr(low);              // "centar" -> "центар"
  if (fromLat !== low) keys.add(fromLat);
  const fromLatLoose = latToCyr(low, MK_LAT2CYR_LOOSE); // "madjari" -> "маџари"
  if (fromLatLoose !== low && fromLatLoose !== fromLat) keys.add(fromLatLoose);
  // ф↔в TYPO SWAP (the [10:56] TUI capture): a Cyrillic ф is routinely typed
  // as в ("ТАВТАЛИЏЕ" for Тафталиџе). locMatches builds keys for BOTH sides
  // through this function, so a symmetric per-token variant pair resolves it
  // — the funnel re-asked the neighborhood the client had just answered
  // because the keys never met. GRAMMAR/MODIFIER GUARD (properties.test.ts):
  // the swap must only touch CONTENT tokens — a compound copy with a swapped
  // modifier ('ново лисиче' → 'нофо лисиче') drops out of SETTLEMENT_MOD_WORDS
  // and its bare base escapes the word-overlap guard against sibling
  // settlements, while a swapped preposition ('во лисиче' → 'фо лисиче') does
  // the same from the ask side. Skopje has no real area pair differing by
  // exactly ф/в in a content word, and both sides swap identically, so every
  // containment/word check stays consistent.
  for (const tok of low.split(/[^а-џa-z0-9]+/iu)) {
    if (tok.length < 4 || !/[\u0400-\u04ff]/u.test(tok) || /[a-z]/u.test(tok)) continue;
    if (SETTLEMENT_MOD_WORDS.has(tok) || PREP_TOKENS.has(tok)
      || CITY_TOKEN_RE.test(tok) || GENERIC_TOKEN_RE.test(tok)) continue;
    if (tok.includes('в')) keys.add(low.replace(tok, tok.replace(/в/gu, 'ф')));
    if (tok.includes('ф')) keys.add(low.replace(tok, tok.replace(/ф/gu, 'в')));
  }
  // Explicit alias: "autokomanda" → "автокоманда" (u/v confusion)
  // Check both the full string AND individual words ("madjari ili autokomanda")
  const alias = LAT_ALIASES[low]
    // Also try the alias with a leading preposition stripped — a QUERY like
    // 'vo novo madjari' must reach the compound alias ('novo madjari' →
    // 'ново маџари') or it can never match its own neighborhood.
    ?? LAT_ALIASES[low.replace(/^(?:vo|во|во|na|на)\s+/iu, '')];
  if (alias) keys.add(alias);
  const lowWords = low.split(/\s+/);
  for (const word of lowWords) {
    const wAlias = LAT_ALIASES[word];
    if (!wAlias) continue;
    // Sibling-settlement guard: 'novo lisice' must not gain the bare-base key
    // ('lisice' → 'лисиче') — that would merge Ново Лисиче with Лисиче, two
    // DIFFERENT municipalities. The decision is the TOKEN's own neighborhood in
    // the sentence: immediately behind a settlement modifier, the word IS the
    // compound's base. The old test — "every OTHER word is a modifier" — only
    // held while the query WAS the compound, so a full sentence ("gledav eden
    // stan kaj vas vo novo lisice") added the bare key 'лисиче' and the
    // location slot echoed "Ново Лисиче, Лисиче": a place the client never
    // named. Bare 'lisice' and 'karpos 3' still get theirs.
    const at = lowWords.map((w, i) => (w === word ? i : -1)).filter(i => i >= 0);
    if (!at.some(i => !_modAdjacent(lowWords, i))) continue;
    keys.add(wAlias);
  }
  // COMPOUND aliases ride inside FULL client sentences — the full-string
  // lookup and the single-word loop can never reach "…vo madjar maalo so dve
  // spalni" (the word is 'madjar maalo', two tokens). Test each adjacent
  // word PAIR; the alias map only ever holds place names, so a random
  // bigram colliding with one is not a realistic path.
  for (let i = 0; i < lowWords.length - 1; i++) {
    const pairAlias = LAT_ALIASES[`${lowWords[i]} ${lowWords[i + 1]}`];
    if (pairAlias) keys.add(pairAlias);
  }
  if (LOC_KEYS_CACHE.size >= LOC_KEYS_CACHE_MAX) LOC_KEYS_CACHE.clear();
  LOC_KEYS_CACHE.set(s, keys);
  return keys;
}

// GENERIC AREA SUFFIX: 'маало/maalo' ("quarters") and 'населба/naselba'
// ("neighbourhood") are CATEGORY words, not place names. 'MADJAR MAALO'
// shared the ≥5-char token 'maalo' with 'Дебар Маало' and the word-overlap
// stage read the client's Centre ask as Дебар Маало (the [20:15] capture).
// Exact aliases ('debar maalo', 'madjar maalo') still resolve compounds;
// only the fuzzy token level stops treating the suffix as geography.
const GENERIC_TOKEN_RE = /^(?:маало|maalo|населба|naselba)$/iu;

// CITY ≠ DISTRICT: a feed location that is a SUB-DISTRICT of the city
// ("Скопје Север") must NOT be matched by a bare city mention ("skopje",
// "во Скопје", "sakam stan vo skopje") — the city word is embedded in every
// such district name, so it carries no district identity. Enforced at the
// WORD-overlap stage below by excluding city tokens; a real district ask
// ("skopje sever", alias "sever") still matches at the KEY level via the
// alias map, and a feed location that IS the bare city matches there too.
const CITY_TOKEN_RE = /^(?:скопје|skopje|skapje)$/iu;
const _stripCityWords = (ws: string[]): string[] => ws.filter(w => !CITY_TOKEN_RE.test(w));

// SIBLING SETTLEMENTS: 'Ново Лисиче' is NOT a superset of 'Лисиче' — they are
// adjacent but distinct municipalities (same for 'Ново Маџари' vs 'Маџари',
// and any старо/горно/долно pair). Two keys that become EQUAL after stripping
// a leading/trailing modifier denote DIFFERENT places, so the containment and
// word-overlap stages below must never merge them. (A sub-district like
// 'Карпош III' inside 'Карпош' still matches — the modifier rule does not
// fire because the strings differ by the NUMBER, not by a modifier.)
const SETTLEMENT_MODIFIER_RE = /^(?:ново|старо|горно|долно|novo|staro|gorno|dolno)\s+|\s+(?:ново|старо|горно|долно|novo|staro|gorno|dolno)$/iu;
const _stripSettlementModifier = (s: string): string => s.replace(SETTLEMENT_MODIFIER_RE, '');
const _siblingSettlements = (a: string, b: string): boolean => {
  const sa = _stripSettlementModifier(a);
  const sb = _stripSettlementModifier(b);
  return (sa !== a || sb !== b) && sa === sb;
};
// Modifier words, used word-wise: a token flanked by one of these belongs to a
// COMPOUND name ('novo lisice'), so the bare token must not independently
// match a feed location ('Лисиче') in the word-overlap stage. Modifier tokens
// themselves are never place names and never match either.
const SETTLEMENT_MOD_WORDS = new Set(['ново', 'старо', 'горно', 'долно', 'novo', 'staro', 'gorno', 'dolno']);
// Leading prepositions are stripped before alias/modifier logic — 'vo' is
// grammar, not geography.
const PREP_TOKENS = new Set(['vo', 'во', 'во', 'na', 'на', 'u', 'у']);
const _modAdjacent = (ws: string[], i: number): boolean =>
  (i > 0 && SETTLEMENT_MOD_WORDS.has(ws[i - 1])) || (i < ws.length - 1 && SETTLEMENT_MOD_WORDS.has(ws[i + 1]));
/** Word-boundary containment that rejects mid-word overlaps ('novo lisice'
 *  does NOT contain 'vo lisice' — the match starts inside 'novo') and overlaps
 *  preceded by a settlement modifier ('novo lisice, karpos' does not contain
 *  bare 'lisice' — that token names the SIBLING settlement). */
const LOC_INFLECTION_TAIL_RE = /^(?:ata|eto|ite|oto|ot|ta|to|te|va|vo|a|e|i)$/u;
/** THE DEFINITE/PLURAL FORM OF A PLACE NAME IS THE BASE + AN ARTICLE: the
 *  [10:07] ask «KAKO ODAT STANOVITE VO KARPOSITE?» is «Карпош» + «ите», but
 *  locKeys keeps the whole inflected word, so neither containment nor the
 *  5-char word overlap could see it. Only a real article tail counts, on a
 *  stem of 4+ letters — short words («вода», «влае») never fold into names. */
function _inflectedLoc(stem: string, form: string): boolean {
  if (stem.length < 4 || form.length <= stem.length) return false;
  if (!form.startsWith(stem)) return false;
  return LOC_INFLECTION_TAIL_RE.test(form.slice(stem.length));
}

const LOC_WORD_CH_RE = /[\p{L}\p{N}]/u;
const _locIsWordCh = (ch: string | undefined): boolean => !!ch && LOC_WORD_CH_RE.test(ch);

function _containsLoc(small: string, big: string): boolean {
  if (!small || small.length > big.length) return false;
  let from = 0;
  for (;;) {
    const i = big.indexOf(small, from);
    if (i === -1) return false;
    const j = i + small.length;
    const beforeOk = i === 0 || !_locIsWordCh(big[i - 1]);
    const afterOk = j === big.length || !_locIsWordCh(big[j]);
    if (beforeOk && afterOk) {
      // Which word precedes the match? If it is a settlement modifier, the
      // contained name is a compound's base — not the same place.
      const head = big.slice(0, i).trim().split(/\s+/).filter(Boolean);
      const prev = head.length > 0 ? head[head.length - 1] : '';
      if (!prev || !SETTLEMENT_MOD_WORDS.has(prev)) return true;
    }
    from = i + 1;
  }
}

/** The bare word-overlap vocabulary: only words >= 5 chars, never city,
 *  modifier, modifier-adjacent or generic area words. */
function _bareLocTokens(toks: string[]): string[] {
  return toks.map((w, i) => ({ w, mod: _modAdjacent(toks, i) }))
    .filter(x => x.w.length >= 5 && !CITY_TOKEN_RE.test(x.w) && !x.mod && !SETTLEMENT_MOD_WORDS.has(x.w)
      && !GENERIC_TOKEN_RE.test(x.w))
    .map(x => x.w);
}

interface PreparedLocKey {
  key: string;
  tokens: string[];
  strippedTokens: string[];
  bareTokens: string[];
  bareStrippedTokens: string[];
}

interface PreparedLoc {
  keys: PreparedLocKey[];
}

const LOC_PREP_CACHE = new Map<string, PreparedLoc>();
const LOC_PREP_CACHE_MAX = 4096;
const LOC_MATCH_CACHE = new Map<string, boolean>();
const LOC_MATCH_CACHE_MAX = 16384;

/** locKeys + the token splits the matcher needs, computed once per string
 *  instead of once per (query, location) pair. */
function _prepareLoc(s: string): PreparedLoc {
  const cached = LOC_PREP_CACHE.get(s);
  if (cached) return cached;
  const keys: PreparedLocKey[] = [];
  for (const key of locKeys(s)) {
    if (key.length < 2) continue;
    const tokens = key.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const stripped = key.replace(/\([^)]*\)/gu, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    keys.push({
      key,
      tokens,
      strippedTokens: stripped,
      bareTokens: _bareLocTokens(tokens),
      bareStrippedTokens: _bareLocTokens(stripped),
    });
  }
  const prep: PreparedLoc = { keys };
  if (LOC_PREP_CACHE.size >= LOC_PREP_CACHE_MAX) LOC_PREP_CACHE.clear();
  LOC_PREP_CACHE.set(s, prep);
  return prep;
}

export function locMatches(query: string, feedLoc: string): boolean {
  // A location ask compares the same message against every known neighborhood
  // and the feed's locations, from several detectors in one turn. The answer
  // is pure (fixed alias tables + the two strings), so it is memoized.
  const cacheKey = `${query}\u0000${feedLoc}`;
  const cached = LOC_MATCH_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;
  const out = _locMatchesUncached(query, feedLoc);
  if (LOC_MATCH_CACHE.size >= LOC_MATCH_CACHE_MAX) LOC_MATCH_CACHE.clear();
  LOC_MATCH_CACHE.set(cacheKey, out);
  return out;
}

function _locMatchesUncached(query: string, feedLoc: string): boolean {
  const qp = _prepareLoc(query);
  const lp = _prepareLoc(feedLoc);
  const qk = qp.keys;
  const lk = lp.keys;
  if (!qk.length || !lk.length) return false; // a property with NO location never matches a location query
  for (const ak of qk) {
    const a = ak.key;
    const aw0 = ak.tokens;
    for (const bk of lk) {
      const b = bk.key;
      // City ≠ district at KEY level: a bare city key ("skopje") must not be
      // swallowed by a multi-word district key that merely embeds the city
      // word ("skopje sever"). The reverse (district ask → bare-city feed)
      // stays a match: the district IS inside the city.
      // Parenthetical disambiguators ("Центар (населба)") are CATEGORY words,
      // not place names: the client's bare word "населба" ("moze i vo druga
      // naselba", the [23:59] capture) must never match them at token level —
      // it filled a location slot for a DRAINED area and the widen answer
      // re-locked the search instead of widening. The FEED side is stripped
      // before tokenizing; the concrete name ("центар") still matches through
      // the alias/containment paths.
      const bw0 = bk.strippedTokens;
      if (aw0.length === 1 && CITY_TOKEN_RE.test(aw0[0]) && bw0.length > 1) continue;
      // Identical keys always match — MUST be checked before the sibling
      // guard, which fires on any compound vs itself ('ново лисиче' strips to
      // 'лисиче' on both sides).
      if (a === b) return true;
      // Sibling settlements (Ново Лисиче vs Лисиче) are distinct places —
      // neither containment nor word-overlap may merge them.
      if (_siblingSettlements(a, b)) continue;
      // The client's definite/plural form names the same place (КАРПОШИТЕ).
      if (_inflectedLoc(a, b) || _inflectedLoc(b, a)) return true;
      if (_containsLoc(a, b) || _containsLoc(b, a)) return true;
      // Word-level: "sto imas vo karpos" contains the word "karpos", which is
      // a transliterated word of "Карпош III" — a client naming just the base
      // neighborhood must still match a multi-word feed location. Only words
      // >= 5 chars participate (short words like "вода"/"влае" would collide;
      // short EXACT names already match via the containment check above).
      // Split on punctuation too: "centar, kisela voda" must yield the word
      // "centar" (a trailing comma used to break the match entirely).
      // MODIFIER-ADJACENT tokens ("lisice" inside "novo lisice") and modifier
      // words themselves are excluded — the compound names a DIFFERENT
      // settlement than the bare token.
      const aw = ak.bareTokens;
      const bw = bk.bareStrippedTokens;
      // …and the inflected WORD is the same word (КАРПОШИТЕ → Карпош III): the
      // full-key fold above cannot see it because «Карпош III» keeps its space.
      if (aw.some(w => bw.some(x => w === x || _inflectedLoc(w, x) || _inflectedLoc(x, w)))) return true;
    }
  }
  return false;
}

// ── PRICE PER м² — computed automatically, never invented ───────────────────
/**
 * €/m² for a SALE row, or undefined when the figure cannot be trusted.
 *
 * THE GUARD: a row without м² has NO per-м² price. The old `price / (sqm || 1)`
 * scored a 130.000 € flat with no surface as 130.000 €/m², so it permanently won
 * every "most expensive" ask and poisoned the band. Non-positive prices/sizes
 * and absurd results (a data-entry slip like 3 м² for 90.000 €) are refused the
 * same way — callers EXCLUDE the row instead of ranking a number nobody can
 * defend.
 */
export function pricePerM2(p: Property): number | undefined {
  const price = p.price;
  const sqm = p.sqm;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return undefined;
  if (typeof sqm !== 'number' || !Number.isFinite(sqm) || sqm <= 0) return undefined;
  const v = Math.round(price / sqm);
  if (!Number.isFinite(v) || v < 50 || v > 50000) return undefined;
  return v;
}

/** WHAT THE FEED SAYS ABOUT AVAILABILITY — one typed answer, never a guess.
 *
 *  `dostapno_od` is a real column (the edge function maps `available_from` into
 *  it and defaults it to „Веднаш“), and it was being dropped on import, so the
 *  only availability source the appliance had was "the row exists in our DB".
 *  That is a PRESENCE test, not an availability fact: a listing stays in the
 *  base after it is sold until the next import, which is why the answer had to
 *  hedge („би требало“) and why a client could be told a live, in-feed property
 *  was gone.
 *
 *  Three shapes, and no fourth:
 *    'now'     — the feed says it is available now („Веднаш“)
 *    'from'    — the feed names when (a date, „од 01.12.2026“, „по договор“);
 *                `when` carries its own preposition, ready to be quoted
 *    'unknown' — no datum (the column is empty/„Не е наведено“): then the answer
 *                must say so and route the confirmation to the owner */
export type AvailabilityState =
  | { kind: 'now' }
  | { kind: 'from'; when: string }
  | { kind: 'unknown' };

const AVAILABILITY_DATE_RE = /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}/;
const AVAILABILITY_NOW_RE = /(?<![\p{L}])(?:веднаш|веднага|сега|одма|одмах|достапн\p{L}*|слободн\p{L}*|dostapn\p{L}*|slobodn\p{L}*|sega|vednas|immediately|available)(?![\p{L}])/iu;
const AVAILABILITY_EMPTY_RE = /(?:не\s*е\s*наведено|nema|нема|unknown|n\/a)/iu;
// Unicode letters are not JS \w: a trailing \b failed after Cyrillic «од»,
// so a feed value «од 12.01.2027» was rendered as «од од 12.01.2027».
const AVAILABILITY_PREPOSITION_RE = /^(?:од|по|со|from|od|po)(?![\p{L}])/iu;

export function availabilityOf(p: Property): AvailabilityState {
  const raw = (p.dostapnoOd ?? '').trim();
  // ORDER MATTERS: an empty marker is "no datum", not "available now" — the
  // feed writes „Не е наведено“ for a column it could not fill.
  if (!raw || AVAILABILITY_EMPTY_RE.test(raw)) return { kind: 'unknown' };
  if (AVAILABILITY_DATE_RE.test(raw)) {
    return { kind: 'from', when: AVAILABILITY_PREPOSITION_RE.test(raw) ? raw : `од ${raw}` };
  }
  if (AVAILABILITY_PREPOSITION_RE.test(raw)) return { kind: 'from', when: raw };
  if (AVAILABILITY_NOW_RE.test(raw)) return { kind: 'now' };
  // ANY OTHER TEXT IS QUOTED, never interpreted: a free-form promise we cannot
  // date („по договор со сопственикот“) must not be upgraded to "веднаш".
  return { kind: 'from', when: `од ${raw}` };
}

// ── RENT UNIT: read from the feed, never assumed ─────────────────────────────
/** The monthly-rent band the Skopje feed actually writes (€). A rent figure
 *  outside it is a different unit (a per-day/per-week number) or a data slip,
 *  and the reply must not swear it is monthly. */
export const RENT_MONTHLY_MIN = 100;
export const RENT_MONTHLY_MAX = 20000;
/** The feed does not carry a period column, so the unit is INFERRED from the
 *  rows themselves. This helper is that inference, in one place. */
export function monthlyRent(p: Property): number | undefined {
  const n = p.price;
  if (p.service !== 'rent') return undefined;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return undefined;
  return n >= RENT_MONTHLY_MIN && n <= RENT_MONTHLY_MAX ? n : undefined;
}

/** The period word to append to a rent figure, or undefined when the feed's own
 *  numbers cannot back it (`rentUnitWord(rows)`). A band claims „месечно“ only
 *  when EVERY rent row in it is monthly-sized. */
export function rentUnitWord(rows: Property[]): string | undefined {
  const rent = rows.filter(p => p.service === 'rent');
  if (rent.length === 0) return undefined;
  return rent.every(p => monthlyRent(p) !== undefined) ? 'месечно' : undefined;
}

// ── AREA OF A ROW — the feed's naselba, or read from its own text ───────────
/** Canonical areas with the spellings the ads use. Longest first, so
 *  „Строг Центар“ wins over the bare „Центар“ inside it. */
const AREA_TEXT_ALIASES: Array<[RegExp, string]> = [
  [/(?<![\p{L}\p{N}])(?:строг\s+центар|strog\s+centar)(?![\p{L}\p{N}])/iu, 'Центар'],
  [/(?<![\p{L}\p{N}])(?:палома\s+бјанка|paloma\s+bjanka)(?![\p{L}\p{N}])/iu, 'Центар'],
  [/(?<![\p{L}\p{N}])(?:ново\s+лисиче|novo\s+lisice)(?![\p{L}\p{N}])/iu, 'Ново Лисиче'],
  [/(?<![\p{L}\p{N}])(?:кисела\s+вода|kisela\s+voda)(?![\p{L}\p{N}])/iu, 'Кисела Вода'],
  [/(?<![\p{L}\p{N}])(?:дебар\s+маало|debar\s+maalo)(?![\p{L}\p{N}])/iu, 'Дебар Маало'],
  [/(?<![\p{L}\p{N}])(?:ѓорче\s+петров|gjorche\s+petrov|gorce\s+petrov)(?![\p{L}\p{N}])/iu, 'Ѓорче Петров'],
  [/(?<![\p{L}\p{N}])(?:гази\s+баба|gazi\s+baba)(?![\p{L}\p{N}])/iu, 'Гази Баба'],
  [/(?<![\p{L}\p{N}])(?:бутел|butel)(?![\p{L}\p{N}])/iu, 'Бутел'],
  [/(?<![\p{L}\p{N}])(?:аеродром|aerodrom)(?![\p{L}\p{N}])/iu, 'Аеродром'],
  [/(?<![\p{L}\p{N}])(?:карпош|karpos)(?![\p{L}\p{N}])/iu, 'Карпош'],
  [/(?<![\p{L}\p{N}])(?:центар|centar)(?![\p{L}\p{N}])/iu, 'Центар'],
  [/(?<![\p{L}\p{N}])(?:влае|vlae)(?![\p{L}\p{N}])/iu, 'Влае'],
  [/(?<![\p{L}\p{N}])(?:тафталиџе|taftalidze)(?![\p{L}\p{N}])/iu, 'Тафталиџе'],
  [/(?<![\p{L}\p{N}])(?:капиштец|kapistec)(?![\p{L}\p{N}])/iu, 'Капиштец'],
  [/(?<![\p{L}\p{N}])(?:чаир|cair)(?![\p{L}\p{N}])/iu, 'Чаир'],
  [/(?<![\p{L}\p{N}])(?:маџари|madjari)(?![\p{L}\p{N}])/iu, 'Маџари'],
  [/(?<![\p{L}\p{N}])(?:лисиче|lisice)(?![\p{L}\p{N}])/iu, 'Лисиче'],
  [/(?<![\p{L}\p{N}])(?:водно|vodno)(?![\p{L}\p{N}])/iu, 'Водно'],
  [/(?<![\p{L}\p{N}])(?:козле|kozle)(?![\p{L}\p{N}])/iu, 'Козле'],
  [/(?<![\p{L}\p{N}])(?:радишани|radishani)(?![\p{L}\p{N}])/iu, 'Радишани'],
  [/(?<![\p{L}\p{N}])(?:илинден|ilinden)(?![\p{L}\p{N}])/iu, 'Илинден'],
  [/(?<![\p{L}\p{N}])(?:сарај|saraj)(?![\p{L}\p{N}])/iu, 'Сарај'],
  [/(?<![\p{L}\p{N}])(?:пржино|przhino|przino)(?![\p{L}\p{N}])/iu, 'Пржино'],
];

// ── THE CLAIM, NOT THE PLACE NEXT DOOR ──────────────────────────────────────
// An ad's words say where a flat IS only when they are not saying where it is
// NEAR or what it stands NEXT TO. Two shapes were handing rows to districts
// they are not in:
//   • «во близина на Центар» — an Аеродром (Скопјанка) ad that name-drops the
//     centre 1,4 km away answered every «во Центар» search through it;
//   • «Трговски центар» — the MALL. «Трговски Центар Бутел» is one of EB 46's
//     ranked LANDMARKS (a place next to the flat), so a Кисела Вода row
//     matched «Центар»; a Ѓорче Петров row matched it through «Трговски
//     центар К». A shopping centre's name is not a district.
// The phrase is cut BEFORE the area words are read; a real claim («во Центар»,
// «во Строг Центар») is untouched.
const NEAR_CLAIM_RE = /(?:во\s+бли[зж]ин(?:а|ата|у)\s+на|бли[зж]у|наспроти|спроти)\s+[^·.;,!?]*/giu;
const MALL_NAME_RE = /(?:трговски(?:от)?|shopping)\s+(?:центар|центарот|cent(?:er|re))/giu;

/** The part of a row's text that CLAIMS its area — the near-claims and mall
 *  names removed. */
export function areaClaim(text: string): string {
  return text.replace(NEAR_CLAIM_RE, ' ').replace(MALL_NAME_RE, ' ');
}

/** The area a row BELONGS to: the feed's `naselba` when present, else the first
 *  area its own address/ad text names. Rows the feed leaves area-less (EB 57,
 *  59, 87 in the October feed) were invisible to every area-scoped band and
 *  extreme ask — their ads DO name the neighborhood („во Строг Центар“,
 *  „во Палома Бјанка“, „во Ново Лисиче“), so the area is read from there.
 *  Never guessed: no alias hit ⇒ undefined (city-wide only). */
export function deriveAreaFromText(text: string): string | undefined {
  const claim = areaClaim(text);
  for (const [re, area] of AREA_TEXT_ALIASES) if (re.test(claim)) return area;
  return undefined;
}

export function feedArea(p: Property): string | undefined {
  const own = (p.location ?? '').trim();
  if (own) return own;
  return deriveAreaFromText(`${p.address ?? ''} ${p.details ?? ''}`);
}

// ── THE AD'S OWN WORDS — what the CLIENT sees on the card ────────────────────
//
// The feed's `naselba` is often the whole municipality: EB 91's is «Центар»
// while its address and ad both say «Маџар Маало». So a client asking for the
// house he saw «во Маџар Маало» named a place the funnel had never heard of:
// the area slot stayed empty, the search ran city-wide and served him a
// different neighborhood's pair. The words the client quotes back are the ad's
// own, so the ad has to be searchable — not just the one-word naselba column.
/** Everything the card says about WHERE it is: street address, ad text, the
 *  feed's ranked landmark names. This is the text a client points at ("кај
 *  СЈО", "тој во Маџар Маало"). */
export function adText(p: Property): string {
  return [
    p.address, p.details, p.landmark,
    ...(p.landmarks ?? []).map(l => l.landmark),
  ].filter(Boolean).join(' · ');
}

/** The letter fold only — Latin → Cyrillic, no alias table. `normalizeLocation`
 *  CANONICALIZES («маџар маало» → «Центар», its municipality), and that is the
 *  wrong key here: the micro-area IS the question, so folding must not answer
 *  it with the district it sits in. */
function foldPlace(s: string): string {
  const src = s.trim();
  if (/[\u0400-\u04FF]/u.test(src)) return src;
  // PER WORD: the letter table cannot recover џ/ѓ from «dj» (it gives «маѓар»
  // for «madjar»), while the Latin alias table knows the place word
  // («madjar» → «маџар»). Aliases are applied a WORD at a time so a two-word
  // phrase is never collapsed into its municipality the way normalizeLocation
  // collapses it.
  return src.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean)
    .map(w => LAT_ALIASES[w.toLowerCase()] ?? latToCyr(w)).join(' ');
}

/** Word tokens of a place phrase, script-normalized so «madjar maalo» and
 *  «Маџар Маало» are one key — and never alias-collapsed. */
function placeTokens(s: string): string[] {
  // Lowercase BEFORE the fold: the transliteration table is keyed on lower
  // case, and clients type in caps («MADJAR MAALO» is the [01:17] capture).
  // ѓ/џ share one key: the letter table reads «dj» as ѓ («маѓар»), the ad
  // writes џ («Маџар»), and both sides fold the same way — so the client's
  // spelling and the card's spelling meet. Ѓорче folds with them, on both
  // sides, so no name gains or loses a match.
  return foldPlace(s.toLowerCase())
    .replace(/ѓ/gu, 'џ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
}

/** Does `text` NAME `phrase` as a place? Contiguous token-run containment, both
 *  scripts. A one-word phrase needs 5+ characters: «вода» must not match every
 *  Кисела Вода ad, while «Водно» is a real ask. */
export function textNamesPlace(text: string, phrase: string): boolean {
  const p = placeTokens(phrase);
  if (p.length === 0) return false;
  if (p.length === 1 && p[0].length < 5) return false;
  const t = placeTokens(text);
  for (let i = 0; i + p.length <= t.length; i++) {
    if (p.every((w, k) => t[i + k] === w)) return true;
  }
  return false;
}

/** THE STREET IS A PLACE (the [21:21] recall): «кај Црногорска амбасада» names a
 *  street first and a venue second, and a flat whose address is Црногорска IS
 *  at that place. The other two evidences cannot see it — coordinates are only
 *  trusted inside the anchor ring, and the ad's prose need not mention the
 *  embassy at all — so a client who recalled a card by its street was asked for
 *  a budget he had already given.
 *
 *  Narrow on purpose: venue nouns are dropped (every ad is «near» a church or an
 *  embassy — the STREET is the identity), only tokens of five letters or more
 *  count, and the row's own ADDRESS and area label are the only haystack (an
 *  ad's prose would match half the city). A token matches its inflections, so
 *  «Црногорска» finds «на Црногорска» and «Црногорската». */
const STREET_STOP = new Set(['амбасада', 'амбасадата', 'амбасади', 'ambasada', 'ambasadata',
  'улица', 'улицата', 'ulica', 'булевар', 'bulevar', 'плоштад', 'plostad', 'плоштадот',
  'црква', 'црквата', 'crkva', 'болница', 'болницата', 'bolnica', 'училиште', 'училиштето',
  'uciliste', 'општина', 'opstina', 'пазар', 'pazar', 'пазарот', 'хотел', 'hotel', 'мол', 'mol',
  'парк', 'park', 'паркот', 'трговски', 'trgovski', 'центар', 'centar', 'релн', 'реон', 'reon']);

// A STREET IS NOT A LABEL: «Скопјанка» used as an address is a NAME, not a
// street, and treating it as one made a row 1,5 km from ТЦ Скопјанка count as
// being AT the mall — the ring stopped stating its measured distance
// (tests/capture-0414-four-turns.test.ts pins that). The form carries a street
// word OR the feed's own address grammar: a name followed by a house number
// («Рузвелтова 51 2-10», «Народен Фронт 23», «Владимир Назор бр.26-2»). The
// live feed does NOT write the «Ул.» prefix, and the old form gate refused
// every such row — see recallStreetMatches for the unified identity rule.
const STREET_FORM = /(?<![\p{L}])(?:ул|улица|улицата|бул|булевар|булеварот|плоштад|плоштадот|кеј|кејот|ul|ulica|bulevar|bulevarot|plostad|plostadot|kej)(?![\p{L}])|(?<![\p{L}\p{N}])\p{L}[\p{L}\p{N}.'’-]*(?:\s+\p{L}[\p{L}\p{N}.'’-]*){0,3}\s+(?:бр\.?\s*)?\d{1,5}(?![\p{L}\p{N}])/iu;

export function hasStreetForm(text: string | null | undefined): boolean {
  return !!text && STREET_FORM.test(text);
}

export function recallStreetMatches(
  row: { address?: string | null; location?: string | null; details?: string | null }, place: string,
): boolean {
  const p = placeTokens(place).filter(w => w.length >= 5 && !STREET_STOP.has(w));
  if (p.length === 0) return false;
  // STREET IDENTITY IS THE KEY, NOT THE SPELLING FORM (the [08:47] capture):
  // the live feed writes «Рузвелтова 51 2-10» with NO «Ул.» prefix, and the old
  // form gate refused it — so the ONE street predicate said no to the feed's
  // real addresses and every consumer (the street's area, the pair leg, the
  // pool union, the recall) lost the row at once. `streetKey` is the same key
  // the street lookups use; when the row's address and the place reduce to the
  // SAME street key they are the same street, whatever prefix the feed used.
  // The form gate below still governs PARTIAL matches («Црногорска» vs
  // «Црногорската»), which is the label-vs-street case it was written for.
  const rowKey = streetKey(row.address ?? '');
  const placeKey = streetKey(place);
  if (rowKey && placeKey && rowKey === placeKey) return true;
  // Only a street can vouch for a location: without a street form on one side
  // the word is a label («Скопјанка» as an address) and the distance stands.
  if (!hasStreetForm(row.address) && !hasStreetForm(place)) return false;
  const t = placeTokens(`${row.address ?? ''} ${row.location ?? ''}`);
  if (t.length === 0) return false;
  return p.some(word => t.some(tok => tok === word || (tok.length > word.length && tok.startsWith(word))));
}

/** Is this property IN the area the client named? The feed's naselba, the area
 *  its ad derives, or the ad's own words. Reading the ad is what makes a
 *  micro-area findable at all — and it needs no alias table, so a listing that
 *  names a neighborhood nobody has heard of yet is still searchable by that
 *  name the day it enters the feed. */
export function inArea(p: Property, area: string): boolean {
  if (textNamesPlace(areaClaim(adText(p)), area)) return true;
  if (locMatches(area, p.location ?? '')) return true;
  const derived = feedArea(p);
  return !!derived && locMatches(area, derived);
}

/** A map-resolved area: where it actually is, and how far "in it" reaches. */
export type NearRing = { lat: number; lon: number; m?: number };

/** The honest radius a listing may be called "in the area": the same 1 km the
 *  landmark claims use („Близу до X“ is measured, never guessed). */
const AREA_RING_M = 1000;

/** A row set that is IN the area BY COORDINATES — the geometric half of the
 *  area filter (`inArea()` is the string half). Undefined when the caller has
 *  no map-resolved centre, so text-only callers are untouched.
 *
 *  A NUMBERED SUB-AREA IS AN EXACT SET (Карпош II is not Карпош III): a ring
 *  would merge the siblings the exact key exists to separate, so it is never
 *  applied there. */
function ringFor(location: string, near: NearRing | undefined): ((p: Property) => boolean) | undefined {
  if (!near || !Number.isFinite(near.lat) || !Number.isFinite(near.lon)) return undefined;
  if (near.lat === 0 && near.lon === 0) return undefined;
  if (isNumberedArea(location)) return undefined;
  const m = near.m ?? AREA_RING_M;
  return (p: Property): boolean => typeof p.lat === 'number' && typeof p.lon === 'number'
    && p.lat !== 0 && p.lon !== 0 && distM(near.lat, near.lon, p.lat, p.lon) <= m;
}

/**
 * Is `area` a place the ADS define rather than the feed's naselba column?
 *
 * «Маџар Маало» IS a Центар micro-area — the alias table says so, and that is
 * why the area fit was never the problem: filtering «Маџар Маало» by
 * municipality returns the WHOLE district, which is how a client who named one
 * street got a Центар pair. When the ads name the place, they also define it:
 * the pool is the rows whose own text says it.
 */
export function isAdDefinedArea(rows: Property[], area: string): boolean {
  const key = placeTokens(area);
  if (key.length === 0) return false;
  // A place the feed already files rows under is a naselba — its own filter.
  const literal = (s: string) => placeTokens(s).join(' ');
  if (rows.some(p => literal(p.location ?? '') === literal(area))) return false;
  return rows.some(p => textNamesPlace(adText(p), area));
}

/**
 * A TWO-WORD place is a NEIGHBOURHOOD only when it says so: маало / населба /
 * реон / центар / четврт. An address also carries landmarks and businesses
 * («Црногорска Амбасада», «Магацин Пелагонија», «Кипер Маркет») — reading those
 * as the area filter would replace a whole neighbourhood with one building, and
 * a landmark already has its own lane (the POI resolver) that answers WHERE.
 */
const MICRO_AREA_MARK_RE =
  /(?<![\p{L}\p{N}])(?:маало|мало|населба|населби|реон|центар|центарот|четврт)(?![\p{L}\p{N}])/iu;

/** The prepositions a client puts a place behind. */
const PLACE_LEAD = new Set(['во', 'vo', 'на', 'na', 'кај', 'kaj', 'близу', 'blizu', 'спроти', 'sproti', 'до', 'do']);
/** Words that END a place name in running speech ("во Маџар Маало СО две
 *  спални", "кај СЈО ДАЛИ е достапен"), plus property-type words, which are
 *  criteria and never part of a name. */
const PLACE_STOP = new Set([
  'со', 'so', 'и', 'i', 'или', 'ili', 'околу', 'okolu', 'за', 'za', 'од', 'od', 'до', 'do',
  'на', 'na', 'во', 'vo', 'е', 'e', 'се', 'se', 'дали', 'dali', 'уште', 'uste', 'uste',
  'близина', 'blizina', 'место', 'mesto', 'кат', 'kat', 'спални', 'spalni', 'соби', 'sobi',
  'стан', 'stan', 'станови', 'stanovi', 'куќа', 'kuka', 'зграда', 'zgrada', 'цена', 'cena',
  'цени', 'cena', 'евра', 'evra', 'илјади', 'iljadi', 'денари', 'denari', 'квадрати', 'kvadrati',
]);

/** The place phrases a client NAMES, longest first: the run of words after a
 *  place preposition, cut at the first function/type word or digit. "во Маџар
 *  Маало со две спални" → [„маџар маало“, „маџар“]; "кај СЈО дали е достапен" →
 *  [„сјо“]. */
export function extractPlacePhrases(text: string): string[] {
  const toks = placeTokens(text);
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    if (!PLACE_LEAD.has(toks[i]!)) continue;
    const run: string[] = [];
    for (let j = i + 1; j < toks.length && run.length < 4; j++) {
      const w = toks[j]!;
      if (PLACE_STOP.has(w) || /^\d/.test(w) || w.length < 2) break;
      run.push(w);
    }
    for (let n = run.length; n >= 1; n--) out.push(run.slice(0, n).join(' '));
  }
  return [...new Set(out)];
}

/** «КОЈ ОД НИВ Е ВО МАЏАР МААЛО?» — WHICH OF THE OFFERED FLATS IS AT THAT PLACE.
 *
 *  The [09:44] capture: over the pair EB 91 (ad: «Маџар Маало») + EB 74 (ad:
 *  «Дебар Маало») the client asked which of them was in Маџар Маало, and got
 *  the same pair back — twice — because no lane owned a question that
 *  DISCRIMINATES the batch by place. It is a comparison between the rows on
 *  the table, and every row is answered by its OWN words (`inArea`).
 *
 *  Grammar: an interrogative which-word PLUS the batch reference
 *  («od niv / od ovie / od tie»), PLUS a place phrase after a place
 *  preposition. The batch reference is what keeps a search («koj stan e vo
 *  centar?») and a nearest-ask («koj e najblisku do …») out: this lane only
 *  ever answers about the rows it was shown. Returns the place phrase the
 *  client named, or undefined. */
export function detectWhichOfBatchPlace(text: string): string | undefined {
  const toks = placeTokens(text);
  const WHICH = new Set(['koj', 'koja', 'koe', 'koi', 'кој', 'која', 'кое', 'кои']);
  if (!toks.some(t => WHICH.has(t))) return undefined;
  const BATCH = new Set(['niv', 'ovie', 'ovye', 'ovive', 'tie', 'нив', 'овие', 'тие', 'овиве']);
  const batchRef = toks.some((t, i) => (t === 'od' || t === 'од') && BATCH.has(toks[i + 1] ?? ''));
  if (!batchRef) return undefined;
  const TYPE_WORD = /^(?:stan|станот|стан|kuka|куќа|куќата|garsonjera|гарсоњера|apartman|апартман|lokal|локал|dukjan|дуќан)$/u;
  const phrase = extractPlacePhrases(text)
    .find(p => p.length >= 4 && !p.split(/\s+/u).some(w => TYPE_WORD.test(w)));
  return phrase;
}

/** The AREA a card NAMES IN ITS OWN AD — «Маџар Маало» out of "Трисобен стан
 *  во Маџар Маало, две спални". The feed's naselba is often the whole
 *  municipality («Центар»), and that is not what the client reads on the card
 *  or quotes back, so a comparison between two cards must speak the ad's own
 *  place when it has one. Only a phrase that ENDS at a neighbourhood word
 *  (маало/населба/реон/центар/четврт) counts — "во близина на …" (a landmark)
 *  and "стан во кој …" are not areas. Undefined when the ad names none. */
export function adArea(p: Property): string | undefined {
  const MARK = /^(?:маало|населба|реон|центар|четврт)$/u;
  for (const ph of extractPlacePhrases(adText(p))) {
    const toks = ph.split(/\s+/u);
    const at = toks.findIndex(t => MARK.test(t));
    if (at > 0) return toks.slice(0, at + 1).join(' ');
  }
  return undefined;
}

// ── NUMBERED SUB-AREAS: Карпош I / II / III / IV ─────────────────────────────
/**
 * A numbered neighborhood is ITS OWN area with its own rows and its own price —
 * never a member of the bare family. Clients type the number as a digit, a
 * roman numeral or an ordinal word; the feed writes roman. All three normalize
 * to one key, so „KARPOS 2“ finds „Карпош II“ and nothing else, and „KARPOS 1
 * ILI KARPOS 3“ is two areas with two bands.
 */
const NUMERAL_LABEL: Record<string, string> = {
  '1': 'I', '2': 'II', '3': 'III', '4': 'IV',
  i: 'I', ii: 'II', iii: 'III', iv: 'IV',
  прв: 'I', прва: 'I', првиот: 'I', првата: 'I',
  втор: 'II', втора: 'II', вториот: 'II', втората: 'II',
  трет: 'III', трета: 'III', третиот: 'III', третата: 'III',
  четврт: 'IV', четврта: 'IV', четвртиот: 'IV', четвртата: 'IV',
};

const numeralOf = (tok: string): string | undefined => {
  const t = tok.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (!t) return undefined;
  if (NUMERAL_LABEL[t]) return NUMERAL_LABEL[t];
  const m = t.match(/^(прв|втор|трет|четврт)[а-ш]*$/u);
  return m ? NUMERAL_LABEL[m[1]] : undefined;
};

/** Canonical key of a location: parenthetical stripped, whitespace collapsed,
 *  transliterated to the feed's Cyrillic („karpos“ ≡ „Карпош“) and the trailing
 *  numeral normalized to roman („карпош 3“ → „карпош iii“). */
export function areaKey(loc: string): string {
  const bare = loc.replace(/\s*\([^)]*\)\s*/gu, ' ').replace(/\s+/gu, ' ').trim();
  const m = bare.match(/^(.*?)\s+(\S+)$/u);
  const num = m ? numeralOf(m[2]) : undefined;
  if (!m || !num) return normalizeLocation(bare).toLowerCase();
  return `${normalizeLocation(m[1]).toLowerCase()} ${num.toLowerCase()}`;
}

/** TRUE when the area names a NUMBERED sub-area („Карпош III“, „KARPOS 2“). */
export function isNumberedArea(area: string): boolean {
  const m = area.trim().match(/\s(\S+)$/u);
  return !!m && numeralOf(m[1]) !== undefined;
}

/** The rows of ONE area. A numbered sub-area is matched EXACTLY (a numbered ask
 *  must never fall back to the family matcher — that is what merged I–IV into
 *  one band); everything else uses the fuzzy place matcher. */
export function rowsInArea(rows: Property[], area: string): Property[] {
  if (isNumberedArea(area)) {
    const k = areaKey(area);
    return rows.filter(p => areaKey(feedArea(p) ?? '') === k);
  }
  return rows.filter(p => locMatches(area, feedArea(p) ?? ''));
}

/** Numbered areas the client names, IN THE ORDER mentioned („KARPOS 1 ILI
 *  KARPOS 3“ → [„Карпош I“, „Карпош III“]). The numeral binds to the place word
 *  immediately before it, so „karpos i centar“ (the conjunction) is not I, and
 *  a bare „KARPOS“ names the whole family and is not returned here. When the
 *  feed holds the base name but not that number, the label is still returned
 *  („Карпош I“) so the answer can say there is no data instead of widening to
 *  the family band. */
export function numberedAreasNamed(text: string, feedLocations: string[]): string[] {
  const bases = new Map<string, string>();          // lowercased base → canonical base
  const exact = new Map<string, string>();          // „base numeral“ → canonical feed name
  for (const raw of feedLocations) {
    const loc = raw.trim();
    const m = loc.match(/^(.*?)\s+(\S+)$/u);
    if (!m) continue;
    const num = numeralOf(m[2]);
    if (!num) continue;
    bases.set(m[1].toLowerCase(), m[1]);
    exact.set(`${m[1].toLowerCase()} ${num}`, loc);
  }
  if (bases.size === 0) return [];
  const toks = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const num = numeralOf(toks[i]);
    if (!num) continue;
    // A bare latin 'i' after a place word is the conjunction („karpos i
    // centar“), not the numeral — unless nothing place-like follows it.
    if (toks[i] === 'i') {
      const next = toks[i + 1];
      if (next && (next === 'ili' || feedLocations.some(l => locMatches(next, l)))) continue;
    }
    const prev = toks[i - 1];
    if (!prev) continue;
    for (const base of bases.values()) {
      if (!locMatches(prev, base)) continue;
      const label = exact.get(`${base.toLowerCase()} ${num}`) ?? `${base} ${num}`;
      if (!out.includes(label)) out.push(label);
    }
  }
  return out;
}

/** Display form: Latin-typed locations are transliterated to canonical Cyrillic.
 *  Only when the string has NO Cyrillic at all — "Карпош III" must never become
 *  "Карпош иии" (the roman numeral is latin, not a latin spelling of the name). */
/** Display form for TIME phrases ("utre vo 16:00" → "Утре во 16:00"):
 *  Latin → Cyrillic, first letter capitalized — never titleCase (mid-phrase
 *  "во" is grammar, not a place name) and never alias canonicalization.
 *  Used by the owner ping-pong relay; normalizeLocation is for PLACES. */
export function normalizeTimePhrase(s: string): string {
  const src = s.trim();
  const hasCyr = /[\u0400-\u04FF]/u.test(src);
  if (!hasCyr) {
    // English day slips ("Friday vo 10") must become Macedonian BEFORE the
    // Latin→Cyrillic transliteration — after it the day is a Cyrillic word
    // ("Фридај") that no display fix can recognize (sweep owner-fixed-clock).
    let pre = src;
    for (const [en, mk] of Object.entries(EN_DAY_TO_MK)) {
      pre = pre.replace(new RegExp(`\\b${en}\\b`, 'gi'), mk);
    }
    const cyr = latToCyr(pre);
    return cyr.charAt(0).toUpperCase() + cyr.slice(1);
  }
  return src.charAt(0).toUpperCase() + src.slice(1);
}

/** English day names the LLM classify leg sometimes canonizes visit times
 *  into ("Friday 18:00" instead of "Петок во 18:00"). The relays and the
 *  owner ask echo the slot VERBATIM — an English day in a Macedonian
 *  client-facing sentence reads as a different language mid-conversation. */
const EN_DAY_TO_MK: Record<string, string> = {
  monday: 'понеделник', tuesday: 'вторник', wednesday: 'среда',
  thursday: 'четврток', friday: 'петок', saturday: 'сабота', sunday: 'недела',
};
/** Known owner day misspellings (Gemini sweep owner-whole-day): display
 *  canonicalization for both scripts — the owner's words are parsed as-is
 *  but the client-facing relay reads proper Macedonian. */
const MK_DAY_FIX: Array<[RegExp, string]> = [
  [/(?<![\p{L}])средота|(?<![\p{L}])сретта|(?<![\p{L}])срета|(?<![\p{L}])средта/giu, 'среда'],
  [/(?<![\p{L}])цетврток/giu, 'четврток'],
  [/(?<![\p{L}])втрик|(?<![\p{L}])вторик/giu, 'вторник'],
  [/(?<![\p{L}])сабта|(?<![\p{L}])субота/giu, 'сабота'],
  [/(?<![\p{L}])петк/giu, 'петок'],
  // The n→k / dropped-n понеделник slips ([12:42] transcript: the client's
  // raw "PONEDELIK 6" reached the owner verbatim).
  [/(?<![\p{L}])понеделк/giu, 'понеделник'],
  [/(?<![a-z])ponedelk(?![a-z])|(?<![a-z])ponedelok(?![a-z])|(?<![a-z])ponedelik(?![a-z])|(?<![a-z])ponedenik(?![a-z])/gi, 'ponedelnik'],
  [/(?<![a-z])sredta|(?<![a-z])sreta/gi, 'среда'],
  [/(?<![a-z])cetvrtok|(?<![a-z])četvrtok/gi, 'четврток'], // c→ц translit ambiguity: the word needs ч
  [/(?<![a-z])vtorik|(?<![a-z])vtrik/gi, 'вторник'],
  [/(?<![a-z])sabta|(?<![a-z])subota/gi, 'сабота'],
  [/(?<![a-z])petk/gi, 'петок'],
  [/(?<![a-z])vikendov|(?<![a-z])vikendo/gi, 'викенд'],
  [/(?<![a-z])nedella/gi, 'недела'],
];
/** Mixed-script guard: a phrase that already carries Cyrillic (client's own
 *  words like "VO NEDELA RABOTITE ?") is displayed untouched by the Latin
 *  map — but known day misspellings are fixed in BOTH scripts. */
export function mkTimePhrase(s: string): string {
  const raw = (s ?? '').trim();
  let src = raw;
  // Day fixes run FIRST and in BOTH scripts (case-insensitive — owners
  // capitalize "Средота"). Latin mapping below runs only when the ORIGINAL
  // text carried no Cyrillic: the client's own mixed-script words are
  // preserved, a fixed misspelling never blocks the display path.
  for (const [re, fix] of MK_DAY_FIX) src = src.replace(re, fix);
  if (!src) return src;
  const hadCyr = /[\u0400-\u04FF]/u.test(raw);
  if (!hadCyr) {
    for (const [en, mk] of Object.entries(EN_DAY_TO_MK)) {
      src = src.replace(new RegExp(`\\b${en}\\b`, 'gi'), mk);
    }
  }
  return src.charAt(0).toUpperCase() + src.slice(1);
}

/**
 * Areas that take НА instead of ВО in Macedonian: mountain/height locations.
 * Водно is a mountain (Водно — планина) — "на Водно", like "на планина".
 * Every other neighborhood uses во. The article form is ГТО-annotated:
 * "на Водното" when the definite suffix fuses (amplitude: во→во / на→на).
 */
export const NA_LOCATIONS = new Set(['водно', 'vodno']);

/** Definite-suffix areas needing special preposition agreement — reserved. */
export const NA_LOCATION_DEFINITE: Record<string, string> = {};

/**
 * The correct Macedonian preposition for a location: "на Водно" (mountain
 * area) but "во Центар" everywhere else. Used by every code-built sentence
 * that places a property in its neighborhood.
 */
export function locPrep(loc: string): 'во' | 'на' {
  return NA_LOCATIONS.has(loc.trim().toLowerCase()) ? 'на' : 'во';
}

// The loose fold used for PLACE-IDENTITY comparisons: MK_LOOSE (ч/ц, ш/с,
// ќ/к) plus the ѓ/џ collapse — informal Latin spells BOTH as "dj", which is
// why MK_LAT2CYR_LOOSE exists ('madjari' = Маџари); without the collapse the
// folded 'ново маѓари' never equals 'Ново Маџари'.
const PLACE_LOOSE: Record<string, string> = { ...MK_LOOSE, ѓ: 'dz', џ: 'dz' };

/** The LOOSE comparison key of a place word — the informal-Skopje Latin fold
 *  (ч/ц, ш/с, ќ/к, ѓ/џ). Clients type one for the other ("lisice" for Лисиче,
 *  "kapistec" for Капиштец) and the fold itself turns "лисице" into the key of
 *  "лисиче". Used to ask "is this the same place?" — MATCHING ONLY, never for
 *  display (the display form is normalizeLocation). */
export function placeLooseKey(s: string): string {
  return cyrToLat(s.toLowerCase(), PLACE_LOOSE).replace(/\s+/g, ' ').trim();
}

/** DISPLAY transliteration of a Latin-script name, capitalization preserved:
 *  "ELS Novo Lisice" → "ЕЛС Ново Лисиче", "Broz Cafe" → "Броз Цафе". The same
 *  digraph table the matcher uses, applied per Latin run, so a name never
 *  reaches the client lowercased. Matching NEVER uses this — place identity
 *  goes through placeLooseKey. */
// The diacritics Skopje data uses for its own names ("Kapištec", "Šuto Orizari",
// "Đorđi"): the fold table knows 26 Latin letters, so a stray «š» used to ride
// through into the copy as a HALF-folded name ("Виола Капиšтец"). Base letter
// first, fold second.
const LATIN_DIACRITIC: Record<string, string> = {
  'č': 'c', 'ć': 'c', 'š': 's', 'ž': 'z', 'đ': 'dj',
  'ä': 'a', 'ö': 'o', 'ü': 'u', 'ñ': 'n', 'å': 'a', 'ø': 'o',
  'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'à': 'a', 'è': 'e',
  // the map also carries Turkish/Albanian/French rows («Pçela», «Yataş»,
  // «Institut français», «TİKA») — the same rule, base letter first
  'ç': 'c', 'ş': 's', 'ğ': 'g', 'ı': 'i', 'i̇': 'i', 'İ': 'i', 'ß': 'ss',
  'æ': 'ae', 'œ': 'oe', 'ș': 's', 'ț': 't', 'ł': 'l', 'ą': 'a', 'ę': 'e',
  'ė': 'e', 'ő': 'o', 'ű': 'u', 'ř': 'r', 'ů': 'u', 'ň': 'n', 'ť': 't',
};
export const stripLatinDiacritics = (s: string): string => s.replace(/[\u00C0-\u024F\u0130\u1E00-\u1EFF]/gu,
  ch => LATIN_DIACRITIC[ch] ?? LATIN_DIACRITIC[ch.toLowerCase()] ?? ch);

export function latinToCyrillicDisplay(s: string): string {
  return stripLatinDiacritics(s).replace(/[A-Za-z]+/gu, (w) => {
    // Letters the Macedonian alphabet has no one-letter twin for: x is "кс"
    // ("Tinex" → Тинекс, never "Тинеx" — a half-transliterated name reads as a
    // broken font), and w/q are the English extras.
    // A run of x is ONE «кс» ("Cineplexx" → Цинеплекс, never Цинеплекскс).
    const pre = w.replace(/x+/giu, m => (m.charAt(0) === 'X' ? 'KS' : 'ks'))
      .replace(/w/gi, m => (m === m.toUpperCase() ? 'V' : 'v'))
      .replace(/q/gi, m => (m === m.toUpperCase() ? 'K' : 'k'));
    // Macedonian never doubles a letter: English spelling rides along
    // ("Kipper" → Кипер, "Mozzart" → Мозарт; "Green" keeps its two vowels).
    const cyr = latToCyr(pre).replace(/([\u0431\u0432\u0433\u0434\u0453\u0436\u0437\u0455\u0458\u043a\u043b\u0459\u043c\u043d\u045a\u043f\u0440\u0441\u0442\u045c\u0444\u0445\u0446\u0447\u045f\u0448])\1+/gu, '$1');
    if (w === w.toUpperCase()) return cyr.toUpperCase();          // "ELS" → "ЕЛС"
    if (/^[A-Z\u00C0-\u024F]/u.test(w)) return cyr.charAt(0).toUpperCase() + cyr.slice(1);
    return cyr;
  });
}

/** The canonical Cyrillic spelling of a single Latin place WORD when our alias
 *  table knows it ("lisice" → "Лисиче", "kapistec" → "Капиштец"), else
 *  undefined. The letter fold cannot recover ч/ќ/ѓ from "c/k/g" — the alias
 *  table can, which is why the display renderer consults it before folding. */
export function knownPlaceWordCyrillic(word: string): string | undefined {
  const alias = LAT_ALIASES[word.toLowerCase()];
  return alias ? titleCase(alias) : undefined;
}

export function normalizeLocation(s: string): string {
  const src = s.trim();
  const hasCyr = /[\u0400-\u04FF]/u.test(src);
  const cyr = hasCyr ? src : latToCyr(src);
  // Canonicalize to the FEED spelling when an alias maps to it ('novo lisice'
  // → 'Ново Лисиче', never the raw transliteration 'Ново лисице') — slots
  // echo in recaps and no-match lines, so the display form must be a real
  // neighborhood name. Try the original string first (Latin aliases are keyed
  // by their Latin spellings), then the transliterated form. titleCase
  // restores the feed's per-word capitals ('ново лисиче' → 'Ново Лисиче');
  // roman numerals stay uppercase ('карпош iii' → 'Карпош III').
  const canon = LAT_ALIASES[src.toLowerCase()] ?? LAT_ALIASES[cyr.toLowerCase()];
  const shown = canon ?? cyr;
  return titleCase(shown).replace(/\b(?:i{1,3}|iv|vi{1,3})\b/gi, m => m.toUpperCase());
}

/**
 * Full public URL for a property listing. The feed stores only the relative
 * path ("/property/<uuid>") — customers need a clickable full link, so we
 * prepend the public site (currently the Lovable app; Cloudflare later — see
 * PUBLIC_SITE_URL). Already-absolute URLs pass through untouched.
 */
export function publicPropertyUrl(url: string | undefined, base: string): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/')) return `${base.replace(/\/+$/, '')}${url}`;
  return undefined;
}

/**
 * Numeric м² for a row: the normalized `sqm` field when the feed carries it,
 * else the number parsed out of the `size` string ("39 м²" → 39). The size
 * string is what this feed writes; the sort comparators in candidates() and
 * the interleave must never fall back to -1/-Infinity when only `size` is
 * present (the [02:02] capture: the mixed-ask serve ignored м² entirely).
 */
export function sqmOfRow(p: Property): number | undefined {
  if (typeof p.sqm === 'number' && p.sqm > 0) return p.sqm;
  const m = p.size?.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : undefined;
}

/**
 * "Garsonjera" — the STUDIO category: a small residential unit (≤ 35 м²),
 * described as one in the ad text or simply small. The 19:34 bug mapped
 * "garsonjera mi treba" to bedrooms=1 and the no-match layer invented
 * "стан со една спална" nobody asked for — the category is a TYPE, not a
 * спални count. Ad-text matching deliberately EXCLUDES bare "студио":
 * listings say "модно студио"/"фото студио" (a fashion/photo studio IN the
 * apartment) — the live feed's EB 50 (74 м²) sneaked through that way.
 */
/** NEW-BUILDING criterion (the [17:48] capture): a property is served for
 *  «во нова зграда / понова зграда / новоградба / new building» only when
 *  its ad text explicitly says it is a new building, or (with no contradicting
 *  old-building text) its feed year_built is modern. A «стара зграда» row is
 *  NEVER served as new, whatever its year column says. */
export function isNewBuildingProperty(p: Property): boolean {
  const ad = adText(p);
  const folded = compactFold(ad);
  const eng = ad.toLowerCase().replace(/[^a-z]+/gu, '');
  const oldBuilding = /(?:старазград|постаразград|стараградб|старобjект|старобјект)/u.test(folded)
    || /old(?:er)?(?:building|construction|build)/u.test(eng);
  if (oldBuilding) return false;
  const newBuilding = /(?:но(?:в)?а(?:та)?зград|но(?:в)?о?градба|но(?:в)?о?бjект|но(?:в)?о?бјект)/u.test(folded)
    || /new(?:er)?(?:building|construction|build)/u.test(eng);
  if (newBuilding) return true;
  return typeof p.yearBuilt === 'number' && p.yearBuilt >= 2015;
}

export function isSmallUnit(p: Property): boolean {
  if (/гарсоњер|garsonjer/i.test(p.details ?? '')) return true;
  const m = p.size?.match(/(\d+)/);
  const sqm = m ? parseInt(m[1], 10) : p.sqm;
  return Number.isFinite(sqm) && (sqm as number) > 0 && (sqm as number) <= 35;
}

/**
 * TRUE when the feed address is a non-answer — the agency never learned it.
 * The CRM carries rows imported without a real street: the literal
 * "НЕПОЗНАТА"/"Непозната" (EB 58's manual entry), its Latin spelling, or an
 * empty field. A keyboard-mash address ("Фгхфгхфгхфгх") is NOT included:
 * mash is a data-entry bug to delete upstream, not a state to answer around.
 * (Test row EB 39 was deleted from the CRM on 2026-09-12 for exactly that.)
 *
 * Where this gate leads: every location-claiming reply (where-is landmark,
 * nearby rotation, exact-address line) must serve the honest
 * location.unknown protocol instead of inventing geography from nothing.
 * Downstream the runtime also caps what these rows can claim — coords on an
 * addressless row are neighborhood-context, never building truth.
 */
export function isAddressUnknown(p: Property): boolean {
  return !p.address || p.address === `Имот ЕБ ${p.eb}` || /непозната|nepoznata/i.test(p.address);
}

/** Parse a budget string to its maximum euros: "до 80.000" -> 80000, "80-100" -> 100.
 *  The k-thousand suffix ("120k", "80 hiljadi") multiplies by 1000 — the k
 *  NOT followed by another letter ("120 km" stays 120). The raw-slot case
 *  mattered live: "do 120k" parsed as a 120 EUR budget and the hard filter
 *  emptied every search (the empty pivot the [02:27] probe hit). */
/** The money as a NUMBER («180.000» → 180000) — the same parse every filter
 *  uses, exported so a caller comparing a floor with a ceiling (the window
 *  rule) cannot grow a second, drifting numeral reader. */
export function budgetAmount(s: string | undefined): number | undefined {
  return s === undefined ? undefined : parseBudgetMax(s);
}

/** How far a candidate may sit from the price the client REMEMBERS and still be
 *  «the listing he described». 60% either way: «околу 30.000» covers 12.000–
 *  48.000 (EB 63 at 36.000 belongs there), while a 99.000 flat is a different
 *  property and must never be offered as his answer — the [10:01] capture
 *  served exactly that pair. `closestMatches` still RANKS by price distance;
 *  this is the sanity band around that ranking, used by the serve lanes. */
export const REMEMBERED_PRICE_TOLERANCE = 0.6;

/** A BUDGET is a CEILING, not a remembered figure: a row up to 30% over it may
 *  still be offered (with the above-budget note), but a row at three times the
 *  cap is a different property — the [10:01] serve padded a «околу 30.000»
 *  recall with a 99.000 flat. One-sided on purpose: a cheaper row is always a
 *  legitimate answer to a cap. */
export const BUDGET_CEILING_FACTOR = 1.3;

export function withinBudgetCeiling(price: number | undefined, cap: number | undefined): boolean {
  if (price === undefined || cap === undefined || cap <= 0) return true;
  return price <= cap * BUDGET_CEILING_FACTOR;
}

/** Is this row within the band of the remembered price? No remembered price
 *  (or no row price) = no opinion — never a silent exclusion. */
export function withinRememberedPrice(price: number | undefined, remembered: number | undefined): boolean {
  if (price === undefined || remembered === undefined || remembered <= 0) return true;
  return Math.abs(price - remembered) <= remembered * REMEMBERED_PRICE_TOLERANCE;
}

function parseBudgetMax(s: string): number | undefined {
  const nums: number[] = [];
  const re = /(\d[\d\s.]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const cleaned = m[1].replace(/[\s.]/g, '');
    let n = Number(cleaned);
    if (!Number.isFinite(n) || n <= 0) continue;
    // "120k" / "120k evra" / "80 hiljadi" — the thousand marker right AFTER
    // the digit run (at most one blank between). A letter glued to the k
    // ("km") is a unit, not a multiplier. Both scripts written out: /iu does
    // NOT fold Latin k into Cyrillic к.
    const tail = s.slice((m.index ?? 0) + m[0].length);
    if (/^[ \t]?(?:k|к|K|К|hiljadi|илјади|хилјади)(?![\p{L}])/iu.test(tail)) {
      n *= 1000;
    }
    nums.push(n);
  }
  if (!nums.length) return undefined;
  return Math.max(...nums);
}

// The most-sought neighborhoods, in the order the agency presents city-wide
// ("било каде") searches: Центар, Капиштец, Карпош, Аеродром, Кисела Вода,
// Влае, Ѓорче Петров — then everything else. Matched against each property's
// feed location ("Карпош III" → Карпош) with the same containment-aware
// matcher as the search.
export const NEIGHBORHOOD_POPULARITY = [
  'Центар', 'Капиштец', 'Карпош', 'Аеродром', 'Кисела Вода', 'Влае', 'Ѓорче Петров',
];

function popularityRank(loc: string | undefined): number {
  if (!loc) return NEIGHBORHOOD_POPULARITY.length;
  for (let i = 0; i < NEIGHBORHOOD_POPULARITY.length; i++) {
    if (locMatches(NEIGHBORHOOD_POPULARITY[i], loc)) return i;
  }
  return NEIGHBORHOOD_POPULARITY.length;
}

export class PropertyService {
  /** `screenGen` is the landmark-screen generation the cached rows were built
   *  under: a screen installed AFTER this cache was filled must still be
   *  applied on read (the [12:27] card bug — the feed was fetched by a reader
   *  that ran before the screen existed, and every later read of that cache
   *  served the pharmacy again). */
  private cache: { at: number; data: Property[]; screenGen: number } | null = null;
  private ok = false;
  /** Future-release rows the feed's live query hides (see TakenProperty). */
  private taken: TakenProperty[] = [];
  /** THE CATEGORY LOCK (the [20:37] capture, set by InboundHandler each turn):
   *  once the client has chosen a type — кућа / деловен простор / плац /
   *  гарсоњера — NO lane may serve another category, however it builds its
   *  pool. The handler derives the lock from the session slots and installs it
   *  here; candidates()/closestMatches()/search() apply it only when the CALLER
   *  did not state a category of its own (a caller's own filter is
   *  authoritative, so a deliberate typed search is never narrowed further).
   *  A generic ask with no type leaves the lock undefined and sees everything,
   *  which is the owner's rule verbatim. */
  private typeLock: ((p: Property) => boolean) | undefined;

  /** THE CLAIM SCREEN — installed once by the handler, with the map in hand.
   *
   *  A stored roster is not evidence that a client could name the place: the
   *  feed's list was ranked by DISTANCE at import, so EB 50 carried «ПЗУ Аптека
   *  Линцура 2» — a branch in the flat's own ground floor — and the card kept
   *  printing «Се наоѓа во близина на …» for it long after the chat had stopped
   *  (the [12:27] capture: the answer named the kindergarten, the info block the
   *  pharmacy). ONE screen at the door: every Property this service yields has
   *  only entries that pass the claim rule (the same rule the rotation and the
   *  import resolver apply), so no reply builder has to know the rule and no
   *  builder can forget it. The screen returns the entries to KEEP; returning
   *  undefined (no map, no centre) leaves the list untouched — an unmeasurable
   *  roster is never evidence of anything. */
  private landmarkScreen: ((p: Property) => FeedLandmark[] | undefined) | undefined;

  /** Bumped on every install/clear so a memo can never answer for a different
   *  screen. The handler wires the process-wide screen once at construction;
   *  a rewire (tests, a second handler) invalidates the memo. */
  private screenGen = 0;

  /** One screening per row per screen generation: `getAll()` walks the whole
   *  feed, so re-measuring a roster on every read would query the map DB
   *  hundreds of times a turn for a verdict that cannot have changed. The map
   *  rows themselves are new objects on every feed refresh, so the memo dies
   *  with the cache it was built from. */
  private screenMemo = new WeakMap<Property, { gen: number; row: Property }>();

  /** Install (or clear) the per-turn category lock. */
  setTypeLock(lock?: (p: Property) => boolean): void {
    this.typeLock = lock;
  }

  /** Install (or clear) the roster claim screen (see landmarkScreen). */
  setLandmarkScreen(screen?: (p: Property) => FeedLandmark[] | undefined): void {
    this.landmarkScreen = screen;
    this.screenGen += 1;
  }

  /** The roster as the screen leaves it, and the row's own `landmark` line only
   *  when it is still backed by a kept entry — a withdrawn anchor must not
   *  survive as the fallback the card prints instead. */
  private screened(p: Property): Property {
    if (!this.landmarkScreen || !(p.landmarks?.length)) return p;
    const memo = this.screenMemo.get(p);
    if (memo && memo.gen === this.screenGen) return memo.row;
    const kept = this.landmarkScreen(p);
    let out = p;
    if (kept !== undefined) {
      if (kept.length === p.landmarks!.length && kept.every((e, i) => e === p.landmarks![i])) {
        out = p;
      } else {
        const landmark = p.landmark && kept.some(e => e.landmark.trim().toLowerCase() === p.landmark!.trim().toLowerCase())
          ? p.landmark : undefined;
        out = { ...p, landmarks: kept, landmark };
      }
    }
    this.screenMemo.set(p, { gen: this.screenGen, row: out });
    return out;
  }

  /** The lock, applied to a pool only when the caller declared no category. */
  private locked(rows: Property[], callerDeclaredType: boolean): Property[] {
    return callerDeclaredType || !this.typeLock ? rows : rows.filter(this.typeLock);
  }

  constructor(private url: string, private ttlMs = 5 * 60_000) {}

  /** Whether we have trustworthy feed data. False after a failed fetch with no cache
   *  — callers must NOT claim "no matching properties" when the feed is simply down. */
  get healthy(): boolean {
    return this.ok;
  }

  /** The set of valid Евидентен броеви — for validating EBs the client
   *  mentioned (recommendation flow). Cheap: reuses the feed cache. */
  async getAllEbs(): Promise<Set<number>> {
    const all = await this.getAll();
    return new Set(all.map(p => p.eb));
  }

  async getAll(): Promise<Property[]> {
    if (this.cache && Date.now() - this.cache.at < this.ttlMs) return this.cacheRows();
    // TWO attempts, fresh 8s budget each: the feed is a Supabase edge function
    // whose cold starts occasionally blow one 8s window ("This operation was
    // aborted" in production). A single retry absorbs that without ever
    // doubling a real 4xx — only network/timeout/5xx classes are retried.
    const FETCH_TIMEOUT_MS = 8_000;
    const ATTEMPTS = 2;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(this.url, { signal: ctrl.signal });
        if (!res.ok && res.status < 500) throw new Error(`HTTP ${res.status}`); // no retry for 4xx
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { properties?: Record<string, unknown>[]; taken?: Record<string, unknown>[] };
        const rows = Array.isArray(body) ? body : (body.properties ?? []);
        const takenRows = !Array.isArray(body) && Array.isArray(body.taken) ? body.taken : [];
        const taken: TakenProperty[] = [];
        for (const r of takenRows) {
          if (!r || typeof r !== 'object') continue;
          const eb = Math.floor(Number(str(r.evidenten_broj) || str(r.eb) || str(r.property_number)));
          if (!Number.isFinite(eb) || eb <= 0) continue;
          const availableFrom = str(r.available_from) || str(r.dostapno_od) || undefined;
          taken.push({ eb, service: parseService(r.servis ?? r.service_type ?? r.service), availableFrom });
        }
        this.taken = taken;
        const data = rows.map(mapRow).filter((p): p is Property => p !== null)
          // The claim screen runs at the DOOR (see landmarkScreen): a cached
          // feed row must never carry an anchor no client could name.
          .map(p => this.screened(p));
        this.cache = { at: Date.now(), data, screenGen: this.screenGen };
        this.ok = true;
        return data;
      } catch (e) {
        const msg = (e as Error).message;
        const retryable = attempt < ATTEMPTS && (msg.includes('aborted') || msg.includes('fetch failed') || /HTTP 5\d\d/.test(msg));
        if (retryable) {
          console.error(`[properties] fetch attempt ${attempt} failed (${msg}) — retrying once`);
          continue;
        }
        console.error('[properties] fetch failed:', msg);
        if (!this.cache) this.ok = false; // stale cache is still real data; only distrust an empty hand
        return this.cacheRows();
      } finally {
        clearTimeout(timer);
      }
    }
    return this.cacheRows(); // unreachable — the loop always returns/throws
  }

  /** The cached rows as the CURRENT screen leaves them.
   *
   *  A SCREEN INSTALLED AFTER THIS CACHE WAS FILLED STILL GOVERNS IT: the rows
   *  were screened (or not) at build time, and the reader asks NOW, so the
   *  answer is screened now. The memo makes the repeat walk cheap, and the
   *  stale-cache fallbacks (feed down) go through the same door — a stale row
   *  is still served to a reply builder, so it must not escape the screen. */
  private cacheRows(): Property[] {
    const cache = this.cache;
    if (!cache) return [];
    return cache.screenGen === this.screenGen ? cache.data : cache.data.map(p => this.screened(p));
  }

  /** Lookup by Евидентен број — the only correct identity. */
  async getByEb(eb: number): Promise<Property | undefined> {
    const all = await this.getAll();
    return all.find(p => p.eb === eb);
  }

  /** Synchronous read of the LAST fetched feed cache (no network). The owner
   *  question lane answers from inside a synchronous reply builder, so it
   *  reads the property the visit ask already fetched. */
  peekById(id: number): Property | undefined {
    const cache = this.cache;
    if (!cache) return undefined;
    const rows = cache.screenGen === this.screenGen ? cache.data : cache.data.map(p => this.screened(p));
    return rows.find(p => p.eb === id || p.id === id);
  }

  /** A row that is in the system but hidden from the live page (future
   *  release date). `getAll()` is awaited so a cold cache fills the list. */
  async getTakenByEb(eb: number): Promise<TakenProperty | undefined> {
    await this.getAll();
    return this.taken.find(t => t.eb === eb);
  }

  async getById(id: number): Promise<Property | undefined> {
    return this.getByEb(id);
  }

  /** Unique non-empty locations present in the feed, longest first (most specific wins). */
  async locations(): Promise<string[]> {
    const all = await this.getAll();
    const set = new Set<string>();
    for (const p of all) {
      const loc = (p.location ?? '').trim();
      if (loc) set.add(loc);
    }
    return [...set].sort((a, b) => b.length - a.length);
  }

  /** Places this feed's ADS name that its naselba column does not: the phrase
   *  comes from the client's own words, so nothing is invented — it is kept
   *  only when some ad's text actually carries it. That is how a micro-area
   *  («Маџар Маало», inside Центар) becomes a place the funnel can hear, with
   *  no alias table to fall behind the listings. */
  async placesNamedIn(text: string): Promise<string[]> {
    const phrases = extractPlacePhrases(text);
    if (phrases.length === 0) return [];
    const all = await this.getAll();
    const out: string[] = [];
    const literal = (s: string) => placeTokens(s).join(' ');
    for (const phrase of phrases) {
      // A micro-area says it is one (see MICRO_AREA_MARK_RE); a landmark or a
      // business in the address never becomes the area filter.
      if (!MICRO_AREA_MARK_RE.test(phrase)) continue;
      if (!all.some(p => textNamesPlace(adText(p), phrase))) continue;
      // A place the feed already files some row under is a naselba, not a
      // micro-area — it would only duplicate the vocabulary. Compared
      // LITERALLY: locMatches would collapse «маџар маало» into its Центар
      // alias and throw away the very name the client used.
      if (all.some(p => literal(p.location ?? '') === literal(phrase))) continue;
      // The phrase list runs longest first, so a shorter prefix of one already
      // taken („маџар“ under „маџар маало“) adds nothing.
      if (out.some(o => literal(o).startsWith(literal(phrase) + ' '))) continue;
      out.push(titleCase(phrase));
    }
    return out;
  }

  async search(opts: { location?: string; bedrooms?: number; sqm?: number; business?: boolean; house?: boolean; service?: Service; budget?: string; near?: NearRing }): Promise<Property[]> {
    const all = await this.getAll();
    let out = all;
    if (opts.service) out = out.filter(p => !p.service || p.service === opts.service);
    if (opts.business === true) out = out.filter(p => p.business === true);
    else if (opts.business === false) out = out.filter(p => !p.business); // a "стан" search never shows offices
    if (opts.house === true) out = out.filter(p => p.house === true);
    else if (opts.house === false) out = out.filter(p => !p.house); // a "стан" search never shows houses
    if (opts.location) {
      const loc: string = opts.location;
      const byName = isAdDefinedArea(all, loc)
        ? (p: Property) => textNamesPlace(adText(p), loc)
        : (p: Property) => inArea(p, loc);
      const ring = ringFor(loc, opts.near);
      out = ring ? out.filter(p => byName(p) || ring(p)) : out.filter(byName);
    }
    if (opts.bedrooms) out = out.filter(p => !p.bedrooms || p.bedrooms >= (opts.bedrooms as number));
    if (opts.sqm) out = out.filter(p => !p.sqm || p.sqm >= (opts.sqm as number)); // commercial spaces: size instead of bedrooms
    // Budget is a hard filter — the LLM must never be handed above-budget
    // offers (it correctly "finds nothing" and misreports availability).
    if (opts.budget) {
      const max = parseBudgetMax(opts.budget);
      if (max) out = out.filter(p => p.price === undefined || p.price <= max);
    }
    return this.locked(out, opts.house !== undefined || opts.business !== undefined);
  }

  /**
   * Closest matches for a SEEN property the client can't number: ranked by
   * how close each property is to what the client REMEMBERS (населба, цена,
   * квадрати) — approximate, never hard filters ("околу 70.000 евра" must not
   * exclude a 72.000 match). Same-area first, then price distance, then sqm
   * distance; within ties by EB. Excludes already-shown EBs so every round
   * presents fresh candidates.
   */
  async closestMatches(opts: {
    location?: string; price?: number; sqm?: number;
    business?: boolean; house?: boolean; service?: Service; exclude?: number[];
    plac?: boolean; yard?: boolean;
    /** ROOM COUNT the client described ("троsoben" → 3). A seen-property search
     *  RANKS by how close the remembered count is — never an exact filter — so
     *  EB "две спални" (parsed rooms=3: дневна + две спални) still leads when
     *  the client says "dve spalni". One room-step of mismatch costs as much
     *  as ~12000€ of price distance; count unknown costs nothing. */
    bedrooms?: number;
  }): Promise<Property[]> {
    const all = await this.getAll();
    const exclude = new Set(opts.exclude ?? []);
    // The area is read from the property's OWN words, not just the feed's
    // naselba column (see isAdDefinedArea): a client naming a micro-area inside
    // Центар must still find the flat whose ad names it — and only that one.
    const adArea = !!opts.location && isAdDefinedArea(all, opts.location);
    const inLoc = (p: Property): boolean => !opts.location
      ? true
      : adArea ? textNamesPlace(adText(p), opts.location) : inArea(p, opts.location);
    const priceDist = (p: Property): number =>
      opts.price !== undefined && p.price !== undefined ? Math.abs(p.price - opts.price) : 0;
    const sqmDist = (p: Property): number =>
      opts.sqm !== undefined && p.sqm !== undefined ? Math.abs(p.sqm - opts.sqm) : 0;
    return all
      .filter(p => !exclude.has(p.eb))
      .filter(p => !opts.service || !p.service || p.service === opts.service)
      .filter(p => opts.business === true ? p.business === true : opts.business === false ? !p.business : true)
      .filter(p => opts.house === true ? p.house === true : opts.house === false ? !p.house : true)
      // PLAC never leaks (the [20:15] rule): a not-plac ask keeps land-plot
      // rows out — a ranked "closest" serve for a flat hunt must not surface
      // a плац the client never named. Only an explicit plac ask sees them.
      .filter(p => opts.plac === true ? p.plac === true : p.plac !== true)
      // THE CATEGORY LOCK: a generic caller (no type of its own) inherits the
      // session's chosen category — the house recall below can never surface a
      // studio again.
      .filter(p => this.locked([p], opts.house !== undefined || opts.business !== undefined || !!opts.plac).length === 1)
      .map(p => ({
        p,
        score: (inLoc(p) ? 0 : 1_000_000) + priceDist(p) + sqmDist(p) * 500 // м² → €-ish weight
          + (opts.bedrooms !== undefined && p.bedrooms !== undefined
            ? Math.min(2, Math.abs(p.bedrooms - opts.bedrooms)) * 12_000 : 0),
      }))
      .sort((a, b) => a.score - b.score || a.p.eb - b.p.eb)
      .map(s => s.p);
  }

  /**
   * Ordered alternative candidates: requested location FIRST, then within it by
   * price-proximity to the budget (cheapest first when no budget). Excludes
   * already-shown EBs so every batch is new.
   *
   * AREA INTEGRITY: an area-naming request NEVER spills to other areas — the
   * offers stay inside the selected area(s), and an area with nothing returns []
   * so the funnel ASKS whether to look elsewhere before presenting anything
   * else ("Ги исцрпивме… или да погледнеме во друга населба?"). A "во Карпош?"
   * request is never answered with a Маџари property to fill a slot.
   */
  async candidates(opts: {
    location?: string; bedrooms?: number; sqm?: number; business?: boolean;
    /** true = houses only, false = a flat (non-house) only, 'both' = EITHER
     *  RESIDENTIAL TYPE — a house or a flat, never a дуќан/плац (the [23:49]
     *  «за живеење» / [23:50] «стан или куќа» answer). */
    house?: boolean | 'both';
    garsonjera?: boolean; plac?: boolean; yard?: boolean; service?: Service; budget?: string; exclude?: number[]; sortBySqm?: boolean;
    /** THE PRICE FLOOR (the [01:50] field capture): «поскапи од 180000» — rows
     *  STRICTLY dearer than the figure. `budget` stays the ceiling, so the two
     *  together are a WINDOW; a row with no price on file cannot be shown to
     *  fit it and stays out (the caller's honest line owns that answer). */
    minPrice?: string;
    bedroomsMin?: number; bedroomsMax?: number; // bedroom RANGE ([09:17]): exact-category pool, both ends REQUIRED
    sortBySqmDesc?: boolean; // "nebitno" (size waived): BIGGEST м² first — the money buys space
    sortByPopularity?: boolean; // "било каде" — most popular neighborhoods first
    /** €/m² CEILING (the [02:09] capture): «PO 1500E ZA KVADRAT». A rate is a
     *  PRICE PER SIZE, so it ranks and filters across EVERY type — a 1.250 €/m²
     *  flat, house or shop all satisfy it. A row whose area is unknown cannot
     *  be shown to fit a rate and stays out; the caller's no-stock/pivot ladder
     *  owns that honest answer. */
    rate?: number;
    /** THE NAMED AREA'S OWN GEOMETRY (the [06:31] field capture). A `location`
     *  filter is a STRING test against the feed's naselba and the ad's words,
     *  so a micro-area the feed never files rows under («Дебар Маало»,
     *  «Буњаковец») matches almost nothing while the flats sit right there.
     *  When the caller resolves the area on the map, the rows measured inside
     *  this ring ARE in that area — union, never a replacement for the name
     *  filter (a district keeps all its rows). */
    near?: NearRing;
  }): Promise<Property[]> {
    const all = await this.getAll();
    const exclude = new Set(opts.exclude ?? []);
    const max = opts.budget ? parseBudgetMax(opts.budget) : undefined;
    const min = opts.minPrice ? parseBudgetMax(opts.minPrice) : undefined;
    // A place the ADS define («Маџар Маало», inside Центар) filters on the ad's
    // own words; everything else keeps the naselba matcher. Reading the ad is
    // what keeps a named micro-area from widening back to its municipality.
    const adArea = !!opts.location && isAdDefinedArea(all, opts.location);
    // …AND THE AREA'S OWN COORDINATES CLOSE THE REST (the [06:31] capture):
    // the ad's words only reach the flats whose ads happen to say the place.
    // «Дебар Маало» matched the two ads that print it — both over the client's
    // budget — and the two 3-room flats on that street (whose ads do not) were
    // invisible. Rows measured inside the ring are IN the area.
    const ring = opts.location ? ringFor(opts.location, opts.near) : undefined;
    const inLoc = (p: Property): boolean => !opts.location
      ? true
      : (adArea ? textNamesPlace(adText(p), opts.location) : inArea(p, opts.location))
        || (ring ? ring(p) : false);
    const baseUnfiltered = all
      .filter(p => !opts.service || !p.service || p.service === opts.service)
      .filter(p => opts.business === true ? p.business === true : opts.business === false ? !p.business : true)
      .filter(p => opts.house === true ? p.house === true : opts.house === false ? !p.house : true)
      // PLAC / YARD (the 22:53 sweep, exhausted-pivot family): a land-plot ask
      // filters to plac rows ONLY (a плac is never answered with flats); when
      // the feed has none the yard/pivot flow releases downstream (the wide
      // retry clears the location, never the category — a плац stays a плац).
      // A yard need rides on house ("a kukuca so sopstven dvor" → house rows;
      // the dvor feature check then leads the houses that actually HAVE one).
      // The absence branch is category-neutral: a plain стан/населба search
      // keeps seeing business rows (pre-existing behavior), and a house ask
      // (house=true) keeps seeing yard-less houses.
      .filter(p => opts.plac ? p.plac === true
        : opts.house === true
          ? (opts.yard ? p.house === true && (p.features?.some(f => /двор|градин/i.test(f)) ?? false) : p.house === true)
          // EITHER RESIDENTIAL TYPE IS STILL «A HOME TO LIVE IN»: a client who
          // says «за живеење» / «стан или куќа» is never served a дуќан or a
          // плац — those are not weaker matches, they are the wrong answer.
          : opts.house === 'both' ? (p.business !== true && p.plac !== true)
          : true)
      .filter(p => opts.garsonjera ? !p.business && !p.house && isSmallUnit(p) : true)      .filter(p => max === undefined || p.price === undefined || p.price <= max)
      // THE FLOOR: strictly above the figure he named as his minimum — a row
      // at exactly the anchor is what he already saw (the ask was «поскапи»).
      .filter(p => min === undefined || (p.price !== undefined && p.price > min))
      // THE RATE FILTER (the [02:09] capture) — price ÷ м², never the sum.
      .filter(p => opts.rate === undefined ? true : (() => {
        const per = pricePerM2(p);
        return per !== undefined && per <= opts.rate;
      })());
    // The already-shown rows leave the pool HERE, after every criteria filter,
    // so the room-count relaxation below can still ask the pool whether the
    // exact category EXISTS in this area (it may merely be on screen already).
    const base = baseUnfiltered.filter(p => !exclude.has(p.eb));
    // Bedroom filter: try exact match first; if no results in the TARGET
    // LOCATION, fall back to >= so the client sees alternatives (bigger/smaller)
    // instead of nothing. The fallback must happen BEFORE the location filter
    // so that exact matches in OTHER areas don't block the >= fallback for
    // the requested area.
    // RANGE ([09:17]): "edna ili dve" → EXACT 2…3 rooms, BOTH ends required —
    // a range is a bounded choice, not a minimum; rows with unknown bedrooms
    // stay in the pool so an untagged row can still serve.
    // A row with NO recorded room count rides as a wildcard so an untagged row
    // can still serve — but a STUDIO is not untagged, it is a known one-room
    // home (the feed stores "Гарсоњера" instead of a number). Letting it ride
    // is how a "trosoben до 100.000" search (bilo kade, no location) was led by
    // EB 63/80, both гарсоњери: they matched the wildcard, sorted top by
    // popularity (Центар) and were served as the "closest" options. A studio
    // still answers a studio ask (opts.garsonjera) and a 1-room ask.
    const askedMin = opts.bedrooms ?? opts.bedroomsMin;
    const studioMayRide = opts.garsonjera === true || askedMin === undefined || askedMin < 2;
    const wildcardOk = (p: Property): boolean => !p.bedrooms && (p.studio !== true || studioMayRide);
    const withBedrooms = opts.bedroomsMin !== undefined && opts.bedroomsMax !== undefined
      ? base.filter(p => wildcardOk(p) || (p.bedrooms !== undefined
        && p.bedrooms >= (opts.bedroomsMin as number) && p.bedrooms <= (opts.bedroomsMax as number)))
      : opts.bedrooms
        ? base.filter(p => wildcardOk(p) || p.bedrooms === opts.bedrooms)
        : base;
    // Check if exact matches exist in the target location
    const exactInLoc = opts.location ? withBedrooms.filter(inLoc) : withBedrooms;
    let baseFiltered: typeof base;
    let relaxedBedrooms = false;
    if (exactInLoc.length > 0 || !opts.location) {
      // Exact matches in target area (or no location filter) — use them
      baseFiltered = withBedrooms;
    } else {
      // THE RELAXATION IS ABOUT WHAT EXISTS, NOT ABOUT WHAT IS LEFT (the [01:20]
      // capture): `base` already excludes the rows the client was shown, so a
      // drained 2-room search in an area that HAS 2-room flats relaxed to >= and
      // served a ТРИСОБЕН as the answer to «dvosoбen». Exact rows merely being
      // ON SCREEN is not «nothing exact in this area» — the honest turn is the
      // drained line, never a wrong-room card.
      const exactExistsInArea = opts.bedrooms !== undefined
        && baseUnfiltered.some(p => inLoc(p)
          && (wildcardOk(p) || p.bedrooms === opts.bedrooms));
      if (exactExistsInArea) {
        baseFiltered = withBedrooms;
      } else {
        // No exact match in the target area — fall back to >= for the WHOLE
        // pool, then apply the location filter so the client sees bigger
        // options instead of nothing.
        baseFiltered = base.filter(p => !opts.bedrooms || wildcardOk(p)
          || (p.bedrooms !== undefined && p.bedrooms >= (opts.bedrooms as number)));
        relaxedBedrooms = !!(opts.bedrooms && baseFiltered.length > 0);
      }
    }
    const sqmFiltered = opts.sqm ? baseFiltered.filter(p => !p.sqm || p.sqm >= (opts.sqm as number)) : baseFiltered;
    const relaxedSqm = opts.sqm && sqmFiltered.length === 0 && baseFiltered.length > 0;
    const finalBase = relaxedSqm ? baseFiltered : sqmFiltered;
    const sameArea = finalBase.filter(inLoc);
    // No spill: with a location, the pool IS the area (possibly empty); without
    // one, the whole city. The funnel decides what to do when the area is empty.
    const pool = this.locked(opts.location ? sameArea : finalBase,
      opts.house !== undefined || opts.business !== undefined || !!opts.plac);
    return pool
      .map(p => ({ p, inLoc: inLoc(p), dist: p.price !== undefined ? Math.abs(p.price - (max ?? 0)) : 0, rank: popularityRank(p.location), per: pricePerM2(p) }))
      // THE RATE LADDER (the [02:09] capture): with a €/m² ceiling the pool is
      // ranked by the RATE — the unit closest to the client's own ceiling first
      // (his rate buys the most), then price as the tiebreak. Ranking by the
      // absolute price would put a 60.000 € studio ahead of the 1.400 €/m² flat
      // he asked for.
      // sortBySqm: "помало нешто" mid-discovery — SMALLEST м² first, going up
      // (undefined-sqm rows last, then by price like the default).
      // sortByPopularity: "било каде" — most popular neighborhoods FIRST
      // (Центар, Капиштец, Карпош, Аеродром, Кисела Вода, Влае, Ѓорче Петров,
      // then the rest), within each neighborhood by price.
      // POPULARITY OUTRANKS THE RATE LADDER when the client released the area
      // (the [10:11] capture): «БИЛО КАДЕ ДА Е ДО 1500Е ЗА КВДРАТ» is the whole
      // city under a €/m² ceiling, and the owner's order is Центар first, then
      // the ring — the rate ladder alone led with whichever row sat closest to
      // the ceiling (Аеродром 1.385 €/m² ahead of Центар 1.300) and the batch
      // read as «somewhere far-first». within a neighbourhood the ladder still
      // applies (his rate buys the most), then the price-distance tiebreak.
      .sort((a, b) => opts.rate !== undefined
        ? (Number(b.inLoc) - Number(a.inLoc))
          || (opts.sortByPopularity ? (a.rank - b.rank) : 0)
          || ((b.per ?? 0) - (a.per ?? 0))
          || (a.dist - b.dist)
          || (a.p.eb - b.p.eb)
        : opts.sortBySqmDesc
        ? (Number(b.inLoc) - Number(a.inLoc))
          || ((sqmOfRow(b.p) ?? -1) - (sqmOfRow(a.p) ?? -1))
          || (a.dist - b.dist)
          || (a.p.eb - b.p.eb)
        : opts.sortBySqm
        ? (Number(b.inLoc) - Number(a.inLoc))
          || ((sqmOfRow(a.p) ?? Infinity) - (sqmOfRow(b.p) ?? Infinity))
          || (a.dist - b.dist)
          || (a.p.eb - b.p.eb)
        : (Number(b.inLoc) - Number(a.inLoc))
          || (opts.sortByPopularity ? (a.rank - b.rank) : 0)
          || (a.dist - b.dist)
          || (a.p.eb - b.p.eb))
      .map(s => s.p);
  }
}

/**
 * MIXED-TYPES PAIRED SERVE (the [02:02] capture contract): when the criteria
 * span BOTH the studio category and a rooms-range ask ("Edna ili dve, a mozhe
 * i garsonjera ako e dobra"), the serve must PAIR the two types — never a
 * monotone studio list — and the BIGGEST option that fits the budget LEADS.
 *
 * Each input pool arrives already in candidates() presentation order; the
 * interleave alternates the pools starting from whichever head is the
 * biggest м² unit, so the first rendered pair is always
 * (biggest-fit, alternate type). Duplicates (a row can sit in both pools
 * when a small two-room unit passes both filters) keep only their first slot.
 */
export function interleaveMixedPairs(regular: Property[], studios: Property[]): Property[] {
  const dedup = (pool: Property[]) => {
    const seen = new Set<number>();
    return pool.filter(p => (seen.has(p.eb) ? false : (seen.add(p.eb), true)));
  };
  const regularPool = dedup(regular);
  const studioPool = dedup(studios);
  // AN EMPTY POOL IS A VALID SIDE (the [08:30] capture): the studio pass can
  // find nothing under the budget while the regular pass has rows, and the
  // old head read `sqmOfRow(pool[0])` — undefined — so the whole turn threw
  // and the client heard the outage line. The surviving pool IS the pair list.
  const a = regularPool[0] ? sqmOfRow(regularPool[0]) ?? -1 : -1;
  const b = studioPool[0] ? sqmOfRow(studioPool[0]) ?? -1 : -1;
  const [xs, ys] = a >= b ? [regularPool, studioPool] : [studioPool, regularPool];
  const out: Property[] = [];
  const emitted = new Set<number>();
  let i = 0, j = 0, big = true;
  while (i < xs.length || j < ys.length) {
    const take = big
      ? (i < xs.length ? xs[i++] : ys[j++])
      : (j < ys.length ? ys[j++] : xs[i++]);
    if (!take) break;                                  // both pools drained
    // Cross-pool dup: the row keeps its FIRST slot — skip it WITHOUT
    // flipping the alternation pole, so the SAME pole keeps scanning its
    // pool and the next pool's item still lands on the alternate slot
    // ("91 (big) → 76 (alt) → 95 (big)", never 91 → 95 because a silent
    // row stole the alternate pole).
    if (emitted.has(take.eb)) continue;
    emitted.add(take.eb);
    out.push(take);
    big = !big;
  }
  return out;
}

/**
 * DUAL-SERVICE PAIRED SERVE (the [12:33] business capture contract): the
 * client banked a budget PER SERVICE («za kirija do 1000 evra» + «za kupuvanje
 * do 2000000») — every batch of 2 must be a PAIR, one RENT card + one BUY
 * card — never a monotone (all-rent or all-buy) list, and never an apartment
 * when the funnel is business-typed. Each input pool arrives already in its
 * candidates() order (price-closest to its own budget leads); the interleave
 * alternates rent → buy and tails the survivor when one segment drains.
 */
export function interleaveServicePairs(rent: Property[], buy: Property[]): Property[] {
  const out: Property[] = [];
  let i = 0, j = 0, rentTurn = true;
  while (i < rent.length || j < buy.length) {
    const take = rentTurn
      ? (i < rent.length ? rent[i++] : buy[j++])
      : (j < buy.length ? buy[j++] : rent[i++]);
    if (!take) break;
    out.push(take);
    rentTurn = !rentTurn;
  }
  return out;
}
