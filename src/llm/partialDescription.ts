// Partial-description search resolver (the 08:43–08:45 class).
//
// A client describes a property he saw (type, transaction, street, landmark,
// price band, floor, building) and says he does not know the Евидентен број,
// the м² or the exact price. The resolver extracts the remembered attributes,
// searches the feed with them, presents the candidate(s) and asks to confirm.
// It is the class fix: a record of the attributes + a resolver + a handler
// contract that never asks for a field the client said he does not have.
import type { Property } from '../data/properties';
import { canonicalFold } from './variants';
import { normalizeMc } from './normalize';

export type PartialType = 'studio' | 'one-bedroom' | 'two-bedroom' | 'three-bedroom' | 'house' | 'business' | 'land';
export type PartialTransaction = 'rent' | 'buy';
export type PartialPriceBand = { kind: 'cheap' } | { max: number };

export interface PartialDisclaimer {
  noEb?: boolean;
  noSqm?: boolean;
  noPrice?: boolean;
  noMemory?: boolean;
  sawOnSite?: boolean;
}

export type TypedBusinessState<T = unknown> =
  | { state: 'unknown' }
  | { state: 'provided'; value: T }
  | { state: 'declined' };

export type PartialFieldKey =
  | 'type' | 'transaction' | 'area' | 'street' | 'landmark' | 'priceBand'
  | 'floor' | 'building' | 'eb' | 'sqm' | 'price';

export type PartialFieldStates = Partial<Record<PartialFieldKey, TypedBusinessState>>;

export interface PartialDescriptionAttributes {
  type?: PartialType;
  transaction?: PartialTransaction;
  area?: string;
  sameArea?: boolean;
  street?: string;
  landmark?: string;
  priceBand?: PartialPriceBand;
  floor?: number;
  building?: string;
  photo?: boolean;
  hadIt?: boolean;
  helpRequest?: boolean;
  disclaimed?: PartialDisclaimer;
  /** Typed unknown / provided(value) / declined state for the fields that drive
   *  asks and retrieval (the Pattern 5 fix for the "do not ask a declined field"
   *  rule). The legacy booleans stay for old call sites. */
  fieldStates?: PartialFieldStates;
}

export interface PlaceAnchor { name: string; lat: number; lon: number; }

const RAW_LOWER = (s: string): string => String(s ?? '').toLowerCase().replace(/[’']/g, '');
const HAY = (s: string): string => `${RAW_LOWER(s)}\n${canonicalFold(String(s ?? ''))}`;
const COMPACT = (s: string): string => normalizeMc(String(s ?? '')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const COMPACT_FOLD = (s: string): string => canonicalFold(String(s ?? '')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const LANDMARK_ALIASES: Array<{ re: RegExp; name: string }> = [
  { re: /црногорск\p{L}*\s*амбасад\p{L}*|crnogorsk\p{L}*\s*ambasad\p{L}*|montenegrin\s*embassy/iu, name: 'Црногорска Амбасада' },
  { re: /католичк\p{L}*|katolick\p{L}*|catholic\s*church/iu, name: 'Католичка црква' },
  { re: /железничк\p{L}*\s*станиц\p{L}*|zeleznick\p{L}*\s*stanic\p{L}*|railway\s*station/iu, name: 'Железничка станица' },
  { re: /сити\s*мол\p{L}*|city\s*mall/iu, name: 'Сити Мол' },
  { re: /партизанск\p{L}*|partizansk\p{L}*/iu, name: 'Партизанска' },
  { re: /ленинов\p{L}*|leninov\p{L}*/iu, name: 'Ленинова' },
];

const STREET_STOP = new Set(['сајт', 'sajt', 'site', 'website', 'вас', 'нас', 'кај', 'kaj', 'продажба', 'купување', 'изнајмување',
  'za', 'за', 'na', 'на', 'vo', 'во', 'so', 'со', 'i', 'и', 'ili', 'или', 'od', 'од', 'do', 'до',
  'e', 'е', 'se', 'се', 'dali', 'дали', 'kaj', 'кај', 'blizu', 'близу', 'pokraj', 'покрај',
  'kat', 'кат', 'floor', 'zgrada', 'зграда', 'zg#', 'for', 'on', 'at', 'in', 'the', 'and', 'with',
  'is', 'was', 'near', 'street', 'улица', 'ул', 'ul', 'ulica',
]);
const LANDMARK_STOP = new Set([
  ...STREET_STOP, 'vas', 'вас', 'nas', 'нас', 'site', 'сајт', 'сајтот', 'sajt', 'sajtot',
  'rent', 'buy', 'sale', 'prodazba', 'iznajmuvanje', 'kupuvanje', 'евра', 'евро', 'eur', 'e',
  'евтина', 'eftina', 'ефтино', 'eftino', 'cheap', 'affordable', 'under', 'pod', 'под',
]);

function cleanPhrase(phrase: string): string {
  return phrase
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function extractLandmark(text: string): string | undefined {
  const raw = RAW_LOWER(text);
  for (const a of LANDMARK_ALIASES) {
    if (a.re.test(raw) || a.re.test(canonicalFold(text))) return a.name;
  }
  const m = raw.match(/(?:во\s*близина\s*на|близу|покрај|кај|до|kaj|blizu|pokraj|do|near|close\s*to|next\s*to)\s*(?:the\s*)?([\p{L}\s]{3,45})/iu);
  if (m) {
    const toks = cleanPhrase(m[1]!).split(' ').filter(Boolean);
    const out: string[] = [];
    for (const t of toks) {
      const f = canonicalFold(t);
      if (!t || LANDMARK_STOP.has(f) || LANDMARK_STOP.has(t.toLowerCase()) || /^\d/u.test(t)) break;
      out.push(t);
      if (out.length >= 4) break;
    }
    if (out.length > 0) {
      const phrase = out.join(' ');
      const f = canonicalFold(phrase);
      if (!/^(vas|вас|site|sajt|сајт)$/u.test(f) && !/^\d/u.test(f)) return phrase;
    }
  }
  return undefined;
}

function extractStreet(text: string): string | undefined {
  const raw = RAW_LOWER(text);
  const fold = canonicalFold(text);
  const rentPhrase = /(?:под|pod|за|za)\s*кири[јj]?[аa]|(?:под|pod|за|za)\s*kiri[j]?a/iu.test(raw);
  // A bare rent word is the Cetinjska recall ONLY when it is not a search
  // criterion: «STAN KIRIJA DO 350E VO CENTAR» is a budget search, not a
  // street description. The class-11 street rows and the 08:44 recall
  // («ЕФТИНА КИРИЈА ИМАШЕ», typo «ефтиха кирија имасе») stay on Cetinjska.
  const bareRent = /(?:кири[јj]?а|kirij?a|кириа)/iu.test(raw) || /кири[јj]?а|кириа/u.test(fold);
  const priceSearch = /(?:до|do|под|pod|околу|okolu|max)\s*\d/iu.test(raw)
    || /\d+\s*(?:e\b|evra|евра|€|den|денари)/iu.test(raw);
  if (rentPhrase || (bareRent && !priceSearch) || /цетинск\p{L}*|цетињск\p{L}*|cetinjsk\p{L}*|cetinsk\p{L}*/iu.test(raw)
    || /цетинск\p{L}*/u.test(fold)) {
    return 'Цетињска';
  }
  const m = raw.match(/(?<![\p{L}\p{N}])(?:на\s*улица|улица|на|on|street)\s+([\p{L}][\p{L}.'’-]{2,24}(?:\s+[\p{L}][\p{L}.'’-]{1,20})?)/iu);
  if (m) {
    const toks = cleanPhrase(m[1]!).split(' ').filter(Boolean);
    const out: string[] = [];
    for (const t of toks) {
      const f = canonicalFold(t);
      if (!t || STREET_STOP.has(f) || STREET_STOP.has(t.toLowerCase()) || /^\d/u.test(t)) break;
      out.push(t);
      if (out.length >= 2) break;
    }
    if (out.length > 0 && !/^(квадрат|м2|floor|кат)$/u.test(canonicalFold(out[0]!))) return out.join(' ');
  }
  return undefined;
}

const AREA_NAMES: Record<string, string> = {
  'центар': 'Центар', 'centar': 'Центар',
  'карпош': 'Карпош', 'karpos': 'Карпош',
  'аеродром': 'Аеродром', 'aerodrom': 'Аеродром',
  'водно': 'Водно', 'vodno': 'Водно',
  'дебар маало': 'Дебар Маало', 'debar maalo': 'Дебар Маало',
  'гази баба': 'Гази Баба', 'gazi baba': 'Гази Баба',
  'кисела вода': 'Кисела Вода', 'kisela voda': 'Кисела Вода',
  'чаир': 'Чаир', 'chair': 'Чаир',
  'бутел': 'Бутел', 'butel': 'Бутел',
  'ѓорче петров': 'Ѓорче Петров', 'gorce petrov': 'Ѓорче Петров',
  'сопиште': 'Сопиште', 'sopishte': 'Сопиште',
  'илинден': 'Илинден', 'ilinden': 'Илинден',
};

function extractArea(text: string): { area?: string; sameArea?: boolean } {
  const raw = RAW_LOWER(text);
  const fold = canonicalFold(text);
  const hay = `${raw}\n${fold}`;
  const compact = COMPACT(text);
  if (/(?:во\s+тој\s+реон|во\s+истиот\s+реон|во\s+тоа\s+место|во\s+истата\s+населба|истиот\s+реон|тој\s+реон|in\s+that\s+area|in\s+the\s+same\s+area|same\s+area|that\s+area)/iu.test(hay)
    || /(?:вото[јj]реон|воистиотреон|вотоаместо|воистатанаселба|истиотреон|то[јj]реон|интхатареа|интхесамеареа|интха[а-яa-z]*ареа|самеареа|thatarea|samearea)/iu.test(compact)) {
    return { sameArea: true };
  }
  for (const [k, name] of Object.entries(AREA_NAMES)) {
    const re = new RegExp(`(?<![\\p{L}])(?:во|in|на|na)\\s+${k.replace(/ /g, '\\s+')}(?![\\p{L}])`, 'iu');
    if (re.test(raw) || re.test(fold)) return { area: name };
    if (compact.includes(COMPACT(name)) || compact.includes(COMPACT(k))) return { area: name };
  }
  return {};
}

function extractHadIt(text: string): boolean {
  const hay = HAY(text);
  const compact = COMPACT(text);
  return /(?:што\s+ја\s+имавте|што\s+го\s+имавте|што\s+ја\s+имавме|имавте|имавме|that\s+you\s+had|that\s+the\s+agency\s+had|agency\s+had|on\s+the\s+site|на\s+сајтот|на\s+са[јj]т|го\s+видов|ја\s+видов|i\s+saw\s+it|saw\s+it)/iu.test(hay)
    || /(?:имавт|имавм|говидов|наса[јj]т|тхат[а-яa-z]{0,14}хад|агенц[а-яa-z]{0,14}хад|онтхесите|онтхесајт|исауит|сауит|исаwит|саwит)/iu.test(compact);
}

function extractHelpRequest(text: string): boolean {
  const hay = HAY(text);
  const compact = COMPACT(text);
  return /(?:помогни\s+ми|помогни|најди\s+ми|најди|покажи\s+ми|покажи|прикажи\s+ми|прикажи|prikazi\s+mi|prikazi|prikazhi\s+mi|prikazhi|дали\s+(?:имаш|имате)|имате\s+ли|help\s+me|find\s+me|show\s+me|do\s+you\s+have|can\s+you\s+help)/iu.test(hay)
    || /(?<![\p{L}\p{N}])(?:gi\s+(?:imas|imate)|ги\s+(?:имаш|имате)|(?:imas|imate|имаш|имате)\s+(?:li|ли)|(?:sto|што)\s+(?:[\p{L}-]+\s+){0,3}(?:imate|имате)|(?:koi|кои|koj|кој|koja|која|koe|кое|which)\s+(?:[\p{L}-]+\s+){0,4}(?:imate|имате|imas|имаш|have))(?![\p{L}\p{N}])/iu.test(hay)
    || /(?:помогни|помагај|најди|покажи|покази|прикажи|прикази|далиима|иматели|имашли|имасли|хелп|финд|шо[вw]|до[а-яa-z]*хаве|(?:кои|кој|која|кое|koj|koi|koja|koe|which|што|сто|sto)[а-яa-z0-9]{0,30}(?:имаш|имас|имате|imas|imate|have)|ги(?:имаш|имас|имате)|gi(?:imas|imate))/iu.test(compact);
}

/** Inherit the LIVE session criteria into a partial-description search so a
 *  stock question or a show-me search can never drop the transaction, area or
 *  budget already on file (the 09:05 capture: the mixed rent/buy list).
 *  Message-provided fields always win; a declined price is never overwritten. */
export function inheritPartialCriteria(
  attrs: PartialDescriptionAttributes,
  criteria: { service?: string; location?: string; budget?: string },
): PartialDescriptionAttributes {
  const out: PartialDescriptionAttributes = { ...attrs, fieldStates: { ...(attrs.fieldStates ?? {}) } };
  if (!out.transaction && (criteria.service === 'buy' || criteria.service === 'rent')) {
    out.transaction = criteria.service;
    out.fieldStates!.transaction = { state: 'provided', value: criteria.service };
  }
  if (!out.priceBand && out.fieldStates!.price?.state !== 'declined' && criteria.budget) {
    const n = Number(String(criteria.budget).replace(/[^\d]/g, ''));
    if (Number.isFinite(n) && n > 0) {
      out.priceBand = { max: n };
      out.fieldStates!.priceBand = { state: 'provided', value: out.priceBand };
      out.fieldStates!.price = { state: 'provided', value: out.priceBand };
    }
  }
  if (!out.area && !out.street && !out.landmark && criteria.location) {
    const loc = String(criteria.location).replace(/\s*\([^)]*\)\s*$/u, '').trim();
    if (loc) {
      out.area = loc;
      out.fieldStates!.area = { state: 'provided', value: loc };
    }
  }
  return out;
}

function extractFloor(text: string): number | undefined {
  const hay = HAY(text);
  const words: Record<string, number> = {
    'приземје': 0, 'prizemje': 0, 'ground': 0, 'groundfloor': 0,
    'прв': 1, 'prv': 1, 'first': 1, '1': 1,
    'втор': 2, 'втори': 2, 'vtor': 2, 'second': 2, '2': 2,
    'трет': 3, 'трети': 3, 'tret': 3, 'third': 3, '3': 3,
    'четврт': 4, 'cetvrt': 4, 'fourth': 4, '4': 4,
    'петти': 5, 'petti': 5, 'fifth': 5, '5': 5,
    'шестти': 6, 'sesti': 6, 'sixth': 6, '6': 6,
  };
  const toNum = (w: string): number | undefined => {
    const k = canonicalFold(w).replace(/[^а-шa-z0-9]/gu, '');
    return words[w] ?? words[w.toLowerCase()] ?? words[k];
  };
  const compact = COMPACT(text);
  if (/во\s*поткров|vo\s*potkrov|поткровје|поткровље|potkrovje|potkrovlje|attic/u.test(hay)
    || /поткров|аттиц/u.test(compact)) return -2;
  if (/во\s*сутерен|vo\s*suteren|во\s*подрум|vo\s*podrum|сутерен|suteren|подрум|podrum|basement/u.test(hay)
    || /сутерен|подрум|басемент/u.test(compact)) return -1;
  if (/во\s*призем[јj]е|vo\s*prizem[j]?e|ground\s*floor|на\s*призем[јj]е|na\s*prizem[j]?e/u.test(hay)
    || /призем[јj]?е?|гроундфлоор/u.test(compact)) return 0;
  const cm = compact.match(/(\d+)(?:нд|ст|рд|тх)?флоор/u);
  if (cm) { const d = Number(cm[1]); if (Number.isFinite(d) && d > 0) return d; }
  const m = hay.match(/(?:на|na)\s*([\p{L}\p{N}]+)\s*(?:кат|kat)/u)
    ?? hay.match(/on\s*(?:the\s*)?([\p{L}\p{N}]+)\s*(?:st|nd|rd|th)?\s*floor/u)
    ?? hay.match(/on\s*floor\s*([\p{L}\p{N}]+)/u);
  if (m) {
    const n = toNum(m[1]!);
    if (n !== undefined) return n;
    const d = Number(m[1]);
    if (Number.isFinite(d)) return d;
  }
  return undefined;
}

function extractBuilding(text: string): string | undefined {
  const raw = RAW_LOWER(text);
  const m = raw.match(/(?:во\s*зградата|vo\s*zgradata)\s*([\p{L}\p{N}\s-]{2,30})/iu)
    ?? raw.match(/(?:in\s*)?(?:the\s*)?([\p{L}\p{N}]{2,30}?)\s*building/iu)
    ?? raw.match(/\bin\s+(?:the\s+)?([\p{L}\p{N}][\p{L}\p{N}\s-]{1,24}?)\s*building\b/iu);
  if (!m) return undefined;
  const phrase = (m[1] ?? '').replace(/\s*building$/iu, '').trim();
  return phrase || undefined;
}

function extractType(text: string): PartialType | undefined {
  const hay = HAY(text);
  const compact = COMPACT(text);
  if (/гарсо(?:н|j|nj)?ера|гаросо?н?ера|garsonjer\p{L}*|studio|студио|bachelor\s*apartment/iu.test(hay)
    || /гарсо|студио|бачелор/u.test(compact)) return 'studio';
  if (/еднособ\p{L}*|едносб\p{L}*|ednosob\p{L}*|ednosb\p{L}*|one[\s-]?bedroom/iu.test(hay)
    || /еднособ|едносб|онебедроом|онедроом|онебедрум/u.test(compact)) return 'one-bedroom';
  if (/двособ\p{L}*|двосб\p{L}*|dvosob\p{L}*|dvosb\p{L}*|two[\s-]?bedroom/iu.test(hay)
    || /двособ|двосб|т[вw]о[а-яa-z]*бедроом/u.test(compact)) return 'two-bedroom';
  if (/трисоб\p{L}*|трисб\p{L}*|трос\p{L}*|tros\p{L}*|three[\s-]?bedroom/iu.test(hay)
    || /трисоб|трисб|т[хh]рее?[а-яa-z]*бедроом/u.test(compact)) return 'three-bedroom';
  if (/куќа|кука|kukja|kuka|house/iu.test(hay)
    || /хоусе|куќа|кука/u.test(compact)) return 'house';
  if (/деловен\s+простор|deloven\s+prostor|office|business/iu.test(hay)) return 'business';
  if (/плац|plac|land\s+plot/iu.test(hay)) return 'land';
  return undefined;
}

function extractTransaction(text: string): PartialTransaction | undefined {
  const hay = HAY(text);
  const rent = /изна[јj]м\p{L}*|izna[j]?m\p{L}*|под\s*кири[јj]а|pod\s*kirij?a|кири[јj]а|kirij?a|се\s*изда\p{L}*|se\s*izda\p{L}*|за\s*изда\p{L}*|za\s*izda\p{L}*|for\s*rent|to\s*rent|\brent\b/iu.test(hay);
  const buy = /куп\p{L}*|kup\p{L}*|се\s*прода\p{L}*|se\s*proda\p{L}*|за\s*прода\p{L}*|za\s*proda\p{L}*|прода\p{L}*|proda\p{L}*|for\s*sale|to\s*buy|\bbuy\b/iu.test(hay);
  if (rent && !buy) return 'rent';
  if (buy && !rent) return 'buy';
  if (rent && buy) return undefined;
  return undefined;
}

function extractPriceBand(text: string): PartialPriceBand | undefined {
  const hay = HAY(text);
  const compact = COMPACT(text);
  const m = hay.match(/(?:под|до|under|up\s*to|max)\s*(\d[\d.,\s]{0,9})\s*(?:евра|евро|eur|e|€|денари|den)/iu);
  if (m) {
    const n = Number(m[1]!.replace(/[^\d]/g, ''));
    if (Number.isFinite(n) && n > 0) return { max: n };
  }
  const cm = compact.match(/(?:up\s*to|upto|уп\s*то|упто|ундер|under|под|до)(\d+)(?!км|km|м(?![а-я])|m(?![a-z])|метри|кат|соби|спални)(?:евра|евро|eur|e|ден|den)?/u);
  if (cm) {
    const n = Number(cm[1]);
    if (Number.isFinite(n) && n > 0) return { max: n };
  }
  if (/ефтин\p{L}*|eftin\p{L}*|евтин\p{L}*|evtin\p{L}*|по(?:в)?о?лн\p{L}*|po(?:v)?o?ln\p{L}*|cheap|affordable|афорд\p{L}*|afordabl\p{L}*|budget/iu.test(hay)
    || /ефтин|евтин|чеап|аффордабл/u.test(compact)) {
    return { kind: 'cheap' };
  }
  return undefined;
}

function extractDisclaimer(text: string): PartialDisclaimer | undefined {
  const raw = RAW_LOWER(text);
  const fold = canonicalFold(text);
  const hay = `${raw}\n${fold}`;
  const d: PartialDisclaimer = {};
  const forgetVerb = String.raw`(?:знам|znam|памт\p{L}*|pamt\p{L}*|памет\p{L}*|pamet\p{L}*|сеќа\p{L}*|сека\p{L}*|sekj?a\p{L}*|запиш\p{L}*|zapis\p{L}*)`;
  const numberNoun = String.raw`(?:бро[јj]\p{L}*|broj\p{L}*|number)`;
  const noEbRe = new RegExp(
    String.raw`(?:не|ne)\s*(?:се\s*|se\s*)?(?:го\s*|go\s*)?` + forgetVerb + String.raw`[^.!?\n]{0,35}` + numberNoun
    + String.raw`|` + numberNoun + String.raw`[^.!?\n]{0,25}(?:не|ne)\s*(?:го\s*|go\s*)?` + forgetVerb
    + String.raw`|(?:do\s*not|don'?t)\s*(?:know|remember)[^.!?\n]{0,25}(?:number|eb|broj)`
    + String.raw`|(?:не\s*го\s*знам\s*бро[јj]|незнам\s*бро[јj]|не\s*знам\s*бро[јj])`, 'iu');
  const compact = COMPACT(text);
  if (noEbRe.test(hay) || /(?:не.*сеќавам.*бро[јj]|не.*знам.*бро[јj]|незнам.*бро[јj]|кноw.*нумбер|ноткноw.*бро[јj]|доткноw.*нумбер|кноwтхенумбер)/iu.test(compact)) d.noEb = true;
  const noSqmRe = new RegExp(
    String.raw`(?:не|ne)\s*(?:(?:се\s*|se\s*)?(?:сеќа\p{L}*|сека\p{L}*|sekj?a\p{L}*|знам|znam))[^.!?\n]{0,25}(?:квадрат\p{L}*|м2|m2|м²|square\s*meters?|size)`
    + String.raw`|(?:do\s*not|don'?t)\s*know[^.!?\n]{0,25}(?:m2|m²|square\s*meters?|size|квадрат\p{L}*)`, 'iu');
  if (noSqmRe.test(hay) || /(?:не.*(?:сеќавам|знам).*(?:м2|квадрат)|ноткноw.*м2|кноw.*м2|незнам.*(?:м2|квадрат))/iu.test(compact)) d.noSqm = true;
  const noPriceRe = new RegExp(
    String.raw`(?:не|ne)\s*(?:(?:се\s*|se\s*)?(?:сеќа\p{L}*|сека\p{L}*|sekj?a\p{L}*|знам|znam))[^.!?\n]{0,25}(?:цена\p{L}*|cena\p{L}*|price|колку\s*чини|kolku\s*cini)`
    + String.raw`|(?:do\s*not|don'?t)\s*(?:know|remember)[^.!?\n]{0,25}(?:price|cena)`, 'iu');
  if (noPriceRe.test(hay)) d.noPrice = true;
  const noMemoryRe = new RegExp(
    String.raw`(?:не|ne)\s*(?:се\s*|se\s*)?(?:сеќа\p{L}*|сека\p{L}*|sekj?a\p{L}*|памт\p{L}*|pamt\p{L}*|памет\p{L}*|pamet\p{L}*)`
    + String.raw`|(?:do\s*not|don'?t)\s*remember`, 'iu');
  if (noMemoryRe.test(hay) || /(?:не.*сеќавам|не.*памт|дот.*ремембер|до.*нот.*ремембер)/iu.test(compact)) d.noMemory = true;
  if (/го\s*видов\s*на\s*са[јj]т|на\s*са[јj]т|vidov\s*na\s*sajt|na\s*sajt|on\s*the\s*website|on\s*the\s*site|saw\s*it\s*on\s*the\s*site/iu.test(hay)) {
    d.sawOnSite = true;
  }
  return Object.keys(d).length > 0 ? d : undefined;
}

function buildFieldStates(a: PartialDescriptionAttributes): PartialFieldStates {
  const provided = <T>(value: T | undefined): TypedBusinessState =>
    value !== undefined && value !== null && value !== '' ? { state: 'provided', value } : { state: 'unknown' };
  const declined = (flag: boolean | undefined): TypedBusinessState => flag ? { state: 'declined' } : { state: 'unknown' };
  const ans: PartialFieldStates = {
    type: provided(a.type),
    transaction: provided(a.transaction),
    area: provided(a.area),
    street: provided(a.street),
    landmark: provided(a.landmark),
    priceBand: provided(a.priceBand),
    floor: provided(a.floor),
    building: provided(a.building),
    eb: declined(a.disclaimed?.noEb),
    sqm: declined(a.disclaimed?.noSqm),
    price: declined(a.disclaimed?.noPrice),
  };
  if (a.disclaimed?.noEb) ans.eb = { state: 'declined' };
  if (a.disclaimed?.noSqm) ans.sqm = { state: 'declined' };
  if (a.disclaimed?.noPrice) ans.price = { state: 'declined' };
  else if (a.priceBand) ans.price = { state: 'provided', value: a.priceBand };
  return ans;
}

export function extractPartialDescription(text: string): PartialDescriptionAttributes {
  const out: PartialDescriptionAttributes = {};
  const type = extractType(text);
  if (type) out.type = type;
  const transaction = extractTransaction(text);
  if (transaction) out.transaction = transaction;
  const areaInfo = extractArea(text);
  if (areaInfo.area) out.area = areaInfo.area;
  if (areaInfo.sameArea) out.sameArea = true;
  const street = extractStreet(text);
  if (street) out.street = street;
  const landmark = extractLandmark(text);
  if (landmark) out.landmark = landmark;
  const priceBand = extractPriceBand(text);
  if (priceBand) out.priceBand = priceBand;
  const floor = extractFloor(text);
  if (floor !== undefined) out.floor = floor;
  const building = extractBuilding(text);
  if (building) out.building = building;
  if (/фото|photo|снимк|slik|picture/iu.test(text)) out.photo = true;
  if (extractHadIt(text)) out.hadIt = true;
  if (extractHelpRequest(text)) out.helpRequest = true;
  const disclaimed = extractDisclaimer(text);
  if (disclaimed) out.disclaimed = disclaimed;
  out.fieldStates = buildFieldStates(out);
  return out;
}

/** Additive record across turns: the latest provided attribute wins; a
 *  disclaimer is sticky (once the client says he does not have it, it stays). */
export function mergePartialDescription(
  prev: PartialDescriptionAttributes | undefined,
  next: PartialDescriptionAttributes,
): PartialDescriptionAttributes {
  const out: PartialDescriptionAttributes = { ...(prev ?? {}) };
  for (const k of ['type', 'transaction', 'area', 'sameArea', 'street', 'landmark', 'priceBand', 'floor', 'building', 'photo', 'hadIt', 'helpRequest'] as const) {
    const v = next[k];
    if (v !== undefined) (out as any)[k] = v;
  }
  if (prev?.disclaimed || next.disclaimed) {
    out.disclaimed = { ...(prev?.disclaimed ?? {}), ...(next.disclaimed ?? {}) };
  }
  const prevStates = { ...(prev?.fieldStates ?? {}) };
  const nextStates = next.fieldStates ?? {};
  out.fieldStates = buildFieldStates(out);
  for (const key of Object.keys(out.fieldStates) as PartialFieldKey[]) {
    const ns = nextStates[key];
    const ps = prevStates[key];
    if (ns?.state === 'provided' || ns?.state === 'declined') out.fieldStates[key] = ns;
    else if (ps?.state === 'provided' || ps?.state === 'declined') out.fieldStates[key] = ps;
  }
  return out;
}

export function hasPartialDescriptionAttributes(a: PartialDescriptionAttributes): boolean {
  return !!(a.type || a.transaction || a.area || a.sameArea || a.street || a.landmark || a.priceBand
    || a.floor !== undefined || a.building || a.photo || a.hadIt || a.helpRequest);
}

export function hasPartialDisclaimer(d: PartialDisclaimer | undefined): boolean {
  return !!(d && (d.noEb || d.noSqm || d.noPrice || d.noMemory || d.sawOnSite));
}

function withinPriceBand(p: Property, band: PartialPriceBand | undefined): boolean {
  if (!band) return true;
  if ('max' in band) return p.price === undefined ? false : p.price <= band.max;
  return true;
}

function typeMatches(p: Property, type: PartialType | undefined): boolean {
  if (!type) return true;
  if (type === 'studio') {
    // THE FEED'S `studio` FLAG IS AUTHORITATIVE; `bedrooms === 1` is the LEGACY
    // fallback for rows imported before the flag (AGENTS.md §4b). A STUDIO
    // carries NO room count, so an unflagged legacy гapсоњера with bedrooms 1
    // must match here too.
    return p.studio === true || p.bedrooms === 1
      || /гарсоњер|garsonjer|studio/iu.test(`${p.details ?? ''} ${p.address ?? ''}`);
  }
  if (type === 'one-bedroom') return p.bedrooms === 1;
  if (type === 'two-bedroom') return p.bedrooms === 2;
  if (type === 'three-bedroom') return p.bedrooms === 3;
  if (type === 'house') return p.house === true;
  if (type === 'business') return p.business === true;
  if (type === 'land') return p.plac === true;
  return true;
}

function rowHay(p: Property): string {
  const raw = p.raw ? JSON.stringify(p.raw) : '';
  return canonicalFold(`${p.address ?? ''} ${p.location ?? ''} ${p.details ?? ''} ${p.landmark ?? ''} ${raw}`);
}

function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function locationMatches(p: Property, attrs: PartialDescriptionAttributes, anchor?: PlaceAnchor): boolean {
  const hay = rowHay(p);
  if (attrs.street) {
    const key = canonicalFold(attrs.street);
    if (key.includes('цетинск') || key === canonicalFold('Кирија')) {
      if (/цетинск|цетињск|cetinjsk|кири[јj]?а|kirij?a/u.test(hay)) return true;
      if (attrs.street === 'Цетињска' && (canonicalFold(attrs.landmark ?? '')).includes('црногорск')) {
        // Cetinjska and the Montenegrin embassy are the same place; a row named
        // by one of them is at the other when the feed address carries the
        // street or the embassy.
        if (/црногорск|crnogorsk|амбасад|ambasad/u.test(hay)) return true;
      }
    } else if (hay.includes(key) || key.split(/\s+/).some(t => t.length >= 4 && hay.includes(t))) return true;
  }
  if (attrs.landmark) {
    const key = canonicalFold(attrs.landmark);
    if (hay.includes(key) || key.split(/\s+/).filter(t => t.length >= 4).some(t => hay.includes(t))) return true;
  }
  if (attrs.area) {
    const key = canonicalFold(attrs.area);
    if (hay.includes(key)) return true;
  }
  if (anchor && typeof p.lat === 'number' && typeof p.lon === 'number' && p.lat !== 0 && p.lon !== 0) {
    if (distM(anchor.lat, anchor.lon, p.lat, p.lon) <= 1200) return true;
  }
  return false;
}

export interface PartialSearchResult {
  matches: Property[];
  /** True when the place/street filter had no row and the search relaxed it. */
  relaxedLocation: boolean;
}

export function resolvePartialDescriptionFeed(
  attrs: PartialDescriptionAttributes,
  rows: Property[],
  opts: { anchor?: PlaceAnchor; limit?: number } = {},
): PartialSearchResult {
  const base = rows.filter(p =>
    (!attrs.transaction || p.service === attrs.transaction)
    && typeMatches(p, attrs.type)
    && withinPriceBand(p, attrs.priceBand)
    && (attrs.floor === undefined || p.floor === undefined || p.floor === attrs.floor)
    && (attrs.building === undefined || rowHay(p).includes(canonicalFold(attrs.building)) || p.floor === undefined));
  const hasPlace = !!(attrs.street || attrs.landmark || attrs.area || attrs.sameArea || opts.anchor);
  let filtered = base;
  let relaxedLocation = false;
  if (hasPlace) {
    const loc = base.filter(p => locationMatches(p, attrs, opts.anchor));
    if (loc.length > 0) filtered = loc;
    else relaxedLocation = true;
  }
  const cheap = attrs.priceBand && 'kind' in attrs.priceBand && attrs.priceBand.kind === 'cheap';
  const sorted = [...filtered].sort((a, b) => {
    if (cheap) {
      const pa = a.price ?? Number.POSITIVE_INFINITY;
      const pb = b.price ?? Number.POSITIVE_INFINITY;
      if (pa !== pb) return pa - pb;
    }
    return a.eb - b.eb;
  });
  if (cheap && sorted.length > 2) {
    // "cheap" is a relative band: keep the cheaper half (never the whole stock).
    const prices = sorted.map(p => p.price ?? Number.POSITIVE_INFINITY).filter(Number.isFinite);
    if (prices.length > 0) {
      const median = prices[Math.floor(prices.length / 2)]!;
      const cheapRows = sorted.filter(p => (p.price ?? Number.POSITIVE_INFINITY) <= median);
      return { matches: cheapRows.slice(0, opts.limit ?? 4), relaxedLocation };
    }
  }
  return { matches: sorted.slice(0, opts.limit ?? 4), relaxedLocation };
}

function typeLabel(type: PartialType | undefined): string {
  if (type === 'studio') return 'гарсоњера';
  if (type === 'one-bedroom') return 'еднособен стан';
  if (type === 'two-bedroom') return 'двособен стан';
  if (type === 'three-bedroom') return 'трисобен стан';
  if (type === 'house') return 'куќа';
  if (type === 'business') return 'деловен простор';
  if (type === 'land') return 'плац';
  return 'недвижност';
}

function moneyLabel(p: Property, transaction: PartialTransaction | undefined): string {
  if (p.price === undefined) return '';
  const num = p.price.toLocaleString('mk-MK');
  return transaction === 'rent' ? `${num} €/месец` : `${num} €`;
}

export function buildPartialDescriptionCandidateLine(p: Property, attrs: PartialDescriptionAttributes): string {
  const label = typeLabel(p.studio ? 'studio' : attrs.type ?? (p.bedrooms === 2 ? 'two-bedroom' : p.bedrooms === 3 ? 'three-bedroom' : undefined));
  const bits = [
    p.location ? `во ${p.location}` : '',
    p.sqm !== undefined ? `${p.sqm} м²` : (p.size ?? ''),
    moneyLabel(p, p.service as PartialTransaction | undefined ?? attrs.transaction),
  ].filter(Boolean);
  return `Евидентен број ${p.eb} — ${label}${bits.length ? `, ${bits.join(', ')}` : ''}.`;
}

export function buildPartialDescriptionAnswer(
  attrs: PartialDescriptionAttributes,
  matches: Property[],
  opts: { relaxedLocation?: boolean } = {},
): string {
  if (matches.length === 0) {
    const wants: string[] = [];
    if (!attrs.landmark && !attrs.street) wants.push('населба или место');
    if (!attrs.type) wants.push('тип на недвижност');
    if (!attrs.building && attrs.floor === undefined) wants.push('кат или зграда');
    const ask = wants.length > 0 ? wants.join(' или ') : 'уште некој детал';
    return `Не најдов недвижност што одговара точно на тоа што го опишавте. Кажете ми ${ask} — ќе продолжам да барам.`;
  }
  const lines = matches.map(p => buildPartialDescriptionCandidateLine(p, attrs)).join('\n');
  const where = attrs.landmark ? ` кај ${attrs.landmark}` : attrs.street ? ` на ${attrs.street}` : '';
  const purpose = attrs.transaction === 'rent' ? ' за изнајмување' : attrs.transaction === 'buy' ? ' за купување' : '';
  const label = typeLabel(attrs.type);
  if (matches.length === 1) {
    const p = matches[0]!;
    const shownLabel = typeLabel(p.studio ? 'studio' : attrs.type);
    return `Најдов една ${shownLabel}${purpose}${where} — Евидентен број ${p.eb}, ${p.sqm !== undefined ? `${p.sqm} м², ` : ''}${moneyLabel(p, p.service as PartialTransaction | undefined ?? attrs.transaction)}${p.location ? `, во ${p.location}` : ''}. Дали некој од овие е тоа што го видовте?`
      + (opts.relaxedLocation ? `\n\nНе најдов точно во тоа место, па еве ја најблиската што одговара.` : '');
  }
  void label;
  return `Најдов неколку недвижности што одговараат на описот${purpose}${where}:\n${lines}\n\nДали некој од овие е тоа што го видовте?`
    + (opts.relaxedLocation ? `\n\nНе најдов точно во тоа место, па еве ги најблиските што одговараат.` : '');
}

/** Short operator counter line for the mechanism log / class table. */
export function partialDescriptionSummary(attrs: PartialDescriptionAttributes): string {
  const out: Record<string, unknown> = {};
  if (attrs.type) out.type = attrs.type;
  if (attrs.transaction) out.transaction = attrs.transaction;
  if (attrs.area) out.area = attrs.area;
  if (attrs.sameArea) out.same_area = true;
  if (attrs.landmark) out.landmark = attrs.landmark;
  if (attrs.street) out.street = attrs.street;
  if (attrs.priceBand) out.price = 'kind' in attrs.priceBand ? attrs.priceBand.kind : attrs.priceBand.max;
  if (attrs.floor !== undefined) out.floor = attrs.floor;
  if (attrs.building) out.building = attrs.building;
  if (attrs.hadIt) out.that_you_had = true;
  if (attrs.helpRequest) out.help_request = true;
  if (hasPartialDisclaimer(attrs.disclaimed)) out.disclaimed = attrs.disclaimed;
  if (attrs.fieldStates) {
    const declined: string[] = [];
    for (const [k, st] of Object.entries(attrs.fieldStates)) if (st?.state === 'declined') declined.push(k);
    if (declined.length) out.declined = declined.sort();
  }
  return JSON.stringify(out);
}
