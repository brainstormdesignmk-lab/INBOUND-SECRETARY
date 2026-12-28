// THE INFO-ANSWER FAMILY (scope C) — the public-add becomes quotable.
//
// The where-is family binds by mention (the 12:33 rule), but price/size/room/
// feature asks still served "the last shown property" — the same disease one
// family over. THE CONTRACT: every ask family answers about the SAME bound
// property. When the client names it by anything ("garsonjerata", "kaj 69",
// "ovoj od 99000"), the mention resolver binds it; the facets extracted here
// decide WHAT to answer — always from the feed's public-add data, never the
// LLM, never invented.
//
// GUARDS (the lessons already paid for):
//   - a SEARCH CRITERION is not an info ask: "stan od 80 m2", "so parking",
//     "do 500 evra" carry no question scaffold and never match;
//   - an OPINION is not an info ask: "цените се превисоки" is guarded by the
//     caller (investment/fee-complaint detectors) and by the kolku-gates here;
//   - a facet with no stored data gets the honest no-data line — never a
//     fabricated feature.

import { Property } from '../data/properties';
import { normalizeMc } from './normalize';
import { hasParkingWord } from './morphology';
import { isGlossaryAsk } from './glossary';
import { detectPriceAsk, detectBudget } from './deterministic';

export interface InfoFacets {
  price?: boolean;
  sqm?: boolean;
  rooms?: boolean;      // "колку спални/соби"
  floor?: boolean;      // "на кој кат", "сутерен ли е"
  /** "колку му е цена по м2", "cena za kvadrat" — the RATE, not the total. */
  pricePerSqm?: boolean;
  /** "колку ката има зградата" — the BUILDING height, not the unit's floor. */
  totalFloors?: boolean;
  /** "дали е на последен кат" — needs the unit floor AND the building height. */
  lastFloor?: boolean;
  /** "од која година е зградата" — the BUILDING's construction year. */
  yearBuilt?: boolean;
  /** "кога е реновирана" — the renovation year. */
  renovation?: boolean;
  features?: string[];  // canonical feature names asked about
}

// Bare "колку е / колку чини" WITHOUT a price keyword is a price ask only
// when no unit/count word follows ("колку саати", "колку други имоти" are
// different questions entirely).
// NOTE: JS \b is ASCII-\w-based — it NEVER matches after a Cyrillic letter,
// so every boundary here is an explicit lookahead/consumed class instead.
const TAIL = '(?=[\\s?!.,]|$)';
const STEM = '[а-яa-z]*';
const NON_PRICE_KOLKU_RE =
  new RegExp(`колку\\s+(?:саат${STEM}|годин${STEM}|далеку|други${STEM}|имоти${STEM}|недвижности${STEM}|стана${STEM}|станови${STEM}|опции${STEM}|време${STEM}|луѓе${STEM})`, 'iu');

const SQM_KOLKU_RE = new RegExp(`колку\\s*(?:квадрат${STEM}|м2|м²)|колку\\s+(?:е\\s+)?голем${STEM}`, 'iu');
// «povrsinata» transliterates phonetically to «поврсината» (s→с), a spelling
// the SQM ask must accept beside the Cyrillic «површината».
const SQM_WORD_RE = /(?:повр[шс]ин|големин)/iu;
const ROOMS_KOLKU_RE = new RegExp(`колку\\s+(?:соби${STEM}|спалн${STEM})`, 'iu');
// кат/катови/катот… but never "каталог"/"катастрофа": the suffix is explicit.
const FLOOR_WORD_RE = new RegExp(`(?:сутерен|поткровј${STEM}|спрат${STEM}|приземј${STEM}|кат(?:от|а|ови|овите|че)?${TAIL})`, 'iu');
// "последен кат", "најгорниот спрат" — a yes/no about the TOP floor.
const LAST_FLOOR_RE = /(?:последен|последниот|најгорниот)\s*(?:кат|спрат)/iu;
// The ELLIPTICAL follow-up: after "на кој кат е?" → "Се наоѓа на 3 кат." the
// client types just "POSLEDEN ?" — the noun is carried by the conversation,
// and without this the message has no facet at all and fell into the
// presentation lane (the [22:23] transcript: the exhausted-options bank line
// instead of the yes/no "Да — станот е на последниот кат (3 од 3)"). It must be the
// WHOLE reply — "posledniot stan" (the last flat) or "posleden pat" (last
// time) are different questions and never match.
const BARE_LAST_FLOOR_RE = /^(?:[иа]\s+)?(?:дали\s+(?:е\s+)?)?(?:на\s+)?(?:последен|последниот|најгорниот|најгорен)$/iu;
// "колку (вкупно) ката/спратови" — a COUNT, so the noun must be PLURAL (or
// "ката"). A bare "на 3 кат" is a location inside a size question ("колку е
// голем станот на 3 кат") and must stay a size question.
const TOTAL_FLOORS_RE = new RegExp(
  `(?:(?:колку|вкупно)[^.!?]{0,30}(?:катови|спратови|ката|спрата|кати|спрати)|`
  + `(?:зграда|објект)[^.!?]{0,20}(?:има|висока)[^.!?]{0,15}(?:кат|спрат))`, 'iu');

// Feature probes: canonical name → what it looks like in the message.
// Cyrillic-only because the text is probed through normalizeMc (Latin→Cyrillic).
// NOTE: parking is NOT in this table — it is matched by hasParkingWord()
// (morphology.ts), which recognizes the whole derivational family
// (паркирање/паркинзи/паркиралиште) and one-slip typos, not just the literal
// noun. See the FEATURE block below.
const FEATURE_PROBES: Array<[RegExp, string]> = [
  [/(?:^|\s)лифт/iu, 'лифт'],
  [/(?:^|\s)гараж/iu, 'гаража'],
  [/(?:^|\s)(?:гре|парно)/iu, 'греење'],
  [/(?:^|\s)клим/iu, 'клима'],
  // Двор — boundary-guarded and open to the derived family (дворче,
  // двориште, градина/градинка), not just the literal noun after a space.
  [/(?<![\p{L}\p{N}])(?:двор|градин)/iu, 'двор'],
  [/(?:^|\s)(?:терас|балкон)/iu, 'тераса'],
  [/(?:^|\s)(?:наместен|опремен)/iu, 'наместен'],
  [/(?:^|\s)реновиран/iu, 'реновиран'],
];

// A SEARCH CRITERION is not a feature ask. "BARAM STAN SO PARKING?" names the
// feature the CLIENT WANTS, not one the discussed flat is being asked about —
// serving it from the bound property would answer "Има јавен паркинг" about a
// flat they never asked about. Same for "имате ли стан со паркинг?". The
// parking family made this reachable (the literal probe missed the derived
// forms), so the veto is explicit: a search verb / "имате ли стан" turns the
// feature word into intake, and the FSM owns it.
// The verb alone is not enough ("барам да знам дали има паркинг?" IS an info
// ask) — the criterion needs the property OBJECT: "барам стан со паркинг".
const SEARCH_CRITERION_RE = /(?:(?:^|[\s,.])(?:барам|бараме|барате|бара|ми\s+треба|ни\s+треба|baram|barame|barate|bara|mi\s+treba|ni\s+treba|looking\s+for)[^.!?\n]{0,25}(?:стан|станови|куќ|нешто|nesto|stan|stanovi|kuc))|(?:(?:има(?:те)?\s+ли|imate\s+li)\s+(?:стан|станови|куќ|нешто|nesto|stan|stanovi|kuc))/iu;

/** The honest answer when a facet is asked about but the feed stores nothing:
 *  the agency relays owner questions, so the line promises exactly that. */
// ONE variant per turn, IN ROTATION — never both in one sentence. The old line
// glued the two ways of saying the same thing together
// («Немам информација во системот; немам податок во базата — …»), which read
// like two different admissions in one breath. The promise (ask the owner,
// confirm back) is the contract; the opening varies.
export const INFO_NO_DATA_LINES: readonly string[] = [
  'Немам информација во системот — ќе го прашам сопственикот и ќе Ви потврдам.',
  'Немам податок во базата — ќе го прашам сопственикот и ќе Ви потврдам.',
];
/** The canonical (first) variant — the frozen bank key's code source. */
export const INFO_NO_DATA_LINE = INFO_NO_DATA_LINES[0];
let noDataTurn = 0;
/** The rotation: each miss advances one variant, so a client who asks two
 *  unanswerable facts in a row does not read the same sentence twice. */
export function noDataLine(): string {
  const line = INFO_NO_DATA_LINES[noDataTurn % INFO_NO_DATA_LINES.length];
  noDataTurn++;
  return line;
}

/** The BUILDING-height miss: the feed's `vkupno_katovi` is "Не е наведено".
 *  Distinct from the generic line because the client asked a countable fact —
 *  saying exactly which fact is missing (and that the owner is being asked)
 *  is the honest answer, not a restatement of the unit's floor. */
export const INFO_NO_FLOORS_LINE =
  'Немам податок во базата колку ката има зградата — ќе го прашам сопственикот и ќе Ви потврдам.';

/** The construction-year miss. Naming the exact missing fact (and the owner
 *  relay) is the honest answer — before this the question fell through to the
 *  dynamic lane and got a generic "would you like to schedule a visit?" pitch,
 *  which answers nothing. The DB column is NULL on every current row, so this
 *  is the line clients will actually see until the years are entered. */
export const INFO_NO_YEAR_LINE =
  'Немам податок во базата од која година е зградата — ќе го прашам сопственикот и ќе Ви потврдам.';

/** The renovation-year miss (same contract as the construction year). */
export const INFO_NO_RENOVATION_LINE =
  'Немам податок кога е реновирана — ќе го прашам сопственикот и ќе Ви потврдам.';

/** THE BANK KEYS of the two miss lines. They are frozen policy (see
 *  FROZEN_BANK_KEYS) — the queue row carries the key ONLY so the review screen
 *  can name the code that produced the answer, never so it can be rewritten
 *  from the TUI. */
export const INFO_NO_YEAR_KEY = 'info.no.year';
export const INFO_NO_RENOVATION_KEY = 'info.no.renovation';

// CONSTRUCTION / RENOVATION YEAR — the [00:33] "od koja godina e zgradata?"
// capture. `година` alone is NOT the facet ("колку години искуство" is other
// traffic); every pattern names the building or the act of building.
// "cena po m2", "cena za kvadrat", "evra na m²", "цена по квадратен метар".
// The preposition is mandatory: "58 m2" or "na 3 kat" are not rates.
const PER_SQM_RE = new RegExp(
  `(?:по|за|на|po|za|na)\\s*(?:м2|м²|m2|кв\\.?\s*м|квадрат${STEM}|квадратен\\s*метар|квадратни\\s*метри|метар|meter)`,
  'iu',
);

// THE RATE WITHOUT A MONEY NOUN (the [10:00] Кисела Вода capture):
// «KOLKU DOAGJA KVADRAT» asks what the square metre WORKS OUT TO — no «цена»,
// no preposition, so the money+preposition shape above missed it and the
// question fell to the LLM, which answered «цена по квадрат немам забележано»
// about a flat whose price and м² are both in the feed. The RATE VERB is what
// makes it a rate: «колку доаѓа/дава/изнесува/чини/е квадрат(от)». A verbless
// «kolku kvadrati» is a SIZE question and stays with the sqm facet; the plural
// «квадрати» is never a rate either.
const RATE_VERB_SQM_RE = new RegExp(
  `(?:колку|kolku)\\s*(?:е|e|чини|chini|доаѓа|doagja|дава|dava|изнесува|iznesuva|носи|nosi)\\s*`
    + `(?:(?:за|za|по|po|на|na)\\s*)?(?:квадратот|kvadratot|квадрат|kvadrat|м²|м2|m2|кв\\.?\\s*м)`,
  'iu',
);

const YEAR_BUILT_RE = /(?:од\s+)?(?:која|којашто)\s+година\s+(?:е\s+)?(?:изград|градб|зград|станат|куќата|објектот)|кога\s+(?:е\s+)?(?:изградена|изграден|изградено|подигната|подигнат)|година\s+на\s+(?:изградба|градба)|колку\s+(?:е\s+)?стар(?:а|о)?\s+(?:зградата|зграда|куќата|куќа|станат|објектот)|(?:колку|која)\s+(?:е\s+)?годин(?:а|ата)\s+(?:на\s+)?(?:градба|изградба|зградба)/iu;
const RENOVATION_YEAR_RE = /(?:кога\s+(?:е\s+)?(?:реновиран|реновирана|реновирано))|(?:дали\s+(?:е\s+)?реновир)|(?:реновиран(?:а|о)?\s+(?:во|година))/iu;

// THE ELLIPTICAL YEAR ASK — the flat is named by its Евидентен број and the
// building noun every arm above requires is GONE (the [11:41] capture:
// «OD KOJA GODINA E 90 ?»). The message carried no facet at all, the INFO block
// was skipped, and the describe lane answered a one-word question with the
// whole property CARD — while the feed holds year_built = 1970 for that exact
// flat. The frame («од која година е») plus an EB, a deictic or nothing at all
// is the ask; a word that is NONE of those («од која година е цената?») never
// matches, so this arm cannot swallow a different question.
const YEAR_BUILT_ELLIPTIC_RE = new RegExp(
  // «СЕ» IS THE PLURAL COPULA (the [09:27] field turn «од која година се ?»
  // after two flats were shown): without it the ask carried no facet, the INFO
  // block stood down and the closing lane answered the year question with the
  // visit-fee consent script. Singular «е» and «беше» keep their lane too.
  `(?:^|[\\s,.;:!?])(?:од\\s+)?(?:која|којашто)\\s+година\\s+(?:е|се|беше)`
  + `(?:\\s+(?:ев(?:идентен)?\\.?\\s*(?:бр\\.?\\s*)?)?\\d{1,3}`
  + `|\\s+(?:оваа|ова|тоа|тој|станот|станат|зградата|објектот|куќата))?`
  + `\\s*(?:[?!.,]|$)`,
  'iu',
);

export interface InfoAskContext {
  /** The previous assistant line already named a floor ("Се наоѓа на 3 кат" /
   *  "Зградата има 5 ката") — what makes a bare "posleden?" a last-floor ask
   *  and not a question about the last property shown. */
  floorOnTable?: boolean;
}

/** Which facets the message asks about, or undefined when it is not an info
 *  ask. Question scaffolds are mandatory for every facet except price's own
 *  detector (which carries its own keyword gate) — a criterion or an opinion
 *  can never become an info answer. */
export function detectInfoFacets(text: string, ctx: InfoAskContext = {}): InfoFacets | undefined {
  const t = normalizeMc(text); // Cyrillic-canonical — probes below are Cyrillic-only
  // A DEFINITION is not a fact about the property (the [08:52] transcript:
  // "sto znaci toa suteren?" after "Се наоѓа во сутерен." got the floor line
  // again). The glossary lane owns the vocabulary; this family must not read
  // the term inside it as a facet.
  if (isGlossaryAsk(t)) return undefined;
  // "POSLEDEN ?" / "DALI E NA POSLEDNIOT?" — no noun. Only the conversation
  // can supply it, so the caller passes floorOnTable; an explicit "дали" is
  // a question on its own. A bare word with no floor on the table stays
  // ambiguous ("the last one?") and is NEVER turned into a floor answer.
  const bareLastFloor = BARE_LAST_FLOOR_RE.test(t.replace(/[\s?!.,…:;]+$/u, '').trim())
    // JS \b is ASCII-only and never fires after a Cyrillic letter — an
    // explicit lookahead is the boundary here.
    && (ctx.floorOnTable === true || /(?:^|\s)дали(?=[\s?!.,]|$)/iu.test(t));
  const isQuestion = /\?/.test(text)
    || new RegExp(`(?:^|\\s)(?:колку|дали|кој|која|кое|што|каков)${TAIL}`, 'iu').test(t)
    // FUSED SPACING: «којаеповршинатана66» keeps the question word glued to
    // the verb; a question word at the start followed by «е» is still a question.
    || /^(?:колку|дали|кој|која|кое|што|каков)е/iu.test(t)
    || /(?:^|\s)има\s+ли/iu.test(t);

  const f: InfoFacets = {};

  // YEAR FAMILY — answered from the real columns (year_built /
  // renovation_year). Self-contained probes: the question word is part of the
  // pattern, so `isQuestion` is not required.
  if (YEAR_BUILT_RE.test(t) || YEAR_BUILT_ELLIPTIC_RE.test(t)) f.yearBuilt = true;
  if (RENOVATION_YEAR_RE.test(t)) f.renovation = true;

  // SQM — "колку квадрат/м2", "колку (е) голем", or a површина/големина word
  // in a question. Computed BEFORE price so the bare-колку price branch can
  // yield to it ("колку е голем" — the "е" belongs to the size question).
  if (SQM_KOLKU_RE.test(t) || (isQuestion && SQM_WORD_RE.test(t))) f.sqm = true;

  // ROOMS — "колку соби/спални".
  if (ROOMS_KOLKU_RE.test(t)) f.rooms = true;

  // FLOOR FAMILY — three different questions that all name a floor:
  //   "на кој кат е?"            → floor (the unit's storey)
  //   "колку ката има зградата?" → totalFloors (building height)
  //   "дали е на последен кат?"  → lastFloor (needs both facts)
  // Serving the unit's floor for the last two is the [10:40] transcript bug:
  // "KOLKU IMA SPRATOVI ZGRADATA?" was answered with "Се наоѓа на 3 кат."
  if (isQuestion && FLOOR_WORD_RE.test(t)) {
    if (LAST_FLOOR_RE.test(t)) f.lastFloor = true;
    else if (TOTAL_FLOORS_RE.test(t)) f.totalFloors = true;
    else f.floor = true;
  } else if (bareLastFloor) {
    // the noun lived in the previous turn — still a yes/no about the TOP floor
    f.lastFloor = true;
  }

  // FEATURES — feature words inside a question ("dali ima lift?", "klima?",
  // "kako e reseno parkiranjeto?"). Computed BEFORE price: a feature word
  // means the question counts the FEATURE ("kolku parking mesta ima?"), so
  // the bare-колку price branch below must yield to it — otherwise the answer
  // was the flat's price AND the parking line together.
  if (isQuestion && !SEARCH_CRITERION_RE.test(t)) {
    // ASKED ORDER, NOT PROBE ORDER: «KLIMA PARNO ?» names climate first, so
    // `features` carries [клима, греење] and buildInfoAnswer answers climate
    // first. Position is the earliest probe hit in the folded question.
    const asked: Array<{ name: string; index: number }> = [];
    for (const [re, name] of FEATURE_PROBES) {
      const m = re.exec(t);
      if (m && !asked.some(a => a.name === name)) asked.push({ name, index: m.index });
    }
    if (hasParkingWord(t)) {
      const idx = t.search(/(?:паркинг|parking)/iu);
      const parkingIdx = idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
      if (!asked.some(a => a.name === 'паркинг')) asked.push({ name: 'паркинг', index: parkingIdx });
    }
    if (asked.length) f.features = asked.sort((a, b) => a.index - b.index).map(a => a.name);
  }

  // PRICE PER M² — "kolku mu e cena po m2 na 84 ?" asks the RATE. The old
  // read took it as the price facet and answered the total only, which is not
  // what was asked (the [08:58] transcript).
  const perSqm = (PER_SQM_RE.test(t)
    && (isQuestion || /(?:цена|cena|чини|изнесува|евра|evra)/iu.test(t)))
    // …or the rate verb itself («kolku doagja kvadrat» names no money noun but
    // asks the rate as plainly as «cena po m²» does).
    || (RATE_VERB_SQM_RE.test(t) && !SEARCH_CRITERION_RE.test(t));
  if (perSqm) f.pricePerSqm = true;

  // PRICE — the established detector (keyword-gated), minus the budget sense
  // ("до 500 евра" is a criterion, never a price ask); plus bare "колку е" —
  // but never when the колку-phrase is really about size/rooms/floor.
  // A YEAR ASK IS NEVER A PRICE ASK (the 2026-12-04 family probe):
  // «KOLKU E GODINA GRADBA?» carries «колку», matched the bare-колку price
  // arm, and the flat's price was served to a construction-year question. The
  // inverted year order above now sets `yearBuilt`; both price arms yield to
  // it (and to the renovation family, which is the same shape).
  if (!perSqm && !f.yearBuilt && !f.renovation && detectPriceAsk(text) && !detectBudget(text)) f.price = true;
  else if (!perSqm && !f.yearBuilt && !f.renovation && !f.sqm && !f.rooms && !f.floor
    && new RegExp(`(?:^|\\s)колку\\s*(?:е|чини|стои)${TAIL}`, 'iu').test(t)
    && !NON_PRICE_KOLKU_RE.test(t)) f.price = true;

  if (!f.price && !f.pricePerSqm && !f.sqm && !f.rooms && !f.floor && !f.totalFloors && !f.lastFloor
    && !f.yearBuilt && !f.renovation
    && !f.features?.length) return undefined;
  return f;
}

// ---------------------------------------------------------------------------
// Answer builders — from the bound property's public-add data
// ---------------------------------------------------------------------------

function typeWord(p: Property): string {
  if (p.house) return 'Куќата';
  if (p.business) return 'Деловниот простор';
  if (p.bedrooms === 1) return 'Гарсоњерата';
  return 'Станот';
}

/** The same noun mid-sentence ("…, станот е на 3 кат од вкупно 5"). */
function typeLower(p: Property): string {
  if (p.house) return 'куќата';
  if (p.business) return 'деловниот простор';
  if (p.bedrooms === 1) return 'гарсоњерата';
  return 'станот';
}

/** Macedonian: 1 кат, 2+ ката. */
function floorsWord(n: number): string {
  return n === 1 ? 'кат' : 'ката';
}

/** THE ROOM COUNT IS NOT THE BEDROOM COUNT (the [09:11] capture): the feed's
 *  `tip_na_sobi` carries ROOMS — еднособен / двособен / трисобен, i.e. the
 *  living room PLUS the bedrooms (the same convention slots.bedrooms uses: a
 *  client asking for «две спални» is served tri-sobni rows). Quoting that
 *  number back as bedrooms told the client EB 66 — a трисобен with две
 *  спални — «Има 3 спални соби.». One room is the дневна, so speak rooms − 1,
 *  and an еднособен honestly has no separate bedroom at all. */
function bedroomPhrase(rooms: number, p: Property): string {
  const beds = rooms - 1;
  if (beds <= 0) {
    // A STUDIO/еднособен genuinely has no separate bedroom — say which unit it
    // is (a гарсоњера is not a small one-bedroom flat).
    return p.studio === true || (p.sqm ?? 99) < 35
      ? 'Тоа е гарсоњера — еден простор, без посебна спална соба.'
      : 'Нема посебна спална соба — тоа е еднособен стан.';
  }
  if (beds === 1) return 'Има една спална соба.';
  if (beds === 2) return 'Има две спални соби.';
  if (beds === 3) return 'Има три спални соби.';
  return `Има ${beds} спални соби.`;
}

/** The unit's storey: the STRUCTURED feed column first (`kat` — hand-entered
 *  or imported by Ana), the ad text only as a fallback. Reading the text first
 *  meant a row whose opis never names the floor answered "not in the data"
 *  although the feed knew the floor all along. */
function unitFloor(p: Property): number | undefined {
  if (p.floor !== undefined) return p.floor;
  if (p.totalFloors !== undefined) {
    // no structured unit floor — the text may still carry "3/5"
    const d = p.details ? normalizeMc(p.details) : '';
    const pair = d.match(/(\d{1,2})\s*\/\s*\d{1,2}/u);
    if (pair) return Number(pair[1]);
  }
  const d = p.details ? normalizeMc(p.details) : '';
  if (/сутерен/iu.test(d)) return -1;
  if (/поткров/iu.test(d)) return -2;
  if (/приземј/iu.test(d)) return 0;
  const kat = d.match(/(?:на\s*)?(\d{1,2})\s*(?:ти)?\s*[-\s]?\s*(?:кат|спрат)/iu);
  return kat ? Number(kat[1]) : undefined;
}

/** True only when the unit IS in a suteren (кат −1) — the single source of
 *  truth for the dug-in line, which is reserved for those units. */
export function isSuterenUnit(p: Property): boolean {
  return unitFloor(p) === -1;
}

function floorPhrase(p: Property): string | undefined {
  const n = unitFloor(p);
  if (n === undefined) return undefined;
  if (n === -1) return 'Се наоѓа во сутерен.';
  if (n === -2) return 'Се наоѓа во поткровје.';
  if (n === 0) return 'Се наоѓа во приземје.';
  return `Се наоѓа на ${n} кат.`;
}

function findFeaturePhrase(p: Property, canon: string): string | undefined {
  const feats = p.features ?? [];
  switch (canon) {
    case 'лифт': return feats.find(x => x.includes('лифт'));
    case 'паркинг': return feats.find(x => x.includes('паркинг'));
    case 'гаража': return feats.find(x => x.includes('гаража'));
    case 'греење': return feats.find(x => x.startsWith('греење') || x === 'парно');
    case 'клима': return feats.find(x => x.includes('клима'));
    case 'двор': {
      const f = feats.find(x => x.includes('двор') || x.includes('градина'));
      if (!f) return undefined;
      // The card's «Двор (м²)» number answers the size in the same breath:
      // "Дворче има ли?" → "Има двор од 300 м²."
      return p.yardSqm ? `двор од ${p.yardSqm} м²` : f;
    }
    case 'тераса': return feats.find(x => x.includes('тераса') || x.includes('балкон'));
    case 'наместен': return feats.find(x => x.includes('наместен'));
    case 'реновиран': {
      const d = p.details ? normalizeMc(p.details) : '';
      if (!/реновиран/iu.test(d)) return undefined;
      const yr = d.match(/реновиран(?:а)?(?:\s+во)?\s+(\d{4})/iu);
      return yr ? `реновиран во ${yr[1]}` : 'реновиран';
    }
    default: return undefined;
  }
}

/** The stored status of one canonical feature, for the class log/counter. */
export function infoFeatureStatus(p: Property, canon: string): 'present' | 'absent' | 'unknown' {
  if (findFeaturePhrase(p, canon)) return 'present';
  if (p.noFeatures?.includes(canon)) return 'absent';
  return 'unknown';
}

/** Build the deterministic answer for the bound property, or undefined when
 *  nothing is stored for the asked facets (the message then falls through to
 *  the existing paths — owner-check relay, FSM price fallback). A feature-only
 *  ask about unstored data gets the honest no-data line. */
export function buildInfoAnswer(p: Property, facets: InfoFacets): string | undefined {
  const type = typeWord(p);
  const sentences: string[] = [];
  let answered = false;

  if (facets.pricePerSqm) {
    // The RATE, computed from the feed's own two numbers. The total is quoted
    // beside it because "cena po m²" is meaningless without the price, and the
    // m² is named so the arithmetic is checkable.
    if (p.price !== undefined && p.sqm !== undefined && p.sqm > 0) {
      const rate = Math.round(p.price / p.sqm);
      sentences.push(p.service === 'rent'
        ? `${type} со Евидентен број ${p.eb} — киријата изнесува ${p.price.toLocaleString('mk-MK')} евра, односно ${rate.toLocaleString('mk-MK')} евра за м² (${p.sqm} м²).`
        : `${type} со Евидентен број ${p.eb} чини ${p.price.toLocaleString('mk-MK')} евра, односно ${rate.toLocaleString('mk-MK')} евра за м² (${p.sqm} м²).`);
    } else if (p.price !== undefined) {
      // No stored surface → the rate cannot be computed. Say exactly that; the
      // same owner-relay contract as every other missing fact.
      sentences.push(`${type} со Евидентен број ${p.eb} чини ${p.price.toLocaleString('mk-MK')} евра, но немам податок за површината во базата — ќе го прашам сопственикот и ќе Ви потврдам.`);
    } else {
      sentences.push(noDataLine());
    }
    answered = true;
  }
  if (facets.price && p.price !== undefined) {
    // Rent-aware wording (the [22:53] contract): the client asked KOLKU MU E
    // KIRIJA — a rental's price is "киријата", not "чини".
    sentences.push(p.service === 'rent'
      ? `${type} со Евидентен број ${p.eb} — киријата изнесува ${p.price.toLocaleString('mk-MK')} евра.`
      : `${type} со Евидентен број ${p.eb} чини ${p.price.toLocaleString('mk-MK')} евра.`);
    answered = true;
  }
  if (facets.sqm && p.sqm !== undefined) {
    // A BUSINESS SPACE HAS NO «станбена површина» (defect #4 of the [05:20]
    // capture: «KOLKU M2 IMAAT DVATA DUKJANI ?» was answered «Има 126 м²
    // станбена површина»). The card builder already speaks this way
    // («Има X м² деловна површина», prompts.ts), so the info answer is the
    // ONE place that disagrees with it; the wording follows the row.
    sentences.push(`Има ${p.sqm} м² ${p.business ? 'деловна' : 'станбена'} површина.`);
    answered = true;
  }
  if (facets.rooms) {
    if (p.bedrooms !== undefined) {
      sentences.push(bedroomPhrase(p.bedrooms, p));
      answered = true;
    } else if ((p.sqm ?? 99) < 35) {
      sentences.push('Тоа е гарсоњера — еден простор, без посебна спална соба.');
      answered = true;
    }
  }
  if (facets.floor) {
    const fl = floorPhrase(p);
    // A floor ask with no stored floor is a missing FACT, not a silent fall
    // through to the generic lane (which used to answer with something else).
    sentences.push(fl ?? noDataLine());
    answered = true;
  }
  // "колку ката има зградата" — the BUILDING's height. Never the unit floor.
  if (facets.totalFloors) {
    if (p.totalFloors !== undefined && p.totalFloors > 0) {
      sentences.push(`${p.house ? 'Куќата' : 'Зградата'} има ${p.totalFloors} ${floorsWord(p.totalFloors)}.`);
    } else {
      sentences.push(INFO_NO_FLOORS_LINE);
    }
    answered = true;
  }
  // "дали е на последен кат" — yes/no needs BOTH facts; with the height
  // unknown, state the floor and defer the rest to the owner (never a bare
  // "Се наоѓа на 3 кат", which does not answer the question asked).
  if (facets.lastFloor) {
    const fl = unitFloor(p);
    const total = p.totalFloors;
    if (fl !== undefined && fl > 0 && total !== undefined && total > 0) {
      sentences.push(fl >= total
        ? `Да — ${typeLower(p)} е на последниот кат (${fl} од ${total}).`
        : `Не, ${typeLower(p)} е на ${fl} кат од вкупно ${total}.`);
    } else if (fl !== undefined && fl >= 0) {
      sentences.push(`${fl === 0 ? 'Се наоѓа во приземје' : `Се наоѓа на ${fl} кат`}, но немам податок во базата колку ката има зградата — ќе го прашам сопственикот и ќе Ви потврдам.`);
    } else {
      sentences.push(noDataLine());
    }
    answered = true;
  }
  // "од која година е зградата" — the stored year, or the honest owner-relay
  // line. Never a fabricated year and never a generic pitch.
  if (facets.yearBuilt) {
    if (p.yearBuilt !== undefined && p.yearBuilt > 1800) {
      sentences.push(`${p.house ? 'Куќата' : 'Зградата'} е изградена во ${p.yearBuilt} година.`);
    } else {
      sentences.push(INFO_NO_YEAR_LINE);
    }
    answered = true;
  }
  if (facets.renovation) {
    sentences.push(p.renovationYear !== undefined
      ? `Реновирана е во ${p.renovationYear} година.`
      : INFO_NO_RENOVATION_LINE);
    answered = true;
  }
  if (facets.features?.length) {
    // ANSWER IN ASKED ORDER (the 20:35–20:54 capture): «KLIMA PARNO ?» asks
    // climate first and heating second, so the answer is «Нема клима. Има
    // парно.» — not the probe-table order (heating first). Every asked feature
    // gets its own sentence; the feed's explicit "Не" is a KNOWN answer ("Нема
    // лифт"), never the owner-relay line.
    const featureSentences: string[] = [];
    for (const canon of facets.features) {
      const phrase = findFeaturePhrase(p, canon);
      if (phrase) {
        featureSentences.push(`Има ${phrase}.`);
      } else if (p.noFeatures?.includes(canon)) {
        featureSentences.push(`Нема ${canon}.`);
      }
    }
    if (featureSentences.length > 0) {
      sentences.push(...featureSentences);
      answered = true;
    } else if (!answered && sentences.length === 0
      && !facets.price && !facets.pricePerSqm && !facets.sqm && !facets.rooms
      && !facets.floor && !facets.totalFloors && !facets.lastFloor
      && !facets.yearBuilt && !facets.renovation) {
      // Feature-ONLY ask about data the feed doesn't store — honest deferral,
      // never a fabricated feature. When another facet already answered
      // ("na koj kat e i ima lift?"), the stored fact must not be discarded.
      return noDataLine();
    }
  }

  if (!answered) return undefined;
  return sentences.join(' ');
}
