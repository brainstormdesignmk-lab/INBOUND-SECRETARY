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
import { CLASS_DEFS, numeralSize, type ClassDef } from './variantGrammar';
import { canonicalFold, compactFold, matchVariantPhrase, tokensOf, tokenMatches, editDistanceAtMost1 } from './variants';
import { normalizeMc, foldKnownTypos } from './normalize';
import { stripNegatedCategoryWords } from './lexicon/property';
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

/** A numeral WORD and its DIGIT spelling are one class token (the typo
 *  generator's `numeral` rule turns «две»→«2», «two»→«2»): a class variant
 *  written with words must match the digit row of the class table and back. */
function classTokenMatches(typed: string, expected: string): boolean {
  if (tokenMatches(typed, expected)) return true;
  // Transliteration-neutral џ: the ambiguous Latin «dz» and the Cyrillic
  // дз/дж sequences land on the same sound (areaCriterion.ts uses the same
  // fold), so a generated translit_ambiguous row («мадзар») reaches «маџар».
  const zh = (s: string): string => s.replace(/дз|дж/gu, 'џ');
  if (zh(typed) !== typed || zh(expected) !== expected) {
    if (tokenMatches(zh(typed), zh(expected))) return true;
  }
  const a = numeralSize(typed);
  const b = numeralSize(expected);
  return a !== undefined && b !== undefined && a === b;
}

/** The class grammar's phrase match: the shared typo fold plus numeral
 *  word/digit equivalence, so every generated class-table row reaches the
 *  canonical variant regardless of the numeral's spelling. */
function classVariantMatches(text: string, variant: string): boolean {
  if (matchVariantPhrase(text, variant)) return true;
  const want = tokensOf(variant);
  const have = tokensOf(text);
  if (want.length === 0 || want.length > have.length) return false;
  for (let i = 0; i + want.length <= have.length; i++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) {
      if (!classTokenMatches(have[i + j]!, want[j]!)) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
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
        if (!classVariantMatches(text, variant)) continue;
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
        if (!classVariantMatches(text, variant)) continue;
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
  { label: 'Дебар Маало', aliases: ['дебар маало', 'debar maalo'] },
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
  // NEGATION STRIKES A TYPE NOUN: «STAN … NE GARSONJERI I KUKJI» names the
  // FLAT and refuses the other two. The class hits still matched the negated
  // nouns, so type extraction reads the negation-stripped text and drops any
  // type hit that occurs only in a negated span (the cheaper-restatement bug
  // that read «NE GARSONJERI I KUKJI» as a studio request).
  const cleanText = stripNegatedCategoryWords(text);
  // The specific property referent wins over a generic union ("стан или куќа"):
  // the recall clause names ONE type, and that type is the filter.
  const recallHits = hits.filter(h => h.form === 'previous_ref' || h.form === 'type_region');
  const recallType = recallHits.map(h => typeFromVariant(h.variant)).find(Boolean) ?? typeFromText(cleanText);
  const typeHits = hits.filter(h => h.form === 'type' && matchVariantPhrase(cleanText, h.variant));
  const explicitTypes = new Set(typeHits.map(h => typeFromVariant(h.variant)).filter(Boolean));
  const unionText = /(?:стан\s*(?:или|ili)\s*куќ|куќ\w*\s*(?:или|ili)\s*стан|flat\s+or\s+house|house\s+or\s+apartment|apartment\s+or\s+house)/iu.test(cleanText);
  let type: PropertyTypeKey | undefined;
  if (recallType) type = recallType;
  else if (explicitTypes.size === 1) type = [...explicitTypes][0];
  else if (!unionText && explicitTypes.size > 1) type = typeFromText(cleanText);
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

// ── CLASS 17: SERVED-ENTITY DEICTIC REFERENCE ───────────────────────────────
export interface ServedEntityDeicticResolution {
  form: 'deictic_location' | 'deictic_landmark' | 'deictic_alone';
  attribute: 'location' | 'landmark' | 'none';
  variant: string;
  matched: string[];
}

/** Match a deictic reference plus its optional location/landmark attribute.
 *  The class grammar is the whole family (scripts, languages, inflections,
 *  typo folds); the canonical variant is what the handler compares with the
 *  served property rows. */
export function parseServedEntityDeicticClass(text: string): ServedEntityDeicticResolution | undefined {
  const hits = matchAllClassForms(foldKnownTypos(text), 'served-entity-deictic');
  if (hits.length === 0) return undefined;
  const best = [...hits].sort((a, b) => tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  const form = best.form as ServedEntityDeicticResolution['form'];
  return {
    form,
    attribute: form === 'deictic_location' ? 'location' : form === 'deictic_landmark' ? 'landmark' : 'none',
    variant: best.variant,
    matched: hits.map(h => h.variant),
  };
}

// ── CLASS 18: LANDMARK-NAME RESOLUTION ──────────────────────────────────────
export interface LandmarkNameResolution {
  landmark: string;
  form: string;
  variant: string;
  script: 'Cyrillic' | 'Latin';
  language: 'Macedonian' | 'English';
}

/** Read the named landmark out of the matched canonical class variant. The
 *  variant is already script/space-canonical, so a fused or misspelled client
 *  sentence cannot leak punctuation into the map lookup. */
export function parseLandmarkNameClass(text: string): LandmarkNameResolution | undefined {
  const hit = matchClassVariant(foldKnownTypos(text), 'landmark-name');
  if (!hit) return undefined;
  const landmark = hit.variant
    .replace(/^(?:каде|кај|kade|kaj|where)\s*(?:се|se)?\s*(?:наоѓа|naogja|naodzja|located)?\s*(?:е|e|is)?\s*(?:тоа|toa|тој|toj|таа|taa|that|this)?\s*/iu, '')
    .trim();
  if (!landmark) return undefined;
  return { landmark, form: hit.form, variant: hit.variant, script: hit.script, language: hit.language };
}

// ── CLASS 19: ARITHMETIC COMPOUND REQUEST ───────────────────────────────────
export interface ArithmeticCompoundResolution {
  form: string;
  variant: string;
  matched: string[];
}

export function parseArithmeticCompoundClass(text: string): ArithmeticCompoundResolution | undefined {
  const hit = matchClassVariant(foldKnownTypos(text), 'arithmetic-compound');
  if (!hit) return undefined;
  return { form: hit.form, variant: hit.variant, matched: [hit.variant] };
}

// ── CLASS 20: DISCOVERY-CRITERION CHANGE ────────────────────────────────────
export interface DiscoveryChangeResolution {
  form: string;
  variant: string;
  matched: string[];
  house?: true;
  garsonjera?: true;
  bedrooms?: number;
  location?: string;
}

/** Parse a type + location criterion change from the class grammar's canonical
 *  variant. The lexical type/location vocabulary is the class table's own
 *  vocabulary, so every script/language/typo row reaches the same slots. */
export function parseDiscoveryChangeClass(text: string): DiscoveryChangeResolution | undefined {
  const hit = matchClassVariant(foldKnownTypos(text), 'discovery-change');
  if (!hit) return undefined;
  const raw = hit.variant.toLowerCase();
  const folded = canonicalFold(hit.variant);
  const both = `${raw} ${folded}`;
  const has = (re: RegExp): boolean => re.test(raw) || re.test(folded) || re.test(both);
  let house: true | undefined;
  let garsonjera: true | undefined;
  let bedrooms: number | undefined;
  if (has(/куќ|кука|kukj|kuka|house/u)) house = true;
  else if (has(/гарсоњер|garsonjer|студио|studio/u)) garsonjera = true;
  else if (has(/трособен|trosoben|three[\s-]*bedroom|3[\s-]*bedroom/u)) bedrooms = 3;
  else if (has(/двособен|dvosoben|two[\s-]*bedroom|2[\s-]*bedroom/u)) bedrooms = 2;
  if (!house && !garsonjera && bedrooms === undefined) return undefined;
  const location = detectAreaClass(hit.variant) ?? detectAreaClass(text);
  if (!location) return undefined;
  return {
    form: hit.form,
    variant: hit.variant,
    matched: [hit.variant],
    ...(house ? { house: true } : {}),
    ...(garsonjera ? { garsonjera: true } : {}),
    ...(bedrooms !== undefined ? { bedrooms } : {}),
    location,
  };
}

// ── CLASSES 21–24: FIND-THE-HOUSE / RENT-NOT-FEE / DISCOVERY-VS-HELPFUL /
// SITE-LISTING ───────────────────────────────────────────────────────────────
// The grammar is the structural form family (find-the-house, rent-not-fee,
// discovery-vs-helpful, site-listing) shared with the lexicon and typo builder.
// The parsers below only read the matched canonical variant and the client's
// own sentence; they never enumerate one phrasing at a time.
const FEE_VISIT_NOUN_RE =
  /(?:посет\p{L}*|poset\p{L}*|гледањ\p{L}*|gledanj\p{L}*|разглед\p{L}*|razgled\p{L}*|надомест\p{L}*|nadomest\p{L}*|такс\p{L}*|taks\p{L}*|провизи\p{L}*|provizi\p{L}*|комиси\p{L}*|komisi\p{L}*|влезниц\p{L}*|vleznic\p{L}*)/iu;

function feeVisitNounIn(text: string): boolean {
  return FEE_VISIT_NOUN_RE.test(text) || FEE_VISIT_NOUN_RE.test(normalizeMc(text));
}

function cleanPlaceQuery(raw: string): string | undefined {
  let s = raw.replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  s = s.split(/\s+(?:дали|dali|is|it|e|е|sakam|сакам|ama|ама)\s+/iu)[0]!.trim();
  const tokens = s.split(/\s+/u).filter(Boolean);
  const filler = /^(?:негде|negde|некаде|nekade|somewhere|around|now|сега|sada|дали|dali|is|it|e|е|available|slobodna|слободна|достапна|dostapna)$/iu;
  while (tokens.length > 0 && filler.test(tokens[tokens.length - 1]!)) tokens.pop();
  const out = tokens.join(' ').trim();
  return out.length >= 3 ? out : undefined;
}

function extractPlaceQuery(text: string): string | undefined {
  const re = /(?:^|[\s,])(?:кај|kaj|близу|blizu|покрај|pokraj|во\s*близина\s*на|во близина на|near|close\s*to|next\s*to|by)\s+([\p{L}][\p{L}\s.'-]{1,42})/giu;
  for (const source of [text, normalizeMc(text)]) {
    const matches = [...source.matchAll(re)];
    for (const m of matches) {
      const q = cleanPlaceQuery(m[1] ?? '');
      if (q) return q;
    }
  }
  return undefined;
}

export interface FindTheHouseResolution {
  form: string;
  variant: string;
  type?: PropertyTypeKey;
  area?: string;
  placeQuery?: string;
  cheap: boolean;
  siteListing: boolean;
  availability: boolean;
  recall: boolean;
  specific: boolean;
  service?: 'rent' | 'buy';
  matched: string[];
}

function findTextFlags(text: string, hits: ClassVariantHit[]): ObservableFlags {
  const variants = hits.map(h => h.variant).join(' ');
  const bothText = `${text} ${normalizeMc(text)} ${canonicalFold(text)}`;
  const bothHits = `${variants} ${normalizeMc(variants)} ${canonicalFold(variants)}`;
  const both = `${bothText} ${bothHits}`;
  return {
    cheap: /(?:ефтин\p{L}*|eftin\p{L}*|cheap\p{L}*)/iu.test(both),
    siteListing: /(?:сајт|sajt|сајтот|sajtot|website|web\s*site|\bsite\b|што\s+ја\s+видов|sto\s+ja\s+vidov|the\s+one\s+i\s+saw|the\s+house\s+i\s+saw|house\s+i\s+saw|listing\s+i\s+saw|што\s+го\s+видов)/iu.test(both),
    availability: /(?:слободн\p{L}*|slobodn\p{L}*|достапн\p{L}*|dostapn\p{L}*|available|still\s+for\s+rent|уште\s+се\s+издава|издава\s+ли|is\s+it\s+free|is\s+it\s+available|се\s+издава\s+уште)/iu.test(both),
    recall: /(?:имавте|имаше|imavte|imase|you\s+had|видов|vidov|i\s+saw|saw\s+the)/iu.test(both),
    service: /(?:изнајм|iznajm|rent|под\s+кирија|pod\s+kirija|наем|najam)/iu.test(both) ? 'rent'
      : /(?:купув|kupuv|buy|sale|продаж|prodaz)/iu.test(both) ? 'buy' : undefined,
  };
}

interface ObservableFlags {
  cheap: boolean;
  siteListing: boolean;
  availability: boolean;
  recall: boolean;
  service?: 'rent' | 'buy';
}

function placeQueryFor(text: string, hits: ClassVariantHit[], siteListing: boolean): string | undefined {
  if (siteListing) return undefined;
  const fromText = extractPlaceQuery(text);
  if (fromText) return fromText;
  for (const hit of hits) {
    const fromHit = extractPlaceQuery(hit.variant);
    if (fromHit) return fromHit;
  }
  return undefined;
}

function buildFindResolution(text: string, hits: ClassVariantHit[], siteListingOverride?: boolean): FindTheHouseResolution {
  const flags = findTextFlags(text, hits);
  const siteListing = siteListingOverride === true || flags.siteListing
    || hits.some(h => h.form === 'site_listing' || h.form === 'site_listing_availability');
  const forms = new Set(hits.map(h => h.form));
  const type = typeFromText(text) ?? (siteListing ? undefined : 'house');
  const area = detectAreaClass(text) ?? hits.map(h => detectAreaClass(h.variant)).find(Boolean);
  const placeQuery = placeQueryFor(text, hits, siteListing);
  const best = [...hits].sort((a, b) => tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  return {
    form: best.form,
    variant: best.variant,
    ...(type ? { type } : {}),
    ...(area ? { area } : {}),
    ...(placeQuery ? { placeQuery } : {}),
    ...(flags.service ? { service: flags.service } : {}),
    cheap: flags.cheap,
    siteListing,
    availability: flags.availability || siteListing,
    recall: flags.recall || forms.has('cheap_house_place') || forms.has('cheap_house_area'),
    specific: true,
    matched: [...new Set(hits.map(h => h.variant))],
  };
}

/** Class A/D: every lexical variant of the find-the-house grammar maps to one
 *  property reference (type + place/area + cheap criterion + site referent). */
export function parseFindTheHouseClass(text: string): FindTheHouseResolution | undefined {
  const hits = matchAllClassForms(foldKnownTypos(text), 'find-the-house');
  if (hits.length === 0) return undefined;
  return buildFindResolution(foldKnownTypos(text), hits);
}

/** Class D: a reference to the listing the client saw on the site (or in the
 *  previous conversation). The record lookup belongs to the handler. */
export function parseSiteListingClass(text: string): FindTheHouseResolution | undefined {
  const hits = matchAllClassForms(foldKnownTypos(text), 'site-listing');
  if (hits.length === 0) return undefined;
  return buildFindResolution(foldKnownTypos(text), hits, true);
}

// ── CLASS find-the-property-helpful (10:20–10:45 capture) ────────────────────
export interface FindPropertyHelpfulResolution {
  form: string;
  variant: string;
  area?: string;
  type?: PropertyTypeKey;
  bedrooms?: number;
  service?: 'rent' | 'buy';
  eb?: number;
  forgotNumber: boolean;
  matched: string[];
}

/** The place named after «во/vo/in» in the canonical class phrase. The phrase
 *  is already script/typo-canonical, so a misspelled client sentence lands on
 *  the clean place name; the resolver then matches the feed's own ad words. */
function helpfulAreaOf(variant: string): string | undefined {
  const clean = variant.replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const m = /(?:^|\s)(?:во|vo|in)\s+([\p{L}][\p{L}\s'-]{2,42})/iu.exec(clean);
  if (!m) return undefined;
  let phrase = m[1]!;
  phrase = phrase.replace(
    /\s+(?:што|sto|shto|го|go|ја|ja|беше|bese|е|e|is|was|for|за|za|на|na|со|so|и|i|или|ili|дали|dali|this|that|one|flat|apartment|стан|stan|куќа|kukja|house|продажба|prodazba|sale|изнајмување|iznajmuvanje|rent)\b.*$/iu,
    '',
  ).trim();
  return phrase.length >= 3 ? phrase : undefined;
}

function helpfulBedroomsOf(text: string): number | undefined {
  const hay = `${text.toLowerCase()} ${normalizeMc(text).toLowerCase()}`;
  if (/трособ|трисоб|trosob|trisob|three[\s-]*bedroom|3[\s-]*bedroom/u.test(hay)) return 3;
  if (/двособ|dvosob|two[\s-]*bedroom|2[\s-]*bedroom/u.test(hay)) return 2;
  if (/еднособ|ednosob|one[\s-]*bedroom|1[\s-]*bedroom/u.test(hay)) return 1;
  return undefined;
}

function helpfulEbOf(text: string): number | undefined {
  const m = /(?:евидентен\s+број|evidenten\s+broj|reference\s+number|\beb\b|е\.?б\.?)\s*[:#]?\s*(\d{1,5})/iu.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Class H: a specific-property reference (named area/type/rooms, forgotten
 *  reference number, sale-status follow-up, or the one-in-area deictic). The
 *  grammar is the class definition; this reader only extracts the criteria the
 *  resolver needs from the matched canonical variant and the client sentence. */
export function parseFindThePropertyHelpfulClass(text: string): FindPropertyHelpfulResolution | undefined {
  const folded = foldKnownTypos(text);
  const hits = matchAllClassForms(folded, 'find-the-property-helpful');
  if (hits.length === 0) return undefined;
  const best = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  const variants = hits.map(h => h.variant).join(' ');
  const area = helpfulAreaOf(best.variant) ?? hits.map(h => helpfulAreaOf(h.variant)).find(Boolean);
  const type = typeFromVariant(best.variant) ?? hits.map(h => typeFromVariant(h.variant)).find(Boolean);
  const bedrooms = helpfulBedroomsOf(best.variant) ?? hits.map(h => helpfulBedroomsOf(h.variant)).find(v => v !== undefined);
  const both = `${folded} ${normalizeMc(folded)} ${variants}`;
  const service = /(?:изнајм|iznajm|\brent\b|под\s+кирија|pod\s+kirija|наем|najam)/iu.test(both) ? 'rent'
    : /(?:купув|kupuv|\bbuy\b|sale|продаж|prodaz)/iu.test(both) ? 'buy' : undefined;
  const forgotNumber = hits.some(h => h.form === 'forgot_number')
    || /(?:евидентн\p{L}*\s+број|evident\p{L}*\s+broj|reference\s+number|бројчето|brojceto)[^.!?\n]{0,40}(?:не|ne|not|forgot|заборав)/iu.test(both)
    || /(?:не|ne|forgot|заборав|did\s+not)[^.!?\n]{0,40}(?:евидентн\p{L}*\s+број|evident\p{L}*\s+broj|reference\s+number|бројчето|brojceto)/iu.test(both);
  const eb = helpfulEbOf(folded);
  return {
    form: best.form,
    variant: best.variant,
    ...(area ? { area } : {}),
    ...(type ? { type } : {}),
    ...(bedrooms !== undefined ? { bedrooms } : {}),
    ...(service ? { service } : {}),
    ...(eb !== undefined ? { eb } : {}),
    forgotNumber,
    matched: [...new Set(hits.map(h => h.variant))],
  };
}

// ── CLASS prices-not-set-by-agency (10:45 capture) ───────────────────────────
export interface PricesNotSetByAgencyResolution {
  form: string;
  variant: string;
  matched: string[];
}

/** Class I: a negative evaluation of the property prices. Bare forms («скапи»,
 *  «скапо е», «expensive», «too expensive») only match when the WHOLE message
 *  is the bare evaluation — «ne se soglasuvam, skapo e» and a fee arithmetic
 *  sentence keep their own lanes. */
export function parsePricesNotSetByAgencyClass(text: string): PricesNotSetByAgencyResolution | undefined {
  const folded = foldKnownTypos(text);
  const hits = matchAllClassForms(folded, 'prices-not-set-by-agency');
  if (hits.length === 0) return undefined;
  const whole = compactFold(folded);
  const accepted = hits.filter(h =>
    h.form === 'bare_expensive' || h.form === 'english_bare_expensive'
      ? compactFold(h.variant) === whole
      : true);
  if (accepted.length === 0) return undefined;
  const best = [...accepted].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  return {
    form: best.form,
    variant: best.variant,
    matched: [...new Set(accepted.map(h => h.variant))],
  };
}

export interface DiscoveryVsHelpfulResolution {
  kind: 'specific' | 'general';
  form: string;
  variant: string;
  matched: string[];
  resolution?: FindTheHouseResolution;
}

/** Class C: separates a specific property reference from a general search.
 *  The general-search forms keep the discovery path; specific references
 *  return the find-the-house resolver's criteria. */
export function parseDiscoveryVsHelpfulClass(text: string): DiscoveryVsHelpfulResolution | undefined {
  const hits = matchAllClassForms(foldKnownTypos(text), 'discovery-vs-helpful');
  if (hits.length === 0) return undefined;
  const specific = hits.filter(h => h.form === 'specific_property_ref');
  if (specific.length > 0) {
    const best = [...specific].sort((a, b) => tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
    const resolution = parseFindTheHouseClass(text) ?? buildFindResolution(foldKnownTypos(text), specific);
    return { kind: 'specific', form: best.form, variant: best.variant, matched: hits.map(h => h.variant), resolution };
  }
  const best = [...hits].sort((a, b) => tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  return { kind: 'general', form: best.form, variant: best.variant, matched: hits.map(h => h.variant) };
}

export interface RentNotFeeResolution {
  form: string;
  variant: string;
  amount: number;
  matched: string[];
}

/** The rent grammars: a stated monthly rent is property money, not the
 *  viewing fee. The amount is read from the sentence (or the canonical
 *  variant when a typo changed only the surrounding words). */
export function parseRentNotFeeClass(text: string): RentNotFeeResolution | undefined {
  if (feeVisitNounIn(text)) return undefined;
  const folded = foldKnownTypos(text);
  const hits = matchAllClassForms(folded, 'rent-not-fee');
  if (hits.length === 0) return undefined;
  const best = [...hits].sort((a, b) => tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  const amountFrom = (s: string): number | undefined => {
    const m = /(?:^|[^\p{L}\p{N}])(\d[\d\s.,]*)\s*(?:e|е|eur|evr|evra|евра|евро|€)?(?![\p{L}\p{N}])/iu.exec(s);
    if (!m) return undefined;
    const n = Number(m[1]!.replace(/\s+/gu, '').replace(/,/gu, '.').replace(/\.(?=\d{3}(?:\D|$))/gu, ''));
    return Number.isFinite(n) && n >= 10 && n <= 100000 ? Math.round(n) : undefined;
  };
  const amount = amountFrom(text) ?? amountFrom(best.variant);
  if (amount === undefined) return undefined;
  return { form: best.form, variant: best.variant, amount, matched: hits.map(h => h.variant) };
}

/** Fee-ladder isolation predicate: true for a rent mention that carries no
 *  viewing-fee object. Every fee detector that might read the amount as its
 *  own (the bare-hesitation nag, the fee-traffic gate) consults this one. */
export function isRentMention(text: string): boolean {
  if (feeVisitNounIn(text)) return false;
  if (parseRentNotFeeClass(text)) return true;
  const both = `${text} ${normalizeMc(text)} ${canonicalFold(text)}`;
  const hasRent = /(?:кириј\p{L}*|kirij\p{L}*|кира|kira|наем|naem|рент|rent(?:al|ing)?|месечн\p{L}*|mesecn\w*|monthly)/iu.test(both);
  const hasAmount = /\d/u.test(text) || /\d/u.test(normalizeMc(text));
  return hasRent && hasAmount;
}

// ── CLASS E: THE LAST ONE ────────────────────────────────────────────────────
export interface TheLastOneResolution {
  kind: 'last' | 'rest' | 'all';
  form: string;
  variant: string;
  matched: string[];
}

export function parseTheLastOneClass(text: string): TheLastOneResolution | undefined {
  const raw = String(text ?? '');
  if (!raw.trim()) return undefined;
  // A real site-listing referent keeps its own lane (Class D). Bare «site» is
  // the Latin transliteration of «сите» and stays with this class.
  if (/(?:сајт|sajt|website|on\s+your\s+site|на\s+сајт|from\s+your\s+site|the\s+site)/iu.test(raw)) return undefined;
  const folded = foldKnownTypos(raw);
  const hits = matchAllClassForms(folded, 'the-last-one');
  if (hits.length === 0) return undefined;
  const norm = normalizeMc(folded).toLowerCase();
  // A storey question and «last time» are not stock asks.
  if (/(?<![\p{L}\p{N}])(?:спрат|кат)(?:от|а|ови|овите|че|чето|чиња|ната)?(?![\p{L}\p{N}])/u.test(norm)) return undefined;
  if (/(?<![\p{L}\p{N}])(?:floor|storey|story)(?![\p{L}\p{N}])/iu.test(raw)) return undefined;
  if (/(?<![\p{L}\p{N}])(?:последн\p{L}*\s+пат)(?![\p{L}\p{N}])/u.test(norm)
    || /(?<![\p{L}\p{N}])(?:last\s+time)(?![\p{L}\p{N}])/iu.test(raw)) return undefined;
  // «НА СИТЕ» after a rate list is the per-m² all-served marker (Class F/4).
  if (/(?<![\p{L}\p{N}])(?:на|na)\s+(?:сите|site)(?![\p{L}\p{N}])/u.test(norm)) return undefined;
  // Locative «на последниот» without a show/give verb is the top-floor
  // elliptical reply, not a stock ask.
  if (/(?<![\p{L}\p{N}])на\s+последниот(?![\p{L}\p{N}])/u.test(norm)
    && !/(?:покажи|дај|кажи|опиши|pokazi|daj|kazi|opisi|show|give|tell|describe)/iu.test(folded)) return undefined;
  const best = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  const kind: TheLastOneResolution['kind'] = best.form === 'rest' ? 'rest' : best.form === 'all' ? 'all' : 'last';
  return { kind, form: best.form, variant: best.variant, matched: hits.map(h => h.variant) };
}

// ── CLASS F: PRICE-PER-M² LIST ───────────────────────────────────────────────
export interface PricePerM2ListResolution {
  form: string;
  variant: string;
  matched: string[];
}

export function parsePricePerM2ListClass(text: string): PricePerM2ListResolution | undefined {
  const raw = String(text ?? '');
  if (!raw.trim()) return undefined;
  // An explicitly named flat/EB keeps the direct rate lane.
  if (/(?:ЕБ|EB|Евидентен\s+број)\s*\d{1,5}/iu.test(raw)) return undefined;
  const folded = foldKnownTypos(raw);
  const hits = matchAllClassForms(folded, 'price-per-m2-list');
  if (hits.length === 0) return undefined;
  const best = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  return { form: best.form, variant: best.variant, matched: hits.map(h => h.variant) };
}

// ── OFFERED FOLLOW-UP: THE OFFER THE PREVIOUS REPLY MADE ────────────────────
export interface OfferedFollowUpResolution {
  kind: 'accept' | 'named';
  form: string;
  variant: string;
  matched: string[];
}

function offeredSpanMatches(span: string, variant: string): boolean {
  if (matchVariantPhrase(span, variant)) return true;
  const want = tokensOf(variant);
  const have = tokensOf(span);
  if (want.length === have.length && want.every((w, i) => classTokenMatches(have[i]!, w))) return true;
  // Fused spacing folds across word boundaries (canonicalFold's vowel-в drop
  // fires on «го»+«видов» -> «гоидов» but not on the spaced variant). Compare
  // the fused canonical keys with both sides stripped before folding.
  const haveCompact = have.join('');
  const wantCompact = compactFold(variant.replace(/\s+/gu, ''));
  if (haveCompact.length < 4 || wantCompact.length < 4) return false;
  if (haveCompact === wantCompact) return true;
  return Math.abs(haveCompact.length - wantCompact.length) <= 1
    && editDistanceAtMost1(haveCompact, wantCompact);
}

/** Whole-message coverage: a bare acceptance or a named follow-up is the
 *  message, not a word inside an unrelated request («тој», «да»). Fused
 *  spacing (one token) and numeral/digit equivalence are read through the same
 *  class fold as the generated table. */
function offeredFollowUpCovers(text: string, variants: string[]): boolean {
  const tokens = tokensOf(text);
  if (tokens.length === 0) return false;
  const memo = new Map<number, boolean>();
  const can = (start: number): boolean => {
    if (start >= tokens.length) return true;
    const cached = memo.get(start);
    if (cached !== undefined) return cached;
    let ok = false;
    for (const variant of variants) {
      const want = tokensOf(variant);
      const spans = new Set<number>([1]);
      if (want.length > 0) spans.add(want.length);
      for (const len of spans) {
        if (start + len > tokens.length) continue;
        const span = tokens.slice(start, start + len).join(' ');
        if (offeredSpanMatches(span, variant) && can(start + len)) { ok = true; break; }
      }
      if (ok) break;
    }
    memo.set(start, ok);
    return ok;
  };
  return can(0);
}

export function parseOfferedFollowUpClass(text: string): OfferedFollowUpResolution | undefined {
  const raw = String(text ?? '');
  if (!raw.trim()) return undefined;
  const folded = foldClassTypos(raw);
  const hits = matchAllClassForms(folded, 'offered-follow-up');
  if (hits.length === 0) {
    // A fused spacing row collapses the whole phrase into one token; read it
    // against the no-space canonical key of each variant so a fused ×
    // misspelling row (e.g. «тојшроговидов») reaches the same class.
    const haveCompact = tokensOf(folded).join('');
    const def = CLASS_DEFS['offered-follow-up'];
    if (!def || haveCompact.length < 4) return undefined;
    for (const bucket of BUCKETS) {
      for (const form of def.structural_forms) {
        for (const variant of def.lexical[bucket][form] ?? []) {
          const wantCompact = compactFold(variant.replace(/\s+/gu, ''));
          if (wantCompact.length < 4) continue;
          if (haveCompact === wantCompact
            || (Math.abs(haveCompact.length - wantCompact.length) <= 1
              && editDistanceAtMost1(haveCompact, wantCompact))) {
            hits.push({
              form, variant, bucket,
              script: scriptOf(variant),
              language: bucket === 'english' ? 'English' : 'Macedonian',
            });
          }
        }
      }
    }
  }
  if (hits.length === 0) return undefined;
  if (!offeredFollowUpCovers(folded, hits.map(h => h.variant))) return undefined;
  const best = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  return {
    kind: best.form === 'accept_bare' ? 'accept' : 'named',
    form: best.form,
    variant: best.variant,
    matched: hits.map(h => h.variant),
  };
}

// ── CLASS G: REGION AS FILTER ────────────────────────────────────────────────
export interface RegionFilterResolution {
  names: string[];
  form: string;
  variant: string;
  matched: string[];
}

const REGION_FILLER_CANON = new Set([
  'реон', 'реонот', 'реони', 'регион', 'региони', 'ми', 'ни', 'му', 'е',
  'интересен', 'интересна', 'интересно', 'интересни', 'mi', 'ni', 'mu', 'e',
  'interesen', 'interesna', 'interesno', 'interesni', 'region', 'regions',
  'is', 'are', 'interesting', 'in', 'the', 'a', 'an', 'во', 'на',
].flatMap(s => tokensOf(s)).filter(Boolean));

const REGION_LEAD = new Set([
  'околу', 'около', 'okolu', 'okolo', 'around', 'near', 'близу', 'близо', 'blizu', 'blizo',
  'на', 'na', 'on', 'во', 'vo', 'in', 'реонот', 'реони', 'region', 'regions', 'reonot', 'reoni',
  'крај', 'kaj', 'кај', 'до', 'do', 'тука', 'tuka', 'the', 'a', 'an',
]);
const REGION_TAIL = new Set([
  'реонот', 'реони', 'reonot', 'reoni', 'region', 'regions', 'ми', 'mi', 'ни', 'ni', 'е', 'e',
  'интересен', 'interesen', 'интересна', 'interesna', 'интересно', 'interesno', 'интересни', 'interesni',
  'is', 'are', 'interesting', 'the',
]);

function canonicalRegionName(name: string): string {
  const trimmed = name.trim().replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
  const oneToken = /^[^\s]+$/u.test(trimmed);
  if (oneToken) {
    if (/^(?:бун.?ак|bun.?ak)/iu.test(trimmed)) return 'Буњаковец';
    if (/^(?:рузвелт|ruzvelt|roosevelt)/iu.test(trimmed)) return 'Рузвелтова';
    if (/^(?:ленин|lenin)/iu.test(trimmed)) return 'Ленинова';
  }
  return trimmed;
}

function cleanRegionNames(source: string): string[] {
  let work = source.toLowerCase();
  work = work.replace(/(?:(?:реон(?:от|и)?|reon(?:ot|i)?)\s+)?(?:ми|ни|му|mi|ni|mu)\s+(?:е|e)\s+(?:интерес(?:ен|на|но|ни)|interesen|interesna|interesno|interesni)|(?:(?:the\s+)?regions?\s+(?:is|are)\s+interesting)/giu, ' ');
  const pieces = work.split(/\s+(?:или|ili|or|and|i|и)\s+|[;,/]+/gu);
  const out: string[] = [];
  for (const piece of pieces) {
    const words = piece.split(/\s+/u).map(w => w.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '')).filter(Boolean);
    while (words.length && REGION_LEAD.has(words[0]!.toLowerCase())) words.shift();
    while (words.length && REGION_TAIL.has(words[words.length - 1]!.toLowerCase())) words.pop();
    const joined = words.join(' ').trim();
    if (!joined) continue;
    const name = canonicalRegionName(joined);
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

export function parseRegionFilterClass(text: string): RegionFilterResolution | undefined {
  const raw = String(text ?? '');
  if (!raw.trim()) return undefined;
  const folded = foldKnownTypos(raw);
  const hits = matchAllClassForms(folded, 'region-filter');
  if (hits.length > 0) {
    const best = [...hits].sort((a, b) =>
      tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
    const rawTokens = tokensOf(folded);
    const varTokens = tokensOf(best.variant);
    const rawCompact = rawTokens.join('');
    const varCompact = varTokens.join('');
    const fused = rawTokens.length === 1
      || (Math.abs(rawCompact.length - varCompact.length) <= 1 && editDistanceAtMost1(rawCompact, varCompact));
    if (!fused && rawTokens.length !== varTokens.length) {
      const extra = rawTokens.filter(t =>
        !varTokens.some(v => tokenMatches(t, v))
        && !REGION_FILLER_CANON.has(t)
        && ![...REGION_FILLER_CANON].some(f => tokenMatches(t, f)));
      if (extra.length > 0) return undefined;
    }
    const names = cleanRegionNames(best.variant);
    if (names.length === 0) return undefined;
    return { names, form: best.form, variant: best.variant, matched: hits.map(h => h.variant) };
  }
  // A generic around/near phrase is still read through the same place-type
  // gate in the handler; landmarks/malls/churches make the handler stand down.
  const at = raw.toLowerCase().search(/(?:околу|около|okolu|okolo|близу|близо|blizu|blizo|around|near)/u);
  if (at < 0) return undefined;
  const before = raw.slice(0, at).trim();
  if (before) {
    // A generic around/near phrase must be the message itself (or follow only
    // harmless fillers). «add them those near Prashka» is a list-append
    // request, not a region-filter sentence.
    const words = before.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const allowed = new Set([
      'тука', 'tuka', 'и', 'i', 'или', 'ili', 'само', 'samo', 'ве', 'молам', 'molam', 'molim',
      'please', 'the', 'a', 'an',
    ]);
    if (!words.every(w => allowed.has(w))) return undefined;
  }
  const tail = raw.slice(at).trim();
  if (!tail) return undefined;
  const names = cleanRegionNames(tail);
  if (names.length === 0) return undefined;
  // A generic multi-word piece that carries a known region plus an extra
  // non-filler token («Буњаковец Пазарчето») is not a pure region filter.
  for (const n of names) {
    if (/\s/u.test(n) && /(?:бун.?ак|bun.?ak|рузвелт|ruzvelt|roosevelt|ленин|lenin)/iu.test(n)) return undefined;
  }
  return { names, form: 'generic_around', variant: tail, matched: [] };
}

/** Deep typo fold for the class tables: foldKnownTypos() is whole-token, but
 *  the generated spacing rows fuse «шро» inside a single token
 *  («шроесонего», «тојшроговидов»). The shared fold stays word-level; the
 *  class reader lifts the same canonical letters inside fused tokens so a
 *  fused × misspelling row reaches its canonical variant. */
function foldClassTypos(text: string): string {
  return foldKnownTypos(text)
    .replace(/шро/giu, m => (m === 'ШРО' ? 'ШТО' : m === 'Шро' ? 'Што' : 'што'))
    .replace(/сро/giu, m => (m === 'СРО' ? 'СТО' : m === 'Сро' ? 'Сто' : 'сто'))
    .replace(/shro/giu, 'shto')
    .replace(/sro/giu, 'sto');
}

/** CLASS O — sold or withdrawn status question (operator brief 2026-12-23):
 *  the generated class and the earlier unavailable-follow-up class share one
 *  reader, so both tables stay accepted. */
export function parseSoldOrWithdrawn(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(text);
  return matchClassVariant(folded, 'sold-or-withdrawn')
    ?? matchClassVariant(folded, 'unavailable-followup');
}

/** Missing/taken property follow-up class resolver (operator brief
 *  2026-12-22). The grammar lives in variantGrammar.ts; the generated
 *  lexicon/typo table covers every script, language and typo shape. */
export function parseUnavailableFollowup(text: string): ClassVariantHit | undefined {
  return parseSoldOrWithdrawn(text);
}

/** CLASS P — named entity included (operator brief 2026-12-23). A property
 *  named by bare EB, marker, definite/ordinal, pair, deictic-seen,
 *  correction-reminder or pronoun+EB resolves into a structured set the
 *  handler acts on. The generated class table is matched through the one
 *  fold; the anchored structural reader below covers arbitrary EB numbers. */
export interface NamedEntityClassResolution {
  form: 'bare_eb' | 'eb_marker' | 'definite_eb' | 'pair_eb' | 'deictic_seen' | 'correction_reminder' | 'pronoun_plus_eb';
  variant?: string;
  ebs: number[];
  needsReferent: boolean;
  deictic: boolean;
  matched: string[];
}

function namedNumbers(text: string): number[] {
  return [...new Set([...text.matchAll(/\d{1,5}/gu)].map(m => Number(m[0]))
    .filter(n => Number.isInteger(n) && n >= 10 && n <= 9999))];
}

/** Whole-message coverage: a named-entity row is the message itself (optionally
 *  with the captured «па види да» lead-in), never a substring of a larger
 *  sentence (so «заинтересиран сум за евидентен број 66» and «ZAKAZI ZA NEGO I
 *  ZA 78» keep their own lanes). */
function namedCoverage(text: string, variant: string): boolean {
  const have = compactFold(text);
  const want = compactFold(variant);
  if (!have || !want) return false;
  if (have === want) return true;
  if (have.endsWith(want)) {
    const prefix = have.slice(0, have.length - want.length);
    if (prefix === 'павидида' || prefix === 'павиди') return true;
  }
  return Math.abs(have.length - want.length) <= 1 && editDistanceAtMost1(have, want);
}

function dynamicNamedEntity(text: string): NamedEntityClassResolution | undefined {
  const folded = foldClassTypos(text);
  const raw = folded.toLowerCase().replace(/\s+/gu, ' ').trim();
  const nm = normalizeMc(folded).toLowerCase().replace(/\s+/gu, ' ').trim();
  const sources = [raw, nm];
  const strip = (s: string): string => s.replace(/[?!.]+$/u, '').trim();
  for (const source of sources) {
    const s = strip(source);
    if (!s) continue;
    let m: RegExpExecArray | null;
    if ((m = /^(\d{1,5})$/u.exec(s)) && Number(m[1]) >= 10) {
      return { form: 'bare_eb', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^(?:евидентен(?:\s+(?:број|бр\.?))?|ев\.?|еб\.?|број|бр\.?|шифра|сифра|evidenten(?:\s+(?:broj|br\.?))?|ev\.?|eb\.?|broj|br\.?|sifra|number|listing|unit|property)\s+(\d{1,5})$/u.exec(s))
      || (m = /^(?:евидентен(?:\s+(?:број|бр\.?))?|ев\.?|еб\.?|број|бр\.?|шифра|сифра)\s*(\d{1,5})$/u.exec(s))) {
      if (Number(m[1]) >= 10) return { form: 'eb_marker', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^(\d{1,5})\s*[-–]?\s*(?:от|ot|та|ta|тиот|tiot)$/u.exec(s))
      && Number(m[1]) >= 10) {
      return { form: 'definite_eb', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^(?:тој|toj|таа|taa|оној|onoj|the|that|flat)\s+(?:one\s+)?(\d{1,5})$/u.exec(s))
      && Number(m[1]) >= 10) {
      return { form: 'definite_eb', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^(?:за\s+|za\s+)?(\d{1,5})\s*(?:,|\/|и|i|and|&)\s*(?:за\s+|za\s+)?(\d{1,5})$/u.exec(s))) {
      const ebs = [Number(m[1]), Number(m[2])].filter(n => n >= 10);
      if (ebs.length === 2) return { form: 'pair_eb', ebs, needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^(?:па\s+види\s+да\s+|pa\s+vidi\s+da\s+)?(?:за\s+|za\s+|for\s+)?(?:него|неа|nego|nea|it|him|her)\s*(?:и|i|and|&)\s*(?:за\s+|za\s+|for\s+)?(\d{1,5})$/u.exec(s))
      && Number(m[1]) >= 10) {
      return { form: 'pronoun_plus_eb', ebs: [Number(m[1])], needsReferent: true, deictic: false, matched: [] };
    }
    if ((m = /^(\d{1,5})\s+(?:не\s+е\s+земен[а]?\s+(?:во\s+)?предвид|is\s+not\s+taken\s+in(?:to)?\s+consideration|wasn'?t\s+taken\s+into\s+consideration|not\s+taken\s+in(?:to)?\s+consideration)$/u.exec(s))
      && Number(m[1]) >= 10) {
      return { form: 'correction_reminder', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^не\s+си\s+го\s+зел[а]?\s+(\d{1,5})\s+предвид$/u.exec(s))
      && Number(m[1]) >= 10) {
      return { form: 'correction_reminder', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if ((m = /^you\s+did\s+not\s+take\s+(\d{1,5})\s+into\s+consideration$/u.exec(s))
      && Number(m[1]) >= 10) {
      return { form: 'correction_reminder', ebs: [Number(m[1])], needsReferent: false, deictic: false, matched: [] };
    }
    if (/^(?:(?:тој|toj|таа|taa|онаа|onaa|станов|stanov|оној|onoj)\s+(?:што|sto|shto|шро|shro|sro)\s+(?:го|ja|go|ја)\s+(?:видов|vidov)|(?:the|that)\s+(?:one|flat)\s+i\s+saw)$/u.test(s)) {
      return { form: 'deictic_seen', ebs: [], needsReferent: false, deictic: true, matched: [] };
    }
  }
  return undefined;
}

export function parseNamedEntityClass(text: string): NamedEntityClassResolution | undefined {
  const folded = foldClassTypos(text);
  const hits = matchAllClassForms(folded, 'named-entity')
    .filter(h => namedCoverage(folded, h.variant));
  if (hits.length > 0) {
    const best = [...hits].sort((a, b) =>
      tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
    const form = best.form as NamedEntityClassResolution['form'];
    let ebs = form === 'deictic_seen' ? [] : namedNumbers(folded);
    if (ebs.length === 0 && form !== 'deictic_seen') ebs = namedNumbers(best.variant);
    return {
      form,
      variant: best.variant,
      ebs,
      needsReferent: form === 'pronoun_plus_eb',
      deictic: form === 'deictic_seen',
      matched: hits.map(h => h.variant),
    };
  }
  return dynamicNamedEntity(text);
}

/** Batch 2026-12-22 (Classes H–N): one class-grammar reader per class. Every
 *  reader folds the observed typos first (дбе→две, бо→во, …), then matches the
 *  canonical lexical forms through the shared script/language fold. */
export function parsePlatzAreaClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'platz-area');
}
export function parseDbeToldYouClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'dbe-told-you');
}
export function parsePlaceRingHouseClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'place-ring-house');
}
export function parseWhichNeighborhoodClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'which-neighborhood');
}
export function parseNeighborhoodSearchClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'neighborhood-search');
}
export function parseMoreExpensiveClass(text: string): ClassVariantHit | undefined {
  const folded = foldKnownTypos(text);
  const hit = matchClassVariant(folded, 'more-expensive');
  if (!hit) return undefined;
  // SINGLE-TOKEN VARIANTS ARE EXACT CANONICAL TOKENS (the Class M sibling
  // cases): the shared fuzzy matcher tolerates one edit on tokens of length 4+,
  // which let «поскапа» / «поскапи» (a comparison about the clean/market price)
  // ride the «поскапо» price-extension class and serve pricier cards instead of
  // answering the question. Multi-token phrases keep the fuzzy matcher.
  const vTokens = tokensOf(hit.variant);
  if (vTokens.length === 1) {
    const wanted = vTokens[0]!;
    if (!new Set(tokensOf(folded)).has(wanted)) return undefined;
  }
  return hit;
}
export function parseTerminalEchoClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(text, 'terminal-echo');
}

