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
import { canonicalFold, compactFold, fusedFold, matchVariantPhrase, tokensOf, tokenMatches, editDistanceAtMost1 } from './variants';
import { normalizeMc, foldKnownTypos } from './normalize';
import { stripNegatedCategoryWords, propertyCategoriesIn, detectCategoryTypo } from './lexicon/property';
import {
  parseVisitDateTime, formatTimeOnly, extractDayWord, formatVisitDate, formatDateOnly,
  weekdayName, hasClockHint, calendarDateMatch, resolveCalendarDateMatch, visitClockHour,
  mergeVisitTerm,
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

/** Whole-message token view for the productive structural readers: `lat` is
 *  the folded text as typed (lowercase, letters/digits only), `cyr` is the
 *  Macedonian canonical (Latin translit → Cyrillic, so both scripts share one
 *  grammar). A structural reader accepts ONLY when every token is in its
 *  small function/content vocabulary — an extra unrelated word never matches. */
function structView(folded: string): { lat: string; cyr: string; latToks: string[]; cyrToks: string[] } {
  const clean = (s: string): string => s.toLowerCase().replace(/[’']/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const lat = clean(folded);
  const cyr = clean(normalizeMc(folded));
  return { lat, cyr, latToks: lat ? lat.split(' ') : [], cyrToks: cyr ? cyr.split(' ') : [] };
}

function allTokensIn(toks: string[], allowed: Set<string>): boolean {
  return toks.length > 0 && toks.every(t => allowed.has(t));
}

function hasAnyToken(toks: string[], any: string[]): boolean {
  return any.some(w => toks.includes(w));
}

function structuralHit(
  raw: string, form: string, english: boolean,
): ClassVariantHit {
  const script = scriptOf(raw);
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : english ? 'english' : 'latin';
  return {
    form, variant: raw.trim(), bucket, script,
    language: english ? 'English' : 'Macedonian',
  };
}

/** A numeral WORD and its DIGIT spelling are one class token (the typo
 *  generator's `numeral` rule turns «две»→«2», «two»→«2»): a class variant
 *  written with words must match the digit row of the class table and back. */
function classTokenMatches(typed: string, expected: string): boolean {
  // A NUMBER TOKEN IS NEVER A ONE-CHARACTER SLIP: «500e» does not match
  // «300e» and «70» does not match «69». The fuzzy matcher treated a digit
  // substitution as a typo, so every 3-digit rent statement matched the
  // rent-not-fee «300e kirija» variant and was hijacked out of discovery.
  if (/\d/u.test(typed) || /\d/u.test(expected)) {
    if (typed === expected) return true;
    const a = numeralSize(typed);
    const b = numeralSize(expected);
    return a !== undefined && b !== undefined && a === b;
  }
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

export interface VisitCalendarTermResolution extends ClassVariantHit {
  dateIso: string;
  dateMs: number;
  dayLabel: string;
  time?: string;
  hasClock: boolean;
  canonical: string;
}

/** CLASS visit-calendar-term (the 2026-12-29 capture): a month-name calendar
 *  date («втори јануари», «2 јануари», «january 2», «на 2 јануари во 6»,
 *  «2 јануари 2027») resolves to the next occurrence (year rollover), names a
 *  day and, when a clock rides with it, a complete canonical visit term. One
 *  grammar (visits/time.ts) serves the class table, the detector and the FSM. */
export function resolveVisitCalendarTermClass(text: string, now = new Date()): VisitCalendarTermResolution | undefined {
  const raw = text ?? '';
  const folded = foldKnownTypos(raw);
  const hit = calendarDateMatch(raw) ?? calendarDateMatch(folded);
  if (!hit) return undefined;
  const day = resolveCalendarDateMatch(hit, now);
  const hasClock = hasClockHint(raw) || hasClockHint(folded);
  const parsed = hasClock
    ? (parseVisitDateTime(folded, now) ?? parseVisitDateTime(raw, now))
    : (parseVisitDateTime(raw, now) ?? parseVisitDateTime(folded, now));
  const time = hasClock && parsed ? formatTimeOnly(parsed) : undefined;
  const dateIso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const dayLabel = `${weekdayName(day)}, ${formatDateOnly(day)}`;
  const canonical = hasClock && parsed ? formatVisitDate(parsed) : dayLabel;
  const bucket: Bucket = scriptOf(raw) === 'Cyrillic' ? 'cyrillic' : 'latin';
  return {
    form: 'calendar_date',
    variant: raw,
    bucket,
    script: scriptOf(raw),
    language: 'Macedonian',
    dateIso,
    dateMs: day.getTime(),
    dayLabel,
    time,
    hasClock,
    canonical,
  };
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

function categoryKey(cat: ReturnType<typeof propertyCategoriesIn>[number]): PropertyTypeKey | undefined {
  if (cat === 'garsonjera') return 'studio';
  if (cat === 'business') return 'business';
  if (cat === 'land') return 'plac';
  if (cat === 'house') return 'house';
  if (cat === 'flat' || cat === 'apartment') return 'flat';
  return undefined;
}

function categoryKeyFromCats(cats: ReturnType<typeof propertyCategoriesIn>): PropertyTypeKey | undefined {
  // Same precedence the detector family uses: a studio word wins over the
  // generic flat reading, business/land over house.
  for (const cat of ['garsonjera', 'business', 'land', 'house', 'flat', 'apartment'] as const) {
    if (cats.includes(cat)) return categoryKey(cat);
  }
  return undefined;
}

function typeFromVariant(variant: string): PropertyTypeKey | undefined {
  const raw = stripNegatedCategoryWords(variant);
  const lexical = categoryKeyFromCats(propertyCategoriesIn(raw));
  if (lexical) return lexical;
  const folded = canonicalFold(raw);
  const both = `${raw.toLowerCase()} ${folded}`;
  // Fused/English class variants (and any word the exact reader did not see)
  // fall through to the same family regex; apostrophes/diminutives included.
  if (/гарсоњер|студио|garsonjer|studio/.test(both)) return 'studio';
  if (/деловен|дуќан|дукан|дуњан|локал|бутик|дуќан|dukjan|dukan|dunjan|butik|lokal|бутка|канцелари|магацин|продавниц|бизнис|ателје|business|office|shop|store|warehouse/.test(both)) return 'business';
  if (/плац|plac|земјиш|zemjis|land|plot/.test(both)) return 'plac';
  if (/куќ|кука|кукј|kukj|kuka|house|home/.test(both)) return 'house';
  if (/апартман|apartman|апартмент|дуплекс|duplex|dupleks|стан|stan|apartment|flat/.test(both)) return 'flat';
  return undefined;
}

function typeFromText(text: string): PropertyTypeKey | undefined {
  const clean = stripNegatedCategoryWords(text);
  const lexical = categoryKeyFromCats(propertyCategoriesIn(clean));
  if (lexical) return lexical;
  const typo = detectCategoryTypo(clean);
  if (typo) return categoryKey(typo);
  const raw = normalizeMc(clean).toLowerCase();
  const folded = canonicalFold(clean);
  const latin = clean.toLowerCase();
  const has = (re: RegExp): boolean => re.test(raw) || re.test(folded) || re.test(latin);
  const house = has(/(?:^|\s)(?:куќ\p{L}*|кука\p{L}*|kukj\p{L}*|kuka\p{L}*|house|houses|home)(?:\s|$)/u);
  const flat = has(/(?:^|\s)(?:стан\p{L}*|stan\p{L}*|апартман\p{L}*|apartman\p{L}*|дуплекс\p{L}*|duplex\p{L}*|apartment\p{L}*|flat\p{L}*)(?:\s|$)/u);
  const studio = has(/(?:^|\s)(?:гарсоњер\p{L}*|garsonjer\p{L}*|studio)(?:\s|$)/u);
  const business = has(/(?:^|\s)(?:деловен|деловно|дуќан\p{L}*|dukjan\p{L}*|бизнис|канцелари\p{L}*|магацин\p{L}*|продавниц\p{L}*|бутик\p{L}*|business|office|shop|store|warehouse)(?:\s|$)/u);
  const plac = has(/(?:^|\s)(?:плац\p{L}*|plac\p{L}*|земјиш\p{L}*|zemjis\p{L}*|land|lands|plot|plots)(?:\s|$)/u);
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
  /** The new list-by-square-meters class sorts the WHOLE served set, not only
   *  the currentBatch tail left by a single-flat answer (the [10:39] capture). */
  scope?: 'served_set';
}

export function resolveListSortClass(text: string): ListSortResolution | undefined {
  // Fold the observed typos first: the generated class table carries rows with
  // the known field folds (м2/m², бо→во, дбе→две), and both sort classes read
  // the same folded text so a typo cannot fall to another lane.
  const foldedText = foldKnownTypos(text);
  const sortHit = matchClassVariant(foldedText, 'list-sort');
  let sqmHit = matchClassVariant(foldedText, 'list-by-square-meters');
  // «квадратура» alone is a class variant, but a real information question
  // («kolku e kvadratura na stanot?») merely CONTAINS the word. A one-token
  // variant claims the turn only when the whole message is that token.
  if (sqmHit && tokensOf(sqmHit.variant).length === 1
    && !wholeMessageClassCoverage(foldedText, sqmHit.variant)) {
    sqmHit = undefined;
  }
  // Rate/comparison traffic («цени по м2», «споредба на цени по м²») also
  // carries a square-metre token but belongs to the price-per-m²/comparison
  // lanes (which record comparisonList and serve rates, not an area sort).
  // Never let the area-sort class claim a message with price/rate wording.
  const rateTraffic = /(?:цени|цена|споредба|\bcena\b|\bprice\b|\brate\b|per\s+square|по\s+цена|најевтин|најскап|najevtin|najskap|percent|процент)/iu.test(foldedText);
  // The new class's desc phrase contains the old class's generic direction
  // phrase («largest to smallest» / «од најмал до најголем»). Whenever the
  // list-by-square-meters class matches (and the turn is not rate traffic),
  // it owns the turn and sorts the WHOLE served set; the old list-sort class
  // keeps its current-batch behaviour for its own phrasings.
  const useSqm = !!sqmHit && !rateTraffic;
  const hit = useSqm ? sqmHit : sortHit;
  if (!hit) return undefined;
  if (useSqm) {
    // A generic criterion phrase («sort by square meters») also matches the
    // desc row «sort by square metres from largest»; an explicit direction in
    // the sentence wins over the matched form's default (asc).
    const compact = canonicalFold(foldedText).replace(/\s+/g, '');
    // Direction cues include the field spellings of the old spell-check rows
    // (opagjachki / opagacki / опаѓацки) and mixed-script «наjголем».
    const descCue = /(?:from\s+largest|largest\s+(?:area\s+)?first|largest\s+to\s+smallest|biggest\s+to\s+smallest|biggest\s+first|descending|опа[ѓг]\p{L}*|opagj?\p{L}*|од\s*на[јj]голем|od\s*najgolem|на[јj]голем\p{L}*\s+до\s+на[јj]мал)/iu.test(foldedText)
      || /(?:fromlargest|largest(?:area)?first|largesttosmallest|biggesttosmallest|descending|opagj?[a-z]*|odnajgolem|najgolem)/u.test(compact);
    const ascCue = /(?:from\s+smallest|smallest\s+(?:area\s+)?first|smallest\s+to\s+largest|ascending|растечк\p{L}*|rasteck\p{L}*|од\s*на[јj]мал|od\s*najmal|на[јj]мал\p{L}*\s+до\s+на[јj]голем)/iu.test(foldedText)
      || /(?:fromsmallest|smallest(?:area)?first|smallesttolargest|ascending|rasteck|odnajmal)/u.test(compact);
    const dir: ListSortResolution['dir'] = descCue && !ascCue
      ? 'desc'
      : ascCue && !descCue ? 'asc' : hit.form === 'sqm_desc' ? 'desc' : 'asc';
    return {
      key: 'sqm', dir, form: `sqm_${dir}`, variant: hit.variant,
      canonical: dir === 'asc' ? 'од најмала до најголема квадратура' : 'од најголема до најмала квадратура',
      scope: 'served_set',
    };
  }
  const [hitKeyPart, dirPart] = hit.form.split('_') as [string, string];
  const hitKey: ListSortResolution['key'] = hitKeyPart === 'sqm' ? 'sqm' : hitKeyPart === 'rate' ? 'rate' : 'price';
  // THE SORT KEY IN THE SENTENCE WINS OVER A BARE DIRECTION WORD: «sort by
  // square metres ascending» carries the generic English «ascending» (a
  // price_asc variant) and the square-metre key; the key decides sqm_asc.
  const folded = canonicalFold(foldedText);
  const hasRate = /(?:price\s*per\s*square|per\s*square\s*met\p{L}*|цена\s*за\s*квадрат|по\s*цена\s*за\s*квадрат|нај(?:скап|ефтин)\s*квадрат|naj(?:skap|eftin)\s*kvadrat|cena\s*za\s*kvadrat|cenata?\s*po\s*kvadrat|rate\b)/iu.test(foldedText)
    || /(?:pricepersquare|perquadrat|cenazakvadrat|поценазаквадрат|najsk?apkvadrat|najeftinkvadrat)/u.test(folded.replace(/\s+/g, ''));
  const hasSqm = /(?:square\s*met\p{L}*|sqm|m2|m²|size|квадрат\p{L}*|квадратура)/iu.test(foldedText)
    || /(?:squaremet|kvadrat|sqm)/u.test(folded.replace(/\s+/g, ''));
  const key: ListSortResolution['key'] = hitKey !== 'price'
    ? hitKey : hasRate ? 'rate' : hasSqm ? 'sqm' : 'price';
  const dir: ListSortResolution['dir'] = dirPart === 'desc' ? 'desc' : 'asc';
  const canonical = key === 'sqm'
    ? (dir === 'asc' ? 'од најмала до најголема квадратура' : 'од најголема до најмала квадратура')
    : key === 'rate'
      ? (dir === 'asc' ? 'од најевтин до најскап квадрат' : 'од најскап до најевтин квадрат')
      : (dir === 'asc' ? 'од најевтино до најскапо' : 'од најскапо до најевтино');
  return {
    key, dir, form: `${key}_${dir}`, variant: hit.variant, canonical,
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
  // One structural place-phrase reader for the canonical variant and the raw
  // sentence: the old trailing-trim regex used \b after Cyrillic stop words,
  // which never fires after Cyrillic letters and kept «имавте еден трособен»
  // inside the area name.
  return interruptedAreaMatch(foldClassTypos(variant))?.area;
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
/** Structural reader for helpful recall: a specific-property cue (past «имавте»,
 *  seen «видов», forgotten reference number, sale/rent status with «беше»,
 *  definite property in an area, or one-in-area deictic) reads the locative
 *  area, type, rooms and service from the client sentence in ANY order. */
function parseHelpfulStructure(text: string): FindPropertyHelpfulResolution | undefined {
  const folded = foldKnownTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  const both = `${cyr} ${raw}`;
  const has = (re: RegExp): boolean => re.test(cyr) || re.test(raw);
  const area = helpfulRawArea(text);
  const type = typeFromText(folded);
  const bedrooms = helpfulBedroomsOf(folded);
  const eb = helpfulEbOf(folded);
  const refNoun = has(/(?:евидентниот|евидентен|евидентна|евидентно|евидентски|број|broj|eb|ев\.?|reference\s+number|reference)/u);
  const forgotCue = has(/(?:не\s+го\s+запишав|не\s+ми\s+е\s+запишан|не\s+е\s+запишан|заборав|изгубив|did\s+not\s+write|didn't\s+write|forgot|not\s+written)/u);
  const forgot = forgotCue && refNoun;
  const seen = has(/(?<![\p{L}])(?:видов|видев|видовме|видено|виден|saw|seen)(?![\p{L}])/u);
  const had = has(/(?<![\p{L}])(?:имавте|имав|имаше|имавме|you\s+had|there\s+was|there\s+were)(?![\p{L}])/u);
  const definite = has(/(?:станот|куќата|апартманот|недвижноста|(?<![\p{L}])(?!(?:нај|naj))(?:[\p{L}]+(?:иот|ата|ото|ите|iot|ata|oto|ite))\s+(?:стан|куќа|апартман|недвижност|простор|flat|apartment|house|property)|the\s+flat|the\s+apartment|the\s+house|the\s+property)/u);
  const demo = has(/(?<![\p{L}])(?:овој|оваа|ова|тој|таа|тоа|оној|онаа|this|that|the\s+one)(?![\p{L}])/u);
  const demoBeforeArea = has(/(?<![\p{L}])(?:овој|оваа|ова|тој|таа|тоа|оној|онаа|this|that|the\s+one)\s+(?:во|на|in|at|vo|na)\s+/u);
  const saleStatus = has(/(?:продажб|prodazb|for\s+sale|\bsale\b)/u);
  const was = has(/(?:беше|bese|was)/u);
  const statusThis = saleStatus && was;
  const infoAsk = has(/(?:дај\s+ми\s+информаци|информации\s+за|daj\s+mi\s+informacii|informacii\s+za|детали\s+за|detali\s+za|details\s+about|tell\s+me\s+about|show\s+me|прикажи\s+ми)/u);
  // Word-start boundaries only: a trailing \b never fires after Cyrillic
  // letters (\w is ASCII), which let «ВО ВЛАЕ САКАМ КУЌА» read as a bare
  // type+area reference and stole the place-ring house search / plot request.
  const searchVerb = has(/(?<![\p{L}])(?:сака|бара|треб|куп|изнајм|кириј|гледа|kup|saka|bara|treb|iznajm|kirij|gleda|need|want|looking|search|buy|rent|available|достап|слобод|slobod|for\s+sale)/u);
  // A ranking ask («најевтиниот стан во …», «the cheapest flat in …») is the
  // PRICE_EXTREME lane, never a specific-property recall, even though its
  // definite adjective looks like the class-H «трисобниот стан во …» shape.
  if (has(/(?<![\p{L}])(?:нај(?:евтин|скап|ниск|висок|голем|мал)\p{L}*|naj(?:evtin|skap|nisk|visok|golem|mal)\p{L}*|cheapest|most\s+expensive|lowest\s+price|highest\s+price)(?![\p{L}])/u)) return undefined;
  // A bare EB plus a WHERE-word is a deictic landmark question (named entity
  // / where-is lane), never a helpful area reference.
  if (eb === undefined && !forgot && /\d{1,5}/u.test(cyr) && has(/(?<![\p{L}])(?:каде|kade|where|наоѓа|naogja)(?![\p{L}])/u)) return undefined;
  let form: FindPropertyHelpfulResolution['form'] | undefined;
  if (forgot) form = 'forgot_number';
  else if (statusThis && (demo || !area)) form = 'sale_status_this';
  else if (seen && area) form = 'seen_property_area';
  else if (area && had && !searchVerb) form = 'named_property_area';
  else if (area && definite && !searchVerb) form = 'type_area_ref';
  else if (area && !type && bedrooms === undefined && demo && demoBeforeArea && !infoAsk) form = 'one_in_area';
  else if (area && (type || bedrooms !== undefined) && demo && demoBeforeArea && !infoAsk) form = 'type_area_ref';
  if (!form) return undefined;
  const service = /(?:изнајм|iznajm|\brent\b|под\s+кирија|pod\s+kirija|наем|najam)/iu.test(both) ? 'rent'
    : /(?:купув|kupuv|\bbuy\b|sale|продаж|prodaz)/iu.test(both) ? 'buy' : undefined;
  return {
    form,
    variant: folded.trim(),
    ...(area ? { area } : {}),
    ...(type ? { type } : {}),
    ...(bedrooms !== undefined ? { bedrooms } : {}),
    ...(service ? { service } : {}),
    ...(eb !== undefined ? { eb } : {}),
    forgotNumber: !!forgot,
    matched: [],
  };
}

/** Locative area in the client sentence (any order); canonical variants use
 *  the same reader when no raw sentence was available. */
function helpfulRawArea(text: string): string | undefined {
  return interruptedAreaMatch(foldClassTypos(text))?.area;
}

export function parseFindThePropertyHelpfulClass(text: string): FindPropertyHelpfulResolution | undefined {
  const folded = foldKnownTypos(text);
  const hits = matchAllClassForms(folded, 'find-the-property-helpful');
  if (hits.length === 0) {
    const structural = parseHelpfulStructure(text);
    if (!structural) return undefined;
    // A sentence that another class grammar already owns (cheap house in an
    // area, a rent amount, a per-m² list, a deictic info request, a specific
    // find-the-house reference) keeps that lane; the structural helpful reader
    // is for reordered helpful-recall sentences only.
    // The new-building criterion (any spelling, spacing or typo: «воновазграда»,
    // «vo nova zgrada», «нова зграда», «new building») is a separate lane.
    const compact = compactFold(text);
    const eng = text.toLowerCase().replace(/[^a-z]+/gu, '');
    const newBuildingText = /(?:но(?:в)?а(?:та)?зград|но(?:в)?о?градба|но(?:в)?о?бjект|но(?:в)?о?бјект)/u.test(compact)
      || /new(?:er)?(?:building|construction|build)/u.test(eng);
    if (parseFindTheHouseClass(text)
      || parseSiteListingClass(text)
      || parseDiscoveryVsHelpfulClass(text)?.kind === 'specific'
      || parseServedEntityDeicticClass(text)
      || parseRentNotFeeClass(text)
      || parsePricePerM2ListClass(text)
      || newBuildingText) return undefined;
    return structural;
  }
  const best = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  const variants = hits.map(h => h.variant).join(' ');
  const area = helpfulAreaOf(best.variant) ?? hits.map(h => helpfulAreaOf(h.variant)).find(Boolean)
    ?? helpfulRawArea(text);
  const type = typeFromVariant(best.variant) ?? hits.map(h => typeFromVariant(h.variant)).find(Boolean)
    ?? typeFromText(folded);
  const bedrooms = helpfulBedroomsOf(best.variant) ?? hits.map(h => helpfulBedroomsOf(h.variant)).find(v => v !== undefined)
    ?? helpfulBedroomsOf(folded);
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

// ── CLASS specific-property-info (the [13:42] capture) ───────────────────────
export interface SpecificPropertyInfoResolution {
  form: string;
  variant: string;
  area?: string;
  type?: PropertyTypeKey;
  bedrooms?: number;
  service?: 'rent' | 'buy';
  eb?: number;
  matched: string[];
}

/** Class S: the client asks for information about a named property by region
 *  and type/bedrooms (often the definite adjective alone: «двособниот во
 *  Ѓорче»). The region is read from the canonical variant (so a fused-spacing,
 *  transliterated or misspelled row still carries Ѓорче), and the handler
 *  resolves the feed row by region + type/bedrooms. */
export function parseSpecificPropertyInfoClass(text: string): SpecificPropertyInfoResolution | undefined {
  const folded = foldKnownTypos(text);
  const hits = matchAllClassForms(folded, 'specific-property-info');
  if (hits.length === 0) return undefined;
  const ranked = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length);
  const best = ranked[0]!;
  const variants = [best.variant, ...ranked.map(h => h.variant)];
  const area = variants.map(v => helpfulAreaOf(v)).find(Boolean) ?? helpfulRawArea(text);
  const typeRaw = variants.map(v => typeFromVariant(v)).find(Boolean) ?? typeFromText(folded);
  const bedrooms = variants.map(v => helpfulBedroomsOf(v)).find(v => v !== undefined)
    ?? helpfulBedroomsOf(folded);
  // «двособниот» / «the two-bedroom» names a flat by its room count even when
  // the noun «стан/flat» is elided.
  const type = typeRaw ?? (bedrooms !== undefined ? 'flat' : undefined);
  const both = `${folded} ${normalizeMc(folded)} ${variants.join(' ')}`;
  const service = /(?:изнајм|iznajm|\brent\b|под\s+кирија|pod\s+kirija|наем|najam)/iu.test(both) ? 'rent'
    : /(?:купув|kupuv|\bbuy\b|sale|продаж|prodaz)/iu.test(both) ? 'buy' : undefined;
  const eb = helpfulEbOf(folded) ?? variants.map(v => helpfulEbOf(v)).find(v => v !== undefined);
  return {
    form: best.form,
    variant: best.variant,
    ...(area ? { area } : {}),
    ...(type ? { type } : {}),
    ...(bedrooms !== undefined ? { bedrooms } : {}),
    ...(service ? { service } : {}),
    ...(eb !== undefined ? { eb } : {}),
    matched: [...new Set(hits.map(h => h.variant))],
  };
}

// ── CLASS availability-followup (the 2026-12-26 case 2 capture) ─────────────
export interface AvailabilityFollowupResolution {
  form: string;
  variant: string;
  matched: string[];
}

/** Class: a verify/status/contact follow-up after the availability ack. The
 *  standard visit protocol owns the answer: the visit fee is disclosed first
 *  (fee -> contact -> time -> owner confirm), never an owner contact before
 *  the fee. */
export function parseAvailabilityFollowupClass(text: string): AvailabilityFollowupResolution | undefined {
  const folded = foldKnownTypos(text);
  // A site-listing / previously-seen-house referent owns the turn even when
  // its sentence carries a verify/contact tail: Classes A/D must bind EB 50,
  // not let the generic follow-up steal the message.
  if (parseFindTheHouseClass(folded) || parseSiteListingClass(folded)) return undefined;
  const hits = matchAllClassForms(folded, 'availability-followup');
  if (hits.length === 0) return undefined;
  const ranked = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length);
  const chosen = ranked[0]!;
  return {
    form: chosen.form,
    variant: chosen.variant,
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
/** Structural reader for a negative price evaluation: a price noun (цена /
 *  цени / price(s)) plus an expensive/high predicate in ANY order, or a bare
 *  evaluation that is the WHOLE message. The lexicon rows remain a fallback
 *  for fused/misspelled forms. */
function parsePricesNotSetStructure(text: string): PricesNotSetByAgencyResolution | undefined {
  const folded = foldKnownTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  if (!raw && !cyr) return undefined;
  const hasCyr = (re: RegExp): boolean => re.test(cyr);
  const hasRaw = (re: RegExp): boolean => re.test(raw);
  const priceNoun = hasCyr(/(?<![\p{L}\p{N}])(?:цен[а-я]+|ценов[а-я]*)(?![\p{L}\p{N}])/u)
    || hasRaw(/(?<![a-z])(?:price|prices)(?![a-z])/u);
  const expensive = hasCyr(/(?<![\p{L}\p{N}])(?:скап[а-я]+|прескап[а-я]*|висок[а-я]+)(?![\p{L}\p{N}])/u)
    || hasRaw(/(?<![a-z])(?:expensive|overpriced|high|steep)(?![a-z])/u);
  if (!expensive) return undefined;
  const bareCyr = /^(?:(?:е|се|многу|премногу|пре)\s+)*(?:скапо|скапи|скапа)(?:\s+(?:е|се))?$/u.test(cyr)
    || /^многу\s+скапи(?:\s+се)?$/u.test(cyr);
  const bareEn = /^(?:it(?:'s|\s+is)?\s+)?(?:(?:too|very|so|really)\s+)?(?:expensive|overpriced)$/u.test(raw)
    || /^the\s+price(?:s)?\s+(?:is|are)\s+(?:(?:too|very|so|really)\s+)?(?:high|expensive)$/u.test(raw);
  if (!priceNoun && bareCyr) return { form: 'bare_expensive', variant: text.trim(), matched: [] };
  if (!priceNoun && bareEn) return { form: 'english_bare_expensive', variant: text.trim(), matched: [] };
  if (!priceNoun) return undefined;
  const plural = hasCyr(/(?<![\p{L}\p{N}])(?:цени|цените|цениве|ценови)(?![\p{L}\p{N}])/u)
    || hasRaw(/(?<![a-z])prices(?![a-z])/u);
  return {
    form: plural ? 'plural_prices_expensive' : 'singular_price_expensive',
    variant: text.trim(),
    matched: [],
  };
}

export function parsePricesNotSetByAgencyClass(text: string): PricesNotSetByAgencyResolution | undefined {
  const folded = foldKnownTypos(text);
  const structural = parsePricesNotSetStructure(text);
  const hits = matchAllClassForms(folded, 'prices-not-set-by-agency');
  if (structural) {
    return { ...structural, matched: [...new Set(hits.map(h => h.variant))] };
  }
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

// ── CLASS interrupted-serve (15:29 capture) ─────────────────────────────────
export interface InterruptedServeResolution {
  kind: 'interruption' | 'resume';
  refKind?: 'property_ref' | 'new_criterion' | 'new_question';
  intent?: 'property' | 'area' | 'cheaper' | 'feature' | 'price' | 'availability' | 'per_m2' | 'resume';
  resumeCommand?: 'continue' | 'next_two' | 'rest' | 'back_to_list' | 'others';
  form: string;
  variant: string;
  matched: string[];
  area?: string;
  eb?: number;
  rooms?: number;
  parking: boolean;
  targetSpecified: boolean;
}

/** Locative area phrase + its index in the sentence. The grammar is
 *  compositional: the area can sit before OR after the rooms/feature clause
 *  and anywhere in the sentence. Tokens after the place (со две спални, дали
 *  е достапен, колку чини, with two bedrooms, you had …) end the phrase, so
 *  one reader handles every class wording and script without an index of
 *  phrases. */
const INT_AREA_TRAILING_CYR = new Set([
  'сите', 'секој', 'секоја', 'секое', 'секои', 'тие', 'овие', 'оние', 'некои', 'некоја', 'некое',
  'место', 'регион', 'област', 'агенција', 'агенцијата', 'агенции', 'фирма', 'фирмата', 'компанија',
  'компанијата', 'канцеларија', 'канцеларијата', 'нас', 'вас', 'мене', 'тебе', 'гладно',
  'евтин', 'евтина', 'евтино', 'евтини', 'поскап', 'поскапа', 'поскапо', 'поскапи',
  'скап', 'скапа', 'скапо', 'скапи', 'нов', 'нова', 'ново', 'нови', 'стар', 'стара', 'старо',
  'стари', 'голем', 'голема', 'големо', 'големи', 'мал', 'мала', 'мало', 'мали', 'добар',
  'добра', 'добро', 'добри', 'убав', 'убава', 'убаво', 'убави',
  'и', 'или', 'со', 'без', 'што', 'го', 'ја', 'е', 'да', 'дали', 'колку', 'чини', 'цена',
  'цени', 'цената', 'по', 'за', 'од', 'во', 'на', 'низ', 'под', 'над', 'пред', 'зад', 'меѓу',
  'кај', 'до', 'близу', 'покрај', 'како', 'кој', 'која', 'кое', 'кои', 'ли', 'не', 'се',
  'си', 'сме', 'сте', 'сум', 'би', 'бил', 'беше', 'бев', 'има', 'имав', 'имавте', 'имате',
  'имаше', 'имам', 'барам', 'сакам', 'сакате', 'сакав', 'треба', 'може', 'можете', 'прашање',
  'прашав', 'кажете', 'кажи', 'покажи', 'покажете', 'дај', 'дајте', 'гледај', 'види', 'видов',
  'видев', 'видено', 'продажба', 'изнајмување', 'продава', 'изнајмува', 'достапен', 'достапна',
  'достапно', 'слободен', 'слободна', 'слободно', 'стан', 'станот', 'станови', 'куќа',
  'куќата', 'куќи', 'м2', 'м²', 'квадрат', 'квадратни', 'квадратен', 'метри', 'метар',
  'спални', 'спална', 'соби', 'соба', 'две', 'два', 'три', 'четири', 'пет', 'шест',
  'еден', 'една', 'едно', 'двете', 'двата', 'трите', 'четирите', 'петте', 'повеќе', 'уште',
  'евидентниот', 'евидентен', 'евидентна', 'евидентно', 'евидентски', 'број', 'бројот',
  'бројчето', 'запишав', 'запишан', 'запишано', 'заборавив', 'заборав', 'продажбата',
  'сто', 'шро', 'сро', 'бил', 'била', 'биле', 'бев', 'бевме', 'беа', 'сме', 'сте',
  'сајт', 'сајтот', 'сајтови', 'сајтовите', 'веб', 'вебот', 'страница', 'страницата',
  'страната', 'интернет', 'интернетот', 'портал', 'порталот', 'оглас', 'огласот',
  'огласи', 'огласите', 'понуда', 'понудата', 'понуди', 'понудите', 'мојот', 'мојата',
  'моето', 'моите', 'нашиот', 'нашата', 'нашето', 'нашите', 'вашиот', 'вашата',
  'вашето', 'вашите', 'фотографии', 'фотографија', 'слики', 'слика', 'фото', 'зграда',
  'зградата', 'згради', 'градба', 'градбата', 'објект', 'објектот', 'кат', 'катот', 'спрат',
  'спратот', 'приземје', 'поткровје', 'сите', 'секој', 'секоја', 'секое', 'тие', 'овие',
  'оние', 'некои', 'место', 'регион', 'област', 'агенција', 'агенцијата', 'агенции', 'фирма',
  'фирмата', 'компанија', 'компанијата', 'канцеларија', 'канцеларијата', 'нас', 'вас', 'мене',
  'тебе', 'гладно',
]);
const INT_AREA_TRAILING_RAW = new Set([
  'with', 'and', 'or', 'in', 'has', 'have', 'had', 'you', 'we', 'i', 'is', 'are', 'was',
  'for', 'from', 'to', 'of', 'near', 'available', 'free', 'how', 'much', 'what', 'which',
  'does', 'do', 'please', 'flat', 'apartment', 'property', 'house', 'bedrooms', 'bedroom',
  'two', 'three', 'one', 'four', 'five', 'rent', 'sale', 'price', 'cost', 'show', 'tell',
  'me', 'it', 'that', 'this', 'some', 'any', 'still', 'there', 'at', 'on', 'by', 'the', 'a',
  'an', 'saw', 'seen', 'looking', 'need', 'want', 'can', 'could', 'would', 'should', 'your',
  'us', 'my', 'our', 'that', 'these', 'those', 'all', 'every', 'some', 'area', 'areas',
  'neighbourhood', 'neighbourhoods', 'neighborhood', 'neighborhoods', 'place', 'places',
  'region', 'regions', 'agency', 'company', 'office', 'gladno', 'cheap', 'expensive', 'new', 'old', 'big', 'small', 'large', 'good',
  'nice', 'renovated', 'site', 'sites', 'website', 'websites', 'web', 'page', 'pages', 'internet',
  'portal', 'portals',   'ad', 'ads', 'advert', 'adverts', 'listing', 'listings', 'offer', 'offers', 'sajt', 'sajtot',
  'photo', 'photos', 'picture', 'pictures', 'building', 'buildings', 'floor', 'that', 'these',
  'those', 'all', 'every', 'some', 'area', 'areas', 'neighbourhood', 'neighbourhoods',
  'neighborhood', 'neighborhoods', 'place', 'places', 'region', 'regions', 'agency', 'company',
  'office', 'gladno',
]);
const INT_AREA_FIRST_CYR = new Set([
  'продажба', 'изнајмување', 'листата', 'листа', 'крај', 'пример', 'телефон', 'адреса',
  'мапа', 'слика', 'страна', 'таа', 'тој', 'ова', 'она', 'него', 'неа', 'која', 'кој',
  'што', 'колку', 'цена', 'цени', 'цената', 'квадрат', 'квадратни', 'квадратен', 'м2', 'м²',
  'метри', 'метар', 'близина', 'стан', 'станот', 'станови', 'станбена', 'куќа', 'куќи',
  'плоштад', 'плоштадот', 'релн', 'реон', 'реонот', 'дел', 'област',
  'сајт', 'сајтот', 'веб', 'вебот', 'страница', 'страницата', 'страната', 'интернет',
  'интернетот', 'портал', 'порталот', 'оглас', 'огласот', 'огласи', 'огласите', 'понуда',
  'понудата', 'понуди', 'понудите', 'мојот', 'мојата', 'моето', 'моите', 'нашиот', 'нашата',
  'нашето', 'нашите', 'вашиот', 'вашата', 'вашето', 'вашите', 'фотографии', 'фотографија',
  'слики', 'слика', 'фото', 'зграда', 'зградата', 'згради', 'градба', 'градбата', 'објект',
  'објектот', 'кат', 'катот', 'спрат', 'спратот', 'приземје', 'поткровје',
  'сите', 'секој', 'секоја', 'секое', 'тие', 'овие', 'оние', 'некои', 'место', 'регион',
  'област', 'агенција', 'агенцијата', 'агенции', 'фирма', 'фирмата', 'компанија',
  'компанијата', 'канцеларија', 'канцеларијата', 'нас', 'вас', 'мене', 'тебе', 'гладно',
]);
const INT_AREA_FIRST_RAW = new Set([
  'sale', 'rent', 'rental', 'list', 'flats', 'flat', 'apartment', 'property', 'properties',
  'house', 'bedrooms', 'bedroom', 'price', 'prices', 'area', 'square', 'meter', 'metre',
  'm2', 'm²', 'budget', 'total', 'fact', 'general', 'question', 'detail', 'details',
  'site', 'sites', 'website', 'websites', 'web', 'page', 'pages', 'internet', 'portal', 'portals',
  'ad', 'ads', 'advert', 'adverts', 'listing', 'listings', 'offer', 'offers', 'sajt', 'sajtot',
  'that', 'these', 'those', 'all', 'every', 'some', 'area', 'areas', 'neighbourhood', 'neighbourhoods',
  'neighborhood', 'neighborhoods', 'place', 'places', 'region', 'regions', 'agency', 'company',
  'office', 'gladno',
  'photo', 'photos', 'picture', 'pictures', 'building', 'buildings', 'floor',
]);

function interruptedAreaStop(token: string, first: boolean): boolean {
  const cyr = normalizeMc(token).toLowerCase();
  const raw = token.toLowerCase();
  // A property noun or a quality/building adjective is a criterion, never a
  // place name, in any inflection («на становиве», «станови», «куќиве», …).
  if (/^(?:стан|куќ|гарсоњер|апартман|недвижност|простор|локал|дуќан)/u.test(cyr)) return true;
  // A sale/rent STATUS noun after «на/за» is not a place: «на продажба»,
  // «на продаќба» (the common ќ-for-ж slip), «за изнајмување», «on sale».
  if (/^(?:прода[жќк]|продав|изнајм|кириј|наем|закуп|prodaz|prodak|prodav|iznajm|kirij|najam|zakup)/u.test(cyr)) return true;
  if (/^(?:sale|rent|lease|for\s+sale|for\s+rent)/u.test(raw)) return true;
  // A proximity phrase («во близина», «во бликсина» — the x-for-з Viber
  // typo) names no neighbourhood: it is a nearby-ask anchor, never an area.
  if (/^(?:бли[зж]ин|бликс|бли[зж]у|околу)/u.test(cyr)) return true;
  if (/^(?:flat|apartment|house|property|unit|listing|price|rate|cost|cheap|expensive|new|old|big|small|large|renovat|furnish)/u.test(raw)) return true;
  if (first) return INT_AREA_FIRST_CYR.has(cyr) || INT_AREA_FIRST_RAW.has(raw);
  return INT_AREA_TRAILING_CYR.has(cyr) || INT_AREA_TRAILING_RAW.has(raw);
}

function interruptedAreaMatch(text: string): { area: string; index: number } | undefined {
  const clean = text.replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const re = /(?:^|\s)(?:во|vo|на|na|низ|niz|по|po|in|at)\s+([\p{L}][\p{L}\s'-]{1,60})/giu;
  for (const m of clean.matchAll(re)) {
    let tokens = m[1]!.split(/\s+/u);
    while (tokens.length > 0 && /^(?:the|a|an)$/iu.test(tokens[0]!)) tokens.shift();
    // A building-condition clause («во нова зграда», «in a new building») is
    // a property criterion, not a place: starting with «ново» alone is kept
    // because «Ново Лисиче» is a real area.
    if (/^(?:нова|нов|ново|новата|новиот|стара|стар|старо|старата|стариот|new|old)\s+(?:зграда|градба|објект|building|construction)(?:\s|$)/u.test(tokens.join(' '))) continue;
    const kept: string[] = [];
    let invalid = false;
    for (const tok of tokens) {
      const first = kept.length === 0;
      if (first ? interruptedAreaStop(tok, true) : interruptedAreaStop(tok, false)) {
        if (first) invalid = true;
        break;
      }
      kept.push(tok);
      if (kept.length >= 4) break;
    }
    if (invalid || kept.length === 0) continue;
    const phrase = kept.join(' ').replace(/[-']+$/u, '').trim();
    if (phrase.length < 3) continue;
    // Canonical Cyrillic key: «мадзар/маджар» reach «маџар» (classTokenMatches's
    // transliteration-neutral џ fold, applied to the extracted AREA too).
    const area = normalizeMc(phrase).toLowerCase().replace(/дз|дж/gu, 'џ').trim();
    if (area.length < 3) continue;
    return { area, index: m.index ?? 0 };
  }
  return undefined;
}

/** Area from a canonical variant (kept for the generated class-table rows);
 *  the compositional text reader also strips trailing clause words. */
function interruptedAreaOf(variant: string): string | undefined {
  return interruptedAreaMatch(variant)?.area;
}

function interruptedEbOf(...sources: string[]): number | undefined {
  for (const source of sources) {
    if (!source) continue;
    for (const hay of [source, normalizeMc(source)]) {
      const m = /(?:^|[^\p{L}\p{N}])(?:евидентен\s*број|еидентен\s*број|evidenten\s*broj|eidenten\s*broj|reference\s*number|eb|ев|e\.?b\.?|е\.?б\.?)\s*[:#]?\s*(\d{1,5})(?!\d)/iu.exec(hay);
      if (!m) continue;
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return undefined;
}

const INTERRUPTED_NUM: Record<string, number> = {
  '1': 1, 'еден': 1, 'една': 1, 'едно': 1, 'one': 1,
  '2': 2, 'два': 2, 'две': 2, 'two': 2,
  '3': 3, 'три': 3, 'three': 3,
  '4': 4, 'четири': 4, 'four': 4,
  '5': 5, 'пет': 5, 'five': 5,
  '6': 6, 'шест': 6, 'six': 6,
};

function interruptedRoomsIndex(text: string): number | undefined {
  const raw = text.toLowerCase();
  const re = /(?:со\s+|so\s+)?(?:една|еден|едно|два|две|три|четири|пет|шест|edna|eden|edno|dva|dve|tri|chetiri|pet|shest|[1-6])\s*(?:спалн|spaln)|(?:one|two|three|four|five|six|[1-6])[\s-]*bedrooms?|еднособ|двособ|трисоб|трособ|четирисоб|ednosob|dvosob|trisob|trosob|chetirisob/iu;
  const m = re.exec(raw);
  return m?.index;
}

/** Room count in the feed's room convention: «со две спални» / «two-bedroom»
 *  is 2 bedrooms = 3 rooms; «двособен» is the legacy 2-room noun (class H). */
function interruptedRoomsMatch(text: string): { rooms: number; index: number } | undefined {
  const folded = foldKnownTypos(text);
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  const idx = interruptedRoomsIndex(folded) ?? 0;
  const cyrRe = /(?<![\p{L}\p{N}])(?:со\s+)?(една|еден|едно|два|две|три|четири|пет|шест|[1-6])\s*спалн[а-я]*/gu;
  for (const m of cyr.matchAll(cyrRe)) {
    const n = INTERRUPTED_NUM[m[1]!];
    if (n !== undefined) return { rooms: n + 1, index: idx };
  }
  const enRe = /(?<![a-z])(one|two|three|four|five|six|[1-6])[\s-]*bedrooms?(?![a-z])/u;
  const en = enRe.exec(raw);
  if (en) {
    const n = INTERRUPTED_NUM[en[1]!];
    if (n !== undefined) return { rooms: n + 1, index: idx };
  }
  const nounRe = /(?<![\p{L}\p{N}])(едно|дво|три|тро|четири|пето|шесто)соб[а-я]*/u;
  const noun = nounRe.exec(cyr);
  if (noun) {
    const n: Record<string, number> = { 'едно': 1, 'дво': 2, 'три': 3, 'тро': 3, 'четири': 4, 'пето': 5, 'шесто': 6 };
    const v = n[noun[1]!];
    if (v !== undefined) return { rooms: v, index: idx };
  }
  return undefined;
}

function interruptedRoomsOf(text: string, variant: string): number | undefined {
  return interruptedRoomsMatch(`${text} ${variant}`)?.rooms;
}

const INTERRUPTED_SERVE_FORM_KIND: Record<string, Pick<InterruptedServeResolution, 'kind' | 'refKind' | 'intent' | 'resumeCommand'>> = {
  property_ref_rooms_area: { kind: 'interruption', refKind: 'property_ref', intent: 'property' },
  property_ref_area_rooms: { kind: 'interruption', refKind: 'property_ref', intent: 'property' },
  property_ref_area: { kind: 'interruption', refKind: 'property_ref', intent: 'property' },
  property_ref_seen: { kind: 'interruption', refKind: 'property_ref', intent: 'property' },
  property_ref_rooms: { kind: 'interruption', refKind: 'property_ref', intent: 'property' },
  property_ref_eb: { kind: 'interruption', refKind: 'property_ref', intent: 'property' },
  property_ref_feature: { kind: 'interruption', refKind: 'property_ref', intent: 'feature' },
  new_criterion_area: { kind: 'interruption', refKind: 'new_criterion', intent: 'area' },
  new_criterion_cheaper: { kind: 'interruption', refKind: 'new_criterion', intent: 'cheaper' },
  new_criterion_feature: { kind: 'interruption', refKind: 'new_criterion', intent: 'feature' },
  new_question_price: { kind: 'interruption', refKind: 'new_question', intent: 'price' },
  new_question_availability: { kind: 'interruption', refKind: 'new_question', intent: 'availability' },
  new_question_per_m2: { kind: 'interruption', refKind: 'new_question', intent: 'per_m2' },
  resume_continue: { kind: 'resume', intent: 'resume', resumeCommand: 'continue' },
  resume_next_two: { kind: 'resume', intent: 'resume', resumeCommand: 'next_two' },
  resume_rest: { kind: 'resume', intent: 'resume', resumeCommand: 'rest' },
  resume_back_to_list: { kind: 'resume', intent: 'resume', resumeCommand: 'back_to_list' },
  resume_others: { kind: 'resume', intent: 'resume', resumeCommand: 'others' },
};

/** Class R: a new reference (specific property / new criterion / new question)
 *  that interrupts an active serve, or a resume command that re-enters the
 *  paused serve. The parser is a COMPOSITIONAL GRAMMAR: it reads the named
 *  target (EB, locative area, bedrooms, parking), the question/criterion
 *  clause and the resume command in ANY word order, then falls back to the
 *  generated lexicon for fused/misspelled forms. The handler owns the
 *  pause/record/helpful/resume contract. */
function foldInterruptedServeText(text: string): string {
  let t = foldKnownTypos(text);
  // The generated combination rows (spacing + misspelling) fuse the whole
  // phrase into one token, where the word-boundary typo fold cannot see the
  // «дбе/бо/шро» slips. Fold those known slips inside the fused token too.
  if (!/\s/u.test(t.trim())) {
    t = t
      .replace(/дбе/giu, 'две').replace(/dbe/giu, 'dve')
      .replace(/шро/giu, 'што').replace(/shro/giu, 'shto')
      .replace(/бо/giu, 'во').replace(/bo/giu, 'vo');
  }
  return t;
}

function interruptedPropertyCue(folded: string): boolean {
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  // Existential «има» is a SEARCH («во центар има нешто?»), not a reference
  // to a previously discussed property. The past/had forms and definite
  // property nouns stay the property-ref cue.
  if (/(?<![\p{L}\p{N}])(?:имавте|имате|имаше|имав|имам|станот|становите|куќата|куќите|оној|онаа|оно|тој|таа|тоа|тие|оне|некој|некоја)(?![\p{L}\p{N}])/u.test(cyr)) return true;
  return /(?<![a-z])(?:you\s+had|you\s+have|the\s+flat|the\s+apartment|the\s+property|the\s+house|the\s+one|that\s+one|that\s+flat|the\s+two[\s-]?bedroom)(?![a-z])/u.test(raw);
}

function interruptedSeenCue(folded: string): boolean {
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  if (/(?<![\p{L}\p{N}])(?:видов|видев|видовме|видено|виден)(?![\p{L}\p{N}])/u.test(cyr)) return true;
  return /(?<![a-z])(?:saw|seen)(?![a-z])/u.test(raw);
}

function interruptedQuestionKind(folded: string): 'per_m2' | 'availability' | 'price' | undefined {
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  const perM2 = /(?:по\s*(?:квадрат|м2|м²|квадратни)|(?:цена|цени|цената)\s*(?:по|за)\s*(?:квадрат|м2|м²|квадратни))/u.test(cyr)
    || /(?<![a-z])(?:price\s+per|per\s+(?:square\s+)?(?:meter|metre|sqm|m2|m²)|price\s+for\s+(?:a\s+)?(?:square\s+)?(?:meter|metre|m2|m²))(?![a-z])/u.test(raw);
  if (perM2) return 'per_m2';
  const availability = /(?:дали|ли)[^?.!]{0,45}(?:достап|слободн)|(?:достап|слободн)[а-я]*(?:[^?.!]{0,25}\s+ли\s+е)/u.test(cyr)
    || /(?<![a-z])(?:is|are)\b[^?.!]{0,45}\b(?:available|free)(?![a-z])/u.test(raw);
  if (availability) return 'availability';
  const price = /(?:колку\s+(?:чини|е\s+пари|пари|кошта)|по\s+колку|која\s+е\s+цената|колку\s+изнесува(?:\s+цената)?|цената\s+колку)/u.test(cyr)
    || /(?<![a-z])(?:kolku\s+cini|po\s+kolku|kolku\s+iznesuva|how\s+much|what(?:'s|\s+is)\s+the\s+price|what\s+does\s+[^?.!]{0,30}\bcost|price\s+of)(?![a-z])/u.test(raw);
  if (price) return 'price';
  return undefined;
}

function interruptedCheaperCue(folded: string): boolean {
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  if (/(?:поевтин|пофтин|пониск[а-я]*\s*(?:цена|цени))/u.test(cyr)) return true;
  return /(?<![a-z])(?:cheaper|less\s+expensive|lower\s+price)(?![a-z])/u.test(raw);
}

function interruptedResumeOf(folded: string): { form: string; resumeCommand: NonNullable<InterruptedServeResolution['resumeCommand']> } | undefined {
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  if (/врати\s*се|назад\s+(?:кон|на)\s+листата/u.test(cyr)
    || /(?<![a-z])(?:back\s+to\s+(?:the\s+)?list|go\s+back(?![a-z]))/u.test(raw)) {
    return { form: 'resume_back_to_list', resumeCommand: 'back_to_list' };
  }
  if (/следн[а-я]*\s*(?:две|2)|(?:две|2)\s*следн[а-я]*/u.test(cyr)
    || /(?<![a-z])(?:the\s+)?next\s+(?:two|2)(?![a-z])/u.test(raw)) {
    return { form: 'resume_next_two', resumeCommand: 'next_two' };
  }
  if (/останат[а-я]*|преостанат[а-я]*/u.test(cyr)
    || /(?<![a-z])the\s+rest(?![a-z])/u.test(raw)) {
    return { form: 'resume_rest', resumeCommand: 'rest' };
  }
  if (/другите|други\s+станови/u.test(cyr)
    || /(?<![a-z])(?:the\s+)?others(?![a-z])/u.test(raw)) {
    return { form: 'resume_others', resumeCommand: 'others' };
  }
  if (/продол[жз][а-я]*|продлж[а-я]*/u.test(cyr)
    || /(?<![a-z])(?:continue|go\s+on|carry\s+on|resume)(?![a-z])/u.test(raw)) {
    return { form: 'resume_continue', resumeCommand: 'continue' };
  }
  return undefined;
}

interface InterruptedStructuralMatch {
  form: string;
  kind: 'interruption' | 'resume';
  refKind?: InterruptedServeResolution['refKind'];
  intent?: InterruptedServeResolution['intent'];
  resumeCommand?: InterruptedServeResolution['resumeCommand'];
  area?: string;
  eb?: number;
  rooms?: number;
  parking: boolean;
  targetSpecified: boolean;
}

function parseInterruptedServeStructure(text: string): InterruptedStructuralMatch | undefined {
  const folded = foldInterruptedServeText(text);
  const cyr = normalizeMc(folded).toLowerCase();
  const raw = folded.toLowerCase();
  const areaInfo = interruptedAreaMatch(folded);
  const area = areaInfo?.area;
  const eb = interruptedEbOf(folded);
  const roomsInfo = interruptedRoomsMatch(folded);
  const rooms = roomsInfo?.rooms;
  const parking = /паркинг|parking|гараж|garage/iu.test(`${cyr} ${raw}`);
  const cue = interruptedPropertyCue(folded);
  const seen = interruptedSeenCue(folded);
  const question = interruptedQuestionKind(folded);
  const targetSpecified = eb !== undefined || area !== undefined || rooms !== undefined || parking;

  const components = {
    ...(area ? { area } : {}),
    ...(eb !== undefined ? { eb } : {}),
    ...(rooms !== undefined ? { rooms } : {}),
    parking,
    targetSpecified,
  };
  const build = (
    form: string,
    refKind: InterruptedServeResolution['refKind'],
    intent: InterruptedServeResolution['intent'],
  ): InterruptedStructuralMatch => ({
    form, kind: 'interruption', ...(refKind ? { refKind } : {}), ...(intent ? { intent } : {}),
    ...components,
  });

  if (question === 'per_m2') return build('new_question_per_m2', 'new_question', 'per_m2');
  if (question === 'availability') return build('new_question_availability', 'new_question', 'availability');
  if (question === 'price') return build('new_question_price', 'new_question', 'price');
  if (interruptedCheaperCue(folded)) return build('new_criterion_cheaper', 'new_criterion', 'cheaper');
  if (eb !== undefined) return build('property_ref_eb', 'property_ref', 'property');
  if (seen && area) return build('property_ref_seen', 'property_ref', 'property');

  const ref = cue || seen;
  if (ref) {
    if (parking) return build('property_ref_feature', 'property_ref', 'feature');
    if (area && rooms !== undefined) {
      const areaBeforeRooms = areaInfo !== undefined && roomsInfo !== undefined && areaInfo.index < roomsInfo.index;
      return build(areaBeforeRooms ? 'property_ref_area_rooms' : 'property_ref_rooms_area', 'property_ref', 'property');
    }
    if (area) return build('property_ref_area', 'property_ref', 'property');
    if (rooms !== undefined) return build('property_ref_rooms', 'property_ref', 'property');
  }
  if (area) return build('new_criterion_area', 'new_criterion', 'area');
  if (parking) return build('new_criterion_feature', 'new_criterion', 'feature');

  const resume = interruptedResumeOf(folded);
  if (resume) {
    return {
      form: resume.form, kind: 'resume', intent: 'resume', resumeCommand: resume.resumeCommand,
      parking: false, targetSpecified: false,
    };
  }
  return undefined;
}

function parseInterruptedServeHit(text: string, folded: string): InterruptedServeResolution | undefined {
  const hits = matchAllClassForms(folded, 'interrupted-serve');
  if (hits.length === 0) return undefined;
  const ranked = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length);
  const best = ranked[0]!;
  const meta = INTERRUPTED_SERVE_FORM_KIND[best.form];
  if (!meta) return undefined;
  const variants = [best.variant, ...ranked.map(h => h.variant)];
  const area = variants.map(v => interruptedAreaOf(v)).find(Boolean);
  const eb = interruptedEbOf(folded, best.variant, ...variants.slice(1, 4));
  const rooms = meta.refKind === 'property_ref'
    ? interruptedRoomsOf(text, best.variant)
    : undefined;
  const parking = meta.intent === 'feature';
  return {
    ...meta,
    form: best.form,
    variant: best.variant,
    matched: [...new Set(hits.map(h => h.variant))],
    ...(area ? { area } : {}),
    ...(eb !== undefined ? { eb } : {}),
    ...(rooms !== undefined ? { rooms } : {}),
    parking,
    targetSpecified: eb !== undefined || area !== undefined || rooms !== undefined || parking,
  };
}

export function parseInterruptedServeClass(text: string): InterruptedServeResolution | undefined {
  const folded = foldInterruptedServeText(text);
  const structural = parseInterruptedServeStructure(text);
  const hits = matchAllClassForms(folded, 'interrupted-serve');
  const hitVariants = [...new Set(hits.map(h => h.variant))];
  if (structural) {
    // A fused-spacing or badly misspelled row can match the clause (a question
    // marker) while hiding the area/EB/rooms inside one token. The canonical
    // lexicon hit for the SAME form carries those target facts; merge only
    // the missing ones so the compositional reading stays primary.
    const hit = parseInterruptedServeHit(text, folded);
    const enriched = { ...structural };
    if (hit && hit.form === structural.form) {
      if (enriched.area === undefined && hit.area !== undefined) enriched.area = hit.area;
      if (enriched.eb === undefined && hit.eb !== undefined) enriched.eb = hit.eb;
      if (enriched.rooms === undefined && hit.rooms !== undefined) enriched.rooms = hit.rooms;
      if (!enriched.parking && hit.parking) enriched.parking = true;
      enriched.targetSpecified = enriched.eb !== undefined || enriched.area !== undefined
        || enriched.rooms !== undefined || enriched.parking;
    }
    return {
      ...enriched,
      variant: hits[0]?.variant ?? folded.trim(),
      matched: hitVariants.length > 0 ? hitVariants : [folded.trim()],
    };
  }
  return parseInterruptedServeHit(text, folded);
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

export function parseVisitProtocolForSetClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'visit-protocol-for-the-set');
}

export function parseOneMoreToServeClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'one-more-to-serve');
}

export function parseTheNextTwoWhenThereIsOneClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'the-next-two-when-there-is-one');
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

const OFFER_BASE_FILLER = /^(?:ми|mi|ги|gi|ви|vi|ве|ve|дај|daj|дајте|dajte|прикажи|prikazi|покажи|pokazi|кажи|kazi|show|tell|give|me|them|it|the|a|an|one|of|for|to|please|молам|molam|можам|mozam|само|samo|и|i|на|na|за|za|по|po|од|od|сите|site|all|per)$/iu;
const OFFER_PRICE_MARK = /^(?:цен[а-я]*|price|prices|rate|rates)$/iu;
const OFFER_UNIT_MARK = /^(?:квадрат[а-я]*|м2|м²|m2|м²|square|meter|metre|sqm)$/iu;
const OFFER_ACCEPT_MARK = /^(?:сакам|sakam|сакате|sakate|да|da|може|moze|во|vo|red|yes|ok|please|sure|go|ahead)$/iu;
const OFFER_SAW_TOKENS = /^(?:тој|тоа|таа|онаа|станов|што|го|ја|видов|видев|the|one|i|that|saw|of)$/iu;

/** Structural reader for a follow-up to the recorded offer. It reads the
 *  intent (rate / comparison / details / last / seen / this / that / both /
 *  list / accept) and the command fillers in ANY order, provided every token
 *  belongs to the intent family. Negative words return undefined so the
 *  refusal lane keeps its contract. */
function parseOfferedFollowUpStructure(text: string): OfferedFollowUpResolution | undefined {
  const folded = foldClassTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  // Token tests read the camel-case-normalised pair (raw keeps English words
  // intact; cyr maps Latin Macedonian into Cyrillic) WITHOUT canonicalFold's
  // ambiguous consonant fold — «прикажи» must stay «прикажи», not «прикази».
  const rawTokens = raw ? raw.split(/\s+/u) : [];
  const cyrTokens = cyr ? cyr.split(/\s+/u) : [];
  const tokenCount = Math.max(rawTokens.length, cyrTokens.length);
  if (tokenCount === 0) return undefined;
  const anyTok = (i: number, re: RegExp): boolean => re.test(rawTokens[i] ?? '') || re.test(cyrTokens[i] ?? '');
  const someTok = (re: RegExp): boolean => {
    for (let i = 0; i < tokenCount; i++) if (anyTok(i, re)) return true;
    return false;
  };
  if (someTok(/^(?:не|no|not|don't|dont|nemoj|без|without)$/iu)) return undefined;
  const has = (re: RegExp): boolean => re.test(cyr) || re.test(raw);
  const hit = (form: OfferedFollowUpResolution['form'], kind: OfferedFollowUpResolution['kind']): OfferedFollowUpResolution =>
    ({ kind, form, variant: folded.trim(), matched: [] });
  const allAllowed = (allowed: RegExp): boolean => {
    for (let i = 0; i < tokenCount; i++) {
      if (anyTok(i, OFFER_BASE_FILLER) || anyTok(i, OFFER_ACCEPT_MARK) || anyTok(i, allowed)) continue;
      return false;
    }
    return true;
  };
  const hasPrice = someTok(OFFER_PRICE_MARK);
  const hasUnit = someTok(OFFER_UNIT_MARK);
  if (hasPrice && (hasUnit || someTok(/^(?:rate|rates)$/iu))
    && allAllowed(/^(?:цен[а-я]*|price|prices|rate|rates|квадрат[а-я]*|м2|м²|m2|m²|square|meter|metre|sqm)$/iu)) {
    return hit('named_rate', 'named');
  }
  if (someTok(/^(?:компараци[а-я]*|споредб[а-я]*|compare|comparison|спореди)$/iu)
    && allAllowed(/^(?:компараци[а-я]*|споредб[а-я]*|compare|comparison|спореди)$/iu)) {
    return hit('named_comparison', 'named');
  }
  if (someTok(/^(?:детал[а-я]*|detail|details|инфо|info|more|повеќе)$/iu)
    && allAllowed(/^(?:детал[а-я]*|detail|details|инфо|info|more|повеќе)$/iu)) {
    return hit('named_details', 'named');
  }
  if (has(/(?:тој|тоа|таа|онаа|станов|the)\s+(?:(?:што|that)\s+)?(?:(?:го|ја|i)\s+)?(?:видов|видев|saw)/u)
    && allAllowed(OFFER_SAW_TOKENS)) {
    return hit('named_saw_one', 'named');
  }
  if (someTok(/^(?:последниот|последн[а-я]*|last)$/iu)
    && allAllowed(/^(?:последниот|последн[а-я]*|last|стан|flat|one)$/iu)) {
    return hit('named_last_one', 'named');
  }
  if (someTok(/^(?:двата|двете|both)$/iu)
    && allAllowed(/^(?:двата|двете|both)$/iu)) {
    return hit('named_both', 'named');
  }
  if (someTok(/^(?:овој|оваа|ова|this)$/iu)
    && allAllowed(/^(?:овој|оваа|ова|this|one)$/iu)) {
    return hit('named_this_one', 'named');
  }
  if (someTok(/^(?:тој|таа|тоа|that)$/iu)
    && allAllowed(/^(?:тој|таа|тоа|that|one)$/iu)) {
    return hit('named_that_one', 'named');
  }
  if ((someTok(/^(?:листа|листата|list)$/iu) || hasPrice)
    && allAllowed(/^(?:листа[а-я]*|list|цен[а-я]*|price|prices)$/iu)) {
    return hit('named_list', 'named');
  }
  if (someTok(OFFER_ACCEPT_MARK)
    && allAllowed(/^(?:сакам|sakam|сакате|sakate|да|da|може|moze|во|vo|red|yes|ok|please|sure|go|ahead)$/iu)) {
    return hit('accept_bare', 'accept');
  }
  return undefined;
}

export function parseOfferedFollowUpClass(text: string): OfferedFollowUpResolution | undefined {
  const raw = String(text ?? '');
  if (!raw.trim()) return undefined;
  const folded = foldClassTypos(raw);
  const hits = matchAllClassForms(folded, 'offered-follow-up');
  const structural = parseOfferedFollowUpStructure(raw);
  if (structural) {
    const best = [...hits].sort((a, b) =>
      tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0];
    return {
      ...structural,
      variant: best?.variant ?? structural.variant,
      matched: hits.length > 0 ? hits.map(h => h.variant) : structural.matched,
    };
  }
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
/** Structural status/release reader: a sold/withdrawn/taken/available/status
 *  predicate or a release-time question in ANY order, when the message names
 *  an EB or refers to the property (него/неа/it/уште/статус/или/or). Exact
 *  lexicon rows (including fused typos) remain the fallback. */
function soldOrWithdrawnStructure(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  const has = (re: RegExp): boolean => re.test(cyr) || re.test(raw);
  // A correction reminder («91 not taken in consideration», «91 не е земен во
  // предвид») carries the word "taken" but is NOT a sold/taken status ask:
  // the named-entity correction lane owns it and binds the corrected EB.
  if (has(/(?:not\s+taken\s+in(?:to)?\s+consideration|wasn'?t\s+taken\s+into\s+consideration|did\s+not\s+take|didn'?t\s+take|не\s+е\s+земен[а]?|не\s+е\s+земено|не\s+си\s+го\s+зел[а]?|не\s+зема\s+во\s+предвид)/u)) return undefined;
  const status = has(/(?:продаден|продадена|продадено|продадени|тргнат|тргната|повлечен|повлечена|изнајмен|изнајмена|издаден|издадена|резервиран|резервирана|активен|активна|зафатен|зафатена|достапен|достапна|достапно|слободен|слободна|слободно|sold|taken|withdrawn|rented|reserved|available|free|active|gone)/u);
  const releaseCue = has(/(?:кога|when|од\s+кога|од\s+кој\s+датум|from\s+(?:which|what)\s+date|until\s+when)/u);
  const releasePred = has(/(?:слободен|слободна|слободно|достапен|достапна|достапно|ослободи|ослободува|празни|излегува|враќа|available|free|released)/u);
  const whatAbout = has(/(?:што\s+е\s+со|што\s+се\s+случи\s+со|what\s+about|what\s+happened)/u);
  const question = has(/(?:дали|\bли\b|\?|кога|when|what\s+about|what\s+happened|(?:^|\s)(?:is|are|was|were|has|have|does|did|will|can)\b)/u);
  // A number is a property subject only when it can be an EB (10..9999) and is
  // not a clock or an open-window hour («SLOBODNA SUM OD 5 SAAT PA NATAKA» /
  // «OD 19 PA NATAKA»): the time belongs to visit scheduling, not to status.
  const ebSubject = [...cyr.matchAll(/(?:^|\D)(\d{1,5})(?!\d)/gu)].some(m => {
    const n = Number(m[1]);
    if (n < 10 || n > 9999) return false;
    const idx = (m.index ?? 0) + m[0].length - m[1]!.length;
    const after = cyr.slice(idx + m[1]!.length, idx + m[1]!.length + 14);
    const before = cyr.slice(Math.max(0, idx - 6), idx);
    if (/^\s*(?::|саат|саати|saat|sati|час|часот|min|мин)/u.test(after)) return false;
    if (/(?:^|\s)(?:od|од)\s*$/u.test(before)
      && /^\s*(?:pa|па|на)?\s*(?:nataka|natamu|понатака|натака|натаму)/u.test(after)) return false;
    return true;
  });
  const subject = ebSubject
    || has(/(?:него|неа|тој|таа|тоа|станот|куќата|недвижноста|уште|сеуште|статус|\bor\b|или|it|flat|property|still)/u);
  if (!status && !releasePred) return undefined;
  if (!status && !whatAbout) return undefined;
  if (!question && !whatAbout && !subject) return undefined;
  if (!subject && !whatAbout && !releaseCue) return undefined;
  const script = scriptOf(text) === 'Cyrillic' ? 'Cyrillic' : 'Latin';
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : 'latin';
  const form = releaseCue ? 'release_date_question' : 'status_question';
  return { form, variant: folded.trim(), bucket, script, language: 'Macedonian' };
}

export function parseSoldOrWithdrawn(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(text);
  return soldOrWithdrawnStructure(text)
    ?? matchClassVariant(folded, 'sold-or-withdrawn')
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
    const correctionCue = /(?:не\s+е\s+земен[а]?|не\s+е\s+земено|не\s+си\s+го\s+зел[а]?|не\s+зема\s+во\s+предвид|not\s+taken\s+in(?:to)?\s+consideration|wasn'?t\s+taken\s+into\s+consideration|did\s+not\s+take|didn'?t\s+take)/u;
    if (correctionCue.test(s)) {
      const corrected = namedNumbers(s).filter(n => n >= 10);
      if (corrected.length === 1) {
        return { form: 'correction_reminder', ebs: corrected, needsReferent: false, deictic: false, matched: [] };
      }
    }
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
/** Structural plot-request reader: a plot noun (плац/земјиште/парцел/plot/
 *  land plot) plus any request/search verb in any order. The lexicon rows
 *  stay as the fallback for the canonical price-only shapes. */
function platzAreaStructure(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  const has = (re: RegExp): boolean => re.test(cyr) || re.test(raw);
  const plot = has(/(?<![\p{L}])(?:плац\p{L}*|земјишт\p{L}*|парцел\p{L}*|plac\p{L}*|zemjist\p{L}*|plot\p{L}*|land\s+plot\p{L}*|parcel\p{L}*)/u);
  if (!plot) return undefined;
  const request = has(/(?<![\p{L}])(?:сака\p{L}*|бара\p{L}*|треб\p{L}*|куп\p{L}*|изнајм\p{L}*|кириј\p{L}*|saka\p{L}*|bara\p{L}*|treb\p{L}*|kup\p{L}*|iznajm\p{L}*|want|need|look(?:ing)?|search|buy|rent|for\s+sale)/u);
  if (!request) return undefined;
  // A negated request («не сакам плац») is not a plot request.
  if (has(/(?<![\p{L}])(?:не|no|not|don't|dont)\s+(?:сака\p{L}*|бара\p{L}*|треб\p{L}*|куп\p{L}*|want|need|buy|rent|look)/u)) return undefined;
  const script = scriptOf(text) === 'Cyrillic' ? 'Cyrillic' : 'Latin';
  return {
    form: 'plac_request',
    variant: folded.trim(),
    bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
    script,
    language: 'Macedonian',
  };
}

export function parsePlatzAreaClass(text: string): ClassVariantHit | undefined {
  return platzAreaStructure(text) ?? matchClassVariant(foldKnownTypos(text), 'platz-area');
}
export function parseDbeToldYouClass(text: string): ClassVariantHit | undefined {
  return matchClassVariant(foldKnownTypos(text), 'dbe-told-you');
}
/** Structural house-search reader: a house noun plus a place anchor (near /
 *  close to / накај + place, or a locative area phrase) in any order. A past/
 *  seen/forgot specific reference keeps the helpful lane. */
function placeRingHouseStructure(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  const has = (re: RegExp): boolean => re.test(cyr) || re.test(raw);
  const house = has(/(?<![\p{L}])(?:куќ\p{L}*|кук\p{L}*|kukj\p{L}*|kuka\p{L}*|house\p{L}*|home\p{L}*)/u);
  if (!house) return undefined;
  // A specific past/seen property reference is not a new house search.
  if (has(/(?<![\p{L}])(?:имав\p{L}*|имаше|имавме|видов|видев|заборав\p{L}*|you\s+had|there\s+(?:was|were)|saw|seen|forgot)/u)) return undefined;
  if (has(/(?<![\p{L}])(?:куќата|станот|куќава|the\s+house)/u)) return undefined;
  const near = has(/(?<![\p{L}])(?:близ\p{L}*|bliz\p{L}*|накај|nakaj|кон\b|near|close\s+to)\s+(?:на\s+|na\s+)?[\p{L}]/u);
  const area = interruptedAreaMatch(folded);
  if (!near && !area) return undefined;
  const script = scriptOf(text) === 'Cyrillic' ? 'Cyrillic' : 'Latin';
  return {
    form: near ? 'house_near_place' : 'house_area_search',
    variant: folded.trim(),
    bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
    script,
    language: 'Macedonian',
  };
}

export function parsePlaceRingHouseClass(text: string): ClassVariantHit | undefined {
  return placeRingHouseStructure(text) ?? matchClassVariant(foldClassTypos(text), 'place-ring-house');
}
function whichNeighborhoodStructure(text: string): ClassVariantHit | undefined {
  const folded = foldKnownTypos(text);
  const clean = (s: string): string => s.toLowerCase().replace(/[?!.,;:]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const raw = clean(folded);
  const cyr = clean(normalizeMc(folded));
  const has = (re: RegExp): boolean => re.test(cyr) || re.test(raw);
  const which = has(/(?:^|\s)(?:која|кои|кој|which)(?:\s|$)/u);
  const where = has(/(?:^|\s)(?:каде|where)(?:\s|$)/u);
  const hood = has(/(?:населб|neighbo(?:u)?rhood|areas?\b)/u);
  const have = has(/(?:имате|има|имаат|имаш|have|has|is\s+there|do\s+you\s+have)/u);
  const prop = has(/(?:куќ|стан|плац|деловн|house|houses|apartment|flat|plot|business|property|properties)/u);
  if (!(which || where) || !have || !prop) return undefined;
  if (which && !hood) return undefined;
  const plural = has(/(?:населби|neighbo(?:u)?rhoods|areas\b)/u);
  const script = scriptOf(text) === 'Cyrillic' ? 'Cyrillic' : 'Latin';
  return {
    form: plural ? 'which_areas_have_type' : 'which_neighborhood_has',
    variant: folded.trim(),
    bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
    script,
    language: 'Macedonian',
  };
}

export function parseWhichNeighborhoodClass(text: string): ClassVariantHit | undefined {
  return whichNeighborhoodStructure(text) ?? matchClassVariant(foldKnownTypos(text), 'which-neighborhood');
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
// ── CLASS SALE/RENT MISMATCH CORRECTION ──────────────────────────────────────
export interface SaleRentMismatchResolution {
  form: string;
  variant: string;
  bucket: Bucket;
  askedService: 'buy' | 'rent';
  correction: boolean;
  eb?: number;
}

export function parseSaleRentMismatchClass(text: string): SaleRentMismatchResolution | undefined {
  const hit = matchClassVariant(text, 'sale-rent-mismatch-correction');
  if (!hit) return undefined;
  const askedService: 'buy' | 'rent' = hit.form.startsWith('sale_ask') ? 'buy'
    : hit.form.startsWith('rent_ask') ? 'rent'
      : hit.form === 'correction_to_rent' ? 'rent' : 'buy';
  const ebMatch = hit.variant.match(/(?<!\d)(\d{2,4})(?!\d)/u);
  const eb = ebMatch ? parseInt(ebMatch[1]!, 10) : undefined;
  return {
    form: hit.form, variant: hit.variant, bucket: hit.bucket,
    askedService, correction: hit.form.startsWith('correction_'),
    ...(eb !== undefined ? { eb } : {}),
  };
}

// ── CLASS DISCOVERY ANSWER UNDERSTANDING ─────────────────────────────────────
export interface DiscoveryAnswerResolution {
  form: string;
  variant: string;
  bucket: Bucket;
  service?: 'rent';
  bedrooms?: number;
  bedroomsPlus?: number;
  budget?: string;
}

const DISCOVERY_NUMBER_WORDS: Record<string, number> = {
  'една': 1, 'еден': 1, 'едно': 1, 'edna': 1, 'eden': 1, 'edno': 1, 'one': 1,
  'две': 2, 'два': 2, 'dve': 2, 'dva': 2, 'two': 2,
  'три': 3, 'tri': 3, 'three': 3,
  'четири': 4, 'chetiri': 4, 'cetiri': 4, 'four': 4,
  'пет': 5, 'pet': 5, 'five': 5,
};

function discoveryBedroomCount(canonical: string): number | undefined {
  const toks = canonical.toLowerCase().split(/[^\p{L}\p{N}+]+/u).filter(Boolean);
  for (const tok of toks) {
    const clean = tok.replace(/\+/gu, '');
    if (/^\d+$/u.test(clean)) {
      const n = parseInt(clean, 10);
      if (n >= 1 && n <= 8) return n;
      continue;
    }
    const word = DISCOVERY_NUMBER_WORDS[clean];
    if (word !== undefined) return word;
  }
  return undefined;
}

export function parseDiscoveryAnswerClass(text: string): DiscoveryAnswerResolution | undefined {
  const folded = foldClassTypos(text);
  const haveCompact = compactFold(folded);
  // A DISCOVERY ANSWER IS THE WHOLE MESSAGE, NOT A PREFIX OF A LONGER ONE:
  // bare «две» must not match «две соби» (the dbe class owns the direct room
  // count) and «две спални» must not match «две спални ти кажав» (the told-you
  // class owns the correction). Generated fused rows keep equal compact length.
  const haveTokens = tokensOf(folded).length;
  const hits = matchAllClassForms(folded, 'discovery-answer-understanding')
    .filter(h => {
      const wantCompact = compactFold(h.variant);
      const wantTokens = tokensOf(h.variant).length;
      // Full-message coverage: same token count (typo/numeral rows), or the
      // same compact key (fused-spacing row). «2 соби» has 2 tokens against
      // the bare variant «2» (1 token, different compact key) and is rejected.
      if (haveTokens === wantTokens) return true;
      return haveCompact === wantCompact;
    });
  if (hits.length === 0) return undefined;
  // «2+ bedrooms» and «2 bedrooms» tokenize to the same two tokens because '+'
  // is a separator in the shared fold. A plus marker in the raw text decides
  // the open-minimum form; otherwise a longer plus variant ("dve ili povekje")
  // still beats the bare exact variant ("dve"), and equal-length collisions
  // prefer the non-plus form.
  const plusSignal = /\+/u.test(text)
    || /(?:^|\s)(?:or\s+more|more|plus|at\s+least|minimum|najmalku|najmalce|barem|povekje|poveke|повеќе|повече|најмалку|најмалце|барем|минимум)(?![\p{L}])/iu.test(text);
  const ranked = [...hits].sort((a, b) => {
    const aPlus = a.form.includes('plus') ? 1 : 0;
    const bPlus = b.form.includes('plus') ? 1 : 0;
    const aLen = tokensOf(a.variant).length;
    const bLen = tokensOf(b.variant).length;
    if (aLen !== bLen) return bLen - aLen;
    if (plusSignal && aPlus !== bPlus) return bPlus - aPlus;
    if (!plusSignal && aPlus !== bPlus) return aPlus - bPlus;
    return b.variant.length - a.variant.length;
  });
  const hit = ranked[0]!;
  const canonical = hit.variant;
  const lower = canonical.toLowerCase();
  const hasBedrooms = hit.form.startsWith('combined_') || hit.form.startsWith('bedrooms_');
  const hasRent = hit.form.includes('rent');
  const out: DiscoveryAnswerResolution = { form: hit.form, variant: canonical, bucket: hit.bucket };
  if (hasRent && /(?:кириј|kirij|rent|изнајм|iznajm)/iu.test(canonical)) out.service = 'rent';
  if (hasBedrooms) {
    const n = discoveryBedroomCount(canonical);
    if (n === undefined) return undefined;
    // Bedroom nouns use the feed's ROOMS convention (two bedrooms = 3 rooms).
    // A ROOM noun (соби/соба/soba/sobi/room/rooms) without the bedroom word is
    // already a room count. The old regex matched only the exact spelling
    // «соби» with an ASCII \b (which does not bound Cyrillic words), so the
    // family/typo forms «две соба», «две соби» and «two room» were read as
    // BEDROOMS and became 3 rooms — «DVE SOBI» then missed every 2-room home.
    // Match the whole room-noun family with Unicode letter boundaries and let
    // the BEDROOM family (спални/spalni/bedroom) keep the +1 convention.
    const roomsNoun = /(?<![\p{L}])(?:соб\p{L}*|sob\p{L}*|room\p{L}*)(?![\p{L}])/iu.test(canonical)
      && !/(?<![\p{L}])(?:спалн\p{L}*|spaln\p{L}*|bedroom\p{L}*)(?![\p{L}])/iu.test(canonical);
    const rooms = roomsNoun ? n : n + 1;
    if (hit.form.includes('plus')) out.bedroomsPlus = rooms;
    else out.bedrooms = rooms;
  }
  if (hasRent) {
    const figures = [...canonical.matchAll(/\d[\d\s.,]*/gu)]
      .map(m => Number(m[0].replace(/[\s,]/gu, '').replace(/\.(?=\d{3}(?:\D|$))/gu, '')))
      .filter(n => Number.isFinite(n) && n >= 10 && n <= 100000);
    if (figures.length > 0) out.budget = String(Math.max(...figures));
  }
  return out;
}

// ── CLASS PROPERTY TYPE FILTER ───────────────────────────────────────────────
export interface PropertyTypeFilterResolution {
  form: string;
  variant: string;
  bucket: Bucket;
  type?: 'house' | 'business';
  budget?: string;
}

export function parsePropertyTypeFilterClass(text: string): PropertyTypeFilterResolution | undefined {
  const hit = matchClassVariant(foldClassTypos(text), 'property-type-filter');
  if (!hit) return undefined;
  const canonical = hit.variant;
  const type = hit.form.startsWith('business_') ? 'business'
    : hit.form.startsWith('house_search_') ? 'house' : undefined;
  const m = canonical.match(/\d[\d\s.,]*/u);
  let budget: string | undefined;
  if (m) {
    const n = Number(m[0].replace(/[\s,]/gu, '').replace(/\.(?=\d{3}(?:\D|$))/gu, ''));
    if (Number.isFinite(n) && n >= 10 && n <= 100000) budget = String(Math.round(n));
  }
  return {
    form: hit.form, variant: canonical, bucket: hit.bucket,
    ...(type ? { type } : {}),
    ...(budget ? { budget } : {}),
  };
}

/** Whole-message class coverage: every token of the class row is present in
 *  the message (typo/numeral rows keep the token count; fused-spacing rows keep
 *  the compact key). A class phrase must never match inside a longer sentence. */
function wholeMessageClassCoverage(text: string, variant: string): boolean {
  if (tokensOf(text).length === tokensOf(variant).length) return true;
  if (compactFold(text) === compactFold(variant)) return true;
  // Fused-spacing rows with an intervocalic «в» (e.g. «немавеќе» vs
  // «нема веќе»): canonicalFold drops the в only after the words are fused, so
  // compare the separator-stripped forms on BOTH sides (the same v-drop applies).
  const haveFused = fusedFold(text);
  const wantFused = fusedFold(variant);
  if (haveFused === wantFused) return true;
  // COMBINATION TYPO ROWS (spacing + misspelling, the generator's opt-in
  // combo): «mozelipomalaprocizija» is the whole phrase fused AND with one
  // letter slip. The inner phrase matcher already allows one slip on the fused
  // form; the coverage gate must apply the same one-slip rule or the generated
  // row can match the class but is then rejected as “not the whole message”.
  // Digit runs must still agree exactly — a different number is never a slip.
  // A one-slip gate on the fused string alone would swallow an extra word:
  // «DOSTAPEN E» is «достапен» + the clitic «E», not the one-word phrase
  // «достапен» with a typo, which stole a bare availability ack into the
  // informed-client class. The fused-spacing shape is ONE input token; for a
  // spaced input the token counts must agree and no short function word may
  // be extra. Digit runs must still agree exactly — a different number is
  // never a slip.
  const haveTokens = tokensOf(text);
  const wantTokens = tokensOf(variant);
  const fusedShapeOk = haveTokens.length === 1
    || (haveTokens.length === wantTokens.length
      && haveTokens.every(t => t.length > 2 || wantTokens.includes(t)));
  const digitRuns = (s: string): string => (s.match(/\d+/gu) ?? []).join(',');
  // One-slip matching follows tokenMatches' short-word rule: never fuzz an
  // answer shorter than four letters («нова» must not become the English
  // refusal variant «no» just because canonicalFold drops the в).
  if (fusedShapeOk
    && Math.min(haveFused.length, wantFused.length) >= 4
    && digitRuns(haveFused) === digitRuns(wantFused)
    && Math.abs(haveFused.length - wantFused.length) <= 1
    && editDistanceAtMost1(haveFused, wantFused)) return true;
  return false;
}

// ── CLASS LOCATION FOR THE SET ───────────────────────────────────────────────
export interface LocationForSetResolution extends ClassVariantHit {}

export function parseLocationForSetClass(text: string): LocationForSetResolution | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  const hits = matchAllClassForms(folded, 'location-for-the-set')
    .filter(h => wholeMessageClassCoverage(folded, h.variant));
  if (hits.length === 0) return undefined;
  const best = [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length || b.variant.length - a.variant.length)[0]!;
  return best;
}

// ── CLASS MULTIPLE QUESTIONS ALL ANSWERED ────────────────────────────────────
export interface MultipleQuestionsResolution extends ClassVariantHit {
  /** Canonical feature names in the order the client asked them. */
  features: string[];
}

function featuresAskedInVariant(variant: string): string[] {
  const raw = String(variant ?? '');
  const found: Array<{ feature: string; index: number }> = [];
  const climate = /(?:клим\p{L}*|klim\p{L}*|air\s*condition\p{L}*|cooling)/iu.exec(raw);
  if (climate) found.push({ feature: 'клима', index: climate.index });
  const heating = /(?:парно\p{L}*|parno\p{L}*|грее\p{L}*|greenj\p{L}*|grej\p{L}*|heat\p{L}*)/iu.exec(raw);
  if (heating) found.push({ feature: 'греење', index: heating.index });
  return found.sort((a, b) => a.index - b.index).map(x => x.feature);
}

export function parseMultipleQuestionsClass(text: string): MultipleQuestionsResolution | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  const hits = matchAllClassForms(folded, 'multiple-questions-all-answered')
    .filter(h => wholeMessageClassCoverage(folded, h.variant))
    .map(h => ({ hit: h, features: featuresAskedInVariant(h.variant) }))
    .filter(x => x.features.length > 0);
  if (hits.length === 0) return undefined;
  const best = [...hits].sort((a, b) =>
    tokensOf(b.hit.variant).length - tokensOf(a.hit.variant).length
    || b.hit.variant.length - a.hit.variant.length)[0]!;
  return { ...best.hit, features: best.features };
}

export function parseTerminalEchoClass(text: string): ClassVariantHit | undefined {
  const t = String(text ?? '');
  const hit = matchClassVariant(t, 'terminal-echo');
  const gutters = (t.match(/[\u2500-\u257F\u2580-\u259F]/gu) ?? []).length;
  const header = /(?:^|\n)\s*\[\d{1,2}:\d{2}\]\s*(?:[\p{L}]{3,20})/iu.test(t);
  if (gutters < 2 && !header) return hit;
  const script = scriptOf(t);
  return {
    form: gutters >= 2 ? 'screen_echo_gutter' : 'screen_echo_header',
    variant: hit?.variant ?? t,
    bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
    script,
    language: 'Macedonian',
  };
}

// ── SIX CLASSES (fee-nag deterministic, fee-nag caught, owner price change,
// owner availability, owner term confirmation, see-you-there) ───────────────
// Every parser runs the shared typo fold + the class lexicon and, except the
// owner price change (which is an owner sentence that carries the new figure
// inside surrounding words), requires whole-message coverage so a random echo
// of one lexicon token never claims a turn.

function bestWholeClassHit(folded: string, cls: string): ClassVariantHit | undefined {
  const hits = matchAllClassForms(folded, cls)
    .filter(h => wholeMessageClassCoverage(folded, h.variant));
  if (hits.length === 0) return undefined;
  return [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length
    || b.variant.length - a.variant.length)[0]!;
}

/** CLASS fee-surprise (the 12:19 capture): the surprised reaction to the
 *  disclosed visit fee. It is explanation traffic (fee.why), never resistance;
 *  the class table is the acceptance map for both the copula and copula-less
 *  forms. */
// Structural fee-surprise reader: a novelty/practice reaction («ова е сосема
// ново», «ова е нова појава», «first time i hear about this fee») in any word
// order, both scripts and English. Only the small reaction vocabulary is
// accepted, so a fee complaint with an unrelated word stays a nag.
export function parseFeeSurpriseClass(text: string): ClassVariantHit | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'fee-surprise');
  if (hit) return hit;
  const { latToks, cyrToks, lat } = structView(folded);
  const cyrAllowed = new Set([
    'ова', 'оваа', 'тоа', 'е', 'нешто', 'ново', 'нова', 'новата', 'новина',
    'за', 'мене', 'ми', 'практика', 'практиката', 'пракса', 'праксата',
    'појава', 'појавата', 'процедура', 'процедурата', 'церемонија',
    'прв', 'пат', 'слушам', 'слушнав', 'гледам', 'видов', 'ваков', 'ваква',
    'вакво', 'надоместок', 'надоместокот', 'такса', 'таксата',
    'посета', 'посетата', 'плаќање', 'плаќањето', 'не', 'сум',
    'навистина', 'стварно', 'баш', 'сосема', 'потполно', 'тотално', 'целосно',
    // THE «WHAT IS THIS NOW» SURPRISE (live [19:57]): the client reacts to the
    // fee disclosure with «ШТО Е СЕГА ПА ОВА ?» / «ШТО Е ОВА ПА СЕГА ?» — a
    // question-word + copula + demonstrative + discourse particle family, in
    // any order, both scripts through normalizeMc.
    'што', 'сега', 'па', 'пак', 'значи',
  ]);
  if (cyrToks.length > 0 && cyrToks.length <= 12 && allTokensIn(cyrToks, cyrAllowed)) {
    const novelty = hasAnyToken(cyrToks, ['ново', 'нова', 'новата', 'новина']);
    const practice = hasAnyToken(cyrToks, ['нешто', 'практика', 'практиката', 'пракса', 'праксата', 'појава', 'појавата', 'процедура', 'процедурата']);
    const demonstrative = hasAnyToken(cyrToks, ['ова', 'оваа', 'тоа']);
    const firstTime = hasAnyToken(cyrToks, ['прв']) && hasAnyToken(cyrToks, ['пат']);
    if (novelty && (practice || demonstrative || firstTime)) {
      return structuralHit(raw, 'surprise_reaction', false);
    }
    const whatNow = hasAnyToken(cyrToks, ['што']) && hasAnyToken(cyrToks, ['е']) && demonstrative
      && hasAnyToken(cyrToks, ['сега', 'па', 'пак', 'значи']);
    if (whatNow && !hasAnyToken(cyrToks, ['не', 'скапо', 'плаќам', 'одбивам'])) {
      return structuralHit(raw, 'surprise_reaction', false);
    }
  }
  const engAllowed = new Set([
    'this', 'that', 'it', 'is', 'something', 'new', 'to', 'for', 'me', 'you',
    'a', 'an', 'practice', 'procedure', 'phenomenon', 'novelty',
    'of', 'before', 'first', 'time', 'hearing', 'hear', 'about',
    'viewing', 'fee', 'charge', 'isnt', 'that\'s', 'thats', 'to', 'me',
    'completely', 'totally', 'quite', 'really', 'the', 'this', 'it', 'i', 'am', 'im',
    'what', 'whats', 'now', 'again', 'then', 'all', 'about', 'heck', 'going', 'on', 'here',
  ]);
  if (lat && /^[a-z0-9 ]+$/u.test(lat) && latToks.length <= 12 && allTokensIn(latToks, engAllowed)) {
    // «NEVER HEARD OF IT» is fee resistance in the legacy English detector
    // (EN_FEE_DISBELIEF_RE); only a novelty statement is fee surprise here.
    const novelty = hasAnyToken(latToks, ['new', 'novelty'])
      || (hasAnyToken(latToks, ['first']) && hasAnyToken(latToks, ['time']));
    const frame = hasAnyToken(latToks, ['this', 'that', 'something', 'practice', 'procedure', 'first']);
    if (novelty && frame && !hasAnyToken(latToks, ['too', 'expensive', 'high', 'pay', 'paying', 'refuse', 'not', 'never', 'dont', 'wont'])) {
      return structuralHit(raw, 'surprise_reaction', true);
    }
    const whatNowEn = hasAnyToken(latToks, ['what', 'whats']) && hasAnyToken(latToks, ['is'])
      && hasAnyToken(latToks, ['this', 'that', 'it']) && hasAnyToken(latToks, ['now', 'again', 'then']);
    if (whatNowEn && !hasAnyToken(latToks, ['pay', 'refuse', 'dont', 'wont', 'never', 'expensive'])) {
      return structuralHit(raw, 'surprise_reaction', true);
    }
  }
  return undefined;
}

export interface FeeNagClassResolution extends ClassVariantHit {
  cls: 'fee-nag-deterministic' | 'fee-nag-not-caught';
}

// CLASS fee-nag-not-caught — HEDGED YES (the [10:52] capture): «MNOGU VI E OVA
// AMA AJDE» — a value complaint followed by a concessive yes. The operator's
// safety rule: a nag with a possibility of yes is a NAG (one rung burned), and
// the reply must ask for a clear decision next turn (fee.decide), never read the
// hedge as consent. Productive across word order, both scripts and English:
// fee-sized value complaint + contrast connector + affirmative concession.
function parseFeeHedgedYesNag(text: string): ClassVariantHit | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const norm = (s: string): string => s.toLowerCase().replace(/[’']/gu, '')
    .replace(/[^\p{L}\s]+/gu, ' ').replace(/\s+/gu, ' ').trim();
  const cyr = norm(normalizeMc(folded));
  const latin = norm(raw);
  if (!cyr && !latin) return undefined;
  const complaint = /(?:^|\s)(?:многу|премногу|превише|прескапо|скапо|високо|висока|голема)(?=\s|$)/u.test(cyr)
    || /\b(?:too\s+much|too\s+expensive|expensive|pricey|a\s+lot|much\s+money)\b/u.test(latin);
  if (!complaint) return undefined;
  // A POSITIVE USE OF «МНОГУ» IS NOT A COMPLAINT («многу е добро, ама ајде»).
  if (/(?:многу|многу\s+е)\s+(?:добро|убаво|супер|одлично|фино)(?=\s|$)/u.test(cyr)
    || /\b(?:very|quite)\s+good\b/u.test(latin)) return undefined;
  if (/(?:^|\s)не\s+(?:е\s+)?(?:многу|скапо|прескапо|превише|премногу|високо|висока)(?=\s|$)/u.test(cyr)
    || /\bnot\s+(?:too\s+much|too\s+expensive|expensive)\b/u.test(latin)) return undefined;
  const contrast = /(?:^|\s)(?:ама|али|но|ama|ali|no)(?=\s|$)/u.test(cyr)
    || /\b(?:but|though|however)\b/u.test(latin);
  if (!contrast) return undefined;
  const concession = /(?:^|\s)(?:ајде|добро|ок|океј|во\s+ред|може|нека|важи)(?=\s|$)/u.test(cyr)
    || /\b(?:okay|ok|fine|alright|sure|yes|deal|go\s+on|let'?s\s+go)\b/u.test(latin);
  if (!concession) return undefined;
  // A NEGATED CONCESSION IS A REFUSAL, NOT A HEDGE («ама не е во ред», «but not
  // okay»). Also guard the Macedonian «не ајде»/«не може» shapes.
  if (/(?:^|\s)не\s+(?:е\s+)?(?:ајде|добро|ок|океј|во\s+ред|може|нека)(?=\s|$)/u.test(cyr)
    || /\b(?:not|no|never)\s+(?:ok|okay|fine|good|alright|deal|sure)\b/u.test(latin)) return undefined;
  const script = scriptOf(raw);
  const english = script === 'Latin'
    && /\b(?:too|much|expensive|pricey|but|okay|fine|alright|sure|this|that|for|you|it|is)\b/iu.test(latin);
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : english ? 'english' : 'latin';
  return {
    form: 'hedged_yes_nag', variant: raw.trim(), bucket, script,
    language: english ? 'English' : 'Macedonian',
  };
}

export function parseFeeNagClass(text: string): FeeNagClassResolution | undefined {
  // A SURPRISE REACTION IS NEVER A FEE NAG (AGENTS §2; live [19:57]): the
  // class parsers are also called by the route lane, so the stand-down belongs
  // here as well as in detectFeeNag. «ШТО Е СЕГА ОВА ?» / «ШТО Е ОВА СЕГА ?»
  // were in the fee-nag-deterministic lexicon and burned rung 1; the surprise
  // family is explanation traffic (fee.why), never resistance.
  if (parseFeeSurpriseClass(text)) return undefined;
  const folded = foldClassTypos(String(text ?? ''));
  for (const cls of ['fee-nag-not-caught', 'fee-nag-deterministic'] as const) {
    const hit = bestWholeClassHit(folded, cls);
    if (hit) return { ...hit, cls };
  }
  // The hedged-yes structural grammar belongs to fee-nag-not-caught: a lexicon
  // row covers the observed shape and this backs unseen paraphrases of it.
  const hedged = parseFeeHedgedYesNag(text);
  if (hedged) return { ...hedged, cls: 'fee-nag-not-caught' };
  // Productive fee-nag readers for the deterministic family: a fee challenge,
  // a fee question, a why-pay question, a high-fee complaint or a refusal in
  // ANY word order, both scripts and English. Only the small fee function and
  // content vocabulary is accepted, so a fee mention with an unrelated word
  // never becomes a nag.
  const structural = parseFeeNagDeterministicStructure(text);
  if (structural) return { ...structural, cls: 'fee-nag-deterministic' };
  return undefined;
}

function parseFeeNagDeterministicStructure(text: string): ClassVariantHit | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const { lat, latToks, cyrToks } = structView(folded);
  const cyrForms: Array<{ form: string; allowed: string[]; test: (t: string[]) => boolean }> = [
    {
      form: 'fee_challenge_source',
      allowed: ['од', 'каде', 'ова', 'оваа', 'сега', 'е', 'дојде', 'доаѓа', '500',
        'денари', 'денар', 'надоместок', 'надоместокот', 'надомест', 'такса',
        'таксата', 'цена', 'цената', 'оваа', 'глупост', 'глупоста', 'будалаштина',
        'будалаштината', 'бесмислица', 'бесмислицата', 'тоа', 'пари'],
      test: t => hasAnyToken(t, ['од']) && hasAnyToken(t, ['каде']) && hasAnyToken(t, ['ова', 'оваа', 'сега', 'дојде', 'доаѓа', '500', 'надоместок', 'надоместокот', 'надомест', 'такса', 'таксата', 'цена', 'глупост', 'будалаштина', 'бесмислица']),
    },
    {
      form: 'fee_question_why_pay',
      allowed: ['зошто', 'зашто', 'да', 'платам', 'плаќам', 'плаќа', 'плаќаат',
        'плати', 'плаќање', 'се', 'за', 'посета', 'посетата', 'морам', 'мора',
        'треба', 'ли', 'вие', 'ви', 'ги', 'пари', 'такса', 'надоместок', 'цена'],
      test: t => hasAnyToken(t, ['зошто', 'зашто']) && hasAnyToken(t, ['платам', 'плаќам', 'плаќа', 'плаќаат', 'плати']),
    },
    {
      form: 'fee_objection_high',
      allowed: ['надоместокот', 'надоместок', 'надомест', 'таксата', 'такса', 'цената',
        'цена', 'за', 'посета', 'посетата', 'е', 'висок', 'висока', 'високо', 'превисок',
        'превисока', 'превисоко', 'скапо', 'прескапо', 'прескапа', 'скапа', 'многу',
        'голем', 'голема', 'големо', '500', 'денари', 'оваа', 'ова', 'тоа', 'вие', 'барате',
        'земате', 'плаќање', 'надоместокот'],
      test: t => !hasAnyToken(t, ['не'])
        && hasAnyToken(t, ['висок', 'висока', 'високо', 'превисок', 'превисока', 'превисоко',
          'скапо', 'прескапо', 'прескапа', 'скапа', 'многу', 'голем', 'голема', 'големо'])
        && hasAnyToken(t, ['надоместок', 'надоместокот', 'надомест', 'такса', 'таксата', 'цена',
          'цената', 'посета', 'посетата', '500', 'денари', 'плаќање']),
    },
    {
      form: 'fee_question',
      allowed: ['што', 'е', 'ова', 'оваа', 'тоа', 'овој', 'оваа', 'надоместок',
        'надоместокот', 'надомест', 'такса', 'таксата', '500', 'денари', 'за', 'каков',
        'каква', 'какво', 'зошто', 'има', 'сега', 'цена', 'цената', 'плаќам', 'тоа'],
      test: t => hasAnyToken(t, ['што', 'каков', 'каква', 'какво', 'зошто'])
        && hasAnyToken(t, ['надоместок', 'надоместокот', 'надомест', 'такса', 'таксата', 'цена',
          'цената', '500', 'денари', 'ова', 'оваа', 'тоа', 'овој']),
    },
    {
      form: 'fee_refusal',
      allowed: ['не', 'нема', 'сакам', 'платам', 'плаќам', 'плаќа', 'плати', 'давам',
        'дадам', 'пари', 'надомест', 'надоместок', 'такса', 'таксата', 'за', 'посета',
        'посетата', 'одбивам', 'без', 'шанси', 'ни', 'прифаќам', 'никако', 'немам',
        'намера', 'да', 'плаќање', 'сметка'],
      test: t => hasAnyToken(t, ['не', 'нема', 'без', 'одбивам'])
        && hasAnyToken(t, ['платам', 'плаќам', 'плаќа', 'плати', 'давам', 'дадам', 'пари',
          'надомест', 'надоместок', 'такса', 'таксата', 'сметка', 'плаќање']),
    },
  ];
  for (const f of cyrForms) {
    if (cyrToks.length > 0 && cyrToks.length <= 16 && allTokensIn(cyrToks, new Set(f.allowed)) && f.test(cyrToks)) {
      return structuralHit(raw, f.form, false);
    }
  }
  if (lat && /^[a-z0-9 ]+$/u.test(lat) && latToks.length <= 16) {
    const engForms: Array<{ form: string; allowed: string[]; test: (t: string[]) => boolean }> = [
      {
        form: 'fee_challenge_source',
        allowed: ['where', 'from', 'does', 'do', 'did', 'this', 'that', 'the', 'fee',
          'charge', 'come', 'comes', 'is', 'now', '500', 'denars', 'nonsense', 'crap',
          'absurdity', 'rubbish', 'it', 'for'],
        test: t => hasAnyToken(t, ['where']) && hasAnyToken(t, ['from', 'come', 'comes'])
          && hasAnyToken(t, ['this', 'that', 'fee', 'charge', '500', 'nonsense', 'crap', 'absurdity', 'rubbish']),
      },
      {
        form: 'fee_question_why_pay',
        allowed: ['why', 'should', 'do', 'i', 'we', 'you', 'have', 'has', 'to', 'must',
          'need', 'pay', 'paying', 'for', 'a', 'an', 'visit', 'viewing', 'the', 'fee',
          'charge'],
        test: t => hasAnyToken(t, ['why']) && hasAnyToken(t, ['pay', 'paying']),
      },
      {
        form: 'fee_objection_high',
        allowed: ['the', 'this', 'that', 'fee', 'charge', 'viewing', 'visit', 'is', 'too',
          'high', 'expensive', 'pricey', '500', 'denars', 'for', 'a', 'an', 'really', 'very',
          'much', 'so', 'it', 'you', 'are', 'charging', 'steep', 'heavy'],
        test: t => !hasAnyToken(t, ['not'])
          && hasAnyToken(t, ['too', 'high', 'expensive', 'pricey', 'steep', 'heavy', 'much'])
          && hasAnyToken(t, ['fee', 'charge', 'viewing', 'visit', '500', 'denars']),
      },
      {
        form: 'fee_question',
        allowed: ['what', 'is', 'this', 'that', 'the', 'fee', 'for', 'charge', '500',
          'denars', 'are', 'why', 'there', 'you', 'charging', 'do', 'i', 'pay', 'paying',
          'viewing', 'visit', 'to', 'a', 'an', 'it', 'of'],
        test: t => hasAnyToken(t, ['what', 'why']) && hasAnyToken(t, ['fee', 'charge', '500', 'denars', 'this', 'that']),
      },
      {
        form: 'fee_refusal',
        allowed: ['i', 'you', 'we', 'do', 'does', 'did', 'not', 'dont', 'wont', 'cant',
          'will', 'would', 'never', 'to', 'pay', 'paying', 'paid', 'the', 'a', 'an',
          'fee', 'charge', 'money', 'denars', '500', 'for', 'visit', 'viewing', 'without',
          'no', 'refuse', 'am', 'is', 'are', 'want', 'sorry'],
        test: t => hasAnyToken(t, ['not', 'dont', 'wont', 'cant', 'never', 'without', 'no', 'refuse'])
          && hasAnyToken(t, ['pay', 'paying', 'paid', 'fee', 'charge', 'money', 'denars', '500']),
      },
    ];
    for (const f of engForms) {
      if (allTokensIn(latToks, new Set(f.allowed)) && f.test(latToks)) {
        return structuralHit(raw, f.form, true);
      }
    }
  }
  return undefined;
}

/** The owner price sentence embeds an arbitrary new figure (182000 / 182,000 /
 *  182.000), so this parser uses the substring match (the class's forms are
 *  distinctive phrases, never single generic words) and extracts the figure. */
export interface OwnerPriceChangeResolution extends ClassVariantHit {
  amount?: number;
}

function extractOwnerPriceAmount(text: string): number | undefined {
  const amounts: number[] = [];
  for (const m of String(text ?? '').matchAll(/(?<!\d)(\d[\d\s.,]{2,})(?!\d)/gu)) {
    let raw = m[1]!.trim().replace(/[.,\s]+$/u, '');
    if (!raw) continue;
    if (/^\d{1,3}(?:[.,]\d{3})+$/u.test(raw)) raw = raw.replace(/[.,]/gu, '');
    else if (/^\d+[.,]\d{1,2}$/u.test(raw)) raw = raw.replace(',', '.');
    else raw = raw.replace(/[.,\s]/gu, '');
    const n = Math.round(Number(raw));
    if (Number.isFinite(n) && n >= 1000 && n <= 50_000_000) amounts.push(n);
  }
  return amounts.length > 0 ? amounts[amounts.length - 1] : undefined;
}

export interface OwnerPriceChangeParseOptions {
  /** THE FOLLOW-UP TURN: after «цената е променета» with no figure, Lina asked
   *  THIS owner for the new clean price of ONE flat. Only in that context is a
   *  bare amount («135000», «135 000», «135000 евра») a price-change form; the
   *  same number in ordinary conversation is never a price correction. */
  awaitingCleanPrice?: boolean;
}

/** The numeric follow-up form is STRUCTURAL: one clean-price figure, optional
 *  price words and an optional currency word, never a clock or a negated
 *  figure. This backs the class match across spacing/punctuation rows and any
 *  spelling the fold does not map, but only while a clean-price question is
 *  pending (see OwnerPriceChangeParseOptions). */
function cleanPriceFollowupAmount(raw: string): number | undefined {
  const text = String(raw ?? '');
  if (/\d{1,2}\s*[:.]\s*\d{2}(?!\d)/u.test(text)) return undefined;
  const amount = extractOwnerPriceAmount(text) ?? extractOwnerPriceAmount(foldClassTypos(text));
  if (amount === undefined) return undefined;
  const amountTokens = text.match(/(?<!\d)(?:\d{1,3}(?:[.,\s]\d{3})+|\d{3,8})(?!\d)/gu) ?? [];
  if (amountTokens.length !== 1) return undefined;
  const normalized = amountTokens[0]!.replace(/[.,\s]/gu, '');
  if (Number(normalized) !== amount) return undefined;
  const rest = foldClassTypos(text).toLowerCase()
    .replace(amountTokens[0]!, ' ')
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
  if (/(?:^|\s)(?:ne|not|нема|nema|не)(?:\s|$)/iu.test(rest)) return undefined;
  if (!rest) return amount;
  const priceWords = new Set([
    'цената', 'цена', 'новата', 'нова', 'новата', 'чистата', 'чиста', 'изнесува',
    'сега', 'е', 'на', 'станот', 'новa', 'cenata', 'cena', 'novata', 'nova', 'cista',
    'cistata', 'iznesuva', 'sega', 'e', 'na', 'stanot', 'evra', 'evro', 'eur', 'euro',
    'euros', 'the', 'price', 'is', 'new', 'clean', 'now', 'flat', 'apartment',
  ]);
  const words = rest.split(/\s+/u).filter(Boolean);
  if (words.length > 6 || words.some(w => !priceWords.has(w))) return undefined;
  return amount;
}

export function parseOwnerPriceChangeClass(
  text: string,
  opts: OwnerPriceChangeParseOptions = {},
): OwnerPriceChangeResolution | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const amount = extractOwnerPriceAmount(raw) ?? extractOwnerPriceAmount(folded);
  let hit = matchClassVariant(folded, 'owner-price-change');
  if (hit?.form === 'new_price_number_only' && !opts.awaitingCleanPrice) return undefined;
  if (!hit && amount !== undefined) {
    // STRUCTURAL STILL-AVAILABLE + PRICE-CHANGED: «go imam uste ama sega
    // cenata mu e 130000» (the 09:23 capture) and «уште го имам станот ама
    // цената е 130000» (the 17:14 sibling) in either script, fused spacing or
    // a misspelling the fold does not map. The flat is still available AND the
    // clean figure moved; this is never an availability-only answer. The
    // still-available half uses the SAME productive occupancy grammar as the
    // availability class (object noun, clitic, word order), not a fixed regex.
    const probe = `${folded} ${normalizeMc(folded)}`.toLowerCase().replace(/\s+/gu, ' ');
    const still = ownerAvailabilityStatusFromText(raw) === 'available';
    const priceMoved = /(?:sega\s+cenata|сега\s+цената|cenata\s+mu\s+e|цената\s+му\s+е|price\s+is\s+now|new\s+price|but\s+(?:the\s+|now\s+its\s+)?price)/iu.test(probe)
      || /(?:ama|ама|ali|али|no|но|but)\s+(?:sega\s+|сега\s+)?(?:cenata|цената|cena|цена|price)\s+(?:e|е|is|mu\s+e|му\s+е)/iu.test(probe)
      || /(?:cenata|цената|new\s+price|новата\s+цена)\s+(?:e|е|is)\s+\d/iu.test(probe);
    const script = scriptOf(raw);
    if (still && priceMoved) {
      hit = {
        form: 'still_available_price_changed', variant: raw.trim(),
        bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
        script, language: /[A-Za-z]/u.test(raw) && script === 'Latin' && /(?:still|price|flat|the|available)/iu.test(raw) ? 'English' : 'Macedonian',
      };
    }
  }
  // STRUCTURAL NEW-PRICE SENTENCE: the owner states an arbitrary new figure
  // («CENATA SEGA E 174000», «цената сега изнесува 159500», «the price is now
  // 174000»). The lexicon pins sample figures, so an exact class hit fails on
  // every other amount; the price NOUN beside any valid amount is the
  // productive grammar. A bare number without a price noun stays the awaited
  // clean-price follow-up (new_price_number_only), never a structural hit.
  if (!hit && amount !== undefined) {
    const probe = `${folded} ${normalizeMc(folded)}`.toLowerCase().replace(/\s+/gu, ' ');
    const hasPriceNoun = /(?<![\p{L}])(?:цен\p{L}*|cena\p{L}*|price\p{L}*)(?![\p{L}])/u.test(probe);
    if (hasPriceNoun) {
      const script = scriptOf(raw);
      const english = script === 'Latin' && /\b(?:the|new|old|price|is|now|flat|apartment|clean|changed|correction)\b/iu.test(raw);
      const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : english ? 'english' : 'latin';
      const oldMarker = /(?:стара(?:та)?\s+цена|stara(?:ta)?\s+cena|old\s+price)/iu.test(raw);
      hit = {
        form: oldMarker ? 'old_price_new_price' : 'new_price_stated',
        variant: raw.trim(), bucket, script,
        language: bucket === 'english' ? 'English' : 'Macedonian',
      };
    }
  }
  if (!hit) {
    if (!opts.awaitingCleanPrice) return undefined;
    const followupAmount = cleanPriceFollowupAmount(raw);
    if (followupAmount === undefined) return undefined;
    const script = scriptOf(raw);
    return {
      form: 'new_price_number_only', variant: raw.trim(),
      bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
      script, language: /[A-Za-z]/u.test(raw) && script === 'Latin' ? 'English' : 'Macedonian',
      amount: followupAmount,
    };
  }
  if (hit.form === 'new_price_number_only' && amount === undefined) return undefined;
  // A GENERIC PHRASE BESIDE A FIGURE IS A STATED NEW PRICE (live [20:08]):
  // «ЦЕНАТА Е ПРОМЕНЕТА . ГО НАМАЛИВ НА 180 000» matched the generic lexicon
  // phrase and kept the generic form even though the figure was extracted;
  // the class contract is that a stated figure is new_price_stated.
  const resolvedHit = amount !== undefined && hit.form === 'price_changed_generic'
    ? { ...hit, form: 'new_price_stated' }
    : hit;
  return amount !== undefined ? { ...resolvedHit, amount } : { ...resolvedHit };
}

// ── CLASS price-change-nag (2026-12-29 capture): the client pushes back on
// the owner-moved price (old price quoted, two prices, why different, saw the
// ad at another price). Every wording/typo row matches the generated lexicon;
// the structural fallback carries the arbitrary old figure beside the class
// phrase and unseen paraphrases of the same five families.
export interface PriceChangeNagResolution extends ClassVariantHit {
  oldAmount?: number;
}

function extractPriceChangeNagAmount(text: string): number | undefined {
  const amounts: number[] = [];
  for (const m of String(text ?? '').matchAll(/(?<!\d)(\d{2,3}(?:[.,\s]\d{3})+|\d{4,8})(?!\d)/gu)) {
    const n = Number(m[1]!.replace(/[.,\s]/gu, ''));
    if (Number.isFinite(n) && n >= 1000 && n <= 50_000_000) amounts.push(n);
  }
  return amounts[0];
}

/** Match a class variant with its numeric amount wildcarded: any old price the
 *  client quotes reaches the canonical `... 131000` variant (the disclaimer is
 *  the same, but the class match must not depend on one exact figure). */
function matchClassVariantWithAnyNumber(text: string, variant: string): boolean {
  const want = tokensOf(variant);
  const have = tokensOf(text);
  if (want.length === 0 || want.length > have.length) return false;
  for (let i = 0; i + want.length <= have.length; i++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) {
      const expected = want[j]!;
      const typed = have[i + j]!;
      if (/\d/u.test(expected)) {
        if (/\d/u.test(typed)) continue;
        ok = false;
        break;
      }
      if (!classTokenMatches(typed, expected)) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

export function parsePriceChangeNagClass(text: string): PriceChangeNagResolution | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const def = CLASS_DEFS['price-change-nag'];
  let hit: ClassVariantHit | undefined = matchClassVariant(folded, 'price-change-nag');
  if (!hit && def) {
    outer: for (const bucket of BUCKETS) {
      for (const variant of def.lexical[bucket].old_price_quoted ?? []) {
        if (/\d/u.test(variant) && matchClassVariantWithAnyNumber(folded, variant)) {
          hit = {
            form: 'old_price_quoted', variant, bucket,
            script: scriptOf(variant), language: bucket === 'english' ? 'English' : 'Macedonian',
          };
          break outer;
        }
      }
    }
  }
  if (!hit) {
    const script = scriptOf(raw);
    const probe = `${folded} ${normalizeMc(folded)}`.toLowerCase().replace(/\s+/gu, ' ').trim();
    const cyr = /[\u0400-\u04FF]/u.test(probe);
    const english = !cyr && /(?:^|\s)(?:the|why|how|on|in|it|you|was|is|at|another|different|until|ad)\b/u.test(probe);
    const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : (english ? 'english' : 'latin');
    const form = (() => {
      if (/(?:кај вас|kaj vas)[\s\S]{0,40}(?:цена|cena|price)[\s\S]{0,24}(?:\d|била|bila|беше|bese)/u.test(probe)
        || /(?:на оглас|na oglas)[\s\S]{0,32}(?:\d[.,\s]?\d{3,}|друга цена|druga cena|по цена|po cena|пишува|pishuva|беше|beshe)/u.test(probe)
        || /(?:on the ad|in the ad|the ad)[\s\S]{0,32}(?:\d{3,}|different|another|priced|price)/u.test(probe)) return 'old_price_quoted';
      if (/(?:една цена|edna cena|one price)[\s\S]{0,70}(?:друга|druga|another|different|second)|(?:одеднаш|odednas|suddenly)[\s\S]{0,28}(?:цена|cena|price)/u.test(probe)) return 'two_prices';
      if (/(?:до вчера|do vcera|until yesterday|till yesterday)[\s\S]{0,40}(?:цена|cena|price|друга|druga|different)|(?:зошто|zosto|why|how come)[\s\S]{0,40}(?:цена|cena|price)[\s\S]{0,30}(?:друга|druga|различн|razlicn|different|смен|smen|changed|поскап|poskap|higher|more expensive)|(?:зошто|zosto|why|како|kako|how)\s+(?:[\p{L}\s]{0,30}?)(?:различн|razlicn|different)\s+(?:цена|цен\p{L}*|cena|cenu|price)/iu.test(probe)) return 'why_different';
      if (/(?:на оглас|na oglas|on the ad|in the ad|the ad)[\s\S]{0,40}(?:друга|druga|different|another)[\s\S]{0,20}(?:цена|cena|price)|(?:видов|vidov|i saw)[\s\S]{0,40}(?:цена|cena|price)[\s\S]{0,14}(?:друга|druga|different|another)|(?:по друга цена|po druga cena)|(?:не|ne|did\s+not|didn'?t|never)\s+(?:[\p{L}\s]{0,25}?)(?:видов|vidov|saw|see)(?:[\p{L}\s]{0,25}?)(?:по\s+таа\s+цена|po\s+taa\s+cena|at\s+that\s+price|for\s+that\s+price)/iu.test(probe)) return 'saw_other_price';
      if (/(?:цена|cena|price)[\s\S]{0,40}(?:зошто|zosto|why|како|kako|how|смени|smeni|промен|promen|changed|друга|druga|different|поскап|poskap|higher|more expensive|поевтин|poevtin|cheaper)/u.test(probe)) return 'price_changed_complaint';
      return undefined;
    })();
    if (form) {
      hit = {
        form,
        variant: raw.trim(),
        bucket,
        script,
        language: bucket === 'english' ? 'English' : 'Macedonian',
      };
    }
  }
  if (!hit) return undefined;
  const oldAmount = extractPriceChangeNagAmount(raw);
  return oldAmount !== undefined ? { ...hit, oldAmount } : { ...hit };
}

export interface OwnerAvailabilityResolution extends ClassVariantHit {
  availability: 'available' | 'sold' | 'not_available';
}

// ── CLASS owner-availability-not-caught: PRODUCTIVE OCCUPANCY GRAMMAR ───────
// Three fixes in a row added one whole phrase at a time; «USTE GO IMAM STANOT»
// (the 17:14 capture) still fell through to «Не разбрав» because the bare
// «уште го имам» had no object slot and the only object-bearing row was the
// observed plural «исте го имаме станот». The whole-message coverage check is
// exact-phrase by design, so the SAME INTENT in a new shape needs a grammar,
// not another observed row: property noun (any inflected form, including nouns
// never seen), possessive clitic, have/negative-have, still/negated-sold/gone
// predicate, in ANY word order and either script. The generated lexicon/typo
// rows stay the acceptance table; this reader makes the next phrasing work.
type OwnerAvailabilityStatus = 'available' | 'sold' | 'not_available';
interface OwnerAvailabilityStructure {
  availability: OwnerAvailabilityStatus;
  form: 'still_available' | 'not_available_or_sold';
  language: 'Macedonian' | 'English';
}

// A clock clause beside the availability half is the availability-and-time
// sibling's business; the availability reader rejects the extra tokens and the
// status reader strips this clause to recover the availability half.
const OWNER_AVAIL_TIME_CLAUSE_RE = /(?:(?:можам|mozam|може|moze|слободен сум|sloboden sum|слободна сум|slobodna sum)\s+)?(?:во|бо|vo|bo|at|од|od|околу|oko|накај|nakaj|за|za)\s*(?<!\d)\d{1,2}(?:[:.]\d{2})?(?!\d)(?:\s*(?:часот|casot|h))?/giu;

const OWNER_AVAIL_STILL = new Set(['уште', 'усте', 'исте', 'сеуште', 'сеусте']);
const OWNER_AVAIL_FUNCTION = new Set([
  'не', 'е', 'сум', 'сме', 'сте', 'си', 'го', 'ја', 'ги',
  'веќе', 'веке', 'повеќе', 'повеке', 'под', 'опција', 'опцијата', 'опции', 'с',
  // «во моја сопственост е» / «не е продаден - а» (the 10:58 capture family):
  // the preposition «во» and the pause/conjunction «а» are part of the sentence.
  'во', 'а',
]);

function ownerAvailIsStill(w: string): boolean { return OWNER_AVAIL_STILL.has(w); }
/** First-person / third-person possession ONLY: «имате/има» asked TO us (e.g.
 *  a mirrored client question) is not the owner reporting his own flat. */
function ownerAvailIsHave(w: string): boolean {
  return /^(?:имам|имаме|има|имав|имавме|имаат)$/u.test(w);
}
function ownerAvailIsNegHave(w: string): boolean {
  return /^(?:немам|немаме|нема|немав|немавме|немаат)$/u.test(w);
}
function ownerAvailIsAdj(w: string): boolean {
  return /^(?:достапен|достапна|достапно|достапни|слободен|слободна|слободно|слободни)$/u.test(w);
}
function ownerAvailIsSold(w: string): boolean {
  return /^(?:рас)?прода(?:д|л)/u.test(w) || w === 'sold';
}
function ownerAvailIsUnavailable(w: string): boolean {
  return /^(?:издад|изнајм|резервиран|зафатен|зафатена|зафатено|зафатени)/u.test(w);
}
/** «уште не сум го дал» — the owner has NOT handed the flat over: a negated
 *  give/given predicate is availability, the same way a negated sold is. */
function ownerAvailIsGive(w: string): boolean {
  return /^(?:дал|дала|дале|дадено|даден|дадена|дадени|дадам|даде|дадете|дадеме)$/u.test(w);
}
/** «мој/моја/мое/мои/наш/наша/наше/наши/свој...» — possession statements. */
function ownerAvailIsPossessive(w: string): boolean {
  return /^(?:мој(?:от|ата|ето|ите)?|моја|мое|мои|наш(?:иот|ата|ето|ите)?|наша|наше|наши|свој(?:от|ата|ето|ите)?|своја|свое|свои)$/u.test(w);
}
/** «сопственост/сопственоста» — «во моја сопственост е». */
function ownerAvailIsOwnership(w: string): boolean {
  return /^сопственост(?:а|та|и|ите)?$/u.test(w);
}
/** Property nouns are an open family (стан, апартман, куќа, недвижност, простор,
 *  имот, плац, објект, земјиште) with their inflections/definite forms. */
function ownerAvailIsPropertyNoun(w: string): boolean {
  return /^(?:стан(?:от|ов|ови|овите|че|чето|чиња|чињата|це|цеви|цевите)?|апартман(?:от|ов|и|ите|ски|ска|ско|че|чето|чиња|чињата)?|куќ(?:а|ата|и|ите|ичка|ичката|ички|иче|ичето|ичиња|ичињата)|кукј(?:а|ата|и|ите)|недвижност(?:а|ата|и|ите)?|простор(?:от|и|ите)?|имот(?:от|и|ите)?|плац(?:от|и|ите|че|чето|чиња|чињата)?|објект(?:от|и|ите)?|земјиште(?:то)?|гарсоњер(?:а|ата|и|ите|че|чето|чиња|чињата)?|локал(?:от|и|ите|че|чето|чиња|чињата)?|дуќан(?:от|и|ите|че|чето|чиња|чињата)?|станче(?:то)?)$/u.test(w);
}
function ownerAvailIsVocab(w: string): boolean {
  return ownerAvailIsPropertyNoun(w) || ownerAvailIsStill(w) || ownerAvailIsHave(w)
    || ownerAvailIsNegHave(w) || ownerAvailIsAdj(w) || ownerAvailIsSold(w)
    || ownerAvailIsUnavailable(w) || ownerAvailIsGive(w)
    || ownerAvailIsPossessive(w) || ownerAvailIsOwnership(w)
    || OWNER_AVAIL_FUNCTION.has(w) || /^опциј/u.test(w);
}

/** Normalize one script (Latin→Cyrillic) and lowercase; keep tokens only. */
function ownerAvailabilityMacedonianWords(text: string): string[] {
  return normalizeMc(String(text ?? '').toLowerCase())
    .toLowerCase()
    .replace(/[ѐèé]/gu, 'е')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function ownerAvailabilityMacedonianStructure(text: string, allowBareAdj: boolean): OwnerAvailabilityStructure | undefined {
  const rawWords = ownerAvailabilityMacedonianWords(text);
  // «сè уште» / «се уште»: the standalone «се» belongs to the still marker.
  const words: string[] = [];
  for (let i = 0; i < rawWords.length; i++) {
    const w = rawWords[i]!;
    if ((w === 'се' || w === 'с') && i + 1 < rawWords.length && ownerAvailIsStill(rawWords[i + 1]!)) continue;
    words.push(w);
  }
  if (words.length === 0) return undefined;
  // Whole-message coverage: an unrelated sentence with a familiar token
  // («имам прашање за станот», an interrogative with «дали») is never claimed.
  if (words.some(w => !ownerAvailIsVocab(w))) return undefined;
  const has = (pred: (w: string) => boolean): boolean => words.some(pred);
  const neg = words.includes('не');
  const still = has(ownerAvailIsStill);
  const prop = has(ownerAvailIsPropertyNoun);
  const clitic = words.includes('го') || words.includes('ја') || words.includes('ги');
  const have = has(ownerAvailIsHave);
  const negHave = has(ownerAvailIsNegHave);
  const sold = has(ownerAvailIsSold);
  const unavailable = has(ownerAvailIsUnavailable)
    || (words.includes('под') && words.some(w => /^опциј/u.test(w)));
  const negAdj = neg && has(ownerAvailIsAdj);
  const negGive = neg && has(ownerAvailIsGive);
  const possessive = has(ownerAvailIsPossessive);
  const ownership = has(ownerAvailIsOwnership);
  // A NEGATED SOLD IS STILL AVAILABLE («уште не сум го продал станот»,
  // «станот уште не е продаден») — never read this as sold.
  if (sold && neg) return { availability: 'available', form: 'still_available', language: 'Macedonian' };
  // «УШТЕ НЕ СУМ ГО ДАЛ» / «НЕ Е ДАДЕНА»: not handed over yet = still available.
  if (negGive) return { availability: 'available', form: 'still_available', language: 'Macedonian' };
  // The bare predicate without an object or still marker («DOSTAPEN E»,
  // «слободен е») belongs to the owner-availability-and-time ack path (no
  // client message). Claim it only when a property noun or still marker makes
  // it a full statement («достапен е станот», «уште е достапен»).
  if (negHave && (prop || clitic || still)) return { availability: 'not_available', form: 'not_available_or_sold', language: 'Macedonian' };
  if (sold) return { availability: 'sold', form: 'not_available_or_sold', language: 'Macedonian' };
  if (unavailable) return { availability: 'not_available', form: 'not_available_or_sold', language: 'Macedonian' };
  if (negAdj) return { availability: 'not_available', form: 'not_available_or_sold', language: 'Macedonian' };
  // OWNERSHIP IS AVAILABILITY («уште е мој», «моја», «во моја сопственост е»):
  // the owner says the flat is still his. A negation beside the possessive
  // («не е мој») is not claimed here.
  if (!neg && (ownership || possessive)) return { availability: 'available', form: 'still_available', language: 'Macedonian' };
  // A BARE «STANOT E SLOBODEN» / «DOSTAPEN E» IS THE AVAILABILITY-ONLY ACK
  // PATH (the pinned [23:41] contract): the class claims an adjective statement
  // only with the still marker («уште е достапен станот», «станот е уште
  // достапен»). The availability+time and status readers pass allowBareAdj=true
  // because a named clock or a record signal still needs the availability half.
  if (has(ownerAvailIsAdj) && (allowBareAdj ? (prop || still) : still)) return { availability: 'available', form: 'still_available', language: 'Macedonian' };
  if (have && (prop || (still && clitic))) return { availability: 'available', form: 'still_available', language: 'Macedonian' };
  return undefined;
}

const OWNER_AVAIL_EN_WORDS = new Set([
  'i', 'we', 'it', 'them', 'the', 'a', 'an', 'this', 'that', 'our', 'my',
  'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'own', 'owns',
  'do', 'does', 'did', 'dont', 'doesnt', 'didnt', 'not', 'never', 'no', 'longer',
  'anymore', 'yet', 'still', 'already', 'for', 'sale', 'under', 'option',
  'apartment', 'flat', 'house', 'property', 'unit', 'place', 'home',
  'available', 'free', 'unavailable', 'sold', 'rented', 'reserved', 'withdrawn',
  'mine', 'our', 'ours', 'ownership', 'possession', 'give', 'given', 'handed',
]);

function ownerAvailabilityEnglishStructure(text: string, allowBareAdj: boolean): OwnerAvailabilityStructure | undefined {
  const raw = String(text ?? '');
  if (/[\u0400-\u04FF]/u.test(raw)) return undefined;
  if (!/\b(?:still|have|has|available|sold|apartment|flat|house|property|rented|reserved|we|own|no|longer|anymore|the|free|unavailable|withdrawn|not|under|yet|mine|my|our|ours|ownership|possession|give|given|handed)\b/iu.test(raw)) return undefined;
  const words = raw.toLowerCase().replace(/[’']/gu, '').replace(/[^a-z0-9]+/gu, ' ').trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return undefined;
  if (words.some(w => !OWNER_AVAIL_EN_WORDS.has(w))) return undefined;
  const phrase = words.join(' ');
  const has = (w: string): boolean => words.includes(w);
  const prop = words.some(w => ['apartment', 'flat', 'house', 'property', 'unit', 'place', 'home'].includes(w));
  const neg = has('not') || has('never') || has('dont') || has('doesnt') || has('didnt');
  const sold = has('sold');
  if (sold && neg) return { availability: 'available', form: 'still_available', language: 'English' };
  const give = has('give') || has('given') || has('handed');
  if (neg && give) return { availability: 'available', form: 'still_available', language: 'English' };
  const negHave = /(?:no longer|not|dont|doesnt|didnt|never)\s+(?:have|has|own|owns|had)/u.test(phrase)
    || (neg && (has('have') || has('own')) && has('anymore'));
  if (negHave) return { availability: 'not_available', form: 'not_available_or_sold', language: 'English' };
  if (sold) return { availability: 'sold', form: 'not_available_or_sold', language: 'English' };
  const unavailable = /(?:not\s+available|unavailable|no\s+longer\s+available|not\s+for\s+sale|no\s+longer\s+for\s+sale|withdrawn|under\s+option)/u.test(phrase)
    || has('rented') || has('reserved');
  if (unavailable) return { availability: 'not_available', form: 'not_available_or_sold', language: 'English' };
  if (!neg && (has('mine') || has('ours') || has('my') || has('our') || has('own')
    || has('ownership') || has('possession'))) {
    return { availability: 'available', form: 'still_available', language: 'English' };
  }
  const have = has('have') || has('has') || has('own') || has('owns') || has('had');
  const still = has('still');
  if (have && (still || prop || has('it') || has('them'))) return { availability: 'available', form: 'still_available', language: 'English' };
  if ((has('available') || has('free') || /\bfor\s+sale\b/u.test(phrase)) && (allowBareAdj || still)) {
    return { availability: 'available', form: 'still_available', language: 'English' };
  }
  return undefined;
}

function ownerAvailabilityStructure(text: string, allowBareAdj = false): OwnerAvailabilityStructure | undefined {
  return ownerAvailabilityEnglishStructure(text, allowBareAdj) ?? ownerAvailabilityMacedonianStructure(text, allowBareAdj);
}

/** Status signal for the owner-check record: the whole message, then each
 *  clause beside a conjunction/price clause, then the message with a clock
 *  clause removed. Used by ownerAvailabilitySignal and the price-change
 *  sibling parser so all three lanes share ONE occupancy grammar. */
export function ownerAvailabilityStatusFromText(text: string): OwnerAvailabilityStatus | undefined {
  const raw = String(text ?? '');
  const direct = parseOwnerAvailabilityClass(raw);
  if (direct) return direct.availability;
  const clauses = raw.split(/[.,;!?]+|\s+(?:ama|ама|ali|али|no|но|but|and|и)\s+/iu).map(c => c.trim()).filter(Boolean);
  for (const clause of clauses) {
    if (clause === raw.trim()) continue;
    const hit = parseOwnerAvailabilityClass(clause);
    if (hit) return hit.availability;
  }
  const withoutTime = raw.replace(OWNER_AVAIL_TIME_CLAUSE_RE, ' ');
  if (withoutTime !== raw) {
    const hit = parseOwnerAvailabilityClass(withoutTime);
    if (hit) return hit.availability;
    const structural = ownerAvailabilityStructure(withoutTime, true);
    if (structural) return structural.availability;
  }
  return ownerAvailabilityStructure(raw, true)?.availability;
}

export function parseOwnerAvailabilityClass(text: string): OwnerAvailabilityResolution | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'owner-availability-not-caught');
  if (hit) {
    let availability: OwnerAvailabilityStatus;
    if (hit.form === 'still_available') availability = 'available';
    else if (/(?:продад|prodad|(?<![\p{L}])sold(?![\p{L}]))/iu.test(hit.variant)) availability = 'sold';
    else availability = 'not_available';
    return { ...hit, availability };
  }
  const structural = ownerAvailabilityStructure(raw);
  if (!structural) return undefined;
  const script = scriptOf(raw);
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : (structural.language === 'English' ? 'english' : 'latin');
  return {
    form: structural.form, variant: raw.trim(), bucket, script, language: structural.language,
    availability: structural.availability,
  };
}

// ── CLASS owner-contact-source: PRODUCTIVE OWNER QUESTION GRAMMAR ────────────
// The 18:01 capture: «OD KADE VI E MOJOT BROJ ?» was answered with the visit
// term question, and «KOGA SME KOMUNICIRALE ZA STANOT?» had no lane at all.
// The exact lexicon rows are the acceptance table; this grammar matches the
// source/contact question family (where/how/who + find/get/told/gave + number/
// contact/me) and the communication-date family (when/since when + communicate/
// talk/agree/cooperate) in any order, both scripts and English, including
// property nouns beyond the table.
export type OwnerContactSourceQuestion = 'contact_source' | 'communication_date' | 'system_entry';

export interface OwnerContactSourceResolution extends ClassVariantHit {
  question: OwnerContactSourceQuestion;
  questions: OwnerContactSourceQuestion[];
}

export interface OwnerContactSourceQuestionFlags {
  contactSource: boolean;
  communicationDate: boolean;
  systemEntry: boolean;
  hit?: ClassVariantHit;
}

function ownerContactSourceStructure(text: string): { contactSource: boolean; communicationDate: boolean; systemEntry: boolean } {
  const folded = foldClassTypos(text);
  const raw = folded.toLowerCase();
  const cyr = normalizeMc(folded);
  // ANAPHORIC «WHEN WAS THAT?» (live [20:04]): the owner follows the agency-
  // data answer with a short when-question that names no object — «КОГА БИЛО
  // ТОА ?» / «КОГА БЕШЕ ТОА?» / «when was that?». Whole-message token grammar
  // (optional о/од + кога + copula/past/verb + demonstrative in any order), so
  // explicit communication-date questions stay the same family and unrelated
  // visit-time questions («кога може да се види станот») stay out.
  const cyrAnaphoricWhen = /^(?:(?:од|от)\s+)?кога(?:\s+(?:тоа|ова|то|пак|било|беше|е|се|случи|случило|деси|десило))+\s*[?!.,\s]*$/u.test(cyr.trim());
  const enAnaphoricWhen = /^(?:since\s+)?when\s+(?:was|is|did|does)\s+(?:that|this|it)(?:\s+(?:happen|occur)(?:\s+(?:exactly|again))?|\s+(?:again|exactly))?\s*[?.!,\s]*$/u.test(raw.trim());
  const cyrTarget = /(?<![\p{L}])(?:мене|ме|ми|ни|нас|ве|вас|ви|ти|те|мој(?:от|ата|и|ите)?|моето|мое|број(?:от|ов|ови|еви)?|телефон(?:от|ов)?|контакт(?:от|ов)?|податоц\p{L}*|информациј\p{L}*|адрес\p{L}*|име(?:то)?|продава\p{L}*|издава\p{L}*|изнајмува\p{L}*|огласува\p{L}*|оглас\p{L}*|недвижност\p{L}*)/u.test(cyr);
  const cyrFrom = /(?<![\p{L}])(?:од\s+каде|од\s+кај|од\s+како|откаде|откај)(?![\p{L}])/u.test(cyr);
  const cyrHow = /(?<![\p{L}])како(?![\p{L}])/u.test(cyr);
  const cyrHowVerb = /(?:најд|дозна|доби|има|знае|дојд|дошл|доаѓа|стигн|откри|пронајд|зема|запозна|сретн|поврз|падн)/u.test(cyr);
  const cyrWho = /(?<![\p{L}])(?:кој|која|кои|што|некој|некоја|некои|некого)(?![\p{L}])/u.test(cyr);
  const cyrTell = /(?:кажа|каже|кажува|рече|даде|дал|дала|дале|дад|покажа|упати|информира|препорача|испрати|прати|достави|откри|јави|запозна|претстави|поврза)/u.test(cyr);
  const cyrWhereVerb = /(?<![\p{L}])(?:каде|кај)(?![\p{L}])[\s\S]{0,30}(?:најд|доби|зема|има|знае|дојд|дошл|стигн|откри|пронајд)/u.test(cyr);
  const cyrWhose = /(?<![\p{L}])(?:чиј|чија|чие)(?![\p{L}])/u.test(cyr);
  const cyrHelp = /(?<![\p{L}])со\s+чија\s+помош(?![\p{L}])/u.test(cyr);
  const cyrEnter = /(?:внес|внесува|запиш|регистрир|евидентир)/u.test(cyr);
  const cyrSystem = /(?<![\p{L}])(?:систем(?:от|а|и)?|база(?:та)?)(?![\p{L}])/u.test(cyr);
  const cyrSystemEntry = cyrHow && cyrEnter && (cyrTarget || cyrSystem);
  const contactSource =
    !cyrSystemEntry && (
      (cyrFrom && cyrTarget)
      || (cyrWhereVerb && cyrTarget)
      || (cyrHow && cyrHowVerb && cyrTarget)
      || (cyrWho && cyrTell && cyrTarget)
      || ((cyrWhose || cyrHelp) && cyrTarget)
    );

  const cyrWhen = /(?<![\p{L}])(?:кога|откога|откако|од\s+кога|на\s+кој\s+датум)(?![\p{L}])/u.test(cyr);
  const cyrComm = /(?:комуницир|разговар|зборува|зборував|контактир|слушн|слушав|запозна|соработув|соработ|договор|сретн|пишува|допишува|јави|повика|кореспондир|согласност|состанок|внесува|внес|запишува|запиш|регистрир|евидентир)/u.test(cyr);
  const communicationDate = cyrWhen && cyrComm;

  const enHowWhere = /\b(?:how|where|from\s+where|from\s+whom)\b/u.test(raw);
  const enSourceVerb = /\b(?:find|found|get|got|getting|obtain|obtained|reach|reached|know|knew|have|has|had|hear|heard|receive|received|take|took|come\s+across|came\s+across|come\s+by|came\s+by|discover|discovered)\b/u.test(raw);
  // Target = the contact datum or the person found, never a bare possessive:
  // «how much can I get for my property» has «my» plus a valuation meaning and
  // must stay in owner-QA valuation, not read as «where did you get my number».
  const enTarget = /\b(?:me|us|number|contact|details|data|info|information|phone|mobile|email|address|name|ad|ads|listing|record|records)\b/u.test(raw);
  const enWho = /\b(?:who|whose|someone|somebody|anyone|anybody)\b/u.test(raw);
  const enTell = /\b(?:told|tell|gave|give|given|said|say|says|informed|referred|recommended|sent|send|pointed|passed|pass|shared|share|provided|provide|forwarded|forward|handed|hand|introduced|introduce|leaked|leak)\b/u.test(raw);
  const enWhoTarget = /\b(?:you|me|us|my|our|number|contact|details|info|information|phone|selling|renting|sell|sale|rent|listing|property|flat)\b/u.test(raw);
  const enWhereIs = /\bwhere\s+(?:is|does|did|do)\b[^?.!]{0,60}\b(?:my|the)\s+(?:contact|number|phone|details|info|information)\b/u.test(raw);
  const enEnter = /\b(?:enter|entered|entering|register|registered|registering|record|recorded|recording|input|inputted|put|added|add)\b/u.test(raw);
  const enSystem = /\b(?:system|database|records)\b/u.test(raw);
  const enMyData = /\b(?:my|our|the)\s+(?:data|details|info|information)\b/u.test(raw);
  // ENTRY INTO THE SYSTEM needs the system/records noun. The old
  // `(enSystem || me/my/our)` arm let «how much is my flat worth» read as
  // «how did my data get into the system» and stole owner-QA valuation rows.
  const enSystemEntry = /\bhow\b/u.test(raw) && enSystem
    && (enEnter || enMyData || /\b(?:me|my|our|us)\b/u.test(raw));
  const enContact = !enSystemEntry && ((enHowWhere && enSourceVerb && enTarget) || enWhereIs || (enWho && enTell && enWhoTarget));
  const enWhen = /\b(?:when|since\s+when)\b/u.test(raw);
  const enAux = /\b(?:did|do|does|have|has|had|was|were|are|is|am)\b/u.test(raw);
  const enComm = /\b(?:communicat\w*|talk\w*|speak\w*|spoke\w*|contact\w*|hear\w*|heard|met|meet\w*|agree\w*|start\w*|cooperat\w*|sign\w*|discuss\w*|correspond\w*|consent\w*|permission|list|listed|enter|entered|register|registered|record|recorded|submit|submitted)\b/u.test(raw)
    || /\bin\s+touch\b/u.test(raw)
    || /\bin\s+the\s+system\b/u.test(raw);
  const enDate = enWhen && enAux && enComm;

  const systemEntry = cyrSystemEntry || enSystemEntry;
  return { contactSource: contactSource || enContact, communicationDate: communicationDate || enDate || cyrAnaphoricWhen || enAnaphoricWhen, systemEntry };
}

export function ownerContactSourceQuestionFlags(text: string): OwnerContactSourceQuestionFlags {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'owner-contact-source');
  const structural = ownerContactSourceStructure(raw);
  const systemEntry = structural.systemEntry || hit?.form === 'system_entry';
  return {
    contactSource: !systemEntry && (structural.contactSource || hit?.form === 'contact_source'),
    communicationDate: structural.communicationDate || hit?.form === 'communication_date' || hit?.form === 'anaphoric_date_followup',
    systemEntry,
    ...(hit ? { hit } : {}),
  };
}

export function parseOwnerContactSourceClass(text: string): OwnerContactSourceResolution | undefined {
  const flags = ownerContactSourceQuestionFlags(text);
  if (!flags.contactSource && !flags.communicationDate && !flags.systemEntry) return undefined;
  const questions: OwnerContactSourceQuestion[] = [];
  if (flags.contactSource) questions.push('contact_source');
  if (flags.communicationDate) questions.push('communication_date');
  if (flags.systemEntry) questions.push('system_entry');
  const raw = String(text ?? '');
  if (flags.hit) {
    const hitQuestion: OwnerContactSourceQuestion = flags.hit.form === 'communication_date' || flags.hit.form === 'anaphoric_date_followup'
      ? 'communication_date'
      : flags.hit.form === 'system_entry' ? 'system_entry' : 'contact_source';
    return { ...flags.hit, question: hitQuestion, questions };
  }
  const script = scriptOf(raw);
  const language: 'Macedonian' | 'English' = /\b(?:how|where|when|who|since|did|do|does|we|you|my|your|the)\b/u.test(raw) ? 'English' : 'Macedonian';
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : (language === 'English' ? 'english' : 'latin');
  return {
    form: questions[0]!, variant: raw.trim(), bucket, script, language,
    question: questions[0]!, questions,
  };
}

// ── CLASS agency-identity: «КОЈА АГЕНЦИЈА СТЕ/БЕВТЕ ВИЕ?» ──────────────────
// Generated lexicon + productive structural reader (the 2026-12-31 capture
// «KOJA AGENCIJA BEVTE VIE ?» missed the legacy regex and fell back to the visit
// term ask). Both scripts, English, word order and the v→c typo fold reach it.
export function parseAgencyIdentityClass(text: string): ClassVariantHit | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = matchClassVariant(folded, 'agency-identity');
  if (hit) return hit;
  const cyr = normalizeMc(folded).toLowerCase();
  const en = folded.toLowerCase();
  const agency = /(?<![\p{L}])агенциј\p{L}*/u.test(cyr) || /\b(?:agency|real\s+estate\s+agency)\b/u.test(en);
  if (!agency) return undefined;
  const identityCue = /(?<![\p{L}])(?:кој|која|кое|кои)\s+(?:\p{L}*\s+){0,2}(?:сте|бевте|беше|е|се\s+вика|се\s+нарекува)\s*(?:вие|ви)?(?=\s|\?|!|\.|$)/u.test(cyr)
    || /(?<![\p{L}])од\s+која\s+агенциј\p{L}*\s+(?:сте|бевте|доаѓате|работите)/u.test(cyr)
    || /(?<![\p{L}])како\s+се\s+(?:вика|нарекува)\s+(?:\p{L}*\s+){0,2}агенциј/u.test(cyr)
    || /(?<![\p{L}])(?:името|име)\s+(?:на|на\s+вашата)\s+(?:\p{L}*\s+){0,2}агенциј/u.test(cyr)
    || /\b(?:which|what)\b(?:\s+\w+){0,4}\s+(?:agency|real\s+estate\s+agency)\b(?:\s+\w+){0,4}\s*(?:\?|$)/u.test(en)
    || /\bwhat(?:'s|\s+is)\s+(?:the\s+name\s+of\s+)?(?:the|your)\s+agency\b/u.test(en);
  if (!identityCue) return undefined;
  const script = scriptOf(raw);
  const language: 'Macedonian' | 'English' = script === 'Latin' && /\b(?:which|what|agency|the|name|your|are|is)\b/u.test(en) ? 'English' : 'Macedonian';
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : (language === 'English' ? 'english' : 'latin');
  return { form: 'identity_ask', variant: raw.trim(), bucket, script, language };
}

// ── CLASS owner-qa: PRODUCTIVE OWNER QUESTION GRAMMAR ───────────────────────
// The owner's follow-up questions after the first contact. These are not
// verdicts (a term answer) and not data-collection questions: the owner wants
// to know the commission, documents, payment, timeline, next step, etc. The
// ANA outbound protocol supplies the sentence bodies; Lina answers from its
// own facts and then repeats the pending availability/term ask. This grammar
// detects the whole family productively (both scripts, English, word order,
// inflections, typos) and the generated lexicon table is its acceptance map.
export type OwnerQaQuestion =
  | 'what_if_not_sold'
  | 'discount'
  | 'legal_costs'
  | 'payment_timing'
  | 'contract_terms'
  | 'agreed_price'
  | 'exclusivity'
  | 'documents'
  | 'commission'
  | 'timeline'
  | 'next_step'
  | 'office_visit'
  | 'marketing'
  | 'client_quality'
  | 'client_type'
  | 'valuation'
  | 'who_handles'
  | 'agent_visit';

export interface OwnerQaResolution extends ClassVariantHit {
  question: OwnerQaQuestion;
  questions: OwnerQaQuestion[];
}

export interface OwnerQaQuestionFlags {
  questions: OwnerQaQuestion[];
  hit?: ClassVariantHit;
}

/** Fixed dispatch priority: one owner message answers one family. Money and
 *  special-case questions come before the general ones (discount before
 *  commission, legal/notary before commission, contract before documents). */
const OWNER_QA_ORDER: OwnerQaQuestion[] = [
  'what_if_not_sold', 'discount', 'legal_costs', 'payment_timing',
  'contract_terms', 'agreed_price', 'exclusivity', 'documents', 'commission', 'timeline',
  'next_step', 'office_visit', 'marketing', 'client_quality', 'client_type',
  'valuation', 'who_handles', 'agent_visit',
];
const OWNER_QA_SET = new Set<string>(OWNER_QA_ORDER);

function ownerQaStructure(text: string): Set<OwnerQaQuestion> {
  const folded = foldClassTypos(String(text ?? ''));
  const raw = folded.toLowerCase();
  const cyr = normalizeMc(folded).toLowerCase();
  const out = new Set<OwnerQaQuestion>();
  const add = (q: OwnerQaQuestion): void => { out.add(q); };
  const cyrHas = (re: RegExp): boolean => re.test(cyr);
  const enHas = (re: RegExp): boolean => re.test(raw);
  const asks = /\?/u.test(raw) || /(?:^|[\s,.;:!?])(?:дали|dali|ли|li|што|шо|sto|кој|koj|која|koja|кои|koi|кое|koe|какви|kakvi|каков|kakov|каква|kakva|какво|kakvo|колку|kolku|колкава|kolkava|колкав|kolkav|како|kako|каде|kade|кога|koga|зошто|zosto|може|moze|морам|moram|треба|treba|смеам|smeam|имам|imam|which|what|how|when|where|who|do|does|did|can|could|is|are|will|would)(?=$|[\s,.;:!?])/u.test(raw);

  // 1. What if the property does not sell / no buyer or tenant is found.
  if (
    cyrHas(/(?:што\s+ако|ако)\s+не\s+(?:се\s+)?(?:продаде|продад(?:ен|ена|ено)|издаде|издад(?:ен|ена|ено)|изнајми|изнајмен(?:а|о)?)/u)
    || cyrHas(/(?:што\s+ако|ако)\s+не\s+(?:го\s+|ја\s+)?(?:продадете|продадеш|издадете|издадеш|успеете\s+да\s+(?:го\s+|ја\s+)?(?:продадете|издадете))/u)
    || cyrHas(/(?:што\s+ако|ако)\s+не\s+(?:се\s+)?(?:најде|има|биде)\s+(?:купувач|закупец|клиент)\p{L}*/u)
    || cyrHas(/(?:што\s+ако|ако)\s+не\s+(?:најдете|најдеме|најдеш|најде)\s+(?:клиент\S*|купувач\S*|закуп\S*)/u)
    || cyrHas(/(?:дали\s+)?ќе\s+остане\s+(?:непродаден|непродадена|неиздаден|неиздадена)/u)
    || enHas(/\b(?:what if|if)\b[\s\S]{0,40}\b(?:not|never|doesn't|does not|don't|do not|cannot|can't|fail)\b[\s\S]{0,30}\b(?:sell|sold|rent|rented|lease|buyer|tenant|client)\b/u)
    || enHas(/\bwhat if\b[\s\S]{0,35}\b(?:unsold|unrented|no buyer|no tenant|no client|nobody buys|no one buys)\b/u)
    || enHas(/\bif\s+you\s+(?:do\s+not|don't|cannot|can't|fail\s+to)\s+(?:find|sell|rent)\b/u)
  ) add('what_if_not_sold');

  // 2. Lower commission / discount.
  if (
    cyrHas(/(?:помала|помал|помало|пониска|понизок|намалена|намален|помалиот|понискиот|помалку)\s+(?:\p{L}*\s+){0,2}(?:провизиј\p{L}*|процент\p{L}*|надомест\p{L}*|такса\p{L}*)/u)
    || cyrHas(/(?:провизиј\p{L}*|процент\p{L}*|надомест\p{L}*)\s+(?:\p{L}*\s+){0,3}(?:помала|помал|помало|пониска|понизок|намали|намалена|намален|попуст|дисконт|минималн)/u)
    || cyrHas(/(?:намали|намалете|намалува|намалувајте|направи\s+попуст|дајте\s+попуст)\s+(?:\p{L}*\s+){0,3}(?:провизиј|процент|надомест|такса|цена)/u)
    || cyrHas(/(?:попуст|дисконт)\s*(?:\p{L}*\s+){0,3}(?:провизиј|процент|надомест|цена)/u)
    || (asks && cyrHas(/(?:провизиј|процент|надомест|такса)/u) && cyrHas(/(?:помала|помал|помало|пониска|понизок|намал|попуст|дисконт|минималн|најмал|најниск)/u))
    || cyrHas(/(?:дали\s+)?(?:може|можам)\s+(?:ли\s+)?(?:да\s+се\s+)?(?:договори|договориме|направи|даде)\s+(?:\p{L}*\s+){0,3}(?:провизиј|процент|надомест|попуст)/u)
    || cyrHas(/(?:минималн\p{L}*|најмал\p{L}*|најниск\p{L}*)\s+(?:\p{L}*\s+){0,2}(?:провизиј|процент|надомест)/u)
    || enHas(/\b(?:lower|reduce|discount|cheaper|less|smaller|negotiate|minimum|minimal|best)\b[\s\S]{0,30}\b(?:commission|fee|percentage|rate)\b/u)
    || enHas(/\b(?:commission|fee)\b[\s\S]{0,30}\b(?:lower|reduced|discount|negotiable|cheaper|minimum|cut)\b/u)
    || enHas(/\b(?:can|could|would)\s+(?:you|we)\b[\s\S]{0,20}\b(?:lower|reduce|discount|negotiate|cut)\b[\s\S]{0,25}\b(?:commission|fee|rate)\b/u)
  ) add('discount');

  // 3. Legal / notary / tax costs.
  const legalCue = cyrHas(/(?:адвокат\p{L}*|нотар\p{L}*|правни\s+трошоц\p{L}*|судски\s+трошоц\p{L}*|данок\p{L}*|трошоц\p{L}*\s+(?:за|на|околу)\s+(?:нотар|адвокат)|нотарски\s+трошоц\p{L}*)/u)
    || enHas(/\b(?:notary|notaries|lawyer|lawyers|advocate|attorney|legal costs?|legal fees?|transfer tax|tax|taxes)\b/u);
  const legalAsk = asks && (cyrHas(/(?:кој|која|кои|колку|дали|што|како|треба|плаќа|плаќам|плаќаат|на\s+товар|обврск|половина|договор|страни)/u)
    || enHas(/\b(?:who|what|how much|does|do|is|are|will|should)\b/u));
  if (legalCue && legalAsk) add('legal_costs');

  // 4. When/how the owner gets paid.
  if (
    cyrHas(/(?:кога|како)[\s\S]{0,30}(?:ќе\s+)?(?:ми\s+)?(?:ги\s+|го\s+|ја\s+)?(?:се\s+)?(?:исплатите|исплатиш|исплаќате|исплаќа|исплатат|платите|платиш|плаќате|плаќаат|платат|дадете|давате|добијам|добивам|добиете|добиеш|легнат|легне|пристигнат|пристигне|следува)/u)
    || cyrHas(/(?:кога|како)\s+(?:ги\s+)?(?:добивам|добијам)\s+парите/u)
    || cyrHas(/(?:дали\s+)?(?:ќе\s+)?(?:ми\s+)?(?:исплатите|платите)\s+(?:на|при|по)\s+(?:потпишување|договор|нотар)/u)
    || cyrHas(/исплат\p{L}*[\s\S]{0,20}(?:кога|рок|датум)/u)
    || enHas(/\b(?:when|how)\b[\s\S]{0,35}\b(?:get paid|be paid|paid|pay me|pay us|receive\s+(?:the\s+|my\s+|our\s+|a\s+)?(?:money|payment|funds|amount)|get\s+(?:the\s+|my\s+)?money|payment|payout)\b/u)
  ) add('payment_timing');

  // 5. The agency contract. Noun boundaries stop the verb «договоривме»
  // («за која цена се договоривме») from reading as a contract question — its
  // price noun belongs to `agreed_price` below.
  if (
    cyrHas(/(?:каков|каква|какво|какви|кој|која|кое|кои|што)\s+(?:\p{L}*\s+){0,3}договор(?:от|и|ите)?(?![\p{L}])/u)
    || cyrHas(/(?:дали\s+)?(?:има|постои|потпишуваме|склучуваме|потпишавме)\s+(?:\p{L}*\s+){0,3}договор(?:от|и|ите)?(?![\p{L}])/u)
    || cyrHas(/(?:колку\s+(?:е\s+)?долг|колку\s+долго(?:\s+трае)?|колку\s+трае|колку\s+време\s+трае)\s+(?:договорот|договор)(?![\p{L}])/u)
    || cyrHas(/(?:дали\s+)?(?:може|можам|можеме)\s+да\s+(?:се\s+)?(?:раскине|откаже|прекине)\s+(?:договорот|договор)(?![\p{L}])/u)
    || cyrHas(/(?:услови|условите|клаузули|клаузулите|одредби|одредбите)\s+(?:на|во|од)\s+(?:договорот|договор)(?![\p{L}])|(?:услови|условите|клаузули|клаузулите|одредби|одредбите)\s+(?:на|во|од)\s+(?:соработка|соработката|ангажман|ангажманот)/u)
    || cyrHas(/(?:што|какви|кои)\s+(?:содржи|пишува|се\s+условите)\s+(?:\p{L}*\s+){0,2}договор(?:от)?(?![\p{L}])/u)
    || cyrHas(/(?:каков|кој)\s+документ\s+потпишуваме/u)
    || cyrHas(/(?:какви|кои)\s+(?:се\s+)?(?:вашите\s+)?услови\s*(?:\?|$)/u)
    || enHas(/\b(?:what|which|how long|can|could|is there|do we|will we)\b[\s\S]{0,35}\b(?:contract|agreement)\b/u)
    || enHas(/\b(?:contract|agreement)\b[\s\S]{0,35}\b(?:terms|long|cancel|canceled|cancelled|terminate|sign|signing|content|include)\b/u)
    || enHas(/\bwhat are (?:the|your) (?:terms|conditions)\b/u)
  ) add('contract_terms');

  // 5b. The price the owner and the agency agreed on (field capture 2026-12-31:
  // «ZA KOJA CENA SE DOGOVORIVME TOGAS ?»). The answer is the property's stored
  // clean price, never the generic contract-terms pool.
  const agreedPriceNoun = cyrHas(/(?:цена\p{L}*|кирија\p{L}*)/u)
    || enHas(/\b(?:price|rent)\b/u);
  const agreedPriceVerb = cyrHas(/(?:договоривме|договориме|договоривте|договориле|сме\s+се\s+договориле|договорен\p{L}*)/u)
    || enHas(/\b(?:agree|agreed|agreeing|settle|settled|settling)\b/u);
  if (agreedPriceNoun && agreedPriceVerb
    && (asks || cyrHas(/(?:која|колку|колкава|каква|што|по\s+која|за\s+која|со\s+која)/u)
      || enHas(/\b(?:what|which|how\s+much)\b/u))) add('agreed_price');

  // 6. Exclusivity / right to sell or rent yourself.
  if (
    cyrHas(/(?:ексклузив|исклучив)|(?:само\s+кај\s+вас|само\s+преку\s+вас)/u)
    || cyrHas(/(?:дали\s+)?(?:можам|може|смеам|имам\s+право)\s+(?:и\s+)?(?:сам|сама|самостојно|лично)\s+да\s+(?:го\s+|ја\s+)?(?:продавам|продадам|издавам|издадам|изнајмувам|изнајмам)/u)
    || cyrHas(/(?:можам|може|смеам)\s+да\s+(?:го\s+|ја\s+)?(?:продавам|издавам|огласувам)\s+(?:и\s+)?(?:сам|сама|на\s+друго\s+место|преку\s+друга\s+агенција)/u)
    || cyrHas(/(?:дали\s+)?(?:може|можам|смеам)\s+(?:и\s+)?на\s+друго\s+место/u)
    || cyrHas(/(?:дали\s+)?има\s+ексклузив\p{L}*/u)
    || cyrHas(/(?:дали\s+)?(?:сум|сме|сте)?\s*(?:врзан|врзана|врзани|обврзан|обврзана|обврзани)\s+(?:сум|сме|сте)?\s*(?:само\s+|исклучиво\s+)?со\s+вас/u)
    || enHas(/\bexclusiv(?:e|ity)\b/u)
    || enHas(/\bcan i\s+(?:also\s+)?(?:sell|rent|lease)\b[\s\S]{0,25}\b(?:myself|on my own|by myself|too|as well)\b/u)
    || enHas(/\bcan i\s+(?:list|advertise|put it)\b[\s\S]{0,25}\b(?:another agency|other agencies|elsewhere|myself)\b/u)
    || enHas(/\bcan i\s+(?:sell|rent|lease)\s+it\s+(?:myself|too|as well)\b/u)
    || enHas(/\bdo i have (?:the\s+)?right to\s+(?:sell|rent|lease)\b/u)
  ) add('exclusivity');

  // 7. Required documents.
  if (
    cyrHas(/(?:кои|какви|што|колку)\s+(?:документи|хартии|папири)\s+(?:ми\s+)?(?:требаат|се\s+потребни|потребни|се\s+бараат|бараат|се\s+подаваат|да\s+донесам|да\s+обезбедам|водам)/u)
    || cyrHas(/(?:дали\s+)?(?:ми\s+)?(?:требаат|потребни\s+се)\s+(?:некои\s+)?(?:документи|хартии|папири)/u)
    || cyrHas(/(?:што|кое)\s+(?:ми\s+)?(?:треба)\s+од\s+(?:документи|хартии|папири)/u)
    || cyrHas(/(?:документи|хартии)\s+(?:што|кои|какви)\s+(?:ми\s+)?(?:требаат|се\s+потребни)/u)
    || enHas(/\b(?:what|which)\s+(?:documents|papers|paperwork)\b[\s\S]{0,35}\b(?:need|required|do i|should i|must i|bring|prepare)\b/u)
    || enHas(/\b(?:what|which)\s+(?:documents|papers)\s+do i\s+(?:need|bring)\b/u)
    || enHas(/\b(?:do i|will i)\s+need\s+(?:any\s+)?(?:documents|papers)\b/u)
    || enHas(/\bwhat\s+paperwork\b/u)
  ) add('documents');

  // 8. Commission / who pays the agency. Includes the condition wording
  // («KAKVI SE USLOVITE ZA PROVIZIJATA ?») and the v→c typo fold.
  if (
    (asks && cyrHas(/(?:провизиј|комисиј|процент|надомест|агенциск[а-я]*\s+(?:такса|надомест|провизиј))/u) && cyrHas(/(?:колку|која|каква|какви|каков|какво|колкава|колкав|услови|услов|кој|кои|што|дали|има|земате|наплаќате|плаќа|плаќам|плаќате|вашата|вашиот|вашата\s+провизија|ви\s+е|изнесува|значи|може|без\s+провизија)/u))
    || cyrHas(/(?:што|колку)\s+(?:земате|наплаќате|заработувате|ви\s+следува|ви\s+припаѓа)/u)
    || cyrHas(/(?:дали|што)\s+(?:треба\s+да\s+ви\s+платам|ви\s+плаќам|плаќам\s+нешто|ви\s+давам)/u)
    || cyrHas(/(?:кој|која|кои)\s+плаќа\s+(?:провизиј|процент|надомест|вас|вашата|агенцијата)/u)
    || cyrHas(/(?:од\s+кој|од\s+кого|од\s+каде)\s+(?:џеб|земате|се\s+пари|ви\s+се|пари)/u)
    || cyrHas(/(?:дали\s+)?(?:вие\s+)?(?:земате|наплаќате)\s+(?:нешто|пари|провизиј|процент)/u)
    || cyrHas(/(?:како|на\s+кој\s+начин)\s+(?:се\s+)?(?:наплаќате|заработувате|земате\s+пари|функционира\s+(?:без\s+провизија|провизијата))/u)
    || cyrHas(/(?:што\s+значи|како\s+функционира|како\s+работи|дали\s+е)\s+(?:\p{L}*\s*){0,4}(?:без\s+провизија|без\s+комисија)/u)
    || enHas(/\b(?:how much|what|which|do i|do we|is there|who pays|from whose|how do you)\b[\s\S]{0,45}\b(?:commission|fee|percentage|percent|charge|take)\b/u)
    || enHas(/\b(?:commission|fee|percentage|percent)\b[\s\S]{0,40}\b(?:how much|what|who pays|do i pay|do we pay|is it|for you)\b/u)
    || enHas(/\b(?:do i|do we|will i|will we)\s+(?:pay|owe)\s+(?:you\s+)?(?:a\s+)?(?:commission|fee|anything)\b/u)
    || enHas(/\b(?:who pays|from whose pocket|where does the money come from|where do you take money from)\b/u)
    || enHas(/\b(?:how do you earn|how do you make money|how does the no[- ]commission model work|what does no commission mean)\b/u)
  ) add('commission');

  // 9. Sale/rent timeline.
  if (
    cyrHas(/(?:колку\s+(?:време|долго|брзо)|за\s+колку\s+време)[\s\S]{0,30}(?:трае|потрае|продад|продава|издад|издава|изнајм|најд|продажба|издавање|закуп)/u)
    || cyrHas(/колку\s+трае\s+(?:продажбата|издавањето|постапката)/u)
    || cyrHas(/(?:кога|дали)\s+(?:ќе\s+)?(?:се\s+)?(?:продаде|издаде|изнајми|најде\s+(?:купувач|закупец|клиент))/u)
    || cyrHas(/(?:дали\s+)?(?:ќе\s+)?(?:се\s+)?(?:продаде|издаде)\s+брзо/u)
    || cyrHas(/(?:колку\s+брзо|колку\s+лесно)\s+(?:е\s+)?(?:да\s+се\s+)?(?:продаде|издаде|најде)/u)
    || cyrHas(/(?:кога|за\s+колку\s+време)\s+(?:може|ќе)\s+(?:да\s+се\s+)?(?:продаде|издаде|најде\s+(?:купувач|закупец|клиент))/u)
    || enHas(/\b(?:how long|how fast|how quickly|how soon|when)\b[\s\S]{0,40}\b(?:take|takes|sell|sold|sale|rent|rented|lease|tenant|find a buyer|find a tenant)\b/u)
    || enHas(/\b(?:how long|how fast)\s+(?:will it|does it|to)\s+(?:take\s+)?(?:to\s+)?(?:sell|rent|find)\b/u)
    || enHas(/\bhow fast will it sell\b/u)
  ) add('timeline');

  // 10. What happens next.
  if (
    cyrHas(/(?:што\s+е\s+следниот\s+чекор|кој\s+е\s+следниот\s+чекор|што\s+понатаму|што\s+следува|како\s+оди\s+понатаму|како\s+понатаму|што\s+правиме\s+понатаму|што\s+следно|од\s+каде\s+да\s+почнеме|од\s+каде\s+почнуваме|како\s+да\s+(?:за\s+)?почнеме|кога\s+да\s+(?:за\s+)?почнеме|што\s+да\s+правам\s+(?:сега|понатаму)|како\s+продолжуваме)/u)
    || cyrHas(/(?:што|како)\s+(?:треба\s+)?(?:да\s+)?(?:правиме|направиме|направам|направи|процедираме|продолжиме)(?:\s+(?:понатаму|сега|следно))?/u)
    || enHas(/\b(?:what is|what's|what are)\s+(?:the\s+)?next\s+steps?\b/u)
    || enHas(/\bwhat happens (?:next|now)\b/u)
    || enHas(/\bwhat(?:'s| is)\s+next\b/u)
    || enHas(/\bhow do we (?:start|begin|proceed|go from here)\b/u)
    || enHas(/\bwhere do we (?:start|begin)\b/u)
    || enHas(/\bwhat do we do (?:next|now)\b/u)
  ) add('next_step');

  // 11. Must the owner visit the office.
  if (
    cyrHas(/(?:дали\s+)?(?:морам|треба|мора|може)\s+(?:да\s+)?(?:дојдам|дојдете|одам|доаѓам)\s+(?:кај\s+вас|во\s+канцеларија|на\s+адреса|лично)/u)
    || cyrHas(/(?:каде\s+(?:ви\s+е|се\s+наоѓа|е)\s+канцеларија\p{L}*|каде\s+да\s+дојдам|каде\s+се\s+наоѓате|која\s+ви\s+е\s+адресата)/u)
    || cyrHas(/(?:каква|која)\s+е\s+адресата\s+(?:на\s+)?(?:канцеларијата|агенцијата)|каде\s+се\s+наоѓа\s+(?:канцеларијата|агенцијата)/u)
    || cyrHas(/(?:дали\s+)?(?:треба|мора)\s+(?:лично\s+)?да\s+(?:доаѓам|дојдам)\s+(?:кај\s+вас|во\s+канцеларија)/u)
    || cyrHas(/(?:дали\s+)?(?:може|можеме)\s+(?:да\s+се\s+видиме|да\s+дојдам)\s+(?:во\s+канцеларија|кај\s+вас|лично)/u)
    || enHas(/\b(?:do i|do we|must i|should i|need i)\b[\s\S]{0,25}\b(?:come|visit|go)\b[\s\S]{0,30}\b(?:office|your office|in person|to you)\b/u)
    || enHas(/\b(?:do i|do we)\s+(?:have|need)\s+to\s+(?:come|visit|go)\b/u)
    || enHas(/\bwhere is your office\b|\bwhere are you located\b|\bwhat is your address\b|\bwhere is the office\b/u)
    || enHas(/\b(?:do i|do we)\s+(?:have|need)\s+to\s+come\s+(?:in person|to the office)\b/u)
  ) add('office_visit');

  // 12. Advertising / portals.
  if (
    cyrHas(/(?:каде|на\s+кои\s+места|преку\s+што)\s+(?:ќе\s+)?(?:го\s+|ја\s+|ги\s+)?(?:објавите|огласите|рекламирате|промовирате|објавувате|огласувате)/u)
    || cyrHas(/(?:кои|какви)\s+(?:портали|канали|сајтови|мрежи)\s+(?:ги\s+)?(?:користите|имате|ќе\s+користите)/u)
    || cyrHas(/(?:како|на\s+кој\s+начин)\s+(?:ќе\s+)?(?:го\s+|ја\s+)?(?:промовирате|рекламирате|огласите|објавувате)/u)
    || cyrHas(/(?:каде|како)\s+(?:ќе\s+)?се\s+(?:објавува|огласува|рекламира|промовира)/u)
    || cyrHas(/(?:имате\s+ли|дали\s+имате)\s+(?:сајт|веб\s+страница|вебсајт)/u)
    || cyrHas(/(?:каде|на\s+кој\s+сајт|на\s+која\s+страница)\s+(?:ќе\s+)?(?:биде\s+)?(?:објавен|огласен|објавена)/u)
    || cyrHas(/(?:дали\s+)?(?:ќе\s+)?(?:биде\s+)?(?:објавен|огласен)\s+(?:на|по)\s+(?:портали|сајтови|мрежи)/u)
    || enHas(/\b(?:where|how|which)\b[\s\S]{0,35}\b(?:advertise|promote|market|list|publish|post)\b/u)
    || enHas(/\b(?:which|what|do you use)\b[\s\S]{0,25}\b(?:portals|websites|channels|platforms)\b/u)
    || enHas(/\bdo you have (?:a\s+)?(?:website|site|web site)\b/u)
    || enHas(/\bwhere will (?:it|the property|the flat)\b[\s\S]{0,25}\b(?:be\s+)?(?:advertised|published|posted|listed)\b/u)
  ) add('marketing');

  // 13. Are the clients verified / serious (and the owner rejects window shoppers).
  // The adjective stem is inflected: «озбилен» / «озбилни» / «озбилна» share
  // the root «озбил», so the old bare «озбилн» missed the exact live sentence.
  const qaClientNoun = cyrHas(/(?:клиент|купувач|закуп)/u) || enHas(/\b(?:clients?|buyers?|tenants?)\b/u);
  const qaQualityAdj = cyrHas(/(?:проверен|сериозн|озбил\p{L}*|квалитетн|доверлив|безбедн|сигурн)/u)
    || enHas(/\b(?:verified|vetted|serious|reliable|trustworthy|checked|quality)\b/u);
  const qaWindowShopper = cyrHas(/(?:шетач|шетал|сетац|сетал|лутал|радикал|несериозн|неозбилн)/u)
    || enHas(/\b(?:window\s*shoppers?|tire\s*kickers?|time\s*wasters?)\b/u);
  if (
    (qaClientNoun && qaQualityAdj && (asks || cyrHas(/(?:дали|како|имате|проверувате|се\s+вашите)/u)
      || enHas(/\b(?:are|do|how)\b/u)))
    || (qaClientNoun && qaWindowShopper)
    || (qaQualityAdj && qaWindowShopper)
    || enHas(/\bhow do you (?:verify|check|vet)\b/u)
  ) add('client_quality');

  // 14. What type/profile of clients.
  if (
    cyrHas(/(?:каков|каква|какви|кој|кои)\s+(?:тип|профил|вид)\s+(?:на\s+)?(?:клиенти|купувачи|закупци|клиент|купувач|закупец)/u)
    || cyrHas(/(?:какви|каков|кои)\s+(?:клиенти|купувачи|закупци)\s+(?:имате|нудите|барате|доаѓаат|привлекувате)/u)
    || cyrHas(/(?:со\s+какви|со\s+кои)\s+(?:клиенти|купувачи|закупци)\s+(?:работите)/u)
    || enHas(/\b(?:what|which|what kind of|what type of)\b[\s\S]{0,25}\b(?:clients?|buyers?|tenants?|profile)\b/u)
    || enHas(/\bwhat (?:type|kind|profile) of (?:clients?|buyers?|tenants?)\b/u)
  ) add('client_type');

  // 15. Valuation.
  if (
    cyrHas(/(?:колку|колкава|колкав)\s+(?:вреди|вред\p{L}*|е\s+вредноста|е\s+цената|можам\s+да\s+добијам|може\s+да\s+се\s+добие|би\s+се\s+продал(?:а|о)?)/u)
    || cyrHas(/(?:дали\s+)?(?:може|можете|имате)\s+(?:да\s+направите\s+)?(?:проценка|процените)/u)
    || cyrHas(/(?:направете|дајте)\s+(?:ми\s+)?(?:проценка|реална\s+цена)/u)
    || cyrHas(/колку\s+(?:пари\s+|евра\s+)?можам\s+да\s+добијам/u)
    || cyrHas(/(?:процени|проценете)\s+(?:го\s+|ја\s+)?(?:станот|недвижноста|куќата)/u)
    || cyrHas(/колку\s+(?:можам|може)\s+да\s+добијам\s+(?:за|од)\s+(?:станот|недвижноста|имотот|куќата|плацот)/u)
    || enHas(/\b(?:how much|what)\b[\s\S]{0,25}\b(?:worth|value|valuation|estimate)\b/u)
    || enHas(/\b(?:can you|could you|do you)\s+(?:estimate|appraise|value|give me a valuation)\b/u)
    || enHas(/\b(?:what is|what's)\s+my\s+(?:property|flat|apartment|house)\s+worth\b/u)
    || enHas(/\bhow much can i (?:get|ask|expect)\b/u)
  ) add('valuation');

  // 16. Who handles the case.
  if (
    cyrHas(/(?:кој|која|кои|кој\s+агент|кој\s+вработен)\s+(?:ќе\s+|ке\s+)?(?:работи|се\s+грижи|го\s+води|ја\s+води|ќе\s+го\s+води|ќе\s+работи)\s+(?:со|на|за|околу)?\s*(?:мојот|мојата|моето|моите)?\s*(?:стан|недвижност|куќа|имот|случај|предмет)/u)
    || cyrHas(/(?:кој|која)\s+(?:ќе\s+)?(?:агент|вработен)\s+(?:ќе\s+)?(?:работи|се\s+грижи|го\s+води|води)/u)
    || cyrHas(/(?:кој|која)\s+(?:ќе\s+)?(?:го\s+|ја\s+)?(?:води|презема)\s+(?:мојот\s+|мојата\s+|моето\s+)?(?:случај|стан|недвижност|имот)/u)
    || cyrHas(/(?:кој|која)\s+(?:ќе\s+биде|е)\s+(?:мојот|мојата)\s+(?:агент|вработен)/u)
    || cyrHas(/(?:кој|која)\s+(?:ќе\s+)?(?:ме\s+)?(?:контактира|јавува|се\s+јавува)/u)
    || cyrHas(/(?:кој|која)\s+е\s+задолжен\s+(?:за|за\s+мојот|за\s+мојата)/u)
    || enHas(/\b(?:who|which agent|which person)\b[\s\S]{0,30}\b(?:handle|handles|manage|manages|work with|works with|take care of|takes care of|be responsible for|responsible for)\b/u)
    || enHas(/\bwho will (?:handle|manage|work on|take care of)\b/u)
    || enHas(/\b(?:which|who)\s+agent\b/u)
  ) add('who_handles');

  // 17. Will Ana personally come / show the property.
  if (
    cyrHas(/(?:дали\s+)?(?:ти|вие|вашиот\s+агент|ќе\s+дојдеш|ќе\s+дојдете|ќе\s+бидеш|ќе\s+бидете)\s*(?:\p{L}*\s*){0,4}(?:на\s+посета|со\s+клиентите|со\s+клиент|да\s+ја\s+покажеш|да\s+ја\s+покажете|да\s+ја\s+претставиш|да\s+ја\s+презентираш|присутен|присутна|сам|сама|лично)/u)
    || cyrHas(/(?:дали\s+)?(?:ти|вие)\s+(?:лично\s+)?(?:ќе\s+)?(?:дојдеш|дојдете|доаѓаш|доаѓате|бидеш|бидете)\s*(?:\?|$|\s+(?:на\s+посета|во\s+станот|со\s+клиенти|лично|присутен|присутна))/u)
    || cyrHas(/(?:ќе\s+)?(?:дојде|дојдат)\s+ли\s+(?:ти|вие|сами|лично)/u)
    || cyrHas(/(?:дали\s+)?(?:ти|вие)\s+(?:лично\s+)?(?:ќе\s+)?(?:ги\s+)?(?:носиш|водиш|носите|водите)\s+(?:клиентите|клиенти)\s*(?:кај\s+мене|на\s+посета|во\s+станот)?/u)
    || cyrHas(/(?:дали\s+)?(?:ти|вие)\s+(?:ќе\s+)?(?:ја\s+)?(?:покажеш|покажете|презентираш|презентирате)\s+(?:недвижноста|станот|куќата|имотот)/u)
    || cyrHas(/(?:дали\s+)?(?:ти|вие)\s+(?:ќе\s+)?(?:дојдеш|дојдете|бидеш|бидете)\s+(?:присутен|присутна|со\s+мене|на\s+посета|со\s+клиентите)/u)
    || cyrHas(/(?:ќе\s+)?(?:доаѓаш|доаѓате)\s+(?:со\s+клиентите|на\s+посета|со\s+мене)/u)
    || cyrHas(/(?:ќе\s+)?(?:ме\s+)?(?:водиш|носиш|водите|носите)\s+(?:ли\s+)?(?:ти|вие)?\s*(?:кај\s+клиентите|клиентите|клиенти|на\s+посета|во\s+станот)/u)
    || cyrHas(/(?:кој|која)\s+(?:ќе\s+)?(?:дојде|доаѓа|биде\s+присутен)\s+(?:на\s+посета|со\s+клиентите)/u)
    || enHas(/\bwill you\b[\s\S]{0,30}\b(?:come|show|bring|attend|be present)\b/u)
    || enHas(/\b(?:are you|will you be)\s+(?:coming|present|coming along)\b/u)
    || enHas(/\bwill you (?:show|present|bring|accompany|come to)\b/u)
    || enHas(/\bwho will (?:come|show|bring|attend)\b/u)
  ) add('agent_visit');

  return out;
}

export function ownerQaQuestionFlags(text: string): OwnerQaQuestionFlags {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'owner-qa');
  const structural = ownerQaStructure(raw);
  const questions: OwnerQaQuestion[] = [];
  if (hit && OWNER_QA_SET.has(hit.form)) {
    questions.push(hit.form as OwnerQaQuestion);
  }
  for (const q of OWNER_QA_ORDER) {
    if (structural.has(q) && !questions.includes(q)) questions.push(q);
  }
  return { questions, ...(hit ? { hit } : {}) };
}

export function parseOwnerQaClass(text: string): OwnerQaResolution | undefined {
  const flags = ownerQaQuestionFlags(text);
  if (flags.questions.length === 0) return undefined;
  const raw = String(text ?? '');
  if (flags.hit) {
    return {
      ...flags.hit,
      question: flags.questions[0]!,
      questions: flags.questions,
    };
  }
  const script = scriptOf(raw);
  const language: 'Macedonian' | 'English' = /\b(?:how|what|which|when|where|who|do|does|can|could|is|are|will|would|the|my|your|a|an)\b/u.test(raw.toLowerCase()) ? 'English' : 'Macedonian';
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : (language === 'English' ? 'english' : 'latin');
  return {
    form: flags.questions[0]!, variant: raw.trim(), bucket, script, language,
    question: flags.questions[0]!, questions: flags.questions,
  };
}

export interface OwnerTermConfirmationResolution extends ClassVariantHit {
  relativeBeforeNewYear: boolean;
}

// Productive owner-term-confirmation reader: accept (term agreement or a
// booking/confirm verb + politeness), reject (negated term agreement), the
// relative «before New Year» acceptance and a single stated clock. Full-message
// token coverage keeps bare «MOZE»/«OK» in the owner-answer-understanding
// class, never here.
export function parseOwnerTermConfirmationClass(text: string): OwnerTermConfirmationResolution | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'owner-term-confirmation');
  if (hit) return { ...hit, relativeBeforeNewYear: hit.form === 'relative_before_new_year' };
  const { lat, latToks, cyrToks } = structView(folded);
  const latTime = cleanTimeText(folded).toLowerCase();
  const cyrTime = cleanTimeText(normalizeMc(folded));
  const ret = (form: string, english: boolean, relative = false): OwnerTermConfirmationResolution =>
    ({ ...structuralHit(raw, form, english), relativeBeforeNewYear: relative });
  const isEng = scriptOf(raw) === 'Latin' && /^[a-z0-9 :.]+$/u.test(latTime);
  // ── relative before New Year ───────────────────────────────────────────────
  const cyrRelAllowed = new Set(['пред', 'до', 'нова', 'новата', 'година', 'е', 'ми',
    'одговара', 'ок', 'океј', 'може', 'закажи', 'потврди', 'во', 'ред', 'добро',
    'супер', 'важи', 'да', 'тоа', 'терминот', 'времето', 'ми']);
  if (allTokensIn(cyrToks, cyrRelAllowed)
    && hasAnyToken(cyrToks, ['пред', 'до'])
    && hasAnyToken(cyrToks, ['нова', 'новата']) && hasAnyToken(cyrToks, ['година'])) {
    return ret('relative_before_new_year', false, true);
  }
  const engRelAllowed = new Set(['before', 'the', 'new', 'year', 'years', 'is', 'fine',
    'works', 'for', 'me', 'book', 'it', 'please', 'yes', 'ok', 'okay', 'great',
    'sure', 'that', 'time', 'go', 'ahead', 'and', 'confirm', 'visit', 'works']);
  if (isEng && allTokensIn(latToks, engRelAllowed)
    && hasAnyToken(latToks, ['before']) && hasAnyToken(latToks, ['new'])
    && hasAnyToken(latToks, ['year', 'years'])) {
    return ret('relative_before_new_year', true, true);
  }
  // ── explicit single clock («во 18:30», «at 18:30 works») ───────────────────
  const cyrClock = /^(?:(?:да|ок|океј|добро|во\s+ред|може|нека\s+биде|супер)\s+)?(?:во\s+)?\d{1,2}[:.]\d{2}(?:\s*(?:часот|h))?(?:\s+(?:ок|океј|во\s+ред|ми\s+одговара|може|добро|супер))?[.!]?$/u;
  if (cyrClock.test(cyrTime)) return ret('new_time_stated', false);
  const engClock = /^(?:(?:ok|okay|yes|sure|fine|great)\s+)?(?:at\s+)?\d{1,2}[:.]\d{2}(?:\s*(?:h|hours?))?(?:\s+(?:ok|okay|works|fine|please))?[.!]?$/u;
  if (isEng && engClock.test(latTime)) return ret('new_time_stated', true);
  // ── reject: negated term agreement ─────────────────────────────────────────
  const cyrRejectAllowed = new Set(['не', 'ми', 'одговара', 'тој', 'терминот', 'термин',
    'е', 'добар', 'добра', 'добро', 'можам', 'тоа', 'времето', 'во', 'овој', 'оваа',
    'тој', 'за', 'жал', 'извини', 'на', 'дека', 'да']);
  if (allTokensIn(cyrToks, cyrRejectAllowed) && hasAnyToken(cyrToks, ['не'])
    && (hasAnyToken(cyrToks, ['термин', 'терминот', 'време', 'времето', 'одговара', 'добар', 'добра', 'добро']))
    && (hasAnyToken(cyrToks, ['одговара', 'добар', 'добра', 'добро']) || hasAnyToken(cyrToks, ['можам']))) {
    return ret('reject_owner_term', false);
  }
  const engRejectAllowed = new Set(['the', 'time', 'term', 'that', 'this', 'it', 'does',
    'not', 'doesnt', 'work', 'works', 'suit', 'suits', 'is', 'good', 'fine', 'for', 'me',
    'cannot', 'can', 'cant', 'do', 'dont', 'i', 'no', 'ok', 'okay', 'sorry']);
  if (isEng && allTokensIn(latToks, engRejectAllowed)
    && hasAnyToken(latToks, ['not', 'doesnt', 'cannot', 'cant', 'dont', 'no'])
    && hasAnyToken(latToks, ['time', 'term', 'works', 'work', 'suits', 'suit', 'good'])) {
    return ret('reject_owner_term', true);
  }
  // ── accept: booking/confirm verb or term agreement (never containing «не») ─
  const negated = hasAnyToken(cyrToks, ['не', 'нема', 'без'])
    || (isEng && hasAnyToken(latToks, ['not', 'no', 'dont', 'doesnt', 'wont', 'cant', 'cannot', 'never']));
  if (!negated) {
    const cyrBookAllowed = new Set(['да', 'закажи', 'закажете', 'го', 'ја', 'посетата',
      'посета', 'договори', 'договорете', 'потврди', 'потврдете', 'во', 'ред', 'добро',
      'ок', 'океј', 'супер', 'важи', 'се', 'согласувам', 'прифаќам', 'потврдувам', 'го']);
    const cyrBookVerb = cyrToks.some(t =>
      ['закажи', 'закажете', 'договори', 'договорете', 'потврди', 'потврдете', 'потврдувам'].includes(t));
    if (allTokensIn(cyrToks, cyrBookAllowed) && cyrBookVerb) return ret('accept_owner_term', false);
    const cyrAgreeAllowed = new Set(['тој', 'терминот', 'термин', 'ми', 'одговара', 'е',
      'добар', 'добра', 'добро', 'ок', 'океј', 'во', 'ред', 'да', 'супер', 'важи',
      'прифаќам', 'се', 'согласувам', 'време', 'времето', 'тоа', 'ова', 'овој']);
    const cyrAgreeWord = hasAnyToken(cyrToks, ['одговара', 'добар', 'добра', 'добро', 'ок',
      'океј', 'супер', 'важи', 'прифаќам', 'согласувам']);
    const cyrTermWord = hasAnyToken(cyrToks, ['термин', 'терминот', 'време', 'времето', 'тој', 'тоа', 'ова', 'овој']);
    if (allTokensIn(cyrToks, cyrAgreeAllowed) && cyrAgreeWord
      && (cyrTermWord || (hasAnyToken(cyrToks, ['ми']) && hasAnyToken(cyrToks, ['одговара'])))) {
      return ret('accept_owner_term', false);
    }
    const engBookAllowed = new Set(['yes', 'ok', 'okay', 'sure', 'please', 'go', 'ahead',
      'and', 'book', 'confirm', 'reserve', 'schedule', 'it', 'the', 'visit', 'viewing',
      'property', 'flat', 'that', 'time', 'term', 'sounds', 'good', 'great', 'works',
      'for', 'me', 'lets', 'do', 'right', 'all']);
    const engBookVerb = latToks.some(t => ['book', 'confirm', 'reserve', 'schedule'].includes(t));
    if (isEng && allTokensIn(latToks, engBookAllowed) && engBookVerb) return ret('accept_owner_term', true);
    const engAgreeAllowed = new Set(['the', 'time', 'term', 'that', 'this', 'it', 'works',
      'work', 'suits', 'suit', 'for', 'me', 'is', 'good', 'fine', 'ok', 'okay', 'great',
      'perfect', 'yes', 'sure', 'thats', 'agreed', 'accept', 'sounds']);
    const engAgreeWord = hasAnyToken(latToks, ['works', 'work', 'suits', 'suit', 'good',
      'fine', 'ok', 'okay', 'great', 'perfect', 'accept', 'agreed']);
    const engTermWord = hasAnyToken(latToks, ['time', 'term', 'that', 'this', 'it']);
    if (isEng && allTokensIn(latToks, engAgreeAllowed) && engAgreeWord
      && engTermWord && hasAnyToken(latToks, ['time', 'term'])) {
      return ret('accept_owner_term', true);
    }
  }
  return undefined;
}

/** Lowercase letters/digits with colon/dot kept (for clock clauses). */
function cleanTimeText(text: string): string {
  return String(text ?? '').toLowerCase().replace(/[’']/gu, '')
    .replace(/[^\p{L}\p{N}:.]+/gu, ' ').replace(/\s+/gu, ' ').trim();
}

/** Only the confirmation forms book the owner's term; reject/new-time forms
 *  share the grammar but must never be read as a client acceptance. */
export function isOwnerTermAcceptForm(form: string | undefined): boolean {
  return form === 'accept_owner_term' || form === 'relative_before_new_year';
}

// Productive see-you-there reader: a closing with «се гледаме/се видиме» (or
// «до гледање/до скоро») plus optional place/politeness words, and the English
// «see you (there/soon/then/around)». A question mark or an extra unrelated
// token is rejected. The form is see_you_there when a meeting place is named.
export function parseSeeYouThereClass(text: string): ClassVariantHit | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'see-you-there-deterministic');
  if (hit) return hit;
  if (/\?\s*$/u.test(raw.trim())) return undefined;
  const { lat, latToks, cyrToks } = structView(folded);
  const cyrAllowed = new Set(['ок', 'океј', 'добро', 'во', 'ред', 'супер', 'ајде', 'поздрав',
    'пријатно', 'чао', 'се', 'гледаме', 'видиме', 'таму', 'на', 'посетата', 'посета',
    'разгледувањето', 'разгледување', 'станот', 'станат', 'куќата', 'имотот', 'местото',
    'точно', 'самото', 'место', 'така', 'тогаш', 'до', 'гледање', 'скоро', 'видување',
    'и', 'вие', 'ние', 'пак', 'кај', 'пред', 'зградата', 'влезот', 'аголот', 'паркингот',
    'на', 'лице', 'лицето']);
  const cyrPhrase = allTokensIn(cyrToks, cyrAllowed) && (
    (hasAnyToken(cyrToks, ['се']) && hasAnyToken(cyrToks, ['гледаме', 'видиме']))
    || (hasAnyToken(cyrToks, ['до']) && hasAnyToken(cyrToks, ['гледање', 'скоро', 'видување'])));
  if (cyrPhrase) {
    const there = hasAnyToken(cyrToks, ['таму', 'посетата', 'посета', 'разгледувањето',
      'станот', 'станат', 'куќата', 'имотот', 'местото', 'место', 'точно', 'самото',
      'кај', 'пред', 'зградата', 'влезот', 'аголот', 'паркингот', 'лице', 'лицето']);
    return structuralHit(raw, there ? 'see_you_there' : 'see_you_generic', false);
  }
  if (lat && /^[a-z0-9 ]+$/u.test(lat)) {
    const engAllowed = new Set(['see', 'you', 'ya', 'there', 'soon', 'then', 'around',
      'later', 'ok', 'okay', 'good', 'great', 'alright', 'all', 'right', 'bye',
      'goodbye', 'at', 'the', 'visit', 'viewing', 'flat', 'apartment', 'property',
      'house', 'place', 'tomorrow', 'today', 'until', 'we', 'meet', 'again', 'so',
      'on', 'and', 'take', 'care']);
    if (allTokensIn(latToks, engAllowed) && (
      (hasAnyToken(latToks, ['see']) && hasAnyToken(latToks, ['you', 'ya']))
      || (hasAnyToken(latToks, ['until']) && hasAnyToken(latToks, ['then', 'soon', 'tomorrow']))
      || hasAnyToken(latToks, ['goodbye']))) {
      const there = hasAnyToken(latToks, ['there'])
        || (hasAnyToken(latToks, ['at']) && hasAnyToken(latToks, ['visit', 'viewing', 'flat', 'apartment', 'property', 'house', 'place']));
      return structuralHit(raw, there ? 'see_you_there' : 'see_you_generic', true);
    }
  }
  return undefined;
}

// ── FIVE CLASSES (13:24–13:43 capture): discovered-facts-memory,
// served-set-property-query, provision-ask-answer, two-properties-visit ──────

export interface DiscoveredFactsResolution extends ClassVariantHit {
  location?: string;
  bedrooms?: number;
  rentBudget?: number;
  service?: 'rent' | 'buy';
  type?: string;
  studio?: true;
}

const GJORCE_REGION_RE = /(?:gjor(?:c|ch|ce|che)|ѓор[чцќ]|гор[чцќ])/iu;

function gjorceRegionIn(text: string): 'Ѓорче Петров' | undefined {
  const probe = String(text ?? '').replace(/[đĐ]/gu, 'gj');
  if (GJORCE_REGION_RE.test(probe) || GJORCE_REGION_RE.test(normalizeMc(probe))) {
    return 'Ѓорче Петров';
  }
  return undefined;
}

function bedroomsIn(text: string): number | undefined {
  const probe = `${text.toLowerCase()} ${normalizeMc(text).toLowerCase()}`;
  if (/трособен|trosoben|three[\s-]*bedroom|3[\s-]*bedroom/u.test(probe)) return 3;
  if (/двособен|dvosoben|two[\s-]*bedroom|2[\s-]*bedroom|2[\s-]*bedrooms/u.test(probe)) return 2;
  if (/еднособен|ednosoben|one[\s-]*bedroom|1[\s-]*bedroom/u.test(probe)) return 1;
  // Feed convention: two bedrooms = three rooms (living room + bedrooms).
  if (/две\s+спални|dve\s+spalni|two\s+bedrooms/u.test(probe)) return 3;
  if (/една\s+спална|edna\s+spalna/u.test(probe)) return 2;
  return undefined;
}

function rentFigureIn(text: string): number | undefined {
  const raw = String(text ?? '');
  // Two-to-four digit figures only: a one-digit numeral («2» from a numeral
  // word typo) is never a rent or an EB.
  const m = /(?:^|\D)(\d{2,4})(?!\d)/u.exec(raw.replace(/[.,](?=\d{3}(?:\D|$))/gu, ''));
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 100 && n <= 10000 ? n : undefined;
}

export function parseDiscoveredFactsClass(text: string): DiscoveredFactsResolution | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  const hit = bestWholeClassHit(folded, 'discovered-facts-memory');
  if (!hit) return undefined;
  const probe = `${String(text ?? '')} ${hit.variant}`;
  const foldedProbe = `${folded} ${hit.variant}`;
  const location = gjorceRegionIn(foldedProbe) ?? gjorceRegionIn(String(text ?? ''))
    ?? detectAreaClass(hit.variant) ?? detectAreaClass(String(text ?? ''));
  const service: 'rent' | 'buy' | undefined =
    /(?:изнајм|изнајмув|кириј|kirij|iznajm|rent)/iu.test(foldedProbe) ? 'rent'
      : /(?:купув|купам|kupam|kupuv|kupuvanje|buy|prodazhba|продажб)/iu.test(foldedProbe) ? 'buy'
        // A region/type wish in this class is the rent-discovery start unless
        // the wording explicitly says buy («сакам стан во Ѓорче», «сакам стан»).
        : (hit.form === 'region_wish' || hit.form === 'type_wish') ? 'rent'
          : undefined;
  const studio = /(?:гарсоњер|garsonjer|studio)/iu.test(foldedProbe) ? true : undefined;
  const bedrooms = studio ? undefined : bedroomsIn(foldedProbe);
  const rentBudget = ['bedrooms_rent_bare', 'rent_only'].includes(hit.form)
    ? (rentFigureIn(hit.variant) ?? rentFigureIn(folded))
    : undefined;
  const type = /(?:стан\p{L}*|апартман\p{L}*|\bstan\p{L}*|\bflat\b|\bapartment\b|\bapartman\p{L}*|дуплекс\p{L}*|duplex)/iu.test(foldedProbe) ? 'стан' : undefined;
  return {
    ...hit,
    ...(location ? { location } : {}),
    ...(bedrooms !== undefined ? { bedrooms } : {}),
    ...(rentBudget !== undefined ? { rentBudget } : {}),
    ...(service ? { service } : {}),
    ...(type ? { type } : {}),
    ...(studio ? { studio: true as const } : {}),
  };
}

export interface ServedSetQueryResolution extends ClassVariantHit {
  features: string[];
}

function servedSetFeaturesIn(text: string): string[] {
  const raw = String(text ?? '').toLowerCase();
  const probe = `${raw} ${normalizeMc(String(text ?? '')).toLowerCase()}`;
  const has = (re: RegExp): boolean => re.test(probe);
  const features: string[] = [];
  if (has(/лифт|lift/iu)) features.push('лифт');
  if (has(/паркинг|parking/iu)) features.push('паркинг');
  if (has(/гараж|garage|garaz/iu)) features.push('гаража');
  if (has(/парно|греење|грејан|greenje|grejanje|heating|central heating/iu)) features.push('греење');
  if (has(/терас|балкон|terrace|balcony/iu)) features.push('тераса');
  if (has(/подрум|сутерен|basement/iu)) features.push('подрум');
  if (has(/наместен|опремен|furnished/iu)) features.push('наместен');
  if (has(/клима|air conditioning|climate/iu)) features.push('клима');
  if (has(/реновиран|renovated/iu)) features.push('реновиран');
  if (has(/двор|градина|yard|garden/iu)) features.push('двор');
  return features;
}

export function parseServedSetPropertyQueryClass(text: string): ServedSetQueryResolution | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  const hit = bestWholeClassHit(folded, 'served-set-property-query');
  if (!hit) return undefined;
  const features = servedSetFeaturesIn(hit.variant);
  const all = features.length > 0 ? features : servedSetFeaturesIn(String(text ?? ''));
  if (all.length === 0) return undefined;
  return { ...hit, features: all };
}

export function parseProvisionAskClass(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  const hits = matchAllClassForms(folded, 'provision-ask-answer')
    .filter(h => (tokensOf(h.variant).length >= 2 ? true : wholeMessageClassCoverage(folded, h.variant)));
  if (hits.length === 0) return undefined;
  return [...hits].sort((a, b) =>
    tokensOf(b.variant).length - tokensOf(a.variant).length
    || b.variant.length - a.variant.length)[0]!;
}

export interface TwoPropertiesVisitResolution extends ClassVariantHit {
  ebs: number[];
}

export function parseServedSetAvailabilityClass(text: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  return bestWholeClassHit(folded, 'served-set-availability');
}

export function parseTwoPropertiesVisitClass(text: string): TwoPropertiesVisitResolution | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  const hit = bestWholeClassHit(folded, 'two-properties-visit');
  if (!hit) return undefined;
  const source = `${raw} ${hit.variant}`;
  const ebs: number[] = [];
  for (const m of source.matchAll(/(?<!\d)(\d{2,4})(?!\d)/gu)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && !ebs.includes(n)) ebs.push(n);
  }
  return { ...hit, ebs: ebs.slice(0, 4) };
}

// ── SEVEN CLASSES (20:57–21:24 capture) ─────────────────────────────────────
function spacedDigitsFold(text: string): string {
  const spaced = String(text ?? '')
    .replace(/([\p{L}])(\d)/gu, '$1 $2')
    .replace(/(\d)([\p{L}])/gu, '$1 $2');
  return foldClassTypos(spaced);
}

function fusedClassHit(text: string, cls: string): ClassVariantHit | undefined {
  const def = CLASS_DEFS[cls];
  if (!def) return undefined;
  const key = (s: string): string => canonicalFold(String(s ?? '').replace(/[^\p{L}\p{N}]+/gu, ''));
  const want = key(foldClassTypos(text));
  if (!want) return undefined;
  for (const bucket of BUCKETS) {
    for (const form of def.structural_forms) {
      for (const variant of def.lexical[bucket][form] ?? []) {
        if (key(variant) !== want) continue;
        return {
          form, variant, bucket, script: scriptOf(variant),
          language: bucket === 'english' ? 'English' : 'Macedonian',
        };
      }
    }
  }
  return undefined;
}

function wholeBestHit(text: string, cls: string): ClassVariantHit | undefined {
  const folded = foldClassTypos(String(text ?? ''));
  return bestWholeClassHit(folded, cls)
    ?? bestWholeClassHit(spacedDigitsFold(text), cls)
    ?? fusedClassHit(text, cls);
}

function padClock(h: number, m: number): string {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function hourInTerm(term: string | undefined): number | undefined {
  if (!term) return undefined;
  const m = /(?:во|vo)\s*(\d{1,2})(?:[.:](\d{2}))?/iu.exec(term)
    ?? /(?<![\d./])(\d{1,2})(?:[.:](\d{2}))?(?![\d./])/u.exec(term);
  if (!m) return undefined;
  return visitClockHour(Number(m[1]));
}

export interface VisitProtocolForChosenTwoResolution extends ClassVariantHit {}

export function parseVisitProtocolForChosenTwoClass(text: string): VisitProtocolForChosenTwoResolution | undefined {
  return wholeBestHit(text, 'visit-protocol-for-the-chosen-two');
}

export interface VisitForChosenSetResolution extends ClassVariantHit {
  ebs: number[];
}

export function parseVisitForChosenSetClass(text: string): VisitForChosenSetResolution | undefined {
  const raw = String(text ?? '');
  let hit = wholeBestHit(raw, 'visit-for-the-chosen-set');
  const timing = /(?:кога|koga|when|кој\s+ден|koj\s+den|which\s+day|каде|kade|where)/iu.test(raw);
  if (timing) return undefined;
  if (!hit) {
    // Structural fallback: an explicit visit wish (посета/посети/да ги видам/
    // visit/viewing) naming at least two EB-like numbers, in any typo surface
    // the fold does not map. Never a timing question.
    if (!/(?:посет|poset|видам|vidam|видиме|vidime|viewing|visit|обид|obid)/iu.test(raw)) return undefined;
    const nums = [...raw.matchAll(/(?<![\p{L}\p{N}])(\d{1,4})(?![\p{L}\p{N}])/gu)].map(m => Number(m[1]));
    if (nums.filter(n => n >= 1 && n <= 9999).length < 2) return undefined;
    const script = scriptOf(raw);
    hit = {
      form: 'set_visit_wish', variant: raw.trim(),
      bucket: script === 'Cyrillic' ? 'cyrillic' : 'latin',
      script, language: /[A-Za-z]/u.test(raw) && script === 'Latin' ? 'English' : 'Macedonian',
    };
  }
  const source = `${raw} ${hit.variant}`;
  const ebs: number[] = [];
  for (const m of source.matchAll(/(?<![\p{L}\p{N}])(\d{1,4})(?![\p{L}\p{N}])/gu)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 9999 && !ebs.includes(n)) ebs.push(n);
  }
  return { ...hit, ebs };
}

export interface OwnerAnswerUnderstandingResolution extends ClassVariantHit {
  counterTime?: string;
}

const SPOKEN_HOUR_WORDS: Record<string, number> = {
  'еден': 1, 'една': 1, eden: 1, edna: 1,
  'два': 2, dva: 2, 'три': 3, tri: 3, 'четири': 4, cetiri: 4,
  'пет': 5, pet: 5, 'шест': 6, sest: 6, shest: 6, 'седум': 7, sedum: 7,
  'осум': 8, osum: 8, 'девет': 9, devet: 9, 'десет': 10, deset: 10,
  'единаесет': 11, edinaeset: 11, 'дванаесет': 12, dvanaeset: 12,
};
const SPOKEN_HOUR_WORD_RE = /(?<![\p{L}\p{N}])(еден|една|два|три|четири|пет|шест|седум|осум|девет|десет|единаесет|дванаесет|eden|edna|dva|tri|cetiri|pet|sest|shest|sedum|osum|devet|deset|edinaeset|dvanaeset)(?![\p{L}\p{N}])(?!\s*(?:спалн|spaln|соби|sobi|лежа|krev|стан|stan|куќ|kuk|%|евр|evr|eur))/giu;

function answerClockCandidates(variant: string): Array<{ hour: number; minute: number }> {
  const out: Array<{ hour: number; minute: number }> = [];
  const re = /(?<![\d./])(\d{1,2})(?:[.:](\d{2}))?(?![\d./])/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(variant))) {
    const h = visitClockHour(Number(m[1]));
    const min = m[2] ? Number(m[2]) : 0;
    if (Number.isFinite(h) && h >= 9 && h <= 21 && min >= 0 && min <= 59) out.push({ hour: h, minute: min });
  }
  // SPOKEN HOUR WORD IN A COUNTER («DALI VI ODGOVARA PET» = 17:00): the
  // question form names the hour as a word, not a digit. The visit window
  // resolves 1–8 to PM exactly as the digit reader does.
  for (const wm of variant.matchAll(SPOKEN_HOUR_WORD_RE)) {
    const h = SPOKEN_HOUR_WORDS[wm[1]!.toLowerCase()];
    if (h === undefined) continue;
    const resolved = visitClockHour(h);
    if (resolved >= 9 && resolved <= 21 && !out.some(c => c.hour === resolved && c.minute === 0)) {
      out.push({ hour: resolved, minute: 0 });
    }
  }
  return out;
}

/** The hour the owner OFFERS in an earlier-clock counter: the clock after the
 *  earlier/later relation word («порано 5», «earlier at 5»), else the earliest
 *  named clock (the offered hour, never the refused one). */
function earlierClockCandidate(text: string): { hour: number; minute: number } | undefined {
  const rel = /(?:порано|porano|earlier)\s*(?:во\s*|vo\s*|at\s*)?(\d{1,2})(?:[.:](\d{2}))?/iu.exec(text);
  if (rel) {
    const h = visitClockHour(Number(rel[1]));
    const min = rel[2] ? Number(rel[2]) : 0;
    if (Number.isFinite(h) && h >= 9 && h <= 21 && min >= 0 && min <= 59) return { hour: h, minute: min };
  }
  const candidates = answerClockCandidates(text);
  if (candidates.length === 0) return undefined;
  return [...candidates].sort((a, b) => a.hour - b.hour || a.minute - b.minute)[0];
}

export function parseOwnerAnswerUnderstandingClass(text: string, proposedTime?: string): OwnerAnswerUnderstandingResolution | undefined {
  const raw = String(text ?? '');
  const folded = foldClassTypos(raw);
  let hit = wholeBestHit(raw, 'owner-answer-understanding');
  let structuralCounterTime: string | undefined;
  if (!hit) {
    // STRUCTURAL REFUSAL + ALTERNATIVE CLOCK: «NEMOZAM VO 6 MALCE PORANO 5
    // BI MI ODGOVARALO», «I cannot at 6, earlier at 5» — any two clocks, in
    // either script, with an earlier/later relation or an explicit refusal
    // plus an alternative offer. The lexicon pins sample hours; the grammar
    // must not require the figure to be one of them.
    const probe = `${folded} ${raw}`.toLowerCase();
    const refusal = /(?:не\s+можам|неможам|ne\s+mo?zam|nemozam|не\s+ми\s+одговара|ne\s+mi\s+odgovara|cannot|can'?t|can\s*not|not\s+possible)/iu.test(probe);
    const earlier = /(?:порано|porano|earlier)/iu.test(probe);
    const later = /(?:подоцна|podocna|покасно|pokasno|later)/iu.test(probe);
    const candidates = answerClockCandidates(folded);
    const rawCandidates = candidates.length > 0 ? candidates : answerClockCandidates(raw);
    // STRUCTURAL REFUSAL + COUNTER QUESTION («NE MOZAM TOGAS , DALI VI
    // ODGOVARA 5 ?» / «I cannot then, does 5 work for you?»): the owner
    // refuses the proposed term and asks whether a single counter hour suits
    // the client. The old candidate branch needed TWO clocks and a relation
    // word, so this one-clock counter fell through as «Не разбрав» and the
    // 5 (17:00) was never relayed. One clock + refusal + question frame is a
    // counter, not a refusal and not agreement.
    const counterQuestion = /(?:дали|dali)\s+(?:ви\s+|vi\s+)?(?:одговара|odgovara|пасува|pasuva|соодветствува|soodvetstvuva|би\s+одговарало|bi\s+odgovaralo)|(?:дали|dali)[^?.!]{0,30}(?:може|moze)\s+(?:во|vo)?\s*(?:\d|еден|една|два|три|четири|пет|шест|седум|осум|девет|десет|единаесет|дванаесет|eden|edna|dva|tri|cetiri|pet|sest|shest|sedum|osum|devet|deset|edinaeset|dvanaeset)|\b(?:does|would|will|is)\b[^?.!]{0,30}\b(?:work|suit|ok|okay|fine|possible)\b|\bhow\s+about\s+(?:\d|еден|една|два|три|четири|пет|шест|седум|осум|девет|десет|единаесет|дванаесет|eden|edna|dva|tri|cetiri|pet|sest|shest|sedum|osum|devet|deset|edinaeset|dvanaeset)/iu.test(probe);
    if (refusal && counterQuestion && rawCandidates.length >= 1) {
      const proposedHour = hourInTerm(proposedTime);
      const pick = rawCandidates.find(c => proposedHour === undefined || c.hour !== proposedHour) ?? rawCandidates[0]!;
      const script = scriptOf(raw);
      const english = script === 'Latin' && /\b(?:i|cannot|can't|does|do|work|suit|ok|okay|how|about|possible|then|not|would|will)\b/iu.test(raw);
      const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : english ? 'english' : 'latin';
      hit = {
        form: 'refusal_question_counter',
        variant: raw.trim(),
        bucket,
        script, language: bucket === 'english' ? 'English' : 'Macedonian',
      };
      structuralCounterTime = mergeVisitTerm(`во ${padClock(pick.hour, pick.minute)}`, [raw, proposedTime]);
    } else if (refusal && (earlier || later) && rawCandidates.length >= 2) {
      const pick = earlier
        ? [...rawCandidates].sort((a, b) => a.hour - b.hour || a.minute - b.minute)[0]!
        : [...rawCandidates].sort((a, b) => b.hour - a.hour || b.minute - a.minute)[0]!;
      const script = scriptOf(raw);
      const english = script === 'Latin' && /\b(?:i|cannot|can't|at|earlier|later|works|for|me|not)\b/iu.test(raw);
      const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : english ? 'english' : 'latin';
      hit = {
        form: earlier ? 'earlier_clock_counter' : 'different_clock_counter',
        variant: raw.trim(),
        bucket,
        script, language: bucket === 'english' ? 'English' : 'Macedonian',
      };
      structuralCounterTime = mergeVisitTerm(`во ${padClock(pick.hour, pick.minute)}`, [raw, proposedTime]);
    }
  }
  if (!hit) return undefined;
  if (hit.form === 'different_clock_counter' || hit.form === 'earlier_clock_counter' || hit.form === 'refusal_question_counter') {
    if (structuralCounterTime) return { ...hit, counterTime: structuralCounterTime };
    if (hit.form === 'earlier_clock_counter') {
      const pick = earlierClockCandidate(hit.variant);
      if (!pick) return undefined;
      return { ...hit, counterTime: mergeVisitTerm(`во ${padClock(pick.hour, pick.minute)}`, [hit.variant, raw, proposedTime]) };
    }
    const proposedHour = hourInTerm(proposedTime);
    const candidates = answerClockCandidates(hit.variant);
    const pick = candidates.find(c => proposedHour === undefined || c.hour !== proposedHour) ?? candidates[0];
    if (!pick) return undefined;
    return { ...hit, counterTime: mergeVisitTerm(`во ${padClock(pick.hour, pick.minute)}`, [hit.variant, raw, proposedTime]) };
  }
  return { ...hit };
}

export interface OwnerAvailabilityAndTimeResolution extends ClassVariantHit {
  counterTime?: string;
}

export function parseOwnerAvailabilityAndTimeClass(text: string, proposedTime?: string): OwnerAvailabilityAndTimeResolution | undefined {
  const raw = String(text ?? '');
  const hit = wholeBestHit(raw, 'owner-availability-and-time');
  if (hit) {
    if (hit.form === 'available_with_counter_time') {
      const proposedHour = hourInTerm(proposedTime);
      const candidates = answerClockCandidates(hit.variant);
      const pick = candidates.find(c => proposedHour === undefined || c.hour !== proposedHour) ?? candidates[0];
      if (!pick) return undefined;
      return { ...hit, counterTime: `во ${padClock(pick.hour, pick.minute)}` };
    }
    return { ...hit };
  }
  // STRUCTURAL: availability with the object noun beside its clock
  // («DOSTAPEN E STANOT VO 6», «уште го имам станот во 6»). The availability
  // half is read by the shared occupancy grammar after the clock clause is
  // removed; the clock half uses the same candidate reader as the lexicon
  // path, and the form follows the proposed hour on the table.
  const withoutTime = raw.replace(OWNER_AVAIL_TIME_CLAUSE_RE, ' ');
  if (withoutTime === raw) return undefined;
  const structural = ownerAvailabilityStructure(withoutTime, true);
  if (!structural || structural.availability !== 'available') return undefined;
  const candidates = answerClockCandidates(raw);
  if (candidates.length === 0) return undefined;
  const proposedHour = hourInTerm(proposedTime);
  const different = candidates.find(c => proposedHour === undefined || c.hour !== proposedHour);
  const same = candidates.find(c => proposedHour !== undefined && c.hour === proposedHour);
  const pick = different ?? same;
  if (!pick) return undefined;
  const form = different ? 'available_with_counter_time' : 'available_with_same_time';
  const script = scriptOf(raw);
  const bucket: Bucket = script === 'Cyrillic' ? 'cyrillic' : (structural.language === 'English' ? 'english' : 'latin');
  const base: OwnerAvailabilityAndTimeResolution = {
    form, variant: raw.trim(), bucket, script, language: structural.language,
  };
  return form === 'available_with_counter_time'
    ? { ...base, counterTime: `во ${padClock(pick.hour, pick.minute)}` }
    : base;
}

export interface BookingWithoutConfirmationResolution extends ClassVariantHit {
  offHourTime?: string;
}

export function parseBookingWithoutConfirmationClass(text: string): BookingWithoutConfirmationResolution | undefined {
  const hit = wholeBestHit(text, 'booking-without-confirmation');
  if (!hit) return undefined;
  if (hit.form === 'owner_off_hour_round_up' || hit.form === 'owner_off_hour_after_window') {
    const v = hit.variant;
    let m = /(?<![\d./])(\d{1,2})[.:](\d{2})(?!\d)/u.exec(v);
    let h: number | undefined;
    let min: number | undefined;
    if (m) { h = Number(m[1]); min = Number(m[2]); }
    if (h === undefined) {
      const half = /(?<![\p{L}\p{N}])(\d{1,2})\s*(?:и|i)\s*(\d{2}|пол|pol)(?![\p{L}\p{N}])/iu.exec(v);
      if (half) { h = Number(half[1]); min = /пол|pol/iu.test(half[2]!) ? 30 : Number(half[2]); }
    }
    if (h === undefined) {
      const pref = /(?:во|vo|at)\s*(\d{1,2})(?:[.:](\d{2}))?/iu.exec(v);
      if (pref) { h = Number(pref[1]); min = pref[2] ? Number(pref[2]) : 0; }
    }
    if (h === undefined || min === undefined) return undefined;
    if (h >= 1 && h <= 8) h = visitClockHour(h);
    return { ...hit, offHourTime: `во ${padClock(h, min)}` };
  }
  return { ...hit };
}

export interface TimeNotAvailableClientChoosesResolution extends ClassVariantHit {
  kind: 'day_time' | 'day_only' | 'availability';
  dayMs?: number;
  targetHour?: number;
}

function nextWeekdayMs(target: number, now: Date = new Date()): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = (target - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.getTime();
}

export function parseTimeNotAvailableClientChoosesClass(text: string, now: Date = new Date()): TimeNotAvailableClientChoosesResolution | undefined {
  const hit = wholeBestHit(text, 'time-not-available-client-chooses');
  if (!hit) return undefined;
  if (hit.form === 'availability_statement') return { ...hit, kind: 'availability' };
  const friday = nextWeekdayMs(5, now);
  if (hit.form === 'new_day_only') return { ...hit, kind: 'day_only', dayMs: friday };
  const m = /(?<![\d./])(\d{1,2})(?:[.:](\d{2}))?(?![\d./])/u.exec(hit.variant);
  if (!m) return undefined;
  let hour = Number(m[1]);
  if (hour <= 8) hour = visitClockHour(hour);
  return { ...hit, kind: 'day_time', dayMs: friday, targetHour: hour };
}

