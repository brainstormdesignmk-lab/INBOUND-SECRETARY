/**
 * V1 CONTINUATION — THE FIVE CLASS RESOLVERS.
 *
 * Each resolver reads the class grammar in variantGrammar.ts and matches the
 * client text through the shared script/language/typo fold (variants.ts). The
 * lexicon/typo files are generated from the same grammar; the class table is
 * the acceptance map. No detector adds one phrasing at a time here: the
 * grammars are the today-visit time grammar, the day-memory record reader, the
 * property-match grammar (type + region + previous-conversation referent +
 * availability + information), the list-sort grammar and the place-stock
 * availability/information reader.
 */
import { CLASS_DEFS, type ClassDef } from './variantGrammar';
import { canonicalFold, matchVariantPhrase, tokensOf } from './variants';
import { normalizeMc } from './normalize';
import {
  parseVisitDateTime, formatTimeOnly, extractDayWord,
} from '../visits/time';

type Bucket = 'cyrillic' | 'latin' | 'english';
const BUCKETS: Bucket[] = ['cyrillic', 'latin', 'english'];

export interface ClassVariantHit {
  form: string;
  variant: string;
  bucket: Bucket;
  script: 'Cyrillic' | 'Latin';
  language: 'Macedonian' | 'English';
}

function scriptOf(text: string): 'Cyrillic' | 'Latin' {
  return /[\u0400-\u04FF]/u.test(text) ? 'Cyrillic' : 'Latin';
}

/** Every canonical variant of one class matched against the text; the most
 *  specific (longest token sequence) hit is returned. The match uses the one
 *  script/language/typo fold, so fused spacing, diacritic omission, ambiguous
 *  transliteration and Latin↔Cyrillic all reach the same canonical variant. */
export function matchClassVariant(text: string, cls: string): ClassVariantHit | undefined {
  const def: ClassDef | undefined = CLASS_DEFS[cls];
  if (!def) return undefined;
  const hits: Array<ClassVariantHit & { score: number }> = [];
  for (const bucket of BUCKETS) {
    for (const form of def.structural_forms) {
      for (const variant of def.lexical[bucket][form] ?? []) {
        if (!matchVariantPhrase(text, variant)) continue;
        const score = tokensOf(variant).length * 100 + variant.length;
        hits.push({
          form, variant, bucket,
          script: scriptOf(variant),
          language: bucket === 'english' ? 'English' : 'Macedonian',
          score,
        });
      }
    }
  }
  hits.sort((a, b) => b.score - a.score);
  const best = hits[0];
  if (!best) return undefined;
  const { score: _score, ...hit } = best;
  return hit;
}

const CLASS_MATCH_CACHE = new Map<string, ClassVariantHit[]>();

export function matchAllClassForms(text: string, cls: string): ClassVariantHit[] {
  const def: ClassDef | undefined = CLASS_DEFS[cls];
  if (!def) return [];
  const cacheKey = `${cls}\u0000${text}`;
  const cached = CLASS_MATCH_CACHE.get(cacheKey);
  if (cached) return cached;
  const out: ClassVariantHit[] = [];
  for (const bucket of BUCKETS) {
    for (const form of def.structural_forms) {
      for (const variant of def.lexical[bucket][form] ?? []) {
        if (!matchVariantPhrase(text, variant)) continue;
        out.push({ form, variant, bucket, script: scriptOf(variant), language: bucket === 'english' ? 'English' : 'Macedonian' });
      }
    }
  }
  if (CLASS_MATCH_CACHE.size > 512) CLASS_MATCH_CACHE.clear();
  CLASS_MATCH_CACHE.set(cacheKey, out);
  return out;
}

function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ── CLASS 13: TODAY-VISIT ────────────────────────────────────────────────────
export interface TodayVisitResolution {
  dateIso: string;
  dayLabel: 'today';
  time?: string;            // HH:MM when the phrase names a clock or period
  oneTurn: boolean;         // today + time present → complete in one turn
  canonical: string;        // canonical Macedonian term for the slot
  form: string;
  variant: string;
}

export function resolveTodayVisitClass(text: string, now = new Date()): TodayVisitResolution | undefined {
  const hit = matchClassVariant(text, 'today-visit');
  if (!hit) return undefined;
  if (hit.form === 'today') {
    return {
      dateIso: localIso(now),
      dayLabel: 'today',
      oneTurn: false,
      canonical: 'денес',
      form: hit.form,
      variant: hit.variant,
    };
  }
  const parsed = parseVisitDateTime(hit.variant, now);
  if (!parsed) return undefined;
  const time = formatTimeOnly(parsed);
  return {
    dateIso: localIso(parsed),
    dayLabel: 'today',
    time,
    oneTurn: true,
    canonical: `денеска во ${time}`,
    form: hit.form,
    variant: hit.variant,
  };
}

// ── DAY-MEMORY ───────────────────────────────────────────────────────────────
export interface DaySpeechResolution {
  kind: 'day' | 'clock';
  form: string;
  dateIso?: string;
  dayLabel?: 'today' | 'tomorrow' | string;
  time?: string;
  canonical: string;
  variant: string;
}

function dayLabelOf(canonical: string, now: Date): { label: string; dateIso: string } | undefined {
  const folded = canonicalFold(canonical);
  if (/(?:^|\s)(?:денес|денеска|днес|днеска|денска|denes|deneska|dnes|dneska|today)(?:\s|$)/u.test(folded)
    || /\b(today)\b/u.test(canonical.toLowerCase())) {
    return { label: 'today', dateIso: localIso(now) };
  }
  if (/(?:^|\s)(?:утре|utre|tomorrow)(?:\s|$)/u.test(folded) || /\btomorrow\b/u.test(canonical.toLowerCase())) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() + 1);
    return { label: 'tomorrow', dateIso: localIso(d) };
  }
  const wd = extractDayWord(canonical);
  if (wd) {
    const parsed = parseVisitDateTime(canonical, now);
    if (parsed) return { label: wd, dateIso: localIso(parsed) };
  }
  if (/\bfriday\b/u.test(canonical.toLowerCase())) {
    const parsed = parseVisitDateTime('петок', now);
    if (parsed) return { label: 'петок', dateIso: localIso(parsed) };
  }
  return undefined;
}

export function resolveDaySpeechClass(text: string, now = new Date()): DaySpeechResolution | undefined {
  const hit = matchClassVariant(text, 'day-memory');
  if (!hit) return undefined;
  if (hit.form === 'clock_followup') {
    const parsed = parseVisitDateTime(hit.variant, now);
    if (!parsed) return undefined;
    return {
      kind: 'clock', form: hit.form, time: formatTimeOnly(parsed),
      canonical: `во ${formatTimeOnly(parsed)}`, variant: hit.variant,
    };
  }
  const info = dayLabelOf(hit.variant, now);
  if (!info) return undefined;
  return {
    kind: 'day', form: hit.form, dateIso: info.dateIso, dayLabel: info.label,
    canonical: hit.variant, variant: hit.variant,
  };
}

// ── AREA + PLACE READERS (class-level, script-aware) ────────────────────────
const KNOWN_AREAS: Array<{ label: string; aliases: string[] }> = [
  { label: 'Центар', aliases: ['центар', 'центарот', 'centar', 'centarot', 'center', 'centre'] },
  { label: 'Водно', aliases: ['водно', 'vodno'] },
  { label: 'Карпош', aliases: ['карпош', 'karpos', 'karposh'] },
  { label: 'Тафталиџе', aliases: ['тафталиџе', 'тафталице', 'taftalidze', 'taftalidje'] },
  { label: 'Кисела Вода', aliases: ['кисела вода', 'кисела', 'kisela voda', 'kisela'] },
  { label: 'Аеродром', aliases: ['аеродром', 'aerodrom'] },
  { label: 'Маџари', aliases: ['маџари', 'маџари', 'madzari', 'madzhari'] },
  { label: 'Гази Баба', aliases: ['гази баба', 'gazi baba'] },
  { label: 'Ѓорче Петров', aliases: ['ѓорче петров', 'горче петров', 'gjorce petrov', 'gorce petrov'] },
  { label: 'Сарај', aliases: ['сарај', 'saraj'] },
  { label: 'Чаир', aliases: ['чаир', 'cair', 'chair'] },
  { label: 'Бутел', aliases: ['бутел', 'butel'] },
  { label: 'Шуто Оризари', aliases: ['шуто оризари', 'shuto orizari'] },
  { label: 'Драчево', aliases: ['драчево', 'dracevo'] },
  { label: 'Црниче', aliases: ['црниче', 'crnice'] },
  { label: 'Ново Лисиче', aliases: ['ново лисиче', 'novo lisice'] },
  { label: 'Лисиче', aliases: ['лисиче', 'lisice'] },
  { label: 'Козле', aliases: ['козле', 'kozle'] },
  { label: 'Пролет', aliases: ['пролет', 'prolet'] },
  { label: 'Железара', aliases: ['железара', 'zelezara'] },
  { label: 'Автокоманда', aliases: ['автокоманда', 'avtokomanda'] },
  { label: 'Хиподром', aliases: ['хиподром', 'hipodrom'] },
  { label: 'Мичурин', aliases: ['мичурин', 'micurin'] },
  { label: 'Острово', aliases: ['острово', 'ostrovo'] },
];

export function detectAreaClass(text: string): string | undefined {
  const folded = ` ${canonicalFold(text)} `;
  for (const area of KNOWN_AREAS) {
    for (const alias of area.aliases) {
      const key = canonicalFold(alias);
      if (key && folded.includes(` ${key} `)) return area.label;
    }
  }
  return undefined;
}

export function detectPlaceClass(text: string): string | undefined {
  const rawCyr = normalizeMc(text).toLowerCase();
  const rawLat = text.toLowerCase();
  if (/католичк|католик|католицк/.test(rawCyr) || /catholic|katolich|katolick/.test(rawLat)) return 'Католичка';
  const raw = normalizeMc(text);
  const m = /(?:кај|близу|до|во близина на|near|close to|next to)\s+([\p{L}][\p{L}\s]{2,40})/iu.exec(raw);
  if (!m) return undefined;
  return m[1]!.replace(/(?:реонот|region|area)\b.*/iu, '').trim();
}

// ── CLASS 14/16: PROPERTY-MATCH + PLACE-STOCK ───────────────────────────────
export type PropertyTypeKey = 'house' | 'flat' | 'studio' | 'business' | 'plac';

export interface PropertyMatchResolution {
  type?: PropertyTypeKey;
  area?: string;
  placeQuery?: string;
  recall: boolean;
  availability: boolean;
  info: boolean;
  specific: boolean;        // names one property / one kind at a place
  forms: string[];
  matched: string[];
}

function foldBoth(text: string): string {
  return `${normalizeMc(text).toLowerCase()} ${canonicalFold(text)}`;
}

function typeFromVariant(variant: string): PropertyTypeKey | undefined {
  const raw = variant.toLowerCase();
  const folded = canonicalFold(variant);
  const both = `${raw} ${folded}`;
  if (/гарсоњер|студио|garsonjer|studio/.test(both)) return 'studio';
  if (/деловен|дуќан|dukjan|business|office|local/.test(both)) return 'business';
  if (/плац|plac|land/.test(both)) return 'plac';
  if (/куќ|кука|kukj|house|home/.test(both)) return 'house';
  if (/стан|stan|apartment|flat/.test(both)) return 'flat';
  return undefined;
}

function typeFromText(text: string): PropertyTypeKey | undefined {
  const raw = normalizeMc(text).toLowerCase();
  const folded = canonicalFold(text);
  const latin = text.toLowerCase();
  const has = (re: RegExp): boolean => re.test(raw) || re.test(folded) || re.test(latin);
  const house = has(/(?:^|\s)(?:куќ\p{L}*|кука\p{L}*|kukj\p{L}*|kuka\p{L}*|house|houses|home)(?:\s|$)/u);
  const flat = has(/(?:^|\s)(?:стан\p{L}*|stan\p{L}*|apartment\p{L}*|flat\p{L}*)(?:\s|$)/u);
  const studio = has(/(?:^|\s)(?:гарсоњер\p{L}*|garsonjer\p{L}*|studio)(?:\s|$)/u);
  const business = has(/(?:^|\s)(?:деловен|деловно|дуќан\p{L}*|dukjan\p{L}*|business|office)(?:\s|$)/u);
  const plac = has(/(?:^|\s)(?:плац\p{L}*|plac\p{L}*|land)(?:\s|$)/u);
  if (studio) return 'studio';
  if (business) return 'business';
  if (plac) return 'plac';
  if (house && !flat) return 'house';
  if (flat && !house) return 'flat';
  return undefined;
}

export function parsePropertyMatchClass(text: string): PropertyMatchResolution | undefined {
  const hits = matchAllClassForms(text, 'property-match');
  // A class row must carry a real class form. The old loose "кажи ми"/"што има"
  // fallback matched inside «покажи ми ги» and «што имате во понуда» and stole
  // the promised-set and discovery lanes; production phrases outside the class
  // lexicon keep their existing lanes.
  if (hits.length === 0) return undefined;
  const forms = [...new Set(hits.map(h => h.form))];
  const recall = forms.includes('previous_ref');
  const availabilityMatches = forms.includes('availability');
  const infoMatches = forms.includes('info');
  // The specific property referent wins over a generic union ("стан или куќа"):
  // the recall clause names ONE type, and that type is the filter.
  const recallHits = hits.filter(h => h.form === 'previous_ref' || h.form === 'type_region');
  const recallType = recallHits.map(h => typeFromVariant(h.variant)).find(Boolean) ?? typeFromText(text);
  const typeHits = hits.filter(h => h.form === 'type');
  const explicitTypes = new Set(typeHits.map(h => typeFromVariant(h.variant)).filter(Boolean));
  const unionText = /(?:стан\s*(?:или|ili)\s*куќ|куќ\w*\s*(?:или|ili)\s*стан|flat\s+or\s+house|house\s+or\s+apartment|apartment\s+or\s+house)/iu.test(text);
  let type: PropertyTypeKey | undefined;
  if (recallType) type = recallType;
  else if (explicitTypes.size === 1) type = [...explicitTypes][0];
  else if (!unionText && explicitTypes.size > 1) type = typeFromText(text);
  else type = undefined;
  // For a union with no recall clause the type stays open (the funnel serves
  // both residential kinds); a recall clause has already chosen above.
  // The matched class variant is itself a script/space-canonical phrase; a
  // fused or Latinized variant («houseinCentar», «kukjakajKatolichka») has no
  // word boundary for the region reader, so read the region off the variant
  // too (the class-table spacing/transliteration rows).
  const hitText = hits.map(h => h.variant).join(' ');
  const area = detectAreaClass(text) ?? detectAreaClass(hitText);
  const placeQuery = detectPlaceClass(text) ?? detectPlaceClass(hitText);
  const classSpecific = forms.includes('type_region') || forms.includes('previous_ref');
  const specific = classSpecific || availabilityMatches || infoMatches;
  if (!type && !availabilityMatches && !infoMatches) return undefined;
  return {
    type, area, placeQuery, recall,
    availability: availabilityMatches,
    info: infoMatches,
    specific,
    forms,
    matched: hits.map(h => h.variant),
  };
}

export function parsePlaceStockClass(text: string): { availability: boolean; info: boolean; matched: boolean; forms: string[] } {
  const hits = matchAllClassForms(text, 'place-stock');
  const forms = [...new Set(hits.map(h => h.form))];
  const availability = forms.includes('availability');
  const info = forms.includes('info');
  return { availability, info, matched: hits.length > 0, forms };
}

// ── CLASS 15: LIST-SORT ──────────────────────────────────────────────────────
export interface ListSortResolution {
  key: 'price' | 'sqm' | 'rate';
  dir: 'asc' | 'desc';
  form: string;
  variant: string;
  canonical: string;
}

export function resolveListSortClass(text: string): ListSortResolution | undefined {
  const hit = matchClassVariant(text, 'list-sort');
  if (!hit) return undefined;
  const [hitKeyPart, dirPart] = hit.form.split('_') as [string, string];
  const hitKey: ListSortResolution['key'] = hitKeyPart === 'sqm' ? 'sqm' : hitKeyPart === 'rate' ? 'rate' : 'price';
  // THE SORT KEY IN THE SENTENCE WINS OVER A BARE DIRECTION WORD: «sort by
  // square metres ascending» carries the generic English «ascending» (a
  // price_asc variant) and the square-metre key; the key decides sqm_asc.
  const folded = canonicalFold(text);
  const hasRate = /(?:price\s*per\s*square|per\s*square\s*met\p{L}*|цена\s*за\s*квадрат|по\s*цена\s*за\s*квадрат|нај(?:скап|ефтин)\s*квадрат|naj(?:skap|eftin)\s*kvadrat|cena\s*za\s*kvadrat|cenata?\s*po\s*kvadrat|rate\b)/iu.test(text)
    || /(?:pricepersquare|perquadrat|cenazakvadrat|поценазаквадрат|najsk?apkvadrat|najeftinkvadrat)/u.test(folded.replace(/\s+/g, ''));
  const hasSqm = /(?:square\s*met\p{L}*|sqm|m2|m²|size|квадрат\p{L}*|квадратура)/iu.test(text)
    || /(?:squaremet|kvadrat|sqm)/u.test(folded.replace(/\s+/g, ''));
  const key: ListSortResolution['key'] = hitKey !== 'price'
    ? hitKey : hasRate ? 'rate' : hasSqm ? 'sqm' : 'price';
  const dir: ListSortResolution['dir'] = dirPart === 'desc' ? 'desc' : 'asc';
  return {
    key, dir, form: `${key}_${dir}`, variant: hit.variant,
    canonical: dir === 'asc' ? 'од најевтино до најскапо' : 'од најскапо до најевтино',
  };
}

export function sortRowsByListKey<T extends { price?: number; sqm?: number }>(
  rows: T[], key: ListSortResolution['key'], dir: ListSortResolution['dir'],
): T[] {
  const value = (r: T): number => {
    if (key === 'sqm') return r.sqm ?? Number.POSITIVE_INFINITY;
    if (key === 'rate') {
      if (r.price === undefined || !r.sqm) return Number.POSITIVE_INFINITY;
      return r.price / r.sqm;
    }
    return r.price ?? Number.POSITIVE_INFINITY;
  };
  return [...rows].sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    if (av === bv) return 0;
    const cmp = av - bv;
    return dir === 'asc' ? cmp : -cmp;
  });
}
