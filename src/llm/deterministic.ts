import { Service, State, Event } from '../fsm/machine';
import { locMatches, normalizeLocation, normalizeTimePhrase, placeLooseKey } from '../data/properties';
import { parsePlaceStockClass, parseArithmeticCompoundClass, isRentMention } from './v1Classes';
import { HOUR_WORD_RE, hasClockHint, DAY_TRAILING_HOUR_RE, HALF_CLOCK_RE, DIGIT_HALF_RE, DIGIT_MINUTES_RE, QUARTER_PAST_RE, QUARTER_TO_RE, HALF_TO_RE, TIME_RANGE_RE, ASSENT_HOUR_RE, LONE_HOUR_RE, visitClockHour, DAY_LOOKALIKE_RE, parseVisitDateTime } from '../visits/time';

// Re-export: the handler's split-intake gates (day-only vs clock-completion)
// live on this module's surface; the canonical implementation is visits/time.
export { hasClockHint };
import { OwnerVerdict } from '../backoffice/ownerAgent';
import { normalizeMc, fuzzyHasToken, foldKnownTypos } from './normalize';
import { compactFold } from './variants';
import { isBedroomReleaseForm, canonicalClassPhrase } from './variantGrammar';
import { assentSource, detectPolarity, isBareYes } from './assent';
// THE SHARED LEXICON (AGENTS.md §4r): a word family has ONE definition. Every
// category/service/past/place reader below reads these modules instead of
// spelling the vocabulary out again — two lists of the same family drift, and
// a drifted list answers the wrong question for one spelling only.
import {
  BUY_RE, RENT_RE, readServiceWords, stripNegatedServiceWords,
  PROPERTY_TYPE_LOOSE_RE, looseTypePattern, typeFormPattern, typeFormAlternation,
  typeSingularAlternation, typePluralAlternation, propertyCategoriesIn, readPropertyCategory,
  readPropertyNoun, categoryLabel, detectCategoryTypo, stripNegatedCategoryWords,
  MEMORY_HAD, MEMORY_WAS, MEMORY_SIGHT, MEMORY_UNIT, MEMORY_AD_NOUN, MEMORY_AD_SAID, adNounPattern,
  selectionPattern, negatedSelectionPattern, questionedSelectionPattern,
  NB, NA,
} from './lexicon';
import { PLACE_ASK_WORDS, isPlaceAskGrammarNeedle } from './lexicon/place';
import { extFires as extFiresRaw } from './detectorExt';
const EXT_CACHE = new Map<string, Map<string, boolean>>();
const EXT_CACHE_MAX = 4096;
/** Memoized wrapper for the generated detector-ext table: the same message is
 *  tested against the same family by many lanes in one turn. Two-level (family
 *  -> text) so a hit does not concatenate a fresh key string per call. */
function extFires(familyId: string, text: string): boolean {
  let perFamily = EXT_CACHE.get(familyId);
  if (!perFamily) {
    perFamily = new Map<string, boolean>();
    EXT_CACHE.set(familyId, perFamily);
  }
  const hit = perFamily.get(text);
  if (hit !== undefined) return hit;
  const out = extFiresRaw(familyId, text);
  if (perFamily.size >= EXT_CACHE_MAX) perFamily.clear();
  perFamily.set(text, out);
  return out;
}
import { firstEbNumber, ebNumbersInText, EB_NUMBER_SOURCE } from './ebNumber';
// The recommendation grammar lives in its own module (the [11:39] family).
// Imported here so the advice lanes consult ONE predicate for "the client asks
// which flat to pick" instead of duplicating the word classes — and a choice
// ask is never a price negotiation (the route-drift replay). recommend.ts
// imports only data/prompts/normalize, so there is no cycle.
import { detectRecommendAsk } from './recommend';
import { resolveSetMarker } from './setReference';
import { AVAILABILITY_LEXICON, toRegexAlt, expandAdjective, adjectiveFormsV2, nounFormsV2, formsRegex, hasParkingWord } from './morphology';
import { buildAvailabilitySlots, buildVisitSlots, buildSeenSlots, buildSizeWaivedSlots, buildPricePrioritySlots, buildWidenSlots, buildWhySlots,
  buildFeeWhySlots, buildFeePracticeSlots, buildFeeTotalCostSlots, buildFeeRulesSlots,
  buildByeSlots, buildSoftRefusalSlots, buildExitCheckSlots, EXIT_OFFER_VETO_L,
  buildAnywhereSlots, buildAnywhereBareSlots, buildFeePracticeDislikeSlots, buildFeeValueComplaintSlots,
  buildSqmRateMarkerSlot, ANYWHERE_TYPO_TOKENS, buildPairReferentSlots } from './grammar';

/** Dual-chance regex test: the raw text first, then the normalized
 *  (Latin→Cyrillic) form. New Cyrillic-only regex branches automatically cover
 *  every Latin phrasing — no dual-script alternations needed anymore.
 *  Raw text keeps priority so place-name extraction stays in the client's
 *  original script (POI names are often Latin-scripted). */
/**
 * Result cache for `matchesBoth` / `matchesBothCapture`.
 *
 * WHY: the detector stack asks the SAME question about the SAME text from
 * several lanes (router, extractSlots, the fee/visit guards, the reply
 * fallbacks). The profiler put `matchesBoth` at ~1.3 s of a 6 s test file and
 * "5 000 extFires calls per turn" — nearly all of it repeating an answer the
 * message already gave. The match is pure (raw text or its fold), so caching
 * by text is behavior-preserving; a stateful `g`/`y` regex bypasses the cache
 * so `lastIndex` semantics never change.
 */
// Keyed by a stable (source, flags) id + text, NOT by RegExp identity: most
// call sites pass a regex LITERAL, which is a fresh object on every call — a
// WeakMap keyed by the object missed every time and allocated a Map per call.
// Interning source+flags once avoids rebuilding/hashing a long pattern string
// together with every text on every call.
const RE_SOURCE_IDS = new Map<string, Map<string, number>>();
let NEXT_RE_ID = 0;
function regexId(re: RegExp): number {
  if (RE_SOURCE_IDS.size >= 2048) RE_SOURCE_IDS.clear();
  let byFlags = RE_SOURCE_IDS.get(re.source);
  if (!byFlags) { byFlags = new Map(); RE_SOURCE_IDS.set(re.source, byFlags); }
  let id = byFlags.get(re.flags);
  if (id === undefined) { id = ++NEXT_RE_ID; byFlags.set(re.flags, id); }
  return id;
}
const MATCH_CACHE = new Map<number, Map<string, boolean>>();
const CAPTURE_CACHE = new Map<number, Map<string, string | null>>();
let MATCH_CACHE_COUNT = 0;
const MATCH_CACHE_MAX = 131072;

function matchesBoth(re: RegExp, text: string): boolean {
  if (re.global || re.sticky || text.length > 400) {
    return re.test(text) || re.test(normalizeMc(text));
  }
  const id = regexId(re);
  let m = MATCH_CACHE.get(id);
  if (!m) { m = new Map(); MATCH_CACHE.set(id, m); }
  const hit = m.get(text);
  if (hit !== undefined) return hit;
  const out = re.test(text) || re.test(normalizeMc(text));
  if (++MATCH_CACHE_COUNT >= MATCH_CACHE_MAX) { MATCH_CACHE.clear(); MATCH_CACHE_COUNT = 0; } else { m.set(text, out); }
  return out;
}

/** First capture group across both scripts (raw + normalized). */
function matchesBothCapture(re: RegExp, text: string): string | undefined {
  if (re.global || re.sticky || text.length > 400) {
    return re.exec(text)?.[1] ?? re.exec(normalizeMc(text))?.[1];
  }
  const id = regexId(re);
  let m = CAPTURE_CACHE.get(id);
  if (!m) { m = new Map(); CAPTURE_CACHE.set(id, m); }
  if (m.has(text)) return m.get(text) ?? undefined;
  const out = re.exec(text)?.[1] ?? re.exec(normalizeMc(text))?.[1] ?? null;
  if (m.size >= 256) m.clear();
  m.set(text, out);
  return out ?? undefined;
}

/** Bounded memo for pure text detectors: the same message is asked about by
 *  many lanes in one turn (router, extractSlots, fee guards, replies). */
function memoByText<T>(fn: (text: string) => T, max = 2048): (text: string) => T {
  const cache = new Map<string, T>();
  return (text: string): T => {
    if (cache.has(text)) return cache.get(text) as T;
    const out = fn(text);
    if (cache.size >= max) cache.clear();
    cache.set(text, out);
    return out;
  };
}

// LLM-independent intent/slot extraction. When every LLM is down (or the model
// says STAY), these deterministic rules still pull service, bedrooms and budget
// out of the client's text — location comes from the feed's neighborhoods
// (see PropertyService.matchLocation). This keeps the discovery->presentation
// path alive without any LLM.

// POI wish in a SEARCH phrase — "sakam stan okolu Kapitol Biser", "vo
// blizina na Biser". The client names a MAP PLACE (not a neighborhood) as the
// anchor: a neighborhood match alone ignores it and presents properties
// nowhere near the anchor (the [22:41] transcript). Extracted as a candidate
// "POI NAME" tail after a proximity preposition; the handler verifies it
// against the offline POI map.
// "до/do" is the LISTING anchor — the client describes an ad that mentioned a
// place as the position marker ("PISUVASE DO BROZ KAFE", the [13:28] capture);
// the map's own landmark extractor has used "до" for the same job since the
// address layer (NEAR_RE in geo/landmarks.ts). Guarded exactly like the other
// anchors: a money/size tail ("do 250 evra") is vetoed in extractPoiWish.
// Grammar words that may bridge the opener and the place ("kaj VAS VO novo
// lisice"): a pronoun, a deictic or a second preposition. Only a LEADING run of
// them is trimmed — a place name never starts with one.
const FILLER_BRIDGE = new Set([
  'vas', 'вас', 'mene', 'мене', 'nas', 'нас', 'tebe', 'тебе',
  'toa', 'тоа', 'toj', 'тој', 'ovaa', 'оваа', 'ovoj', 'овој', 'onaa', 'онаа',
  'ovde', 'овде', 'tamu', 'таму', 'kaj', 'кај', 'vo', 'во', 'na', 'на', 'u', 'у',
  // «на САЈТ / на СТРАНИЦАТА» — the website the client saw the ad on, never a
  // place (the [23:00] capture: the tail «вас на сајт» survived the trim, then
  // the map answered «сајт» with a bakery).
  'sajt', 'сајт', 'sajtot', 'сајтот', 'stranica', 'страница',
  'stranicata', 'страницата', 'stranata', 'страната',
  // English proximity openers leave the article and «to» before the name
  // ("near the Catholic church", "close to the City Mall").
  'the', 'to', 'a', 'an', 'next', 'close', 'beside',
]);

// Grammar the greedy tail runs INTO at the END — the ask verb of «NESTO OKOLU
// BUNJAKOVEC IMA ?» (the [00:39] capture). A place name never ends with one of
// these, and the trim is what makes the map lookup see «Буњаковец» instead of
// «Буњаковец има». Closed set, trailing run only.
const TRAILING_ASK_WORD = new Set([
  'ima', 'има', 'imate', 'имате', 'imas', 'имаш', 'imame', 'имаме',
  'li', 'ли', 'e', 'е', 'i', 'и', 'da', 'да',
  // THE REMAINDER OF THE QUESTION, not the place (the [20:51]/[21:05] captures):
  // «КОЌА ТУКА ИСТО ОКОЛУ УНИВЕРЗАЛНА БЕШЊ?» captured «УНИВЕРЗАЛНА БЕШЊ» and
  // «НАКАЈ АЕРОДРОМ ИМАШ НЕШТО СЛИЧНО?» captured «АЕРОДРОМ ИМАШ НЕШТО СЛИЧНО»
  // — the trailing question words rode into the tail, the map lookup failed
  // and the place the client NAMED never anchored the search. A closed set
  // again: no place name ends in «нешто/слично/беше/може».
  'нешто', 'neshto', 'nesto', 'слично', 'slicno', 'слични', 'slicni',
  'сличен', 'slicen', 'беше', 'bese', 'beshe', 'бешњ', 'beshnj', 'besnje',
  'може', 'moze', 'исто', 'isto',
]);

// THE TAIL FLOOR IS THREE LETTERS, not four: an INSTITUTION is often an
// acronym — «кај СЈО», «кај УЈП», «кај ГОБ» — and the four-character minimum
// dropped every one of them. In the [23:00] capture («GLEDAV EDEN STAN KAJ VAS
// NA SAJT KAJ SJO») that made «СЈО» invisible while the grammar tail «вас на
// сајт» survived as the only candidate, and the map resolved «сајт» to a bakery
// in Капиштец. Junk of that length cannot reach a place now: the map refuses
// everyday single words (NOT_A_PLACE_ALONE) and the caller's coverage guard
// still has to accept the row's name.
// THE PROXIMITY OPENER IS TYPED BY HUMANS (the [01:36] capture): «OKOU
// BUNJAKOVEC» — «околу» with the л dropped — named the place and was read by
// nothing, so the funnel asked «Која локација…» of a client who had just said
// it, and the next turn («STO IMATE POVOLNO VO TOJ REON?») had no referent.
// The dirty spellings live HERE, beside the clean ones, so every reader of the
// wish (both classify legs, the locate lane) inherits them; «накај» joins as a
// direction opener (a bare HOUR after it is never a place — the tail needs
// three letters, see the capture group).
// CYRILLIC-CANONICAL, like every other grammar here: the extractor runs the raw
// text first and the normalizeMc fold second, so a Latin spelling arrives here
// already folded («OKOU» → «окоу»). Listing the Latin forms as well would make
// the RAW pass win and hand back «KAPITOL BISER» instead of the folded tail
// every caller and test expects — the fold is the one place a Latin opener is
// read, not a second vocabulary to keep in sync.
const PROXIMITY_OPENER_SRC =
  '(?:во\\s+бли[зж]ин(?:а|ата|у)|бли[зж]у|околу|около|окло|оклу|окоу|околин(?:а|ата)|спроти|наспроти|накај|покрај|pokraj|кај|во\\s+реон(?:от|а|ови|иве)?\\s+на|close\\s+to|next\\s+to|near|beside|до|do)';
export const POI_WISH_RE =
  // A NUMERIC LANDMARK NAME STARTS WITH A DIGIT («близу 3 Бисери» = «Три
  // Бисери»). Digits inside a captured budget are still vetoed by the
  // variant's TARGETING_RE (a bare figure is never a place).
  new RegExp(PROXIMITY_OPENER_SRC + '\\s+([\\p{L}\\p{N}.][\\p{L}\\p{N}. \'-]{2,47})', 'giu');

// THE SECOND PROXIMITY PHRASE OF ONE CAPTURE. A client sentence can carry TWO
// openers and only the second one names the place: "ZDRAVO GLEDAV KAJ VAS NA
// SAJT STAN KAJ BROZ KAFE" — the opening «кај вас на сајт» is pure grammar
// ("on your site"), the flat is «кај Броз кафе». The capture is greedy, so ONE
// tail carried both and every trim only shortened it from the RIGHT: the place
// the client actually named was never a candidate, the tail died in the map
// check, and the turn fell through to whatever row was on the table (the
// [20:24] capture: an ad 5 km away in Кисела Вода). Returns the offset of the
// FIRST whole-word opener inside `tail` that is not at its start, or -1.
function embeddedOpenerAt(tail: string): number {
  // THE SAME OPENER FAMILY AS POI_WISH_RE, multiword arms included: a price
  // opener («до 2000 …») can match first and swallow the real «во близина на
  // Капитол» opener that follows it; without «во близина на» here the scan
  // never re-read from the real place (the [09:23] capture).
  const re = new RegExp(
    '(?<![\\p{L}\\p{N}])(?:' + PROXIMITY_OPENER_SRC + ')(?![\\p{L}\\p{N}])',
    'giu',
  );
  const m = re.exec(tail);
  if (!m || m.index === 0) return -1;
  return m.index;
}

/** The POI-wish tail of a search phrase ("околу Капитол Бисер" → "Капитол
 *  Бисер"), or undefined. Raw text first, then the normalizeMc fold (Latin
 *  input) — the returned tail keeps the script it was found in, so a POI
 *  table with Latin names still matches. The caller must verify the tail
 *  against the offline POI map — a bare neighborhood word ("околу центар")
 *  is NOT a POI and stays undefined here. Guarded: ≤4 words, no digits (an
 *  EB never follows okolu), no targeting vocabulary (цена/евра/спални … = a
 *  different wish). */
/** EVERY POI-wish tail of a search phrase, in text order ("колу Капитол
 *  Бисер" → ["Капитол Бисер"]). The [09:38] capture extends the contract:
 *  "ГЛЕДАВ ЕДНА КУЌА КАЈ ВАС НА СТРАНИЦАТА , КАЈ ОЛИМПИКО …" carries TWO
 *  proximity prepositions — the first opens the purely grammatical
 *  "кај вас на страницата" anchor (trimmed to "страницата" — a word that is
 *  not a place), and the RIGHT one arrives SECOND ("кај Олимпико"). First-match
 *  extraction stopped at the grammar tail, so the real place was never even
 *  offered to the map. The caller (InboundHandler, [10:28] note) verifies
 *  each tail against the offline POI map and takes the one that resolves —
 *  a tail that is ONLY a grammar/common word dies in that check, a genuine
 *  second tail wins. Raw script first, then the normalizeMc fold (Latin
 *  input) — candidates keep the script they were found in.
 */
export function extractPoiWishCandidates(text: string, opts: { withCriteria?: boolean } = {}): string[] {
  // Money / size / number vocabulary — inside the CAPTURED tail it means the
  // preposition opened a budget or a spec, never a place ("околу дваесет
  // илјади евра").
  // A numeral that COUNTS a place name is not a budget: "3 Бисери" is the
  // landmark «Три Бисери», so a digit followed by a name word is allowed. A
  // bare figure ("околу 150000") stays a price/spec veto.
  const TARGETING_RE = /(?:евра|евро|еври|evra|evro|evri|eur|денар|denar|спалн|spaln|квадрат|kvadrat|м2|м²|број|broj|\d+(?!\d)(?!\s*[\p{L}]))/iu;
  const collect = (re: RegExp, src: string): string[] => {
    re.lastIndex = 0;
    const out: string[] = [];
    for (let m = re.exec(src); m; m = re.exec(src)) {
      // TWO PROXIMITY PHRASES IN ONE CLAUSE (see embeddedOpenerAt): the tail is
      // cut at the second opener and the scan RE-READS from there, so the
      // second phrase becomes its own candidate in text order instead of a
      // grammar-trim of the first.
      let captured = m[1];
      const second = embeddedOpenerAt(captured);
      if (second >= 0) {
        captured = captured.slice(0, second);
        re.lastIndex = m.index + (m[0].length - m[1].length) + second;
      }
      // "во близина на X" / "околина на X" — the preposition inside the
      // proximity phrase is not part of the place name.
      let t2 = captured.trim().replace(/^(?:на|vo|во)\s+/iu, '');
      // FILLER BRIDGE (the [10:28] capture): the capture after the opener is
      // greedy, so GRAMMAR rides into the tail — "gledav eden stan kaj VAS VO
      // novo lisice" captured "вас во ново лисице", and the map lookup then fuzzed
      // that Latin tail onto a business nobody had mentioned (the post office
      // "ELS Novo Lisice"). The place starts after the last LEADING grammar word;
      // a word that is part of a name stops the trim ("мост на …" keeps its head
      // because "мост" is not filler).
      const parts = t2.split(/\s+/).filter(Boolean);
      let start = 0;
      while (start < parts.length - 1 && FILLER_BRIDGE.has(parts[start].toLowerCase())) start++;
      // TRAILING ASK VERB (the [00:39] capture): «NESTO OKOLU BUNJAKOVEC IMA ?»
      // captured «БУЊАКОВЕЦ ИМА» — the ask verb is grammar, not part of the
      // name — so the two-word tail failed the map lookup and the place was
      // never anchored (the nearby lane then answered «Недвижноста се наоѓа во
      // населбата Центар» for the flat on the table). The trim must happen
      // BEFORE the fallback-trims loop: with two words the loop has no cut to
      // offer, which is exactly why this shape died. A closed set only — a name
      // never ends in one of these words.
      let end = parts.length;
      while (end - start > 1 && TRAILING_ASK_WORD.has(parts[end - 1].toLowerCase())) end--;
      const t3 = parts.slice(start, end).join(' ');
      // GREEDY SUFFIX RUN ([09:38]): the capture runs OVER the place into the
      // words that follow it ("… КАЎ ОЛИМПИКО СО МЕСЕЧНА КИРИЈА ОКОЛУ" —
      // 5 words, so the ≤4-word veto would discard the real place whole).
      // When the full tail fails the vetoes, the trailing-word TRIMS of it
      // are emitted as fallback candidates (longest first): the full-string
      // candidate keeps priority, and a shorter trim only survives when the
      // full capture is unusable. A trailing money tail dies twice — in the
      // full tail's digit/word veto AND in every trim's own re-check.
      const variant = (s: string): string | undefined => {
        s = s.replace(/[?!,.:;]+$/u, '').trim();
        if (s.length < 3) return undefined;
        const vw = s.split(/\s+/).filter(Boolean);
        if (s.length > 48 || vw.length > 4) return undefined;
        if (TARGETING_RE.test(s)) return undefined;
        return s || undefined;
      };
      const emit = (s: string): void => {
        const v = variant(s);
        if (v) out.push(v);
      };
      // Note: whether any tail names a real MAP PLACE is still the CALLER's
      // check — and it must be a NAME check, not an area check: an area the map
      // also holds as a place ("Автокоманда") is a legitimate anchor, while a
      // business whose name merely CONTAINS the area ("ELS Novo Lisice") is not.
      // That guard lives in InboundHandler.resolvePlace (the [10:28] capture).
      emit(t3);
      for (let cut = end - start - 2; cut >= start + 1; cut--) {
        emit(parts.slice(start, cut).join(' '));
      }
    }
    return out;
  };
  const t = text.trim();
  // AMBIGUITY VETO: the preposition must be a WHOLE WORD (space-delimited)
  // in the folded text — "okolucinar" (one fused word containing "околу")
  // must never extract a wish tail, while "vo blizina na X" (multiword
  // preposition) still passes via its "во\s+бли[зж]ин" opener.
  // THE SAME OPENER FAMILY AS POI_WISH_RE, dirty spellings included: this veto
  // runs FIRST, so a word list that knows only «околу» silently killed the [01:36]
  // «OKOU BUNJAKOVEC» before the extractor was ever reached (normalizeMc folds
  // it to «окоу»). One family, two readers — the whole-word test is what keeps
  // «okolucinar» out, not the vocabulary.
  const nf = ' ' + normalizeMc(t).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const rawNf = ' ' + t.replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const hasOpener = / (?:во|бли[зж]ин(?:а|ата|у)?|бли[зж]у|околу|около|окло|оклу|окоу|околин(?:а|ата)?|спроти|наспроти|накај|покрај|pokraj|кај|до) /iu.test(nf)
    || / (?:near|next to|close to|beside) /iu.test(rawNf);
  if (!hasOpener) {
    // The fused-space typo has no whole-word opener ("кајКатоличка"); its
    // candidate is still read here, or the place is lost before the map.
    const fusedOnly = extractFusedPoiCandidates(t);
    return (opts.withCriteria || !TARGETING_RE.test(t)) ? fusedOnly.filter(c => !isAreaNegated(t, c)) : [];
  }
  // WHOLE-MESSAGE veto (default): a message carrying a price/size/EB is a
  // search with criteria, not a bare landmark wish (frozen: "SAKAM STAN OKOLU
  // KAPITOL BISER DO 100000" keeps no POI tail). The locate funnel reads the
  // wish WITH its criteria (withCriteria): a client describing the flat he saw
  // names the place AND the price in one breath ("пишуваше до Броз кафе,
  // беше околу 200.000 евра"), and the landmark must still be read — the
  // tail-scoped veto above keeps a bare budget from ever becoming a place.
  if (!opts.withCriteria && TARGETING_RE.test(t)) return [];
  // A DENIED PLACE IS NOT A WISH (the #1 field capture, 2026-11-12): «КУЌАВА
  // БЕШЕ КАЈ УНИВЕРЗАЛНА НЕ ВО СКОПЈЕ СЕВЕР» made the preposition opener read
  // the DISTRICT HE WAS EXCLUDING as a place — and the map really holds a
  // suburb named «Скопје Север», so it resolved and anchored the whole search
  // there. Every caller (classifier, placeWish, the recall lanes) inherits the
  // veto here, so no lane can resurrect the denial.
  const deny = (list: string[]): string[] => list.filter(c => !isAreaNegated(t, c));
  const raw = deny(collect(POI_WISH_RE, t));
  if (raw.length > 0) return raw; // the raw-script candidates win
  const folded = deny(collect(POI_WISH_RE, normalizeMc(t)));
  if (folded.length > 0) return folded;
  return deny(extractFusedPoiCandidates(t));
}

// THE FUSED-SPACE ANCHOR (the class table's spacing variant): «кајКатоличка»,
// «near the...» typed without spaces ("neartheCatholicchurch"), «kajkammarket».
// The opener is found as a prefix of one long token; the remainder is the
// anchor phrase the map lookup receives. Conservative: the remainder must be
// at least five letters, and a lower-case fused token must be long enough that
// a common word ("dostava") cannot trigger it.
function extractFusedPoiCandidates(text: string): string[] {
  const OPENERS = ['closeto', 'nextto', 'близу', 'blizu', 'покрај', 'pokraj', 'beside', 'near', 'кај', 'kaj', 'до', 'do'];
  const out: string[] = [];
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  for (let wi = 0; wi < words.length; wi++) {
    const word = words[wi]!;
    if (/\d/u.test(word)) continue;
    const low = word.toLowerCase();
    let prepLen = 0;
    for (const op of OPENERS) {
      if (low.startsWith(op)) { prepLen = op.length; break; }
    }
    if (prepLen === 0) continue;
    let rest = word.slice(prepLen);
    if (/^the/iu.test(rest) && rest.length > 5) rest = rest.slice(3);
    const hasUpper = /[\p{Lu}]/u.test(rest);
    if (rest.length < (hasUpper ? 4 : 5)) continue;
    if (!hasUpper && word.length < 11) continue;
    const pieces = [rest];
    for (let k = wi + 1; k < Math.min(words.length, wi + 3); k++) {
      const nxt = words[k]!;
      if (/\d/u.test(nxt) || /^(?:the|to|a|an|na|во|во|со|so|и|i|или|ili|od|од|do|до|za|за|e|е|li|ли|ima|има|sakam|сакам|do)$/iu.test(nxt)) break;
      pieces.push(nxt);
    }
    const cand = pieces.join(' ').replace(/[?!,.:;]+$/u, '').trim();
    if (cand.length >= 3 && cand.length <= 48 && !/\d/u.test(cand)) out.push(cand);
  }
  return out;
}

export function extractPoiWish(text: string, opts: { withCriteria?: boolean } = {}): string | undefined {
  return extractPoiWishCandidates(text, opts)[0];
}

// THE CRITERIA TAIL OF A LIST MEMBER (the [22:14] capture): «МИ ТРЕБА СТАН ВО
// ДЕБАР МААЛО ИЛИ КАПИТОЛ ТРОСОБЕН СО ЦЕНА ДО 2000 ЕВРА ЗА ММ2» — the member
// after «или» OPENS with the place and then runs straight into the
// requirements. The proximity extractor needs an opener («кај/околу/близу»),
// which the second member has not got, and the whole-piece reader vetoed the
// member for its criteria, so the landmark HALF of the client's own sentence
// was never a candidate. The pool stayed locked to the one area (zero feed
// rows) and the serve announced «нема недвижности во Дебар Маало» while
// stock 160 m from Капитол filled the very criteria he named.
// A closed vocabulary, because the CUT is what tells the name from the wish: a
// place name never contains a room adjective, a money noun or a size word.
const LIST_CRITERIA_HEAD_RE = /^(?:\d|\p{L}*(?:soben|собен)\p{L}*|(?:спалн|spaln|соб[аи]|sob[ai]|соба|soba)\p{L}*|(?:стан(?:от|ови|овите|че)?|stan(?:ot|ovi|ovite|ce)?|куќ(?:а|и|ата|ите|ниот|ните)?|kukj(?:a|i|ata|ite|niot|nite)?|гарсоњер\p{L}*|garsonjer\p{L}*|студио|studio|деловн\p{L}*|delovn\p{L}*|дуќан\p{L}*|dukjan\p{L}*|локал(?:от|и|ни|ните|ен)?|lokal(?:ot|i|ni|nite|en)?|плац\p{L}*|plac\p{L}*)|(?:цена|цени|цената|ценовн|cena|ceni|cenata|cenovn|евр|evr|eur|€|денар|denar|буџет|budzet|кириј|kirij|месеч|mese[cč])\p{L}*|(?:квадрат|kvadrat|м{1,2}2|м{1,2}²|m2|m²|површин|povrsin|големин|golemin)\p{L}*|(?:спрат(?:от|ови)?|sprat(?:ot|ovi)?|кат(?:от|ови|ен)?|kat(?:ot|ovi|en)?|лифт(?:от)?|lift(?:ot)?|паркинг(?:от)?|parking(?:ot)?|греењ|greenj|реновир|renovir|новоградб|novogradb)|(?:со|so|with|за|za|од|od|до|do|над|nad|под|pod|околу|okolu))(?![\p{L}\p{N}])/iu;

// Grammar that may LEAD a list member before the name it names («… ИЛИ САКАМ
// КАПИТОЛ …»): trimming it is what keeps a wish verb from becoming the head of
// a place candidate.
const LIST_HEAD_FILLER = new Set([
  ...FILLER_BRIDGE,
  'ili', 'или', 'or', 'i', 'и', 'pa', 'па', 'ama', 'ама', 'plus', 'плус',
  'sakam', 'сакам', 'sakame', 'сакаме', 'baram', 'барам', 'barame', 'бараме',
  'treba', 'треба', 'mi', 'ми', 'da', 'да', 'kupuvam', 'купувам',
  'iznajmuvam', 'изнајмувам', 'posakuvam', 'посакувам', 'moze', 'може',
  'mozam', 'можам', 'bi', 'би', 'ne', 'не', 'isto', 'исто',
]);

// A REQUEST CLAUSE IS NOT A LIST MEMBER (the 2026-12-02 live capture). The
// client wrote one message in comma-separated pieces — «VIDI , MOZDA KJE
// KUPAM , MOZDA KJE IZNAJMAM , ZAVISI / DUKJAN MI TREBA ZA PRODAVNICA SO BELA
// TEHNIKA» — and every piece is ≤4 words, has no digit and is ≥4 characters,
// so the whole-piece rule read each one as a place NAME. The map then answered
// the opener «VIDI» («Вода 93», Карпош III), areaAtPlace() derived that district
// and the search carried `location = Карпош III` for a client who had named no
// place at all (his next word, «Центар», was the only thing that corrected it).
// The comma list is still read („LEPTOKARIJA ILI CITY MALL“, „КАПИТОЛ МОЛ,
// ТРОСОБЕН ДО 2000“); what is refused is a member that says HOW the client asks
// — a greeting, a modal/auxiliary or one of this business's request verbs.
// Closed grammar, one token each, both scripts and the inflected person forms
// the field types. One set, two readers: this list drops a clause member, and
// isRequestClauseNeedle() below drops a needle that is nothing but these words,
// so a single-token message cannot bind through ANY place reader either (they
// all resolve through the handler's resolvePlace()).
// THE SET MOVED TO THE PLACE LEXICON (§4r): the store's miss recorder and the
// digest ask the same question ("is this the client's grammar?"), so the words
// live in `lexicon/place.ts` and every reader imports them.
const LIST_CLAUSE_WORD = new Set(PLACE_ASK_WORDS);

// A REQUEST CLAUSE IS NOT A PLACE NAME — the same guard as a whole NEEDLE, for
// the readers that hand the map a name directly (the handler's resolvePlace(),
// which is the one door every bound geography goes through: the wish extractor,
// the comma list, the typed-search tail and the bare-place reader all end there).
// The map's typo pass will otherwise resolve an opener: in the 2026-12-02 live
// capture «VIDI , MOZDA KJE KUPAM , …» it answered the opener «VIDI» with the bar
// «Вода 93» (Карпош III), areaAtPlace() derived that district and `location` was
// written for a client who had named no place at all. Every word of the needle
// must be grammar for the veto to fire, so a real name that CONTAINS one
// («Видиковец», «Mazda авто салон») still resolves when the whole name is said.
// Both scripts, because the raw text is tried before the fold.
export function isRequestClauseNeedle(name: string): boolean {
  return isPlaceAskGrammarNeedle(name);
}

function stripListHead(words: string[]): string[] {
  let i = 0;
  while (i < words.length - 1 && LIST_HEAD_FILLER.has(words[i].toLowerCase())) i++;
  return words.slice(i);
}

/** EVERY place a single message names, in the order the client said them.
 *
 *  «SAKAM STANCE OKOLU UNIVERZALNA , BUNJAKOVEC» (the [18:48] capture) carried
 *  TWO places, but only the first sits behind a proximity preposition — the
 *  comma-list tail («, BUNJAKOVEC») has no «околу» of its own, so
 *  extractPoiWishCandidates never saw it and the pair could only come from
 *  Универзална. A LIST that continues a place clause is read as more places:
 *  commas, semicolons, slashes, and the conjunctions «i/и», «ili/или», «and».
 *  A piece with its own preposition is extracted normally. A piece without one
 *  is read as a NAME when its shape says so:
 *   • THE NAME LEADS and criteria follow («КАПИТОЛ ТРОСОБЕН СО ЦЕНА ДО 2000»)
 *     — cut at the first criterion word, the run before it is the name (the
 *     [22:14] capture);
 *   • THE WHOLE PIECE IS A NAME (1–4 words, no digits, no criterion word) —
 *     anything after a separator counts, not only a piece that directly
 *     follows another place: an AREA named first («ДЕБАР МААЛО ИЛИ КАПИТОЛ
 *     МОЛ») is a place to the client even though it is not a proximity tail;
 *   • the FIRST piece counts too WHEN THE MESSAGE IS A LIST at all
 *     («LEPTOKARIJA ILI CITY MALL», «КАПИТОЛ МОЛ, ТРОСОБЕН ДО 2000»): the
 *     client's own order decides the anchor. Without a separator there is no
 *     list, and the opener/bare readers keep their own lanes.
 *  Every caller still verifies each candidate against the offline map (and
 *  its coverage guard), so grammar never becomes a place.
 */
export function extractPoiListCandidates(text: string): string[] {
  const pieces = text.split(/[,;\/&]|\s+(?:i|и|ili|или|and|or)\s+/iu).map(p => p.trim()).filter(Boolean);
  const out: string[] = [];
  // THE SECOND PLACE OF A LIST KEEPS ITS QUESTION TAIL too (the [20:59]
  // capture): «ОКОЛУ КАТОЛИЧКА И БЕВЕРЛИ ХИЛС МОЖЕ» split into «КАТОЛИЧКА» and
  // «БЕВЕРЛИ ХИЛС МОЖЕ» — the bare path had no trailing-word trim, so the map
  // got «Беверли Хилс Може», failed, and only ONE of the two places the client
  // named could anchor the search.
  // THE REMAINDER OF THE ASK IS NOT THE NAME (the [09:14] V16K11 capture):
  // «SAKAM DA KUPAM STANCE KAJ BUNJAKOVEC ILI KAPITOL MOL — STO IMATE VO
  // PONUDA» split into «… KAJ BUNJAKOVEC» and «KAPITOL MOL STO IMATE VO
  // PONUDA»; the tail kept four question words, the ≤4-word veto rejected
  // the whole piece, and only the FIRST landmark anchored the search — so a
  // client who named two places was served a pair around one of them. The
  // trailing ask is a closed phrase family (every form of «what do you
  // have»), stripped whole; a place name never carries it.
  const askTail = /\s+(?:(?:sto|што|shto)\s+(?:imate|имате|ima|има|imas|имаш|mozete|можете|nudite|нудите)[\s\S]*|(?:vo|во)\s+(?:ponuda|понуда)|(?:na|на)\s+(?:raspolaganje|располагање))$/iu;
  const cleaned: string[][] = pieces.map(piece => {
    const bparts = piece.replace(askTail, '').replace(/[^\p{L}\p{N} .'\-]/gu, '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    while (bparts.length > 1 && TRAILING_ASK_WORD.has(bparts[bparts.length - 1].toLowerCase())) bparts.pop();
    return bparts;
  });
  const nameShaped = (words: string[]): boolean => {
    const s = words.join(' ');
    if (words.some(w => LIST_CLAUSE_WORD.has(w.toLowerCase()))) return false;
    return words.length >= 1 && words.length <= 4 && s.length >= 4 && !/\d/.test(s);
  };
  for (let pi = 0; pi < pieces.length; pi++) {
    const piece = pieces[pi];
    const own = extractPoiWishCandidates(piece, { withCriteria: true });
    if (own.length > 0) {
      out.push(own[0]);
      continue;
    }
    // THE NAME MAY LEAD THE MEMBER (the [22:14] capture — see LIST_CRITERIA_HEAD_RE).
    const words = stripListHead(cleaned[pi] ?? []);
    const cut = words.findIndex(w => LIST_CRITERIA_HEAD_RE.test(w));
    if (cut > 0) {
      const head = words.slice(0, cut).join(' ');
      if (nameShaped(words.slice(0, cut))) out.push(head);
      continue;
    }
    // THE WHOLE PIECE IS A NAME — any member of a list, the FIRST one
    // included («LEPTOKARIJA ILI CITY MALL»): the client's own order decides
    // the anchor, and the first piece used to be reachable only through the
    // single-name fallback, so reading the list here would have anchored the
    // SECOND mall while the first was still on the client's tongue. Without a
    // separator there is no list and the opener/bare readers keep their own
    // lanes.
    if (cut === -1 && nameShaped(words) && (pi > 0 || pieces.length > 1)) {
      out.push(words.join(' '));
    }
  }
  // A LIST MEMBER NAMED INSIDE A DENIAL IS NOT A PLACE (the #1 field capture:
  // «… НЕ ВО СКОПЈЕ СЕВЕР, КИРИЈАТА …» split on the comma and handed the
  // EXCLUDED district back as a place — the anchored serve then said «Да, имаме
  // куќа … кај Скопје Север»). Same reader as the wish extractor above.
  return out.filter(c => !isAreaNegated(text, c));
}

export interface DetectedSlots {
  service?: Service;
  location?: string;   // filled by the caller (needs the feed's neighborhoods)
  bedrooms?: number;
  bedroomsMin?: number; // bedroom RANGE (ROOMS) — "edna ili dve" → 2…3 ([09:17])
  bedroomsMax?: number; // range high bound; present ⇒ alternating exact-category presentation
  sqm?: number;        // commercial spaces: size instead of bedrooms
  business?: boolean;  // деловен простор / канцеларија / локал
  house?: boolean;     // куќа — a residential request that is NOT a стан
  budget?: string;     // canonical digits, e.g. "80000"
  /** THE PRICE FLOOR (the [01:50] field capture): «поскапи од 180000» — the
   *  money he wants to spend is a MINIMUM. Never a `budget` (his ceiling): the
   *  funnel searched below the figure he said he wanted to go above. */
  priceMin?: string;
  /** ALTERNATIVE BUDGET (the [20:08] capture):«so edna do 80000 ili dve do
   *  140000» — ONE card under `single`, OR TWO whose TOTAL stays inside `pair`.
   *  `budget` carries `single` (the STRICTER figure every single-card lane
   *  already enforces). */
  countBudget?: CountBudget;
  /** PER-CATEGORY MONEY (the [19:14] capture): «dvosoben do 90000 i trosoben do
   *  150000» — each room category with its OWN cap, cheapest category first. */
  categoryBudgets?: Array<{ rooms: number; budget: string }>;
  /** THE €/m² CRITERION (the [02:09] capture): «STANCE VO AERODROM PO 1500E ZA
   *  KVADRAT» caps the RATE, not the total. Never a `budget` — a 1.500 € cap on
   *  the sum buys no flat in this market, and reading it as one produced «нема
   *  станови до 1.500 евра во Аеродром» right before a 1.250 €/m² card. */
  sqmRate?: number;
  anywhere?: boolean;  // "било каде" — no location preference (satisfies location)
  need?: boolean;      // a bare "ми треба стан" without any extracted detail
  rejected?: boolean;
  sizeWaived?: boolean;    // "големината не ми е битна" — skip bedrooms question
  pricePriority?: boolean; // "што поевтино" — sort by price, skip budget question
  garsonjera?: boolean;    // "гарсоњера mi treba" — explicit studio category (NOT "1 спална")
  plac?: boolean;          // "плац за градење" — land plot category (NOT a струкен објект)
  yard?: boolean;          // "со двор/дворче/градина" — needs outdoor space (implies a house)
  /** EITHER RESIDENTIAL TYPE (the [23:47]–[23:51] capture): «СТАН ИЛИ КУЌА»
   *  and «ЗА ЖИВЕЕЊЕ МИ Е» both answer the category question with the WHOLE
   *  residential family — a flat or a house, ranked together by the money and
   *  the named place. It is NOT `house: false` (a flat-only search): that read
   *  served apartments to a client who had just said he would live there, and
   *  dropped the 250 € house in the same neighbourhood entirely. */
  residential?: boolean;
}

// Latin spellings included — Macedonian clients type in Latin more often than Cyrillic.
// The noun forms („купување“/„изнајмување“) are included too — they are the
// exact answers to the intent question („за купување или за изнајмување?“),
// in both scripts (clients type "ZA KUPUVANJE" as often as Cyrillic).
// «PRODVA» IS THE PASSIVE OF «PRODAVA» (the [04:04] cold entry): „DALI SE
// PRODVA USTE?“ dropped its final vowel the way clients type it, so detecting
// nothing made the funnel ask „купување или изнајмување?“ over a flat the
// client had just called the one FOR SALE.
// THE PURCHASE NOUN IS A BUY WORD (the [08:43] capture): «KUPOVINA» alone was
// answered with «Дали планирате купување или изнајмување?» — the Latin family
// listed the VERBS (kupuvam/kupam/kupi) and the -uvanje noun, but not the
// -ovina noun a client answers the market question with. The whole purchase
// family is explicit now, verbs AND nouns, both scripts: kupovina / kupovinu /
// kupovinata, kupovno, kupvam/kupva (the dropped vowel), kupuvajne (the -ajne
// spelling), kupe/kupev (bought). «kupatilo» must stay a bathroom: no bare
// `kup` stem is added, every form is written out.
// BUY_RE / RENT_RE are the SHARED service lexicon (src/llm/lexicon/service.ts),
// imported above. The old local copies had no word boundary, so «МНОГУ СКУПО»
// matched the buy stem «куп» and armed service=buy on a value complaint.
// «RENTANJE» IS A RENT WORD (the [20:56] capture): „ZA RENTANJE“ only matched
// the bounded `\brent\b` before, so detectService returned nothing and the
// funnel re-asked „купување или изнајмување?“ about a house the client had
// just called a rental. The inflected family is explicit now: rentanje /
// rentanję / renta / rentira (both -je endings, the Latin digraph included).
// «РЕНТАЊЕ» IS THE CASE THE LATIN-ONLY FAMILY MISSED (the [23:48] capture):
// «ЗА РЕНТАЊЕ СУМ ЗАИНТЕРЕСИРАН» carried the market answer in Cyrillic and the
// RENT family listed only the Latin `rentanj` — normalizeMc passes Cyrillic
// through untouched, so the funnel asked «купување или изнајмување?» twice
// more about a rental the client had already declared. The stems are spelled
// per vowel so «рентген» (an X-ray, not a lease) can never match.


const BED_NUM_RE = /(\d+)[-\s]*(?:спални|спална|соби|соба|спа|собен|собни|sob|sobi|soben|sobni|spalni|spalna)/i;
// Bedroom-specific words (need +1 to convert to room count)
const BED_ONLY_RE = /(?:спални|спална|spalni|spalna)/i;
// Word-form room/bedroom counts, both scripts. The feed stores ROOM COUNT
// in the `bedrooms` field ("2-собен" → bedrooms: 2), so the slot must map
// to room count, not bedroom count.
//
// Macedonian apartment naming: rooms = bedrooms + living room
//   двособен (2-room) = 1 bedroom + 1 living room
//   трисобен (3-room) = 2 bedrooms + 1 living room
//
// Therefore: "спални" (bedrooms) needs +1 to convert to room count.
// "соби" (rooms) and "собен" (room-type) map directly.
const BED_WORDS: Array<[RegExp, number]> = [
  // Room-type words → room count (direct match to feed).
  //
  // The adjective paradigm is -ен (m) / -на (f) / -но (n) / -ни (plural). The
  // NEUTER -но form is how clients type a bare spec — "DVOSOBNO DO 100.000"
  // ((20:01] capture: Lina re-asked "за колку спални соби…?" because only
  // -ен/-на matched). "dvosobno" is a normal telegraphic answer, so all four
  // forms are listed for every room count, Cyrillic and Latin.
  [/(еднособен|еднособна|еднособно|ednosoben|ednosobna|ednosobno)/i, 1],
  [/(двособен|двособна|двособно|dvosoben|dvosobna|dvosobno)/i, 2],
  [/(трисобен|трисобна|трисобно|trisoben|trisobna|trisobno)/i, 3],
  [/(четирисобен|четирисобна|четирисобно|cetirisoben|cetirisobna|cetirisobno|chetirisoben|chetirisobna|chetirisobno)/i, 4],
  // PLURAL + alternate-vowel forms (hardening sweep, exhausted-pivot family):
  // "a dvosobni stanovi ima?" / "trosoben stan" — the singular -ен/-на forms
  // above missed the plural -и and the common трособен spelling (o vs и),
  // so pivots like "a trosobni poevtini ima li" gapped.
  [/(еднособни|ednosobni)/i, 1],
  [/(двособни|dvosobni)/i, 2],
  [/(трособен|трособна|трособно|трособни|trosoben|trosobna|trosobno|trosobni)/i, 3],
  [/(четирисобни|cetirisobni|chetirisobni)/i, 4],
  // SPLIT / HYPHENATED STEMS ("DVO SOBNO", "dvo-sobno", "едно собно"): the
  // glued adjectives above need the stem and the ending in one token, and the
  // separator is how a client types the same spec when they pause mid-word.
  // Digits already ride this shape ("2-sobno" matches BED_NUM_RE); the WORD
  // stem did not.
  [/(?:едно|edno)[-\s]*(?:собен|собна|собно|собни|soben|sobna|sobno|sobni)/i, 1],
  [/(?:дво|dvo)[-\s]*(?:собен|собна|собно|собни|soben|sobna|sobno|sobni)/i, 2],
  [/(?:три|tro|tri)[-\s]*(?:собен|собна|собно|собни|soben|sobna|sobno|sobni)/i, 3],
  [/(?:четири|chetiri|cetiri)[-\s]*(?:собен|собна|собно|собни|soben|sobna|sobno|sobni)/i, 4],
  // Room-count words → room count (direct match to feed)
  [/(една\s+соба|edna\s+soba)/i, 1],
  [/(две\s+соби|dve\s+sobi)/i, 2],
  [/(три\s+соби|tri\s+sobi)/i, 3],
  [/(четири\s+соби|chetiri\s+sobi|cetiri\s+sobi)/i, 4],
  // Bedroom-count words → room count (bedrooms + 1, since rooms = bedrooms + living room)
  [/(една\s+спална|edna\s+spalna)/i, 2],        // 1 bedroom → 2-room
  [/(две\s+спални|два\s+спални|dve\s+spalni)/i, 3],  // 2 bedrooms → 3-room
  [/(три\s+спални|tri\s+spalni)/i, 4],           // 3 bedrooms → 4-room
  [/(четири\s+спални|chetiri\s+spalni|cetiri\s+spalni)/i, 5],  // 4 bedrooms → 5-room
  // English bedroom phrases (operator brief 2026-12-22, Class I): the class
  // language column includes English, so «two bedrooms» must land on the same
  // room-count convention as «две спални» (bedrooms + 1).
  [/(?:one|1)\s+bedrooms?/i, 2],
  [/(?:two|2)\s+bedrooms?/i, 3],
  [/(?:three|3)\s+bedrooms?/i, 4],
  [/(?:four|4)\s+bedrooms?/i, 5],
];

const REJECT_RE =
  /(не ми се допаѓа|не ми одговара|не го сакам|не ја сакам|не сакам (овој|оваа|тие|овие|ниту еден)|не ме интересира|нешто друго|друга населба|други опции|ne mi se dopaga|ne mi odgovara|ne go sakam|ne ja sakam|ne sakam|ne me interesira|nesto drugo|druga naselba|drugi opcii|(?:не|ne)\s+(?:барам|baram|сакам|sakam|ми\s+треба|mi\s+treba|ме\s+интересира|me\s+interesira)\s+(?:стан|стана|стани|stan|stana|stani|куќа|кука|kukja|kuka|апартман|apartment)|не\s+е\s+(?:тој|таа|тоа)|ne\s+e\s+(?:toj|taa|toa))/iu;

// "The client SAW a specific property (an ad, on the internet) but gives NO
// number" — "го гледав огласот за стан во Карпош на интернет. дали го имате
// уште?", "тој конкретен стан", "кој стан беше?", "може да ми кажете кој
// стан?". This is NOT a fresh search — Lina must ask for the Евидентен број
// first, then help find the property by details (населба/цена/квадрати).
// Latin + Cyrillic; the first message of the funnel must never dead-end in idle.
  // "на вашата страница" / "на сајтот" are the internet mention family too (the
  // [20:01] capture "NA VASATA STRANICA GLEDAV DVOSOBEN STAN KAJ DIAMOND MALL…")
  // — without them the seen-property funnel never armed (state went idle →
  // discovery and Lina offered fresh parts of the city instead of helping find
  // the one he saw).
const SEEN_PROPERTY_RE =
  /(го\s+(?:гледав|видов|видев)|go\s+(?:gledav|vidov|videv)|(?:гледав|видов|видев)\s+(?:оглас|стан|имот)|(?:gledav|vidov|videv)\s+(?:oglas|stan|imot)|оглас(?:от)?\s+за|oglas(?:ot)?\s+za|тој\s+конкретен\s+стан|toj\s+konkreten\s+stan|конкретниот\s+стан|konkretniot\s+stan|кој\s+стан\s+беше|koj\s+stan\s+bese|која\s+(?:е|беше)\s+(?:таа|ова)|koja\s+(?:e|bese)\s+(?:taa|ova)|може\s+да\s+ми\s+кажете\s+кој|moze\s+da\s+mi\s+kazete\s+koj|кој\s+е\s+тој\s+стан|koj\s+e\s+toj\s+stan|(?:гледав|видов|видев)[^.!?\n]{0,40}на\s+(?:интернет|сајт(?:от)?|страниц(?:а|ата|ите))|(?:gledav|vidov|videv)[^.!?\n]{0,40}na\s+(?:internet|sajt(?:ot)?|stranic(?:a|ata|ite)|stranits(?:a|ata))|(?:гледав|видов|видев)[^.!?\n]{0,30}(?:стан(?:от)?|оглас(?:от)?|имот(?:от)?)|(?:gledav|vidov|videv)[^.!?\n]{0,30}(?:stan(?:ot)?|oglas(?:ot)?|imot(?:ot)?))/iu;


/** A SEARCH WISH IS NOT A MEMORY OF A LISTING (the [13:05] capture, 2026-12-05):
 *  «ГЛЕДАВ СТАН ДА КУПАМ ДЕНОВИВЕ» means "I have been looking at flats to buy
 *  these days" — the sighting verb is about the ACTIVITY, not a listing seen
 *  with us. Two readers share this rule: `detectSeenProperty` (the classifier's
 *  SEEN_PROPERTY override) and `detectSeenListingRecall` (the archive lane).
 *  A market wish (да купам/да изнајмам/купувам/барам) with no OUR-listing
 *  marker (кај вас / на вашиот сајт / вашиот оглас) and no memory ANCHOR
 *  (a determiner/unit or a price) is a SEARCH. A DENIAL of seeing is the
 *  opposite of a recall and always wins («НЕ СУМ РАЗГЛЕДАЛ КАЈ ВАС»).
 *  The anchors keep the pinned recalls («имавте една куќа», «… за 1000 евра
 *  кирија»); the marker keeps «видов куќа на вашиот сајт». */
const OUR_LISTING_RE = /(?<![\p{L}\p{N}])(?:kaj|кај)\s+(?:vas|вас)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:na|на)\s+(?:vasiot|вашиот|nasiot|нашиот|sajtot|сајтот|sajt|сајт)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:vasiot|вашиот|nasiot|нашиот)\s+(?:oglas|оглас)\p{L}*/iu;
const SEARCH_WISH_RE = /(?<![\p{L}\p{N}])(?:da|да)\s+(?:kup|куп|iznajm|изнајм)\p{L}*|(?<![\p{L}\p{N}])(?:kupuvam|купувам|iznajmuvam|изнајмувам|baram|барам)(?![\p{L}\p{N}])/iu;
const RECALL_ANCHOR_RE = /(?<![\p{L}\p{N}])(?:eden|edna|edno|еден|една|едно|toj|тој|taa|таа|ovaa|оваа|ovie|овие|toa|тоа)(?![\p{L}\p{N}])|\d{2,}/iu;
const SEEN_DENIAL_RE = /(?<![\p{L}\p{N}])(?:ne sum|не сум)\s+(?:(?:go|го|ja|ја|gi|ги)\s+)?(?:gledal|гледал|gledala|гледала|razgledal|разгледал|razgledala|разгледала|videl|видел|videla|видела)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:nemam|немам)\s+(?:gledano|гледано|videno|видено)(?![\p{L}\p{N}])/iu;
function isSearchNotSeenRecall(text: string): boolean {
  const flat = text.replace(/\s+/g, ' ');
  if (SEEN_DENIAL_RE.test(flat)) return true;
  return SEARCH_WISH_RE.test(flat) && !OUR_LISTING_RE.test(flat) && !RECALL_ANCHOR_RE.test(flat);
}

// Grammar-built slot regex — catches reversed word orders and definite forms
// ("станот видов", "ovoj stan gledav").
const _seenSlotsRe = buildSeenSlots();

/** True when the client references a SPECIFIC property they saw, without a number. */
export function detectSeenProperty(text: string): boolean {
  if (isSearchNotSeenRecall(text)) return false;
  if (SEEN_PROPERTY_RE.test(text)) return true;
  // Grammar slot check: reversed word orders (object-first), definite forms
  return matchesBoth(_seenSlotsRe, text);
}

// Mid-discovery the client asks to SEE offers before the criteria are complete:
// "што имате во понуда?", "sto imate?", "помало нешто", "покажи ми". Lina
// must ANSWER with real DB offers (smallest м² first, area-locked) instead of
// repeating the missing question. Latin + Cyrillic. "што имаш во Карпош?" (a
// location search) is NOT this — the text after имаш/имате breaks the anchor.
// A SIZE WAIVER IS NOT A SHOW-ME (the V16K11 06:25 turn): «spalnite ne se
// tolku bitni» used to sit in this list, so the one message that RELEASES a
// criterion was read as "show me the inventory" — and the release veto
// (`!detectSeeOffers`) then blocked the new-criteria path, leaving the
// exhausted line. The waiver family (buildSizeWaivedSlots) owns those words.
const SEE_OFFERS_RE =
  /(што\s+(?:имаш|имате|има)\s+(?:во\s+|на\s+)?понуда|што\s+(?:имаш|имате|има)\s+(?:на\s+)?(?:лагер|залиха)|sto\s+(?:imas|imate)\s+(?:vo\s+|na\s+)?ponuda|sto\s+(?:imas|imate)\s+(?:na\s+)?(?:lager|zaliha)|(?:што|sto)\s+(?:имаш|имате|има|imas|imate)\s+(?:достапн|dostapn)\p{L}*|помало\s+нешто|нешто\s+помало|покажи\s+ми|имате\s+ли\s+нешто|имаш\s+ли\s+нешто|pomalo\s+nesto|pokazi\s+mi|imate\s+li\s+nesto|imas\s+li\s+nesto|(?:што|sto)\s+(?:имаш|имате|imas|imate)\s*\??$|asto\s+po(?:e|е)ftin|најефтино|naj(e|е)ftino|што\s+е\s+најефтино|колку\s+е\s+најевтин|bilo\s+kolku|било\s+колку|билоколку|bilo\s+kolkube|било\s+колку\s+бе|pokazi\s+koi|покажи\s+кои|koi\s+gi\s+ima\p{L}*|кои\s+ги\s+има\p{L}*|sto\s+gi\s+ima\p{L}*|што\s+ги\s+има\p{L}*)/iu;
// The last three arm-pairs above are THE [12:34] UNDECIDED SHOW-ME:
// mid-discovery the client asks to see the INVENTORY to decide for himself —
// «pokazi koi imas za da odlucam», «кои ги имаш», «што ги имаш на лагер». The
// old arms only caught «покажи ми» (with the clitic), so these re-asked
// discovery and the client typed a THIRD time before anything was served.

// AN INVENTORY ASK ANCHORED ON A PLACE (the [01:48] capture):
//   [01:48] ZDRAVO SAKAM DA KUPAM STAN VO BLIZINA NA ZELEZNICKA
//   [01:48] STO IMATE VO TOJ REON ?
//   [01:48] ЛИНА: «Различни населби одговараат на различни потреби… што Ви е
//           поважно: пристапна цена, тивка атмосфера или близина до центарот?»
// The client asks WHAT IS AVAILABLE in the place he just named. That is the
// show-me question («што имате во понуда?» is the same family, one word along)
// and the answer is inventory, never an essay about neighbourhood character —
// the [22:34] mistake repeated one turn later by the AREA-ADVICE lane, because
// «реон» is in its vocabulary.
// GRAMMAR: have-verb × what-word × a PLACE reference — either a demonstrative
// the client just pointed at («тој/овој/тоа … реон / населба / кварт / дел /
// место / таму») or «што имате таму», or «што нудите». The FEED-AREA name is
// matched by `detectInventoryAsk` (KNOWN_NEIGHBORHOODS, shared with
// isStockSearch), so this regex carries no place data of its own.
// THE QUALIFIER SLOT (the [01:36] capture): «STO IMATE POVOLNO VO TOJ REON ?»
// — the client drops an adjective between the have-verb and the place. The old
// grammar demanded the preposition IMMEDIATELY after the verb, so the whole
// family missed, the AREA-ADVICE lane claimed the turn (it owns «реон») and the
// client got an essay about neighbourhood character instead of the rent
// inventory and the missing-criteria questions. One wildcard gap (no clause
// punctuation, ≤20 chars) carries any qualifier — «поволно», «евтино»,
// «достапно», «во понуда» — and the place reference after the preposition is
// still required, so the shape stays a have-ask about a place.
const INV_GAP = '[^.!?,\\n]{0,20}';
const INVENTORY_ASK_RE = new RegExp(
  '(?:што|sto)\\s+(?:имаш|имате|има|imas|imate)\\s*' + INV_GAP + '\\s*(?:\\?|$)'
  + '|(?:што|sto)\\s+(?:имаш|имате|има|imas|imate)\\s+' + INV_GAP + '\\s*(?:во|vo|на|na)\\s+'
  +   '(?:(?:тој|toj|овој|ovoj|тоа|toa|тие|tie|таа|taa|таму|tamu)\\s+)?'
  +   '(?:реон|reon|населб|naselb|кварт|kvart|дел|del|место|mesto|град|grad|област|oblast|подрачј|podracj)\\p{L}*(?:\\s|\\?|$)'
  + '|(?:што|sto)\\s+(?:имаш|имате|има|imas|imate)\\s+(?:таму|tamu)(?:\\s|\\?|$)'
  + '|(?:што|sto)\\s+(?:нудите|нудиш|нуди|нудат|nudite|nudi|nudis)\\p{L}*(?:\\s|\\?|$)',
  'iu');
// Same qualifier slot as the family above: the FEED-AREA arm must see
// «sto imate povolno vo aerodrom» too, or a named area answers with advice.
const INVENTORY_VERB_RE = new RegExp(
  '(?:што|sto)\\s+(?:имаш|имате|има|imas|imate)\\s+' + INV_GAP + '\\s*(?:во|vo|на|na)\\s+', 'iu');

// THE «КАЈ» ARM OF THE HAVE-ASK (the [22:58] capture).
//
// «STO IMTE INTERESNO KAJ KAPITOL MOL ?» is the MOST NATURAL way a Macedonian
// client asks for stock at a place, and the family above knew only «во/на» — so
// the turn was not an inventory ask at all: it reached the learned/dynamic lane,
// the place was never bound to the session, and the NEXT turn («ZA KUPUVANJE
// SUM») asked for а neighbourhood the client had just named. Written as plain
// regex literals (no string escaping) and deliberately narrow: the have-verb,
// the ≤20-char qualifier slot, then «кај/kaj» and a place tail. The verb
// alternation carries the dropped-vowel typo «IMTE» — a client typing fast is
// not asking a different question, and the earlier family silently dropped the
// whole turn over one missing letter.
// THE QUALIFIER CAN ALSO SIT BEFORE THE VERB (the [10:16] capture): «ZDRAVO ,
// STO INTERESNO IMATE OKOLU BEVERLI HILS ?» — «интересно» stands between the
// what-word and the have-verb, and every arm above demands the verb
// IMMEDIATELY after «што», so the turn was not an inventory ask at all: the
// place was bound (the nearby lane) but the ask was not, `inventoryPending`
// stayed empty, and the market answer was followed by «колку спални соби…»
// about a flat the client had never named. The qualifier slot is now on BOTH
// sides of the verb in the three readers that carry a PLACE (ask, «кај» tail,
// «во/на/околу» tail), and «околу/близу» join the prepositions — a place
// question with the same grammar as «кај».
const INV_PRE_VERB_GAP = '(?:[^.!?,\\n]{0,20}\\s*)?';
const INV_ASK_KAJ_RE =
  /(?:што|sto)\s+(?:[^.!?,\n]{0,20}\s*)?(?:имаш|имате|има|имам|имте|imas|imate|ima|imam|imte)\s+(?:[^.!?,\n]{0,20}\s*)?(?:кај|kaj)\s+/iu;
/** The PLACE tail of the same ask — the mirror of INV_ASK_KAJ_RE, so the ask
 *  and the place it names can never disagree about what the client said. The
 *  verb alternation is spelled out in BOTH literals (three lines apart, on
 *  purpose): a string-built regex needs doubled backslashes plus an escaped
 *  quote, and a slip there is a syntax error rather than a silent miss. */
const INV_PLACE_KAJ_RE =
  /(?:што|sto)\s+(?:[^.!?,\n]{0,20}\s*)?(?:имаш|имате|има|имам|имте|imas|imate|ima|imam|imte)\s+(?:[^.!?,\n]{0,20}\s*)?(?<![\p{L}])(?:кај|kaj)\s+([\p{L}][\p{L} .'-]{2,40})/iu;
/** THE PLACE **FIRST** ASK — «KAJ CITI MOL STO IMAS ?» (the [23:29] capture).
 *  Every arm above demands the question word first, so a client who led with
 *  the place (ordinary Macedonian word order) yielded NO place: the anchor
 *  stayed on the previous landmark, the turn re-asked about it, and the pair
 *  was drawn from a place the client had just left. The capture is lazy so it
 *  stops at the «што/дали» that opens the ask. */
const INV_PLACE_FIRST_RE =
  /(?<![\p{L}])(?:кај|kaj|во|vo|на|na|околу|okolu|близу|blizu)\s+([\p{L}][\p{L} .'-]{2,40}?)\s+(?:што|sto|дали|dali)\s+(?:имаш|имате|има|имам|имте|imas|imate|ima|imam|imte)/iu;

// THE OPTIONS QUALIFIER — «ШТО ИМАТЕ ИНТЕРЕСНО КАЈ X ?», «ИМАТЕ ЛИ НЕШТО КАЈ X».
// The neutral «што имате во X?» asks about a place and owes the TYPE question
// (the [02:15]/[04:17] contract: nothing is served before the category is
// known). Adding «интересно»/«нешто» changes the ask: the client wants to SEE
// what is on offer there, and the [01:45] capture is exactly that — two clients
// in one session asked the same question and one got three properties while
// the other got «дали сте во потрага по недвижност за купување или за
// изнајмување?». The qualifier is the whole difference between the two.
const INV_OPTIONS_QUALIFIER_RE = /(?:интересн|interesn|нешто|nesto)/iu;

/** The SAME ASK WITH A `DALI` / `LI` OPENING (the [01:45] capture):
 *    «DALI IMATE NESTO INTERESNO KAJ ZEBRA ?»  → three properties near Зебра
 *    «ZDRAVO . STO IMATE INTERESNO KAJ ZEBRA ?» → «дали сте во потрага по
 *          недвижност за купување или за изнајмување?»
 *  One question, two openings — and two clients in the SAME session got two
 *  different answers, because every literal above demands the what-word first.
 *  The dali/li shape was therefore not an inventory ask at all: it reached the
 *  classifier as a PROPERTY_DESCRIPTION guess, and its stock-at-a-place serve
 *  depended on that guess. The prefix slot, the ≤24-char qualifier slot and the
 *  place prepositions are the SAME family's — one question, three openings —
 *  and it yields the PLACE tail so the rows are ranked around the place named. */
// THE `DALI` / `LI` ARMS TAKE ONLY THE 2ND-PERSON FORMS (имате/имаш/imate/imas):
// «дали имате…» is the client asking US, while «дали ИМА тераса во станот?» is a
// question about a flat's FEATURE — the 3rd-person «има» inside the family made
// every «dali ima <feature> vo <thing>?» an inventory ask and the feature lane
// lost its turn to the show-me lane. The «што» arm keeps the full alternation
// (there the 3rd person IS the have-ask: «што има во Карпош?»).
const INV_ASK_PLACE_RE =
  /(?:(?:што|sto)\s+(?:[^.!?,\n]{0,20}\s*)?(?:имаш|имате|има|имам|имте|imas|imate|ima|imam|imte)|(?:дали|dali)\s+(?:имаш|имате|имте|imas|imate|imte)|(?:имаш|имате|имте|imas|imate|imte)\s+(?:ли|li))\s+(?:[^.!?,\n]{0,24}\s*)?(?<![\p{L}])(?:кај|kaj|во|vo|на|na|околу|okolu|около|okolo|близу|blizu)\s+([\p{L}][\p{L} .'-]{2,40})/iu;

// THE FLIPPED-ORDER INTEREST ASK (the [08:42]/[20:44] captures).
//
//   «ZDRAVO , NESTO INTERESNO KAJ TRI BISERI IMATE ?»   — verb TRAILING
//   «IMATE NESTO INTERESNO KAJ KATOLICKA ?»             — verb LEADING, no «ли»
//
// Both are the SAME question as «ШТО ИМАТЕ ИНТЕРЕСНО КАЈ X?» (the owner's own
// words), and every literal above fixes the WORD ORDER: the what-word first,
// then the verb, then the preposition. A client who says it the other way round
// matched NOTHING, the turn reached the classifier as PROPERTY_DESCRIPTION, and
// three cards were served before the market was known — the [20:44] capture.
//
// What makes it that question is the OPTIONS QUALIFIER (the documented
// discriminator: «што имате ВО X» asks about the place and owes the type, «што
// имате ИНТЕРЕСНО/НЕШТО КАЈ X» asks to see what is on offer), so this arm keys
// on the qualifier + «кај/kaj» + a place tail and does not care which side of
// them the verb stands — or whether the client bothered to type it at all.
// THE QUALIFIER IS THE DISCRIMINATOR, and it is «интересно» — the [10:02]
// recall («ZDRAVO IMAVTE NESTO KAJ CRNOGORSKA AMBASADA ?») is ALSO «нешто …
// кај X», and a bare-нешто arm swallowed it: the turn became the place-stock
// market question instead of the flats standing at that place. So the arm needs
// the interest word («нешто интересно» or «интересно» on its own), and a
// PAST-TENSE have-verb («имавте/imavte/имаше/imase») is vetoed outright — that
// is a client recalling a listing he saw, which the recall lane serves.
const INV_INTEREST_KAJ_RE =
  /(?<![\p{L}])(?:нешто\s+|nesto\s+)?(?:интересно|interesno)[^.!?,\n]{0,24}(?<![\p{L}])(?:кај|kaj)\s+([\p{L}][\p{L} .'-]{2,40})/iu;
const INV_PAST_RECALL_RE = /(?<![\p{L}])(?:имавте|имаше|имав|imavte|imase|imav)(?![\p{L}])/iu;

// THE TYPE-NAMED STOCK ASK — «КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ ?» (the [23:56] TUI
// capture). The family above knows «што … имате во X», «дали/имате ли … во X»
// and «нешто интересно кај X», but every arm fixes a WH-WORD: a client who
// asks with the CATEGORY in the frame («какви/кои куќи имате во Бутел?») matched
// nothing, so the turn reached the place-CONFIRM lane on its trailing «?» and
// the answer was the distance from Бутел to the flat on the table plus «точната
// адреса се открива на денот на посетата» — an address correction to a client
// asking what is in stock there. The category + the have-verb + a place IS the
// stock question in any of these word orders:
//   «какви КУЌИ ИМАТЕ ВО Бутел»        (wh + type + verb + place)
//   «ИМАТЕ ЛИ КУЌИ ВО Бутел» / «Дали имате КУЌИ во Бутел»  (verb + type + place)
//   «Дали има КУЌИ во Бутел»            (impersonal dali + type + place)
// The capture group is the PLACE tail, so `extractInventoryPlace` reads it too
// (the inventory lane remembers the place it was asked about). 2nd-person
// «имате/имаш» only on the verb-led arm, exactly like INV_ASK_PLACE_RE: «има ли
// паркинг во зградата?» is a feature question, not a stock ask.
// THE LOOSE CATEGORY READING, not the form list: clients type the categories
// phonetically («KUKI», «KUKJI», «STANOVI») and the fold cannot always reach a
// ќ, so the form list missed the Latin spellings of the capture's own noun. The
// stems are safe for this slot because the pattern also demands the have-verb
// AND a place tail, and the generic category (имот/соба/простор) is deliberately
// left out — «има ли соба во станот?» is a feature question, not stock.
const INV_TYPE_FORM = looseTypePattern(['house', 'flat', 'garsonjera', 'apartment', 'land', 'business', 'garage']);
const INV_HAVE_2ND = '(?:имаш|имате|имте|imas|imate|imte)';
const INV_HAVE_ANY = '(?:имаш|имате|имаат|има|имам|имте|imas|imate|imaat|ima|imam|imte)';
const INV_PLACE_TAIL = '(?<![\\p{L}\\p{N}])(?:кај|kaj|во|vo|на|na|околу|okolu|около|okolo|близу|blizu)\\s+([\\p{L}][\\p{L} .\'-]{2,40})';
const INV_ASK_TYPE_PLACE_RE = new RegExp(
  '(?:'
  // wh + TYPE … HAVE … place  (the capture's own order)
  + `(?<![\\p{L}\\p{N}])${INV_TYPE_FORM}(?![\\p{L}\\p{N}])[^.?!,\\n]{0,25}?(?<![\\p{L}\\p{N}])${INV_HAVE_ANY}(?![\\p{L}\\p{N}])`
  // HAVE (li) … TYPE … place. The trailing boundary is REQUIRED: without it
  // the raw Latin past-tense recall «IMASE EDEN STAN KAJ VAS» matched «imas» +
  // «e» and became a present inventory ask instead of the recall lane.
  + `|(?<![\\p{L}\\p{N}])${INV_HAVE_2ND}(?![\\p{L}\\p{N}])(?:\\s+(?:ли|li))?[^.?!,\\n]{0,12}?(?<![\\p{L}\\p{N}])${INV_TYPE_FORM}(?![\\p{L}\\p{N}])`
  // дали/имате ли … TYPE … place — the verb-led arm with the question prefix
  + `|(?<![\\p{L}\\p{N}])(?:дали|dali)\\s+(?:${INV_HAVE_2ND}|има|ima)(?![\\p{L}\\p{N}])(?:\\s+(?:ли|li))?[^.?!,\\n]{0,12}?(?<![\\p{L}\\p{N}])${INV_TYPE_FORM}(?![\\p{L}\\p{N}])`
  + ')'
  + `[^.?!,\\n]{0,12}?${INV_PLACE_TAIL}`,
  'iu');

/** The have-verb cluster a client can leave at the END of the sentence
 *  («… KAJ TRI BISERI IMATE ?»). It is grammar, not the place: the tail reader
 *  drops it so the map is asked about «TRI BISERI», never «TRI BISERI IMATE». */
const INV_VERB_TAIL_RE =
  /(?:\s+(?:имате|имаш|има|имам|имте|imate|imas|ima|imam|imte|нудите|нудиш|нуди|нудат|nudite|nudis|nudi|nudat))+\s*$/iu;

/** True when the client asks for the INVENTORY — what is available — as
 *  opposed to advice about where to live. Anchored either on a demonstrative
 *  («во тој реон») or on a feed area the client named («во Аеродром»). */
export const detectInventoryAsk = memoByText(detectInventoryAskImpl);
function detectInventoryAskImpl(text: string): boolean {
  if (INVENTORY_ASK_RE.test(text)) return true;
  const norm = normalizeMc(text);
  if (INVENTORY_ASK_RE.test(norm)) return true;
  // «… КАЈ <place>» — the preposition the family above never had.
  if (INV_ASK_KAJ_RE.test(text) || INV_ASK_KAJ_RE.test(norm)) return true;
  // «DALI / ИМАТЕ ЛИ … <во|на|кај> <place>» — the other two openings of the
  // same question (the [01:45] capture). Tested raw first for the same
  // phonetic-fold reason as the verb above.
  if (INV_ASK_PLACE_RE.test(text) || INV_ASK_PLACE_RE.test(norm)) return true;
  // «КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ?» — the CATEGORY named in the ask (the [23:56]
  // capture). Raw first, then the fold, for the same phonetic reason as above.
  if (INV_ASK_TYPE_PLACE_RE.test(text) || INV_ASK_TYPE_PLACE_RE.test(norm)) return true;
  // The flipped order: «NESTO INTERESNO KAJ X IMATE ?» / «IMATE NESTO … KAJ X ?»
  // (the [08:42]/[20:44] captures) — the same question, the other word order.
  // A past-tense recall keeps its own lane (see INV_PAST_RECALL_RE).
  if (!INV_PAST_RECALL_RE.test(text) && !INV_PAST_RECALL_RE.test(norm)
    && (INV_INTEREST_KAJ_RE.test(text) || INV_INTEREST_KAJ_RE.test(norm))) return true;
  // The FEED AREA that carries the anchor («што имате во Аеродром?»). Both the
  // client's own spelling and the normalised fold are tried: the area table is
  // Cyrillic while the client types Latin, and locMatches is case/stem-based
  // rather than transliterating — testing only the fold missed «Карпош» typed
  // as «KARPOS» (and only the raw missed the reverse).
  // THE VERB IS MATCHED ON THE RAW TEXT FIRST: normalizeMc is PHONETIC, so
  // «STO IMAS» folds to «сто имас» (s→с, not ш) — testing only the fold made
  // every Latin inventory ask invisible, the same reason SEE_OFFERS_RE carries
  // its own Latin arms. The AREA is then checked in both spellings, because the
  // table is Cyrillic while the client types either.
  const verb = INVENTORY_VERB_RE.test(text) || INVENTORY_VERB_RE.test(norm);
  if (!verb) return false;
  if (KNOWN_NEIGHBORHOODS.some(loc => locMatches(text, loc) || locMatches(norm, loc))) return true;
  // A PLACE THE FEED DOES NOT OWN IS STILL THE PLACE HE MEANS (the [02:15]
  // capture): «STO IMATE VO BUNJAKOVEC?» — Буњаковец is a naselba/POI the map
  // knows, not a feed neighbourhood, so the area arm missed it and the turn was
  // answered with the generic greeting. The tail is PLACE-SHAPED and resolved
  // against the map by the caller; a grammar/demonstrative tail is not a place.
  return extractInventoryPlace(text) !== undefined;
}

/** «СО КАКВА КВАДРАТУРА ИМА?» — the SIZES of the stock, asked without naming a
 *  property (the [12:02] live capture). After a zero-match the client followed
 *  «што имате во Центар?» with this, asking what square footage exists at all;
 *  the funnel repeated the same absence sentence because no lane read the
 *  question. It is an INVENTORY question on the size axis, not a property's
 *  spec: the caller only consults it where nothing is on the table, so a
 *  question about the card in hand (which carries its own м²) keeps its lane.
 *
 *  Grammar: a size QUESTION-WORD (каква/каков/какви/која/кој/колку,
 *  so/kakva/…/kolku) beside a size NOUN (квадратура/површина/големина/
 *  квадрати/квадратни метри, kvadratura/povrsina/golemina/kvadrati/m²), in
 *  either order — the client may write «каква е квадратурата» as easily as
 *  «со каква квадратура има». Raw and normalised (the Latin clients type is
 *  not the fold's spelling). */
const STOCK_SIZE_WORD_L = '(?:какв[аио]|каков|какви|која|кој|кое|колку|so|kakv[aoi]?|kakov|kakvi|koja|koj|koe|kolku)';
const STOCK_SIZE_NOUN_L = '(?:квадратура|квадратури|површина|површини|големина|големини|квадрати|квадратни\\s+метри|м2|m2|kvadratura|kvadraturi|povrsina|povrsini|golemina|golemini|kvadrati|kvadratni\\s+metri)';
const STOCK_SIZE_ASK_RE = new RegExp(
  '(?<![\\p{L}])(?:' + STOCK_SIZE_WORD_L + '\\s+(?:е\\s+|e\\s+)?' + STOCK_SIZE_NOUN_L
  // noun first: «квадратурата има?» — the HAVE verb, never the copula (a
  // STATEMENT like «квадратурата е 60» is a fact, not a question).
  + '|' + STOCK_SIZE_NOUN_L + '\\p{L}*\\s+(?:има|imate|имате|imas|имаш))', 'iu');

export function detectStockSizeAsk(text: string): boolean {
  return STOCK_SIZE_ASK_RE.test(text) || STOCK_SIZE_ASK_RE.test(normalizeMc(text));
}

// THE PLACE AN INVENTORY ASK NAMES, when it is not a feed area. The have-verb
// family's tail after «во/на» — «STO IMATE (POVOLNO) VO BUNJAKOVEC». Shape
// only: letters, ≤40 chars, no digits; a DEMONSTRATIVE tail («во тој реон») is
// not a place name (the area arm already owns that shape), and the offer/grammar
// words that follow «во» in ordinary speech («во понуда», «во моментов»,
// «во Скопје») are refused here so a browse never becomes a place.
// THE PREPOSITION MUST START A WORD (the [23:34] capture): without the
// lookbehind, «во/на/…» could bind the TAIL of the place's own first word —
// «VOENA BOLNICA» ends «VO»+«ENA»/«NA», so the tail «na» matched the
// preposition and the capture began at «BOLNICA». The client's identity word
// («воена») was silently dropped, the funnel searched a bare class noun, and
// «ВОЕНА БОЛНИЦА» resolved to «Болница за зависности» — a different hospital
// on the other side of town. Every arm below carries the same guard.
const INV_PREP_BOUNDARY = '(?<![\\p{L}])';
const INVENTORY_PLACE_RE = new RegExp(
  '(?:што|sto)\\s+' + INV_PRE_VERB_GAP + '(?:имаш|имате|има|imas|imate)\\s+' + INV_GAP
  + '\\s*' + INV_PREP_BOUNDARY
  + '(?:во|vo|на|na|околу|okolu|около|okolo|близу|blizu)\\s+([\\p{L}][\\p{L} .\'-]{2,40})', 'iu');
const INVENTORY_PLACE_STOP = new Set([
  'понуда', 'понуди', 'ponuda', 'продажба', 'prodazba', 'изнајмување', 'iznajmuvanje',
  'кирија', 'kirija', 'градот', 'gradot', 'моментов', 'momentov', 'момент', 'moment',
  'лагер', 'lager', 'залиха', 'zaliha', 'скопје', 'skopje', 'град', 'grad', 'цело', 'celo',
  'близина', 'blizina', 'тој', 'toj', 'овој', 'ovoj', 'тоа', 'toa', 'таа', 'taa', 'тие', 'tie', 'таму', 'tamu',
  // A PRONOUN IS NOT A PLACE (the «кај» arm): «што имате кај вас?» asks about
  // the AGENCY, not a location — the ask stands, its tail does not.
  'вас', 'vas', 'нас', 'nas', 'себе', 'sebe', 'мене', 'mene',
]);

/** The place an inventory ask names («… VO BUNJAKOVEC» → «BUNJAKOVEC»), or
 *  undefined. Shape only — the caller resolves it against the offline map. */
export function extractInventoryPlace(text: string): string | undefined {
  const m = text.match(INVENTORY_PLACE_RE) ?? text.match(INV_PLACE_KAJ_RE)
    ?? text.match(INV_ASK_PLACE_RE) ?? text.match(INV_INTEREST_KAJ_RE)
    ?? text.match(INV_ASK_TYPE_PLACE_RE) ?? text.match(INV_PLACE_FIRST_RE);
  if (!m) return undefined;
  // A trailing have-verb is grammar the tail reader walked into («… KAJ TRI
  // BISERI IMATE ?») — drop it before the stop-word/clean-tail checks, or the
  // map is asked for a place called «TRI BISERI IMATE» and misses. Every arm
  // shares this trim, so no opening can hand the map a verb as a place.
  const tail = m[1].replace(/[?!,.:;]+$/u, '').trim().replace(INV_VERB_TAIL_RE, '').trim();
  const words = tail.split(/\s+/).filter(Boolean);
  // ANY stop word disqualifies the tail — «во тој реон» leaves «реон» after the
  // demonstrative is dropped, and that is the AREA arm's shape, not a place
  // name. Only a clean, purely nominal tail is a candidate.
  if (words.some(w => INVENTORY_PLACE_STOP.has(w.toLowerCase()))) return undefined;
  const place = words.join(' ');
  if (place.length < 3 || /\d/.test(place)) return undefined;
  return place;
}

// THE PROPERTY TYPE WORD — every category the feed sells, not only стан: the
// inventory ask is answered by asking WHAT he wants before anything is served
// (the [02:15] capture), and each type then gets its OWN characteristics
// questions (спални + цена for стан/куќа, м² + цена for дуќан/плац).
const PROPERTY_TYPE_WORD_RE = new RegExp(
  looseTypePattern(['house', 'flat', 'garsonjera', 'apartment', 'land', 'business', 'garage']), 'iu');

// THE FLAT WORD — the one category with no flag of its own. `house`/`business`/
// `plac` carry booleans; a flat carried NOTHING, so a funnel that did not know
// the type guessed it by default and asked about an apartment the client never
// named (the [04:17] capture). Recording the flat is what lets an unknown type
// be ASKED instead of assumed.
//
// The trailing guard is the point: `стан\p{L}*` (the loose type-word regex
// above) matches «станбена површина» — the most common word in this feed — and
// «стандард». Only a real surface form is a flat: стан/станот/стана/станови/
// становите/станче, апартман + inflections, гарсоњера (a studio IS a flat).
// THE PLURAL THE CLIENTS ACTUALLY TYPE (the [20:39] capture «STANCE SAKAM DA
// ZEMAM»): the standard plural is «станови», but the field writes «stance» /
// «stancevi» — and the type-word regex above accepted it while this one did
// not, so the flat flag stayed unarmed. The discovery funnel then could not
// see that the type was KNOWN: it served a pair before asking the category's
// own questions (the exact order the owner fixed). A plural of «стан» is a
// flat the same way the singular is, so the endings carry it.
const FLAT_WORD_RE = new RegExp(typeFormPattern(['flat', 'garsonjera', 'apartment']), 'iu');
// `stn` is the client's own shorthand for стан ("STN MI TREBA", the [00:34] capture);
// the boundary guards keep it from matching inside a longer word.
// The shared FORM list carries the Latin spellings itself, so one matcher
// covers both scripts (the old pair existed only because the lists were local).
const FLAT_WORD_LATIN_RE = FLAT_WORD_RE;

// Re-export: the negated-category stripper lives in the shared property lexicon
// (so the V1 class grammar and every deterministic reader use the SAME rule).
export { stripNegatedCategoryWords };

/** True when the message names a FLAT (стан/апартман/гарсоњера). A flat is a
 *  real category — it just has no flag, so the discovery funnel reads it here. */
export function detectFlat(text: string): boolean {
  // The negated span is stripped first: «SAKAM DUKJAN , NE STAN» names a flat
  // only as the thing being REFUSED (the [19:07] capture).
  const clean = stripNegatedCategoryWords(text);
  const norm = normalizeMc(clean);
  return FLAT_WORD_RE.test(clean) || FLAT_WORD_RE.test(norm)
    || FLAT_WORD_LATIN_RE.test(clean) || FLAT_WORD_LATIN_RE.test(norm);
}

// ── EITHER RESIDENTIAL TYPE ──────────────────────────────────────────────────
// THE CATEGORY ANSWER IS OFTEN THE WHOLE FAMILY (the [23:47]–[23:51] capture):
//   [23:49] ЗА ЖИВЕЕЊЕ МИ Е          → he will LIVE there
//   [23:50] СТАН ИЛИ КУЌА …          → a flat OR a house will do
// both answered «which type?» with «a home», and the funnel heard `flat` (the
// flat word, or nothing), so it asked «колку спални соби…» and then served
// apartments only — a house at 250 € in the same neighbourhood never appeared.
// LIVING IS THE LABEL: a place to live is not a дуќан and not a плац, and it
// cannot be narrowed to стан without the client saying so.
// The living words are clause-anchored («за живеење», «да живеам», «за дом»,
// «живеалиште»), so «каде живееш?» (a question about Lina) and «живот» never arm
// a category; the union words need BOTH category nouns, un-negated, in one
// message — «NE KUKJA, STAN» is a correction, not a union.
const RESIDENTIAL_LIVING_RE = /(?<![\p{L}])(?:за\s+живеењ\p{L}*|живеењ\p{L}*|живеалишт\p{L}*|да\s+живеам\p{L}*|да\s+живеем\p{L}*|за\s+живот\p{L}*|za\s+ziveenj\p{L}*|ziveenj\p{L}*|zivealist\p{L}*|da\s+ziveam\p{L}*|da\s+ziveeme?\p{L}*|za\s+zhivot\p{L}*)(?![\p{L}])/iu;

// THE EITHER/OR CONNECTIVE and the room adjective, for the union read below
// («стан или куќа», «dvosoben ili kukja»).
const FLAT_UNION_RE = /(?<![\p{L}])(?:или|ili)(?![\p{L}])/iu;
const ROOM_ADJECTIVE_RE = /(?:soben|собен)/iu;

/** True when the client means «a place to LIVE» — flats and houses alike —
 *  without pinning one: either a living clause («за живеење», «да живеам»), or
 *  BOTH station and house words in one un-negated message («стан или куќа»). */
export const detectResidentialNeed = memoByText(detectResidentialNeedImpl);
function detectResidentialNeedImpl(text: string): boolean {
  // A CORRECTION IS NEVER A UNION: «NE GARSONJERI I KUKJI» names the types in
  // order to REFUSE them, and reading the two nouns as "either will do" armed
  // the residential pool (then the house correction was lost). The negated-span
  // reader owns that message, exactly as it does for detectHouse/detectFlat.
  if (detectNegatedType(text)) return false;
  // A RECOLLECTION OF OLD LISTINGS IS TWO LISTINGS, not a wish for either: the
  // market-memory lane splits «гарсоњера … или куќа …» into its own halves and
  // merges their categories, so the union read here would erase the second
  // half's house/price (the [22:26] recall split).
  if (detectSeenListingRecall(text)) return false;
  const clean = stripNegatedCategoryWords(text);
  const norm = normalizeMc(clean);
  if (RESIDENTIAL_LIVING_RE.test(clean) || RESIDENTIAL_LIVING_RE.test(norm)) return true;
  // The union: both words survive the negation strip. HOUSE_RE/APARTMENT_RE are
  // the same readers detectHouse uses, so the scripts agree by construction.
  const house = HOUSE_RE.test(clean) || HOUSE_RE.test(norm);
  let flat = FLAT_WORD_RE.test(clean) || FLAT_WORD_RE.test(norm)
    || FLAT_WORD_LATIN_RE.test(clean) || FLAT_WORD_LATIN_RE.test(norm);
  // THE ROOM ADJECTIVE IS THE FLAT SIDE (the V16K11 capture): «DVOSOBEN ILI
  // KUKJA MOZE DO 300 EVRA» is the client's either/or — a two-room FLAT or a
  // house. «двособен» is a room count, not a type noun, so only the house
  // survived and the pool became houses-only: he was offered the one house in
  // stock and then asked «stance nema?», because the flat he had named first
  // was never served. The adjective counts ONLY with the либо connective —
  // «dvosoбna kukja» is a house, and it must not arm the flat side.
  if (!flat && house && FLAT_UNION_RE.test(clean) && ROOM_ADJECTIVE_RE.test(clean)) flat = true;
  return house && flat;
}

// THE ROOM/SPEC WORD A CLIENT APPENDS TO A PLACE (the [22:17] capture): «ГЛЕДАВ
// ЕДЕН СТАН … КАЈ СЈО ТРОСОБЕН» names the place AND the flat in one breath, and
// the extractor's greedy tail carried both («СЈО ТРОСОБЕН»). «трисобен» is not a
// property CATEGORY (it is a room count), so detectPropertyTypeWord cannot see
// it — the «соб» stem plus the room vocabulary does.
// The ROOM-COUNT ADJECTIVE carries its number in front («три-собен»,
// «дво-soben», «едно-собен»), so the stem is matched INSIDE the word — a
// word-boundary lookbehind would refuse every real spelling.
const PROPERTY_SPEC_TAIL_RE =
  /(?:\p{L}*(?:soben|собен)\p{L}*|(?<![\p{L}])(?:soba|соба|sobi|соби|spalna|спална|spalni|спални|kvm|квм|m2|м2|м²)(?![\p{L}]))/iu;

/** The client's phrase with the PROPERTY SPEC he appended taken off the end:
 *  «СЈО ТРОСОБЕН» → «СЈО», «БУЊАКОВЕЦ ДВОСОБЕН СТАН» → «БУЊАКОВЕЦ». The place
 *  is what the client navigates by; the flat is what he wants there. Undefined
 *  when the tail carries nothing to strip (so no caller churns a lookup), and
 *  never strips the only word (a bare «СТАН» is still a type answer, read by its
 *  own lane). */
export function stripTrailingPropertySpec(text: string): string | undefined {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return undefined;
  let n = words.length;
  while (n > 1) {
    const last = words[n - 1]!;
    if (!detectPropertyTypeWord(last) && !PROPERTY_SPEC_TAIL_RE.test(last)) break;
    n--;
  }
  return n === words.length ? undefined : words.slice(0, n).join(' ');
}

/** True when the message NAMES a property type (any of the feed's categories). */
export function detectPropertyTypeWord(text: string): boolean {
  return PROPERTY_TYPE_WORD_RE.test(text) || PROPERTY_TYPE_WORD_RE.test(normalizeMc(text));
}

/** True when the client asks to see current offers mid-collection. */
export function detectSeeOffers(text: string): boolean {
  return SEE_OFFERS_RE.test(text) || detectInventoryAsk(text);
}

/** A stock-at-a-place ask that also asks to SEE OPTIONS («што имате интересно
 *  кај X», «имате ли нешто кај X»). The plain inventory ask waits for the type
 *  (the [02:15] contract); this one is a show-me ask and is served from the rows
 *  near the place — the [01:45] capture, where the same sentence in two
 *  openings got two different answers. */
export function detectInventoryOptionsAsk(text: string): boolean {
  if (!detectInventoryAsk(text)) return false;
  const norm = normalizeMc(text);
  return INV_OPTIONS_QUALIFIER_RE.test(text) || INV_OPTIONS_QUALIFIER_RE.test(norm);
}

// [17:14] The SMALLER-SIZE INTENT family: "NESTO POMALO / нешто помало"
// (and the whole small-adjective family below) means the units shown were
// TOO BIG — "smaller" could be a GARSONJERA or a small 1-BEDROOM flat, so
// the bedrooms slot alone must not decide the answer. The handler resolves
// the ambiguity with the bedrooms ask (bank-backed, budget already stored)
// instead of presenting a guess.
//
// GRAMMAR-BASED (owner enrichment spec): Macedonian adjectives decline, so
// fixed words miss the family. Each adjective is matched as STEM + optional
// endings, all Latin-transliterated twins included:
//   мал-:  мал, мала, мало, мали, малиот, малата, малото, малите,
//          помал, помала, помало, помали, помалиот … (comparative по-),
//          најмал, најмала … (superlative нај-), малецок/малечок (diminutive)
//  uga-:  малку > малечок is ALSO the diminutive of малку-quantity — excluded:
//          "малку" alone is a QUANTITY answer ("малку повеќе" = a bit more),
//          never a size intent, so the bare quantity word is NOT in the set.
//   Two false-positive classes are vetoed structurally:
//   (1) PRICE/RENT asks — "помала цена", "маља кирија", "најмал буџет": the
//       small word modifying цена/кирија/сумa/бyzhet is about MONEY, not the
//       unit; those turns belong to the cheaper/see-offers lanes.
//   (2) The copula-question shape "али е мал?" stays caught only with an
//       object noun — a bare "dali e mal?" with no property noun is a
//       different question and must not flip the funnel.
// The see-offers regex arm matches the full "pomalo nesto" PAIR; this
// detector adds the whole FAMILY as bare tokens (boundary-guarded so a stem
// inside another word never matches). "POMALO NESTO" hits BOTH detectors —
// ordering in the handler decides which lane owns it.
// ENGINE-BUILT ([22:55]→now): the family regex is GENERATED by the morphology
// engine (src/llm/morphology.ts) — adjective grid for мал + the компакт/мини
// stems, one-off irregulars appended, every Cyrillic form auto-transliterated
// (ш→š/sh/s). The hand-spelled version this replaces missed forms exactly the
// way the original hand lists did ("kompakten", "minimalno"); the engine
// closes that class: a new family member is ONE stem, not a regex edit.
const SMALL_SIZE_RE: RegExp = (() => {
  const forms = [
    // Bare-stem grid (gender/number/definite + по-/нај-) — the v2 generator.
    ...adjectiveFormsV2('мал'),
    // Diminutive rungs (малечок masc / малечко neuter / малечка fem; the
    // client spelling "malecko" rides the ч→c transliteration of малечко).
    'малечок', 'малечко', 'малечка', 'малечки', 'малецок',
    // -ен adjectives: the ORIGINAL engine (palatalization + -на/-но/-ни
    // endings + definite forms) owns these — expandAdjective('компактен')
    // yields компактна/компактно/компактни + definite grid.
    ...expandAdjective('компактен'),
    ...expandAdjective('минимален'),
    'мини', 'минимум', 'mini', 'minimum',
  ];
  return formsRegex(forms);
})();

/** Veto: the small word modifies MONEY (цена/сена/кирија/сумa/буџет/евра) —
 *  a price ask, not a unit-size ask. Two directions:
 *  - ADJ+NOUN (tight): "помала цена", "najmala cena?", "kompaktna kirija" —
 *    the adjective DIRECTLY modifies the money noun (one space apart).
 *  - NOUN+…+ADJ (loose, no digits): "цената да е помала", "kirija mala" —
 *    a pure price COMMENT. Skipped when an OBJECT noun is present
 *    ("do 300 evra, nesto pomalo" is a size ask with a budget, not a price
 *    comment; digits are excluded from the gap so a budget number never
 *    bridges money→small). */
const SMALL_MONEY_RE = (() => {
  const small =
    '(?:(?:na[jј]?|po)?(?:mal(?:[aeio]|iot|ata|oto|ite|ečok|ecko)?|маль?(?:[аои]|иот|ата|ото|ите|ецок|ечок)?)' +
    '|(?:kompakt|компакт|mini|мин)\\p{L}*)';
  const money =
    '(?:цен\\p{L}*|cen\\p{L}*|кириј\\p{L}*|kirij\\p{L}*|сум\\p{L}*|sum\\p{L}*' +
    '|буџет|bud[zž]?et\\p{L}*|износ|iznos|evra|евра|денари|denari)';
  const moneyNoun = new RegExp(small + '\\s*' + money, 'iu');
  const moneyFirst = new RegExp(money + '[^.!?\\d\\n]{0,16}' + small, 'iu');
  // The FUZZY size arm (detectPomaloAsk's typo second chance) reads words the
  // stems above cannot describe — an inverted "polmalo/polmala". Same two
  // directions, same windows, so a PRICE ask with the same slip stays money
  // ("polmala cena" is a cheaper ask, never a smaller unit).
  const slipped = '(?:polmal|полмал)\\p{L}*';
  const slippedNoun = new RegExp(slipped + '\\s*' + money, 'iu');
  const slippedFirst = new RegExp(money + '[^.!?\\d\\n]{0,16}' + slipped, 'iu');
  return { moneyNoun, moneyFirst, slippedNoun, slippedFirst };
})();
const SMALL_OBJECT_NOUN_RE = /(?:стан|stan|куќ|kukj|kuc?j|нешто|nesto|нesto|простор|prostor|соба|soba|имот|imot|дуплекс|duplex)/iu;

function smallWordIsMoneyModifier(text: string): boolean {
  const { moneyNoun, moneyFirst, slippedNoun, slippedFirst } = SMALL_MONEY_RE;
  if (moneyNoun.test(text) || slippedNoun.test(text)) return true;
  if ((moneyFirst.test(text) || slippedFirst.test(text)) && !SMALL_OBJECT_NOUN_RE.test(text)) return true;
  return false;
}

/** True when the client asks for something SMALLER than what was shown —
 *  the whole мал/компакт/мини family, comparative and superlative included,
 *  money-modifier and bare-quantity false positives excluded. */
export const detectPomaloAsk = memoByText(detectPomaloAskImpl);
function detectPomaloAskImpl(text: string): boolean {
  // TYPO SECOND CHANCE (the [11:28] capture): "nesto POLMALO" — the adjective's
  // last two letters inverted — matches none of the generated forms, and Lina
  // re-asked the discovery question the client had just ignored, while a
  // correctly spelled "nesto pomalo" moves the funnel on to the bedrooms ask.
  // Same edit-distance rule as every other detector (посета→опсета is ONE
  // edit); the money veto below covers the slipped price ask the same way.
  if (!SMALL_SIZE_RE.test(text)
    && !fuzzyHasToken(text, ['помало', 'помала', 'помали', 'помалечко', 'компактно'])) return false;
  if (smallWordIsMoneyModifier(text)) return false;
  return true;
}

// THE PER-M² METRIC PHRASE (the [00:12] Kisela Voda capture). Same shape as
// infoAnswer's PER_SQM_RE: money word + mandatory preposition + unit —
// "takva cena za kvadrat", "pomala cena po m2", "евра за м²". The preposition
// is what separates a RATE from a bare size fact ("90 м²" is a measurement,
// never a rate anchor).
const PER_M2_RATE_RE =
  /(?:цен\p{L}*|cen\p{L}*|евр\p{L}*|evr\p{L}*|кириј\p{L}*|kirij\p{L}*|чини|chini)\s*(?:за|za|по|po|na)\s*(?:квадрат\p{L}*|kvadrat\p{L}*|м²|м2|m2|кв\.?\s*м)/iu;

/** SMALLER-BY-RATE: the client keeps the €/м² RATE he just heard and asks for
 *  a SMALLER unit — "pomalo mi treba so takva cena za kvadrat", "rekov takva
 *  cena za kvadrat ama pomal". This is a SEARCH intent, neither a comment on
 *  the shown flat nor a cheaper-TOTAL ask: smallWordIsMoneyModifier rightly
 *  vetoes adjacent money ("pomala cena" stays in the price lanes), but here
 *  the money noun stands INSIDE the per-м² metric phrase — it is a rate
 *  anchor, not a budget. Without this detector the INFO block's pricePerSqm
 *  facet re-renders the same flat's rate forever and the pomalo bedrooms-ask
 *  wrongly re-opens a question the client already priced. */
/** SMALLER-DIRECTION OFFER ASK — «помало нешто», «nesto pomalo», «pomali»:
 *  a SIZE answer in RELATIVE form. The serve gate asks the size and the price
 *  before a pair (the operator's 2026-11-13 rule), so a turn that states the
 *  direction itself is not owed the м² question: the pool is ranked smallest
 *  first and served (tests/stuck.test.ts pins «помало нешто» → 35 м² before
 *  55 м² under a stated budget). */
export function detectSmallerOfferAsk(text: string): boolean {
  return /(?<![\p{L}])(?:помало|помала|помали|помалечко|pomalo|pomala|pomali)(?![\p{L}])/iu.test(text);
}

export function detectSmallerPerM2Ask(text: string): boolean {
  if (!PER_M2_RATE_RE.test(text)) return false;
  if (SMALL_SIZE_RE.test(text)) return true;
  return fuzzyHasToken(text, ['помало', 'помала', 'помали', 'помалечко', 'pomalo', 'pomala', 'pomali']);
}

/** TOO-BIG COMPLAINT about the flat on the table — the head of the [00:12]
 *  burst: "GOLEM MI E NEKAKO". The INFO block reads it as a size QUESTION
 *  and re-renders the measurements; the honest next thing is the size-down
 *  ladder (smaller units under the anchored flat, closest м² first).
 *  Morphology exclusions (every lookbehind char is a letter): po- / наj- /
 *  з- turn "голем" into a WISH FOR BIGGER ("nesto pogolem") or a raise verb
 *  ("зголемете го лимитот"), and -ина makes it a size QUESTION — each is
 *  held out by the negated lookbehind / lookahead around the stem. A bare
 *  "golem" never fires here — the LANE gates it to a bound property, a
 *  non-question message and non-fee traffic. */
const GOLEM_WORD_RE =
  // The lookahead uses explicit Cyrillic+Latin letter code ranges (U+0400–
  // U+04FF, A–Z a–z) — script property classes (\p{Latin}) are outside this
  // project's tsc regex vocabulary (TS1529), binary \p{L} would read the
  // lookbehind's own punctuation as a letter-tail.
  /(?<![poPoзZzjJ])(?:големи?|голем[ао]|golemi?|golema|golemo)(?![A-Za-z\u0400-\u04FF])/iu;

export function detectGolemComplaint(text: string): boolean {
  if (!GOLEM_WORD_RE.test(text)) return false;
  return true;
}

// Availability question about a KNOWN property: "дали е сеуште достапен?",
// "dali e seuste dostapen?", "дали го имате уште?", "дали е продаден?",
// "сеуште ли е на продажба?". The client saw the ad on the website and knows
// the details — Lina must NOT re-describe the property; she answers the
// availability ack (bank-backed), asks the fee, and only after the fee is
// agreed starts the owner ping-pong (availability + price are the owner's
// truth). Latin + Cyrillic. "дали е достапен 82?" is included — the number
// supplies the propertyId and the same availability funnel fires.
// Present-reflexive branch at the tail: се издава/изнајмува/продава ± уште,
// object-first — “DALI 79 SE IZDAVA USTE ?” (21:09) must hit the availability
// funnel, not the property card.
// Sweep availability 24:09 — companion classes the main regex lacks:
// (1) TAKEN: заземен/зauze(na)/zafaten ± dali/uste; (2) GONE: отиде/otide,
// издавате/издадовте, продадовте, зема/зем, нудите (2nd-plural offers);
// (3) STANDING: стои/стој ("огласот уште ли стои?"), важи ("огласо уште
// важи?" — the ad still counts); (4) "на располагање" (na raspolaganje).
const AVAILABILITY_RE2 = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:дали[^.!?\\n]{0,40}|uste\\s+|use\\s+)?' +
  '(?:(?:з|z)(?:а|a)(?:у|u)(?:з|z)(?:е|e)(?:м|m)[аa]?\\p{L}*|zafat\\p{L}*|зafat\\p{L}*)' +
  '|(?:(?:издават|издадовт|izdavaт?|izdadovt|prodadovt|izdavate|izdavaтe|prodavate|zemate?|земат?|нӱудите?|нудите?|nudite?|издад[аo]вте)[^.!?,\\n]{0,24}\\?)' +
  '|(?:отиде|otide)[^!?,\\n]{0,20}(?:стан|куќ|имот|stan|kukj?|imot|oglas)?[^!?,\\n]{0,20}\\?' +
  '|(?:(?:ст|st)(?:о|o)(?:и|i)\\p{L}*)[^.!?,\\n]{0,24}(?:оглас|понуд|стан|куќ|имот|oglas|ponud|stan|kukj?|imot)[^.!?,\\n]{0,16}\\?' +
  '|(?:оглас\\p{L}*|ponud\\p{L}*)[^.!?,\\n]{0,16}(?:уште|uste|uste)[^.!?,\\n]{0,12}(?:важи|vazi|стои|stoi)' +
  '|(?:на\s+располагање|na\s+raspolaganje)', 'iu');

// Sweep availability 24:09 round 2 — Cyrillic-canonical companion
// (matchesBoth folds Latin via normalizeMc). The legacy AVAILABILITY_RE2
// above carries dead mixed-script branches (з-а-у-з-е-м letter soup can
// never match заземен; 'зafat'/'izdavaт' mix scripts and die); the classes
// below are the working, canonical forms:
//   (1) TAKEN stems зазем/зауз/зафат ("дали е заземен станот?",
//       "dali e uste zauze?" → заузе, "zauze e ili moe?", "zafaten li e?");
//   (2) GONE/rented-out verbs + short tail + "?" ("се издаде ли веќе станот?",
//       "Дали го издадовте веќе?", "продадовте ли?", "ги нудите уште?");
//   (3) GONE-particle отиде + "?" ("да не е отиден станот?");
//   (4) STANDING стои/стој + property noun + "?" ("стој ли уште понудата?",
//       "заузена е куќата или уште стои?");
//   (5) ad still VALID: оглас/понуда + уште + важи/стои;
//   (6) "на располагање" ("Dali e uste na raspolaganje?").
const AVAILABILITY_RE3 = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:зазем|зауз|зафат)\\p{L}*'
  // NOTE (the [09:25] transcript): the земат/нудите arm here is the one that
  // matched "зематр провизија за посета?" (zematr = земат + r-typo). The
  // FEE-context veto at the top of detectAvailabilityAsk now guards it —
  // do NOT widen the arm; tighten it if it over-fires again.
  + '|(?:(?:издад|издават|издавате|продадов|земат|земате|нудите)\\p{L}*)[^.!?,\\n]{0,24}\\?'
  + '|(?:отиде|otide)[^!?,\\n]{0,20}\\?'
  + '|(?<![\\p{L}\\p{N}])(?:стои|стој)[^.!?,\\n]{0,24}(?:огла|понуд|стан|куќ|имот)[^.!?,\\n]{0,16}\\?'
  + '|(?:огла\\p{L}*|понуд\\p{L}*)[^.!?,\\n]{0,16}(?:уште|усте)[^.!?,\\n]{0,12}(?:важи|стои)'
  + '|на\\s+располагање', 'iu');

const AVAILABILITY_ASK_RE =
  /(дали[^.!?\n]{0,40}(?:достапен|достапна|достапно|остапен|остапна|слободен|слободна|слободно|слободна|слободно|продаден|продадена|издаден|издадена|на продажба|на prodazba|постои|го имате уште|ја имате уште)|достапен\s+ли\s+е|достапна\s+ли\s+е|слободен\s+ли\s+е|слободна\s+ли\s+е|продаден\s+ли\s+е|издаден\s+ли\s+е|сеуште\s+(?:ли\s+)?(?:е\s+)?(?:достапен|достапна|слободен|на продажба)|(?:е|е\s+ли)\s+(?:слободен|слободна|слободно|достапен|достапна|достапно)|(?:го|ја)\s+имате\s+(?:ли\s+)?(?:уште|сеуште)|(?:уште|сеуште)\s+(?:ли\s+)?(?:го|ја)\s+имате|(?:go|ja)\s+imate\s+(?:li\s+)?(?:uste|seuste)|(?:uste|seuste)\s+(?:li\s+)?(?:go|ja)\s+imate|daa?[il][il][^.!?\n]{0,40}(?:dostapen|dostapna|dostapno|ostapen|ostapna|sloboden|slobodna|slobodno|prodaden|prodadena|izdaden|izdadena|na prodazba|postoi|go imate uste|ja imate uste|za prodavanje|za prodazba|na prodazba|se prodava|prodavate|prodava li)|dostapen\s+li\s+e|dostapna\s+li\s+e|sloboden\s+li\s+e|slobodna\s+li\s+e|prodaden\s+li\s+e|izdaden\s+li\s+e|seuste\s+(?:li\s+)?(?:e\s+)?(?:dostapen|dostapna|sloboden|na prodazba)|(?:e|e\s+li)\s+(?:sloboden|slobodna|slobodno|dostapen|dostapna|dostapno))|(?:се|se|дали[^.!?\n]{0,30}|dale[^.!?\n]{0,30})\s*(?:уште\s+|uste\s+)?(?:издава|изнајмува|продава|izdava|iznajmuva|prodava)(?:\s+ли|\s+li|\s+уште|\s+uste)?(?:\s+(?:се|se))?|(?:издава|изнајмува|продава|izdava|iznajmuva|prodava)\s+(?:ли|li)(?:\s+(?:се|se))?|остапен\s+ли\s+е|остапна\s+ли\s+е|ostapen\s+li\s+e|ostapna\s+li\s+e|на\s+продажба\s+ли\s+е|се\s+продава\s+ли|продава\s+ли\s+е|на\s+prodazba\s+li\s+e|se\s+prodava\s+li|prodava\s+li\s+e|za\s+prodazba\s+li\s+e/iu;

// Morphology-generated availability forms — catches inflected variants
// the main regex doesn't enumerate (достапниот, продадена, продавање, ...).
// Boundary guards (?<![\p{L}\p{N}]) on every anchored word: JS \b is
// ASCII-only, and unguarded "е"/"го"/"ја" matched SUBSTRINGS — "kadе има"
// (the е from каде) fired the copula branch on the innocent "kade ima
// parkiranje" (the 22:05 "DOBRA LOKACIJA IMA" bug family).
const _morphAlt = toRegexAlt(AVAILABILITY_LEXICON);
const _mB = '(?<![\\p{L}\\p{N}])'; // Unicode left boundary
const AVAILABILITY_MORPH_RE = new RegExp(
  // "дали е достапниот?" — dali + filler + morphology form
  '(?:' + _mB + 'дали[^.!?\\n]{0,40}' + _mB + '(?:' + _morphAlt + '))'
  // "е достапниот ли?" — standalone "е X" or "е X ли"
  + '|' + _mB + '(?:е|е\\s+ли)\\s+(?:' + _morphAlt + ')'
  // "го имате достапниот?" — "го/ја + word + (ли +) form"
  + '|' + _mB + '(?:го|ја)' + _mB + '\\s+' + _mB + '\\w+' + _mB + '(?:\\s+' + _mB + 'ли' + _mB + ')?\\s+(?:' + _morphAlt + ')',
  'iu',
);

// Grammar-built slot regex — catches reversed word orders the hand-written
// AVAILABILITY_ASK_RE misses ("уште ли го имате?", "го уште имате?").
const _availSlotsRe = buildAvailabilitySlots();

// Charge-verb + money-noun co-occurrence — "ZEMATE PARI ZA POSETA?" (the
// [09:05] transcript), "наплаќате такса?", "парите ги земате?" — always a FEE
// question, never an availability read (the земат arm of AVAILABILITY_RE3
// reads "земате…?" as "do you still offer?"). Unicode-boundary guarded both
// sides; Latin + Cyrillic surface forms listed explicitly (file convention).
const CHARGE_MONEY_RE = new RegExp(
  _mB + '(?:земате|земат|зема|zemate|zemat|zema|наплаќате|наплаќа|naplakjate|naplakate|naplakja|наплатувате|наплатув|naplatuvate|naplatuv|платите|платат|platite|platat|плаќате|плаќа|plakjate|plakja)'
  + '[^.!?\\n]{0,30}' + _mB + '(?:пар[аие]|par[aei]|накнад|naknad|такс[ауи]|taks[au]|надомест|nadomest|символичн|simbolichn)'
  + '|' + _mB + '(?:пар[аие]|par[aei]|накнад|naknad|такс[ауи]|taks[au])[^.!?\\n]{0,30}' + _mB + '(?:зем[аат]|zem[аа]t|напла[ќк]|naplakj?|наплат|naplat|плат|plat)',
  'iu');

/** A PLURAL availability ask («ДАЛИ СЕ СЛОБОДНИ?», «ГИ ПРОВЕРИ ДВАТА», «СÈ УШТЕ
 *  СЕ ДОСТАПНИ?»): the client asks about the PAIR (or the batch) he was just
 *  shown, so every flat on the table must be answered — one ack for one flat
 *  left the other unaddressed and the client had to type «А 42?». */
export function detectAvailabilityPlural(text: string): boolean {
  if (!detectAvailabilityAsk(text)) return false;
  // TWO NAMED FLATS ARE A PLURAL BY CONSTRUCTION (the [16:11] capture):
  // «САКАМ ДА КУПАМ ТРОСОБЕН СТАН. ДАЛИ 84 И 82 СЕ УШТЕ НА ПРОДАЖБА ?» names
  // both flats and asks ONE availability question about them — no «двата/сите»
  // word and no clitic, so this reader declined and the single-flat ack answered
  // for 84 alone («станот е достапен веднаш … дали да го контактирам
  // сопственикот»): 82 was never answered and its viewing never arranged. Two
  // Евидентен numbers in one sentence IS the plural, and the number grammar is
  // the shared reader (ebNumber.ts), so a price, an area, a floor or a clock
  // still counts as nothing.
  if (ebNumbersInText(text).length >= 2) return true;
  return /(?<![\p{L}])(?:gi|ги|site|сите|dvata|двата|dvete|двете|ovie|овие|tie|тие)(?![\p{L}])/iu.test(text)
    || /(?<![\p{L}])(?:se|се)\s+(?:uste\s+|уште\s+)?(?:slobodni|слободни|dostapni|достапни)(?![\p{L}])/iu.test(text)
    // THE ADJECTIVE-FIRST ORDER (the [22:55] capture «DOSTAPNI LI SE USTE ?»):
    // «достапни ли се уште?» puts the plural adjective BEFORE the plural copula
    // «се», so the copula-first arm above missed it and the pair question fell
    // to the nearby-thread — a landmark for «are they still available?».
    || /(?<![\p{L}])(?:slobodni|слободни|dostapni|достапни)(?:\s+(?:li|ли))?\s+(?:se|се)(?![\p{L}])/iu.test(text)
    || /(?<![\p{L}])(?:se|се)\s+(?:[a-zа-яѓјќљњџѕ]+\s+){1,2}(?:slobodni|слободни|dostapni|достапни)(?![\p{L}])/iu.test(text);
}

/** «А ДРУГИОТ?» — the OTHER card of the pair (the [22:52] capture).
 *
 *  After a pair was presented and the client asked about one of them, «AND THE
 *  OTHER ONE?» asks about the card he has NOT been answered for. The message
 *  carries no place and no EB, so every lane read it as "what else is there" —
 *  the nearby-thread rotated the SAME flat's landmark (EB 66 → «Crescendo
 *  School» on the second turn) and the other flat was never described.
 *
 *  Only the DEFINITE forms count: «друго» (something else) and «други» (other
 *  flats) are search wishes, not a reference to the pair on screen.
 */
export function detectOtherFlatAsk(text: string): boolean {
  return /(?<![\p{L}\p{N}])(?:другиот|другата|другото|другиве|другите|drugiot|drugata|drugoto|drugive|drugite|the\s+other(?:\s+one)?|other\s+one)(?![\p{L}\p{N}])/iu.test(text);
}

/** «НА КОЈА АДРЕСА СЕ СТАНОВИВЕ?», «двата», «овие два» — the PAIR as a whole.
 *
 *  A question about BOTH flats owes both answers (the [22:51] capture: the
 *  client asked for the address of «становиве» — these flats — and got one
 *  location line; he had to push again for the second). The number grammar is
 *  the shared one, so a price or a size is never read as a pair.
 */
/** A bare «give me the location/address» command — no where-word at all. The
 *  pair lane's own wording when several flats are on the table: «ДАЈ МИ
 *  ЛОКАЦИЈА» after a pair was re-served as the pair cards (the 2026-12-04 TUI
 *  capture) because the pair gate only knew «другиот»/the plural reference.
 *  It is a request for the location of the flats already shown, never a new
 *  search and never an exact-address demand. */
export function detectBareLocationAsk(text: string): boolean {
  return /(?<![\p{L}\p{N}])(?:дај|daj|давај|davaj)\s+(?:ми|mi)\s+(?:ја|ja|го|go|ги|gi)?\s*(?:локаци\p{L}*|lokaci\p{L}*|адрес\p{L}*|adres\p{L}*)/iu.test(text);
}

export function detectPluralFlatAsk(text: string): boolean {
  if (ebNumbersInText(text).length >= 2) return false; // the named-pair lane owns it
  // Only the DEFINITE pair words count («становиве» = THESE flats). A bare
  // «становите се…» sentence is an assertion about the flats, not a pair
  // reference — the copula arm that read it as one answered evaluations with
  // geography.
  // THE SET-SIZE PHRASINGS (the [19:22] capture): «овие три», «сите три»,
  // «these three», «all three» — the number is part of the marker, so a
  // question about the set must read as a set, never as one flat.
  return /(?<![\p{L}\p{N}])(?:двата|двете|двава|двеве|овие\s+(?:два|две|двата|двете|три|четири|пет)|становиве|обидвата|обидвете|obidvata|obidvete|obidva|i\s+dvata|и\s+двата|и\s+двете|dvata|dvete|stanovive|both|the\s+two|these\s+(?:two|three|four|five)|all\s+(?:two|three|four|five)|site\s+(?:tri|dva|dve|cetiri|pet)|сите\s+(?:три|два|две|четири|пет))(?![\p{L}\p{N}])/iu.test(text);
}

function detectAvailabilityAskImpl(text: string): boolean {
  // THE OBSERVED TYPO FOLD runs before every arm: «продаца» / «prodaca» and
  // the other generated slips reach the canonical passive-sale grammar below.
  text = foldKnownTypos(text);
  // THE «ПРОДАЌБА» SLIP (the [12:22] capture): the client typed «ДАЛИ ВИ Е
  // УШТЕ НА ПРОДАЌБА СТАНОТ…» — «ќ» for «ж» is the phone-keyboard slip in the
  // same family as «продава/продажба» (both are the sale noun to the client),
  // and every availability arm below is written with the correct «продажба»,
  // so the flat he named got «дали сакате да купите или да изнајмите?». The
  // reading is folded ONCE here, where the whole family shares it, instead of
  // hand-adding the slip to a dozen alternations. Only the sale NOUN is folded:
  // «плаќа/ќе» are ordinary words and stay untouched.
  text = text.replace(/(?<![\p{L}])прода[ќк]б\p{L}*/giu, (m) => m.replace(/[ќк]/giu, 'ж'))
    .replace(/(?<![\p{L}])proda[kj]b\p{L}*/giu, 'prodazba');
  // FEE-CONTEXT VETO (the [09:25] transcript): "zematr provizija za poseta?"
  // asks about the viewing FEE (provision.ask owns it), but the земат verb
  // arm of the sweep regexes read "зематр…?" as "is it taken?". A
  // provision/fee/надомест word anywhere in the message disqualifies EVERY
  // availability read — availability questions never talk about money.
  // detectFeeWhy alone is not enough ("zematr" has no why-word).
  // CHARGE-VERB + MONEY (the [09:05] transcript): "ZEMATE PARI ZA POSETA?"
  // carries NO fee word (провизија/надомест) — the charge-verb + money-noun
  // pair is the fee marker. Same disqualification, same rule: availability
  // never talks about money.
  if (/(?:провизи|provizi|надомест|nadomest|наплаќ|naplak|наплат|naplat|накнад|naknad|fee)/iu.test(text)
    || matchesBoth(/(?:провизи|надомест|наплаќ|наплат|накнад)/iu, text)
    || matchesBoth(CHARGE_MONEY_RE, text)
    || detectProvisionAsk(text) || detectProvisionWho(text) || detectFeeWhy(text)) return false;
  // A NEARBY ask ("STO USTE IMA VO BLIXINA NA STANOT", the [22:44] transcript)
  // is about the SURROUNDINGS — never an availability question, even though
  // the Q?TIME+HAVE slot grammar reads "што усте има" as "го имате уште".
  if (detectNearbyAsk(text)) return false;
  // A CHEAPER ASK IS A SEARCH, NOT AN AVAILABILITY QUESTION (the 2026-12-04
  // family probe): «DALI IMATE POEVTINO?» matched the «dali imate …?» arm and
  // answered «станот е достапен веднаш» — the client asked for a cheaper
  // option and got an availability line about the flat he was already shown.
  // The cheaper lane owns the word; availability never talks about price.
  if (detectCheaperSearch(text)) return false;
  // PASSIVE SALE FRAME (the [04:04] cold entry): „DALI SE PRODVA USTE?“ asks
  // whether THE FLAT is still on offer. Reflexive «se» is what makes it about a
  // property — „(дали) продавате станови?“ (you sell, no «se») stays a service
  // question — and it matches both spellings, «prodava» and the typed «prodva».
  // THE TYPED STEM IS PART OF THE FAMILY (the [12:31] capture): «дали се
  // ПРОДААА уште?» — the client's extra «а» — matched no arm, so the turn
  // fell to the NEARBY-THREAD lane and an AVAILABILITY question was answered
  // with «Тоа се наоѓа во населбата Скопје Север». The present-tense stem is
  // accepted with its typo twins; the PAST forms («продаден/продаде» — was it
  // sold) are deliberately still outside, they are a different question.
  if (/(?:^|\s)(?:se|се)\s+(?:продав|продаа|prodav|prodv|prodaa)\p{L}*(?![\p{L}\p{N}])/iu.test(text)) return true;
  // FUSED SPACING: «далисепродавауштетоа» / «daliseprodavaustetoa» — the same
  // passive-sale grammar read on the folded compact key (spacing never decides
  // the lane). canonicalFold transliterates Latin to Cyrillic first.
  if (/се(?:продав|продаа)/u.test(compactFold(text))) return true;
  // ENGLISH SALE-AVAILABILITY ASK: «is it still for sale», «is that still for
  // sale», «is it still available for sale», spaced or fused.
  {
    const lowerEng = text.toLowerCase();
    const compactEng = lowerEng.replace(/[^a-z]+/gu, '');
    if (/(?:^|[^a-z])(?:is|are)\s+(?:it|that|this|the\s+(?:flat|property|apartment|house))\s+(?:still\s+)?(?:available(?:\s+for\s+sale)?|for\s+sale|on\s+sale)(?:[^a-z]|$)/u.test(lowerEng)
      || /^(?:is|are)(?:it|that|this|the(?:flat|property|apartment|house))(?:still)?(?:available(?:forsale)?|forsale|onsale)$/u.test(compactEng)) return true;
  }
  // A NAMED PAIR LENGTHENS THE QUESTION (the [16:11] family): «ДАЛИ 84 И 82 СЕ
  // УШТЕ НА ПРОДАЖБА ?» fits the generic 40-character window, but the same
  // question spelled out — «дали ЕВИДЕНТЕН БРОЈ 84 и ЕВИДЕНТЕН БРОЈ 82 се уште
  // на продажба ?» — puts the sale word 46 characters after «дали», so the
  // availability read failed entirely and the pair-identity lane answered an
  // availability question with two fact cards. A question word, a NAMED flat
  // (the shared EB grammar, so a price/size/clock never qualifies) and an
  // availability word in one message IS the ask, however long the list is.
  if (ebNumbersInText(text).length >= 1
    && /(?<![\p{L}])(?:дали|dali)(?![\p{L}])/iu.test(text)
    && /(?:на\s*продажба|na\s*prodazba|достапн|dostapn|слободн|slobodn|продаден|prodaden|издаден|izdaden)/iu.test(text)) return true;
  if (matchesBoth(AVAILABILITY_ASK_RE, text)) return true;
  // Sweep availability 24:09 companion classes (taken/gone/standing/raspolaganje)
  if (matchesBoth(AVAILABILITY_RE2, text)) return true;
  if (matchesBoth(AVAILABILITY_RE3, text)) return true;
  // Grammar slot check: reversed word orders (clitic mobility, time-adverb movement)
  if (matchesBoth(_availSlotsRe, text)) return true;
  // Morphology secondary check: expanded verb/adjective forms not in the main regex.
  // MUST use matchesBoth() — the morphology regex is Cyrillic-only and the
  // i flag doesn't cross scripts (Latin 'A' ≠ Cyrillic 'а').
  if (matchesBoth(AVAILABILITY_MORPH_RE, text)) return true;
  // Single-letter-typo fallback: "dostapes li e?" (s→e slip) still asks about
  // availability. Long tokens only.
  return fuzzyHasToken(text, ['достапен', 'слободен']) || extFires('availability', text)
    || parsePlaceStockClass(text).availability;
}

/** AN AVAILABILITY QUESTION ABOUT A FLAT THAT IS NOT ON THE TABLE.
 *
 *  The 2026-12-04 TUI chat [17:26]: «ДАЛИ ТОЈ СТАНОТ ВО МАЌАР МААЛО Е УШТЕ
 *  НА ПРОДАЖБА?» — a sale question about a specific flat he has in mind, with
 *  no Евидентен број and no card on the table. The funnel answered «Која е
 *  горната граница на цената?»: a budget question for a NEW search, which tells
 *  him nothing about the flat he asked about. The honest answer is the EB ask
 *  (the classifier's PROPERTY_ID_REQUESTED copy), never the criteria grill.
 *
 *  The gate is the DEMONSTRATIVE/DEFINITE noun («тој станот», «оваа гарсоњера»,
 *  «станот во …»), not availability alone: «Дали имате достапни станови?» is a
 *  stock question and must still reach the funnel. */
export function detectDeicticAvailabilityAsk(text: string): boolean {
  if (!detectAvailabilityAsk(text)) return false;
  const t = normalizeMc(text);
  const deictic = /(?<![\p{L}\p{N}])(?:тој|тоа|овој|ова|оваа|истиот|истата|споменатиот|споменатата|горниот|горната)(?![\p{L}\p{N}])\s+(?:стан|станат|куќ\p{L}*|гарсоњер\p{L}*|деловен|простор|плац)/iu;
  const definite = /(?<![\p{L}\p{N}])(?:станот|станат|куќата|гарсоњерата|деловниот\s+простор|плацот)(?![\p{L}\p{N}])\s+(?:во|на|кај|до|близу)\s+\p{L}/iu;
  return deictic.test(t) || definite.test(t);
}

// "Why do you charge for a visit?" — "зошто наплаќате посета?", "зошто
// надомест?", "зошто треба да платам?", "никој не го прави тоа" — the client
// QUESTIONS the fee's existence (in closing), which is NOT a refusal. Lina must
// ANSWER with the agency's rationale (the fee is a filter that recognizes real
// clients, symbolic for serious ones) instead of repeating the fee disclosure
// or burning a persuasion rung. Latin + Cyrillic. "зошто е цената…?" (the
// PROPERTY price) and "зошто е скап…?" are deliberately NOT matched — only
// fee/надомест/посета/платам anchors count.
const FEE_WHY_RE =
  /(зошто|зашто|зоштo|zosto|zashto)[^.!?\n]{0,40}(наплаќате|наплатувате|наплаќа|наплатува|се наплаќа|се наплатува|надомест|надоместок|посетата|посета|naplakjate|naplakate|naplatuvate|naplakja|naplatuva|nadomest|nadomestok|posetata|poseta)|(ником|никому|никој|nikoj|nikomu)[^.!?\n]{0,30}(не го прави|не го прават|го прават|не наплаќа|не наплаќаат|не наплатува|не наплатуваат|ne go pravi|ne go pravat|ne naplakja|ne naplakjaat|ne naplatuva|ne naplatuvaat)|(зошто|зашто|zosto|zashto)[^.!?\n]{0,30}(треба да платам|треба да плаќам|мора да платам|да плаќам|да платам|плаќам|plakjam|plakam|da plakam|da platam)|(како|kako)( тоа| toa)?[^.\n]{0,40}(да платам|да плаќам|плаќам|платам|plakam|platam|plakjam|надомест|надоместок|nadomest|nadomestok|наплаќате|наплаќа|наплатувате|наплатува|се наплаќа|се наплатува|naplakjate|naplakate|naplatuvate|naplakja|naplatuva|se naplakja|se naplatuva)|(првпат|prv\s*pat|prvi\s*pat)[^.!?\n]{0,40}(слушам|чујам|чул|чуш|slusam|cuvam|cul|slusnal|chuvam)/iu;
// "за што/za sto" — the client asks what the fee is FOR, not why it exists.
// This is a WHY question ("за што ми е потребно ова?") not a refusal.
const FEE_FOR_WHAT_RE = /(?:за\s+(?:што|сто|сто|стó)|за\s+сто|за\s+wхат|фор\s+wхат)/iu;
// "kako 500 den" — client questions a specific fee amount. Any combination
// of како/кoа + number + den/denari/euro/evra is a WHY question.
const FEE_AMOUNT_RE = /(?:како|како|која|која)[^.!?\n]{0,30}\d[^.!?\n]{0,20}(?:ден|денар|евр|еур|дин|динари|евра|еуро)/iu;

// BARE WHY + FEE AMOUNT — "zoshto 500 denari ?", "zoska 500 denari ?" (the
// [02:4x] sweep found the zoska/zashto typo rows): a why-word beside a
// FEE-SIZED money figure alone is the filter-rationale question — no visit
// noun, no charge verb needed. The fee-sized bound mirrors the amount-first
// arm (≤2000 den / ≤100 evr); property-price vocabulary ("zoshto 1.430.000
// denari za stanot?") stays with the price machinery.
const FEE_WHY_WORD_RE = /(?:зошто|зашто|зосто|zos?hto|zas?hto|zos?to|zas?to|zoska|zaska)/iu;
const FEE_WHY_AMT_RE = /(?<![\p{L}\p{N}])(\d{1,7}(?:[.,]\d{1,3})?)\s*(денари|денар|ден|denari|denar|den|евра|евр|евро|еуро|evra|evr|evro|eur|мкд|mkd|€)(?![\p{L}])/iu;
const FEE_WHY_PROP_PRICE_RE = /(?:стан|stan|куќа|kukj|квадрат|kvadrat|м2|m2|цена|cena|наем|najm|кириj|kirij|депоз|depoz|данок|danok)/iu;

// FEE-EXISTENCE frame — "IMATE NEKAKVA TAKSA ZA POSETA ?", "dali ima
// nadomestok?", "ima li taksa za poseta?", "treba taksa i?" (the [01:23]
// family): a HAVE/NEED/WHAT-KIND word beside the fee noun asks WHETHER THE
// FEE EXISTS AT ALL — explanation territory (fee.why), never a second copy
// of the disclosure. The client has not parsed the intro as a fee at all;
// repeating the fee verbatim (the fee.ask pool re-serve) answers nothing.
// Latin + Cyrillic stems, the file's Unicode left boundary on both anchors
// (so "im" never opens mid-word and the fee noun never reads mid-word).
// Composite check inside isFeeWhyExistFrame: the amount probes (колку/digits)
// and the negated "ne treba taksa" refusal keep their own lanes.
const _feeHave = '(?:im(?:a|as|ash|ate|am)|имам|имаш|имате|има|postoi|постои|treba|треба'
  + '|kakv\\p{L}*|какв\\p{L}*|nekakv\\p{L}*|некакв\\p{L}*)';
// THE CHARGE NOUN IS A FEE NOUN TOO (the [14:24] capture «ИМАТЕ НАПЛАТА ЗА
// ПОСЕТА ?»): «наплата» is the everyday word for what the visit costs, and the
// HAVE + fee-noun existence frame below — the [01:23] family — knew only
// «такса»/«надомест». So the charge-noun spelling of the SAME question missed
// the explanation lane entirely, and because «наплат…» is also the charge STEM
// (NAG_CHARGE_STEM_RE) arm 2 of detectFeeNag read the question as an accusation:
// the ladder burned rung 1 and a client asking whether a fee exists got
// «исклучително мал … размислете» instead of the rationale.
// NOUN endings, never the bare stem: «наплат…» also spells the verb («има кој да
// наплати», «тој наплаќа»), and a HAVE-word beside a PAY VERB is not a question
// about the fee's existence.
const _feeChargeNoun = '(?:наплат(?:а|ата|и|ите|ава)|naplat(?:a|ata|i|ite|ava)'
  + '|наплаќа(?:ње|њето|ња|њата)|naplakja(?:nje|njeto|nja|njata)'
  + '|наплатува(?:ње|њето|ња|њата)|naplatuva(?:nje|njeto|nja|njata))';
const _feeHaveNoun = '(?:taks\\p{L}*|такс\\p{L}*|nadomest\\p{L}*|надомест\\p{L}*|'
  + _feeChargeNoun + ')';
const FEE_EXIST_RE = new RegExp(
  _mB + _feeHave + '[^.!?\\n]{0,24}' + _mB + _feeHaveNoun
  + '|' + _mB + _feeHaveNoun + '[^.!?\\n]{0,12}' + _mB + _feeHave,
  'iu');
// negation before the have-word — "ne treba taksa", "не платам такса" — is
// REFUSAL traffic (the fee-nag ladder escalates rungs), never fee.why.
// THE NEGATOR IS BOTH SCRIPTS: the original arm opened with a LATIN «n», so a
// Cyrillic refusal («НЕ ТРЕБА ТАКСА», «НЕ ТРЕБА НАПЛАТА») walked past it and the
// existence frame read the refusal as a question — the client said the charge
// should not exist and got the rationale instead of the ladder.
const FEE_EXIST_NEG_RE = /(?:^|[^\p{L}\p{N}])(?:n|н)(?:e|е)\s+(?:treba|треба|im\p{L}*)/iu;

// THE ONE-KEY TYPO OF THE FEE NOUN (the [14:24] capture: «ИМАТЕ НАПЛАА ЗА
// ПОСЕТА ?»). The nouns above are exact, so a dropped letter left the message
// with no charge word at all: no deterministic fee lane claimed it, the
// classifier guessed a refusal and the ladder burned a rung on a client who was
// asking whether a fee exists. fuzzyHasToken (normalize.ts) is this repo's ONE
// fuzzy rule — edit distance ≤1 on tokens of ≥5 letters — and every noun here is
// long enough that its distance-1 neighbourhood holds no ordinary word with a
// different intent («наплати» is still the charge noun; «плата» is three edits
// away, «заплата» two).
// EXPORTED so scripts/typo-coverage-audit.ts mutates THIS list instead of a
// copy — a new fee noun must reach the audit the day it reaches the detector.
const FEE_EXIST_TYPO_NOUNS = ['наплата', 'наплаќање', 'наплатување', 'надомест', 'надоместок'];
export { FEE_EXIST_TYPO_NOUNS };

/** The HAVE-word alone, so the typo arm can weigh a bounded window around it. */
const FEE_HAVE_WORD_RE = new RegExp(_mB + _feeHave + '(?![\\p{L}\\p{N}])', 'iu');

/** True when a HAVE-word sits within ±40 characters of a ONE-EDIT slip of a fee
 *  noun. The window is wide enough for «имате ли некаква …» and narrow enough
 *  that a fee noun in an unrelated clause cannot lend its typo to the HAVE word. */
const FEE_HAVE_WORD_G_RE = new RegExp(FEE_HAVE_WORD_RE.source, 'giu');

function feeNounTypoBesideHave(flat: string): boolean {
  const re = FEE_HAVE_WORD_G_RE;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat)) !== null) {
    if (m[0].length === 0) { re.lastIndex++; continue; }
    const at = m.index;
    const window = flat.slice(Math.max(0, at - 40), at + m[0].length + 40);
    if (fuzzyHasToken(window, FEE_EXIST_TYPO_NOUNS)) return true;
  }
  return false;
}

export function isFeeWhyExistFrame(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  // Amount asks stay with the amount lanes (the FEE_AMOUNT_ASK family at the
  // inbound fee-serve): "колку е такса?"/"500 denari?" asks WHAT the fee IS,
  // not whether it exists. Same guards as the _feeWhyYouRe arm.
  if (/(?:колку|kolku)(?![\p{L}\p{N}])/iu.test(flat)) return false;
  if (/\d\s*(?:ден|денар|евр|den|evr|eur|€)/iu.test(flat)) return false;
  if (FEE_EXIST_NEG_RE.test(flat)) return false;
  if (FEE_EXIST_RE.test(flat) || FEE_EXIST_RE.test(normalizeMc(flat))) return true;
  // …and the SAME question with one letter missing from the noun («ИМАТЕ НАПЛАА
  // ЗА ПОСЕТА ?» — the [14:24] capture dropped a «т»).
  return feeNounTypoBesideHave(flat);
}

/** THE BARE-WHY + FEE-AMOUNT FRAME ("zoshto 500 denari ?", "zoska 500
 *  denari ?" — the [02:4x] sweep rows): a why-word beside a FEE-SIZED money
 *  figure is the filter-rationale question even with no visit noun. Also
 *  used as the ARM inside detectFeeWhy, and exported so route-health can
 *  tag the frame's drift pairs (the corpus counter watches the just-wired
 *  frames for regression drift). */
export function isFeeWhyAmountFrame(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  if (!FEE_WHY_WORD_RE.test(flat) || FEE_WHY_PROP_PRICE_RE.test(flat)) return false;
  const mWhy = FEE_WHY_AMT_RE.exec(flat);
  if (!mWhy) return false;
  const nWhy = Number(mWhy[1].replace(/[.,]/g, ''));
  const isEvrWhy = /(?:евр|еур|evr|evro|eur|€)/i.test(mWhy[2]);
  return Number.isFinite(nWhy) && (isEvrWhy ? nWhy <= 100 : nWhy <= 2000);
}

export const detectFeeWhy = memoByText(detectFeeWhyImpl);
function detectFeeWhyImpl(text: string): boolean {
  // Normalize: join multi-line bursts into one line so cross-line patterns work
  const flat = text.replace(/\n/g, ' ');
  // FORMAL-YOU charge+money question, WHY-FIRST (the [20:0x] V16K11 capture:
  // "Pari zemate za posetam? Zosto?"): FEE_WHY_RE needs the why-word BEFORE
  // the charge phrase, so this reversed burst fell to detectProvisionAsk's
  // charge-verb arm → the 0%-provision/legal-obligations script, and the
  // client had to RE-ASK ("Toa e save ok, ama zosto pari za posetam?") to
  // reach the filter rationale. The formal-you (zemate/zemаte) charge+money
  // pair IS the fee-why family when a why word rides ANYWHERE in the burst.
  // Exclusions keep the amount lanes intact: KOLKU+money asks WHAT the fee
  // IS (provision.ask), and a FEE-SIZED amount names it too — a bare
  // "zosto?" tag then still belongs to the why answer, but the number-first
  // turns must not be swallowed by the rationale.
  if (_feeWhyYouRe.test(flat)
    && /(?:зошто|зашто|zosto|zashto|застоа)/iu.test(flat)
    && !/(?:колку|kolku)(?![\p{L}\p{N}])/iu.test(flat)
    && !/(?:\d\s*(?:ден|денар|евр|den|evr|eur|€))/iu.test(flat)) return true;
  // BARE WHY + FEE AMOUNT ("zoshto 500 denari ?", "zoska 500 denari ?" — the
  // [02:4x] sweep rows): the why-word + a FEE-SIZED money figure is the
  // filter-rationale question even with no visit noun. Property-price
  // vocabulary keeps the price machinery (the veto in the predicate).
  if (isFeeWhyAmountFrame(flat)) return true;
  // FEE-EXISTENCE frame (the [01:23] family): "IMATE NEKAKVA TAKSA ZA
  // POSETA ?" — the client asks whether a fee exists AT ALL, having not
  // parsed the disclosure as a fee. The filter rationale answers it; the
  // fee.ask re-serve (repeating the intro verbatim) did not.
  if (isFeeWhyExistFrame(flat)) return true;
  // The RULES family lives in its OWN detector (detectFeeRules → the
  // fee.rules bank). Folding it here made the rules dismissal answer with the
  // filter rationale (the feeWhyFast arm outranked the feeRules arm).
  return FEE_WHY_RE.test(flat) || matchesBoth(FEE_FOR_WHAT_RE, flat) || matchesBoth(FEE_AMOUNT_RE, flat) || bareFeeWhy(flat)
    || matchesBoth(_feeWhySlotsRe, flat) || matchesBoth(_feePracticeSlotsRe, flat)
    || extFires('fee-why', flat);
}

// Grammar-built fee-negotiation families (word-class permutations, both
// word orders — see grammar.ts):
//   _feeWhySlotsRe      — the UNIVERSAL frame: "никoj не зема пари за посета",
//                         "никoj не го прави тоа", "никогаш не сум платил".
//                         ("никoj" was already covered ONLY with a charge
//                         verb; the "зема пари" / bare-"не" forms fell through.)
//   _feePracticeSlotsRe — the 2nd-person policy statement: "само вие работите
//                         така", "вие земате пари за посета" — the client
//                         asserts charging-for-visits is OUR policy. Today's
//                         V16K11 burst lead: it carried no question word, no
//                         charge verb Lina recognized → wrong-script serve.
const _feeWhySlotsRe = buildFeeWhySlots();
const _feePracticeSlotsRe = buildFeePracticeSlots();
// FORMAL-YOU charge+money pair ("zemate pari…", "парите плаќате…") with a
// why-word anywhere in the burst — the fee-why family. Built eagerly: no
// forward references (charge-verb + money-noun only).
const _feeWhyYouRe = new RegExp(
  _mB + '(?:земате|zemate|плаќате|plakjate|платите|platite|наплаќате|наплатувате|naplakjate|naplatuvate)'
  + '[^.!?\\n]{0,30}' + _mB + '(?:пар[аие]|par[aei])'
  + '|' + _mB + '(?:пар[аие]|par[aei])[^.!?\\n]{0,30}' + _mB + '(?:земате|zemate)', 'iu');

// [22:21] THE VIEWING-NOUN FAMILY (owner enrichment list): the visit fee is
// asked about by MANY nouns — посета/poseta, показување/покажување/pokazuvanje,
// гледање/gledanje, визита/vizita, влез/vlez, влезница/vleznica (entrance fee),
// отварање/otvaranje. One source constant so every arm stays in sync — the
// charge-accusation family below ("PARI ZA OTVARANJE STAN"), the amount-first
// fee question and the nag grammar all read THIS list, so a new viewing noun is
// added once.
const VIEWING_NOUN_SRC =
  '(?:посет\\p{L}*|poset\\p{L}*'
  + '|показ\\p{L}*|покаж\\p{L}*|pokazh?\\p{L}*'
  + '|гледањ\\p{L}*|gledanj\\p{L}*'
  + '|визит\\p{L}*|vizit\\p{L}*'
  + '|влезниц\\p{L}*|vleznits?\\p{L}*|vleznic\\p{L}*'
  + '|влез|vlez'
  + '|отварањ\\p{L}*|otvaranj\\p{L}*'
  + '|отворањ\\p{L}*|otvoranj\\p{L}*|otvor\\p{L}*)';
const VIEWING_NOUN_RE = new RegExp('(?<![\\p{L}\\p{N}])' + VIEWING_NOUN_SRC, 'iu');

// The CHARGE ACCUSATION about the visit — "PARI ZA POSETA BARATE", "parite
// gi barate za poseta", "zemate pari za poseta" (statement shape). Not a
// why-question (nothing to explain), not a refusal with a payment object: the
// client objects to paying AT ALL. The [00:27] TUI capture: this message fell
// through EVERY lane, the classifier read it as fresh INTERESTED and the
// fee.ask was disclosed a second time instead of a single persuasion.
const FEE_CHARGE_PUSH_RE = new RegExp(
  _mB + '(?:барате|barate|бараат|земате|zemate|земат|zemat|наплаќате|наплаќа|naplakjate|naplakate|naplakja|наплатувате|наплатув|naplatuvate|плаќате|плаќа|plakjate|plakja|платите|platite|давате|davate)'
  + '[^.!?\\n]{0,30}' + _mB + '(?:пар[аие]|par[aei]|надомест|nadomest|такс[ауи]|taks[au])'
  // Money noun + "за" + the WHOLE viewing-noun family (the [22:03] capture:
  // "PARI ZA OTVARANJE STAN" — a charge claim about OPENING a flat, the same
  // resistance as "pari za poseta" but with a noun the old list did not carry).
  + '|' + _mB + '(?:пар[аие]|par[aei])[^.!?\\n]{0,30}' + _mB + '(?:за|za)\\s*' + _mB + VIEWING_NOUN_SRC,
  'iu');

// WHY-WORD POSITION — the explanation lane owns "why", but only when the
// client ASKS it. "zosto barate pari za poseta?" leads with the question, so
// the honest answer is the rationale (fee.why). "PARI ZA POSETA ZEMATE ?
// ZOSTO?" (the [22:02] field burst) NAMES the money as the object of the
// complaint and appends the why as an afterthought — the accusation is the
// message, so it is resistance and climbs one rung. One positional rule
// decides: a why-word AFTER every accusation token = nag; a why-word BEFORE
// them (or with no accusation token at all) = the explanation lane.
const _whyWordPosRe = /(?:зошто|зосто|зашто|засто)/iu;
const _accusationTokenPosRe = /(?:пар[аие]|надомест|такс|зема|наплат|бара|плаќ|дава)/iu;
// THE WHO-PAYS QUESTION — «кој (ја/го/ги) плаќа/наплаќа/зема/бара/чини» — asks
// WHO BEARS the charge: a request to be informed (the same family as «kolku e
// za poseta?» / «zosto naplatuvate?», §2 "not nags"), never an accusation.
// The clitic gap is bounded on purpose: «кој ви дава право да наплаќате» is a
// rhetoric that must keep its rung and does not have this adjacency.
// normalizeMc has already mapped Latin «koj ja plakja» onto this form.
const NAG_PAYER_ASK_RE = /(?:^|[^\p{L}])кој\s+(?:(?:ја|го|ги|му|ми|ви|ни)\s+)?(?:плаќ|наплаќ|зема|бара|чини)\p{L}*/iu;

/** True when the message asks "why" about something OTHER than an accusation
 *  already made — i.e. the why-word comes before every charge/money token
 *  (normaliseMc first: both scripts, one comparison). */
function whyLeadsAccusation(text: string): boolean {
  const cyr = normalizeMc(text);
  const why = cyr.search(_whyWordPosRe);
  if (why < 0) return false;
  const acc = cyr.search(_accusationTokenPosRe);
  return acc < 0 || why < acc;
}

/** True for the charge ACCUSATION family ("pari za poseta barate") — the FIRST
 *  resistance rung of the fee ladder (one persuasion). Callers gate on state
 *  (closing, fee not yet agreed) and on the explanation lanes having
 *  declined: a why/rules/complaint/surprise frame is traffic of its OWN, and
 *  a provision ask or a payment refusal keeps its lane too. Genuine questions
 *  (kolku/dali) belong to the amount/provision family, never here. */
export const detectFeeChargePushback = memoByText(detectFeeChargePushbackImpl);
function detectFeeChargePushbackImpl(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  // A why-word only defers to the explanation lane when it LEADS the message;
  // a trailing "zosto" after "pari za poseta zemate ?" is part of the
  // accusation (see whyLeadsAccusation).
  if (detectFeeWhy(flat) && whyLeadsAccusation(flat)) return false;
  if (detectFeeRules(flat) || detectFeeComplaint(flat) || detectFeeSurprise(flat)) return false;
  // A provision ask whose OBJECT is the visit ("земате пари за посета") is the
  // VISIT-FEE lane, not the commission ask — the rent capture "PARI ZEMATE ZA
  // POSETA ?" was vetoed here and handed to provision.ask.rent while the fee
  // was on the table. Only a commission-object ask keeps the veto.
  const visitObject = NAG_VISIT_RE.test(normalizeMc(flat));
  if ((detectProvisionAsk(flat) && !visitObject)
    || detectNegatedFeePay(flat) || detectNegatedAgreement(flat) || detectRejection(flat)) return false;
  // A QUESTION WORD ONLY DEFERS INSIDE ITS OWN SENTENCE (the [08:58]
  // capture): «PARI ZA OTVARANJE NA STAN ? DALI STE NORMALNI VIE????» — the
  // client STATES the charge accusation and appends the insult as a second
  // sentence. The whole-message «дали» test read the insult as a genuine
  // question and vetoed the accusation, so the turn fell out of the fee lanes
  // and the DISTANCE lane answered «Не, тоа е на 2,2 километри од Станица 26»
  // for a place nobody asked about. Clause by clause: an accusation whose own
  // sentence carries no question word IS resistance; a real question («дали
  // земате пари за посета?») keeps its clause together and stays in the
  // amount/explanation family. A message with no accusation clause at all is
  // never this lane (the single-sentence behaviour is unchanged).
  const clauses = flat.split(/[.!?\n]+/u).map(c => c.trim()).filter(Boolean);
  const accusations = clauses.filter(c => FEE_CHARGE_PUSH_RE.test(c));
  if (accusations.length === 0) return false;
  // A WHO-PAYS QUESTION IS NOT AN ACCUSATION («KOJ JA PLAKJA TAKSATA ZA
  // POSETA?»): the charge verb + fee noun shape matched the accusation family
  // and the turn burned a rung for asking who bears the fee — the neutral-ask
  // family §2 excludes. It rides the same per-clause question test as колку/дали.
  return accusations.some(c => !/(?:колку|kolku|дали|dali)/iu.test(c)
    && !NAG_PAYER_ASK_RE.test(normalizeMc(c)));
}

// FIRST TIME HEARING THE FEE — "OVA PRV PAT SLUSAM", "prv pat slusam da se
// naplatuva poseta", "prv pat cuvam za toa". The client is not asking WHY the
// fee exists, he is saying he never met it before: the honest answer is the
// FACT (the agency's standing rule, in our price list, the same for every
// client), not another filter rationale. Same explanation family as fee.why
// (detectFeeWhy owns these bursts too) — only the SERVE differs.
const FEE_FIRST_TIME_RE =
  /(?:прв\s*пат|првпат|prv\s*pat|prvi\s*pat|prvpat)[^.!?\n]{0,40}(?:слушам|слушна|чујам|чув|чул|чуш|slusam|slusnal|slusnav|cuvam|cuv|cul|chuvam|chuv)/iu;

/** True when the client says he is hearing the visit fee for the first time. */
export function detectFeeFirstTime(text: string): boolean {
  return FEE_FIRST_TIME_RE.test(text.replace(/\n/g, ' '));
}

// Fee RULES dismissal (the [12:40] live serve): "тоа се правилата на
// агенцијата кои важат и за мене и за Вас" — the client files the fee under
// "just your agency's rules". A POLICY-ASSERTION frame: the answer is the
// agency-rules rationale (the rules bind clients AND agents — filter,
// symbolic, same for everyone), never a property search and never a second
// fee disclosure. Below the vetoes so a negated refusals keep their lane.
const _feeRulesSlotsRe = buildFeeRulesSlots();

/** True for the fee-rules/policy dismissal family ("тоа се Вашите правила").
 *  Distinct from detectFeeWhy: different bank (fee.rules — the agency-rules
 *  rationale), so the SERVE must distinguish them even though both are
 *  fee-explanation traffic. */
export const detectFeeRules = memoByText(detectFeeRulesImpl);
function detectFeeRulesImpl(text: string): boolean {
  if (detectNegatedAgreement(text) || detectRejection(text) || detectInvestmentOpinion(text)) return false;
  const flat = text.replace(/\n/g, ' ');
  return matchesBoth(_feeRulesSlotsRe, flat);
}

/** True for the multiplication total-cost complaint ("10 стана … 5000 од мој
 *  џеб"). Public so ANY-state callers (the pre-classifier intercept) can own
 *  it — the detector itself is state-free; the CALLER gates the states. */
export const detectFeeTotalCost = memoByText(detectFeeTotalCostImpl);
function detectFeeTotalCostImpl(text: string): boolean {
  return _feeTotalCostSlotsRe.test(text.replace(/\n/g, ' '));
}

// THE CLIENT ASKS WHAT THE VIEWING FEE COSTS (the [02:16] fee-funnel family):
// "KOLKU E ZA POSETA?", "KOLKU E POSETATA?", "KOLKU KE ME KOSTA 10 POSETI?",
// "KOJA E CENATA NA RAZGLEDUVANJETO?".
//
// The OBJECT of the question is the FEE, so the property-price lane must not
// serve it: the live funnel answered "KOLKU E ZA POSETA?" with the flat's rent
// ("Станот со Евидентен број 79 — киријата изнесува 250 евра") — a fee question
// answered with the property price, which is the same misclassification class as
// the exhausted-criteria nag on fee arithmetic.
//
// The slot right after the question word decides: whichever object noun comes
// FIRST wins, so "kolku e poseta za stanot?" is the fee while "kolku e
// kirijata za stanot?" (and "kolku e stanot?") stay the property price.
const FEE_AMOUNT_ASK_HEAD_L =
  '(?:kolku|колку|how\\s+much|sto\\s+cini|што\\s+чини|koja\\s+e\\s+cenata|која\\s+е\\s+цената|koja\\s+e\\s+cena|која\\s+е\\s+цена)';
/** The FEE objects — a visit/browse noun or the charge noun itself. */
const FEE_AMOUNT_OBJECT_L =
  '(?:посет\\p{L}*|poset\\w*|разглед\\p{L}*|razgled\\w*|гледањ\\p{L}*|gledanj\\w*|преглед\\p{L}*|pregled\\w*|влезниц\\p{L}*|vleznic\\w*|визит\\p{L}*|vizit\\w*|надомест\\p{L}*|nadomest\\w*|такса\\p{L}*|taks\\w*)';
/** PROPERTY/price objects — a question about one of these is the price lane. */
const FEE_AMOUNT_PROP_OBJECT_L =
  '(?:кирија\\p{L}*|kirija\\w*|кира|kira|месечн\\p{L}*|mesecn\\w*|депозит\\p{L}*|depozit\\w*|стан\\p{L}*|stan\\w*|имот\\p{L}*|imot\\w*|ку[ќк]а\\p{L}*|ku[ќk]j\\w*|price|rent|najam|наем)';
const _feeAmountHeadRe = new RegExp('(?<![\\p{L}\\p{N}])' + FEE_AMOUNT_ASK_HEAD_L + '(?![\\p{L}\\p{N}])([^.!?\\n]{0,28})', 'iu');
const _feeAmountObjectRe = new RegExp('(?<![\\p{L}\\p{N}])' + FEE_AMOUNT_OBJECT_L, 'iu');
const _feeAmountPropObjectRe = new RegExp('(?<![\\p{L}\\p{N}])' + FEE_AMOUNT_PROP_OBJECT_L, 'iu');

/** True when the client asks the PRICE OF THE VISIT (`fee.amount.ask`) — the
 *  amount question the property-price lane must never answer. */
export const detectFeeAmountAsk = memoByText(detectFeeAmountAskImpl);
function detectFeeAmountAskImpl(text: string): boolean {
  const m = _feeAmountHeadRe.exec(text.replace(/\n/g, ' '));
  if (!m) return false;
  const slot = m[1];
  const fee = _feeAmountObjectRe.exec(slot);
  if (!fee) return false;
  const prop = _feeAmountPropObjectRe.exec(slot);
  return !prop || fee.index < prop.index;
}

// ── THE PER-PROPERTY FEE ARITHMETIC (the [23:44]/[23:45] capture) ───────────
// «500 DEN PO STAN?» then «AKO GI VIDAM DVATA TOA SE 1000DEN»: the fee had
// just been disclosed and the client was CHECKING THE MATHS — is the fee per
// flat, and does seeing both flats mean twice the money? The funnel answered
// «Околу Буњаковец веќе ги погледнавме сите недвижности…», a drained-search
// line to a 500 × 2 question: the plural («dvata») read as a request to see the
// pair again, so a fee sum landed in the search machinery. The arithmetic is
// CONFIRMATION traffic — never resistance, never a rung, never a search — so
// it owns its own detector and its own serve.
//
// PRECISION: a FEE-SIZED amount (≤2000 ден / ≤100 евра, the bound the why-frame
// already uses, so a property price can never qualify) must sit beside ONE of
//   1. a PER-UNIT marker — «po stan / po nedviznost / po poseta / za sekoj
//      stan» (the client asks whether the fee repeats per property), or
//   2. the PLURAL the client is multiplying — «dvata / dvete / dve» (the
//      client already did the sum and is asking Lina to confirm it).
// Resistance keeps its own lanes: a price complaint («SKAPO E TOA . ZA SEKOJ
// STAN PO 300DEN»), a why/existence question, a rules dismissal, a provision
// complaint and a payment refusal all veto here, so the nag ladder still owns
// every pushback and this lane never burns a rung.
const FEE_PER_AMT_RE = /(?<![\p{L}\p{N}])(\d{1,6}(?:[.,]\d{1,3})?)\s*(денари|денар|ден|denari|denar|den|евра|евр|евро|еуро|evra|evr|evro|eur|мкд|mkd|€)(?![\p{L}])/giu;
const FEE_PER_UNIT_RE = /(?<![\p{L}])(?:po|по)\s+(?:stan\p{L}*|стан\p{L}*|nedviznos\p{L}*|недвижнос\p{L}*|nedviznin\p{L}*|некретнин\p{L}*|poset\p{L}*|посет\p{L}*|razgled\p{L}*|разглед\p{L}*|gledanj\p{L}*|гледањ\p{L}*|objekt\p{L}*|објект\p{L}*)/iu;
// BOTH distributive prepositions: «za sekoj stan» AND «po sekoj stan» name the
// same per-property reading, and the field types both.
const FEE_PER_EACH_RE = /(?<![\p{L}])(?:za|за|po|по)\s+(?:sekoja|секоја|sekoj|секој|sekoe|секое)\s+(?:stan\p{L}*|стан\p{L}*|nedviznos\p{L}*|недвижнос\p{L}*|poset\p{L}*|посет\p{L}*|razgled\p{L}*|разглед\p{L}*|objekt\p{L}*|објект\p{L}*)/iu;
const FEE_PER_PLURAL_RE = /(?<![\p{L}])(?:двата|двете)(?![\p{L}])/u;
// THE BARE SUM (the [02:43] capture): «za dva stana toa se 1000 za gledanje
// samo» states the TOTAL without naming a currency — «1000» is 2 × 500 in the
// client's head, and the old amount probe demanded ден/евра, so nothing owned
// the turn and the exhausted-search line answered a fee complaint. A bare sum
// is fee arithmetic when BOTH anchors are present: a COUNT of flats and a
// VIEWING noun. Anything else with a bare number (a rent budget, a size, a
// price) keeps its lane.
const FEE_PER_BARE_AMT_RE = /(?<![\p{L}\p{N}])(\d{1,4})(?![\d:.,])(?!\s*(?:ден|den|евр|evr|eur|€|м2|m2|квадрат|kvadrat|спалн|spaln))/giu;
const FEE_PER_COUNT_RE = /(?<![\p{L}])(?:dva|два|dvata|двата|dve|две|dvete|двете|tri|три)(?![\p{L}])\s*(?:stana|стана|stan\p{L}*|стан\p{L}*|nedviznos\p{L}*|недвижнос\p{L}*|poseti|посети)/iu;
const FEE_PER_VIEW_NOUN_RE = /(?:gledanj\p{L}*|гледањ\p{L}*|poset\p{L}*|посет\p{L}*|razgled\p{L}*|разглед\p{L}*|vizit\p{L}*|визит\p{L}*)/iu;
// The VIEWING VERB is an anchor too (the [19:40] capture): «ZA SEKOJ STAN STO KE
// SE POSETI PO 500 ?» names the act with the verb (посети), not a viewing noun.
// Without this the amountless per-unit arm below could not fire on the very
// shape the field produced — the message fell to the PROPERTY price lanes and
// «Цената е поставена директно од сопственикот» answered a question about the
// VISIT fee.
const FEE_PER_VIEW_ANCHOR_RE = /(?:poset\p{L}*|посет\p{L}*|razgled\p{L}*|разглед\p{L}*|gleda\p{L}*|гледа\p{L}*|gledanj\p{L}*|гледањ\p{L}*|vizit\p{L}*|визит\p{L}*|vid\p{L}*|вид\p{L}*)/iu;

// «КОЛКУ ТРЕБА ДА ПЛАТАМ» / «kolku treba da platam» — the question word that
// makes the count a FEE question rather than a price one.
const FEE_QUESTION_RE = /(?<![\p{L}])(?:kolku|колку)(?![\p{L}])/iu;
// The PAY VERB, so «kolku e cenata za 3 stana» (a price ask) stays out.
const FEE_PAY_VERB_RE = /(?:plat|плат|plakj|плаќ|naplat|наплат)/iu;
/** True when the client is CHECKING THE FEE MATHS — per property, or the sum
 *  for the flats on the table. Never true for resistance (see the vetoes), for
 *  a bare amount ask («500 denari?» — no unit, no plural) or for any amount
 *  above the fee band (a property price). */
function detectFeePerPropertyAskLegacy(text: string): boolean {
  const flat = text.replace(/\n/g, ' ').trim();
  if (!flat) return false;
  if (detectFeeWhy(flat) || detectFeeComplaint(flat) || detectFeeSurprise(flat) || detectFeeRules(flat)) return false;
  // A NAG is the ladder's turn, not arithmetic: «SKAPO E TOA . ZA SEKOJ STAN PO
  // 300DEN» carries the per-unit marker AND the price objection — the ladder
  // must burn its rung (the [23:12] field burst), so the nag grammar wins here.
  if (detectFeeNag(flat)) return false;
  if (detectNegatedFeePay(flat) || detectNegatedAgreement(flat) || detectRejection(flat)) return false;
  if (detectProvisionResistance(flat) || detectFeeChargePushback(flat)) return false;
  // An AGREEMENT is consent traffic, not a maths question (the fee-agreed lane
  // owns it), unless the same burst still asks something.
  if (detectFeePaymentAgreement(flat) && !/\?/.test(flat)) return false;
  let feeSized = 0;
  for (const m of flat.matchAll(FEE_PER_AMT_RE)) {
    const n = Number(m[1].replace(/[.,]/g, ''));
    const evr = /(?:евра|евр|евро|еуро|evra|evr|evro|eur|€)/iu.test(m[2]);
    if (Number.isFinite(n) && (evr ? n <= 100 : n <= 2000)) feeSized += 1;
  }
  if (feeSized === 0) {
    // BARE SUM: a count of flats + a viewing noun + a fee-sized number. It has
    // to be checked HERE — before the currency probe's verdict — because the
    // [02:43] burst names no currency at all («…toa se 1000 za gledanje samo»).
    if (FEE_PER_COUNT_RE.test(flat) && FEE_PER_VIEW_NOUN_RE.test(flat)) {
      for (const m of flat.matchAll(FEE_PER_BARE_AMT_RE)) {
        const n = Number(m[1]);
        if (n >= 50 && n <= 2000) return true;
      }
    }
    // THE COUNT QUESTION WITH NO FIGURE (the [05:13] field capture): «KOLKU
    // TREBA DA PLATAM ZA 3 KUKJI DA VIDAM?» asks the TOTAL for three viewings and
    // names neither a currency nor an amount, so every arm below demanded
    // something the client did not say and the turn fell to the search machinery
    // («немам куќи до 130.000 во Центар») instead of 3 × 500. A fee question (or
    // a pay verb) + a COUNT of the things a visit is sold for + a viewing anchor
    // IS that question; the serve multiplies the per-property rule by the count
    // (`feeArithmeticCount`), so the total is stated, never guessed.
    const legacyCount = feeArithmeticCount(flat);
    if ((FEE_QUESTION_RE.test(flat) || FEE_PAY_VERB_RE.test(flat))
      && legacyCount !== undefined && legacyCount >= 1 && legacyCount <= 9
      && FEE_PER_VIEW_ANCHOR_RE.test(flat)) return true;
    // THE AMOUNTLESS PER-VISIT QUESTION (the [19:40] capture): a PER-UNIT marker
    // + a VIEWING anchor + a fee-sized bare number — «ZA SEKOJ STAN STO KE SE
    // POSETI PO 500 ?», «по секој стан што ќе го видам 500», «za sekoja poseta
    // 500». The client states the amount without a currency word, so the amount
    // probe above found nothing, the bare-sum arm demanded a PLURAL COUNT he
    // never named, and the turn left the fee lanes entirely (price.negotiate
    // answered it). The per-unit marker is what keeps a property number out:
    // without it a bare figure beside a flat is a budget, a size or a price and
    // keeps its own lane.
    // THE BARE PER-UNIT ASK (the replay of the [19:40] line without the verb):
    // «PO 500 ZA SEKOJ STAN ?» — a per-unit marker + a fee-sized number and
    // NOTHING else but the question. A property price or budget never reads as
    // «po/za sekoj stan» with a bare figure, so the short form is safe.
    const shortPerUnit = /^\s*(?:po|по|za|за)\s+\d{1,4}\s+(?:za|за|po|по)\s+(?:sekoj|sekoja|sekoe|секој|секоја|секое)\s+(?:stan|stana|стан|станот|poseta|посета)\s*\??\s*$/iu;
    if (shortPerUnit.test(flat)) {
      const m = flat.match(/\d{1,4}/);
      if (m && Number(m[0]) >= 50 && Number(m[0]) <= 2000) return true;
    }
    if ((FEE_PER_UNIT_RE.test(flat) || FEE_PER_EACH_RE.test(flat))
      && FEE_PER_VIEW_ANCHOR_RE.test(flat)) {
      for (const m of flat.matchAll(FEE_PER_BARE_AMT_RE)) {
        const n = Number(m[1]);
        if (n >= 50 && n <= 2000) return true;
      }
    }
    return false;
  }
  if (FEE_PER_UNIT_RE.test(flat) || FEE_PER_EACH_RE.test(flat)) return true;
  return FEE_PER_PLURAL_RE.test(normalizeMc(flat));
}

// THE FEE-SCALING / FEE-ARITHMETIC GRAMMAR (the 13:25 class): the client
// asks HOW THE VIEWING FEE SCALES with the number of flats (or visits) — the
// total for N flats, whether the fee is per flat or per visit, N × 500. It is
// a GRAMMAR (not a resolver): any script/case/diacritic/spacing/typo form of
// the fee-arithmetic phrasings. The policy the answer states is the agency's
// actual one: 500 денари (10 евра) per property for BUY, 300 денари (5 евра) per
// property for RENT, 0% buyer commission (AGENTS.md §2 + buildFeePerProperty).
//
// The class table rows include the reported live message:
//   «АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?»
// The old predicate missed it because (a) it required a currency or a viewing
// NOUN beside a bare total (the phrase says «разгледам» — a VERB), (b) the
// count arm capped digits at 9 (so 10/20 never returned a count), and (c) the
// per-unit/multiplication forms had no grammar at all. The predicate also
// vetoes the pinned property-price shapes (measurement words, price nouns,
// EUR > 100, complaints/refusals) so the price and ladder lanes keep theirs.
const FEE_SCALE_OBJ_CYR_SRC = '(?:стан\\p{L}*|недвижн\\p{L}*|недвизн\\p{L}*|некретнин\\p{L}*|посет\\p{L}*|објект\\p{L}*|ку[ќк]\\p{L}*|плац\\p{L}*|деловн\\p{L}*(?:\\s*простор\\p{L}*)?|простор\\p{L}*)';
const FEE_SCALE_OBJ_CYR_RE = new RegExp(FEE_SCALE_OBJ_CYR_SRC, 'u');
const FEE_SCALE_EN_OBJ_SRC = '(?:flats?|properties|apartments?|units?|visits?|viewings?)';
const FEE_SCALE_EN_OBJ_RE = new RegExp(FEE_SCALE_EN_OBJ_SRC, 'u');
const FEE_SCALE_CYR_WORDS: Record<string, number> = {
  еден: 1, една: 1, едно: 1, два: 2, две: 2, три: 3, четири: 4, пет: 5,
  шест: 6, седум: 7, осум: 8, девет: 9, десет: 10, единаесет: 11,
  дванаесет: 12, тринаесет: 13, четиринаесет: 14, петнаесет: 15,
  шеснаесет: 16, седумнаесет: 17, осумнаесет: 18, деветнаесет: 19, дваесет: 20,
};
const FEE_SCALE_EN_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};
const FEE_SCALE_CYR_WORDS_SORTED = Object.entries(FEE_SCALE_CYR_WORDS).sort((a, b) => b[0].length - a[0].length);
const FEE_SCALE_EN_WORDS_SORTED = Object.entries(FEE_SCALE_EN_WORDS).sort((a, b) => b[0].length - a[0].length);

function feeScaleWordCount(word: string): number | undefined {
  const low = word.toLowerCase();
  if (FEE_SCALE_CYR_WORDS[low] !== undefined) return FEE_SCALE_CYR_WORDS[low];
  if (FEE_SCALE_EN_WORDS[low] !== undefined) return FEE_SCALE_EN_WORDS[low];
  const stripped = low.replace(/(?:те|та|то|от)$/u, '');
  return FEE_SCALE_CYR_WORDS[stripped];
}

/** Fee-acceptance grammar (13:36 class): DOBRO / OK / DA / VO RED / FINE / YES /
 *  MOŽE / SE SOGLASUVAM / PRIFAЌAM — a positive acceptance token, never a
 *  negated agreement, refusal, complaint, why-question or fee objection. */
/** Evaluate a predicate per MESSAGE line: queued TUI lines arrive joined by
 *  a newline, but each line is a separate client message. Combining them let
 *  «RAZGLEDUVAM SVASTA\nSVE E SKAPO» read as one fee complaint. */
function anyLine(text: string, fn: (line: string) => boolean): boolean {
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
  if (lines.length === 0) return false;
  return lines.some(line => fn(line));
}

export function detectFeeAcceptance(text: string): boolean {
  return anyLine(text, detectFeeAcceptanceImpl);
}
function detectFeeAcceptanceImpl(text: string): boolean {
  const flat = text.replace(/\n/g, ' ').trim();
  if (!flat) return false;
  if (detectNegatedAgreement(flat) || detectNegatedFeePay(flat) || detectRejection(flat)) return false;
  if (detectFeeWhy(flat) || detectFeeComplaint(flat) || detectFeeSurprise(flat)) return false;
  if (detectFeeNag(flat) || detectProvisionResistance(flat) || detectFeeChargePushback(flat)) return false;
  const cyr = normalizeMc(flat).toLowerCase();
  // «DA LI …» / «ДАЛИ …» is a yes/no question, never fee acceptance: the
  // bare «да/da» token used to match before the «ли/li» question particle.
  const lead = cyr.replace(/^[^a-z0-9а-шѓќљњѕџ]+/g, '');
  if (lead.startsWith('da li') || lead.startsWith('dali')
    || lead.startsWith('да ли') || lead.startsWith('дали')) return false;
  return /^[^\p{L}]*(?:добро|добар|во\s*ред|ок|океј|да|може|се\s+согласувам|согласувам|прифаќам|fine|yes|ok|okay|moze|soglasuvam|prifakjam)(?![\p{L}])/iu.test(cyr)
    || /^[^\p{L}]*(?:dobro|vo\s+red|okej|moze|soglasuvam|prifakjam|fine|yes|ok|okay)(?![\p{L}])/iu.test(flat);
}

/** Explicit EB numbers a booking request names («63 I 89», «EB 63 and EB 89»). */
export function extractNamedEbs(text: string): number[] {
  const flat = text.replace(/\n/g, ' ');
  const out: number[] = [];
  for (const m of flat.matchAll(/(?<![\d.])(\d{2,3})(?![\d.])/gu)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 10 && n <= 299 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** True when the client asks about the fee ARITHMETIC — per property, the
 *  total for N flats, N × the fee, or whether the fee is per flat/per visit.
 *  State-free (the handler gates the serve; the class table seeds fee context). */
export const detectFeeScalingAsk = memoByText(detectFeeScalingAskImpl);
function detectFeeScalingAskImpl(text: string): boolean {
  const flat = text.replace(/\n/g, ' ').trim();
  if (!flat) return false;
  if (detectFeeWhy(flat) || detectFeeComplaint(flat) || detectFeeSurprise(flat) || detectFeeRules(flat)) return false;
  if (detectFeeNag(flat)) return false;
  if (detectNegatedFeePay(flat) || detectNegatedAgreement(flat) || detectRejection(flat)) return false;
  if (detectProvisionResistance(flat) || detectFeeChargePushback(flat)) return false;
  if (detectFeePaymentAgreement(flat) && !/\?/.test(flat)) return false;
  const raw = flat.toLowerCase();
  const cyr = normalizeMc(flat).toLowerCase();
  const cyrCompact = cyr.replace(/[^\p{L}\p{N}]/gu, '');
  const rawCompact = raw.replace(/[^\p{L}\p{N}]/gu, '');
  // Property measurements and price nouns keep their lanes (pinned siblings:
  // "1000 kvadrata za dva stana", "KOLKU E CENATA ZA 3 STANA ?").
  if (/(?:(?<![\p{L}])(?:квадрат|kvadrat|спалн|spaln)|(?<![\p{L}])(?:м|m)\s*[²2](?![\p{L}\d]))/u.test(cyr)) return false;
  const hasView = FEE_PER_VIEW_ANCHOR_RE.test(cyr)
    || /\b(?:visit|visits|view|views|viewing|viewings)\b/iu.test(raw)
    || /(?:visit|viewing)/u.test(rawCompact);
  if (/(?:цена|цени|cena|ceni|price|prices)/u.test(cyr) && !hasView) return false;
  const count = feeArithmeticCount(flat);
  // Fee-sized amounts: a fee unit/total in denars (50..20 000) or a fee-sized
  // EUR amount (≤100). A EUR figure above 100 is property money, not the fee
  // (pinned: "500 evra po stan", "1000 eur za gledanje na dva stana").
  let hasFeeAmount = false;
  // Grouped thousands may use a space («130 000»), a dot or a comma. Read the
  // whole grouped figure so a property price is never split into a fake
  // fee-sized «130». Bare figures below 300 are listing numbers/EBs («VIDAM 75
  // I 78»), not fee amounts; explicit denar currency keeps the 50..20 000 band.
  for (const m of raw.matchAll(/(?<![\d.,])(\d{1,3}(?:[\s.,]\d{3})+|\d{1,6})(?![\d.,])/gu)) {
    const n = Number(m[1].replace(/[\s.,]/g, ''));
    if (!Number.isFinite(n)) continue;
    const at = m.index ?? 0;
    const tail = raw.slice(at + m[0].length, at + m[0].length + 12);
    const head = raw.slice(Math.max(0, at - 3), at);
    const tailCur = tail.match(/^\s*(€|евра|евр|евро|evra|evr|evro|eur|мкд|mkd|денари|денар|ден|denari|denar|den)(?![\p{L}])/u);
    const cur = tailCur ? tailCur[1]! : (/€\s*$/u.test(head) ? '€' : '');
    const eur = /^(?:€|евр|evr|eur)/u.test(cur);
    const den = /^(?:мкд|mkd|денари|денар|ден|denari|denar|den)/u.test(cur);
    if (eur) {
      if (n > 100) return false;
      if (n >= 1) hasFeeAmount = true;
    } else if (den && n >= 50 && n <= 20000) {
      hasFeeAmount = true;
    } else if (!cur && n >= 300 && n <= 20000) {
      hasFeeAmount = true;
    }
  }
  const hasObject = FEE_SCALE_OBJ_CYR_RE.test(cyr) || FEE_SCALE_EN_OBJ_RE.test(raw) || FEE_SCALE_EN_OBJ_RE.test(rawCompact);
  // Flat/property noun only (not a visit noun): «колку за 10 станови» is
  // arithmetic, while «КОЛКУ ЌЕ МЕ КОСТА 10 ПОСЕТИ?» is the pinned fee-amount
  // disclosure ask and keeps the feeAmount lane.
  const hasFlatObject = /(?:стан\p{L}*|недви[жз]\p{L}*|некретнин\p{L}*|ку[ќк]\p{L}*|плац\p{L}*|објект\p{L}*|простор\p{L}*)/u.test(cyr)
    || /(?:flat|property|properties|apartment|unit)/u.test(raw)
    || /(?:flat|property|apartment|unit)/u.test(rawCompact);
  const perUnit = /(?:(?:по|за)\s*(?:секој|секоја|секое)\s*(?:стан|недви[жз]\p{L}*|посета|разглед\p{L}*|куќ)|по\s*(?:стан|недви[жз]\p{L}*|посета|разглед\p{L}*|куќ)|(?:секој|секоја|секое)\s*(?:стан|недви[жз]\p{L}*|посета|куќ)|за\s*(?:посетата|разглед\p{L}*))/u.test(cyr)
    || /\b(?:per|each|every)\s*(?:flat|property|apartment|unit|visit|viewing)s?\b|\bfor\s+the\s+(?:visit|viewing)\b/iu.test(raw)
    || /(?:per|each|every)(?:flat|property|apartment|unit|visit|viewing)|forthe(?:visit|viewing)/u.test(rawCompact);
  const conditional = /(?:^|[^\p{L}])ако(?![^\p{L}])/u.test(cyr) || cyrCompact.startsWith('ако')
    || /(?:^|[^a-z])if(?:[^a-z]|$)/u.test(raw) || rawCompact.startsWith('if');
  const howMuch = /колку/u.test(cyr) || cyrCompact.includes('колку')
    || /\bhow\s+much\b/iu.test(raw) || rawCompact.includes('howmuch');
  const hasVisitVerb = /(?:посетам|посетиме|посети|разгледам|разгледувам|гледам|видам|погледнам)/u.test(cyr)
    || /(?:look|see|view|visit)/u.test(rawCompact);
  const hasDvata = /(?<![\p{L}])(?:двата|двете)(?![\p{L}])/u.test(cyr);
  if (hasFeeAmount && perUnit) return true;
  if (hasFeeAmount && count !== undefined && count >= 1 && count <= 20
    && (hasObject || hasVisitVerb || perUnit || hasDvata || /[xх*×]/u.test(raw)
      || /[xх*×]|(?<![\p{L}])кс(?![\p{L}])/u.test(cyr))) return true;
  if (count !== undefined && count >= 1 && count <= 20 && conditional
    && (hasObject || hasVisitVerb)) return true;
  if (count !== undefined && count >= 1 && count <= 20 && howMuch
    && (hasFlatObject || perUnit)) return true;
  return false;
}

/** The legacy entry point: the class predicate plus the narrow legacy grammar
 *  for forms outside the class table (twelve old field families). */
export const detectFeePerPropertyAsk = memoByText(detectFeePerPropertyAskImpl);
function detectFeePerPropertyAskImpl(text: string): boolean {
  return detectFeeScalingAsk(text) || detectFeePerPropertyAskLegacy(text);
}

/** True when the burst names the ACT a visit fee is paid for — «посета»,
 *  «гледање», «видам» — the same anchor family the per-property arithmetic
 *  uses. A COUNT ALONE IS NOT A FEE QUESTION (the [11:47] value-compare turn):
 *  «koja e podobra vrednost megu dvete ?» names «двете» and asks which of two
 *  flats is the better buy — «двата/двете» is the client's normal word for the
 *  pair on the table, so the count must be tied to a visit before it can be
 *  read as fee arithmetic.
 */
export function namesVisitAnchor(text: string): boolean {
  return FEE_PER_VIEW_ANCHOR_RE.test((text ?? '').replace(/\n/g, ' '));
}

/** HOW MANY properties the client is multiplying the fee by — «dvata»/«dvete»
 *  → 2, «3 poseti» → 3. Undefined when the burst names no count: the serve
 *  then states the per-property rule without inventing a total. */
const FEE_ARITH_OP_SRC = '(?:[xх*×]|кс|пати|pati)';
const FEE_ARITH_OP_RE = new RegExp(`(?<!\\d)(\\d{1,2})\\s*${FEE_ARITH_OP_SRC}\\s*(\\d{2,5})(?!\\d)`, 'u');
const FEE_ARITH_OP_REV_RE = new RegExp(`(?<!\\d)(\\d{2,5})\\s*${FEE_ARITH_OP_SRC}\\s*(\\d{1,2})(?!\\d)`, 'u');
const FEE_ARITH_DVATA_RE = /(?<![\p{L}])(?:двата|двете)(?![\p{L}])/u;
const FEE_ARITH_EN_DIGIT_RE = new RegExp(`(?<!\\d)(\\d{1,2})\\s*${FEE_SCALE_EN_OBJ_SRC}`, 'u');
const FEE_ARITH_EN_WORD_RE = new RegExp(`(?<![\\p{L}])([a-z]+)\\s*${FEE_SCALE_EN_OBJ_SRC}`, 'u');
const FEE_ARITH_VISIT_DIGIT_RE = new RegExp(`(?<!\\d)(\\d{1,2})\\s*${FEE_SCALE_OBJ_CYR_SRC}`, 'u');
const FEE_ARITH_VISIT_WORD_RE = new RegExp(`(?<![\\p{L}])([\\p{L}]+)\\s*${FEE_SCALE_OBJ_CYR_SRC}`, 'u');
const FEE_ARITH_EN_FUSED_RE = FEE_SCALE_EN_WORDS_SORTED.map(([w, n]) => [new RegExp(`${w}${FEE_SCALE_EN_OBJ_SRC}`, 'u'), n] as const);
const FEE_ARITH_CYR_FUSED_RE = FEE_SCALE_CYR_WORDS_SORTED.map(([w, n]) => [new RegExp(`${w}(?:те|та|то|от)?${FEE_SCALE_OBJ_CYR_SRC}`, 'u'), n] as const);
const FEE_ARITH_MONEY_RE = /(?:€|евр|evr|ден|den|квадрат|kvadrat|(?:м|m)\s*[²2])/u;
const FEE_ARITH_BARE_RE = /(?<![\p{L}])(?:посетам|посетиме|посети|посетил|посетиле|посетувам|посетуваме|posetam|posetime|poseti|posetil|posetile|posetuvam|posetuvame|видам|vidam|видиме|vidime)\s+(?:уште\s+|uste\s+)?(\d{1,2}|[\p{L}]+)(?![\p{L}\d])/u;

export const feeArithmeticCount = memoByText(feeArithmeticCountImpl);
function feeArithmeticCountImpl(text: string): number | undefined {
  const raw = text.replace(/\n/g, ' ').trim().toLowerCase();
  const cyr = normalizeMc(raw);
  if (!raw) return undefined;
  if (FEE_ARITH_DVATA_RE.test(cyr)) return 2;
  const feeAmt = (n: number) => n >= 50 && n <= 20000;
  // N × fee (verbatim arithmetic, any script/operator spelling; spacing-safe).
  const op = raw.match(FEE_ARITH_OP_RE) ?? cyr.match(FEE_ARITH_OP_RE);
  if (op && feeAmt(Number(op[2]))) { const c = Number(op[1]); if (c >= 1 && c <= 20) return c; }
  const opRev = raw.match(FEE_ARITH_OP_REV_RE) ?? cyr.match(FEE_ARITH_OP_REV_RE);
  if (opRev && feeAmt(Number(opRev[1]))) { const c = Number(opRev[2]); if (c >= 1 && c <= 20) return c; }
  // THE OBJECT IS ANY THING A VISIT IS PAID FOR (the [05:13] field capture):
  // «KOLKU TREBA DA PLATAM ZA 3 KUKJI DA VIDAM?» is three visits — 3 × 500 —
  // and the count missed it because the noun list held only стан/посета/објект
  // words. The list is a grammar (stems + inflections) shared by every arm,
  // including the decapitalised/misspelled forms of the class table.
  // English count rows (class table): "10 flats 5000", "ten visits", ...
  const enDigit = raw.match(FEE_ARITH_EN_DIGIT_RE);
  if (enDigit) { const n = Number(enDigit[1]); if (n >= 1 && n <= 20) return n; }
  const enWord = raw.match(FEE_ARITH_EN_WORD_RE);
  if (enWord) { const n = FEE_SCALE_EN_WORDS[enWord[1]]; if (n !== undefined) return n; }
  const rawCompact = raw.replace(/[^\p{L}\p{N}]/gu, '');
  for (const [re, n] of FEE_ARITH_EN_FUSED_RE) {
    if (re.test(rawCompact)) return n;
  }
  // «2 стана» / «3 стана» / «10 станов…» — digits 1..20 (was capped at 9,
  // which made the live 10-flat fee question lose its count).
  const m = cyr.match(FEE_ARITH_VISIT_DIGIT_RE);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 20) return n;
  }
  // WORDED COUNTS COUNT TOO (the [12:00] capture): «АКО ПОСЕТАМ ТРИ ?» is the
  // same as «3 ?», and «три посети» the same as «3 посети». 10/20 included.
  const wordObject = cyr.match(FEE_ARITH_VISIT_WORD_RE);
  if (wordObject) { const n = feeScaleWordCount(wordObject[1]); if (n !== undefined && n >= 1 && n <= 20) return n; }
  // Fused spacing typo of a worded count ("акоразгледамдесетстана").
  const cyrCompact = cyr.replace(/[^\p{L}\p{N}]/gu, '');
  for (const [re, n] of FEE_ARITH_CYR_FUSED_RE) {
    if (re.test(cyrCompact)) return n;
  }
  // THE BARE VISIT-COUNT QUESTION (the [12:00] capture): «АКО ПОСЕТАМ 3 ?» names
  // the visits with a VERB and a figure — no object noun at all, because the
  // subject is the visits already on the table. A MONEY word anywhere keeps the
  // amount lanes (a rate question is not arithmetic), and a figure outside 1–9
  // is an Евидентен број («АКО ПОСЕТАМ 82») — a visit TO 82, not eighty-two
  // visits.
  if (FEE_ARITH_MONEY_RE.test(cyr)) return undefined;
  const bare = cyr.match(FEE_ARITH_BARE_RE);
  if (!bare) return undefined;
  const rawCount = bare[1];
  const n = /^\d+$/u.test(rawCount) ? Number(rawCount) : feeScaleWordCount(rawCount);
  return n !== undefined && n >= 1 && n <= 9 ? n : undefined;
}

// ── Which property / property choice (the [00:06]–[00:08] live burst) ────────
// The transcript: a batch is on screen, the client says "E OVOJ MOZE" (this one
// works), then "ZA KOJ STAN STANUVA ZBOR ?" — and the session answered with the
// FEE copy instead of naming the flat. Two facts are needed to answer like a
// human:
//   1. the CHOICE ("ovoj moze") must ARM the property the client is looking at
//      (the last served card), and
//   2. the WHICH-question must read that anchor and answer EB + city + price,
//      then ask whether the choice still stands.
// Both are one predicate, so the lanes can never disagree about the anchor.

/** True for "this one works" / "I'll take this one" about a SHOWN property.
 *  SECOND-PERSON-THIS forms only (овој/оваа/ова/тој/таа): a bare "moze" is
 *  consent traffic and keeps its lane. A fee object anywhere disqualifies
 *  ("500 den moze?" is a fee question, not a property choice). */
export function detectPropertyChoice(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  const cyr = normalizeMc(flat);
  if (/(?:плат|плаќ|надомест|такс|провизи|денар|denar|евра|evra|\d)/iu.test(cyr)) return false;
  const re = /(?:^|[^\p{L}])(?:е|e)?\s*(?:овој|ovoj|оваа|ovaa|ова|ova|тој|toj|таа|taa)\s+(?:може|moze|ми\s+одговара|mi\s+odgovara|ми\s+се\s+допаѓа|mi\s+se\s+dopagja|е\s+добар|e\s+dobar|е\s+добра|e\s+dobra|го\s+сакам|go\s+sakam)(?=$|[^\p{L}])|(?:^|[^\p{L}])(?:може|moze)\s+(?:овој|ovoj|оваа|ovaa|ова|ova)(?=$|[^\p{L}])/iu;
  return re.test(cyr) || re.test(flat);
}

/** True when the client asks WHICH property is being discussed: "za koj stan
 *  stanuva zbor", "koj stan go izbravme", "za stanot sto go odbravte",
 *  "koe e stanot?", "koj stan mi go pokazavte?". A price/fee question is NOT
 *  this family (its lanes own the amount). */
// ── The caught contradiction (the [02:12] capture) ─────────────────────────
// «PA KAKO NEMA STANOVI DO 1500E ZA KVADRAT VO AERODROM, KOGA OVOJ E EDEN OD
// NIV?» — the client is holding a card Lina served and the no-stock sentence
// she said in the same breath. The turn was answered «Да, директно до
// Аеродром. Точната адреса се открива на денот на посетата» — the WHERE-IS
// lane read the area word and answered a question nobody asked.
//
// A contradiction challenge is (a) a «how come there is none» frame — «PA KAKO
// NEMA», «како нема», «kako toa nema» — carrying STOCK vocabulary or a PROOF
// clause, or (b) any negation of «нема» beside the proof («koga ovoj/ova e
// eden od niv», «veke mi dade/pokaza»). The lane that owns it OWNS the turn:
// apologise, correct with the row's own facts, continue the funnel.
const _contradictionChallengeRe = /(?:(?:^|[^\p{L}])(?:pa\s+)?(?:како|kako)\s+(?:тоа\s+)?(?:нема|nema|немаше|nemase)(?!\s*(?:да|da|време|vreme|проблем|problem|ништо|nisto))|(?:^|[^\p{L}])(?:па\s+)?kako\s+toa|противреч|protivrec|kontradikc|контрадикц)/iu;
const _contradictionStockRe = /(?:стан|станов|stan(?:ovi|ot|ce)?|куќ|kukj|локал|lokal|гарсоњер|garsonjer|плац|plac|понуд|ponud|опции|opcii|оглас|oglas|недвижност|nedviznost)/iu;
const _contradictionProofRe = /(?:кога|koga)\s+(?:овој|оваа|тој|тоа|ovoj|ovaa|toj|toa)(?![\p{L}])|(?:еден|eden)\s+од\s+(?:нив|niv)|веќе\s+ми\s+(?:даде|покаж|испрати)|veke\s+mi\s+(?:dade|pokaz|isprati)|ти\s+ми\s+(?:даде|покаж)|ti\s+mi\s+(?:dade|pokaz)|самиот\s+ми|samiot\s+mi|(?:ти|ti)\s+(?:токму|tokmu|баш)\s+(?:го\s+)?(?:покаж|показ|испрати)/iu;

/** Is the client CHALLENGING a «нема» claim with evidence in hand? */
export function detectStockContradiction(text: string): boolean {
  const flat = text.replace(/\n+/g, ' ').trim();
  if (flat.length < 8) return false;
  const challenge = matchesBoth(_contradictionChallengeRe, flat);
  const stock = matchesBoth(_contradictionStockRe, flat);
  const proof = matchesBoth(_contradictionProofRe, flat);
  if (challenge && (stock || proof)) return true;
  // (b) «…nema…koga ovoj e eden od niv» — the proof clause ALONE carries the
  // accusation, even when the challenge verb is a plain negation.
  return proof && matchesBoth(/(?:нема|nema|немал|nemal)/iu, flat);
}

// ── Is there such a property at all? (the V16K11 capture) ──────────────────
// The client asked for a flat, the serve held the only option in stock (a
// house), and he asked «stance nema?» — a QUESTION about the offer. The turn
// was read as a pick and answered with the visit fee («Посетата е за куќата
// … 300 денари»), so a question became a commitment he never made, and the
// flat he had asked about was never mentioned again. A stock question is a
// TYPE noun inside an EXISTENCE frame («има ли / дали има / нема ли»), asked as
// a question. Every other shape stays out of the lane:
//   · a dismissive («nema veze», «нема врска», «nema problem») is not a stock
//     claim — the phrases are stripped before the read;
//   · a STATEMENT («nema stan, sakam kukja») is a correction, not a question;
//     the «?» or the «ли/li» particle is what makes it an ask;
//   · the caught contradiction («PA KAKO NEMA … KOGA OVOJ …») has its own lane
//     (detectStockContradiction) and is never this one.
const _absenceDismissiveRe = /(?<![\p{L}])(?:нема\s+(?:везе|врска|проблем\p{L}*|ништо|смисла|логика|потреба\p{L}*|зошто)|nema\s+(?:veze|vrska|problem\p{L}*|nisto|smisla|logika|potreba\p{L}*|zosto))(?![\p{L}])/iu;
// The type nouns a client can ask about, with their inflections («stance» is
// «стан» + a diminutive tail — the stem is what the client said).
const _absenceTypeSrc = '(?:стан\\p{L}*|stan\\p{L}*|куќ\\p{L}*|kukj\\p{L}*|гарсоњер\\p{L}*|garsonjer\\p{L}*|плац\\p{L}*|plac\\p{L}*|локал\\p{L}*|lokal\\p{L}*|деловен\\s+простор|deloven\\s+prostor)';
// The existence frame: «има/имате … ли», «дали има», «нема(т/ло)». A bare
// «има» is not the frame — «ima 300 evra» is money, not stock.
// A bare «има» counts only because the message must already be ASKED (the «?»
// or the «ли/li» gate below) and must carry a type noun: «ima 300 evra?» has
// no type, so the money reading is never stolen.
const _absenceFrameSrc = '(?:нема\\p{L}*|nema\\p{L}*|има(?:вме|вте|ше|ле|ат|те)?|imav(?:me|te|se)?|(?:дали|dali)\\s+(?:има(?:вме|вте|ше|ле|ат|те)?|imate|ima))';
// One or two words may sit between the frame and the type («има ли уште
// двособен СТАН», «nema li vo centar stan»).
const _absenceGapSrc = '(?:[^\\p{L}\\n]+\\p{L}+){0,2}[^\\p{L}\\n]*';
// A DEICTIC TYPE IS THE SHOWN SET, NOT THE STOCK (the [23:57] capture): «SAMO
// OVIE DVA STANA GI IMATE SO DVE ILI TRI SPALNI?» asks about the cards just
// served — the counted-inventory lane owns it. «овие/тие/тој/оваа … стан» points
// at rows already on the table; a stock question names the type indefinitely.
const _absenceDeixisRe = new RegExp(
  '(?:^|[^\\p{L}])(?:овие|овој|оваа|тие|тој|таа|оние|оној|ovie|ovoj|ovaa|toa|toj|taa|tie|onie|onoj)'
  + '(?:[^\\p{L}\\n]+\\p{L}+){0,2}[^\\p{L}\\n]*'
  + `(?:${_absenceTypeSrc})`, 'iu');
const _absenceDefiniteRe = new RegExp(
  '(?:^|[^\\p{L}])(?:станот|станов|куќата|куќава|гарсоњерата|плацот|локалот'
  + '|stanot|stanov|kukjata|kukjava|garsonjerata|placot|lokalot'
  + '|деловниот\\s+простор|delovniot\\s+prostor)(?![\\p{L}])', 'iu');
const _absenceAskRe = new RegExp(
  `(?:${_absenceFrameSrc})${_absenceGapSrc}(?:${_absenceTypeSrc})`
  + `|(?:${_absenceTypeSrc})${_absenceGapSrc}(?:${_absenceFrameSrc})`, 'iu');

/** Is the client asking WHETHER a type exists at all («stance nema?», «има ли
 *  стан во Центар?», «nema li kukja do 300?»)? The turn is a question about the
 *  OFFER: it is answered with the stock truth (and never with the visit fee). */
export function detectStockAbsenceAsk(text: string): boolean {
  const flat = String(text ?? '').replace(/\n+/g, ' ').trim();
  if (flat.length < 5) return false;
  // A DESCRIBED SEEN LISTING IS A RECALL, NEVER A STOCK QUESTION: «имавте една
  // гарсоњера таму со кирија од 200 евра» names the flat he saw by unit,
  // category and remembered price. That turn belongs to SEEN_LISTING_RECALL;
  // the stock-absence lane must not intercept it just because «имавте» also
  // opens stock questions.
  if (detectSeenListingRecall(flat)) return false;
  // A question must be ASKED — the «?» or the «ли/li» particle. «NEMA STAN,
  // SAKAM KUKJA» is a correction of the type, and a correction is the funnel's
  // own business (the type lanes), never a stock answer about the old type.
  const eng = flat.toLowerCase();
  const engCompact = eng.replace(/[^a-z0-9]+/gu, '');
  const engStockAsk = /(?<![a-z])(?:do\s+you\s+have|have\s+you\s+got|do\s+you\s+got|tell\s+me|show\s+me|i(?:'m|\s+am)?\s+looking\s+for)\b[^.!?\n]{0,28}?(?<![a-z])(?:flat|apartment|house|home|studio|plot|land|office|business\s+space)(?![a-z])/u.test(eng)
    || /(?<![a-z])(?:flat|apartment|house|home|studio|plot|land|office|business\s+space)(?![a-z])[^.!?\n]{0,28}?(?:do\s+you\s+have|have\s+you\s+got|available|for\s+sale|on\s+sale)/u.test(eng)
    || (/^(?:doyouhave|haveyougot|doyougot|tellme|showme|imlookingfor)/u.test(engCompact)
      && /(?:flat|apartment|house|home|studio|plot|land|office)/u.test(engCompact)
      && /(?:in|available|forsale|onsale|visit|viewing|building|conditions)/u.test(engCompact));
  // A request/recall question can be phrased as an imperative (“кажи ми еден
  // стан имавте…”, “tell me a flat you had…”), without a «?» or «ли».
  const compactCyr = normalizeMc(flat).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  // «имавте» alone can open an ordinary stock question («имавте гарсоњера кај
  // Црногорска амбасада» = a SEARCH ask, never a stock-absence serve). It is
  // an ASK only when the sentence also carries the new-building criterion or
  // the visit-conditions ask this class owns.
  const buildingOrVisit = detectNewBuildingCriterion(flat) || detectVisitConditionsAsk(flat);
  const asked = /\?/u.test(flat)
    || /(?<![\p{L}])(?:ли|li)(?![\p{L}])/iu.test(flat)
    || /(?:^|[^\p{L}])(?:кажи\s+ми|кажи|покажи\s+ми|покажи)(?![\p{L}])/iu.test(flat)
    || (buildingOrVisit && /имавте/u.test(compactCyr))
    || /(?:кажими|покажими)/u.test(compactCyr)
    || engStockAsk;
  if (!asked) return false;
  // Dismissives name no property at all.
  // THE CAUGHT CONTRADICTION IS NEVER THIS LANE (the [02:12] capture): «PA
  // KAKO NEMA STANOVI … KOGA OVOJ E EDEN OD NIV?» carries a type noun and a
  // «нема», so the frames would read it as a stock question — it is the client
  // holding a card against a «нема» we said, and that lane owns the turn.
  if (detectStockContradiction(flat)) return false;
  // A FEATURE QUESTION IS NOT A STOCK QUESTION (the route mirror caught it):
  // «DALI STANOT IMA PARKING?» carries a type noun and an «има», so the frames
  // read it as «is there a flat?» and stole the turn from FEATURE_ASK. The type
  // there is the SUBJECT of a possession sentence about a known property; a
  // stock question only ever asks whether the type EXISTS.
  if (detectFeatureAsk(flat)
    && !detectNewBuildingCriterion(flat) && !detectVisitConditionsAsk(flat)) return false;
  // …and a demonstrative makes the type the one ALREADY SHOWN, while a
  // DEFINITE type («станот», «куќата») is a known property whose features are
  // being asked — a stock question names the type indefinitely.
  if (_absenceDeixisRe.test(flat) || _absenceDeixisRe.test(normalizeMc(flat))) return false;
  if (_absenceDefiniteRe.test(flat) || _absenceDefiniteRe.test(normalizeMc(flat))) return false;
  const clean = flat.replace(new RegExp(_absenceDismissiveRe.source, 'giu'), ' ');
  if (engStockAsk) return true;
  return _absenceAskRe.test(clean) || _absenceAskRe.test(normalizeMc(clean));
}

/** Structural NEW-BUILDING criterion: «нова зграда», «понова зграда»,
 *  «новоградба», «нов објект» and the English «new/newer building /
 *  construction / build», in either script, spaced or fused, with the usual
 *  spelling slips folded through canonicalFold. */
export function detectNewBuildingCriterion(text: string): boolean {
  const raw = String(text ?? '');
  const folded = compactFold(raw);
  if (/(?:но(?:в)?а(?:та)?зград|но(?:в)?о?градба|но(?:в)?о?бjект|но(?:в)?о?бјект)/u.test(folded)) return true;
  const eng = raw.toLowerCase().replace(/[^a-z]+/gu, '');
  return /new(?:er)?(?:building|construction|build)/u.test(eng);
}

/** Structural VISIT-CONDITIONS ask: the conditions/terms/requirements of a
 *  visit (услови(те) за посета, условот за посета, услови за разгледување,
 *  што треба/е потребно за посета, visit conditions / terms of the visit /
 *  what is needed for a visit), in either script and spaced or fused.
 *
 *  THE DEICTIC FOLLOW-UP (Class B): after a line that put the visit terms on
 *  the table, an elliptical «POJASNI GI», «Објасни ги», «Кои услови?» or
 *  «what are the terms?» is the SAME ask — its noun is in the record, not in
 *  the message. `termsOnTable` is the handler's record check (`namesVisitTerms`
 *  on her last line / the session slot); without it the bare follow-up shapes
 *  do nothing and a rent-terms ask is never hijacked. */
export function detectVisitConditionsAsk(text: string, opts: { termsOnTable?: boolean } = {}): boolean {
  const raw = String(text ?? '');
  const flat = raw.replace(/\n/g, ' ');
  const folded = compactFold(flat);
  const eng = flat.toLowerCase();
  // compactFold drops the в between vowels («условите» → «услоите»), so the stem
  // keeps the optional в: усло(в)…
  const hasTerms = /усло(?:в)?/u.test(folded)
    || /(?<![a-z])(?:terms?|conditions?|requirements?)(?![a-z])/u.test(eng);
  const hasVisit = /(?:посет|разглед)/u.test(folded)
    || /(?<![a-z])(?:visit|viewing)(?![a-z])/u.test(eng);
  const hasRent = /(?:изнајм|наем|закуп|кириј|рент)/u.test(folded)
    || /(?<![a-z])rent(?:al|ing)?(?![a-z])/u.test(eng);
  // A fee RESISTANCE / complaint under the words is the ladder's turn, never a terms ask.
  if (detectFeeComplaint(flat) || detectProvisionResistance(flat) || detectFeeNag(flat)) return false;
  // A FEE AGREEMENT IS NEVER A TERMS ASK: «DOBRO, SE SOGLASUVAM SO USLOVITE» names
  // the fee's conditions and accepts them — it proceeds to contact collection.
  if (detectFeePaymentAgreement(flat) || detectFeeAcceptance(flat)) return false;
  if (hasTerms && hasVisit) return true;
  // Fused English spellings («whatarethevisitconditions», «visitconditions»,
  // «whatareyourtermsforavisit») have no word boundary for the arm above.
  const engCompact = eng.replace(/[^a-z]+/gu, '');
  if (/(?:visit|viewing)/u.test(engCompact) && /(?:condition|terms|needed|requirement)/u.test(engCompact)) return true;
  if (hasVisit) {
    if (/потребн/u.test(folded)) return true;
    if (/треба/u.test(folded) && /(?:знам|потреб|услов)/u.test(folded)) return true;
    if (/(?<![a-z])(?:need|needed|necessary|require[sd]?)(?![a-z])/u.test(eng)) return true;
  }
  if (!opts.termsOnTable) return false;
  // A RENT-TERMS ask keeps its own lane (provision.ask.rent), never the visit fee.
  if (hasRent && !hasVisit) return false;
  if (detectFeeWhy(flat)) return false;
  // The terms noun is the subject ONLY in an ask frame: «Кои се тие услови?»,
  // «Кои услови?», «Какви услови?», «what are the terms?», «условите?». A bare
  // mention in a statement (not a question, deictic or explain verb) is not an
  // ask — the fee lanes below own those turns.
  if (hasTerms) {
    const askFrame = /\?/u.test(flat)
      || /(?<![\p{L}\p{N}])(?:кои|која|кое|какви|каков|што|koi|koja|koe|kakvi|kakov|shto|what|which)(?![\p{L}\p{N}])/iu.test(flat)
      || /(?<![\p{L}\p{N}])(?:тие|овие|тиеве|овиеве|these|those)(?![\p{L}\p{N}])/iu.test(flat)
      || /(?<![\p{L}])(?:појасни|објасни|разјасни|кажи|покажи|испиши|наведи|повтори|explain|clarify|show|repeat)(?![\p{L}])/iu.test(normalizeMc(flat))
      || /(?<![a-z])(?:explain|clarify|show|repeat)(?![a-z])/iu.test(flat);
    if (askFrame) return true;
    return false;
  }
  // An imperative that points back at the terms with no noun: «POJASNI GI»,
  // «Објасни ги», «Кажи ми ги», «Разјасни ги», «explain them», «explain».
  const explainBare = /^\s*(?:појасни|објасни|разјасни|објаснувај|кажи|покажи|испиши|наведи|повтори|explain|clarify|show|repeat)(?:\s+(?:ми|mi|ги|gi|го|go|ја|ja|се|se|them|it|the|these|those|тоа|toa|ова|ova|условите|услови|terms|conditions)){0,4}\s*[?!.,]*$/iu;
  // Both scripts: «POJASNI GI» is Latin and normalizes to the Cyrillic verb list.
  return explainBare.test(flat.trim()) || explainBare.test(normalizeMc(flat).trim());
}

export function detectWhichPropertyAsk(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  const cyr = normalizeMc(flat);
  // «NE ZNAM KOJ BROJ BESE» IS A DISCLAIMER, NOT THE NUMBER ASK (the 02:17 Водно
  // capture): the client says he does NOT know the number, and the number-ask
  // arm below read it as «which number is it?» — «ќе ми го кажете ли нејзиниот
  // Евидентен број?» answered a client who had just said he lacks it, and the
  // recall he was describing never ran. The KNOWLEDGE VERB decides: negated →
  // the EB-disclaim family (which asks for the specs he CAN give), asserted →
  // the number ask.
  if (/(?:не\s+знам|ne\s+znam|не\s+знаеш|ne\s+znaes|не\s+знаете|ne\s+znaete|не\s+памтам|ne\s+pamtam|не\s+се\s+сеќавам|ne\s+se\s+sekjavam|не\s+ми\s+текнува|ne\s+mi\s+teknuva)[^.!?\n]{0,26}(?:кој|koj|кое|koe)?\s*(?:број|broj)/iu.test(flat)
      || /(?:не\s+знам|ne\s+znam)[^.!?\n]{0,26}(?:кој|koj|кое|koe)?\s*(?:број|broj)/iu.test(cyr)) {
    return false;
  }
  const re = new RegExp(
    // "za koj stan stanuva zbor / zboruvame / se raboti" and the choice verbs
    '(?:^|[^\\p{L}])(?:за|za)\\s+(?:кој|koj)\\s+(?:стан|stan)(?![\\p{L}])[^.!?\\n]{0,30}'
      + '(?:збор|zbor|станува|stanuva|зборуваме|zboruvame|се\\s+работи|se\\s+raboti|одбрав|odbrav|избрав|izbrav)'
      // "koj stan e toa / go odbrav / mi go pokazavte"
      + '|(?:^|[^\\p{L}])(?:кој|koj)\\s+(?:стан|stan)(?![\\p{L}])[^.!?\\n]{0,24}'
      + '(?:е\\s+тоа|e\\s+toa|е\\s+тоа\\?|го\\s+одбрав|go\\s+odbrav|го\\s+избрав|go\\s+izbrav|ми\\s+го\\s+покажавте|mi\\s+go\\s+pokazavte|зборуваме|zboruvame)'
      // "za stanot sto go odbravte / izbravte"
      + '|(?:^|[^\\p{L}])(?:за|za)\\s+(?:станот|stanot)\\s+(?:што|sto)\\s+(?:го|go)\\s+(?:одбравте|odbravte|избравте|izbravte)'
      // "koe e stanot / koj e stanot"
      + '|(?:^|[^\\p{L}])(?:кое|koe)\\s+(?:е|e)\\s+(?:станот|stanot)(?=$|[^\\p{L}])'
      // A FLAT IS NAMED BY ITS NUMBER (the [22:27] capture): «KOJ BROJ E?» right
      // after she described two flats. The question is WHICH ONE, and it was
      // answered by repeat-serving the card (he asked for the number and got a
      // description he had already read). The number ask is the same family as
      // «за кој стан станува збор» — EB + neighbourhood + price is its answer.
      // GUARD: a BUILDING's number is not a listing («кој број е влезот / на
      // зградата») — those stay out of the family.
      + '|(?:^|[^\\p{L}])(?:кој|koj|кое|koe)\\s+(?:е|e)\\s+(?:бројот|brojot)(?=$|[^\\p{L}])'
      + '|(?:^|[^\\p{L}])(?:кој|koj)\\s+(?:број|broj)\\s+(?:е|e|беше|bese|има|ima)(?=$|[^\\p{L}])(?![^.!?\\n]{0,18}(?:влез|vlez|зграда|zgrada|кат|kat))'
      + '|(?:^|[^\\p{L}])(?:кој|koj|кое|koe)\\s+(?:е|e)\\s+(?:еб|eb|evidenten\\s+broj|Евидентен\\s+број)(?=$|[^\\p{L}])',
    'iu');
  return re.test(cyr) || re.test(flat);
}

// ── Conversation-exit family (the [13:2x] V16K11 ending) ────────────────────
// "ne fala ti / cao" rode the dynamic fallback, whose system prompt FORCE-ENDS
// every answer with a forward question — Lina thanked the client and asked
// whether she can help with anything else AFTER he said goodbye. The exit is
// owned deterministically: a short warm farewell, ending "Се најдобро!", NO
// question, NO re-offer — she helped enough, it is his loss.

const _byeSlotsRe = buildByeSlots();
const _softRefusalSlotsRe = buildSoftRefusalSlots();

// ── NON-CLIENT NOTICES — machine text is never a sales turn ─────────────────
// The bridge hands over whatever sits in Viber's chat list, and that includes
// the app's OWN service traffic: the Drive-backup failure notice, the «ChatGPT
// is in Viber» promo, birthday cards, community announcement titles. Each was
// answered as a client. The [22:28] capture: «There was an error during the
// back up…» got «Здраво. Дали планирате купување на недвижност или барате
// опција за изнајмување?», the bot kept a bogus session for a “client” named
// «Error during backup», and every one of the 17 `outbound/failed` rows is the
// same mistake — 6 × ~8 s of UI automation per notice, ending in `APK send
// error: viber search input not found` (the chat does not exist).
//
// TWO arms, both from the captures:
//   1. THE CHAT IS THE NOTICE. A notification row is titled with the notice
//      text and that same text is then delivered as the message («Happy
//      birthday», «Ready for the week? 📅», «Halloween is coming 🎃»). A real
//      conversation never has its own message as its name.
//   2. VIBER'S OWN COPY — the service and marketing texts actually observed.
const NON_CLIENT_NOTICE_RE = new RegExp([
  /there was an error (?:during|while) the back\s?up/,
  /\bchatgpt is in viber\b/,
  /learn how using\b[\s\S]{0,80}\bin viber\b/,
  // The whole card, never a sentence that merely opens with it: «Happy
  // birthday» / «Happy birthday, Ana» is the card; «Happy birthday to your
  // colleague — I am looking for a flat» is a client and must reach the funnel.
  /^happy birthday(?:[ ,!]+[\p{Lu}][\p{L}'-]*)*[!.]?$/u,
  // The group-message attribution line (chat «Zoran Atanasov», body «from
  // Zoran Atanasov, Saso Kostovski»): names only, no sentence.
  /^from [\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+)?(?:,\s*[\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+)?)*$/u,
].map(r => r.source).join('|'), 'iu');

/** True when the message is VIBER'S OWN MACHINE TEXT, not a human asking for
 *  anything: the chat title repeats as the body, or the body is one of the
 *  service/marketing notices above. Such a turn must be dropped silently —
 *  answering it invents a client, and sending to it fails in the APK. */
export function isNonClientNotice(text: string, chatId?: string): boolean {
  const flat = text.trim().replace(/\s+/gu, ' ');
  if (!flat) return false;
  const name = (chatId ?? '').trim().replace(/\s+/gu, ' ');
  // ARM 1 is for a HEADLINE, not for any coincidence of name and text: a notice
  // title is a phrase (two or more words) or carries an emoji, while a chat
  // named after a single token («lile», a handle the client typed as his name)
  // is a conversation whose message may legitimately repeat it.
  if (name && name === flat && (/\p{So}/u.test(flat) || flat.split(' ').length >= 2)) return true;
  return NON_CLIENT_NOTICE_RE.test(flat);
}

/** True for a PURE conversation-exit burst ("cao", "ne fala ti cao", "чао
 *  пријатно"). A criteria word, digits or a question mark disqualify (those
 *  are search/fee traffic with their own lanes). */
export function detectBye(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat || /\?/.test(flat)) return false;
  return _byeSlotsRe.test(flat);
}

/** True for a BARE soft decline ("ne sakam", "ne fala", "не, благодарам") —
 *  no payment object, no criteria noun, no question. Those carry content
 *  (fee refusal / search change) and keep their lanes. */
export function detectSoftRefusal(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat || /\?/.test(flat)) return false;
  if (detectNegatedFeePay(flat) || detectNegatedAgreement(flat)) return false;
  if (/(?:плат|plakj|plat|стан(?!\p{L})|stan\b|куќ|kukj|цен|cen|кириј|kirij|надомест|nadomest|посет|poset)/iu.test(flat)) return false;
  return _softRefusalSlotsRe.test(flat);
}

// ── Exit final-check family (the V16K11 second capture) ───────────────────
// The client says he is DONE — "Se predomisliv", "ke si piseme drugoat",
// "moram da prekina" — but never got asked the one last-chance question: does
// any offered option have a chance at all? Those bursts rode the dynamic
// fallback into a cold farewell. Owned deterministically: BEFORE any farewell,
// serve the exit.criteria.check bank question; the farewell comes after the
// client's next turn (or his silence). No fee copy, no re-offer list — ONE
// question. Vetoed when the burst names an offer/choice (property traffic).

const _exitCheckSlotsRe = buildExitCheckSlots();
const _exitOfferVetoRe = new RegExp(EXIT_OFFER_VETO_L, 'iu');

export function detectExitCheck(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat || /\?/.test(flat)) return false;
  if (detectBye(flat) || detectSoftRefusal(flat)) return false;   // their own lanes
  if (/(?:плат|plakj|plat|надомест|nadomest|кириј|kirij|посет|poset)/iu.test(flat)) return false;
  if (_exitOfferVetoRe.test(flat)) return false;
  return _exitCheckSlotsRe.test(flat);
}

/** True when the client asks about the arrangement THIS CONVERSATION is making
 *  — «ЗА КОЈА НЕДВИЖНОСТ ПЛАНИРАШ ДА МИ ЗАКАЖЕШ ?» (the [20:54] capture).
 *
 *  The SAME grammar as the recall, opposite time: the question is PRESENT or
 *  FUTURE («планираш», «ќе закажеш», «сакаш да закажеш»), so it asks about the
 *  offer she just made — not about a visit that happened in an earlier chat.
 *  Answering it from the appointments table resurrected a stale booking from
 *  another conversation («Договорената посета е за станот со Евидентен број
 *  79 (Четврток …)» in a chat that had booked nothing). The live session is
 *  the only honest source; with nothing arranged the answer says so.
 *
 *  A PAST marker («прееска», «вчера», «минатиот пат») is the recall lane's, so
 *  this detector refuses it outright. */
export function detectArrangementPlanning(text: string): boolean {
  if (detectArrangementRecall(text) === false) return false;
  const flat = text.trim().replace(/\n+/g, ' ');
  if (/(?:прееска|preeska|вчера|vchera|vcera|минатиот|minatiot|претходно|pretходно)/iu.test(flat)) {
    return false;
  }
  // Present/future planning words, both scripts and both inflections.
  return /(?:планира\p{L}*|planira\p{L}*|ќе\s+закаж\p{L}*|ke\s+zakaz\p{L}*|сака\p{L}*\s+да\s+закаж\p{L}*|saka\p{L}*\s+da\s+zakaz\p{L}*|ќе\s+договор\p{L}*|ke\s+dogovor\p{L}*)/iu.test(flat);
}

/** True when the client asks to see SEVERAL flats in one day — the trigger of
 *  the day route (the owner's 2026-11-11 brief: several visits on one day are
 *  arranged as one non-stop route).
 *
 *  A CHAIN IS NEVER INFERRED FROM THE BATCH ON SCREEN (the [22:03]/[21:03]
 *  Catolica capture): a client who picked ONE flat and gave a term (
 *  «PRVIOT» … «UTRE POPLADNE POSLE 6») was routed through the owners of every
 *  flat ever presented, so the single visit he asked for was never confirmed.
 *  The route starts only when HE says it is several — so this predicate needs
 *  a COLLECTIVE object («двата/трите/сите/неколку/повеќе» + стан/станови, or
 *  «сите што ми ги покажа»), a viewing verb over a collective, or an explicit
 *  count of flats («да видам 3 стана»). A bare «сите» about prices or an area
 *  is somebody else's lane and must not fire.
 */
/** ONE DAY OR SEVERAL? — the client's answer to the multi-property visit
 *  question (the owner's 2026-11-24 brief). «ист ден / сите заедно / во еден
 *  ден» means the whole route happens on one day; «различни денови / подели /
 *  одделно / два дена» means he wants them spread out, and the first group is
 *  arranged now. Everything else (a day name, an hour) is not this answer and
 *  falls through to the ordinary term lanes. */
export function detectVisitDayChoice(text: string): 'same' | 'split' | undefined {
  const t = normalizeMc(text);
  if (!t) return undefined;
  if (/(?<![\p{L}\p{N}])(?:razlicni|различни|разлицни|razdvoi|раздвои|podeli|подели|oddelno|одделно|posebno|посебно|drug\s*den|друг\s*ден|dva\s*dena|два\s*дена|po\s*den|по\s*ден)(?![\p{L}\p{N}])/iu.test(t)) {
    return 'split';
  }
  if (/(?<![\p{L}\p{N}])(?:ist|isti|eden|eden\s*den|ист|исти|еден|еден\s*ден)\s*(?:den|ден)?(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:site\s*zaedno|сите\s*заедно|zaedno|заедно|vo\s*eden\s*den|во\s*еден\s*ден)(?![\p{L}\p{N}])/iu.test(t)) {
    return 'same';
  }
  return undefined;
}

export function detectMultiVisitIntent(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat) return false;
  // «двата стана», «сите станови», «повеќе станови» — the collective NAMES
  // the flats, in either word order the client actually speaks.
  if (/(?:двата|двете|трите|сите|неколку|повеќе|dvata|dvete|trite|site|nekolku|povekje|poveke)\s+(?:стан\p{L}*|станови|недвижност\p{L}*|stan\p{L}*|stanovi|nedviznost\p{L}*)/iu.test(flat)) return true;
  if (/(?:стан\p{L}*|станови|недвижност\p{L}*|stan\p{L}*|stanovi|nedviznost\p{L}*)\s+(?:двата|двете|трите|сите|dvata|dvete|trite|site)/iu.test(flat)) return true;
  // «да ги видам сите/двата» — a viewing verb over the collective.
  if (/(?:видам|видиме|видите|погледам|погледаме|разгледам|разгледаме|гледам|vidam|vidime|vidite|pogledam|pogledame|razgledam|razgledame|gledam)/iu.test(flat)
      && /(?:ги\s+)?(?:двата|двете|трите|сите|dvata|dvete|trite|site)(?!\p{L})/iu.test(flat)) return true;
  // «сите што ми ги покажа» — the whole batch the client was shown. Every
  // token accepts both scripts: a Latin-typed «SITE STO MI GI POKAZA» on a
  // Cyrillic app matched neither spelling of «ми», so the whole-batch plural
  // was read as a single visit.
  if (/(?:сите|site)\s+(?:што|sto)\s+(?:ми|mi)\s+(?:ги|gi)/iu.test(flat)) return true;
  // «и овој и оној» — two named referents.
  if (/(?:и|i)\s+(?:овој|ovoj|оној|onoj|единиот|ediniot)\s+(?:и|i)\s+(?:овој|ovoj|оној|onoj|другиот|drugiot)/iu.test(flat)) return true;
  // An explicit COUNT of flats: «да видам 3 стана» (never a price or a size).
  if (/\b[2-9]\s+(?:стан\p{L}*|stan\p{L}*|станови|stanovi)/iu.test(flat)) return true;
  // THE VISIT VERB FAMILY names the viewing too (the [02:01] field capture):
  // «САКАМ ДА ГИ ПОСЕТАМ 66 И 84» — «посетам/посети/посетиме» was in NO family,
  // so the pair-identity lane answered with an info card and the route never
  // started. Same rule as «да ги видам»: the verb must carry a COLLECTIVE or
  // TWO NAMED FLATS; a bare «сакам да го посетам» stays a single visit.
  // …and the «погледнам/разгледам» stems are the same family as «погледам»:
  // the [09:41] capture's «да ГИ ПОГЛЕДНАМ лично» matched nothing, so the
  // viewing the client asked for in the plural carried no visit verb at all.
  // «РАЗГЛЕДУВАВ» IS BROWSING, NOT VIEWING (the [10:58] capture): «разгледував
  // станови на вашата страница и сакам да прашам за стан со евидентен број 82
  // и 75» names two numbers, so a bare `разглед\p{L}*` stem made the visit
  // intent TRUE and the pair-identity lane refused the turn — one flat was
  // described and the client had to type «А 75 ?». The deliberate viewing forms
  // («да ги разгледам») are kept; the imperfective browsing form is not one.
  const visitVerb = /(?:посет|poset|видам|vidam|видиме|vidime|видите|vidite|поглед\p{L}*|pogled\p{L}*|разглед(?!ува)\p{L}*|razgled(?!uva)\p{L}*|гледам|gledam)/iu.test(flat);
  if (visitVerb && /(?:ги\s+)?(?:двата|двете|трите|сите|dvata|dvete|trite|site)(?!\p{L})/iu.test(flat)) return true;
  // TWO FLATS NAMED, nothing else: «посети 66 и 84», «да ги видам 66, 84 и 77».
  // A pair of NUMBER NOUNS (Евидентен број 66 и 84) is unambiguous; a bare
  // «66 и 84» needs the visit verb beside it, which `visitVerb` just proved.
  if (visitVerb && EB_NAMED_RE.test(flat) && (flat.match(/\d{1,5}/g) ?? []).length >= 2) return true;
  if (visitVerb && /(?<![\p{N}])\d{1,4}\s*(?:,|и|i)\s*\d{1,4}(?![\p{N}])/iu.test(flat)) return true;
  return false;
}

/** A VIEWING VERB OVER THE PLURAL CLITIC — «да ги погледнам», «ајде да ги
 *  видиме», «сакам да ги посетам», «da gi vidam». The clitic «ги» is the
 *  client's OWN plural: it says the verb's object is several things (the flats
 *  on the table), which is the one evidence `detectMultiVisitIntent` was still
 *  missing — every arm there wants a collective noun («двата/сите/… станов») or
 *  two named numbers.
 *
 *  THE [09:41] CAPTURE: «заинтересиран сум за евидентен број 88 и 89» →
 *  «дали се достапни уште становите ?» → «ако се достапни би сакал да ГИ
 *  ПОГЛЕДНАМ лично» was arranged as a ONE-flat visit («Посетата е за станот со
 *  Евидентен број 88 … 500 денари»): the second flat he asked to see, and its
 *  fee, were dropped from the protocol.
 *
 *  THE OBJECT DECIDES WHAT «ги» POINTS AT: «да ги видам ЦЕНИТЕ / условите /
 *  документите» is not a viewing of flats, so a non-property object within the
 *  verb's own object slot stands the detector down. Whether the flats exist is
 *  the CALLER's question — this predicate reads the sentence only, and the
 *  handler requires ≥2 rows on the table before it treats the wish as plural.
 */
const PLURAL_VIEW_VERB_RE = /(?<![\p{L}])(?:ги|gi)\s+(?:видам|видиме|видите|види|vidam|vidime|vidite|pogled\p{L}*|razgled\p{L}*|poset\p{L}*|поглед\p{L}*|разглед\p{L}*|посет\p{L}*)/giu;
// THE REFLEXIVE PLURAL IS THE SAME WISH WITHOUT THE CLITIC (the [16:11]
// capture): «КОГА БИ МОЖЕЛО ДА СЕ ПОГЛЕДНАТ ?» asks when the flats can be
// viewed — one word for the whole set, no «ги» in sight, so the clitic arm
// above declined and the protocol was written as «Посетата е за станот со
// Евидентен број 84» (one visit, one 500-denar fee) for a client who had named
// 84 AND 82 in the same breath.
// The VERB'S OWN ENDING carries the plural: a 3rd-person-plural («се
// погледнат», «се видат», «се посетат») or a 1st-person-plural («да се
// погледнеме», «да се видиме») form. The singular («да се погледне», «се
// гледа») has neither ending, so a real one-flat question stays one-flat.
const REFLEXIVE_PLURAL_VIEW_RE = /(?<![\p{L}])(?:се|se)\s+(?:(?:може(?:ло|ле|ат)?|moze(?:lo|le|at)?)\s+)?(?:(?:да|da)\s+)?(?:поглед|вид|посет|разглед(?!ува)|pogled|vid|poset|razgled(?!uva))\p{L}*(?:ат|at|ме|me)(?![\p{L}])/giu;
const NON_PROPERTY_OBJECT_RE = /(?<![\p{L}])(?:цени|цена|ceni|cena|документ\p{L}*|dokument\p{L}*|услов\p{L}*|uslov\p{L}*|договор\p{L}*|dogovor\p{L}*|сметк\p{L}*|smetk\p{L}*|фактур\p{L}*|faktur\p{L}*|фотографи\p{L}*|fotografii|слики|sliki)/iu;
export function detectPluralViewingWish(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat) return false;
  for (const re of [PLURAL_VIEW_VERB_RE, REFLEXIVE_PLURAL_VIEW_RE]) {
    // A FRESH lastIndex per pattern: these are module-level /g regexes, and a
    // shared one would make two lanes disagree depending on who ran first.
    re.lastIndex = 0;
    for (const m of flat.matchAll(re)) {
      const at = (m.index ?? 0) + m[0].length;
      const after = flat.slice(at, at + 24);
      if (NON_PROPERTY_OBJECT_RE.test(after)) continue;
      return true;
    }
  }
  return false;
}

/** THE CLIENT RELEASES A FLAT THE ROUTE COULD NOT CHAIN («остави го», «откажи
 *  го», «не ми треба повеќе»).
 *
 *  The second-miss copy offers exactly that answer, so it must be READ back:
 *  an owed flat is arranged on the client's word, and a client who says he no
 *  longer wants it must be able to end the obligation — otherwise the offer is
 *  a sentence that does nothing and the flow asks for a term he just refused.
 *  Only ever consulted while a flat is owed (the caller's guard), and the verb
 *  must be ABOUT an object (`остави го / откажи ја / не ми треба повеќе`), so
 *  ordinary talk about leaving a building alone cannot release a visit. */
export function detectParkVisit(text: string): boolean {
  const t = normalizeMc(text);
  if (!t) return false;
  // «остави го / оставете ја / откажи го / откажете ја» — the release verb plus
  // a pronoun for the flat (the client speaks about the one on the table, so
  // «го/ја/тоа/него/овој» is the object, never a random noun).
  if (/(?:остави|оставете|оставиме|откажи|откажете|откажиме)\s+(?:го|ја|тоа|него|неа|овој|оваа)(?!\p{L})/u.test(t)) return true;
  // «не ми треба(ше) повеќе / не ми е потребен» — a need-phrase about the flat.
  if (/(?:не\s+ми\s+треба|не\s+ми\s+требаше|не\s+ми\s+е\s+потребен|не\s+ми\s+се\s+допаѓа\s+веќе)/u.test(t)
      && /(?:повеќе|веќе|тој|таа|него|неа|станот|становите)/u.test(t)) return true;
  return false;
}

/** THE FLATS THE CLIENT NAMED, in his own order — the ones a plural visit is
 *  ABOUT.
 *
 *  THE [06:33] CAPTURE: «BI GI POSETIL 57 I 59 AKO SE SLOBODNI» was answered
 *  with «Посетата е за становите со Евидентни броеви 57, 42 и 59 … За 3
 *  недвижности тоа е вкупно 900 денари» — two flats asked for, three served,
 *  and a fee for a visit nobody requested. The visit set was built from ALL the
 *  cards on the table (`currentBatch` + `presentedIds`), so a client who picks
 *  the two he wants pays for the pair's partner as well.
 *
 *  Only numbers that are ON SCREEN count as a named flat: the same digits in
 *  «до 200 000 евра» or «72 м2» are a quantity, and a number matching no card
 *  (a phone, a year) names nothing the visit could be for. The unit beside the
 *  figure decides that, and a bare «57 и 59» between a visit verb is the
 *  numbering the client actually reads off the cards. */
export function namedVisitEbs(text: string, shown: readonly number[]): number[] {
  const live = new Set(shown.filter(n => Number.isFinite(n) && n > 0));
  if (live.size === 0) return [];
  const out: number[] = [];
  for (const m of text.matchAll(/(?<![\p{N}])(\d{1,5})(?![\p{N}])/gu)) {
    const n = Number(m[1]);
    if (!live.has(n) || out.includes(n)) continue;
    const at = m.index ?? 0;
    const before = text.slice(Math.max(0, at - 24), at);
    const after = text.slice(at + m[1]!.length, at + m[1]!.length + 24);
    // A FIGURE WITH A UNIT (OR A CLOCK) IS NOT AN EB.
    if (/^\s*(?:евра|evra|€|денари|denari|денарот|м2|м²|m2|m²|квадрат\p{L}*|kvadrat\p{L}*|спалн\p{L}*|sobi|соби|соба|кат\p{L}*|:\d)/iu.test(after)) continue;
    if (/(?:евра|evra|€|денари|denari|квадрат\p{L}*|kvadrat\p{L}*|спалн\p{L}*|sobi|соби)\s*$/iu.test(before)) continue;
    // A GLUED SEPARATOR IS A FRAGMENT, A SPACED ONE IS A LIST (the [05:11]
    // capture): «SAKAM DA GI VIDAM 42 , 59 I 56» is three flats, and the old
    // guard read every number after a comma or a space as a clock/date
    // fragment — only 42 and 56 survived, so the fee named two and the third
    // owner was never asked. «19:30», «5.5» and «1,5» stay fragments (the
    // separator is GLUED to the digits); «42, 59», «42 , 59» and «42 59» are
    // an enumeration. A date's inner groups are still rejected because their
    // separator is glued («24.11.2026»).
    if (/[:.,]$/u.test(before)) continue;
    // …AND THE OPENING GROUP OF A DATE IS A FRAGMENT FROM THE OTHER SIDE:
    // «24.11.2026» has no separator BEFORE its 24, so the leading guard alone
    // read the day as an EB (the audit sweep caught it). A separator GLUED to
    // the next group is a date/time, never a list.
    if (/^[.,/:-]\d/u.test(after)) continue;
    // A THOUSANDS GROUP IS ONE BIGGER FIGURE, not an EB followed by one:
    // «57 000 евра» is a price whose first group happens to equal a card.
    if (/^\s\d{3}(?!\d)/u.test(after)) continue;
    out.push(n);
  }
  return out;
}

/** True when the client asks for MORE OF THE SAME, near (or instead of) what
 *  he has just been shown — «НАКАЈ АЕРОДРОМ ИМАШ НЕШТО СЛИЧНО ?» (the [21:05]
 *  capture). The word «слично» is the client's own "similar to the offer", so
 *  the turn is a SEARCH pivot, never a which-side-of-X question about the
 *  property on the table — the surroundings lane read «накај» as a side word
 *  and answered with the location of a CENTRAL property (a landmark and a maps
 *  pin for a client asking about Аеродром). */
export function detectSimilarAsk(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat) return false;
  // TWO SHAPES, both the client's own words: the bare «нешто слично / налик»
  // and an existence verb plus a similarity adjective within one clause
  // («имате ли слични станови»). A BARE «слична цена» is not this lane — the
  // similarity word needs the offer frame around it.
  return /(?:нешто\s+слично|neshto\s+slicno|nesto\s+slicno|налик|nalik)/iu.test(flat)
    || /(?:има\p{L}*|ima\p{L}*)\s+[^.!?\n]{0,24}(?:сличн\p{L}*|slicn\p{L}*)/iu.test(flat);
}

/** True when the message NAMES A LISTING NUMBER («ЕВИДЕНТЕН БРОЈ 66», «EB 42»).
 *  The lanes that talk about an UNIDENTIFIED listing (the number-forget recall,
 *  the seen-listing archive ack) stand down on it: a client who says the number
 *  has already identified the row, so "which one did you see" is the wrong turn.
 *  It must NOT read a PRICE as one: inferPropertyId() takes the thousands group
 *  of «за 130 000» as EB 130, which silently disabled the seen-listing lane for
 *  the [19:44] capture («IMAVTE EDNA KUKJA VO SKOPJE SEVER ZA 130 000» → «Колку
 *  спални соби…»). Only a NUMBER NOUN marks an EB. Exported because the ROUTE
 *  MIRROR applies the very same exclusion — two copies would drift the way the
 *  mirror always drifts when it re-implements a guard. */
export const EB_NAMED_RE = /(?<![\p{L}\p{N}])(?:евидентен\s*)?(?:број|broj|еб|eb)\s*[:.]?\s*\d{1,5}(?!\d)/iu;

/** True when the client HELPS us find a listing he saw but cannot identify —
 *  «НЕ И ГО ПАМТАМ БРОЈОТ, АМА ЗНАМ ДЕКА ИМАШЕ ДОБРА ЦЕНА» (the [20:51]
 *  capture). The number is unknown on purpose: the sentence is not a search
 *  opening and not praise of a card — it is the client answering "which one
 *  do you mean?" with what he DOES remember. The lane must use the context it
 *  already holds (category + the place he named) to FIND that listing, never
 *  offer a visit for a property nobody has identified and never ask the money
 *  clarify question about a viewing fee.
 *
 *  Both scripts, latinised spellings, and the negated-clitic word orders
 *  («бројот не го памтам»). */
export function detectNumberUnknownRecall(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat) return false;
  // THE CLITIC CLUSTER IS TWO DEEP: «не И ГО памтам бројот» carries the dative
  // «и» before the accusative «го», and a one-clitic pattern missed the exact
  // field sentence.
  // «НЕ МОЖАМ ДА СЕ СЕТАМ НА БРОЈОТ» (the operator's 2026-11-13 [02:40]
  // capture) is the SAME statement as «не се сеќавам» and was the one spelling
  // the family did not know — so the client who had just described a house he
  // saw in Скопје Север was treated as a NEW search and grilled for bedrooms
  // and a price instead of being shown the house again. Both scripts, both
  // verbs: сет- (сетам/сетувам/сеќавам) and its Latin forms, with or without
  // the «можам да» frame.
  const forget = /(?:не|ne)\s+(?:(?:го|go|и|i|ja|ја|ми|mi|му|mu)\s+){0,2}(?:можам\s+да\s+се\s+сет|mozam\s+da\s+se\s+set|(?:у|за|при)?памт\p{L}*|(?:u|za|pri)?pamt\p{L}*|се\s+сет\p{L}*|se\s+set\p{L}*|се\s+сек\p{L}*|se\s+sek\p{L}*|текнува|teknuva|знам|znam)/iu;
  const unknown = /(?:не\s+го\s+знам|не\s+и\s+го\s+знам|не\s+ми\s+текнува|ne\s+go\s+znam|ne\s+mi\s+teknuva|не\s+знам\s+(?:точно\s+)?(?:кој|koja|која)|ne\s+znam\s+(?:tochno\s+)?(?:koj|koja))/iu;
  const number = /(?:бро\p{L}*|bro\p{L}*|eb|движност\p{L}*|dviznost)/iu;
  return (forget.test(flat) || unknown.test(flat)) && number.test(flat);
}

/** True when the client asks WHICH FLAT an arrangement/visit was for — a
 *  RECALL question about something already agreed, never consent and never a
 *  new search.
 *
 *  The [01:2x] capture: «ZA KOJ STAN TI KAZAV DA DOGOVORIS PREESKA ?» (for
 *  which flat did I tell you to arrange yesterday?) carries a flat noun and an
 *  arrangement verb, so `detectVisitRequest` read it as a visit order and the
 *  fee-agreement lane opened CONTACT COLLECTION — asking a client who was
 *  checking his own booking for his phone number. The answer he needs is the
 *  Евидентен број of the visit already arranged.
 *
 *  THREE PARTS, all required: a FLAT object, a WHICH word, and the arranging
 *  verb family (договори/закажи/резервирај/термин). «DOGOVORI GO 69» has no
 *  WHICH word (that is a command), and «ZA KOJ STAN E?» has no arranging verb
 *  (that is the where-is lane). */
export function detectArrangementRecall(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat) return false;
  // BOTH SCRIPTS for every noun: the capture is typed in Latin, but the same
  // question arrives in Cyrillic («ЗА КОЈ СТАН ТИ КАЖАВ ДА ДОГОВОРИШ?») and a
  // Latin-only stem silently answered it with the contact ask again.
  const flatNoun = /(?<![\p{L}\p{N}])(?:stan\p{L}*|стан\p{L}*|апартман\p{L}*|apartman\p{L}*|гарсоњер\p{L}*|garso\p{L}*|недвижност\p{L}*|nedviznost\p{L}*)(?![\p{L}\p{N}])/iu;
  const which = /(?<![\p{L}\p{N}])(?:za\s+koj|за\s+кој|koj|кој|koja|која|koe|кое)(?![\p{L}\p{N}])/iu;
  const arranging = /(?:договор\p{L}*|dogovor\p{L}*|закаж\p{L}*|заказ\p{L}*|zakaz\p{L}*|резервир\p{L}*|rezervir\p{L}*|термин\p{L}*|termin\p{L}*)/iu;
  return flatNoun.test(flat) && which.test(flat) && arranging.test(flat);
}

/** True when the client asks WHEN a visit could happen ("KOGA BI MOZELO DA
 *  SE POSETI", "koga moze poseta?") — a timing QUESTION, not a visit command.
 *  The [19:56] bug: the closing catch-all read the visit noun as visit
 *  interest that "doubles as the confirmation" and served the fee script,
 *  skipping the owner-contact confirmation the funnel promises. These get
 *  the confirm ask (visit.confirm.ask); the fee comes only after the client
 *  AGREES ("во ред", "се согласувам"). Guards:
 *  - a concrete time/date (detectVisitTime: "утре во 12") is a real answer
 *    to the scheduling ask, not a timing question → not ours;
 *  - an imperative ("договори ми", "закажи") is a visit COMMAND → the
 *    command lane keeps it;
 *  - fee words make it fee traffic (its own lanes own it).
 *  Uses VIEWING_NOUN_SRC so every visit spelling stays in sync. */
function detectVisitTimingQuestionImpl(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat) return false;
  if (detectVisitTime(flat) !== undefined) return false; // concrete time = scheduling answer
  // Cyrillic \b sweep: the \\b around закаж/договор/ден/ли never bound —
  // JS \\b is ASCII-only. \p{L} lookarounds replace the dead arms.
  if (/(?<![\p{L}\p{N}])(?:закаж|zakazh?|zakaz)\p{L}*|(?<![\p{L}\p{N}])(?:договор[еи]|dogovor[ei])\s*(?:ми|me)(?![\p{L}\p{N}])/iu.test(flat)) return false; // imperative command
  if (/(?:надомест|nadomest|такс|taks|плат|plakj|plat|денар\p{L}*|denar\p{L}*|ден(?!\p{L})|\bden\b|евр\p{L}*|evr\p{L}*|proviz|провизи)/iu.test(flat)) return false; // fee traffic
  // A BARE WHEN-QUESTION IS THE SAME QUESTION (the [09:56] field capture):
  // «КОГА БИ МОЖЕЛО ?» — no visit noun, no viewing verb, because the visit IS
  // the subject of the turn (a card is on the table). The lane used to demand a
  // visit reference, so the line fell through to the model and the client got a
  // generated paragraph instead of the protocol. AGENTS §4r: the family is the
  // QUESTION, not one of its spellings — strip the fillers and read what is
  // left. Guards above already sent concrete times and fee traffic away.
  const bareWhen = /^(?:[аa]\s+)?(?:па\s+)?(?:кога|koga)(?:\s+(?:би|па|тоа|ке|ќе|е|bi|toa)){0,2}(?:\s+(?:може|можело|можеше|биде|moze|mozelo|mozese|bide))?\s*[?!.…]*$/iu;
  if (bareWhen.test(flat) || bareWhen.test(normalizeMc(flat))) return true;
  const timingQ = '(?:кога|koga)';
  // Visit NOUN (poseta/pokaz/vlez/…) OR visit VERB (poglednam/gledam) —
  // "koga mozam da ja poglednam?" has no noun but is the same timing question.
  // …and the MODAL VIEWING arms (the [21:28] capture: «KOGA MOZE DA SE VIDI ?»
  // matched none of them, so the turn fell out of this lane and into a fresh
  // presentation that announced the area empty). Only the da+se/ja/go+вид
  // shape — a bare `vid\p{L}*` would swallow «koga go vidov na sajtot», which
  // is a recall, not a viewing question.
  // …and the CYRILLIC «погледн» family was missing (the [16:11] capture): «КОГА
  // БИ МОЖЕЛО ДА СЕ ПОГЛЕДНАТ ?» is the same when-question as the Latin
  // «pogledn» arm beside it, but every Cyrillic spelling of the verb —
  // погледнам / погледнеме / погледнат / погледнав — matched nothing, so with
  // the fee already disclosed the turn fell into the fee-agreement lane and the
  // client was asked for his name and phone instead of being offered a term.
  const visitRef = '(?:' + VIEWING_NOUN_SRC + '|pogledn\\p{L}*|погледн\\p{L}*|гледа\\p{L}*|gledn\\p{L}*'
    + '|da\\s+se\\s+vid\\p{L}*|да\\s+се\\s+вид\\p{L}*'
    + '|da\\s+ja\\s+vid\\p{L}*|да\\s+ја\\s+вид\\p{L}*'
    + '|da\\s+go\\s+vid\\p{L}*|да\\s+го\\s+вид\\p{L}*)';
  return new RegExp(
    '(?<![\\p{L}\\p{N}])' + timingQ + '[^.!?,\\n]{0,40}' + visitRef,
    'iu',
  ).test(flat) || new RegExp(
    '(?<![\\p{L}\\p{N}])' + visitRef + '[^.!?,\\n]{0,40}' + timingQ,
    'iu',
  ).test(flat);
}

// Bare fee pushback — statement-shaped, NO question word: "NAPLAKJATE ZA
// POSETA", "naplakjuvate za poseta", "наплатувате надомест". The 13:01
// transcript bug: this used to substring-match the provision-who detector
// ("naPLAKJAte" contains "plakja") and Lina served notary/lawyer CONTRACT
// terms to a client complaining about the viewing fee. 2nd-person charge
// forms + a fee object in the same breath. Genuine questions (dali/kolku
// anywhere) are EXCLUDED — they fall to the classifier's fee-amount family.
const FEE_WHY_BARE_RE =
  /(?:наплаќа|наплатува|naplakja|naplakate|naplakjuva|naplatuva)(?:те|te|ат|at)?\s+(?:(?:за|za)\s+)?(?:[\d.,]+\s*)?(?:посет|poset|надомест|nadomest|денар|denar|ден|den|евр|evr)/iu;

function bareFeeWhy(flat: string): boolean {
  // genuine question shapes go to the classifier instead — dali/kolku (yes-no
  // and amount), koga (WHEN is it paid = logistics), li/ли (yes-no particle)
  if (/(?<![\p{L}\p{N}])(?:dali|kolku|koga|li|ли)(?![\p{L}\p{N}])/iu.test(flat)) return false;
  return FEE_WHY_BARE_RE.test(flat);
}

// Fee SURPRISE — the reaction to learning visits cost money: "AUUU OVA E
// NESTO NOVO", "ova e novo za mene". Same intent as prv-pat-slusham (already
// in FEE_WHY_RE): the client met the fee protocol for the first time and
// needs the REASONS, not contract terms. NEVER state-gated inside this
// detector — "imate nesto novo vo karpos?" (property ask) must not fire —
// callers gate it to closing, where a fee was just disclosed.
const FEE_SURPRISE_RE =
  /(?:ов[ааие]|ova|т[оo]а|toa)\s+(?:е|e)\s+(?:нешто\s+|несто\s+|nesto\s+|nesto\s+)?(?:нов[оаи]|nov[oaie])|(?:ново|novo)\s+(?:за|za)\s+(?:мене|mene)|(?:нешто|несто|nesto|nesto)\s+(?:нов[оаи]|nov[oaie])\s+(?:за|za)\s+(?:мене|mene)|(?:ova\s+|ова\s+)?(?:nova|нова)\s+(?:(?:praksa|pravka|praktika|пракса|правка|практика)\p{L}*)/iu;

/** True when the message is the fee-surprise reaction ("ova e nesto novo").
 *  Callers MUST gate on state === 'closing' — outside a fee context this
 *  pattern must never route to fee.why. */
export const detectFeeSurprise = memoByText(detectFeeSurpriseImpl);
function detectFeeSurpriseImpl(text: string): boolean {
  return FEE_SURPRISE_RE.test(text.replace(/\n/g, ' ')) || extFires('fee-surprise', text.replace(/\n/g, ' '));
}

// Price complaints about the viewing fee ("скупо", "500 денари за посета?", "50
// станови за 25000 ден"). The client isn't REFUSING — they're questioning the
// value/price of the fee itself. These should get the fee.why rationale (the
// fee is a filter for real clients, symbolic for serious ones), NOT the refusal
// ladder that pivots to alternative properties. Latin + Cyrillic.
// THE BARE EXPENSE ARM IS WORD-INITIAL: «поскапо» is the COMPARATIVE ("pricier",
// a price-direction ask), and the unanchored `скап\w*` read it as "expensive" —
// so «МИСЛЕВ ПОСКАПО КАЈ БРОЗ КАФЕ» and «НЕМОРА ПОЕФТИНИ ДАЈ МИ ПОСКАПО»
// climbed the VISIT-FEE ladder instead of searching (the [01:49]/[01:50] field
// capture: a client asking for dearer flats got the fee rationale). The
// lookbehind keeps every real complaint ("скапо е", "многу скупо") while
// «по/нај/пре+скап» comparatives stay out.
const FEE_COMPLAINT_RE = /(?:(?<![\p{L}])(?:скуп|скап|скупо)\p{L}*|надомест\w*[^.!?\n]{0,40}(?:зошто|што|која|вклуч|содржи|поент|постиг|смисла)\w*|(?:надомест|посета|платим|плаќам|платам)(?:.*?(?:скуп|скап|неприступн|премал|повеќе|недостат))|(?:5\d{2}|3\d{2})\s*(?:ден|денар|евр|еура|мкд|denari).*?(?:скуп|скап|повеќе|неприступн)|(?:(?<![\p{L}\p{N}])50\s+стан|стан.*(?<![\p{L}\p{N}])50(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])50(?![\p{L}\p{N}]).*стан).*(?:\d+\s*(?:ден|денар|евр|мкд))|надомест.*(?:\d+)\s*(?:денари).*?(?:скуп|скап|повеќе|непостиг))/iu;
// Also catch direct price-complaint markers: the fee amount + "too expensive"
const FEE_PRICE_COMPLAINT_RE = /(?:(?:500|300)\s*(?:денари|ден|мкд|mkd|ден\.))[^.!?\n]{0,60}(?:скуп|скап|неприступн|премал|повеќе|жеш|недостат|nadvoz)/iu;

// Fee-amount counter-offer (10:18): the client DISPUTES the fee Lina just
// quoted, using Lina's own vocabulary — "10 EVRA NE E BAS SIMBOLICNA CENA.
// 1 EVRO E SIMBOLICNA CENA ?". The trailing "cena ?" made detectPriceAsk
// claim it, so the INFO block answered with the PROPERTY price (143.000) —
// abandoning the fee talk mid-persuasion. Family: a fee object (надомест/
// poseta/evra/denari — the amounts Lina herself quotes) + a dismissal of
// the symbolic framing (не е симболична / ne e bas simbolichna / Skapo E /
// nema da platam). The text may CONTAIN "cena" — that is the client echoing
// the phrase, not asking the property's price.
// Both word orders: the client may state the objection first ("ne e
// simbolichna taa taksa…") or name the fee first ("10 evra ne e…").
const FEE_COUNTER_OBJ = '(?:надомест|надоместот|nadomest\\w*|poseta\\w*|посет\\w*|taksa\\w*|такса\\w*|тие\\s+пари|tie\\s+pari|разглед\\w*|razgled\\w*|гледањ\\w*|gledanj\\w*|преглед\\w*|pregled\\w*|десет\\s+евр\\w*|deset\\s+evr\\w*|\\d\\s*e(?!\\p{L})|\\d\\s*(?:евр\\w*|евра|evr\\w*|evra)|\\d\\s*(?:ден\\w*|денар|den\\w*|denar))';
const FEE_COUNTER_DIS = '(?:'
  // symbolic-fee rejection, both scripts, both spellings (сим-/симв-)
  + 'не\\s+е\\s+(?:(?:бас|bas)\\s+)?(?:\\p{L}+\\s+)?(?:симболич|символич)'
  + '|(?:simbolic|simvolich)\\w*\\s*(?:cen\\w*\\s*\\?|ne\\s+e)'
  + '|ne\\s+e\\s+(?:(?:bas)\\s+)?(?:\\p{L}+\\s+)?(?:simbolic|simvolich)'
  // consequence idioms: the fee is better spent on coffee/beer/lunch/gas
  + '|(?:купувам|си\\s+купувам|си\\s+купам|купам)\\s+(?:\\p{L}+\\s+|\\d+\\s+)?(?:кафе\\w*|пиво|ручек)'
  + '|(?:ke\\s+)?(?:si\\s+)?kup(?:uv)?am\\s+(?:\\p{L}+\\s+|\\d+\\s+)?(?:kafe\\w*|pivo|rucek)'
  + '|(?:подобро|podobro)\\s+(?:на|na)\\s+(?:кафе\\w*|kafe\\w*|пиво|pivo|кафуле|kafule)'
  + '|(?:пијам|pijam)\\s+(?:кафе\\w*|kafe\\w*|пиво|pivo)'
  + '|(?:кафе\\w*|kafe\\w*|пиво|pivo)(?:\\s+(?:ке|ќе|ke))?\\s+(?:пијам|pijam)'
  + '|(?:бензин|benzin|гориво|gorivo)\\s+(?:до|do)\\s+\\p{L}{3,}'
  + '|(?:кафе\\w*|kafe\\w*|пиво|pivo)[^.\\n]{0,25}(?:пијам|pijam|купам|kupam|купувам|kupuvam)'
  // too-much families
  + '|премногу|premnogu|mno+gu|мно+гу'
  + '|(?:(?:е|e)\\s*)?многу\\s+(?:за\\s+(?:една\\s+)?посета)'
  + '|(?:e\\s*)?mnogu\\s+(?:za\\s+(?:edna\\s+)?poseta)'
  + '|(?:\\d)\\s*(?:евро|евра|evro|evra)\\s+(?:тогаш|togash)'
  + ')';
const FEE_AMOUNT_COUNTER_RE = new RegExp(
  // Window allows crossing ONE ?/! ("10 евро за 5 минути гледање? Па не е…"):
  // fee complaints are one-liners, capped at 80/60 chars, periods stay hard stops.
  FEE_COUNTER_OBJ + '[^.\\n]{0,80}' + FEE_COUNTER_DIS
  + '|' + FEE_COUNTER_DIS + '[^.\\n]{0,60}' + FEE_COUNTER_OBJ,
  'iu');

// Fee-grammar for the unspecific family: [dispute adverb] × [fee noun] —
// "skapo e za poseta" (no amount), "taksa e skapa", "10 evrata e skapo za"
// razgleduvanje". One script, folded at call time; bounded window (40 chars)
// so "stanot e skapo" can never fire it.
const FEE_GRAMMAR_RE = new RegExp(
  '(?:скап|skap|премногу|premnogu|многу|mnogu)' +
  '[^.!?\\n]{0,40}' +
  '(?:надомест\\w*|nadomest\\w*|посет\\w*|poseta\\w*|такса\\w*|taksa\\w*)' +
  // noun-first word order: "10 evrata e skapo samo za da mi ja otvorite vratata"
  '|' +
  '(?:надомест\\w*|nadomest\\w*|посет\\w*|poseta\\w*|такса\\w*|taksa\\w*|\\d\\s*(?:евр\\w*|евра|evr\\w*|evra|ден\\w*|денар|den\\w*|denar))' +
  '[^.\\n]{0,60}' +
  '(?:скап|skap|премногу|premnogu)',
  'iu');
export const detectFeeComplaint = memoByText(detectFeeComplaintImpl);
function detectFeeComplaintImpl(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  // A cheap-price compliment is the opposite of a fee complaint (valence veto).
  if (isCheapPriceEval(flat)) return false;
  // Multiplication TOTAL-COST complaint (the [09:0x] V16K11 transcript):
  // "ako gledam 10 stana toa se 5000 od moj djeb za razgleduvanje" — fee ×
  // visits arithmetic about the viewing fee, read as INTERESTED (the amount
  // re-triggered the search machinery). Property math about the FEE, never the
  // property price → the fee-why rationale lane. BOTH scripts (the Cyrillic
  // forms are literal here; the Latin source constant never rides through
  // matchesBoth).
  // Total-cost arithmetic is a COMPLAINT only when the client pins their own
  // spend ("na gladno", "od moj djeb") or adds another complaint marker; the
  // neutral total ("10 flats = 3000") is the fee-arithmetic class and keeps
  // the arithmetic answer. Pinned gripe shapes stay complaints.
  if (_feeTotalCostSlotsRe.test(flat)) {
    return /(?<![\p{L}\p{N}])(?:џеб\p{L}*|dj?z?eb\w*|на\s+гладно|na\s+gladno|за\s+ништо|za\s+nishto|за\s+нисо|za\s+нисо|бадава|badava)(?![\p{L}\p{N}])/iu.test(flat)
      || FEE_COMPLAINT_RE.test(flat) || matchesBoth(FEE_PRICE_COMPLAINT_RE, flat)
      || FEE_AMOUNT_COUNTER_RE.test(flat) || matchesBoth(FEE_GRAMMAR_RE, flat);
  }
  return FEE_COMPLAINT_RE.test(flat) || matchesBoth(FEE_PRICE_COMPLAINT_RE, flat) || FEE_AMOUNT_COUNTER_RE.test(flat) || matchesBoth(FEE_GRAMMAR_RE, flat);
}

const _feeTotalCostSlotsRe = buildFeeTotalCostSlots();

// A position pick among the presented closest matches: "првиот" / "вториот"
// ("да, првиот е тој"). Latin + Cyrillic. "прва" (feminine) is too loose
// ("прва населба"…) — require the -от/-та/-и definite forms.
const LOCATE_PICK_RE = /(првиот|првата|вториот|втората|prviot|prvata|vtoriot|vtorata)/iu;

export function detectLocatePick(text: string): number | undefined {
  const m = text.match(LOCATE_PICK_RE);
  if (!m) return undefined;
  const w = m[0].toLowerCase();
  if (w.startsWith('прв') || w.startsWith('prv')) return 0;
  if (w.startsWith('втор') || w.startsWith('vtor')) return 1;
  return undefined;
}

// A bare need for a place WITHOUT any extracted detail (no service marker, no
// location/bedrooms/budget): "ми треба стан", "MI TREBA STANCE". This must
// still start the funnel — idle -> discovery, where the intent question is
// asked — instead of dead-ending in idle as STAY. Negated forms ("не сакам
// стан") are NOT a need.
const NEED_STAN_RE =
  /(ми\s+треба|треба\s+ми|mi\s+treba|treba\s+mi|барам|baram|сакам|sakam|имаш\s+ли|imas\s+li|требаат|trebaat|need)[^.!?\n]{0,30}(стан|станче|стани|stan|stance|stani|куќа|кука|kukja|kuka|апартман|apartment)/i;
const NEED_NEGATION_RE = /(не|не)\s+(ми\s+треба|треба\s+ми|барам|барам|сакам|сакам|имаш\s+ли|имас\s+ли)/i;

// PURE GREETING whitelist — shared source of truth for "only a hello"
// (possibly + how-are-you): greeting tokens + filler/emoji/punctuation, never
// digits (budgets), property vocabulary or content questions. Consumers:
//   - the handler's reset-greeting consumer (no-eat rule, [12:32])
//   - deterministicClassify's greeting ownership (idle/intent — the 15:12 TUI
//     capture "ZDRAVO" must never need an LLM round-trip to say "Повелете")
// THE WHOLE DAY IS GREETED (the [23:40] capture): an owner opening the chat in
// the evening writes «DOBRO VECER» / «Добро вечер» — the whitelist knew only
// the morning forms, so his courtesy fell through to «Не разбрав». Same family,
// every hour.
// THE HOW-ARE-YOU FAMILY IS A GREETING IN EVERY SPELLING (the [17:08] capture):
// «ЗДРАВО КАКО ИДЕ» is a hello, and the whitelist knew only «како сте». It fell
// through to the dynamic lane, which spent a model call to answer a courtesy
// and described itself instead of opening the funnel — the operator read it as
// «why dynamic». Same for the bare «KAKO SI». A how-are-you token is a greeting
// ONLY as the WHOLE message (the anchored regex below still guarantees that),
// so «како да стигнам до Капитол» is untouched.
const _GREET_TOKENS = 'здраво|здр|добро\\s*утро|добро\\s*вечер|добро\\s*попладне|добро\\s*ноќ|добар\\s*вечер|добродојдо|добродојдовте|добар\\s*ден|како\\s*сте|како\\s*си|како\\s*иде|како\\s*оди|како\\s*е|еј|zdravo|zdr|dobro\\s*utro|dobro\\s*vece[r]?|dobro\\s*popladne|dobro\\s*nok|dobar\\s*vece[r]?|dobro|dobar\\s*den|kako\\s*ste|kako\\s*si|kako\\s*ide|kako\\s*odi|kako\\s*e|hello|hi|hey|ej|pozdrav|pozz|poz';
const _GREET_FILLER = "[\\s!.,?\\-:)('\"\\u00A0\\p{Extended_Pictographic}]";
export const GREETING_ONLY_RE = new RegExp(`^(?:${_GREET_TOKENS}|${_GREET_FILLER})(?:${_GREET_FILLER}*(?:${_GREET_TOKENS}))?${_GREET_FILLER}*$`, 'iu');

function detectApartmentNeedImpl(text: string): boolean {
  if (matchesBoth(NEED_NEGATION_RE, text)) return false;
  return NEED_STAN_RE.test(text);
}

// "ми треба стан" / "барам стан" / "сакам стан" WITHOUT an explicit buy or
// rent marker must stay UNKNOWN — Lina asks "за купување или за изнајмување?"
// instead of putting words in the client's mouth ("MI TREBA STANCE" is NOT a
// buy statement). Only explicit markers decide.
function detectServiceImpl(text: string): Service | undefined {
  // Probe the raw text AND its Latin→Cyrillic normalisation: a client who
  // types one Latin letter inside a Cyrillic word («изнаjмам») must still
  // name the service (the class table's diacritic-omission rows).
  const probe = stripNegatedServiceWords(`${text}\n${normalizeMc(text)}`);
  const b = probe.search(BUY_RE);
  const r = probe.search(RENT_RE);
  // BOTH MARKETS IN ONE MESSAGE IS NEVER A SILENT SINGLE-MARKET GUESS:
  // «DA KUPAM ILI DA IZNAJMAM» must reach the dual-market lane, not buy.
  if (b >= 0 && r >= 0) return undefined;
  if (b >= 0) return 'buy';
  if (r >= 0) return 'rent';
  // Single-letter-typo fallback (poeKtino lesson): "куSaM STAN" must still be
  // a BUY. Only long unambiguous tokens — never the short confirmation words.
  if (extFires('service', text)) {
    const buyCue = /куп|kup/iu.test(text), rentCue = /кириј|изнајм|kirij|iznajm|najm|rent/iu.test(text);
    if (buyCue && rentCue) return undefined; // both-services territory
    return rentCue ? 'rent' : 'buy';
  }
  // Fee-counter hardening: "за тие пари си купувам кафе" — the purchase is
  // the complaint idiom (the fee better spent elsewhere), never a buy
  // intent. The fee anchor must co-occur, so "kupuvam stan" stays a buy.
  if (/(надомест|nadomest|такса|taksa|пари|pari)/iu.test(text)
    && /(куп|kup|кафе|kafe|пиво|pivo|ручек|rucek|бензин|benzin)/iu.test(text)) return undefined;
  if (fuzzyHasToken(text, ['купувам', 'купам'])) return 'buy';
  if (fuzzyHasToken(text, ['изнајмувам'])) return 'rent';
  return undefined;
}

/** THE TURN ONLY RESTATES THE MARKET ALREADY ON FILE — «ЗА КУПУВАЊЕ»,
 *  «kupuvanje», «za kupuvanje normalno», «за изнајмување». Nothing else the
 *  funnel could act on: no criterion (rooms, м², money, €/m² ceiling), no
 *  geography, no stock/see-offer ask, no interest, no fee traffic.
 *
 *  ONE reader for both sides (the [06:31] and [22:14] captures): the handler
 *  acks the cards on the table instead of re-carving the pool, and the shadow
 *  router predicts that lane — a second copy of these guards is how the two
 *  start disagreeing about a turn. The caller supplies the market the SESSION
 *  already holds; a different one is a real market change and no echo. */
export function isBareMarketEcho(text: string, service: Service | undefined): boolean {
  if (!service || detectService(text) !== service) return false;
  const slots = extractSlots(text);
  if (slots.location !== undefined || slots.bedrooms !== undefined
    || slots.bedroomsMin !== undefined || slots.bedroomsMax !== undefined
    || slots.sqm !== undefined || slots.budget !== undefined
    || slots.sqmRate !== undefined || slots.anywhere) return false;
  if (detectPropertyTypeWord(text) || detectPropertyInterest(text)) return false;
  if (detectVisitInterest(text) || detectVisitRequest(text)) return false;
  if (detectInventoryAsk(text) || detectSeeOffers(text)) return false;
  if (isFeeTraffic(text) || detectFeeNag(text) || detectFeeWhy(text)) return false;
  if (detectPriceFloor(text) !== undefined) return false;
  return true;
}

// "мало станче" / "гарсоњера" / "студио" is a 1-bedroom request — only when
// no explicit bedroom was mentioned (explicit numbers/words win). Latin and
// Cyrillic variants (clients type "MALO STANCE" more often than "мало станче").
const SMALL_STAN_RE = /(мал[оаи]?\s+(стан|станче|стани)|мал[оа]?\s+(стан|станце|стани)|гарсоњера|гарсоњера|студио|студио)/i;

// Distance-1 check for the number-word typo floor ("edn", "edm", "dvie") —
// a local copy of the normalize.ts edit-distance rule (fuzzyHasToken's
// 5-letter floor can't reach 3–4-letter number words).
function nearNumToken(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { if (++diff > 1) return false; }
    return true;
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  let i = 0, j = 0, skipped = false;
  while (i < s.length && j < l.length) {
    if (s[i] === l[j]) { i++; j++; continue; }
    if (skipped) return false;
    skipped = true; j++;
  }
  return true;
}

// Word-number finder shared by the noun and bare-answer paths: "една"→1,
// "две"→2 … "пет"→5, both scripts. Order matters — "една" must be tested
// before "едно"-family words that could substring-collide.
function matchWordNumber(text: string): number | undefined {
  if (matchesBoth(/една|еден|едно|edna|eden|edno/iu, text)) return 1;
  if (matchesBoth(/две|два|dve|dva/iu, text)) return 2;
  if (matchesBoth(/три|tri/iu, text)) return 3;
  if (matchesBoth(/четири|chetiri|cetiri/iu, text)) return 4;
  if (matchesBoth(/пет|pet/iu, text)) return 5;
  return undefined;
}

// =========================================================================
// BEDROOM RANGE — the [09:17] transcript: the funnel asked "Колку спални
// соби…?" and the client answered "edna ili dve\ndo 140000" (ONE multi-line
// message) — and again "moze i so edna , a moze i so dve zavisi treba da e
// dobar". Every capture attempt missed: the ili-branch of detectBedrooms
// requires a bedroom/room NOUN, and the bare branch is vetoed by
// detectBudget (the budget digits share the message). The funnel re-asked a
// question the client had already answered.
//
// Range convention: "edna ili dve" = 1–2 СПАЛНИ → ROOMS 2–3. Noun forms
// follow their own convention (спални→+1, соби→direct), mirroring
// detectBedrooms. Budgets, clocks ("18:30" has an ili-style digit shape),
// sizes and floor-words must never read as ranges.
// =========================================================================

/** Word/digit number recognizer for the range ends: "една|еден|едно|edna…",
 *  "две|два|dve…", digits. Tolerates a trailing typo letter ("dvеe" slips ride
 *  matchWordNumber above; the digit arm accepts a single trailing letter, a
 *  common phone typo — "2s" stays out because a letter prefix reads as a word). */
function rangeEndToken(tok: string): number | undefined {
  const t = tok.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (!t) return undefined;
  if (/^(?:1|една|еден|едно|edna|eden|edno)[а-яa-z]?$/iu.test(t)) return 1;
  if (/^(?:2|две|два|dve|dva)[а-яa-z]?$/iu.test(t)) return 2;
  if (/^(?:3|три|tri)[а-яa-z]?$/iu.test(t)) return 3;
  if (/^(?:4|четири|chetiri|cetiri)[а-яa-z]?$/iu.test(t)) return 4;
  return undefined;
}

/** A ROOM TYPE ADJECTIVE NAMES ITS ROOM COUNT — «двособен»/«двособниот» = 2
 *  соби, «трособен» = 3, «еднособен» = 1, «четирисобен» = 4 — in both scripts
 *  (Latin «dvosoben»/«trosoben» rides normalizeMc). The prefix is INFLECTED and
 *  fused to the stem, so the read is prefix + «соб/sob», never a nominative. */
function typeRoomCount(tok: string): number | undefined {
  const t = tok.toLowerCase();
  if (!/(?:соб|sob)/u.test(t)) return undefined;
  if (/^(?:едно|edno)/u.test(t)) return 1;
  if (/^(?:дво|dvo|две|dve|dva)/u.test(t)) return 2;
  if (/^(?:тро|tros?o|tri|три)/u.test(t)) return 3;
  if (/^(?:четири|chetiri|cetiri)/u.test(t)) return 4;
  return undefined;
}

/** Flexible alternation markers: word-bounded "ili/или/и" ("edna ili dve",
 *  "и so edna и so dve" — Latin-only 'i' rides the dual-chance normalize),
 *  or a comma-coordinated "a/а" ("moze i so edna , a moze i so dve"). A
 *  bare standalone "i" is NOT a connector: "DVE SPALNI OBAVEZNO A MOZE I
 *  TRI" is a MINIMUM phrasing, never a band. */
const RANGE_CONNECTOR_RE =
  /(?<![\p{L}\p{N}])(?:ili|или|и)(?![\p{L}\p{N}])|[,;]\s*(?:a|а)(?![\p{L}\p{N}])/iu;

/** Size/floor context that disqualifies a range read: м² sizes, floor words.
 *  NOTE: budget digits need NO veto — rangeEndToken only accepts a single
 *  digit or a number word, so "140000"/"250" can never become range ends,
 *  and the [09:17] message carries the budget IN the same breath
 *  ("edna ili dve\ndo 140000" — one multi-line message). */
const RANGE_NON_BEDS_RE =
  /\d+\s*(?:м2|м²|m2|м\.кв|kvadrat|метри)|(?<![\p{L}\p{N}])(?:kat|sprat|katot|spratot|prizemje|prizem|подрум)(?![\p{L}\p{N}])/iu;

/** MINIMUM ranges ("dve najmalku ili tri") keep the floor-semantics detector:
 *  "at least" has NO upper bound — an exact-category range would hide bigger
 *  units the client explicitly left open. Same for the noun-anchored
 *  extension phrasing ("DVE SPALNI OBAVEZNO A MOZE I TRI"): the first
 *  number is FIXED (the old detector floors at it), "a moze i" only LOOSENS
 *  the top. The veto needs the bedroom NOUN — the noun-less [07:20]
 *  flexibility ("moze i so edna , a moze i so dve") is a true band. */
const RANGE_MINIMUM_RE = /najmalku|najmalce|најмалку|најмалце/iu;
const RANGE_EXTENSION_RE = /obavezno|задолжително|(?:moz|мож|моз)[еeи]\s*(?:i|и)?|\s(?:a|а)\s+(?:moz|мож|моз)/iu;

/** Noun-less ranges next to a PROPERTY-TYPE noun are QUANTITIES ("eden ili
 *  dva stana" = one or two apartments), never bedroom ends — same guard shape
 *  as the bare branch of detectBedrooms. Substring match (no \b): Latin
 *  plural "stana"/"garsonjeri" must trip it too. */
const RANGE_TYPE_NOUN_RE = /стан|stan|гарсоњер|garsonjer|куќ|kukj|делов|delov|плац|plac|локал|lokal/iu;

/** Noun presence picks the convention: спални → +1, соби → direct (same as
 *  detectBedrooms). Both scripts. */
const RANGE_BED_NOUN_RE = /спалн|spaln/iu;
const RANGE_ROOM_NOUN_RE = /соб[иае]|sob[iae]/iu;

/**
 * Noun-less AND noun-bearing bedroom ranges → { min, max } in ROOMS.
 * Examples: "edna ili dve" → 2–3; "moze i so edna , a moze i so dve" → 2–3;
 * "1 ili 2 spalni" → 2–3; "2 ili 3 sobi" → 2–3 (rooms direct); "dve ili tri
 * spalni" → 3–4. Vetoed by budget digits (≥4 consecutive), size units and
 * floor words; a single digit with a currency marker is budget context.
 * Returns undefined when no range is present (single counts keep their own
 * detectors) or when the ends disagree with the 1–5 band.
 */
export function detectBedroomsRange(text: string): { min: number; max: number } | undefined {
  const attempt = (t: string): { min: number; max: number } | undefined => {
    if (!RANGE_CONNECTOR_RE.test(t)) return undefined;
    // ALTERNATIVE BUDGET (the [20:08] capture): «moze so edna do 80000 ili dve
    // do 140000» counts FLATS, not bedrooms — both ends carry money, so the
    // ends are a purchase-count deal. Without this veto the noun-less shape
    // read as 2…3 rooms and the funnel silently re-typed a two-flat deal into
    // a room band.
    if (detectCountBudget(t)) return undefined;
    // Size/floor context: those digits are квадратура or a floor, never ends.
    // Budget digits need no veto (see RANGE_NON_BEDS_RE note) — the [09:17]
    // range arrives TOGETHER with the budget in one message.
    if (RANGE_NON_BEDS_RE.test(t)) return undefined;
    if (RANGE_MINIMUM_RE.test(t)) return undefined;
    const tokens = t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    // A PAIR OF ROOM TYPES IS A BAND (the [21:33] capture): «ДВОСОБЕН ИЛИ
    // ТРОСОБЕН» names two or three rooms, yet only the FIRST adjective was read
    // (`bedrooms: 2`) — the funnel then offered двособни alone and the client's
    // own alternative, the трособен, never entered the pool. Type adjectives
    // are ROOM counts already (двособен = 2 соби), so this band takes no
    // спални+1 convention; the connector must sit between the two, and a single
    // adjective stays an exact count.
    const typeEnds = tokens.map(typeRoomCount);
    const typeIdx = typeEnds.map((n, i) => (n === undefined ? -1 : i)).filter(i => i >= 0);
    if (typeIdx.length >= 2) {
      const [a, b] = [typeIdx[0], typeIdx[1]];
      const joined = tokens.slice(a + 1, b).some(w => /^(?:ili|или|и|i)$/u.test(w));
      const na = typeEnds[a]!, nb = typeEnds[b]!;
      if (joined && na !== nb) return { min: Math.min(na, nb), max: Math.max(na, nb) };
    }
    // CONNECTOR PROXIMITY (the [10:11] field capture): a bare "и"/"i" is a
    // COORDINATOR only when it brushes a number end ("i so edna i so dve",
    // "dve i tri spalni"). In the multi-line client message the sentence-
    // initial «И» of «…НА САЈТ И БИ САКАЛ ДА ГО ПОСЕТАМ» happened to sit
    // between a «ЕДЕН» and the «2 СПАЛНИ» of a DIFFERENT sentence, and the
    // whole turn read as a 2…3-room band: the locate lane then had no exact
    // room count, asked m²/price instead of serving the 3-room flat the
    // client had just described, and later padded its pairs with a гарсоњера.
    // «или/ili» and the ", а" arm are unambiguous coordinators and keep the
    // old behaviour unchecked.
    if (!/(?:ili|или)/iu.test(t) && !/[,;]\s*(?:a|а)(?![\p{L}\p{N}])/iu.test(t)) {
      const endAt = tokens.map(rangeEndToken);
      const brushesEnd = (i: number): boolean => endAt[i - 1] !== undefined
        || (['so', 'со'].includes(tokens[i + 1]) ? endAt[i + 2] : endAt[i + 1]) !== undefined;
      const bareAnds = tokens.map((w, i) => (w === 'и' || w === 'i' ? i : -1)).filter(i => i >= 0);
      if (!bareAnds.some(brushesEnd)) return undefined;
    }
    const nums = tokens.map(rangeEndToken).filter((n): n is number => n !== undefined);
    if (nums.length < 2) return undefined;
    // Both ends must DIFFER and stay in the 1–5 спални band — "i toa i toa"
    // (both-services) carries repeated words, never a range.
    const uniq = [...new Set(nums)];
    if (uniq.length < 2) return undefined;
    // Quantity guard: a noun-less range beside a property-type noun reads the
    // type word ("eden ili dva stana"). With an explicit спални/соби noun the
    // type word is the search subject ("stan so edna ili dve spalni") — fine.
    // STRETCH SEPARATION (the [02:02] capture): "EDNA ILI DVE , A MOZE I
    // GARSONJERA AKO E DOBRA" — the number ends live in their OWN comma
    // segment and the studio word rides a DIFFERENT segment as a stretch
    // ("a mozhe i garsonjera"). That is not the "eden ili dva stana"
    // quantity read, so the ends keep the спални convention (2…3 rooms) and
    // the session carries BOTH the range and the studio category — the
    // mixed-types paired serve then unions the pools. The veto only stands
    // when a number sits IN THE SAME SEGMENT as a type noun, or the numbers
    // never appear outside one.
    if (!RANGE_BED_NOUN_RE.test(t) && !RANGE_ROOM_NOUN_RE.test(t) && RANGE_TYPE_NOUN_RE.test(t)) {
      const segs = t.split(/[,;:!?.\n]/u).map(s => s.trim()).filter(Boolean);
      const segHasNum = (seg: string): boolean =>
        seg.split(/\s+/).some(w => rangeEndToken(w) !== undefined);
      const numbersInTypeSeg = segs.some(seg => segHasNum(seg) && RANGE_TYPE_NOUN_RE.test(seg));
      const numbersAloneSeg = segs.some(seg => segHasNum(seg) && !RANGE_TYPE_NOUN_RE.test(seg));
      if (numbersInTypeSeg || !numbersAloneSeg) return undefined;
    }
    // Minimum/extension semantics ("dve najmalku ili tri", "DVE SPALNI
    // OBAVEZNO A MOZE I TRI"): the noun-anchored first number is a FLOOR and
    // the old detectors own it — a band would exclude the units above the top.
    if ((RANGE_BED_NOUN_RE.test(t) || RANGE_ROOM_NOUN_RE.test(t))
      && (RANGE_MINIMUM_RE.test(t) || RANGE_EXTENSION_RE.test(t))) return undefined;
    let min = Math.min(...nums), max = Math.max(...nums);
    // Noun convention: спални → rooms = beds + 1 on BOTH ends; соби direct.
    if (RANGE_BED_NOUN_RE.test(t)) { min += 1; max += 1; }
    else if (!RANGE_ROOM_NOUN_RE.test(t)) { min += 1; max += 1; }  // noun-less: спални implied
    if (min < 1 || max > 6) return undefined;
    return { min, max };
  };
  // Dual-chance: raw first (place/POI casing), then the normalized form so
  // Latin phrasings ride the Cyrillic-only connector arms.
  return attempt(text) ?? attempt(normalizeMc(text));
}

export const detectBedrooms = memoByText(detectBedroomsImpl);
function detectBedroomsImpl(text: string): number | undefined {
  // THE OBSERVED TYPO FOLD runs before every arm: «дбе» / «dbe» is «две» /
  // «dve» (operator brief 2026-12-22, Class I), so the noun convention below
  // reads the same two-bedroom answer as the correct spelling.
  text = foldKnownTypos(text);
  // ALTERNATIVE BUDGET (the [20:08] capture): «SPALNI BILO KOLKU . MOZE SO EDNA
  // DO 80000 ILI DVE DO 140000» counts FLATS, not rooms. The "so edna … ili
  // dve" pair was read as 2 rooms, which pinned the whole pool to двособни and
  // hid the трисобен above the cap from the pricier serve (the client asked for
  // "поскап" and got one card). Same veto as the range detector's.
  if (detectCountBudget(text)) return undefined;
  // NOUN-FIRST digits (the [23:57] capture): the funnel asked «колку спални»
  // and the client typed "spalni minimum 2" — BED_NUM_RE needs the digit
  // BEFORE the noun, the word loop found no word number, and the bare branch
  // (noun veto) abstained, so the question re-asked twice and "pa ti kazav 2"
  // still bounced. Shapes covered here:
  //   "spalni minimum 2" / "спални најмалку 2"  — quantifier between noun and digit
  //   "spalni 2" / "соби 3"                     — adjacent terse answer
  //   "2 ili povekje spalni"                    — N-or-more tail (Latin + Cyrillic)
  // The +1 room convention follows the noun (спални → rooms+1, соби direct),
  // and the 1–5 band keeps unit numbers ("спални за 2 деца"-class tails) out.
  {
    const nounFirst = text.match(/(?:спални|спална|соби|соба|spalni|spalna|sobi|soba)\s*(?:(?:минимум|најмалку|најмалце|najmalku|najmalce|minimum|minimalno|barem|барем)\s*)?(\d+)(?!\d)/iu);
    if (nounFirst) {
      const n = parseInt(nounFirst[1], 10);
      if (n >= 1 && n <= 5) return BED_ONLY_RE.test(nounFirst[0]) ? n + 1 : n;
    }
    const moreTail = text.match(/(\d+)\s*(?:ili|или)\s*(?:povekje|poveke|povekje|mnogu|повеќе)\s*(?:спалн\w*|spaln\w*|соб\w*|sob\w*)/iu);
    if (moreTail) {
      const n = parseInt(moreTail[1], 10);
      if (n >= 1 && n <= 5) return /спалн|spaln/iu.test(moreTail[0]) ? n + 1 : n;
    }
  }
  // Range pattern: "edna ili dve spalni" / "2 ili 3 sobi" — user is flexible,
  // take the LOWER bound so the search is inclusive.
  if (/ili|или/iu.test(text) && /spalni|спални|spalna|спална|sobi|соби|soba|соба/iu.test(text)) {
    const beforeIli = text.split(/ili|или/iu)[0];
    // Word numbers: "една"=1, "две"=2, "три"=3, "четири"=4
    const wordNums = [ {re: /една|едно|edna|edno/i, n: 1}, {re: /две|два|dve|dva/i, n: 2},
      {re: /три|tri/i, n: 3}, {re: /четири|chetiri|cetiri/i, n: 4} ];
    const before = beforeIli.toLowerCase();
    for (const wn of wordNums) {
      if (wn.re.test(before)) return wn.n + 1; // +1: bedroom → room count
    }
    // Digit numbers: "2" → 2 rooms (sobi = rooms, not bedrooms)
    const digitMatch = before.trim().match(/(\d+)$/);
    if (digitMatch) {
      const n = parseInt(digitMatch[1], 10);
      if (n >= 1 && n <= 6) return n;
    }
  }
  const m = text.match(BED_NUM_RE);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 6) {
      // "2 spalni" = 2 bedrooms → 3-room; "2 sobi" = 2 rooms → 2-room
      const isBedroomWord = BED_ONLY_RE.test(m[0]);
      return isBedroomWord ? n + 1 : n;
    }
  }
  for (const [re, n] of BED_WORDS) {
    if (re.test(text)) return n;
  }
  // Word-number + bedroom/room NOUN, no digit: "dve spalni" / "три соби".
  // BED_NUM_RE requires digits, BED_WORDS only room-type adjectives — these
  // fell through and the funnel re-asked forever (same [13:44] bug as bare
  // "EDNA"). The noun picks the convention: спални → +1 (bedrooms→rooms),
  // соби maps directly. Placed AFTER BED_WORDS so "двособен" (adjective)
  // wins over a stray "две" in the same breath. Half-fractions ("една и пол
  // спални" = 1.5) are not a clean number — old behavior returned nothing.
  if (!/(?:^|[\s,.:;!?])пол(?:[\s,.:;!?]|$)/iu.test(text) && !/\bpol\b/iu.test(text)) {
    if (BED_ONLY_RE.test(text)) {
      const wn = matchWordNumber(text);
      if (wn) return wn + 1;
    } else if (/(соби|соба|sobi|soba)/iu.test(text)) {
      const wn = matchWordNumber(text);
      if (wn) return wn;
    }
  }
  // BARE number-word/digit answer — the funnel asked "колку спални соби?"
  // and the client replies "EDNA" / "две" / "3" with no noun at all (the
  // [13:44] transcript: the answer was swallowed TWICE and the question
  // re-asked). Guarded hard, because a bare number word is ambiguous in the
  // wild: no property type word ("сакам една гарсоњера" is a QUANTITY, not a
  // bedroom answer — the garsonjera branch below keeps those), no budget or
  // size numbers, and a short message (a funnel answer is 1–3 words).
  // Room-count convention kept: "една" (1 спална) → 2, like BED_WORDS.
  if (!/стан|stan\b|гарсоњер|garsonjer|куќ|kukj|делов|delov|плац|plac|локал|lokal/iu.test(text)
    // A bedroom/room NOUN means the noun paths above own the answer (e.g.
    // "dve spalni") — the bare branch is only for noun-less funnel replies.
    && !/спалн|spaln|соб|sob/iu.test(text)
    // A VISIT WITH A COUNT IS A VISIT COUNT, NOT BEDROOMS (the [12:00]
    // capture): «АКО ПОСЕТАМ 3 ?» asked how much three VISITS cost, and the
    // bare-number branch read the 3 as «3 спални» — bedrooms silently moved to
    // four mid-conversation while the fee question went unanswered. A visit
    // verb/noun in the message owns its figure (the fee arithmetic lane).
    && !/(?:посет|poset|видам|vidam|видиме|vidime|гледам|gledam|гледаме|gledame)/iu.test(text)
    && !detectBudget(text)
    && !/\d+\s*(?:м2|м²|m2)/iu.test(text)
    // A MEASURE IS NOT A COUNT (the [04:05] capture): «STO TI E TOA NA 1.4KM ?»
    // asked about the property 1,4 km away, and the bare 1 read as «една
    // спална» — the session's room criterion silently moved from трисобен to
    // двособен mid-conversation. A decimal («1.4», «1,4») and any figure glued
    // to a distance/area unit are measurements; a bedroom answer never is.
    && !/\d\s*[.,]\s*\d/u.test(text)
    && !/\d+\s*(?:km|км|kilometri|километри|metri|метри|metar|метар)\b/iu.test(text)
    // "dve najmalku ili tri" (23:57 transcript): a MINIMUM range runs 4–7
    // words, past the 1–3 budget that guards bare noun-less answers against
    // full sentences. A quantifier-marked range is still a short funnel
    // answer, so it gets its own ceiling instead of widening the budget.
    // The [23:58] repeat ("pa ti kazav 2"): the client's irritation rides in
    // FILLER words ("pa ti kazav"), not criteria — a ≤5-word message with a
    // single count and no budget/size/type marker is still the answered
    // funnel question. 6+ words stays a sentence.
    && (text.trim().split(/\s+/).length <= 3
        // [23:58] "pa ti kazav 2": filler words + a STANDALONE single count is
        // still the answered funnel question. A 2+-digit number (an EB/lookup
        // reference like "go gledav ova 89") must NOT qualify — only \b\d\b.
        || /(?:^|[\s,.:;!?])\d(?:$|[\s,.:;!?])/u.test(text)
        || /(?:^|[\s,.:;!?])(?:najmalku|najmalce|најмалку|најмалце)(?:[\s,.:;!?]|$)/iu.test(text))) {
    const bareWords: Array<[RegExp, number]> = [
      [/една|еден|едно|edna|eden|edno/iu, 2],   // 1 спална → 2-собен
      [/две|два|dve|dva|двојк|dvojk/iu, 3],      // "двојка" = a two (idiom)
      [/три|tri|тројк|trojk/iu, 4],              // "тројка" = a three
      [/четири|chetiri|cetiri/iu, 5],
      [/пет|pet/iu, 6],
    ];
    for (const [re, n] of bareWords) {
      if (matchesBoth(re, text)) return n;
    }
    const bareDigit = text.trim().match(/^(\d)$/u);   // "2" = 2 спални → 3-собен
    if (bareDigit) {
      const n = parseInt(bareDigit[1], 10);
      if (n >= 1 && n <= 5) return n + 1;
    }
    // TYPO FLOOR (hardening sweep 13/28 gaps): a funnel answer is 1–3 words
    // with no type word and no budget — a single digit-word token here is
    // unambiguous, so single-letter slips resolve: "edn", "dvje", "edm".
    // Suffixed digits ("2ka") and filler tails ("samo 1", "1 max", "2 мислам")
    // ride the same guard. Cyrillic-first: normalizeMc folds Latin typos.
    const bareTokens = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    const numTok = bareTokens.find(tok => /^\d(?:ка|ka)$/.test(tok) || /^\d$/.test(tok));
    if (numTok) {
      const n = parseInt(numTok, 10);
      if (n >= 1 && n <= 5) return n + 1;
    }
    // "edm"/"edn" slips: inside this hard guard (≤3 words, no noun/budget/type)
    // a folded ед-/дв- prefix token is unambiguous — except stall words, which
    // are never a bedroom answer. двојк/тројк ride the vocabulary above.
    if (!/момент|секунд|минут|moment|sekund|minut/iu.test(text)) {
      const typoNum = bareTokens.find(tok => {
        const f = normalizeMc(tok);
        return tok.length >= 3 && tok.length <= 5
          && (/^ед/.test(f) || /^дв/.test(f)
            || nearNumToken(f, 'една') || nearNumToken(f, 'еден')
            || nearNumToken(f, 'две') || nearNumToken(f, 'два'));
      });
      if (typoNum) {
        return /^ед/.test(normalizeMc(typoNum)) ? 2 : 3;
      }
    }
  }
  if (matchesBoth(SMALL_STAN_RE, text)) return 1;
  return undefined;
}

// "garsonjera ми треба до 250" — the client names the STUDIO category itself.
// This is a TYPE, not a bedrooms answer: a garsonjera has no separate bedroom
// ("1 спална" was never said), and the no-match/premessage layer must speak
// about "garsonjera", not invent a bedrooms criterion. Also catches "мала
// гарсоњера"/"мало станче" (the SIZE word alone already implies 1-room via
// detectBedrooms — this detector only fires for the explicit category word).
// JS \b never binds around Cyrillic — Cyrillic forms are matched as
// substrings (гарсоњер is specific enough); Latin forms keep \b.
// Bare "студио" stays included: a client typing "studio mi treba" means the
// category, exactly like garsonjera (the live-test finding).
// NOTE: bare "станче"/"stanche" deliberately STAYS OUT — it is the ambiguous
// "small apartment" size heuristic (bedrooms=1, the GORAN transcripts rely
// on it), not an unambiguous studio category like garsonjera/studio.
const GARSONJERA_RE =
  /(гарсоњер|garsonjer|студио|\bstudio\b)/iu;

/**
 * True when the client explicitly named the studio/garsonjera category
 * ("garsonjera mi treba", "барам гарсоњера"). The session then carries the
 * type (slots.garsonjera) instead of a fabricated "1 спална" criterion.
 */
function detectGarsonjeraImpl(text: string): boolean {
  if (matchesBoth(GARSONJERA_RE, text)) return true;
  // Typo fallback: "garsonera mi treba" — the category word is long and
  // unambiguous (distance-1 collisions are unlikely).
  return fuzzyHasToken(text, ['гарсоњера', 'студио']) || extFires('garsonjera', text);
}

// ── REQUIREMENTS STATEMENT vs FEATURE QUESTION (the [14:47] capture) ────
// "MI TREBA STAN SO DVE SPALNI SOBI VO TOJ REON , NE GARSONJERI I KUKJI"
// states SEARCH CRITERIA — but FEATURE_RE's bare size tokens („spalni“,
// „sobi“) made detectFeatureAsk fire and the FEATURE_ASK lane answered with
// the feature.after.show owner-contact line, totally out of context. A
// requirements statement co-locates a WISH marker with a property TYPE word;
// it is never a per-property feature question.
const CRITERIA_WISH_RE =
  /(?:mi\s+treba|treba\s+mi|ми\s+треба|треба\s+ми|барам|baram|барата|barat|сакам|sakam)(?![\p{L}\p{N}])/iu;

// THE COLLOQUIAL BUSINESS NOUNS ARE TYPE WORDS TOO (the [03:52] V16K11 capture):
// «SAKAM DA IZNAJMAM DUKJAN VO BLIZINA NA BUNJAKOVEC» is a requirements
// statement about a деловен простор, but the list knew only the formal
// «деловн»/«delovn» — so the wish read as something else entirely and the
// anchored-entry serve answered it as a property he had SEEN.
const TYPE_WORD_RE =
  /(?:стан|stan|куќ|kukj|дом(?!\p{L})|dom\b|гарсоњер|garsonjer|студио|studio|деловн|delovn|дукјан|dukjan|дуќан|lokal|локал|плац|plac)(?![\p{L}\p{N}])/iu;

/** True when the client's message is about a LISTING HE ALREADY KNOWS — one we
 *  published («имате објавено една куќа … кај Олимпико», «на вашиот сајт»,
 *  «ми покажавте»), a possession question at a place («имате куќа кај …»), or a
 *  memory of one («КАЈ ОЛИМПИКО ОКОЛУ 400 ЕВРА БЕШЕ», «имаше една куќа …»).
 *
 *  THE LINE THE [03:52] V16K11 CAPTURE DREW: «SAKAM DA IZNAJMAM DUKJAN VO
 *  BLIZINA NA BUNJAKOVEC ILI CITI MOL» is a NEW ASK (nothing seen, criteria
 *  still owed — the funnel asks м² and price first), while this family refers to
 *  a unit the client already knows from our own listing. Only this family may
 *  be answered at once at a place, and only it hears the seen-property closer
 *  («Дали овој е … што го видовте?»).
 *
 *  The MEMORY markers matter as much as the listing ones: «… ОКОЛУ 400 ЕВРА БЕШЕ»
 *  is a client describing a house he saw (the [20:56] capture — that turn must
 *  serve the live house, never ask for its bedrooms). */
export function detectPublishedListingAsk(text: string): boolean {
  return /(?:објав(?:ено|ува|ив|ен)|objav(?:eno|uva|iv|en)|на\s+(?:вашата\s+)?страница|na\s+(?:vashata\s+)?stranica|на\s+(?:вашиот\s+)?сајт|na\s+(?:vashiot\s+)?sajt|(?:ми\s+)?покаж(?:авте|а|ува)|pokazh?(?:avte|uva)|сте\s+ми\s+покаж|ste\s+mi\s+pokazh?|има(?:те|ш)?\s+ли|има\s+ли|imate\s+li|imas\s+li|ima\s+li|беше|bese|имаше|imase|се\s+сеќавам|se\s+sekjavam|пред\s+некое\s+време|pred\s+nekoe\s+vreme)/iu.test(text);
}

/** True when the message is an ACQUISITION WISH — the client asks for something
 *  («сакам да изнајмам», «барам», «ми треба», «купувам/изнајмувам») instead of
 *  asking what is on file («имате … кај», «објавено», «… беше»).
 *
 *  This is the [03:52] V16K11 line: a wish owes its criteria (м², price) before
 *  any card; an ask about a listing he already knows may be answered at once.
 *  A NEGATED wish is not a wish («не сакам стан …» is a rejection, its own
 *  lanes own it), so the negated span is stripped first. */
export function detectAcquisitionWish(text: string): boolean {
  const flat = text.replace(/(?:^|[^\p{L}])(?:не|ne)\s+(?:\p{L}+\s+){0,2}/giu, ' ');
  return /(?<![\p{L}\p{N}])(?:сакам|sakam|сакаме|sakame|барам|baram|ми\s+треба|mi\s+treba|треба\s+ми|treba\s+mi|изнајмувам|iznajmuvam|купувам|kupuvam|посакувам|posakuvam)(?![\p{L}\p{N}])/iu.test(flat);
}

/** A wish-shaped REQUIREMENTS statement ("mi treba stan so dve spalni"). */
export function detectCriteriaStatement(text: string): boolean {
  if (!matchesBoth(CRITERIA_WISH_RE, text) || !matchesBoth(TYPE_WORD_RE, text)) return false;
  // A question ("dali treba da platam licna karta?") is never criteria — the
  // question mark alone keeps genuine asks in their own lanes.
  return !/\?/u.test(text);
}

/** The bare negator present TOGETHER WITH a type word — "NE GARSONJERI I
 *  KUKJI" explicitly strikes the types just served. Co-occurrence (not
 *  adjacency) is the point: the negator may sit before a wish verb while the
 *  negative type list follows it. */
export function detectNegatedType(text: string): boolean {
  return matchesBoth(/(?:^|[\s,.:;!?])(?:ne|не)(?![\p{L}\p{N}])/iu, text)
    && matchesBoth(TYPE_WORD_RE, text);
}

// A type token with its negator SIMPLY PREFIXED ("NE GARSONJERI") is an
// EXCLUSION, not a category choice — extractSlots used to arm
// out.garsonjera from the negated token and the cheaper lane answered a
// wishes-for-bigger message with studios.
const NEGATED_GARSONJERA_RE =
  /(?:^|[\s,.:;!?])(?:ne|не)-?\s*(?:garsonj|гарсонj|гарсоњ|студи|studio)/iu;

/** A garsonjera token that is NEGATED in its own phrase ("ne garsonjera"). */
function detectNegatedGarsonjeraImpl(text: string): boolean {
  return matchesBoth(NEGATED_GARSONJERA_RE, text);
}

// =========================================================================
// PLAC / YARD — the 22:53 hardening sweep (exhausted-pivot family): pivots
// into land plots and houses with a yard gapped. "a plac za gradenje da
// nemate slucajno" had NO detector at all; "a kukuca so sopstven dvor nadvor
// od gradot" and "a nesto so dvorce da se" only half-fired (house via the
// kukuca fix above; the yard word was invisible).
// =========================================================================

/** A land plot: плац/plac (Cyrillic, Latin, doubled-consonant typos),
 *  земјиште/zemjiste/земиисте + suffixes — the class is unambiguous (no other
 *  intent uses the nouns), so NO trailing boundary: suffixed forms
 *  ("земииштето", "zemiiste") must still fire. */
const PLAC_RE =
  /(?<![\p{L}\p{N}])(?:плац|placc?|пллац|плача?|zemi[ji]шт|zemi[ji]?s[sz]?t|zemi[ji]st|земјишт|place za|placod)/iu;

/** A build intent — "за градење", "za gradenje" + common typos. */
const BUILD_FOR_RE =
  /(?<![\p{L}\p{N}])(?:за|za)\s*(?:гра|gra|гр[ао]д|grad)[\p{L}]{0,8}(?![\p{L}\p{N}])/iu;

/** Yard words: двор/dvor (incl. дворче/dvorce, двopčе typos) and градина/gradina.
 *  Latin "dvorchе" carries a Cyrillic е — the mixed token is listed verbatim. */
const YARD_RE =
  /(?<![\p{L}\p{N}])(?:двор|дворче|двopčе|dvorče|dvorce|dvorchе|dvor|градина|gradina|gradincе|градинче)(?![\p{L}\p{N}])/iu;

/** True when the client names a LAND PLOT ("плац за градење", "plac za
 *  gradenje", "земјиште"). Build-intent context is accepted but NOT required —
  * the noun alone is unambiguous. */
function detectPlacImpl(text: string): boolean {
  return matchesBoth(PLAC_RE, text) || extFires('plac', text);
}

/** True when the client needs OUTDOOR SPACE: "со двор/дворче/градина". In a
 *  search context this implies a house (a yard in the feed features only
 *  rides on house rows) — mirrored here so slots/presentation agree. */
function detectYardNeedImpl(text: string): boolean {
  return matchesBoth(YARD_RE, text) || extFires('yard', text);
}

/**
 * Budget = the highest figure mentioned (with currency context, >= 1000, or a
 * cap word before it — "до 250" / "околу 250" / "под 250" is a rent price or
 * budget cap even without currency, so "bilo kade do 250" becomes budget 250
 * and is never misread as an Евидентен број). "2 спални" or a bare "78" still
 * never becomes a budget. "80 илјади" → 80000.
 */
// Fee-context guard (fee hardening): when the message disputes the VIEWING
// fee, small currency figures are the fee, not a budget.
const FEE_CTX_RE = /(надомест|nadomest|такса|taksa|симболич|simbolic|simvolich|за\s+(?:една\s+)?посет|za\s+(?:edna\s+)?poset|tie\s+pari|тие\s+пари)/iu;

// Denar money — the UNIT alone decides (see collectMoneyMentions): this feed
// prices property in euros, so a denar figure is a fee figure and never a cap.
const DENAR_UNIT_RE = /^(?:денари|denari|денар|denar|ден\.?|den\.?|мкд|mkd)/iu;

// PRICE ASSERTION ABOUT AN EB (the [22:33] field capture): "44 e 130000
// evra kaj vas na stranicata" — the client TELLS Lina the price he saw on
// the public site. The money number names the EB's price; it is never his
// budget. The old read slotted 130000 as a NEW budget (discarding the
// client's standing 170000), and the funnel answered "немам куќа … буџет до
// 130000" for a house whose own asking price IS 130000 — the client had to
// repeat himself into a second criteria-miss. Shape: an EB-scale number
// (≤4 digits) as subject + copula/cost verb (е/e/му е/чини/коста/изнесува/
// cena e) + a property-scale amount + currency. A source marker ("kaj vas",
// "na stranicata", "na oglas", "na sajtot", web/објава) is REQUIRED — the
// bare "44 e 130000" is too ambiguous to pull money out of a budget read.
const EB_PRICE_ASSERT_SHAPE_RE =
  /(?:\b(?:евидентен\s*бро[јуjy]?(?:от)?|еvidenten\s*bro[јуjy]?(?:ot)?|ев\.?\s*бро[јуjy]?(?:от)?)?\s*)(?<![\p{L}\p{N}])(\d{1,4})\s*(?:\s|\b)?(?:му\s+е|mu\s+e|е|e|чини|cini|čini|цена(?:та)?\s+е|цена\s+e|cena(?:ta)?\s+е|cena(?:ta)?\s+e|коста|кошта|kosta|ko[šs]ta|изнесува|iznesuva)\s*(\d[\d\s.,]{2,})\s*(?:илјади|хилјади|hiljadi)?\s*(?:евра|евро|еуро|evra|evro|eur|€|денари|denari|ден|den|мкд|mkd)/iu;
const SQM_RATE_TAIL_RE = buildSqmRateMarkerSlot();
/** THE LEADING RATE DECLARATION — «цена за квадрат до 2000», «цена по м² до
 *  2000», «цената за квадрат најмногу 2000». The tail marker above only reads a
 *  per-m² phrase AFTER the figure; a client who states the axis first had no
 *  ceiling at all (see detectSqmRate). The CAP WORD is required, so a question
 *  about a flat's 150.000 total («колку е цената за квадрат за станот од
 *  150.000») never becomes a rate. */
const SQM_RATE_NP = '(?:квадрат\\p{L}*|кв\\.?\\s*м|м{1,2}2|м{1,2}²|m2|m²|kvm|kvadrat\\p{L}*)';
const SQM_RATE_LEAD_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:цена\\p{L}*|cena\\p{L}*)\\s*(?:за|za|по|po|на|na)\\s*${SQM_RATE_NP}`
  + '[^.!?\\n]{0,20}?(?:до|do|под|pod|најмногу|najmnogu|max(?:imalno)?|околу|okolu)'
  + '\\s*(\\d{1,3}(?:[.\\s]\\d{3})+|\\d{2,6}(?:[.,]\\d+)?)',
  'giu');

const EB_PRICE_SOURCE_RE = /(?:(?:евидентен\s*бро[ујј]?(?:от)?|еvidenten\s*bro[ујј]?(?:ot)?|ев\.?\s*бро[ујј]?(?:от)?)(?![\p{L}\p{N}])|kaj\s*vas|kaj\s*вас|во\s*ваша\s*стра\p{L}*|vo\s*vasha\s*stra\p{L}*|кај\s*вас|на\s*стра\p{L}*|na\s*stra\p{L}*|на\s*сајт\p{L}*|na\s*sajt\p{L}*|веv?\s*стра\p{L}*|web\s*stra\p{L}*|веv?\s*саjt\p{L}*|oglas|оглас|обиав|обиav|objav)/iu;

/** True when the message ASSERTS a price for an identified property. */
export function detectEbPriceAssertion(text: string): boolean {
  return EB_PRICE_ASSERT_SHAPE_RE.test(text) && EB_PRICE_SOURCE_RE.test(text);
}

/** The EB and the claimed amount of an asserted property price, or undefined. */
export function extractEbPriceAssertion(text: string): { eb?: number; amount?: number } | undefined {
  const m = EB_PRICE_ASSERT_SHAPE_RE.exec(text);
  if (!m) return undefined;
  const eb = m[1] !== undefined ? parseInt(m[1], 10) : undefined;
  const amount = m[2] !== undefined ? parseInt(m[2].replace(/[\s.,]/g, ''), 10) : undefined;
  if (eb !== undefined && (!Number.isFinite(eb) || eb <= 0 || eb > 9999)) return undefined;
  if (amount !== undefined && !Number.isFinite(amount)) return undefined;
  return { eb, amount };
}

export interface MoneyMention { amount: number; index: number; end: number }

/** Every money mention in a message, WITH ITS POSITION. The budget read and the
 *  per-category pairing both need the same figures, so the scan lives in ONE
 *  place — a second copy of this regex is how a cap and "the budget" start
 *  disagreeing (the `5IPOL` detector/validator class, one layer up). Amounts
 *  follow the budget rules: a thousands suffix multiplies a BARE number, a
 *  construction year is not money, and small currency figures beside FEE words
 *  are the viewing fee, never a search cap. */
function collectMoneyMentions(text: string): MoneyMention[] {
  // [22:33] veto: an assertion of an EB's price ("44 e 130000 evra kaj vas na
  // stranicata") names the PROPERTY's price — never the client's budget.
  if (detectEbPriceAssertion(text)) return [];
  // Strip phone numbers first — "078/914 196" must never glue into "914196".
  const cleaned = text.replace(/\b0\d{1,2}\s*[/.]\s*\d{2,4}(?:\s*\d{2,4})?\b/g, ' ');
  // THE LONE «E» (the [20:11] sweep): «KE DADAM 400 E», «400 e» — market
  // shorthand for euros, and it must be MONEY. Without it the figure fell
  // through to the Евидентен-број reader and the turn answered «400 моментално
  // го нема во нашата понуда» to a client naming his price. Latin ONLY and
  // clause-final: the Cyrillic «е» is the copula («DA, 63 E TAA» = "63 IS
  // that"), and a trailing word («1286E PO M2») is a rate, never a cap.
  // TWO FIGURES ARE TWO FIGURES (the [02:14] capture: «PA DA RECEME 1500 1600
  // EVRA ZA KVADRAT»). The old digit run was `\d[\d\s.,]*`, so the whitespace
  // between a RANGE was swallowed and the two rates came back as ONE amount —
  // 15.001.600 €/m², a cap no flat can meet, so the pool emptied and the turn
  // denied stock the client had just been shown. A group separated by a space
  // is only ever a THOUSANDS group (exactly three digits: «100 000», «1 500
  // 000»); anything else ends the number and the next figure is read on its
  // own («1500 1600» → 1500 and 1600). The separators are still stripped below,
  // so the parse of a genuine grouped number is unchanged.
  // «eura»/«еура» BEFORE «eur»/«евра» (the [10:11] capture): the two shorter
  // spellings are PREFIXES of these, so the alternation stopped inside the word
  // («1500 eur» of «1500 eura»), the per-m² marker then read a tail starting at
  // «a za kvadrat» and the €/m² ceiling died into a 1.500 € total.
  // A DENAR FIGURE IS NEVER A EURO BUDGET (the [04:13] field capture): «AMA OVA
  // SE 1000 DEN ?» — the client challenged the 1.000-denar total the pair
  // disclosure had just quoted — was read as a 1.000-EURO cap, the search
  // re-ran, found nothing and answered «Ги исцрпивме двособни до 160.000
  // евра…» instead of the fee ladder. The feed prices property in EUROS and
  // the only denar figures Lina quotes are the viewing fee and its sums
  // (`isFeeFrame` already states this invariant for the price lanes), so a
  // figure carrying a denar unit is fee money: it is scanned here only so the
  // NEXT figure is not glued onto it, and then dropped.
  // A FIGURE IS NEVER TRUNCATED TO MAKE THE SIZE GUARD PASS (the [21:33]
  // capture): «ЦЕНА ЗА КВАДРАТ ДО 2000 М2» came back as a 200-euro cap. The
  // amount group was greedy but not ANCHORED, so when the size lookahead
  // rejected «2000 м2» the price alternative backtracked one digit and «200»
  // passed with «0 М2» left as tail — the client who stated 2.000 €/m² was
  // answered «нема двособни до 200 евра». `(?!\d)` after the amount forbids
  // the partial match: every figure is read whole or not at all.
  const re = /(?<![\p{L}\p{N}])((?:до|околу|под|do|okolu|oko|pod|za|за)\s+)?(\d{1,3}(?:[.\s]\d{3})+|\d+(?:[.,]\d+)?)(?!\d)\s*(илјади|хилјади|iljadi|hiljadi|[kкKК](?![\p{L}]))?\s*(еура|евра|евро|eura|evra|evro|eur|€|[eE](?!\s*[\p{L}\p{N}])|денари|денар|ден\.?|denari|denar|den\.?|мкд|mkd)?(?!\s*(?:м{1,2}2|м{1,2}²|m2|квадрат\p{L}*|kvadrat\p{L}*))/giu;
  const out: MoneyMention[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    const capped = !!m[1];
    if (m[4] && DENAR_UNIT_RE.test(m[4])) continue;
    const digits = m[2].replace(/[\s.,]/g, '');
    let n = parseInt(digits, 10);
    if (!Number.isFinite(n) || n <= 0) continue;
    // "80 илјади" / "120k" -> 80000 / 120000. The multiplier only applies to a
    // BARE number: "OKOLU 100 000 ILJADI" already spells the amount out and
    // the suffix is emphasis, not a second thousands step.
    if (m[3] && n < 1000) n *= 1000;
    const hasCur = !!m[4];
    // 1900-2100 without currency is a construction year, not a budget.
    if (n >= 1900 && n <= 2100 && !hasCur) continue;
    // Fee-context small figures: "10 evra ne e bas simbolichna" disputes the
    // viewing fee — it must never seed a budget slot.
    if ((n < 100 || hasCur) && FEE_CTX_RE.test(cleaned)) continue;
    // (THE LOOKAHEAD IN THE SCAN IS THE SIZE GUARD: «ОКОЛУ 100 КВАДРАТИ» and
    // «околу 100 м²» are AREAS — the money scan ends before the unit and skips
    // the figure. Without it the cap prefix («околу») made 100 a MONEY budget
    // as well, and every later pool query filtered on a 100-euro ceiling: the
    // [05:20] field turn answered «нема деловни простори од 126 м² до 100 евра
    // месечно» because the client's 100 м² had become his 100-euro budget.)
    // Cap-prefixed figures need a sanity floor ("до 3 соби" is bedrooms) but
    // no currency — "до 250" is a rent price in a rent funnel.
    if (!(n >= 1000 || hasCur || (capped && n >= 100))) continue;
    out.push({ amount: n, index: m.index, end: m.index + m[0].length });
  }
  return out;
}

export const detectBudget = memoByText(detectBudgetImpl);
function detectBudgetImpl(text: string): string | undefined {
  let bestN = 0;
  for (const m of collectMoneyMentions(text)) if (m.amount > bestN) bestN = m.amount;
  return bestN > 0 ? String(bestN) : undefined;
}

/** THE €/m² CEILING (the [02:09] capture) — «STANCE VO AERODROM PO 1500E ZA
 *  KVADRAT», «1000 evra po kvadrat», «do 1200 e/m2», «1.500 €/м²».
 *
 *  The figure is read by the SAME money scan `detectBudget` uses, then judged by
 *  what FOLLOWS it: only a per-m² marker (the grammar's `buildSqmRateMarkerSlot`)
 *  makes it a rate. «do 1500 evra za stanot» keeps its cap reading, and a bare
 *  «1500 evra» keeps its own.
 *
 *  The rate is a BUY metric. On a rent search the same words are a monthly cap
 *  the client happens to spell oddly, so the caller only stores it for a buy
 *  funnel (a rent rate is meaningless and would empty every pool). */
/** «KOLKU BI MU DOSLA CENATA PO KVADRAT ?» — THE €/m² OF THE FLAT ON THE
 *  TABLE (the [13:15] capture).
 *
 *  The client had just been given EB 66 (a 79 m² trоsoben at 137.000 €) and asked
 *  for its price per square metre. The turn served the NEIGHBOURHOOD's band
 *  («цените варираат од 1.286 до 2.889 евра за м²») — a market statistic about
 *  СЈО, not an answer about his flat — because the market lane saw a per-m²
 *  marker and no Евидентен број in the text. A per-m² question about the SUBJECT
 *  is arithmetic on two feed facts (price ÷ м²); it must never be answered with
 *  someone else's average.
 *
 *  NARROW ON PURPOSE, and the exclusions are the whole point:
 *    • a stated RATE is not a question («1500 evra za kvadrat» is a CAP —
 *      detectSqmRate owns it, and any figure in the message disqualifies this);
 *    • a MARKET/AREA ask keeps its own lane (просек, населба, цел град,
 *      општина, «во Скопје», «како се движат»);
 *    • no per-m² marker at all (a plain «колку е цената?») is the price lane.
 *  The caller additionally requires a property the session is actually pointing
 *  at — the predicate is pure text, the subject is the caller's business. */
/** «НАПРАВИ МИ ЛИСТА НА СТАНОВИВЕ СО ЦЕНА ЗА М2» — THE IMPERATIVE LIST ASK
 *  (the [21:59] capture). The per-m² lane required a колку/кој question, so
 *  the imperative fell to the dynamic fallback, which answered «Во моите
 *  записи ги немам точните пресметки» — a false non-answer: the rate is
 *  arithmetic from the feed. The list verb plus the rate noun IS the ask. */
export function detectPerM2ListAsk(text: string): boolean {
  if (ebNumbersInText(text).length >= 2) return false;
  const t = normalizeMc(text).toLowerCase();
  const low = text.toLowerCase();
  const compact = low.replace(/[^\p{L}\p{N}²]/gu, '');
  // «СПОРЕДИ» IS THE COMPARISON LANE'S VERB (the [19:19] capture): that lane
  // builds the table and records the visit proposal. The list family here is
  // the imperative list («направи ми листа», «дај ми листа»), never «спореди».
  const listMk = /(?<![\p{L}\p{N}])(?:lista|листа|napravi|направи|daj|дај|prikazi|прикажи|izlistaj|излистај)/u.test(t)
    || /(?:листа|направи|дај|излистај)/u.test(t);
  const listEn = /(?<![\p{L}\p{N}])(?:list|make|give|show)/u.test(low)
    || /(?:list|makealist|givealist)/u.test(compact);
  const rateNoun = /(?:m2|м2|m²|м²|kvadrat\p{L}*|квадрат\p{L}*)/u.test(t)
    || /(?:per\s*(?:square\s*)?(?:m[²2]?|м[²2]?|met(?:re|er)s?)|square\s*met(?:re|er))/u.test(low)
    || /(?:цена|цени|цената|cena|ceni)/u.test(low);
  return (listMk || listEn) && rateNoun;
}

export function detectSubjectPerM2Ask(text: string, feedLocations: readonly string[] = []): boolean {
  // A figure in the message is a cap/offer, never a question about a rate.
  if (collectMoneyMentions(text).length > 0) return false;
  // THE IMPERATIVE LIST ASK (the [21:59] capture) is the same question.
  if (detectPerM2ListAsk(text)) return true;
  const marker = /(?:^|[\s,.;:!?„“"'(])(?:po|za|na|по|за|на)\s*(?:m2|m²|м2|м²|kvadrat\p{L}*|квадрат\p{L}*)(?![\p{L}\p{N}])/iu;
  const lowRaw = text.toLowerCase();
  const compact = lowRaw.replace(/[^\p{L}\p{N}²]/gu, '');
  const rateMarker = marker.test(text)
    // English «price per m² / by square metre», including the fused spacing
    // variant ("…bypriceperm²" → "…bypriceperm²" compact has «perm²»).
    || /(?:po|za|na|по|за|на|per|by)(?:цена|price)?(?:m|м)[²2]/u.test(compact)
    || /(?:po|za|na|по|за|на|per|by)(?:цена|price)?(?:kvadrat|квадрат|squaremet(?:re|er)|met(?:re|er))/u.test(compact);
  if (!rateMarker) return false;
  // A market/area ask is a different question — it gets its own (band) answer.
  const market = /(?<![\p{L}\p{N}])(?:prosek\p{L}*|prosecn\p{L}*|просек\p{L}*|просечн\p{L}*|najevtin\p{L}*|најевтин\p{L}*|naselb\p{L}*|населб\p{L}*|opstin\p{L}*|општин\p{L}*|cel\s+grad|цел\s+град|vo\s+skopje|во\s+скопје|kako\s+se\s+dviz\p{L}*|како\s+се\s+движ\p{L}*|pazar\p{L}*|пазар\p{L}*)(?![\p{L}\p{N}])/iu;
  if (market.test(text)) return false;
  // A NAMED AREA IS THE MARKET'S QUESTION (the 2026-12-07 TUI chat): «КОЛКУ
  // ОДАТ СТАНОВИТЕ ПО КВАДРАТ СЕГА ВО АЕРОДРОМ И НОВО ЛИСИЧЕ» named two areas
  // and asked the market level — the subject arm claimed it and asked for an
  // Евидентен број, because the stand-down above only knew the WORD «населба».
  // `detectLocation` is the market lane's own area reader (static pool plus the
  // caller's feed vocabulary), so the two lanes agree on what "an area" is.
  if (detectLocation(text, [...feedLocations]) !== undefined) return false;
  // A SET MARKER + A RATE MARKER IS THE SET ASK ("these three by price per
  // m²", "both by price per m²") — the marker names the subject, the rate
  // marker names the question. A comparison, availability ask, or a rate
  // ceiling search keeps its own lane: the new definite/numeral lexicon forms
  // (станови, становите, становиве) are also ordinary property nouns.
  const markerHit = resolveSetMarker(text);
  if (markerHit) {
    if (detectComparisonRequest(text) || detectAvailabilityAsk(text)
      || detectAvailabilityPlural(text) || detectSqmRate(text) !== undefined) return false;
    // A SINGULAR demonstrative (тоа/ова/this/that) is a weak marker: it only
    // names a set as a bare rate phrase («тоа по м²») or in a rate question
    // («kolku ide toa po kvadrat?»). Inside a different question about the
    // subject itself («kako mu doagja toa po kvadrat?») it keeps that lane.
    if (!markerHit.strong
      && /(?:kako|како|doagja|доаѓа|how)/iu.test(text)) return false;
    return true;
  }
  // THE ASK: a question word, or the noun «цената» used as the subject of one.
  const ask = /(?<![\p{L}\p{N}])(?:kolku|koja|koj|koe|kolkav\p{L}*|колку|која|кој|кое|колкав\p{L}*|which|what|how|show|give)(?![\p{L}\p{N}])/iu;
  return ask.test(text);
}

/** «ТЕ ПРАШУВАМ ОПШТО» — the client's answer to a SUBJECT CLARIFY, and it
 *  means the MARKET question, not a flat. The 2026-12-07 TUI chat: after
 *  «за која недвижност?» the client said «ТЕ ПРАШУВАМ ОПШТО»; no lane owned it,
 *  the classifier timed out, and the idle responder served the buy/rent opener —
 *  the market question he had asked twice was thrown away.
 *
 *  NARROW ON PURPOSE: a general word alone is not enough («ОПШТО ДА» is not a
 *  market ask). The message must either ASK in general (the ask verb) or name
 *  the market subject (цени/пазар/квадрат), and it must not carry a specific
 *  referent — no Евидентен број, no money, no named area — because those keep
 *  their own lanes. The caller is the market lane (inbound.ts), which owns the
 *  scope (the stored area or the whole city).
 */
function detectGeneralMarketClarifyImpl(text: string): boolean {
  if (firstEbNumber(text) !== undefined) return false;
  if (collectMoneyMentions(text).length > 0) return false;
  if (detectLocation(text, []) !== undefined) return false;
  const t = normalizeMc(text);
  const general = /(?<![\p{L}\p{N}])(?:opsto|општо|generalno|генерално|voopsto|воопшто)(?![\p{L}\p{N}])/iu.test(t);
  const askVerb = /(?<![\p{L}\p{N}])(?:te|те|ve|ве)?\s*(?:prasuvam|прашувам|prasav|прашав)(?![\p{L}\p{N}])/iu.test(t);
  const marketNoun = /(?<![\p{L}\p{N}])(?:ceni|цени|cenite|цените|pazar|пазар|pazarot|пазарот|kvadrat|квадрат)(?![\p{L}\p{N}])/iu.test(t);
  // «НЕ ПРАШУВАМ ЗА КОНКРЕТЕН СТАН» is the same statement in its negative form.
  const notSpecific = /(?<![\p{L}\p{N}])(?:ne|не)\s+(?:prasuvam|прашувам|prasame|прашам)\s+(?:za|за)\s+(?:konkret\p{L}*|конкрет\p{L}*)(?![\p{L}\p{N}])/iu.test(t);
  // A DEFINITE flat is a subject, not a general frame: «општо за станот» asks
  // about the one on the table, and the price lane owns it.
  const definiteFlat = /(?<![\p{L}\p{N}])(?:stanot|станот|kukjata|куќата|lokalot|локалот)(?![\p{L}\p{N}])/iu.test(t);
  return notSpecific || (general && (askVerb || marketNoun) && !definiteFlat);
}

function detectSqmRateImpl(text: string): number | undefined {
  const mentions = collectMoneyMentions(text);
  // A BAND NAMES ITS CEILING (the [02:14] capture): «1500 1600 EVRA ZA
  // KVADRAT» is a RANGE, and a cap taken from the lower end would refuse the
  // very rows the client named. Every figure that carries the per-m² marker
  // counts; the largest is the one he is asking up to.
  let best: number | undefined;
  for (const m of mentions) {
    const tail = text.slice(m.end, m.end + 24);
    if (!SQM_RATE_TAIL_RE.test(tail)) continue;
    if (best === undefined || m.amount > best) best = m.amount;
  }
  // THE RATE NOUN MAY LEAD THE FIGURE (the [21:33] capture): «ЦЕНА ЗА КВАДРАТ
  // ДО 2000 М2». The marker read above only accepts a per-m² phrase AFTER the
  // number («2000 евра за квадрат», «2000/м²»), so a client who states the
  // axis first — «цена за квадрат до 2000», «цена по м² до 2000», «цената за
  // квадрат најмногу 2000» — had no rate at all and the figure fell into the
  // AREA reader (2.000 м²!) while the cap became a 200-euro sum. A LEADING
  // price-word × per-m² noun × cap marker × figure is the same ceiling. The
  // cap marker is required: «колку е цената за квадрат за станот од 150.000»
  // asks about a flat whose total is 150.000 and stays a question.
  let lm: RegExpExecArray | null;
  while ((lm = SQM_RATE_LEAD_RE.exec(text)) !== null) {
    const n = parseInt(lm[1].replace(/[\s.,]/g, ''), 10);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (best === undefined || n > best) best = n;
  }
  // A RATE THAT LOOKS LIKE A YEAR (the [13:39] field capture): «НАЈДЕТЕ МИ
  // НЕШТО ДО 1900Е ЗА КВАДРАТ ОКОЛУ ЛЕПТОКАРИЈА ИЛИ КАПИТОЛ» — 1.900 €/m² sits
  // inside the money scan's construction-year window (1900..2100), so the
  // figure was DROPPED before the per-m² marker was ever consulted and the
  // whole turn read as no request at all (Lina greeted the client and asked
  // buy-or-rent again). With an explicit per-m² marker after it the figure is
  // a rate, never a year: the same marker the scan above uses decides.
  const yearish = /(?<![\p{L}\p{N}])(\d{4})(?!\d)/gu;
  let ym: RegExpExecArray | null;
  while ((ym = yearish.exec(text)) !== null) {
    const n = Number(ym[1]);
    if (!Number.isFinite(n) || n < 1900 || n > 2100) continue;
    const tail = text.slice(ym.index + ym[0].length, ym.index + ym[0].length + 24);
    if (!SQM_RATE_TAIL_RE.test(tail)) continue;
    if (best === undefined || n > best) best = n;
  }
  return best;
}

/** THE FLAT BEHIND THE RING'S DISTANCE (the [04:05] capture).
 *
 *  The 1 km ring answers «немам ништо во 1 km од ТЦ Скопјанка — најблиску што
 *  имам е на 1,4 km» and then asks the widen question. The client's natural
 *  reaction is to ask WHICH flat that is — «STO TI E TOA NA 1.4KM ?», «KOJ STAN
 *  SE NAOGJA NA 1.4KM OD SKOPJANKA ?», «KOJ E TOJ STAN ?» — and the old turn
 *  repeated the same paragraph three times, then hallucinated («точните детали
 *  … ги немам») over a row it had just measured. This predicate owns that ask:
 *  a WHICH/WHAT word plus either a DEICTIC (тоа/тој/тој стан) or the very
 *  DISTANCE the ring quoted. A bare where-word alone is not enough — «NA KOJA
 *  ULICA E ?» is the address ladder, not the identity of the nearest row. */
export function detectRingNearestAsk(text: string): boolean {
  const W = '(?:^|[\\s,.;:!?„“"(])';
  const E = '(?:[\\s,.;:!?„“")]|$)';
  // The Latin-mixed/diacritic-omitted spelling ("коj е тоj") is read on the
  // normalized fold as well as the raw text.
  const nt = normalizeMc(text).toLowerCase();
  // The English class-table form "that one at 490 m from Leninova" is fused by
  // the spacing typo ("thatoneat490mfromLeninova"): the word boundaries vanish
  // but the deictic word and the figure are still inside the compact key.
  const compactRaw = text.toLowerCase().replace(/\s+/gu, '');
  const compactFold = normalizeMc(text).toLowerCase().replace(/\s+/gu, '');
  const gluedFigure = /\d+(?:[.,]\d+)?(?:km|км|kilometri|километри|metri|метри|meter|metres|meters|m|м)/u.test(compactFold);
  const gluedAsk = /(?:кој|што|koj|sto|which|what|where)/u.test(compactFold)
    || /(?:кој|што|koj|sto|which|what|where)/u.test(compactRaw);
  const gluedDeictic = /(?:thatone|theone|thatflat|theflat|thisone|whichone|whichflat|toj|toa|тој|тоа)/u.test(compactRaw)
    || /(?:тхатоне|тхеоне|тхатфлат|тхефлат|тој|тоа)/u.test(compactFold);
  if (gluedDeictic && (gluedFigure || gluedAsk)) return true;
  const askWord = new RegExp(`${W}(?:sto|shto|sho|koj|koja|koe|kade|што|шо|сто|кој|која|кое|каде|which|what|where)${E}`, 'iu');
  // THE DEICTIC — he points at the thing the last turn described.
  const deictic = new RegExp(`${W}(?:toa|toj|tie|тоа|тој|тие|toj\\s+stan|тој\\s+стан|that\\s+one|the\\s+one|this\\s+one|that\\s+flat|the\\s+flat|which\\s+(?:flat|one)|it|that)${E}`, 'iu');
  const figure = new RegExp(`\\d+(?:[.,]\\d+)?\\s*(?:km|км|kilometri|километри|metri|метри|metar|метар|m|м)(?![\\p{L}\\p{N}])`, 'iu');
  const hasAsk = askWord.test(text) || askWord.test(nt);
  const hasDeictic = deictic.test(text) || deictic.test(nt);
  const hasFigure = figure.test(text) || figure.test(nt);
  if (hasDeictic && hasFigure) return true;
  if (!hasAsk) return false;
  if (hasDeictic) return true;
  // …or he repeats the DISTANCE as the name of the row: «на 1,4 км», «на 1400
  // метри». Only a figure with a distance unit counts — a bare number here is
  // an Евидентен број, not a measurement.
  return hasFigure;
}

/** A CHECK-THEN-ARRANGE TURN (the [04:28] capture): «AJDE PROVERI DALI SE
 *  PRODAVA USTE PA KE SE DOGOVORIME». He is not asking whether the flat exists —
 *  he is telling us to check it and says the arrangement follows. That is
 *  consent to proceed, so the turn takes his details instead of asking «дали
 *  сакате да го исконтактирам сопственикот?» — a question he had just
 *  answered. Both halves are required: a CHECK (proveri / dali se prodava /
 *  dali e dostapen) and a PROCEED clause (pa ke se dogovorime / da se vidime /
 *  da zakazime). «DALI E USTE DOSTAPEN ?» alone stays a plain availability
 *  question — nothing is agreed by asking. */
export function detectProceedAfterCheck(text: string): boolean {
  const W = '(?:^|[\\s,.;:!?„“"(])';
  const E = '(?:[\\s,.;:!?„“")]|$)';
  const check = new RegExp(
    `${W}(?:prover\\p{L}*|провер\\p{L}*|dali\\s+(?:se\\s+)?(?:prodava|izdava|dostap\\p{L}*|slobod\\p{L}*)|дали\\s+(?:се\\s+)?(?:продава|издава|достап\\p{L}*|слобод\\p{L}*))`,
    'iu');
  if (!check.test(text)) return false;
  // THE COPULA IS IN BOTH SCRIPTS: /i folds ќ/Ќ but NOT Latin «s» to Cyrillic
  // «с», so «ПА ЌЕ СЕ ДОГОВОРИМЕ» matched nothing while «pa ke se dogovorime»
  // did — the Cyrillic capture sentence is the one that matters.
  const proceed = new RegExp(
    `${W}(?:pa|па|PA|ПА)\\s+(?:(?:ke|ќе|kje)\\s+)?(?:se|се)\\s+(?:dogovor\\p{L}*|договор\\p{L}*|vid\\p{L}*|вид\\p{L}*|slusame|слушаме)`
    + `|${W}(?:ke|ќе|kje)\\s+(?:se|се)\\s+(?:dogovor\\p{L}*|договор\\p{L}*|vid\\p{L}*|вид\\p{L}*|slusame|слушаме)`
    + `|${W}(?:pa|па)\\s+(?:da|да)\\s+(?:se|се)\\s+(?:dogovor\\p{L}*|договор\\p{L}*|vid\\p{L}*|вид\\p{L}*|slusame|слушаме)`
    + `|${W}(?:ke|ќе|kje)\\s+(?:zakaz\\p{L}*|закаж\\p{L}*|dojd\\p{L}*|дојд\\p{L}*)`,
    'iu');
  // THE CONDITIONAL VIEWING IS THE ARRANGE HALF (the [07:06] capture):
  // «ПРОВЕРИ ДАЛИ ЈА ИМА УШТЕ, И АКО Е ДОСТАПНА БИ САКАЛ ДА ЈА ПОСЕТАМ» —
  // the same check-then-arrange turn as [04:28], phrased as a wish instead of
  // «па ќе се договориме». Only the visit REQUEST counts, never the availability
  // grammar (the CHECK itself), or «ДАЛИ Е СЕУШТЕ ДОСТАПЕН?» would become its
  // own consent — the reason detectArrangeClause is narrower than
  // detectVisitRequest, which owns the availability arms too.
  return proceed.test(text) || detectArrangeClause(text);
}

/** THE ARRANGE HALF of a check-then-arrange turn: what the client wants to
 *  happen once the check clears — the visit request families WITHOUT the
 *  availability grammar (`дали е достапен?`, `се продава ли уште?`), which is
 *  the check and never the consent to it. */
const ARRANGE_DESIRE_RE =
  /(?<![\p{L}\p{N}])(?:sakam|sakame|bi\s+sakal|bi\s+sakala|posakuvam|сакам|сакаме|би\s+сакал|би\s+сакала|посакувам)(?![\p{L}\p{N}])[^.!?\n]{0,60}?(?:poset|pogledn|razgled|vidam|vidime|посет|погледн|разглед|видам|видиме)/iu;

export function detectArrangeClause(text: string): boolean {
  if (matchesBoth(VISIT_NEGATION_RE, text)) return false;
  if (ARRANGE_DESIRE_RE.test(text)) return true;
  if (matchesBoth(VISIT_VIEWING_NOUN_RE, text)) return true;
  return matchesBoth(VISIT_POSET_VERB_RE, text);
}

/** THE PURCHASE MAGNITUDE (the [20:11] sweep of the captured price answers):
 *  on a BUY search a EURO cap below anything this market sells is the
 *  dropped-thousands shorthand — «DO 200 EVRA», «CENTAR SO CENA OKOLU 115
 *  EVRA», «KE DADAM 400 E» mean 200.000 / 115.000 / 400.000. Banked
 *  literally, the funnel dead-ends: «DO 200 EVRA» produced a NO-MATCH turn
 *  for 200 euros, and the client never heard that his own flats were inside
 *  his money.
 *
 *  The three rules that keep it honest:
 *   • ONLY on a purchase — RENT keeps its literal hundreds (250–1300 € a month
 *     is the real band, and the same words are CORRECT there);
 *   • ONLY with a EURO MARKER in the message — «100000», «200 ILJADI»,
 *     «до 100.000» are read exactly as typed;
 *   • IDEMPOTENT — a scaled figure is over the floor, so a second pass leaves
 *     it alone (the handler re-applies it after the session service is known,
 *     which is the case this rule exists for: the buy intent came in an
 *     EARLIER turn).
 *  Pinned in `tests/price-answer-sweep.test.ts`. */
export const PURCHASE_MIN_PLAUSIBLE_EUR = 10000;

/** THE PER-M² PURCHASE FLOOR: a €/m² ceiling at or above this is a PURCHASE
 *  price. No rent on this market reaches 400 €/m² (the feed's rents sit at
 *  5–10 €/m²), so the client's own rate answers the market question exactly
 *  like a purchase-sized total does. One constant, both readers (extractSlots
 *  and the session-level inference in applySlots). */
export const PURCHASE_MIN_PLAUSIBLE_EUR_PER_SQM = 400;
// The marker may be GLUED to the digits («300EVRA», «120000evra» — both
// captured), so only a LETTER to the left disqualifies it.
const EURO_MARKER_RE =
  /(?<![\p{L}])(?:евра|евро|евр|evra|evro|evr|eur|€|[eE])(?![\p{L}\p{N}])/iu;

export function purchaseBudgetMagnitude(amount: string, text: string): string {
  if (!EURO_MARKER_RE.test(text)) return amount;
  const n = Number(String(amount).replace(/[^\d]/g, ''));
  if (!Number.isFinite(n) || n <= 0 || n >= PURCHASE_MIN_PLAUSIBLE_EUR) return amount;
  return String(n * 1000);
}

/** ALTERNATIVE BUDGET (the [20:08] capture): «MOZE SO EDNA DO 80000 ILI DVE DO
 *  140000» — TWO money figures for TWO shopping shapes: ONE flat up to 80.000,
 *  OR TWO flats whose TOTAL stays inside 140.000.
 *
 *  `detectBudget` keeps the LARGEST figure, so the old read made 140.000 "the
 *  budget": the serve put a 133.000 трисобен beside a 55.000 двособен (53.000
 *  over the single cap AND 48.000 over the "two" total), and the next «DRUGO
 *  NESTO IMA?» refilled with a 110.000 row because 110.000 ≤ 140.000 looked
 *  like a criteria fit.
 *
 *  Shape: a COUNT (one/two, еден/две, 1/2) AND a cap on EACH side of an OR
 *  marker, both sides carrying money. A count without money on one side is the
 *  room RANGE («edna ili dve»), whose own detector now vetoes this shape.
 *  The money scan is the SAME `collectMoneyMentions` `detectBudget` uses. */
export interface CountBudget { single: string; pair: string }

const COUNT_ONE_TOKEN_RE = /(?<![\p{L}\p{N}])(?:една|еден|едно|1|edna|eden|edno|ena)(?![\p{L}\p{N}])/iu;
const COUNT_TWO_TOKEN_RE = /(?<![\p{L}\p{N}])(?:две|два|2|dve|dva)(?![\p{L}\p{N}])/iu;
const COUNT_BUDGET_OR_RE = /(?<![\p{L}\p{N}])(?:или|ili|or)(?![\p{L}\p{N}])/iu;

export function detectCountBudget(text: string): CountBudget | undefined {
  const split = COUNT_BUDGET_OR_RE.exec(text);
  if (!split) return undefined;
  const clause = (from: number, to: number): { count: 1 | 2; amount: number } | undefined => {
    const part = text.slice(from, to);
    const amounts = collectMoneyMentions(part).map(m => m.amount);
    if (amounts.length === 0) return undefined;
    const one = COUNT_ONE_TOKEN_RE.test(part);
    const two = COUNT_TWO_TOKEN_RE.test(part);
    if (one === two) return undefined; // neither, or a range's own two ends
    return { count: one ? 1 : 2, amount: Math.max(...amounts) };
  };
  const left = clause(0, split.index);
  const right = clause(split.index + split[0].length, text.length);
  if (!left || !right || left.count === right.count) return undefined;
  const single = left.count === 1 ? left.amount : right.amount;
  const pair = left.count === 2 ? left.amount : right.amount;
  if (single <= 0 || pair < single) return undefined;
  return { single: String(single), pair: String(pair) };
}

/** THE ONE BEDROOMS→ROOMS CONVENTION of this feed (the [09:46] capture): the
 *  feed's `bedrooms` field is a ROOM count, so «една спална» is a ДВОСОБЕН (2)
 *  and «две спални» a ТРИСОБЕН (3). `detectBedrooms`/`detectBedroomsRange`
 *  apply the same +1 inline (they also have to police the noun); the lanes that
 *  name bedrooms in the SHORT form — «MOZE SO EDNA … ILI SO DVE …», no noun at
 *  all — read the conversion from HERE, so the two can never drift.
 *  Evidence in the field: «IMAVTE EDEN STAN KAJ SJO SO DVE SPALNI?» is the
 *  трисобен (EB 66), and the [20:08] pair served a двособен for «so edna» and a
 *  трисобен for «so dve». */
export function roomsFromBedrooms(bedrooms: number): number {
  return bedrooms + 1;
}

/** A BARE bedroom count — «SO EDNA», «SO DVE», «SO TRI» — with no спални/соби
 *  noun on it (the noun shapes belong to `detectBedrooms`). Returns the count of
 *  BEDROOMS named, never rooms. A property/option noun in the same message
 *  («MOZE EDEN STAN DO 80000», «DAJ MI DVE OPCII») means FLATS — that is a
 *  quantity, not a size, so the detector abstains. */
const BARE_BEDROOM_COUNT_RE =
  /(?<![\p{L}\p{N}])(?:so|со)\s+(една|еден|едно|edna|eden|edno|две|два|dve|dva|три|tri)(?![\p{L}\p{N}])/iu;
const BARE_COUNT_TYPE_NOUN_RE =
  /стан|stan|гарсоњер|garsonjer|куќ|kukj|делов|delov|плац|plac|локал|lokal|опци|opci|пар|par\b|комбинира/iu;

export function detectBareBedroomCount(text: string): number | undefined {
  const m = BARE_BEDROOM_COUNT_RE.exec(text);
  if (!m) return undefined;
  if (BARE_COUNT_TYPE_NOUN_RE.test(text)) return undefined;
  const word = m[1].toLowerCase();
  if (/^(?:една|еден|едно|edna|eden|edno)$/u.test(word)) return 1;
  if (/^(?:две|два|dve|dva)$/u.test(word)) return 2;
  return 3;
}

/** Every ROOM-CATEGORY mention in a message, with its position. Both scripts
 *  and both shapes: the adjective ("двособен", "dvosoben", "trosoben", "dvo
 *  sobno") and the counted noun ("2 sobi", "3 sobni", "две соби"). Overlapping
 *  hits (":двособен " inside a longer word-number phrase) keep the LONGEST, and
 *  a hit wholly inside another is dropped — one word, one category. */
function collectRoomCategories(text: string): Array<{ rooms: number; index: number; end: number }> {
  const hits: Array<{ rooms: number; index: number; end: number }> = [];
  /** Did a BEDROOM noun (спална/спални) name a category in this message? The
   *  elided-count pass below rides on it — a message that merely SAYS «spalni»
   *  somewhere («SPALNI BILO KOLKU . MOZE SO EDNA DO 80000…», the [20:08]
   *  either-or budget) counts FLATS, not bedrooms. */
  let bedroomNounSeen = false;
  for (const [re, rooms] of BED_WORDS) {
    const g = new RegExp(re.source, 'giu');
    let m: RegExpExecArray | null;
    while ((m = g.exec(text)) !== null) {
      if (m[0].length === 0) { g.lastIndex += 1; continue; }
      if (/спалн|spaln/iu.test(m[0])) bedroomNounSeen = true;
      hits.push({ rooms, index: m.index, end: m.index + m[0].length });
    }
  }
  const dg = /(\d+)\s*[-\s]?\s*(?:sobi|soba|sobni|soben|sobna|sobno|соби|соба|собни|собен|собна|собно)/giu;
  let dm: RegExpExecArray | null;
  while ((dm = dg.exec(text)) !== null) {
    const n = parseInt(dm[1], 10);
    if (n >= 1 && n <= 5) hits.push({ rooms: n, index: dm.index, end: dm.index + dm[0].length });
  }
  // DIGIT + BEDROOM NOUN («1 SPALNA DO 120000 I 2 SPALNI DO 250000»): the
  // digits above are the ROOM count («2 sobi»); a bedroom count is one more
  // (rooms = bedrooms + living room), the same convention as BED_WORDS.
  const dbg = /(\d+)\s*[-\s]?\s*(?:spalna|spalni|spalno|спална|спални|спално)/giu;
  let dsm: RegExpExecArray | null;
  while ((dsm = dbg.exec(text)) !== null) {
    const n = parseInt(dsm[1], 10);
    if (n >= 1 && n <= 4) {
      bedroomNounSeen = true;
      hits.push({ rooms: n + 1, index: dsm.index, end: dsm.index + dsm[0].length });
    }
  }
  // THE SECOND CATEGORY NEEDS NO NOUN (the [23:27] capture): «MOZE SO EDNA
  // SPALNA DO 120000 , SO DVE DO 250000» — the client names «една спална» and
  // then only «so dve», because the AXIS is already spoken. The room-word scan
  // above requires the noun on every category, so the second one vanished and
  // the message collapsed to `bedrooms=2, budget=250000` — two двособни were
  // served, BOTH over the 120.000 the client had just named for the one-bedroom.
  // The elision is only readable when a bedroom noun ALREADY named a category
  // in this message — «SPALNI BILO KOLKU . MOZE SO EDNA DO 80000 ILI DVE DO
  // 140000» merely says the word while waiving the axis, and there the counts
  // are FLATS (the [20:08] either-or budget). The money is REQUIRED on the bare
  // side, so «so dve» answering a count question can never become a category.
  if (bedroomNounSeen && !detectSizeWaived(text)) {
    const bare = /(?<![\p{L}\p{N}])(?:so|со|i|и|ili|или)\s+(една|еден|едно|edna|eden|edno|две|два|dve|dva|три|tri|четири|cetiri|chetiri)\s*(?=(?:do|до)(?![\p{L}]))/giu;
    let bm: RegExpExecArray | null;
    while ((bm = bare.exec(text)) !== null) {
      const word = (bm[1] ?? '').toLowerCase();
      const n = /^(?:една|еден|едно|edna|eden|edno)$/u.test(word) ? 1
        : /^(?:две|два|dve|dva)$/u.test(word) ? 2
          : /^(?:три|tri)$/u.test(word) ? 3 : 4;
      hits.push({ rooms: n + 1, index: bm.index, end: bm.index + bm[0].length });
    }
  }
  hits.sort((a, b) => a.index - b.index || (b.end - b.index) - (a.end - a.index));
  const kept: Array<{ rooms: number; index: number; end: number }> = [];
  for (const h of hits) {
    if (kept.some(k => h.index >= k.index && h.end <= k.end)) continue;
    kept.push(h);
  }
  return kept;
}

/**
 * PER-CATEGORY MONEY (the [19:14] capture): «DVOSOBEN MOZE DO 90000 I TROSOBEN
 * DO 150000» / «2 sobi do 90.000, 3 sobi do 150.000» / «do 90.000 dvosoben i do
 * 150.000 trosoben» — TWO room categories, each with its OWN cap.
 *
 * The figure is paired with the category BY POSITION, not by proximity: each
 * category owns the text between it and the next one, and the FIRST figure in
 * that stretch is its cap. A figure BEFORE the first category belongs to it,
 * and a category already capped (the reversed «do X dvosoben» order) hands its
 * stretch figure to the next uncapped category. Fewer than two categories WITH
 * money is not this lane — a single category keeps the plain budget slot.
 *
 * Returns the categories cheapest-first (room count ascending).
 */
export function detectCategoryBudgets(text: string): Array<{ rooms: number; budget: string }> | undefined {
  const cats = collectRoomCategories(text);
  if (cats.length < 2) return undefined;
  const ordered = [...cats].sort((a, b) => a.index - b.index);
  const firstMoney = (s: string): number | undefined => collectMoneyMentions(s)[0]?.amount;
  const caps: Array<number | undefined> = ordered.map(() => undefined);
  const put = (from: number, amount: number): void => {
    for (let i = Math.max(0, from); i < caps.length; i++) {
      if (caps[i] === undefined) { caps[i] = amount; return; }
    }
  };
  const pre = firstMoney(text.slice(0, ordered[0].index));
  if (pre !== undefined) put(0, pre);
  for (let i = 0; i < ordered.length; i++) {
    const next = i + 1 < ordered.length ? ordered[i + 1].index : text.length;
    const amount = firstMoney(text.slice(ordered[i].end, next));
    if (amount !== undefined) put(i, amount);
  }
  const byRooms = new Map<number, string>();
  for (let i = 0; i < ordered.length; i++) {
    const amount = caps[i];
    if (amount === undefined) continue;
    if (!byRooms.has(ordered[i].rooms)) byRooms.set(ordered[i].rooms, String(amount));
  }
  if (byRooms.size < 2) return undefined;
  return [...byRooms.entries()].sort((a, b) => a[0] - b[0]).map(([rooms, budget]) => ({ rooms, budget }));
}

// "било каде" / "bilo kade" / "каде било" / "секаде" / "anywhere" — the
// client has NO location preference. This SATISFIES the location criterion
// (the funnel stops asking "кој дел од градот?") and the presentation spans
// the whole city, ordered from the most popular neighborhoods (Центар,
// Капиштец, Карпош, Аеродром, Кисела Вода, Влае, Ѓорче Петров, then the
// rest). Latin + Cyrillic.
// "NEBITNO KADE" ([23:47] capture): the one-word negative + the place adverb.
// Missing from the list, so the funnel re-asked the neighbourhood the client had
// just released and the next turn ("VAZNO E DA E DO 80000" — what matters is
// the price, not the area) landed on the SAME question a second time. The bare
// dismissal ("NEBITNO" alone, answering "во кој дел?") is handled by the
// guarded branch in detectAnywhere below, never by this list: "небитно колку
// соби" is a SIZE waive and must keep its own lane.
// The anywhere grammar is BUILT (grammar.ts), not enumerated here: the ADVERB
// family (било каде / секаде / каде и да е / во секој дел), the wh+било forms
// with an OPTIONAL place noun, and the dismissal predicates with or without
// one. The "bare" half (noun elided — NEBITNO, SEEDNO, BILO KOJA) needs the
// caller's criterion guard, so it is a separate pattern.

/**
 * A criterion the client names INSTEAD of the area. When one of these sits in the
 * message, a bare "any" dismissal is releasing THAT criterion — price, size,
 * floor, or the property type itself — not the neighbourhood. "небитно колку
 * соби" is the size waive; "bilo koja kuca" is "any house", which says nothing
 * about where it should stand. Latin is normalised to Cyrillic first.
 */
// Latin alternatives stay: normalizeMc leaves letters it cannot map (and "dz"
// does not become "џ"), so an unnormalised spelling must still trip the guard.
const ANYWHERE_OTHER_CRITERION_RE = /(?:колку|цена|цени|цената|буџет|пари|денар|евра|спалн|соби|собен|квадрат|м2|спрат|лифт|паркинг|греење|старост|куќ|стан|имот|простор|соба|cen|budzet|pari|denar|evr|spaln|sobi|soben|kvadrat|sprat|lift|parking|kukj|stan|imot|prostor|soba)/iu;

const _anywhereSlotsRe = buildAnywhereSlots();
const _anywhereBareRe = buildAnywhereBareSlots();

/** True when the message is a BARE dismissal («НЕБИТНО», «BILO KOJA», «SEEDNO»)
 *  with no criterion of its own — the shape that means "whatever you ASKED,
 *  I don't care". The caller supplies the question (the [23:51] capture: the
 *  same «НЕБИТНО» answered a BEDROOMS question and released the AREA, so the
 *  presentation went city-wide and dropped the landmarks the client had just
 *  named). Bare ≠ explicit: «било каде»/«секаде» name the area and stay
 *  anywhere no matter what was asked. */
export function detectBareCriterionDismissal(text: string): boolean {
  return _anywhereBareRe.test(text) || _anywhereBareRe.test(normalizeMc(text))
    || fuzzyHasToken(text, ANYWHERE_TYPO_TOKENS);
}

/** «ПА ТИ КАЖАВ КАДЕ» — the client says he ALREADY gave it (the [23:50]
 *  capture). This is not an answer to the question on the table: it is a
 *  complaint that the funnel forgot what he said, and answering it with the
 *  same question again («во кој дел од градот?» after he had named two
 *  landmarks) is the loop the owner called out.
 *
 *  The grammar is the SAYING VERB IN THE PAST plus a person/«веќе» marker, in
 *  either script (normalizeMc turns Latin into Cyrillic, but a spelling it maps
 *  onto «каз-»/«напис-» — the common Latin transliteration of «каж-»/«напиш-» —
 *  must fire on its own, so both stems are enumerated). A NEGATED saying
 *  («не ти кажав», «I didn't tell you») is the opposite claim and stays out. */
const TOLD_YOU_VERB = '(?:каж|каз)(?:ав|авме|авте)|рек(?:ов|овме)|напиш(?:ав|авме)|напис(?:ав|авме)|пиш(?:ав|авме)';
const TOLD_YOU_RE = new RegExp(
  '(?:^|[^\\p{L}])'
  // English told-you shapes (Class I includes the English column): «i told
  // you …», «i already told you …», «two bedrooms i told you», «i said …».
  + '(?:(?:i|we)\\s+(?:(?:already|ve|ве)\\s+)?(?:told|said)(?:\\s+you)?'
  + '|(?:told|told\\s+you)\\b'
  + '|(?:(?:па|pa)\\s+)?(?:'
  // a PERSON marker + the verb: «(па) ти кажав», «веќе ти кажав», «ти веќе реков»
  + '(?:ти|ве|ви|ti|ve|vi)\\s+(?:(?:веќе|веќе|vekje|veke)\\s+)?'
  + '|(?:(?:веќе|веќе|vekje|veke)\\s+(?:(?:ти|ве|ви|ti|ve|vi)\\s+)?)'
  + ')'
  + TOLD_YOU_VERB
  + ')'
  + '(?=$|[^\\p{L}])',
  'iu');
/** The negated claim is the opposite one — never a recall complaint. */
const NOT_TOLD_YOU_RE = new RegExp(
  `(?:^|[^\\p{L}])(?:(?:не|ne)\\s+(?:(?:ти|ве|ви|ti|ve|vi)\\s+)?(?:${TOLD_YOU_VERB})|(?:i|we)\\s+(?:didn't|did\\s+not|never)\\s+(?:tell|say)|(?:didn't|did\\s+not)\\s+tell)(?=$|[^\\p{L}])`, 'iu');

/** THE CLIENT'S OWN FORGETTING («не го запишав бројчето», «не му го памтам
 *  бројот», «не се сеќавам на бројчето»). It is the sentence that follows a
 *  recall of a listing he saw — and it names no criterion, so every lane that
 *  reads it as a complaint about OUR memory (the told-you nag) or as a fresh
 *  question (the discovery grill) is wrong: the listing already described is
 *  what he wants, without its number.
 *  The forgetting verb and the number noun must sit in ONE clause, in either
 *  order, so «не знам што да правам со бројот» stays out. */
const FORGET_VERB = '(?:запиша\\p{L}*|zapisa\\p{L}*|запамти\\p{L}*|zapamti\\p{L}*|упамти\\p{L}*|upamti\\p{L}*|памета\\p{L}*|pameta\\p{L}*|памта\\p{L}*|pamta\\p{L}*|сеќава\\p{L}*|sekjava\\p{L}*|srekjava\\p{L}*)';
const NUMBER_NOUN = '(?:број\\p{L}*|broj\\p{L}*|бројка\\p{L}*|brojka\\p{L}*)';
const FORGOT_CLAUSE = `(?:^|[^\\p{L}])(?:не|ne)\\s+(?:(?:го|му|ми|ти|ви|ги|се|go|mu|mi|ti|vi|gi|se)\\s+)*`;
export function detectForgotNumber(text: string): boolean {
  const t = String(text ?? '').replace(/\s+/g, ' ');
  if (!t) return false;
  const one = (s: string): boolean => {
    const fwd = new RegExp(`${FORGOT_CLAUSE}${FORGET_VERB}[^.!?\\n]{0,30}${NUMBER_NOUN}`, 'iu');
    const back = new RegExp(`${FORGOT_CLAUSE}${NUMBER_NOUN}[^.!?\\n]{0,30}${FORGET_VERB}`, 'iu');
    return fwd.test(s) || back.test(s);
  };
  return one(t) || one(normalizeMc(t));
}

/** «ЗОШТО МИ КАЖА ДЕКА Е СТАРА ПОНУДА И ДЕКА ЈА НЕМА ВЕЌЕ ?» — A CHALLENGE
 *  ABOUT OUR OWN WORDS (the [12:35] capture).
 *
 *  The client is not negotiating a fee and not asking about the market: he is
 *  quoting an answer this appliance gave him and asking us to account for it.
 *  That turn was served the 500-ден visit-fee disclosure — because no predicate
 *  recognised it, the closing arm owned the state, and a pending fee answered a
 *  question it had nothing to do with.
 *
 *  THE SHAPE: a LEADING why-word PLUS either a first-person TOLD verb («ми
 *  кажа», «ми рече», «пиша», «велиш», «тврдиш») or a reference to our own
 *  listing («во понуда», «на страницата», «на сајтот»). Money words are a veto:
 *  «зошто наплаќате 500?» is fee traffic, not this lane. */
export function detectOwnClaimChallenge(text: string): boolean {
  const W = '(?:^|[^\\p{L}\\p{N}])';
  const E = '(?=$|[^\\p{L}\\p{N}])';
  const why = new RegExp(`${W}(?:zosto|зошто|zaso|зашо|kako\\s+toa|како\\s+тоа)${E}`, 'iu');
  if (!why.test(text)) return false;
  // FEE TRAFFIC IS NEVER THIS LANE (isFeeTraffic owns it, and the ladder must
  // not lose a rung to an explanation).
  if (/(?:провизи|provizi|надомест|nadomest|наплаќ|naplak|наплат|naplat|накнад|naknad|fee|пари|pari|посета|poseta)/iu.test(text)) return false;
  const told = new RegExp(`${W}(?:ми\\s+)?(?:кажа|каже|каж|рече|велиш|velis|kaza|rece|pisa|пиша|tvrdis|тврди)\\p{L}*${E}`, 'iu');
  if (told.test(text)) return true;
  // «ПА ЗОШТО УШТЕ ЈА ИМАТЕ ВО ПОНУДА НА СТРАНИЦАТА» — the same challenge about
  // our listing, with no told-verb at all.
  return /(?:во\s+понуда|понудата|на\s+страница|на\s+сајт|ponuda|stranica|sajt|сајтот)/iu.test(text);
}

export function detectToldYouNag(text: string): boolean {
  if (NOT_TOLD_YOU_RE.test(text)) return false;
  const cyr = normalizeMc(text);
  if (NOT_TOLD_YOU_RE.test(cyr)) return false;
  // A RECALL OF ONE OF OUR LISTINGS IS NOT A NAG (the [05:48] capture). «ИМАШЕ
  // ЕДНА КУЌА ШТО СЕ ИЗДАВАШЕ КАЈ ВАС, ОКОЛУ УНИВЕРЗАЛНА И КАТОЛИЧКА» is the
  // client asking us to FIND the house — the seen-listing lane owns that turn.
  // The nag lane ran first, claimed it through the second half of the same
  // message («не го запишав бројчето…»), and answered «вратив се во
  // разговорот… во кој дел од градот?» — the listing he had just described was
  // never searched, twice in one day.
  if (detectSeenListingRecall(text) || detectSeenListingRecall(cyr)) return false;
  // …AND THE CLIENT FORGETTING HIS OWN NOTES IS NOT A NAG EITHER («не го
  // запишав бројчето», «не му го памтам бројот»): the forgetting is HIS; this
  // lane is about what WE failed to remember. It is also exactly the sentence
  // that follows a recall (the number he never wrote down).
  if (detectForgotNumber(text) || detectForgotNumber(cyr)) return false;
  return TOLD_YOU_RE.test(text) || TOLD_YOU_RE.test(cyr);
}

/** THE CLIENT RELEASED THE PRICE («BILO KOLKU» / «било која цена»).
 *
 *  A released criterion is an ANSWER, never a blank (the discovery contract):
 *  without this the money question was simply asked AGAIN. The [04:14] capture
 *  is the field case — «BILO KOLKU» answered «до која сума?» and the funnel
 *  repeated «Која е горната граница на цената…» instead of serving the pair it
 *  already had.
 *
 *  NARROW ON PURPOSE. A real figure anywhere in the message is a CAP, not a
 *  waiver («bilo kolku do 100000»), and a SIZE noun makes «било колку» the size
 *  waiver it has always been («spalni bilo kolku» → sizeWaived), so neither may
 *  land here. Only the price itself is named (or the sentence clearly waives
 *  it) — «било која цена», «цената не ми е битна», «парите не се проблем»,
 *  «нема ограничување за цена». */
export function detectBudgetWaived(text: string): boolean {
  if (detectBudget(text)) return false;
  const cyr = normalizeMc(text);
  // A SIZE noun means the bare «било колку» is about the flat's size.
  if (/(?<![\p{L}])(?:спалн|соб|собен|квадрат|м2|м²|големин|површин)(?![\p{L}])/iu.test(text)
    || /(?<![\p{L}])(?:spaln|sob|kvadrat|golemin|povrsin)/iu.test(text)) return false;
  const W = '(?:^|[^\\p{L}])';
  const E = '(?=$|[^\\p{L}])';
  // «било колку» / «колку и да е» / «kolku i da e» — any amount.
  if (new RegExp(`${W}(?:(?:било|bilo)\\s+)?колку(?:\\s+и)?(?:\\s+да\\s+е)?${E}`, 'iu').test(text)) return true;
  if (new RegExp(`${W}kolku(?:\\s+i)?(?:\\s+da\\s+e)?${E}`, 'iu').test(text)) return true;
  // A NAMED price waiver.
  if (new RegExp(`${W}(?:било|bilo)\\s+(?:која|koja|кој|koj|каков|kakov)\\s*(?:било|bilo)?\\s*(?:цена|цената|cena|cenata|буџет|budzet)${E}`, 'iu').test(text)) return true;
  if (/(?:цената|цена|cena|cenata)\s+(?:не\s+(?:ми\s+)?(?:е|e)\s+)?(?:битн|важн|bitn|vazn)/iu.test(cyr)) return true;
  if (/(?:парите|парата|parite|parata|цената)\s+(?:не\s+(?:се|se)\s+)?(?:проблем|problem)/iu.test(cyr)) return true;
  // «нема ограничување за цена/буџет» / «без ограничување на цената».
  if (/(?:нема|без|nema|bez)\s+(?:никакво\s+)?(?:ограничување|ogranicuvanje)\s*(?:за|на|на\s+)?\s*(?:цена|цената|буџет|cena|budzet)/iu.test(cyr)) return true;
  return false;
}

/** True when the client says "anywhere" — no location preference. */
function detectAnywhereImpl(text: string): boolean {
  if (matchesBoth(_anywhereSlotsRe, text)) return true;
  // BARE DISMISSALS, answer-shaped (the [23:47]/[23:48] captures): the client
  // replies to "во кој дел од градот?" with the noun ELIDED — "NEBITNO"
  // ("[I have] no preference") or "BILO KOJA" ("[any neighbourhood] will do").
  // Both ARE the location answer; without them the funnel re-asked the area the
  // client had just released (the [23:48] capture asked for a населба twice).
  // The grammar is a dismissal FORM, not a phrase list: any wh-word with "било"
  // on either side (било кој/која/кое/кои, кој/која/кое/кои било), plus сеедно
  // and the one-word negative. The guard keeps the OTHER dismissals in their own
  // lanes by the criterion they name (ANYWHERE_OTHER_CRITERION_RE).
  // The shapes themselves come from grammar.ts (buildAnywhereBareSlots):
  // било+кој/која/кое/кои, the reversed order, NEBITNO/SEEDNO, and the
  // predicate forms. Raw AND normalised are tested — normalizeMc lowercases and
  // transliterates, but a Latin spelling it cannot map must still fire.
  // The grammar, then the ONE-KEY TYPO class (fuzzyHasToken, edit distance 1):
  // "nebitnno", "seadno" are the same answer, and a capture should not be
  // needed to teach each misspelling.
  const dismissed = detectBareCriterionDismissal(text);
  const cyr = normalizeMc(text);
  return dismissed
    && !ANYWHERE_OTHER_CRITERION_RE.test(text)
    && !ANYWHERE_OTHER_CRITERION_RE.test(cyr);
}

// ── Size Waived ──────────────────────────────────────────────────────────────
// Client says size/bedrooms don't matter — skip the bedrooms question.
// Built from grammar.ts word classes via slot permutations.
const SIZE_WAIVED_RE = buildSizeWaivedSlots();

/** True when the client says size/bedrooms don't matter. */
function detectSizeWaivedImpl(text: string): boolean {
  // THE GENERATED TYPO-FOLDED RELEASE FORMS (Gap 3): fused spacing, mixed
  // script and Cyrillic-spelled English rows are not word-boundary regex hits.
  if (isBedroomReleaseForm(text)) return true;
  if (matchesBoth(SIZE_WAIVED_RE, text)) return true;
  // «NE MI IGRA TOA ULOGA» IS THE SAME WAIVER (the operator's [13:05] capture):
  // the funnel asked «колку спални соби?» and the client answered «НЕ МИ ИГРА
  // ТОА УЛОГА» — the idiom says the size is not a criterion, but it shares no
  // word with the «не ми е битно» family, so nothing claimed it and the same
  // question went out again. The idiom is the predicate here: не/ne + (ми/ни
  // clitic) + игра/igra + an optional subject + улога/uloga, in either order.
  if (/(?<![\p{L}\p{N}])(?:не|ne)\s+(?:ми|ни|mi|ni)\s+(?:игра|igra)\p{L}*(?:\s+\p{L}+){0,3}?\s+(?:улога|uloga)(?![\p{L}\p{N}])/iu.test(text)) return true;
  if (/(?<![\p{L}\p{N}])(?:не|ne)\s+(?:игра|igra)\p{L}*\s+(?:улога|uloga)(?![\p{L}\p{N}])/iu.test(text)) return true;
  if (/(?<![\p{L}\p{N}])(?:улога|uloga)(?:та|ta)?\s+(?:не|ne)\s+(?:ми|mi)\s+(?:игра|igra)(?![\p{L}\p{N}])/iu.test(text)) return true;
  // THE WAIVER IS A CLAUSE, NOT THE WHOLE MESSAGE (the [23:34]/[23:35] capture):
  // «NEBITNO KOLKU SPALNI↵BITNO E DA E DO 350 EVRA» — the client released the
  // size and named the money in the same breath. Every waiver slot that carries
  // a bare form is ENDISH-anchored (a SIZE concession may follow — «nebitno za
  // golemina, edna spalna» — which is why they look at the end of the text), so
  // the price clause cancelled the waiver, the funnel asked «колку спални
  // соби?» a third time, and only the client's irritated repeat got through.
  // A sentence boundary (newline, «.», «!», «?») starts a NEW criterion, so a
  // waiver that owns one such clause is an answer. Commas are NOT boundaries:
  // «nebitno za golemina, edna spalna» stays one clause with its size
  // concession, which is exactly the case the ENDISH anchor protects.
  const clauses = text.split(/[\n.!?]+/u).map(c => c.trim()).filter(Boolean);
  if (clauses.length > 1 && clauses.some(c => matchesBoth(SIZE_WAIVED_RE, c))) return true;
  // Size-DIRECTION pivot (exhausted-pivot hardening): "a nesto pogolem da
  // vidime" — the client moves off the current size frame without naming a
  // count. "pomalo" is NOT here: "помало нешто" is owned by the see-offers
  // flow (smallest-first). Word-boundary anchored; "pomale" typo still rides
  // the grammar slots.
  return /(?<![\p{L}\p{N}])(?:pogolem(?:a|o)?|поголем(?:а|о)?)(?![\p{L}\p{N}])/iu.test(text);
}

// ── Price Priority ───────────────────────────────────────────────────────────
// Client says cheapest is the priority — sort by price, skip budget question.
// Built from grammar.ts word classes via slot permutations.
const PRICE_PRIORITY_RE = buildPricePrioritySlots();

/** True when the client says cheapest is the priority. */
function detectPricePriorityImpl(text: string): boolean {
  if (matchesBoth(PRICE_PRIORITY_RE, text)) return true;
  // Typo fallback: "daj nesto poftinoo"-class slips that miss every listed
  // spelling. The keyword is long and unambiguous — distance-1 is safe.
  return fuzzyHasToken(text, ['поевтино', 'појефтино', 'поефтино']);
}

// “daj nesto poeKtino vo toj reon” (the 21:39 transcript) — a cheaper-search
// ASK. The client wants REAL cheaper options in the current area, or — when
// the area has nothing cheaper — an offer of other neighborhoods. This must
// NEVER be swallowed by contact-collection (“Да ми го оставите бројот на
// телефон?”), the fee, or an investment-opinion excuse: it is a SEARCH, not
// a market opinion. Runs through matchesBoth so normalizeMc (Latin→Cyrillic
// normalization) is covered too.
// THE PRICE-DIRECTED half of the alternatives family: «исто е скапо», «истата
// цена», «прескапо», «не ми одговара цената». These are complaints about the
// MONEY, which ask for a cheaper row. They live apart from the bare more-word
// members («друго нешто», «покажи други», «predlozi mi») because those name
// NO direction — «ДРУГО НЕШТО ИМА ?» after a pair was shown is "anything
// else?", and the cheaper-ask copy («нема поевтини станови … соседните
// населби») answered a question the client never asked (the [01:48] field
// capture, first pair on the table).
const CHEAPER_DEMAND_RE =
  /(?:isto e skapo|исто е скапо|пак е скапо|пак скапо|пак e skapo|isto skapo|istata cena|истата цена|skapa e|скапо е|skapo e|сЀ уште е скапо|сè уште е скапо|previsoko e|превисоко е|preskapo|прескапо|ne mi odgovara cenata|не ми одговара цената|cenata ne mi odgovara|цената не ми одговара|ne odgovara cenata|не одговара цената|poeftino|poeftina|poektino|poektina|poftino|poftina|поевтино|поевтина|поефтино|поефтина|појефтино|појефтина|pojeftino|pojeftina)/iu;

/** True when the client asks for something cheaper (any spelling). */
export const detectCheaperSearch = memoByText(detectCheaperSearchImpl);
function detectCheaperSearchImpl(text: string): boolean {
  // A cheap-price EVALUATION is not a request for cheaper options: the client
  // says the quoted price is good. "многу ефтина" used to ride the "многу е"
  // fragment of the alternatives list and dump unrelated cheaper properties.
  if (isCheapPriceEval(text)) return false;
  // A DISMISSED CHEAPER IS NOT A CHEAPER ASK (the [01:49] field capture):
  // «НЕМОРА ПОЕФТИНИ ДАЈ МИ ПОСКАПО АКО ИМА» says "no need for cheaper — give
  // me dearer if you have it". The cheaper word was in the sentence, so the
  // cheaper lane served «нема поевтини … соседните населби» — the opposite
  // direction. The pricier lane (detectBudgetUpAsk) owns the turn.
  if (/(?:немора|не\s+мора|ne\s+mora|не\s+сакам|ne\s+sakam|без\s+потреба)[^.!?\n]{0,16}(?:поевтин|поефтин|појефтин|poeftin|poektin|poftin)/iu.test(text)) return false;
  return detectPricePriority(text) || CHEAPER_DEMAND_RE.test(text) || extFires('cheaper', text);
}

// The client asks for ALTERNATIVE suggestions — "predlozi mi", "drugi
// lokaciii", "pokazi drugi", "други предлози" — typically answering the
// not-found line ("Дали би сакале да Ви предложам слични имоти од други
// локации?") or asking for other options after disliking the current one. In
// property_query this must PIVOT to a real city-wide presentation, never
// repeat the not-found line (the stuck loop: every "predlozi mi" re-rendered
// "не можам да го најдам имотот со Евидентен број 250"). Latin + Cyrillic.
const SUGGEST_ALTERNATIVES_RE =
  /(предложи ми|предложете ми|предложи|предложете|sugeri|сугерирај|сугерирате|sugeriraj|predlozi mi|predlozete mi|predlozi|predlozete|други локации|друга локаци|drugi lokacii|drugi lokaciii|drugi lokacija|druga lokaci|други предлози|drugi predlozi|покажи други|pokazi drugi|покажете други|pokazete drugi|нешто друго|друго нешто|nesto drugo|неколку други|некои други|имаш ли други|имате ли други|imas li drugi|imate li drugi|дали имате други|dali imate drugi|на друго место|во друго место|на другa локаци|во другa локаци|na drugo mesto|vo drugo mesto|drugo mesto|druga lokacija|на друг реон|во друг реон|на друг дел|во друг дел|na drug reon|vo drug reon|drugi reon|drugi del|нешто на друго|nesto na drugo|kazi mi drugo|кажи ми друго|kazi mi vo drugo|кажи ми во друго|што имате на друго|shto imate na drugo|што имате во друго|shto imate vo drugo|da mi kazes za drugo|да ми кажеш за друго|isto e skapo|исто е скапо|пак е скапо|пак скапо|пак e skapo|isto e skapo|isto skapo|istata cena|истата цена|skapa e|скапо е|skapo e|сЀ уште е скапо|сè уште е скапо|previsoko e|превисоко е|mnogu e(?![\p{L}])|многу е(?![\p{L}])|preskapo|прескапо|ne mi odgovara cenata|не ми одговара цената|cenata ne mi odgovara|цената не ми одговара|ne odgovara cenata|не одговара цената|poeftino|poeftina|poektino|poektina|poftino|poftina|поевтино|поевтина|поефтино|поефтина|појефтино|појефтина|pojeftino|pojeftina)/iu;

/** True when the client asks for alternative suggestions / other options. */
export function detectSuggestAlternatives(text: string): boolean {
  if (SUGGEST_ALTERNATIVES_RE.test(text)) return true;
  // Typo fallback for the anchor words ("predlozzi mi"). Deliberately NO
  // "друго/други": the 5-letter form is hyper-ambiguous — distance-1 hits
  // ("drugi opcii", "drugo nesto ima?") belong to the rejection/ladder flows.
  return fuzzyHasToken(text, ['предложи', 'предложете', 'предлози']) || extFires('suggest-alt', text);
}

// "DRUG STAN VO CENTAR" / "друг стан во центар" / "покажи друго" / "нешто друго"
// — the client wants to see OTHER properties or something different, not locate
// a specific one. Must bypass both property_description (property_locate) and
// price_ask (price answer) so the classifier routes it as SEARCH_REQUESTED.
// Covers: друг/drugi + property words, покажи/прикажете + други, нешто друг// 'друг стан', 'drugi stanovi', 'покажи други', 'нешто друго',
// 'поефтино', 'next apartment' — the client wants OTHER properties,
// not locate a specific one. Must bypass property_description and price_ask
// so the classifier routes it as SEARCH_REQUESTED → presentation.
function _isDrugAlt(text: string): boolean {
  const t = text.toLowerCase();
  // Matches: друг/drugi + property words, покажи/прикажете + други,
  // нешто друго, drugo nesto, imate li drugo, поевтино/поефтино/
  // poeKtino (the cheaper-word typo family — poeKtino was the 21:39
  // transcript miss), next apartment — ANY pattern meaning
  // "other/another property".
  // Cheaper-word family (без LLM contract): the ф→т slip (poeftino), the
  // ф→к slip (poektino — the 21:39 transcript), dropped vowel (poftino),
  // й-insertion (pojeftino), Cyrillic поефтино/појефтино.
  const hasDrugAlt = /друг(?:и|а|о|ом)?|drugi?|drgo|drugo\s+nesto|друго\s+нешто|нешто\s+друг|nesto\s+drug|покажи\s+други|pokazi\s+drugi|прикажете\s+други|покажете\s+други|имате\s+ли\s+друг|имаш\s+ли\s+друг|imate\s+li\s+drugi?|imas\s+li\s+drugi?|дали\s+имате\s+друг|dale\s+imate\s+drugi|next\s+(?:apartment|property|flat|house|option)|поевтино|поевтина|поефтино|поефтина|појефтино|појефтина|poeftino|poeftina|poektino|poektina|poftino|poftina|pojeftino|pojeftina|drugo\s+mesto|друго\s+место|na\s+drugo\s+mesto|vo\s+drugo\s+mesto|на\s+друго\s+место|во\s+друго\s+место|drugi\s+reon|drugi\s+del|drugi\s+lokaci|друг\s+реон|друг\s+дел|друга\s+локаци|na\s+drugi\s+reon|vo\s+drugi\s+reon|на\s+друг\s+реон|во\s+друг\s+реон/i.test(t);
  if (!hasDrugAlt) return false;
  // Exclude pure price questions: "која е цената", "колку е цената" —
  // these ask for THE price, not alternatives.
  return !/(?<![\p{L}\p{N}])(?:koja|колку|kolku|која)(?![\p{L}\p{N}])/iu.test(t);
}
/** True when the client asks for OTHER properties or something different. */
export function detectDrugAlternative(text: string): boolean {
  return _isDrugAlt(text);
}


function detectRejectionImpl(text: string): boolean {
  return REJECT_RE.test(text) || extFires('rejection', text);
}

// Location nagging: after the privacy protocol ("the exact address is shared
// 2 hours before the visit"), the client pushes back with questions like
// "KAKO TOGAS KE ZNAM DALI MI ODGOVARA LOKACIJATA?" — they want to know
// if the general area suits them. Instead of repeating the privacy protocol,
// the bot should reveal the nearby landmark as a compromise.
// Covers: kako/како + togas/тогаш + znamm/знам + lokacija/адреса/kade,
//        kakoto ke znam/kako ke znam, kade ke bide, odgovara li mi,
//        pasam li mi lokacijata, dali mi odgovara, da znam dali kade,
//        kako da znam dali, ke znam dali, za da znam kade,
//        moram da znam kade, kako da odlucam, dali mi odgovara reonot,
//        kade e vo blizina, which neighborhood, which area,
//        dali e vo centar, dali e blizu, kade potocno, and all
//        "kako ... ke znam ... dali ... lokacija/adresa" grammar combos.
/** True when the client is nagging about location suitability after the
 *  privacy protocol — they want to know the general area, not the exact address.
 *  Covers: kako/toгas/ke/znam + lokacija/adresa, dali mi odgovara lokacijata,
 *  moram da znam kade e, kako da odlucam, which area/neighborhood,
 *  dali e vo centar/aerodrom, kade potocno, etc. */
export function detectLocationNag(text: string): boolean {
  // Individual regex tests (can't chain || on .test() outside function)
  return (
    // "како ќе знам дали локацијата ми одговара" — broad match (with optional togas/toga filler)
    /(?:како|kako)\s+(?:тогаш|togas|тога|toga)?\s*(?:ќе|ke|ще|shte)?\s*(?: знам|znam|znaam|знаам)\s+(?:дали|dali|дали)/iu.test(text)
    // "дали ми одговара локацијата" / "дали локацијата ми одговара"
    || /(?:дали|dali|дали)\s+(?:ми\s+)?(?:одговара|odgovara|прилега|prilega|паса|pasa)\s+(?:локација|локацијата|lokacija|lokacijata|адреса|адресата|adresata|реонот|реон|reon|местото|место)/iu.test(text)
    // "дали локацијата е за мене" / "дали ми одговара реонот"
    || /(?:дали|dali|дали)\s+(?:локација|локацијата|lokacija|lokacijata|адреса|адресата|adresata|реонот|реон|reon|местото|место)\s+(?:е|e|е\s+за|e\s+za|ми\s+одговара|ми\s+прилега)/iu.test(text)
    // "како да одлучам каде е" / "како да знам каде е" — generic location uncertainty
    || /(?:како|kako)\s+(?:да|da)\s+(?:одлучам|odlucam|знам|znam)\s+(?:каде|kade|kad|ka[je])\s+(?:е|e|се\s+нао[гѓ]а|se\s+naogja)/iu.test(text)
    // "moram da znam kade e" / "морам да знам каде е"
    || /(?:moram|mora|treba|морам|мора|треба)\s+(?:(?:да|da)\s+)?(?:знам|znam|znaam)\s+(?:каде|kade|kad|ka[je])\s+(?:е|e|се\s+нао[гѓ]а|se\s+naogja)/iu.test(text)
    // "za da znam kade e" / "за да знам каде е"
    || /(?:за\s+да|za\s+da)\s+(?:знам|znam)\s+(?:каде|kade|kad|ka[je])\s+(?:е|e|се\s+нао[гѓ]а|se\s+naogja)/iu.test(text)
    // "koj reon e" / "кој реон е" — asking about which area/neighborhood
    || /(?:кој|koj|која|koja|кое|koe)\s+(?:реон|reon|дел|del|део|deo|локација|lokacija|населба|naselba|област|oblast)\s+(?:е|e|е\s+тоа|е\s+тој|е\s+таа)/iu.test(text)
    // "which neighborhood" / "which area" — English
    || /(?:which|what)\s+(?:neighborhood|area|part|district|location|section|zone)/iu.test(text)
    // "dali e vo blizina" / "дали е во близина" / "dali e blizu" — general proximity check
    || /(?:дали|dali|дали)\s+(?:е|e|стои|stoi|е\s+сместен|е\s+нао[гѓ]а|se\s+naogja)\s+(?:(?:во|vo)\s+)?(?:бли[зж]ина|blizina|бли[зж]у|blizu|центар|centar|аеродром|aerodrom)/iu.test(text)
    // "kade e vo blizina na" / "каде е во близина на" — general proximity
    || /(?:каде|kade|kad|ka[je])\s+(?:е|e|стои|stoi|е\s+сместен)\s+(?:во\s+)?(?:бли[зж]ина|blizina)/iu.test(text)
    // "kade potocno" / "каде поточно"
    || /(?:каде|kade|kad|ka[je])\s+(?:поточно|potocno|точно|tochno|tocno|конкретно|konkretno|посебно|posebno)\s+(?:е|e|се|se|е\s+тоа|е\s+тој)/iu.test(text)
    // "koj del od gradot" / "кој дел од градот" — which part of the city
    || /(?:кој|koj|која|koja|кое|koe)\s+(?:дел|del|део|deo)\s+(?:од|od|на|na)\s+(?:град|grad|градот|gradot)/iu.test(text)
    // "dali e vo centar/aerodrom" — direct area check
    || /(?:дали|dali|дали)\s+(?:е|e)\s+(?:во|vo|на|na)\s+(?:центар|centar|аеродром|aerodrom|водно|vodno|кисела\s+вода|kisela\s+voda|карпош|karpos|чента|centa|лисиче|lisice|ново\s+лисиче|novo\s+lisice|Ѓорче|Gjorce|Ѓорче\s+Петров|Gjorce\s+Petrov)/iu.test(text)
    // "od koj reon e" / "од кој реон е" — which area is it in
    || /(?:од|od|на|na|во|vo)\s+(?:кој|koj|која|koja|кое|koe)\s+(?:реон|reon|дел|del|део|deo|населба|naselba|локација|lokacija|област|oblast)\s+(?:е|e|е\s+тоа|е\s+тој|е\s+таа)/iu.test(text)
    // Broad fallback: lokacija + znaam/odlucam/odgovara/pasa combo
    || /(?:локација|локацијата|lokacija|lokacijata|адреса|адресата|adresata)\s+(?:[а-яА-Яa-zA-Z\s]{0,25})?\s+(?:знам|znam|одлучам|odlucam|одговара|odgovara|погодна|pogodna|соодветна|soodvetna)/iu.test(text)
    // English: "how will I know", "where exactly is it", "which area"
    || /(?:how\s+(?:will|can|do)\s+I\s+know|where\s+exactly\s+is\s+it|which\s+(?:area|neighborhood|part|district)|is\s+it\s+(?:near|in|close))\s*(?:\?|$)/iu.test(text)
    // "kako ke znam" catch-all for the "how will I know" family
    || /(?:како|kako)\s+(?:ќе|ke|ще|shte)?\s*(?:знам|znam|znaam|знаам|одлучам|odlucam|дознаам|doznaam)/iu.test(text)
    // "moram da znam" — must know
    || /(?:moram|mora|treba|морам|мора|треба)\s+(?:(?:да|da)\s+)?(?:знам|znam|znaam|знаам)\s+(?:каде|kade|kad|ka[je]|како|kako)/iu.test(text)
    // "za da znaam" — in order to know
    || /(?:за\s+да|za\s+da)\s+(?:знаам|znaam|знам|znam)\s+(?:каде|kade|kad|ka[je]|како|kako)/iu.test(text)
    // "kako da odlucam" — how to decide
    || /(?:како|kako)\s+(?:да|da)\s+(?:одлучам|odlucam|реширам|resiram|проценам|procenam)/iu.test(text)
    // "dali ke odgovara" — will it suit
    || /(?:дали|dali|дали)\s+(?:ќе|ke|ще|shte)\s+(?:ми\s+)?(?:одговара|odgovara|прилега|prilega|погодува|pogod)/iu.test(text)

    // ===== APPROXIMATE LOCATION: follow-up after privacy protocol =====
    // "ODPRILIKA" / "околу" / "приближно" / "некаде" — the client accepts
    // they won't get the exact address but wants the approximate area.
    // Single-word or short phrase: always show the nearby landmark.
    || /^(?:одприлика|odprilika|отприлике|otprilike)$/iu.test(text)
    || /^(?:приближно|priblizno|приближок|priblizok|поблиску|poblisku)$/iu.test(text)
    || /^(?:околу|okolu|околно|okolno|околината|okolinata)$/iu.test(text)
    || /^(?:некаде|nekade|некојде|nekojde|по некаде|po nekade)$/iu.test(text)
    || /^(?:блиску|blisku|близок|blizok|блиско|blisko)$/iu.test(text)
    || /^(?:од\s+прилика|od\s+prilika|от\s+прилике|ot\s+prilike)$/iu.test(text)
    || /^(?:приближна|priblizna|приближен|priblizen|приближна\s+локација|priblizna\s+lokacija)$/iu.test(text)
    // "одприлика каде" / "околу каде" / "приближно каде" — approximate + location question (exclude price words)
    || /(?:одприлика|odprilika|отприлике|otprilike|приближно|priblizno|околу|okolu|околно|okolno|некаде|nekade|блиску|blisku|блиско|blisko)\s+(?:каде|kade|kad|ka[je]|е|e|се|se)(?!\s+(?:колку|kolku|цената|cenata|цена|cena))/iu.test(text)
    // "okolu kolku e" / "одприлика каде е" — approximate + question (exclude price words)
    || /(?:одприлика|odprilika|отприлике|otprilike|приближно|priblizno|околу|okolu|околно|okolno|некаде|nekade|блиску|blisku|блиско|blisko)\s+(?:каде|kade|колку|kolku|кое|koe|кој|koj|која|koja)(?!\s+(?:е|e)\s+(?:цената|cenata|цена|cena))/iu.test(text)
    // "kade e okolu" / "каде е околу" — where approximately
    || /(?:каде|kade|kad|ka[je])\s+(?:е|e|се\s+нао[гѓ]а|se\s+naogja)\s+(?:околу|okolu|околно|okolno|приближно|priblizno|некаде|nekade|одприлика|odprilika)/iu.test(text)
    // "okolu kade" — approximately where
    || /(?:околу|okolu|околно|okolno|одприлика|odprilika|приближно|priblizno|некаде|nekade)\s+(?:каде|kade|kad|ka[je])\s+(?:е|e|се|se)/iu.test(text)
    // "kade e nekade vo" — where approximately in
    || /(?:каде|kade|kad|ka[je])\s+(?:е|e|се\s+нао[гѓ]а|se\s+naogja)\s+(?:некаде|nekade)\s+(?:во|vo|на|na)/iu.test(text)
    // "blisku do" / "блиску до" — close to. WORD-BOUNDED: „NAJBLISKU do
    // kaficot“ is a COMPARISON between the offered flats (detectNearestOfShown
    // owns it), and matching inside the superlative made this nag answer it
    // with the last flat's nearby landmark (the [22:03] capture).
    || /(?<!\p{L})(?:блиску|blisku|блиско|blisko|поблиску|poblisku)\s+(?:до|do|од|od|кон|kon)/iu.test(text)
    // "priblizno vo" / "приближно во" — approximately in
    || /(?:приближно|priblizno|околу|okolu|околно|okolno|некаде|nekade|одприлика|odprilika)\s+(?:во|vo|на|na)/iu.test(text)
    // "kolku e daleku" / "колку е далеку" — how far
    || /(?:колку|kolku|колкуми|kolkumi)\s+(?:е|e)\s+(?:далеку|daleku|оддалечено|oddalecheno|оддалечена|oddalechena)/iu.test(text)
  );
}

// Visit interest: the client wants to SEE the property. In property states
// (property_query/presentation) this is INTERESTED — "кога може да се
// погледне?", "сакам да ја видам", "организирај посета", the bare
// imperatives "договори ми" / "закажи ми" ("ДОГОВОРИ МИ ЗА ОВОЈ СО БРОЈ 89"
// = arrange a visit for 89) and availability questions ("дали е достапен?")
// all mean "I want to visit it". Latin and Cyrillic (clients type "KOGA BI
// MOZELO DA SE POGLEDNE STANOT?" more often than Cyrillic). The negation
// guard keeps "не сакам да ја видам" out.
const VISIT_INTEREST_RE =
  /(кога[^.!?\n]{0,40}(може|би можело|би можела)[^.!?\n]{0,25}(погледн|видам|разгледам|посета)|(сакам|би сакал|би сакала|посакувам)[^.!?\n]{0,40}(погледн|видам|разгледам|посета)|организира(ј|јте)?(?:\s+посета)?|закаж(и|е)(те)?(?:\s+посета)?|дали[^.!?\n]{0,30}достапен|дали[^.!?\n]{0,30}достапна|koga[^.!?\n]{0,40}(moze|bi mozelo|bi mozela)[^.!?\n]{0,25}(pogledn|vidam|razgledam|poseta)|sakam[^.!?\n]{0,40}(da ja vidam|da go vidam|da go poglednam|da go razgledam|poseta)|organiziraj(te)?(?:\s+poseta)?|zakaz(e|i)(te)?(?:\s+poseta)?|da[il][il][^.!?\n]{0,30}dostapen|da[il][il][^.!?\n]{0,30}dostapna|(?<![\p{L}\p{N}])(?:договори|dogovori)(?![\p{L}\p{N}])(?:\s+ми(?:\s+(?:ја|го))?)?|(?<![\p{L}\p{N}])(?:закажи|zakazi)(?![\p{L}\p{N}])(?:\s+ми)?|(?<![\p{L}\p{N}])(?:bi|би)\s+(?:go|го|ja|ја)\s+(?:videl|видел|videla|видела|poglednal|погледнал|poglednala|погледнала|razgledal|разгледал|razgledala|разгледала)(?![\p{L}\p{N}]))/iu;
// THE CONDITIONAL VISIT (the [19:26] capture «OVOJ ZA 350 EVRA KIRIJA BI GO
// VIDEL»): the client states the visit as a conditional — «би го видел» — and
// the family above knew only «sakam da go vidam». Nothing claimed the turn, so
// it fell into the search lane and was answered with «нема гарсоњери до 350»;
// the flat he had just named never became the subject. The negation guard runs
// first, so «ne bi go videl» stays a refusal.
// VIEWING-NOUN FAMILY (sweep visit-interest 24:09): оглед/ogled,
// разгледување/razgleduvanje, обиколка/obikolka, тура/tura, "во живо",
// "на лице место", "гледање/gledanje", "прошетам/prosetam" — the client
// asks FOR a viewing by naming the event noun (with mozi/можи typo), often
// WITHOUT any verb of wanting: "mozi li ogled na prostorot", "сакам термин
// за разгледување", "заинтересиран сум за тура низ просторот". Guarded by
// the negation check at the top of detectVisitInterest.
const VISIT_VIEWING_NOUN_RE =
  /(?<![\p{L}\p{N}])(?:оглед|ogled|разгледувањ\p{L}*|razgleduvan\p{L}*|обиколк\p{L}*|obikolk\p{L}*|тура|tura|гледање|gledanje|прошетам|prosetam|во\s+живо|vo\s+zivo|на\s+лице\s+место|na\s+lice\s+mesto|термин\s+за\s+(?:глед|оглед|разглед)|termin\s+za\s+(?:gled|ogled|razgled))(?![\p{L}\p{N}])/iu;

// THE CONTRACTED FORM CARRIES TWO CLITICS: «не би ја посетил» is a refusal, but
// the old guard allowed only ONE («не би посетил», «не го посетам»), so the
// «би + ја» shape slipped through and detectArrangeClause read it as a visit
// request — the same over-read in detectVisitRequest, fixed for both. The
// clitics stay optional and separate, so a plain «не посетам» still refuses.
// THE NEGATION MUST GOVERN THE VISIT, NOT JUST FOLLOW IT (the [20:12] capture,
// the 2026-11-30 queue item C): «НЕ САКАМ ДЕТАЛИ, САКАМ ПОСЕТА» is a VISIT
// ORDER with the description refused in the same sentence, and the old family
// vetoed on any «не сакам» — so the visit request was read as a refusal and the
// turn pivoted («Кажете ми што барате — куќа, деловен простор…?») on a client
// who had just said what he wanted.
// The window after the negation stops at CLAUSE PUNCTUATION (a token with a
// comma or a full stop ends it, so the refusal cannot reach across «,…») and
// must contain a visit word within three words — «не сакам (да ја) видам»,
// «не сакам да организирате посета», «не ми е потребна посета» still veto.
const VISIT_NEGATION_RE = new RegExp(
  '(?<![\\p{L}])(?:ne|не)\\s+'
  + '(?:bi|би|ke|ке|mi|ми|ме|me)?\\s*'
  + '(?:(?:go|ja|jas|gi|го|ја|ги)\\s+)?'
  + '(?:[^\\s,.!?;]+\\s+){0,3}?'
  + '(?:poset\\p{L}*|посет\\p{L}*|razgled\\p{L}*|разглед\\p{L}*|pogledn\\p{L}*|погледн\\p{L}*|vidam|видам|vidime|видиме|visit\\p{L}*|viewing)',
  'iu');

// Grammar-built slot regex — catches reversed word orders and missing person
// forms ("кога може да се види?" — 3rd person, "да видам кога може?" —
// verb-before-кога).
const _visitSlotsRe = buildVisitSlots();

// THE POSETA-VERB FAMILY (the [13:28] capture): "57 BI GO POSETIL." is a visit
// command — a visit-receipt client form the slot grammar never recognized, so
// the turn re-served the card and the interest died. The declined family
// (am/il/ila/it/i/ime/av/at) counts as interest; the negation guard runs first
// ("ne bi go posetil" stays a refusal).
const VISIT_POSET_VERB_RE =
  /(?<![\p{L}\p{N}])(?:poset(?:am|il|ila|it|i|ime|av|at)|посет(?:ам|ил|ила|ит|и|име|ав|ат))(?![\p{L}\p{N}])/iu;

export function detectVisitInterest(text: string): boolean {
  if (matchesBoth(VISIT_NEGATION_RE, text)) return false;
  if (VISIT_INTEREST_RE.test(text)) return true;
  // Sweep visit-interest 24:09: the viewing-noun family (оглед/обиколка/тура…)
  if (matchesBoth(VISIT_VIEWING_NOUN_RE, text)) return true;
  // Grammar slot check: reversed word orders, 3rd-person види, gerund погледање
  if (matchesBoth(_visitSlotsRe, text)) return true;
  if (matchesBoth(VISIT_POSET_VERB_RE, text)) return true;
  // Typo fallback: "posetS", "razgledSa" — long unambiguous visit words only.
  // The imperatives join them (the 22:18 bug: "ORGABIZIRAJ MI" — b↔n is ONE
  // edit from "organiziraj") after Lina's visit offer sat unanswered past the
  // chat TTL; the resume path needs the command recognized to close the funnel.
  return fuzzyHasToken(text, ['разгледам', 'разгледање', 'посета', 'организирај', 'закажи']) || extFires('visit-interest', text);
}

/**
 * A VISIT REQUEST — the client asks for the viewing in so many words: «70 BI
 * SAKAL DA GO POSETAM», «да го видам», «закажи ми посета», «можи ли оглед».
 * NARROWER than detectVisitInterest on purpose: that predicate also fires on
 * the mere WISH TO SEE (the interest tail «PA VIDI STO E SO NEGO /
 * ZAINTERESIRAN SUM», the grammar's bare «види») and on the typo fallbacks.
 *
 * The two are not interchangeable, and using the broad one as CONSENT costs the
 * client money terms he never accepted: the [19:32] capture says a repeated
 * visit request after the fee disclosure IS the agreement, while the older
 * pin (`tests/tui-captures-mining.test.ts`) says an interest tail must re-serve
 * the fee ask and NEVER jump to the contact ask. What separates them is the
 * REQUEST, so the fee-agreement gate asks this predicate, not the broad one.
 */
export function detectVisitRequest(text: string): boolean {
  if (matchesBoth(VISIT_NEGATION_RE, text)) return false;
  if (VISIT_INTEREST_RE.test(text)) return true;
  if (matchesBoth(VISIT_VIEWING_NOUN_RE, text)) return true;
  return matchesBoth(VISIT_POSET_VERB_RE, text);
}

/** The client asks whether an agency agent will accompany them to a viewing.
 * This is a distinct informational question, not visit-interest/fee consent:
 * answer it without disclosing or advancing the fee protocol. */
export function detectAgentAttendanceAsk(text: string, opts: { propertyContext?: boolean } = {}): boolean {
  const folded = normalizeMc(text);
  const asksAccompaniment = /(?:со\s+мене|ме\s+придруж\p{L}*|ќе\s+ме\s+придруж\p{L}*|ке\s+ме\s+придруж\p{L}*)/iu.test(folded);
  const futurePresence = /(?:ке|ќе)\s+(?:дојд\p{L}*|присуствува\p{L}*|бид\p{L}*|придруж\p{L}*)/iu.test(folded);
  const person = /(?:ти|вие|агент\p{L}*|агенц\p{L}*)/iu.test(folded);
  // THE VIEWING NOUN IS OPTIONAL WHEN THE CONVERSATION IS ALREADY THE VIEWING
  // (the [22:08] capture): «ТИ ЌЕ ДОЈДЕШ СО МЕНЕ?» names no property, no
  // viewing word — the client asks the AGENT about the visit he was just told
  // would be arranged, and the missing noun made the detector fail, so the
  // turn fell into the fee disclosure and was answered with «300 денари».
  // The caller passes propertyContext when a flat is on the table or the last
  // reply was about a visit, so the bare «with me?» reads as the viewing it
  // is; outside such a context the noun is still required.
  const viewing = /(?:посет\p{L}*|разглед\p{L}*|стан\p{L}*|недвижност\p{L}*)/iu.test(folded)
    || opts.propertyContext === true;
  const question = /\?|(?:^|\s)(?:дали|ке|ќе)(?=\s|$)/iu.test(folded);
  return asksAccompaniment && futurePresence && person && viewing && question;
}

/** The approved agency policy used as the safe seed until learned variants are
 * reviewed. Keep this distinct from the fee disclosure and funnel transitions. */
/** «КОЈА АГЕНЦИЈА СТЕ ВИЕ?» — the client (or the OWNER) asking WHO he is
talk to. The [19:36] capture: both sides asked it and both were answered with
whatever the funnel was about to say next (the client heard the patience line,
the owner heard the term re-asked), which reads as a bot that ignores people.
The answer is the agency's own name — one fact, no protocol — and the caller
then repeats the question that was pending, so the conversation continues.
Tight on purpose: an agency NOUN plus an asking shape about the agency itself;
a property/commission sentence that merely contains «агенција» never fires. */
export function detectAgencyIdentityAsk(text: string): boolean {
  const t = normalizeMc(text);
  return /(?<![\p{L}\p{N}])(?:koja|која)\s+(?:agencij|агенциј)\p{L}*\s+(?:ste|сте|e|е|se\s+vika|се\s+вика)/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:kako|како)\s+(?:se|се)\s+(?:vika|вика)\s+(?:agencij|агенциј)/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:od|од)\s+(?:koja|која)\s+(?:agencij|агенциј)\p{L}*\s+(?:ste|сте|se|се)/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:koe|кое|koja|која)\s+(?:e|е)\s+(?:imeto|името)\s+(?:na|на)\s+(?:agencij|агенциј)/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:koj|кој)\s+(?:ste|сте)\s+(?:vie|вие)(?![\p{L}\p{N}])/iu.test(t);
}

/** The agency's name, as the ONLY fact that answers the identity question.
 *  No fee, no protocol, no offer — the caller appends the pending question. */
export const AGENCY_IDENTITY_ANSWER = 'Ние сме агенцијата за недвижности Метрополис.';

/** A FEATURE QUESTION ANSWERED WHILE THE CONTACT IS BEING COLLECTED (the
 *  [02:31] regression): one fact, no second questionnaire — «Ќе го прашам
 *  сопственикот за овој детал…». The caller appends its own pending contact ask
 *  so the funnel still ends on the question it needs answered. */
export const FEATURE_OWNER_CHECK =
  'Ќе го прашам сопственикот за овој детал и ќе Ве известам веднаш штом добијам одговор.';

// THE OWNER'S OWN DIVISION OF WORK (the [22:08] capture): «ZA POSETI NA
// NEDVIZNOSTI SO KLIENTI SE ZADOLZENI AGENTI KOI GI VRSAT PREZENTACIITE.
// MOJATA RABOTA E KANCELARISKA.» The copy states BOTH halves — agents run the
// presentations and accompany the client, the assistant's work is office-based
// (organisation, coordination with the owners) — and never a fee amount: the
// question is who comes, not what it costs.
export const AGENT_ATTENDS_VIEWING_ANSWER =
  'Посетите и презентациите на недвижностите ги вршат нашите агенти — агент на Метрополис ќе Ве придружува при разгледувањето на избраната недвижност. Мојата работа е канцелариска: ја правам организацијата и врската со сопствениците. Кога ќе одлучите, ќе договориме термин — дали Ви одговара?';

export const AGENT_ATTENDS_VIEWING_KEY = 'learn.agent-accompanies-viewing';

/** The bank key of the BUSINESS-SPACE budget ask. Commercial traffic must never
 *  be answered with the residential budget wording ("…цената на станот"), and
 *  it must never be answered with a fabricated number either — the honest answer
 *  to "колку чини деловен простор?" is the funnel's own budget question. */
export const BUSINESS_BUDGET_ASK_KEY = 'discovery.ask.budget.business';

/** Code fallback for the business budget ask (the seed pool is optional). */
export const BUSINESS_BUDGET_ASK_FALLBACK = 'До која цена го барате деловниот простор?';

/** A commission/agency-fee question is not a property-budget ask: "колку е
 *  провизијата за локал?" belongs to the provision lane. */
const FEE_WORD_RE = /(?:провизиј|агенциск|надомест|commission)/iu;

/** The missing-quantity ask for a commercial space. See detectBusinessBudgetAsk. */
export function detectBusinessBudgetAsk(text: string): boolean {
  const t = normalizeMc(text);
  // A named commercial space is the precondition. detectBusiness already vetoes
  // a message that names стан/куќа ("стан до ресторан" is residential traffic
  // and its landmarks are not the property).
  if (!detectBusiness(text)) return false;
  // A CRITERION is not an ask: with the budget already stated ("деловен простор
  // до 500 евра") the funnel has nothing to ask for.
  if (detectBudget(text)) return false;
  // Other money lanes own their questions.
  if (FEE_WORD_RE.test(t) || isFeeTraffic(text) || isFeeFrame(text)) return false;
  if (detectMarketPriceAsk(text)) return false;
  // A RATE/SIZE question ("колку м² има локалот", "цена по квадрат") is not a
  // budget ask — answering it with "до која цена…" avoids the question.
  if (/(?:м2|м²|квадрат)/iu.test(t)) return false;
  // The price question itself: "колку чини/цената/пари/кирија", "која е цената".
  // normalizeMc maps a typed Latin c to ц ("cini" → "цини"), so the чини
  // family must list both spellings.
  const kolku = /колку[^.!?\n]{0,28}(?:цена|цени|цини|чини|коста|пари|кирија|изнесува|вредност)/iu.test(t);
  const kojaCena = /(?:која|каква|по\s+која)[^.!?\n]{0,20}(?:цена|цени|цини)/iu.test(t);
  // A bare "…, цена?" is an ask; the trailing "цената" of an OPINION
  // ("не ми се допаѓа цената") is not, so the question mark is required.
  const bareCena = /(?:цена|цени|цини|чини)\s*\?$/iu.test(t.trim());
  return kolku || kojaCena || bareCena;
}

// Property interest: the client expresses positive sentiment about a shown
// property — NOT scheduling ("кога може да се види") but liking ("ми се
// свиѓа 89", "заинтересиран сум", "го сакам"). This triggers the
// enthusiasm response ("Одличен избор! Дали би сакале да организирам
// посета?") which leads into the fee/presence workflow. Patterns cover
// both exact interest words and adjective + copula combos.
const PROPERTY_INTEREST_RE = new RegExp(
  "(?:\u0437\u0430\u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0438\u0440\u0430\u043D(?:\u0430|\u043E)?|zainteresiran(?:a|o)?|interes(?:en|sen)(?:en)?|interessen)(?=[^\\p{L}\\p{N}]|$)" +
  "|(?:\u043C\u0438\\s+\u0441\u0435|mi\\s+se)\\s+(?:\u0441\u0432\u0438[\u0453\u0433]\u0430|\u0441\u0432\u0438\u0433\u0430|svigja|sviga|\u0434\u043E\u043F\u0430[\u0453\u0433]\u0430|\u0434\u043E\u043F\u0430\u0433\u0430|\u0434\u043E\u043F\u0430\u0433\u0458\u0430|dopaga|dopagja|sviduva)" +
  "|(?:\u0433\u043E|go)\\s+(?:\u0441\u0430\u043A\u0430\u043C|\u0441\u0430\u043A\u0430\u0430\u043C|sakam|sakaam)" +
  "|(?:\u045C\u0435|ke)\\s+(?:\u0437\u0435\u043C\u0430\u043C|zemam)" +
  "|(?:\u0443\u0431\u0430\u0432\u0430?|\u0443\u0431\u0430\u0432\u043E?|ubav[aeo]?|\u0434\u043E\u0431\u0430\u0440|\u0434\u043E\u0431\u0440\u0430|\u0434\u043E\u0431\u0440\u043E|dobar|dobra|dobro|\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u0435\u043D|\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u043D\u0430|prekrasen|prekrasna|\u043D\u0430\u0458\u0443\u0431\u0430\u0432|najubav)\\s+(?:\u0435|e|\u043C\u0438\\s+\u0435|mi\\s+e)(?=[^\\p{L}\\p{N}]|$)" +
  "|(?:\u0435|e|\u043C\u0438\\s+\u0435|mi\\s+e)\\s+(?:\u0443\u0431\u0430\u0432\u0430?|\u0443\u0431\u0430\u0432\u043E?|\u0443\u0431\u0430\u0432\u0438\u043E\u0442|\u0434\u043E\u0431\u0430\u0440|\u0434\u043E\u0431\u0440\u0430|\u0434\u043E\u0431\u0440\u043E|\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u0435\u043D|\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u043D\u0430|\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u043D\u0438\u043E\u0442|dobar|dobra|dobro|ubav[aeo]?|prekrasen|\u043D\u0430\u0458\u0443\u0431\u0430\u0432|najubav)(?=[^\\p{L}\\p{N}]|$)" +
  "|(?:stanot?|\u0441\u0442\u0430\u043D\u043E\u0442?|\u043E\u0432\u043E\u0458|\u043E\u0432aa|\u043E\u0432\u0430|ovoj|ovaa|ova)\\s+(?:\u0435|e)\\s+(?:\u0443\u0431\u0430\u0432\u0430?|\u0434\u043E\u0431\u0430\u0440|\u043F\u0440\u0435\u043A\u0440\u0430\u0441\u0435\u043D|prekrasen|dobar|ubav[aeo]?)", "iu");

// "ме интересира" / "me interesira" / "ме заинтересира" — verb-form interest,
// the most common colloquial phrasing in Macedonian.  The main regex above
// only has the adjective form (заинтересиран).  Covers both scripts via
// matchesBoth().
// Latin-FOLDED via matchesBoth (hardening sweep: 26/31 generated interest
// phrasings were Latin and missed — "me interesira", "me zanima"). Written in
// ONE script; the bare-stem alternates catch suffix declensions.
const ME_INTEREST_RE = /ме\s+(?:интересира|интригира|заинтересира|заним[ае])|интересира|интригира|заинтересира|занимава|(?:interesira|intrigira|zainteresira|zanima)|бендис\w*|bendis\w*|замислен\w*|zamislen\w*/iu;

/** True when the client expresses interest in a specific property. */
const PROPERTY_NEGATION_RE = /(?:не|не)\s+(?:ми\s+се|ми\s+се)\s+(?:сви[ѓг]а|свига|допа[ѓг]а|допага|свиѓ|допаг)|(?:не|не)\s+(?:го|го)\s+(?:сакам|сакам)|(?:не|не)\s+(?:сум|сум)\s+(?:заинтересиран|заинтересиран)|(?:не|не)\s+(?:ме|ме)\s+(?:интересира|интригира|заинтересира|заним[ае])|(?:не|ne)\s+(?:ми|mi)\s+(?:е|e)\s+(?:интересн)/i;
// Single-letter-typo fallback: long unambiguous tokens only — "заинтересиран" slips
// ("zainteresiraa", "интересираа") miss every listed spelling. Deliberately NO
// свиѓа/допаѓа here: those are CLITIC forms whose meaning depends on word order
// ("svigja mi se" = reversed order = NOT interest), and normalizeMc folds
// "svigja" exactly onto "свиѓа" — token fuzz would break that contract.
const INTEREST_FUZZY_KWS = ['заинтересиран', 'интересира'];

// "ми е интересна / mi e interesna" — the interest ADJECTIVE after the dative
// copula. The adjective+copula arms in PROPERTY_INTEREST_RE list only the
// sentiment adjectives (убав/добар/прекрасен), so the 00:09 transcript
// ("GARSONJERAVA KAJ CRNOGORSKA AMBASADA MI E INTERESNA") matched NONE of
// them: the deterministic classifier saw only the garsonjera type word,
// tagged the message DETAILS_PROVIDED and the funnel re-fired the SEARCH
// engine — presenting a different property while the client was pointing at
// the one already on the table.
// Script-folded the same way: the whole "mi e + adjective" shape is checked
// against the Cyrillic fold, so Latin input ("mi e interesna", "mi e top",
// "mi e po kjeif") hits the same families (hardening sweep).
const MI_E_INTEREST_RE = /ми\s+е\s+(?:интересн\w*|топ|преубав|одличен|омил\w*|по\s+ќеиф|привлачн\w*|привлечн\w*|privlachn\w*|privlechn\w*|privlecen\w*|по\s+мера|po\s+мера|po\s+mera|нај\s*привл\w*|naj\s*privl\w*|(?:бас\s+)?по\s+мера)/iu;
// Copula + quality adjective WITHOUT "ми": "e preubav", "e odlicen", "e top",
// "e super", "privlechen e"→(here: e privlechen) — enthusiasm about a shown
// property. Both scripts written out (fold turns c→ц, not ч, so privlachn
// would never reach привлачн through folding).
const ADJ_COPULA_RE = /(?:^|[\s,.:;!?])(?:е|e)\s+(?:преубав\w*|preubav\w*|одлич\w*|odlich\w*|супер|super|привлачн\w*|привлечн\w*|privlachn\w*|privlechn\w*|топ(?=$|[\s,.:;!?])|top(?=$|[\s,.:;!?])|бас\s+тоа\s+што\s+барам|bas\s+toa\s+sto\s+baram|бомба|bomba|фаворит\w*|favorit\w*)|(?:ми\s+)?(?:изгледа|izgleda)\s+(?:\p{L}+\s+)?(?:привлачн\w*|привлечн\w*|privlachn\w*|privlechn\w*|преубав\w*|preubav\w*|одлич\w*|odlich\w*|супер|super)/iu;

export function detectPropertyInterest(text: string): boolean {
  if (matchesBoth(VISIT_NEGATION_RE, text) || matchesBoth(PROPERTY_NEGATION_RE, text)) return false;
  if (matchesBoth(PROPERTY_INTEREST_RE, text) || matchesBoth(ME_INTEREST_RE, text)) return true;
  if (matchesBoth(MI_E_INTEREST_RE, text)) return true;
  if (ADJ_COPULA_RE.test(text)) return true;
  // Interest IDIOMS (hardening sweep 26/31 gaps): "mi e top", "mi legna na
  // srce", "po kjeif", "bas toa sto baram". Written in ONE script and checked
  // via matchesBoth so Latin input folds through normalizeMc. The eye-catch
  // idiom ("mi fati oko 94") IS interest — bridged here so the enthusiasm
  // path sees it too (it had its own detector that never fed this branch).
  if (matchesBoth(/ми\s+е\s+(?:топ|преубав|одличен)/iu, text)) return true;
  if (matchesBoth(/ми\s+легн[аеј]*(?:\s+на\s+)?\s*срц[ае]/iu, text)) return true;
  // Both fold spellings: "kjeif"→ќеиф, "kejf"→кејф (normalizeMc has no kj-digraph for it)
  if (matchesBoth(/(?:по\s+)?(?:ќеиф|кејф)/iu, text)) return true;
  // Adjective after ANY copula ("stanot e preubav", "е стварно одличен" —
  // one filler word allowed between: adverbs like стварно/навистина/epten)
  if (matchesBoth(/(?:е|e)\s+(?:\p{L}+\s+)?(?:преубав|пребубав|перфектен|перфектна|супер|феноменалн\w*|одличен|одлична|привлачн\w*)/iu, text)) return true;
  // "ми изгледа супер / перфектен" ("looks … to me"), adverb insertion tolerated
  if (matchesBoth(/ми\s+изглед[аa][^.\n]{0,15}(?:перфект|супер|одличн|преубав|убав|привлач)/iu, text)) return true;
  // Reversed copula: "top e stanaot" (adjective BEFORE "е")
  if (matchesBoth(/(?:топ|супер)\s+(?:е|e)(?![\p{L}])/iu, text)) return true;
  // "po moj vkus" — exactly my taste
  if (matchesBoth(/по\s+мој[ау]?\s+вкус/iu, text)) return true;
  if (matchesBoth(/(?:бас|bas)\s+(?:тоа|toa|таа|taa)(?:\s+(?:е|e))?\s+(?:сто|што|sto|shto)(?:\s+(?:го|ja|je))?\s+(?:барам|барувам)/iu, text)) return true;
  if (detectEyeCatch(text)) return true;
  return fuzzyHasToken(text, INTEREST_FUZZY_KWS);
}

// Praise WITHOUT a visit verb — "ODLICNA LOKACIJA IMA", "BAS TAKOV MI TREBA",
// "odlicen stan". Neither PROPERTY_INTEREST_RE (no adjective+copula pair; no
// interest word) nor VISIT_INTEREST_RE (no pogledn/vidam/zakaz stem) fires, so
// these texts used to fall through to the bare INTERESTED branch and disclose
// the viewing fee IMMEDIATELY — before the client ever said they want a visit
// (the 21:02 transcript). Praise gets the enthusiasm + visit-offer reply; the
// fee comes only after the client agrees. Everything fee-flow (fee.why /
// complaint / surprise / payment agreement / scheduling) is checked by its own
// detector FIRST in the routing chains — order there, not here.
const ENTHUSIASM_RE =
  /(?<![\p{L}\p{N}])odlicn(?:a|o|en|ni)?(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])одличн(?:а|о|ен|и)?(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])prekrasn(?:a|o)?(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])прекрасн(?:а|о)?(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])bas\s+takov(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])баш\s+таков(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])takov\s+mi\s+treba(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])таков\s+ми\s+треба(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])super(?:\s+(?:e|је|je))?(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])супер(?:\s+(?:е|је))?(?![\p{L}\p{N}])/iu;

/** True when the client praises the property without asking for anything. */
export function detectEnthusiasm(text: string): boolean {
  return matchesBoth(ENTHUSIASM_RE, text) || extFires('enthusiasm', text);
}

// "OVOJ 79 NE E LOS" (the [14:22] transcript) — the UNDERSTATED positive:
// "it's not bad" IS an acceptance in Macedonian client speak. Neither
// ENTHUSIASM_RE (no super/odlicn word) nor PROPERTY_INTEREST_RE fires, so the
// message fell to the property_query card branch and Lina re-rendered the
// FULL card instead of the visit protocol. Detection: the negated-bad shape
// (не е лош / ne e los / ne e oseriozen — a copula + negated negative-
// quality adjective) on top of the enthusiasm family.
const POSITIVE_EVAL_RE =
  /(?:не|ne)\s+(?:е|e)\s+(?:лош\w*|los\w*|осериозен\w*|oseriozen\w*|најлош\w*|najlos\w*)/iu;

/** True when the client's message is a positive evaluation of the property on
 *  the table (the enthusiasm family + the negated-bad understatement). */
export function detectPositiveEval(text: string): boolean {
  if (detectRejection(text)) return false; // "ne mi se dopaga" is a rejection, never positive
  return matchesBoth(POSITIVE_EVAL_RE, text) || detectEnthusiasm(text);
}

/** The UNDERSTATED positive ("ОВОЈ НЕ Е ЛОШ") — the negated-bad idiom with no
 *  enthusiasm word of its own. It is approval without a pick, so the owner's
 *  answer is the recommendation close (every property has its clientele → it
 *  must be seen live → shall I arrange a visit?), never «Одличен избор!» about
 *  a flat the client has not chosen. Kept separate from detectPositiveEval so
 *  the CLEAR praise (одличен/прекрасен/ми се допаѓа) keeps property.liked. */
export function detectUnderstatedPositive(text: string): boolean {
  if (detectRejection(text)) return false;
  if (detectEnthusiasm(text)) return false;
  return matchesBoth(POSITIVE_EVAL_RE, text);
}

/** THE CLIENT COMMITTED (the [10:06] capture): «GO IZBRAV STANOT SO EB 63»,
 *  «SE ODLUCIV ZA STANOT 63», «OSTANUVAM NA STANOT 63», «TOJ E MOJOT IZBOR».
 *  None of these matched ANY detector — no interest word, no visit verb — so
 *  the turn fell into the funnel and the choice went unacknowledged. A choice
 *  is where the fee protocol starts (the owner's rule: «Ви честитам на
 *  изборот», then the visit-fee explanation), so it must be read as its own
 *  event: the congratulation + the fee disclosure, never a criteria ask.
 *  NEGATED («не избрав») and UNDECIDED («уште не сум одлучил») forms are not
 *  a commitment — the lexicon's own negation guard handles the first, and the
 *  stems only carry first-person DECIDED forms for the second. */
export function detectPropertySelection(text: string): boolean {
  if (detectRejection(text)) return false;
  if (matchesBoth(negatedSelectionPattern(), text)) return false;
  if (matchesBoth(questionedSelectionPattern(), text)) return false;
  return matchesBoth(selectionPattern(), text);
}

// "MI FATI OKO 94" / "ми фати окото" — the property CAUGHT THE CLIENT'S EYE
// (they saw the ad on the site). Written Cyrillic-only: matchesBoth() folds
// Latin input through normalizeMc, so "mi fati oko" resolves to "ми фати око".
// The idiom matters for inferPropertyId(): its "око 94" looks like a price cap
// ("околу 250") but here it is an Евидентен број.
const EYE_CATCH_RE =
  /ми\s+(?:го\s+|ги\s+)?фа[тќ](?:[ија])?(?:\s+(?:окото|око))?|ми\s+падна(?:\s+во\s+око|а\s+во\s+очи)|(?:ми\s+)?привлече\s+(?:моето\s+)?внимани(?:ето|е)|забележав\s+(?:еден\s+)?(?:имот|стан|куќа|оглас)(?![^\p{L}\p{N}])/iu;
export function detectEyeCatch(text: string): boolean {
  return matchesBoth(EYE_CATCH_RE, text);
}

// Property DESCRIPTION without service type: the client remembers a specific
// property they saw ("гарсоњерата кaj crnogorska ambasada", "станот во центар")
// but doesn't know the EB number. Definite article + location preposition =
// specific property reference, NOT a general search.
// BOUNDARY RULES (the [19:22] transcript bug): every token here is guarded by
// Unicode boundaries — unguarded, the "vo" INSIDE "zdravo" matched as the
// preposition and "stan" matched inside "stance", so the two-line opener
// "zdravo\nsakam da ixnajmam stance" (a typo'd FRESH RENT NEED) fired the
// specific-property detector and Lina ran the Евидентен-број protocol at a
// client who had never seen any property. The forward pattern ALSO requires
// the definite article (станот/stanot/куќата…) — bare "стан во X" is a general
// search that belongs to discovery, never to the locate funnel.
// THE PROXIMITY ANCHOR SET IS THE MAP'S OWN VOCABULARY: кај/во/околу PLUS
// спроти/наспроти/близу (the [12:22]/[12:24] capture «СТАНОТ СПРОТИ ДИМИТАР
// МИЛАДИНОВ»). «Спроти» is how a Skopje client names the building across the
// street — every other landmark seam (extractMentionSignals' descriptor tail,
// hasProximityAnchor, extractPoiWishCandidates) already reads it, so this
// grammar was the one place that could not: a flat named by the school it
// faces fell through to «купување или изнајмување?». «до» is deliberately NOT
// added — «станот до 100.000» is a budget, not a place.
const PROPERTY_DESC_RE =
  /(?<![\p{L}\p{N}])(?:гарсоњер(?:ата|та|а)|garsonjer(?:ata|ta|a|е|и)|стан(?:от)|stan(?:ot)|куќ(?:ата)|kuk(?:ata|i)|локалот|lokalot|vilata|deloven(?:\s+prostor)?)(?![\p{L}\p{N}])(?:\s+(?:кај|кaj|kaj|во|vo|near|close|околу|okolu|спроти|sproti|наспроти|nasproti|близу|blizu))/iu;
// Reversed word order: location preposition + property type — "кај crnogorska е
// станот", "во aerodrom е тој стан". The client puts the neighborhood first
// and the property type after the copula. Bare type allowed here — the
// fronted preposition phrase supplies the specificity ("во карпош е тој стан").
const PROPERTY_DESC_REV_RE =
  /(?<![\p{L}\p{N}])(?:кај|кaj|kaj|во|vo|near|close|околу|okolu|спроти|sproti|наспроти|nasproti|близу|blizu)(?![\p{L}\p{N}])\s+[^.!?\n]{2,30}\s+(?:е|е\s+ли)?\s*(?<![\p{L}\p{N}])(?:стан(?:от)?|stan(?:ot)?|куќ(?:ата|а)|kuk(?:ata|a)?|гарсоњер(?:ата|та|а)|garsonjer(?:ata|ta|a)?|lokal(?:ot|a)?|vila|vilata)(?![\p{L}\p{N}])/iu;
/** True when the client describes a specific property they remember. */
function detectPropertyDescriptionImpl(text: string): boolean {
  // The same class on the remembered-property lane: a request verb + a place
  // is a SEARCH («mi treba nesto od stranata na aerodrom…»), never a
  // description of a flat the client saw — the locate funnel would ask which
  // Евидентен број he means for rows he has not been shown yet.
  if (isPlaceAcquisition(text)) return false;
  return PROPERTY_DESC_RE.test(text) || PROPERTY_DESC_REV_RE.test(text);
}

// THE SEEN-LISTING RECALL (the [18:41] capture): «ИМАВТЕ ЕДНА КУЌА НАКАЈ
// СКОПЈЕ СЕВЕР . ОКОЛУ 130 000 БЕШЕ» — past-tense «you had» + determiner + a
// property noun. He is recalling ONE listing he saw with us, not opening a
// criteria search, and neither PROPERTY_DESC_RE (it wants кај/во/околу after a
// DEFINITE «куќата», and «накај» is not in its preposition set) nor
// detectSeenProperty ('куќа' is not a SEEN_OBJ) claimed it — the message fell
// to the criteria funnel, which asked «Колку спални соби…» about a house he had
// just described. The determiner is REQUIRED (the SEEN_HAD rule): «имавте ли
// стан во Центар?» is a search, «имавте ЕДНА куќа» names a unit. Present
// tense («имате стан») never matches — that is always a search.
// THE CLIENT ALSO DESCRIBES THE KIND BEFORE THE «имавте» (the operator's
// 2026-11-13 [02:39] capture): «ГЛЕДАВ КУЌИ И ИМАВТЕ ЕДНА ВО СКОПЈЕ СЕВЕР» —
// plural «куќи», the verb AFTER the category, and «една» standing on its own.
// The old shape demanded «имавте … една … куќа» in that order, so the message
// that says «I saw your house in Skopje North» read as a brand-new search and
// the funnel re-asked buy-or-rent. A VIEWING VERB makes that order free: the
// category word only has to sit in the same clause as the possessive verb.
const SEEN_LISTING_CATEGORY = typeFormAlternation(
  ['house', 'flat', 'garsonjera', 'land', 'business', 'apartment']);
// The recall arms are fixed patterns over the shared lexicons; compile each
// pattern once per process instead of building a new RegExp on every message.
const SEEN_LISTING_RECALL_RES = new Map<string, RegExp>();

/** A MESSAGE THAT IS OUR OWN SCREEN, NOT A CLIENT (the operator's 2026-11-13
 *  [02:04] capture).
 *
 *  The running TUI ingested part of a PAINTED FRAME as an inbound message:
 *  «[02:50] ЛИНА [без LLM]: Да, имаме деловни простори во близина   │\n│» arrived
 *  as a client turn, was routed as fee traffic, and Lina answered her own
 *  line with the per-property fee — the «some message popped out from nowhere»
 *  the operator saw. A web terminal that echoes the canvas back at the pty (or
 *  a reconnect replay) can deliver frame bytes, and frame bytes are NEVER a
 *  client: they carry the layout gutters (│ ─ ┌ ┐ └ ┘ …) and the chat log's own
 *  `[HH:MM] ЛИНА [без LLM]:` header. Such a message is dropped with no reply
 *  and no state change — answering it is the defect, not the extra guard.
 *
 *  Two or more box-drawing / block runes, or a chat-log header line, is the
 *  whole test: a human message has neither, and a broker garble always has the
 *  gutters (that is what the frame is drawn with). */
export function looksLikeScreenEcho(text: string): boolean {
  const t = String(text ?? '');
  if (!t) return false;
  const gutters = (t.match(/[\u2500-\u257F\u2580-\u259F]/gu) ?? []).length;
  if (gutters >= 2) return true;
  // A chat-log header line: `[HH:MM] <role> …` — the role token can be
  // Cyrillic/Latin/transliterated («ЛИНА», «КЛИЕНТ», «klient», «цлиент») and
  // may carry the `[без LLM]` bracket before the colon. Match the timestamp +
  // role/token shape rather than one spelling (Class N table covers all rows).
  return /(?:^|\n)\s*\[\d{1,2}:\d{2}\]\s*(?:[\p{L}]{3,20})(?:\s*\[[^\]]*\])?\s*:?/iu.test(t);
}

/** «НЕ СУМ РАЗГЛЕДАЛ КАЈ ВАС ШТО ИМА / САКАМ ТИ ДА МИ ПОКАЖЕШ» — the
 *  client REJECTS the seen-property frame and asks for the stock in so many
 *  words. The [13:05] capture entered `property_locate` on a generic «гледав
 *  стан», and this message had no lane to leave it: the locate collector asked
 *  for населба/квадрати/цена again. One predicate for the two shapes that end
 *  that funnel: the DENIAL of having seen anything, and the SHOW-ME command.
 *  A stock ask («ПОКАЖИ МИ ШТО ИМАШ») is the same exit through
 *  `detectMoreStockRequest`; this covers the wording that predicate does not
 *  carry (the show verb behind «сакам ти да…»). */
const NO_SEEN_SHOWME_RES = (() => {
  const NB = '(?<![\\p{L}\\p{N}])';
  const NA = '(?![\\p{L}\\p{N}])';
  return [
    new RegExp(`${NB}(?:ne sum|не сум)${NA}(?:(?:go|го|ja|ја|gi|ги)\\s+)?(?:gledal|гледал|gledala|гледала|razgledal|разгледал|razgledala|разгледала|videl|видел|videla|видела)${NA}`, 'iu'),
    new RegExp(`${NB}(?:nemam|немам)${NA}\\s+(?:gledano|гледано|videno|видено)${NA}`, 'iu'),
    new RegExp(`${NB}(?:sakam|сакам)${NA}\\s+(?:(?:ti|ти|vie|вие|da|да|mi|ми)\\s+){0,4}(?:pokaz|покаж)\\p{L}*`, 'iu'),
    new RegExp(`${NB}(?:pokazi|покажи|pokazete|покажете)${NA}\\s+(?:mi|ми)\\s*(?:sto|што|se|сè|sve)${NA}\\s*(?:imas|имаш|imate|имате)`, 'iu'),
  ];
})();

export function detectNoSeenShowMe(text: string): boolean {
  const t = normalizeMc(text);
  for (const re of NO_SEEN_SHOWME_RES) if (re.test(t)) return true;
  return false;
}

/** True when the client RECALLS a listing he saw with the agency («имавте една
 *  куќа накај Скопје Север»). The recalled place/price is the description —
 *  the funnel must find that listing, never ask him to describe it again. */
export const detectSeenListingRecall = memoByText(detectSeenListingRecallImpl);
function detectSeenListingRecallImpl(text: string): boolean {
  const flat = text.replace(/\s+/g, ' ');
  // A SEARCH WISH OR A DENIAL IS NOT A RECALL (one reader, see
  // isSearchNotSeenRecall): the [13:05] capture entered this lane on «гледав
  // стан да купам»; the pinned recalls still pass because they carry a unit,
  // a price or our-site marker.
  if (isSearchNotSeenRecall(flat)) return false;
  // THE LEXICON (AGENTS.md §4r): a question family is a LIST OF WORDINGS, never
  // one sentence. The [06:46] field capture reached this detector with «IMAVTE
  // EDNA KUKJA VO SKOPJE SEVER NA PRODAZBA» (no price, no size) and «DALI E USTE
  // AKTIVEN OGLASOT ?», while the family only knew «имавте една <category>» —
  // so the turn fell to the criteria grill. Every sibling wording that means the
  // same thing belongs HERE, and the sweep in
  // tests/field-0646-recall-variants.test.ts is the contract.
  //
  // THE FAMILY IS NARROWER THAN «ANY SENTENCE WITH A PAST VERB» — the sweep and
  // the pre-existing lanes pin four exclusions, each of them a turn another lane
  // already answers better:
  //   • a POSSESSION QUESTION («имавте ли куќа?») is a search for any unit;
  //   • a SEARCH-shaped description («go gledav OGLASOT ZA stan vo karpos») is
  //     the number-first locate funnel — the flat is not the object of the
  //     sighting verb, the AD is (the [zoki] pins);
  //   • a category without a unit and without a MEMORY marker («imavte
  //     garsonjera kaj …») asks whether we have any at that place (the [11:29]
  //     pin) — «имавте» is only a past possession there, not a recollection;
  //   • «уште активен?» about the batch on the table is the availability lane.
  // THE WORDS COME FROM THE SHARED MEMORY LEXICON (src/llm/lexicon/memory.ts):
  // the market-memory lane, the availability lane and this detector used to own
  // three different lists of the same past markers.
  const inflect = (list: readonly string[]): string => list.map((w) => `${w}\\p{L}*`).join('|');
  // THE NARRATION FORMS ARE EXACT (see MEMORY_WAS): «bev» as an open stem is a
  // prefix of «Beverli», so a search at that landmark read as a memory line.
  const exactW = MEMORY_WAS.join('|');
  const had = `(?:${inflect(MEMORY_HAD)})`;
  // A MEMORY MARKER NARRATES A LISTING («беше», «имаше»); a bare «имавте» can
  // also just ask about stock, so only these may carry a unit-less recall.
  const was = `(?:${exactW})`;
  const saw = `(?:${inflect(MEMORY_SIGHT)})`;
  const seen = `(?:${inflect(MEMORY_HAD)}|${exactW}|${inflect(MEMORY_SIGHT)})`;
  const unit = `(?:${MEMORY_UNIT.join('|')})`;
  // SINGULAR categories only for the unit-less arms: «имавте куќИ во Центар?» is
  // a stock question, not a recall of one listing.
  const sg = typeSingularAlternation(
    ['house', 'flat', 'garsonjera', 'land', 'business', 'apartment']);
  // The AD noun — the thing whose «active?» state he asks about.
  const oglas = `(?:${inflect(MEMORY_AD_NOUN)})`;
  const still = '(?:уште ли|уште|се уште|сеуште|uste|se uste|seuste)';
  // INFLECTED (AGENTS §4b-2): «активен/активна/активно/активни», «стои/стојт».
  const active = '(?:актив|aktiv|стои|стој|stoi|stoj)\\p{L}*';
  const B = (re: string): RegExp => {
    let hit = SEEN_LISTING_RECALL_RES.get(re);
    if (!hit) {
      hit = new RegExp(re, 'iu');
      SEEN_LISTING_RECALL_RES.set(re, hit);
    }
    return hit;
  };
  const NB = '(?<![\\p{L}\\p{N}])';
  const NA = '(?![\\p{L}\\p{N}])';
  const GAP = '[^.!?\\n]';
  // A POSSESSION QUESTION IS NOT A RECALL: «имавте ли куќа?» / «дали имавте …» is
  // a NEW search for a category and it keeps the funnel. Both scripts («li»).
  if (B(`${NB}${had}${NA}\\s*(?:ли|li)${NA}`).test(flat)) return false;
  if (B(`${NB}(?:дали|dali)${NA}${GAP}{0,10}${NB}${had}${NA}`).test(flat)) return false;
  // (a) «имавте една куќа» — the verb first, the unit right after it.
  if (B(`${NB}${seen}${NA}${GAP}{0,18}${NB}${unit}${NA}${GAP}{0,14}${NB}${SEEN_LISTING_CATEGORY}${NA}`).test(flat)) return true;
  // (a2) A REMEMBERED PRICE IS THE UNIT (the [05:51] capture): «ИМАВТЕ ДУЌАН
  // КАЈ КАТОЛИШЧКА ЗА 1000 ЕВРА КИРИЈА» names one listing by its category and
  // the money he remembers; «еден» is elided. Without this arm the turn was a
  // fresh search — «во кој дел од градот?» about the shop he had just
  // described. The money is what separates a recollection from a stock
  // question («имавте дуќани?» stays a search — the present tense never even
  // reaches here).
  if (B(`${NB}${had}${NA}${GAP}{0,40}${NB}${SEEN_LISTING_CATEGORY}${NA}${GAP}{0,40}(?:${MEMORY_MONEY_RE.source})`).test(flat)) return true;
  // (b) «гледав куќи и имавте една» — the category first, the unit after the verb.
  if (B(`${NB}${SEEN_LISTING_CATEGORY}${NA}${GAP}{0,25}${NB}${seen}${NA}${GAP}{0,18}${NB}${unit}${NA}`).test(flat)) return true;
  // (c) THE UNIT IS OPTIONAL AFTER A MEMORY MARKER («имаше куќа», «беше куќа»):
  // the narration itself names one listing, even without «една».
  if (B(`${NB}${was}${NA}${GAP}{0,24}${NB}${sg}${NA}`).test(flat)) return true;
  // (c2) THE SIGHTING VERB OWNS ITS DIRECT OBJECT: «видов куќа» / «VIDOV KUKJA
  // NA VASNIOT SAJT». The category must FOLLOW THE VERB IMMEDIATELY — in «go
  // gledav oglasot za stan» the direct object is the AD, and that sentence is
  // the number-first locate funnel (the [zoki] pins), not a recall.
  if (B(`${NB}${saw}${NA}\\s*${sg}${NA}`).test(flat)) return true;
  // (d) …and the mirror: «куќата во Скопје Север за 130000 беше».
  if (B(`${NB}${sg}${NA}${GAP}{0,40}${NB}${was}${NA}`).test(flat)) return true;
  // (f) THE AD ITSELF SPOKE (the [10:01] capture): «PISUVASE VO BLIZINA NA
  // CRNOGORSKA AMBASADA» + «OKOLU 30 000 EVRA CENA» — the client quotes the
  // listing's own text, which names the place and the money but no category
  // noun («MALA BESE»). Without this arm the turn fell into the criteria grill
  // and asked a client reading an ad which bedrooms he wants.
  const adSaid = `(?:${inflect(MEMORY_AD_SAID)})`;
  const placeOrMoney = `${NB}(?:во|vo|на|na|кај|kaj|до|do|близу|blizu)${NA}|${NB}\\d{2,6}${NA}|(?:евра|евро|evra|evro|eur)${NA}`;
  if (B(`${NB}${adSaid}${NA}${GAP}{0,40}(?:${placeOrMoney})`).test(flat)) return true;
  // (e) THE AD-IS-STILL-ON HALF — the AD noun must be there, or the sentence is
  // the availability question about the batch on the table (its own lane).
  // Both word orders: «уште ли стои огласот за куќата …» / «огласот за куќата …
  // е се уште активен» / «дали е уште активен огласот за куќата …».
  if (!B(`${NB}${oglas}${NA}`).test(flat)) return false;
  if (B(`${NB}${still}${NA}${GAP}{0,20}${NB}${active}${NA}${GAP}{0,40}${NB}${sg}${NA}`).test(flat)) return true;
  return B(`${NB}${sg}${NA}${GAP}{0,40}${NB}${still}${NA}${GAP}{0,10}${NB}${active}${NA}`).test(flat);
}

/** THE RECALL'S OWN CATEGORY LEXICON (AGTENTS §4r) — extractSlots() misses a
 *  definite-form noun («куќата», «огласот за куќата»), so a recall that names the
 *  category only that way reached the lane with no type and was answered with
 *  «колку квадрати има станот» about a house. Reads the SAME singular lexicon the
 *  recall detector owns, so the two can never drift. */
export function detectRecallCategory(text: string): { house?: boolean; garsonjera?: boolean; plac?: boolean; business?: boolean } {
  // THE SHARED READER, not another list: this function and the recall detector
  // used to hold two copies of the same category vocabulary («куќ[аи]» here,
  // «куќа|куќата|кука…» there), and two copies drift.
  let named = propertyCategoriesIn(text.replace(/\s+/g, ' '));
  // A DOUBLED LETTER IS A TYPO, NOT A DIFFERENT WORD (the [10:11] capture:
  // «А ОНАА ГААРСОЊЕРАТА КАЈ ЦРНОГОРСКА АМБАСАДА» named the category twice and
  // the doubled «а» left the reader empty, so the serve fell back to the
  // landmark batch with a двособен and a деловен простор). Only retried when
  // the direct read found NOTHING, so a real category is never altered.
  if (named.length === 0) {
    const folded = text.replace(/([\p{L}])\1+/gu, '$1').replace(/\s+/g, ' ');
    if (folded !== text.replace(/\s+/g, ' ')) named = propertyCategoriesIn(folded);
  }
  const out: { house?: boolean; garsonjera?: boolean; plac?: boolean; business?: boolean } = {};
  if (named.includes('house')) out.house = true;
  if (named.includes('garsonjera')) out.garsonjera = true;
  if (named.includes('land')) out.plac = true;
  if (named.includes('business')) out.business = true;
  return out;
}

/** One category of a recall that names SEVERAL (see splitRecallCategories). */
export interface RecallPart {
  house?: boolean;
  business?: boolean;
  plac?: boolean;
  garsonjera?: boolean;
  bedrooms?: number;
  /** The price remembered FOR THIS PART ("…гарсоњера околу 200 или куќа за 250"). */
  price?: number;
}

/** A RECALL CAN NAME TWO LISTINGS AT ONCE (the [22:26] capture): «IMAVTE EDNA
 *  GARSONJERA TAMU SO KIRIJA OKOLU 200E ILI KUKJA IMASE ZA 250» — one client,
 *  two descriptions. extractSlots() merges them into a single set of flags and
 *  keeps ONE price (the last), so the serve answered with the house only and
 *  silently dropped the гарсоњера he described first.
 *
 *  The «или/ili» split is the client's own separator: each half carries its own
 *  category and its own remembered price. Half that names no category is not a
 *  recall half (it is usually the trailing question), so it is dropped. Fewer
 *  than two category halves → [] (the ordinary single-category recall). */
export function splitRecallCategories(text: string): RecallPart[] {
  const parts = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<![\p{L}])(?:ili|или)(?![\p{L}])/iu)
    .map(s => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return [];
  const out: RecallPart[] = [];
  for (const part of parts) {
    const s = extractSlots(part);
    const hasCategory = s.house === true || s.business === true || s.plac === true
      || s.garsonjera === true || s.bedrooms !== undefined;
    if (!hasCategory) continue;
    const price = s.budget ? Number(String(s.budget).replace(/[^\d]/g, '')) : undefined;
    out.push({
      house: s.house === true || undefined,
      business: s.business === true || undefined,
      plac: s.plac === true || undefined,
      garsonjera: s.garsonjera === true || undefined,
      bedrooms: s.bedrooms,
      price: Number.isFinite(price) ? price : undefined,
    });
  }
  return out.length >= 2 ? out : [];
}

// A proposed visit time (LLM-down path for visit_scheduling -> owner check).
// Anything with a time/date reference: "утре на пладне", "после 6", "петок
// во 17:30", "сабота попладне". Returns the raw phrase (used verbatim in the
// owner check + confirmation).
//
// PARITY ARMS (the [14:35] corpus diag) — the parser (CLOCK_RE/BARE_CLOCK_RE
// in visits/time) resolved these but the detector stayed silent, so a bare
// clock message was never captured as a slot:
//   "na 5" / "od 6"  — clock prefixes the parser already accepts (dates are
//     never written with на/na/од/od, so no date collision) — BUT na/od +
//     digits is also a PRICE ("na 180 e") or a SIZE ("od 70 kvadrati"), so
//     the arms carry a money/size guard: the hour digits must not run into a
//     longer number, and no currency/sqm tail may follow.
//   "18:30"          — BARE clock with minutes; COLON form only (a dot pair
//     is a date: "11.06"), mirroring the parser's date-wins rule.
//   "po 19h"         — Latin "po" (the Cyrillic по arm existed; Latin did
//     not), the trailing "h" is swallowed by the unbounded \d{1,2}.
//   "ponedelok"      — distance-2 typo of понеделник/ponedelnik, outside
//     fuzzyHasToken's reach; spelled out here.
// «накај 5» / «nakaj 5» — the [00:59] capture («DALI KE MOZE PORANO MALCE .
// NAKAJ 5 ?»): the client moving the owner's 18:00 to ~17:00. The PARSER has
// read «NAKAJ 4» since the [17:45] owner rule; this detector did not, so the
// slot stayed empty and the turn never reached the owner. Same money/size
// guard as the на/од arms — «накај 180 евра» is a price, not a clock.
const VISIT_TIME_RE =
  /(утре|задутре|денес|денеска|днес|днеска|денска|today|tomorrow|afternoon|evening|noon|at\s*\d{1,2}(?!\d)(?::\d{2})?\s*(?:pm|am)?(?!\s*(?:[.,]\d|evr|eur|kvadrat|kv|m2|met(?:er|re)s?|km|m(?![a-z])|e\b))|вечерва|попладне|напладне|претпладне|утрово|наутро|вечер|викенд|во\s*\d{1,2}([.:]\d{2})?|околу\s*\d{1,2}|(?<![а-џ])(?:накај)\s*\d{1,2}(?![0-9а-џ])(?!\s*(?:евр|кв|метар|е(?![а-џ])))|после\s*\d{1,2}|по\s*\d{1,2}|(?<![а-џ])(?:на|од)\s*\d{1,2}(?![0-9а-џ])(?!\s*[.,]\d)(?!\s*(?:евр|кв|метар|м(?![а-џ])|м[²2]|мет(?:ар|ри|ра)|km|км|километ[а-џ]*|е(?![а-џ])))|понеделник|понеделок|вторник|среда|четврток|петок|сабота|недела|понеделни|вторни|среди|четврто|петочни|саботи|недели|\b\d{1,2}:\d{2}\b|utre|zadutre|denes|deneska|dnes|dneska|vecer|popladne|napladne|utrovo|vikend|posle\s*\d{1,2}|okolu\s*\d{1,2}|okolo\s*\d{1,2}|(?<![a-zа-џ])nakaj\s*\d{1,2}(?![0-9a-zа-џ])(?!\s*(?:evr|eur|kvadrat|kv|m2|metar|e\b))|po\s*\d{1,2}|(?<![a-zа-џ])(?:na|od)\s*\d{1,2}(?![0-9a-zа-џ])(?!\s*[.,]\d)(?!\s*(?:evr|eur|kvadrat|kv|m2|metar|m(?![a-z])|km|met(?:re|er)s?|e\b))|vo\s*\d{1,2}([.:]\d{2})?|ponedelnik|ponednik|ponedelok|vtornik|sreda|cetvrtok|petok|sabota|nedela)/i;

/** A REFUSAL THAT STILL ASKS FOR ANOTHER TIME (the [04:05] pin): «NE MOZAM VO
 *  18:00 DALI MOZE POKASNO» is ONE clause — the refusal and the counter are in
 *  the same sentence, so dropping the clause would drop the request. A pure
 *  refusal («NE MOZAM VO VTORNIK») carries no such tail and stays no term. */
const TERM_REQUEST_TAIL_RE = /(?<![\p{L}])(?:дали\s+може|dali\s+moze|може\s+ли|moze\s+li|покасно|pokasno|порано|porano|друг\s+термин|drug\s+termin)(?![\p{L}])/iu;

/** A CLAUSE THAT REFUSES A TERM — never the term (see visitTermClause). */
const TERM_REFUSAL_RE = /(?<![\p{L}])(?:ne\s+mi\s+odgovara|ne\s+mi\s+e|ne\s+odgovara|ne\s+mozam|ne\s+moze|ne\s+sakam|ne\s+sum\s+vo\s+moznost|не\s+ми\s+одговара|не\s+ми\s+е|не\s+одговара|не\s+можам|не\s+може|не\s+сакам|не\s+сум\s+во\s+можност)(?![\p{L}])/iu;

/** THE TERM THE CLIENT IS PROPOSING, out of a message that ALSO refuses one.
 *
 *  The [04:05] capture: «NE MI ODGOVARA PETOK VOOPSTO. DA OSTAVIME ZA
 *  PONEDNIK VO 6 MOZE?» names TWO terms — the Friday the owner offered (which
 *  the client cannot do) and the Monday he now proposes. The whole sentence
 *  was stored as the visit term, so normalizeOwnerTime read the FIRST day+clock
 *  in it and asked the owner about ПЕТОК 18:00 a second time: the client's own
 *  refusal was relayed back as his proposal, and the negotiation could never
 *  move. The refusal clause is context, not the term — it is dropped here, in
 *  ONE place, so the slot, the owner ask and the appointment all read the same
 *  proposal. A message with a single clause (or no refusal) is untouched. */
export function visitTermClause(text: string): string {
  const t = (text ?? '').trim();
  if (!t || !TERM_REFUSAL_RE.test(t)) return t;
  const clauses = t.split(/[.?!;,\n]+/u).map(c => c.trim()).filter(Boolean);
  const kept = clauses.filter(c => !TERM_REFUSAL_RE.test(c));
  // A PURE REFUSAL PROPOSES NOTHING (the [10:06] capture): «NE MOZAM VO
  // VTORNIK» is the client saying no to a term, and the old single-clause
  // shortcut handed the sentence back as HIS OWN PROPOSAL — the owner was then
  // asked about a term the client had just refused. Empty means "no term here";
  // the caller asks for the new one instead of relaying the refusal.
  const joined = kept.join(', ').trim();
  if (joined) return joined;
  // NOTHING SURVIVED — but the refusal itself may still carry the counter
  // («…DALI MOZE POKASNO»): that sentence IS the client's word about the term,
  // and the owner ping-pong reads it. Only a refusal with no request tail is
  // no term at all.
  return TERM_REQUEST_TAIL_RE.test(t) ? t : '';
}

export function detectVisitTime(text: string): string | undefined {
  // A working-days QUESTION ("VO NEDELA RABOTITE ?") contains the day token
  // "nedela" and matched — the question was then forwarded to the OWNER as a
  // proposed visit term. A question about agency hours is never a slot.
  if (detectWorkdaysQuestion(text)) return undefined;
  // A REFUSAL IS NOT A PROPOSAL: visitTermClause returns '' when the message
  // only refuses a term, and that is no term at all — undefined, never ''.
  const clause = (): string | undefined => {
    const c = visitTermClause(text).trim().slice(0, 80);
    return c || undefined;
  };
  if (VISIT_TIME_RE.test(text)) return clause();
  // DAY + TRAILING BARE HOUR ("PONEDELIK 6", "сабота 6") — the digit after a
  // day word IS the clock (the [12:42] transcript: only the day was captured,
  // the funnel re-asked the hour the client had already given, and the bare
  // "6" follow-up completed against a stale day). Also a stand-alone BARE
  // hour-digit message in the visit protocol ("6") — with a day already in
  // the stored slot, classify merges them; without one, the vague-time ask
  // collects the day. Guarded: no clock/date tail (11.06), no money tail.
  if (DAY_TRAILING_HOUR_RE.test(text)) return clause();
  // BARE hour-word clock ("6 SAAT", "6 саати", "6 casot") — the split
  // [14:35] message: the client gave the day ("VO PONEDELNIK MOZAM") in one
  // message and the clock in the next. The hour noun anchors the digits as a
  // clock; a bare "6" alone (no hour word) still parses as nothing.
  if (HOUR_WORD_RE.test(text)) return clause();
  // SPOKEN HALF-HOUR ("пет и пол" / "pet i pol" = 5:30, PM-shifted to 17:30
  // for afternoon viewings) — the [22:50] transcript: the client refined a
  // vague "VO VTORNIK POSLE 5" with "PA NEKA BIDE PET I POL" and the LLM
  // classifier alone read it as bare 5:30, dropping the day. Deterministic so
  // the day-donation merge can keep ВТОРНИК.
  if (HALF_CLOCK_RE.test(text)) return clause();
  // DIGIT HALF-HOUR («6IPOL», «7 и пол») — the SAME half-hour said with a
  // digit, which is how the [17:43] client answered the exact-hour ask
  // («NEKA BIDE 6IPOL» = 18:30). The owner's counter form («Cetvrtok vo
  // 7ipol») was already read by parseVisitDateTime, but the CLIENT-side slot
  // builder only knew the spoken «пет и пол», so without an LLM the answer was
  // not recognized as a time at all and the funnel re-asked the term.
  if (DIGIT_HALF_RE.test(text)) return clause();
  // DIGIT + «и» + MINUTES («5 I 30» = 5:30) — the [13:16] capture: the client
  // answered the exact-hour ask with «NEKA BIDE 5 I 30» and the funnel re-asked
  // the whole term question, because no family read an hour digit, a
  // conjunction and the minutes as a clock. One family, one source: the regex
  // lives in visits/time.ts beside the half-hour siblings so the validator and
  // the parser can never disagree with this detector.
  if (DIGIT_MINUTES_RE.test(text)) return clause();
  // SPOKEN QUARTERS, THE HALF-TO and RANGES — the rest of the same clock
  // family (visits/time.ts owns every pattern): «пет и четврт» = 5:15,
  // «без четврт пет» = 4:45, «пол 6» = 5:30, «од 5 до 7» = a WINDOW (the
  // funnel asks the exact hour instead of relaying the first number). One arm
  // per shape, all from the shared constants, so the detector, the validator
  // and the parser can never disagree about what names a clock.
  if (QUARTER_PAST_RE.test(text) || QUARTER_TO_RE.test(text) || HALF_TO_RE.test(text)) return clause();
  if (TIME_RANGE_RE.test(text)) return clause();
  // ASSENT + BARE HOUR («PA NEKA BIDE 5» = 17:00) — the [18:49] capture: the
  // client answered the exact-hour ask («Во колку часот планирате да
  // дојдете?») with a consent frame and a naked digit, and NO family read it
  // as a clock, so the whole visit question was asked again. Same family as
  // the hour word — the frame anchors the digit — one source in visits/time.
  if (ASSENT_HOUR_RE.test(text)) return clause();
  // A LONE HOUR IS A CLOCK (the [06:48] capture): the funnel asked «кој термин
  // Ви одговара?» and the client answered «6». Every family above needs a word
  // beside the digit (a day, an hour noun, a consent frame), so the answer was
  // not a time at all and the term question came back — the classifier then
  // guessed, and the owner was asked 20:00. Only a message that is the number
  // ALONE counts, so a budget or a room count can never become a clock here.
  if (LONE_HOUR_RE.test(text)) return text.trim();
  // Typo fallback (the poeKtino lesson): ONLY long day/period names — “SABTA
  // posle 5”, “cetvrtock utre”. Short words (утре/денес/вечер) and the
  // ambiguous 5-letter “среда” stay exact-only.
  //
  // “ponedelok”/“Понеделок” — a distance-2 typo of понеделник/ponedelnik
  // (n→k slip), beyond fuzzyHasToken's reach, so it is pinned EXPLICITLY.
  // The Cyrillic form rides the existing substring arms (понеделни).
  // “ponedelik/понеделк” — the n→k / dropped-n slips ([12:42] transcript)
  // are pinned here too: three day-typo spellings, all meaning понеделник.
  // A LOOKALIKE IS NOT A TYPO (the [10:06] capture): «RABOTA» is distance 1
  // from «SABOTA», so «CEL DEN SUM NA RABOTA» («I am at work all day», a BUSY
  // REASON) was read as a Saturday proposal and relayed to the owner. The
  // false-friend guard is one reader, applied to the whole fuzzy arm.
  if (!DAY_LOOKALIKE_RE.test(text)
    && fuzzyHasToken(text, ['понеделник', 'понеделк', 'вторник', 'четврток', 'сабота', 'недела',
      'попладне', 'напладне', 'претпладне', 'викенд', 'задутре'])) return clause();
  return undefined;
}

// Day-naming vocabulary (weekdays + relative days + weekend), both scripts.
// Used by hasDayWord() to tell a day-anchored term ("во понеделник") from a
// bare clock/period ("6 SAAT"). The Latin arm carries the no-L typo forms
// ("PONEDENIK", "ponedenik" — the [00:57] transcript: a day word read
// day-less made every merge gate treat the stored Monday as day-less and the
// follow-up clock replaced it), mirroring DAY_WORDS in visits/time.ts.
// The Cyrillic and diacritic typo forms mirror mkTimePhrase's MK_DAY_FIX —
// понеделок, вторик/втрик, сретта/срета/средта, цетврток/četvrtok, петк,
// сабта/субота: a misspelled day must not read as clock-only, or every merge
// gate treats the stored day as day-less (the [01:06] bug class).
// «понедник» — the dropped-«el» spelling the client actually types (the
// [04:05] capture); without it the term read as day-less and the slot merge
// prefixed a STALE day onto the new proposal («петок DA OSTAVIME ZA PONEDNIK
// VO 6»).
const DAY_WORD_RE =
  /(?:понеделн|понедник|понеделк|понеделок|вторн|вторик|втрик|сред[аио]|сретта|срета|средта|четврт|цетврт|петочн|петок|петк|сабот|сабта|субота|недел|задутре|утре|денес|денеска|днес|днеска|денска|викенд|today|tomorrow|ponedel|ponednik|ponedenik|vtorn|vtorik|vtrik|sred[ai]|sredta|sreta|cetvrt|četvrt|petocn|petok|petk|sabot|sabta|subota|nedel|zadutre|utre|denes|deneska|dnes|dneska|vikend)/iu;

/** True when the phrase names an explicit DAY (weekday, relative day or the
 *  weekend). A bare clock ("6 SAAT") is NOT a day — the split [14:35] intake
 *  completes the day named in the PREVIOUS message onto this clock. */
export function hasDayWord(text: string): boolean {
  return DAY_WORD_RE.test(text);
}

// Vague time-of-day references that need a follow-up for the EXACT hour.
// "попладне" = afternoon (which hour?), "после 5" = after 5 (which exact time?),
// "pred 17:00" = before 5pm (which exact time?). These are valid time
// intentions but too imprecise to pass to the owner — Lina must ask for the
// exact clock before proceeding.
// Time-of-day words that are vague WITHOUT a clock ("попладне" alone = vague,
// but "попладне после 6" = specific). Bare relative times like "после 5"
// (without HH:MM) are also vague.
const VAGUE_TIME_WORD_RE = /(?:попладне|напладне|претпладне|утрово|наутро|вечерва|вечер|навечер|popladne|napladne|utrovo|nautro|vecer|navecer)/i;
const VAGUE_RELATIVE_RE = /(?:(?:после|posle|pred|пред)\s*\d{1,2})(?![.:]\d{2})/i;
// OPEN-ENDED AVAILABILITY IS NOT A TERM (the [23:48] capture).
// «SLOBODNA SUM OD 5 SAAT PA NATAKA» names when the client BECOMES free, not
// an hour the owner can hold — yet the funnel resolved it to 17:00 and asked
// the owner to confirm «Понеделник, 02.11.2026 во 17:00», a time the client
// never gave. The day+clock arm below read «од 5» as a concrete clock, so a
// window passed as a term. A window start (with or without its «па натака /
// понатака / натаму / надаље» tail) must re-ask the EXACT hour instead.
const OPEN_WINDOW_TAIL_RE = /(?:(?:па|pa)\s*(?:натака|nataka|понатака|ponataka|натаму|natamu|наваму|navamu|навака|navaka))|(?:(?:надаље|nadalje|натаму|natamu|понатака|ponataka)(?![\p{L}]))/iu;
// «ОД 5 НЕГДЕ» — AN APPROXIMATE HOUR IS NOT A TERM (the owner's 2026-12-02
// answer to the live capture): «негде / негје / negde» means „around“, and the
// funnel read «ВО СРЕДА ОД 5 НЕГДЕ» as the fixed 17:00 and asked three owners
// about an hour the client had not settled. The marker is read only BESIDE A
// CLOCK (the same word names a PLACE — «куќата кај Универзална негде»), so a
// geography sentence never becomes a time re-ask.
const APPROXIMATE_CLOCK_RE = /(?<!\p{L})(?:негде|негје|negde)(?!\p{L})/iu;
// `(?!\d)` stops the digits from backtracking to a shorter hour inside a
// longer clock: without it «od 17:00 do 19:00» matched «od 1» (then the closing
// «до» was never seen) and a CLOSED range was re-asked forever.
const OPEN_WINDOW_FROM_RE = /(?<![\p{L}])(?:од|od)\s*\d{1,2}(?:[.:]\d{2})?(?![\d:.])\s*(?:саат\p{L}*|saat\p{L}*|час\p{L}*|cas\p{L}*)?(?!\s*(?:до|do)(?![\p{L}]))/iu;
// A specific clock: HH:MM or "во/по 16:00" or "после 18:00" (with minutes)
const SPECIFIC_CLOCK_RE = /\d{1,2}[.:]\d{2}|(?:(?:во|по|после|околу|vo|po|posle|okolu)\s*\d{1,2}[.:]\d{2})/i;
// Day-of-week + time-of-day combo ("UTRE POPLADNE", "СРЕДА ПОПЛАДНЕ") = context
const DAY_PLUS_PERIOD_RE = /(?:утре|задутре|denes|utre|zadutre|sreda|petok|sabota|nedela|среда|петок|сабота|недела)\s+(?:попладне|напладне|претпладне|утрово|вечер|popladne|napladne|vecer)/i;

/** True when the text contains a vague time-of-day reference that needs a
 *  follow-up for the exact clock ("попладне", "после 5", "pred 17:00").
 *  Returns false when the text already has a specific clock OR a day+period
 *  combo that gives enough context ("UTRE POPLADNE POSLE 6"). */
export function detectVagueTime(text: string): boolean {
  // An OPEN WINDOW beats every specificity arm below: «од 17:00 па натака» is
  // explicit about the clock and still not a term the owner can accept.
  if (OPEN_WINDOW_TAIL_RE.test(text)) return true;
  // AN APPROXIMATE HOUR IS NOT A TERM EITHER (see APPROXIMATE_CLOCK_RE): it
  // beats the day+clock "concrete" arm below on purpose — the clock is there,
  // the client's commitment to it is not.
  if (APPROXIMATE_CLOCK_RE.test(text) && hasClockHint(text)) return true;
  // …BUT «ПОПЛАДНЕ ОД 5» IS A START, NOT A WINDOW (the [18:07]–[18:08] capture):
  // the client named the afternoon and then «OD 5» — asking him for «точно во
  // колку часот» again read as if the two turns had not been heard, and he
  // repeated the bare «5» (which is when the earlier bug dropped the day). A
  // day or time-of-day word already scopes the hour, the visit is ONE hour, so
  // «од 5» fixes the START. A RANGE («од 5 до 7») is still a window, and the
  // open tail above still wins.
  const periodOrDay = VAGUE_TIME_WORD_RE.test(text) || hasDayWord(text);
  if (periodOrDay && hasClockHint(text)
    && /(?:^|[\s,.:;!?])(?:од|od)\s*\d{1,2}(?!\d)/iu.test(text)
    && !/(?:до|do)\s*\d{1,2}(?!\d)/iu.test(text)
    && !/(?:после|posle|pred|пред)\s*\d{1,2}(?!\d)/iu.test(text)) return false;
  if (OPEN_WINDOW_FROM_RE.test(text)) return true;
  if (SPECIFIC_CLOCK_RE.test(text)) return false;
  // Day-anchored clock PROPOSAL ("понеделник попладне околу 6", "ВТОРНИК ВО
  // 19") is already a concrete term — the day names the date and the clock
  // names the hour. Only relative wording ("после/пред N") stays vague
  // (which side of N does the client mean?). Without this the split
  // day-first intake ([00:57] "VO PONEDENIK MOZAM POPLADNE" → "OKOLU 6")
  // re-asked a clock it had just been handed.
  if (hasDayWord(text) && hasClockHint(text)
    && !/(?:после|posle|pred|пред)\s*\d{1,2}\b/i.test(text)) return false;
  // Day + time-of-day combo is a term only WITH an hour anchor on the text
  // ("после 6", "около 6", a clock): the anchor positions the period in the
  // day. A BARE "sreda popladne" ([22:31] TUI) carries nothing but the period
  // word — an afternoon without a clock — yet it used to reach the owner as
  // "Среда, 28.10.2026" with no hour and the whole ask stalled. So the bare
  // combo falls through and the period word re-asks for the hour below.
  if (DAY_PLUS_PERIOD_RE.test(text) && hasClockHint(text)) return false;
  return matchesBoth(VAGUE_TIME_WORD_RE, text) || matchesBoth(VAGUE_RELATIVE_RE, text) || extFires('vague-time', text);
}

// The client can't do the PROPOSED visit time — „не можам во 18:00“, „може
// покасно/подоцна“, „не ми одговара“. In owner_checking this sends the
// negotiation back to collecting a NEW concrete time — Lina must never confirm
// (or keep asking the owner about) a time the client already rejected. The
// "не"-anchored forms keep "MOZAM VO 19:00" (a new proposal) out.
const TIME_REJECT_RE = /(не можам|не може|не можев|не можел|не ми одговара|не ми е згодно|не одговара|не тој термин|не тогаш|подоцна|покасно|друг термин|поинаков|поинаку|не мозам|не мозе|не мозев|не ми одговара|не ми e згодно|не одговара|не тој термин|не тогас|подоцна|покасно|друг термин|поинаков|поинаку|нема да мозам|нема да мозе|нема да моземе|нема да можам|нема да може|нема да можеме)/i;

export function detectTimeRejection(text: string): boolean {
  return matchesBoth(TIME_REJECT_RE, text) || extFires('time-rejection', text);
}

// Commercial-property intent: деловен простор / канцеларија / локал / магацин /
// дуќан / продавница… ("за стан" searches must never ask or match these — and
// vice versa). The vocabulary mirrors Ana's proven COMMERCIAL_TITLE_RE
// (outbound project). STRONG terms (unambiguous property types) match bare;
// WEAK terms (кафе/ресторан/салон/хотел are often LANDMARKS — "сакам стан до
// кафе") require a need/transaction context so a landmark mention never
// flips a residential search into a business one.
const BUSINESS_STRONG_RE = new RegExp(looseTypePattern(['business']), 'iu');
const BUSINESS_WEAK_RE = /(ресторан|кафуле|кафич|кафе|салон|хотел|ресторан|кафуле|кафиц|кафе|салон|хотел)/i;
const BUSINESS_NEED_RE = /(ми треба|барам|сакам|треба|потребен|потребна|неед|треба|барам|сакам|за изнајмување|за издавање|под кирија|за изнајмува|за изнајмување|за издавање|под кирија|за изнајмув|рент|изнајмувам)/i;
// An explicit RESIDENTIAL word (стан/куќа/гаража стамбен) means the weak
// term is a LANDMARK, not the property type: "сакам стан до кафе" is an
// apartment search, "барам локал до кафе" is a business search.
const RESIDENTIAL_WORD_RE = new RegExp(
  looseTypePattern(['house', 'flat', 'garsonjera', 'apartment', 'garage']), 'iu');

export const detectBusiness = memoByText(detectBusinessImpl);
function detectBusinessImpl(text: string): boolean {
  // THE NEGATED SPAN IS STRIPPED FIRST (the [19:07] capture «SAKAM DUKJAN DA
  // ZEMAM , NE STAN»): the residential word there is the category the client
  // is REFUSING, so it must not veto the business word he just named.
  const clean = stripNegatedCategoryWords(text);
  // An explicit residential word ("стан", "куќа") wins over EVERY business
  // term: "стан до кафе" and "стан со дуќан" are residential searches — the
  // business word is a landmark/feature, not the property type.
  if (matchesBoth(RESIDENTIAL_WORD_RE, clean)) return false;
  if (matchesBoth(BUSINESS_STRONG_RE, clean)) return true;
  // ONE-LETTER TYPO OF THE BUSINESS NOUN («делоен» for «деловен»): the exact
  // strong pattern misses the dropped «в»; the fuzzy token reader catches it.
  if (fuzzyHasToken(clean, ['деловен', 'deloven'])) return true;
  // ONE-LETTER TYPO OF THE NOUN (the [05:04] capture «DUNJAN»): the exact
  // forms cannot cover what people type, so a 5+ letter token within one edit
  // of a business noun is the category. `detectCategoryTypo` refuses when the
  // token is a typo of TWO categories, and the exact residential veto above
  // already fired for a named стан/куќа.
  if (detectCategoryTypo(clean) === 'business') return true;
  if (!matchesBoth(BUSINESS_WEAK_RE, clean)) return false;
  // Weak term (кафе/ресторан/салон) is business only WITH a need context:
  // "барам ресторан под кирија" = business; bare "кафе" = nothing.
  return matchesBoth(BUSINESS_NEED_RE, clean);
}

// House intent: куќа / кука / house / kukja / kuka / вила (both scripts). An
// explicit apartment word (стан/станче/stan/stance) wins — "сакам куќа или
// стан" is ambiguous and stays an apartment request.
// "kukuca" (22:53 sweep corpus) is a Latin-typed куќа with a doubled k;
// normalizeMc maps it to "кукуца", which CONTAINS no "кука" — the word is
// added verbatim so Latin house typos keep their category.
const HOUSE_RE = new RegExp(typeFormPattern(['house']), 'iu');
// THE EITHER/OR SIDE IS «стан/апартман», NOT «гарсоњера» ('flat', 'apartment') —
// a гapсоњера is a studio FLAT for the flat lock (`FLAT_WORD_RE` knows it), but
// it must not cancel a named куќа here: the [22:26] two-part recall
// («гарсоњера … ИЛИ куќа») names BOTH, and `detectHouse` answering false made
// `extractSlots` drop the house half the split lane exists for.
const APARTMENT_RE = new RegExp(typeFormPattern(['flat', 'apartment']), 'iu');

/**
 * House intent: true = куќа, false = explicit стан, UNDEFINED when the message
 * names NO property type at all ("DVE SPALNI…", "ДО 100.000"). The undefined
 * case is critical: a detail message must never clobber an established куќа
 * funnel into a стан search (the old always-false made "DVE SPALNI…" reset a
 * куќа buyer to стан — Lina then presented an apartment).
 */
export const detectHouse = memoByText(detectHouseImpl);
function detectHouseImpl(text: string): boolean | undefined {
  // Same correction rule as the flat/business readers: «NE KUKJA, STAN» names
  // the flat, not a house being refused.
  const clean = stripNegatedCategoryWords(text);
  const typo = detectCategoryTypo(clean);
  // A ONE-LETTER TYPO OF A RESIDENTIAL NOUN IS THE NOUN (see
  // detectCategoryTypo): «KUKAA» is a куќа, «GARSONJERAA» a гарсоњера.
  const typoHouse = typo === 'house';
  const typoFlat = typo === 'flat' || typo === 'garsonjera' || typo === 'apartment';
  const house = matchesBoth(HOUSE_RE, clean) || typoHouse;
  const apartment = matchesBoth(APARTMENT_RE, clean) || typoFlat;
  if (house && apartment) return false;
  if (!house && extFires('house', text)) return true;
  // NO RESIDENTIAL WORD AT ALL → the category is open (a business/land typo is
  // not an explicit «стан»).
  if (!house && !apartment) return typoHouse || typoFlat ? false : undefined;
  return house && !apartment;
}

/** Square meters for a commercial space: "40 м2", "40 квадрати", "150 kvadrata". */
function detectSqmImpl(text: string): number | undefined {
  const m = text.match(/(\d{2,4})\s*(м{1,2}2|м{1,2}²|m2|m²|кв\.?\s*м|квадрат(и)?|kvadrat(a|i)?)/i);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 10 && n <= 5000) return n;
  }
  // Word-form sizes the client remembers approximately: "триесетина квадрати"
  // (~30 м²), "околу педесет квадрати". "над/nad" joins the prefix group
  // (23:56 "NAD 80 KVADRATI" family): a MINIMUM, not an approximation —
  // candidates() filters size >= the slot, so the floor semantics hold.
  // Used when locating a SEEN property by memory — digits win when both are
  // present.
  const w = text.match(/(?:околу\s+|некаде\s+|до\s+|над\s+|nad\s+)?(?:дваесет(?:ина)?|триесет(?:ина)?|четириесет(?:ина)?|педесет(?:ина)?|шеесет(?:ина)?|седумдесет(?:ина)?|осумдесет(?:ина)?|деведесет(?:ина)?|сто(?:тина)?|dvaeset(?:ina)?|trieset(?:ina)?|chetirieset(?:ina)?|pedeset(?:ina)?|seeset(?:ina)?|sedumdeset(?:ina)?|osumdeset(?:ina)?|devedeset(?:ina)?|sto(?:tina)?)\s*(?:квадрат(?:и)?|м2|м²|m2|m²|kvadrat(?:a|i)?)/i);
  if (!w) return undefined;
  const map: Record<string, number> = {
    дваесет: 20, дваесетина: 20, триесет: 30, триесетина: 30,
    четириесет: 40, четириесетина: 40, педесет: 50, педесетина: 50,
    шеесет: 60, шеесетина: 60, седумдесет: 70, седумдесетина: 70,
    осумдесет: 80, осумдесетина: 80, деведесет: 90, деведесетина: 90,
    сто: 100, стотина: 100,
    dvaeset: 20, dvaesetina: 20, trieset: 30, triesetina: 30,
    chetirieset: 40, chetiriesetina: 40, pedeset: 50, pedesetina: 50,
    seeset: 60, seesetina: 60, sedumdeset: 70, sedumdesetina: 70,
    osumdeset: 80, osumdesetina: 80, devedeset: 90, devedesetina: 90,
    sto: 100, stotina: 100,
  };
  const word = w[0].toLowerCase().match(/(?:дваесет|триесет|четириесет|педесет|шеесет|седумдесет|осумдесет|деведесет|сто|dvaeset|trieset|chetirieset|pedeset|seeset|sedumdeset|osumdeset|devedeset|sto)(?:ина)?/i)?.[0] ?? '';
  const n = map[word];
  return n !== undefined && n >= 10 && n <= 5000 ? n : undefined;
}

// A BARE AFFIRMATIVE ANSWER to a closed question — the whole message is one
// word (plus punctuation) and nothing else. It is deliberately NOT a token of
// AGREE_PHRASES: «нормално» inside a sentence («ова не е нормално») is not a
// yes, and the negated form must stay a complaint. THE FORMS LIVE IN ONE TABLE
// (`isBareYes`, src/llm/assent.ts) together with the rest of the assent
// family — a spelling added for one lane must never be missing from its
// siblings (the «tocno» address defect).


// Agreement/contact-intent phrases — the escape hatch from the exhausted
// dead-end ("добро", "контактирај ме" after every option was shown).
const AGREE_PHRASES = ['во ред', 'vo red', 'се согласувам', 'se soglasuvam', 'se saglasuvam', // the nonstandard |o| spelling rides the corpus ([13:28] capture)
  // "се сложувам" — the most common "I agree" in speech; Latin "sloz" is the
  // common transliteration (with and without the h-digraph for ж).
  'се сложувам', 'se slozuvam', 'se slozhuvam',
  // "отворен/отворена сум", "спреман/спремна сум", "подготвен/подготвена сум" —
  // the client ANSWERING Lina's "Дали сте отворени за предлози во други
  // делови од градот?" with the very words SHE used. Grammar-family: the
  // adjective in both genders + "sum/сум" in either order ("отворен сум",
  // "јас сум отворен"), script-independent via normalizeMc.
  'отворен сум', 'отворена сум', 'otvoren sum', 'otvorena sum',
  'jas sum otvoren', 'jas sum otvorena',
  'спреман сум', 'спремна сум', 'spreman sum', 'spremna sum',
  'jas sum spreman', 'jas sum spremna',
  'подготвен сум', 'подготвена сум', 'podgotven sum', 'podgotvena sum',
  'jas sum podgotven', 'jas sum podgotvena',
  'контактирај ме', 'контактирајте ме', 'kontaktiraj me', 'kontaktirajte me',
  'запиши ме', 'запишете ме', 'prijavete me',
  // "стапи во контакт …" — the client ORDERS the contact themselves. Same
  // intent as "контактирај ме" (formal register), Cyrillic + normalized forms.
  'стапи во контакт', 'стапете во контакт', 'влези во контакт',
  'stapi vo kontakt', 'stapete vo kontakt', 'vlezi vo kontakt',
  // Sweep agreement-yes 24:09 — colloquial consent PAIRS (phrase-level, not
  // bare tokens: 'super' alone is a search attribute "super stan", bare
  // 'важи' is an availability word "огласот уште важи?" — both would misfire
  // as single tokens):
  //   "нека праша" / "Neka bide taka" — let-him / so-be-it consent;
  //   "da nema prob" — nema problem (incl. the truncated 'prob' form);
  //   "da moze super" / "може слободно" — moze + positive qualifier;
  //   "vazi pisi mu" — ok-then-write pair.
  'нека праша', 'neka prasa', 'нека биде така', 'neka bide taka',
  'nema problem', 'нема проблем', 'nema prob',
  'moze super', 'може супер', 'moze slobodno', 'може слободно',
  'vazi pisi', 'важи пиши'];
const AGREE_WORDS = new Set(['добро', 'ок', 'да', 'може', 'согласен', 'согласна',
  'согласувам', 'запиши', 'запишете', 'контактирај', 'контактирајте', 'регистрирај',
  'ok', 'dobro', 'moze', 'da', 'soglasen', 'soglasna', 'soglasuvam',
  'saglasen', 'saglasna', 'saglasuvam', // nonstandard |o| spelling ([13:28] capture)
  'zapisi', 'zapisete', 'kontaktiraj', 'kontaktirajte', 'registriraj',
  // Sweep agreement-yes 24:09 colloquial classes: 'okej' spelling, the ж→з
  // 'моżи/mozi' typo, and the bare 'слагам' (се слагам = I agree).
  'okej', 'mozi', 'можи', 'слагам', 'slagam',
  // Sweep agreement-yes 24:09: "moze pisi mu" / "да пиши му" — the write-to-
  // him imperative (same class as запиши above, without the за- prefix).
  'пиши', 'pisi']);

// One-word openness ANSWERS — "otvoren", "spremna", "podgotven" (± "jas",
// ± "sum"): a client replying to Lina's "Дали сте отворени за предлози…?"
// with a single word, in either script. The whole message must BE the answer
// — an attributive use inside a longer sentence ("stan so otvorena kujna",
// open-kitchen feature ask) is never agreement.
const OPEN_BARE_RE = /^(?:јас|jas)?\s*(?:сум|sum|sam)?\s*(?:отворен|отворена|спреман|спремна|подготвен|подготвена|otvoren|otvorena|spreman|spremna|podgotven|podgotvena)(?:\s*(?:сум|sum|sam))?\s*[!.?]*$/iu;

// "moze/може" is ONLY agreement when standalone or followed by "да/da".
// When followed by ANYTHING ELSE it means "can/may" — a criteria modifier
// ("moze i pogolem" = "can be bigger too", "moze 2 spalni" = "can be 2
// bedrooms").  The pattern matches "moze/може" followed by a non-da token.
const MOZE_NOT_AGREEMENT_RE = /(?:може|мозе)(?:\s+|[^\p{L}\p{N}])+(?!\s*(?:да|да)(?![\p{L}\p{N}]))/iu;
// ... but we also need to check it's NOT just standalone "moze" with nothing
// after it (or only punctuation).  Simplest: check if there's a real word
// token AFTER "moze" that isn't "да/da".
const MOZE_HAS_NON_DA_AFTER = /(?:може|мозе)\s+(?!да(?![\p{L}\p{N}])|da\b)([\p{L}\p{N}]+)/iu;

// "da/да" preceded by a verb/modal is NOT agreement: "mora da imas" (you
// must have), "treba da bidat" (they should be), "sakam da vidam" (I want
// to see).  Only standalone "da" or "da" at the start of the message is
// agreement ("да, согласувам", "да, во ред").
const DA_AFTER_VERB_RE = /(?:\S+\s+)(?:да|да)\s/iu;
// Verb/modal stems that precede "da" to form "must/should/want to" phrases
const DA_NOT_AGREEMENT_RE = /(?:мора|мора|треба|сакам|сакас|сакате|сакаме|имас|има|имате|имаме|бидес|биде|ќе|ке|би\s|би\s|цан\s|морам|морат|има|имаш|имаме|имате|сакаш|сакаме|сакате|би(?![\p{L}\p{N}])|ќе(?![\p{L}\p{N}]))(?:\s+[^\s]+)?\s+(?:да|да)(?![\p{L}\p{N}])/iu;
// "да" as a discourse marker at the start of a sentence: "Да ти кажам
// искрено...", "Да знам...", "Да видам..." — these are purpose clauses,
// NOT agreement.  The pattern matches sentence-initial "да/да" followed by
// a verb (2nd/3rd person) or pronoun+verb.
const DA_PURPOSE_RE = /(?:^|(?<=[.!?]\s+))(?:да|да)\s+(?:ти|ми|му|ја|го|ги|се)?\s*(?:[а-яa-z]{3,})/iu;
// "да се инвестира", "да купам", "да продадам" — purpose clauses after
// any word (not just sentence start): "со денешните цени... да се инвестиира"
const DA_PURPOSE_CLAUSE_RE = /(?:да|да)\s+се\s+[а-яa-z]{3,}|(?:да|да)\s+(?:куп|продад|инвести|финанси|зем|погледн|вид|најд|дозн)[а-яa-z]*/iu;
// "да ли" / "дали" — question particle, NOT agreement.  "не знам да ли
// е паметно" = "I don't know if it's smart" — the да is part of
// дали (whether), not a standalone yes.
const DA_LI_RE = /(?:^|[^а-яa-z])(?:да|да)\s+ли|дали/iu;
// "да ми кажеш / да ни објасниш" — да + DATIVE + a telling verb is a PURPOSE
// clause after a modal («можеш да ми кажеш …», «сакаш да ни покажеш …»), never
// the yes-token. The [13:09] capture: «STO MOZES DA MI KAZES ZA STANOV ?» read
// as FEE_AGREED in closing and the funnel jumped to contact collection. The
// comma form («да, ми кажеш») keeps its consent reading — the regex requires
// whitespace right after да.
const DA_DATIVE_VERB_RE = /(?:да|да)\s+(?:ми|ни|ти|ви|му|и|ј)\s+(?:каж|каз|објасн|покаж|раскаж|дад|најд|помогн|провер)[а-я]*/iu;

// NEGATED FUTURE of paying/accepting — the 300-ден rent-ladder gap: "НЕМА ДА
// ПЛАТАМ" / "NEMA DA PLATAM" (I won't pay). The negated auxiliary is NOT the
// plain не/ne particle, so every "ne"-based guard missed it and the bare "да"
// inside it is an AGREE_WORD: the refusal closed the fee deal and the funnel
// jumped to contact collection, skipping the ladder's rule and decision rungs
// (probe: rent 300-ден ladder, "PA I TI VAKA RABOTIS. NEMA DA PLATAM" →
// agreed=true). The auxiliary form REQUIRES the да (future), so the consent
// phrases "нема проблем / нема гајле / нема фрка" are never flipped.
const NEGATED_FUTURE_L =
  '(?:(?:nema|нема)(?:m|м|me|ме|sh|ш|te|те)?)(?![\\p{L}])\\s*(?:da|да)(?![\\p{L}])';
const NEGATED_FUTURE_PAY_RE = new RegExp(
  '(?<![\\p{L}])' + NEGATED_FUTURE_L + '[^.!?\\n]{0,16}?' +
  '(?:plat|plakj|плат|плаќ|sakam|сакам|dadam|дадам|dava|дава|prihak|prifak|прифаќ|прифак)',
  'iu');

// Whole-message CLIENT CONFIRMATION: "да сакам" / "DA SAKAM" — a direct yes
// to Lina's own yes/no question ("Дали да го исконтактирам сопственикот?").
// The purpose-clause guards below read "да сакам" as "in order to want…" and
// kill the да — but as a SHORT ANSWER it is agreement (21:23 transcript:
// after the availability ack, "DA SAKAM" fell through to the contact ask
// instead of the fee). Whole-message ONLY — "да сакам да го видам" stays a
// purpose clause (visit interest owns it), "сакам стан во Карпош" never
// matches (no leading да).
const CLIENT_CONFIRM_RE = /^(?:да|da)[\s,.!]*(?:јас\s+|jas\s+)?(?:сакам|сакаме)\s*[.!?]*$/iu;

// NEGATED AGREEMENT — "ne sum soglasen", "ne se soglasuvam", "НЕ СУМ
// СОГЛАСЕН", "ne prifakjam nadomestok": the negation flips every consent
// token in its span. The token scan below has no negation guard, so with the
// LLM down these read as bare agreements — "ne sum soglasen za ova plakjanje"
// advanced to contact collection instead of the refusal protocol. The
// negation sits either before the copula ("ne sum soglasen") or directly
// before the verb ("ne se soglasuvam").
const NEGATED_AGREE_RE = new RegExp(
  '(?:^|[^\\p{L}])(?:не|ne|no|ниту|nitu)(?![\\p{L}])' +
  '(?:[\\s,.;:!?]*(?:jas|јас|sum|сум|sme|сме|se|се))?' +
  '[^.!?\\n]{0,24}?' +
  '(?:soglas\\p{L}*|соглас\\p{L}*|slozuv\\p{L}*|сложув\\p{L}*|slagam\\p{L}*|слагам\\p{L}*|prifakj?\\p{L}*|prihakj?\\p{L}*|прифаќ\\p{L}*|прифак\\p{L}*|soglasnost|согласност)',
  'iu');

const NEGATED_RED_RE = new RegExp(
  '(?:^|[^\\p{L}])(?:не|ne|no|ниту|nitu)(?![\\p{L}])[^.!?\\n]{0,16}?(?:vo\\s+red|во\\s+ред)',
  'iu');

/** True when a consent token is FLIPPED by a negation ("ne sum soglasen").
 *  Never consent — the fee-refusal protocol owns these. */
export function detectNegatedAgreement(text: string): boolean {
  if (matchesBoth(NEGATED_AGREE_RE, text)) return true;
  // "ne, ne e vo red" / "не е во ред" — the agree-PHRASE arm of detectAgreement
  // substring-matches 'vo red' straight through the negation and read the
  // DECLINED owner-contact confirm as consent (the [19:56] follow-up).
  return matchesBoth(NEGATED_RED_RE, text);
}

export function detectAgreement(text: string): boolean {
  // A HOLD/negated contact instruction is the OPPOSITE of consent: "NE GO
  // KONTAKTIRAJ USTE" (don't contact him yet) carries the bare "kontaktiraj"
  // token, which otherwise reads as the "contact me" yes and advanced the
  // funnel. The hold lane owns these ([22:47] transcript).
  if (detectOwnerContactHold(text)) return false;
  // A visit-timing QUESTION ("koga mozam da ja poglednam?") is no consent —
  // the 'da' inside is the modal "can", not the yes (the [19:56] probe:
  // the da-token arm read the timing question as agreement).
  if (detectVisitTimingQuestion(text)) return false;
  // A NEGATED consent token ("ne sum soglasen", "ne se soglasuvam") is the
  // OPPOSITE of agreement — same flip logic as the hold above, for the
  // agree-words themselves (the [22:2x] LLM-down fee-refusal gap).
  if (detectNegatedAgreement(text)) return false;
  // A NEGATED FUTURE pay/accept statement ("нема да платам", "nema da platam")
  // is the refusal the ladder counts — its "да" must never read as the yes
  // token (see NEGATED_FUTURE_PAY_RE).
  if (NEGATED_FUTURE_PAY_RE.test(text)) return false;
  const low = text.toLowerCase();
  // A property-sized counter-offer is NEVER consent — symmetric to the
  // negotiate veto on fee consent. "Дадам 450 евра и да завршиме работа",
  // "110000 moze?" are OFFERS; da-idiom tails ("i da zavrsime") must not
  // read them as fee agreement in closing.
  if (COUNTER_OFFER_RE.test(text) && !counterOfferFeeSized(text)) return false;
  if (extFires('agreement-yes', text)) return true;
  if (AGREE_PHRASES.some(p => low.includes(p))) return true;
  // Short confirmation answer ("DA SAKAM") — see CLIENT_CONFIRM_RE above.
  const normEarly = normalizeMc(text).toLowerCase();
  if (CLIENT_CONFIRM_RE.test(low) || CLIENT_CONFIRM_RE.test(normEarly)) return true;
  // One-word openness answer ("otvoren", "spremna", "jas sum podgotven") —
  // see OPEN_BARE_RE: whole-message only, so attributive uses can't misfire.
  if (matchesBoth(OPEN_BARE_RE, text)) return true;
  const tokens = low.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // "moze i pogolem" / "moze 2 spalni" — "moze" here means "can/may"
  // (criteria modifier), NOT agreement.  Skip the "moze/може" token when
  // it's followed by a non-da word (criteria refinement).
  const mozeIsCriteria = matchesBoth(MOZE_HAS_NON_DA_AFTER, low);
  // "mora da imas" / "treba da bidat" — "da" here is part of a
  // verb phrase ("must/should have to"), NOT agreement.
  const daIsVerbPhrase = matchesBoth(DA_NOT_AGREEMENT_RE, low);
  // "Да ти кажам искрено...", "да се инвестиира" — "да" as a discourse
  // marker or purpose clause, NOT agreement.
  const daIsPurpose = matchesBoth(DA_PURPOSE_RE, low) || matchesBoth(DA_PURPOSE_CLAUSE_RE, low)
    || matchesBoth(DA_DATIVE_VERB_RE, low);
  // "да ли" / "дали" — question particle (whether), NOT agreement.
  const daIsQuestion = matchesBoth(DA_LI_RE, low);
  // "да е" / "да e" — subordinate clause ("that is"), NOT agreement.
  // "bitno mi e da e do 150000" = "what matters is THAT it's up to 150000".
  // "да не" / "да ne" — negated subordinate clause, NOT agreement.
  const norm = normalizeMc(text).toLowerCase();
  const daIsClause = low.includes('да е') || low.includes('да e') || norm.includes('да е') || norm.includes('да e');
  const daIsNegClause = low.includes('да не') || low.includes('да ne') || norm.includes('да не') || norm.includes('да ne');
  // Elongated bare tokens — "mozeee", "daaa", "okejj": stretched agreement.
  // Whole-message ONLY (an elongated token inside a sentence is never a yes).
  if (/^(?:moz?e{2,}|мож[еe]{2,}|da{2,}|да{2,}|ok{2,}|dobro+)\s*[.!?]*$/iu.test(low)
    || /^(?:moz?e{2,}|мож[еe]{2,}|da{2,}|да{2,}|ok{2,}|dobro+)\s*[.!?]*$/iu.test(norm)) return true;
  // A BARE AFFIRMATIVE ANSWER — «NORMALNO», «секако», «важи», «така е» — is a
  // yes to the closed question the bot just asked. Whole-message ONLY, exactly
  // like the stretched forms above: the same words inside a sentence are not a
  // yes, and the negated form («NE E NORMALNO», «ова реално не е нормално») is
  // a complaint, not consent. Without this arm every pending confirm was
  // thrown away in silence and the OLD anchor served (the [00:47] capture:
  // «A KAJ CITY MALL?» → «NORMALNO» answered «немам … во непосредна близина на
  // ТЦ Лептокарија» — he moved the search and got the place he had left).
  if (isBareYes(text)) return true;
  return tokens.some(t => AGREE_WORDS.has(t)
    && !(mozeIsCriteria && (t === 'moze' || t === 'може'))
    && !(daIsVerbPhrase && (t === 'da' || t === 'да'))
    && !(daIsPurpose && (t === 'da' || t === 'да'))
    && !(daIsQuestion && (t === 'da' || t === 'да'))
    && !(daIsClause && (t === 'da' || t === 'да'))
    && !(daIsNegClause && (t === 'da' || t === 'да')));
}

// ── BARE BUDGET-UP (the [25:2x] queue, three same-day misroutes) ───────────
// "DAJ NESTO POSKAPO TOGAS", "a nesto poskapo vo Centar?" — the client asks
// for MORE EXPENSIVE options. No cap word (до/над + amount): the
// RAISE-THE-CAP branches inside detectExplicitWiden own the with-number
// forms and keep their lane. This is the other half of the direction split
// closed above NEGOTIATE_RE: the bare upward comparative is a SEARCH
// instruction (broaden the budget), never a negotiation. Token forms: the
// two spellings "poskapo" and "поскапо" cover the queue's captures; 
// '\p{L}' boundaries replace ASCII \b (which never binds Cyrillic).
// THE WHOLE INFLECTED FAMILY, not just the neuter singular: the client's
// «ПОСКАПИ ТРОСОБНИ?» is the same upward ask as «ПОСКАПО», and the old token
// matched only поскапо/poskapo — so the exact sentence from the [14:41] capture
// was read as an ordinary search and answered with the far-city ring line
// while 3-room flats 688–734 m away sat above his budget. «поскапи»,
// «поскап», «poskapi», «poskap» all name the direction.
const POSKAPO_TOKEN_RE = /(?<![\p{L}\p{N}])(?:poskap|поскап)\p{L}*(?![\p{L}\p{N}])/iu;

/** True when the message is a bare upward-priced search ask (budget UP). */
/** THE PRICE FLOOR — «ПОСКАПИ ОД 180.000», «над 180 000 евра», «од 180 000
 *  нагоре» (the [01:50] field capture). A comparative price with an AMOUNT is
 *  the client naming the money he wants to spend, i.e. a SEARCH criterion — the
 *  opposite of `budget` (his ceiling). Without this slot the funnel reversed his
 *  ask and searched BELOW the figure he said he wanted to go above.
 *
 *  Returns the amount as digits ("180000").
 *
 *  NOT a floor: a bare comparative with no number (that is the pricier-stock
 *  ask, `detectBudgetUpAsk`), a rate («над 1500 евра за м²» — a €/м² cap), and
 *  a REFUSAL to go higher («нема да дадам повеќе од 400»). */
function detectPriceFloorImpl(text: string): string | undefined {
  const flat = text.replace(/\n/g, ' ');
  // A refusal caps the money: «нема да одам над 200 000» is not a floor.
  if (/(?:нема|не\s+можам|nema|ne\s+mozam)[^.!?\n]{0,20}(?:повеќе|povekje|poveke|повеќe|preku|преку)/iu.test(flat)) return undefined;
  const NUM = '(\\d[\\d\\s.,]*)';
  const grab = (m: RegExpExecArray | null): string | undefined => {
    if (!m) return undefined;
    const raw = m[1] ?? '';
    // A RATE or a size is not a price: «над 1500 евра за м²», «над 80 м²».
    const tail = flat.slice(m.index + m[0].length, m.index + m[0].length + 18);
    if (/^\s*(?:евр\p{L}*|evr\p{L}*|eur|€)[^.!?\n]{0,8}(?:за\s*м|квадрат|м²|m²)/iu.test(tail)) return undefined;
    if (/^\s*(?:м²|m²|квадрат|kvadrat)/iu.test(tail)) return undefined;
    const n = parseInt(raw.replace(/[\s.,]/g, ''), 10);
    // A price, not a floor number or a room count.
    if (!Number.isFinite(n) || n < 1000) return undefined;
    return String(n);
  };
  // 1) the comparative + «од/над»: «поскапи од 180.000», «поскапо над 200 000»
  const comparative = new RegExp(`(?<![\\p{L}])(?:поскап|скап|poskap|skap)\\p{L}*\\s+(?:од|od|над|nad)\\s*${NUM}`, 'iu').exec(flat);
  const a = grab(comparative);
  if (a) return a;
  // 2) «над 180 000» on its own (a floor word with a price magnitude).
  const over = new RegExp(`(?<![\\p{L}])(?:над|nad)\\s*${NUM}`, 'iu').exec(flat);
  const b = grab(over);
  if (b) return b;
  // 3) «од 180 000 нагоре» / «180 000 па нагоре» — the amount first.
  const up = new RegExp(`${NUM}\\s*(?:евр\\p{L}*|evr\\p{L}*|евра|eur|€)?\\s*(?:па\\s*)?(?:нагоре|nagore)`, 'iu').exec(flat);
  return grab(up);
}

export function detectBudgetUpAsk(text: string): boolean {
  if (!POSKAPO_TOKEN_RE.test(text)) return false;
  // Cap word or amount present → the with-number RAISE-THE-CAP class in
  // detectExplicitWiden, not the bare form ("A NESTO POSKAPO DO 1000 EVRA"
  // keeps its own classification — the stuck-test discovery-boundary row).
  if (/(?:do|до|nad|над)\s*\d/iu.test(text)) return false;
  // REMARK vetoes: the copula/adposition frames ("поскапо е овој", "овoj е
  // поскапо", "поскапо од онаа") are judgments about a property on the
  // table — they stay with the remark/eval lanes. The ask family (imperative
  // "daj", the нешто/something SLOTTED pronoun, no copula) is what routes up.
  if (/(?:poskap?o|поскапо)\s*(?:e|е)(?![\p{L}\p{N}])/iu.test(text)) return false;
  if (/(?<![\p{L}\p{N}])(?:e|е)\s+(?:poskap?o|поскапо)/iu.test(text)) return false;
  if (/(?:poskap?o|поскапо)\s+(?:od|од)(?![\p{L}\p{N}])/iu.test(text)) return false;
  return true;
}

// A pure "yes, show me more" — agreement WITHOUT an explicit register/contact
// intent ("контактирај ме", "запиши ме" choose the queue, not a wider search).
const WIDEN_EXCLUDE_RE = /(контактирај|контактирајте|запиши|запишете|забележи|регистрирај|пријави|контактирај|контактирајте|регистрирај|запиши|забелези)/i;
export function detectWidenIntent(text: string): boolean {
  return detectAgreement(text) && !matchesBoth(WIDEN_EXCLUDE_RE, text);
}

/** «ПОДАЛЕКУ ВО ИСТАТА НАСЕЛБА» — the FIRST of the two options the ring ask
 *  offers when nothing sits within 1 km of the place the client named.
 *
 *  The other option («друга населба») already has its own detectors
 *  (detectExplicitWiden / detectWidenIntent). This one is the SAME naselba,
 *  farther away: the distance word (подалеку/поодалеку/подале/podale) with or
 *  without the area tail, or the area phrase itself („во истата населба“,
 *  „во истиот реон“). Deliberately NOT built from the bare area noun, so
 *  «друга населба» can never be read as “same area” — the two answers must
 *  steer different searches ([23:29]). */
/** «ДРУГА НАСЕЛБА» AS THE WIDEN ANSWER (the owner's landmark rule): the second
 *  option the anchored opener offers when the ring and the anchor's own naselba
 *  came up empty — «Ако сакате, можам да барам и во друга населба». The
 *  NAMED-area lanes still own any message that names a district; this detector
 *  only fires on the comparison phrase itself (друг/друга/други + настро/дел/
 *  град) or the «прошири» command, in both scripts. Distinct from
 *  `detectExplicitWiden`, which is the broad sweep-widen family (budget raises,
 *  attribute relaxations) and must not consume this answer. */
export function detectOtherAreaWiden(text: string): boolean {
  return matchesBoth(/(?:друга|друг|други|другите|drug[ai]|drugite)\s+(?:населб|naselb|реон|reon|дел|del|град|grad)/iu, text)
    || matchesBoth(/(?:прошир|prosir|шири|siri|широк|sirok)/iu, text);
}

export function detectSameAreaWiden(text: string): boolean {
  const DIST = /(?:подалеку|поодалеку|подале|поодалечено|podale|podaleku|poodaleku|poodalecheno)/iu;
  // Inflected stems: населба/населбата/населби, реон/реонот/реони.
  const AREA = /(?:населб|naselb|реон|reon)/iu;
  const SAME = /(?:истата|истиот|истото|иста|istata|istiot|istoto|ista|оваа|овој|ovaa|ovoj)/iu;
  if (matchesBoth(DIST, text)) {
    // „подалеку во друга населба“ is the OTHER option — the explicit widen
    // detector owns it, so the distance word must not claim it here.
    if (matchesBoth(/друга|друг|други|druga|drugi|drug\b/iu, text)) return false;
    return true;
  }
  if (matchesBoth(SAME, text) && matchesBoth(AREA, text)) return true;
  // The area alone with a farther-direction verb: „во истата населба нешто“ is
  // covered above; „во овој реон понатаму“ carries no other reading.
  return matchesBoth(AREA, text) && matchesBoth(/(?:понатаму|ponatamu|натаму|natamu)/iu, text);
}

// Explicit WIDEN command — grammar-based (grammar.ts word classes + slot
// permutations), so every real phrasing matches instead of a hand-list that
// always lags: "PROSIRI JA POTRAGATA", "а во други населби нешто со тие
// карактеристики?", bare "drugi naselbi?", "провери друг дел од градот".
// This is the client ANSWERING Lina's exhausted-ask with "widen" — a command,
// not an agreement. detectWidenIntent covers only the bare-agreement case.
// GUARD: when the message names a CONCRETE neighborhood ("друга населба ми е
// Карпош"), it's a search for that area, not a widen. The bare-area slot must
// stand down there. (detectLocation is defined below this — KNOWN_NEIGHBORHOODS
// is a const, so the same transliteration-aware match is inlined here.)
// Parenthetical aliases ("Центар (населба)") are EXCLUDED from the guard:
// locMatches would match the bare word "населба" inside them and kill every
// legitimate "…во друга населба?" widen ask.
const _widenSlotsRe = buildWidenSlots();
const WIDEN_CAP_RE = new RegExp('(?<![\\p{L}\\p{N}])(?:do|до|nad|над)\\s*\\d[\\d.,]*\\s*(?:k|к)?', 'iu');
const WIDEN_MODAL_RE = new RegExp('(?<![\\p{L}\\p{N}])(?:da\\s+)?(?:bide|биде|moz?h?e|може|bi|би|povek?e|повеќе|ajde|ајде|gledaj|гледај|pusti|пушти|baraj|барај)(?![\\p{L}\\p{N}])', 'iu');
function detectExplicitWidenImpl(text: string): boolean {
  // RELAXATION escapes (sweep widen) — BEFORE the concrete-neighborhood guard:
  // "moze i nadvor od centar" relaxes the AREA criterion, but the guard read
  // "од центар" as a search FOR the center and vetoed the whole message. The
  // accessibility form ("полесно за пристап") relaxes location too, and the
  // grammar slots only know new-area forms, not outside-the-area ones.
  if (matchesBoth(/(?:надвор|nadvor)\s+(?:од|od)\s+\p{L}{2,}/iu, text)) return true;
  if (matchesBoth(/(?:подостапн|поевтин|полесн)\p{L}*\s+(?:за\s+)?(?:пристап|pristap|priprap|место|локаци)/iu, text)) return true;
  // RAISE-THE-CAP class (sweep widen): "i do 300 da bide", "i poskapo moze,
  // do 200k" — a cap word (до/над) + amount, then a MODAL asking to raise it
  // (да биде / може / би / повеќе) or an amount-softener (поскапо/помалку)
  // near the cap. A bare amount with no modal ("do 300 evra" alone) stays a
  // budget search — the modal is what makes it a widen. Cyrillic needs
  // \p{L} boundaries — JS \b is ASCII-only ("до 350" never matched \bдо\b).
  if (WIDEN_CAP_RE.test(text) && WIDEN_MODAL_RE.test(text)) return true;
  if (/(?<![\p{L}\p{N}])(?:poskap?o|поскапо|pomalku|помалку)(?![\p{L}\p{N}])/iu.test(text) && /(?:nad|над)\s*\d/iu.test(text)) return true;
  if (/(?<![\p{L}\p{N}])(?:poskap?o|поскапо|pomalku|помалку)(?![\p{L}\p{N}])/iu.test(text) && /(?<![\p{L}\p{N}])(?:do|до)(?![\p{L}\p{N}])\s*\d/iu.test(text)) return true;
  // BARE BUDGET-UP ([25:2x] queue): "a nesto poskapo vo Centar?" — the upward
  // comparative without a cap word. Sits BEFORE the concrete-neighborhood
  // guard: "vo Centar" names WHERE the pricier options are wanted, not a
  // plain search for that area (the guard would otherwise veto the whole
  // message). The downward family (namali / poevtin+cena / poniska cena)
  // keeps its own lane in detectNegotiate — this branch never touches it.
  if (detectBudgetUpAsk(text)) return true;
  // WIDEN COMMAND VERBS escape the concrete-area guard (sweep widen):
  // "види и во карпош и аеродром, прошири малку" names areas, but the
  // прошири/пошироко/шири command makes it a widen, not an area search.
  if (matchesBoth(/(?:прошир|prosir|широк|sirok|шири|siri)\p{L}*/iu, text)) return true;
  if (matchesBoth(/(?:не\s+мора\s+само|ne\s+mora\s+samo)/iu, text)) return true;
  // ATTRIBUTE RELAXATION (sweep widen 24:09): "може и постаро", "не мора да е
  // новоградба", "може и двособен", "и помал стан врши работа" — the client
  // drops a stated criterion (age / floor / condition / room count / size).
  {
    const WIDEN_ATTR = /(?:постар|понов|новоград|реновир|сутер|поткров|призем|собен|празен|празн|намест|namesten|prazen|староградб|starogradb|адаптациј|adaptacij|квадратаж|kvadratazh|спрат|sprat|лифт|lift|паркинг|parking|уселив|uselliv|градб|gradb|тип\p{L}*|postar|ponov|novogradb|renovir|suter|potkrov|prizem|soben)/iu;
    // "мозе" — the ж→з typo of може is a class of its own (sweep widen).
    if (matchesBoth(/(?:мож[еа]|моз[еа]|moz?[eh]?e|ne\s+mora|не\s+мора)\s+(?:и\s+)?/iu, text) && WIDEN_ATTR.test(text)) return true;
    if (/(?:и|i)\s+(?:помал|поголем|pomal|pogolem)\s+(?:стан|куќ|имот|stan|kukj?|imot|prostor)/iu.test(text)) return true;
  }
  // RAISE VERBS (sweep widen round 2): "дигајте буџет до 120000",
  // "зголемете го лимитот до 350" — the raise verb + a cap/amount.
  if (matchesBoth(/(?:дига|diga|зголем|zgolem)\p{L}*/iu, text)
    && /(?:до|do|над|nad)\s*(?:кај|kaj)?\s*\d/i.test(text)) return true;
  // MULTI-AREA + command modal: "ајде гледај и кисела вода и широм" — two
  // known areas + an expansion command is a widen, not a single-area search
  // (sits before the concrete-area guard by construction).
  {
    const areas = KNOWN_NEIGHBORHOODS.filter(loc => !loc.includes('(') && locMatches(text, loc)).length;
    const command = /(?:ајде|ajde|гледај|gledaj|пушти|pusti|барај|baraj|слободно|slobodno)/iu.test(text);
    if (areas >= 2 && command) return true;
    // "ајде гледај и кисела вода и xром" — the double enumeration + command
    // is a widen even when the second name is unknown/junk.
    if (areas >= 1 && command && matchesBoth(/(?:и|i)\s*\p{L}+\s*(?:и|i)\s*\p{L}+/iu, text)) return true;
    // "слободно гледајте и периферија" — the periphery is the released area.
    if (command && matchesBoth(/(?:перифериј|periferij)/iu, text)) return true;
  }
  // NO-RESTRICTION / ANYWHERE class (sweep widen round 2):
  // "starogradba isto doagja predvid, bez ogranicuvanja", "opstina veke ne e
  // bitna, bilo kade", "барајте било кој дел од градот", "нема врска за
  // спратот" — a criterion noun explicitly released.
  if (matchesBoth(/(?:без\s+ограничувањ|bez\s+ogranicuvanj|не\s+е\s+битн[ао]|ne\s+e\s+bitn[ao]|нема\s+врска|nema\s+veze)/iu, text)
    && /(?:општин|населб|спрат|лифт|паркинг|квадратаж|локаци|дел|градб|староградб|новоградб|opstin|naselb|sprat|lift|parking|kvadratazh|lokaci|gradb|starogradb|novogradb)/iu.test(text)) return true;
  if (matchesBoth(/(?:било\s+кој|било\s+каде|bilo\s+koj|bilo\s+kade)/iu, text)
    && /(?:дел|населб|место|град|del|naselb|mesto|grad)/iu.test(text)) return true;
  if (KNOWN_NEIGHBORHOODS.some(loc => !loc.includes('(') && locMatches(text, loc))) return false;
  if (matchesBoth(_widenSlotsRe, text)) return true;
  // Generated extension — 'widen' family (see scripts/propose-stems.ts).
  if (extFires('widen', text)) return true;
  // Typo fallback: "PROSIRri JA POTRAGATA" — the command verb is long and
  // unambiguous. Sits behind the concrete-neighborhood guard on purpose:
  // naming an area makes it a search for THAT area, not a widen.
  return fuzzyHasToken(text, ['прошири']);
}

// Fee payment agreement — the client explicitly agrees to PAY the viewing fee.
// "DOBRO KE PLATAM", "ќе ја платам", "согласен сум со цената", "договорено",
// "ќе платам", "платам", "прифаќам да платам" etc.
// This is DISTINCT from generic agreement ("да", "добро") — it carries a
// payment intent that must bypass the ownerContactPending guard and go
// directly to the fee agreement path → visit scheduling.
/** True when the client explicitly agrees to pay the fee.
 *  Covers: "dobro ke platam", "ќе ја платам", "согласен со цената",
 *  "договорено", "ќе платам", "прифаќам да платам", etc.
 *  DISTINCT from generic agreement ("да", "добро") — carries payment intent. */
// ── Fee Payment Agreement (the closing gate) ─────────────────────────────────
// The client ACCEPTS the 500 den / 10 ev viewing fee ("vo red, ke platam"),
// which unblocks visit scheduling. The fee-payment hardening batch exposed the
// idiom space: pay verbs beyond платам (платиме/platim/platem — the -и- and -е-
// spellings), the give/cover/settle group (dadam/pokrijam/podmiram), consent
// openers (vazi / nema problem / nema gajle / nema frka / се сложувам with the
// ш-spelling), and the "Согласен сум со надоместокот" copula between agreement
// and fee noun. Both scripts, typos included.
const FEE_PAY_VOL = '(?:ќе|ke|ще|shte|да|da|може|можам|moze|mozam|би|bi|сакам|sakam)';
// [21:28] transcript: "ke VI dadam 500 den" — the DATIVE clitics (to whom the
// money goes) were missing, so the volitional+give chain failed and fee-sized
// conditional consent fell through to the price-relay lane. All persons:
// reflexive си, dative-2sg ми, dative-plural ни, to-you ви, to-him му.
const FEE_PAY_CLIT = '(?:го|go|ја|ja|ги|gi|си|si|ви|vi|ни|ni|му|mu|ми|mi)';
const FEE_PAY_PLAT = '(?:плат\\w*|плаќ\\w*|plat\\w*|plakj\\w*)';
const FEE_PAY_GIVE = '(?:дадам|дадеме|даде|давам|покриј\\w*|покрив\\w*|подмир\\w*|даам|дааш|dadam|dadi|daam|davam|dade|davame|pokrij\\w*|pokriv\\w*|podmir\\w*)';
// Fee/amount anchor — give/cover verbs must be anchored to one so "ќе дам
// број" (contact collection) can never read as fee consent. Amounts need a
// currency suffix so "ok, stanot e 143000" stays a price ack, not a fee pay.
const FEE_PAY_ANCHOR = '(?:\\d\\s*(?:ден\\w*|den\\w*|евр\\w*|evr\\w*|eur|€|мкд|mkd)|денар\\w*|denar\\w*|евр\\w*|evr\\w*|eur|€|надомест\\w*|nadomest\\w*|посет\\w*|poset\\w*|трошок\\w*|troshok\\w*|такса\\w*|taksa\\w*|цената|cenata|плаќањ\\w*|plakjanj\\w*|plakanj\\w*)';
const FEE_PAY_OPENERS = '(?:добро|dobro|ok(?:ay)?|во\\s+ред|vo\\s+red|важи|vazi|vezi|договорено|dogovoreno|сум\\s+согласен|sum\\s+soglasen|согласна\\s+сум|soglasna\\s+sum|се\\s+сложувам|se\\s+slozuvam|se\\s+složuvam|se\\s+slozhuvam|сложувам\\s+се|slozuvam\\s+se|се\\s+согласувам|se\\s+soglasuvam|нема\\s+проблем|nema\\s+problem|нема\\s+гајле|nema\\s+gajle|нема\\s+фрка|nema\\s+frka|прифаќам|прифак|prifakjam|prihakam|прифатив|prihatam|prihvatam)';
const FEE_PAY_CONN = '(?:\\s+' + FEE_PAY_CLIT + '|\\s+да|\\s+da)*';
const FEE_PAY_VOL_PLAT_RE = new RegExp(FEE_PAY_VOL + FEE_PAY_CONN + '\\s+' + FEE_PAY_PLAT, 'iu');
const FEE_PAY_VOL_GIVE_RE = new RegExp(FEE_PAY_VOL + FEE_PAY_CONN + '\\s+' + FEE_PAY_GIVE + '[^.!?\\n]{0,40}' + FEE_PAY_ANCHOR, 'iu');
const FEE_PAY_OPENER_RE = new RegExp(FEE_PAY_OPENERS + '[^.!?\\n]{0,40}(?:' + FEE_PAY_PLAT + '|' + FEE_PAY_GIVE + '|' + FEE_PAY_ANCHOR + ')', 'iu');

// [21:28] Conditional acceptance: "AKO VI SE TAKVI USLOVITE", "ako e taka,
// vredi", "ako uslovite se takvi" — the client accepts the fee CONDITIONED on
// facts only the owner can confirm (availability, terms). The condition does
// NOT retract the acceptance; closing-state flow treats it as FEE_AGREED
// (contact collection → owner ping-pong), never as a price negotiation.
// Requires the conditional marker ако/ako + an acceptance referent (услови/
// uslovi, такви/таква/такво, важи, во ред, договор…). A bare "ako e dostapen"
// (availability probe, no acceptance word) does NOT fire — the fee-sized
// consent arm handles that shape via detectFeePaymentAgreement.
const CONDITIONAL_ACCEPT_RE = new RegExp(
  '(?:^|[^\\p{L}\\p{N}])(?:ako|ако)(?![\\p{L}\\p{N}])[^.!?\\n]{0,40}' +
  '(?:uslov\\w*|услов\\w*|takv[аои]\\w*|такв\\w*|vazi|важи|vo\\s+red|во\\s+red' +
  '|dogovor\\w*|договор\\w*|se\\s+soglasuvam|се\\s+согласувам|se\\s+slozuvam|се\\s+сложувам)',
  'iu');

/** True when the client conditionally ACCEPTS (closing fee context). */
export function detectConditionalFeeAccept(text: string): boolean {
  return CONDITIONAL_ACCEPT_RE.test(text);
}

// Questions and negations are never consent: "dali mora da platam?" and
// "zosto da platam 500 denari?" belong to fee.why; "ne sakam da platam" is a
// refusal. Guarded before any volitional match can fire.
// (the [22:2x] follow-up: "prihakam" covered only the h-spelling — Latin
// "prifakjam" (f+jam) slipped the neg guard and "ne prifakjam nadomestok"
// read as CONSENT. Stem-family arms cover every spelling.)
// The negation is EITHER the plain не/ne particle OR the negated FUTURE
// auxiliary (нема да / nema da, every person suffix). Without the auxiliary
// arm "NEMA DA PLATAM" slipped the guard, matched the POSITIVE standalone-
// payment arm, and the refusal ran as consent (the rent-ladder probe).
// Dialect negators ride the SAME class (the NEKJAM family): "неќам/нејќам" is
// "не сакам" in everyday speech, and "NEKJAM DA PLATAM" used to slip the guard
// and match the POSITIVE standalone-payment arm — a refusal ran as consent.
// Latin prefixes cover the raw-text callers (detectNegatedFeePay); the Cyrillic
// read covers normalizeMc output, which maps "nekjam" → "неќам".
const FEE_PAY_NEG_L = '(?:ne|не)(?![\\p{L}])|' + NEGATED_FUTURE_L
  + '|(?:nekj|nejkj)[a-z]*|(?:неќ|нејќ|некј)[\\p{L}]*';
const FEE_PAY_NEG_RE = new RegExp(
  '(?:^|[^\\p{L}])(?:' + FEE_PAY_NEG_L + ')[^.!?\\n]{0,40}(?:plat\\w*|plakj\\w*|плаќ\\w*|плат\\w*|sakam\\w*|сакам\\w*|dadam|дадам|prihak\\w*|prifak\\w*|прифаќ\\w*|прифак\\w*)', 'iu');

/** Negated PAY/ACCEPT statement — "ne sakam da plakjam za otvaranje na stan",
 *  "ne prifakjam nadomestok" — the REFUSAL family even WITHOUT an agreement
 *  stem (the [09:1x] V16K11 capture read it as REJECTED and dumped property
 *  cards at a fee refusal). Callers gate on the fee context (closing).
 *  GUARD: a bare "не сакам" (no payment object anywhere) is the SOFT-REFUSAL
 *  family — the sakam arm alone must not eat it. */
export function detectNegatedFeePay(text: string): boolean {
  if (!FEE_PAY_NEG_RE.test(text)) return false;
  if (/(?:плат|plakj|plat|плаќ|дадад|дадам|dadam|прифа[ќк]|prifak|prihak|надомест|nadomest|посет|poset|такс|taks|пар[аие]|par[aei])/iu.test(text)) return true;
  // No fee object: only a VERB within reach of the negation makes it a pay
  // statement ("ne sakam da platam"); "ne sakam" alone does not.
  return /(?:^|[^\p{L}])(?:ne|не)(?![\p{L}])[^.!?\n]{0,24}(?:plat\w*|plakj\w*|плаќ\w*|плат\w*)/iu.test(text);
}

// «STOM TAKA RABOTITE DOGOVORI TOA E TOA» — the [19:34] capture. The client
// CONCEDED the practice and ordered the arrangement in one breath ("since
// that's how you work — arrange it, that's it"); the classifier read it as
// FEE_WHY and served a FOURTH explanation to a client who had just said yes.
// Two grammar families, script-agnostic after folding:
//   • a concession clause (штом/кога така работите) that goes on to name the
//     arrangement — договори/договорете, or the closing «тоа е тоа»;
//   • an agreeing opener followed by the arranging imperative («ок, договори»,
//     «ајде договорете»), a bare imperative on the deal itself («договори
//     тоа», «договори го», «договори се»), or a future agreement («ке се
//     договориме»).
// A VISIT COMMAND IS NOT IN THIS FAMILY: «DOGOVORI MI DA GO VIDAM 70» carries
// a viewing action and stays with detectVisitInterest, which owns the
// fee-first ordering (disclosure, then contact collection).
const FEE_CONSENT_ARRANGE_RE = new RegExp(
  [
    '(?:штом|stom|кога|koga|pa\\s+штом|pa\\s+stom)\\s+(?:така|taka)'
      + '[^\\n?]{0,60}(?:договор|dogovor|тоа\\s+е\\s+тоа|toa\\s+e\\s+toa)',
    '(?:^|[^\\p{L}])(?:ок|ok|океј|okej|добро|dobro|ајде|ajde|важи|vazi|во\\s+ред|vo\\s+red)'
      + '\\s*,?\\s*(?:договор(?:и|ете|име|ено)?|dogovor(?:i|ite|ime|eno)?)(?=$|[^\\p{L}])',
  ].join('|'),
  'iu',
);

// THE ARRANGE VERB IS NOT A CONTRACT NOUN. «договори/dogovori» is the
// imperative "arrange it"; the noun «договор» (contract) is what a documents
// question is built on, and the two share a spelling — «DOGOVORI TOA E TOA»
// therefore matched the documents lane and the client who had just agreed to
// the fee got a lecture about ID papers and pre-contracts. The verb is
// identified by its OBJECT (a dative clitic ми/ни/му, the deal pronoun
// тоа/го/се) or by a form with no noun reading at all (договорено,
// договоривме, договориме, ќе се договориме). Context decides, never the
// bare stem.
const ARRANGE_VERB_RE = new RegExp(
  [
    '(?:^|[^\\p{L}])(?:договори|договорете|договорите|dogovori|dogovorete|dogovorite)'
      + '\\s+(?:ми|mi|ни|ni|му|mu|тоа|toa|го|go|се|se)(?=$|[^\\p{L}])',
    '(?:^|[^\\p{L}])(?:договорено|договоривме|договориме|dogovoreno|dogovorivme|dogovorime)(?=$|[^\\p{L}])',
    '(?:ке|ke)\\s+(?:се|se)\\s+(?:договориме|dogovorime)',
  ].join('|'),
  'iu',
);

// A viewing object turns an arranging imperative into a VISIT COMMAND — the
// lane that must disclose the fee first (see detectFeePaymentAgreement).
const VISIT_COMMAND_OBJECT_RE =
  /(?:да\s+го\s+вид|da\s+go\s+vid|да\s+ја\s+вид|da\s+ja\s+vid|да\s+посет|da\s+poset|посета|poseta|посетиме|posetime|разгледув|razgleduv|(?:^|[^\p{L}])(?:договори|договорете|dogovori|dogovorete)\s+(?:ми|ни|mi|ni)(?=$|[^\p{L}]))/iu;

export const detectFeePaymentAgreement = memoByText(detectFeePaymentAgreementImpl);
function detectFeePaymentAgreementImpl(text: string): boolean {
  // A NEGATED agreement phrase is the OPPOSITE of consent. "не ви е во ред, пари
  // за посета земате зошто" (a nag) contains "во ред" and the token scan below
  // read it as the yes — in the fee context that is the rent-capture class of
  // bug: a resisting client pushed straight into contact collection. The
  // agreement detector already consults detectNegatedAgreement; the FEE
  // agreement must too, or detectFeeNag's first guard ("consent is never
  // resistance") silently swallows every negated-red nag.
  if (detectNegatedAgreement(text)) return false;
  // «А БЕ АЈДЕ» IS A SNEER, NOT A GO-AHEAD (the [15:39] burst): the concessive
  // «ајде» read as consent while the sentence went on to price the door-opening
  // at 5 евра and accuse her of getting rich by showing flats. A message
  // opened with «а бе»/«a be» is resisting, whatever follows.
  if (/(?:^|[^\p{L}])а\s+бе(?:$|[^\p{L}])|(?:^|[^\p{L}])a\s+be(?:$|[^\p{L}])/iu.test(text)) return false;
  if (/(?:^|[^\p{L}])dali(?:$|[^\p{L}])/iu.test(text)
      // The question gap may cross sentence punctuation: "KAKO TOA ? DA PLATAM
      // ZA POSETA ?" is a HOW-QUESTION even though a "?" splits the clause —
      // typing a space before "?" must not turn resistance into consent.
      || /(?:zosto|zashto|зошто|зашто|kolku|колку|kako|како)[^.\n]{0,40}(?:плат|plat|плаќ|plakj|дад|dad)/iu.test(text)
      || FEE_PAY_NEG_RE.test(text)) return false;
  // [22:21] Amountless pay-for-viewing is the fee QUESTION ("DA PLATAM ZA
  // VLEZ ?", "da platam za gledanje?") — the explanation lane owns it, never
  // silent consent. An amount present ("ke platam 500 den za poseta") means
  // the client committed — consent stands. ("…za da go vidam" from the
  // [21:28] consent flow is NOT a viewing noun — видам never matches.)
  if (!/\d/.test(text)
    && new RegExp('(?:плат|plat|плаќ|plakj)\\p{L}*\\s+(?:за|za)\\s+' + VIEWING_NOUN_SRC, 'iu').test(text)) return false;
  return (
    // volitional + pay verb ("ќе платам", "ke platime", "ok ke si platem 10 eura")
    FEE_PAY_VOL_PLAT_RE.test(text)
    // volitional + give/cover/settle verb, anchored to a fee/amount noun
    // ("ќе дадам 500 денари", "ke pokrijam troshokot", "ke go podmiram nadomestokot")
    || FEE_PAY_VOL_GIVE_RE.test(text)
    // consent opener, then within one sentence a pay verb or fee anchor
    // ("Vazi, ke si go podmiram nadomestokot", "Nema gajle, ke dadam 500 denari",
    //  "Добро, се сложувам за 500 денари")
    || FEE_PAY_OPENER_RE.test(text)
    // standalone first-person payment verbs, singular and plural
    || /(?:^|[\s,.;:!?])(?:платам|платиме|плаќам|плаќаме|platam|platime|plakjam|plakjame|plattam)(?:$|[\s,.;:!?])/iu.test(text)
    // agreement word + fee noun, with optional copula/filler between
    // ("Согласен сум со надоместокот", "soglasen sum so cenata")
    || /(?:согласен|soglasen|согласна|soglasna|согласувам|soglasuvam|сложувам|slozuvam|složuvam|slozhuvam)(?:\s+(?:сум|sum|сме|sme))?\s+(?:(?:со|so|за|za)\s+)?(?:цената|cenata|цена|cena|надоместокот|nadomestokot|надоместот|nadomestot|надомест|nadomest|посетата|posetata|посета|poseta)/iu.test(text)
    // "договорено" / "dogovoreno" — deal/agreement (standalone)
    || /^(?:договорено|dogovoreno|договор|dogovor|договоривме|dogovorivme)$/iu.test(text)
    // "во ред со цената" / "ok so cenata"
    || /(?:во\s*ред|vo\s+red|ok|okej)\s+(?:(?:со|so)\s+)?(?:цената|cenata|цена|cena|надоместокот|nadomestokot|надоместот|nadomestot|надомест|nadomest|посетата|posetata|посета|poseta)/iu.test(text)
    // the concessive yes — «штом така работите, договори тоа е тоа»
    || FEE_CONSENT_ARRANGE_RE.test(text)
    // the bare arranging imperative — «договори тоа», «договори го», «ќе се
    // договориме» — but NOT when it orders a VIEWING («договори ми да го видам
    // 70», «договори ми посета»): that is the visit command, which owns its own
    // fee-first ordering (disclosure, then contact collection).
    || (ARRANGE_VERB_RE.test(text) && !VISIT_COMMAND_OBJECT_RE.test(text))
  );
}
// Investment / market opinion — the client expresses doubt or opinion about
// property investment ("не знам дали е паметно да се инвестира", "цените
// се превисоки"). These are NOT agreements, NOT fee questions, NOT
// rejections — they are off-topic digressions that the LLM handles best.
// In closing state with ownerContactPending, these must NOT trigger the
// fee disclosure path.
const INVESTMENT_OPINION_RE = /(?:не\s*знам\s+дали|neznam\s+dali|незнам\s+дали)[^.!?\n]{0,40}(?:паметно|разумно|исплат|вреди|вреди|инвестира|купи|купувам)|(?:цените|цена|ceni|cena)[^.!?\n]{0,30}(?:превисок[иае]|висок[иае]|скап[иаео]|previsok[iae]|visok[iae]|skap[iae]| padna|опаѓаат|опаѓа)|(?:превисок[иае]|висок[иае]|скап[иаео]|skap[iae]|previsok[iae]|visok[iae])[^.!?\n]{0,30}(?:цените|цена|ceni|cena)|(?:инвестира|инвестиција|инвестирање|investira|investicij|investiranje|вложу|vlozu)[^.!?\n]{0,30}(?:р[аа]змисл|размислув|pakuvam|risks?|nevkl|е\s+ризичн|е\s+risik|е\s+скапо)|(?:е\s+паметно|e\s+pametno|е\s+разумно|e\s+razumno)[^.!?\n]{0,20}(?:да\s+купи|да\s+инвестира|da\s+kupi|da\s+investira)|(?:скапо|skapo|скапи|skapi)[^.!?\n]{0,20}(?:богами|богами|vauf|вау|бре|brate|bro|брате|jeez|џејз|бомба|бомб)|(?:цените?|цена|ceni|cena|ценови)[^.!?\n]{0,30}(?:отидоа|отиде|одат|отишле|отиде|отидов|otidoa|otishe|otisle|odat)[^.!?\n]{0,20}(?:без\s+трага|без\s+траги|без\s+след|во\s+бес\s*трага|в\s+бестрага|vo\s+bestraga|bestraga)/iu;

// Verb-carried complaint (09:41): "MNOGU SE POSKAPEA STANOVIVE" — the
// sentiment rides the VERB, no цена noun present, so the noun families above
// never match. Hardening sweep (27/31 gaps): the family now covers the
// METAPHORS clients actually use — prices jumped (скокнаа/skoknaa), hit the
// roof (удрија во плафон/во облаци), crossed every line (поминаа сите
// граници), became too expensive (прескапи). Written in ONE script and
// checked via matchesBoth, so Latin input folds automatically. The neuter
// поскапо/poskapo ("A NESTO POSKAPO DO 1000 EVRA") stays a BUDGET REFINEMENT,
// not a complaint — excluded, the stuck.test regression pins that funnel path.
const INVESTMENT_VERB_RE = /(?:поскапеа|поскапе|поскапоа|скокн(?:е|а|оа)|удрија[^.!?]{0,20}(?:плафон|облаци|небо|воздух)|помин(?:аа|уа|а|у)\s+(?:сите\s+)?границ|прескап(?:и|о|ен)|одлет[ао]|лет[ао][^.!?\n]{0,12}воздух|отид[ео][^.!?\n]{0,12}(?:јабан|облаци|небо|воздух)|(?:полуд|полуџ)[^.!?\n]{0,12}цен)/iu;

/** True when the client expresses an investment/market opinion. */
export function detectInvestmentOpinion(text: string): boolean {
  // A REQUEST FOR PRICIER STOCK IS NOT A MARKET OPINION (the replay of the #7
  // field line): «MALCE POSKAPI DAJ MI AMA NORMALNI» — «malce» (a little) plus a
  // give/show imperative («daj mi», «pokazi mi») asks for a pricier unit. The
  // poskap- verb there is the ask's object, not the client judging the market,
  // so it must not read as investment.opinion. A market complaint («MNOGU SE
  // POSKAPEA STANOVIVE») has no give-me imperative and stays opinion.
  if (/(?<![\p{L}])(?:malce|малку|малце|samo\s+malku)(?![\p{L}])[^.!?\n]{0,30}(?<![\p{L}])(?:daj|дај|pokazi|покажи)(?![\p{L}])/iu.test(text)
    || /(?<![\p{L}])(?:daj|дај|pokazi|покажи)(?![\p{L}])[^.!?\n]{0,30}(?<![\p{L}])(?:malce|малку|малце)(?![\p{L}])/iu.test(text)) {
    return false;
  }
  if (matchesBoth(INVESTMENT_OPINION_RE, text) || matchesBoth(INVESTMENT_VERB_RE, text)) return true;
  // Prefix floor for the поскап family typos ("poskapeja", "poskapie" — the
  // 5-letter fuzzy floor can't reach these): any folded word starting поскап
  // EXCEPT the neuter поскапо (the budget-refinement word, excluded by the
  // stuck.test regression pin).
  // A BUDGET FLOOR IS NOT A MARKET OPINION (the [01:50] field capture):
  // «ПОСКАПИ ОД 180000 СО ДВЕ СПАЛНИ» is a search — the comparative names the
  // MONEY he wants to spend, not the market he is judging. The typo floor below
  // covered the verb typos («поскапеја», «поскапие») but its prefix shape also
  // swallowed the plain comparative, so the client got «пазарот диктира високи
  // стандарди» instead of a list. A floor marker with an amount, or a criterion
  // after the comparative, is the search side.
  if (detectPriceFloor(text) !== undefined) return false;
  if (/(?<![\p{L}])(?:поскап\p{L}*)\s+(?:со|so)\s+\d/iu.test(normalizeMc(text))) return false;
  const folded = normalizeMc(text);
  // The FLOOR is the typo family only: two or more letters past «поскап»
  // («поскапеја», «поскапие»). The plain adjective «поскапи/поскапо» is the
  // comparative the price lanes own.
  return /(?<![\p{L}])поскап\p{L}{2,}/iu.test(folded);
}

// The client makes a CONVERSATIONAL REMARK about the property — a compliment
// or observation ("dobra lokacija ima", "убаво место", "големо е", "ми се
// допаѓа распоредот"). The 22:05 bug: the remark was swallowed by the
// availability false-match; after that fix it fell into the closing fee-gate
// (or the LLM's INTERESTED misread) — both funnel-jumps, neither an answer.
// A remark must be ANSWERED conversationally by the real brain, not treated
// as visit interest. Boundary-guarded stems: "ima" must never fire inside
// another word (the lokaciJA class of bugs).
// NOTE: "ми се допаѓа / mi se dopagja" is deliberately NOT here — it is the
// funnel's INTEREST trigger ("mi se dopagja stanot 89" = property.liked, with
// an EB). Only object-specific compliments about the location/size/light are
// remarks; a bare "mi se dopagja X" stays interest so the fee flow keeps working.
const REMARK_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])' +
  '(?:добр[аоие]\\s+локациј[ао]|dobr[aeio]\\s+lokacij[aei]|локацијата\\s+е\\s+добра|lokacijata\\s+e\\s+dobra'
  + '|убаво\\s+(?:место|станче|стан)|ubavo\\s+(?:mesto|stanche|stan)'
  + '|големо\\s+е|golemo\\s+e|широко\\s+е|svetlo\\s+е|светло\\s+е'
  + '|добро\\s+е\\s+тоа|dobro\\s+e\\s+toa)',
  'iu',
);

/**
 * True when the message is a conversational remark/compliment about the
 * property under discussion — answer it like a human would, never jump the
 * funnel (no fee, no visit scheduling) and never treat it as availability.
 */
export function detectRemark(text: string): boolean {
  return matchesBoth(REMARK_RE, text);
}

// PROPERTY-STOCK OPINION — a client's declarative GOOD or BAD comment about the
// agency's offers/properties as a group ("GI GLEDAV VASITE PONUDI … IMATE
// INTERESNI PONUDI", "VASITE PONUDI SE LOSI", "YOUR OFFERS ARE INTERESTING").
// This is a conversational remark about the portfolio, not a search, not a
// choice of one flat and never fee resistance. The fee-nag grammar used to
// read «ВАСИТЕ» as the universal quantifier «СИТЕ» beside the viewing verb
// «гледав», so the [19:21] comment was answered with a fee rationale. The
// structural check runs FIRST (cheap, both scripts); the question/request/
// money/fee vetoes run only on a structural candidate so the hot path stays
// free for ordinary funnel traffic.
const OPINION_POSS_PRE_TOKEN = '(?<![\\p{L}\\p{N}])(?:ваш\\p{L}*|вас\\p{L}*|тво\\p{L}*)(?![\\p{L}\\p{N}])';
const OPINION_POSS_POST_TOKEN = '(?<![\\p{L}\\p{N}])(?:ваш\\p{L}*|вас\\p{L}*|тво\\p{L}*|ви)(?![\\p{L}\\p{N}])';
const OPINION_NOUN = '(?<![\\p{L}\\p{N}])(?:понуд\\p{L}*|недви[жз]н\\p{L}*|некретнин\\p{L}*|стан(?:от|а|и|ите|че|чето|ови|овите)?|куќ\\p{L}*|кук(?:а|ата|и|ите|иве|ичка)?|апартман\\p{L}*|гараж\\p{L}*|дуплекс\\p{L}*|локал(?:от|и|ите|иве|а)?|плац\\p{L}*|вил(?:а|ата|и|ите|иве)?|простор\\p{L}*|објект\\p{L}*|имот(?:от|и|ите|иве)?|гарсоњер\\p{L}*)(?![\\p{L}\\p{N}])';
const OPINION_EVAL = '(?<![\\p{L}\\p{N}])(?:интерес\\p{L}*|убав\\p{L}*|преубав\\p{L}*|добр\\p{L}*|одли[чц]н\\p{L}*|прекрасн\\p{L}*|привле[чц]н\\p{L}*|пријатн\\p{L}*|занимлив\\p{L}*|посебн\\p{L}*|уникатн\\p{L}*|единствен\\p{L}*|солидн\\p{L}*|ло[шс]\\p{L}*|слаб\\p{L}*|безвезн\\p{L}*|ру[жз]н\\p{L}*|грозн\\p{L}*|никакв\\p{L}*|незадоволувачк\\p{L}*|разочарувачк\\p{L}*|супер)(?![\\p{L}\\p{N}])';
const CYR_PROPERTY_OPINION_RE = new RegExp(
  `(?:${OPINION_POSS_PRE_TOKEN}(?:\\s+[\\p{L}\\p{N}]+){0,2}\\s+${OPINION_NOUN}(?:\\s+[\\p{L}\\p{N}]+){0,5}\\s+${OPINION_EVAL})`
  + `|(?:${OPINION_POSS_PRE_TOKEN}(?:\\s+[\\p{L}\\p{N}]+){0,2}\\s+${OPINION_EVAL}(?:\\s+[\\p{L}\\p{N}]+){0,1}\\s+${OPINION_NOUN})`
  + `|(?:(?:имате|имаме|имаат|имавте|имавме|има|имаше)(?:\\s+[\\p{L}\\p{N}]+){0,2}\\s+${OPINION_EVAL}(?:\\s+[\\p{L}\\p{N}]+){0,1}\\s+${OPINION_NOUN})`
  + `|(?:${OPINION_EVAL}(?:\\s+[\\p{L}\\p{N}]+){0,2}\\s+${OPINION_NOUN}(?:\\s+[\\p{L}\\p{N}]+){0,2}\\s+(?:имате|имаме|имаат|имавте|имавме|има))`
  + `|(?:${OPINION_NOUN}\\s+${OPINION_POSS_POST_TOKEN}(?:\\s+[\\p{L}\\p{N}]+){0,4}\\s+${OPINION_EVAL})`
  + `|(?:(?:не\\s+)?ми\\s+се\\s+(?:допа[ѓг]а|сви[ѓг]а)\\p{L}*(?:\\s+[\\p{L}\\p{N}]+){0,2}\\s+${OPINION_POSS_PRE_TOKEN}\\s+${OPINION_NOUN})`
  + `|(?:${OPINION_POSS_PRE_TOKEN}\\s+${OPINION_NOUN}(?:\\s+[\\p{L}\\p{N}]+){0,5}\\s+(?:не\\s+)?ми\\s+се\\s+(?:допа[ѓг]а|сви[ѓг]а)\\p{L}*)`,
  'iu',
);
const EN_OPINION_NOUN = '(?:offers?|properties|property|listings?|flats?|apartments?|houses?|homes?|places?|spaces?|portfolio)';
const EN_OPINION_EVAL = '(?:interesting|nice|good|great|beautiful|lovely|attractive|unique|special|solid|excellent|amazing|bad|poor|weak|ugly|terrible|awful|boring)';
const EN_PROPERTY_OPINION_RE = new RegExp(
  `(?:\\byour\\s+(?:[a-z]+\\s+){0,2}${EN_OPINION_NOUN}\\b(?:\\s+[a-z]+){0,5}\\s+${EN_OPINION_EVAL}\\b)`
  + `|(?:\\byou\\s+(?:have|ve\\s+got|got)\\s+(?:[a-z]+\\s+){0,2}${EN_OPINION_EVAL}\\s+(?:[a-z]+\\s+){0,2}${EN_OPINION_NOUN}\\b)`
  + `|(?:\\b(?:i\\s+like|i\\s+love|we\\s+like)\\s+your\\s+(?:[a-z]+\\s+){0,2}${EN_OPINION_NOUN}\\b)`
  + `|(?:\\b(?:do\\s+not|don't|dont)\\s+like\\s+your\\s+(?:[a-z]+\\s+){0,2}${EN_OPINION_NOUN}\\b)`
  + `|(?:\\b${EN_OPINION_EVAL}\\s+(?:[a-z]+\\s+){0,2}${EN_OPINION_NOUN}\\s+you\\s+have\\b)`,
  'iu',
);
const OPINION_QUESTION_RE = /(?<![\p{L}\p{N}])(?:дали|што|кои|кој|која|кое|како|каков|каква|какви|колку|каде|кај|кога|зошто|зашто|имате\s+ли|има\s+ли|може\s+ли)(?![\p{L}\p{N}])/iu;
const OPINION_REQUEST_RE = /(?<![\p{L}\p{N}])(?:сакам|сакаме|сакате|барам|бараме|треба|покажи|покажете|дај|дајте|видиме|видете|изберете|испрати|прати|најди|барај)(?![\p{L}\p{N}])/iu;
const OPINION_MONEY_RE = /(?<![\p{L}\p{N}])(?:цена|цени|цената|цените|евра|евро|еур|денар|денари|мкд|надомест|такс|такси|провизи|комиси|посет\p{L}*|разгледува\p{L}*|плат\p{L}*|плаќ\p{L}*|наплат\p{L}*|наплаќ\p{L}*|скап\p{L}*|евтин\p{L}*|буџет|кириј\p{L}*|кирија\p{L}*|куп\p{L}*|прода\p{L}*|изнајм\p{L}*)(?![\p{L}\p{N}])/iu;
const EN_OPINION_QUESTION_RE = /\b(?:do\s+you\s+have|are\s+there|is\s+there|any|which|what|where|when|how\s+much|how\s+many|i\s+want|i\s+need|i\s+am\s+looking|i'm\s+looking|looking\s+for|show\s+me|send\s+me|can\s+you\s+show|give\s+me|do\s+you\s+sell)\b/iu;
const EN_OPINION_MONEY_RE = /\b(?:price|prices|cost|expensive|cheap|fee|fees|commission|visit|visits|viewing|euro|euros|denars?|budget|payment|pay|rent|buy|sale)\b/iu;

function detectPropertyOpinionImpl(text: string): boolean {
  const flat = text.replace(/\n+/g, ' ').trim();
  if (!flat || /\?/.test(flat) || /\d/.test(flat)) return false;
  const cyr = normalizeMc(flat);
  // A PAST-TENSE have-verb is a client recalling a listing he saw, not a
  // remark about the current stock: «ИМАВТЕ И ЕДЕН ИНТЕРЕСЕН СТАН ВО МАЏАР
  // МААЛО» is the 09:14 area-criterion recall, never an opinion.
  if (INV_PAST_RECALL_RE.test(cyr) || INV_PAST_RECALL_RE.test(flat)) return false;
  if (!CYR_PROPERTY_OPINION_RE.test(cyr) && !EN_PROPERTY_OPINION_RE.test(flat)) return false;
  if (OPINION_QUESTION_RE.test(cyr) || OPINION_REQUEST_RE.test(cyr) || OPINION_MONEY_RE.test(cyr)) return false;
  if (EN_OPINION_QUESTION_RE.test(flat) || EN_OPINION_MONEY_RE.test(flat)) return false;
  if (detectBudget(flat) || detectPriceAsk(flat) || detectPriceEval(flat) !== undefined
    || detectNegotiate(flat) || detectCheaperSearch(flat) || detectService(flat) !== undefined
    || detectBothServices(flat) || detectInvestmentOpinion(flat)) return false;
  if (isFeeTraffic(flat) || detectFeeNag(flat, { feeContext: false }) || detectFeeWhy(flat)
    || detectFeeComplaint(flat) || detectFeeSurprise(flat) || detectFeeChargePushback(flat)
    || detectFeePaymentAgreement(flat) || detectProvisionAsk(flat) || detectProvisionWho(flat)
    || detectProvisionResistance(flat) || detectFeeUniversalClaim(flat)) return false;
  return true;
}

/** True for a general good/bad remark about the agency's property stock. */
export const detectPropertyOpinion = memoByText(detectPropertyOpinionImpl);

// --- Exhausted follow-up detector -----------------------------------------------
// When the bot just said "we exhausted all options in X" and the client asks
// about rent/buy/availability in that area ("skapa kirija ima za toj reon",
// "kirija e skupa", "ima kirija za vodno"), they are questioning the market —
// same intent as an investment opinion.  This detector is ONLY meant to fire
// in the exhausted context (areaExhausted=true).
// Simple keyword match — the context guard (areaExhausted) does the heavy
// lifting, so we just need to detect rent/buy service keywords in the text.
const EXHAUSTED_FOLLOWUP_RE = /(?:kirija|кирија|кириja|киријата|kirijata|rent|kupuvam|kupuvaњe|kupuvanje|kupi|buy|купи|купување|купување|изнајмув|изнajмув|најм)/iu;

/** True when the client asks about service/availability after exhausted state. */
export function detectExhaustedFollowUp(text: string): boolean {
  // A VISIT COMMAND IS NOT A MARKET COMMENT (the [19:26] capture): «OVOJ ZA 350
  // EVRA KIRIJA BI GO VIDEL» names its segment — «kirija» — so this detector
  // fired, and every visit gate that vetoes on it skipped the turn. The named
  // rental was answered with «нема гарсоњери до 350» and the flat the client
  // asked to see never became the subject. He is asking to SEE a flat, not
  // commenting on the market: the visit wins.
  if (detectVisitInterest(text)) return false;
  return matchesBoth(EXHAUSTED_FOLLOWUP_RE, text) || extFires('exhausted', text);
}

// A message that expresses a genuine QUESTION needing the LLM's semantic
// processing — NOT a remembered-property description, NOT a service intent,
// but a conceptual inquiry (investment opinions, price explanations,
// comparisons, feature questions, fee debates, neighborhood advice, etc.).
//
// The interceptor chain runs these checks BEFORE the FSM classifier, so any
// question that triggers a false-positive deterministic interceptor (e.g.
// "стан во скопје" inside an investment question) would never reach the LLM.
// This consolidated gate is used by ALL early-return interceptors: when true,
// the message skips the deterministic interceptors and falls through to the
// classifier + LLM responder, which has the full conversation context.
//
// Each individual detector is still used in its proper routing context — this
// is an OR-union for the gate only, NOT a replacement for targeted checks.
export function isGenuineQuestion(text: string): boolean {
  return detectInvestmentOpinion(text)
    || detectComparison(text)
    || detectFeatureAsk(text)
    || detectNeighborhoodAsk(text)
    || detectMortgageAsk(text)
    || detectDocumentsAsk(text)
    || detectProvisionAsk(text)
    || detectProvisionWho(text)
    || detectPriceAsk(text)
    || detectSchedulingFlex(text)
    || detectFeeWhy(text)
    || detectFeeComplaint(text)
    // NOTE: detectLocationNag excluded — it has its own LOCATION_NAG interceptor
    // in inbound.ts that shows nearby landmarks deterministically. Including it
    // here would cause skipInterceptors to block the handler (self-blocking bug).
    || detectDrugAlternative(text)
    || detectSuggestAlternatives(text)
    || detectExhaustedFollowUp(text)
    || detectFeePaymentAgreement(text)
    || detectApartmentNeed(text)
    || detectPriceReference(text);
}

// Minimal name+phone intake for the LLM-down path (contact_collection).
const NAME_STOPWORDS = new Set(['моето', 'мое', 'име', 'јас', 'сум', 'се', 'викам',
  'нарекувам', 'тел', 'телефон', 'телефонот', 'број', 'бројот', 'контакт', 'контактниот',
  'ми', 'е', 'и', 'на', 'со', 'ве', 'го', 'ги', 'за', 'ова', 'оваа',
  'evt', 'tel', 'phone', 'broj', 'kontakt', 'moeto', 'ime', 'jas', 'sum', 'vikam',
  'здраво', 'zdravo', 'како', 'kako', 'добар', 'dobar', 'ден', 'den', 'извинете',
  'izvinete', 'ве молам', 've molam', 'посакувам', 'posakuvam', 'господине',
  'gospodine', 'госпоѓа', 'gospogja', 'благодарам', 'blagodaram', 'ова', 'тоа', 'toa',
  // "Горан може на овој број" — function words, never names
  'овој', 'оваа', 'може', 'можам', 'ovoj', 'ovaa', 'moze', 'mozam',
  // "па ти ги напишав" (I already wrote them to you) — must NEVER become a
  // name that overwrites the stored one
  'напишав', 'napisav', 'napishav', 'напишавме', 'напиша',
  // "не знам" (I don't know) — an honest retry, never a name
  'знам', 'znam', 'знаеш', 'znaes']);

// A CLAUSE IS NEVER A NAME (the [02:31] regression). «ako nema lift» — a
// FEATURE CONDITION about the flat — was mined for a person: the builder took
// the first two words not in the filler list, so the appointment carried «Ako
// Nema» and the client was asked for a phone he had never offered; «dali ima
// lift ?» became «Dali Ima». A name answer is a NAME: conditionals, question
// words, the verbs of wanting/needing/availability, and the property/feature
// nouns are not surname material. Deliberately NOT including the fillers the
// intake legitimately carries («moze na ovoj broj» is a phone sentence, and
// «моето име е …» is a name) — those stay in NAME_STOPWORDS and are dropped.
const NAME_SENTENCE_WORDS = new Set([
  // conditionals, question words
  'ako', 'ако', 'dali', 'дали', 'koga', 'кога', 'zosto', 'зошто', 'kolku', 'колку',
  'koj', 'кој', 'koja', 'која', 'koe', 'кое', 'kade', 'каде', 'sto', 'што',
  // wanting / needing / availability verbs
  'nema', 'нема', 'treba', 'треба', 'sakam', 'сакам', 'sakame', 'сакаме',
  'baram', 'барам', 'iznajmuvam', 'изнајмувам', 'kupuvam', 'купувам',
  // property and feature nouns
  'stan', 'стан', 'stanot', 'станот', 'stanovi', 'станови', 'kukja', 'куќа',
  'kukjata', 'куќата', 'garsonjera', 'гарсоњера', 'plac', 'плац', 'deloven',
  'деловен', 'prostor', 'простор', 'nedviznost', 'недвижност', 'lift', 'лифт',
  'parkir', 'паркинг', 'parking', 'greenje', 'греење', 'klima', 'клима',
  'namesten', 'наместен', 'sprat', 'спрат', 'kvadrat', 'квадрат', 'kvadrati',
  'квадрати', 'cena', 'цена', 'evra', 'евра', 'denari', 'денари', 'provizija',
  'провизија', 'poseta', 'посета', 'terasa', 'тераса', 'balkon', 'балкон',
  'podrum', 'подрум', 'garaza', 'гаража',
]);

export function detectContact(text: string): { name?: string; phone?: string } {
  let t = text.trim();
  // 078/914 196, 078 914 196, 078914196, 02 3123 456 — 3 or 4 number groups
  const phoneRe = /(0\d{1,2})[\s/.-]*(\d{2,4})[\s/.-]*(\d{2,4})(?:[\s/.-]*(\d{2,4}))?/;
  const m = t.match(phoneRe);
  let phone: string | undefined;
  if (m) {
    phone = m[0].replace(/[\s/.-]+/g, '');
    t = t.replace(m[0], ' ');
  }
  const tokens = t.split(/[^\p{L}]+/u).map(w => w.toLowerCase()).filter(Boolean);
  // A QUESTION IS A QUESTION, not a contact card: «dali ima lift ?».
  if (/\?/u.test(t)) return { name: undefined, phone };
  // ANY clause word means the message is a SENTENCE, so no name is mined from
  // it — the phone (if any) still counts, and the funnel asks again.
  if (tokens.some(w => NAME_SENTENCE_WORDS.has(w))) return { name: undefined, phone };
  const words = tokens.filter(w => w.length >= 3 && !NAME_STOPWORDS.has(w));
  // A name is 1-2 words; a longer residue is prose, never a person.
  if (words.length > 3) return { name: undefined, phone };
  const name = words.length
    ? words.slice(0, 3).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    : undefined;
  return { name, phone };
}

/**
 * Acceptance rules for the LLM path (parseClassified). The deterministic
 * path builds these fields by construction; the LLM hands back free text, so
 * it must be validated the same way the budget/location fields are — garbage
 * ("кукја пофтина" as a name) must never reach the appointment record.
 */

// A plausible name: 2-60 letters (Cyrillic or Latin), spaces/hyphens/
// apostrophes allowed, digits/punctuation rejected, 1-3 words, at least one
// word CAPITALIZED ("Горан Петровски" ok — real names come back capitalized;
// lowercase sentence garbage like "кукја пофтина евра" is rejected and the
// deterministic detectContact fills the clean capitalized form instead), and
// not purely stopwords.
export function isPlausibleName(name: string): boolean {
  const n = name.trim();
  if (n.length < 2 || n.length > 60) return false;
  if (/[^\p{L}\s'’-]/u.test(n)) return false;
  const words = n.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 3) return false; // names: 1-3 words, never a sentence
  if (!words.some(w => /^\p{Lu}/u.test(w))) return false; // needs a capital letter
  return words.some(w => w.length >= 2 && !NAME_STOPWORDS.has(w.toLowerCase()));
}

// A phone: 7-15 digits after stripping separators (MK mobile 078/914 196 =
// 9 digits, landlines 8-9, +389 international 11-12). Pure garbage like
// "кукја пофтина" has letters -> rejected.
export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/[\s/.-]+/g, '');
  return /^\d{7,15}$/.test(digits);
}

// A visit time: a real time/date reference. Broader than detectVisitTime (a
// full-message matcher): the LLM's visitTime field may be JUST the time
// ("19:00", "17:30") with no surrounding words, so a bare HH:MM is accepted
// too — and a bare HOUR-WORD clock ("6 saat", the split [14:35] message) is
// accepted as well.
export function isValidVisitTime(t: string): boolean {
  if (t.length > 80) return false;
  // ONE CLOCK FAMILY (the [13:17] capture): the validator used to enumerate two
  // shapes (HH:MM and the hour word), so «5IPOL»/«7 и пол»/«5 I 30» passed
  // detectVisitTime and then failed HERE — the client's own time read as
  // "not a time" further down the funnel, and the owner was asked for an hour
  // the client had already given. hasClockHint is the source of truth for
  // "this phrase names a clock", shared with the ask/merge gates.
  if (!VISIT_TIME_RE.test(t) && !hasClockHint(t)) return false;
  // A SENTENCE IS NOT A TERM (the [12:01] live capture): the brain's visitTime
  // field repeated the client's WHOLE message («ДОБРО . ОД ОВИЕ ШТО МИ ГИ
  // ПОКАЖА САКАМ ДА ГИ ВИДАМ 53 , 66 И 88 КОГА БИ МОЖЕЛО Д») and it passed
  // because the sentence merely CONTAINED a clock-ish token. The slot then held
  // prose, and the next turn read it back at the client as «посетата ја
  // договарам за ДОБРО . ОД ОВИЕ …». A field is a TERM when it RESOLVES to a
  // visit instant; a vague phrase («после 5», «попладне», «од 5 негде») and a
  // day-only phrase («во среда») are terms too — the two halves a follow-up
  // completes. Anything else is a sentence and belongs nowhere near a slot.
  if (parseVisitDateTime(t)) return true;
  if (detectVagueTime(t)) return true;
  return hasDayWord(t) && !hasClockHint(t);
}

// Known Skopje neighborhoods — the FALLBACK for location detection. The feed's
// locations() may be empty (feed unreachable/slow, as in the "karpos" loop the
// client hit) or may lack a property in an area the client names ("Гази Баба"
// with no current listing). Either way the area must still be RECOGNIZED so the
// funnel gives the honest no-match / feed-unavailable line instead of re-asking
// the location question forever. Canonical feed spellings are included so a
// fallback hit still matches real properties once the feed is back.
// Exported for the place-template layer (src/llm/placeTemplate.ts): a sentence
// that names a FEED AREA is district-bound and must never become a {place}
// template — same list, one reader each, no second copy to drift.
// ── NEGATED AREAS — one reader for every extractor ──────────────────────────
// A DENIAL NAMES THE AREA IN ORDER TO EXCLUDE IT, and every lane that reads an
// area out of client text has to know that: `detectLocation` (the slot), and
// `areaNamed` in the handler (its literal-name path bypasses this function, so
// it shares `isAreaNegated` instead of growing a second grammar).
//
// Two families:
//   • the WANT-VERB form — «ama ne sakam karpos 3 i aerodrom, samo centar»
//     (the #1/#2 replay);
//   • the PREPOSITIONAL form — «не во Скопје Север», «не ми е во Чаир»,
//     «не беше во Водно» (the #1 field capture of 2026-11-12, where the client
//     was CORRECTING the bot and the denial became the search's district).
// A span STOPS at punctuation and at a reversal word (ама/но/туку/samo…), so
// «не во Скопје Север, ама во Центар» excludes only the first.
const AREA_NEG_AUX = '(?:ми|ти|му|ме|е|сум|сме|сте|беше|бев|бил|била|sum|sme|ste|si|e|mi|ti|mu|me|bese|bev|bil|bila|nije|није)';
const AREA_NEG_PREP = '(?:во|vo|в|на|na|кај|kaj|кон|kon|низ|niz)';
const AREA_NEG_REVERSAL = 'ама|но|туку|само|samo|ama|no|tuku|ali';

/** The spans of `text` that only exist to EXCLUDE an area. */
export function negatedAreaSpans(text: string): string[] {
  return [
    ...text.matchAll(/(?<![\p{L}])(?:не|ne)\s+(?:сакам|sakam|сакаме|sakame|сакав|сакаат|ne\s+treba|не\s+треба|не\s+ми\s+одговара)[^,]*?(?=,|\s+(?:само|samo)(?![\p{L}])|$)/giu),
    ...text.matchAll(new RegExp(
      `(?<![\\p{L}])(?:не|ne|ниту|nitu)(?:\\s+${AREA_NEG_AUX}){0,2}\\s+${AREA_NEG_PREP}\\s+[^,.;!?]*?(?=,|\\.|;|!|\\?|\\s+(?:${AREA_NEG_REVERSAL})(?![\\p{L}])|$)`,
      'giu',
    )),
  ].map(m => m[0]);
}

/** Is this area named only to be ruled out? */
export function isAreaNegated(text: string, loc: string): boolean {
  return negatedAreaSpans(text).some(span => locMatches(span, loc));
}

export const KNOWN_NEIGHBORHOODS = [
  'Центар', 'Центар (населба)', 'Карпош', 'Карпош III',
  'Аеродром', 'Кисела Вода', 'Капиштец', 'Чаир', 'Тафталиџе', 'Маџари',
  'Влае', 'Ново Лисиче', 'Лисиче', 'Водно', 'Козле',
  'Дебар Маало', 'Гази Баба', 'Бутел', 'Илинден', 'Сарај', 'Ѓорче Петров',
  'Автокоманда', 'Црниче', 'Радишани', 'Хром', 'Железара', 'Шуто Оризари',
  'Пржино', 'Момин Поток', 'Бег', 'Злокуќани', 'Визбегово', 'Драчево',
  'Сингелиќ', 'Ново Маџари',
];

/**
 * Best matching canonical feed location for a query, or undefined. Feed
 * locations come from PropertyService.locations() (longest first); the same
 * transliteration-aware matcher as the property search decides the hit, so
 * "centar" finds "Центар" and "kisela voda" finds "Кисела Вода". The known
 * Skopje neighborhoods are always in the pool too, so detection works even
 * when the feed is down (locations() = []) — never a silent location loop.
 */
function detectLocationImpl(text: string, feedLocations: string[]): string | undefined {
  // WIDEN-PHRASE GUARD (the [23:59] capture): "moze i vo druga naselba" is a
  // widen ANSWER, not a location ask. detectExplicitWiden matches the bare
  // area phrases ("druga nselba", "drugi naselbi", typos included) — when it
  // fires, the message names NO concrete area: returning one here (the word
  // "населба" token-matched the parenthetical of "Центар (населба)") filled
  // ev.location, vetoed the exhausted-widen release (`!ev.location` guard)
  // and re-locked the DRAINED area. Feed locations are injected AFTER the
  // module init, so the concrete feed names cannot be embedded in the const
  // — test each phrase against this message via the shared locKeys match.
  // The loc's OWN parenthetical is stripped first, or "населба" rides the
  // reversed match (locTokens ∩ messageTokens) and defeats the veto.
  if (detectExplicitWiden(text)
    && KNOWN_NEIGHBORHOODS.concat(feedLocations)
      .every(loc => !locMatches(loc.replace(/\([^)]*\)/gu, ' '), text))) return undefined;
  // Multi-area capture: a client open to several neighborhoods ("centar, kisela
  // voda, aerodrom") gets ALL of them stored, so presentations stay inside the
  // union of the named areas instead of a single first match. The joined string
  // reads naturally in recaps and locMatches() matches any of its members.
  // NEGATED AREAS ARE NOT AREAS THE CLIENT WANTS (the #1/#2 field replay):
  // «AMA NE SAKAM KARPOS 3 I AERODROM, SAMO CENTAR» named Karpos and Aerodrom
  // only to exclude them, yet every named area was stored. A negation (не /
  // ne) followed by a want/nominal phrase up to the next comma or «само»
  // («only») cancels the area it covers; the affirmed areas are kept.
  // A NEGATED AREA IS NEVER THE AREA HE WANTS — both families (want-verb and
  // prepositional) come from `negatedAreaSpans`, the ONE reader `areaNamed`
  // also uses; see the comment above `KNOWN_NEIGHBORHOODS`.
  const negatedSpans = negatedAreaSpans(text);
  const isNegated = (loc: string): boolean => negatedSpans.some(span => locMatches(span, loc));
  let hits = [...KNOWN_NEIGHBORHOODS, ...feedLocations].filter(loc => locMatches(text, loc) && !isNegated(loc));
  // "vo Skopje" alone is too broad — the bot should ask which neighbourhood.
  // Strip prepositions and check if the remaining text is just the city name.
  const stripped = text.replace(/^(?:во|вo|vo|на|нa|на)\s+/iu, '').trim();
  if (/^скопје$/iu.test(stripped) || /^skopje$/iu.test(stripped)) hits = [];
  // Dedupe overlapping names ("Центар" vs "Центар (населба)"): keep the more
  // specific one, longest first — a redundant "Центар (населба), …, Центар"
  // would leak into recaps and no-match lines.
  const kept: string[] = [];
  for (const loc of hits.sort((a, b) => b.length - a.length)) {
    if (!kept.some(k => locMatches(loc, k))) kept.push(loc);
  }
  return kept.length > 0 ? kept.join(', ') : undefined;
}

// ---------------- owner ping-pong (plain-text verdict parsing) --------------
// The owner answers Lina's question in natural language ("da, moze", "ne, samo
// vo petok vo 11", "prodaden e"). This parses the answer deterministically so
// the owner check resolves and Lina relays it to the client — with or without
// LLMs, and without forcing the TUI user to learn slash commands.
const OWNER_GONE_RE = /(продаден|продадена|издаден|издадена|под опција|повеќе не е достапен|веќе не е|немам имот|нема повеќе|нема да може|солд|рентед|продаден|продадена|издаден|издадена|продан|под опција)/i;
// Short words (да/ок/ok) need explicit boundaries — "ок" inside "kako" or
// "да" inside "дава" must never count as agreement. Long words match bare.
// THE OWNER\'S OWN CLOSING WORDS (the [04:48] capture): «ПОТВРДЕНО , ВЕ
// ЧЕКАМ» — a confirmed term and an invitation to come — parsed as NOTHING, so
// the owner of the flat read «Не разбрав. Евидентен број 77 — дали недвижноста
// е достапна и дали го прифаќате предложениот термин за посета?» and had to
// write «ДА» to be understood. «ПОТВРДЕНО» is the way people ACTUALLY confirm:
// потврдено/потврдувам/потврдив, договорено/договараме, средено, запишано,
// закажано, важи, и «ве чекам»/«се гледаме»/«очекувам» (the appointment is
// kept). An owner who is not coming says откажано/откажувам — the same class
// as a refusal, and it must never read as agreement.
const OWNER_CONFIRM_PAST_RE =
  /(?<![\p{L}])(?:потврд(?:ено|ен|ена|ени|енo)|potvrd(?:eno|en|ena|eni)|договор(?:ено|ен|ени)|dogovor(?:eno|en|eni)|сред(?:ено|ен)|sred(?:eno|en)|запиш(?:ано|ан)|zapis(?:ano|an)|закаж(?:ано|ан)|zakaz(?:ano|an)|потврдив|потврдувам|потврдуваме|potvrzuvam|potvrdue?am|договоривме|dogovorivme|sredivme|средивме|важи|vazi|зелено|zeleno)(?![\p{L}])/iu;
const OWNER_CONFIRM_KEPT_RE =
  /(?<![\p{L}])(?:(?:ве|те|ve|te)\s+чекам|(?:ве|те|ve|te)\s+cekam|се\s+гледаме|se\s+gledame|очекувам\s+ве|ocekuvam\s+ve)(?![\p{L}])/iu;
const OWNER_CANCEL_RE =
  /(?<![\p{L}])(?:откаж(?:ано|ан|увам|уваме|ува)|otkaz(?:ano|an|uvam|uvame|uva)|се\s+откажувам|se\s+otkazuvam|не\s+важи|ne\s+vazi)(?![\p{L}])/iu;
// A NEGATED CONFIRMATION IS NEVER AGREEMENT. «НЕ Е ПОТВРДЕНО», «НЕ ПОТВРДУВАМ»,
// «НЕ Е ДОГОВОРЕНО», «НЕ ВАЖИ» all carry the confirm token the family above
// matches — and the ladder would then book a visit on the sentence that
// cancelled it. The negation is read POSITIONALLY (не/ne … confirm token,
// allowiing the «е»/«е уште» copula between them).
const OWNER_NEG_CONFIRM_RE =
  /(?<![\p{L}])(?:не|ne|nije|није)\s*(?:(?:е|e|е\s+уште|e\s+uste)\s*)?(?:(?:\p{L}+)\s+){0,2}?(?:потврд|potvrd|договор|dogovor|среден|средено|sred|запишан|запишано|zapis|закажан|закажано|zakaz|важи|vazi|прифат)\p{L}*(?![\p{L}])/iu;
const OWNER_AGREE_RE =
  /(?:^|[\s,.;:!?])(?:да|da|ок|ok|okay)(?:$|[\s,.;:!?])|(?:може|можам|можеш|во ред|okej|слободен|слободна|слободно|достапен|достапна|достапно|прифаќам|прифатено|прифатен|прифатена|се согласувам|согласен|согласна|зелено|moze|mozam|vo red|sloboden|slobodna|slobodno|dostapen|dostapna|dostapno|prihaka|prihakat|soglasen|soglasna)/i;
const OWNER_DISAGREE_RE = /(?<![\p{L}])(?:не можам|не ми одговара|не ми е згодно|не одговара|не е достапен|не е достапна|нема да можам|не тој термин|не тогаш|не сакам|не ми се допаѓа|не мозам|не ми одговара|не e достапен|не e достапна|не тој термин|ne\s+mi\s+odgovara|ne\s+mi\s+e\s+zgodno|ne\s+odgovara|ne\s+e\s+dostapen|ne\s+e\s+dostapna)/iu;
// "не можам" must NOT count as agreement via the bare "можам" word. The
// negated "nema da mozam" / "нема да можам" ("won't be able to") is the
// MOST common owner refusal — it contains the bare "mozam" that would
// otherwise match OWNER_AGREE_RE and CLOSE THE DEAL on a refusal.
// «НЕМА ШАНСИ» IS A REFUSAL (the [10:32] owner turn): the owner answered the
// Friday 10:00 ask with «НЕМА ШАНСИ ВО ПЕТОК» and the parser read the day as a
// COUNTER — Lina relayed «Има друг предлог: Петок» to the client, i.e. the very
// term the owner had just refused. A no-chance phrase is the same refusal
// family as «не можам/никако», in both scripts and both spellings of шанса.
const OWNER_CANT_RE =
  /(?<![\p{L}])(не\s+можам|не\s+може|не\s+можеш|ne\s*mozam|ne\s*moze|nemoz[ae]m|nemoz[ae]t|nemoze|не\s+ми\s+одговара|не\s+ми\s+е\s+згодно|не\s+можам\s+да|nema\s*da\s*mozam|nema\s*da\s*moze|nema\s*da\s*mozeme|нема\s+да\s+можам|нема\s+да\s+може|нема\s+да\s+можеме|нема\s+шанс[аи]|nema\s+san[sc]i|nema\s+shansi|без\s+шанс[аи]|bez\s+san[sc]i|зазет|zafaten|zauzet|немам\s+време|nemam\s+vreme|никако|nikako|не\s+оди|ne\s+odi|не\s+е\s+можно|ne\s*e\s*mozno|немам\s+обврск|нема\s+обврск|имам\s+обврск|imam\s+obvrs)/iu;
// THE AVAILABILITY HALF IS NOT THE TERM HALF (the [23:41] capture). The owner
// ask is COMPOUND — «дали е достапна… и дали го прифаќате терминот за посета?»
// — so «DOSTAPNA E DA» answers only the first half. Read as a full «ok» it
// closed the deal: the client got «Договорена посета … Вторник 10.11.2026 во
// 17:30», the Turn-0 address confirmation went to the owner, and the owner had
// never agreed to that term. An availability answer is therefore NOT a verdict
// (see isOwnerAvailabilityOnly): the owner is told «значи е достапна» and asked
// the term question, and NOTHING reaches the client until he gives the term.
// STEMS, not nominatives: the predicate inflects (достапен/достапна/достапно,
// слободен/слободна), so «DOSTAPEN E» and «STANOT E SLOBODEN» must match too —
// a bare-nominative stem missed every masculine form.
const OWNER_AVAILABILITY_RE =
  /(?<![\p{L}])(?:достап|dostap|слобод|slobod)\p{L}*(?![\p{L}])/iu;
// A NEGATED availability ("NE E DOSTAPNA", "не е слободна") is a REFUSAL. The
// agreement family matches the bare predicate inside the negation, so without
// this span «NE E DOSTAPNA» parsed as «ok» — the visit was LOCKED on a refusal.
const OWNER_NEG_AVAILABILITY_RE =
  /(?<![\p{L}])(?:не|ne|nije|није)\s*(?:е|e|е\s+веќе|e\s+veke)?\s*(?:достап|dostap|слобод|slobod)\p{L}*(?![\p{L}])/iu;
// The words that answer the SECOND half of the owner ask — consent to the
// TERM (or a modal "we can"). Their presence means the message is a verdict,
// not a bare availability report.
const OWNER_TERM_ACCEPT_RE =
  /(?<![\p{L}])(?:(?:прифаќ|прифат|prihaka|prihat|se\s+soglasuvam|се\s+согласувам|soglas|соглас)\p{L}*|vo\s+red|во\s*ред|ok|okay|ок|може|moze|можам|mozam|зелено|zeleno)(?![\p{L}])/iu;

/**
 * TRUE when the owner's message answers ONLY the availability half of the
 * compound owner ask: an availability predicate and nothing else — no term
 * acceptance, no clock, no day, no day-part. «DOSTAPNA E DA» is the field
 * shape (the trailing «да» echoes the availability yes/no, it is not consent
 * to the term). A message that carries a term — «DOSTAPNA E, SE SOGLASUVAM»,
 * «DOSTAPNA E, MOZAM VO VTORNIK VO 5», «DOSTAPNA E DA, VO SABOTA» — is NOT
 * availability-only: the second half is answered and the normal verdict
 * parsing owns it.
 *
 * The answer seam (ownerQuestionReply) serves the ack + the term question for
 * it, so the owner is answered as a human and the client hears nothing.
 */
export function isOwnerAvailabilityOnly(text: string): boolean {
  const t = text ?? '';
  if (!OWNER_AVAILABILITY_RE.test(t)) return false;
  if (OWNER_NEG_AVAILABILITY_RE.test(t)) return false; // a refusal, not an answer
  if (OWNER_TERM_ACCEPT_RE.test(t)) return false;      // the term half is answered
  if (/\d/.test(t)) return false;                      // a clock/date names a term
  if (new RegExp(OWNER_DAY_RE.source, 'iu').test(t)) return false;
  if (new RegExp(OWNER_DAY_PART_RE.source, 'iu').test(t)) return false;
  return true;
}

// The refusal token positions where the owner REFUSED the client's time — the
// text BEFORE the first refusal token. In "nemozam utre vo 4, dogovori go
// sreda vo 6" the refusal covers "NEMOZAM UTRE VO 4": the утре-во-4 pair
// belongs to the REFUSAL and must never become the counter-proposal.
function firstRefusalIndex(text: string): number {
  const m = text.match(OWNER_CANT_RE) ?? text.match(OWNER_DISAGREE_RE);
  return m?.index ?? -1;
}
// Inflected owner spellings included (sweep owner-whole-day): сре*ота,
// вто*рик, викендов, петк — the generator keeps finding case forms.
const OWNER_DAY_RE = /утре|задутре|денес|денеска|вечерва|попладне|напладне|претпладне|утрово|вечер|викенд|понеделник|вторник|вторик|втрик|среда|срета|сретта|средота|средо|четврток|петок|петк|сабота|сабта|субота|недела|недла|utre|zadutre|denes|deneska|vecer|popladne|napladne|utrovo|vikend|vikendov|vikendo|ponedelnik|vtornik|vtorik|vtrik|sreda|sredta|sreta|sredota|sredo|cetvrtok|petok|petk|sabota|sabta|subota|nedela|nedla|friday|monday|tuesday|wednesday|thursday|saturday|sunday/i;
// A clock like "во 18:00" or bare "16:00" — but NOT when the number is
// part of a price phrase ("по 60 илјади евра", "околу 70 000 евра"): the
// lookahead rejects a match that continues into more digits or currency.
// Owner messages often omit the preposition ("petok 16:00 ?").
// «од 6» / «od 6» is a clock too — an OPEN-START one ("слободен сум од 6 во
// среда", the [00:31] capture). Without the from-prefix the owner's "OD 6"
// was not a clock at all, the day read as a bare day with a refusal in the
// message, and the whole-day branch relayed «Среда — било кое време му
// одговара» while the owner had named 18:00. visits/time.CLOCK_RE has always
// accepted the same prefix, so the visit-side reader and this one now agree.
// «НАКАЈ 6» IS A CLOCK (the [10:06] capture): the owner answered «МОЖЕ НАКАЈ 6
// АКО ВИ ОДГОВАРА» — a counter at ~18:00 — and the prefix list knew only
// во/по/после/околу/од, so no clock was read at all, the bare «може» stood as
// AGREEMENT and the visit was finalised at the client's 10:00. «накај»/«кон»
// (towards/around) are the same approximation family as «околу», and «око» is
// its short form.
const OWNER_CLOCK_RE = /((?:(?:накај|nakaj|кон|kon|приближно|priblizno|во|по|после|околу|око|ока|vo|po|posle|okolu|oko|od|од)\s*\d{1,2}(?:[.:]\d{2})?)|(?:\d{1,2}[.:]\d{2}))(?!\s*(?:\d[\d\s.,]*)?\s*(?:илјади|хилјади|iljadi|евра|евро|evra|evro|eur|€))/i;
/** The TOWARDS family («накај 4», «кон 4») — an entrance clock, not an exact
 *  one, so it is shaped like «од»: the hour is resolved through the visit
 *  window (4 → 16:00) instead of being relayed as a literal 04:00. */
const OWNER_TOWARDS_CLOCK_RE = /^(?:накај|nakaj|кон|kon|приближно|priblizno)\s*(\d{1,2})(?:[.:](\d{2}))?$/iu;

/** An OPEN-START clock ("од 6", "od 18:30") names the EARLIEST hour the owner
 *  can take — a fixed clock, never an open day. The from-prefix is dropped and
 *  the visit window resolves a bare hour (6 → 18:00), exactly like the
 *  bare-hour-after-ability-verb branch, so both readers of the phrase (the
 *  client relay and normalizeOwnerTime) already carry the 24h hour. */
function shapeOwnerClock(raw: string): string {
  const m = raw.match(/^(?:од|od)\s*(\d{1,2})(?:[.:](\d{2}))?$/iu)
    ?? raw.match(OWNER_TOWARDS_CLOCK_RE);
  if (!m) return raw;
  const h = visitClockHour(Number(m[1]));
  return `vo ${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
}
const OWNER_DAY_PART_RE = /(попладне|напладне|претпладне|утрово|наутро|вечерва|вечер|навечер|popladne|napladne|preтpladne|utrovo|nautro|vecer|navecer)/i;

/**
 * The counter-proposal can only live in a CLAUSE AFTER the clause that
 * carries the refusal. The refusal clause runs from the refusal token to the
 * first clause terminator after it — its own day/clock ("NEMOZAM UTRE VO 4")
 * describes the REFUSED term and must never become the counter (the SREDA
 * bug: the owner said "NEMOZAM UTRE VO 4, DOGOVORI GO SREDA VO 6" and Lina
 * counter-proposed утре во 4 — the exact term he rejected).
 */
function refusalProposalScope(text: string, refusalIdx: number): string {
  if (refusalIdx < 0) return text;
  const tail = text.slice(refusalIdx);
  const end = tail.search(/[.!?,;—]/);
  return end >= 0 ? tail.slice(end + 1) : '';
}

/**
 * The time phrase in the owner's reply ("петок во 11", "сабота попладне",
 * "утре по 18:00"). The day word paired with the clock is the one NEAREST
 * BEFORE it, not the first in the message: "denes nema da mozam. utre vo 16:00 ?"
 * refuses TODAY and proposes TOMORROW — the 16:00 clock belongs to "утре",
 * and pairing it with the first day ("денес") would relay the wrong day.
 */
function extractOwnerTime(text: string, refusalIdx = -1): string | { day: string; wholeDay: boolean } | undefined {
  // SCOPE: the proposal must come from a LATER clause than the refusal
  // ("nemozam utre vo 4, dogovori go sreda vo 6" — утре во 4 is refused,
  // среда во 6 is the counter).
  let scoped = refusalProposalScope(text, refusalIdx);
  // PRE-REFUSAL OFFER CLAUSE: "edino vo sredta vo 6 mozam, ponedelnik sum
  // zafaten" — the offer sits in a clause BEFORE the refusal token, while
  // the refusal carries no day/clock of its own: the refusal is only the
  // reason ("ponedelnik sum zafaten") or a TIME ANAPHOR ("porano nikako",
  // "drugoto vreme ne mi odgovara" — sweep owner-fixed-clock). The offer
  // clause always carries an OFFER/ABILITY verb next to its day+clock:
  // "mozam" (I can), "dojdete" (come!); a PREPOSED refused time ("vo 11 vo
  // petok ne mozam", "sreda vo 6 ne mozam togas") has NO such verb in its
  // fragment and stays a bare refusal — the refused term is never
  // resurrected. Negated ability ("ne mozam utre vo 4") is skipped.
  const clauseHasTime = (s: string): boolean =>
    new RegExp(OWNER_DAY_RE.source, 'i').test(s) || new RegExp(OWNER_CLOCK_RE.source, 'i').test(s);
  if (refusalIdx > 0 && !clauseHasTime(scoped)) {
    const clauses = text.slice(0, refusalIdx).split(/[.!?,;—]/);
    // The clause that carries the refusal token itself (from the last
    // terminator before it to the next one after) — a TIME ANAPHOR there
    // ("drugoto vreme ne mi odgovara", "porano nikako") means the refusal
    // aims at OTHER times, not at the pre-refusal offer clause. A refusal
    // clause that itself carries the day+clock ("vo 11 vo petok ne mozam",
    // "sreda vo 6 ne mozam togas") is the PREPOSED refused term — never
    // resurrected.
    let rStart = 0;
    for (const ch of ['.', '!', '?', ',', ';', '—']) {
      const p = text.lastIndexOf(ch, refusalIdx - 1);
      if (p >= rStart) rStart = p + 1;
    }
    const rEndRel = text.slice(refusalIdx).search(/[.!?,;—]/);
    const refusalClause = rEndRel >= 0 ? text.slice(rStart, refusalIdx + rEndRel) : text.slice(rStart);
    const anaphoric = /(?:togash?|тогаш|porano|порано|drugot[ao]|другот[ао])/i.test(refusalClause)
      && !clauseHasTime(refusalClause);
    for (let i = clauses.length - 1; i >= 0; i--) {
      const c = clauses[i];
      if (!clauseHasTime(c)) continue;
      const abil = c.match(/(?<![\p{L}])(?:mozam|moze|mozeme|можам|може|можеме)(?![\p{L}])/iu);
      if (abil) {
        const pre = c.slice(Math.max(0, (abil.index ?? 0) - 3), abil.index ?? 0);
        if (/(?:ne|не)\s*$/i.test(pre)) continue;
        scoped = c;
        break;
      }
      // invitation/imperative: "vo 11:30 vo sredta dojdete, porano nikako"
      if (/(?:dojd|дојд)/i.test(c)) { scoped = c; break; }
      // anaphoric refusal + a bare day+clock clause with no negated ability:
      // "Vo 11:30 vo cetvrtok, drugoto vreme ne mi odgovara"
      if (anaphoric && !/(?:ne|не)\s*(?:mozam|moze|можам|може)/i.test(c)) { scoped = c; break; }
    }
  }
  // OBLIGATION anchor: "Nemozam togas ke mora vo nedela" — the day after
  // "ke mora" is the OFFERED day even though it sits inside the refusal
  // clause (the scope rule would otherwise discard it). The proposed time
  // never contains "ke mora", so anchoring here is unambiguous.
  const km = text.match(/(?:ke\s*mora|ке\s+мора|ke\s+moze|ке\s+може)/i);
  if (km && km.index !== undefined) {
    const kmTail = text.slice(km.index + km[0].length);
    const kmEnd = kmTail.search(/[.!?;—]/);
    const kmSeg = kmEnd >= 0 ? kmTail.slice(0, kmEnd) : kmTail;
    const kmDay = kmSeg.match(new RegExp(OWNER_DAY_RE.source, 'i'));
    if (kmDay) return { day: kmDay[0], wholeDay: true };
  }
  // ANYTIME-ADJACENT anchor: the any-hour idiom carries the day even inside
  // the refusal clause when punctuation failed to split them ("nemozam togas
  // cel den sum doma vo cetvrtok") and when the offer PRECEDES the refusal
  // ("sabota bilo koga, togas sto kazavte ne mozam"). Find a day word
  // adjacent to an idiom occurrence (±24 chars) — the idiom makes the day an
  // open-hour offer wherever it sits. (anytime recomputed here — this helper
  // runs before detectOwnerVerdict computes its own flag.)
  if (ANYTIME_RE.test(text)) {
    const idiom = [...text.matchAll(new RegExp(`${ANYTIME_SRC}`, 'gi'))];
    for (const m of idiom) {
      const at = m.index ?? -1;
      if (at < 0) continue;
      // SAME CLAUSE ONLY (the [00:23] owner text): "NE MOZAM VO CETVRTOK .
      // ZAFATEN SUM CEL DEN . PETOK 18/?" — the "cel den" of the REFUSAL
      // REASON ("busy all day") sat within ±24 chars of the REFUSED
      // "четврток", so the anchor handed that refused day back as the offer
      // ("за Четврток му одговара било кој час"). A day belongs to this
      // any-time idiom only inside the idiom's own clause; a later clause is
      // the normal day+clock path's job.
      let lo = at;
      while (lo > 0 && !/[.!?;]/.test(text[lo - 1])) lo--;
      let hi = at + m[0].length;
      while (hi < text.length && !/[.!?;]/.test(text[hi])) hi++;
      const near = text.slice(lo, hi).match(new RegExp(OWNER_DAY_RE.source, 'i'));
      if (near) return { day: near[0], wholeDay: true };
    }
  }
  // BARE HOUR AFTER A DAY ("PETOK 18", "petok 18h", "petok 18/"): owners
  // drop both the preposition and the colon. The refused clause is already
  // out of scope here, so the day is the offer. A following ".10" is a DATE,
  // not a clock, and the hour must be a real one (1–23).
  const bareRe = new RegExp(
    `(${OWNER_DAY_RE.source})\\s*,?\\s*(\\d{1,2})(?:\\s*(?:h|ч|saat|часот))?(?=\\s*(?:[.?!,;/]|$))(?!\\s*[.:]\\d)`,
    'iu');
  const bare = scoped.match(bareRe);
  if (bare) {
    const hour = Number(bare[2]);
    if (Number.isFinite(hour) && hour >= 1 && hour <= 23) {
      // Latin "vo" so the phrase stays single-script: normalizeTimePhrase
      // transliterates and canonicalizes the day ("PETOK 18" → "Петок во
      // 18:00"). A Cyrillic "во" would freeze the Latin day as-is.
      return `${bare[1]} vo ${String(hour).padStart(2, '0')}:00`;
    }
  }
  // matchAll needs global regexes; the originals are stateful (.test) so clone
  // them with the g flag instead of mutating the shared patterns.
  const g = (re: RegExp) => new RegExp(re.source, `${re.flags.replace('g', '')}g`);
  const clocks = [...scoped.matchAll(g(OWNER_CLOCK_RE))];
  const days = [...scoped.matchAll(g(OWNER_DAY_RE))];
  // The clock picks its day: the nearest day word BEFORE it (skip days that
  // come after the clock — "само во петок во 11" pairs петок+во 11, and a
  // refusal's earlier day like "денес нема да можам, утре во 16:00" is
  // skipped in favor of утре).
  for (const clock of clocks) {
    const cIdx = clock.index ?? 0;
    let best: RegExpMatchArray | undefined;
    let bestGap = Infinity;
    for (const d of days) {
      const dEnd = (d.index ?? 0) + d[0].length;
      if (dEnd > cIdx) continue; // the day must precede the clock
      const gap = cIdx - dEnd;
      if (gap < bestGap) { bestGap = gap; best = d; }
    }
    if (best) {
      // A day-part directly after the clock refines it ("Friday vo 10 nautro"
      // — sweep owner-fixed-clock): append only when nothing separates them
      // (no punctuation, no other day word in between).
      const tail = scoped.slice(cIdx + clock[0].length, cIdx + clock[0].length + 16);
      const pm = tail.match(OWNER_DAY_PART_RE);
      const part = pm && !/[.,;!?]/.test(tail.slice(0, pm.index ?? 0)) ? pm[0] : null;
      const fixed = shapeOwnerClock(clock[1]);
      return part ? `${best[0]} ${fixed} ${part}`.trim() : `${best[0]} ${fixed}`.trim();
    }
    // REVERSED composition: no day precedes the clock — the day AFTER it
    // carries it ("samo vo 11 vo petok", "vo 11:30 vo sreda"). Dropping the
    // clock relayed the bare day ("Петок") and the client was asked to accept
    // a term nobody fixed; pairing in reverse keeps the fixed clock.
    let revBest: RegExpMatchArray | undefined;
    let revGap = Infinity;
    for (const d of days) {
      const dIdx = d.index ?? 0;
      if (dIdx < cIdx + clock[0].length) continue; // must follow the clock
      const gap = dIdx - (cIdx + clock[0].length);
      if (gap < revGap) { revGap = gap; revBest = d; }
    }
    if (revBest) return `${revBest[0]} ${shapeOwnerClock(clock[1])}`.trim();
  }
  // First day match: in "сабота попладне" both match OWNER_DAY_RE but
  // "попладне" is a day-part modifier, not a standalone day — taking the
  // last would lose the pairing. The clock+day pairing loop above handles
  // the "refused day + proposed day" case correctly (nearest day before
  // the clock wins).
  if (days.length > 0) {
    const first = days[0];
    const tail = scoped.slice((first.index ?? 0) + first[0].length);
    // A RANGE idiom ("од сабајле до вечер") contains a day-part word as its
    // ENDPOINT — pairing it with the day would fabricate "Среда вечер" when
    // the owner offered the whole span. Anytime-tail → the day stays bare.
    const part = /(?:од\s+сабајле\s+до|od\s+sabajle\s+do|било\s*ко|bilo\s*ko|кога\s+било|koga\s+bilo)/i.test(tail)
      ? null
      : tail.match(OWNER_DAY_PART_RE);
    if (part) return `${first[0]} ${part[0]}`.trim();
    // After a refusal, a BARE day word was treated as emphasis on WHEN the
    // owner can't ("не можам, денес") — the whole proposal was DISCARDED.
    // But owners frequently refuse + propose a day with any hour: "не можам
    // во 6 во петок. цел ден сум заузет. ќе морав во сабота. било кое
    // време". That day IS the counter-proposal — flagged canAcceptWholeDay,
    // the relay asks the client to precise the clock instead of dropping it.
    if (refusalIdx < 0) return first[0];
    return { day: first[0], wholeDay: true };
  }
  // A BARE HOUR AFTER AN ABILITY VERB IS STILL A COUNTER — the [17:45] capture:
  // «PETOK NEMA DA MOZAM VO 6 IPOL . MOZAM PORANO , NAKAJ 4» (Friday, can't do
  // 6:30, can earlier, latest 4). The owner dropped both the preposition and
  // the colon, so the proposal clause carried no clock by OWNER_CLOCK_RE; the
  // counter was dropped entirely, the client was told only that 18:30 did not
  // suit and asked for another term WITHOUT the owner's 16:00, and the next
  // owner ping named a refusal that never happened. The hour must END its
  // clause and share it with an ability verb („MOZAM … 4“, „MOZAM DO 4“), and
  // the owner's day — named in the refused clause — rides along so «porano»
  // stays on the same day. Money and years are vetoed explicitly.
  // A trailing bare hour is read here when NO clock was found, and also when
  // the only clock found is a TOWARDS phrase («NAKAJ 4» = the hour, not a full
  // term): the day named in the refused clause must ride along, exactly as the
  // [17:45] contract pins — otherwise the counter reaches the client dateless
  // and the relay cannot date it.
  if (clocks.length === 0 || clocks.every(c => OWNER_TOWARDS_CLOCK_RE.test(c[1].trim()))) {
    const clause = scoped.trim().replace(/[.,;!?\s]+$/u, '');
    const ability = /(?<![\p{L}])(?:mozam|mozeme|mozat|можам|можеме|можат)(?![\p{L}])/iu.test(clause);
    // A DECISION FRAME IS ALSO AN ABILITY FRAME (the [owner] capture): «PA NEKA
    // BIDE 5» is the owner ACCEPTING the conversation and naming the hour — a
    // settled decision, not a question. The bare hour only fired after
    // «можам/можеме», so this answer parsed as nothing and Lina replied «Не
    // разбрав. Евидентен број 42 …» to an owner who had just decided the time.
    // «нека биде», «може да биде», «ќе биде», «да биде», «па нека» carry the
    // same clock slot as the ability verbs; the day of the check rides along.
    const decision = OWNER_DECISION_FRAME_RE.test(clause);
    const bareHour = /(?<![\p{L}\p{N}])(\d{1,2})(?:\s*(?:h|ч|saat|часот))?$/iu.exec(clause);
    const money = /(?:евр|evr|eur|илјад|iljad|ден|mkd)/iu.test(clause);
    if ((ability || decision) && bareHour && !money) {
      const h = Number(bareHour[1]);
      if (Number.isFinite(h) && h >= 1 && h <= 20) {
        const dayWord = text.match(new RegExp(OWNER_DAY_RE.source, 'i'))?.[0];
        // THE VISIT WINDOW resolves the bare hour here, once: the owner's 4 is
        // 16:00 (visits/time.visitClockHour), so BOTH later readers — the client
        // relay and the mkTimePhrase form of the refused term — already carry
        // the PM hour instead of a literal 04:00. Latin "vo" keeps the phrase
        // single-script for normalizeTimePhrase.
        const pm = visitClockHour(h);
        const clock = `${String(pm).padStart(2, '0')}:00`;
        return dayWord ? `${dayWord} vo ${clock}` : `vo ${clock}`;
      }
    }
  }
  // Day-part WITHOUT a day word and WITHOUT a clock ("samo popladne mozam"):
  // the part IS the offered window — a fixed-carrier counter ("Попладне") the
  // relay completes with the hour question. Returning undefined here dropped
  // the entire offer and Lina re-asked from zero.
  const lonePart = scoped.match(OWNER_DAY_PART_RE);
  if (lonePart) return lonePart[0].trim();
  const clock = scoped.match(OWNER_CLOCK_RE);
  return clock ? shapeOwnerClock(clock[1]).trim() : undefined;
}

/** A BARE FOLLOW-UP THAT NAMES ONE OF THE FLATS ALREADY SHOWN («А 42?»,
 *  «А 42 ?», «и 59?», «42»). The client is pointing at one card of the pair he
 *  just read — the answer is the database's own row, never a brain turn. The
 *  shapes are the ellipsis forms: an optional а/и, an optional EB/бр marker
 *  and the number, with nothing else in the message. Returns the number; the
 *  CALLER decides whether that number is one of the flats it actually showed
 *  (the only safe anchor — a bare "42" in a budget/size answer is not an EB). */
export function detectBareEbFollowup(text: string): number | undefined {
  const m = /^[\s.!?,;:]*(?:а|a|и|i)?[\s,.;:!?]*(?:eb|ev|ев|еб)?[\s.:]*(?:br\.?|бр\.?|broj|број)?[\s.:]*(\d{1,3})[\s.!?,;:]*$/iu.exec(text.trim());
  if (!m) return undefined;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 10 && n <= 999 ? n : undefined;
}

/** A COMPLAINT ABOUT THE PRICE ITSELF (not a request for a cheaper flat): the
 *  client pushes back on a price that moved between the ad and the owner's
 *  confirmation — «ЗОШТО Е ПОСКАПА?», «ЦЕНАТА Е ДРУГА», «НЕ Е ИСТАТА ЦЕНА»,
 *  «ТОА Е ГОЛЕМА ЦЕНА ЗА ТОА ШТО ГО ВИДОВ». Served only while a clean-price
 *  correction is pending on the session, and answered with the sanctioned
 *  owners-may-reprice disclaimer. A plain «КОЛКУ Е ЦЕНАТА?» is not a complaint:
 *  it carries no why/difference/dearness word. */
export function detectPriceChangeComplaint(text: string): boolean {
  const priceObject = /(?<![\p{L}])(?:цена(?:та|ва|та)?|cena(?:ta|va)?|поскап\p{L}*|poskap\p{L}*|скап\p{L}*|skapo|preskapo|прескапо|различн\p{L}*\s+цена|druga\s+cena|друга\s+цена)(?![\p{L}])/iu.test(text);
  if (!priceObject) return false;
  return /(?<![\p{L}])(?:зошто|zosto|како|kako|различн|razlicn|друга|druga|се\s+смени|se\s+smeni|променет|promenet|поскап|poskap|скапо|skapo|голема|golema|висока|visoka|не\s+ми\s+се|ne\s+mi\s+se|не\s+е\s+истата|ne\s+e\s+istata)(?![\p{L}])/iu.test(text);
}

/** The owner's DECISION frame („нека биде 5“, „па нека биде 5“, „може да биде
 *  во 5“): the hour after it is the term he is settling on. Boundary-guarded
 *  in both scripts so «нека биде» inside a longer word never fires. */
const OWNER_DECISION_FRAME_RE =
  /(?<![\p{L}])(?:pa\s+neka\s+bide|па\s+нека\s+биде|neka\s+bide|нека\s+биде|neka\s+e|нека\s+е|moze\s+da\s+bide|може\s+да\s+биде|ke\s+bide|ќе\s+биде|da\s+bide|да\s+биде|dogovoreno\s+(?:e|е)|договорено\s+(?:e|е))(?![\p{L}])/iu;

// The owner dictates the CURRENT price ("цената е 60.000 евра", "60 илјади",
// "cenata e 60000") — anchored on цена/cena/price, or a bare amount only when
// it carries a currency ("60000 evra"). A bare clock ("утре во 11", "18:00")
// never counts as a price: no anchor, no currency.
const OWNER_PRICE_ANCHOR_RE = /(?:цена(?:та)?|cenata|cena|price)\s*(?:е|изнесува|се промени(?:ла)?\s+на|е променета\s+на|e|iznesuva)?\s*(\d[\d\s.,]*)\s*(?:илјади|хилјади|iljadi)?\s*(?:евра|евро|evra|evro|eur|€)?/i;
const OWNER_PRICE_CURRENCY_RE = /(\d[\d\s.,]*)\s*(?:илјади|хилјади|iljadi)?\s*(?:евра|евро|evra|evro|eur|€)/i;

/** The new price the owner dictates (EUR), or undefined. "60 илјади" → 60000. */
function extractOwnerPrice(text: string): number | undefined {
  const m = text.match(OWNER_PRICE_ANCHOR_RE) ?? text.match(OWNER_PRICE_CURRENCY_RE);
  if (!m) return undefined;
  let n = parseInt(m[1].replace(/[\s.,]/g, ''), 10);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (/(илјади|хилјади|iljadi)/i.test(m[0])) n *= 1000;
  return n;
}

// Any-hour signal class — module-level so the idiom-adjacency anchor can
// scan for idiom occurrences (source reuse) in the owner's free text.
const ANYTIME_RE = /(?:bilo\s*koe|bilo\s*koj|bilo\s*koga|bilo\s*kade|bilo\s*vreme|bilokoga|bilokoe|koga\s*bilo|cel\s*den|celo\s*vreme|koga\s+god|koga\s+sak[aа](?:s|te)|koga\s+vi\s+odgovara|(?:vo|во)\s+kolku\s+sak[aа]|од\s+сабајле\s+до\s+вечер|od\s+sabajle\s+do\s+vecer|било\s*кое|било\s*кој|било\s*кога|кога\s+било|цел\s*ден|цело\s*време|кога\s+сакаш|кога\s+сакате|кога\s+год|кога\s+ви\s+одговара|во\s+колку\s+сака)/i;
const ANYTIME_SRC = ANYTIME_RE.source;

/**
 * Parse the OWNER's plain-text answer into a verdict. undefined = not
 * understood (the question must be repeated). Same-time confirmations and
 * agreement without a new time resolve to 'ok'; a different time is a
 * counter-proposal; sold/rented words are 'gone'. A price the owner dictates
 * ("цената е 60.000 евра") rides along on the verdict — the handler stores it
 * (Hermes corrects the public app) and relays it to the client.
 */
/** Is the OWNER ASKING something (instead of answering)? A question mark or a
 *  question word, on the owner's own plain-text channel. */
export function isOwnerQuestion(text: string): boolean {
  const W = '(?:^|[\\s,.;:!?„“"(])';
  const E = '(?:[\\s,.;:!?„“")]|$)';
  return text.includes('?')
    || matchesBoth(new RegExp(`${W}(?:dali|дали|kako|како|koja|која|koj|кој|koe|кое|kade|каде|koga|кога|zosto|зошто|sto|што|kolku|колку|which|when|what|how)${E}`, 'iu'), text);
}

/** THE OWNER ASKS WHO WILL RENT IT (the #4 field request, 2026-11-12).
 *
 *  «КОЈ САКА ДА ЈА ИЗНАЈМИ?» is the owner vetting the client before he gives a
 *  viewing, and it used to fall to the generic answer seam — he was sent the
 *  availability/term question back, which reads as a robot that did not listen,
 *  while the CLIENT was never asked and nobody ever gave him the name.
 *
 *  Families (stems + `\p{L}*`, both scripts, so word order and inflections do
 *  not matter): a who-word with a rent/occupy verb, or a tenant noun in an ask
 *  shape. A STATEMENT about the tenant («закупникот плаќа» — no who-word and no
 *  question) is not the ask and stays with the verdict/answer lanes.
 */
export function detectOwnerTenantAsk(text: string): boolean {
  const WHO = /(?<![\p{L}])(?:кој|кои|koj|koi|who)(?![\p{L}])/iu;
  const RENT_VERB = /(?:изнајм\p{L}*|iznajm\p{L}*|ќе\s+живее|ke\s+живее|ke\s+zivee|вселува\p{L}*|vseluva\p{L}*|живее|zivee|кириј\p{L}*|kirij\p{L}*)/iu;
  const FOR_WHOM = /(?<![\p{L}])(?:за\s+кого|za\s+kogo|for\s+whom)(?![\p{L}])/iu;
  const TENANT_NOUN = /(?<![\p{L}])(?:закуп\p{L}*|zakup\p{L}*|станар\p{L}*|stanar\p{L}*|кираџи\p{L}*|kiradzi\p{L}*|kiradzij\p{L}*|tenant\p{L}*)/iu;
  if (WHO.test(text) && RENT_VERB.test(text)) return true;
  if (FOR_WHOM.test(text) && RENT_VERB.test(text)) return true;
  if (TENANT_NOUN.test(text) && (WHO.test(text) || FOR_WHOM.test(text) || text.includes('?'))) return true;
  return false;
}

/** A MODAL frame is an OFFER even when it is phrased as a question
 *  («MOZE VO SABOTA?» = I could do Saturday). A copula/asking frame
 *  («TOA E DENES TAKA?», «DALI PRASUVATE ZA DENES?») is the owner checking what
 *  HE was asked — never a proposal. */
const OWNER_MODAL_RE =
  /(?<![\p{L}])(?:moze|mozam|mozeme|mozat|може|можам|можеме|можат|ke mozam|ќе можам|bi mozel|би можел)(?![\p{L}])/iu;

/** A NEGATED-BEFORE WINDOW IS AN ALTERNATIVE (the [04:36] capture).
 *
 *  «NE MOZAM PRED 5» does not mean "no" — it means FROM 5 ON, and the owner
 *  typed it as his whole answer. The parser kept the refusal (`counter`) and
 *  DROPPED the hour, so the client read a bare «сопственикот не е во можност»
 *  with no alternative to accept, and the chat stalled on a question the owner
 *  had already answered. «ne mozam do 17:00» / «не можам пред 17» are the same
 *  sentence, so the bound is read in both scripts and both spellings.
 *  Returns the hour as the owner said it ("5", "17:30"), never a guess. */
export function detectOwnerNotBefore(text: string): string | undefined {
  const m = text.match(/(?<![\p{L}\p{N}])(?:pred|пред|do|до|before|until|до\s+)\s*(\d{1,2})(?:[:.](\d{2}))?(?![:\d])/iu);
  if (!m) return undefined;
  const hour = parseInt(m[1], 10);
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return undefined;
  return m[2] ? `${hour}:${m[2]}` : String(hour);
}

/** THE OWNER IS AT WORK — a REASON, not a time (the [04:36] capture).
 *
 *  «NA RABOTA SUM» was parsed as nothing, so the owner read «Не разбрав.
 *  Евидентен број 91 — дали недвижноста е достапна и дали го прифаќате
 *  предложениот термин за посета?» — a stranger asking for a favour got treated
 *  as a broken parser — and the check then closed on him. The reason is
 *  answered in his own words (he works during the day, so an evening term is
 *  what he needs) and the check stays open. */
export function isOwnerWorkReason(text: string): boolean {
  return /(?<![\p{L}])(?:na\s+rabota|на\s+работа|sum\s+na\s+rabota|сум\s+на\s+работа|na\s+rabotno\s+vreme|на\s+работно\s+време|preku\s+den\s+sum|преку\s+ден\s+сум)(?![\p{L}])/iu.test(text);
}

/** DOES THE OWNER MEAN THE SAME MOMENT AS THE PROPOSAL? «MOZE NAKAJ 10» answers
 *  a 10:00 ask — a day-less clock COMPLETES the proposed day, so it is consent,
 *  while a different clock («накај 6») is a counter. Days are compared when the
 *  owner's phrase names one («во сабота во 10» vs «петок во 10» is never the
 *  same term, however equal the clock). */
function ownerSaysSameTerm(proposed: string, ownerPhrase: string): boolean {
  if (!proposed || !ownerPhrase) return false;
  if (locMatches(ownerPhrase, proposed)) return true;
  // A phrase that names a day of its own is judged by that day, never by the
  // clock alone (a weekend counter on the same hour must stay a counter).
  if (OWNER_DAY_RE.test(ownerPhrase)) return false;
  const clock = (s: string): string | undefined => {
    const m = s.match(OWNER_CLOCK_RE);
    const digits = m?.[1].match(/(\d{1,2})(?:[.:](\d{2}))?/u);
    if (!digits) return undefined;
    return `${String(visitClockHour(Number(digits[1]))).padStart(2, '0')}:${digits[2] ?? '00'}`;
  };
  const a = clock(proposed);
  const b = clock(ownerPhrase);
  return !!a && !!b && a === b;
}

/** THE OWNER'S EXTRA CONDITIONS (the operator's 2026-11-12 request): the
 *  deposit / first month's rent / advance he attaches to his yes. They used to
 *  die in the parser — the client booked a visit under conditions he had never
 *  heard, and the only record was the owner's raw message.
 *
 *  The CLAUSE is returned in his own words (never a re-worded figure), since
 *  the amounts are his: «ДА, МОЖЕ, АМА БАРА ДЕПОЗИТ ОД ЕДНА КИРИЈА» → «ама бара
 *  депозит од една кирија». A condition is only ever read off the money nouns
 *  (депозит/капаро/гаранција, прва кирија/аванс/предплата) — ordinary owner
 *  chatter about the flat carries neither and stays untouched.
 */
const OWNER_CONDITION_RE = /(?<![\p{L}])(?:депозит\p{L}*|depozit\p{L}*|капаро\p{L}*|kaparo\p{L}*|гаранциј\p{L}*|garancij\p{L}*|прва\s+кириј\p{L}*|prva\s+kirij\p{L}*|прва\s+месечн\p{L}*|prva\s+mesecn\p{L}*|аванс\p{L}*|avans\p{L}*|предплат\p{L}*|predplat\p{L}*)(?![\p{L}])/iu;

/** The RAW clauses of `text` that name an owner condition (cleaning is the
 *  caller's business). Used both to relay them and to keep their FIGURES out of
 *  the property price — «капаро од 300 евра» is a deposit, not a new price. */
function ownerConditionClauses(text: string): string[] {
  if (!OWNER_CONDITION_RE.test(text)) return [];
  return text
    .split(/[,.;!?\n]+/u)
    .map(c => c.trim())
    .filter(c => !!c && OWNER_CONDITION_RE.test(c));
}

export function detectOwnerConditions(text: string): string[] {
  const out: string[] = [];
  for (const c of ownerConditionClauses(text)) {
    let clean = c.replace(/^\s*(?:и|i|and)\s+/iu, '').slice(0, 160).trim();
    // AN ALL-CAPS OWNER IS STILL A SENTENCE IN OUR COPY: the relayed clause
    // sits mid-sentence («… наведе услови: ама бара депозит …»), so a shouted
    // clause is folded to lowercase. Mixed-case text keeps its own capitals
    // (a name or a district the owner wrote properly is not touched).
    if (clean && clean === clean.toUpperCase()) clean = clean.toLowerCase();
    if (clean && !out.some(x => x.toLowerCase() === clean.toLowerCase())) out.push(clean);
  }
  return out;
}

/** THE HOUR AN OWNER OFFERS BESIDE A REFUSAL (the [17:13] capture):
 *  «НЕ МОЖЕ ВО 7 . КАСНО МИЕ. 6 АКО САКАТЕ» refuses 19:00 and names 18:00 with
 *  a permission marker. The generic reader saw only the refused clock, so the
 *  verdict came back `counter` with NO time — and the chain filed a man who had
 *  just said «6 is fine» as unavailable, killing the whole route with him. A
 *  bare whole hour carrying a permission word is HIS hour, in any word order. */
// BOUNDARY-GUARDED: every alternative is a whole word. «PETOK» ends in «OK», so
// an unguarded `ok` read «PETOK VO 5» as «5 with a permission word» and turned
// a Friday counter into an offer of 17:00 (the [18:52] suite caught it).
const OWNER_PERMISSION_WORD = '(?<![\\p{L}])(?:samo|само|ako|ако|moze|може|ok|ок|mi\\s*e|ми\\s*е|sakate|сакате|sakas|сакаш|ti\\s*e|ти\\s*е|vazi|важи|e\\s*dobro|е\\s*добро)(?![\\p{L}])';
/** A whole hour carrying a permission word EITHER SIDE of it, and never an
 *  hour inside a negated modal («NE MOZE VO 16:00, SAMO VO 17:00» offers 17,
 *  not 16). Scanned in text order so the FIRST real offer wins. */
function ownerPermissionHour(text: string): number | undefined {
  const num = /(?<!\d)(\d{1,2})(?::(\d{2}))?(?!\d)/gu;
  const beforeRe = new RegExp(`${OWNER_PERMISSION_WORD}\\s*(?:vo|во)?\\s*[.,!]?\\s*$`, 'iu');
  const afterRe = new RegExp(`^\\s*[.,!]?\\s*${OWNER_PERMISSION_WORD}(?![\\p{L}\\p{N}])`, 'iu');
  const negatedRe = /(?:ne|не)\s*(?:moze|може)\s*(?:vo|во)?\s*[.,!]?\s*$/iu;
  let m: RegExpExecArray | null;
  while ((m = num.exec(text))) {
    const h = Number(m[1]);
    if (h < 1 || h > 23) continue;
    if (m[2] && Number(m[2]) !== 0) continue; // a route slot is a whole hour
    const before = text.slice(Math.max(0, m.index - 20), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (negatedRe.test(before)) continue; // the hour he is REFUSING
    if (beforeRe.test(before) || afterRe.test(after)) return visitClockHour(h);
  }
  return undefined;
}

export function detectOwnerVerdict(text: string, proposedTime?: string): OwnerVerdict | undefined {
  const t = text.toLowerCase();
  // A LONE HOUR IS AN ANSWER (the same [owner] capture family): the owner is
  // looking at «дали ви одговара Петок во 18:00?» and types just «5» (or «17»).
  // With a term on the table and nothing else in the message, the number IS the
  // clock he is naming — the visit window resolves it (5 → 17:00). Any other
  // digits-only message (a phone number, an amount) is longer than two digits
  // and never reaches here.
  const loneHour = /^\s*(\d{1,2})\s*[.!]?\s*$/u.exec(text);
  if (loneHour && proposedTime) {
    const h = Number(loneHour[1]);
    if (Number.isFinite(h) && h >= 1 && h <= 20) {
      const clock = `${String(visitClockHour(h)).padStart(2, '0')}:00`;
      return ownerSaysSameTerm(proposedTime, `vo ${clock}`)
        ? { status: 'ok', ownerTime: proposedTime }
        : { status: 'counter', ownerTime: `vo ${clock}` };
    }
  }
  // A FIGURE THAT BELONGS TO A CONDITION IS NOT THE PROPERTY'S PRICE (caught
  // while building this relay): «БАРА КАПАРО ОД 300 ЕВРА» made the parser read
  // 300 as a new asking price and put a price-change notice on the owner's own
  // deposit. The condition clauses are cut out of the text the price comes
  // from, so the flat's figure can only be read off his real price sentence.
  const conditions = detectOwnerConditions(text);
  const priceText = conditions.length > 0
    ? text.split(/[,.;!?\n]+/u)
      .filter(c => !ownerConditionClauses(text).some(raw => raw.toLowerCase() === c.trim().toLowerCase()))
      .join('. ')
    : text;
  const price = extractOwnerPrice(priceText);
  // The conditions ride EVERY verdict shape (ok / counter / gone): an owner
  // can attach them to a yes, to an alternative term, or even to a refusal.
  const withPrice = (v: OwnerVerdict): OwnerVerdict => {
    let out = v;
    if (price !== undefined) out = { ...out, price };
    if (conditions.length > 0) out = { ...out, conditions };
    return out;
  };
  if (matchesBoth(OWNER_GONE_RE, t)) {
    const note = /продад|prodad/.test(t) ? 'продаден' : /издад|izdad/.test(t) ? 'издаден' : undefined;
    return withPrice({ status: 'gone', note });
  }
  const cant = OWNER_CANT_RE.test(t);
  // The proposal lives in a LATER clause than the refusal — see
  // refusalProposalScope. Both the extracted time and hasClock read the same
  // scope so a refused clock ("NEMOZAM UTRE VO 4") can never count.
  const refusalIdx = firstRefusalIndex(text);
  const scoped = refusalProposalScope(text, refusalIdx);
  const time = extractOwnerTime(text, refusalIdx);
  // A refusal-scoped day with NO clock is a WHOLE-DAY counter ("ке морав во
  // сабота, било кое време") — the day is the proposal, the hour is open.
  const wholeDay = typeof time === 'object' && time !== null;
  const timeStr = typeof time === 'string' ? time : time?.day;
  // A BARE day with no clock and no day-part ("KE MORA VO SABOTA. BILO KOE
  // VREME" — no explicit "ne mozam" clause, so the refusal-scoped branch
  // never fired) is still an hour-open proposal: the any-time idiom or the
  // day alone carries it. Fixed-counter on a bare day relayed "предложи
  // термин: Сабота" and asked the client to ACCEPT a term nobody fixed.
  // Any-hour signal: the any-time idiom family (било кое/кога, fused
  // "bilokoga", whenever-forms "кога сакаш/год/сакате", "цел(о) ден/време")
  // or a refusal clause — an owner who refuses and names a day is offering
  // that day open. (Sweep owner-whole-day gaps: "koga sakas", "koga god",
  // "celo vreme sum sloboden", fused "bilokoga".)
  const anytime = ANYTIME_RE.test(text);
  const bareDayNoClock = !!timeStr && !wholeDay
    && !OWNER_CLOCK_RE.test(timeStr) && !OWNER_DAY_PART_RE.test(timeStr)
    && !/\d/.test(timeStr);
  const isWholeDay = wholeDay || (bareDayNoClock && (anytime || refusalIdx >= 0));
  // A parsed term that already carries an hour (including the bare "petok 18"
  // form above) IS a clock — without this the fixed counter fell back to the
  // bare refusal and the owner's alternative was dropped.
  const hasClock = (typeof time === 'string' && /\d/.test(time))
    || (scoped !== text && scoped.length > 0
      ? new RegExp(OWNER_CLOCK_RE.source, OWNER_CLOCK_RE.flags.replace('g', '')).test(scoped)
      : OWNER_CLOCK_RE.test(text));
  // THE HOUR HE OFFERS OUTRANKS THE ONE HE REFUSES (the [17:13] capture):
  // «НЕ МОЖЕ ВО 7 … 6 АКО САКАТЕ» parsed 7 as the counter-proposal (a plain
  // clock read finds the refused number first), so the owner who had just
  // accepted 18:00 was filed against 19:00 — the hour he refused. A number
  // carrying a permission word is his offer; it wins, whatever the refusal
  // clause contains.
  const offered = ownerPermissionHour(text);
  // A NEGATED availability NEVER agrees (the [09:57] sibling): the agreement
  // family matches the bare predicate, so «NE E DOSTAPNA» used to read as
  // «da, available» and lock a visit the owner had just refused.
  const negAvail = OWNER_NEG_AVAILABILITY_RE.test(t);
  // THE OWNER'S CLOSING WORDS ARE A VERDICT (the [04:48] capture):
  // «ПОТВРДЕНО, ВЕ ЧЕКАМ» / «ДОГОВОРЕНО» / «СРЕДЕНО» / «ЗАПИШАНО» / «ВАЖИ»
  // confirm the term; «ОТКАЖАНО» cancels it. A NEGATED confirmation
  // («НЕ Е ПОТВРДЕНО», «НЕ ВАЖИ») is never agreement — it reads as the
  // refusal it is.
  const negConfirm = OWNER_NEG_CONFIRM_RE.test(text);
  const confirmed = !negConfirm
    && (OWNER_CONFIRM_PAST_RE.test(text) || OWNER_CONFIRM_KEPT_RE.test(text));
  const cancelled = OWNER_CANCEL_RE.test(text);
  const agree = !cant && !negAvail && !negConfirm && !cancelled
    && (OWNER_AGREE_RE.test(t) || confirmed);
  const disagree = cant || negAvail || negConfirm || cancelled
    || matchesBoth(OWNER_DISAGREE_RE, t);
  // AN OWNER'S QUESTION IS NOT A VERDICT (the [09:57]/[10:02] capture). The
  // owner wrote «TOA E DENES TAKA ?» and then «DALI PRASUVATE ZA DENES ?» —
  // he was checking WHAT HE HAD BEEN ASKED, and the parser read the day word
  // in each message as a counter-proposal: the verdicts «counter (Денес)»
  // went out, the second one was relayed to the client as «Сопственикот не е
  // во можност за посета во Петок, 06.11.2026 во 17:00. Има друг предлог:
  // Петок, 06.11.2026» — refusing the very term he was asking about and
  // proposing it back with no clock. Worse, «DALI E SLOBODNA ?» would have
  // matched the agreement family ('slobodna') and LOCKED A VISIT nobody
  // confirmed.
  // A question is a proposal only when it OFFERS something: a real clock, an
  // any-time idiom, or a modal frame («MOZE VO SABOTA ?»). Everything else
  // stays unanswered here, so the owner gets an ANSWER (pipeline
  // ownerQuestionReply) and the client hears nothing — the owner's own rule:
  // only a given or declined time frame reaches the client.
  if (isOwnerQuestion(text) && !(hasClock || ANYTIME_RE.test(text)
    || (timeStr !== undefined && OWNER_MODAL_RE.test(text)))) {
    return undefined;
  }
  // AN AVAILABILITY ANSWER IS NOT THE TERM (the [23:41] capture). «DOSTAPNA E
  // DA» belongs to the answer seam (ownerQuestionReply → ack + term question);
  // it must never resolve the check, because that is what pushed the client
  // into a «Договорена посета … во 17:30» the owner never agreed to.
  if (isOwnerAvailabilityOnly(text)) return undefined;
  // Same-time confirmation or plain agreement → ok (accept the client's time).
  // locMatches is transliteration-aware: "utre po 18:00" === "утре по 18:00".
  if (agree && (!time || (proposedTime && ownerSaysSameTerm(proposedTime, timeStr ?? '')))) {
    return withPrice({ status: 'ok', ownerTime: proposedTime });
  }
  // A positively proposed DIFFERENT time → counter-proposal, EVEN when the
  // owner also refuses the proposed time ("denes nema da mozam. utre vo 16:00 ?"
  // = can't today, TOMORROW at 16:00 — a counter, never an ok on the old time).
  // The owner often types Latin ("petok vo 11") — the relay reads Cyrillic.
  // A refusal with only the refused day ("денес нема да можам" — no clock, no
  // alternative) is a BARE counter, not a proposal of the refused day itself.
  // A DIFFERENT HOUR HE OFFERS OUTRANKS THE ONE HE REFUSES. Equality with the
  // term on the table falls through to the ordinary readers, so «MOZE VO
  // 19:00» against 19:00 is still the agreement it is.
  const proposedClock = proposedTime ? /(\d{1,2}):(\d{2})/u.exec(proposedTime) : null;
  const proposedHour = proposedClock ? visitClockHour(Number(proposedClock[1])) : undefined;
  if (offered !== undefined && (proposedHour === undefined || offered !== proposedHour)) {
    // THE DAY HE NAMES RIDES THE HOUR (the reversed «samo vo 11 vo petok»):
    // the permission-hour reader matches «samo vo 11» and returned the bare
    // clock, dropping the day that FOLLOWS it — the relay then asked the
    // client to accept «во 11:00», a term nobody fixed to a day. When the
    // parsed term names the same hour AND carries a day, it is the answer.
    const dayHour = timeStr ? /(\d{1,2})(?::\d{2})?/u.exec(timeStr) : null;
    const dayHourValue = dayHour ? visitClockHour(Number(dayHour[1])) : undefined;
    // A DAY WORD, not just any letter: «МОЖЕ ВО 6» parses to «ВО 6», whose
    // «ВО» is a letter but not a day — reading it as one relayed the raw
    // shorthand instead of the app's «во 18:00».
    const sameHourWithDay = dayHourValue === offered
      && OWNER_DAY_RE.test(timeStr ?? '') && !/^\s*(?:vo|во)\b/iu.test(timeStr ?? '');
    // THE APP'S OWN SPELLING: a Latin «vo» does not survive the day-merge in
    // the handler, which then stored the PROPOSED term as the owner's counter.
    return withPrice({
      status: 'counter',
      ownerTime: sameHourWithDay
        // …and the connector is the app's own «во» whichever script the owner
        // typed it in: a Cyrillic day word is not transliterated, so its Latin
        // «vo» would otherwise reach the client («Петок vo 11»).
        ? normalizeTimePhrase(timeStr as string).replace(/(?<!\p{L})vo(?!\p{L})/giu, 'во')
        : `во ${String(offered).padStart(2, '0')}:00`,
    });
  }
  if (time && (!disagree || hasClock)) {
    // THE SAME TERM IS NEVER A COUNTER: an owner who names exactly the hour on
    // the table («НЕКА БИДЕ 5» when 17:00 was asked) has AGREED. Treated as a
    // counter it relayed «има друг предлог: Петок во 17:00» — the client was
    // asked to accept the term he had already offered.
    if (!isWholeDay && !disagree && proposedTime && timeStr
      && ownerSaysSameTerm(proposedTime, timeStr)) {
      return withPrice({ status: 'ok', ownerTime: proposedTime });
    }
    const v = withPrice({ status: 'counter', ownerTime: normalizeTimePhrase(timeStr ?? '') });
    // Key present ONLY when true — an explicit `undefined` breaks deepEqual
    // verdict comparisons and reads as set-but-empty in the relay.
    return isWholeDay ? { ...v, canAcceptWholeDay: true } : v;
  }
  // …AND A NEGATED BOUND IS THAT ALTERNATIVE (the [04:36] capture): «NE MOZAM
  // PRED 5» = from 5 on. Read before the bare-refusal fallback so the hour the
  // owner gave reaches the client instead of a dead-end «не е во можност».
  const notBefore = detectOwnerNotBefore(text);
  if (disagree && !timeStr && notBefore) {
    return withPrice({ status: 'counter', ownerTime: normalizeTimePhrase(`posle ${notBefore}`) });
  }
  // WHOLE-DAY counter: refusal + a later day with no clock — the dropped-day
  // bug made Lina relay "не може во тој термин" and re-ask from zero while
  // the owner had just OFFERED the whole day. The day rides to the client.
  // …BUT THE PROPOSED DAY IS NOT AN OFFER (the [10:32] owner turn): «НЕМА ШАНСИ
  // ВО ПЕТОК» names the day he is REFUSING, so relaying «Friday, whole day»
  // proposes the refused term back. A DIFFERENT day is an offer, and so is the
  // same day with an ANY-TIME idiom («NE MOZAM TOGAS . PONEDELNIK BILO KOE
  // VREME MI ODGOVARA» — the clock is refused, the whole day is offered); only
  // a bare refusal of the day on the table falls through to the bare counter
  // below, where the OWNER is asked for a term of his own.
  const refusedOwnDay = !!proposedTime && !!timeStr && !anytime
    && locMatches(timeStr, proposedTime);
  if (isWholeDay && timeStr && !refusedOwnDay) {
    return withPrice({ status: 'counter', ownerTime: normalizeTimePhrase(timeStr), canAcceptWholeDay: true });
  }
  // Can't do the proposed time → counter. BEFORE falling back to the clock-less
  // shape, read the hour he OFFERED beside the refusal.
  // A HOUR OFFERED WITH A PERMISSION WORD IS AN ANSWER IN EITHER SHAPE — with
  // a refusal («НЕ МОЖЕ ВО 7 … 6 АКО САКАТЕ») and on its own («6 АКО САКАТЕ»,
  // «АКО САКАТЕ 6»). The clock-less counter is the LAST resort, never the
  // first reading of a man who named an hour.
  if (disagree) return withPrice({ status: 'counter' });
  if (agree) return withPrice({ status: 'ok', ownerTime: proposedTime });
  return undefined;
}

// ── Owner reply to the Turn-0 ADDRESS confirmation ──────────────────────────
// "Да, адресата е точна" / "ne, adresata e ..." / "точна е, само улицата е
// Васил Стефановски 16". Deterministic so the TUI owner seam resolves the
// address_confirm turn without any LLM.

export interface OwnerAddressReply {
  /** 'confirm' = address is correct; 'correct' = a new address was supplied. */
  status: 'confirm' | 'correct';
  /** The corrected address text (status 'correct' only). */
  address?: string;
}

// THE YES FAMILY IS SHARED (src/llm/assent.ts): the lane used to spell its own
// list and knew «точна» + the h-digraph «tochno» but not the h-less «tocno» an
// owner types on a phone — the [18:35] capture answered «tocno» and was asked
// again. The potvrda stems stay here (they are address-turn-specific).
const ADDR_CONFIRM_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${assentSource('yes', 'address')})(?![\\p{L}\\p{N}])`
  + '|потврд[уув]{1,2}[уув]{0,2}[аa]?|potvrduvam|potvrduva|potvrda|потврд[аa]',
  'iu',
);
const ADDR_CORRECT_RE =
  /(?:^|[\s,.;:!?])(?:не|ne)(?:$|[\s,.;:!?])|(?:не\s+е|ne\s+e|није|nije)\s+(?:точн|тачн|tochn|tocn|tacn)|(?:не|ne)\s+(?:точно|tochno|tocno|тоцно)|адресата\s+(?:не\s+)?(?:е\s+)?(?:погрешн|druga|друга|нова|nova|promena|промен[аa])|укажав|корегиран/iu;
// «друга», «нова», «промена» are the owner ANNOUNCING a correction, not the
// correction itself: applying them as the street is the sibling of the
// «tocno» defect (a bogus address on file instead of one more question).
const ADDR_PLACEHOLDER_RE = /^(?:друга(?:та)?|нова(?:та)?|промена|promena|nova|druga|погрешн\p{L}*|грешн\p{L}*|gresn\p{L}*|pogresn\p{L}*)$/iu;

/**
 * Parse the OWNER's answer to the Turn-0 address confirmation.
 * Agreement ("да, точна е") → confirm. Anything naming a street/number or
 * opening with a negation → 'correct' with the rest of the message as the
 * address text. undefined = not understood (repeat the question).
 */
export function detectOwnerAddressReply(text: string): OwnerAddressReply | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const negation = ADDR_CORRECT_RE.test(t);
  const agreement = ADDR_CONFIRM_RE.test(t);
  // A street-shaped token (word + house number) or a negation both mean the
  // owner is CORRECTING. "ne, Vasilsil Stefanovski 16" → correct with address.
  const streetLike = /\p{L}{2,}[\.\s]+\d{1,4}[а-ѕa-z]?(?:\/\d+)?/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:ул\.?|ul\.?|улица|ulica)\s*\S+/iu.test(t);
  if (negation || streetLike) {
    // Strip a leading agreement marker ("да, but actually..." is still a fix).
    const cleaned = t
      .replace(/^\s*(?:да|da|ок|ok)[,\s]+/iu, '')
      .replace(/^\s*(?:не,?\s*)?(?:адресата\s+(?:е\s+)?(?:не\s+)?|ne,?\s*(?:adresata\s+)?(?:e\s+)?)/iu, '')
      .replace(/^\s*(?:точн[ао]\s+е,?\s*|тачна\s+е,?\s*|tochna\s+e,?\s*|tacna\s+e,?\s*)/iu, '')
      .replace(/^\s*(?:улица(?:та)?\s+(?:е\s+)?|ulica(?:ta)?\s+(?:e\s+)?)/iu, '')
      .replace(/^\s*(?:само\s+|samo\s+)/iu, '')
      .replace(/^\s*(?:тоја\s+е\s*|tоa\s+e\s*)/iu, '')
      .trim();
    // A NEGATION WITH NOTHING TO PUT IN ITS PLACE ASKS THE QUESTION AGAIN:
    // «ne e tocno» says the address is wrong and never says the right one; the
    // old arm filed the negation itself as the street. Content is a word that
    // is neither a placeholder («друга», «промена») nor an assent token.
    const words = cleaned.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const carriesPlace = words.some(w => w.length >= 3 && !ADDR_PLACEHOLDER_RE.test(w)
      && detectPolarity(w, { lane: 'address' }) === undefined);
    if (!streetLike && !carriesPlace) return undefined;
    return { status: 'correct', address: cleaned || t };
  }
  // THE ANSWER ITSELF IS READ THROUGH THE SHARED FAMILY, with negation winning:
  // «ne e tocno» is never a confirmation, whatever token it contains.
  if (agreement && detectPolarity(t, { lane: 'address' }) === 'yes') return { status: 'confirm' };
  return undefined;
}

export interface WhereIsQuestion {
  place: string;   // the named place ('' when the client means the last shown property)
  generic: boolean;
  /** The message names a property by something OTHER than its EB ("кај
   *  Димитар Миладинов", "гарсоњерата", "овој од 99000"). The handler must
   *  run the mention resolver over the DISCUSSED set before falling back to
   *  "last shown" — the 12:33 rule. */
  mention?: boolean;
}

// "каде е X?" — verb family is tolerant: any of се наоѓа / наоѓа / naogja /
// naoga / naogjaa (doubled-vowel typo) / наоѓаат / naogjaat (person endings) /
// ѓ→г/ј letter swaps, plus bare е / e / се / se / is. A tolerant verb token is
// essential: if only "kade se" matched, the leftover verb fragment ("naogjaa 76")
// would be mistaken for a place name and the EB lookup would never fire. The
// lookahead keeps the boundary so "каде е?" (no place) still yields empty rest.
// DATIVE-CLITIC SLOT (the [23:50] capture): "каде ви се наоѓа 77?" /
// "kade vi se naogja 77?" — a possessive clitic between каде and the verb.
// Without this slot the optional "се" never lines up and the verb alternation
// starts at "ви", so a textbook where-is question matched NOTHING and the
// pipeline answered with the generic service prompt. The clitic is a FILLER,
// never a place: exactly one, from the dative/reflexive set. The
// адресата/локацијата family is still owned by KADE_ADDR_NOUN_RE above.
// DATIVE-CLITIC SLOT (the [23:50] capture): "каде ви се наоѓа 77?" /
// "kade vi se naogja 77?" — a possessive clitic between каде and the verb.
// Without this slot the optional "се" never lines up and the verb alternation
// starts at "ви", so a textbook where-is question matched NOTHING and the
// pipeline answered with the generic service prompt ("Може ли да ми кажете
// дали Ве интересира купување или изнајмување на имот?"). The clitic is a
// FILLER, never a place: exactly one, from the dative/reflexive set. The
// адресата/локацијата family is still owned by KADE_ADDR_NOUN_RE above.
const WHERE_IS_RE = /(?:^|\s)(?:каде|kade|где|gde|where|кај|kaj)\s+(?:поточно|потoчno|potocno|точно|tocno|tochno|ориентино|ориентирно|приближно|бас|bas)?\s*(?:(?:ми|му|ви|ти|ни|им|си|mi|mu|vi|ti|ni|im|si)\s+)?(?:(?:се|se)\s+)?(?:нао[ѓгјj]?[аa]{1,3}[тмшtm]?|naog?j?[аa]{1,3}[тмшtm]?|е|e|се|se|is)(?=\s|[?!.]|$)/iu;
// A bare "каде?" / "kade ?" means "where [is it]?" — the last shown property.
const WHERE_BARE_RE = /^(?:каде|каде|где|где|кај|кај|wхере)\s*\??\s*$/iu;
// "што има во близина?" / "what's nearby?" — NEARBY questions about the last shown property.
// "blizina/близина" MUST be preceded by a preposition (во/в/near) to avoid
// matching "има близина" (there's a closeness) or random mentions.
// "something else (well-known)?" family — client wants a MORE RECOGNIZABLE
// nearby landmark than the one just given. Grammar:
//   [drugo/druго] × [nesto] × [poznato]   |   nesto × poznato   |   poznato × mesto
// Word-boundary guarded so "запознаен" (contains "познат") never triggers.
const NEARBY_ALT_RE = new RegExp(
  '(?<![\\p{L}])' +
  '(?:' +
  // 'drugo nesto poznato?' — requires poznato; bare 'drugo nesto' is too
  // broad and catches search queries ('drugo nesto poeftino' = something
  // cheaper, not a landmark question).
  '(?:друго|друго)\\s+(?:нешто|несто)\\s+(?:познат[ао]|познат[ао]?)' +
  '|' +
  '(?:нешто|несто)\\s+(?:познат[ао]|познат[ао]?)' +
  '|' +
  '(?:познат[ао]|познат[ао]?)\\s+(?:место|место)' +
  // 'што уште има познато во реонот' / 'што уште има познато'
  '|' +
  'што\\s+уште\\s+има\\s+познат' +
  // 'кое познато место е во близина'
  '|' +
  'кое\\s+познат' +
  // 'какво познато има' / 'што познато има'
  '|' +
  '(?:што|какво|кој|кое)\\s+познат' +
  // 'што друго познато' / 'друго познато'
  '|' +
  '(?:друго\\s+)?познат' +
  // 'познати места' / 'познати локации'
  '|' +
  'познат[иае]\\s+(?:места|локации|објекти)' +
  // 'ube poznato' / 'poznato mesto' / 'poznata lokacija'
  '|' +
  'poznato\\s+(?:mesto|lokacija|places?)' +
  '|' +
  'poznata\\s+(?:lokacija|mesto)' +
  '|' +
  'poznati\\s+(?:mesta|lokacii|places)' +
  // 'what else is known' / 'what is known nearby'
  '|' +
  'what\\s+else\\s+(?:is\\s+)?(?:known|poznato)' +
  '|' +
  'what\\s+(?:is\\s+)?(?:known|poznato)\\s+nearby' +
  // 'kazi mi sto poznato ima' / 'кажи ми што познато има'
  '|' +
  '(?:кажи|kazi)\\s+(?:ми\\s+)?(?:што|sto)\\s+познат' +
  // 'уveal e poznato' / 'uvek poznato'
  '|' +
  '(?:уше|ushе|уште|uste)\\s+има\\s+познат' +
  // 'okolina' / 'околина' / 'reon' / 'реон' with poznato
  '|' +
  'познат[аои]?\\s+(?:во|vo|на|na)\\s+(?:реон|reon|околина|okolina|близина|blizina)' +
  '|' +
  '(?:во|vo|на|na)\\s+(?:реон|reon|околина|okolina)\\s+.*\\s+познат' +
  ')',
  'iu');

const NEARBY_RE = /(?:што|што|што|wхат|кој|кое|кој|кое)\s+(?:има|има|хаве|имате)\s+(?:во|во|v|неар)\s+(?:близина|близина|вицинитy)|(?:во|во|v|неар)\s+(?:близина|близина|вицинитy)(?:\s*\?|$)|wхат\s+(?:ис\s+)?неарбy|цо\s+је\s+(?:v\s+)?близини/iu;
const WHERE_IS_DETERMINER = /^(?:тоа|toa|тој|toj|таа|taa|ова|ova|оваа|ovaa|овој|ovoj|она|ona|онаа|onaa|оној|onoj|the|that|it)(?:\s+|$)/iu;
// Generic referents = the last shown property, not a named place.
const WHERE_IS_GENERIC =
  /^(?:деловниот простор|delovniot prostor|деловен простор|deloven prostor|локалот|lokalot|локал|lokal|станот|stanot|стан|stan|куќата|kukjata|kukata|куќа|kukja|kuka|зградата|zgradata|зграда|zgrada|имотот|imotot|имот|imot|објектот|objektot|објект|objekt)$/iu;
// Non-place words that happen to follow "каде е" ("до каде е цената?") —
// those are NOT place questions and must fall through to normal handling.
const WHERE_IS_BLACKLIST =
  /^(?:цената|cenata|цена|cena|евра|evra|киријата|kirijata|кирија|kirija|бројот|brojot|број|broj|шифрата|sifrata|шифра|sifra|достапен|dostapen|достапна|dostapna|сместен|smesten|сместена|smestena|паркингот|parkingot|паркинг|parking)$/iu;
// PRECISION / APPROXIMATION adverbs that MODIFY a where-is question instead of
// naming a place ("каде се наоѓа ТОЧНО", "kade e POTOCNO", "од прилика каде").
// They are never a location, so they must be stripped from `rest` before the
// place is read — left in, they become the "place" the handler then fails to
// resolve (the [08:26] class: "zdravo 73 kade se naogja tocno" was answered
// with "Тоа место не ми е познато во нашата база" for a property that IS in
// the feed). Note the same principle already holds PRE-verbally —
// 'kade tocno se naogja ?' is generic, not the place "tocno".
const WHERE_IS_PRECISION =
  /(?:^|[\s,]+)(?:каде\s+)?(?:точно|тоцно|поточно|tochno|tocno|potochno|potocno|приближно|priblizno|одприлика|odprilika)(?=$|[\s,?.!])/giu;
// A PURPOSE CLAUSE IS NOT A PLACE (the [09:12] capture). The client asked
// «moram da znam kaj se naogja za da odlucam da go posetam» — he wants to know
// WHERE IT IS so he can decide whether to visit. The extractor read his reason
// as the place ("za da odlucam da go posetam"), so the lane never reached its
// generic branch (the one that honours the EB he had just been discussing) and
// the junk-place fallback answered about the LAST CARD of the batch — EB 85 in
// Ново Лисиче, while the whole conversation was about EB 84 in Центар.
// The tell is grammatical: a bare «да/da» (with or without «за/za») opens an
// INTENT clause — a verb the client intends (da odlucam, da go posetam,
// da vidam, da odam) — and no place name starts that way. Both scripts are
// covered because normalizeMc is not applied to the tail; the lookahead keeps
// real names that merely BEGIN with the syllables (Даут пашин амам, Даме
// Груев) intact — those continue with a letter, which the clause cannot.
const PURPOSE_CLAUSE_RE = /(?:^|[\s,]+)(?:за\s+|za\s+)?(?:да|da)(?![\p{L}\p{N}]).*$/iu;

/**
 * "каде е X?" — a question about a PLACE's whereabouts ("каде е Палома
 * Бјанка?", "каде се наоѓа тој стан?", bare "каде?"). This is NEVER a
 * search for properties IN X — treating it as one produced the bogus
 * "exhausted all properties in Палома Бјанка" reply. Returns the extracted
 * place, or { generic: true } when the client means the last shown property.
 */

const PROPERTY_TYPE_END_RE = /(?:гарсоњер(?:ата|та|а)|гарсоњер(?:а|a|ата|та)|стан(?:от)?|стан(?:от)?|куќ(?:ата|а)|куќ(?:ата|a|e)|дуќ(?:анот?|ан)|дукѓан(?:от?|а?)|лок(?:алот?|ал)|локал(?:от?|а?)|делов(?:ниот|ниот|ен)|деловен(?:\s+простор)?|објект(?:от)?|објект(?:от)?|зград(?:ата|а)|зград(?:ата|а?)|имот(?:от)?|имот(?:от)?|плац(?:от)?|плац(?:от)?)$/iu;
const WHERE_IS_BLACKLIST_START = /^(?:цената|цената|циената|цена|цена|циена|колк[ао]|колко|колку|колку|бројот|бројот|број|број|шифрата|сифрата|шифра|сифра|достапен|достапен|достапна|достапна|сместен|сместен|сместена|сместена)/iu;

export function detectWhereIs(text: string): WhereIsQuestion | undefined {
  // THE OBSERVED TYPO FOLD runs before the map/lane tests: «cate e» is the
  // client's «kade e» (the where-grammar then reads it as a location ask).
  text = foldKnownTypos(text);
  const compactKey = compactFold(text);
  const compactEng = text.toLowerCase().replace(/[^a-z]+/gu, '');
  // FEE-TRAFFIC STAND-DOWN (the [22:03] capture: "KAJ SE VIDELO PARI ZA
  // OTVARANJE STAN" — a challenge about the visit fee). The extractor below
  // read the whole clause as a PLACE ("VIDELO PARI ZA OTVARANJE STAN"), the
  // lookup missed, and the session's landmark rotation answered with a map pin
  // for a place the client never asked about. A fee challenge is never a
  // location question: stand down so the fee ladder owns the turn.
  if (isFeeTraffic(text)) return undefined;
  // Generated extension — 'where-is' family (see scripts/propose-stems.ts):
  // na koja ulica / vo koj kvart / kazete tochna adresa ...
  if (extFires('where-is', text)) return { place: '', generic: true };
  if (matchesBoth(WHERE_BARE_RE, text)) return { place: '', generic: true };
  // "што има во близина?" / "what's nearby?" — treated as "where is it?" for the last shown property.
  // …UNLESS THE ASK NAMES ITS OWN PLACE (the 2026-12-11 [19:21] capture):
  // «ШТО ИМА ВО БЛИЗИНА НА ПАРТИЗАНСКА» names a street, and this generic
  // reading answered it with the last flat's landmark («Евидентен број 66 се
  // наоѓа во близина на СЈО»). The object after the proximity phrase decides:
  // a property/deictic word («зградата», «станот») is still about the flat on
  // the table, anything else is a PLACE ask and belongs to the place or
  // street lane (which own the map the suburb/street needs).
  if (matchesBoth(NEARBY_RE, text)) {
    const obj = text.match(/(?:бли[зж]ин\p{L}*|близу|околу)\s*(?:на|до|кај)?\s+(.+)$/iu)?.[1] ?? '';
    const firstWord = obj.split(/[^\p{L}\p{N}]+/u)[0] ?? '';
    if (firstWord && !matchesBoth(WHERE_IS_GENERIC, firstWord)) return undefined;
    return { place: '', generic: true };
  }
  // "drugo nesto poznato?" / "nesto poznato?" / "poznato mesto?" — the client
  // wants the NEXT recognizable nearby landmark: advance the rotation.
  if (matchesBoth(NEARBY_ALT_RE, text)) return { place: '', generic: true };
  // "каде точно се наоѓа?" / "where exactly is it?" — a generic where-is
  // that should get a nearby landmark, not the privacy protocol.
  if (isKadeTocno(text)) return { place: '', generic: true };

  // ===== GRAMMAR RULE: the whole "каде … адресата/локацијата" family =======
  // Macedonian location questions are combinatorial:
  //   каде × [точно|поточно] × [ми|му|и] × [е|би|ке|се наоѓа] × [адресата|локацијата]
  // Enumerating phrases always lags real speech — this filler-token loop
  // covers EVERY combination, including phrasings nobody predicted
  // ("kade mu e lokacijata", "каде адресата?", "kade samo e adresata").
  // Any каде-prefixed question whose object is an address/location noun
  // gets landmark rotation. Explicit demands WITHOUT каде ("дај ми ја
  // адресата", "улица и број") still hit EXACT_ADDRESS.
  // NOTE: улиц(ата) deliberately excluded — "каде е улицата Партизанска?"
  // is a named-place query, not a generic where-is about THE property.
  if (matchesBoth(KADE_ADDR_NOUN_RE, text)) return { place: '', generic: true };

  // ===== SECONDARY CHECK: Missing patterns not caught by WHERE_IS_RE =====
  // These cover property-type variants ("каде е вилата?"), smesten variants,
  // typos, and follow-up phrases ("да ама која улица") that the main regex
  // misses because they lack a "каде" prefix or have unexpected structures.
  const lower = text.toLowerCase();
  const norm = normalizeMc(text); // Cyrillic-canonical — covers Latin inputs via Cyrillic entries
  const whereIsSecondary = [
    // Property type variants
    'каде е имотот', 'kade e imotot',
    'каде е станот', 'kade e stanot',
    'каде е куќата', 'kade e kukata',
    'каде е вилата', 'kade e vilata',
    'каде е локалот', 'kade e lokalot',
    // NOTE: 'каде е тоа' intentionally OMITTED — the main WHERE_IS_RE handles
    // "каде е тоа X?" by stripping "тоа" via WHERE_IS_DETERMINER and
    // extracting X as the place. Adding it here would break place extraction.
    // Smeten variants (blacklisted in WHERE_IS_BLACKLIST but valid WHERE_IS)
    'каде е сместен', 'kade e smeten',
    'каде е сместена', 'kade e smetena',
    'каде е сместено', 'kade e smeteno',
    // Formal location variants
    'каде се наоѓа имотот', 'kade se naogja imotot',
    'каде се наоѓа станот', 'kade se naogja stanot',
    'каде се наоѓа куќата', 'kade se naogja kukata',
    // "каде во X се наоѓа" — where in X is it (area-qualified)
    'каде во центар се наоѓа', 'kade vo centar se naogja',
    'каде во аеродром се наоѓа', 'kade vo aerodrom se naogja',
    'каде во карпош се наоѓа', 'kade vo karpos se naogja',
    'каде во водно се наоѓа', 'kade vo vodno se naogja',
    'каде во кисела вода се наоѓа', 'kade vo kisela voda se naogja',
    'каде во центар е', 'kade vo centar e',
    'каде во аеродром е', 'kade vo aerodrom e',
    // Typo variants
    // "каде му е адресата/локацијата" — CORRECT spellings. These MUST live
    // here (not just in EXACT_ADDRESS_RE): any phrase starting with каде/kade
    // is a where-is question and gets Landmark #1. Without this, the
    // EXACT_ADDRESS_RE branch '(?:каде)...(?:му\s+)?(?:е)\s+(?:адресата|локацијата)'
    // captures them and the client gets the privacy protocol instead of the
    // landmark — same question, different phrasing, different answer.
    'каде му е адресата', 'kade mu e adresata',
    'каде му е локацијата', 'kade mu e lokacijata',
    'каде му е локација', 'kade mu e lokacija',
    'каде му е адерасата', 'kade mu e aderasa',
    'каде се наога имотот', 'kade se naoga imotot',
    'каде се наога станот', 'kade se naoga stanot',
    'каде се наога куќата', 'kade se naoga kukata',
    // FOLLOW-UP PHRASES (trigger landmark rotation, not protocol)
    'да ама која улица', 'da ama koja ulica',
    'да ама кој број', 'da ama koj broj',
    'да ама каде точно', 'da ama kade tocno',
    'да ама каде поточно', 'da ama kade potocno',
    'добро ама каде е', 'dobro ama kade e',
    'добро ама која улица', 'dobro ama koja ulica',
    'добро ама кој број', 'dobro ama koj broj',
    'се согласувам ама адресата', 'se soglasuvam ama adresata',
    'а која е адресата', 'a koja e adresata',
    'а улица и број', 'a ulica i broj',
    'а точно каде', 'a tocno kade',
    'а поточно каде', 'a potocno kade',
    'а која е точната локација', 'a koja e tocnata lokacija',
    'добро а каде е', 'dobro a kade e',
    'да а каде е', 'da a kade e',
    // "каде по точно" — the 'по' between каде and точно defeats the main regex
    'каде по точно', 'kade po tocno',
    'каде по поточно', 'kade po potocno',
    // bare "каде поточно / kade potocno?" with no verb after
    'каде поточно ?', 'каде поточно?', 'kade potocno ?', 'kade potocno?',
    // Nearby-area follow-ups ("what else is nearby?")
    'што уште има во околината', 'sto uste ima vo okolinata',
    'што има околу', 'sto ima okolu',
    'што уште има околу', 'sto uste ima okolu',
    'што друго има', 'sto drugo ima',
    'што друго е околу', 'sto drugo e okolu',
    'кои објекти има', 'koi objekti ima',
    'какви објекти има', 'kakvi objekti ima',
    'какво има околу', 'kakvo ima okolu',
    'што е во близина', 'sto e vo blizina',
    'што уште е во близина', 'sto uste e vo blizina',
    'кој е во близина', 'koj e vo blizina',
    'кои се во близина', 'koi se vo blizina',
    // ── кои/какви објекти се/има (which/what objects are/has) ──
    'кои објекти се тука', 'koi objekti se tuka',
    'какви објекти се тука', 'kakvi objekti se tuka',
    'кои објекти се околу', 'koi objekti se okolu',
    'какви објекти се околу', 'kakvi objekti se okolu',
    'кои објекти се близу', 'koi objekti se blizu',
    'какви објекти се близу', 'kakvi objekti se blizu',
    'кои објекти има тука', 'koi objekti ima tuka',
    'какви објекти има тука', 'kakvi objekti ima tuka',
    'кои објекти има околу', 'koi objekti ima okolu',
    'какви објекти има околу', 'kakvi objekti ima okolu',
    'кои објекти има близу', 'koi objekti ima blizu',
    'какви објекти има близу', 'kakvi objekti ima blizu',
    // ── кои/какви други објекти (which/what other objects) ──
    'кои други објекти се тука', 'koi drugi objekti se tuka',
    'кои други објекти има', 'koi drugi objekti ima',
    'кои други објекти има околу', 'koi drugi objekti ima okolu',
    'какви други објекти се тука', 'kakvi drugi objekti se tuka',
    'какви други објекти има', 'kakvi drugi objekti ima',
    // ── што + се наоѓа (what is located) ──
    'што се наоѓа околу', 'sto se naogja okolu',
    'што се наоѓа тука', 'sto se naogja tuka',
    'што е тука', 'sto e tuka',
    // ── уште/друго што (more/other what) ──
    'уште што има', 'ste sto ima',
    'друго што има', 'drugo sto ima',
    'уште што има околу', 'ste sto ima okolu',
    'околу што има', 'okolu sto ima',
    'околу што се наоѓа', 'okolu sto se naogja',
    // ── има ли нешто (is there something) ──
    'има ли нешто тука', 'ima li nesto tuka',
    'има ли нешто друго тука', 'ima li nesto drugo tuka',
    // ── што можеш/знаеш да кажеш за локациjата (what can/tell about location) ──
    'што можеш да ми кажеш за локациjата', 'sto mozes da mi kazes za lokacijata',
    'што знаеш за локациjата', 'sto znaes za lokacijata',
    'кажи ми за локациjата', 'kazi mi za lokacijata',
    'што е локациjата', 'sto e lokacijata',
    'каде е локациjата', 'kade e lokacijata',
    // ── одприлика кaj се наоѓа (approximately where) ──
    'одприлика кaj се наоѓа', 'odprilika kaj se naogja',
    'одприлика кade', 'odprilika kade',
  ];
  if (whereIsSecondary.some(p => lower.includes(p) || norm.includes(p))) {
    return { place: '', generic: true };
  }
  // ===== END SECONDARY CHECK =====

  // ===== PRE-VERBAL MENTION (the 12:33 class) — "KOJA MU E LOKACIJATA NA
  // STANOT KAJ DIMITAR MILADINOV ?", "kade mu e lokacijata na garsonjerata ?"
  // The location NOUN precedes the verb ("lokacijata NA stanot"), so
  // WHERE_IS_RE — which reads what FOLLOWS the verb — either misses the
  // message entirely ("kade mu e …" stalls on "mu") or captures
  // "локацијата на гарсоњерата" as a PLACE NAME, and the handler degraded to
  // the wrong-property fallback. Grammar, not phrase lists: location noun +
  // "на" + property-type noun + a question signal = the same WHERE_IS intent,
  // with WHICH property delegated to the mention resolver (mention: true).
  //
  // NARROWED (the 13:37 follow-up): only the LOCATION noun — "адресата на
  // станот" (without каде) is an exact-address DEMAND and belongs to the
  // privacy protocol, while "локацијата на гарсоњерата" is a where-is ask.
  // каде-prefixed address questions never reach this rule — KADE_ADDR_NOUN_RE
  // answers them first.
  {
    const n2 = normalizeMc(text);
    const locOnProp = /локациј[\p{L}]*\s+на\s+(?:(?:овој|оваа|тој|таа)\s+)?(?:стан|куќ|гарсоњер|имот|објект|плац|локал|деловн)/iu;
    const questionish = /\?\s*$/u.test(n2) || /(?:^|\s)(?:каде|која|кој|кое|дај|кажи|мораш|mora|moras)/iu.test(n2);
    if (locOnProp.test(n2) && questionish) return { place: '', generic: true, mention: true };
  }

  // ===== која-FAMILY LOCATION QUESTIONS (the 13:37 class) — "KOJA MU E
  // LOKACIJATA NA OVOJ KAJ UJP ?" No каде-verb, so the каде-grammar rule
  // never fires, and EXACT_ADDRESS's '(?:која … е локацијата)' branch answered
  // a where-is question with the privacy protocol. Grammar, not phrase lists:
  // која/кој + DATIVE (му/ми) + a location noun = asking where THE property
  // is — the same WHERE_IS intent, with WHICH property delegated to the
  // mention resolver. The dative is the tell: bare demands ("која е
  // адресата?") and точната-адреса demands keep their EXACT_ADDRESS
  // protocol behavior — only the possessive-carrying forms rotate landmarks.
  {
    const n3 = normalizeMc(text);
    const kojaLoc = /(?:^|\s)кој[ајое]\s+(?:му|ми|ни|ве)\s+(?:(?:е|e|би|ке|ќе)\s+)?(?:локациј|адрес)/iu;
    const precise = /(?:точн|тоцн|прецизн)/iu.test(n3);
    if (kojaLoc.test(n3) && !precise) return { place: '', generic: true };
  }

  const m = text.match(WHERE_IS_RE);
  if (!m) {
    // FUSED WHERE-IS (the generated spacing variants): «кадее», «кадесенаоѓа»,
    // «kadee», «kadesenaogja», «whereisit», «whereistheflat». Read on the folded
    // compact key, with only the generic property shapes admitted so a fused
    // named-place question is not turned into a generic one.
    // Generic where-grammar in any script/spacing: a where-word followed by
    // the copula/location verb, either standing alone or inside a longer
    // purpose sentence («мора да знам кај се наога за да знам дали е за мене»,
    // mixed-script «каj се наога», fused «кадесенаоѓа»).
    if (/(?:каде|каj|кај|где)(?:е|се|сенаог|наог)/u.test(compactKey)
      && (/(?:зада|дали|замене|задазнам|дазнам)/u.test(compactKey)
        || /^(?:каде|каj|кај|где)(?:е|сенаог|наог|се)/u.test(compactKey))) {
      return { place: '', generic: true };
    }
    if (/^where(?:is|are)(?:it|this|that|the(?:flat|property|apartment|house|one))$/u.test(compactEng)
      || /needtoknowwhere(?:is|are)?(?:it|this|that)/u.test(compactEng)
      || /where(?:it|this|that)(?:is|are)(?:now)?$/u.test(compactEng)
      || /where(?:is|are)(?:it|this|that)(?:now)?$/u.test(compactEng)) {
      return { place: '', generic: true };
    }
    return undefined;
  }
  let rest = text.slice((m.index ?? 0) + m[0].length).trim();
  rest = rest.replace(/[?!.]+$/u, '').replace(WHERE_IS_DETERMINER, '').trim();  // Strip trailing clauses after a comma — "кaj се наоѓа, за да знам дали е за мене"
  // The part after the comma is a reason/explanation, not a place name.
  rest = rest.replace(/,.*$/u, '').trim();
  // ── LINE SCOPE (the [08:26] EB 73 bug) ──────────────────────────────────
  // The place lives on the VERB's line. A newline right after it opens a NEW
  // clause or intent — "zdravo 73 kade se naogja tocno\nsakam da go vidam"
  // (I want to see it). The old code glued the two lines into ONE "place",
  // so the EB the client named BEFORE the verb was dropped entirely and the
  // handler answered "Тоа место не ми е познато во нашата база" for a property
  // that IS in the feed.
  // Only cut when the verb's own line carries real content: a question that
  // ENDS at the newline ("STANOT SO BROJ KADE SE NAOGJA?\n94") must keep its
  // next-line answer — there the number on the second line IS the place.
  {
    const nl = rest.indexOf('\n');
    if (nl >= 0) {
      const verbLine = rest.slice(0, nl).trim();
      // A verb line with no letter/digit is just punctuation ("STANOT SO BROJ
      // KADE SE NAOGJA?\n94") — the place is the NEXT line.
      rest = /[\p{L}\p{N}]/u.test(verbLine) ? verbLine : rest.slice(nl + 1).trim();
    }
  }
  // The purpose clause is stripped AFTER the line scope (a «за да» on the verb's
  // own line must not eat the EB the client wrote on the next one) and BEFORE
  // the precision qualifiers, so «kaj se naogja za da odam tocno» collapses to
  // an empty place and the generic subject resolution decides.
  rest = rest.replace(PURPOSE_CLAUSE_RE, '').trim();
  // PRECISION ADVERBS are qualifiers, not places (see WHERE_IS_PRECISION).
  // Stripped here so a bare "… KADE SE NAOGJA TOCNO" collapses to `rest === ''`
  // and falls into the pre-verbal recovery below instead of resolving the
  // placeholder word "tocno" as if it were the property. Punctuation is
  // re-stripped because the narrowing above can reveal a new tail ("76?" → "76").
  rest = rest.replace(WHERE_IS_PRECISION, ' ').replace(/[?!.]+$/u, '').trim();
  // "каде се наоѓа?" / "where is it?" — no named place after the verb.
  // BUT the place can sit BEFORE the каде-phrase ("ovoj 76 kade se naogja?"):
  // the extractor above only reads what FOLLOWS the verb, so a pre-verbal EB
  // was lost → generic:true → the handler answered about the LAST SHOWN
  // property (13:12 bug: client asked 76, got the Ѓорче Петров landmark of
  // the previously presented EB 41). Recover a trailing EB from the prefix.
  if (!rest) {
    const pre = (m.index !== undefined ? text.slice(0, m.index) : '')
      .replace(/[?!.:,;\s]+$/u, '').trim();
    const preBare = pre.replace(WHERE_IS_DETERMINER, '').trim();
    const preEb = preBare.match(/(?:^|\s)(\d{1,5})$/u);
    if (preEb) return { place: preEb[1], generic: false };
    return { place: '', generic: true };
  }
  if (WHERE_IS_GENERIC.test(rest)) return { place: '', generic: true };
  // PRE-VERBAL EB with a trailing AREA phrase ("OVOJ 57 KADE SE NAOGJA VO
  // STROG CENTAR ?"): rest captures the area, and the client's EB — the
  // REAL subject — was dropped, so the handler fell back to the session's
  // current property and served ANOTHER property's landmarks 3.2 km away
  // (the 21:51 EB 57 → Завод „Топанско поле" bug). When the prefix carries a
  // demonstrative/type-noun + number, the number IS the subject and wins.
  // Deliberately narrow: only demonstrative or type-noun anchored digits —
  // a stray number in a generic question ("стан од 80 м2 каде е?") must
  // never become an EB lookup.
  {
    const pre = (m.index !== undefined ? text.slice(0, m.index) : '').replace(/[?!.:,;\s]+$/u, '').trim();
    // Match on the NORMALIZED prefix — clients mix scripts and homoglyphs
    // ("OVOJ" with Latin o is invisible to a Cyrillic-only class).
    const preNorm = normalizeMc(pre);
    const preEb = preNorm.match(/(?:^|\s)(?:ов[ао]ј|тој|таа|станот?|куќата|имотот|локалот?|просторот)\s+(\d{1,5})$/u);
    if (preEb) return { place: preEb[1], generic: false };
  }
  // EB number: "каде е 89?" — look up directly by evidence number.
  const ebRest = rest.replace(/(?:евидентен\s+)?(?:број|broj|еб|eb)\s*/iu, '').trim();
  if (/^\d{1,5}$/.test(ebRest)) return { place: ebRest, generic: false };
  if (WHERE_IS_BLACKLIST.test(rest)) return undefined;
  if (rest.length < 3) return undefined;
  return { place: rest, generic: false };
}

// ── WHICH-SIDE / SURROUNDINGS ASK — grammar, not phrase lists ──────────────
// "od stranata na trgovskiot ili odkaj pazarceto" (the [01:29] capture): the
// client NAMES the places they can see and asks which side of them the
// property is on. Nothing in the chain claimed it, so the classifier's STAY
// path answered a LOCATION question with the closing fee pitch. The tell is a
// SIDE/DIRECTION word — „од страната“, „одкај“, „на која страна“ — or a
// NEARNESS-OR pair („поблиску до X или до Y“); the places themselves are
// whatever content words are left, and the handler resolves them against the
// real map (never by name alone: see LandmarkService.findAnchor).
//
// Written Cyrillic-canonical and tested against normalizeMc(text), so ONE
// alternation covers Latin, Cyrillic and mixed-script typing.
const SIDE_TRIGGER_SRC = '(?:од\\s+стран[аи][а-яѐ]*'          // од страната / од страна
  + '|од\\s+кој[аио]\\s+стран[аи][а-яѐ]*'  // од која страна
  + '|на\\s+кој[аио]\\s+стран[аи][а-яѐ]*'  // на која страна
  + '|кон\\s+стран[аи][а-яѐ]*'            // кон страната
  + '|одкај|од\\s+кај|накај)';            // одкај X / накај X
const SIDE_TRIGGER_RE = new RegExp(`(?<![\\p{L}\\p{N}])${SIDE_TRIGGER_SRC}(?![\\p{L}\\p{N}])`, 'iu');
// NEARNESS-OR: the client weighs two places against each other ("poblisku do
// trgovskiot ili do pazarceto"). Both halves are required — „или“ alone is
// every second search message ("do 100000 ili poevtino") and must stay out.
const NEARNESS_WORD_SRC = '(?:поблиск[а-яѐ]*|поблиз[а-яѐ]*|близу|блиску)';
const NEARNESS_WORD_RE = new RegExp(`(?<![\\p{L}\\p{N}])${NEARNESS_WORD_SRC}(?![\\p{L}\\p{N}])`, 'iu');
const OR_WORD_SRC = '(?:или)';
const OR_WORD_RE = new RegExp(`(?<![\\p{L}\\p{N}])${OR_WORD_SRC}(?![\\p{L}\\p{N}])`, 'iu');

/** Words that carry NO place identity in a side/where question: the trigger
 *  itself, prepositions, the copula, and the property nouns the client points
 *  at. Normalized-Cyrillic canonical — normalizeMc() already folded the Latin
 *  spellings into these forms. */
const SIDE_STOPWORDS = new Set([
  'од', 'на', 'во', 'до', 'за', 'со', 'кај', 'кон', 'накај', 'одкај', 'или', 'и', 'а', 'но', 'па', 'да', 'ли', 'дали',
  'е', 'се', 'би', 'ќе', 'не', 'ми', 'му', 'ви', 'ни', 'ти', 'им', 'си',
  'што', 'кое', 'кој', 'која', 'кои', 'каде', 'кадешто', 'тука', 'таму', 'тоа', 'ова', 'овој', 'оваа', 'тој', 'таа',
  'страна', 'страната', 'страни', 'страните', 'странава', 'страната', 'дел', 'делот', 'делови',
  'имот', 'имотот', 'станот', 'стан', 'куќата', 'куќа', 'гарсоњерата', 'гарсоњера', 'објектот', 'објект', 'зградата', 'зграда', 'влез', 'влезот',
  'мислам', 'сакам', 'знам', 'знаеш', 'може', 'можете', 'кажи', 'кажете', 'прашам', 'речиси', 'дали',
  'близу', 'близина', 'блиску', 'поблиску', 'поблизок', 'поблиску', 'околу', 'околината', 'наспроти', 'спроти',
  'гледа', 'гледаат', 'гледаше', 'излегува', 'лежи', 'се', 'се`наоѓа', 'наоѓа', 'наоѓаат', 'наоѓаше',
]);

// English/Latin connectors that sit INSIDE a place name and must not break it.
// They are ordinary Macedonian function words once normalized („by“→„би“,
// „my“→„ми“, „the“→…), and every one of them is short enough to trip the
// length rule too — so "castello by alikas" was cut in two, both halves
// resolved to the same place, and the answer named it as both the side AND the
// farther place. Only kept BETWEEN name words: a connector that opens a
// phrase is still a breaker.
const SIDE_NAME_CONNECTORS = new Set(['by', 'my', 'in', 'on', 'at', 'of', 'the', 'and']);

/** The place NAMES a client typed in a side question, as CONTIGUOUS name
 *  phrases: a run of words with place identity, broken by the words that carry
 *  none. Contiguity is what makes multi-word names survive — "od stranata na
 *  pizza jakomo ili odkaj ресторан буре срна" must yield the two names, not
 *  four loose words, because a head word alone ("pizza") can resolve to a
 *  DIFFERENT place than the one the client typed and the answer would then
 *  name the wrong side of the wrong place. Four words is the cap
 *  extractPoiConfirmPlace uses for multi-word names.
 *
 *  The words are taken from the RAW message, NOT the normalized one: English
 *  and brand names ("Next Rooms", "Pizza Jakomo", "Shopping Center …") must
 *  reach the map spelled the way the client typed them. normalizeMc() would
 *  transliterate those into Cyrillic, and no round trip brings "next rooms"
 *  back from "некст роомс" — the map would miss the nearest named place and
 *  the answer would name a farther one as the side. The STOPWORD test runs on
 *  the normalized form of each word, so the trigger is recognised in either
 *  script while the name keeps its own. */
function sideAnchorPhrases(text: string): string[] {
  const phrases: string[] = [];
  let cur: string[] = [];
  const flush = () => { if (cur.length) { phrases.push(cur.join(' ')); cur = []; } };
  for (const w of text.split(/[^\p{L}\p{N}]+/u)) {
    if (cur.length > 0 && SIDE_NAME_CONNECTORS.has(w.toLowerCase())) { cur.push(w); continue; }
    if (w.length < 3 || /^\d+$/u.test(w) || SIDE_STOPWORDS.has(normalizeMc(w))) flush();
    else {
      cur.push(w);
      if (cur.length >= 4) flush();
    }
  }
  flush();
  return [...new Set(phrases)].slice(0, 3);
}

/** Does the message ask WHICH SIDE / relative to places the property is?
 *  Returns the place NAMES the client named (possibly none — „на која страна
 *  е?“ names nothing, and the caller then keeps its existing answer). */
export function detectSurroundingsAsk(text: string): { anchors: string[] } | undefined {
  // «MI TREBA NESTO OD STRANATA NA AERODROM , MICURIN» (the [04:01] capture)
  // is an ACQUISITION on that side — «од страната на» is the client saying
  // WHERE he wants rows, not asking which side the flat is on. The lane
  // answered it with one property's landmark (ЕБ 77 се наоѓа во близина на…)
  // for a client who had asked for offers. A request verb + a place with no
  // definite property subject is the funnel's turn.
  if (isPlaceAcquisition(text)) return undefined;
  // A CLOCK IS NOT A DIRECTION (the [00:59] capture): «DALI KE MOZE PORANO
  // MALCE . NAKAJ 5 ?» — the client asking for an hour earlier than the
  // owner's 18:00. «накај» fired the trigger, the phrase extractor dropped the
  // digit (digits never name a place), and this lane answered a SCHEDULING
  // message with the property's landmark + a maps pin. A trigger followed by a
  // bare hour is time traffic; so is any earlier/later adjustment that names
  // an hour. Both belong to the scheduler, never to the surroundings reader.
  if (/(?:накај|nakaj|кон|kon)\s*\d{1,2}(?![.\d/])/iu.test(text)) return undefined;
  if (/(?:порано|porano|покасно|pokasno|подоцна|podocna|поскоро|poskoro)/iu.test(text)
    && /\d/.test(text)) return undefined;
  const n = normalizeMc(text);
  const sideAsk = SIDE_TRIGGER_RE.test(n);
  const nearnessAsk = NEARNESS_WORD_RE.test(n) && OR_WORD_RE.test(n);
  if (!sideAsk && !nearnessAsk) return undefined;
  return { anchors: sideAnchorPhrases(text) };
}

// ── NEARBY ASK — grammar-based detector (order-free) ────────────────────────
// The client asks what else is around the CURRENTLY DISCUSSED property:
//   "sto uste ima vo blizina?" / "sto ima drugo vo blizina na zgradata?"
//   "shto drugo ima okolu?" / "nesto drugo vo blizina?" / "ima li nesto okolu?"
// Production miss it closes: the enumerated whereIsSecondary phrases list only
// ONE word order ("sto uste ima…", "sto drugo ima…"), so "sto ima drugo vo
// blizina…" slipped through and the FSM's fee-confirmation consumed the
// message as fee agreement. Instead of adding more variants, this detector
// builds the question from grammar slots so ANY order matches:
//   subject-initial:  SUBJECT (MOD|HAVE)* FILLER NEAR
//   have-initial:     HAVE (SUBJECT|MOD)* FILLER NEAR     ("ima li nesto okolu")
//   anchor-initial:   ^ NEAR (SUBJECT|MOD|HAVE)+          ("vo blizina shto uste ima")
// WRITTEN CYRILLIC-CANONICAL ONLY and tested against normalizeMc(text) — per
// the normalize.ts contract: normalizeMc transliterates Latin (including
// mixed-script homoglyph typos like "imа") to Cyrillic, so ONE alternation
// covers every script and the homoglyph-typo class disappears structurally.
// SAFETY CORES:
//   1. The proximity anchor is REQUIRED — a bare "sto ima?" (search request)
//      can never match.
//   2. The subject is an INTERROGATIVE — "baram stan vo blizina na centar"
//      (a search wish, subject "стан") can never match.
//   3. The anchor must NOT name a target AREA — "vo blizina na Centar" is a
//      location wish owned by the search pipeline, not a nearby ask.
//   4. Chat-length cap (≤ 10 words) + exact-address priority guard.
const NB_SUBJECT = '(?:што|шт?о|несто|нешто|кое|кој|која|кои)';
const NB_MOD = '(?:уште|усте|сеуште|друго|други|дополнително|повеќе)';
// HAVE: verb + optional inverted question particle ("има", "има ли", "имат")
const NB_HAVE = '(?:има|имат|постои|најде)\\s*(?:ли)?';
// FILLER: copula/preposition or a noun head between modifiers and the anchor
// ("shto uste E vo blizina", "koi drugi OBJEKTI okolu")
const NB_FILLER = '(?:\\s*(?:е|и|на|во|објекти|станови|куќи|локали|згради|места|работи)\\s*)*';const NB_NEAR =
  '(?:во\\s+бли[зж]ин(?:а|ата|у)|бли[зж]ин(?:а|ата|у)'
  // "бликсина" — the x-for-х Viber typo of близина ("VO BLIXINA", the
  // [22:44] transcript): normalizeMc folds x→кс, producing бликсина, which
  // is no real word — safe to list beside the canonical forms.
  + '|бликсин(?:а|ата|у)'
  + '|бли[зж]у|околу|околин(?:а|ата)|околии(?:а|ата)'
  + '|наспроти|сспроти|спроти)';
const NEARBY_RE_SUBJECT = new RegExp(
  NB_SUBJECT + '(?:\\s*(?:' + NB_MOD + '|' + NB_HAVE + '))*' + NB_FILLER + '\\s*' + NB_NEAR, 'iu');
const NEARBY_RE_HAVE = new RegExp(
  NB_HAVE + '(?:\\s*(?:' + NB_SUBJECT + '|' + NB_MOD + '))*' + NB_FILLER + '\\s*' + NB_NEAR, 'iu');
// Anchor-initial: the anchor must OPEN the message and carry at least one
// following term — otherwise any text containing "во близина" would match.
const NEARBY_RE_ANCHOR = new RegExp(
  '^' + NB_NEAR + '(?:\\s*(?:' + NB_SUBJECT + '|' + NB_MOD + '|' + NB_HAVE + '))+', 'iu');
// A nearby ask is about the CURRENT property. When the anchor names a target
// AREA ("во близина на Центар") it is a SEARCH wish — the search pipeline
// owns it. The feed's own neighborhoods (Latin covered via normalizeMc).
const NEARBY_AREA_TARGET_RE = new RegExp(
  NB_NEAR + '\\s*(?:на|во)?\\s*' +
  '(?:центар|аеродром|карпош|кисела\\s+вода|водно|лисиче|ново\\s+лисиче|бутел|капиштец|ѓорче|таир|автокоманда|кисела)', 'iu');

// Companion grammar (sweep nearby): the original slot regexes require the
// proximity anchor to FOLLOW the verb, but real asks put the anchor first,
// name a specific AMENITY as the subject, or ask DISTANCE — all three classes
// went dark. Cyrillic-canonical (tested on normalizeMc output, per contract):
//   A) што/нешто + има + … ≤30 + NEAR ("shto ima blisku za pazaruvanje?",
//      "што има од продавници околу зградата?", "shto ima u okolina?")
//   B) (дали) има (ли) + AMENITY + … ≤24 + NEAR/DIST ("има ли градинка…",
//      "дали има училиште во близина?", "ima li avtobuska blisko?")
//   C) далеку/daleku + … + ? ("daleku li e pazarot od kukjata?", "далеку е до
//      автобуска станица?") — a distance question about the property.
const NB2_NEAR = '(?:бли[зс]к\\p{L}*|близин\\p{L}*|бликсин\\p{L}*|окол\\p{L}*|покрај\\p{L}*|сосед\\p{L}*|кварт\\p{L}*|комши\\p{L}*)';
const NB2_AMEN = '(?:градин|скол|учил|учили|парк|играл|прода[вз]|маркет|аптек|пазар|автобуск|супермаркет|болниц|кафи|ресторан|зград|станиц|тргов|пекар|поликлин|теретан|спортск|локалч)';
const NEARBY_RE2 = new RegExp(
  // "сто" — the colloquial h-less "shto" transliterates to СТО, not ШТО (a
  // whole dark subject class in BOTH nearby grammars until sweep nearby).
  // "што има е" — the е-verb-typo arm ("STO USTE IMA VO BLIXINA…", the
  // [22:44] transcript): има loses its final vowel and the HAVE slot dies.
  '(?:што|шт?о|сто|несто|нешто)[^.!?,\\n]{0,12}\\s*(?:има|наоѓ\\p{L}*)[^.!?,\\n]{0,30}' + NB2_NEAR +
  '|(?:што|шт?о|сто|несто|нешто)[^.!?,\\n]{0,12}\\s*е\\p{L}\\p{L}?\\s*[^.!?,\\n]{0,30}' + NB2_NEAR +
  '|(?:дали\\s+|да\\s+)?(?:има\\s*ли|има|имат)\\s*(?:ли)?\\s*(?:(?:некакв\\p{L}*|неко\\p{L}*|неколку)\\s+)?' + NB2_AMEN + '\\p{L}*(?:[^.!?\\n]{0,24}' + NB2_NEAR + '|[^.!?,\\n]{0,24}дале[кч]\\p{L}*)?' +
  '|(?:има\\s*ли|има)\\s+каде[^.!?\\n]{0,24}' + NB2_NEAR +
  '|(?:каков|каква|kakov|kakva)[^.!?,\\n]{0,16}(?:комши|комсилук|квартал|околи)' +
  // ASK-WHAT-IT'S-LIKE: the client asks how the SURROUNDINGS are, without the
  // „што има“ slots — "kako izgleda okolinata?", "kakva e okolinata?", "sto bi
  // mi kazala za sosedstvoto?" (the live-brain probe). No HAVE slot, no
  // „што“, so every other alternative missed it, the message fell through to
  // the state reply, and an LLM-down closing turn served the viewing fee over
  // a surroundings question. The shape is opinion-word + a proximity/surrounding
  // NOUN, so "kako e stanot?" still never matches.
  // („опиши“ arrives as ОПИСИ through the script bridge, „кажи/kaži“ as КАЗИ —
  // both stems are listed, not just the sh-spelling.)
  '|(?:как\\p{L}*|kak\\p{L}*|опис\\p{L}*|opish\\p{L}*|изглед\\p{L}*|izgled\\p{L}*|каз\\p{L}*|каж\\p{L}*)[^.!?,\\n]{0,20}' + NB2_NEAR +
  '|(?:дале[кч]\\p{L}*)[^.!?\\n]{0,30}\\?', 'iu');
// The NB2 alternatives tested under the cap-exemption (same regex source —
// precompiled separately because JS regexes carry lastIndex state per object).
const NEARBY_RE2_TEST = NEARBY_RE2;

/** True when the client asks what else is near the current property.
 *  Order-free (grammar slots, not enumerated variants); requires a proximity
 *  anchor so plain search wishes never match. */
export function detectNearbyAsk(text: string): boolean {
  const t = text.trim();
  // Guard: nearby asks are short chat lines (≤ 10 words). Sentences never
  // carry this shape. BUT a message with a proximity anchor has NO other
  // possible reading (a search wish names an area target — vetoed separately),
  // so the NB2 companion grammar (amenity/distance shapes, ≤30-char gaps) is
  // exempt from the cap — "shto ima blisku za pazaruvanje?" is 5 words but
  // similar distance questions run longer ([22:44] regression sweep).
  const words = t.split(/\s+/).length;
  if (words > 10) return false;
  const n0 = normalizeMc(t);
  const exempt = words <= 10 && new RegExp(NB2_NEAR, 'iu').test(n0);
  // Guard: exact-address asks keep priority — never swallow them.
  if (matchesBoth(EXACT_ADDRESS_RE, t)) return false;
  // A FEATURE OF THE DISCUSSED FLAT IS NOT A SURROUNDINGS ASK (found by
  // putting the mirror rows in place): «DALI STANOT IMA PARKING?» names the
  // property on the table and asks about IT — the have-initial nearby grammar
  // ("ima … parking") claimed it, and because the executor's nearby
  // interceptor runs before every funnel branch the client got an answer about
  // the NEIGHBOURHOOD when he asked whether the flat has parking. The definite
  // property subject is what separates the two: «што има во близина на
  // зградата?» carries none and stays a surroundings read.
  if (matchesBoth(DISCUSSED_PROPERTY_RE, t) && detectFeatureAsk(t)) return false;
  // Single canonical pass: Latin/homoglyphs → Cyrillic (normalize.ts contract).
  const n = normalizeMc(t);
  if (NEARBY_AREA_TARGET_RE.test(n)) return false;
  if (extFires('nearby', text)) return true;
  return NEARBY_RE_SUBJECT.test(n) || NEARBY_RE_HAVE.test(n) || NEARBY_RE_ANCHOR.test(n)
    || NEARBY_RE2.test(n)
    // NB2 companion without the word cap: anchored distance/amenity questions
    // ("што има за деца во близина?", "sto ima blisko za kupuvanje okolu?")
    // are 5–6 words and were never the over-cap class the guard targeted.
    || (exempt && NEARBY_RE2_TEST.test(n0));
}

// ── DESCRIBE-THE-FLAT ASK ─────────────────────────────────────────────────
// The client asks Lina to DESCRIBE the property (or the flats) already on the
// table — «опиши ми ги?», «кажи ми повеќе за неа», «со какви детали е?», «што
// има во ЕБ 63?». It is never a search (it carries no criteria), so the lane
// answers with the bank's OWN rows for the EBs in play. The [10:00] capture:
// after she had just described two гapсоњери, «OPISI MI GI?» got «деталниот
// опис … не ги имам во моите записи» — from the very records she was reading.
const DESCRIBE_ASK_RE = new RegExp(
  '(?:'
  + '(?:опиш|опис|детал|спецификаци|objsni|opish|opisi|opis|detali|specifikacii)\\p{L}*'
  // Inflected stems (кажи/кажете/кази/казете) — «KAZI MI POVEKE ZA STANOT»
  // is the same family as «кажи ми повеќе за …».
  // The MORE noun reaches here already folded by normalizeMc («POVEKE» →
  // «повеке»), so the к spelling is listed beside the ќ/ч ones.
  + '|(?:каж|каз|kazi|kazhi)\\p{L}*(?:\\s+ми|\\s+mi)?\\s+(?:повеќе|повече|повеке|поке|поќе|poveke|povekje|povishe|povishe)'
  + '|(?:повеќе|повече|повеке|поке|поќе|poveke|povekje)\\s+(?:за|za)(?!\\p{L})'
  // MORE + INFO NOUN + OF (the [04:52] capture): «KE MOZE LI POVEKJE INFORMACII
  // ZA NEJZE ?» — the client asked for more about the гapсоњера she had just
  // described. The arm above wants «повеќе за» ADJACENT, so the info noun
  // between them matched nothing; the turn fell to the landmark lane and he got
  // every rental near Црногорска Амбасада instead of his flat. The noun set is
  // the one the referent family already uses, and the complement may be a
  // pronoun or a property noun.
  + '|(?:повеќе|повече|повеке|поке|поќе|poveke|povekje)\\s+'
  +   '(?:информаци|инфо|податоци|детали|карактеристики|факти|опис|specifikaci)\\p{L}*\\s+'
  +   '(?:за|za|на|na)(?!\\p{L})'
  + '|(?:што|sto)\\s+има\\s+(?:во|vo)(?!\\p{L})'
  // ASK-FOR-INFO (the [00:15] «DAJ MI INFO ZA 91» capture): «дај ми инфо за»,
  // «информации за станот», «DAJ MI INFORMACII ZA 84» — the client asks for
  // the WHOLE flat, not one facet. No facet matched, so the turn fell to the
  // classifier and the bare EB read as an availability question: «Би требало
  // да е сеуште достапен» answered a request for the facts. The noun needs its
  // own arm because no verb is in it.
  + '|(?:дај|daj)(?:\\s+ми|\\s+mi)?\\s+(?:инфо|информаци|info|informacii)'
  // «KAZI MI INFORMACII ZA NEJZE» (the [22:30] capture): the same info ask with
  // the TELL verb. He had just picked the гapсоњера and asked for ITS details;
  // the noun alone (no дај) missed the family, the classifier read the turn as
  // an availability question and he was told «мислам дека сè уште е достапна»
  // instead of reading the card.
  + '|(?:каж|каз|kazi|kazhi)\\p{L}*(?:\\s+ми|\\s+mi)?\\s+(?:инфо|информаци|info|informacii)'
  + ')', 'iu');

// THE TELL-ME SCAFFOLD (the [13:09] capture): «STO MOZES DA MI KAZES ZA
// STANOV ?» — the client asks for the flat AS A WHOLE (what it is, where it
// roughly sits, size, features, price), not for one facet. It matched nothing
// here, so the turn fell to the classifier, whose bare да-token read it as
// FEE_AGREED and jumped the closing funnel to contact collection: the card
// never came. The verb spans a modal + да + dative («можеш да ми кажеш»), and
// normalizeMc folds Latin letter-by-letter («STO» → «сто», «KAZES» → «казес»),
// so both scripts are spelled out and the RAW text is tested as well.
const TELL_ME_SCAFFOLD_RE = /(?:што|сто|sto|shto|sho)(?:\s|$)[^!?\n]{0,40}?(?:кажеш|кажете|раскажеш|раскажете|kazes|kazesh|kazete|raskazes|raskazesh)(?![\p{L}\p{N}])/iu;

// A question about the information available for a specific referent, not a
// general request about agency terms, fees, or other unrelated topics.
// THE ASK IS MADE OF MANY NOUNS (the [05:01] capture): «КАКВИ ПОДАТОЦИ ИМАШ ЗА
// НЕЈЗЕ ?» — he had the card on the table and asked for ITS facts, and the only
// noun this family knew was «инфо/информации». The turn fell to the locate
// funnel and he got «Во ред, ќе се обидам да го најдам. Кажете ми — во која
// населба е…» about the flat he was looking at. податоци/детали/спецификаци/
// карактеристики/факти/опис are the same ask in the words clients arrive with.
// The REFERENT is equally wide: a pronoun (неа/нејзе/него/нив/тоа) OR the
// property's own definite noun («за станот», «за куќава»).
const PROPERTY_NOUN_L =
  '(?:стан(?:от|ат|ов)?|stan(?:ot|at|ov)?|куќа(?:та|ва)?|kukja(?:ta|va)?|kukata|недвижност(?:а|ата|та)?|nedviznost(?:a|ata|ta)?'
  + '|имотот|imotot|објектот|objektot|гарсоњера(?:та)?|garsonjera(?:ta)?|деловниот\\s+простор|просторот|prostorot)';
const INFO_NOUN_L =
  '(?:информаци\\p{L}*|инфо|податоци|податок|детали|детал|спецификаци\\p{L}*|карактеристики|характеристики|факти|опис)';
// THE REFERENT MAY BE AN ЕВИДЕНТЕН БРОЈ (the [09:27] V16K11 capture): «КОИ
// ИНФОРМАЦИИ МОЖЕТЕ ДА МИ КАЖЕТЕ ЗА 66 ?» names the flat by its number — the
// only referent this family did not know — so nothing read the request for the
// CARD and the turn fell to the closing/fee lane, which served the 500 денари
// disclosure as if he had agreed to a visit. The number grammar is the shared
// one (ebNumber.ts): a price, an area or a clock is never a flat.
const EB_REFERENT_L = '(?<![\\p{L}\\p{N}])\\d{1,4}(?![\\p{L}\\p{N}])';
const REFERENT_INFO_ASK_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:кои|какви|каква|каков|што|сто|shto|sto)\\s+'
  + INFO_NOUN_L + '\\p{L}*(?:\\s+\\p{L}+){0,2}?\\s+(?:ги\\s+)?'
  + '(?:имаш|имас|имате|има|имаат|знаеш|знаете|знаат|можеш|можете|можат|ke\\s+kazes|mozes|znas)\\s+'
  + '(?:за|на|za|na)\\s+(?:неа|нејзе|него|нив|оваа|овој|ова|тоа|таа|тој|' + PROPERTY_NOUN_L + '|' + EB_REFERENT_L + ')(?![\\p{L}\\p{N}])'
  // THE MODAL SCAFFOLD (the [09:27] capture): «КОИ ИНФОРМАЦИИ МОЖЕТЕ ДА МИ
  // КАЖЕТЕ ЗА …» puts «да ми кажете» between the modal verb and the object, so
  // the arm above (which wants the preposition straight after «можете») matched
  // nothing. The verb is the ASK — the info noun in front of it is the request
  // for the whole card.
  + '|(?<![\\p{L}\\p{N}])' + INFO_NOUN_L + '\\p{L}*(?:\\s+\\p{L}+){0,2}?\\s+'
  // The verbs are STEMS: normalizeMc folds Latin letter-by-letter, so a typed
  // «MOZETE DA MI KAZETE» arrives as «мозете да ми казете» (ж never appears) —
  // the spelled-out «можете/кажете» forms missed the exact turn that matters.
  + '(?:мож|моз|moz)\\p{L}*\\s+да\\s+ми\\s+(?:каж|каз|kaz)\\p{L}*\\s+'
  + '(?:за|на|za|na)\\s+(?:неа|нејзе|него|нив|оваа|овој|ова|тоа|таа|тој|' + PROPERTY_NOUN_L + '|' + EB_REFERENT_L + ')(?![\\p{L}\\p{N}])'
  // THE VERB-ONLY FORM: «ШТО ЗНАЕШ ЗА СТАНОТ» carries no info noun at all —
  // the KNOWING is the ask, and the property noun is its object.
  + '|(?<![\\p{L}\\p{N}])(?:што|сто|shto|sto)\\s+(?:знаеш|знаете|znas|znate'
  + '|можеш\\s+да\\s+ми\\s+(?:кажеш|кажете)|mozes\\s+da\\s+mi\\s+kazes)\\s+(?:за|на|za|na)\\s+'
  + '(?:неа|нејзе|него|нив|оваа|овој|ова|тоа|таа|тој|' + PROPERTY_NOUN_L + '|' + EB_REFERENT_L + ')(?![\\p{L}\\p{N}])',
  'iu');
// THE NOUN-OF-THE-FLAT form of the same ask: «КАРАКТЕРИСТИКИ НА КУЌАВА ?»,
// «ДЕТАЛИ ЗА СТАНОТ», «СПЕЦИФИКАЦИИ НА КУЌАТА». The info noun is the subject and
// the property noun is its complement — a request for the CARD, never a place
// question about the flat (see isPoiConfirmQuestion's stand-down).
const PROPERTY_INFO_OF_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])' + INFO_NOUN_L + '\\p{L}*\\s+(?:на|за|na|za)\\s+'
  + PROPERTY_NOUN_L + '(?![\\p{L}\\p{N}])', 'iu');

/** THE INFO NOUN REFUSED IS NOT A REQUEST FOR IT (the [20:12] capture, the
 *  2026-11-30 queue item C): «НЕ САКАМ ДЕТАЛИ, САКАМ ПОСЕТА» — the client turned
 *  the description DOWN and asked for the visit. The describe family read
 *  «детали» as a request and served the card he had just refused, so the visit
 *  order was never reached.
 *  The negation is the governor of the noun (ne/не, nemam/немам, bez/без within
 *  three words), in either script, with the inflections the family already
 *  knows — ONE list, shared with the ask itself. */
const INFO_REFUSAL_RE = new RegExp(
  '(?<![\\p{L}])(?:ne|не|nemam|немам|nemame|немаме|bez|без)\\s+'
  + '(?:[\\p{L}]+\\s+){0,3}?'
  + '(?:информаци\\p{L}*|informaci\\p{L}*|инфо|info|податоци|podatoci|детал\\p{L}*|detal\\p{L}*|спецификаци\\p{L}*|specifikaci\\p{L}*|карактеристики|karakteristiki|описи|опиш\\p{L}*|opisi|opish\\p{L}*)(?![\\p{L}])',
  'iu');

/** True when the client asks for the DESCRIPTION of the flat(s) in play. The
 *  surroundings grammar keeps its own lane: «што има во близина?» is never a
 *  describe-ask about a property. */
export function detectDescribeAsk(text: string): boolean {
  if (detectNearbyAsk(text)) return false;
  const normalized = normalizeMc(text);
  if (INFO_REFUSAL_RE.test(normalized) || INFO_REFUSAL_RE.test(text)) return false;
  return DESCRIBE_ASK_RE.test(normalized) || TELL_ME_SCAFFOLD_RE.test(text)
    || REFERENT_INFO_ASK_RE.test(normalized) || PROPERTY_INFO_OF_RE.test(normalized)
    || parsePlaceStockClass(text).info;
}

/** «УШТЕ НЕШТО ИМА ЛИ ИЛИ ТОА Е ТОА ?» — IS THE SET ON THE TABLE ALL THERE IS?
 *  (the [08:54] V16K11 capture).
 *
 *  The client asks whether the current offer is complete. Nothing read the
 *  sentence, so it fell to the LLM, which invented «Сакате ли да Ве контактирам
 *  веднаш штом се појави нова соодветна понуда?» — a promise the funnel then
 *  served AGAIN, turn after turn, and a question the owner has removed from the
 *  protocol. The honesty is the row set itself: what he is looking at IS the
 *  current matching offer, and the next step is a visit on it.
 *
 *  The marker is the ALTERNATIVE TAIL («или тоа е тоа», «или е тоа то», «тоа е
 *  сè»): a bare «уште нешто има?» is a REQUEST for more stock and keeps that
 *  lane (MORE_STOCK), while the tail asks to confirm the set is closed.
 *  normalizeMc folds Latin letter-by-letter, so both scripts are listed.
 */
export function detectSetConfirmationAsk(text: string): boolean {
  const n = normalizeMc(text);
  return /(?<![\p{L}\p{N}])(?:или|ili)\s+(?:тоа|то|toa|to)\s+(?:е|e)\s+(?:тоа|то|toa|to)(?![\p{L}\p{N}])/iu.test(n)
    || /(?<![\p{L}\p{N}])(?:тоа|то|toa|to)\s+(?:е|e)\s+(?:сè|се|se|sve)(?![\p{L}\p{N}])/iu.test(n)
    || /(?<![\p{L}\p{N}])(?:дали|dali)\s+(?:тоа|toa)\s+(?:е|e)\s+(?:се|sve|se)(?![\p{L}\p{N}])/iu.test(n);
}

// ── CONTEXT DISAMBIGUATION for the ambiguous "more/other" family ───────────
// Bare "sto drugo ima?" / "sto uste ima?" cannot decide between two questions:
//   (a) "what else is NEAR THE BUILDING?"  → landmark rotation (where-is path)
//   (b) "what OTHER PROPERTIES do you have?" → next options batch (classifier)
// Production bug: after Lina presented two matching apartments ("so edna
// spalna ili garsonjera", "do 100.000"), "STO DRUGO IMA?" was intercepted by
// the whereIsSecondary list and answered with a landmark (Biser Shopping
// Center) instead of more properties. The CONTEXT decides: a proximity anchor
// in the message (каде / во близина / околу / тука…) always means a location
// question; otherwise, when the last assistant reply presented property
// content (card / options list / price line — the "Евидентен број" marker),
// the client is still in the property thread and wants more options.

/** A proximity/location anchor — the message is unambiguously about place.
 *  Tested on normalizeMc output (Latin → Cyrillic), like every detector.
 *  "бликсин" covers the x-for-х Viber typo ("VO BLIXINA", [22:44]). */
export function hasProximityAnchor(text: string): boolean {
  // The dirty spellings of the proximity opener count too (the [01:36] «OKOU
  // BUNJAKOVEC»): the fold turns it into «окоу», which the clean list missed, so
  // every caller of this probe saw a message with no anchor at all.
  return /(?:каде|во\s+бли[зж]ин|бли[зж]ин|бликсин|бли[зж]у|околу|около|окло|оклу|окоу|околин|наспроти|сспроти|спроти|накај|тука|локациј|адрес)/u
    .test(normalizeMc(text));
}

/** The "more/other" marker — other(о/и/а) or уште in either script. */
export function mentionsMore(text: string): boolean {
  return /(?:друг(?:о|и|а|иот|ата|ово)?|уште|усте|уцте|iste)/u.test(normalizeMc(text));
}

// MORE-OPTIONS ASK (the [22:2x] Viber closing-tail transcript): the client
// mid-fee-funnel asks for ALTERNATIVES instead of deciding — "a drugi
// stanovi do taa cena imate?", "drugi nemate vo celo skopje", bare "nesto
// novo". The funnel must hand him the NEXT batch (ladder), never re-pitch
// the fee. One detector, three arms:
//   (a) mentionsMore + have-verb — the explicit "others do you have" family
//   (b) other/nov/beshe/ima + variants of the noun (stan/nesto/ponuda/imot)
//       — "drugi nemate vo celo skopje", "nesto novo"
//   (c) bare "nesto novo" / "nesto drugo" — the shortest form
// VETOED at the call sites: fee traffic (surprise/why/complaint/agreement),
// rent-math and total-cost asks (amount-bearing questions), price asks with
// facets, and any state where nothing was presented yet.
const MORE_OPTIONS_RE = new RegExp(
  '(?<![\\p{L}])(?:друг(?:и|о|а)\\p{L}*|drugi|drugo|druga|nov(?:о|а)?|novo|nova)' +
  '(?:\\s+\\p{L}+){0,6}?\\s+' +
  // A BARE «ИМА» IS THE WHOLE QUESTION (the [01:48] field capture): «ДРУГО
  // НЕШТО ИМА ?» asks for more options with the plain third-person verb, and
  // the list knew only the plural/polite forms — so the question fell into the
  // cheaper lane (and, once that was narrowed, into the closing fee black
  // hole) instead of a search.
  '(?:имат|имате|немат|немате|nemat(?:e)?|imate|ima|imaт|(?<![\\p{L}])има(?![\\p{L}])|посто|posto|ponud|понд)',
  'iu');

// (d) THE OPTION NOUN NEEDS NO VERB (the V16K11 05:34 replay). «moze i drugi
// opcii» accepts alternatives and names them; every arm above wants a
// have-verb, so the message matched nothing, the classifier read it REJECTED,
// and the direction pivot answered «Кажете ми што барате — куќа, деловен
// простор или нешто друго?» to a client who had spelled out rent + flat +
// Центар + 300 €. The other-word plus an OPTION noun is the ask.
const OTHER_OPTION_NOUN_RE =
  /(?<![\p{L}])(?:друг(?:и|о|а)\p{L}*|drugi|drugo|druga)[^.!?\n]{0,24}?(?:опци\p{L}*|opci\p{L}*|понуд\p{L}*|ponud\p{L}*|алтернатив\p{L}*|alternativ\p{L}*|вариант\p{L}*|varijant\p{L}*|станови|stanovi)/iu;

/** True when the client asks for MORE/OTHER options (alternatives family).
 *  Covers both scripts via matchesBoth; call sites apply the fee/price vetoes. */
export function detectMoreOptions(text: string): boolean {
  if (matchesBoth(MORE_OPTIONS_RE, text)) return true;
  if (matchesBoth(OTHER_OPTION_NOUN_RE, text)) return true;
  // (c) bare "nesto novo" / "nesto drugo" — no verb needed
  return matchesBoth(/(?<![\p{L}])нест[оа]|(?<![\p{L}])nesto(?![\p{L}])/iu, text)
    && matchesBoth(/(?<![\p{L}])(?:нов|novo|nov|друг|drugo|druga)/iu, text);
}

/** THE PAIR ON THE TABLE — a client points at the two rows just served with a
 *  QUANTIFIER, not with a number (defect #4 of the [05:20] capture). The list
 *  lives in grammar.ts so the executor and the mirror read ONE definition. */
const PAIR_REFERENT_RE = buildPairReferentSlots();
export function detectPairReferent(text: string): boolean {
  return matchesBoth(PAIR_REFERENT_RE, text);
}

/** THE ASK ITSELF IS PLURAL — «дали ИМААТ лифтови?», «КОЈ има лифт?», «од која
 *  година СЕ?» after two flats were shown (the [09:08]–[09:27] field burst).
 *
 *  The pair referent above catches «овие два»/«двата»; a client who simply
 *  speaks about the several flats already on the table uses a plural verb or a
 *  which-word, and the INFO block answered ONE flat — «Има лифт.» with no
 *  referent, then the same sentence to «кој има лифт?». The predicate is only
 *  ever asked together with a property facet and a pair on the table (the
 *  caller's guard), so an unrelated «се»/«кој» in a place or fee sentence is
 *  never turned into a multi-property answer.
 *
 *  A SINGULAR DEICTIC VETOES IT: «овој стан има лифт?» names one card, whatever
 *  the verb — the mention layer binds it and the answer stays single. */
const PLURAL_PROPERTY_ASK_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:имаат|немаат|беа|имале|немале|нудат|располагаат'
  + '|лифтови|паркинзи|тераси|балкони|клими|дворови|гаражи|паркинг места)'
  + '(?![\\p{L}\\p{N}])'
  // THE COPULA ONLY CLOSES A QUESTION: «од која година СЕ?» is the bare plural
  // ellipsis this alternative exists for, but the reflexive clitic «se» sits in
  // half the language («NE MI SE DOPAGA», «NEBITNI SE SPALNITE», «SE
  // SOGLASUVAM») and a bare token matched all of them — the plural scope then
  // read a refusal as a pair question and answered the rejected cards again.
  + '|(?<!\\p{L}\\p{N})се(?=\\s*[?？]\\s*$)'
  // THE WHICH-WORD MUST LEAD THE CLAUSE **AND GOVERN «ИМА»**: «кој има лифт?»
  // asks which of the flats has one, while «од која година е?» is a SINGULAR
  // year question and «која му е цената?» is one flat's price — both were read
  // as which-asks and answered for the pair (the [01:21] price turn quoted the
  // other card as well). Sentence start (or after «и»/«а»), then «има/имаат»
  // within the next two words.
  + '|(?:^|[.!?;]\\s*)(?:и\\s+|а\\s+)?(?:кој|која|кое|кои)\\s+(?:\\p{L}+\\s+){0,2}?(?:има|имаат)(?![\\p{L}\\p{N}])', 'iu');
const SINGULAR_DEICTIC_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:овој|тој|оваа|таа|ова|тоа|станот|станат|куќата|недвижноста|објектот|просторот|дуќанот)(?![\\p{L}\\p{N}])',
  'iu');
export function detectPluralPropertyAsk(text: string): boolean {
  if (matchesBoth(SINGULAR_DEICTIC_RE, text)) return false;
  return matchesBoth(PLURAL_PROPERTY_ASK_RE, text);
}

/** A BARE ACKNOWLEDGEMENT AFTER THE VISIT IS BOOKED — «tocno», «ok», «vo red»,
 *  «blagodaram» (the [10:26] field turn: the owner's address confirmation was
 *  followed by an acknowledgement in the client chat, and the brain worded it
 *  with «штом ќе го контактирам сопственикот» — a check already done).
 *
 *  DELIBERATELY A CLOSED SET of whole messages: an acknowledgement carries no
 *  request, so a deterministic line can own it. A message with a question, a
 *  search word or more than a few words is NOT this lane — the funnel and the
 *  brain keep it. Latin is normalised (matchesBoth), and the punctuation is
 *  stripped before the whole-word test. */
const BOOKING_ACK_RE = /^(?:да|da|да точно|da tocno|точно|tocno|тачно|tacno|ок|ok|океј|okej|okey|во ред|vo red|добро|dobro|разбирам|razbiram|разбрав|razbrav|благодарам|blagodaram|фала|fala|се согласувам|se soglasuvam|ајде|ajde|супер|super|одлично|odlicno|јасно|jasno|примив|primiv|важи|vazi)$/iu;
export function detectPostBookingAck(text: string): boolean {
  const flat = text.trim().replace(/[\s?!.,…;:]+$/gu, '').replace(/\s+/gu, ' ');
  if (!flat || flat.length > 24) return false;
  if (/\?/u.test(text)) return false;
  return matchesBoth(BOOKING_ACK_RE, flat);
}

/** «КОЈ ИМА 126 м² ?» — an IDENTITY question about a FIGURE (defect #5 of the
 *  [05:20] capture). The client names a measurement instead of a number, and
 *  the pair just served contains exactly that measurement: the answer is the
 *  row, never a new search (the field turn re-searched and read 126 as money:
 *  «нема деловни простори од 126 м² до 100 евра месечно»).
 *
 *  NARROW ON PURPOSE: the identity word must GOVERN the verb and the number
 *  must follow the verb directly («кој ИМА 126 м²», «кое Е 126 м²»), so
 *  «која е цената за 126 м²» — a price question ABOUT a surface — is not read
 *  as an identity question. Both scripts read through matchesBothCapture. */
const ID_FIG_SQM = /(?<![\p{L}\p{N}])(?:кој|која|кое|кои)(?![\p{L}\p{N}])[^.?]{0,24}?(?<![\p{L}\p{N}])(?:има|имаат|е)(?![\p{L}\p{N}])[\s:,-]*(\d{2,4})\s*(?:м2|м²|m2|квадрат\p{L}*)(?![\p{L}\p{N}])/iu;
const ID_FIG_PRICE = /(?<![\p{L}\p{N}])(?:кој|која|кое|кои)(?![\p{L}\p{N}])[^.?]{0,24}?(?<![\p{L}\p{N}])(?:има|имаат|е)(?![\p{L}\p{N}])[\s:,-]*(\d{1,3}(?:[.,]\d{3})+|\d{2,6})\s*(?:евра|евро|evra|evro|денари|ден\.|mkd)(?![\p{L}\p{N}])/iu;
export function detectIdentifyByFigure(text: string): { kind: 'sqm' | 'price'; value: number } | undefined {
  const sqm = matchesBothCapture(ID_FIG_SQM, text);
  if (sqm !== undefined) {
    const v = Number(sqm);
    if (Number.isFinite(v) && v > 0) return { kind: 'sqm', value: v };
  }
  const price = matchesBothCapture(ID_FIG_PRICE, text);
  if (price !== undefined) {
    const v = Number(price.replace(/[.,]/gu, ''));
    if (Number.isFinite(v) && v > 0) return { kind: 'price', value: v };
  }
  return undefined;
}

/** "SHOW ME MORE" AFTER A SERVED PAIR — the operator's [12:41] field capture:
 *  a pair went out ending with «…дали некоја од нив Ви одговара за да организирам
 *  посета?» and the client answered «НЕ СЕ ЛОШИ АМА САКАМ ДА ВИДАМ УШТЕ АКО
 *  ИМАТЕ», then «ШТО УШТЕ ИМАТЕ ?» after the next turn. Both asked for the NEXT
 *  PAIR — one was answered with the visit protocol for a flat already on the
 *  table, the other with the availability table, so a client asking for stock
 *  was pushed into a booking.
 *
 *  DELIBERATELY NARROW. The message must ASK FOR MORE STOCK — an explicit
 *  «уште опции/понуди/станови», an «имате ли уште» / «уште имате», or a
 *  see-more verb («сакам да видам уште», «уште да видам»). A lone «уште» never
 *  fires: it is also the word in «дали е уште достапна» (a stock question about
 *  one flat) and in «уште колку време» — those keep their own lanes. */
export const detectMoreStockRequest = memoByText(detectMoreStockRequestImpl);
function detectMoreStockRequestImpl(text: string): boolean {
  const t = normalizeMc(text);
  // A WIDEN ANSWER IS NOT A CONTINUATION (the [03:45] capture's fifth turn:
  // «DAJ MI STO IMAS PODALEKU»). The same show/what-have words plus a distance
  // word or «друга населба» ask for the SAME stock in a different ring; the
  // widen lanes own those turns (poiWidenScope), and reading them as «the rest
  // of this batch» made the price-extreme gate stand down and swallowed the
  // farther pair — the client who asked to widen got the near-ring absence.
  if (detectSameAreaWiden(t) || detectOtherAreaWiden(t)) return false;
  // «ОСВЕН ОВИЕ ШТО МИ ГИ ПОКАЖА — ДАЛИ ИМАТЕ ДРУГИ ?» (defect #3 of the [05:20]
  // capture): the client asks for the stock BEYOND what he was already shown.
  // The objectAsk veto below reads the «дали … имате» shape as the SINGLE-FLAT
  // availability question («дали ГО ИМАТЕ уште?») and threw the message to the
  // availability lane, which re-answered the same two cards and moved the turn
  // to the fee — the client asked for other properties and was sold a viewing.
  // The OBJECT is the discriminator: a plural of the stock («други», «нови»,
  // «дополнителни», «другите станови») is MORE STOCK, a pronoun («го/ја/ги») or
  // a bare verb is the availability question. Read first, veto after.
  const otherObjectAsk = /(?<![\p{L}\p{N}])(?:имате|има|имаат)(?:\s+ли)?\s+(?:уште\s+)?(?:други(?:те|ве|от|а|о)?|нови(?:те|ве)?|дополнителни(?:те)?|друго|ново|опции(?:те)?|понуди(?:те)?|станови(?:те)?|куќи(?:те)?|недвижности(?:те)?|имоти(?:те)?|простори(?:те)?)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:освен|покрај)\s+(?:[\p{L}\p{N}']+\s+){0,6}(?:овие|оваа|ова|тие|тоа|покаж|вид|даден|горенаведен|наведен)/iu.test(t);
  if (otherObjectAsk) return true;
  // «ГО ИМАТЕ УШТЕ ?» / «ДАЛИ ЈА ИМА УШТЕ ?» IS THE SAME VERB AND THE OTHER
  // QUESTION (the [07:06]/[04:14] captures): both ask whether ONE flat is
  // still available, and the availability lane owns them. The «има» family
  // below only fires when NO object stands between the question and the verb.
  const objectAsk = /(?<![\p{L}\p{N}])(?:дали|dali)\s+(?:\S+\s+){0,3}(?:има|имаат|имате|ima|imate)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:го|ја|ja|ги|gi|го|toa|тоа|taa|таа)\s+(?:има|имаат|имате|ima|imate)(?![\p{L}\p{N}])/iu.test(t);
  if (objectAsk) return false;
  // THE CONTINUATION FAMILY — EVERY WORD ORDER, BOTH SCRIPTS (the [08:19]
  // capture, 2026-12-05): the client answered her own «Има уште 4 станови …
  // дали би сакале да Ви ги покажам?» with «ПОКАЖИ УШТЕ ШТО ИМА» and the
  // PRICE_EXTREME list lane answered instead — «Еве ги сите станови во Карпош
  // III» with five cards, repeating two already-served flats and dropping the
  // promised remainder (in the operator's session the same gate produced «Во
  // Карпош III во моментов немам активни понуди во таа категорија»).
  // The old show/the-rest arm was DEAD twice over: it required the rest object
  // immediately after the verb (so «ПОКАЖИ ГИ И ОСТАНАТИТЕ» — which AGENTS.md
  // claimed was covered — never matched), and its lookbehind could never pass
  // across an intervening word. Three clause-scoped arms replace it, so a show
  // verb in one sentence and «уште» in the next can never combine:
  //   • show/give verb + the MORE word («покажи уште», «уште покажи», «дај ми
  //     уште што имаш») — the capture's shape;
  //   • show/give verb + the REST object («покажи ги и останатите», «покажи ми
  //     го останатиот», «дај ги другите»);
  //   • the bare WHAT-ELSE shape («што друго има/имаш») — no verb needed.
  // «ГИ СИТЕ» AS THE OBJECT IS THE BATCH («ПОКАЖИ ГИ СИТЕ»), while «СИТЕ» PLUS
  // A STOCK NOUN is the whole-list page («ПОКАЖИ ГИ СИТЕ СТАНОВИ» — the
  // price-extreme page tests/market-price.test.ts pins its five cards). The
  // clause-final lookahead in `moreObject` is that discriminator: «ги сите»
  // ends the ask, «сите станови» names the list.
  // The з/ж pair is mandatory, not a typo tolerance: normalizeMc turns the
  // Latin «pokazi» into «покази», so the transliterated client spelling never
  // contains «ж» — the same reason SHOW_ANSWER_VERB matches both.
  // THE VERB FAMILY IS STEMMED, both scripts: every inflection of show/give/
  // present/offer («покажи», «покажете», «покази» — the normalised «pokazi» —
  // «прикажи», «презентирај», «понуди», «дај», «стави», «кажи») is one read.
  const showVerb = /(?<![\p{L}\p{N}])(?:пока[зж]\p{L}*|прика[зж]\p{L}*|презентир\p{L}*|prezentir\p{L}*|презент\p{L}*|prezent\p{L}*|понуд\p{L}*|ponud\p{L}*|да[ји]\p{L}*|daj\p{L}*|dai\p{L}*|стави\p{L}*|stavi\p{L}*|кажи|кажете|ka[zž]i|ka[zž]ete)(?![\p{L}\p{N}])/iu;
  // ONE-LETTER SLIPS ARE THE SAME WORD TO THE CLIENT (the owner's 2026-12-05
  // follow-up: «ПРКАЖИ», «ПОКАКИ»): the repo's typo reader joins the family,
  // but only beside an object — a slip alone is not a stock ask.
  const showTypo = fuzzyHasToken(t, ['покажи', 'покажете', 'прикажи', 'прикажете', 'презентирај', 'презентирајте', 'понуди', 'понудете']);
  const moreObject = /(?<![\p{L}\p{N}])(?:уште|уше|усте|uste|ushe|повеќе|poveke|povekje|останат\p{L}*|преостанат\p{L}*|ostanat\p{L}*|preostanat\p{L}*|други(?:те|ве|от|а|о)?|drugi(?:te|ve|ot)?|нови(?:те|ве)?|novi(?:te|ve)?|дополнителн\p{L}*|dopolniteln\p{L}*|следни(?:те|от|ве)?|sledni(?:te|ot|ve)?|листата|listata|понудата|ponudata|понудите|ponudite|сите(?=\s*$))(?!\p{L}|\p{N})/iu;
  // WHAT «STO IMAS» MEANS HERE: the STOCK, not one flat's features — the
  // interrogative sits directly on the have-verb («што имаш», «што имате»,
  // «сè што има», «што се има», «штоима» with the space dropped). «што има
  // станот» / «што има во станот» asks about a flat and is vetoed below.
  // «СТО» IS THE NORMALISED «STO»: normalizeMc transliterates the Latin word
  // to «сто», never to «што», so every what-word here carries all three forms
  // (the Cyrillic «што», the transliteration «сто», and raw Latin «sto»).
  // «ИМАС» is the normalised «IMAS» (the s-final spelling the chat uses); the
  // have-verb list carries it so the Latin client spelling never falls out.
  const whatHave = /(?<![\p{L}\p{N}])(?:(?:што|сто|sto)\s*(?:се\s*|сè\s*|se\s*|sve\s*)?(?:има|имаш|имас|имате|ima|imas|imate)|(?:сè|се|se|sve)\s*(?:што|сто|sto)\s*(?:има|имаш|имас|имате|ima|imas|imate))(?![\p{L}\p{N}])/iu;
  const featureWhat = /(?<![\p{L}\p{N}])(?:што|сто|sto)\s*(?:се\s*|сè\s*|se\s*|sve\s*)?(?:има|имаш|имас|имате|ima|imas|imate)\s+(?:(?:во|vo|кај|kaj)\s+)?(?:станот|куќата|куќава|зградата|објектот|stanot|kukjata|kukata|zgradata|objektot)(?![\p{L}\p{N}])/iu.test(t);
  // «ДА ВИДАМ» — a seeing ask with a STOCK object is the same continuation
  // («дај да видам што имаш», «сакам да видам сè што има»); without an object
  // it is the VISIT wish («сакам да го видам станот») and stays out.
  const seeAsk = /(?<![\p{L}\p{N}])(?:да|da)\s+(?:(?:го|ја|ги|go|ja|gi)\s+)?(?:видам|vidam|видиме|vidime|видите|vidite)(?![\p{L}\p{N}])/iu;
  // A RE-SHOW AND AN AVAILABILITY QUESTION ARE ABOUT ONE FLAT: «покажи ми го
  // уште еднаш» asks for the same card again, and «покажи ми дали е уште
  // достапна» asks whether it is still free (the [09:41] «still» contract).
  // Neither asks for the next rows, so neither may arm the stock lane.
  const oneFlatAsk = /(?<![\p{L}\p{N}])(?:уште|усте|uste)\s+(?:еднаш|еден\s+пат|eden\s+pat)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:уште|усте|uste)\s+(?:е|се|sme|se)?\s*(?:достапн|слободн|активн|dostapn|slobodn|aktivn)\p{L}*/iu.test(t);
  // A REJECTION OF THE SERVED CARDS IS NOT A CONTINUATION (the [12:41]
  // field-capture sibling, `tests/gone-alternatives.test.ts`): «ne mi se
  // dopagaat, daj drugi» asks for OTHER stock because these are refused, and
  // the rejection ladder owns it — it drains the area honestly and widens to
  // another one. Read here, «ДАЈ ДРУГИ» would claim MORE_STOCK, re-serve the
  // same drained search and answer a widen request with the drain line. The
  // veto covers the NEW arms only: «имате ли други» above is still the stock
  // ask, and «продолжи со листата» below is still an explicit continuation.
  const rejected = detectRejection(text);
  if (!rejected && !oneFlatAsk) {
    const clauses = t.split(/[.!?;,\n]+/u).map(clause => clause.trim()).filter(Boolean);
    if (clauses.some(clause => {
      const show = showVerb.test(clause) || showTypo;
      const obj = moreObject.test(clause) || (!featureWhat && whatHave.test(clause));
      return (show && obj) || (show && seeAsk.test(clause))
        || (seeAsk.test(clause) && obj);
    })) return true;
    // THE BARE PRESENTATION COMMAND (the owner's 2026-12-05 wording:
    // «PREZENTIRAJ MI», «AJDE POGODI ME») names no object — the verb IS the
    // ask. The router's `presentedIds` gate keeps a cold chat out of the lane.
    if (/(?<![\p{L}\p{N}])(?:презентир\p{L}*|prezentir\p{L}*|презент\p{L}*|prezent\p{L}*)(?![\p{L}\p{N}])/iu.test(t)) return true;
    if (/(?<![\p{L}\p{N}])(?:ајде|ajde)\s+(?:погоди|pogodi)\s+(?:ме|me)(?![\p{L}\p{N}])/iu.test(t)
      || /^(?:погоди|pogodi)\s+(?:ме|me)\s*[.!?]*$/iu.test(t.trim())) return true;
    // «ШТО ДРУГО ИМА» — the bare what-else shape (no verb).
    if (/(?<![\p{L}\p{N}])(?:што|сто|sto)\s+друго\s*(?:има|имаш|имате|ima|imas|imate)?(?![\p{L}\p{N}])/iu.test(t)) return true;
    // «ШТО ИМАШ?» / «ШТО ИМАТЕ?» — the whole message, addressed to HER: the
    // second person is what makes it the stock question. «ШТО ИМА?» (third
    // person) can be a feature ask about the flat on the table and stays out.
    if (/^(?:ајде\s+|ajde\s+)?(?:што|сто|sto)\s*(?:имаш|имас|имате|imas|imate)\s*[.!?]*$/iu.test(t.trim())) return true;
  }
  // «ПРОДОЛЖИ СО ЛИСТАТА» — the same continuation named as the list.
  if (/(?<![\p{L}\p{N}])(?:продолжи|продолжете|prodolzi|prodolzete)(?![\p{L}\p{N}])(?:\s+\p{L}+){0,2}\s+(?:со\s+|so\s+)?(?:листата|listata)(?![\p{L}\p{N}])/iu.test(t)) return true;
  // «ДАЛИ СЕ ДОСТАПНИ УШТЕ СТАНОВИТЕ ?» IS «STILL», NOT «MORE» (the [09:41]
  // capture): «уште» here hangs off the availability ADJECTIVE («достапни
  // уште»), so the sentence asks whether the flats on the table are still
  // free — and the bare «уште + <stock plural>» arm below read it as «уште
  // станови» (more of them). The turn then stood down from the availability
  // lane and the funnel answered a question about TWO NAMED FLATS with
  // «Моментално во системот нема станови» — an absence claim from a filter
  // (§2i) for a pair in the offer. The adjective is the discriminator, and
  // only the weak arm is vetoed: «имате ли уште станови» / «освен овие …
  // дали имате други» keep their MORE_STOCK lane above.
  if (/(?<![\p{L}])(?:достапн\p{L}*|слободн\p{L}*|активн\p{L}*|dostapn\p{L}*|slobodn\p{L}*|aktivn\p{L}*)\s+(?:уште|усте|uste|повеќе|poveke)(?![\p{L}])/iu.test(t)) return false;
  return /(?<![\p{L}\p{N}])(?:уште|усте|uste|повеќе|poveke|povekje|уште\s+малку|uste\s+malku)\s+(?:опции|понуди|станови|куќи|недвижности|имоти|предлози|посети|опциите|понудите|становите|opcii|ponudi|stanovi|kuki|nedviznosti|imoti|predlozi)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:имате|има|imate|ima)\s+(?:ли\s+|li\s+)?(?:уште|усте|uste|повеќе|poveke)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:уште|усте|uste|повеќе|poveke)\s+(?:имате|има|imate|ima)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:сака|saka|сакам|sakam|сакаме|sakame|дај|daj|покажи|pokazi|можеше|mozese)\s+(?:да\s+|da\s+)?(?:видам|vidam|видиме|vidime)\s+(?:уште|усте|uste|повеќе|poveke|други|drugi)(?![\p{L}\p{N}])/iu.test(t)
    || /(?<![\p{L}\p{N}])(?:уште|усте|uste|повеќе|poveke)\s+да\s+(?:видам|vidam|видиме|vidime)(?![\p{L}\p{N}])/iu.test(t);
}

/** «ДА» / «ПОКАЖИ ГИ» AS THE ANSWER TO HER OWN REMAINDER OFFER (the owner's
 *  2026-11-30 note). The note asks «Дали би сакале да Ви ги покажам?», so the
 *  reply can be a bare yes or the show words — none of them a more-stock ask on
 *  the TEXT alone (a bare «да» answers a dozen other questions), which is why
 *  the router consults this ONLY while `slots.moreOfferPending` is armed: the
 *  promise is the referent.
 */
// The answer words an offer's yes is built from. `normalizeMc` has already
// transliterated Latin into Cyrillic, so the show verbs are matched by STEM
// (`показ-` covers покажи/покази/показете — the Latin «pokazi» lands on
// «покази», which a literal whitelist missed).
const SHOW_ANSWER_WORDS = new Set([
  'да', 'може', 'ајде', 'секако', 'ок', 'добро', 'уште',
  'ги', 'ми', 'и', 'ве', 'ви', 'сите', 'останатите', 'останати', 'другите',
  'со', 'листата',
  // THE PROMISED REMAINDER, NAMED (the 2026-12-07 [15:11] capture): «ДАЈ ГИ И
  // ТИЕ 2» answers her own «Има уште 2 станови кои одговараат… дали да
  // продолжам со листата?». The referent is the pronoun and its count, not a
  // bare yes, so they are answer words whenever the promise is armed.
  'тие', 'тиеве', 'два', 'две', 'двата', 'двете', 'двајца',
  // «ДАЉЕ» IS «GO ON» (the [13:27] capture): the client answered her own
  // «Има уште 4 станови… Дали да Ви ги презентирам?» with the Serbian colloquial
  // continuation, the visit-answer whitelist did not know it, and the live
  // brain turned it into a CONTACT ask. It is an answer word only while the
  // promise is armed (the caller's gate), so it can never command a search by
  // itself. Both scripts: normalizeMc may or may not fold the digraph.
  'даље', 'dalje', 'далје',
]);
// з/ж both, because the correct spelling (покажи) and the transliteration
// (pokazi → покази) differ exactly there.
const SHOW_ANSWER_VERB = /^(?:пока[зж]|прика[зж]|продол[зж]|презентир|да[ји])/u;

// «ШТО СЕ ТИЕ ДВА» — THE PROMISE'S OWN REFERENT (the 2026-12-11 [08:01]
// capture): the note said «Има уште 2 станови кои одговараат на Вашите барања.
// Дали да Ви ги презентирам?» and the client answered «АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ
// ДВА». The sentence is six words, so the whole-message whitelist below refused
// it (the limit is five), nothing else read the referent either, and the turn
// was classified INTERESTED on the flat on the table: the client asked to see
// two MORE flats and was sold a viewing of the one he already had.
//
// The shape is an interrogative + copula + the demonstrative she used («тие»,
// «тиеве», «овие») with the optional count. It is an ANSWER, so the caller's
// armed-promise gate stays the referent; the pattern only reads it.
const SHOW_REFERENT_RE =
  /(?<!\p{L}\p{N})(?:што|сто|кои|кој|koi|koj|sto|what|which)\s+(?:се|se|are)\s+(?:тие|тиеве|овие|овиеве|tie|ovie)(?:\s+(?:два|две|двата|двете|dva|dve|dvata|dvete)|\s+\d{1,2})?(?!\p{L}\p{N})/u;

export function detectShowRemaining(text: string): boolean {
  const t = normalizeMc(text).toLowerCase().trim();
  if (!t) return false;
  if (SHOW_REFERENT_RE.test(t)) return true;
  // THE ANSWER IS THE WHOLE MESSAGE: every word must BE the answer («да»,
  // «може», «покажи ги», «продолжи со листата»…). A sentence that carries its
  // own verb or object is a different turn — «SAKAM DA JA VIDAM» is the VISIT
  // interest, and a whitelist cannot mistake it for «show me the rest» (the
  // visit lane owns those words; the price-shy suite caught exactly this).
  const words = t.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/u).filter(Boolean);
  if (words.length === 0 || words.length > 5) return false;
  // A COUNT IS THE PROMISE'S OWN NUMBER («…И ТИЕ 2»): one digit token belongs
  // to the answer («the 2 you offered»), never to a new criterion — the promise
  // the caller gates on is the referent.
  return words.every(w => SHOW_ANSWER_WORDS.has(w) || /^\d$/u.test(w) || SHOW_ANSWER_VERB.test(w));
}

/** THE BARE CONTINUATION IMPERATIVE — «ПРОДОЛЖИ» (the 2026-12-11 [19:19]
 *  capture). Her note said «Има уште 3 станови кои одговараат на Вашите
 *  барања» — the COUNT with no question, because the same message already
 *  asked the near-miss one — and the client answered «ПРОДОЛЖИ». Every lane
 *  stood down: the count-only note arms no one-turn promise, so the router's
 *  `offered` arm was false; `detectMoreStockRequest` needs a stock object; and
 *  the turn fell to the LLM, which answered «Ова се сите достапни опции во
 *  моментов» — contradicting the count one message above it.
 *
 *  The referent is the LADDER's remainder (`slots.ladderQueue`), never a fresh
 *  recount: the CALLER gates on it, so a «продолжи» with nothing left is not a
 *  stock ask and keeps its own lane. The whole message must BE the imperative
 *  (optionally «со листата» / «понатаму»): a sentence that carries its own
 *  object or verb is a different turn. */
export function detectRemainderContinue(text: string): boolean {
  const t = normalizeMc(text).toLowerCase().trim();
  if (!t) return false;
  // THE STEM, NOT THE NOMINATIVE: normalizeMc renders the Latin «PRODOLZI» as
  // «продолзи» (z→з), so the verb is `продол[зж]…` — the same pair
  // `SHOW_ANSWER_VERB` uses. Enumerating forms missed the spelling clients
  // actually type.
  return /^(?:ајде\s+|ajde\s+)?(?:продол[зж]\p{L}*|prodolz\p{L}*)(?:\s+(?:со|so)\s+(?:листата|listata)|\s+(?:понатаму|ponatamu|натаму|natamu))?[.!]?$/u.test(t);
}

/** «ДАЈ ГИ И ТИЕ 2» — THE REMAINDER ORDERED BY NAME (the 2026-12-07 [15:11]
 *  capture). The note above a batch is sometimes only a COUNT, because the
 *  same message already carries the near-miss question («one question per
 *  message»): no offer question, so no one-turn promise is armed — and the
 *  client then asks for the two rows in words. The counter-offer grammar read
 *  the «2» as a bid and served the fixed-price owner pitch over stock the
 *  appliance had just counted off.
 *
 *  The order must BE an order: a show/give verb LEADS, and the promised rows
 *  are named by «тие/тиеве» or by their count. The CALLER owns the stock gate
 *  (a served batch or a ladder remainder), so «дај ми 2» with nothing promised
 *  is never claimed here.
 */
export function detectRemainderOrder(text: string): boolean {
  const t = normalizeMc(text).toLowerCase().trim();
  if (!t) return false;
  // A SEE-ASK IS A SHOW-ASK («АЈДЕ ДА ВИДАМ ШТО СЕ ТИЕ ДВА», the [08:01]
  // capture): the client answers a counted note by asking to SEE the rows it
  // counted. It keeps its own referent arm below (the demonstrative «тие»),
  // because «да видам 2» with nothing promised is not an order of the remainder.
  const seeLead = /^(?:ајде\s+|ajde\s+)?(?:да\s+|da\s+)?(?:видам|vidam|видиме|vidime|погледам|pogledam|погледнам|poglednam)(?![\p{L}\p{N}])/u.test(t);
  const showLead = /^(?:да[ји]|пока[зж]|прика[зж]|пушти|отвори)/u.test(t);
  if (!showLead && !seeLead) return false;
  const referred = /(?<![\p{L}\p{N}])(?:тие|тиеве)(?![\p{L}\p{N}])/u.test(t);
  if (referred) return true;
  // The count arm belongs to the SHOW verb: «покажи ми 2» names them by count,
  // while a bare «да видам 2» could be a request for any two.
  if (seeLead) return false;
  return /(?<![\p{L}\p{N}])(?:два|две|двата|двете|двајца)(?![\p{L}\p{N}])/u.test(t)
    || /(?<![\p{L}\p{N}])\d{1,2}(?![\p{L}\p{N}])/u.test(t);
}

/** HOW MANY FLATS THE CLIENT MEANS WHEN HE POINTS AT THE WHOLE SHOWN SET
 *  («ОВИЕ 4 СТАН ШТО МИ ГИ ПОКАЖА»). The [08:06] capture asked for a
 *  comparison over «this 4» while `currentBatch` held only the LAST pair (two
 *  rows) — the distance lane would have measured half the set the client named.
 *
 *  The count is the client's OWN number attached to a demonstrative (or
 *  «сите») and optionally the stock noun: «овие 4 стана», «тие 4», «сите 4
 *  станови». A bare digit anywhere else («до 2.500 за м²») is never this. */
export function detectShownBatchCount(text: string): number | undefined {
  const m = text.match(/(?<![\p{L}\p{N}])(?:овие|овиеве|тие|тиеве|овиеве|ovie|tie|site|сите)(?:\s+-?\p{L}*)?\s+(\d{1,2})(?=\s*(?:стан|stan|куќ|kukj|недвижност|nedviznost|опци|opci|имо|imo)\p{L}*)(?![\p{L}\p{N}])/iu)
    ?? text.match(/(?<![\p{L}\p{N}])(?:овие|овиеве|тие|тиеве|ovie|tie|site|сите)\s+(\d{1,2})(?![\p{L}\p{N}])/iu);
  if (!m) return undefined;
  const n = parseInt(m[1]!, 10);
  return Number.isFinite(n) && n >= 2 && n <= 20 ? n : undefined;
}

/** THE LAST ONE — «POKAZI MI GO I POSLEDNIOT» (the [21:35] live capture,
 *  2026-12-02). She had told him «Има уште еден стан кој одговара на Вашите
 *  барања», he asked for exactly that flat, and NOTHING read the shape: the
 *  route log said FALLTHROUGH, the classifier timed out, the model answered
 *  with an owner-contact ask (blocked in `presentation`), and the guard's
 *  state fallback said «Направив избор на неколку интересни варијанти… дали да
 *  одбереме термин за нивна посета?» — a visit question over a flat still
 *  unshown.
 *
 *  THE REFERENT IS THE LADDER'S REMAINDER, not the promise's one-turn arm: the
 *  client may answer «последниот» on any later message, and the last remaining
 *  row is still the last remaining row. So this predicate does NOT require
 *  `moreOfferPending` (the router gates it on `presentedIds` instead).
 *
 *  TWO SHAPES, one adjective:
 *    • the whole message is the answer/command — «покажи го и последниот»,
 *      «дај ми го последниот», «и последниот», «да, последниот»;
 *    • a show/give/TELL verb governs it — «покажи ми го последниот што го
 *      имате», «кажи ми за последниот» (the [22:50] field capture: the
 *      tell-about phrasing fell to the LLM-less fallback, which described a
 *      Vodno flat 600 m from Beverly Hills instead of the promised row).
 *  The adjective is the OBJECT («последниот/последната/последното/последните»),
 *  never a bare «последен», which is also the floor and the time:
 *    • «DALI E NA POSLEDNIOT?» / «POSLEDEN SPRAT ?» ask about the TOP FLOOR —
 *      ruled out by the floor noun and the locative «на последниот»;
 *    • «последен пат» / «последниот пат» is «last time», ruled out by the noun.
 */
const LAST_ONE_ADJ = /(?<![\p{L}\p{N}])(?:последниот|последната|последното|последните|последниов|последнава|последниве)(?![\p{L}\p{N}])/u;
const LAST_ONE_LOOSE = /^(?:последниот|последната|последното|последните|последниов|последнава|последниве)$/u;
// The verbs that can ORDER the last flat. Latin is normalised to Cyrillic
// before the test (normalizeMc), so «pokazi» already reads «покази». The
// TELL family («кажи/кажете/кажува/раскажи/опиши») is the same ask in words —
// «KAZI MI ZA POSLEDNIOT» — and it used to be the one show-adjacent verb the
// lane could not read (the [22:50] capture fell to the LLM-less fallback).
const LAST_ONE_ASK_VERB = /(?<![\p{L}\p{N}])(?:пока[зж]\p{L}*|прика[зж]\p{L}*|да[ји]\p{L}*|пушти\p{L}*|отвори\p{L}*|ка[зж]\p{L}*|раска[зж]\p{L}*|опи[шс]\p{L}*)(?![\p{L}\p{N}])/u;
// The connectives a short answer/command carries («да, само последниот», «а
// последниот», «последниот од листата»). They name nothing, so they can never
// make an unrelated sentence read as the ask — the adjective is still
// mandatory.
const LAST_ONE_FILLER = new Set(['а', 'само', 'па', 'во', 'од', 'листата']);

/** The SHORT shape: no more than six words, every one a show verb, an answer
 *  word, a connective or the adjective itself. `withVerb` false is the bare
 *  answer (the floor lane's shape); true is the command. */
function lastOneShortShape(text: string, withVerb: boolean): boolean {
  const words = text.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/u).filter(Boolean);
  return words.length > 0 && words.length <= 6
    && words.every(w => SHOW_ANSWER_WORDS.has(w) || LAST_ONE_LOOSE.test(w)
      || LAST_ONE_FILLER.has(w) || (withVerb && SHOW_ANSWER_VERB.test(w)));
}

export function detectLastOneAsk(text: string): boolean {
  const t = normalizeMc(text).toLowerCase().trim();
  if (!t) return false;
  // A TOP-FLOOR question is about the building, not about stock. The floor
  // words are spelled out (not a «кат…» stem): «каталог» is not a storey.
  if (/(?<![\p{L}\p{N}])(?:спрат|кат)(?:от|а|ови|овите|че|чето|чиња|ната)?(?![\p{L}\p{N}])/u.test(t)) return false;
  // «последен пат» is «last time».
  if (/(?<![\p{L}\p{N}])последн\p{L}*\s+пат(?![\p{L}\p{N}])/u.test(t)) return false;
  // The locative «на последниот» with no show verb is the floor again
  // («DALI E NA POSLEDNIOT?»); with a show verb («ПОКАЖИ МИ ГО НА ПОСЛЕДНИОТ»
  // does not parse anyway) the verb arm below decides.
  if (/(?<![\p{L}\p{N}])на\s+последниот(?![\p{L}\p{N}])/u.test(t)
    && !LAST_ONE_ASK_VERB.test(t)) return false;
  if (!LAST_ONE_ADJ.test(t)) return false;
  // (a) the answer/command: every word is the answer vocabulary or the object.
  if (lastOneShortShape(t, true)) return true;
  // (b) a show/give verb anywhere in a sentence that names the last one — the
  // relative clause («што го имате», «од листата») must not hide the request.
  return LAST_ONE_ASK_VERB.test(t);
}

/** THE BARE «И ПОСЛЕДНИОТ» IS NOT ALWAYS STOCK — after a FLOOR answer it is
 *  the elliptical top-floor reply the info lane owns («KAZI MI NA KOJ SPRAT
 *  E ?» → «Се наоѓа на 3 кат.» → «И ПОСЛЕДНИОТ?» → «Не, станот е на 3 кат од
 *  вкупно 5», the [22:23] contract in `infoAnswer.ts`). The stock lane must
 *  stand down there, and only there: a message that carries a show verb
 *  («POKAZI MI GO I POSLEDNIOT») asks for the flat even after floor talk.
 *  This is the same whole-message shape as `BARE_LAST_FLOOR_RE` — the words,
 *  no verb. */
export function isBareLastOneAnswer(text: string): boolean {
  const t = normalizeMc(text).toLowerCase().trim();
  if (!t || !LAST_ONE_ADJ.test(t)) return false;
  return lastOneShortShape(t, false);
}

/** The last assistant reply was an EXHAUSTED/WIDEN line — the area drained
 *  and Lina asked whether to widen ("…или да погледнеме во друга населба?").
 *  Used by the presentation re-present leg: a bare "drugo sto imas?" after
 *  THIS reply means "widen to the rest of the city" — the same exhausted ask
 *  must never repeat (the [21:26] freeze). */
export function lastReplyWasExhausted(lastAssistantText: string): boolean {
  return /(?:исцрпив|искористив|прегледав|разгледав|поминав|погледнав)\p{L}*\s+сите/iu.test(lastAssistantText)
    || /друг(?:а\s+населба|и\s+населби|\s+дел\s+од\s+градот)/iu.test(lastAssistantText)
    || /(?:немам|немаме)\s+(?:слободни\s+)?(?:имоти|недвижности|други|понуди)/iu.test(lastAssistantText);
}

/** The last assistant reply presented PROPERTY content — a card, an options
 *  list, a price line, a visit-location message or an exhausted/no-match line
 *  (every one anchors the property-options thread). Landmark/protocol/greeting
 *  replies never do. */
export function lastReplyWasProperty(lastAssistantText: string): boolean {
  return /(?:под|со)\s+Евидентен\s+број/iu.test(lastAssistantText)
    || /(?:составив\s+листа|ги\s+одбрав\s+следниве|предлози\s+кои)/iu.test(lastAssistantText)
    || /ЛОКАЦИЈА\s+ЗА\s+ЕВИДЕНТЕН\s+БРОЈ/iu.test(lastAssistantText)
    || /(?:што\s+одговараат\s+на\s+Вашите\s+критериуми|немам\s+слободни\s+(?:имоти|недвижности)|не\s+можам\s+да\s+(?:го\s+најдам\s+имотот|ја\s+најдам\s+недвижноста))/iu.test(lastAssistantText)
    || lastReplyWasExhausted(lastAssistantText);
}

/** True when a bare "more" ask right after property content means
 *  "show more properties" — the where-is interception must stand down and
 *  the classifier serves the next options batch. */
export function isOptionsFollowUp(text: string, lastAssistantText: string): boolean {
  return mentionsMore(text) && !hasProximityAnchor(text) && lastReplyWasProperty(lastAssistantText);
}

/** The last assistant reply was a NEARBY-thread answer — a landmark line
 *  ("во близина на X" + link), a privacy-protocol line (address revealed on
 *  visit day / agency rule), or the nearby shut-down ("реонот е јасен…").
 *  A bare "more" ask ("I STO USTE?") after these means "what else is near
 *  the building" — the nearby thread continues — NEVER the options thread.
 *  The visit-location message (ЛОКАЦИЈА ЗА…) is excluded: after a visit is
 *  arranged, "more" means more properties. Fee/no-match/options lines never
 *  match (their локации/населба words are not followed by rule/visit markers). */
export function lastReplyWasNearby(lastAssistantText: string): boolean {
  if (/ЛОКАЦИЈА\s+ЗА/iu.test(lastAssistantText)) return false;
  // A property-card serve embeds «во близина на …» (the feed-landmark line)
  // and even a maps link — WITHOUT this guard it read as a NEARBY reply and
  // swallowed the follow-ups (the dual-pair replay: «daj gi drugite» / «ushte
  // drugi opcii molam» after a card batch both landed in the nearby rotation
  // and the presentation ladder never advanced). A card serve is property
  // content, not the thread anchor: a bare "more" ask after it is the NEXT
  // OPTIONS BATCH. The «под Евидентен број» rubric is the card serve's
  // reliable fingerprint (card lines always carry it; the nearby lanes never
  // do — the [12:33] POI-confirmation reply says „со Евидентен број“).
  if (/под\s+Евидентен\s+број/iu.test(lastAssistantText)) return false;
  return /во\s+бли[зж]ин/u.test(lastAssistantText)
    || /maps\.google|google\.com\/maps/u.test(lastAssistantText)
    // Address/privacy-protocol lines — the window is generous because learned
    // bank variants interpolate freely ("…на денот на закажаното гледање, во
    // согласност со правилата по кои работи Агенцијата" failed the old 60-char
    // window and the bare ZOSTO? fell to the LLM).
    || /(?:адрес|локаци|улиц|детал)[^\n]{0,90}(?:правил|политик|задолжително|официјално|стандардно|строго|согласност)/iu.test(lastAssistantText)
    || /(?:два часа пред|денот на посетата|ден на посетата|денот на гледањето|ден на гледање|закажан(?:ото|а)\s+гледањ|пред средбата|пред посетата|пред закажаниот)/iu.test(lastAssistantText)
    || /реон[^\n]{0,40}(?:јасен|адрес)/iu.test(lastAssistantText);
}

/** A BARE why-question — "ZOSTO?", "зошто?", "зошто така?" — with no topic.
 *  Grammar-built (buildWhySlots): the Macedonian interrogative adverb family
 *  is closed-class (зошто/зашто/зосто + transliterations), so word classes
 *  fully cover it. Topic why-questions are owned by their own detectors
 *  (fee-why, etc.): the anchor-free ^…$ form only matches the bare push-back
 *  "why is that the rule?". Tested raw AND normalized so both scripts hit. */
const WHY_BARE_RE = buildWhySlots();
export function detectWhyFollowUp(text: string): boolean {
  const t = text.trim();
  return WHY_BARE_RE.test(t) || WHY_BARE_RE.test(normalizeMc(t));
}

// Detects exact-address wording so the handler can keep it on the deterministic
// privacy ladder. Detection does not mean the protocol is served immediately:
// the first ask gets an approximate landmark and the second gets the agency
// rule. Exact street data is never sent. Latin + Cyrillic.
const EXACT_ADDRESS_RE =
  /(?:улица|ulica|улицата|ulicata)\s+(?:и|i)\s+(?:бр(?:ој|oj|оj|ој)?|бриј|brij|broj|бројот|brojot)|(?:moram|mora|treba|морам|мора|треба)\s+(?:(?:да|da)\s+)?(?:(?:ја|ja)\s+)?(?:знам|znam|znaam|знаам)\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|(?:prvo|прво|first)\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata|адреса|adresa|address)|(?:moram|mora|treba|морам|мора|треба)\s+(?:(?:да|da)\s+)?(?:(?:ја|ja)\s+)?(?:знам|znam)\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|(?:prvo|прво|first)\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata|адреса|adresa)|(?:пото?чно|potocno|pokazete|покажете)\s+(?:која|koja)\s+(?:улица|ulica|адреса|adresa|локација|lokacija)|(?:точно|tochno|tocno)\s+(?:која|koja)\s+(?:улица|ulica|адреса|adresa|локација|lokacija)|(?:кажи|kazi)\s+(?:ми\s+|mi\s+)?точно\s+(?:адресата|adresata|адреса|adresa|улицата|ulicata|улица|ulica|локацијата|lokacijata|lokacija)|(?:потoчно|поточната)\s+(?:која|koja)\s+(?:улица|ulica|адреса|adresa)|(?:кажи|kazi)\s+(?:ми\s+|mi\s+)?точно\s+(?:адресата|adresata|адреса|adresa|улицата|ulicata|улица|ulica|локацијата|lokacijata|lokacija)|(?:(?:која|koja|кое|koe)\s+(?:му\s+|mu\s+)?(?:е|e)\s+(?:адресата|adresata|адреса|adresa|улицата|ulicata|улица|ulica|локацијата|lokacijata|lokacija)|(?:каде|kade|кај|kaj)\s+(?:му\s+|mu\s+)?(?:е|e)\s+(?:адресата|adresata|адреса|adresa|улицата|ulicata|улица|ulica|локацијата|lokacijata|lokacija)|(?:точна|точната|tochna|tocna|tocnata|tochnata|točna|preciznata|прецизната|(?:toxnata|toknata|toxna|tokna|тохната|токната))\s+(?:адресата|adresata|адреса|adresa|улицата|ulicata|улица|ulica|локацијата|lokacijata|локација|lokacija)|(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)\s*[-–]?\s*(?:точна|точната|tochna|tocnata|tochnata|točна)|(?:кажи|kazi)\s+(?:ми\s+|mi\s+)?(?:ја|ja)\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|(?:дај|daj)\s+ми\s+ја\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|(?:дај|daj)\s+mi\s+ja\s+(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|(?:дад(?:и|ете|иј)|dadi(?:te)?)\s+(?:ми\s+|mi\s+)(?:ја\s+|ja\s+)?(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|точно\s+(?:каде|kade)\s+(?:е|e)|каде\s+точно|kade\s+tocno|kade\s+tochno|(?:preciznata|прецизната)\s+(?:lokacija|локација)|(?:moram|mora|treba|морам|мора|треба)\s+(?:(?:да|da)\s+)?(?:знам|znam)\s+(?:каде|kade)\s+(?:е|e|се\s+нао[гѓ]а|se\s+naogja|се|se)|za\s+da\s+se\s+odlu(?:cam|čam)|за\s+да\s+се\s+одлу(?:чам|кам)|(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)\s+(?:ќе|ke|да)\s+(?:ја|ja)\s+(?:доби|dobij|dobam|знам|znam|кажи|kazi)|(?:адресата|adresata)\s+(?:ќе|ke|да)\s+(?:ја|ja)\s+(?:доби|dobij|dobam|знам|znam)\s+кога|(?:на\s+која|na\s+koja)\s+(?:адресата|adresata|адреса|adresa|улицата|ulicata|улица|ulica|локацијата|lokacijata|локација|lokacija)|(?:која|koja)\s+(?:е|e)\s+(?:адреса|adresa)\s+(?:на|na)\s+(?:стан|stanot|sopstvenik)|(?:која|koja)\s+(?:му\s+|mu\s+)?(?:е|e)\s+(?:точната|точн|tochnata|tocnata|tochn|tocn|preciznata|прецизната)\s+(?:локација|lokacija|локацијата|lokacijata|адреса|adresa|улица|ulica)|(?:покажете|pokazete)\s+(?:ми\s+|mi\s+)?(?:ја|ja)?\s*(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)|(?:адресата|adresata|улицата|ulicata|локацијата|lokacijata)\s*\? |(?:која|koja|кое|koe)\s+(?:адрес(?:ата|а)|adres(?:ata|a)|улиц(?:ата|а)|ulic(?:ata|a))\s+(?:има|ima)(?![\p{L}\p{N}])|(?:која|koja)\s+(?:му\s+|mu\s+)?(?:локација|lokacija|локацијата|lokacijata)(?:\s+(?:ја|ja|го|go))?\s+(?:има|ima)(?![\p{L}\p{N}])|(?:каде|kade)\s+(?:му\s+|mu\s+)?(?:е|e\s+)?(?:локацијата|lokacijata|локација|lokacija)(?![\p{L}\p{N}]))/iu;

// Filler tokens allowed between "каде" and the address/location noun.
// Anything outside this set (e.g. a place name) stops the match so named
// queries like "каде се наоѓа Рамстор?" keep their place extraction.
const KADE_ADDR_NOUN_RE = new RegExp(
  '(?<!\\p{L})(?:каде|kade)' +
  // Filler slot between "каде" and the noun — precision adverbs ("одприлика",
  // "точно", "приближно" — WHERE_IS_PRECISION strips them for place reads;
  // here they must simply be transparent), dative/reflexive clitics, particles.
  // Latin AND Cyrillic forms — "a kade odprilika mu e pozicijata?" [02:30].
  '(?:\\s+(?:точно|тоцно|поточно|потоцно|tochno|tocno|potochno|potocno|ми|му|ви|ти|ни|им|си|mi|mu|vi|ti|ni|im|si|и|е|се|i|e|se|нао[ѓг]а|naogja|би|било|била|биле|биде|бидат|ke|ќе|само|samo|одприлика|приближно|odprilika|priblizno))*' +
  '\\s*' +
  // The tail noun: адрес(ата/а) / локациј(ата/а) / позиц(ијата/ија/ijata/ija).
  '(?:(?:адрес|локациј|позиц)(?:ата|а|ијата|ија|ijata|ija))' +
  '(?!\\p{L})',
  'iu',
);

/** True when the client asks for the EXACT street/address of a property. */
// BARE EXACTNESS INSISTENCE (12:08 field case) — "AMA TOCNO , TOCNO",
// "не, точно": the client pushes back on an approximate answer ("во близина
// на X") and insists on EXACTNESS — with the ADDRESS WORD GONE. The full
// detector needs адрес/локација; the bare push slipped every location lane
// and the FSM read it as visit interest (the fee pitch fired while the
// client had not even agreed to a visit). Only the BARE push matches here:
// an exactness + topic-noun sentence ("точно која улица") stays owned by
// detectExactAddressAsk; a bare "точно" statement or a property/price topic
// never reach this detector.
const BARE_EXACT_INSIST_RE =
  /(?<![\p{L}])(?:точно|tochno|tocno|поточно|potocno|прециз\p{L}*|preciz\p{L}*|tocn)(?![\p{L}])/iu;
const BARE_EXACT_REFUSAL_RE =
  /(?:ам|ама|ama|не|ne|ни|no)\s*[,!.\s]*\s*(?:точно|tochno|tocno|поточно|potocno|прециз|preciz|tocn)|no\s*[,!.\s]*\s*exact/iu;
// PLEA/IMPERATIVE openers (sweep exact-insist): "дај поточно", "аман поточно
// кажи ми", "dali ne mozete precizno" — insistence without a refusal word.
const BARE_EXACT_PLEA_RE =
  /(?:дај|daj|аман|aman|ајде|ajde|молам|molam|кажи|kazi|дали\s+не|dali\s+ne|дали\s+не\s+можете|dali\s+ne\s+mozete)/iu;
/** True when the client BARELY insists on exactness ("AMA TOCNO , TOCNO") —
 *  an exactness word carried by a refusal opener, no other topic present. */
export function detectBareExactInsistence(text: string): boolean {
  // RAW OR normalized — never both: normalizeMc("tocno") = "тоцно" (c→ц), a
  // spelling no alternative covers, so requiring the normalized match too
  // killed the whole Latin c-form class.
  const n = normalizeMc(text);
  if (!BARE_EXACT_INSIST_RE.test(text) && !BARE_EXACT_INSIST_RE.test(n)) return false;
  if (!(BARE_EXACT_REFUSAL_RE.test(text) || BARE_EXACT_REFUSAL_RE.test(n)
    || BARE_EXACT_PLEA_RE.test(text) || BARE_EXACT_PLEA_RE.test(n))) return false;
  // No other topic in the line: property/service/money/scheduling words mean
  // the message is about something else.
  return !/(?:стан|куќ|имот|деловен|гарсоњер|цена|евр|ден|спалн|kup|iznajm|kirij|prodad|izdad|poset|termin|razgled)/iu.test(n);
}

// WAITING-TURN ACK (the [16:06] transcript): "CEKAM USTE", "чекам", "чекам
// уште" — the client says they are WAITING for the details Lina promised.
// A waiting line is never new funnel traffic: it gets the deterministic
// patience line (bank-backed), never the LLM — a model with no facts
// "compensates" by promising repeated owner contact and re-offering visits,
// deepening the info gap the client is already annoyed by. Vetoed on every
// concurrent topic: a day/time proposal, an agreement, visit/fee words,
// search criteria or a property reference means the message is something
// else entirely and keeps its own lane.
const WAITING_ACK_RE =
  /(?<![\p{L}\p{N}])(?:чекаме|чекам|чек\p{L}*|čekam|cekam|чекаме|ceka|чека|чекни|cekaj|чекај|čekajki|чекајќи)(?![\p{L}\p{N}])/iu;

export function detectWaitingAck(text: string): boolean {
  if (!matchesBoth(WAITING_ACK_RE, text)) return false;
  return !/(?:посет|poset|термин|termin|сопственик|sopstvenik|соглас|saglas|плат|plat|напла|napla|провизи|provizi|стан|куќ|куќа|имот|деловен|гарсоњер|локал|цена|евр|ден|спалн|куп|изнајм|kirij|prodad|izdad|центар|karpos|карпош|аеродром|aerodrom|kisela|кисела|водно|vodno|улица|ulica|адрес|adres|локаци|lokaci|број|broj)/iu.test(normalizeMc(text));
}

// NOUN + HAVE (the [10:15] field capture): «АДРЕСА ИМАШ ?» — the client asks
// whether we HAVE the address. Every address arm above keys on the definite
// forms (адресата/улицата/локацијата) or on a which-word ("која адреса има"), so
// the bare noun + 2nd-person verb slipped through, the dynamic brain answered
// with the privacy speech, and the nearby protocol (landmark + map link) never
// ran. Only the SECOND person (имаш/имате/imas/imate) counts: a 3rd-person
// «станот има адреса» is an assertion about the flat, not a demand. Both word
// orders are covered because Latin typing puts the verb first («imas adresa?»).
const ADDRESS_HAVE_RE =
  /(?<![\p{L}\p{N}])(?:адрес(?:а|ата|у)|adres(?:a|ata|u)|улиц(?:а|ата|у)|ulic(?:a|ata|u)|локациј(?:а|ата|у)|lokacij(?:a|ata|u))\s+(?:имаш|имате|imas|imate|imaš)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:имаш|имате|imas|imate|imaš)\s+(?:(?:ли|li)\s+)?(?:адрес(?:а|ата|у)|adres(?:a|ata|u)|улиц(?:а|ата|у)|ulic(?:a|ata|u)|локациј(?:а|ата|у)|lokacij(?:a|ata|u))(?![\p{L}\p{N}])/iu;

export const detectExactAddressAsk = memoByText(detectExactAddressAskImpl);
function detectExactAddressAskImpl(text: string): boolean {
  // FUSED ADDRESS ASKS: «којамуеадресата» / «tochnataadresa» — the address
  // demand grammar read without spaces (the where-word gate still keeps
  // genuine каде questions in WHERE_IS).
  {
    const rawCompact = String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const folded = compactFold(text);
    const addressNoun = /(?:адреса|улица|локација)/u.test(folded) || /(?:address|street)/u.test(rawCompact);
    const noWhere = !/(?:каде|кај|где|kade|kaj|gde)/u.test(folded);
    if (addressNoun && noWhere
      && (/(?:ко[јj][ајое]|шо|што|тоцна|точна|точн|кажи|дај|покажи|молам|сакам|знам)/u.test(folded)
        || /(?:whatistheaddress|exactaddress|whichstreetisiton|whatistheexactaddress)/u.test(rawCompact)
        || folded === 'адреса' || folded === 'локација')) return true;
  }
  // Main regex check (raw + normalized so Cyrillic-only branches cover Latin)
  if (matchesBoth(EXACT_ADDRESS_RE, text)) return true;
  if (matchesBoth(ADDRESS_HAVE_RE, text)) return true;

  // ===== SECONDARY CHECK: Missing patterns not caught by EXACT_ADDRESS_RE =====
  const lower = text.toLowerCase();
  const exactAddressSecondary = [
    // Cadastral queries
    'кој катастар', 'koj katastar',
    'кој катастарски број', 'koj katastarski broj',
    'катастарска општина', 'katastarska opshtina',
    // Short demands
    'адреса сега', 'adresa sega',
    'дај адреса', 'daj adresa',
    'кажи адреса', 'kazi adresa',
    'дај адреса сега', 'daj adresa sega',
    'кажи адреса сега', 'kazi adresa sega',
    // Formal street queries
    'во која улица е', 'vo koja ulica e',
    'во која улица се наоѓа', 'vo koja ulica se naogja',
    'која е точната адреса', 'koja e tocnata adresa',
    // "What is the address?" variants
    'што е адресата', 'sto e adresata',
    'што е точната адреса', 'sto e tocnata adresa',
    // Precision demands
    'прецизна адреса', 'precizna adresa',
    'прецизна локација', 'precizna lokacija',
    // Priority requests (only those NOT already in EXACT_ADDRESS_RE)
    'прво локација', 'prvo lokacija',
    'прво точно каде', 'prvo tocno kade',
    'прво поточно каде', 'prvo potocno kade',
    // Additional formal variants
    'точна адреса', 'tocna adresa',
    'точна локација', 'tocna lokacija',
    // o-form adjective ("kazi mi tocno adresata") — the Latin raw-lower check
    // never sees the definite -ta form, and normalizeMc transliterates the
    // text to Cyrillic so the Latin definite literal can't match either.
    'точно адреса', 'tocno adresa',
    'точно локација', 'tocno lokacija',
    'целосна адреса', 'celosna adresa',
    // Polite requests (no demand verb — "please" family)
    'молам адресата', 'molam adresata',
    'молам ја адресата', 'molam ja adresata',
    'адресата ве молам', 'adresata ve molam',
    'молам локацијата', 'molam lokacijata',
    // Want-to-know family
    'сакам да знам адресата', 'sakam da znam adresata',
    'сакам да знам локацијата', 'sakam da znam lokacijata',
    'би сакал адресата', 'bi sakal adresata',
    'би сакала адресата', 'bi sakala adresata',
  ];
  if (exactAddressSecondary.some(p => lower.includes(p) || normalizeMc(text).includes(p))) return true;
  // ===== END SECONDARY CHECK =====
  // WORD-ORDER-FREE RULE: an address token + an exactness token in ONE
  // message is the demand regardless of order or typos ("адесата сакам
  // точно да ја знам", "tocno adresata kazi"). 'адесата' (dropped р) is
  // never a substring of correct 'адресата', so the typo class adds no
  // false-substring risk. Statements about the address ("адресата е
  // тајна") carry no exactness token and stay out.
  const hasAddressToken = /(?:адрес|адес|adres|ades)/i.test(text) || /(?:адрес|адес|adres|ades)/i.test(normalizeMc(text));
  const hasExactToken = /(?:точн|поточн|tocn|potocn)/i.test(text) || /(?:точн|поточн|tocn|potocn)/i.test(normalizeMc(text));
  if (hasAddressToken && hasExactToken) return true;

  // BARE insistence (12:08): "ama tocno, tocno" — refusal opener + exactness,
  // no address noun. Same ladder as the noun forms (turn 2 = the protocol).
  if (detectBareExactInsistence(text)) return true;

  // Generated extension — 'exact-insist' family (see scripts/propose-stems.ts):
  // the refusal-insistence corpus ("ama tocno tochno", "ne , potocno") grew
  // by sweep, so Gemini variants keep landing here without hand-patching.
  return extFires('exact-insist', text);
}

// MEETING-SPOT ask (the [01:07] capture): «NAKOE MESTO BI SE CEKALE ?» —
// the client asks WHERE the two of them will wait during the arranged visit.
// It is the location-REVEAL protocol in another phrasing (the exact spot is
// named only on the visit day), so it must trigger the address.exact family —
// never a silence or an invented place. Both scripts: the normalized form
// (Latin→Cyrillic) also covers the c→ц slip («cekale» → «цекале»). Vetoed on
// parking/size senses of the same noun («место за паркирање»). Both
// «кое место» (which place) and «каде (ќе се) чекаме» (where will we wait)
// count; the raw lowercase form is matched too so the Latin raw never
// depends on the transliteration.
const MEETING_SPOT_RE_SOURCE = [
  '(?:кое|koe)\\s+место',
  'место\\s+би\\s+се\\s+(?:чек|цек)',
  '(?:каде|kade)\\s+(?:ќе|ке|ke|б[иі])\\s+(?:се\\s+)?(?:чек|цек|cek)',
];
const MEETING_SPOT_RE = new RegExp(MEETING_SPOT_RE_SOURCE.join('|'), 'iu');
const MEETING_SPOT_VETO_RE = /(?:паркир|parkir|гараж|garazh?|плац|цена|евр|евра|ден|спалн|spaln)/iu;

export function detectMeetingSpotAsk(text: string): boolean {
  if (!text) return false;
  const raw = text.toLowerCase();
  const n = normalizeMc(text);
  const fire = [raw, n].some(f => MEETING_SPOT_RE.test(f));
  if (!fire) return false;
  return !MEETING_SPOT_VETO_RE.test(raw) && !MEETING_SPOT_VETO_RE.test(n);
}

// "каде точно" patterns — these are WHERE_IS questions that should get
// a nearby landmark first, NOT the privacy protocol.
const KADE_TOCNO_RE = /(?:каде|каде)\s+(?:точно|тоцно|точно)|(?:точно|тоцно|точно)\s+(?:каде|каде)/iu;
/** True when the text is a "where exactly" question (not an explicit address demand). */
export function isKadeTocno(text: string): boolean {
  return matchesBoth(KADE_TOCNO_RE, text);
}

// =========================================================================
// NEW SCENARIO DETECTORS — bank-backed, deterministic
// =========================================================================

// Off-topic redirect: the client asks about Lina herself, small talk, or
// gibberish — NOT related to real estate. Redirect to the funnel.
// THE SELF-INTRO ARM NEEDS THE PRONOUN (the route-drift replay): the old
// `кој (си|сте|е) (ти|вие)?` had an OPTIONAL pronoun, so a bare «кој е …» was
// small talk — and «KOJ E NAJSKAPIOT STAN VO CENTAR?» (a price-extreme ask)
// and «KOJ E PODOBAR STAN OD OVIE DVA ?» (a recommendation ask) were answered
// with the off-topic redirect. «кој си/сте» is self-intro on its own; «кој е»
// only with the pronoun. Every other «кој е …» belongs to a property lane.
const OFFTOPIC_RE =
  /(?:кој\s+(?:си|сте)\s*(?:ти|вие)?|кој\s+е\s+(?:ти|вие)(?![\p{L}\p{N}])|што\s+(?:си|сте|правиш|правите|бараш|бараете)|како\s+(?:си|сте|е|викаш|викате)|(?:who\s+are\s+you|what\s+(?:are\s+you|do\s+you|is\s+your)|how\s+are\s+you|whats\s+up|hey|sup|hello\b|hi\b|привет|здраво\s+до)|колку\s+(?:години|пати|pline)\s+(?:си|сте|имаш|имате)|(?:tell\s+me\s+about\s+yourself|што\s+мислиш\s+за)|(?:дени|ноќи|denes|utre|vecher|sonce|dazhd|sneg|vreme)[^.!?]*\?)/iu;

/** True when the message is off-topic / small talk / self-intro question. */
export function detectOfftopic(text: string): boolean {
  // A question about the PROPERTY is never small talk. The self-intro arm
  // "како (си|сте|е|викаш)" matched „KAKO E RESENO PARKIRANJETO?“ on “како е”
  // and — because OFTOPIC is the first simple detector — served the off-topic
  // redirect to a parking question (queue #161/#164). The feature family owns
  // that text; the redirect must not claim it.
  if (detectFeatureAsk(text)) return false;
  // A PURE GREETING IS NOT SMALL TALK (the 2026-12-07 [08:55] TUI capture):
  // «ЗДРАВО КАКО СТЕ» is the greeting's own turn — the classifier's shared
  // whitelist owns it and the discovery responder answers greeting.open. But
  // this detector's «како (си|сте)» arm also fires, and OFFTOPIC is the FIRST
  // simple fast-path row, which runs BEFORE the classifier — so the greeting
  // was answered with the off-topic redirect. The whitelist decides here, in
  // the shared predicate, so the router mirror and the executor agree.
  if (GREETING_ONLY_RE.test(text.trim())) return false;
  // A SEARCH IS NEVER SMALL TALK (the [22:34] lane sweep): a message carrying
  // specs (rooms/м²/money/category) is doing business, however many stray
  // small-talk words ride on it — the redirect must not answer it. The policy
  // is the shared row (ADVICE_GATES.OFFTOPIC), not a local copy.
  if (!adviceLaneAdmits('OFFTOPIC', text)) return false;
  return matchesBoth(OFFTOPIC_RE, text) || extFires('offtopic', text);
}

// Follow-up defer: the client is not ready to decide.
const DEFER_RE =
  /(?:ќе\s+размислам|ќе\s+размислувам|ќе\s+се\s+јавам|ќе\s+се\s+техам|подоцна\s+ќе|не\s+сега|не\s+сум\s+сигурен|сега\s+не\s+сум|sakam\s+da\s+razmislam|ke\s+se\s+javam|podocna\s+ke|sakam\s+pa\s+razmislam|ke\s+razmislam|podocna\s+ke\s+se|ne\s+sum\s+siguran|ne\s+e\s+segas|sega\s+ne\s+sum|not\s+now|later|maybe\s+later|i.ll\s+(?:think|call|contact)|let\s+me\s+(?:think|check)|give\s+me\s+(?:a\s+)?(?:day|time|sec)|zapisete\s+me|запишете\s+ме|запиши\s+ме|евидентирај\s+ме|регистрирај\s+ме|одлагам|одложам|одложувам|одлагав|одложив|odlagam|odlozhuvam|odlagav|postpone|delay)/iu;

// GRAMMAR RULE for the same family: future-marker (ќе/би/подоцна) followed by
// up to two filler words then a decision-delay verb — covers every conjugation
// and word-order variation ("ќе размислам", "би се јавел подоцна", "ke ve
// povikam potoa", "подоцна ќе пишам") without enumerating phrases.
const DEFER_GRAMMAR_RE = new RegExp(
  '(?:ќе|ке|би|би|подоцна|подоцна|потоа|потоа|после|после)' +
  '(?:\\s+[а-яa-z]+){0,3}?' +
  '\\s+(?:размисл|размисл|јав|јав|повик|повик|вид|вид|пиш|пиш|пис|тех|тех|контакт|контакт)',
  'iu');

// A DEFERRAL HAS THE CLIENT AS ITS SUBJECT (the [22:28] capture): «KAKO KE GO
// KONTAKTIRAS AKO NE ZNAES KOJ BROJ E ?» — a challenge about HER reaching the
// owner — matched the grammar arm («ќе … контактираш») and was answered with the
// "I will contact YOU when something turns up" line: a nonsense reply to a
// client questioning whether she can even call the owner. Second-person forms
// of the contact verbs («ќе го контактираш», «ќе прашаш», «ќе му се јавиш»,
// «дали ќе контактирате») describe HER action — a question, never a deferral.
const DEFER_SECOND_PERSON_RE = new RegExp(
  '(?:ќе|ке|дали|dali|како|kako)\\s+(?:[а-яa-z]+\\s+){0,3}?'
  + '(?:контактираш|kontaktiras|контактирате|kontaktirate|прашаш|prasas|прашате|prasate'
  + '|јавиш|javis|јавите|javite|повикаш|povikas|повикате|povikate|пишеш|pises|пишете|pisete)',
  'iu');

/** True when the client wants to defer the decision. */
export const detectDefer = memoByText(detectDeferImpl);
function detectDeferImpl(text: string): boolean {
  // A DEFERRAL CARRYING A SEARCH IS STILL A SEARCH (the lane sweep): «ke se
  // javam podocna, baram stan do 80000 vo aerodrom» gives the criteria the
  // funnel needs — the “when you call, I'll be here” line would ignore them.
  if (!adviceLaneAdmits('DEFER', text)) return false;
  // Her action, asked about — a question, not a deferral (see above).
  if (DEFER_SECOND_PERSON_RE.test(text) || DEFER_SECOND_PERSON_RE.test(normalizeMc(text))) return false;
  // A VISIT WISH IS INTEREST, NEVER A DEFERRAL (the [19:26] capture): «OVOJ ZA
  // 350 EVRA KIRIJA BI GO VIDEL» matched the grammar arm (би + … + вид), so the
  // deferral lane answered a visit request with «Ќе зачувам белешка … штом ќе
  // има можност за посета» — and the fee protocol that owns that turn never
  // ran (tests/dual-rent-buy-serve.test.ts). The same veto keeps
  // «70 BI SAKAL DA GO POSETAM» in the visit lane.
  if (detectVisitInterest(text)) return false;
  return matchesBoth(DEFER_RE, text) || matchesBoth(DEFER_GRAMMAR_RE, text) || extFires('defer', text);
}

/** True when the client CHALLENGES how she would reach the owner («како ќе го
 *  контактираш ако не го знаеш бројот?»). The answer is the number she already
 *  holds plus the mechanism — never a deferral line. */
export function detectContactMechanicsChallenge(text: string): boolean {
  const flat = text.replace(/\s+/g, ' ');
  const cyr = normalizeMc(flat);
  const re = /(?:како|kako)\s+(?:ќе|ке|kje|ches)\s+(?:го|go|му|mu|ja|ја|да|da)?\s*(?:контактираш|kontaktiras|контактирате|kontaktirate|прашаш|prasas|прашате|prasate|јавиш|javis|повикаш|povikas)/iu;
  const numberDoubt = /(?:ако|ako)\s+(?:не\s+)?(?:го\s+|go\s+)?(?:знаеш|znaes|знаете|znaete)\s+(?:кој|koj)\s+(?:број|broj)/iu;
  const knowsNothing = /(?:не\s+)?(?:знаеш|znaes|знаете|znaete)\s+(?:кој|koj)\s+(?:број|broj)/iu;
  return re.test(cyr) || re.test(flat) || numberDoubt.test(cyr) || numberDoubt.test(flat)
    || knowsNothing.test(cyr) || knowsNothing.test(flat);
}

// Meta-clarification: the client clarifies their OWN previous words — no
// question, no criteria, no property. The [22:30] TUI capture: "NE MISLEV
// NISTO VULGARNO" — after an abrupt deterministic serve the client read it
// as an insinuation and defended themselves; an LLM round classified the
// no-info line (1645 ms) and the funnel just re-asked. These lines need NO
// brain: det-classify owns them as STAY so the funnel re-asks its next
// missing piece with zero round-trips. Deliberately NARROW — first-person
// negated-thought arms only: offense REPLAYS are quoted ("TI REKU...") and
// never match, property opinions without the clarifier verb ("stanot nema
// nishto losho") stay clean, and criteria lines extract slots before this
// detector is ever consulted.
//   • не мисл(ам/ев/еше)… вулгарн/лош  — the capture family
//   • не имав(ме) намера               — "no offense intended"
//   • не беше со зла/лоша намера       — third-person self-report form
const META_CLARIFY_RE = new RegExp(
  '(?<![\\p{L}])(?:не\\s+(?:мисл|mis)\\p{L}*[^.!?\\n]{0,30}(?:вулгарн|vulgarn|лош|losh)' +
  // negation fused into the auxiliary ("немав намера") or split ("не имав намера")
  '|(?:немав|немам|не\\s+имав)\\p{L}*(?:\\s+\\p{L}+){0,3}?\\s+намер\\p{L}*' +
  // "не бев/беше со зла намера" — бев/бевме/беше persons
  '|не\\s+(?:бев|беше)\\p{L}*(?:\\s+\\p{L}+){0,2}?\\s+(?:со|so)\\s+(?:зл|лош)\\p{L}*\\s+намер\\p{L}*)',
  'iu');

/** True when the message is a no-info clarification of the client's own words.
 *  Topic veto: property/price/service words mean the line is ABOUT the search
 *  (a negative opinion, a service correction) — real content the slot
 *  extractors and opinion lanes must see, never a meta-clarification. */
export function detectMetaClarify(text: string): boolean {
  if (!matchesBoth(META_CLARIFY_RE, text)) return false;
  return !matchesBoth(/(?:стан|stan|куќ|kukj|имот|imot|гарсон|garson|делов|delov|цена|cena|евр|evr|денар|denar|кири|kiri|куп|kup|најм|najm|изнајм|iznajm|продаж|prodazh|прода[вз]|prodav)/i, text);
}

// Price negotiation: the client asks to lower the price or requests a discount.
// DIRECTION SPLIT ([25:2x] queue, three same-day misroutes): this family owns
// price-DOWN traffic only. The bare comparatives (поевтино, пониско, поскапо)
// were once catch-alls here — they also matched an UPWARD-priced ask ("a nesto
// poskapo vo Centar?"), which served the fixed-prices owner-contact pitch at a
// client asking for a WIDER, pricier selection. The bare tokens are gone; the
// downward family survives only where a price noun anchors the same branch of
// the alternation, and inside NEGOTIATE_GRAMMAR_RE's
// price-adjective + price-noun grammar. The bare upward family belongs to
// detectBudgetUpAsk (its handler serve is presentPricierBatch in inbound.ts).
const NEGOTIATE_RE =
  /(?:може\s+ли\s+(?:помала|пониска|поевтина|поевтин|помал)|може\s+ли\s+(?:нешто|nesto)?\s*поевтин[оа]|moze\s+li\s+(?:nesto\s+)?poevtin[oа]|помала\s+(?:цена|евра|евро)|пониска\s+(?:цена|евра)|поевтин\s+(?:стан|нешто)|дали\s+(?:има|постои|ќе\s+има)\s+попуст|попуст|popust|намалување|namaluvanje|појефтинување|pojeftinuvanje|може\s+ли\s+да\s+се\s+договориме\s+за\s+цена|дали\s+е\s+(?:фиксна|финална|конечна)\s+цена|can\s+(?:you|we)\s+(?:lower|reduce|drop|negotiate|cut)\s+(?:the\s+)?(?:price|cost)|discount|cheaper|lower\s+price|price\s+(?:reduction|cut|drop|negotiat)|any\s+(?:wiggle|flexibility|room)\s+(?:on\s+the\s+)?price|is\s+(?:the\s+)?(?:price|cost)\s+(?:fixed|firm|final|negotiable)|negotiate|за\s+(?:цената?|cena(?:to)?)|nego\s+za\s+cena|цена\s+(?:доле|надолу|долу|намали)|него\s+за\s+цена|за\s+цената)/iu;

// MONEY, for the visit-wish veto above: a price word, a currency or a four-digit
// figure. An ЕВ number («66», «91») is identity, not money.
const NEGOTIATE_MONEY_RE =
  /(?:цена|cena|попуст|popust|поевтин|poevtin|појевтин|pojeftin|евра|evra|евро|evro|денар|denar|€|\d{4,})/iu;

// Reduction/correction verb stems shared by the negotiate grammar branches.
// Stem + any letter tail (`\p{L}*` — JS \b is ASCII-only so Cyrillic can
// never use \b) matches every conjugation without substring false-fires:
// 'namal' cannot sit inside an unrelated word. Sweep negotiate 24:09 found
// the whole word-class dark in one script: Cyrillic correction nouns
// ("корекција") were trapped by their own (?![\p{L}]) lookahead (the stem
// ends mid-word), and smal/spust/skrat/sval stems were enumerated too
// narrowly ("смали", "спустила", "скрати", "свали").
const NEG_STEMS = String.raw`(?:намал|namal|смал|smal|спуст|spust|spl?ust|сплост|скрат|skrat|свал|sval|кореги|koregi|кориги|корекци|korekci|попушт|popush|усогласув|usoglasuv)[\p{L}]*`;

// GRAMMAR RULE for negotiation: price-adjective + price-noun in either order,
// with optional fillers — covers "цена малку помала", "po evtina cena?",
// "дали цената е конечна тука" without enumerating each phrase.
const NEGOTIATE_GRAMMAR_RE = new RegExp(
  '(?:помал[ао]|пониск[ао]|поевтин[ао]?|фиксн[ао]|финалн[ао]|конечн[ао]|помал[ао]|пониск[ао]|поевтин[ао]?|фиксн[ао]|финалн[ао]|конечн[ао])' +
  '(?:\\s+(?:тука|тука|овде|овде|малку|малку|доста|доста|многу|многу))*' +
  '\\s+(?:цена|цена\\s+е|цената|цена|цената|евра|евро|евра|евро)' +
  // price-subject + reduction verb: the reflexive family "да се намали",
  // "да се смали", "korekcija/korekcii", "усогласување" — incl. the Latin
  // h-less spellings. The 22:10 field case "BI SAKAL DA SE NAMALI MALKU"
  // carries the reflexive clitic "се" — the old branch required the noun
  // "цена" directly before the verb and missed it.
  '|' +  '(?:цена|цената|cena|cenata)\\s+(?:да\\s+)?(?:се\\s+)?' + NEG_STEMS +
  '|' +
  // verb-first / noun-form-first: "namali ja cenata", "spusti go cenata",
  // "spustanje na cenata", "koregirajte ja malku cenata" — object (with
  // clitic/softener/preposition fillers) after the stem
  NEG_STEMS + '\\s+(?:(?:го|ја|go|ja)\\s*)?(?:(?:малку|malku|малце|malce|уште|uste|помал[ууиu])\\s*)?(?:(?:на|na|во|vo|околу|okolu)\\s*)?(?:цената|цена|cenata|cena)' +
  '|' +
  // Reduction intent WITHOUT the price noun nearby. CLOSED-CLASS + bounded:
  // (a) volitional "da se namali" — ДА REQUIRED, a bare "se namali"
  // substring-fires inside unrelated subjects ("se namali brojot na
  // klienti"); (b) reflexive + softener "se namali malku"; (c) the
  // amount-softener pair "малку помалу/malku pomalu" — 22:10's second
  // message; (d) explicit discount nouns; (e) the CASH idiom — "na kesh
  // podobra cena", "za kesh podobra ponuda" (cash-for-a-better-price is
  // always negotiation, never a search). Guarded upstream by the
  // dispatchSimple state gate; freshness/fee/budget vetoes in detectNegotiate.
  '(?:да|da)\\s+(?:(?:се|se)\\s+)?' + NEG_STEMS + '(?:\\s+(?:малку|malku|малце|malce|помал[ууиu]))?' +
  '|' +
  '(?:се|se)\\s+' + NEG_STEMS + '\\s+(?:малку|malku|малце|malce|помал[ууиu])' +
  '|' +
  '(?:за|za|на|na|во|vo)?\\s*(?:кеш|kes|kesh)[\\p{L}]*[^.!?\\n]{0,20}(?:подобр|podobr|попуст|popust|помал[аоу]|pomal[ao]|евтин|evtin|намал|namal)[\\p{L}]*' +
  '|' +
  // The guard trails the WHOLE group: "pomalku sobi/spalni/kvadrati" is a
  // property preference (fewer rooms), never a price negotiation.
  '(?:(?:мак?лу\\s+помал[ууиu])|(?:malku\\s+pomal[ууиu])|pomalku|po\\s*malku)(?!\\s+(?:sobi|spalni|kvadrati|metri|prostor|stan|m2|соби|спални|квадрати|метри|простор))' +
  '|' +
  // Correction/adjustment nouns standalone: "dali e vozmozna korekcija na
  // cenata?", "koregiraj go cenata" — the correction family is negotiate
  // territory (fixed-prices policy answer), NOT price-freshness (22:10).
  // (Cyrillic Корекци- rides NEG_STEMS — the old (?![\p{L}]) lookahead here
  // made the Cyrillic spelling unmatchable.) The discount nouns keep their
  // own word-boundary guards; the correction nouns ride NEG_STEMS.
  '(?<![\\p{L}])(?:popust|попуст|rabat|ратаб|скид[ао]|skid[ао])(?![\\p{L}])' +
  '|' +
  // DEAL-ROOM idiom: "има ли простор за договор околу цената?" — договор/
  // dogovor + за/околу + price noun is negotiation vocabulary (sweep 24:09).
  '(?:договор|dogovor)[\\p{L}]*\\s+(?:за|околу|za|okolu)\\s+(?:цената|цена|cenata|cena|сумата|sumata)' +
  '|' +
  // FUTURE-MARKER reduction: "ќе спушти малку?", "kje spusti sopstvenikot na
  // kes" — ke/ќе/kje + reduction verb, no price noun required. Gated by a
  // price-token lookahead (цен/евр/попуст/кеш within 30 chars) so "ke se
  // namali brojot na klienti" (an unrelated subject) stays out; the sval/
  // popush stems are inherently price-only and ride ungated — also as a
  // bare QUESTION ("сопственикот попушта ли нешто за сумата?").
  '(?:(?:ке|ќе|kje|ke)\\s+(?:се\\s+)?' + NEG_STEMS + '(?=[^.!?\\n]{0,30}(?:цен|cen|евр|evr|попуст|popust|кеш|kes))|(?:(?:ке|ќе|kje|ke)\\s+(?:се\\s+)?(?:свал|попушт|popush)[\\p{L}]*|(?:свал|попушт|popush)[\\p{L}]*\\s+(?:ли|li)(?![\\p{L}])))',
  'iu');

// COUNTER-OFFER (08:20): "dali moze za 150 e" — the client pushes back on a
// quoted price with a LOWER number. Shares zero vocabulary with the discount
// families above, so it fell through every detector into the closing fee
// disclosure. Grammar: modal/volitional + optional clitics + optional "za" +
// amount(+currency/bare-e suffix), or the amount-first inversion
// ("150 evra moze?"). Guards: (a) fee-payment consent NEVER negotiates
// ("ok ke platam 500 denari" is agreement — vetoed); (b) a cap word before
// the amount ("do 150 evra") is a BUDGET search, not a counter — excluded;
// (c) "za 2 spalni" is criteria, not an offer — noun-lookahead excluded;
// (d) freshness questions keep their fast-path (vetoed here too).
const COUNTER_MODAL = String.raw`(?:може|можам|можи|моза|mozhe|moze|moza|mozam|mozelo|ќе|ke|ще|shte|би|bi|договор|dogovor|дајте|dajte|дај|daj)`;
const COUNTER_PART = String.raw`(?:\s+(?:ли|li))?`;
const COUNTER_DA = String.raw`(?:\s+(?:да|da))?`;
const COUNTER_FILLER = String.raw`(?:(?:ја|ja|го|go|си|si|ти|ti|му|mu)\s+)*`;
// Stems use [\p{L}]* NOT \w* — JS \w is ASCII-only, so "евра"/"денари"
// (Cyrillic tails) never matched \w* and whole word-classes went dark.
const COUNTER_CUR = String.raw`(?:ден[\p{L}]*|den[\p{L}]*|евр[\p{L}]*|evr[\p{L}]*|eur|€|мкд|mkd|е|e)(?![\p{L}\p{N}])`;
const COUNTER_CRIT = String.raw`(?!\s*(?:спалн[\p{L}]*|spaln[\p{L}]*|соб[\p{L}]*|sob[\p{L}]*|м2|m2|м²|лица[\p{L}]*|lica[\p{L}]*|ден[\p{L}]*|den[\p{L}]*|евр[\p{L}]*|evr[\p{L}]*))`;
const COUNTER_GIVE = String.raw`(?:дадам|даам|дааш|дадеме|даде|давам|даваме|nudam|нуудам|dadam|daam|dademe|dadi|davam|davame|нуудам|нудам|nudam)`;
const COUNTER_TAKE = String.raw`(?:земам|земиме|зема|zemam|zemime|zema)`;
const COUNTER_PAY = String.raw`(?:плат[\p{L}]*|плаќ[\p{L}]*|plat[\p{L}]*|plakj[\p{L}]*)`;
// B9 the all-I-have idiom — "TOLKU IMAM", "tolku ke dadam", "poveke nemam":
// the client declares their ceiling without naming the property price.
// Shared with counterOfferFeeSized: an amount-less message matching THIS is a
// property offer, not consent context.
const COUNTER_CEILING = String.raw`(?:толку|tolku|totku)\s+(?:имам|imam|иам|кам|ќе\s+дадам|ke\s+dadam|dadam|дадам|мамам)|(?:повеќе|poveke|веќе|veke|ништо|nisto)\s+(?:повеќе\s+|poveke\s+)?(?:немам|nemam)`;

const COUNTER_OFFER_RE = new RegExp(
  // B1 modal [+li] [+da] [clitics] [za/na] + amount + currency
  //   "dali moze za 150 e", "moze li na 150 evra", "може ли на 130000 евро?"
  COUNTER_MODAL + COUNTER_PART + COUNTER_DA + String.raw`\s+` + COUNTER_FILLER
  + String.raw`(?:за\s+|на\s+|za\s+|na\s+)?`
  + String.raw`(?!(?:до|do|под|pod|околу|okolu)(?![\p{L}\p{N}]))`
  + String.raw`\d[\d\s.,]*\s*` + COUNTER_CUR
  // B2 modal [+li] [+da] [clitics] za/na + BARE amount — "moze za 150?"
  //   (not "za 2 spalni")
  + '|' + COUNTER_MODAL + COUNTER_PART + COUNTER_DA + String.raw`\s+` + COUNTER_FILLER
  + String.raw`(?:за|на|za|na)\s+\d[\d\s.,]*(?![\p{L}\p{N}])` + COUNTER_CRIT
  // B3 pay-verb + amount + currency — "ke platam 140000", "би платил 25000 денари"
  + '|' + COUNTER_PAY + String.raw`\s+` + String.raw`\d[\d\s.,]*\s*` + COUNTER_CUR
  // B4 pay-verb + BARE amount — "ke platam 140000"
  + '|' + COUNTER_PAY + String.raw`\s+\d[\d\s.,]*(?![\p{L}\p{N}])` + COUNTER_CRIT
  // B5 give/offer verb [+ли] + amount (currency optional) — "Дадам 450 евра",
  //   "ke dadam 400 e", "nudam 120000 evra kesh odma", "ке даде ли 130000 евра
  //   за брза продажба" (the question particle rides after the verb)
  + '|' + COUNTER_GIVE + COUNTER_PART + String.raw`\s+` + String.raw`\d[\d\s.,]*\s*` + String.raw`(?:` + COUNTER_CUR + String.raw`)?` + COUNTER_CRIT
  // B6 amount + currency, then a give/take verb within one clause —
  //   "350 евра можам да дадам", "за 1800 евра ја земам одма"
  + '|' + String.raw`\d[\d\s.,]*\s*` + COUNTER_CUR + String.raw`[^.!?\n]{0,20}`
  + String.raw`(?:ја\s+|go\s+)?` + String.raw`(?:` + COUNTER_GIVE + '|' + COUNTER_TAKE + '|' + COUNTER_PAY + String.raw`)(?![\p{L}\p{N}])`
  // B6b "will it pass/does it work" + za/na + amount — "ke pomine li za
  //   400e?", "molam za 140000 evr ako biva", "dali ke bide za 95000?"
  + '|' + String.raw`(?:помина[\p{L}]*|pomine[\p{L}]*|бива[\p{L}]*|biva[\p{L}]*|биде[\p{L}]*|bide[\p{L}]*|молам|молете|моли[\p{L}]*|molam|moli[\p{L}]*)` + COUNTER_PART + COUNTER_DA
  + String.raw`\s+` + String.raw`(?:за|на|za|na)\s+\d[\d\s.,]*` + COUNTER_CRIT
  // B6d accept-verb + amount — "dali ke prifatite 95000?", "prihakjam
  //   130000", "prifakjame 95000 evra?"
  + '|' + String.raw`(?:прифат[\p{L}]*|прифаќ[\p{L}]*|prifat[\p{L}]*|prifakj[\p{L}]*|prihakj[\p{L}]*|prihvat[\p{L}]*)`
  + String.raw`\s+\d[\d\s.,]*\s*` + String.raw`(?:` + COUNTER_CUR + String.raw`)?` + COUNTER_CRIT
  // B6c amount + ponuda/spremni/prifat declaration — "110000 e mojata
  //   posledna ponuda", "imam 80000 eur spremni", "dali ke prifatite 95000?"
  + '|' + String.raw`\d[\d\s.,]*\s*` + String.raw`(?:` + COUNTER_CUR + String.raw`)?`
    + String.raw`[^.!?\n]{0,30}(?:понуд[\p{L}]*|ponud[\p{L}]*|спремн[\p{L}]*|spremn[\p{L}]*|прифат[\p{L}]*|prifat[\p{L}]*|бива[\p{L}]*|biva[\p{L}]*|помина[\p{L}]*|pomine[\p{L}]*|спушт[\p{L}]*|spust[\p{L}]*|намал[\p{L}]*|namal[\p{L}]*)`
  // B8 infinitive bridge (10:54) — "DALI KE MOZE DA GO KUPAM ZA 150000":
  // modal chain + da + [clitics] + any short verb phrase + optional za/na +
  // amount (bare or suffixed). The bounded bridge covers every infinitive
  // between the modal and the money.
  + '|' + COUNTER_MODAL + COUNTER_PART + COUNTER_DA + String.raw`\s+`
  + String.raw`(?:(?!(?:до|do|под|pod|околу|okolu)(?![\p{L}\p{N}]))[^.!?\n]){0,24}?` + String.raw`(?:за|на|za|na)?\s*(?!(?:до|do|под|pod|околу|okolu)(?![\p{L}\p{N}]))\d[\d\s.,]*(?![\p{L}\p{N}])` + COUNTER_CRIT
  // B9 the all-I-have idiom (see COUNTER_CEILING)
  + '|' + COUNTER_CEILING
  // B7 amount-first inversion — "150 evra moze?", "110000 moze?", "500 den togash?"
  + '|' + String.raw`\d[\d\s.,]*\s*` + String.raw`(?:` + COUNTER_CUR + String.raw`)?` + String.raw`\s*(?:може|можам|moze|mozam|тогаш|togash)(?![\p{L}\p{N}])`,
  'iu');

/** Is the offer amount in FEE territory (viewing fee: ≤2000 den / ≤100 evr,
 *  unqualified ≤2000)? Fee-sized consent ("ok ke platam 500 denari") stays fee
 *  consent; larger amounts are PROPERTY counter-offers and belong to
 *  negotiate. No amount at all = consent context (pure "vo red ke platam"). */
const FEE_SIZED_RE = /(\d[\d\s.,]*)\s*(евр[\p{L}]*|evr[\p{L}]*|eur|€|ден[\p{L}]*|den[\p{L}]*|мкд|mkd|е|e)?(?![\p{L}\p{N}])/iu;

// Ceiling idiom as a standalone regex (shared with COUNTER_OFFER_RE's B9
// branch via the same source stem constant above).
const COUNTER_CEILING_RE = new RegExp(COUNTER_CEILING, 'iu');

/** Exported for the misroute layer (B): is this message a PROPERTY-sized
 *  counter-offer ("dali moze za 150 e", "TOLKU IMAM", "ke platam 140000")?
 *  True iff the counter-offer shape fires AND the amount is not fee-sized. */
export function isPropertyOffer(text: string): boolean {
  return COUNTER_OFFER_RE.test(text) && !counterOfferFeeSized(text);
}

/** Exported for the misroute layer (B): the same magnitude truth decides
 *  whether a post-fee-ask client message is fee-sized (legal) or a
 *  property-sized offer (the previous fee ask was misrouted). */
export function counterOfferFeeSized(text: string): boolean {
  const match = FEE_SIZED_RE.exec(text);
  if (!match) {
    // No amount anywhere. The ONLY amount-less counter-offer branch is the
    // ceiling idiom ("TOLKU IMAM") — that is a property offer, not consent.
    return !COUNTER_CEILING_RE.test(text);
  }
  const n = parseInt(match[1].replace(/[\s.,]/g, ''), 10);
  const cur = (match[2] ?? '').toLowerCase();
  if (/^(евр|evr|eur|€)/.test(cur)) return n <= 100;
  if (/^(е|e)/.test(cur)) return n <= 50; // bare "e" suffix: "10 e" fee, "250e" property
  return n <= 2000; // denari, mkd — or an unqualified figure
}

/** True when the client wants to negotiate the price. */
export const detectNegotiate = memoByText(detectNegotiateImpl);
function detectNegotiateImpl(text: string): boolean {
  // A CHEAPER SEARCH IS NOT A NEGOTIATION (the lane sweep): «daj mi poevtino
  // stan do 70000 vo karpos», «sakam stan so popust do 80000» name new rows —
  // the cheaper/re-search lane owns them, and the fixed-price answer is wrong.
  // A bare «poevtino»/«popust» about the flat on the table carries no specs,
  // so it still negotiates. A CHOICE ask (the route-drift replay) is the
  // recommendation lane's turn — the two ЕВ numbers inside «koj stan bi mi go
  // preporacale 54 ili 63?» hit the counter-offer grammar. Both members are
  // rows of the one gate (ADVICE_GATES.NEGOTIATE), not local copies.
  if (!adviceLaneAdmits('NEGOTIATE', text)) return false;
  // AN ALTERNATIVE BUDGET IS A SEARCH, NEVER A COUNTER-OFFER (the [20:08]
  // capture): «MOZE SO EDNA DO 80000 ILI DVE DO 140000» answers "how much do
  // you want to spend, and how many" — the counter-offer grammar's modal
  // bridge (modal … amount) claimed it, the slot pass never ran, and the
  // fixed-price owner pitch was served instead of the pair. The modal bridge
  // also carries the family's CAP-WORD guard now (B8), so a plain "moze do
  // 80000" is a search refinement too; this veto is the belt for the arm.
  if (detectCountBudget(text)) return false;
  // A STATED CAP IS A SEARCH, NOT A COUNTER-OFFER (the [01:51] field capture):
  // «ДО 200 000 МОЖЕ СЛОБОДНО» answers "how much can you spend?" — it raises
  // his ceiling. The counter-offer grammar claimed the figure and served
  // «Сопственикот ја одредува сумата…», so the client repeated himself twice
  // («ПОСКАПИ ОД 180000…», «ДО 200 000 МОЖЕ СЛОБОДНО») and never got a search.
  // An OFFER keeps its lane: a pay/offer verb means the money is aimed at the
  // flat on the table ("ke dadam 120000", "плаќам до 120 000").
  if (detectBudget(text) !== undefined
      && /(?<![\p{L}])(?:до|do)\s*\d/iu.test(text)
      && !/(?:дадам|дам|платам|плаќам|нудам|dadam|dam|platam|plakjam|nudam)/iu.test(text)) return false;
  // A VISIT REQUEST IS NOT A COUNTER-OFFER (the [09:16] V16K11 capture): «MOZE
  // SAKAM POSETA ZA 66 I ZA 91» — the modal «MOZE» plus «ZA 66» matched the
  // bare-amount arm, so the client's THIRD attempt to book a viewing was
  // answered with the fixed-price owner pitch («Вредноста на недвижностите ја
  // одредуваат сопствениците…») instead of the contact ask the funnel owed.
  // The numbers in a visit request are ЕВ numbers, never money, so the money
  // lane only speaks when the message carries a price word, a currency or a
  // figure big enough to be a price.
  if (detectVisitInterest(text) && !NEGOTIATE_MONEY_RE.test(text)) return false;
  return matchesBoth(NEGOTIATE_RE, text) || matchesBoth(NEGOTIATE_GRAMMAR_RE, text) || extFires('negotiate', text)
    // Counter-offer class — freshness keeps its fast-path; fee-consent wins
    // only for FEE-SIZED amounts ("ok ke platam 500 denari" = consent, while
    // "ke platam 140000" = a property counter-offer).
    || (COUNTER_OFFER_RE.test(text) && !detectPriceFreshness(text)
        && !(detectFeePaymentAgreement(text) && counterOfferFeeSized(text)));
}

// Provision / commission ask.
// THE COMMISSION NOUN (or the agency-fee phrase) IS REQUIRED. The old list also
// carried a bare «колку е …» arm, which is not commission vocabulary at all:
// every how-MUCH question in the language matched it — «КОЛКУ Е ТОА ПОКВАДРАТ»
// (the [22:11] capture) was read as a commission ask, so the INFO block's own
// veto (`!detectProvisionAsk`) skipped the rate answer and the turn fell to a
// closing line. A bare «колку е?» after a commission disclosure is context, and
// the caller already owns that context; the detector only reads the noun.
const PROVISION_RE =
  /(?:провизи[јjа]+|provizija|provizion|provizia|commission|агенциск[аои]\s+(?:надомест|цена|трошок|услуга)|агенциск[аои]а?т?а?\s+услуга|[аa]генck[аa]а?т?[аa]?\s+(?:услуга|usluga)|agencka[аaтt]*\s+(?:услуга|usluga)|(?:дали|dali)\s+(?:има|постои|ќе\s+плаќам)\s+провизиј)/iu;

/** True when the client asks about provision/commission. */
// ── THE FEE-NAG GRAMMAR (visit fee, 300 and 500) ────────────────────────────
// A client never quotes our bank. Resistance arrives in productive Macedonian
// families, so matching the FAMILY — stems + any inflection (\p{L}*), free word
// order, optional clitics (не/ќе/да/ми/се) — recognises paraphrases the fixed
// phrase lists miss. Input is normalised to Cyrillic (normalizeMc), so every
// stem is written ONCE:
//
//   1 NEGATED PAY/ACCEPT    "не плаќам за посета", "нема да платам",
//                           "никогаш не сум платил", "не прифаќам надомест"
//   2 CHARGE + OBJECT       "земате пари за посета", "за гледање барате пари",
//                           "наплаќате за разгледување" (money optional)
//   3 UNIVERSAL/COMPARATIVE "никој не наплаќа", "кај другите агенции е
//                           бесплатно", "само вие земате пари"
//   4 VALUE COMPLAINT       "300 денари се многу", "превисоко за посета",
//                           "глупости се овие"
//
// NOT nags: positive consent ("ќе платам 300 за посета"), a neutral
// how-much/why question ("колку е за посета?", "зошто наплаќате?") and fee
// doubt without a resistance verb ("не знам дали да платам").
const NAG_VISIT_RE = new RegExp(VIEWING_NOUN_SRC, 'iu');
// THE VIEWING VERB FAMILY (the [10:19] field capture): the shared viewing
// NOUNS (посета/гледање/влез) are not how a client asks the charge question —
// «КЕ МИ НАПЛАТИТЕ ЗА ДА ГО ВИДАМ ?» names the visit with the VERB «видам».
// Without it the nag predicate saw a charge verb with NO object, the turn fell
// through the ladder, the classifier read the future-tense verb as consent
// and the funnel jumped straight to contact collection. The verbs are safe as
// a fee referent: the nag arms still need an object / charge frame, so
// «ГЛЕДАВ ЕДЕН СТАН…» (a recall answer) never fires.
const NAG_VIEW_VERB_RE = /(?:вида|виде|види|vid|гледа|gleda|погледн|pogledn)\p{L}*/iu;
// Money NOUNS only — a bare amount ("60.000 евра") is a property price, never
// a fee object; "baram stan do 60000 evra" must not read as fee resistance.
// «наплата» is the charge NOUN itself (the [14:24] capture): without it a
// negated refusal on the charge («НЕ САКАМ НАПЛАТА ЗА ПОСЕТА», «НЕ ТРЕБА
// НАПЛАТА») had no fee OBJECT, so arm 1 (negated pay) demanded a visit noun and
// the refusal fell out of the ladder. It is the SAME explicit noun list the
// existence frame uses, never the bare stem: `наплат\p{L}*` also spells the
// VERB, and «naplatuvate za stanot?» (a property question) must keep its own
// lane — the [13:09] test pins that.
const NAG_FEE_OBJECT_RE = new RegExp('(?:пари|парите|надомест\\p{L}*|такс\\p{L}*|'
  + _feeChargeNoun + '|провизи\\p{L}*|комиси\\p{L}*|цената|цена)', 'iu');
// Word boundary AFTER the particle: "не плаќам" (space follows) must match;
// the earlier (?![^\p{L}]) required a letter next and silently never fired.
// Dialect negators ride in the same class: "неќам/нејќам" (не сакам) and the
// Latin typing "nekjam" (normalizeMc → некјам) were not particles anywhere, so
// "NEKJAM DA PLATAM" never reached the negated-pay arm and burned no rung.
const NAG_NEGATION_RE = /(?:^|[^\p{L}])(?:не|нема|немам|неможам|никогаш|ниту|неќ\p{L}*|нејќ\p{L}*|некј\p{L}*)(?=$|[^\p{L}])/iu;
// «PLACKAM»/«NE PLACKAM» is how the field types ПЛАЌАМ (the [23:2x] rent batch);
// normalizeMc reads ck as ц+к (it MUST — «katolicka» is the town's landmark), so
// the pay verb arrives as «плацкам» and the whole family (negated payment, fee
// traffic, the refusals) stared at a non-word. The alias lives HERE, on the one
// lexeme, so no place name is ever folded into nonsense.
const NAG_PAY_STEM_RE = /(?:плат|плаќ|плацк|прифаќ|прифат|дад|дава|подмир|покрив)\p{L}*/iu;
// A UNIVERSAL / ONLY-YOU CLAIM carries its OWN fee referent (§2: «NIKOJ NE
// NAPLATUVA…» is a NAG, not a why-question). It needs no visit noun: the charge
// verb IS the object, exactly like the [12:27] personal claim. This class is
// deliberately NARROWER than NAG_UNIVERSAL_RE: «сите» is a quantifier over
// FLATS («сите станови се мали»), so it is absent here and only the
// comparison-with-the-market shapes ride.
const UNIVERSAL_CLAIM_RE = /(?<![\p{L}\p{N}])(?:никој|ниту еден|другите|сите\s+(?:други|останати)|други агенции|друга агенција|секаде|на друго место|кај другите|само вие|само ви|само кај вас|ни(?:ка|г)де)(?![\p{L}\p{N}])/iu;
const NAG_CHARGE_STEM_RE = /(?:зема|наплаќ|наплат|бара|дава|плаќ)\p{L}*/iu;
// THE ABSENCE SHAPE (the 2026-12-01 backlog sweep): «500 DEN ZA POSETA NEMA
// NIKADE» — "you will not find this charge anywhere" — is the same universal
// claim as «НИКОЈ НЕ НАПЛАТИЛ»/«СИТЕ ДРУГИ», written as the non-existence of the
// charge instead of the non-existence of the payer. It matched no family, so
// the complaint fell out of the ladder and the commission lane answered a
// VISIT-fee objection with the commission terms (§2 isolation breach).
// Scoped by the same arms as every other universal: a visit/fee referent is
// still required, so «nema nikade stan vo aerodrom» stays a stock remark.
const NAG_UNIVERSAL_RE = /(?<![\p{L}\p{N}])(?:никој|ниту еден|сите|другите|други агенции|друга агенција|секаде|на друго место|кај другите|само вие|само ви|само кај вас|ни(?:ка|г)де|ni(?:ka|g)de)(?![\p{L}\p{N}])/iu;
// A universal claim whose ONLY fee referent is the charge verb is resistance
// when it is PERSONAL: «НИКОЈ НЕ МИ НАПЛАТИЛ ДО СЕГА» — no one has ever charged
// ME (the [12:27] capture). The bare generic («NIKOJ NE NAPLAKJA» — nobody
// charges) is the market ARGUMENT about the practice, which the fee.why
// rationale answers while the funnel stays at the question (the [22:26] pin).
// The first-person clitic / the personal-experience word is what separates the
// two; a visit or fee noun still makes either one a nag through the arms above.
const NAG_PERSONAL_CLAIM_RE = /(?<![\p{L}])(?:ми|ме|мене|никогаш|nikogas|до\s*сега|do\s*sega)(?![\p{L}])/iu;
// The VALUE predicate is a WORD CLASS (grammar.ts, buildFeeValueComplaintSlots):
// the dialects a capture surfaces (скупо/купо, бесмислица, апсурд, срамота,
// нема смисла, изнудување…) are entries there, never new logic here. Two
// spellings need the raw text as well as the normalised form: "scapo" is the
// common c-for-k typing and normalizeMc maps c→ц, so the normalised string is
// "сцапо" — the class carries both and the caller tests both.
const NAG_VALUE_RE = buildFeeValueComplaintSlots();
// "зошто" also appears as "зосто" once normalized: normalizeMc maps Latin
// letter-by-letter, so the common typing "zosto" becomes з-о-с-т-о (the sh
// digraph only fires for "sh"). Missing this variant made "zosto naplatuvate
// poseta?" a NAG and burned a rung on a genuine why-question.
const NAG_NEUTRAL_ASK_RE = /(?:колку|која е цената|која е цена|зошто|зосто|зашто|засто|дали)\p{L}*/iu;
// The commission nouns (the OTHER money topic, §2) and the nouns that name the
// visit fee. A commission-only message must never reach the fee ladder.
const PROVISION_ONLY_NOUN_RE = /(?:провизи|комиси|provizi|komisi)\p{L}*/iu;
const VISIT_FEE_NOUN_RE = new RegExp(
  `(?:${VIEWING_NOUN_SRC})|(?:надомест|такс|гледа|разгледува|посет|влез)\\p{L}*`, 'iu');
const NAG_DOUBT_RE = /(?:не знам|незнам|не ми е јасно|не разбирам|не сум сигурен|се мислам)/iu;
// RHETORICAL CHALLENGE — a place-word (каде/кај, also "од каде") plus an
// ATTRIBUTION verb: the client asks where WE saw/wrote the fee. Normalised to
// Cyrillic by normalizeMc, so the Latin typings ("kaj se videlo") arrive as
// кај/каде and one alternation covers both scripts.
// PRACTICE DISAPPROVAL — the client rejects the FEE MODEL, not a property:
// "NE MI SE DOPAGJA VAKOV PRINCIP NA RABOTA" ([23:12]), "не ми се допаѓа
// вашиот пристап", "не ми е ок оваа политика". Grammar: a DISLIKE verb plus a
// POLICY noun in the same breath. A dislike of the PROPERTY ("ne mi se dopagja
// stanot", "не ми се допаѓа локацијата") names no policy noun and keeps its own
// lane, and the ASSERTION frame ("тоа се вашите правила") stays the fee.rules
// EXPLANATION — its no-rung contract is pinned in tests/fee-serve-routing
// ("e2e [12:40]"). Only the disapproval is resistance.
// …and the VERB+NOUN grammar itself lives in grammar.ts
// (buildFeePracticeDislikeSlots), both scripts, both orders:
//   не ми се допаѓа + принцип/работа/пристап/политика/услов/начин/пракса
const NAG_PRACTICE_DISLIKE_RE = buildFeePracticeDislikeSlots();
// DEMAND TO CHANGE THE RULES — "PA PROMENETE GI PRAVILATA ZOSTO OVA STVARNO
// NE E NORMALNO" (the [10:25] transcript). The client is not asking WHAT the
// rules are (that is fee.rule.hold, no rung) — he demands they be CHANGED
// because he rejects them: the practice-disapproval family in its imperative
// shape. Without this arm the message matched no fee lane at all, the
// classifier read it as a criteria turn and the typed-search answer ("немам
// куќа во Центар…") replied to a fee fight — the ladder stopped at rung 2 and
// the binary decision question was never asked. Both word orders; the
// rules/terms NOUN is what makes it policy traffic (a demanded price change
// stays with the negotiation lanes). Normalised to Cyrillic by normalizeMc,
// so the Latin typings arrive as променете/правилата and one alternation
// covers both scripts.
// THE RESTATED FEE IN A CHALLENGE FRAME (arm 4f): an amount WITH ITS UNIT
// beside a deictic/challenge particle. The UNIT is captured because the
// magnitude ceiling differs (£ vs denar) and because the figure that matters
// is the one the unit belongs to — «PA AKO POSETAM 10 STANA TOA SE 5000DEN…»
// has a fee-sized «10» FIRST and a 5.000-denar total after it, and judging the
// first number called arithmetic resistance.
const NAG_RESTATE_AMOUNT_RE = /(?<![\p{L}\p{N}])(\d[\d\s.,]*?)\s*(ден\p{L}*|den\p{L}*|мкд|mkd|евр\p{L}*|evr\p{L}*|eur|€)(?![\p{L}\p{N}])/iu;
const NAG_RESTATE_FRAME_RE = /(?<![\p{L}])(?:ама|ama|ова|ova|оваа|ovaa|тоа|toa|толку|tolku|вака|vaka|така|taka)(?![\p{L}])/iu;

const NAG_RULES_CHANGE_RE = new RegExp(
  '(?:промен|измен|смен|менува)\\p{L}*[^.!?\\n]{0,24}(?:правил|услов|тариф|ценовник|политик)\\p{L}*'
  + '|(?:правил|услов|тариф|ценовник|политик)\\p{L}*[^.!?\\n]{0,24}(?:промен|измен|смен|менува)\\p{L}*',
  'iu');

// HESITATION family (family 5) — bare non-acceptance in the fee context.
// Trailing \p{L}* so the stems take their inflections ("не го очекував", "незнам"):
// without it the lookahead rejected every inflected form and the family never
// fired for the live burst.
// "о[чц]е[кј]?ува": normalizeMc maps a bare Latin "c" to ц (че only exists for
// the "ch" digraph), so "ocekuvav" arrives as оцекував while a Cyrillic
// "очекував" keeps ч — and the "kju" typo adds а ј. Every inflection carries
// \p{L}*: without it the trailing lookahead rejected "сигурен" and the family
// never fired for the live burst.
const NAG_HESITATION_RE = /(?:^|[^\p{L}])(?:не\s*знам|не\s+сум\s+сигур\p{L}*|се\s+мислам|не\s+(?:го\s+)?о[чц]е[кј]{0,2}ува\p{L}*)(?=$|[^\p{L}])/iu;
// A where-word ("ne znam KADE e stanot") is a LOCATION ask, never hesitation.
const WHERE_WORD_IN_HESITATION_RE = /(?:^|[^\p{L}])(?:каде|кај|kade|kaj|kaj|kude)(?=$|[^\p{L}])/iu;
// A timing word alone ("ne znam KOGA") is scheduling intent, never hesitation.
const TIMING_INTENT_RE = /(?:^|[^\p{L}])(?:кога|koga)(?=$|[^\p{L}])/iu;
// "пиш" AND "пис": normalizeMc transliterates letter-by-letter, so "pise/
// pisuva" arrives as пис- (the sh digraph only fires for "sh"), while a
// Cyrillic "пишува" keeps the ш. Both stems are needed.
const NAG_CHALLENGE_RE = /(?:^|[^\p{L}])(?:каде|кде|кај)[^.!?\n]{0,28}?(?:вид|глед|пиш|пис|чит|најд|чу)\p{L}*/iu;
// "од каде пари за посета" — the source demand without an attribution verb.
const NAG_FROM_RE = /(?:^|[^\p{L}])од\s+каде(?=$|[^\p{L}])/iu;
// THE BARE CHARGE QUESTION (family 2b — the [13:09] capture). The whole
// message is the 2nd-person charge verb and a question mark —
// «NAPLATUVATE ?» — served right after the fee.ask, hours after every other
// arm had been hardened. AGENTS.md's nag list names a CHARGE QUESTION beside
// accusations, complaints and refusals, but family 2 demands an OBJECT noun
// ("zemaте PARI") and family 1 a negation, so this shape matched NOTHING: the
// turn fell through the money lanes and the SAME fee.ask line was served a
// second time (the re-disclosure the [22:0x] rule exists to prevent).
// The anchor is the thing that makes this safe: only a message that IS the
// charge verb (with at most a leading connective/dali and a trailing
// particle) fires, so every longer sentence keeps its own lane. Stems, not
// surface forms: normalizeMc maps the Latin typings per letter (kj→ќ, c→ц,
// s→с), so "naplakjas", "naplakate", "naplatuvas" arrive spelled differently
// from their Cyrillic originals — the stem + \p{L}* covers every inflection.
// The leading connective ("A ZEMATE ?", "DALI NAPLATUVATE ?") is stripped by
// its own LITERAL regex and the bare-question test runs on the remainder: a
// string-built alternative list inside the anchored pattern is one escaping
// slip away from never matching the prefix at all, and this is the family that
// has to fire from the very first message.
const NAG_CHARGE_QUESTION_LEAD_RE = /^(?:дали|зарем|па|а|и|вие|dali|zarem|pa|vie)\s+/iu;
const NAG_CHARGE_QUESTION_VERB =
  '(?:наплатува|наплаќа|наплака|наплата|наплати|зема|плаќа|плака|плати)\\p{L}*';
const NAG_CHARGE_QUESTION_RE = new RegExp(
  '^\\s*' + NAG_CHARGE_QUESTION_VERB
  + '(?:\\s+(?:вие|vie|па|pa|и|i|а|a))?\\s*[.?!…]*\\s*$',
  'iu');
// A payment-METHOD ask ("plakjate so kartichka?", "naplatuvate na smetka?")
// wears the same charge verb but is about how to pay, not whether to — it is
// never resistance and must keep its own lane.
const NAG_METHOD_ASK_RE =
  /(?:картичк|kartichk|банка|banka|готовин|gotovin|кеш(?![а-ш])|kesh|уплат|uplat|трансфер|transfer|сметк|smetk|онлајн|online|paypal)/iu;

/**
 * True when the client RESISTS the visit fee (300 or 500) — the single
 * predicate the ladder uses, so a nag in any wording or script climbs exactly
 * one rung. Genuine questions and consent are excluded (see the grammar block
 * above); callers gate on the fee context (closing, fee not yet agreed).
 */
// --- CHEAP-PRICE VALENCE -----------------------------------------------------
// The fee is never called CHEAP by a client who has not paid it: "многу ефтина
// цена" is one-directional evidence about the PROPERTY price. Before this, the
// shared money word (цена) made the turn fee traffic and the value class
// (`многу`) made it a complaint, so a compliment climbed the fee ladder.
// The predicate is deliberately lexical (it may not call the fee detectors that
// call it) and only fires when no fee referent is present.
const CHEAP_PRICE_RE = /(?:^|[^\p{L}])(?:ефтин\p{L}*|евтин\p{L}*)/iu;
const CHEAP_PRICE_PHRASE_RE = /(?:поволн\p{L}*\s+(?:цена|cena)|добра\s+цена|dobra\s+cena|одлична\s+цена|odlicna\s+cena|ниска\s+цена|niska\s+cena|супер\s+цена|super\s+cena|(?:цена|cena)\p{L}*\s+(?:е\s+|e\s+)?(?:добра|dobra|одлична|одлицна|odlicna|поволна|povolna|ниска|niska|супер|super))/iu;
const EXPENSIVE_PRICE_RE = /(?:^|[^\p{L}])(?:скап\p{L}*|скуп\p{L}*|прескап\p{L}*|превисок\p{L}*)/iu;
const EXPENSIVE_PRICE_PHRASE_RE = /(?:висока\s+цена|visoka\s+cena|превисока\s+цена|previsoka\s+cena)/iu;
// "поевтино / poeftino" asks for a CHEAPER search — a command, not an opinion.
const COMPARATIVE_CHEAPER_RE = /(?:по(?:евтин|ефтин|ектин)|po(?:eftin|jeftin|ektin))/iu;
const FEE_REFERENT_RE = /(?:посет\p{L}*|гледањ\p{L}*|разглед\p{L}*|провизи\p{L}*|такс\p{L}*|надомест\p{L}*|комиси\p{L}*)/iu;

/** True when the message carries a FEE object (visit, commission, fee-sized
 *  sum) rather than the property price. The amount arm requires an explicit
 *  currency so a bare "44 м²" cannot read as a fee. */
function hasFeeReferent(text: string): boolean {
  const t = normalizeMc(text);
  if (FEE_REFERENT_RE.test(t)) return true;
  const m = FEE_SIZED_RE.exec(t);
  return !!m && !!m[2] && counterOfferFeeSized(t);
}

export type PriceEval = 'cheap' | 'expensive';

/** The client's VALENCE about the price on the table. Cheap is the safe, wired
 *  half (see detectPriceEval callers); expensive stays detected but un-routed
 *  until the fee/property ambiguity is resolved by the arbitration layer. */
export const detectPriceEval = memoByText(detectPriceEvalImpl);
function detectPriceEvalImpl(text: string): PriceEval | undefined {
  // A SEARCH REQUEST IS NOT A VALENCE REMARK (the route-drift replay): «MI
  // TREBA DUKJAN VO CENTAR / MOZE DA GO IZNAJMAM , A AKO IMA DOBRA CENA MOZE I
  // DA KUPAM» names a request, a type and BOTH services — «ako ima dobra cena»
  // is his condition, not praise for a price on the table. Production served it
  // as an unknown property-price evaluate (no owner), and the mirror predicted
  // PRICE_EVAL_CHEAP, so the valence lane was one step from answering a search
  // with «цената е навистина поволна». The veto sits HERE, in the parser, so
  // every caller (router mirror, moneyArbitration, arbiterLlm, routeHealth)
  // agrees — a valence axis only exists for a property that is ON THE TABLE.
  if (isStockSearch(text)) return undefined;
  // A REMEMBERED PRICE IS NOT A VERDICT ON THE CARD (the [20:51] sibling, found
  // on the FLAT probe): «NE I GO PAMTAM BROJOT , AMA ZNAM DEKA IMASE DOBRA
  // CENA» describes a listing the client cannot name, and the cheap lane
  // answered «Токму затоа и Ви ја предложив — односот цена и квалитет е многу
  // добар», praising a card he never evaluated (then asked if they continue
  // with the viewing). The valence axis only exists for a property ON THE TABLE
  // and a remark ABOUT it; the recall lane owns this turn.
  if (detectNumberUnknownRecall(text)) return undefined;
  // A PARTIAL-DESCRIPTION SEARCH IS NOT A PRICE EVALUATION (the 10:50–10:51
  // class): a remembered property description ("ИСТО ЕФТИНА ВО СУТЕРЕН
  // БЕШЕ…", "ПОМОГНИ МИ СО ЕДНА ГАРСОЊЕРА ВО ТОЈ РЕОН ШТО ЈА ИМАВТЕ") is
  // asking to locate the flat, not asking whether the price is good. The
  // price-eval lane must not fire on a search/help/description request.
  if (/(?:помогни|помагај|најди|покажи|имавте|имавме|imavte|imavme|во\s+тој\s+реон|vo\s+toj\s+reon|истиот\s+реон|istiot\s+reon|сутерен|suteren|basement|упамтил|upamtil|се\s+сеќавам|se\s+sekjavam|that\s+you\s+had|that\s+the\s+agency\s+had|help\s+me|find\s+me|show\s+me|in\s+that\s+area|in\s+the\s+same\s+area|which\s+floor|what\s+is\s+the\s+condition|what\s+is\s+the\s+location|are\s+there\s+photos|more\s+details|tell\s+me\s+more)/iu.test(text)) return undefined;
  // A cheap adjective is a price evaluation only inside an evaluation frame
  // (price noun or an explicit verdict); a remembered description is not one.
  if (!/(?:цена|cena|price|цени|пазар|pazar|квалитет|kvalitet|добра|dobra|одлична|odlicna|поволна|povolna|многу\s+ефтина|mnogu\s+eftina|ефтина\s+е|eftina\s+e|скапо|skapo|висока|visoka|ниска|niska)/iu.test(normalizeMc(text))) return undefined;
  const t = normalizeMc(text);
  if (hasFeeReferent(t)) return undefined;
  if (COMPARATIVE_CHEAPER_RE.test(t)) return undefined;
  if (CHEAP_PRICE_RE.test(t) || CHEAP_PRICE_PHRASE_RE.test(t)) return 'cheap';
  if (EXPENSIVE_PRICE_RE.test(t) || EXPENSIVE_PRICE_PHRASE_RE.test(t)) return 'expensive';
  return undefined;
}

/** The CHEAP-price remark lane's bank key. Cheap is the safe half of the
 *  valence axis: the fee is never called cheap, so this cannot collide with fee
 *  protocol copy. The expensive key is reserved (detected, not wired). */
export const PRICE_EVAL_CHEAP_KEY = 'remark.price.cheap';
export const PRICE_EVAL_EXPENSIVE_KEY = 'remark.price.expensive';
export const PRICE_EVAL_CHEAP_FALLBACK =
  'Да, цената е навистина поволна за оваа локација и квадратура. Дали сакате да ја разгледате во живо?';
/** WIRED in P5.2 (evidence arbitration): the negative half of the valence axis.
 *  Gated by the arbiter to the narrowest boundary — an explicit price noun on a
 *  property that is on the table, non-question, no negotiation shape, no other
 *  claim. The copy acknowledges the objection, states the fact that the price
 *  is owner-determined, and invites the live viewing; it NEVER negotiates, NEVER
 *  re-discloses the fee and NEVER names an amount (the same policy class as the
 *  cheap seeds above). Bare "скапо" without the price noun stays vetoed — the
 *  negociate/fee lanes own that shape. */
export const PRICE_EVAL_EXPENSIVE_FALLBACK =
  'Разбирам — цената изгледа висока. Таа е одредена од самиот сопственик и за оваа локација е во рамките на пазарот. Сакате да ја видите во живо за сами да ја оцените?';

/** True only for the POSITIVE price evaluation (the valence-veto predicate). */
export const isCheapPriceEval = memoByText(isCheapPriceEvalImpl);
function isCheapPriceEvalImpl(text: string): boolean {
  return detectPriceEval(text) === 'cheap';
}

// ── NO MONEY REPLY WITHOUT A TARGET (hard invariant 3) ────────────────────
// When the message is money traffic but the OBJECT of the money word is
// unresolved — no fee noun, no fee-sized figure, no property noun in the text,
// nothing bound in the session — the only safe serve is a CLARIFICATION.
// Protocol copy (the fee ladder, the provision ladder, the investment excuse)
// is the most expensive thing to mis-serve, so an ambiguous money wording must
// never reach it. The caller (inbound.ts) additionally requires the protocol
// states, no property on the table and no agreed fee, because a resolved
// session IS a target.
const MONEY_TOPIC_RE =
  /(?:^|[^\p{L}])(?:цена\p{L}*|cena\p{L}*|пари|pari|плат\p{L}*|plat\p{L}*|евр\p{L}*|evr\p{L}*|денар\p{L}*|denar\p{L}*)/iu;
const PROPERTY_NOUN_RE =
  /(?:^|[^\p{L}])(?:стан\p{L}*|stan\p{L}*|куќ\p{L}*|кук\p{L}*|kuk\p{L}*|апартман\p{L}*|apartman\p{L}*|дуплекс\p{L}*|duplex\p{L}*|гараж\p{L}*|garaz\p{L}*|дуќан\p{L}*|dukan\p{L}*|плац\p{L}*|plac\p{L}*|вила\p{L}*|vila\p{L}*|котек\p{L}*|kotek\p{L}*|недвижнос\p{L}*|nedviznos\p{L}*|некретнин\p{L}*|nekretnin\p{L}*|деловен|deloven)/iu;
// Money words that are CTRL vocabulary, not topics: a payment-method note
// ("со картичка"), a math unit, a search-criteria sum. These never need a
// clarification — they are either resolved elsewhere or are not traffic.
const MONEY_NON_TOPIC_RE =
  /(?:картичк|kartichk|банка|banka|префикс|преку)/iu;

/** True when the message is money traffic whose object is genuinely
 *  unresolved (no fee referent, no property noun, no budget/search shape).
 *  Pure probe: no state, no slots — the caller adds those gates.
 *  IMPORTANT: `NAG_FEE_OBJECT_RE`/`NAG_VISIT_RE` (money nouns like "пари")
 *  count as RESOLVED here — broader than the fee-referent test — because the
 *  fee ladder's object gates build on them; a probe must never strip an arm
 *  the ladder legitimately owns ("немам пари" is funnel traffic). */
export function isMoneyWithoutTarget(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  const cyr = normalizeMc(flat);
  if (!MONEY_TOPIC_RE.test(cyr)) return false;
  if (MONEY_NON_TOPIC_RE.test(cyr)) return false;
  // An explicit object resolves the target into its own lane.
  if (hasFeeReferent(cyr) || isFeeFrame(flat)) return false;
  if (PROPERTY_NOUN_RE.test(cyr)) return false;
  // Money nouns resolve the target — EXCEPT the shared word `цена`, whose
  // sense this whole program exists to separate. When `цена` is the ONLY
  // money noun (no пари/такса/надомест/комисија, no visit noun), the message
  // is property talk with a missing object — exactly what this lane is for.
  // "немам пари" and friends (bare money nouns, no fee referent) stay with
  // the ladder: the probe strips `цена` before the money-noun test.
  const strippedPriceNoun = cyr.replace(/(?:ценат?а?|cenat?a?)/giu, ' ');
  if (NAG_FEE_OBJECT_RE.test(strippedPriceNoun) || NAG_VISIT_RE.test(cyr)) return false;
  if (detectBudget(flat) || detectCheaperSearch(flat)) return false;
  // An investment OPINION remark ("mnogu skapa cena ima") is informational
  // serve with a target (the market) — the probe does not touch it. But the
  // same detector fires on QUESTION wordings ("cenata ke e poskapa li?"),
  // which are an unresolvable-money ask and exactly the clarify family:
  // questions keep the probe.
  if (detectInvestmentOpinion(flat) && !/\?/.test(flat)) return false;
  // A negated payment verb with no object — "не сакам да платам" — is
  // STATE-RESOLVED funnel traffic when the ladder can reach it: the fee
  // funnel's only payable thing is the visit fee, so a bare refusal stays
  // with the ladder (its state-gated arm) and is not "unresolved".
  if (NAG_NEGATION_RE.test(cyr) && NAG_PAY_STEM_RE.test(cyr)) return false;
  if (detectFeePaymentAgreement(flat)) return false;
  return true;
}

export const MONEY_CLARIFY_KEY = 'ask.money.clarify';
export const MONEY_CLARIFY_FALLBACK =
  'За да Ви одговорам точно — дали се однесува на цената на конкретна недвижност или на надоместокот за разгледување?';

/** PRE-VETO conflict probe for the collision log (hard invariant 4). Cheap and
 *  the fee-claim grammar are incompatible BY CONSTRUCTION (the fee referent
 *  check kills the cheap claim), but vocabulary drifts: if a new money word
 *  ever enters both predicates, this probe fires BEFORE the veto eats it, and
 *  the serve-time log records the collision as an alarm instead of silently
 *  swallowing it. Returns the strongest conflicting claim, or undefined. */
export function cheapLaneConflict(text: string): string | undefined {
  const flat = text.replace(/\n/g, ' ');
  const cyr = normalizeMc(flat);
  const cheap = CHEAP_PRICE_RE.test(cyr) || CHEAP_PRICE_PHRASE_RE.test(cyr);
  if (!cheap) return undefined;
  // The pre-veto fee-claim grammar: exactly what detectFeeComplaint would
  // have matched without the valence veto.
  if (_feeTotalCostSlotsRe.test(flat)) return 'fee.total-cost';
  if (FEE_COMPLAINT_RE.test(flat)
    || matchesBoth(FEE_PRICE_COMPLAINT_RE, flat)
    || FEE_AMOUNT_COUNTER_RE.test(flat)
    || matchesBoth(FEE_GRAMMAR_RE, flat)) return 'fee.complaint';
  if (NAG_VISIT_RE.test(cyr) && (NAG_FEE_OBJECT_RE.test(cyr) || detectFeeNag(flat))) {
    return 'fee.traffic';
  }
  return undefined;
}

export interface FeeNagOptions {
  /** FALSE when the caller is OUTSIDE a fee context (e.g. the locate lane
   *  still identifying a flat). Only the bare-hesitation arm (5) is skipped by
   *  it: «НЕ ЗНАМ НИШТО ПОВЕЌЕ ОД ОВА ШТО ВИ ГО КАЖАВ» answering the identify
   *  question is an answer, not fee resistance — while a nag that carries its
   *  OWN fee/visit referent («ќе ми наплатите за да го видам?») is fee traffic
   *  in any funnel state. Defaults to TRUE so every existing caller keeps the
   *  closing/presentation reading it always had. */
  feeContext?: boolean;
}

const FEE_NAG_CACHE = new Map<string, boolean>();
export function detectFeeNag(text: string, opts: FeeNagOptions = {}): boolean {
  const feeContext = opts.feeContext !== false;
  const key = `${feeContext ? '1' : '0'}\u0000${text}`;
  const hit = FEE_NAG_CACHE.get(key);
  if (hit !== undefined) return hit;
  const out = anyLine(text, line => detectFeeNagImpl(line, opts));
  if (FEE_NAG_CACHE.size >= 2048) FEE_NAG_CACHE.clear();
  FEE_NAG_CACHE.set(key, out);
  return out;
}

function detectFeeNagImpl(text: string, opts: FeeNagOptions = {}): boolean {
  const feeContext = opts.feeContext !== false;
  const flat = text.replace(/\n/g, ' ');
  // THE RENT IS NEVER THE VIEWING FEE (Class B — the [23:05] capture):
  // «NEZNAM … BESE 300E KIRIJA» names the property's rent. The bare-hesitation
  // arm used to read «не знам» as fee resistance and burn rung 1, serving the
  // «300 денари (5 евра)» viewing-fee text for a 300 EUR rent statement. The
  // rent mention carries no viewing-fee object, so the fee ladder stands down.
  if (isRentMention(flat)) return false;
  // VALENCE VETO: praising the price is not resisting the fee. The fee is never
  // "cheap" — this is the one-directional signal that separates the two topics.
  if (isCheapPriceEval(flat)) return false;
  // Positive consent is never resistance; negated pay is never consent (the
  // detector already refuses negations, so this only screens real agreement).
  if (detectFeePaymentAgreement(flat)) return false;
  // A STOCK/SHOW COMMAND IS NOT FEE RESISTANCE (the [08:19] sibling): the
  // universal arm reads the viewing word «ПОКАЖИ» (a VIEWING_NOUN_SRC member)
  // plus «СИТЕ» as the "all agencies show for free" claim, so «ПОКАЖИ ГИ
  // СИТЕ» burned a visit-fee rung instead of serving the batch. A message that
  // ASKS FOR STOCK carries no fee referent of its own — the continuation
  // predicate owns it (one read; §2's "NOT nags" rule applies to commands,
  // not only to questions).
  if (detectMoreStockRequest(flat)) return false;
  // A CASH-AT-SIGNING QUESTION IS NOT RESISTANCE (the [22:26] capture):
  // «КОЛКУ ПАРИ ТРЕБА ДА НОСАМ НА ПОТПИС ЗА ДА ГА ИЗНАЈМАМ 59» asks for the
  // arithmetic of a named flat, and the ЕВИДЕНТЕН БРОЈ (59) read as a
  // fee-sized amount while the word «пари» satisfied the money-noun arm — so
  // the ladder answered a money question with rung 1's persuasion and the
  // commission/first-rent figures he asked for were never computed. The
  // money-OBJECT question has its own lane (rent.math / detectTotalCostAsk),
  // which is exactly what a nag must never steal. The predicate itself
  // refuses viewing/fee objects («…за посета»), so a fee question still
  // climbs. detectTotalCostAsk is digital-amount-free, so a message stating a
  // rent («kirijata e 1200 … kolku ke me kosta») stays with extractRentMath.
  if (detectTotalCostAsk(flat)) return false;
  const cyr = normalizeMc(flat);
  // THE ISOLATION CONTRACT (§2): a message whose ONLY money object is the
  // COMMISSION is commission traffic — `detectProvisionResistance` /
  // `detectProvisionWho` own it, each with its own counter — and it must never
  // burn a visit-fee rung. «провизија»/«комисија» sit in the fee-object noun
  // class below, so «KOJ JA PLAKJA PROVIZIJATA?» and «NE SAKAM PROVIZIJA» both
  // climbed the FEE ladder: a commission turn pushed the visit-fee ladder one
  // rung ahead, the cross-topic burn the contract forbids (found while
  // mirroring the money lanes, 2026-11-13). A message that names the visit
  // as well («NE SAKAM PROVIZIJA, A I ZA POSETA») keeps its fee lane.
  if (PROVISION_ONLY_NOUN_RE.test(cyr) && !VISIT_FEE_NOUN_RE.test(cyr)) return false;
  // THE FEE-EXISTENCE QUESTION IS EXPLANATION TRAFFIC, NEVER A RUNG (the [14:24]
  // capture). «ИМАТЕ НАПЛАТА ЗА ПОСЕТА ?» is the SAME shape the [01:23] test
  // pins for «такса»/«надомест» — a HAVE-word beside a fee noun asks WHETHER the
  // fee exists, and the established lane is fee.why (the filter rationale), not a
  // persuasion. The charge noun merely also carries the charge STEM, so arm 2
  // below read the QUESTION as an accusation and burned rung 1. A complaint,
  // universal claim or negation riding the same frame keeps its rung — «ИМА
  // ВИСОКА НАПЛАТА ЗА ПОСЕТА» is a value complaint, not a question.
  if (isFeeWhyExistFrame(flat)
    && !NAG_NEGATION_RE.test(cyr) && !NAG_UNIVERSAL_RE.test(cyr)
    && !NAG_VALUE_RE.test(cyr) && !NAG_VALUE_RE.test(flat)) return false;
  // THE NEGATED EXISTENCE FRAME IS A REFUSAL («НЕ ТРЕБА ТАКСА», «НЕ ТРЕБА
  // НАПЛАТА»): the client says the charge should not exist. The stand-down
  // above already keeps it out of the explanation lane (its `!negated` gate);
  // this arm gives it the rung it is owed instead of letting it fall to the
  // disclosure re-serve. A negated HAVE-word with a fee noun is the shape —
  // «нема наплата» (no HAVE-word), a payment-method ask and a value complaint
  // keep their own lanes.
  if (FEE_EXIST_NEG_RE.test(flat) && FEE_EXIST_RE.test(flat)) return true;
  // The fixed-phrase accusation family stays the first gate (it owns the
  // "PARI ZA POSETA" shape with no charge verb at all).
  if (detectFeeChargePushback(flat)) return true;
  const hasVisit = NAG_VISIT_RE.test(cyr) || NAG_VIEW_VERB_RE.test(cyr);
  const hasFeeObject = NAG_FEE_OBJECT_RE.test(cyr);
  const negated = NAG_NEGATION_RE.test(cyr);
  const universal = NAG_UNIVERSAL_RE.test(cyr);
  const valueComplaint = NAG_VALUE_RE.test(cyr) || NAG_VALUE_RE.test(flat);
  // FEE REFERENT for the VALUE arm: the shared noun "цена" alone is the
  // PROPERTY's price ("PREVISOKA CENA" is a price objection, not a fee one).
  // A visit noun or a fee-sized figure is required for the complaint to be
  // about the fee — the anaphoric "цената" case is covered by the caller's
  // fee-funnel state, and defaults DOWN here rather than serving fee copy.
  const feeValueReferent = hasVisit || hasFeeReferent(cyr);
  const doubt = NAG_DOUBT_RE.test(cyr);
  // THE FEE MODEL IS MOCKED (the [15:37]–[15:40] burst): «ОД КОГА ОВИЕ
  // ГЛУПОСТИ?» questions the practice itself, «ЗА ДА МИ ГО ОТВОРИТЕ СТАНОТ, 5
  // ЕВРА» ties the charge to opening the door, and «ПА ВИЕ ЌЕ СЕ ЗБОГАТИТЕ
  // САМО ОД ПОКАЖУВАЊЕ» says the agency profits from showing alone. All three
  // carry no pay verb, so the pay/object arms read them as noise and the
  // ladder stalled until the client repeated himself.
  if (/(?:glupost|глупост)/iu.test(cyr) && /(?:od\s*koga|од\s*кога)/iu.test(cyr)) return true;
  if (/(?:otvori|отвори)\p{L}*\s+(?:stan|станот|vratata|вратата)/iu.test(cyr)
    && /(?:evra|евра|denari|денари)/iu.test(cyr)) return true;
  if (/(?:збогат)/iu.test(cyr) && /(?:пока[жз]|гледа)/iu.test(cyr)) return true;

  // 1) NEGATED PAY/ACCEPT. The verb is required — a bare "не" is never
  //    resistance — and an explicit doubt ("не знам дали да платам") is a
  //    question, not a refusal.
  if (negated && !doubt && NAG_PAY_STEM_RE.test(cyr) && (hasVisit || hasFeeObject)) return true;
  // A bare refusal with no object still counts inside the fee funnel
  // ("не сакам да платам" / "нема да платам" / the dialect "неќам да платам"):
  // the caller only asks in the fee context, where the only thing payable is
  // the visit fee. The NEGATOR LIST is the refusal particles — a bare negation
  // is not enough here ("не можам да платам со картичка" is a payment method,
  // not a refusal), which is also why the dialect particle had to be ADDED to
  // the list rather than loosening the arm to "any negated pay".
  if (!doubt && /(?:^|[^\p{L}])(?:не\s*сакам|нема\s*да|неќ\p{L}*|нејќ\p{L}*|некј\p{L}*)\p{L}*\s+[^.!?]{0,20}(?:плат|плаќ)/iu.test(cyr)) return true;
  // Inability framed as resistance: "немам пари за посета".
  if (/(?:немам|нема)\p{L}*\s+[^.!?]{0,20}(?:пари|надомест|денар)/iu.test(cyr) && (hasVisit || hasFeeObject)) return true;

  // 2) CHARGE + OBJECT in either order. A neutral how-much/why question is
  //    explanation traffic unless it also carries a complaint frame.
  //    A NEUTRAL WHO-PAYS QUESTION IS THE SAME FAMILY («koj e za poseta?»,
  //    «zosto naplatuvate?» — the §2 "not nags" list): «KOJ JA PLAKJA TAKSATA
  //    ZA POSETA?» asks who bears the fee, it does not resist it. Only the
  //    narrow payer shape is exempt, and never beside an accusation
  //    (universal / value complaint / negation) — those keep their rung.
  if (!universal && !valueComplaint && !negated && NAG_PAYER_ASK_RE.test(cyr)) return false;
  if (NAG_CHARGE_STEM_RE.test(cyr) && (hasVisit || hasFeeObject)) {
    const neutralAsk = NAG_NEUTRAL_ASK_RE.test(cyr) && !universal && !valueComplaint && !negated;
    if (!neutralAsk) return true;
  }

  // 2b) THE BARE CHARGE QUESTION — «NAPLATUVATE ?» (the [13:09] capture).
  //     The whole message is the 2nd-person charge verb and a question mark;
  //     families 1 and 2 both demand an object, so the shape matched nothing,
  //     the turn fell through the money lanes and the SAME fee.ask line was
  //     served a second time. A charge QUESTION is on the owner's nag list, and
  //     the whole-message anchor keeps every longer sentence in its own lane. A
  //     payment-method ask wears the same verb and is NOT resistance.
  if (!NAG_METHOD_ASK_RE.test(cyr)
    && NAG_CHARGE_QUESTION_RE.test(cyr.replace(NAG_CHARGE_QUESTION_LEAD_RE, ''))) return true;

  // 3) UNIVERSAL/COMPARATIVE — "nobody charges", "other agencies are free",
  //    "only you". The charge verb is a FEE REFERENT on its own here (the
  //    [12:27] capture: «НИКОЈ НЕ МИ НАПЛАТИЛ ДО СЕГА» — no посета noun, no
  //    amount, just the perfective charge verb; the universal arm demanded one
  //    of the two nouns, the turn fell to the fee.why explanation and the ladder
  //    SKIPPED a rung, so the client's fourth resistance was answered as rung 2).
  //    «Наплатил/наплатиле» is the same money traffic as «наплаќа»: in this
  //    funnel the only thing anyone charges for IS the fee — but only as a
  //    PERSONAL claim (NAG_PERSONAL_CLAIM_RE): the generic «nikoj ne naplakja»
  //    is the why-family argument the [22:26] pin answers with the rationale.
  if (universal && (hasVisit || hasFeeObject
    || (NAG_CHARGE_STEM_RE.test(cyr) && NAG_PERSONAL_CLAIM_RE.test(cyr)))) return true;

  // 4) VALUE COMPLAINT about fee traffic; a bare amount is not a complaint.
  if (valueComplaint && feeValueReferent) return true;
  // 4b) THE FEE-SIZED VALUE COMPLAINT — "SKAPO E TOA . ZA SEKOJ STAN PO 300DEN"
  //     (the [23:12] burst). The client calls the PRINCIPLE expensive and names
  //     the amount; the message carries NO viewing noun and NO fee-object noun
  //     ("тоа" is the fee under discussion, "стан" is the property it is
  //     charged for), so every noun-based arm above missed it — and the
  //     cheaper-search interceptor read "скапо + 300" as a PROPERTY BUDGET and
  //     dumped a property pair mid-fee ("...најпристапно таму во овој момент").
  //     FEE-SIZED is the discriminating truth (≤2.000 ден / ≤100 евр — the same
  //     ceiling a counter-offer uses): a complaint about the PROPERTY price
  //     ("скапи се становите по 1.000 евра") sits over the ceiling and keeps
  //     its own lane. No keyed amount at all stays out too (a bare "скапо е"
  //     with no figure is the fee.why/rules explanation family).
  if (valueComplaint && FEE_SIZED_RE.exec(cyr) && counterOfferFeeSized(cyr)) return true;

  // 4c) PRACTICE DISAPPROVAL — "NE MI SE DOPAGJA VAKOV PRINCIP NA RABOTA"
  //     (the [23:12] burst): the client rejects the way the agency works. The
  //     field session served rung 2's copy to this very message, so the ladder
  //     already owned it there; here the noun families above missed it and the
  //     turn was answered from the explanation pool WITHOUT advancing — the
  //     ladder stopped one rung short of the decision the owner expects.
  if (NAG_PRACTICE_DISLIKE_RE.test(cyr) || NAG_PRACTICE_DISLIKE_RE.test(flat)) return true;

  // 4d) FEE-FRAMING CHALLENGE — "KOJA SIMBOLICNA CENA . 500DEN SE PARI"
  //     (the [00:08] live burst). The client attacks the WORD "symbolic" and
  //     restates the amount as money; there is no viewing noun and no
  //     value-adjective from the class above, so the fee-sized arm missed it
  //     and the PRICE lane answered with the flat's 133.000. The amount must
  //     be FEE-SIZED (the same ≤2.000 ден / ≤100 евр ceiling every other fee
  //     arm uses) — a property price keeps its own lane — and the message must
  //     either challenge "symbolic" or call the amount MONEY ("se pari").
  //    The MONEY word must sit BESIDE its amount («500DEN SE PARI», «PARI 500
  //    DENARI»), never merely somewhere in the message: the [22:26] capture
  //    «КОЛКУ ПАРИ ТРЕБА ДА НОСАМ НА ПОТПИС … 59» carries «пари» and a
  //    fee-sized ЕВИДЕНТЕН БРОЈ far apart, and the bare anywhere-in-the-text
  //    «пари» arm read a cash-at-signing question as an attack on the fee.
  if (FEE_SIZED_RE.test(cyr) && counterOfferFeeSized(cyr)
    && (/(?:која|каква|koja|kakva)\s+(?:е\s+|e\s+)?симболичн|симболичн\p{L}*\s+(?:цена|cena)/iu.test(cyr)
      || /(?:\d[\d\s.,]*\s*(?:ден|den|евр|evr|eur|€|мкд|mkd)\p{L}*[^.!?\n]{0,12}(?:пари|pari))|(?:(?:пари|pari)[^.!?\n]{0,12}\d[\d\s.,]*\s*(?:ден|den|евр|evr|eur|€|мкд|mkd))/iu.test(cyr))) return true;

  // 4e) DEMAND TO CHANGE THE RULES — "PROMENETE GI PRAVILATA" (the [10:25]
  //     transcript). Resistance, not explanation: the client rejects the
  //     policy and tells the agency to rewrite it, so the turn must climb the
  //     ladder (at rung 3 it IS the binary decision the owner expects).
  if (NAG_RULES_CHANGE_RE.test(cyr)) return true;

  // 4f) THE RESTATED FEE IN A CHALLENGE FRAME — «AMA OVA SE 1000 DEN ?»
  //     (the [04:13] field capture, right after the two-flat disclosure quoted
  //     «за двете недвижности тоа е вкупно 1.000 денари»). The message carries
  //     no viewing noun, no charge verb and no value adjective, so every arm
  //     above missed it — and `collectMoneyMentions` read the denar figure as
  //     a 1.000-EURO budget, so the search re-ran, found nothing and answered
  //     «Ги исцрпивме двособни до 160.000 евра…». The rung never burned, the
  //     funnel left the fee and the client's second resistance went unserved.
  //     A DENAR figure is fee money in this feed (property is priced in
  //     euros), the magnitude must be FEE-SIZED (the same ≤2.000 ден bound
  //     every fee arm uses), and the frame must be a CHALLENGE — a deictic or
  //     «ама»/«толку»/«вака»: «ова е 1000 ден» points at the figure and
  //     disputes it. A PROPERTY-price noun («цената») moves the read back to
  //     the flat and keeps that lane.
  //     FEE ARITHMETIC IS NOT RESISTANCE (the [02:43]/[23:45]/[02:16] pins): a
  //     message that names the per-property rule or the plural it is
  //     multiplying («500 DEN PO STAN? AKO GI VIDAM DVATA TOA SE 1000DEN»,
  //     «za dva stana toa se 1000 za gledanje samo», «AKO POSETAM 10 STANA TOA
  //     SE 5000DEN») states the maths and must be CONFIRMED or explained — only
  //     a bare restatement with no unit and no count is a challenge.
  {
    const restate = NAG_RESTATE_AMOUNT_RE.exec(cyr);
    if (restate && NAG_RESTATE_FRAME_RE.test(cyr)) {
      const n = Number(restate[1]!.replace(/[\s.,]/g, ''));
      const eurUnit = /^(?:евр|evr|eur|€)/iu.test(restate[2]!);
      if (Number.isFinite(n) && n > 0 && n <= (eurUnit ? 100 : 2000)
        && !FEE_PER_UNIT_RE.test(cyr) && !FEE_PER_EACH_RE.test(cyr)
        && !FEE_PER_PLURAL_RE.test(cyr) && !FEE_PER_COUNT_RE.test(cyr)
        // …and any countable total (the 5-flat 1500-den sibling: the shared
        // count grammar owns it, so a restated arithmetic sum is a fee-scaling
        // question, not a bare challenge). «AMA OVA SE 1000 DEN ?» has no
        // count and still fires.
        && feeArithmeticCount(flat) === undefined
        && !/(?<![\p{L}])(?:цена\p{L}*|cena\p{L}*)/iu.test(cyr)) return true;
    }
  }

  // 5) FEE-CONTEXT HESITATION / NON-ACCEPTANCE — the client neither accepts nor
  //    refuses, he stalls ("NEZNAM", "OVA NE GO OCEKUVAV", "ne sum siguren",
  //    "se mislam"). Before this, the turn was answered with the fee.ask copy
  //    AGAIN (the re-disclosure the owner flagged as a bug) and burned no rung,
  //    so the ladder never reached its end — the [22:0x] field rule: everything
  //    that is not a POSITIVE climbs the planned order. No fee vocabulary is
  //    required ("NEZNAM" is the whole message): the callers gate on the fee
  //    context (closing, fee not yet agreed), where the only open question IS
  //    the fee. The doubt QUESTION ("ne znam dali da platam") is included: the
  //    ladder already counted it as a refusal rung, and one predicate must
  //    describe what the ladder does — rung 1's copy ends with exactly the ask
  //    that doubt needs ("дали овој услов ви е прифатлив?").
  //    SCHEDULING IS NOT HESITATION ("ne znam koga ke mozam", "не знам утре
  //    дали можам"): a timing word, a day word or a concrete time means the
  //    client is answering the visit question, and that turn belongs to the
  //    scheduler — it must never burn a fee rung.
  if (feeContext && NAG_HESITATION_RE.test(cyr) && !TIMING_INTENT_RE.test(cyr)
    && !WHERE_WORD_IN_HESITATION_RE.test(cyr)
    && !hasDayWord(flat) && detectVisitTime(flat) === undefined) return true;

  // 6) RHETORICAL CHALLENGE — the client DENIES the fee exists and demands its
  //    source: "KAJ SE VIDELO PARI ZA OTVARANJE STAN" ([22:03]), "каде пишува
  //    дека се плаќа за посета", "од каде пари за посета", "где виде такса".
  //    The frame is a place-word + an ATTRIBUTION verb (виде/гледа/пишува/чита/
  //    најде/чу) — the client asks where WE saw or wrote the fee, so it is never
  //    a location question, even though it opens with каде. Fee traffic in the
  //    same message is what decides (see isFeeTraffic, which stands the location
  //    lanes down).
  if ((hasVisit || hasFeeObject)
    && (NAG_CHALLENGE_RE.test(cyr) || NAG_FROM_RE.test(cyr))) return true;

  // NOT a nag: the surprise reaction ("OVA E NESTO NOVO") stays with the
  // fee.why lane — it is not resistance, and its copy is the literal "is this
  // new?" rationale. The owner's nag list is complaints, "nobody charges but
  // you", accusations and refusals.
  return false;
}

// THE ANAPHORIC FEE REFUSAL (the [14:36] workstation transcript): after the
// fee ask/fee.why stack, the client answers with nothing but the refusal
// arrow — "не ми одговара" / "ne mi odgovara" — no noun, no figure. The object
// of that refusal IS the fee (inside the fee funnel states it is the only
// thing on the table), but every detector-level arm above requires an object
// noun the message doesn't carry, and REJECT_RE files the phrase as a GENERIC
// rejection: the funnel then answered fee refusals with property
// suggestions, and on the dynamic brain with the goodbye — BOTH break the
// owner's protocol (the ladder is the farewell's ONLY owner: no goodbye, no
// alternatives, one rung per nag, graceful close on the last rung).
// Object-bearing forms and questions keep their own lanes: anything with a
// property/fee/location/opportunity noun gets its words read literally
// ("цената не ми одговара" stays property-price, "локацијата..." stays the
// location nag — the exact noun-veto pattern detectSoftRefusal uses). Called
// ONLY from the fee-funnel claims (the arbiter's nag lane and the FSM leg),
// which gate on the same closing/presentation + fee-not-agreed context the
// legacy nag arm uses — bare "не ми одговара" in any other context never
// touches this predicate.
const FEE_ANAPHORIC_REFUSAL_RE = /(?:^|[\s,.:!?])(?:не\s+ми\s+одговара|ne\s+mi\s+odgovara)(?:$|[\s,.:!?])/iu;
export function detectFeeAnaphoricRefusal(text: string): boolean {
  const flat = text.trim().replace(/\n+/g, ' ');
  if (!flat || /\?/.test(flat)) return false;
  // A wider resistance family in the same message owns the turn (value
  // arms object-nouns etc.); a negated-payment phrasing or a negated
  // agreement is vocabulary, not the arrow — the regular nag arms cover them.
  if (detectFeeNag(flat) || detectMoreOptions(flat)
    || detectNegatedFeePay(flat) || detectNegatedAgreement(flat)) return false;
  // ANY expressive noun gives the refusal its literal object — the anaphoric
  // arm owns the OBJECT-LESS form only.
  if (/(?:стан\p{L}*|stan|куќ|kukj|цен|cen|кири|kirij|надомест|nadomest|посет|poset|локаци|lokaci|опци|opci|профил|profil|гараж|garaz|плац\p{L}*|plac|garsonjera|duplex)/iu.test(flat)) return false;
  return FEE_ANAPHORIC_REFUSAL_RE.test(flat);
}

/**
 * True when the message is FEE TRAFFIC — money/charge vocabulary beside a
 * VIEWING noun ("PARI ZA OTVARANJE STAN"), or one of the nag shapes. The
 * LOCATION lanes (WHERE_IS, WHERE_LANDMARK) call this and stand down: the
 * [22:03] capture "KAJ SE VIDELO PARI ZA OTVARANJE STAN" is a challenge about
 * the visit fee, but the where-is extractor read the clause as a PLACE
 * ("VIDELO PARI ZA OTVARANJE STAN"), the lookup missed, and the session's
 * landmark rotation answered with a map pin for a place the client never asked
 * about. A fee challenge is never a location question.
 */
/** A UNIVERSAL / ONLY-YOU CHARGE CLAIM — «никoj ne naplakja», «samo vie
 *  zemate pari», «na drugo mesto ne naplakjaat» — is a FEE OBJECTION that
 *  carries its own referent (the charge verb), with or without a visit noun.
 *
 *  WHY IT EXISTS AS A PREDICATE (§2, and the 2026-12-01 eval row): the universal
 *  claim is on the owner's nag list, yet it has no fee NOUN, so every noun-gated
 *  reader (`isFeeTraffic`'s `money || visit` precondition, `midFunnelFeeObjection`'s
 *  referent arms) refused it and the turn reached the `fee.why` leg — the one leg
 *  that does NOT close the explanation window. «PA NE ZNAM / NIKOJ NE NAPLAKJA»
 *  was therefore answered with a rationale that could be served again forever
 *  instead of the mid-funnel objection lane (which records `feeExplained` and
 *  moves the ladder on). The claim names charging itself, so it can never be the
 *  bare-hesitation misread (`feeContext: false` exists for THAT, see
 *  `midFunnelFeeObjection`): a hesitation about a property number carries no
 *  universal charge claim.
 *
 *  Fee-context-free on purpose: no state, no slots, no funnel knowledge. */
function detectFeeUniversalClaimImpl(text: string): boolean {
  const cyr = normalizeMc(text.replace(/\n/g, ' '));
  if (!UNIVERSAL_CLAIM_RE.test(cyr)) return false;
  // The charge OR the pay verb. «никoj ne naplakja» / «site drugi ne plakjaat»
  // / «samo vie naplakjate» — a comparison with the market is never a payment
  // METHOD («ne mozam da platam so karticka» has no universal frame) and never
  // a property price.
  return NAG_PAY_STEM_RE.test(cyr) || NAG_CHARGE_STEM_RE.test(cyr);
}

export const isFeeTraffic = memoByText((text: string) => anyLine(text, isFeeTrafficImpl));
function isFeeTrafficImpl(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  // A RENT MENTION IS PROPERTY TRAFFIC, NEVER FEE TRAFFIC (Class B): the
  // viewing-fee gate must not claim «300 EUR rent» / «300 евра месечно».
  if (isRentMention(flat)) return false;
  // VALENCE VETO: a cheap-price remark is property traffic, never fee traffic.
  // Without this the generate+store gate refuses a learnable turn as "money".
  if (isCheapPriceEval(flat)) return false;
  // THE UNIVERSAL CLAIM IS FEE TRAFFIC BY CONSTRUCTION (§2) and it satisfies
  // neither of the two nouns this predicate used to demand. Without this arm a
  // bare «NIKOJ NE NAPLAKJA» walked past every fee gate: the location lanes
  // (which stand down on fee traffic) read it as a place question, and the
  // mid-funnel objection lane never saw a referent.
  if (detectFeeUniversalClaim(flat)) return true;
  // THE FEE-SCALING CLASS IS FEE TRAFFIC BY CONSTRUCTION (the 13:25 class):
  // a fee-arithmetic question must stand the place lanes down BEFORE any stale
  // landmark anchor is consulted (`detectWhereIs` / `isWhereLandmarkQuestion`
  // both consult isFeeTraffic). It carries no fee-object noun, like the
  // universal claim above, so it needs its own arm.
  if (detectFeePerPropertyAsk(flat)) return true;
  const cyr = normalizeMc(flat);
  const money = NAG_FEE_OBJECT_RE.test(cyr);
  const visit = NAG_VISIT_RE.test(cyr);
  // (isFeeFrame below is the PRICE lanes' structural test — deliberately
  // separate: "покажи/показ" is a viewing noun to THIS predicate but the
  // show-me verb to the price lanes.)
  // FEE VOCABULARY IS THE PRECONDITION. Without it the nag predicate's
  // hesitation family ("не знам") would hijack the location lanes —
  // "ne znam kade e stanot" is a WHERE-IS question, not fee traffic.
  if (!money && !visit) return false;
  if (money && visit) return true;
  // A PAY VERB BESIDE A VIEWING NOUN is fee traffic even without a fee-object
  // noun (the [11:07] rent capture): «КОЛКУ Е КИРИЈАТА И ШТО ПЛАЌАМ ЗА
  // ПОСЕТА?» asks the rent AND what the VIEWING costs. The money arm missed it
  // («плаќам» is a verb, not an object), so the INFO price facet owned the turn
  // and answered only the rent — the fee half of the question went unmentioned.
  // The viewing noun keeps this away from property money («колку плаќам за
  // станот») and the pay verb keeps it away from a bare place question.
  if (visit && NAG_PAY_STEM_RE.test(cyr)) return true;
  return detectFeeNag(flat);
}

// ── THE FEE FRAME — the price lanes' structural exclusion ────────────────────
// The price lanes must never read a FEE figure as a property price. Enumerating
// the fee detectors was a blocklist: a wording none of them knew could still be
// claimed by the value reader. This is the positive test instead:
//   • a DENAR amount is fee money (this feed prices property in €);
//   • a FEE NOUN (viewing/charge/provision/commission) beside a figure, a
//     pay/charge verb, or one of the fee detectors.
// The serve verb „покажи/показ“ is deliberately NOT a fee noun here — it is
// also the show-me verb that opens half the price asks ([17:44] class).
const FEE_VISIT_NOUN_RE =
  /(?<![\p{L}\p{N}])(?:посет\p{L}*|poset\p{L}*|разглед\p{L}*|razgled\p{L}*|гледањ\p{L}*|gledanj\p{L}*|визит\p{L}*|vizit\p{L}*|влезниц\p{L}*|vleznic\p{L}*|влез(?![а-ш])|vlez(?![a-z]))/iu;
const FEE_CHARGE_NOUN_RE =
  /(?<![\p{L}\p{N}])(?:провизи\p{L}*|provizi\p{L}*|комиси\p{L}*|komisi\p{L}*|надомест\p{L}*|nadomest\p{L}*|такс\p{L}*|taks\p{L}*|пари\p{L}*|pari\p{L}*)/iu;

/** True when the message is FEE traffic by STRUCTURE (fee noun + a figure or a
 *  pay/charge verb, or a denar amount) — the price lanes' single gate. */
export function isFeeFrame(text: string): boolean {
  return anyLine(text, isFeeFrameImpl);
}
function isFeeFrameImpl(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  const cyr = normalizeMc(flat);
  // A RENT MENTION IS PROPERTY MONEY, NOT THE FEE FRAME (Class B).
  if (isRentMention(flat)) return false;
  // Denar money is never a property price in this feed.
  if (/\d[\d\s.,]*\s*(?:den|ден|denar|денар|денари|denari|mkd|мкд)(?![\p{L}\p{N}])/iu.test(cyr)) return true;
  const noun = FEE_VISIT_NOUN_RE.test(cyr) || FEE_CHARGE_NOUN_RE.test(cyr);
  if (!noun) return false;
  return /\d/.test(cyr)
    || NAG_PAY_STEM_RE.test(cyr) || NAG_CHARGE_STEM_RE.test(cyr)
    || detectFeeNag(flat) || detectFeeAmountAsk(flat) || detectFeeTotalCost(flat);
}

// AMOUNT-FIRST FEE QUESTION — "500DEN ZA POSETA ?", "za poseta 500 den ?":
// amount + currency beside a viewing noun IS the fee question even with no
// charge verb anywhere. The amount must be FEE-SIZED (≤2000 den / ≤100 evr,
// unqualified ≤2000) — a property-sized number next to a visit noun is a
// counter-offer shape and stays with the offer lanes.
export const AMOUNT_FEE_RE = new RegExp(
  // amount BEFORE the noun: "500DEN ZA POSETA ?". Currency stem REQUIRED
  // (ден/den/евр/evr/eur/mkd/€ — up to 4 tail letters: "500den").
  '(?<![\\p{L}\\p{N}])(\\d[\\d\\s.,]*)\\s*(?:ден|денар|денари|den|denar|denari|евр|евра|евро|evr|evra|evro|eur|мкд|mkd|€)[\\p{L}]{0,4}(?![\\p{L}\\p{N}])[^.!?,\\n]{0,14}' + VIEWING_NOUN_SRC
  // noun BEFORE the amount: "za poseta 500 den ?". Digits in the gap are
  // FORBIDDEN — "POSETA ZA 90" (a visit command naming EB 90) must never
  // read the EB as a fee amount. A currency right after the number anchors
  // it as money.
  + '|' + VIEWING_NOUN_SRC + '[^.!?,\\n]{0,6}(?<![\\p{L}\\p{N}])(\\d[\\d\\s.,]*)\\s*((?:ден|денар|денари|den|denar|denari|евр|евра|евро|evr|evra|evro|eur|мкд|mkd|€)[\\p{L}]{0,4})?(?![\\p{L}\\p{N}])',
  'iu');

// AMOUNTLESS PAY + VIEWING NOUN, one family, two subject shapes:
//   a) "DA PLATAM ZA VLEZ ?"      — the [22:21] QUESTION (bare да/da);
//   b) "vazi, ke si platam za gledanjeto" / "resheno, ke si platem za
//      posetata" — the [22:2x] STATEMENT sibling (ke + optional clitic
//      си/si). The sweep confirmed no detector owned the b-family: the a-arm
//      required the literal "да плат…", so the agreement-styled forms routed
//      nothing (both detectors false in the probe). Without an amount this
//      family is the fee QUESTION/surface — the provision.ask explanation —
//      never silent consent. WITH an amount ("ke platam 500 den za poseta")
//      the client committed: detectFeePaymentAgreement owns it.
export const AMOUNTLESS_PAY_VIEW_RE = new RegExp(
  _mB + '(?:да|da)\\s+(?:плат|plat|плаќ|plakj)\\p{L}*\\s+(?:за|za)\\s+' + VIEWING_NOUN_SRC
  + '|' + _mB + '(?:ке|ke)\\s+(?:(?:си|si)(?![\\p{L}])\\s+)?(?:плат|plat|плаќ|plakj)\\p{L}*\\s+(?:за|za)\\s+' + VIEWING_NOUN_SRC,
  'iu');

/** True for the AMOUNTLESS pay + viewing-noun frame ("da platam za vlez ?",
 *  "vazi, ke si platam za gledanjeto") — the provision.ask territory. With an
 *  amount it is consent: matches AMOUNTLESS_PAY_VIEW_RE, the amountless guard
 *  included. Exported for the route-health frame watch (product drift on a
 *  just-wired frame must be visible in the corpus counter). */
export function isAmountlessPayViewFrame(text: string): boolean {
  return !/\d/.test(text) && matchesBoth(AMOUNTLESS_PAY_VIEW_RE, text);
}

/** True for the amount-first fee question ("500DEN ZA POSETA ?").
 *  Groups are identified BY SHAPE, not by index: the amount is the group that
 *  starts with a digit, the currency the one starting with a currency stem —
 *  a hand-counted index drift (m[2] vs m[3]) made the reversed arm parse the
 *  currency word as the amount and return NaN → silent false. */
export function detectAmountFeeQuestion(text: string): boolean {
  const m = AMOUNT_FEE_RE.exec(text);
  if (!m) return false;
  const groups = m.slice(1);
  const amountRaw = groups.find(g => !!g && /^\d/.test(g.trim()));
  const cur = (groups.find(g => !!g && /^(ден|den|евр|evr|eur|мкд|mkd|€)/i.test(g.trim())) ?? '').toLowerCase();
  // A BARE number in the REVERSED direction (no currency) is an EB/order
  // shape — "ORGANIZIRAJ MI POSETA ZA 48" — never money. Detection by ARM:
  // the forward arm's amount is group 1 (currency is non-capturing there, so
  // a match with m[1] set ALWAYS carries currency); a reversed-arm match has
  // m[1] = null and needs an explicit currency group to count as money.
  const forwardArm = m[1] != null;
  if (!forwardArm && !cur) return false;
  if (!amountRaw) return false;
  const n = parseInt(amountRaw.replace(/[\s.,]/g, ''), 10);
  if (!Number.isFinite(n)) return false;
  if (/^(евр|evr|eur|€)/.test(cur)) return n <= 100;
  return n <= 2000;
}

export function detectProvisionAsk(text: string): boolean {
  // THE FEE-EXISTENCE QUESTION IS NOT A COMMISSION ASK (the [14:24] capture).
  // The charge+visit exclusion below was written for the BARE charge claim
  // («naplatuvate za poseta?», no question word). A HAVE-word beside the charge
  // noun is a question about the VISIT FEE's existence, and it satisfied that
  // exclusion, fell past the fee-why veto and landed here — so every «ИМАТЕ
  // НАПЛАТА ЗА ПОСЕТА ?» turn predicted PROVISION_ASK while the executor served
  // fee.why (the drift the TUI's /routes view reports), and any ordering that
  // let the commission lane win would answer the visit fee with the
  // commission terms — the §2 isolation breach. «има ли провизија?» never
  // matches this frame (the commission noun is not a visit-fee noun).
  if (isFeeWhyExistFrame(text)) return false;
  // A LEADING WHY IS THE EXPLANATION LANE, WHATEVER THE CHARGE VERB (the
  // 2026-12-04 ownership probe): «ZOSTO NAPLATUVATE ZA POSETA?» satisfied the
  // charge-verb + viewing arm below, and the why-veto's exclusion list skipped
  // it — so the turn predicted PROVISION_ASK, the fast commission lane served
  // the terms, AND the FSM's why leg served the rationale in the same turn:
  // two answers to one question. §2's position rule is the boundary: a
  // why-word that LEADS is the explanation; only a why-word TRAILING an
  // accusation belongs to the nag. The position test runs BEFORE the arms, so
  // no charge-verb exclusion can defeat it.
  if (detectFeeWhy(text) && whyLeadsAccusation(text)) return false;
  // FEE-WHY VETO (today's [09:0x] V16K11 transcript): "samo vie rabotite taka
  // / nikoj ne zema pari za poseta" — the fee-WHY/rationale frame — reached
  // THIS detector via CHARGE_MONEY_RE ("zema pari za poseta") and the fallback
  // served the rules-of-work script with the WRONG fee (session was idle,
  // slots.service gone → the ternary defaulted to buy). The why-lane owns the
  // universal-nobody and you-charge-policy families; a bare polite ack
  // ("samo vie rabotite taka" alone) belongs to neither detector — not to
  // provision.ask either. EXCLUSIONS: the VOLITIONAL fee question ("DA PLATAM
  // ZA VLEZ ?") and the BARE charge claim ("naplatuvate za poseta?" — no
  // question word) — the learned fee-why examples include them, but both are
  // how-much/provision traffic; their own arms below keep serving them.
  if (detectFeeWhy(text)
    && !matchesBoth(AMOUNTLESS_PAY_VIEW_RE, text)
    && !matchesBoth(new RegExp(
      _mB + '(?:наплаќ|наплат|naplak|naplat)[^.!?\\n]{0,24}' + VIEWING_NOUN_SRC, 'iu'), text)) return false;
  // RESISTANCE VETO: a refusal or a value complaint about the commission is NOT
  // a request to be informed, so it must never read as the ask. Without this,
  // "ПРОВИЗИЈАТА НЕ ЈА ПРИФАЌАМ" satisfied PROVISION_RE below and the router's
  // lane PREDICTION logged PROVISION_ASK while the turn actually climbed the
  // commission ladder — the predict/actual drift the TUI's /routes view reports.
  // The resistance ladder owns those messages (see detectProvisionResistance).
  if (detectProvisionResistance(text)) return false;
  if (PROVISION_RE.test(text)) return true;
  // NEGATED-PAY VETO (today's [09:1x] capture: "ne sakam da plakjam za
  // otvaranje na stan"): the volitional arm below matched the DA-PLAT shape
  // inside the negation → PROVISION_ASK served a REFUSAL. Questions and
  // negations are never a fee question: "ne sakam da platam" is the refusal
  // family (the classifier's negated-agreement branch). [22:21] guard kept:
  // an AMOUNT present means the client committed ("ke platam 500 den za
  // poseta") — refusal WITHOUT an amount stays vetoed.
  if (matchesBoth(FEE_PAY_NEG_RE, text) && !/\d/.test(text)) return false;
  // AMOUNT-FIRST ("500DEN ZA POSETA ?" — the [22:21] transcript): no charge
  // verb, yet it asks exactly what the visit costs. BUT when the client has
  // COMMITTED ("ke platam 500 den za poseta" — volitional consent), the
  // agreement lane owns it; the fee explanation must not re-lecture.
  // …AND IT MUST BE ASKED (the 2026-12-01 backlog sweep): the amount-first arm
  // matched a STATEMENT too, so «500 DEN ZA POSETA NEMA NIKADE» (a complaint that
  // the charge exists nowhere) was filed as the commission ASK and answered with
  // the commission terms — a visit-fee objection served from the OTHER money
  // topic, the §2 isolation breach. The question mark is the ask's own shape
  // (every field instance — «5 EVRA ZA POSETA?», «500DEN ZA POSETA ?» — carries
  // one); the statement keeps the fee lanes, where it now climbs as a nag.
  if (detectAmountFeeQuestion(text) && /\?/.test(text)
    && !detectFeePaymentAgreement(text)) return true;
  // KOLKU + viewing noun, both orders ("kolku e vleznica?", "za vizita
  // kolku?") — how-MUCH is money; koga (when) would be scheduling, kolku
  // never. NOTE the word-AHEAD guard after kolku — a second look-BEHIND
  // there asserts the char before "kolku" is not a letter, which is always
  // false once kolku matched (the arm could never fire).
  if (matchesBoth(new RegExp(
    _mB + '(?:kolku|колку)(?![\\p{L}\\p{N}])[^.!?\\n]{0,24}' + VIEWING_NOUN_SRC
    + '|' + VIEWING_NOUN_SRC + '[^.!?\\n]{0,24}' + _mB + '(?:kolku|колку)(?![\\p{L}\\p{N}])',
    'iu'), text)) return true;
  // CHARGE-VERB + VIEWING-NOUN (owner list: "NAPLATUVATE ZA GLEDANJE ?",
  // "NAPLAKJATE VLEZNICA ?", "plakjate li za pokazhuvanje?") — 2nd/3rd-person
  // charge forms only; 1st-person pay is consent territory.
  if (matchesBoth(new RegExp(
    _mB + '(?:наплаќ|наплат|naplak|naplat|платите|platite|плаќате|plakjate|земате|zemate|земат|zemat)[^.!?\\n]{0,24}' + VIEWING_NOUN_SRC,
    'iu'), text)) return true;
  // VOLITIONAL-PAY + viewing noun, NO amount — both subject shapes:
  // "DA PLATAM ZA VLEZ ?" (owner list) and the [22:2x] statement sibling
  // ("vazi, ke si platam za gledanjeto") read as "do I pay for the
  // viewing?" — the fee explanation, not silent consent. WITH an amount
  // ("ke platam 500 den za poseta") the client has committed — that stays
  // with detectFeePaymentAgreement.
  if (!/\d/.test(text) && matchesBoth(AMOUNTLESS_PAY_VIEW_RE, text)) return true;
  // CHARGE-VERB + MONEY (the [09:05] transcript): "ZEMATE PARI ZA POSETA?"
  // names no провизија/надомест word but asks exactly the fee-for-visit
  // question — charge-verb + money-noun is the same family. Never a
  // property price ask: money here is the AGENCY's charge vocabulary.
  if (matchesBoth(CHARGE_MONEY_RE, text)) return true;
  // Typo fallback: “provizija”, “provizia” slips — long and unambiguous.
  return fuzzyHasToken(text, ['провизија']);
}

// =========================================================================
// RENT-MATH CHECK (the [00:36] transcript): the client does the commission
// arithmetic themselves — "ZNACI 0D 250 EVRA 125 SE ZA VAS?" (od 250 evra,
// 125 e za vas?) — and asks for CONFIRMATION. No detector owned it: the
// amount re-triggered the search machinery (budget → re-present → zero
// matches) and the exhausted.plain line answered a math question. Lina must
// be MATH READY whenever a specific monthly rent is on the table:
//   commission = rent/2 (agency) · deposit + first month = rent×2 (owner)
//   total at signing = rent × 2.5  (250 → 125 + 500 = 625)
// Two evidence shapes (both must name rent context — currency marker or a
// kirija/rent word, else "125 se za vas?" alone is ambiguous):
//   a) TWO amounts in 2:1 ratio (250 + 125) — the larger is the rent;
//      with several pairs, the pair with the SMALLEST base wins (deterministic).
//   b) ONE amount + an explicit halving/multiplier token ("/2", "2.5", "x2",
//      "половина", "polovina").
// Viewing-fee traffic (VIEWING_NOUN) and payment consent keep their own
// lanes — "ke platam 500 den za poseta" is NEVER math trivia.
const _RENT_MATH_CURRENCY_RE = /(?:евр|evr|eur|€|ден(?:ар)?|den(?:ar)?)/iu;
const _RENT_MATH_RENT_CONTEXT_RE = /(?:кириј|наем|kirij|najm|mesecn|месечн|rent)/iu;
const _RENT_MATH_HALF_TOKEN_RE = /(?:\/\s*2(?:[.,]5)?|\b2[.,]5\b|[хx]\s*2(?:[.,]5)?\b|половин\w*|polovin\w*|polvin\w*|(?<![\p{L}])pol[аa](?![\p{L}])|half)/iu;
// The pair arm additionally needs the AGENCY-SHARE marker: a budget range
// ("od 250 do 500 evra") is also a 2:1 pair, but "125 SE ZA VAS?" asks whose
// money the second number is — that question is the math check. Cost words
// ("kolku ke me KOSTA?") also mark a math question about the stated rent.
const _RENT_MATH_SHARE_RE = /(?:за\s+вас|za\s+vas|ваш\w*|vash\w*|провизи\w*|provizi\w*|агенци\w*|agenci\w*|комиси\w*|komisi\w*|кост\w*|кучт\w*|кушт\w*|kost\w*|комплет\w*|komplet\w*)/iu;
// Total-flip marker: "vkupno 625 za 2.5?" states the TOTAL — flip to
// rent = amount/2.5. Without the marker ("kirijata e 300, t.e. 2.5?" — a
// multiplier CONFIRMATION) the amount IS the rent; never flip.
const _RENT_MATH_TOTAL_RE = /(?:вкупн\w*|vkupn\w*|total)/iu;
const _RENT_MATH_AMOUNT_RE = /(?<![\p{L}\p{N}:])(\d{2,6}(?:[.,]\d{1,2})?)(?!\s*[:%])/giu;

export interface RentMathResult { rent: number; tier: 'low' | 'high'; commission: number; deposit: number; total: number; }

/**
 * THE COMMISSION TIERS (owner rule): rent < 1000 → agency takes HALF the
 * monthly rent; rent ≥ 1000 → agency takes the FULL monthly rent. The owner
 * payload (first month + deposit = rent × 2) is unchanged in both tiers.
 * Total at signing: low = rent × 2.5 (250 → 125 + 500 = 625),
 * high = rent × 3 (1200 → 1200 + 2400 = 3600).
 */
export function computeRentMath(rent: number): RentMathResult {
  const tier: 'low' | 'high' = rent >= 1000 ? 'high' : 'low';
  const commission = tier === 'high' ? rent : rent / 2;
  const deposit = rent * 2;
  return { rent, tier, commission, deposit, total: commission + deposit };
}

export function extractRentMath(text: string): RentMathResult | undefined {
  // Own-lane vetoes first: consent stays consent, viewing fees stay fees.
  if (detectFeePaymentAgreement(text)) return undefined;
  if (matchesBoth(new RegExp(VIEWING_NOUN_SRC, 'iu'), text)) return undefined;
  // Rent context gate: a currency marker OR rent vocabulary somewhere.
  if (!_RENT_MATH_CURRENCY_RE.test(text) && !_RENT_MATH_RENT_CONTEXT_RE.test(text)) return undefined;
  // Candidate amounts: 2+ digits, clocks ("18:30") and percents excluded by
  // the guards, 10 ≤ n ≤ 100000 (viewing fees are 300–500; budgets 100k+).
  const amounts: number[] = [];
  for (const m of text.matchAll(_RENT_MATH_AMOUNT_RE)) {
    const n = parseFloat(m[1].replace(',', '.'));
    if (Number.isFinite(n) && n >= 10 && n <= 100000) amounts.push(n);
  }
  if (amounts.length === 0) return undefined;
  let rent: number | undefined;
  if (rent === undefined && amounts.length >= 2) {
    // (a) 2:1 pair + agency-share marker — smallest base wins. Low-tier
    // shape only: at ≥1000 the commission is 100%, no 2:1 split exists.
    if (!_RENT_MATH_SHARE_RE.test(text)) return undefined;
    const uniq = [...new Set(amounts)].sort((x, y) => x - y);
    for (const b of uniq) {
      if (b * 2 >= 1000) break; // a high-tier rent never splits 2:1
      if (uniq.some(a => a !== b && Math.abs(a - b * 2) <= Math.max(1, b * 0.02))) { rent = b * 2; break; }
    }
  }
  if (rent === undefined && amounts.length === 1 && _RENT_MATH_HALF_TOKEN_RE.test(text)) {
    // (b) single amount + explicit halving token. Flip to total (rent =
    // amount/2.5) ONLY with an explicit total marker — "vkupno 625 za 2.5?";
    // a bare multiplier mention ("t.e. 2.5?") is a confirmation, amount = rent.
    const a = amounts[0]!;
    const q = a / 2.5;
    if (/\b2[.,]5\b/.test(text) && _RENT_MATH_TOTAL_RE.test(text)
      && q >= 50 && Math.abs(q - Math.round(q)) < 0.01) {
      rent = Math.round(q);
    } else {
      rent = a;
    }
  }
  if (rent === undefined && amounts.length === 1
    && _RENT_MATH_RENT_CONTEXT_RE.test(text) && _RENT_MATH_SHARE_RE.test(text)) {
    // (c) single STATED rent + rent-context + share/cost marker
    // ("kirijata e 1200 evra, kolku ke me kosta komplet?" → HIGH tier;
    //  "kolku e provizijata za kirija od 800 evra?" → LOW tier).
    rent = amounts[0]!;
  }
  if (rent === undefined || rent < 50) return undefined;
  return computeRentMath(rent);
}

// =========================================================================
// SIMPLE ARITHMETIC (Gap 7): a client asks a percentage / sum / division /
// multiplication question about prices. The old stack had no lane for it, so
// «КОЛКУ Е 3% ОД 100000?» fell into discovery and the amount became a budget.
// The parser is deliberately narrow: a percentage word or an explicit
// arithmetic operator/verb must be present, so a price range or a budget is
// never read as a sum.
export interface ArithmeticResult { expression: string; value: number; }

function arithmeticNum(raw: string): number {
  const s = raw.trim();
  // A dot/comma group of exactly three digits is a thousands separator
  // («100.000»); a comma before 1-2 digits is a decimal («11.366,16»).
  if (/^\d{1,3}(?:[.,]\d{3})+$/u.test(s)) return Number(s.replace(/[.,]/gu, ''));
  return Number(s.replace(/\./gu, '').replace(',', '.'));
}

function arithmeticText(text: string): string {
  // Keep the raw script: normalizing Latin→Cyrillic turned the English words
  // «of»/«half» into «оф»/«халф» and the English rows never matched. Both
  // scripts already have their own arms below.
  return text.toLowerCase().replace(/[\u00a0\u202f]/gu, ' ');
}

export function extractArithmetic(text: string): ArithmeticResult | undefined {
  const t = arithmeticText(text);
  // A PROPERTY-SUM SENTENCE IS NOT A NUMBER-PAIR EXPRESSION (Class A): «KOLKU E
  // ZBIROT NA CENATA NA 84 + 66» used to match the bare operator and answer
  // 150 (84 + 66) instead of the two flats' prices. It belongs to
  // extractPropertyArithmetic, which resolves the EBs against the feed.
  if (/(?:zbirot?|zbir|suma|sum|total|vkupno|kostale|збир|вкупно|сума|коштале)/iu.test(t)
    && /(?:cena|ceni|cenata|price|prices|vrednost|цена|цени|вредност|stan|stana|stanovi|flats?|станови?)/iu.test(t)) return undefined;
  // A PHONE NUMBER IS NOT ARITHMETIC: «ZORAN 078/914 196» in the contact
  // collection turn matched 78 / 914 and answered «0,09» instead of saving the
  // contact. A Macedonian phone shape is never a sum.
  if (/(?:^|\D)0\d{2}[\s/-]\d{3}[\s-]\d{3}(?!\d)/u.test(t)) return undefined;
  const trimmed = t.replace(/^[\s.,!?]+|[\s.,!?]+$/gu, '');
  const num = '(\\d{1,3}(?:\\.\\d{3})+|\\d{1,9}(?:[.,]\\d{1,2})?)';
  const pct = '(?:%|процент\\p{L}*|procent\\p{L}*|percent\\p{L}*|posto\\p{L}*)';
  const of = '(?:од|od|of|на|na|от|ot)';
  const ask = /(?:колку|kolku|how\s+much|пресметај|presmetaj|calculate|=|\?)/iu.test(t);
  let m: RegExpMatchArray | null;
  // Square root: «KOLKU E KOREN OD 9», «квадратен корен од 9», «square root of 9».
  m = new RegExp(`(?:квадратен\\s+)?(?:корен|koren|(?:square\\s+)?root)\\s*(?:${of})?\\s*${num}`, 'iu').exec(t);
  if (m) {
    const a = arithmeticNum(m[1]!);
    if (Number.isFinite(a) && a >= 0) return { expression: `sqrt(${a})`, value: Math.sqrt(a) };
  }
  // Power: «9^2», «9^2=», «2^3 ?». The operator is explicit; no ask word needed.
  m = new RegExp(`${num}\\s*(?:\\^|\\*\\*)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const a = arithmeticNum(m[1]!); const b = arithmeticNum(m[2]!);
    if (Number.isFinite(a) && Number.isFinite(b)) return { expression: `${a} ^ ${b}`, value: a ** b };
  }
  // X% of Y
  m = new RegExp(`${num}\\s*${pct}\\s*${of}\\s*${num}`, 'iu').exec(t);
  if (m) {
    const p = arithmeticNum(m[1]!); const base = arithmeticNum(m[2]!);
    if (Number.isFinite(p) && Number.isFinite(base)) return { expression: `${p}% of ${base}`, value: base * p / 100 };
  }
  // Y plus/minus X%
  m = new RegExp(`${num}\\s*(\\+|плус|plus|минус|minus|-)\\s*${num}\\s*${pct}`, 'iu').exec(t);
  if (m) {
    const base = arithmeticNum(m[1]!); const op = m[2]!; const p = arithmeticNum(m[3]!);
    if (Number.isFinite(base) && Number.isFinite(p)) {
      const delta = base * p / 100;
      const value = /(?:минус|minus|-)/iu.test(op) ? base - delta : base + delta;
      return { expression: `${base} ${op} ${p}%`, value };
    }
  }
  // Y divided by X — the WORD form may sit anywhere in a sentence; the
  // bare «/» form is accepted only as the whole message (or with an ask word),
  // so a date or a phone prefix can never become a division.
  m = new RegExp(`${num}\\s*(?:поделен\\p{L}*\\s*на|podelen\\p{L}*\\s*na|divided\\s*by|дел\\s*со|del\\s*so)\\s*${num}`, 'iu').exec(t)
    ?? new RegExp(`${ask ? '' : '^'}${num}\\s*\\/\\s*${num}${ask ? '' : '$'}`, 'iu').exec(ask ? t : trimmed);
  if (m) {
    const a = arithmeticNum(m[1]!); const b = arithmeticNum(m[2]!);
    if (Number.isFinite(a) && Number.isFinite(b) && b !== 0) return { expression: `${a} / ${b}`, value: a / b };
  }
  // Y multiplied by X — same rule for the bare «*»/«×» symbol.
  m = new RegExp(`${num}\\s*(?:помн\\p{L}*\\s*со|pomnoz(?:h|en)?\\p{L}*\\s*so|multiplied\\s*by|пати|pati)\\s*${num}`, 'iu').exec(t)
    ?? new RegExp(`${ask ? '' : '^'}${num}\\s*(?:\\*|×)\\s*${num}${ask ? '' : '$'}`, 'iu').exec(ask ? t : trimmed);
  if (m) {
    const a = arithmeticNum(m[1]!); const b = arithmeticNum(m[2]!);
    if (Number.isFinite(a) && Number.isFinite(b)) return { expression: `${a} * ${b}`, value: a * b };
  }
  // half of Y
  m = new RegExp(`(?:полов\\p{L}*|пола\\p{L}*|поло\\p{L}*|pol[ao]\\p{L}*|polov\\p{L}*|(?:one\\s*)?half)\\s*(?:${of})?\\s*${num}`, 'iu').exec(t);
  if (m) {
    const a = arithmeticNum(m[1]!);
    if (Number.isFinite(a)) return { expression: `half of ${a}`, value: a / 2 };
  }
  // A bare operator expression is accepted only with an explicit ask marker.
  if (!ask) return undefined;
  m = new RegExp(`${num}\\s*(\\+|-|\\*|\\/)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const a = arithmeticNum(m[1]!); const op = m[2]!; const b = arithmeticNum(m[3]!);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      if (op === '/' && b === 0) return undefined;
      const value = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b;
      return { expression: `${a} ${op} ${b}`, value };
    }
  }
  return undefined;
}

// =========================================================================
// SORT-AND-FILTER (Gap 8): a client asks to re-order or narrow the batch on
// the table. The old stack had no lane, so «ПОДРЕДИ ПО ЦЕНА» fell through to
// discovery and «САМО СО ПАРКИНГ» was read as a feature question.
export interface SortFilterSpec {
  sort?: { key: 'price' | 'sqm'; dir: 'asc' | 'desc' };
  bedrooms?: number;
  studio?: boolean;
  maxPrice?: number;
  minPrice?: number;
  feature?: 'parking' | 'lift' | 'furnished' | 'yard';
}

export function parseSortFilter(text: string): SortFilterSpec | undefined {
  // Keep the raw script AND its Latin→Cyrillic normalisation: the raw text is
  // what the English rows («sort by price») match, and the normalised text is
  // what the mixed-script rows («сортираj», «наjевтино») match.
  const raw = text.toLowerCase().replace(/[\u00a0\u202f]/gu, ' ');
  const cyr = normalizeMc(text).toLowerCase().replace(/[\u00a0\u202f]/gu, ' ');
  const candidates = raw === cyr ? [raw] : [raw, cyr];
  const has = (re: RegExp) => candidates.some(v => re.test(v));
  const spec: SortFilterSpec = {};
  const desc = has(/(?:опа[ѓг]а[чц]?к\p{L}*|opagj?a(?:ch|c)?k\p{L}*|најскапо|najskapo|најголем\p{L}*|najgolem\p{L}*|most\s*expensive|highest|largest|descending|од\s*најскапо|od\s*najskapo|од\s*најголем|od\s*najgolem)/iu);
  const asc = has(/(?:растец?к\p{L}*|растечк\p{L}*|rasteck\p{L}*|најевтин\p{L}*|najevtin\p{L}*|најмал\p{L}*|najmal\p{L}*|cheapest|smallest|ascending)/iu);
  const sortCue = has(/(?:подред\p{L}*|podred\p{L}*|сортирај|sortiraj|sort|order|нај\p{L}*|naj\p{L}*|cheapest|most\s*expensive|highest|smallest|largest)/iu);
  if (sortCue) {
    if (has(/(?:цена|цени|цената|cena|ceni|price|најевтин\p{L}*|najevtin\p{L}*|најскапо|najskapo|cheapest|expensive)/iu)) {
      spec.sort = { key: 'price', dir: desc ? 'desc' : 'asc' };
    } else if (has(/(?:квадрат\p{L}*|kvadrat\p{L}*|м²|м2|m²|m2|sqm|size|square\s*met\p{L}*|најмал\p{L}*|najmal\p{L}*|најголем\p{L}*|najgolem\p{L}*|smallest|largest)/iu)) {
      spec.sort = { key: 'sqm', dir: desc ? 'desc' : 'asc' };
    } else if (asc || desc) {
      spec.sort = { key: 'price', dir: desc ? 'desc' : 'asc' };
    }
  }
  if (has(/(?:само|samo|only|филтрирај|filtriraj|прикажи|prikazi|filter)/iu)) {
    if (has(/(?:двособн\p{L}*|dvosobn\p{L}*|two\s*bedroom|2\s*bedroom)/iu)) spec.bedrooms = 2;
    else if (has(/(?:трисобн\p{L}*|trisobn\p{L}*|three\s*bedroom|3\s*bedroom)/iu)) spec.bedrooms = 3;
    else if (has(/(?:еднособн\p{L}*|едносони|ednosobn\p{L}*|one\s*bedroom|1\s*bedroom)/iu)) spec.bedrooms = 1;
    else if (has(/(?:гарсоњер\p{L}*|garsonjer\p{L}*|studio)/iu)) spec.studio = true;
    let price: RegExpExecArray | null = null;
    for (const v of candidates) {
      price = /(?:до|под|do|pod|under|up\s*to|max(?:imum)?)\s*(\d{3,})/iu.exec(v);
      if (price) break;
    }
    if (price) spec.maxPrice = Number(price[1]);
    if (has(/(?:паркинг|parking|гараж\p{L}*|garage)/iu)) spec.feature = 'parking';
    else if (has(/(?:лифт|lift|elevator)/iu)) spec.feature = 'lift';
    else if (has(/(?:наместен|furnished)/iu)) spec.feature = 'furnished';
    else if (has(/(?:двор|yard|garden)/iu)) spec.feature = 'yard';
  }
  return (spec.sort || spec.bedrooms !== undefined || spec.studio || spec.maxPrice !== undefined || spec.feature) ? spec : undefined;
}

export function applySortFilter<T extends { price?: number; sqm?: number; bedrooms?: number; studio?: boolean; features?: string[]; details?: string }>(rows: T[], spec: SortFilterSpec): T[] {
  let out = [...rows];
  if (spec.bedrooms !== undefined) out = out.filter(r => r.bedrooms === spec.bedrooms);
  if (spec.studio) out = out.filter(r => r.studio === true);
  if (spec.maxPrice !== undefined) out = out.filter(r => r.price !== undefined && r.price <= spec.maxPrice!);
  if (spec.minPrice !== undefined) out = out.filter(r => r.price !== undefined && r.price >= spec.minPrice!);
  if (spec.feature) {
    const re = spec.feature === 'parking' ? /(?:паркинг|parking|гараж|garage)/iu
      : spec.feature === 'lift' ? /(?:лифт|lift|elevator)/iu
      : spec.feature === 'furnished' ? /(?:наместен|furnished|опремен)/iu
      : /(?:двор|yard|garden)/iu;
    out = out.filter(r => re.test(`${(r.features ?? []).join(' ')} ${r.details ?? ''}`));
  }
  if (spec.sort) {
    const { key, dir } = spec.sort;
    out.sort((a, b) => {
      const av = key === 'price' ? (a.price ?? Infinity) : (a.sqm ?? Infinity);
      const bv = key === 'price' ? (b.price ?? Infinity) : (b.sqm ?? Infinity);
      return dir === 'asc' ? av - bv : bv - av;
    });
  }
  return out;
}

// -------------------------------------------------------------------------
// ANAPHORIC PROPERTY ARITHMETIC (Class A): the operation is over the flat's
// OWN figure — «KOLKU E 2% OD CENATA ?», «2% OD NEGOVATA CENA», «половина од
// цената», «2% од киријата», «2% од цената на 66». The base is not typed as a
// number; it is the price/rent of the property on the table (or the EB the
// message names). The grammar returns a DESCRIPTOR (form, operand, kind, EB) and
// the handler resolves the base figure from the property data, so the detector
// stays pure and the feed is read in one place (the handler).
export type PropertyArithmeticForm = 'percent_of' | 'percent_add' | 'percent_sub' | 'divide' | 'multiply' | 'subtract' | 'root' | 'half_of' | 'sum_ebs' | 'sum_set';

export interface PropertyArithmeticSpec {
  form: PropertyArithmeticForm;
  /** Percent for percent_*; divisor/multiplier for divide/multiply; 0 for half_of/sums. */
  operand: number;
  /** The figure noun the message used: the sale price or the rent. */
  kind: 'price' | 'rent';
  /** The Евидентен број named inside the base phrase («цената на 66»), if any. */
  eb?: number;
  /** Sum inputs: explicit EBs named in the message. */
  ebs?: number[];
  /** Which referent the base names: the flat, the last computed result, the
   *  served set, or explicit EBs. Absent means the property base word. */
  source?: 'property' | 'computed' | 'served_set' | 'named_ebs' | 'contextual';
}

export function extractPropertyArithmetic(text: string): PropertyArithmeticSpec | undefined {
  const t = arithmeticText(text);
  const trimmed = t.replace(/^[\s.,!?]+|[\s.,!?]+$/gu, '');
  const num = '(\\d{1,3}(?:\\.\\d{3})+|\\d{1,9}(?:[.,]\\d{1,2})?)';
  const pct = '(?:%|процент\\p{L}*|procent\\p{L}*|percent\\p{L}*|posto\\p{L}*|отсто)';
  const of = '(?:од|od|of|на|na|от|ot)';
  const poss = '(?:неговата|неговиот|нејзината|нејзиниот|нивната|нивниот|оваа|овој|тоа|тој|тие|станот|negovata|negoviot|nejzinata|nejziniot|nivnata|nivniot|ovoj|ovaa|toj|toa|tie|stanot|its|their|the|this|that|these|those)';
  const priceWord = '(?:цен[аеиу]\\p{L}*|cen[a-z]*|вредност\\p{L}*|vrednost[a-z]*|кириј\\p{L}*|kirij[a-z]*|price|prices|value|worth|rent)';
  // The base noun, optionally followed by «на / of / … <EB>» (цената на 66).
  const base = `(?<![\\p{L}])${priceWord}(?:\\s+${of}\\s*(?:станот|stanot|стан|stan|eb|еб|број|broj)?\\s*(\\d{1,5}))?(?![\\p{L}])`;
  const computedWord = '(?:toa|тоа|that|it|toj|тој|rezultat\\p{L}*|резултат\\p{L}*|prethodn\\p{L}*|претходн\\p{L}*)';
  const computed = `(?<![\\p{L}])${computedWord}(?![\\p{L}])`;
  const kind: 'price' | 'rent' = /(?:кириј|kirij|(?<![a-z])rent(?![a-z]))/iu.test(t) ? 'rent' : 'price';
  let m: RegExpMatchArray | null;
  // Sum cues first: «ZBIROT NA CENITE NA 84 I 66», «sum of their prices»,
  // «PRESMETAJ MI KOLKU BI KOSTALE DVATA STANA ZAEDNO : 84 I 66».
  const sumCue = /(?:zbirot?|zbir|suma|sum|total|vkupno|kostale|збир\p{L}*|вкупно|сума|коштале)/iu.test(t);
  const priceCue = /(?:cena|ceni|cenata|price|prices|vrednost|цена|цени|вредност|stan|stana|stanovi|flats?|станови?)/iu.test(t);
  if (sumCue && priceCue) {
    const ebs = [...new Set([...t.matchAll(/(?<![\d.,])(\d{1,4})(?![\d.,])/gu)]
      .map(x => Number(x[1]))
      .filter(n => Number.isInteger(n) && n >= 1 && n <= 9999))];
    if (ebs.length >= 2) {
      return { form: 'sum_ebs', operand: 0, kind, ebs, source: 'named_ebs' };
    }
    if (/(?:nivni\p{L}*|nivnata|their|the\s+prices|cena|ceni|cenata|cenite|price|prices|цени|цена|цената|цените|these|ovie|овие|dvata|both|двата|set|сет)/iu.test(t)) {
      return { form: 'sum_set', operand: 0, kind, source: 'served_set' };
    }
  }
  // X% of COMPUTED RESULT (the previous calculator answer, typed in slots).
  m = new RegExp(`${num}\\s*${pct}\\s*${of}\\s*(?:${poss}\\s+)?${computed}`, 'iu').exec(t);
  if (m) {
    const p = arithmeticNum(m[1]!);
    if (Number.isFinite(p)) return { form: 'percent_of', operand: p, kind, source: 'computed' };
  }
  // COMPUTED plus/minus X%.
  m = new RegExp(`${computed}\\s*(\\+|плус|plus|минус|minus|-)\\s*${num}\\s*${pct}`, 'iu').exec(t);
  if (m) {
    const op = m[1]!; const p = arithmeticNum(m[2]!);
    if (Number.isFinite(p)) {
      return { form: /(?:минус|minus|-)/iu.test(op) ? 'percent_sub' : 'percent_add', operand: p, kind, source: 'computed' };
    }
  }
  // COMPUTED divided by X.
  m = new RegExp(`${computed}\\s*(?:поделен\\p{L}*\\s*на|podelen\\p{L}*\\s*na|divided\\s*by|дел\\s*со|del\\s*so)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const b = arithmeticNum(m[1]!);
    if (Number.isFinite(b) && b !== 0) return { form: 'divide', operand: b, kind, source: 'computed' };
  }
  // COMPUTED multiplied by X.
      m = new RegExp(`${computed}\\s*(?:помн\\p{L}*\\s*со|pomnoz(?:h|en)?\\p{L}*\\s*so|multiplied\\s*by|times|пати|pati)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const b = arithmeticNum(m[1]!);
    if (Number.isFinite(b)) return { form: 'multiply', operand: b, kind, source: 'computed' };
  }
  // half of COMPUTED.
  m = new RegExp(`(?:полов\\p{L}*|пола\\p{L}*|поло\\p{L}*|pol[ao]\\p{L}*|polov\\p{L}*|(?:one\\s*)?half)\\s*(?:${of})?\\s*(?:${poss}\\s+)?${computed}`, 'iu').exec(t);
  if (m) return { form: 'half_of', operand: 0, kind, source: 'computed' };
  // Square root of a constant (the compound root part): «корен од 9»,
  // «koren od 9», «root of 9». No property base is needed.
  m = new RegExp(`(?:квадратен\\s+)?(?:корен|koren|(?:square\\s+)?root)\\s*(?:${of})?\\s*${num}`, 'iu').exec(t);
  if (m) {
    const a = arithmeticNum(m[1]!);
    if (Number.isFinite(a) && a >= 0) return { form: 'root', operand: a, kind, source: 'property' };
  }
  // X% of BASE (property/rent base, optionally names an EB).
  m = new RegExp(`${num}\\s*${pct}\\s*${of}\\s*(?:${poss}\\s+)?${base}`, 'iu').exec(t);
  if (m) {
    const p = arithmeticNum(m[1]!);
    if (Number.isFinite(p)) {
      return { form: 'percent_of', operand: p, kind, source: 'property', ...(m[2] ? { eb: Number(m[2]) } : {}) };
    }
  }
  // BASE plus/minus X%
  m = new RegExp(`${base}\\s*(\\+|плус|plus|минус|minus|-)\\s*${num}\\s*${pct}`, 'iu').exec(t);
  if (m) {
    const op = m[2]!; const p = arithmeticNum(m[3]!);
    if (Number.isFinite(p)) {
      return { form: /(?:минус|minus|-)/iu.test(op) ? 'percent_sub' : 'percent_add', operand: p, kind, source: 'property', ...(m[1] ? { eb: Number(m[1]) } : {}) };
    }
  }
  // BASE minus/mнcyc a flat amount: «цената минус 10000», «price minus 10000».
  m = new RegExp(`${base}\\s*(?:минус|minus)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const b = arithmeticNum(m[2]!);
    if (Number.isFinite(b)) {
      return { form: 'subtract', operand: b, kind, source: 'property', ...(m[1] ? { eb: Number(m[1]) } : {}) };
    }
  }
  // BASE divided by X
  m = new RegExp(`${base}\\s*(?:поделен\\p{L}*\\s*на|podelen\\p{L}*\\s*na|divided\\s*by|дел\\s*со|del\\s*so)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const b = arithmeticNum(m[2]!);
    if (Number.isFinite(b) && b !== 0) {
      return { form: 'divide', operand: b, kind, source: 'property', ...(m[1] ? { eb: Number(m[1]) } : {}) };
    }
  }
  // BASE multiplied by X
  m = new RegExp(`${base}\\s*(?:помн\\p{L}*\\s*со|pomnoz(?:h|en)?\\p{L}*\\s*so|multiplied\\s*by|times|пати|pati)\\s*${num}`, 'iu').exec(t);
  if (m) {
    const b = arithmeticNum(m[2]!);
    if (Number.isFinite(b)) {
      return { form: 'multiply', operand: b, kind, source: 'property', ...(m[1] ? { eb: Number(m[1]) } : {}) };
    }
  }
  // X times BASE: «2 пати цената», «2 times the price».
  m = new RegExp(`${num}\\s*(?:пати|pati|times|multiplied\\s+by)\\s+${base}`, 'iu').exec(t);
  if (m) {
    const b = arithmeticNum(m[1]!);
    if (Number.isFinite(b)) {
      return { form: 'multiply', operand: b, kind, source: 'property', ...(m[2] ? { eb: Number(m[2]) } : {}) };
    }
  }
  // half of BASE
  m = new RegExp(`(?:полов\\p{L}*|пола\\p{L}*|поло\\p{L}*|pol[ao]\\p{L}*|polov\\p{L}*|(?:one\\s*)?half)\\s*(?:${of})?\\s*(?:${poss}\\s+)?${base}`, 'iu').exec(t);
  if (m) {
    return { form: 'half_of', operand: 0, kind, source: 'property', ...(m[1] ? { eb: Number(m[1]) } : {}) };
  }
  // Bare contextual percentage: «KOLKU E 10%», «10% ?», «20% =». No formula
  // words, so the base is the flat on the table (or it clarifies if absent).
  m = new RegExp(`^(?:[\\s.,!?]*(?:kolku|колку|how\\s+much|presmetaj|пресметај|calculate)(?:\\s+(?:e|е))?)?[\\s.,!?]*(?:mi\\s+|ми\\s+)?${num}\\s*${pct}[\\s.,!?]*(?:e|е)?[\\s.,!?]*$`, 'iu').exec(trimmed);
  if (m) {
    const p = arithmeticNum(m[1]!);
    const asks = /(?:kolku|колку|how\s+much|presmetaj|пресметај|calculate|[?=])/iu.test(t);
    if (Number.isFinite(p) && asks) return { form: 'percent_of', operand: p, kind, source: 'contextual' };
  }
  return undefined;
}

export function applyPropertyArithmetic(spec: PropertyArithmeticSpec, base: number): ArithmeticResult | undefined {
  if (!Number.isFinite(base)) return undefined;
  switch (spec.form) {
    case 'percent_of': return { expression: `${spec.operand}% of ${base}`, value: base * spec.operand / 100 };
    case 'percent_add': return { expression: `${base} + ${spec.operand}%`, value: base * (1 + spec.operand / 100) };
    case 'percent_sub': return { expression: `${base} - ${spec.operand}%`, value: base * (1 - spec.operand / 100) };
    case 'divide': return spec.operand === 0 ? undefined : { expression: `${base} / ${spec.operand}`, value: base / spec.operand };
    case 'multiply': return { expression: `${base} * ${spec.operand}`, value: base * spec.operand };
    case 'subtract': return { expression: `${base} - ${spec.operand}`, value: base - spec.operand };
    case 'root': return spec.operand >= 0 ? { expression: `sqrt(${spec.operand})`, value: Math.sqrt(spec.operand) } : undefined;
    case 'half_of': return { expression: `half of ${base}`, value: base / 2 };
    default: return undefined;
  }
}

/** A COMPOUND ARITHMETIC REQUEST: two parts joined by «I» / «AND» / «и» /
 *  «плус» / «plus». The reported phrase «PRESMETAJ MI ZBIR NA CENATA I 2% OD
 *  CENATA» is a sum of the served set AND 2% of the flat's price. The old
 *  parser grabbed the percentage only and dropped the sum; this parser keeps
 *  BOTH parts so the handler can answer both with labels. */
export interface ArithmeticCompoundSpec {
  sum: PropertyArithmeticSpec;
  part: PropertyArithmeticSpec;
  partLabel: string;
}

function compoundPartSpec(text: string, kind: 'price' | 'rent'): PropertyArithmeticSpec | undefined {
  const direct = extractPropertyArithmetic(text);
  if (direct) return direct.kind === 'price' && kind === 'rent' ? { ...direct, kind } : direct;
  const t = arithmeticText(text).replace(/^[\s.,!?]+|[\s.,!?]+$/gu, '');
  const m = /^(?:kolku\s+e|колку\s+е|how\s+much\s+is\s+)?(\d{1,3}(?:\.\d{3})+|\d{1,9}(?:[.,]\d{1,2})?)\s*(?:%|процент\p{L}*|procent\p{L}*|percent\p{L}*|posto\p{L}*)$/iu.exec(t);
  if (m) {
    const p = arithmeticNum(m[1]!);
    if (Number.isFinite(p)) return { form: 'percent_of', operand: p, kind, source: 'property' };
  }
  return undefined;
}

function compoundPartLabel(spec: PropertyArithmeticSpec): string {
  const n = formatArithmeticNumber(spec.operand);
  switch (spec.form) {
    case 'percent_of': return `${n}% од цената`;
    case 'percent_add': return `цената плус ${n}%`;
    case 'percent_sub': return `цената минус ${n}%`;
    case 'subtract': return `цената минус ${n}`;
    case 'multiply': return `цената помножена со ${n}`;
    case 'divide': return `цената поделена на ${n}`;
    case 'root': return `корен од ${n}`;
    case 'half_of': return 'половина од цената';
    default: return `резултат ${n}`;
  }
}

export function extractArithmeticCompound(text: string): ArithmeticCompoundSpec | undefined {
  const cls = parseArithmeticCompoundClass(text);
  const raw = cls?.variant ?? text;
  const t = arithmeticText(text);
  const kind: 'price' | 'rent' = /(?:кириј|kirij|(?<![a-z])rent(?![a-z]))/iu.test(t) ? 'rent' : 'price';
  const sumCue = /(?:zbirot?|zbir|suma|summ?|total|vkupno|kostale|збир\p{L}*|вкупно|сума|коштале)/iu;
  const conj = /(?<![\p{L}\p{N}])(?:и|i|and|plus|плус)(?![\p{L}\p{N}])/giu;
  const cuts = [...raw.matchAll(conj)];
  for (const cut of cuts) {
    const at = cut.index ?? -1;
    if (at <= 0) continue;
    const left = raw.slice(0, at).trim();
    const right = raw.slice(at + cut[0].length).trim();
    if (!left || !right) continue;
    if (!sumCue.test(left) && !sumCue.test(raw)) continue;
    const part = compoundPartSpec(right, kind);
    if (!part) continue;
    const ebs = [...new Set([...left.matchAll(/(?<![\d.,])(\d{1,4})(?![\d.,])/gu)]
      .map(x => Number(x[1]))
      .filter(n => Number.isInteger(n) && n >= 1 && n <= 9999))];
    const sum: PropertyArithmeticSpec = ebs.length >= 2
      ? { form: 'sum_ebs', operand: 0, kind, ebs, source: 'named_ebs' }
      : { form: 'sum_set', operand: 0, kind, source: 'served_set' };
    return { sum, part, partLabel: compoundPartLabel(part) };
  }
  return undefined;
}

export function formatArithmeticNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  const fixed = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
  const [int, frac] = fixed.split(',');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
  return frac ? `${grouped},${frac}` : grouped;
}

// =========================================================================
// TOTAL-COST ASK (owner family): "KOLKU KE ME KOSTA KOMPLET OVA?", "KOLKU
// TREBA DA NOSAM SO MENE?", "SO KOLKU PARI TREBA DA DOJDAM?" — the client
// asks what to BRING on signing day. Grammar-based, both scripts, wide
// verb coverage: kolku/колку + (cost | bring-carry | come-with | set-aside)
// family. No amounts in the message — the rent anchor comes from the
// property on the table (slots.lastPrice) at lane level. Rent context is
// REQUIRED: with no anchor and no rent word the lane cannot compute.
// Payment-consent phrasings ("ke platam ...") keep their own lane.
const _TOTAL_COST_UE = "(?!\\p{L}\\p{N})";
const TOTAL_COST_RE = new RegExp(
  _mB + '(?:kolku|колку)' + _TOTAL_COST_UE + '[^.!?\\n]{0,40}'
  + '(?:кучт|кушт|kost|кост|чини|cini|nosam|ноsam|носам|носи|nosi|ponesam|понесам|dojdam|дојдам|dojd|дојд|set aside|spremam|спремам)'
  + '|' + _mB + '(?:kuch|kust|кучт|кушт)[^.!?\\n]{0,30}' + _TOTAL_COST_UE + '(?:kolku|колку)'
  + '|' + _mB + '(?:so|со)\\s+(?:kolku|колку)[^.!?\\n]{0,30}(?:pari|пари|denari|денари|evra|евра)'
  + '|' + _mB + '(?:vkupno|вкупно)[^.!?\\n]{0,24}(?:ke|ќе)\\s+(?:me|ме|вк|me)',
  'iu');

// THE HAVE-FAMILY (the [19:12] capture): «ZNACI KOLKU PARI TREBA DA IMAM SO
// MENE ZA DA GO IZNAJMAM 57 ?» — the client asks how much CASH to have with
// him on signing day. The cost family above knows «колку ќе ме кошта / што да
// носам / со колку пари да дојдам», not «колку пари треба да имам». Both
// shapes are anchored on the bring-with phrase («so mene / со мене»), so a
// bare «kolku treba da imam» (a bedroom/area count) can never fire.
const TOTAL_COST_BRING_RE = new RegExp(
  _mB + '(?:kolku|колку)' + _TOTAL_COST_UE + '[^.!?\\n]{0,40}'
  + '(?:pari|пари|denari|денари|evra|евра|kesh|кеш|cash)[^.!?\\n]{0,30}(?:so|со)\\s+(?:mene|мене)'
  + '|' + _mB + '(?:treba|треба)\\s+da\\s+(?:imam|имам|nosam|носам)[^.!?\\n]{0,20}(?:so|со)\\s+(?:mene|мене)',
  'iu');

export const detectTotalCostAsk = memoByText(detectTotalCostAskImpl);
function detectTotalCostAskImpl(text: string): boolean {
  // Amount-bearing messages route through extractRentMath (the math lane
  // owns stated numbers); this family is amount-free — the rent anchor
  // comes from the property on the table. An ЕВИДЕНТЕН БРОЈ is not an amount:
  // the [19:12] client named the flat in the SAME sentence ("…ZA DA GO
  // IZNAJMAM 57"), and the raw digit guard threw the whole question away — the
  // reply then re-sold the visit fee instead of the money he asked for. The
  // EB reader is the shared one (no second copy of the number grammar).
  const noEb = text.replace(new RegExp(EB_NUMBER_SOURCE, 'giu'), ' ');
  if (/\d/.test(noEb)) return false;
  if (detectFeePaymentAgreement(text)) return false;
  if (matchesBoth(new RegExp(VIEWING_NOUN_SRC, 'iu'), text)) return false;
  return matchesBoth(TOTAL_COST_RE, text) || matchesBoth(TOTAL_COST_BRING_RE, text);
}

// Provision who-pays: the client asks WHO pays the lawyer/notary/tax —
// "кој плаќа advokat?", "notarot koj go plakja?", "danokot e nivna obvrskа"
// Word-boundary that works with Cyrillic (JS \b only knows ASCII [a-zA-Z0-9_]).
// Unicode-aware: not preceded/followed by a letter or digit.
const UB = "(?<![\\p{L}\\p{N}])";
const UE = "(?!\\p{L}\\p{N})";
// EVERY alternative inside w gets its own guards — without the (?: ) group
// only the FIRST alternative was boundary-guarded and the rest substring-
// matched inside other words ("naPLAKJAte" matched bare plakja).
const _cb = (w: string) => `${UB}(?:${w})${UE}`;

// The FULL pay-verb inflection family — with guards, every surface form must
// be listed explicitly ("plakjam" contains "plakja" but the right guard
// correctly rejects it, so 1st/2nd-person and aorist forms need their own
// alternatives: "kogo ke go plati notarot", "dali jas plakjam za advokat").
const PAY_VERBS =
  "плаќа|плаќал|плаќалa|плаќја|плаќам|плаќаш|плаќаат|плаќаме|плаќате|" +
  "plakja|plakjam|plakjash|plakjat|plakame|plakate|" +
  "plakjuva|plakjuvat|plakjuvam|plakjuvate|плаќува|плаќуват|плаќувам|плаќувате|" +
  "сносва|snosva|покрива|pokriva|" +
  "плати|платам|платиш|платат|платиме|платите|plati|platam|platish|platat|platime|platite";

// Provision who-pays: the client asks WHO pays the lawyer/notary/tax —
// "кој плаќа advokat?", "кого плаќа адвокатот?", "notarot koj go plakja?",
// "адвокатот кој го плаќа?", "којо плаќја адвокатот", "кој плаќал данок",
// "kogo ke go plati notarot", "dali jas plakjam za advokat"
// Uses Unicode word boundaries (UB/UE) instead of \b for Cyrillic support.
// THE TAX NOUN FAMILY (Gap 6): every inflection, the common «данак» typo and
// the English transfer-tax phrase. The old narrow /danok|данок/ missed
// «даноци», «даночен», «данак», «данок на пренос» and «transfer tax».
const TAX_NOUN_SRC = "данок|данокот|даноци|даноците|даночен|даночна|даночно|даночни|даночната|данак|данакот|даноц|danok|danokot|danoci|danocite|danocen|danocna|danocno|danocni|danak|danakot|danoc|такс|taks|transfer\\s+tax|property\\s+tax|purchase\\s+tax|tax";
const PROVISION_WHO_RE = new RegExp(
  // "кој/кого/којо ... плака/плаќал/плаќја/сносва/покрива" (Cyrillic AND Latin
  // question words — "koj plakjuva danokot?" must fire like its Cyrillic twin)
  // (Cyrillic-й AND Latin-j spellings of the question words — clients type both)
  _cb("којо|кој|којго|кого|коjо|коj|коjго|koj|kojgo|kogo") + "[^.!?\\n]{0,30}" + _cb(PAY_VERBS) +
  "|" +
  // "адвокатот/нотарот/danok ... плака" (reversed word order)
  _cb("адвокат|advokat|нотар|notar|нотарот|notarot|адвокатот|advokatot|" + TAX_NOUN_SRC) + "[^.!?\\n]{0,20}" + _cb(PAY_VERBS) +
  "|" +
  // "трошок/трошоци за/на адвокат/нотар"
  "трошо(?:к|ци)" + "\\s+" + "(?:за|на)" + "\\s+" + _cb("адвокат|advokat|нотар|notar") +
  "|" +
  "trosho(?:k|ci)" + "\\s+" + "(?:za|na)" + "\\s+" + _cb("advokat|notar") +
  "|" +
  // "dali (jas/tie/nie/vie) plakjam/plati ... advokat/notar/danok" — the
  // personal form: "do I pay for the lawyer?" Object REQUIRED so "dali ke
  // plati stanot" (about the apartment) can never land here.
  _cb("dali") + "[^.!?\\n]{0,15}" + _cb(PAY_VERBS) + "[^.!?\\n]{0,25}" + _cb("адвокат|advokat|нотар|notar|" + TAX_NOUN_SRC + "|трошо|trosho"),
  "iu");

/** THE BARE COST-ITEM ECHO (the [05:17] capture): «АДВОКАТ НОТАР ?» — right
 *  after «КОЛКУ ВИ Е ПРОВИЗИЈАТА?» the client continues the MONEY thread by
 *  naming the other two costs. No pay verb, no «кој», so the who-pays lane never
 *  saw it: the turn fell to the info lane and answered about the flat («Се
 *  наоѓа во приземје» — the floor of a house, to a question about the notary).
 *  A legal-cost item named with a question shape (a «?», or a cost word: колку/
 *  цена/трошок) IS the who-pays question — the answer for that service is the
 *  agency's practice (provision.who.buy / .rent).
 *  NARROW ON PURPOSE: the item must be the message's subject — at least one
 *  legal-cost noun, no property-type or room/size/price criteria, and no
 *  «зграда/во зградата» (a notary OFFICE in the building is not a cost). */
const COST_WORD_L = "(?:цена|цената|трошок|трошоци|трошоот|kolku|cena|trosok|trosoci|trosok|цена|kolku)";
const COST_ITEM_ECHO_RE = new RegExp(
  _cb("адвокат|advokat|нотар|notar|" + TAX_NOUN_SRC) + "[^.?!\\n]{0,24}(?:\\?|\\s*" + COST_WORD_L + ")"
  + "|(?:\\?|\\s*" + COST_WORD_L + ")[^.?!\\n]{0,24}"
  + _cb("адвокат|advokat|нотар|notar|" + TAX_NOUN_SRC),
  "iu");
const COST_CONTEXT_NOTARY_OFFICE_RE =
  /(?:во|vo|na|на)\s+(?:зградата|zgrabata|зграда|zgrada|приземје|prizemje|кат|kat)/iu;
const PROPERTY_CRITERIA_RE =
  /(?<![\p{L}])(?:стан|stan|куќ|kukj|квадрат|kvadrat|м2|m2|спалн|spaln|споби|sobi|соби|изнајм|iznajm|купув|kupuv|евра|evra|евро|evro)(?![\p{L}])/iu;

// THE BARE COST-ITEM LIST (the [22:10] capture): «advokat , notar danok» —
// the client keeps the MONEY thread going by naming the closing costs. No
// «?» and no cost word, so COST_ITEM_ECHO_RE (which needs one or the other)
// missed it, and the turn was answered with the PAPERWORK list («лична карта
// или пасош, преддоговор…»): the ext documents detector fires on the bare stem
// «нотар», so a list of costs read as a list of documents.
// TWO OR MORE legal-cost items in one message is the message's SUBJECT, not a
// coincidence — one bare noun stays ambiguous (a documents question), a list
// of them is the who-pays question.
// INFLECTED AND GROUPED, so «адвокатот / нотарот / данокот» are the same three
// items as their nominatives and each counts ONCE.
const LEGAL_COST_ITEM_RES: Array<[string, RegExp]> = [
  ['advokat', /(?<![\p{L}\p{N}])(?:адвокат|advokat)\p{L}*(?![\p{L}\p{N}])/iu],
  ['notar', /(?<![\p{L}\p{N}])(?:нотар|notar)\p{L}*(?![\p{L}\p{N}])/iu],
  ['danok', new RegExp(_cb(TAX_NOUN_SRC), 'iu')],
];

/** The DISTINCT legal-cost items a message names (advokat / notar / danok). */
export function legalCostItems(text: string): Set<string> {
  const out = new Set<string>();
  for (const [key, re] of LEGAL_COST_ITEM_RES) if (re.test(text)) out.add(key);
  return out;
}

/** An explicit PAPERWORK ask keeps the documents lane — the list rule below
 *  only stands when the message asks nothing about documents. Bounded, so
 *  «informacija» can never veto it (the documents lane's own lesson). */
const PAPERWORK_ASK_RE =
  /(?<![\p{L}])(?:документ\p{L}*|dokument\p{L}*|папир\p{L}*|papi\p{L}*|paper\p{L}*|forms?)(?![\p{L}])/iu;
// THE QUESTION ABOUT THE AGENCY'S OWN MONEY (the [09:16] V16K11 transcript):
//   klient: kako nemam provizija? koj ve plakja vas?
//   LINA:   «сите обврски за адвокат, нотар и данок ги покрива самиот купувач»
// The who-pays lane answered a question about OUR revenue with the client's
// closing costs — the one thing he did not ask. «koj ve plakja vas» / «kako
// nemate provizija» / «koj ja plaka provizijata» / «od sto ziveete» ask WHO
// PAYS THE AGENCY, and the answer is the business model (buy: the owner pays,
// the buyer 0%; rent: the tenant pays the commission). The lawyer/notary/tax
// questions keep the existing who.buy/.rent/.danok.buy copy.
const AGENCY_WHO_RE = new RegExp(
  _cb('koj|кој|koja|која|koj|kogo|кого') + '[^.!?\\n]{0,20}' + _cb(PAY_VERBS)
  + '[^.!?\\n]{0,16}' + _cb('vas|вас|vie|вие|agencij\\p{L}*|агенциј\\p{L}*')
  + '|' + _cb('od|од|so|со|shto|што|sto') + '\\s+' + _cb('zivee\\p{L}*|живее\\p{L}*|zarabotuva\\p{L}*|заработува\\p{L}*')
  + '|' + _cb('kako|како') + '[^.!?\\n]{0,12}' + _cb('nema\\p{L}*|нема\\p{L}*|nemate|немате') + '[^.!?\\n]{0,12}'
  + _cb('provizij\\p{L}*|провизиј\\p{L}*|provizija|провизија')
  + '|' + _cb('koj|кој') + '[^.!?\\n]{0,20}' + _cb('plak\\p{L}*|плак\\p{L}*|плаќ\\p{L}*')
  + '[^.!?\\n]{0,14}' + _cb('provizij\\p{L}*|провизиј\\p{L}*|provizija|провизија'),
  'iu');

/** True when the client asks who pays the AGENCY (not the lawyer/notary/tax). */
export function detectProvisionAgencyWho(text: string): boolean {
  return AGENCY_WHO_RE.test(text);
}

/** True when the client asks WHO pays lawyer/notary/tax. */
export function detectProvisionWho(text: string): boolean {
  // FUSED-SPACING AND TYPO CLASS VARIANTS (Gap 6): «којплаќаданок»,
  // «kojplakjadanok», «transfertax» are rows from the generated class table.
  // canonicalClassPhrase maps them back to the spaced canonical form, and the
  // normal detector owns that form.
  const canonical = canonicalClassPhrase(text);
  if (canonical !== text && detectProvisionWho(canonical)) return true;
  // A QUESTION ABOUT THE AGENCY'S OWN MONEY IS A WHO-PAYS QUESTION TOO
  // («koj ja plaka provizijata?»): the cost-item family below only knows
  // lawyer/notary/tax, so it rejected this shape and the plain commission ASK
  // answered it with an amount and no payer.
  if (detectProvisionAgencyWho(text)) return true;
  if (PROVISION_WHO_RE.test(text) || extFires('provision-who', text)) return true;
  // A TAX NOUN ALONE IS THE TAX QUESTION (Gap 6): «даноци», «даночен»,
  // «данак», «transfer tax» — the old narrow regex only knew «данок» and the
  // bare echo lane required a question mark or a cost word. A tax-only
  // message with no property criteria and no paperwork ask is the who-pays
  // tax question.
  if (legalCostItems(text).has('danok') && !PROPERTY_CRITERIA_RE.test(text) && !PAPERWORK_ASK_RE.test(text)) return true;
  // THE BARE COST-ITEM ECHO (the [05:17] capture) — see COST_ITEM_ECHO_RE.
  // A notary/inspector OFFICE inside the building is not a cost question, and a
  // message carrying the flat's own criteria is about the flat, not the fees.
  if (COST_CONTEXT_NOTARY_OFFICE_RE.test(text) || PROPERTY_CRITERIA_RE.test(text)) return false;
  // A LIST OF COSTS IS THE WHO-PAYS QUESTION — see LEGAL_COST_ITEM_RES. The
  // paperwork veto is structural: «advokat, notar — treba li dokumenti?» is a
  // documents question with a cost list in it, not a who-pays question.
  if (!PAPERWORK_ASK_RE.test(text) && legalCostItems(text).size >= 2) return true;
  return COST_ITEM_ECHO_RE.test(text);
}

// ── PROVISION (rent commission) RESISTANCE — the second money ladder ────────
//
// The rent commission (50% of one monthly rent below 1.000 €, one full monthly
// rent from 1.000 € up) is a money topic BESIDE the visit fee. A client can
// fight the fee, the commission, or both — so each topic runs its OWN four
// rungs (disclosure → persuasion → agency rule → decision) with its OWN
// counter. THE ISOLATION CONTRACT: resisting the commission never burns a
// visit-fee rung, and resisting the fee never burns a commission rung.
//
// Detection is deliberately STRICT — only explicit RESISTANCE about the
// commission counts:
//   (a) a NEGATED pay/accept statement whose object is the commission
//       ("NE SAKAM DA PLATAM PROVIZIJA", "нема да платам провизија");
//   (b) a VALUE COMPLAINT naming the commission or the rent tier figure
//       ("PROVIZIJATA E MNOGU", "50% E MNOGU", "провизијата е висока");
//   (c) a demand to drop it ("bez provizija", "не плаќам провизија"), or a
//       negation + volition/pay verb whose object IS the commission
//       ("NE SAKAM PROVIZIJA", "PROVIZIJATA NE JA PLAKJAM").
// A real QUESTION (kolku/dali/koj/zosto/kako/?) stays the provision.ask /
// provision.who lane: that is a request to be INFORMED, and the tier rule is
// the answer — never a persuasion rung. A complaint that happens to carry a
// question mark ("50% E MNOGU?") is still resistance: the complaint word is
// the intent, the interrogative is the venting.

/** The commission noun family (both scripts) — the topic marker. */
const PROVISION_TOPIC_L =
  '(?:провизи\\p{L}*|provizij\\p{L}*|provizia\\w*|provizion\\w*|provision\\w*|commission\\w*'
  + '|агенциск\\p{L}*\\s+(?:услуг\\p{L}*|трошок\\w*|надомест\\w*|usluga\\w*|troshok\\w*|nadomest\\w*))';
/** A value complaint about money — "многу", "скапо", "високо", "големо". */
const PROVISION_COMPLAINT_L =
  '(?:многу|mnogu|скап\\p{L}*|skap\\p{L}*|висок\\p{L}*|visok\\p{L}*|голем\\p{L}*|golem\\p{L}*'
  + '|превисок\\p{L}*|previsok\\p{L}*|не\\s+ми\\s+одговара|ne\\s+mi\\s+odgovara|не\\s+вреди|ne\\s+vredi)';
/** The rent TIER figure — "50%", "педесет проценти", "пола кирија". */
const PROVISION_TIER_L =
  '(?:50\\s*%|педесет\\s*процент\\w*|pedeset\\s*posto\\w*|пола\\s+кириј\\p{L}*|половина\\s+(?:од\\s+)?(?:кириј\\p{L}*|kirij\\p{L}*))';
const _provisionTopicRe = new RegExp(_mB + PROVISION_TOPIC_L, 'iu');
const _provisionTierRe = new RegExp(_mB + PROVISION_TIER_L, 'iu');
const _provisionComplaintRe = new RegExp(_mB + PROVISION_COMPLAINT_L, 'iu');
const _provisionDropDemandRe =
  /(?<!\p{L})(?:без\s+провизиј|bez\s+provizij|не\s+плаќам\s+провизиј|ne\s+plakjam\s+provizij|не\s+давам\s+провизиј|ne\s+davam\s+provizij)/iu;
// A REFUSAL aimed at the commission: a negation + a volitional/pay verb that
// takes the commission as its object. detectNegatedFeePay only recognises
// FEE objects (надомест, посета, такса), so "NE SAKAM PROVIZIJA" — a refusal
// whose object is the commission and which carries no pay verb at all — fell
// through every arm and the visit-fee ladder stole the turn. The commission
// noun is the object here, in either word order:
//   "NE SAKAM PROVIZIJA", "NEMA DA PLATAM PROVIZIJA", "не давам провизија"
//   "PROVIZIJATA NE JA PLAKJAM", "провизијата не ја прифаќам"
// The noun is REQUIRED, so "NE SAKAM DA PLATAM" (no object) stays the
// visit-fee refusal it has always been.
const PROVISION_REFUSE_VERB_L =
  '(?:sak\\w*|сак\\w*|plat\\w*|плат\\w*|plakj\\w*|плаќ\\w*|dad\\w*|дад\\w*'
  + '|davam|давам|prihak\\w*|prifak\\w*|прифа[ќк]\\w*|podmira\\w*|подмира\\w*)';
const _provisionRefusalBeforeRe = new RegExp(
  '(?:^|[^\\p{L}])(?:' + FEE_PAY_NEG_L + ')[^.!?\\n]{0,24}' + PROVISION_REFUSE_VERB_L + '[^.!?\\n]{0,32}' + PROVISION_TOPIC_L,
  'iu');
const _provisionRefusalAfterRe = new RegExp(
  '(?:^|[^\\p{L}])' + PROVISION_TOPIC_L + '[^.!?\\n]{0,24}(?:' + FEE_PAY_NEG_L + ')[^.!?\\n]{0,16}' + PROVISION_REFUSE_VERB_L,
  'iu');
// A NEGATED complaint is agreement, not resistance: "PROVIZIJATA NE E VISOKA"
// (the commission is NOT high) must never climb the ladder. The span is cut
// out before the complaint arm runs, so a mixed sentence ("ne e visoka, ama
// 50% e mnogu") keeps its genuine complaint instead of being suppressed whole.
const _provisionNegatedComplaintRe = new RegExp(
  '(?:^|[^\\p{L}])(?:' + FEE_PAY_NEG_L + ')[^.!?\\n]{0,12}(?:многу|mnogu|скап\\w*|skap\\w*|висок\\w*|visok\\w*|голем\\w*|golem\\w*|превисок\\w*|previsok\\w*)',
  'iu');

/** True when the client RESISTS the rent commission (its own ladder). An
 *  informational question never fires here — it carries neither a payment
 *  refusal nor a complaint word, so provision.ask / provision.who keep it. */
export const detectProvisionResistance = memoByText(detectProvisionResistanceImpl);
function detectProvisionResistanceImpl(text: string): boolean {
  const t = text.replace(/\n/g, ' ');
  // (c) a demand to drop the commission at all
  if (_provisionDropDemandRe.test(t)) return true;
  // (c2) a refusal whose OBJECT is the commission (either word order)
  if (_provisionRefusalBeforeRe.test(t) || _provisionRefusalAfterRe.test(t)) return true;
  const topic = _provisionTopicRe.test(t);
  // (a) a payment refusal stated about the commission
  if (topic && detectNegatedFeePay(t)) return true;
  // (b) a value complaint on the commission or on the rent tier figure
  const unnegated = t.replace(new RegExp(_provisionNegatedComplaintRe.source, 'giu'), ' ');
  return (topic || _provisionTierRe.test(t)) && _provisionComplaintRe.test(unnegated);
}

// Price ask — the client asks about the property price: "која е цената?",
// "колку чини?", "what is the price?", "KE MU E CENATA?". Latin + Cyrillic.
// "колку е 60.000" (stating a price) is NOT this — only questions.
// "ne ja pamtam cenata" / "не ја памтам цената" — client forgot the price, wants it restated.
/**
 * PRICE FRESHNESS (08:50 protocol): "a dali mu e uste taa cena?", "dali
 * prodaznata cena e nepromeneta?", "cenata dali e taa na oglasot / web
 * stranicata?" — the client asks whether the price ALREADY quoted in the
 * chat is still current. The answer is NEVER a bare amount: the system
 * price is the LAST KNOWN price and owners change terms without telling
 * the agency (owner-relay disclaimer + contact ask). detectPriceAsk
 * matches "mu e uste taa cena" (its mu-e anchor) but NOT the
 * unchanged/valid/ad-source family — this detector widens it and must be
 * consulted BEFORE detectPriceAsk wherever freshness outranks the flat
 * quote. A plain "kolku e cenata?" (no freshness marker) stays a price.ask.
 */
const PRICE_FRESH_KW_RE = /(?:цена|цената|цени|cena|cenata|ceni|price|евра|евро|еуро|eur|цифр\w*|cifr\w*|бројк\w*|brojk\w*|сум[аи](?![\p{L}])|sum[ae](?![\p{L}])|понуд\w*|ponud\w*)/iu;
const PRICE_FRESH_STILL_RE = /(?:уште|сè\s*уште|сеуште|uste|use|still)/iu;
const PRICE_FRESH_UNCHANGED_RE = /(?:непроменет|не\s*е\s*променет|не\s*се\s*менува|nepromenet|ne\s*e\s*promenet|ne\s*se\s*menuva|unchanged|(?<![\p{L}])ista(?:ta)?(?![\p{L}])|истата)/iu;
// Folded via matchesBoth at call time — the regex is written in ONE script
// (hardening sweep: 9/31 freshness phrasings were Latin: "vazi uste", "vazi").
const PRICE_FRESH_VALID_RE = /(?:важи|важечка|валидна|актуелн|vazhi|vazi|vazecka|validna|aktueln|aktualn)/iu;
const PRICE_FRESH_SOURCE_RE = /(?:оглас|веб\s*стран|на\s*сајтот|oglas|web\s*stran|veb\s*stran|on\s*the\s*(?:ad|site)|ads?\b)/iu;
// "mozno e da ima izmeni vo cenata?" — the client PROBES for changes (the
// 08:50 opener). Question-shaped only: a statement like "cenata e
// nepromeneta" belongs to the unchanged family, and "promen" alone would
// collide with unrelated renew/change talk that happens to mention цена.
const PRICE_FRESH_CHANGES_RE = /(?:измен|промен|менув|менит|izmen|promen|menuv|menit|покач|pokac|корекц|korekc)/iu;
const PRICE_FRESH_QUESTION_RE = /(?:\bdali\b|(?<![\p{L}\p{N}])дали(?![\p{L}\p{N}])|\?)/iu;

export function detectPriceFreshness(text: string): boolean {
  if (!PRICE_FRESH_KW_RE.test(text)) return false;
  // "mu e uste taa cena" — the still-current family
  if (PRICE_FRESH_STILL_RE.test(text)) return true;
  // "nepromeneta" / "ne se menuva" / "istata cena"
  if (PRICE_FRESH_UNCHANGED_RE.test(text)) return true;
  // "dali uste vazi cenata" / "cenata validna li e" — folded (both scripts)
  if (matchesBoth(PRICE_FRESH_VALID_RE, text)) return true;
  // "mozno e da ima izmeni vo cenata?" — probing for changes
  if (PRICE_FRESH_QUESTION_RE.test(text) && PRICE_FRESH_CHANGES_RE.test(text)) return true;
  // "cenata dali e taa na oglasot / web stranicata" — question mark + source
  if (PRICE_FRESH_QUESTION_RE.test(text) && PRICE_FRESH_SOURCE_RE.test(text)) return true;
  return false;
}

const PRICE_ASK_RE = /(?:која|колку|кое|која|колку|koe|koja|kolku|what\s+is|ke\s+mu\s+e|e\s+mu\s+e|mu\s+e)[^.!?\n]{0,20}(?:цена|цена|цени|цени|цената|cena|ceni|cenata|price|евра|евро|евра|евро|еуро|eur)|(?:колку|колку|kolku|kolku|колку|cenata|цена|cena|цена|price|евра|evra|евро|евро)[^.!?\n]{0,15}(?:чини|чини|iznesuva|изнесува|е|e|costs?|bi\s+trebalo)|(?<![\p{L}\p{N}])(?:цена|cena|cenata|цени|ceni|price)\s*\?|(?<![\p{L}\p{N}])(?:колку|kolku)\s*\?|(?:не|не|ne|ne)\s+(?:ја|ја|ja|ja|се|се|se|se)\s+(?:памтам|памтам|pamtam|pamtam|сеќавам|секавам|sekavam|запомнам|запомнам|zapomnam|zapomnam)(?:\s+(?:на|на|na|na))?[^.!?\n]{0,10}(?:цената|цената|cenata|cenata|цена|цена|cena|cena)|(?<![\p{L}\p{N}])(?:не\s+ја\s+памтам|не\s+се\s+сеќавам|не\s+се\s+секавам|ne\s+ja\s+pamtam|ne\s+se\s+sekavam)[^.!?\n]{0,10}(?:цена|cenata)/iu;

/** True when the client asks about the property price. */
// Sweep price-ask 24:09 companion classes — kept OUT of the original monster
// regex and OUT of the keyword gate (most carry NO price keyword):
// (1) kolku + give/ask/prodave verb ("kolku baraat za ova?", "Колку ја
// даваат куќата?", "za kolku go prodavaat?"); (2) za kolku + e ("za kolku
// e?", "Za kolku e ponudata?"); (3) kolku pari/koshtuva; (4) the noun-tail
// question "cena za kukaata?" (requires ?); (5) bare opener typo "cna?";
// (6) која/коиа/колко + цена/цифра ("kolko e cenata", "koja cifra e za
// stanot?").
const PRICE_ASK_RE2 = new RegExp(
  '(?:за|za)\\s*(?:колку|колко|kolku|kolko)\\s*(?:[^.!?\\n]{0,16}(?:дава\\p{L}*|дад\\p{L}*|бара\\p{L}*|прода\\p{L}*|dava\\p{L}*|bara\\p{L}*|prodava\\p{L}*)|(?:е|e)\\s*(?:\\?|\\p{L}{2,}))' +
  // kolku + optional clitic/reflexive ("Колку ЈА даваат…?", "Kolku SE bara…?")
  // + the give/ask/prodave/cost/pari class
  // "пар" is the MONEY arm (пари/пара) — it must not swallow "паркинг"
  // ("KOLKU PARKING MESTA IMA?" was read as a price ask and the answer carried
  // the flat's price beside the parking line).
  '|(?:колку|колко|kolku|kolko|кој|koj)\\s*(?:(?:ја|го|ги|ja|go|mu|се|se)\\s*)?(?:пар(?!ки)\\p{L}*|дава\\p{L}*|дад\\p{L}*|бара\\p{L}*|прода\\p{L}*|dava\\p{L}*|bara\\p{L}*|prodava\\p{L}*|кошт\\p{L}*|kosht\\p{L}*|ko\\u0161t\\p{L}*)' +
  '|(?:цен[уаи]|цена|цна|cena|cenua|cna)\\p{L}*\\s*(?:за|на|na)\\s+\\p{L}{2,}\\s*\\?' +
  '|^\\s*(?:цен[уаи]|цена|цна|cena|cenua|cna|цени|ceni)\\p{L}*\\s*\\?' +
  '|(?:која|коиа|koja|koia|кое|koe|колко|kolko|коа|koa|кој|koj)[^.!?\\n]{0,14}(?:цен\\p{L}|cena\\p{L}*|cenua|cna|цифр\\p{L}*|cifr\\p{L}*)' +
  // kolku + future filler + cost verb ("kolku ke koshta ova?")
  '|(?:колку|колко|kolku|kolko)\\s*(?:ќе|ke|ще)?\\s*(?:кошт|kosht|košt)\\p{L}*' +
  // The RENT-PRICE question family (the [22:53] bug): "KOLKU MU E KIRIJA?",
  // "kolku e kirijata", "kakva e kirijata" — a question word + the rent-price
  // noun. "kirija" was in NO price class (and not in the keyword gate), so the
  // question fell through to the exhausted-followup lane and Lina answered a
  // price question with the area-exhausted pitch. A question word is required:
  // bare "kirija e skupa" (market opinion) stays in the exhausted/remark lanes.
  '|(?:колку|колко|kolku|kolko|каква|kakva|колкава|kolkava|која|koja)\\s*(?:му\\s+|mu\\s+|и\\s+)?(?:е\\s+|e\\s+)?кириj\\p{L}*'
  + '|(?:колку|колко|kolku|kolko|каква|kakva|колкава|kolkava|која|koja)\\s*(?:му\\s+|mu\\s+|и\\s+)?(?:е\\s+|e\\s+)?kirij\\p{L}*'
  // The RENTA family (the [14:22] transcript): "KOLKU MU E RENTA?" — same
  // shape as the kirija arms with the renta noun (Latin rent/renta, Cyrillic
  // рента; normalizeMc folds 'renta' → 'рента'). Mandatory question word: the
  // market opinion "rentata e visoka" stays out.
  + '|(?:колку|колко|kolku|kolko|каква|kakva|колкава|kolkava|која|koja)\\s*(?:му\\s+|mu\\s+|и\\s+)?(?:е\\s+|e\\s+)?(?:rent(?:а|a)?|рент[аo]?|рен)(?![\\p{L}\\p{N}])',
  'iu');

// THE DIGIT-EB price ask (the [22:32] capture): "cenata za 44 ?" / "cena za
// Евидентен број 44" — a price question that names the property BY NUMBER.
// The noun-tail arm requires a WORD after за/на, so a digit fell through:
// the message reached the search machinery and Lina answered a price
// question with the typed criteria-miss line ("немам куќа … буџет до
// 170000") although the named house fits the budget. The head word цена/
// cena is what makes the money reading unambiguous; a following currency
// token ("cena za 300 evra" — a budget band) is excluded, and the explicit
// EB noun ("cena za ev broj 44") is always the anchor.
const PRICE_ASK_EB_RE = /(?:цен\p{L}*|cena\p{L}*)\s*(?:за|za|на|na)\s*(?:(?:евидентен\s*бро(?:ј|j)(?:от)?|еvidenten\s*bro(?:j|у)?|ев\.?\s*бро(?:ј|j)|ев\.?\s*бр|\bev\b)\s*)?\d{1,4}\s*(?:[!?.]|$)/iu;

export const detectPriceAsk = memoByText(detectPriceAskImpl);
function detectPriceAskImpl(text: string): boolean {
  // "колку саати работите" matches because 'работите' ends with 'е' —
  // false positive. Require at least one price-related keyword (цена/евра/чини)
  // so the regex only fires for actual price questions.
  if (!/(?:цена|цени|цената|cena|cenata|ceni|price|евра|евро|евра|евро|еуро|eur|чини|chini|iznesuva|изнесува|costs?|bi\s+trebalo)/i.test(text)) {
    return matchesBoth(PRICE_ASK_RE2, text) || extFires('price-ask', text);
  }
  return matchesBoth(PRICE_ASK_RE, text) || matchesBoth(PRICE_ASK_RE2, text)
    || matchesBoth(PRICE_ASK_EB_RE, text) || extFires('price-ask', text);
}

// Scheduling flexibility: the client specifies a preferred day/time window.
const SCHED_FLEX_RE =
  /(?:може\s+ли\s+(?:викенд|сабота|недела|sabota|nedela|weekend|saturday|sunday)|само\s+(?:попладне|утрово|вечер|popladne|napladne|utro|vecher|afternoon|morning|evening)|само\s+претпладне|утро\s+само|afternoon\s+only|morning\s+only|evening\s+only|weekend\s+only)/iu;

// GRAMMAR RULE: [само|може ли|bi sakal] × time-window word, and the reversed
// order (window first, "само/only" after). Covers "samo vo utro moze?",
// "popladne samo", "може викендот?" without enumeration.
const SCHED_FLEX_GRAMMAR_RE = new RegExp(
  '(?:само|само|може\\s+ли|мозе\\s+ли|би\\s+сакал[аи]?)' +
  '(?:\\s+(?:во|во|на|на|околу|околу))*' +
  '\\s*(?:утро|утрово|претпладне|попладне|напладне|вечер|вечерво|викенд|wеекенд|сабота|саботите|недела|недела|утро|претпладне|попладне|вечер|вецер|викенд|сабота)' +
  '|' +
  '(?:утро|утрово|претпладне|попладне|напладне|вечер|вечерво|викенд|wеекенд|сабота|недела|утро|попладне|вечер|вецер|викенд|сабота)' +
  '\\s+(?:само|само|онлy)',
  'iu');

/** True when the client specifies a scheduling window. */
export function detectSchedulingFlex(text: string): boolean {
  return matchesBoth(SCHED_FLEX_RE, text) || matchesBoth(SCHED_FLEX_GRAMMAR_RE, text) || extFires('scheduling-flex', text);
}

// WORKING-HOURS question: "VO NEDELA RABOTITE?", "KOI SAATI RABOTITE",
// "dali rabotite vo sabota?" — a question about the AGENCY's working days,
// NOT a proposed visit slot. Never forward it to the owner; answer from the
// bank first, then continue the scheduling talk.
// Day tokens as STEMS (сабот matches сабота/саботите/саботи; недел matches
// недела/неделите AND понеделник — an hours question about Monday is still an
// hours question). Plus today/tomorrow ("rabotite denes?", "dali rabotite
// utre?"), holidays, working-days plurals.
const WORKDAYS_Q_RE =
  /(?:недел|недеа|ндеа|ндел|ndea|ndel|nedel|сабот|сабт|sabot|sabt|петок|петк|petok|petk|vikend|викенд|празни[кцч]|prazni[ck]|работни|rabotni|денес|denes|утре|utre)/iu;
// NOTE: bare "работа" is deliberately NOT a verb — "после работа" (after
// work) is vague-time. Only question-inflected forms join the class.
// Verb class takes STEMS: работи covers работите/работите ли/rabotitee;
// отворен/отвар covers отворено/отворени/отворена; дежур ("дежурате ли во
// сабота?"); прима/примат ("primate klienti vo nedela?").
const WORKDAYS_VERB_RE = /(?:работи|raboti|работате|rabotate|отворен|отвар|otvoren|otvar|затворен|zatvoren|дежур|dezhur|прима|prima)/iu;
/** Question about the agency's working days/hours. The day-token alone ("
 *  "VO PETOK BI MOZELA POSLE 5") is NOT enough — the scheduling VERB must be
 *  present ("RABOTITE") and no clock may appear (a clock = a slot proposal
 *  or acceptance, "VO SABOTA VO 10 E SUPER"). The question mark is NOT
 *  required: "rabotite vo nedela" without ? is still an hours question —
 *  with the ? guard it fell back to slot capture and reached the owner. */
export function detectWorkdaysQuestion(text: string): boolean {
  if (/(?:во|vo)\s*\d|\d{1,2}[.:]\d{2}/i.test(text)) return false; // a clock = a slot proposal/accept, not a days question
  if (!WORKDAYS_VERB_RE.test(text)) return false;
  return WORKDAYS_Q_RE.test(text);
}

// Escalation polite: the client asks to speak with a manager.
const ESCALATION_RE =
  /(?:сакам\s+(?:да\s+)?(?:разговарам|зборувам|контактирам|пишувам)\s+(?:со|кај)\s+(?:менаџер|управител|шеф|директор)|sakam\s+(?:manager|менаџер|supervisor|управител)|разговара[јите]?\s+со\s+(?:менаџер|управител|директор|шеф)|talk\s+(?:to|with)\s+(?:a\s+)?(?:manager|supervisor|boss|director|owner)|speak\s+(?:to|with)\s+(?:a\s+)?(?:manager|supervisor|boss)|сакам\s+(?:надзор|одговорни|погоре)|не\s+ми\s+е\s+јасно\s+со\s+(?:вас|ти))/iu;

// Escalation grammar: [request verb] × [authority noun] — covers every
// combination without enumerating full phrases.
const ESCALATION_GRAMMAR_RE = new RegExp(
  '(?:сакам|сакам|треба|треба|нека|нека|дали\\s+можам|дали\\s+можам|барам|барам)' +
  '\\s+(?:(?:да|да)\\s+)?((?:разговарам?|разговарај|зборувам?|зборувај|контактирам?|контактирај|јавам?|пишувам?)' +
  '|(?:разговарам?|разговарај|зборувам?|зборувај|контактирам?|контактирај|јавам?|писувам?))?' +
  '(?:\\s+(?:со|со|кај|кај))?\\s*' +
  '(?:менаџер(?:от|[аи])?|менадзер(?:от|[аи])?|шеф(?:от|а)?|шеф(?:от|a)?|управител(?:от|[аи])?|управител(?:от|a)?|директор(?:от|[аи])?|директор(?:от|a)?|раководител(?:от|[аи])?|раководител(?:от|a)?|надзорен?|надзорен?)' +  '|' +
  // Bare imperative: "зборувај со шефот", "razgovarajte so direktorot"
  '(?:разговарајте?|зборувајте?|разговарајте?|зборувајте?)\\s+(?:со|со|кај|кај)\\s+' +
  '(?:менаџер(?:от|[аи])?|менадзер(?:от|[аи])?|шеф(?:от|а)?|шеф(?:от|a)?|управител(?:от|[аи])?|управител(?:от|a)?|директор(?:от|[аи])?|директор(?:от|a)?|раководител(?:от|[аи])?|раководител(?:от|a)?)' +
  '|' +
  '(?:менаџер(?:от|[аи])?|менадзер(?:от|[аи])?|шеф(?:от|а)?|шеф(?:от|a)?|управител(?:от|[аи])?|управител(?:от|a)?|директор(?:от|[аи])?|директор(?:от|a)?|раководител(?:от|[аи])?|раководител(?:от|a)?)' +
  '\\s+(?:нека|нека|треба\\s+да|треба\\s+да)\\s+(?:(?:се|се)\\s+)?(?:јави|јави|контактира|контактира|(?:се|се)\\s+обади|обади)',
  'iu');

/** True when the client asks for a manager / escalation. */
export function detectEscalation(text: string): boolean {
  return matchesBoth(ESCALATION_RE, text) || matchesBoth(ESCALATION_GRAMMAR_RE, text) || extFires('escalation', text);
}
// Documents info: the client asks what documents they need.
const DOCUMENTS_RE =
  /(?:какви\s+документи|кои\s+документи|документи\s+(?:ми\s+требаат|треба\s+да\s+имам|ќе\s+ми\s+требаат)|what\s+(?:doc|paper|form)|need\s+(?:i\s+)?(?:any|some)?\s*(?:doc|paper|form)|што\s+треба\s+за\s+(?:купување|изнајмување)|документација\s+за|документи|документација|(?<![\p{L}])(?:договор|договорот|договорите|(?:какви|кои|тие|овие|ови|два|три|повеќе)\s+договори|договори\s+за\s+(?:купување|изнајмување|продажба))(?![\p{L}])|(?:^|[^\p{L}])doc(?:ument)?s?(?:$|[^\p{L}])|(?:^|[^\p{L}])papers?(?:$|[^\p{L}])|(?:^|[^\p{L}])forms?(?:$|[^\p{L}]))/iu;

/** True when the client asks about required documents. */
export function detectDocumentsAsk(text: string): boolean {
  // A proxy-contact request ("STAPI VO KONTAKT I INFORMIRAJ ME", audit row
  // #47) is NEVER a documents question — structural veto, so no doc-token
  // collision ("договор", "документи" in a longer line) can ever claim it.
  if (detectContactRequest(text)) return false;
  // "договори ми" = "arrange for me" (visit interest) — NOT a documents question.
  // "договор" as a standalone noun = contract (documents context) — allowed.
  // The whole arrange-VERB family is vetoed (see ARRANGE_VERB_RE): «договори
  // тоа е тоа» / «договорено» order the deal, and only a message that also
  // names paperwork explicitly («договори, кои документи ми требаат?») is a
  // documents question.
  if (ARRANGE_VERB_RE.test(text) && !/(?:документ|dokument)/iu.test(text)) return false;
  // "informiraj/informira/informacija" contains "form" — with the old unbounded
  // forms? alternative ANY inform* message looked like a documents question
  // ("STAPI VO KONTAKT I INFORMIRAJ ME" got the documents lecture). Loan words
  // from the inform- stem are NEVER about paperwork.
  if (/(?:inform|информ)/i.test(text)) return false;
  // A NEGATED OR DEFERRED DOCUMENTS MENTION IS NOT A DOCUMENTS ASK (the
  // [22:34] lane sweep): «ne mi treba dokumenti sega» and «dokumentite ke gi
  // gledame podocna» are things a client says WHILE SEARCHING — the documents
  // lecture answered both instead of the funnel. A genuine question keeps the
  // lane («ne treba li da nosam dokumenti?»), so the veto only stands when the
  // message asks nothing. The NEGATION is this lane's own grammar; the
  // search-spec half is the shared row (ADVICE_GATES.DOCUMENTS_ASK).
  if (!hasAskShape(text)
      && (DOCUMENTS_NEGATED_RE.test(text) || DOCUMENTS_NEGATED_RE.test(normalizeMc(text)))) return false;
  if (!adviceLaneAdmits('DOCUMENTS_ASK', text)) return false;
  if (matchesBoth(DOCUMENTS_RE, text)) return true;
  // Typo fallback: “dokumeti”, “документа” — the anchor is long and
  // unambiguous (the договори-ми / inform guards above already ran).
  return fuzzyHasToken(text, ['документи', 'документација']) || extFires('documents', text);
}

// A PLACE PHRASE WITH «БАНКА» (see detectMortgageAsk's veto): a bank branch is
// a landmark like any other, and the preposition is what distinguishes
// «во близина на банка» (geography) from «кредит од банка» (financing).
const BANK_PLACE_RE =
  /(?:(?:во|vo)\s+близин\p{L}*|(?:во|vo)\s+близу|близу|blizu|околу|okolu|кај|kaj|спроти|sproti|наспроти|nasproti|(?:во|vo)\s+реон\p{L}*|(?:во|vo)\s+регион\p{L}*|(?:во|vo)\s+region\p{L}*)\s+(?:на\s+|na\s+|до\s+|do\s+)?банк/iu;

// A NEGATED / DEFERRED documents mention (see detectDocumentsAsk's veto).
const DOCUMENTS_NEGATED_RE =
  /(?<![\p{L}\p{N}])(?:ne|не|bez|без|nemam|немам)\s+(?:mi\s+|ми\s+)?(?:treba\p{L}*|треба\p{L}*|sakam|сакам|se|се)?[^.?!]{0,20}(?:dokument|документ|dogovor|договор)/iu;

// Mortgage / credit info: the client mentions credit/mortgage or asks about financing.
const MORTGAGE_RE =
  /(?:со\s+(?:кредит|банка|loan|mortgage|credit)|купувам\s+со\s+кредит|имам\s+кредит|од\s+банка\s+купувам|банка\s+ми\s+(?:одобри|одобрила|дава)|credit|mortgage|хипотека|hypoteka|купување\s+(?:со|преку)\s+(?:кредит|банка)|can\s+(?:i|we)\s+(?:buy|purchase|finance|get\s+a\s+(?:loan|mortgage|credit))|кредит(?:\s|$)|банка(?:\s|$)|loan(?:\s|$)|mortgage(?:\s|$)|credit(?:\s|$)|банкарски)/iu;

/** True when the client mentions mortgage / credit / bank financing. */
export function detectMortgageAsk(text: string): boolean {
  // A BANK IS ALSO A PLACE (the [22:34] lane sweep): «vo blizina na banka»,
  // «vo reon na banka», «kaj banka» are geography — the nearby/where-is lanes
  // own them, never the financing script. Only the prepositional place shape
  // is vetoed; «kredit od banka» keeps its lane.
  if (matchesBoth(BANK_PLACE_RE, text)) return false;
  // A FINANCING MENTION INSIDE A SEARCH IS A SEARCH (the [22:34] lane sweep):
  // «sakam stan so kredit do 90000 vo aerodrom» wants flats — the generic
  // mortgage script is not an answer to a completed search. Specs + no
  // question means the funnel owns the turn; an actual financing ASK
  // («dali moze so kredit?», «kolku e kamatata?») keeps the lane either way.
  // The place-phrase veto above is THIS lane's grammar; the search-spec half
  // is the shared row (ADVICE_GATES.MORTGAGE_ASK).
  if (!adviceLaneAdmits('MORTGAGE_ASK', text)) return false;
  if (matchesBoth(MORTGAGE_RE, text)) return true;
  // THE INFLECTED FINANCING NOUN IS THE SAME ASK (the 2026-12-04 family
  // probe): «KOLKU E KREDITOT?» — the client asks what the loan costs, and
  // the info lane read «kolku» as the flat's PRICE. The fuzzy token list only
  // knew the bare stem; the definite/inflected forms are the same lane. The
  // bank-place veto and the search-spec gate above still apply.
  if (/(?<![\p{L}])(?:кредит|kredit|хипотек|hipotek)\p{L}*/iu.test(text)) return true;
  // Typo fallback: “kredit”, “hipoteka” slips. Deliberately NO “банка” —
  // the word is a landmark/POI magnet (“банка во близина”) and would
  // misroute nearby-asks into the mortgage script.
  return fuzzyHasToken(text, ['кредит', 'хипотека']) || extFires('mortgage', text);
}

// Location confirmation about the property under discussion — "ZNACI NA
// VODNO E" (21:27), "znaci e vo vodno", "dakle vo karpos, ne?". The client
// draws a conclusion (or asks) about WHERE the discussed property is. This is
// NOT a new search: Lina must confirm or correct against the property's
// actual feed location. Structure: (znaci/dakle/togas/значи/дакле/тогаш or
// question tail) + a feed neighborhood. A bare neighborhood alone is a SEARCH
// (existing behavior) — only the confirmation markers make it a confirmation.
const LOC_CONFIRM_MARKERS_RE =
  /(?:znaci|dakle|togas|taka|deka|значи|дакле|тогаш|така|дека|zgodno|dobro\s*deka)/iu;
// Bare QUESTION forms — "vo vodno li e?", "dali e vo vodno?", "e vo karpos?",
// "na vodno e?" — a question about the discussed property's area, same class
// as the marker form. Built with \p{L} boundaries: JS \b is ASCII-only and
// never matches inside Cyrillic words. Wh-questions (што/каде/колку…) are
// deliberately NOT this class — they carry their own detectors.
const B = '(?<!\\p{L})(?<!\\p{N})';
const E = '(?!\\p{L})(?!\\p{N})';
const LOC_CONFIRM_QUESTION_RE = new RegExp(
  // "na vodno e?" / "vo karpos?" — preposition + area + '?'. THE PREPOSITION
  // MUST OPEN ITS CLAUSE (start of the message, after punctuation, or after a
  // confirmation filler): a preposition ANYWHERE plus a question mark is a
  // location confirm in name only — «KAKVI SE PRAVILATA NA AGENCIJATA?» matched
  // the «на … ?» shape, `fsmRequired` forced the FSM path for a rules question
  // and the CLASSIFIER answered it (DETAILS_PROVIDED, no lane tag) while the
  // fee-rules lane never ran (found by the money mirror, 2026-11-13).
  '(?:^|[.!?,\\n]\\s*|' + B + '(?:znaci|значи|dakle|дакле|togas|togash|тогаш|ustvari|всушност|pa|па|a|а|e|е)' + E + '\\s+)'
  + B + '(?:na|vo|на|во)' + E + '[^.?!\\n]{0,30}\\?'
  // "dali e vo vodno?" — дали + filler + preposition + '?'
  + '|' + B + '(?:dali|дали)' + E + '[^.?!\\n]{0,30}' + B + '(?:vo|na|во|на)' + E + '[^.?!\\n]{0,20}\\?'
  // "vo vodno li e?" — the ли-particle
  + '|' + B + '(?:li|ли)' + E + '\\s*\\?',
  'iu',
);
// Wh-question openers — a message STARTING with one is a content question
// ("sto ima vo blizina?", "kade e?"), never a yes/no area confirmation.
const LOC_CONFIRM_WH_RE = /^\s*(?:sto|shto|што|штo|kade|каде|kolku|колку|kako|како|zosto|зошто|зощо|koj|кој|koja|која|koe|кое)\S*/iu;
// A NAMED AREA AFTER THE PREPOSITION — the mid-sentence confirm form. Built from
// the feed's own neighborhood list so the class is «an area is named», not «a
// preposition appeared».
const KNOWN_AREA_AFTER_PREP_RE = new RegExp(
  B + '(?:во|на)(?![\\p{L}])[^.?!\\n]{0,24}?(?<!\\p{L})(?:'
  + KNOWN_NEIGHBORHOODS.map(n => n.replace(/\s*\(.*\)$/, '')).join('|')
  + ')\\p{L}*',
  'iu',
);

/**
 * True when the message looks like a location CONFIRMATION about the property
 * under discussion ("znaci na vodno e", "znaci e vo vodno ne?", "vo vodno li
 * e?", "dali e vo vodno?") rather than a fresh search. EITHER a confirmation
 * marker (znaci/dakle/togash…) OR a bare question form suffices. The caller
 * still verifies the named area against the actual property location and its
 * own context guards — this only guards the detector class.
 */
export function detectLocationConfirm(text: string): boolean {
  // A RANKING ASK IS NOT A CONFIRMATION (the [04:02] capture): «KAZI MI KOI
  // STANOVI VO AERODROM SE NAJBLISKU DO ZELEZNICKA?» asks WHICH flats in an
  // area are nearest a place — the classifier read the «vo … ?» shape as an
  // area confirmation and answered «Не, станот со ЕБ 77 е во Центар», a
  // correction of a statement nobody made. The nearest lane owns it.
  if (detectNearestOfShown(text)) return false;
  // BUDGET-UP veto (the [25:2x] queue): a bare pricier ask that happens to
  // carry a confirmation marker ("DAJ NESTO POSKAPO TOGAS" — the togas/togash
  // marker) is a SEARCH instruction about money-direction, never an area
  // confirmation about the shown row. Only the MARKER path is vetoed: the
  // question form ("a nesto poskapo vo centar?") keeps its confirm class so
  // fsmRequired still routes the bare ask to the FSM (the discovery-boundary
  // contract).
  if (matchesBoth(LOC_CONFIRM_MARKERS_RE, text)) {
    if (!detectBudgetUpAsk(text)) return true;
  }
  // Wh-questions are a different class ("sto ima vo blizina?" must not be a
  // confirm just because it contains "vo … ?")
  if (LOC_CONFIRM_WH_RE.test(text)) return false;
  if (matchesBoth(LOC_CONFIRM_QUESTION_RE, text)) return true;
  // THE AREA REQUIREMENT (mid-sentence): «a nesto poskapo vo centar?» belongs to
  // the confirm/FSM class because it names a REAL AREA after the preposition,
  // while «KAKVI SE PRAVILATA NA AGENCIJATA?» names an institution — a plain
  // content question the fee-rules lane must own. Before this arm the bare
  // «preposition … ?» shape made the agency question look like an area confirm
  // (fsmRequired forced the FSM, the classifier answered, no lane tag).
  return matchesBoth(KNOWN_AREA_AFTER_PREP_RE, normalizeMc(text));
}

/** Marker-form check for callers distinguishing the two sub-classes. */
export function isLocationConfirmMarker(text: string): boolean {
  return matchesBoth(LOC_CONFIRM_MARKERS_RE, text);
}

// POI-CONFIRM — the 22:59 push-back ("da ne e vo skopjanka ?"). The client
// tests a NAMED PLACE (a mall, a market — map POI, NOT a neighborhood)
// against the property under discussion. Grammar-based, both scripts:
//   yes/no scaffold — leading "da", "dali", negated "ne e", the "li" particle,
//   a znaci/togas marker, or a trailing "?"
//   + preposition (vo/na/kaj) + the place candidate.
// The extracted candidate is resolved against the OFFLINE MAP by the caller;
// no map hit → this detector abstains (neighborhood confirms keep using
// detectLocationConfirm, so today's behavior is untouched).
const POI_CONFIRM_PREP_RE = new RegExp(
  B + '(?:vo|во|na|на|kaj|кај|in)' + E + '\\s*'
  + "([\\p{L}\\p{N}][\\p{L}\\p{N}'\\- ]{1,60})",
  'iu',
);
const POI_CONFIRM_TAIL_WORDS = new Set(['li', 'ли', 'e', 'е', 'toj', 'тој', 'taa', 'таа', 'toa', 'тоа',
  'stanot', 'станот', 'kukata', 'куќата', 'objektot', 'објектот', 'se', 'се', 'naogja', 'наоѓа']);

/** True when the message is a yes/no question about WHERE the discussed
 *  property is — the POI-confirm class ("da ne e vo skopjanka ?"). */
/** A place named as a NEW SEARCH LOCATION — «a neshto kaj X?», «sto ima kaj
 *  X», «a kaj X?». The shape is the confirm's (a place after vo/na/kaj), but the
 *  frame is a SEARCH request: the client wants the SAME kind of flat at another
 *  place, not an answer about the property on the table.
 *
 *  The [18:51] capture: «A NESTO KAJ DIMITAR MILADINOV SKOLOTO ?» arrived right
 *  after a serve, matched isPoiConfirmQuestion on the trailing «?» alone, and the
 *  confirm lane answered «Не, тоа е на 2,1 километри од … на ООУ „Димитар
 *  Миладинов“» — the distance of an unrelated landmark from the flat, when the
 *  client had asked to search around the school.
 *
 *  A copula frame («da ne e vo X», «dali e kaj X») is a confirm and stays one;
 *  the search frames below carry a quantity/verb word and never do.
 */
const PLACE_SEARCH_FRAME_RE = new RegExp(
  // «(a) neshto (drugo) kaj|vo|okolu|blizina na|do X»
  '(?:^|[\\s,;.!])(?:a\\s+)?(?:nesto|neshto|нешто|ne[sš]to)(?:\\s+(?:drugo|друго))?'
  + '[^.?!\\n]{0,12}(?:kaj|кај|vo|во|okolu|околу|blizina|близина|do|до)(?![\\p{L}\\p{N}])'
  // …but «vo TOJ del na gradot» is a deictic, not a place («STO IMATE VO TOJ
  // DEL NA GRADOT?» is an availability probe, not a pivot).
  + '(?!\\s*(?:toj|тој|taa|таа|toa|тоа|ovoj|овој|ovaa|оваа|ova|ова|del|дел|grad|град)(?![\\p{L}\\p{N}]))'
  // «sto ima(te)/imas kaj|vo|okolu X»
  + '|(?:^|[\\s,;.!])(?:a\\s+)?(?:sto|што)\\s+(?:ima|има|imate|имате|imas|имаш)\\s+'
  + '(?:kaj|кај|vo|во|okolu|околу|blizina|близина)(?![\\p{L}\\p{N}])'
  + '(?!\\s*(?:toj|тој|taa|таа|toa|тоа|ovoj|овој|ovaa|оваа|ova|ова|del|дел|grad|град)(?![\\p{L}\\p{N}]))'
  // bare «(a) kaj X» — no copula, no pronoun tail («kaj vas» stays grammar)
  + '|(?:^|[\\s,;.!])(?:a\\s+)?(?:kaj|кај)\\s+'
  + '(?!(?:e|е|se|се|vas|вас|mene|мене|nas|нас|imas|имаш|ima|има|gi|ги|go|го)(?![\\p{L}\\p{N}]))[\\p{L}]',
  'iu',
);

/** True when the message asks for the same search at a DIFFERENT place (see
 *  PLACE_SEARCH_FRAME_RE). The place itself is verified by the caller. */
export function isPlaceSearchPivot(text: string): boolean {
  // A каде-question is a where-is about a place, never a search pivot.
  if (matchesBoth(/(?:каде|кде|kade|gde)/iu, text)) return false;
  // A COPULA FRAME is a confirm, even when it opens with «kaj»: «dali e kaj
  // Skopjanka?» / «da ne e vo Karpos?» ask ABOUT the flat, they do not move the
  // search. Only the frame-word check is needed — the place stays the caller's.
  if (matchesBoth(/^\s*(?:dali|дали)(?![\p{L}\p{N}])/iu, text)) return false;
  if (matchesBoth(/^\s*(?:da|да)(?![\p{L}\p{N}])[^.?!\n]{0,40}(?:\bne\b|(?<![\p{L}\p{N}])не(?![\p{L}\p{N}]))[^.?!\n]{0,10}(?:\be\b|(?<![\p{L}\p{N}])е(?![\p{L}\p{N}]))/iu, text)) return false;
  if (matchesBoth(/(?<![\p{L}\p{N}])(?:li|ли)\s*(?:e|е)?\s*\?/iu, text)) return false;
  // The bare «kaj X» arm must not claim a CONFIRM that merely uses «kaj»:
  // «znaci e kaj skopjanka», «e kaj skopjanka?» — a copula right before the
  // preposition makes it a statement about the flat, not a new search.
  if (matchesBoth(/(?:^|[\s,;.!])(?:e|е|se|се|li|ли|znaci|значи|dali|дали)\s+(?:kaj|кај)\s/iu, text)) return false;
  return matchesBoth(PLACE_SEARCH_FRAME_RE, text)
    || PLACE_SEARCH_FRAME_RE.test(normalizeMc(text));
}

function isPoiConfirmQuestionImpl(text: string): boolean {
  // A PRICE CORRECTION/NEGOTIATION ASK IS NOT A PLACE CONFIRM (the 22:10
  // class): «DALI E VOZMOZNA KOREKCIJA NA CENATA ?» ends with «?» and carries
  // «NA CENATA», which the place extractor read as a candidate. The
  // negotiate lane owns price corrections and must get the turn.
  if (detectNegotiate(text)) return false;
  // A PROPERTY-STATE QUESTION IS NOT A PLACE QUESTION (the [08:55] capture):
  // «ОВОЈ НА ВОДНО СЛОБОДЕН Е ?» names the flat by its area and asks whether it
  // is free — and this lane, which claims any message with a place word and a
  // trailing «?», answered «Точно, Станот со Евидентен број 79 се наоѓа на
  // Водно» twice: a location sentence for a question about availability, so the
  // client never got the ack, the owner check or the fee. An availability
  // adjective beside a flat is the STATE lane's traffic — exactly like
  // isFeeTraffic standing the place lanes down on money. Genuine place asks
  // («da ne e vo karpos ?», «овај кај Црногорска амбасада е?») carry no
  // availability word and keep their answer.
  if (detectAvailabilityAsk(text)) return false;
  // A REQUEST TO DESCRIBE THE FLAT IS NOT A PLACE QUESTION (the [05:05]
  // capture): «ЌЕ МОЖЕ ЛИ ОПИС НА КУЌАВА ?» — the «НА КУЌАВА» is the flat, not a
  // place, so this lane claimed the trailing «?», built the candidate «КУЌАВА»
  // and answered «Не, тоа е на 3,1 километри од Михаил Чаков 9/А2» — a distance
  // from a landmark nobody named, about a place nobody asked. The describe lane
  // owns these asks, exactly like the availability lane owns its own.
  if (detectDescribeAsk(text)) return false;
  // A FACET QUESTION IS NOT A PLACE CONFIRM (the 2026-12-04 full-suite finds):
  // «NA KOJ SPRAT E?» (which floor) and «GARSONJERAVA KAJ SE NAOGJA TOCNO?»
  // (where is it) end with «?» and carry na/kaj, so the trailing-? arm claimed
  // them and the candidate «KOJ SPRAT» / «SE NAOGJA TOCNO» was looked up as a
  // place — the batch-place lane answered «ниту една не е во KOJ SPRAT». The
  // floor and where-is lanes own those questions.
  if (matchesBoth(/(?<![\p{L}\p{N}])(?:koj|кој|koja|која|koe|кое)\s+(?:sprat|спрат|kat|кат)(?![\p{L}\p{N}])/iu, text)) return false;
  if (matchesBoth(/(?<![\p{L}\p{N}])(?:kaj|кај)\s+(?:se|се)\s+(?:naogja|наоѓа|naogj|наоѓ)(?![\p{L}\p{N}])/iu, text)) return false;
  // A PLACE NAMED AS A NEW SEARCH LOCATION is not a confirm — the trailing «?»
  // alone used to claim it (see isPlaceSearchPivot).
  if (isPlaceSearchPivot(text)) return false;
  // A REQUEST TO SEE THE FLAT IS THE VISIT LANE (the [10:00] capture): «ЌЕ МОЖЕ
  // ДА ГО ВИДАМ ВО ЖИВО ?» ends with «?», so this lane claimed it, extracted
  // the candidate «ЖИВО», and the map's typo pass bound «животна средина» — the
  // client who asked for a viewing was told «Не, тоа е на 1,0 километри од
  // Министерство за животна средина». A viewing request belongs to the visit
  // protocol (fee → contact → term), exactly like the availability and describe
  // asks above own their own turns.
  if (detectVisitInterest(text)) return false;
  // A DISTANCE QUESTION IS A MEASUREMENT, NOT A CONFIRM (the [12:28] capture):
  // «НА КОЛКАВО РАСТОЈАНИЕ Е ОД ГРАДИНКАВА ?» ends with «?» and carries a
  // place word, so this lane claimed it — and since the destination («од
  // ГРАДИНКАВА») is a bare class noun no map name search can find, the lane
  // extracted a candidate out of the QUESTION ITSELF («КОЛКАВО РАСТОЈАНИЕ Е
  // ОД»), the map's fuzzy pass bound that to the Holocaust memorial centre, and
  // the client was told «Не, тоа е на 1,6 километри од Меморијален центар на
  // холокаустот…» — an unrelated place, on a question about distance. The
  // distance lane owns every measurement ask (it is the only lane that answers
  // with a MEASURED number), exactly like the availability/describe/visit
  // lanes above own theirs.
  if (isDistanceQuestion(text)) return false;
  // Wh-openers are a DIFFERENT family ("kade e skopjanka?", "koga moze da se
  // vidi?") — their own detectors own them, the trailing '?' alone must not
  // claim them. The opener guard is start-anchored; a каде-verb ANYWHERE in
  // the message ("ovoj 76 kade se naogja ?" — the 12:33 class) also makes it
  // a content question, never a yes/no confirm, so the trailing-?' rule must
  // not claim it either.
  if (LOC_CONFIRM_WH_RE.test(text)) return false;
  if (matchesBoth(/(?<![\p{L}\p{N}])(?:kade|каде)(?![\p{L}\p{N}])/iu, text)) return false;
  // A REQUEST FOR STOCK IS NOT A YES/NO ABOUT THE CARD (the [02:16] sibling,
  // found by the first-message sweep): «SAKAM DA IZNAJMAM STAN VO BUNJAKOVEC ?»
  // was claimed by the trailing «?» alone, and with the blank serve's cards on
  // the table the confirm lane answered «Да, директно до Буњаковец … Точната
  // адреса се открива на денот на посетата» — an address confirmation for a
  // message that asked for a flat at that place. A WANT-VERB + a property TYPE
  // is a search; the confirmation family (copula «e / ne e», «dali e kaj X»)
  // keeps every real confirm question.
  if (detectPropertyTypeWord(text)
    && /(?:^|[\s,;.!])(?:sakam|сакам|baram|барам|treba|треба|iznajmuvam|изнајмувам|kupuvam|купувам|iznajmam|изнајмам|izdavam|издавам)(?![\p{L}])/iu.test(text)) {
    return false;
  }
  if (/\?\s*$/.test(text)) return true;
  if (matchesBoth(LOC_CONFIRM_MARKERS_RE, text)) return true;
  // The yes/no «ли/li» particle and English «is it in X / can I get the
  // location» confirmation frames without a trailing question mark (spaced
  // or fused, either script).
  if (/(?<![\p{L}\p{N}])(?:ли|li)(?![\p{L}\p{N}])/iu.test(text)) return true;
  if (/(?:^|[.?!]\s*)(?:is|are)\s+(?:it|this|that|the\s+(?:flat|property|apartment|house))\s+in(?![\p{L}])/iu.test(text)) return true;
  if (/(?:^|[.?!]\s*)(?:can|could|may)\s+i\s+(?:get|have|see)\s+(?:the\s+)?(?:location|address)(?![\p{L}])/iu.test(text)) return true;
  const compactRaw = normalizeMc(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  if (/ли(?:е|може|локаци)/u.test(compactRaw)) return true;
  const compactEngQ = text.toLowerCase().replace(/[^a-z0-9]+/gu, '');
  if (/(?:isitin|isitat|aretheyin|aretheyat|isthe(?:flat|property|apartment|house)in)/u.test(compactEngQ)) return true;
  if (/(?:caniget|canihave|canisee|canyougiveme)(?:the)?(?:location|address)/u.test(compactEngQ)) return true;
  // Leading "da" + copula/negation scaffold ("da ne e vo …", "da e kaj …").
  // The copula/negation must be its OWN TOKEN in both scripts: the bare
  // Cyrillic «е» used to match inside a word — «DA SE SAKAM» folds to «ДА СЕ
  // САКАМ» and the «е» inside «СЕ» read as the copula, so a plain «I want it»
  // was classified as a location confirm, ran the POI-confirm lane and
  // re-anchored the chat on the last-presented flat (the pick → fee follow-up
  // capture).
  if (matchesBoth(/^\s*(?:da|да)(?![\p{L}\p{N}])[^.?!\n]{0,40}(?:\be\b|\bne\b|(?<![\p{L}\p{N}])е(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])не(?![\p{L}\p{N}]))/iu, text)) return true;
  // "dali e/kaj/vo …", "ne e vo …", "… li e?"
  if (matchesBoth(/(?<![\p{L}\p{N}])(?:dali|дали)(?![\p{L}\p{N}])/iu, text)) return true;
  if (matchesBoth(/^\s*(?:ne\b|не)\s+(?:e\b|е)/iu, text)) return true;
  if (matchesBoth(/(?<![\p{L}\p{N}])(?:li|ли)\s*(?:e|е)?\s*\?/iu, text)) return true;
  return false;
}

// WHERE-THE-LANDMARK-IS — the [12:48] transcript: "KADE TI E TOA 26 JULI TC ?"
// asks WHERE a place Lina herself named is located. The client echoed a
// landmark out of her own reply ("1,3 километри од Kipper Market - ТЦ 26
// Јули"); the bare 26 then matched inferPropertyId and Lina answered
// "не можам да го најдам 26 во нашата евиденција" — treating a shopping-mall
// question as an Евидентен-број lookup. Grammar: a каде/kade opener or the
// где-family ("каде ти е тоа X", "kade e toa X", "kade se naogja X") + a
// place candidate. The PLACE (not the property) is the topic — the number
// inside it is part of its NAME ("ТЦ 26 Јули", "Булевар 26 Јули"), and
// каде-questions never bind EBs.
const WHERE_LANDMARK_RE =
  /(?<![\p{L}\p{N}])(?:каде|кде|kade|gde)(?![\p{L}\p{N}])[^.?!\n]{0,40}(?![\p{L}\p{N}])(?:тоа|тој|таа|toa|toj|taa|тоa)?[^.?!\n]{0,40}(?<![\p{L}\p{N}])(?:во|во|vo|во|na|на|kaj|кај)?/iu;

/** A where/каде word or a REAL proximity anchor (близина/близу/околу/наспроти/
 *  спроти/тука). Deliberately EXCLUDES адрес/локациј (which hasProximityAnchor
 *  includes): those are the exact-address TOPIC nouns, not location anchors —
 *  an exact demand ("TOCNATA ULICA I BROJ AKO MOZE?") carries no where-word
 *  and must ride the EXACT ladder (turn 1 nearby, turn 2 the day-of-visit
 *  protocol), never landmark rotation. Used by the EXACT gate to decide when
 *  a message defers to the WHERE_IS lane. */
export function hasWhereWord(text: string): boolean {
  if (matchesBoth(/(?:каде|кде|kade|gde|where)/iu, text)) return true;
  return /(?:во\s+бли[зж]ин|бли[зж]у|околу|околин|наспроти|сспроти|спроти|тука)/iu.test(normalizeMc(text));
}

/** True when the client asks WHERE a named PLACE is ("kade ti e toa 26 juli
 *  tc ?", "kade e skopjanka?"). These are landmark questions — the number in
 *  the text belongs to the place name, never to the Евидентен-број intake. */
export function isWhereLandmarkQuestion(text: string): boolean {
  text = foldKnownTypos(text);
  // FEE-TRAFFIC STAND-DOWN — the mirror of detectWhereIs' veto: "KADE PISE
  // DEKA SE PLATKA ZA POSETA" is a fee challenge that merely opens with каде,
  // and it must never be resolved as a place (nor carry its number into the
  // Евидентен-број intake — the classifier gates on THIS predicate).
  if (isFeeTraffic(text)) return false;
  // Must ask about a place, not about the PROPERTY on the table: the каде
  // + property-family ("kade mu e lokacijata?", "каде се наоѓа станот") has
  // its own WHERE_IS lane with the property as topic. Landmark questions
  // name the place — usually after "тоа/toa" ("каде ти е ТОА 26 Јули ТЦ").
  // «кај» is a where-word only in a where-is frame (кај е / кај се наоѓа /
  // kaj e …); the locative «кај Капитол» in a property request is a place
  // anchor, not a landmark question. «каде/где/where» stay broad where-words.
  const hasWhereQuestion = matchesBoth(/(?:каде|кде|kade|gde|where)/iu, text)
    || matchesBoth(/(?:кај|kaj)\s*(?:е|e|се|se|наоѓа|наога|naogja|naoga|is|located)/iu, text);
  if (!hasWhereQuestion) return false;
  // A possessive about the discussed property ("kade mu e lokacijata",
  // "kade mu e adresata") is the property's where-is, not a landmark probe.
  if (matchesBoth(/(?:каде|kade|кај|kaj|where)[^.?!\n]{0,30}(?:му|mu|нејзе|nejze)[^.?!\n]{0,30}(?:локаци|адрес|lokaci|adres|наоѓ|naog)/iu, text)) return false;
  // "каде се наоѓа станот/куќата/имотот…" — a property-noun tail means the
  // PROPERTY is the topic (its own WHERE_IS lane); "kade se naogja 26 juli
  // tc" carries a PLACE name and stays a landmark question.
  if (matchesBoth(/(?:каде|kade|кај|kaj|where)[^.?!\n]{0,40}(?:стан(?:от|ов)?|куќ(?:ата)|куќа|имот(?:от)?|imot(?:ot)?|garsonjer\p{L}*|гарсоњер\p{L}*|локал(?:от)?|lokal(?:ot)?|апартамент\p{L}*|dvosoben|trosoben|двособен|трособен|apartment|flat|house|property|studio)/iu, text)) return false;
  // A DEICTIC («овој / оваа / ова / ово / овие») IS THE PROPERTY ON THE TABLE,
  // not a landmark name (the 12:33 «KADE SE NAOGJA OVOJ KAJ CRNOGORSKA AMBASADA?»
  // capture): the where-is lane binds the property by its descriptor (EB 63)
  // and answers its landmark; reading the demonstrative as part of the place
  // sent the turn to the unknown-landmark clarification.
  if (matchesBoth(/(?:каде|кде|kade|gde|кај|kaj|where)[^.?!\n]{0,40}(?<![\p{L}])(?:овој|оваа|ова|ово|овие|ovoj|ovaa|ova|ovo|ovie)(?![\p{L}])/iu, text)) return false;
  // A bare EB probe ("kade e 26?", "KADE SE NAOGJA 999 ?") stays the
  // property lane — a bare number after каде (with or without the copula /
  // «се наоѓа») is the client asking about THAT property, never a landmark
  // named «999». The old guard missed the «се наоѓа» shape and the unknown
  // EB was answered as an unknown PLACE (the P0 location safe-fail). Clitics
  // between the where-word and the verb («kade vi se naogja 76», «каде му е
  // 76») are part of the question, and the verb family is inflected
  // («se naogjaa» — the phase-13 live capture).
  if (matchesBoth(/(?:каде|кде|kade|gde|кај|kaj|where)\s*(?:(?:ти|ti|ви|vi|му|mu|ми|mi|не|ne|ни|ni)\s*)?(?:се|se)?\s*(?:е|e|is)?\s*(?:наоѓа\p{L}*|наога\p{L}*|наодзи|naogja\p{L}*|naoga\p{L}*|naodzja|located)?\s*\d{1,5}\s*[.?!]?\s*$/iu, text)) return false;
  return true;
}

/** The place candidate in a where-the-landmark-is question: the text after
 *  the demonstrative ("каде ти е тоа X" → X), else after the каде-cluster.
 *  Returns undefined when no place-looking tail exists. */
export function extractWhereLandmarkPlace(text: string): string | undefined {
  text = foldKnownTypos(text);
  if (!isWhereLandmarkQuestion(text)) return undefined;
  // After the demonstrative "тоа/toa" ("KADE TI E TOA 26 JULI TC" → "26 JULI TC")
  const dem = matchesBothCapture(/(?:каде|кде|kade|gde|кај|kaj|where)[^.?!\n]{0,40}?(?:тоа|toa|тој|toj|таа|taa|that|this)\s+([^.?!\n]{2,60})/iu, text);
  let place: string | undefined = dem?.trim().replace(/[.?!,:;]+$/u, '').trim();
  if (!place) {
    // "kade e skopjanka" / "kade se naogja 26 juli tc" — the каде + copula/
    // naogja cluster is SKIPPED (never captured), the place follows it.
    const m = matchesBothCapture(/(?:каде|кде|kade|gde|кај|kaj|where)\s*(?:ти|ti)?\s*(?:се|se)?\s*(?:е|e|is)?\s*(?:наоѓа|наога|наодзи|naogja|naoga|naodzja|located)?\s*([\p{L}\p{N}][\p{L}\p{N}'\- ]{1,60})/iu, text);
    place = m?.trim().replace(/[.?!,:;]+$/u, '').trim();
  }
  if (!place) return undefined;
  // A FILLER, A PREDICATE OR A LOCATIVE PHRASE IS NOT A PLACE NAME (the
  // 2026-11-15 day replay). Three shapes kept reaching the map as landmarks:
  //   • the adverb «точно» — «kade tocno se naogja?» bound «tocno» and the lane
  //     answered a where-is as a landmark miss;
  //   • the VERB — «KAZI MI TOCNO KADE SE NAOGJA ?» backtracked the optional
  //     «наоѓа» group and captured «NAOGJA» itself as the place name;
  //   • a locative phrase — «ovoj 57 kade se naogja vo strog centar ?» names
  //     WHERE the flat is, so the topic stays the flat (the WHERE_IS lane).
  // All three are read as «no place named», which is the truth.
  if (WHERE_LANDMARK_TAIL_REJECT_RE.test(place)) return undefined;
  // Drop trailing scaffold words
  let words = place.split(/\s+/);
  while (words.length > 1
    && POI_CONFIRM_TAIL_WORDS.has((words[words.length - 1] ?? '').toLowerCase())) {
      words = words.slice(0, -1);
  }
  place = words.join(' ');
  // «КАДЕ ИМА?» ends in a verb, not a place — the same guard as the area lane.
  if (PLACE_TAIL_PREDICATE_RE.test(place)) return undefined;
  return place.length >= 3 ? place : undefined;
}

/** „ВО КОЈА НАСЕЛБА Е <place>?“ — the client asks for the NEIGHBOURHOOD of a
 *  place (not its distance, not a property). The [17:26] capture asked exactly
 *  this about ТЦ Лептокарија and no lane owned the shape, so the funnel answered
 *  with the PROPERTY's landmark: «се наоѓа во близина на Општина Бутел» — a
 *  different district, 2 km away. The question is about the PLACE, so it needs
 *  its own recogniser. */
/** The word a question's tail makes when it is a PREDICATE, not a place name.
 *  «ВО КОЈА НАСЕЛБА ИМА?» and «КАДЕ ИМА?» end in a verb; the old extractors
 *  handed that verb to the map as a landmark (the [19:46] capture bound «ИМА»
 *  to «Image Plus» and answered a two-bedroom request with a quarter of town). */
const PLACE_TAIL_PREDICATE_RE =
  /^(?:има|имал|имала|имаме|имате|имаат|ima|imal|imala|imame|imate|imaat|нема|немате|nema|nemate|може|можам|можете|moze|mozam|mozete|морам|moram|би|bi|да|da|ќе|ke|ли|li|е|e|се|se|и|i|а|a|или|ili|знам|znam)(?![\p{L}\p{N}])/iu;

/** A where-landmark tail that is NOT a place name — see extractWhereLandmarkPlace.
 *  Three families: the adverb «точно» (it modifies the QUESTION), the
 *  наоѓа/naogja predicate, and a locative opener (во/на/кај/до/близу…), which
 *  turns the tail into the place the FLAT stands in rather than the place asked
 *  about. */
const WHERE_LANDMARK_TAIL_REJECT_RE =
  /^(?:точно|tocno|tacno|поточно|potocno|potochno|наоѓа|naogja|наога|naoga|се\s+наоѓа|se\s+naogja|се\s+наога|se\s+naoga|во|vo|на|na|кај|kaj|до|do|близу|blizu|близина|blizina|околу|okolu|спроти|sproti|наспроти|nasproti|за|za|дали|dali|што|sto|кој|koj|како|kako|зошто|zosto)(?![\p{L}\p{N}])/iu;

/** «ВО КОЈА НАСЕЛБА ИМА?» — WHICH neighbourhood holds what the client asked
 *  for. After «нема двособни до 300 евра месечно во Центар» this is the client
 *  accepting another quarter, so the funnel owes him the pair plus the names
 *  of the neighbourhoods that DO have it — never a landmark's geography. */
export function detectWhichAreaHas(text: string): boolean {
  if (isFeeTraffic(text)) return false;
  return matchesBoth(WHICH_AREA_HAS_RE, text) || matchesBoth(WHICH_AREA_HAS_REV_RE, text)
    || matchesBoth(WHERE_HAS_RE, text);
}

// THE SAME PROBE, TYPED SHORT (the V16K11 06:31 turn): «a kade ima?» — the
// exhausted line had just offered «во друга населба», and the client asked the
// follow-up the [19:46] capture already owns in its long form «А ВО КОЈА
// НАСЕЛБА ИМА?». Only the long shape matched, so the short one fell through and
// the funnel repeated its dead end. Grammar, both scripts:
//   optional «а/a» + каде/где/кај + има/имате (+ ли)
//   + an optional STOCK tail (уште/нешто/опции/станови/куќи…), end-anchored.
// The end anchor is the guard: «каде има паркинг?», «каде има аптека?» name
// something else and stay out of the stock lane.
const WHERE_HAS_RE =
  /(?:^|(?<=[\s,.;:!?]))(?:а|a)?\s*(?:каде|kade|где|gde|кај|kaj)\s*(?:има|ima)(?:\s*(?:ли|li))?(?:\s+(?:уште|uste|нешто|nesto|опции|opcii|станови|stanovi|станови?|куќи|kuki|стан|stan|куќа|kuka|гарсоњери|garsonjeri))?\s*[?.!]*$/iu;

const WHICH_AREA_HAS_RE =
  /(?<![\p{L}\p{N}])(?:во|vo)\s+(?:која|кои|кој|koja|koi|koj)\s+(?:населба|населби|naselba|naselbi|дел|делови|del|delovi|реон|reoni)\s*,?\s*(?:има|имате|има\s+ли|ima|imate|ima\s+li)(?![\p{L}\p{N}])/iu;

const WHICH_AREA_HAS_REV_RE =
  /(?<![\p{L}\p{N}])(?:има|имате|има\s+ли|ima|imate|ima\s+li)\s+(?:во|vo)\s+(?:која|кои|koja|koi)\s+(?:населба|населби|naselba|naselbi)(?![\p{L}\p{N}])/iu;

export function isAreaOfPlaceQuestion(text: string): boolean {
  if (isFeeTraffic(text)) return false;
  // AN AVAILABILITY ASK IS NOT A PLACE ASK (the [19:46] capture): the client
  // asks which neighbourhood has the STOCK, and the which-area lane serves it.
  // Reading it as geography is what bound the verb «има» as a place name.
  if (detectWhichAreaHas(text)) return false;
  // MARKET COMPARISON, not geography: «во која населба се најевтини становите»
  // asks about PRICES per neighbourhood and is owned by the aggregate lane.
  // Reading it as a place question made the map answer «го немам тоа место».
  if (/најевтин|најефтин|најскап|просечн|просек|средн[ао]\s+цена|цени?\s+на|najevtin|najeftin|najskap|prosecn|prosek|average|cena\s+na|ceni\s+na/iu.test(text)) return false;
  return AREA_OF_PLACE_RE.test(text);
}

const AREA_OF_PLACE_RE =
  /(?:во|vo)\s+(?:која|koja)\s+(?:населба|naselba)\s*(?:(?:е|e)\s*)?(?:(?:се|se)\s+(?:наоѓа|naogja|наога|naoga))?\s*([\p{L}\p{N}][\p{L}\p{N}'\- ]{1,60})/iu;

/** The place whose neighbourhood is asked for: the tail after «во која населба
 *  е/се наоѓа». Pronouns and property nouns are NOT a place — the client is
 *  pointing at the flat on the table there, which the where-is lane owns. */
export function extractAreaOfPlaceQuestion(text: string): string | undefined {
  if (!isAreaOfPlaceQuestion(text)) return undefined;
  const m = matchesBothCapture(AREA_OF_PLACE_RE, text);
  let place = m?.trim().replace(/[.?!,:;]+$/u, '').replace(/^(?:se|се)\s+/iu, '').trim();
  if (!place) return undefined;
  const words = place.split(/\s+/);
  while (words.length > 1
    && POI_CONFIRM_TAIL_WORDS.has((words[words.length - 1] ?? '').toLowerCase())) {
    words.pop();
  }
  const tail = words.join(' ');
  // The PROPERTY on the table is not a place: «во која населба е станот (што
  // го гледавме)», «…е тоа», or an Евидентен број belongs to the where-is /
  // property lanes, which know the discussed flat. Only a real place name
  // reaches the map.
  if (/^(?:тоа|toa|тој|toj|таа|taa|тоа\s+место|toa\s+mesto|станот|stanot|станот\s+што|stanot\s+sto|куќата|kukjata|имотот|imotot|недвижноста|nedviznosta)\b/iu.test(tail)) {
    return undefined;
  }
  if (/^(?:ev|eb|ев|еб)\s*(?:br|бр|broj|број)?\.?\s*\d{1,3}\b/iu.test(tail)) return undefined;
  // A PREDICATE IS NOT A PLACE (see PLACE_TAIL_PREDICATE_RE): the tail of «во
  // која населба има?» is the verb itself.
  if (PLACE_TAIL_PREDICATE_RE.test(tail)) return undefined;
  return tail.length >= 3 ? tail : undefined;
}

/** A BARE "that place means nothing to me" line — no place name repeated.
 *  "NE ZNAM TOA", "не ми е јасно", "ne mi e poznato" after a landmark reply
 *  still means the client cannot picture the location. */
const LANDMARK_UNKNOWN_CUE_RE =
  /(?:^|[^\p{L}])(?:ne\s+znam|не\s+знам|ne\s+go\s+znam|не\s+го\s+знам|ne\s+mi\s+e\s+jasno|не\s+ми\s+е\s+јасно|ne\s+mi\s+e\s+poznato|не\s+ми\s+е\s+познато)(?![\p{L}])/iu;

/** Whether the client's message NAMES the landmark itself ("sto e toa reptil",
 *  "kade ima reptil tamu"). Existence is separate from the unknown-shape: a
 *  bare ignorance cue with no anchor ("pa ne znam") answering an unrelated
 *  pend — a fee ask — must never rotate the ladder (the [22:27] TUI), so the
 *  callers that allow a bare cue gate it on their own landmark-line context. */
export function mentionsLandmark(text: string, landmark: string): boolean {
  if (!landmark) return false;
  const n = normalizeMc(text).toLowerCase();
  const name = normalizeMc(landmark).toLowerCase();
  const nameWords = name.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 4);
  const toks = n.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return nameWords.some(w => toks.includes(w));
}

/** The client does not recognise the landmark Lina just named, so the ladder
 *  owes them the NEXT one: "kade ima reptil tamu?", "ne znam kade e reptil",
 *  "sto e toa reptil". Mentioning a DIFFERENT place never qualifies — a
 *  genuine "kade e skopjanka" keeps its own where-the-landmark lane. */
export function detectUnknownLandmark(text: string, lastLandmark?: string): boolean {
  if (!lastLandmark) return false;
  // Same stand-downs as the where-the-landmark lane: fee/price/address asks are
  // their own traffic, and rotating on them would bury the real answer.
  if (isFeeTraffic(text) || detectPriceAsk(text) || detectExactAddressAsk(text)) return false;
  const n = normalizeMc(text).toLowerCase();
  // „DALI IMA STAN VO BLIZINA NA REPTIL?“ is a SEARCH around a known anchor,
  // not a client who cannot picture it — a property noun after "има" keeps the
  // request lane. Only a where/what ask about the anchor itself rotates.
  if (/(?:има|ima)\s+(?:стан|куќ|kul|kukj|garso|гарсо|lokal|локал|plac|плац)/iu.test(n)) return false;
  const mentioned = mentionsLandmark(text, lastLandmark);
  if (mentioned) {
    // It names the last landmark — only a where/what/ignorance shape counts;
    // a bare repeat ("reptil") is not an ask and must not burn a rung.
    // normalizeMc transliterates letter-by-letter, so "sto" becomes "сто"
    // (not "што") — both spellings must be accepted on the normalized text.
    return /(?:каде|kade|кај|kaj|што|сто|sto|кое|koe|има|ima|не\s+знам|ne\s+znam|не\s+ми\s+е\s+јасно|ne\s+mi\s+e\s+jasno)/iu.test(n);
  }
  return LANDMARK_UNKNOWN_CUE_RE.test(n);
}

// ── DISTANCE TO A NAMED PLACE ─────────────────────────────────────────────────
// „KOLKU IMA OD STANOT DO BUNJAKOVEC TRGOVSKI?“ ([22:25]) — the client asks how
// FAR the property on the table is from a place they can name. Nothing claimed
// this: it is not a каде question (the WHERE_LANDMARK lane), and the classifier
// saw „STANOT“ and routed PROPERTY_ID_REQUESTED, so the reply was a property
// card instead of a distance. A distance ask needs its own lane and its own
// detector pair: the PLACE (after „do/до“) plus the distance cue.

/** Distance-vs-price guard: „kolku e stanot“ / „kolku chini“ is a PRICE ask,
 *  never a distance. The cue list below is deliberately narrow (далеку /
 *  оддалечено / метри / минути / пешки) so an ordinary „kolku“ never lands
 *  here. */
export function isDistanceQuestion(text: string): boolean {
  if (detectBudget(text)) return false;
  // STRUCTURAL ENGLISH + FUSED SPACING ARM: «how far is Vip Posta», «what is
  // the distance from X», «howfarisVipPosta», «колкуедалекуодВиппошта»,
  // «наколкаворастојаниееодВиппошта». A distance noun or how-far frame is
  // enough; otherwise the boundary-bound word arms below miss fused messages.
  const compactEng = text.toLowerCase().replace(/[^a-z]+/gu, '');
  if (/(?:^|[^a-z])(?:how\s*far|what\s+is\s+the\s+distance|distance\s+(?:from|to))(?=[^a-z]|$)|^howfar|^whatisthedistance|distancefrom/iu.test(text)
    || /(?:howfar|whatisthedistance|distancefrom)/u.test(compactEng)) return true;
  const compactD = compactFold(text);
  if (/расто[јj]ание/u.test(compactD)
    || /(?:колку|колкаво|како).{0,4}(?:е)?далеку/u.test(compactD)
    || /(?:далиеблиск|еблизу|еблиско)/u.test(compactD)) return true;
  // NOTE: `\b` is ASCII-word-based in Node 18 and never matches around a
  // Cyrillic letter — every boundary below is therefore written as an explicit
  // whitespace/edge class, or dropped where the surrounding words already
  // constrain the match.
  const W = '(?:^|[\\s,.;:!?„“"(])';
  const E = '(?:[\\s,.;:!?„“")]|$)';
  // A STATED RADIUS IS A SEARCH CONSTRAINT, NOT A MEASUREMENT (the [18:28]
  // capture): «DAJ MI STANOVI DO PARTIZANSKA DO 2KM RASTOJANIE» carries the
  // distance NOUN «растојание», so this function said «measurement» and the
  // turn answered «Булевар Партизански Одреди се наоѓа на околу 790 метри од
  // ЕБ 52» instead of the flats inside 2 km — the client had to ask three more
  // times and never got them. «до N km» filters the SEARCH; the noun only
  // names the unit. A message with its own interrogative or distance adjective
  // («КОЛКУ СЕ ОДДАЛЕЧЕНИ ДО 2KM?», «дали е блиску») is still a measurement.
  if (detectStatedRadiusM(text) !== undefined
    && !new RegExp(`${W}(?:kolku|колку)${E}`, 'iu').test(text)
    && !/(?:razdalec|раздалеч|oddalec|оддалеч|daleku|далеку|dalecn|далечн|distanc|дистанц|blisk|блиск|blizu|близу|близ|блис)/iu.test(text)) return false;
  // „kolku ima/e od X do Y“ / „КОЛКУ ИМА ОД X ДО Y“ — the transcript's
  // phrasing. BOTH prepositions must be present; a lone „од“ is a statement.
  if (matchesBoth(new RegExp(`${W}(?:kolku|колку)${E}[^.?!\\n]{0,30}${W}(?:od|од)${E}[^.?!\\n]{0,40}${W}(?:do|до)${E}`, 'iu'), text)) return true;
  // Explicit distance words, with or without „kolku“.
  // „RASTOJANIE“ ([16:11]: „NA KOLKAVO RASTOJANIE E STANOT OD LJUBEN LAPE?“)
  // is the NOUN for distance — the most literal way a client asks, and it was
  // missing from the cue list, so the question fell through to the where-is
  // rotation and was answered with the NEXT landmark instead of a measurement.
  // «KOLKU SE RAZDALECENI OD KATOLICKA ?» (the 2026-11-13 [02:51] capture):
  // the client asked how far the two дukjan offers are from the cathedral, and
  // the cue list knew «оддалечени» but not «раздалечени» — so the distance lane
  // never fired, the turn was routed INFO_ASK and the reply quoted the РЕНТ of
  // one property. Every spelling of the same adjective answers the same
  // question: раздалечен/раздалечени, razdalecen/razdaleceni, dalecen/dalecni.
  // AN EXPLICIT DISTANCE WORD OUTRANKS THE PRICE-ASK GUARD (the operator's
  // 2026-11-13 [02:51] capture): «KOLKU SE RAZDALECENI OD KATOLICKA ?» is read
  // as a PRICE ask by the «kolku se …» shape, so the guard at the top of this
  // function vetoed the distance lane and the turn answered a rent. A message
  // that names distance (далеку / раздалечени / оддалечено / растојание) is a
  // measurement request whatever else it looks like; only the AMBIGUOUS arms
  // below (a bare «kolku…» + a unit) keep deferring to the price reader.
  // «ДАЛИ Е БЛИСКО ДО ЛИСКА?» ([19:41], the 2026-11-30 queue item B): CLOSENESS
  // is the same measurement asked from the other side. The cue list knew every
  // word for FAR (далеку/оддалечено/раздалечени) and no word for CLOSE, so the
  // client's own phrasing — «дали е близок/блиску/близу до X» — fell out of the
  // lane and was answered as a where-is (or by the funnel).
  // …BUT THE SUPERLATIVE IS A RANKING, NOT A MEASUREMENT: «KOJ E NAJBLISKU DO
  // KAFICOT?» asks WHICH of the shown flats is nearest, and that question owns
  // the NEAREST_OF_SHOWN lane. The negative lookahead keeps «најблиску» out.
  // A closeness word alone is a LOCATOR. «во Аеродром и близу Три Бисери?»
  // names a search anchor; its «?» must not route it to the distance lane.
  // Closeness is a measurement only beside an asking word («дали е блиску»,
  // «колку е близу до X»).
  const closenessWord = matchesBoth(new RegExp(`${W}(?![nн][aа][jј])(?:bli[sz]\\p{L}*|бли[сз]\\p{L}*)`, 'iu'), text);
  const explicitDistance = matchesBoth(new RegExp(`${W}(?:daleku|далеку|oddalec\\p{L}*|оддалеч\\p{L}*|razdalec\\p{L}*|раздалеч\\p{L}*|dalecn\\p{L}*|далечн\\p{L}*|dalecina|далечина|rastojan\\p{L}*|растојан\\p{L}*|distanc\\p{L}*|дистанц\\p{L}*)`, 'iu'), text)
    || (closenessWord && matchesBoth(new RegExp(`${W}(?:kolku|колку|kolkavo|колкаво|kako|како|dali|дали)${E}`, 'iu'), text));
  if (!explicitDistance && (detectPriceAsk(text) || detectBudget(text))) return false;
  // A DISTANCE NOUN IS THE ONLY CUE THAT MAKES «… ДО X» A MEASUREMENT BY
  // ITSELF (the 2026-12-05 sweep). The place-bound fallback below exists for
  // «RASTOJANIE NA 75 DO ZELEZNICKA STANICA» — the NOUN frames the request.
  // A CLOSENESS word is a LOCATOR, not a question: «БЛИЗУ ДО ЛЕПТОКАРИЈА» is
  // the client answering «во кој дел од градот?», and reading it here sent the
  // [10:14] discovery answer to the distance lane's «прво ми треба станот»
  // reply instead of the funnel. Only the literal distance nouns qualify;
  // «дали е блиску/далеку до X?» still returns true through the question arm
  // above, so the measurement lane loses no genuine ask.
  const distanceNoun = matchesBoth(new RegExp(`${W}(?:rastojan\\p{L}*|растојан\\p{L}*|dalecin\\p{L}*|далечин\\p{L}*|distanc\\p{L}*|дистанц\\p{L}*)`, 'iu'), text);
  if (explicitDistance) {
    // …but only as a QUESTION. A bare „da ne e daleku“ („it isn't far, is
    // it?“) is a statement and keeps its own lane — so the cue is a question
    // mark, a „kolku/kolkavo“, or an explicit „dali/дали“, never a bare copula.
    // …AND an explicit ASKING verb counts as the question (the [04:04]
    // capture): «RASTOJANIE NA 75 DO ZELEZNICKA STANICA PRASAV» has no «?»
    // and no kolku/dali, so the distance lane never saw it and the turn was
    // answered as an AVAILABILITY question («Би требало да е сеуште
    // достапен») — a non-answer to a measurement he was asking for.
    if (text.includes('?')
      || matchesBoth(new RegExp(`${W}(?:kolku|колку|kolkavo|колкаво|dali|дали|prasam|prasav|прашам|прашав|прашање|pitanje|ask)${E}`, 'iu'), text)) return true;
    // A DISTANCE NOUN BOUND TO A PLACE is a request even with the verb dropped
    // («RASTOJANIE NA 75 DO ZELEZNICKA STANICA»): a mere remark about distance
    // carries no place to measure to, so the place phrase is the discriminator
    // — not a question mark the client did not type. Checked with a LOCAL
    // regex on purpose: calling extractDistancePlace here recursed (it asks
    // this function whether the message is a distance question).
    return distanceNoun
      && /(?<![\p{L}])(?:od|do|од|до)(?![\p{L}])\s+[\p{L}][\p{L}.'’ -]{2,40}/iu.test(text);
  }
  // „kolku minuti / metri“ — the unit IS the distance ask. THE SEPARATOR IS
  // ONE SEPARATOR: the old pattern ended `kolku${E}` and then required `${W}`
  // before the unit, so BOTH had to consume the same space and only a
  // zero-gap message could match — «NAA KOLKU METRI E 69 DO RAMPA ?» ([01:27])
  // was answered with a property card while «NA KOLKAVO RASTOJANIE …» worked.
  // The gap is inside one class now, and the unit keeps its own boundary.
  // THE UNIT IS INFLECTED (the [04:46] capture): «48 NA KOLKU METRA E DO SITI
  // MOL?» is the plural/genitive «метра» — the list knew only «metri/метри» and
  // the message fell out of this lane entirely, so the POI-confirm arm answered
  // it with a different place's distance. metar/metra/metri and their Cyrillic
  // spellings are one family.
  if (matchesBoth(new RegExp(`${W}(?:kolku|колку)${E}[^.?!\\n]{0,20}(?<![\\p{L}])(?:minut\\p{L}*|минут\\p{L}*|met(?:ar|ra|ri|rov|rovi)|мет(?:ар|ра|ри|ров|рови)|km|км)(?![\\p{L}])`, 'iu'), text)) return true;
  // „…peske?“ / „walking?“ — a walking ask is a distance ask when it asks at all.
  if (matchesBoth(new RegExp(`${W}(?:peske|пешке|peshki|пешки|walk(?:ing)?)${E}`, 'iu'), text)
    && (text.includes('?') || matchesBoth(/(?:kolku|колку)/iu, text))) return true;
  return false;
}

/** The place a distance question measures TO:
 *    „… DO BUNJAKOVEC TRGOVSKI?“ → „BUNJAKOVEC TRGOVSKI“   (destination)
 *    „… e stanot OD LJUBEN LAPE?“ → „LJUBEN LAPE“         (origin landmark)
 *  The destination wins when both are present („od X do Y“). Undefined when
 *  the tail is a number/quantity („do 250 evra“, „od 60 m2“) — that „do/od“ is
 *  a CAP, not a place — and when the FROM-tail names the PROPERTY itself
 *  („kolku e daleku OD STANOT?“ has no landmark in it at all). */
export function extractDistancePlace(text: string): string | undefined {
  if (!isDistanceQuestion(text)) return undefined;
  return readDistancePlace(text);
}

/** The place read WITHOUT the distance-question gate — used per clause by
 *  `extractDistancePlaces`, where the conjunction has already established that
 *  the whole message is a distance ask and a clause («КОЛКУ ОД ЗЕБРА?») carries
 *  only the second destination. */
function readDistancePlace(text: string): string | undefined {
  // The last „do/до“ wins: „od stanot do …“ has one; „do 300 evra do centar“
  // (a cap followed by a place) must resolve the PLACE.
  // THE ASKING VERB IS NOT PART OF THE PLACE (the [04:04] capture):
  // «RASTOJANIE NA 75 DO ZELEZNICKA STANICA PRASAV» captured «ZELEZNICKA
  // STANICA PRASAV» — the tail runs to the end of the sentence, so the verb he
  // used to ask became part of the place name and the map lookup had to fuzz a
  // string nobody typed. Asked verbs are dropped from the tail.
  // …AND NEITHER IS A TRAILING EB FRAME (the 2026-11-16 gate): «NA KOLKAVO
  // RASTOJANIE DO ZELEZNICKA E 75 ?» captured «ZELEZNICKA E 75» — the copula
  // and the Евидентен број the client NAMED rode into the place name, so the
  // map looked up a street nobody typed AND the anchor read (inferPropertyId on
  // the words outside the place) saw an empty message, which made the whole
  // lane unanchored. A tail that opens with a copula or an EB marker and closes
  // with a 1–3 digit number is the client naming the FLAT, never the address.
  const trimAsk = (s: string | undefined): string | undefined => {
    if (!s) return s;
    const cut = s
      .replace(/(?<![\p{L}])(?:prasam|prasav|prasame|prasaj|прашам|прашав|прашаме|прашај|pitanje|прашање|ask(?:ing)?)(?![\p{L}])\s*$/iu, '')
      .replace(/(?<![\p{L}\p{N}])(?:e|е|ev|eb|ев|еб)\.?\s*(?:(?:br|бр|broj|број)\.?\s*)?\d{1,3}(?![\p{N}])[?.!]*\s*$/iu, '')
      .trim();
    return cut || s;
  };
  // BOTH ARMS USE THE SUBJECT STOP LIST (the [20:29] capture). «КОЛКУ ИМА ОД
  // ГРАДСКА ДО НЕГО ?» — «до него» is the FLAT under discussion, and the DO
  // tail was read as a place: the fuzzy lookup turned the pronoun into «Ernst &
  // Young» and the client was told a consultancy was 980 m from the flat. With
  // the stop list on the destination arm too, the rejected tail falls through
  // to the FROM arm, which holds the only real place in the sentence.
  const dest = trimAsk(scanDistanceTail(text, PLACE_TO_RE, DISTANCE_SUBJECT_WORDS));
  if (dest !== undefined) return dest;
  // FROM-form ([16:11]): the property is the SUBJECT, the landmark follows
  // „од“. A property noun there („od stanot“) is the subject, not a place.
  const from = trimAsk(scanDistanceTail(text, PLACE_FROM_RE, DISTANCE_SUBJECT_WORDS));
  if (from !== undefined) return from;
  // ENGLISH / FUSED STRUCTURAL FALLBACK: «how far is Vip Posta», «what is the
  // distance from Vip Posta», «howfarisVipPosta», «колкуедалекуодВиппошта»,
  // «наколкаворастојаниееодВиппошта». The destination tail is returned as the
  // client wrote it (the map handles script/spacing through its compact pass).
  // FUSED FIRST: the spaced arm's `distance` alternative otherwise matches
  // INSIDE «whatisthedistancefromVipPosta» and returns the leftover glue.
  const fusedEng = String(text).match(/(?:howfaris(?:it)?(?:from)?|whatisthedistance(?:is)?(?:it)?(?:from)?|distance(?:from)?)([A-Za-z][A-Za-z\-]{1,60})\s*[?.!]*$/u);
  if (fusedEng?.[1]) return trimAsk(fusedEng[1].replace(/[.?!,:;]+$/u, ''));
  const eng = String(text)
    .match(/(?<![A-Za-z])(?:how\s*far(?:\s+is)?(?![A-Za-z])|what\s+is\s+the\s+distance(?![A-Za-z])|distance(?![A-Za-z]))\s*(?:is\s+)?(?:it\s+)?(?:from\s+|to\s+)?([\p{L}][\p{L}\p{N}'’\- ]{1,60})\s*[?.!]*$/iu);
  if (eng?.[1]) {
    const p = eng[1].trim().replace(/[.?!,:;]+$/u, '').trim();
    if (p && !DISTANCE_SUBJECT_WORDS.has(p.toLowerCase())) return trimAsk(p);
  }
  const fusedCyr = String(text).match(/(?:од|od)([\p{L}][\p{L}\p{N}'’\-]{1,60})\s*[?.!]*$/iu);
  if (fusedCyr?.[1]) {
    const p = fusedCyr[1].trim().replace(/[.?!,:;]+$/u, '').trim();
    if (p && !DISTANCE_SUBJECT_WORDS.has(p.toLowerCase()) && !/^\d/u.test(p)) return trimAsk(p);
  }
  return undefined;
}

/** «ИМАВТЕ НЕШТО КАЈ ЦРНОГОРСКА АМБАСАДА?» — a first message that names a PLACE
 *  and asks whether we have ANYTHING there. It carries no category word, so
 *  `detectPropertyDescription` never fires, and the discovery «купување или
 *  издавање?» would be the answer to a place the bank can read.
 *  ONE DEFINITION, TWO READERS (the 2026-11-15 replay): the executor's
 *  remembered-property block reads it, and the router must predict that block
 *  from the same predicate — otherwise a cold place offer (`FALLTHROUGH`) and a
 *  landmark-anchored recall («имавте една гарсоњера кај …», predicted
 *  SEEN_LISTING_RECALL while the description lane served it) disagree about
 *  which lane the turn belongs to. */
export function detectPlaceOfferAsk(text: string): boolean {
  return extractPoiWishCandidates(text, { withCriteria: true }).length > 0
    && /(?<![\p{L}\p{N}])(?:nesto|нешто)(?![\p{L}\p{N}])/iu.test(text)
    && /(?<![\p{L}\p{N}])(?:imate|imavte|imase|ima\s+li|имате|имавте|имаше|има\s+ли)(?![\p{L}\p{N}])/iu.test(text);
}

/** Does the RECALL carry its own specs — a price, a room count, a surface?
 *  The remembered-property block stands down for it («IMAVTE EDNA MALA
 *  GARSONJERA KAJ CRNOGORSKA AMBASADA , OKOLU 30 000 EVRA BESE» already
 *  answers the questions the guided search would ask), and the router must
 *  read the SAME fact when it decides which of the two lanes owns the turn.
 *  One definition, two readers (the 2026-11-15 replay). */
export function recallCarriesFigure(text: string): boolean {
  const slots = extractSlots(text);
  return slots.budget !== undefined || slots.bedrooms !== undefined
    || slots.bedroomsMin !== undefined || slots.bedroomsMax !== undefined
    || slots.sqm !== undefined;
}

/** EVERY place a distance question names (the owner's 2026-11-11 brief):
 *  «КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД БЕВЕРЛИ ХИЛС А КОЛКУ ОД ЗЕБРА?» carries TWO
 *  destinations, and the single-place extractor answered only the first — the
 *  second landmark was silently dropped. The message is split at its
 *  conjunctions (а/и/and) and each clause is read with the SAME extractor the
 *  single-place lane uses, so every spelling/abbreviation rule applies
 *  unchanged. Deduplicated, in the client's order (the first place leads). */
export function extractDistancePlaces(text: string): string[] {
  if (!isDistanceQuestion(text)) return [];
  const clauses = text.split(/(?<![\p{L}])(?:а|a|и|i|and|as well as)(?![\p{L}])/iu).filter(c => c.trim());
  const out: string[] = [];
  const push = (p?: string): void => {
    const s = (p ?? '').trim();
    if (!s) return;
    const key = s.toLowerCase().replace(/\s+/g, ' ');
    if (!out.some(x => x.toLowerCase().replace(/\s+/g, ' ') === key)) out.push(s);
  };
  if (clauses.length > 1) {
    for (const c of clauses) push(readDistancePlace(c));
  }
  // The whole message still speaks: a clause split that loses a place (a
  // conjunction inside a name, «Градска … А …») falls back to the one-place read.
  if (out.length === 0) push(extractDistancePlace(text));
  return out;
}

/** „КОЈ Е НАЈБЛИСКУ ДО KAFICOT?“ / „KOJ OD OVIE E NAJBLIZU DO BROZ KAFE?“ —
 *  a COMPARISON between the properties already on the table, not a where-is ask
 *  and not a distance nag. It carries an interrogative (кој/која/кое) AND the
 *  superlative next to a copula or a preposition: „најблизу е“, „најблиску до“,
 *  „најблизок од“. A shop hunt („која е најблизата аптека?“) has no copula or
 *  preposition after the superlative and never fires.
 *
 *  WHY IT EXISTS (the [22:03] capture): after three flats near Броз кафе were
 *  offered, «KOJ E NAJBLISKU DO KAFICOT ?» fell into the LOCATION_NAG lane (its
 *  «блиску до» arm matched INSIDE «najblisku») and was answered with the last
 *  flat's nearby landmark — „Тоа се наоѓа во близина на УДГС Здравко Цветковски“
 *  — a landmark nobody had asked about, for a flat the client had not chosen. */
/** The place in a BARE distance follow-up — «A DO LEPTOKARIJA ?» after a
 *  measurement (the [04:46] capture).
 *
 *  The first sentence carries the cue («NA KOLKU METRA E DO SITI MOL?»); the
 *  second one is only the destination, so `isDistanceQuestion` is false for it
 *  and the flat's card was re-served instead of the second measurement. The
 *  caller gates this on having JUST measured something, so ordinary «a do …»
 *  traffic (a cap, a day) is untouched. A digit tail is a cap, never a place. */
export function extractBareDistancePlace(text: string): string | undefined {
  const m = text.match(/^\s*(?:a|а|i|и|paks?|пак|сега|sega)?\s*(?:do|до|od|од)\s+([\p{L}][\p{L}.'’ -]{1,40}?)\s*\??\s*$/iu);
  if (!m) return undefined;
  const place = m[1].trim();
  return /^\d/u.test(place) ? undefined : place;
}

export function detectNearestOfShown(text: string): boolean {
  // «KOI STANOVI …» is the PLURAL which-ask and was missing (the [04:02]
  // capture): without «koi/кои» the ranking lane never fired on the exact
  // sentence the client used, and the location-confirm lane took the turn.
  const ASKS_WHICH_RE = /(?<![\p{L}\p{N}])(?:кој|koj|кои|koi|која|koja|кое|koe)(?![\p{L}\p{N}])/iu;
  // The stem is «најбли-/najbli-» and NOT «најблиз»: the comparative comes in
  // two consonants („najbli-Z-u e“ and „najbli-S-ku do“ — the client wrote the
  // second), and a stem that pins the z misses half of them.
  const SUPERLATIVE_RE = /(?:најбли|najbli)\p{L}*(?:\s*(?:е|e|до|do|од|od|кон|kon))(?![\p{L}\p{N}])/iu;
  return ASKS_WHICH_RE.test(text) && SUPERLATIVE_RE.test(text);
}

/** Does the distance question speak about SEVERAL flats, or about ONE?
 *
 *  THE [09:48] CAPTURE: the client had just asked «KOLKU DOAGJA PO KVADRAT
 *  CENATA NA 91 ?» — 91 was HIS subject — and then «NA KOLKAVO RASTOJANIE E OD
 *  ZELEZNICKA STANICA ?», singular. The batch arm answered BOTH flats' numbers
 *  (91 and 74) and stamped the nearest of them onto the slots, so the flat he
 *  was discussing lost its anchor. The owner's rule: a SINGULAR ask is answered
 *  for the flat under discussion; the PLURAL form («NA KOLKAVO RASTOJANIE SE DO
 *  ЕКОНОМСКОТО ?», «KOLKU SE OD …», «dvata/ovie/stanovite») is the comparison
 *  and keeps the per-row batch answer.
 *
 *  Only the PLURAL evidence is probed here: with no plural marker the ask is
 *  read as being about one flat, and the caller answers the one on the table. */
export function distanceAskIsPlural(text: string): boolean {
  const W = '(?:^|[\\s,.;:!?„“"(])';
  const E = '(?:[\\s,.;:!?„“")]|$)';
  // The plural COPULA right after the distance noun: «… RASTOJANIE SE DO …».
  // (The singular «… RASTOJANIE E OD …» is the same frame — this is the whole
  // discrimination, so the copula is read where it belongs, not anywhere.)
  if (matchesBoth(new RegExp(`${W}(?:rastojan\\p{L}*|растојан\\p{L}*|dalecin\\p{L}*|далечин\\p{L}*|distanc\\p{L}*|дистанц\\p{L}*)${E}\\s*(?:se|се)${E}`, 'iu'), text)) return true;
  // An explicit plural SUBJECT.
  if (matchesBoth(new RegExp(`${W}(?:dvata|dvete|двата|двете|ovie|овие|tie|тие|site|сите|stanovite|становите|stanovive|становиве|neizvnostite|неизвесностите)${E}`, 'iu'), text)) return true;
  // THE PLURAL ADJECTIVE IS THE PLURAL SUBJECT (the operator's 2026-11-13
  // [02:51] capture): «KOLKU SE RAZDALECENI OD KATOLICKA ?» asks about BOTH
  // served offers — «раздалечени» is the plural of «раздалечен», exactly like
  // «оддалечени», and the singular arm answered only the last card (and the
  // client got one rent number in the field). The singular «колку е далеку»
  // keeps its own lane; only the -и ending is read as plural.
  if (matchesBoth(new RegExp(`${W}(?:oddaleceni|оддалечени|razdaleceni|раздалечени|udaleceni|удалечени|dalecni|далечни)${E}`, 'iu'), text)) return true;
  // «KOLKU SE OD …» — how far ARE THEY (the plural frame with the verb dropped).
  return matchesBoth(new RegExp(`${W}(?:kolku|колку)\\s+(?:se|се)\\s+(?:od|од|do|до)${E}`, 'iu'), text);
}

/** «OVA BESE BLISKU» ([20:17]) — a DEICTIC closeness remark about the batch
 *  just served: «this one was close», «оваа беше блиску», «ovie se blisku».
 *  There is no interrogative and no place in it: the referent is the flats on
 *  the table and the place is the hunt's own anchor, so the answer is the ONE
 *  nearest of the offered rows and its measured distance from that anchor.
 *
 *  WHY IT EXISTS: three flats near Броз Кафе had just been listed, the client
 *  pointed back at them with «OVA BESE BLISKU», and the funnel answered with
 *  the recall ask («во која населба е, колку квадрати има и по која цена
 *  беше?») — as if he were describing a listing from another agency.
 *
 *  All three classes are required: a deictic, a proximity word (with the
 *  comparative forms — «поблиску», «најблиску»), and NO interrogative. A
 *  «koja e najblisku do …» ask stays with detectNearestOfShown, which ranks
 *  EVERY row instead of naming one. */
export function detectCloseRemarkToBatch(text: string): boolean {
  const DEICTIC_RE = /(?<![\p{L}\p{N}])(?:ova|ovaa|ovoj|ovie|ovaа|ова|оваа|овој|овие)(?![\p{L}\p{N}])/iu;
  const PROXIMITY_RE = /(?:najbli|најбли|pobli|побли|blisku|блиску|blizu|близу|blizin|близин)/iu;
  const ASKS_WHICH_RE = /(?<![\p{L}\p{N}])(?:koj|koja|koe|koi|dali|which|кој|која|кое|кои|дали)(?![\p{L}\p{N}])/iu;
  const forms = [text, normalizeMc(text)];
  return forms.some(f => DEICTIC_RE.test(f) && PROXIMITY_RE.test(f) && !ASKS_WHICH_RE.test(f));
}

/** «KOI VI SE USLOVITE ZA IZNAJMUVANJE ?» ([20:40]) — the client asks for the
 *  TERMS OF RENTING, not for the viewing fee. We already own that answer
 *  (provision.ask.rent: the 50% / one-full-rent commission tiers, the owner's
 *  first rent + deposit, the one-year minimum); the turn only needs the
 *  REROUTE — it used to land in the fee-disclosure lane and hear «300 денари»
 *  twice in a row.
 *
 *  Grammar, not phrases: a CONDITIONS word (услов-/uslov-, both scripts and all
 *  inflections) AND a RENT word (изнајм-/najam/закуп/kirija/renta/rent). Both
 *  are required — «кои Ви се условите?» alone has no market (the deposit or the
 *  commission could be meant), and it keeps its own lane.
 *
 *  It vetoes itself on fee RESISTANCE/WHY traffic: «условите за изнајмување се
 *  премногу» is a complaint for the ladder, never an information ask. */
export function detectRentTermsAsk(text: string): boolean {
  const flat = text.replace(/\n/g, ' ');
  const TERMS_RE = /(?<![\p{L}\p{N}])(?:uslov|услов)/iu;
  const RENT_RE = /(?:iznajm|изнајм|najam|наем|zakup|закуп|kirij|кириј|renta|рента|rent)/iu;
  if (!TERMS_RE.test(flat) || !RENT_RE.test(flat)) return false;
  if (detectFeeWhy(flat) || detectFeeComplaint(flat)) return false;
  if (detectProvisionResistance(flat)) return false;
  return true;
}

// The preposition slots. Both capture the place tail in the client's own
// script; the matchAll clone keeps no lastIndex state between calls.
/** THE CLIENT'S OWN RADIUS (the [18:28] capture: «ДАЈ МИ СТАНОВИ ДО ПАРТИЗАНСКА
 *  ДО 2KM РАСТОЈАНИЕ», «СИТЕ ШТО СЕ ДО 2KM ОД ПАРТИЗАНСКА»). The ring asked
 *  «до 1 km» whatever the client said, so a client who asked for 2 km got the
 *  one-kilometre paragraph again and again. Only a DISTANCE is read here:
 *  «до N km» / «N km растојание» (and the Cyrillic unit). A bare «N km» with
 *  no within-word is NOT a radius («на 2 km од…» is a measured fact, and
 *  «подалеку од 1km» means FURTHER than). Returns metres, bounded to a
 *  credible city radius; undefined when the text states none. */
export function detectStatedRadiusM(text: string): number | undefined {
  const num = '(\\d{1,2}(?:[.,]\\d{1,2})?)';
  const unit = '(?:km|км|kilometri|километри|kilometar|километар)';
  const within = new RegExp(`(?:^|[\\s,;(])(?:do|до)\\s*${num}\\s*${unit}(?!\\p{L})`, 'iu');
  const distance = new RegExp(`${num}\\s*${unit}\\s*(?:rastojanie|растојание|radius|радиус)`, 'iu');
  const m = text.match(within) ?? text.match(distance);
  if (!m) return undefined;
  const km = parseFloat(m[1]!.replace(',', '.'));
  if (!Number.isFinite(km) || km < 0.1 || km > 20) return undefined;
  return Math.round(km * 1000);
}

const PLACE_TO_RE = /(?:^|[\s,;])(?:do|до)\s+([\p{L}][\p{L}\p{N}'’\- ]{1,60})/giu;
const PLACE_FROM_RE = /(?:^|[\s,;])(?:od|од)\s+([\p{L}][\p{L}\p{N}'’\- ]{1,60})/giu;

/** Words that name the PROPERTY under discussion, never a landmark. „kolku e
 *  daleku od stanot?“ asks for a distance to NOTHING — it must fall through
 *  instead of measuring to a place called „stanot“. */
const DISTANCE_SUBJECT_WORDS = new Set([
  'stan', 'stanot', 'stanovi', 'stanovite', 'стан', 'станот', 'станови', 'становите',
  'kukja', 'kukjata', 'куќа', 'куќата',
  'zgrada', 'zgradata', 'зграда', 'зградата',
  'objekt', 'objektot', 'објект', 'објектот',
  'imot', 'imotot', 'имотот',
  'mesto', 'mestoto', 'место', 'местото',
  'nego', 'nea', 'него', 'неа', 'mene', 'мене', 'tebe', 'тебе', 'nas', 'нас', 'vas', 'вас',
  // The GENITIVE/PLURAL forms a client actually types («ДО СТАНОВ», «ДО
  // СТАНОВИТЕ») and the possessive pronouns («ДО НЕГОВИОТ СТАН» is still the
  // flat). A bare stem would swallow the accusative already listed, so every
  // surface form is spelled out — the same rule as the lexicon stems.
  'stanov', 'станов', 'stanovite', 'становите', 'stanovive', 'становиве',
  'negoviot', 'неговиот', 'negovata', 'неговата', 'negovite', 'неговите',
  'negovo', 'негово', 'nivniot', 'нивниот', 'nivnata', 'нивната', 'nivnite', 'нивните',
]);

/** Walk a preposition's tails from the LAST one backwards and return the first
 *  acceptable place. RAW text first (the client's own script is what the geo
 *  layer prefers), the normalized Cyrillic form only as the fallback — so a
 *  Latin typing is never silently rewritten into Cyrillic before the map sees
 *  it. */
function scanDistanceTail(text: string, re: RegExp, stop: Set<string> | undefined): string | undefined {
  const raw = [...text.matchAll(re)];
  if (raw.length > 0) {
    const hit = pickDistancePlace(raw, stop);
    if (hit !== undefined) return hit;
  }
  return pickDistancePlace([...normalizeMc(text).matchAll(re)], stop);
}

/** Demonstratives a client puts AFTER a street or place in a distance question
 *  («КОЛКУ СЕ ОДДАЛЕЧЕНИ ОД РУЗВЕЛТОВА ОВИЕ ?» — «these flats»). They point at
 *  the property, never at the place, so the distance tail drops them. Kept
 *  separate from POI_CONFIRM_TAIL_WORDS so the confirm lane's scaffold set is
 *  unchanged. Both scripts: the raw tail and its normalised fallback. */
const DISTANCE_TAIL_DEMONSTRATIVES = new Set([
  'ovie', 'ovii', 'ovoj', 'ovoi', 'ova', 'ovaa', 'ovde', 'tie', 'onie', 'toj',
  'овие', 'овој', 'ова', 'оваа', 'овде', 'тие', 'оние', 'тој',
]);

/** WHERE THE PLACE STOPS AND THE SUBJECT BEGINS (the 2026-12-11 [08:06]
 *  capture): «СПОРЕДИ МИ РАСТОЈАНИЕ ДО РУЗВЕЛТОВА НА ОВИЕ 4 СТАН ШТО МИ ГИ
 *  ПОКАЖА И ЦЕНА ПО КВАДРАТ» captured «РУЗВЕЛТОВА НА ОВИЕ 4 СТАН …» as the
 *  destination — the COUNT and the flat noun rode into the place name, then the
 *  quantity guard below saw the digit and rejected the whole tail. No place
 *  resolved, and the no-place arm answered ONE flat's own landmark roster
 *  (140 m to a social-work institute, 80 m to a school) to a client asking for
 *  a four-flat comparison against a street.
 *
 *  A tail ends where the client turns back to the FLATS: a demonstrative
 *  («овие 4», «тие два») or a property noun («стан/станови/куќа/недвижност»).
 *  Street and landmark names never carry these words, and the lookarounds keep
 *  a stem from matching inside a longer name («Станица» is not «стан»). */
const DISTANCE_SUBJECT_PHRASE_RE =
  /(?<![\p{L}\p{N}])(?:овие|овиеве|тие|тиеве|ovie|tie|овој|тој|оваа|таа|ovoj|toj|ovaa|taa|становите|станови|станот|стан|stanovite|stanovi|stanot|stan|куќите|куќата|куќи|kukjite|kukjata|kuki|недвижностите|недвижности|недвижноста|nedviznostite|nedviznosti|nedviznosta|имотот|imotot)(?![\p{L}\p{N}])/iu;

function pickDistancePlace(tails: RegExpMatchArray[], stop: Set<string> | undefined): string | undefined {
  for (let i = tails.length - 1; i >= 0; i--) {
    let place = (tails[i][1] ?? '').trim().replace(/[.?!,:;]+$/u, '').trim();
    // A TAIL ENDS AT THE NEXT PREPOSITION (the [20:29] capture): «од ГРАДСКА
    // ДО НЕГО» captured «ГРАДСКА ДО НЕГО» as ONE tail, because the capture runs
    // to the end of the clause — so when the destination is rejected as the
    // flat, the FROM arm would hand the map a phrase nobody typed. Cutting at
    // the next od/do keeps the place the client actually named.
    place = place.split(/\s+(?:do|od|до|од)\s+/iu)[0]!.trim();
    // THE SUBJECT PHRASE ENDS THE PLACE (the [08:06] capture — see
    // DISTANCE_SUBJECT_PHRASE_RE): «… ДО РУЗВЕЛТОВА НА ОВИЕ 4 СТАН ШТО МИ ГИ
    // ПОКАЖА» is the STREET plus the client's own referent to the flats. Cutting
    // there leaves «РУЗВЕЛТОВА НА», so a dangling preposition is trimmed next.
    place = place.split(DISTANCE_SUBJECT_PHRASE_RE)[0]!.trim()
      .replace(/(?<![\p{L}\p{N}])(?:на|за|од|во|и|na|za|od|vo|i)$/iu, '').trim();
    // …AND A TRAILING EB FRAME IS THE FLAT, NOT THE ADDRESS (the same rule
    // `trimAsk` applies to the FINAL tail — «… ДО ЖЕЛЕЗНИЧКА Е 75»): the digits
    // must be cut HERE as well, because the quantity guard below judges the
    // tail's ends and would otherwise reject a street followed by the flat's
    // number (the [04:04] mirror test). The copula that opened the frame is a
    // scaffold word and falls off in the loop below.
    place = place.replace(/(?<![\p{L}\p{N}])(?:e|е|ev|eb|ев|еб)\.?\s*(?:(?:br|бр|broj|број)\.?\s*)?\d{1,3}(?![\p{N}])[?.!]*\s*$/iu, '').trim();
    // Drop trailing scaffold words („do centar li e“ → „centar“)
    let words = place.split(/\s+/);
    while (words.length > 1
      && (POI_CONFIRM_TAIL_WORDS.has((words[words.length - 1] ?? '').toLowerCase())
        || DISTANCE_TAIL_DEMONSTRATIVES.has((words[words.length - 1] ?? '').toLowerCase()))) {
      words = words.slice(0, -1);
    }
    place = words.join(' ');
    if (place.length < 3) continue;
    // A quantity tail is a cap, not a place: money, area, metres, minutes.
    // THE DIGIT ARM IS ABOUT POSITION, NOT EXISTENCE (the [08:06] sweep): the
    // old arm rejected ANY tail carrying a digit, so «КОЛКУ Е ОД КЕЈ 13 НОЕМВРИ?»
    // and «КОЛКУ Е ДО ТЦ 26 ЈУЛИ?» resolved no place at all — a cap OPENS the
    // tail («до 300 евра») or CLOSES it («до Центар 300»), while a number INSIDE
    // a multi-word name is part of the name (and the unit words below catch the
    // «до 2 км» shapes).
    if (/(?:^|\s)(?:evra|evro|евра|евро|eur|denari|денари|ден|m2|m²|м2|квадрат|metri|метри|minuti|минути|km|км|kilometri|километри)(?:\s|$)/iu.test(place)) continue;
    if (/^\s*\d/iu.test(place) || /\d\s*$/u.test(place)) continue;
    // A FROM-tail naming the property itself is the SUBJECT of the question.
    if (stop?.has((words[0] ?? '').toLowerCase())) continue;
    return place;
  }
  return undefined;
}

/** The place candidate after vo/na/kaj in a POI-confirm question
 *  ("da ne e vo skopjanka ?" → "skopjanka"), or undefined. Trailing
 *  copula/particle words are trimmed; multi-word names ("kam marketing")
 *  survive up to 4 words. Never matches when there is no question scaffold
 *  — a statement "e vo skopjanka." is not a confirmation ask. */
export function extractPoiConfirmPlace(text: string): string | undefined {
  if (!isPoiConfirmQuestion(text)) return undefined;
  const m = matchesBothCapture(POI_CONFIRM_PREP_RE, text);
  if (!m) return undefined;
  let place = m.trim().replace(/[.?!,:;]+$/u, '').trim();
  // Trim trailing scaffold words ("skopjanka li e" → "skopjanka")
  for (;;) {
    const words = place.split(/\s+/);
    const last = words[words.length - 1]?.toLowerCase();
    if (words.length > 1 && last && POI_CONFIRM_TAIL_WORDS.has(last)) place = words.slice(0, -1).join(' ');
    else if (words.length > 4) place = words.slice(0, 4).join(' ');
    else break;
  }
  // A TIME PHRASE IS NOT A PLACE (the [04:05] capture). «DA OSTAVIME ZA
  // PONEDNIK VO 6 MOZE?» — the client moving the viewing — produced the
  // candidate «6 MOZE»; the map's phonetic pass matched «moze» to the
  // restaurant «Mezzo» and the answer was a 3,9 km distance. The «vo/na/kaj»
  // that opens this candidate is the preposition of a CLOCK, not of a place,
  // so any candidate built from clock/day/verb vocabulary is refused HERE —
  // before any lookup can turn it into geography. A real place name that
  // carries a number («26 JULI», «7МИ СЕПТЕМВРИ») is not a bare numeral and has
  // no time word, so it survives.
  if (isTimePhraseCandidate(place)) return undefined;
  // THE FLAT ITSELF IS NEVER A PLACE (the [05:05] capture): «ОПИС НА КУЌАВА»
  // built the candidate «КУЌАВА» and the map's fuzzy pass answered with a
  // landmark's distance — the property under discussion can never be the
  // thing its location is being compared TO. The family is every noun the
  // client uses for the flat (стан/куќа/недвижност/имот/објект/гарсоњера/
  // деловен простор/локал), in both scripts and all definite forms.
  if (PROPERTY_PLACE_CANDIDATE_RE.test(place)) return undefined;
  // A MEASUREMENT PHRASE IS NOT A PLACE (the [12:28] capture): the candidate
  // built from «на колкаво растојание е од градинкава» was «КОЛКАВО РАСТОЈАНИЕ
  // Е ОД» — the question's own scaffolding — and the map's fuzzy pass bound it
  // to the Holocaust memorial centre. The distance lane answers a measurement
  // ask (isPoiConfirmQuestion refuses it above); this guard is the second
  // layer, so a future lane that reads the candidate never gets a quantity
  // word handed to the map either.
  if (DISTANCE_CANDIDATE_WORD_RE.test(place)) return undefined;
  // A QUESTION-WORD OR VERB PHRASE IS NOT A PLACE (the 2026-12-04 full-suite
  // finds — the second layer): «KOJ SPRAT» and «SE NAOGJA TOCNO» are the
  // question's own scaffolding. The stand-downs in isPoiConfirmQuestion are
  // the first layer; this guard protects any future lane that reads the
  // candidate directly.
  if (matchesBoth(/^(?:koj|кој|koja|која|koe|кое|koi|кои|kade|каде|kde|kaj|кај|se|се|e|е|dali|дали)(?![\p{L}\p{N}])/iu, place)) return undefined;
  return place.length >= 3 ? place : undefined;
}

/** Distance/measurement vocabulary — a candidate carrying it is the question's
 *  own scaffolding, never a place name (see extractPoiConfirmPlace). */
const DISTANCE_CANDIDATE_WORD_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:растојани\\p{L}*|rastojani\\p{L}*|далечин\\p{L}*|dalecin\\p{L}*'
  + '|далеку|daleku|оддалеч\\p{L}*|oddalec\\p{L}*|раздалеч\\p{L}*|razdalec\\p{L}*'
  + '|колкаво|kolkavo|колку|kolku|километар\\p{L}*|kilometa\\p{L}*|метар\\p{L}*|metar\\p{L}*'
  + '|метри|metri|metar|metara)(?![\\p{L}\\p{N}])',
  'iu',
);

/** The candidate that is the PROPERTY, not a place (see extractPoiConfirmPlace).
 *  A place named beside a property noun («куќата на Карпош») keeps its own
 *  candidate — the flat's word is only refused when it IS the whole candidate. */
const PROPERTY_PLACE_CANDIDATE_RE =
  /^(?:(?:овој|тој|оваа|таа|ова|тоа|ovoj|toj|ovaa|taa|ova|toa)\s+)?(?:стан(?:от|ат|ов)?|stan(?:ot|at|ov)?|куќа(?:та|ва|тава)?|kukja(?:ta|va)?|kukata|недвижност(?:а|ата|та)?|nedviznost(?:a|ata|ta)?|имотот|imotot|објектот|objektot|гарсоњера(?:та)?|garsonjera(?:ta)?|деловниот\s+простор|просторот|prostorot|локалот|lokalot|дуќанот|dukjanot)$/iu;

/** The vocabulary a clock/day/plan phrase is made of — never a place
 *  (see extractPoiConfirmPlace). Weekdays and relative days in both scripts,
 *  clock words, and the «може/можам» family in which a proposed term is
 *  always wrapped. */
const TIME_PHRASE_WORDS = new Set([
  'saat', 'саат', 'saaт', 'cas', 'час', 'casot', 'часот', 'minuti', 'минути',
  'utre', 'утре', 'denes', 'денес', 'vecher', 'вечер', 'vecer', 'утрината', 'utrinata',
  'sega', 'сега', 'posle', 'после', 'popladne', 'попладне', 'prets', 'предтпладне',
  'ponedelnik', 'понеделник', 'vtornik', 'вторник',
  'sreda', 'среда', 'cetvrtok', 'четврток', 'petok', 'петок',
  'sabota', 'сабота', 'nedela', 'недела',
  'deneve', 'денови', 'ден', 'den', 'nedelata', 'неделата', 'sledniot', 'следниот',
  'moze', 'може', 'mozam', 'можам', 'mozeme', 'можеме', 'mozes', 'можеш',
  'moznost', 'можноста', 'ke', 'ќе', 'ajde', 'ајде', 'ostavime', 'оставиме',
  'za', 'за', 'vo', 'во', 'na', 'на', 'i', 'и', 'od', 'од', 'do', 'до',
]);

function isTimePhraseCandidate(place: string): boolean {
  const words = place.toLowerCase().split(/[^0-9\p{L}]+/u).filter(Boolean);
  if (words.length === 0) return true;
  // A clock time (6, 18:00, 17.30) carries no name; a NAME with a number
  // («26 јули») always has a word of its own beside it.
  const numerals = words.filter(w => /^\d{1,2}(?:[:.]\d{2})?$|^\d{4,}$/u.test(w));
  const named = words.filter(w => !/^\d/u.test(w) && !TIME_PHRASE_WORDS.has(w));
  if (named.length === 0 && numerals.length > 0) return true;
  // …and a candidate that is ONLY time words («moze», «vo petok», «утре») names
  // nothing at all.
  return named.length === 0 && numerals.length === 0;
}

// ── NEAR-CENTER LADDER — the 23:08 protocol ────────────────────────────────
// "vo blizina na centar" is NOT a Центар search: the client means the
// neighborhoods BORDERING the center. The ladder:
//   1. «Центар» named explicitly → center pairs until exhausted (existing funnel)
//   2. near-center phrasing AND ≥2 center properties fit → Lina ASKS whether a
//      specific border neighborhood is in mind (nothing shown yet)
//   3. client names one → normal search there; client says "okolu centar /
//      blisku do centar / sto poblisku" → MIXED pairs from the ring
//   4. "ne sakam kisela voda / karpos" → eliminated; the ring shrinks, flow
//      continues like a human agent
// The center ring (neighbors of Центар), ordered by the presentation ladder.
// The [02:01..03] serve contract: a near-center ask names AREAS AROUND the
// centre — Kisela Voda, Карпош 1, Аеродром, Капиштец are all in scope — and
// the serve STARTS with the Центар fits, then EXPANDS the neighborhoods in
// cross-area pairs (center-lead blocks only; an already-drained Центар
// search continues with the ring alone).
export const CENTER_RING = ['Карпош', 'Аеродром', 'Кисела Вода', 'Капиштец'];
// "okolu centar / blisku do centar" — the client hands the AREA choice back to
// Lina (mixed pairs), as opposed to naming a specific border neighborhood.
const NEAR_CENTER_RING_RE =
  /(?:во\s+близин|vo\s+blizin|близ[уу]\s*(?:до)?|blisk[uyu]|blizu|околу|okolu|поблиску|poblisku|najblisku|најблиску)[^.?!\n]{0,25}(?:до\s+)?(?:центар|centar|centarot|центарот)/iu;

/** True when the message asks for properties NEAR the center (not IN it). */
export function detectNearCenter(text: string): boolean {
  return matchesBoth(NEAR_CENTER_RING_RE, text);
}

// "centar i okolu centar" — the client NAMES Центар as the search location
// ("… и околу центар" is the widen clause riding on the naming); the normal
// location lane owns that serve (the [09:29]/помало contracts on the exact
// phrase). The [02:01] hand-back ask ("STO POBLISKU DO CENTAR", bare
// "okolu centar") never names the centre OUTSIDE the near-center phrase
// itself — strip the phrase and a remaining центр word means "я казвам:
// търсение в Център", not " near the centre".
export function namesCenterOutsideNearPhrase(text: string): boolean {
  const stripped = text.replace(new RegExp(NEAR_CENTER_RING_RE.source, 'giu'), ' ');
  return /(?<!\p{L})(?:центар(?:от)?|centar(?:ot)?)(?!\p{L})/iu.test(stripped);
}

// Elimination of a border neighborhood: "ne sakam kisela voda", "ne vo karpos",
// "без кисела вода", "centar ne aerodrom" … — used only while the near-center
// ladder is active (the caller guards on session.slots.nearCenter).
const RING_ELIMINATE_RE =
  /(?:\p{L}[^.?!\n]{0,10})?\s*(?:не\s+|ne\s+|bez|без)\s*\p{L}*\s*(карпош|karpos|аеродром|aerodrom|кисела\s+вода|kisela\s+voda|капиштец|kapistec|центар|centar)/iu;

/**
 * Extracts an ELIMINATED neighborhood from an elimination message
 * ("ne sakam kisela voda", "bez karpos", "ne vo aerodrom"). Returns the
 * feed-style name of the rejected area, or undefined. Only meaningful while
 * the near-center ladder is active.
 */
export function detectRingElimination(text: string): string | undefined {
  const m = matchesBothCapture(RING_ELIMINATE_RE, text);
  if (!m) return undefined;
  const raw = m.toLowerCase();
  if (/karpos|карпош/.test(raw)) return 'Карпош';
  if (/aerodrom|аеродром/.test(raw)) return 'Аеродром';
  if (/kisela\s+voda|кисела\s+вода/.test(raw)) return 'Кисела Вода';
  if (/kapistec|kapishtec|капиштец/.test(raw)) return 'Капиштец';
  if (/centar|центар/.test(raw)) return 'Центар';
  return undefined;
}

// Neighborhood general: the client asks general questions about neighborhoods.
const NEIGHBORHOOD_RE =
  /(?:во\s+(?:која|кој)\s+(?:населба|дел|локаци|део|neighborhood|area|part)\s+(?:е\s+)?(?:најдобро|подобро|популарно|барано|барана|супер|одлично|добро)|(?:како\s+е|што\s+е|какво\s+е|каков\s+е|каква\s+е)\s+во\s+(?:центар|капиштец|карпош|аеродром|кисела\s+вода|влае|ѓорче|маџари|хиподром|ченто|орце|пржино|тафталиџе|кареа)|(?:безбедно|сигурно)\s+(?:ли\s+е|е\s+ли|во)|safe\s+(?:in|area|neighborhood)|(?<![\p{L}\p{N}])(?:населб|кварт|реон|neighborhood|area)\p{L}*(?![\p{L}\p{N}])|лиjspx)/iu;

// A SEARCH THAT NAMES AN AREA IS NOT AREA ADVICE (the [22:34] capture).
//
//   [22:34] sakam da kupam stance vo aerodrom
//   [22:34] ЛИНА [без LLM]: 1. Колку спални соби … 2. Која е максималната цена …
//   [22:34] dvosoben stan do 100000 vo reon kaj biser i kapitol mol
//   [22:34] ЛИНА [deterministic:fast]: Сите локации имаат сопствени погодности.
//           За да можам да Ви дадам вистинска препорака, би сакала да знам дали
//           за Вас е поважна близината до центарот, тивкиот крај или
//           попристапната цена?
//
// The client ANSWERED the funnel — двособен (2 rooms), до 100000, and the
// geography «во реон кај Бисер и Капитол» — and got the generic advice
// paragraph. `NEIGHBORHOOD_RE`'s bare area nouns («населба», «кварт», «реон»,
// «area»…) matched the word «реон» alone, so the lane answered before any
// slot was applied. Two structural guards, both about what the lane IS:
//
//   1. IT ANSWERS A QUESTION ABOUT LIVING SOMEWHERE. A statement is never a
//      request for advice: without a question mark or an interrogative
//      (кој/која/каков/како/што/каде/дали/зошто/колку/which/what/where/how)
//      the bare area nouns are a client NAMING an area, not asking about one.
//      «VO REON KAJ BISER» on its own is the answer to «во кој дел од
//      градот?» — the funnel's location slot, never this lane.
//   2. IT IS ABOUT GEOGRAPHY, NOT A LISTING. A message carrying search SPECS
//      (rooms/м²/money/category) is a search, even when phrased as a question
//      — the discovery/presentation legs own it. A service word alone is NOT
//      specs: «SAKAM DA KUPAM, KOJA NASELBA E NAJDOBRA?» is still area advice.
//
// Genuine area advice («DALI E DOBRA NASELBATA AERODROM ZA ŽIVEEЊE?», «VO KOJA
// NASELBA IMA NAJDOBRI STANOVI?», the learned «во кои населби имате понуди?»)
// keeps its lane: question shape, no specs.
const ASK_SHAPE_RE =
  /(?:\?)|(?<![\p{L}\p{N}])(?:кој|која|кое|кои|каков|каква|какво|какви|како|што|шо|каде|дали|зошто|колку|koj|koja|koe|koi|kakov|kakva|kakvo|kakvi|kako|sto|sho|kade|dali|zosto|kolku|which|what|where|how)(?![\p{L}\p{N}])/iu;

/** THE PROPERTY ON THE TABLE, in the definite form a client uses when asking
 *  about it («stanot», «kućata», «imovot»). Such a question targets THAT flat,
 *  never the neighbourhood market — see detectNeighborhoodAsk's veto. */
const DISCUSSED_PROPERTY_RE =
  /(?<![\p{L}\p{N}])(?:stanot|станот|kukjata|куќата|kukata|imovot|имотот|lokalot|локалот|prostorot|просторот)(?![\p{L}\p{N}])/iu;

/** True when the message ASKS something (question mark or interrogative).
 *  Shared by every advice lane: a STATEMENT is never a request for advice —
 *  the [22:34] capture had the client ANSWERING the funnel, not asking about
 *  neighbourhoods, and the same shape recurs for financing/paperwork. */
function hasAskShape(text: string): boolean {
  return matchesBoth(ASK_SHAPE_RE, text);
}

/** Search SPECS (not geography): rooms/м²/money/category. `extractSlots` is the
 *  one parser the funnel uses, so the guard cannot drift from what the turn
 *  will actually store. Shared by the advice lanes swept after the [22:34]
 *  capture: a message carrying specs is a search, and the funnel — not an
 *  advice script — owns it. */
const carriesSearchSpecs = memoByText(carriesSearchSpecsImpl);
function carriesSearchSpecsImpl(text: string): boolean {
  const ev = extractSlots(text);
  // A €/m² CEILING IS A SPEC TOO (the [02:09] capture's sibling): «DAJ MI
  // POEVTINI STANOVI OD 1.200 EVRA ZA M2 VO AERODROM» stopped reading as a
  // search the moment the rate left `budget`, so NEGOTIATE claimed the turn
  // and answered a stock request with price pushback prose.
  return ev.bedrooms !== undefined || ev.bedroomsMin !== undefined || ev.bedroomsMax !== undefined
    || ev.sqm !== undefined || !!ev.budget || ev.sqmRate !== undefined
    || ev.business !== undefined || ev.plac || ev.yard || !!ev.garsonjera;
}

// A STOCK SEARCH INSTRUCTION (the lane sweep after the [22:34] capture): a
// request verb + specs + the property TYPE (or a named area) is the funnel
// asking for ROWS. It is never an evaluation of what is on the table, never a
// decision to postpone, never a price negotiation about the flat under
// discussion — those three lanes were answering it with canned prose:
//
//   COMPARISON  «sakam stan podobar od ovoj do 95000 vo aerodrom» → diff help
//   DEFER       «ke se javam podocna, baram stan do 80000 vo aerodrom» → “later”
//   NEGOTIATE   «daj mi poevtino stan do 70000 vo karpos» → “the price is fixed”
//
// The word classes are shared with the other advice guards: specs come from
// extractSlots (the funnel's own parser), the type/area table is the same one
// detectLocation reads, so the guard works with the feed down.
// «МИ ТРЕБА» / «MI TREBA» is the same request as «треба ми» with the clitic in
// FRONT — the order Skopjan writes it in. Without the reversed arm the [01:47]
// «MI TREBA DUKJAN VO CENTAR» did not read as a search at all (the route-drift
// replay: production served it as unknown.property-price.evaluate because the
// valence lane claimed «ako ima dobra cena»).
const STOCK_VERB_RE =
  /(?:sakam|сакам|baram|барам|daj|дај|najdi|најди|pokazi|покажи|treba\s+mi|треба\s+mi|треба\s+ми|mi\s+treba|ми\s+треба|imate|имате)/iu;
const STOCK_TYPE_RE =
  /(?:stan|стан|kukj|куќ|kuka|куќа|lokal|локал|dukj|дукј|duќ|duc|plac|плац|garsonj|гарсоњ|deloven|деловен|biznis|бизнис)/iu;

const isStockSearch = memoByText(isStockSearchImpl);
function isStockSearchImpl(text: string): boolean {
  if (!carriesSearchSpecs(text)) return false;
  if (!matchesBoth(STOCK_VERB_RE, text)) return false;
  if (matchesBoth(STOCK_TYPE_RE, text)) return true;
  return KNOWN_NEIGHBORHOODS.some(loc => locMatches(text, loc));
}

// ── THE ADVICE-LANE GATE — one policy, inherited by every lane ───────────────
// Every lane in this family answers a turn with ADVICE PROSE, and each of them
// was, one capture at a time, found claiming a SEARCH. Those vetoes used to be
// eight separate copies inside the detectors, which meant a lane added tomorrow
// inherited NOTHING: it had to remember the same checks, in the same order, or
// it shipped answering «Sakam stan do 80000 vo aerodrom» with a paragraph about
// neighbourhood character (the [22:34] class).
//
// The policy is now ONE table, and every lane is gated in BOTH places it can
// fire, through the same function:
//   • the detector itself — inbound.ts fast paths, resolveIntent, isGenuineQuestion
//   • dispatchSimple, BEFORE the detector runs — so a lane added to
//     SIMPLE_DETECTORS with no row and no veto of its own is STILL kept off a
//     search turn (tests/advice-lanes-search-answers.test.ts pins that
//     inheritance with a fake lane, plus the row for every real one)
//
// DEFAULT IS DENY: an intent with no row is treated as an advice lane and stands
// down on search turns. A lane that legitimately OWNS spec-bearing turns must
// declare `exempt` and say WHY, so the decision is visible in review instead of
// being an implicit absence of code.
//
// Shared predicates only: `carriesSearchSpecs` reads extractSlots (the funnel's
// own parser) and `isStockSearch` reads the feed-area table, so the gate cannot
// drift from what the turn will actually store — and the notice-contract tables
// (`DISCUSSED_PROPERTY_RE`, `BANK_PLACE_RE`, `DOCUMENTS_NEGATED_RE`) stay in the
// lane, because they are grammar about THAT lane, not a search-turn policy.
export interface AdviceGate {
  /** Stand down unless the message ASKS something (? / interrogative). */
  needsAskShape?: boolean;
  /** Stand down on search specs — always, or only when the message asks nothing. */
  standsDownOnSpecs?: 'always' | 'unlessAsk';
  /** Stand down on a stock search instruction (request verb + specs + type/area). */
  standsDownOnStockSearch?: boolean;
  /** Stand down on a choice/recommendation ask — RECOMMEND_ASK owns that turn. */
  standsDownOnRecommendAsk?: boolean;
  /** Stand down on an INVENTORY ask («што имате во тој реон?») — the show-me
   *  lane owns it; the client wants rows, not advice (§ ACRAST [01:48]). */
  standsDownOnInventoryAsk?: boolean;
  /** This lane OWNS turns that carry specs (money/hour/escalation substance)
   *  — but only when its own SUBJECT is present. `owns` is the proof, required
   *  by the type: an exemption without one is the hole this table exists to
   *  close (a stray spec never lets a fee lane answer a search). */
  exempt?: { owns: (text: string) => boolean };
  note: string;
}

const DEFAULT_ADVICE_GATE: AdviceGate = {
  standsDownOnSpecs: 'always',
  standsDownOnStockSearch: true,
  note: 'default for a lane added without a policy row — deny on a search turn',
};

/** ONE row per pre-classifier lane (dispatchSimple's intents). A row is a
 *  DECISION, never a formality: the exempt ones say what they own. */
export const ADVICE_GATES: Record<string, AdviceGate> = {
  OFFTOPIC: { standsDownOnSpecs: 'always', standsDownOnInventoryAsk: true,
    note: 'a search with small talk mixed in is still a search ([22:34] sweep); an inventory ask is the show-me lane' },
  DEFER: { standsDownOnStockSearch: true,
    note: '«ke se javam podocna, baram stan do 80000 vo aerodrom» wants rows NOW' },
  NEGOTIATE: { standsDownOnStockSearch: true, standsDownOnRecommendAsk: true,
    note: 'a cheaper/other-flat search is not price pushback; a choice ask belongs to RECOMMEND_ASK' },
  COMPARISON: { standsDownOnStockSearch: true,
    note: '«sakam stan podobar od ovoj do 95000» asks for a better FLAT, not a diff of two on the table' },
  FEATURE_ASK: { standsDownOnSpecs: 'unlessAsk',
    note: '«40 KVADRATI, DO 500 EVRA» is a criteria answer; a real feature question asks («DALI IMA TERASA?»)' },
  NEIGHBORHOOD_ASK: { needsAskShape: true, standsDownOnSpecs: 'always', standsDownOnInventoryAsk: true,
    note: 'area ADVICE needs a question about areas; a search that names a reon is geography, and «што имате во тој реон?» is inventory ([01:48])' },
  DOCUMENTS_ASK: { standsDownOnSpecs: 'unlessAsk',
    note: 'paperwork mentioned inside a search («dokumentite ke gi gledame podocna») is not a paperwork ask' },
  MORTGAGE_ASK: { standsDownOnSpecs: 'unlessAsk',
    note: 'a financing preference inside a search («so kredit do 90000 vo aerodrom») is still a search' },
  // EXEMPT — the substance of these lanes IS an amount/time/request that a
  // spec parser would read as a search. Standing them down would silence the
  // money and hours protocols (AGENTS.md §2), so each says what it owns.
  PROVISION_ASK: { exempt: { owns: t => /(?:провизиј|provizij|provizio|commission|агенциск|agenck|агенциј|agenc|надомест|nadomest|посета|poseta|такса|taksa|данок|danok|fee)/iu.test(t) },
    note: 'the commission/visit-fee question names money by design («500 den po stan?»)' },
  PROVISION_WHO: { exempt: { owns: t => /(?:провизиј|provizij|commission|агенциск|agenck|надомест|nadomest|трошок|trosok|адвокат|advokat|нотар|notar|данок|danok|такса|taksa|кој\s+пла|koj\s+pla|плаќа|плака|plakja|kuпuvач|купувач|kupuvac|prodavac|продавач)/iu.test(t) },
    note: 'whose-split question — the amounts are the subject' },
  FEE_WHY: { exempt: { owns: t => /(?:посета|poseta|надомест|nadomest|провизиј|provizij|плаќа|plakja|плата|pari|пари|цена|cena|fee)/iu.test(t) },
    note: 'the bare fee claim names the charge; must beat provision.ask (the [09:0x] transcript)' },
  ESCALATION: { exempt: { owns: t => /(?:менаџер|менагер|menadzer|manager|supervisor|управител|upravitel|директор|direktor|шеф|sef|boss|погоре|pogore|не\s+ми\s+е\s+јасно\s+со)/iu.test(t) },
    note: 'a manager request is honored whatever else the message carries' },
  WORKDAYS_QUESTION: { exempt: { owns: t => /(?:сабот|sabot|недел|nedel|петок|petok|викенд|vikend|празни|prazni|работни|rabotni|денес|denes|утре|utre|час|saat|саат)/iu.test(t) },
    note: 'an hours question is always an hours question' },
  SCHEDULING_FLEX: { exempt: { owns: t => /(?:саат|saat|час|cas|после|posle|пред|pred|утре|utre|дутре|popladne|попладне|наутро|nautro|вечер|vecer|викенд|vikend|време|vreme|термин|termin)/iu.test(t) },
    note: 'visit-window talk in visit states — times are not search specs' },
};

/** An ACQUISITION on a named side/place: «mi treba nesto od stranata na
 *  aerodrom, micurin», «sakam stan vo blizina na X». A request verb plus a
 *  place and NO definite property subject — the client is asking for ROWS,
 *  never which side an existing flat is on, and never which flat he saw.
 *  Shared by the surroundings and remembered-property lanes (both claimed such
 *  turns in the [04:01] capture). */
function isPlaceAcquisitionImpl(text: string): boolean {
  if (matchesBoth(DISCUSSED_PROPERTY_RE, text)) return false;
  if (!matchesBoth(STOCK_VERB_RE, text)) return false;
  const norm = normalizeMc(text);
  return extractPoiWishCandidates(text).length > 0
    || detectLocation(text, []) !== undefined
    || KNOWN_NEIGHBORHOODS.some(loc => locMatches(text, loc) || locMatches(norm, loc));
}

/** True when `intent` may ANSWER this text. THE one gate every advice lane
 *  consults; DENIES BY DEFAULT, which is how a new lane inherits it. */
export function adviceLaneAdmits(intent: string, text: string): boolean {
  const row = ADVICE_GATES[intent];
  // An EXEMPT lane still has to show its own subject: the fee/money/hours
  // protocols may carry specs, but a turn without their vocabulary is not
  // theirs to answer (the exemption stops being a hole).
  if (row?.exempt) return row.exempt.owns(text);
  const gate = row ?? DEFAULT_ADVICE_GATE;
  if (gate.needsAskShape && !hasAskShape(text)) return false;
  if (gate.standsDownOnStockSearch && isStockSearch(text)) return false;
  if (gate.standsDownOnInventoryAsk && detectInventoryAsk(text)) return false;
  if (gate.standsDownOnRecommendAsk && detectRecommendAsk(text)) return false;
  if (gate.standsDownOnSpecs === 'always' && carriesSearchSpecs(text)) return false;
  if (gate.standsDownOnSpecs === 'unlessAsk' && !hasAskShape(text) && carriesSearchSpecs(text)) return false;
  return true;
}

/** True when the client asks a general neighborhood question. */
export function detectNeighborhoodAsk(text: string): boolean {
  // A BROWSE IS NOT A GEOGRAPHY QUESTION (the [00:12] «STO IMATE DOSTAPNO VO
  // MOMENTOV ?» capture). The extension table carries the stem «моментов», so
  // the phrase matched the neighborhood family and the turn was answered with
  // «кој фактор Ви е пресуден: близината до центарот, мирот…» — about a client
  // who had just named two places and asked what is available. «Што имате
  // достапно» asks for the INVENTORY; the see-offers lane owns it, and the
  // place-anchored search of the pool is what answers it.
  if (detectSeeOffers(text)) return false;
  // THE [22:34] CAPTURE (see above): specs or no question shape ⇒ a SEARCH
  // whose geography the client is naming, never a request for area advice.
  // Both conditions are the shared row (ADVICE_GATES.NEIGHBORHOOD_ASK).
  if (!adviceLaneAdmits('NEIGHBORHOOD_ASK', text)) return false;
  // A QUESTION ABOUT THE DISCUSSED PROPERTY IS NOT AREA ADVICE (the
  // route-drift replay): «VO KOJA NASELBA E STANOT» asks where the FLAT is —
  // the property-location lane owns it, not the neighborhood paragraph.
  if (matchesBoth(DISCUSSED_PROPERTY_RE, text)) return false;
  return matchesBoth(NEIGHBORHOOD_RE, text) || extFires('neighborhood', text);
}

// "VO CENTAR IMA NESTO?" (21:16) / "ima li nesto vo karpos?" — an
// area-availability probe: the client asks whether there is ANYTHING in a
// neighborhood. This is a search pivot (the re-present branch owns it), never
// a location confirmation about the property under discussion — the confirm
// guard excludes it so the client is never answered "Не, станот 41 всушност
// се наоѓа во Ѓорче Петров" right after asking to leave that area.
const AREA_HAVE_ASK_RE =
  /(?<![\p{L}\p{N}])(?:ima|има|imate|имате)(?:\s*(?:li|ли))?\s+(?:нешто|nesto|несто)(?![\p{L}\p{N}])/iu;

// …and its REVERSED word order (the [13:48] capture "NESTO VO GJORCE IMA?"):
// „нешто во X ima?“ — the object leads, the have-verb follows. Without this
// arm the ask passed the location-COMFIRM guard (`!detectAreaHaveAsk`) and the
// confirm lane answered nothing at all (the empty-reply serve).
const AREA_HAVE_ASK_REV_RE =
  /(?<![\p{L}\p{N}])(?:нешто|nesto|несто)(?:\s+(?:vo|во|во)\s+[^\s,.;:?!]+)?\s*,?\s*(?:ima|има|imate|имате)\s*(?:li|ли)?\s*[?.!]?/iu;

/** TRUE «има(те) нешто [во X]?» / «нешто во X има?» — the Class L anything probe.
 *  Deliberately NARROWER than detectAreaHaveAsk: it carries ONLY the two
 *  anything-word regexes (no type-named stock ask, no «во која населба има?»).
 *  The class lane must not steal type-named probes («КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ?»),
 *  widen asks («имаш ли уште куќи…») or plain recalls («IMATE LI KUKJA VO
 *  SKOPJE SEVER?») that the regular funnel/exhausted lanes own. */
export function detectAnythingAreaAsk(text: string): boolean {
  const t = foldKnownTypos(text);
  if (isFeeTraffic(t)) return false;
  return matchesBoth(AREA_HAVE_ASK_RE, t) || matchesBoth(AREA_HAVE_ASK_REV_RE, t);
}

/** True when the client asks "ima (li) nesto [vo X]?" — anything in an area. */
export const detectAreaHaveAsk = memoByText(detectAreaHaveAskImpl);
function detectAreaHaveAskImpl(text: string): boolean {
  // THE OBSERVED TYPO FOLD: «БО БИЗБЕГОВО ИМАТЕ НЕШТО?» (Class L).
  text = foldKnownTypos(text);
  // «во која населба има?» is the same probe with the area LEFT OPEN — it is an
  // area-availability ask too, so every guard that excludes the probe excludes
  // this shape as well.
  return matchesBoth(AREA_HAVE_ASK_RE, text) || matchesBoth(AREA_HAVE_ASK_REV_RE, text)
    // …and the TYPE-NAMED probe («КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ?», the [23:56]
    // capture): a category + the have-verb + a place is the same "what is in
    // stock there" question. It stood down no lane, so the place-CONFIRM lane
    // claimed the trailing «?» and corrected the address of a flat nobody had
    // asked about.
    || matchesBoth(INV_ASK_TYPE_PLACE_RE, text)
    || detectWhichAreaHas(text);
}

// ── MARKET PRICE LEVELS — „kako se dvizat cenive za stanovi vo AERODROM?“ ─────
// The [16:57] capture: the client asked how FLAT PRICES MOVE in a neighborhood
// and got the buy/rent intake question — no lane owned the ask, so it fell into
// the funnel start. A MARKET question is not a property-price question: it asks
// for the €/m² RANGE across the feed, never for the price of the flat on the
// table (that stays detectPriceAsk's lane).
//
// GRAMMAR, not a phrase list (Macedonian):
//   • PRICE stem „цен-“ × number/case endings → цена / цени / цените / цениве /
//     цената / ценовна / цениме …, and the pricing VERB „цените/цениме“
//     ("how do you price"). Latin typing folds onto the same forms through
//     normalizeMc, so both scripts hit one rule.
//   • the price word must ALSO land in a MARKET shape — one of:
//       – the per-m² UNIT   („po kvadrat“, „za m2“, „по м²“, „за метар“)
//       – a TYPE PLURAL     („stanovi/станови“, „kuќi/куќи“, „lokali/локали“)
//       – a MOVEMENT verb   („se dvizat/се движат“, „odat“, „rastat“, „padat“)
//       – a QUESTION scaffold over the definite plural („kakvi se cenite“,
//         „kako cenite“) — the singular definite „kolku e cenata?“ is
//         deliberately NOT here, it belongs to the property-price lane.
//   • and the message must be an ASK („?“, a question word, or „kaži mi“), so a
//     statement like „cenata za m2 e visoka“ never lands in this lane.
const PRICE_WORD_FORMS = (() => {
  // One ending table per SCRIPT (a Latin ending appended to a Cyrillic root
  // would produce mixed strings like „ценa“ that match nothing).
  const latin = ['a', 'i', 'e', 'ata', 'ite', 'ive', 'ov', 'ovna', 'ovno', 'ovni', 'ime', 'ete', 'is', 'am'];
  const cyrillic = ['а', 'и', 'е', 'ата', 'ите', 'иве', 'ов', 'овна', 'овно', 'овни', 'име', 'ете', 'иш', 'ам'];
  return [
    ...latin.map(e => `cen${e}`),
    ...cyrillic.map(e => `цен${e}`),
  ];
})();
const MARKET_PRICE_WORD_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${PRICE_WORD_FORMS.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
// Per-m² unit: „po kvadrat“, „za m2“, „по м²“, „za kvm“, „за метар“ …
const MARKET_SQM_UNIT_RE =
  /(?<![\p{L}\p{N}])(?:po|za|na|vo|по|за|на|во)\s*(?:kvadrat\p{L}*|квадрат\p{L}*|m2|м2|m²|м²|kvm|квм|metar|метар)(?![\p{L}\p{N}])/iu;
// Type PLURAL — the category the client asks about, in the plural/definite.
// `stn` is the client's own shorthand for стан (the [00:34]/[01:16] captures:
// «STN MI TREBA», «KOLKU IDAT TAMU STNOVITE») — the same family as the flat
// word, so the plural must know it too.
const MARKET_TYPE_PLURAL_RE = new RegExp(`${NB}${typePluralAlternation()}${NA}`, 'iu');
// Movement of prices — „se dvizat“, „odat“, „se menuvaat“, „rastat“, „padat“.
// The KAKO scaffold is optional but FUSED-tolerant: Viber typing runs the
// words together — „KAKOODAT“ / „какоодат“ ([17:34]) is „како одат“, and a
// space-only rule would miss it.
// …and the KOLKU scaffold fuses too: «КОЛКУОДАТ СЕГА СТАНОВИТЕ ОКОЛУ
// БУНЈАКОВЕЦ ?» (the [12:31] capture) is «колку одат» run together by Viber
// typing. The optional ask-word prefix used to know only «како», so the
// movement verb never matched (its lookbehind saw «КУ» as a letter) and the
// level question fell into the buy-or-rent funnel. Both ask-words now sit in
// the same optional prefix.
const MARKET_MOVE_RE =
  /(?<![\p{L}\p{N}])(?:kako|како|kolku|колку)?\s*(?:se|се)?\s*(?:dvi[zž]\p{L}*|дви[жз]\p{L}*|odat|одат|idat|идат|menuv\p{L}*|менув\p{L}*|krenuv\p{L}*|кренув\p{L}*|rast\p{L}*|раст\p{L}*|pad\p{L}*|пад\p{L}*)(?![\p{L}\p{N}])/iu;
// «PO KOLKU ODAT VO AERODROM I NOVO LISICE?» (the [17:49] capture): the client
// names the AREAS instead of the category — «по колку одат во Аеродром и Ново
// Лисиче» has no «станови» for the plural arm to see — so the turn fell into the
// discovery grill and asked whether he was buying or renting, then how many
// bedrooms, instead of quoting the two neighbourhoods' €/m². The KOLKU scaffold
// IS the money ask («for how much do they go»), unlike KAKO («how are things
// going»), which is why only the kolku form is evidence on its own. Viber fuses
// it too («POKOLKUODAT»), so the wording is fused-tolerant like MARKET_MOVE_RE.
const MARKET_KOLKU_MOVE_RE =
  /(?<![\p{L}\p{N}])(?:po\s*)?(?:kolku|колку)\s*(?:se|се)?\s*(?:dvi[zž]\p{L}*|дви[жз]\p{L}*|odat|одат|idat|идат|menuv\p{L}*|менув\p{L}*|krenuv\p{L}*|кренув\p{L}*|rast\p{L}*|раст\p{L}*|pad\p{L}*|пад\p{L}*)(?![\p{L}\p{N}])/iu;
// Question scaffold over the definite plural: „kakvi se cenite“, „kako cenite“.
const MARKET_PRICE_SCAFFOLD_RE =
  /(?:kakvi|какви|kakva|каква|kakvo|какво|kako|како|koja|која|koi|кои|kolku|колку|dali|дали)\s+(?:se|се|e|е|gi|ги|ni|ни)?\s*(?:cenite|цените|cenive|цениве|cene|цене|ceni|цени)(?![\p{L}\p{N}])/iu;
// PRICE REFERENCE, not a price level: „a drugi stanovi DO TAA CENA imate?“ /
// „po ovaa cena?“ points at the number already discussed and asks for MORE
// PROPERTIES — the search/more-options lanes own it. Without this guard the
// plural „stanovi“ made it look like a market question ([22:2x] regression).
const MARKET_PRICE_REFERENCE_RE =
  /(?<![\p{L}\p{N}])(?:do|na|по|po|за|za|во|vo|со|so|од|od)\s+(?:taa|таа|ovaa|оваа|ova|ова|istata|истата|ista|иста|tolkava|толкава|tolku|толку)(?![\p{L}\p{N}])/iu;
// The message must ASK. A statement about a price never enters this lane.
const MARKET_ASK_SHAPE_RE =
  /\?|(?:kako|како|kakvi|какви|kakva|каква|kakvo|какво|koja|која|koi|кои|kolku|колку|dali|дали|kazi|кажи|kazete|кажете|objasni|објасни|razjasni|разјасни)/iu;

// A SERVICE word beside a bare price noun IS a market question:
// „цените/цени за ИЗНАЈМУВАЊЕ во Аеродром?“, „цени за купување…“. Without this
// arm those phrasings matched no scaffold (they carry no „колку/какo“ prefix)
// and fell into the funnel, so the rent band was reachable only when the
// session already held service='rent'.
const MARKET_SERVICE_PHRASE_RE =
  /(?<![\p{L}\p{N}])(?:iznajmuvanje|изнајмување|izdavanje|издавање|izdavaњe|kupuvanje|купување|prodazhba|продажба|prodazba|продавање|prodavanje|najam|наем|rent)(?![\p{L}\p{N}])/iu;
// The RENT noun is itself the price word: „колку е киријата/rent-от во …?“ is
// the rent LEVEL question (a market band), not a single property's price.
const MARKET_RENT_WORD_RE =
  /(?<![\p{L}\p{N}])(?:kirija\p{L}*|кириј\p{L}*|rent\p{L}*|renta\p{L}*)(?![\p{L}\p{N}])/iu;

/** True when the client asks for the PRICE LEVELS (€/m²) of a category in an
 *  area — „kako se dvizat cenive za stanovi vo Aerodrom?“, „koja e cenata po
 *  kvadrat?“, „kakva cena za m2?“, „kako cenite?“, „kakvi se cenite?“, and the
 *  bare service wording „цени за ИЗНАЈМУВАЊЕ во Аеродром?“. */
export function detectMarketPriceAsk(text: string): boolean {
  // A NAMED FLAT IS NOT A MARKET LEVEL (the [20:11] capture): «KOLKU DOAGJA
  // CENA PO KVADRAT ZA 53 ?» asks EB 53's own rate. The per-м² unit alone made
  // it look like a band question, and the answer was Аеродром's €/м² range —
  // a market statistic for a flat the client pointed at by number. ONE PROPERTY
  // is the property lane's question (INFO_ASK pricePerSqm = price ÷ м²); the
  // band lane owns the CATEGORY («ceni po kvadrat za stanovi», «kako se dvizat
  // cenite vo Аеродром»). The guard sits in the detector — not only in the
  // handler — so the route mirror predicts the same lane the executor takes.
  if (firstEbNumber(text) !== undefined) return false;
  const priceWord = matchesBoth(MARKET_PRICE_WORD_RE, text);
  const rentWord = matchesBoth(MARKET_RENT_WORD_RE, text);
  // A SEARCH WISH WITH A PROPERTY TYPE IS NOT A MARKET LEVEL (Gap 2):
  // «барам стан под кирија во Центар?» / «i want to rent a business space in
  // Centar?» names the tenancy word and ends with «?», but it is a search
  // request, not «колку е киријата по квадрат». The market lane only owns the
  // message when a price/level frame is present.
  const searchWish = SEARCH_WISH_RE.test(text)
    || /(?<![\p{L}\p{N}])(?:looking\s+for|want\s+to\s+rent|want\s+to\s+buy)(?![\p{L}\p{N}])/iu.test(text);
  const searchType = /(?<![\p{L}\p{N}])(?:стан|куќ\p{L}*|деловен|простор|stan|kukj\p{L}*|deloven|prostor|flat|house|apartment|business|commercial|space)(?![\p{L}\p{N}])/iu.test(text);
  if (searchWish && searchType && !priceWord
    && !matchesBoth(MARKET_SQM_UNIT_RE, text)
    && !matchesBoth(MARKET_KOLKU_MOVE_RE, text)) return false;
  // «КОЛКУ ИДАТ СТАНОВИТЕ» / «КОЛКУ ИДАТ ПО КВАДРАТ ТАМУ» — the MOVEMENT verb is
  // the price idiom itself („how much do they GO for“); there is no цена word
  // in the message at all. Requiring a price noun made both [01:16] variants
  // miss the band lane and fall into the funnel, which asked for bedrooms and
  // budget instead of quoting Аеродром's €/m². The verb alone is not enough
  // („како одат работите?“ would qualify), so it needs the CATEGORY in the
  // plural beside it — the same evidence the price-noun path demands.
  const moveWord = matchesBoth(MARKET_MOVE_RE, text);
  const kolkuMove = matchesBoth(MARKET_KOLKU_MOVE_RE, text);
  const typePluralWord = matchesBoth(MARKET_TYPE_PLURAL_RE, text);
  // «КОЛКУ ОДАТ» ALONE IS NOT A PRICE QUESTION (the pinned greeting): «колку
  // одат работите?» is small talk. The KOLKU scaffold replaced the category
  // requirement, so it must bring a SCOPE of its own — a place, the category, or
  // the per-м² frame — exactly the evidence the [17:49] capture carried («во
  // Аеродром и Ново Лисиче»).
  const kolkuScoped = kolkuMove && (typePluralWord
    || matchesBoth(MARKET_SQM_UNIT_RE, text)
    || !!detectLocation(text, []));
  if (!priceWord && !rentWord && !kolkuScoped && !(moveWord && typePluralWord)) return false;
  // A PER-М² FRAME IS ITSELF THE QUESTION («PRASUVAM ZA CENA PO KVADRAT» — the
  // [17:50] follow-up to the two-area ask). Requiring a «?» or a колку/како
  // scaffold made the client's plain «I am asking for the price per m²» fall
  // into the funnel, which re-asked bedrooms. A FIGURE means he is STATING a
  // rate («cenata e 1200 po kvadrat»), not asking for the band — that stays out.
  // …but a VERDICT on the rate is a statement, not a question: «CENATA ZA M2 E
  // VISOKA» is the client's opinion of the number on the table (the pinned
  // negative in tests/market-price.test.ts), never an ask for a band.
  const rateVerdict = /(?:^|[\s,.:;!?])(?:e|se|е|се)\s+(?:visok\p{L}*|висок\p{L}*|nisk\p{L}*|ниск\p{L}*|mnogu|многу|dobr\p{L}*|добр\p{L}*|lo[sš]\p{L}*|лош\p{L}*|ok|ок|fer|фер|prihvatliv\p{L}*|прифатлив\p{L}*|realn\p{L}*|реалн\p{L}*|normaln\p{L}*|нормалн\p{L}*)(?![\p{L}\p{N}])/iu;
  // …and a DEICTIC/DUAL reference points at the flats on the table, not at a
  // market level: «НАПРАВИ МИ СПОРЕДБА НА ЦЕНА ПО КВАДРАТ ЗА ДВАТА СТАНА» is a
  // comparison of those two rows (the [10:58] capture), and the band lane
  // quoted the whole area instead.
  const pointsAtTableFlats = /(?<![\p{L}\p{N}])(?:dvata|двата|dvete|двете|ovie|овие|ovie|tie|тие|niv|нив|ovoj|овој|ovaa|оваа)(?![\p{L}\p{N}])/iu.test(text);
  // …and a plain REQUEST («POMAL MI TREBA SO TAKVA CENA ZA KVADRAT») is the
  // smaller-at-that-rate filter, not a level question: tests/smaller-per-m2
  // owns that lane. So the frame still needs a question SHAPE — a «?» or a
  // question scaffold («прашувам», колку/како/која/дали) — beside the noun pair.
  const rateHasQuestionShape = /\?/u.test(text)
    || /(?:prasuv\p{L}*|прашув\p{L}*|kolku|колку|kako|како|koja|која|koj|кој|koe|кое|dali|дали)(?![\p{L}\p{N}])/iu.test(text)
    // …or a PLACE: «cena po kvadrat vo aerodrom i novo lisice» names the scope
    // it wants priced, which is the same ask without punctuation.
    || !!detectLocation(text, []);
  const rateFrame = priceWord && matchesBoth(MARKET_SQM_UNIT_RE, text)
    && !/\d{3,}/u.test(text) && !rateVerdict.test(text) && !pointsAtTableFlats
    && rateHasQuestionShape;
  if (!matchesBoth(MARKET_ASK_SHAPE_RE, text) && !rateFrame) return false;
  if (matchesBoth(MARKET_PRICE_REFERENCE_RE, text)) return false;
  if (rentWord) return true;
  return matchesBoth(MARKET_SQM_UNIT_RE, text)
    || typePluralWord
    || moveWord
    || kolkuScoped
    || rateFrame
    || matchesBoth(MARKET_PRICE_SCAFFOLD_RE, text)
    || (priceWord && matchesBoth(MARKET_SERVICE_PHRASE_RE, text));
}

// THE BARE LEVEL FOLLOW-UP (the [12:33] capture): after the funnel asked
// «купување или изнајмување?» the client typed «КОЛКУ ОДАТ КАЖИ МИ ПРВО» —
// the movement idiom with NO category, NO area and NO price noun, because the
// place and the category are already the chat's own question. The price-word /
// type-plural arms above cannot see it, so the turn went to the dynamic brain
// and the level was never quoted. The shape is grammar, not a phrase list: an
// ASK word fused or spaced onto the movement verb, and NOTHING ELSE in the
// message that could be a different subject («КОЛКУ ОДАТ РАБОТИТЕ» is a
// greeting, not a market question — «работите» is the different subject).
const MARKET_LEVEL_FILLER = new Set([
  'kazi', 'кажи', 'mi', 'ми', 'prvo', 'прво', 'sega', 'сега', 'denes', 'денес',
  'veke', 'веќе', 'vekje', 'tamu', 'таму', 'znaci', 'значи', 'momentalno', 'моментално',
  'pak', 'пак', 'ova', 'ова', 'ovde', 'овде', 'gi', 'ги', 'se', 'се',
  'cenite', 'цените', 'cenive', 'цениве',
]);

/** True when the client asks the price LEVEL with the movement idiom alone —
 *  «КОЛКУ ОДАТ КАЖИ МИ ПРВО», «KOLKU ODAT», «КАКО ОДАТ СЕГА?». The caller owns
 *  the context gate (the session must already hold a place or an area): the
 *  sentence itself names no scope, it continues the one on screen. */
export function detectMarketLevelFollowUp(text: string): boolean {
  if (firstEbNumber(text) !== undefined) return false;
  if (matchesBoth(MARKET_PRICE_WORD_RE, text) || matchesBoth(MARKET_TYPE_PLURAL_RE, text)) return false;
  if (!matchesBoth(MARKET_MOVE_RE, text)) return false;
  if (!matchesBoth(MARKET_ASK_SHAPE_RE, text)) return false;
  const rest = normalizeMc(text).toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean)
    .filter(w => !/^(?:kolku|колку|kako|како|odat|одат|idat|идат|dvizat|движат)$/u.test(w))
    .filter(w => !MARKET_LEVEL_FILLER.has(w));
  // Nothing but ask/movement words and filler — no second subject can ride in.
  return rest.every(w => w.length <= 4);
}

/** True when the ONLY price word is the rent noun („кирија/renta“): „колку му
 *  е киријата?“ asks about the flat on the table unless the message names an
 *  area. Used by the market lane to keep those turns with the property-price
 *  lane, while „колку е киријата ВО АЕРОДРОМ?“ still opens the rent band. */
export function isMarketRentWordAsk(text: string): boolean {
  return matchesBoth(MARKET_RENT_WORD_RE, text) && !matchesBoth(MARKET_PRICE_WORD_RE, text);
}

/** True when the message names the CATEGORY in the plural („stanovi“,
 *  „kuќi“, „lokali“) — the handler's signal that the ask is about the market
 *  segment rather than the single flat on the table. */
export function hasMarketTypePlural(text: string): boolean {
  return matchesBoth(MARKET_TYPE_PLURAL_RE, text);
}

// ── MARKET MEMORY — a recall of an OLD agency listing ───────────────────────
// The [02:00] field capture: „ИМАШЕчЕ ЕДНА КУчА ПРЕД НЕКОЕ ВРЕМЕ КАЈ ВАС КАЈ
// ОЛИМПИКО ОКОЛУ 400 ЕВРА КИРИЈА / ДАЛИ Е СЛОБОДНА МОМЕНТАЛНО ?“. The rent
// noun + the question shape made the mirror predict MARKET_PRICE, but the
// market arm's own capture failed („Олимпико“ is a landmark, not a feed area;
// „куќа“ is singular; the rent-only guard keeps bare rent words with the
// property-price lane) — so the turn fell through to the discovery funnel and
// the client was asked „Кој дел од градот Ви е најпривлечен?“ about a house
// the agency itself once listed.
//
// A PAST-TENSE existence claim about a property AT THE AGENCY
// („имаше/беше … кај вас/нас“) with a property noun and a money figure is a
// MEMORY line: the archive ack owns it. The old offer is NOT in the feed, so
// the serve must never quote the remembered figure as a live one and never
// open the €/m² band — remembering a price is not asking for today's level.
const MEMORY_AGENCY_RE =
  /(?<![\p{L}\p{N}])(?:kaj\s+(?:vas|nas)|кај\s+(?:вас|нас)|у\s+вас|u\s+vas)(?![\p{L}\p{N}])/iu;
// Existence in the PAST: имаше/имашеч (long-press noise included via the stem),
// Latin imashe/imasech/imaše, беше/беш, Latin bese/beshe.
// …and the NARRATION half is exact for the same reason it is in the recall
// detector (MEMORY_WAS): «bes» is a prefix of «Best Travel», and a place name
// must never make an ordinary sentence read as a memory line.
const MEMORY_PAST_RE = new RegExp(
  `${NB}(?:${MEMORY_HAD.map((w) => w + '\\p{L}*').join('|')}`
  + `|${MEMORY_WAS.join('|')})${NA}`, 'iu');
// The recollected property noun — stems open-ended; the start boundary keeps
// „перуќа“-style accidents out, and the MEMORY gate below does the precision
// work (agency anchor + past tense + money). The «ч» spelling rides with «ќ» —
// the [02:00] capture itself typed „КУчА“.
const MEMORY_NOUN_RE = new RegExp(
  looseTypePattern(['house', 'flat', 'garsonjera', 'business']), 'iu');
// A money figure: digits + currency, digits + the rent noun, or a budget
// preposition + digits („DO 12000“). One of the three is the money signal.
const MEMORY_MONEY_RE =
  /(?<![\p{L}\p{N}])\d{2,6}\s*(?:evr|евр|eur|ден|den)|(?<![\p{L}\p{N}])\d{2,6}\s*(?:кириј|кириj|kiri[j]?|rent)|(?<![\p{L}\p{N}])(?:do|до|okolu|околу|za|за)\s*\d{2,6}/iu;

/** True when the client RECALLS a listing that used to be at the agency —
 *  the MARKET_MEMORY archive-ack lane (never the funnel discovery beat,
 *  never the live market band). NO detectService veto here: the rent cue of
 *  the recall itself («400 ЕВРА КИРИЈА») trips detectService's typo-fallback
 *  rentCue, which would veto every genuine recall. The four positive signals
 *  (past-tense existence + agency anchor + property noun + money figure) are
 *  specific enough — a fresh need („sakam da iznajmam…“) carries no past
 *  form and no agency anchor. */
export function detectMarketMemoryAsk(text: string): boolean {
  return matchesBoth(MEMORY_AGENCY_RE, text)
    && matchesBoth(MEMORY_PAST_RE, text)
    && matchesBoth(MEMORY_NOUN_RE, text)
    && matchesBoth(MEMORY_MONEY_RE, text);
}

/** The recollected property noun, for the ack wording („Таа куќа е стара
 *  понуда…“). Undefined when the memory line names none. */
export function memoryTypeNoun(text: string): string | undefined {
  // One reader for the noun, so the ack says the SAME category the gates read —
  // and the FINEST name in it («локал» stays локал, not «деловен простор»).
  return readPropertyNoun(text);
}

/** True when the recall carries a RENT context („400 ЕВРА КИРИЈА“) — the
 *  signal to capture service='rent' for the follow-up search. */
export function memoryRentSegment(text: string): boolean {
  return /кири\p{L}*|kiri\p{L}*|rent\p{L}*/iu.test(text);
}

/** The money figure of the recall („ОКОЛУ 400 ЕВРА“, „DO 12000“) — captured
 *  into the session budget so the confirmation „Да“ runs a real filtered
 *  search. First digits across the three money arms, raw or normalized. */
export function memoryAmountText(text: string): string | undefined {
  const run = (t: string): string | undefined => {
    const m = MEMORY_MONEY_RE.exec(t);
    return m ? m[0].match(/\d{2,6}/)?.[0] : undefined;
  };
  return run(text) ?? run(normalizeMc(text));
}

// ── PRICE EXTREMES / BAND LOOKUP ─────────────────────────────────────────────
// After a price BAND the client asks which property sits at an end of it, or
// asks to start from the cheapest ([17:44]: „KOJ TI E TOJ STAN PO 1286E PO
// M2“). Grammar: the superlative of евтин/скап („нај-“ + евтин/ефтин/скап,
// Latin najevtin/najftin/najskap with any definite/plural ending) and the
// demonstrative lookup „koj (ti) e toj/taa … PO <broj>“.
export type PriceExtremeQuery = {
  mode: 'cheapest' | 'expensive' | 'value' | 'cheaper' | 'dearer';
  value?: number;
  /** 'value' on a WHOLE price („станот од 90.000 евра“) — ranked on the price
   *  column, not on €/m². */
  total?: boolean;
};

const EXTREME_CHEAP_RE = /(?<![\p{L}\p{N}])naj(?:e|е)?(?:v|f)tin\p{L}*|(?<![\p{L}\p{N}])нај(?:е)?(?:в|ф)тин\p{L}*/iu;
const EXTREME_EXPENSIVE_RE = /(?<![\p{L}\p{N}])najskap\p{L}*|(?<![\p{L}\p{N}])најскап\p{L}*/iu;
// COMPARATIVES — „поевтини од 1.200 евра за м²“, „поскапи од 90.000 евра“.
// Distinct from the superlative (нај-): a comparative needs a REFERENCE to be
// answerable, so it is only claimed when the message spells one (see
// valueReference). Without a reference the message stays with the cheaper-
// search ladder, which needs no threshold.
const EXTREME_CHEAPER_RE = /(?<![\p{L}\p{N}])(?:po(?:e|е)?(?:v|f)tin\p{L}*|по(?:е)?(?:в|ф)тин\p{L}*)/iu;
const EXTREME_DEARER_RE = /(?<![\p{L}\p{N}])(?:po(?:s|ш)kap\p{L}*|по(?:с|ш)кап\p{L}*)/iu;

/** Does the MESSAGE itself name an end of the price range („најевтиниот“,
 *  „najskapite“, „поевтини од …“)?
 *
 *  `extractPriceExtremeQuery` answers „cheapest“ for ANY stock ask — it is the
 *  lane's default, not evidence that the client ranked anything. A caller that
 *  must tell a RANKING from a bare inventory ask («што имате за под кирија?»)
 *  has to read the words, and this is the one place the four families are
 *  spelled out. */
export function namesPriceExtreme(text: string): boolean {
  return EXTREME_CHEAP_RE.test(text) || EXTREME_EXPENSIVE_RE.test(text)
    || EXTREME_CHEAPER_RE.test(text) || EXTREME_DEARER_RE.test(text);
}
// LOW/HIGH PRICE — the same ends said with „цена“ instead of the евтин/скап
// adjective („која е најниската цена?“, „najvisoka cena“).
const EXTREME_LOW_PRICE_RE =
  /(?<![\p{L}\p{N}])(?:najnis\p{L}*|најнис\p{L}*)\s+(?:cena|цена)\p{L}*/iu;
const EXTREME_HIGH_PRICE_RE =
  /(?<![\p{L}\p{N}])(?:najvisok\p{L}*|највисок\p{L}*)\s+(?:cena|цена)\p{L}*/iu;
// ACCESS-SUPERLATIVE — „najpristapni ceni“, „најпристапни“, „najpovolni“. The
// [02:56] capture „KOJA NASELBA IMA NAJPRISTAPNI CENI ?“ carried NO
// евтин/скап/ниск/висок word, so the ends-family above never fired and the
// turn fell to the property-price clarify ("За кое конкретно станува збор?").
// The comparison object is the AREAS — an area noun (населба / реон /
// локација) must ride in the message; a bare „najpristapni stanovi“ (no area
// noun) stays with the cheap-search machinery. There is no „najnepristapni“
// family: the accessible word is always the CHEAP end.
const EXTREME_ACCESS_CHEAP_RE =
  /(?<![\p{L}\p{N}])(?:naj|нај)(?:pristap|пристап|povoln|поволн)\p{L}*/iu;
const EXTREME_AREA_NOUN_RE =
  /(?<![\p{L}\p{N}])(?:населб\p{L}*|naselb\p{L}*|реон\p{L}*|reon\p{L}*|локаци\p{L}*|lokaci\p{L}*)/iu;
// ORDERING asks that carry no reference of their own: „почни од поефтините“,
// „кои се поефтини“. A bare „дај поевтино“ is NOT here — that is the cheaper-
// SEARCH contract (price.shy intro + cheapest-first from the pool), which owns
// the funnel; only these explicit ordering shapes belong to the price lane.
const EXTREME_ORDER_RE = new RegExp(
  // UNSAFE to end with \\b on a Cyrillic word: JS \\b is ASCII-only, so „од“
  // (a non-word char to \\b) never has a boundary after it. Anchor with a
  // Unicode letter/number lookahead instead.
  '(?<![\\p{L}\\p{N}])(?:pocni|pochni|почни|pocnete|почнете)\\s+(?:od|од)(?![\\p{L}\\p{N}])'
  + '|(?<![\\p{L}\\p{N}])(?:koi|кои|koj|кој)\\s+(?:se|се)\\s+(?:po(?:e|е)?(?:v|f)tin\\p{L}*|по(?:е)?(?:в|ф)тин\\p{L}*|po(?:s|ш)kap\\p{L}*|по(?:с|ш)кап\\p{L}*)',
  'iu');
// A DENAR figure belongs to the FEE lane („ZA SEKOJ STAN PO 300DEN“ is a fee
// objection, not a property at 300 €) — the currency suffix disqualifies it.
const EXTREME_VALUE_RE = /(?<![\p{L}\p{N}])(?:koj\b|кој|sto\b|што)[^?\n]{0,40}?(?<![\p{L}])p[oо]\s+(\d{2,7})(?!\d)(?!\s*(?:den|ден))/iu;
// A price can be quoted WITHOUT „po“: the UNIT is what makes the figure a
// price. „1286 evra za m2“ / „1.286 €/м²“ is a per-м² figure; „90.000 евра“
// beside a property noun is a whole price for a buy row. Before this, only the
// „po <broj>“ shape was recognized and the rest fell into the discovery funnel.
const PRICE_NUM = String.raw`\d{1,3}(?:[.\s]\d{3})+|\d{2,7}`;
const PER_SQM_VALUE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?<sqm>${PRICE_NUM})\\s*(?:evra|евра|evro|евро|eur|€)\\s*(?:\\/\\s*)?(?:za|за|po|по)\\s*(?:m2|м2|m²|м²|kvadrat\\p{L}*|квадрат\\p{L}*)`
  + `|(?<![\\p{L}\\p{N}])(?<sqm2>${PRICE_NUM})\\s*\\/\\s*(?:m2|м2|m²|м²)`,
  'iu');
const TOTAL_VALUE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?<total>${PRICE_NUM})\\s*(?:evra|евра|евро|evro|eur|€)(?![\\p{L}\\p{N}])`, 'iu');
// A BARE figure (no currency, no unit) still names a price when the message is
// a price question: „од 1286“, „koj e stanot 1286“. Three digits minimum, and
// never the shapes that are sizes/counts/denars (м², квадрат, соби, ден).
const BARE_VALUE_RE = new RegExp(
  `(?<![\\d.,])(?<bare>${PRICE_NUM})(?![\\d.,])\\s*(?!den|ден|denari|денари|m2|м2|m²|м²|kvadrat|квадрат|spalni|спални|sobi|соби|%)`, 'iu');
const PRICE_CONTEXT_RE =
  /(?:цена|цени|cen[ai]|evra|евра|евро|evro|eur|€|mese\p{L}*|месеч\p{L}*|kirija|кириј)/iu;
// A who-ask over the figure: „koj/koi/koja/koe (e) …“.
const EXTREME_WHO_RE =
  /(?<![\p{L}\p{N}])(?:koj|кој|koja|која|koe|кое|koi|кои|sto|што)(?![\p{L}\p{N}])/iu;
// A whole-price figure must sit beside a PROPERTY noun — a stray amount is a
// budget/fee shape, and the fee lanes own those.
const EXTREME_PROPERTY_NOUN_RE =
  /(?<![\p{L}\p{N}])(?:stan\p{L}*|стан\p{L}*|kukj\p{L}*|куќ\p{L}*|ploc\p{L}*|плац\p{L}*|lokal\p{L}*|локал\p{L}*|imov\p{L}*|имот\p{L}*|ponud\p{L}*|понуд\p{L}*|opci\p{L}*|опци\p{L}*|apartman\p{L}*|апартман\p{L}*)/iu;
// A LIST is asked for, not a single comparison echo („dali e poevtino?“ keeps
// its own lane).
const EXTREME_SERVE_RE =
  /(?<![\p{L}\p{N}])(?:daj|дај|pokazi|покажи|pokazete|покажете|imash|имаш|imate|имате|baram|барам|sakam|сакам|site|сите|ponudi|понуди|opcii|опции|stanovi|станови|kukji|куќи)/iu;
// A BARE LIST ask — „покажи ги сите“, „што има (станови)“. It needs a serve
// verb or a plural noun: the area-have lane owns „што има во Карпош?“
// (no noun), and its cards must not be replaced by a price list.
const EXTREME_LIST_RE = /(?:^|[\s,.:;!?])(?:site|сите|sto\s+ima|што\s+има)(?![\p{L}\p{N}])/iu;
const EXTREME_LIST_NOUN_RE =
  /(?<![\p{L}\p{N}])(?:stanovi|станови|kukji|куќи|lokali|локали|garazhi|гаражи|apartmani|апартмани|opcii|опции|ponudi|понуди|ploc\p{L}*|плац\p{L}*)(?![\p{L}\p{N}])/iu;
const EXTREME_LIST_ASK_RE = /(?<![\p{L}\p{N}])(?:pokazi|покажи|pokazete|покажете|daj|дај|pokazi\s+gi|покажи\s+ги)(?![\p{L}\p{N}])/iu;
// The message must ASK — „najevtinata e 300“ is a statement, not a request.
const EXTREME_ASK_RE = /\?|(?:koj|кој|koi|кои|sto|што|daj|дај|pokazi|покажи|kaz|каж|kolku|колку|sakam|сакам|pocni|pochni|почни)/iu;

/** Strip the thousands separators the feed/client writes („1.286“ → 1286). */
const parsePriceNumber = (raw: string): number | undefined => {
  const n = Number(raw.replace(/[.\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

// A CAP/BUDGET word before the figure makes it a SEARCH limit („stan do
// 90.000 evra“), never a lookup for the flat AT that price.
const VALUE_CAP_PREFIX_RE =
  /(?<![\p{L}\p{N}])(?:do|до|pod|под|okolu|околу|oko|најмногу|najmnogu|max|испод|ispid|до|под)\s*$/iu;

/** The price a message uses as its REFERENCE (comparative threshold or the
 *  figure to look up). A spelled per-м² unit wins; a whole price beside a
 *  property noun is the `total` arm (the caller decides on the segment). */
export function extractPriceReference(text: string): { value: number; total?: boolean } | undefined {
  for (const src of [text, normalizeMc(text)]) {
    const who = EXTREME_WHO_RE.test(src);
    const m = PER_SQM_VALUE_RE.exec(src);
    const n = m ? parsePriceNumber(m.groups?.sqm ?? m.groups?.sqm2 ?? '') : undefined;
    if (n !== undefined && !VALUE_CAP_PREFIX_RE.test(src.slice(0, m!.index))) return { value: n };
    const t = TOTAL_VALUE_RE.exec(src);
    const tn = t ? parsePriceNumber(t.groups?.total ?? '') : undefined;
    // A whole price needs a property noun beside it — or a WHO-ask over the
    // figure („1286 evra — koj e?“), which is unambiguously a lookup.
    if (tn !== undefined && (EXTREME_PROPERTY_NOUN_RE.test(src) || who)
      && !VALUE_CAP_PREFIX_RE.test(src.slice(0, t!.index))) return { value: tn, total: true };
    // BARE figure — „od 1286“, „koj e stanot 1286“. The price context or a
    // 4+ digit figure is what separates it from an EB / a count.
    const b = BARE_VALUE_RE.exec(src);
    const bn = b ? parsePriceNumber(b.groups?.bare ?? '') : undefined;
    if (bn !== undefined && (who || PRICE_CONTEXT_RE.test(src)) && bn >= 1000
      && !VALUE_CAP_PREFIX_RE.test(src.slice(0, b!.index))) return { value: bn };
  }
  return undefined;
}

/** The extreme/band lookup a price question carries, or undefined. */
export function extractPriceExtremeQuery(text: string): PriceExtremeQuery | undefined {
  const raw = text.toLowerCase();
  const norm = normalizeMc(text).toLowerCase();
  const ref = extractPriceReference(text);
  // Comparative first: „poevtini od 1.200 evra za m2“ quotes a REFERENCE, not
  // the flat at 1.200 — the value arms below would answer the wrong question.
  const cheaper = matchesBoth(EXTREME_CHEAPER_RE, text);
  const dearer = matchesBoth(EXTREME_DEARER_RE, text);
  if ((cheaper || dearer) && ref && matchesBoth(EXTREME_SERVE_RE, text)) {
    return { mode: cheaper ? 'cheaper' : 'dearer', value: ref.value, total: ref.total };
  }
  // „почни од поефтините“ / „кои се поефтини“ name NO reference but still ask
  // for an ORDER — the same ends as the superlatives, so they map onto them
  // (a bare „дај поевтино“ stays with the cheaper-search ladder).
  if ((cheaper || dearer) && matchesBoth(EXTREME_ORDER_RE, text)) {
    return { mode: cheaper ? 'cheapest' : 'expensive' };
  }
  // „najpristapni/najpovolni ceni“ — the accessible end of the scale, mapped
  // onto cheapest (the [02:56] capture; the area noun keeps the family
  // away from the cheap-search funnel).
  if (matchesBoth(EXTREME_ACCESS_CHEAP_RE, text) && matchesBoth(EXTREME_AREA_NOUN_RE, text)) {
    return { mode: 'cheapest' };
  }
  if (matchesBoth(EXTREME_LOW_PRICE_RE, text)) return { mode: 'cheapest' };
  if (matchesBoth(EXTREME_HIGH_PRICE_RE, text)) return { mode: 'expensive' };
  // „ПОКАЖИ ГИ СИТЕ / ШТО ИМА“ is a LIST ask with no superlative: the lane
  // serves the batch cheapest-first (5 cards + a continuation queue) instead
  // of the ordinary two-card options batch.
  if (matchesBoth(EXTREME_LIST_RE, text)
    && (matchesBoth(EXTREME_LIST_NOUN_RE, text) || matchesBoth(EXTREME_LIST_ASK_RE, text))) {
    return { mode: 'cheapest' };
  }
  const v = raw.match(EXTREME_VALUE_RE) ?? norm.match(EXTREME_VALUE_RE);
  if (v) {
    const n = parseInt(v[1], 10);
    if (Number.isFinite(n) && n > 0) return { mode: 'value', value: n };
  }
  if (ref) return { mode: 'value', value: ref.value, total: ref.total };
  if (matchesBoth(EXTREME_CHEAP_RE, text)) return { mode: 'cheapest' };
  if (matchesBoth(EXTREME_EXPENSIVE_RE, text)) return { mode: 'expensive' };
  return undefined;
}

/** True when the client asks for the cheapest/most expensive property (or for
 *  the one at a quoted figure). */
export function detectPriceExtremeAsk(text: string): boolean {
  if (!extractPriceExtremeQuery(text)) return false;
  return matchesBoth(EXTREME_ASK_RE, text);
}

// Comparison help: the client asks to compare two properties.
const COMPARISON_RE =
  /(?:што\s+е\s+(?:подобро|посигурно|подобра|побргзо|поевтино|поскапо|поголемо|помало)|(?:кој|која|кое)\s+е\s+(?:подобро|посигурно|подобра|побргзо|поевтин|поевтино|поскапо|поголем|поголемо|помал|помало|популарно|барано)|(?:кој|која|кое)\s+(?:ќе\s+ми\s+(?:одговара|биде\s+подобар)|е\s+(?:подобар|добар|погоден))|спореди|сравни|compare|which\s+(?:is\s+)?(?:better|cheaper|bigger|smaller|newer)|whats\s+(?:the\s+)?(?:difference|better|best)|пониско|поскапо|поголемо|помало|подобро|е\s+пониско|е\s+поскапо|е\s+поголемо|е\s+помало|е\s+подобро|poеftino|pockapo|pogolemo|pomalo|podobro|lower|higher|bigger|smaller)/iu;

// A COMMAND TO MAKE A COMPARISON IS THE SAME ASK (the [09:15] V16K11 capture):
// «NAPRAJ MI SPOREDBA SO PONUDENITE PRETHODNO» — the NOUN «споредба» (and its
// plural, and the verbs «спореди/сравни/пореди/uporedi» typed with a v/f slip)
// was in no arm, so a request for a side-by-side of the flats on the table
// reached the stock lanes and was answered with a landmark sentence. The verb
// families are stems so every inflection («споредбата», «споредби», «споредив»,
// «споредувам») counts, and the noun stem «споредб» can never match an ordinal
// («според» is a different stem and stays out).
const COMPARISON_COMMAND_RE =
  /(?<![\p{L}\p{N}])(?:споредб|sporedb|споредув|sporeduv|спореден|sporeden|спореди|sporedi|сравн|sravn|споредува|sporeduva|упорeд|upored|поредб|poredb|compar)\p{L}*/iu;

/** True when the client asks to compare properties. */
function detectComparisonImpl(text: string): boolean {
  // BUDGET-UP veto (the [25:2x] queue): the bare upward ask (
  // "DAJ NESTO POSKAPO TOGAS") hits COMPARISON_RE's bare поскапо arm on its
  // way to the search machinery — comparison is an EVAL class about two
  // properties on the table, never a search instruction.
  if (detectBudgetUpAsk(text)) return false;
  // …and neither is a STOCK SEARCH that happens to carry a comparative
  // adjective (the lane sweep): «sakam stan podobar od ovoj do 95000 vo
  // aerodrom» asks for a better FLAT, not for a diff of two on the table.
  if (!adviceLaneAdmits('COMPARISON', text)) return false;
  // A "SHOW ME …" ASK IS A SEARCH, NOT A DIFF (the route-drift replay):
  // «POMALO NESTO DO 300EVRA» (see-offers) and «A NESTO POSKAPO DO 1000 EVRA»
  // (the raise-the-cap widen class) both hit COMPARISON_RE's bare comparative
  // arms — the search lanes own them, and a diff of two rows is not the answer.
  if (detectSeeOffers(text) || detectExplicitWiden(text)) return false;
  return matchesBoth(COMPARISON_RE, text) || extFires('comparison', text);
}

/** AN EXPLICIT «MAKE ME A COMPARISON» IS ITS OWN ASK (the [09:15] V16K11
 *  capture): «NAPRAJ MI SPOREDBA SO PONUDENITE PRETHODNO», «направи ми
 *  споредба», «спореди ги». The general comparison family (`detectComparison`)
 *  is the LLM's judgment lane — «која е подобра вредност?» has its own ranking
 *  lane — so the deterministic table diff may only claim the EXPLICIT command,
 *  never every comparative adjective. */
function detectComparisonRequestImpl(text: string): boolean {
  if (matchesBoth(COMPARISON_COMMAND_RE, text)) return true;
  // The fused spacing variant ("направиспоредба", "napravisporedba") glues
  // the verb to the noun so the word-boundary lookbehind cannot fire.
  const compact = normalizeMc(text).toLowerCase().replace(/\s+/gu, '');
  return /(?:споредб|sporedb|споредув|sporeduv|спореди|sporedi|сравн|sravn|упоред|upored|поредб|poredb|compar|цомпар)/u.test(compact);
}

// Feature question after a property was shown: the client asks about a feature.
const FEATURE_RE =
  /(?:има\s+ли\s+(?:паркинг|лифт|кујна|тераса|башта|двор|orman|klima|garazha|garage|lift|elevator|kujna|kitchen|terasa|terrace|yard|balkon|orman|ormar|klima|centralno|kamin|solarni|alarm|video|security)|(?:дали|е\s+ли)\s+(?:е\s+)?(?:реновиран|новоградба|стар|нов)|е\s+ли\s+(?:реновиран|новоградба|стар|нов)|newly\s+renovated|renovated|new\s+build|(?:паркинг|лифт|кујна|тераса|двор|balkon|orman|klima|garazha|garage|lift|elevator|kujna|kitchen|terasa|terrace|yard|orman|ormar|klima|centralno|kamin|solarni|alarm|video|security)\s+(?:ли|да|е|има|ќе\s+има|би\s+имало)|energy\s+(?:class|rating|efficien)|енергетска\s+(?:класа|ефикасност|рејтинг)|колку\s+(?:квадрати|м2|квадратни)|колку\s+е\s+(?:голем|големина)|колку\s+(?:спални|соби)|колку\s+е\s+(?:голем|големина)|spalni|sobi|kvadrati|kolku\s+(?:spalni|sobi|kvadrati)|колку\s+спални|колку\s+соби|колку\s+квадрати|колку\s+м2|спални(?:\s|$)|соби(?:\s|$)|кујна(?:\s|$)|тераса(?:\s|$)|лифт(?:\s|$)|паркинг(?:\s|$)|garage(?:\s|$)|lift(?:\s|$)|kitchen(?:\s|$)|bedroom(?:\s|$)|parking(?:\s|$))/iu;

// AREA + SPECS (the [22:42] capture): „DEBAR MAALO , DVE SPALNI ?“ names a
// NEIGHBOURHOOD and a bedroom count in one breath. That is the client pivoting
// the hunt to another area — FEATURE_RE's bare „spalni“/„соби“ arms claimed it
// and the FEATURE_ASK lane answered with the owner-contact script („Кои
// карактеристики Ви се од суштинско значење?“, „ќе стапам во контакт со
// сопственикот“) for a flat nobody was discussing. A size spec is a NUMBER
// bound to bedrooms/rooms or square metres — „kolku spalni ima stanot vo
// centar?“ carries no number and stays a genuine feature question.
const SIZE_SPEC_RE =
  /(?<![\p{L}\p{N}])(?:(?:едно|една|еден|две|два|три|четири|пет|шест|edna|eden|dve|dva|tri|cetiri|pet|sest|\d)[\s-]*(?:спални|spalni|соби|sobi)|(?:спални|spalni|соби|sobi)[\s-]*\d|(?:над|nad|do|под|pod|okolu|околу)[\s-]*\d+[\s-]*(?:м2|m2|квадрати|kvadrati)|\d+[\s-]*(?:м2|m2)(?![\p{L}\p{N}]))/iu;

/** A named city area together with a size spec — a SEARCH pivot, never a
 *  per-property feature question. Areas come from the same table
 *  detectLocation uses, so this works with the feed down. */
export function namesAreaWithSize(text: string): boolean {
  if (!SIZE_SPEC_RE.test(text)) return false;
  return KNOWN_NEIGHBORHOODS.some(loc => locMatches(text, loc));
}

/** True when the client asks about a specific property feature.
 *  Parking is matched by the morphology family (hasParkingWord) rather than
 *  the phrase table — it catches „паркирање“, „паркинзи“, „паркиралиште“ and
 *  one-slip typos the literal arms never saw. */
export function detectFeatureAsk(text: string): boolean {
  // A REQUIREMENTS STATEMENT ("mi treba stan so dve spalni …, ne garsonjeri i
  // kukji") is search criteria, never a per-property feature question — the
  // owner-contact lane must not own it.
  if (detectCriteriaStatement(text)) return false;
  // A SIZE WAIVER IS A CRITERION ANSWER, NOT A FEATURE QUESTION (the [23:35]
  // capture): «NEBITNI SE SPALNITEE. TI REKOV» — the client repeating that the
  // bedrooms do not matter — matched FEATURE_RE on the word «спални» and the
  // owner-contact script answered it («Ќе ја побарам оваа информација директно
  // од сопственикот…»), so a released criterion was escalated to the owner and
  // the funnel stalled. The waiver owns its message; feature asks about a
  // flat's details still do.
  if (detectSizeWaived(text)) return false;
  // A CRITERIA ANSWER IS NOT A FEATURE QUESTION (the route-drift replay):
  // «40 KVADRATI, DO 500 EVRA» and «DO 500 KVADRATI, IMAM 500000 EVRA BUDJET»
  // state the search — FEATURE_RE's bare «квадрати» arm answered them with the
  // owner-contact script. A real feature question is an ASK («DALI IMA
  // TERASA?», «kolku kvadrati ima?»), so specs + no question is the veto —
  // the shared row (ADVICE_GATES.FEATURE_ASK).
  if (!adviceLaneAdmits('FEATURE_ASK', text)) return false;
  // An AREA + SIZE message („DEBAR MAALO , DVE SPALNI ?“) is a search in that
  // area, not a question about one flat's features.
  if (namesAreaWithSize(text)) return false;
  return matchesBoth(FEATURE_RE, text) || hasParkingWord(text) || extFires('feature-ask', text);
}

// Result-set question — "SAMO OVIE DVA STANA GI IMATE SO DVE ILI TRI SPALNI ?"
// (23:59): the client asks about the RESULTS JUST SHOWN, not about one
// property's features. Answerable from the feed in memory — counting listings
// never needs the owner. Guarded against the FEATURE_RE overlap by requiring
// a result-set anchor (bare plural "овие/тезе стана" or "колку такви") and
// NOT a property-type singular ("овој стан" is one property).
export function detectResultSetQuestion(text: string): boolean {
  // Result-set anchor: a plural demonstrative over the shown batch, or an
  // explicit "how many (of them)" probe. Unicode boundaries throughout —
  // JS \b never binds around Cyrillic.
  if (!/(?:^|[\s,.:;!?])(?:ovie|ovaa\s+dv[ae]|tezi|тезе|овие|колку\s+такви|kolku\s+takvi|колку|kolku)(?![\p{L}\p{N}])/iu.test(text)) return false;
  // A DEFINITE-SINGULAR property reference ("ovoj stan", "станот") means the
  // question is about ONE property — the feature lane owns it.
  if (/(?:^|[\s,.:;!?])(?:ovo[ji]|ovaa|този|оваа|станот|stanot)(?![\p{L}\p{N}])/iu.test(text)) return false;
  // Must carry a size predicate and be a question.
  return /(?:спалн|spaln|соб|sob|kvadrat|квадрат)/iu.test(text) && /\?/u.test(text);
}

/**
 * Build the classifier event from deterministic slots. STAY when nothing was
 * detected; REJECTED against shown offers (property states) AND against the
 * current direction in the intake states ("не барам стан", "нешто друго" —
 * the handler pivots to ask what the client DOES want); a full criteria set
 * becomes SEARCH_REQUESTED (straight to presentation); service alone is
 * INTENT_DECLARED; anything partial is DETAILS_PROVIDED so discovery asks for
 * the missing pieces.
 */

/**
 * Single source of truth: does this message need the FSM (classifier)?
 *
 * Every detector whose output produces an FSM event type (INTERESTED,
 * SEARCH_REQUESTED, FEE_AGREED, etc.) or triggers a handler-level state
 * transition (WHERE_IS → landmark rotation, VISIT_CANCEL → closing, etc.)
 * must be listed here. Messages matching ANY of these detectors bypass the
 * fast-path interceptors and go through the classifier → FSM pipeline.
 *
 * WHY: when dispatchSimple fires before the classifier, it can accidentally
 * swallow FSM-triggering messages (e.g. "договори ми посета" matched
 * documents.ask instead of visit interest). This function prevents that by
 * blocking ALL FSM-triggering messages from the fast path in one place.
 *
 * Informational-only detectors (offtopic, defer, negotiate, provision.*,
 * documents, mortgage, fee.why, investment.opinion, etc.) are NOT listed
 * — they produce bank-backed answers without FSM transitions.
 */
export function fsmRequired(text: string): boolean {
  // The working-hours question rides the simple-detector lane (banked
  // answer) — the day token inside it must not be read as a visit slot.
  if (detectWorkdaysQuestion(text)) return false;
  // An owner-contact HOLD ("NE GO KONTAKTIRAJ USTE", "NE SME SE
  // DOGOVORILE") rides the fast hold lane — it must NOT be read as agreement
  // (the bare "kontaktiraj" token) nor sent down the FSM funnel.
  if (detectOwnerContactHold(text)) return false;
  // Fee-EXPLANATION families (the [12:40] serve): the multiplication
  // total-cost math ("ako gledam 10 stana toa se 5000 od moj djeb") carries
  // the look-verb "gledam" — fsmRequired read it as visit interest and forced
  // the full path, where the INTERESTED verdict advanced idle→closing. The
  // fast explanation lane owns this family; the FSM never needs it.
  if (detectFeeTotalCost(text)) return false;
  // The fee-AMOUNT question ("kolku e za poseta?") carries the visit word
  // "poseta"/"razgleduvanjeto", so fsmRequired read it as visit interest and
  // forced the full path — where the price-ask leg answered with the PROPERTY
  // price. The fast fee lane discloses the fee; the FSM never needs it.
  if (detectFeeAmountAsk(text)) return false;
  // RENT-COMMISSION resistance ("50% E MNOGU", "NE SAKAM DA PLATAM PROVIZIJA")
  // carries a figure or a payment verb that would also read as a criteria/
  // refusal event. It is fee-topic traffic with its OWN ladder — the fast
  // provision lane owns it, and (the isolation contract) the visit-fee counter
  // must not move because of it.
  if (detectProvisionResistance(text)) return false;
  // A DEFERRAL WITH NO SEARCH IN IT OWNS THE TURN (the [10:16] V16K11 burst):
  // «skapo e mnogu / ke ve kontaktiram ako se odlucam» — the complaint set
  // `pricePriority`, the classifier merged it with the session's own service /
  // location / bedrooms and `buildEvent` rebuilt a SEARCH_REQUESTED, so a client
  // who had just said he would call back was interrogated for the m² and price
  // of a flat she had described a minute earlier (the live box's locate ask).
  // detectDefer already stands down on a stock search («ke se javam podocna,
  // baram stan do 80000 vo aerodrom» still reaches the funnel), and a FEE NAG
  // keeps its own ladder (§2) — a goodbye is only a goodbye.
  if (detectDefer(text) && !detectFeeNag(text)) return false;
  // The result-set question rides the FSM lane in presentation — the count
  // answer needs the candidate pool, not a canned fast-path line.
  if (detectResultSetQuestion(text)) return true;
  // INTAKE WITH A LANDMARK ANCHOR (the [13:29] capture): «ZDRAVO, MI TREBA
  // STANCE VO BLIZINA NA BUNJAKOVEC» carries the flat NEED and a PLACE, but no
  // service and no criterion — every detector below went quiet, the
  // learned-recall bank served a stored apology, the anchor never reached the
  // session, and the next turn asked «во која населба?» about the
  // neighborhood the client had already pointed at. A need + a named place is
  // funnel traffic: the discovery block resolves the landmark to the feed's
  // own area (Bunjakovec → Центар) and the funnel asks bedrooms + budget.
  {
    const intake = extractSlots(text);
    if (intake.need && extractPoiWish(text, { withCriteria: true })) return true;
  }
  return detectService(text) !== undefined
    || detectBothServices(text)
    || detectVisitInterest(text)
    || detectPropertyInterest(text)
    || detectPropertyDescription(text)
    || detectSeeOffers(text)
    || detectAvailabilityAsk(text)
    || detectDrugAlternative(text)
    || detectSuggestAlternatives(text)
    || detectLocationNag(text)
    || detectVisitCancellation(text)
    || !!detectVisitTime(text)
    || detectVagueTime(text)
    || detectFeePaymentAgreement(text)
    || detectExhaustedFollowUp(text)
    || detectWidenIntent(text)
    || detectAgreement(text)
    || detectRejection(text)
    || detectEyeCatch(text)
    || detectPriceReference(text)
    || detectLocationConfirm(text)
    // [17:14] pomalo size-intent: "NESTO POMALO" is a SEARCH instruction
    // (smaller than shown — could be garsonjera OR 1-bedroom), never a canned
    // fast-path line. It must reach the classifier so the pomalo ask fires.
    || detectPomaloAsk(text);
}

export function buildEvent(state: State, slots: DetectedSlots): Event {
  const { service, location, bedrooms, sqm, business, house, residential, budget, anywhere, need, rejected, sizeWaived, pricePriority, garsonjera, plac, yard, bedroomsMin, bedroomsMax, sqmRate } = slots;
  const has = !!(service || location || bedrooms || budget || sqmRate || sqm || anywhere || sizeWaived || pricePriority || garsonjera || plac || yard || (bedroomsMin && bedroomsMax));
  // EITHER RESIDENTIAL TYPE counts as a direction (the [23:49]/[23:50] capture):
  // «за живеење» and «стан или куќа» answer the category question — they must
  // never be dropped as «no type» (that made the turn a STAY and the funnel
  // asked the type again).
  const hasType = !!(plac || yard || house || business || residential);
  // A rejection is honored ONLY when the message carries NO new direction —
  // "не барам стан, барам куќа" names a new type, which wins over the denial.
  // Checked BEFORE the STAY guard so a pure denial ("не барам стан", nothing
  // extracted) still becomes REJECTED instead of dead-ending as STAY.
  if (rejected && !hasType && !need
    && ['idle', 'intent', 'discovery', 'property_locate', 'property_query', 'presentation', 'closing'].includes(state)) {
    return { type: 'REJECTED', service, location, bedrooms, sqm, business, house, residential, budget, plac, yard };
  }
  // house/business/plac/yard count as a direction even with no other detail —
  // "не барам стан, барам куќа" must become a house request, not STAY.
  if (!has && !need && !hasType) return { type: 'STAY' };
  // Commercial spaces complete with size (м²) instead of bedrooms; a house
  // completes with bedrooms like any apartment. "Било каде" (anywhere) satisfies
  // the location criterion AND waives the bedroom requirement — a flexible
  // client gets the budget-driven city-wide presentation ("bilo kade do 250"
  // → rent options till 250, from the most popular neighborhoods), instead of
  // being asked for a location/bedrooms they explicitly didn't care about.
  // sizeWaived: bedrooms waived — "големината не ми е битна"
  // pricePriority: budget optional — "што поевтино" → sort by price, search now
  // garsonjera: the studio category itself satisfies the size criterion —
  // "garsonjera mi treba" never triggers a bedrooms question (19:34).
  const bedroomsOk = business ? sqm : (bedrooms || (bedroomsMin && bedroomsMax) || anywhere || sizeWaived || garsonjera || plac || yard);
  // A €/m² ceiling IS a money criterion (the [02:09] capture): the client
  // capped the rate, so the funnel owes him stock under that rate, not a
  // "колку евра" question he already answered.
  const budgetOk = budget || sqmRate || pricePriority;
  const complete = service && (location || anywhere)
    && bedroomsOk && budgetOk;
  if (complete) {
    return { type: 'SEARCH_REQUESTED', service, location, bedrooms, bedroomsMin, bedroomsMax, sqm, business, house, residential, budget, sqmRate, anywhere, sizeWaived, pricePriority, garsonjera, plac, yard };
  }
  if (service && !location && !bedrooms && !budget && !sqmRate && !sqm && !anywhere && !sizeWaived && !pricePriority && !garsonjera && !plac && !yard) {
    return { type: 'INTENT_DECLARED', service, business, house, residential, plac, yard };
  }
  // A bare need ("ми треба стан", "MI TREBA STANCE") with NOTHING extracted:
  // INTENT_DECLARED with no service — routes idle -> discovery, where the
  // intent question is asked instead of dead-ending in idle. When any detail
  // WAS extracted (location, bedrooms…), normal DETAILS_PROVIDED applies.
  if (need && !has) {
    return { type: 'INTENT_DECLARED', service: undefined, business, house, residential, plac, yard };
  }
  return { type: 'DETAILS_PROVIDED', service, location, bedrooms, bedroomsMin, bedroomsMax, sqm, business, house, residential, budget, sqmRate, anywhere, sizeWaived, pricePriority, garsonjera, plac, yard };
}


// Both services: client wants BOTH buy and rent.
const BOTH_SERVICES_RE = /(?:^|\s)(?:i\s+тоа\s+i\s+тоа|i\s+за\s+двете|за\s+двете|и\s+тоа\s+и\s+тоа|и\s+за\s+двете|за\s+двете|i\s+купам\s+i\s+киријам|и\s+купам\s+и\s+кирија|кедето|ке\s+треба(?:ат)?|ќе\s+треба(?:ат)?|сакам\s+(?:[iи]\s+)?(?:купам|киријам)|сакам\s+(?:и\s+)?(?:купам|кирија)|две\s+работи|две\s+работи|купување\s+i\s+изнајмување|купување\s+и\s+изнајмување|i\s+купувам\s+i\s+изнајмувам|и\s+купувам\s+и\s+изнајмувам|ке\s+купам\s+i\s+киријам|ќе\s+купам\s+и\s+кирија|моз(?:[еe]|ам|хе|ххе?|ззе?)\s+да\s+куп(?:ам|увам).*?моз(?:[еe]|ам|хе|ххе?|ззе?)\s+(?:[iи]\s+)?да\s+изн(?:ајм(?:увам|ам|ат|аме)|ајм(?:ување))|може\s+да\s+куп(?:ам|увам).*?може\s+(?:и\s+)?да\s+изн(?:ајм(?:увам|ам|ат)|ајмување)|моз(?:[еe]|ам|хе|ххе?|ззе?)\s+да\s+(?:го\s+)?изн(?:ајм(?:увам|ам|ат|аме)|ајм(?:ување)).*?моз(?:[еe]|ам|хе|ххе?|ззе?)\s+(?:[iи]\s+)?да\s+(?:го\s+)?куп(?:ам|увам)|може\s+да\s+(?:го\s+)?изн(?:ајм(?:увам|ам|ат)|ајмување).*?може\s+(?:и\s+)?да\s+куп(?:ам|увам))/iu;
// BOTH MARKETS, UNDECIDED (the [12:02] live capture): «VIDI, MOZDA KJE KUPAM,
// MOZDA KJE IZNAJMAM, ZAVISI». The client names BOTH markets and says out loud
// that he has not chosen; the sentence list above only knew the conjunctive
// forms («i kupam i kirijam»), so the buy word won by ORDER and the search was
// pinned to sale — the funnel then read his «DO 1500 EVRA» as a purchase cap
// (1.500.000 €) and found no business space for sale, while five rentals sat in
// the same area inside 1.500 € a month. A market that is named but not decided
// is the DUAL search, exactly like «i za dvete».
//
// The grammar is THREE independent facts in one message, never an order:
//   • a BUY marker («куп-»/«kup-», boundary-anchored so «скупи»/«skupi» = pricey
//     is not a purchase);
//   • a RENT marker («изнајм-»/«iznajm-», «кириј-»/«kirij-», «најмам»,
//     «rentam» — the bare «најм» stem is left out: «најмал» = smallest);
//   • an UNCERTAINTY marker («можда/можеби», «не знам», «зависи», «дали»,
//     «ќе видиме», «одлучив»).
// A single market with a hedge («MOZDA KJE KUPAM STAN») stays a plain buy.
// THE FIRST-PERSON INTENT ONLY, never the market NOUN: «DALI E ZA KUPUVANJE ILI
// IZNAJMUVANJE?» asks which market the FLAT is in — it names no intention and
// must never reopen a settled search (the same reason the conjunctive list
// spells verbs). Gerunds/participles («-ување», «-nje») are deliberately out.
const MARKET_BUY_L = '(?<![\\p{L}])(?:куп(?:ам|увам|уваме|име|ував|увавме)|kup(?:am|uvam|uvame|ime|uvav|uvavme))';
const MARKET_RENT_L = '(?<![\\p{L}])(?:изнајм(?:ам|увам|уваме|име|ував|увавме)|iznajm(?:am|uvam|uvame|ime|uvav|uvavme)|кириј(?:ам|аме|амe|авам)|kirij(?:am|ame|avam)|најмам|најмаме|najmam|najmame|rent(?:am|ame|iram|irav))';
const MARKET_UNDECIDED_L = '(?:можда|можеби|mo[zž]da|mo[zž]ebi|не\\s+знам|ne\\s+znam|neznam|зависи|zavisi|дали|dali|ќе\\s+видиме|kje\\s+vidime|ke\\s+vidime|одлуч\\p{L}*|odluc\\p{L}*)';
const UNDECIDED_MARKET_RE = new RegExp(
  `^(?=[\\s\\S]*${MARKET_BUY_L})(?=[\\s\\S]*${MARKET_RENT_L})(?=[\\s\\S]*${MARKET_UNDECIDED_L})`, 'iu');

function detectBothServicesImpl(text: string): boolean {
  // FIRST-PERSON VERBS ONLY (the market-noun contract above): the shared
  // BUY_RE/RENT_RE also matches «купување/изнајмување» in «дали е за купување
  // или изнајмување?», which asks which market the FLAT is in, not an
  // undecided intention. A fused prefix («DAKUPAM», «сакамдакупам») is allowed
  // only when it directly leads the verb; negated service words are stripped.
  const verbProbe = stripNegatedServiceWords(`${text}\n${normalizeMc(text)}`);
  const prefixL = '(?:да|da|сакам|sakam|сака|saka|барам|baram|бара|bara|ќе|kje|ke|би|bi)(?:\\s+)?';
  const verbBuy = new RegExp(
    `(?:^|(?<![\\p{L}]))(?:${prefixL})*(?:куп(?:ам|увам|уваме|име|ував|увавме)|kup(?:am|uvam|uvame|ime|uvav|uvavme))(?![\\p{L}])`,
    'iu',
  ).test(verbProbe);
  const verbRent = new RegExp(
    `(?:^|(?<![\\p{L}]))(?:${prefixL})*(?:изнајм(?:ам|увам|уваме|име|ував|увавме)|iznajm(?:am|uvam|uvame|ime|uvav|uvavme)|кириј(?:ам|аме|авам)|kirij(?:am|ame|avam)|најмам|најмаме|najmam|najmame|rent(?:am|ame|iram|irav))(?![\\p{L}])`,
    'iu',
  ).test(verbProbe);
  return matchesBoth(BOTH_SERVICES_RE, text) || matchesBoth(UNDECIDED_MARKET_RE, text)
    || (verbBuy && verbRent) || extFires('both-services', text);
}

/** «I DVETE» — the BARE answer to the two-option market question (the operator's
 *  [12:23] capture): Lina asked «дали за Вас е подобро купување или
 *  изнајмување?» and the client answered «I DVETE». The long list above only
 *  knows the sentence forms («i za dvete», «i kupam i kirijam»), so the answer
 *  fell through the whole chain and the market question was re-asked twice.
 *
 *  SEPARATE FROM `detectBothServices` ON PURPOSE: a message that CONTAINS
 *  «двете» mid-sentence is usually about the two flats on the table («овие
 *  двете не се лоши»), and reading that as a market declaration would reopen a
 *  settled search. This reader fires only when the message IS the answer — the
 *  pronoun alone, optionally with the polite padding a client types
 *  («I DVETE», «двете», «да, и двете», «i ednoto i drugoto»).
 *  The conjunctive market forms («i kupuvanje i iznajmuvanje») are sentences
 *  and belong to `detectBothServices`. */
export function detectBareBothAnswer(text: string): boolean {
  const normal = normalizeMc(text)
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normal) return false;
  const bare = normal
    .replace(/^(?:da|да|pa|па|ok|ок|dobro|добро)\s+/iu, '')
    // The polite padding survives normalisation in EITHER spelling
    // (normalizeMc folds «MOZE» to «мозе», not «може»).
    .replace(/\s+(?:moze|мозе|може|taka|така|ve molam|ве молам)$/iu, '')
    .trim();
  return /^(?:(?:i|и)\s+)?(?:dvete|двете)$/u.test(bare)
    || /^(?:i|и)\s+(?:ednoto|едното)\s+(?:i|и)\s+(?:drug\p{L}*|друг\p{L}*)$/u.test(bare);
}

// Visit cancellation: the client or owner says they can't make it.
// BOUNDED NEGATIONS (the [21:56] capture): the unbounded «не мозам» matched
// INSIDE «попладне мозам» — normalizeMc folds «POPLADNE MOZAM» to «попладне
// мозам», so the «…дне мозам» substring read as a negation and the visit was
// cancelled while the client was OFFERING a term. Every negation arm now needs
// word boundaries.
// The «отказ» arms are PREFIXES on purpose: the whole-word form missed the
// inflections clients actually type — normalizeMc folds «OTKAZETE JA POSETATA»
// to «отказете ја посетата», which the old «откажи|откази» never matched, so a
// plainly-worded cancellation was not a cancellation at all (the [21:57]
// family answered Lina's which-visit question with exactly this phrase).
const CANCEL_RE = /(?:(?<![\p{L}\p{N}])(?:не\s+можам|неможам|не\s+мозам|ne\s+mozam|не\s+сум|не\s+сакам|не\s+доаѓам)(?![\p{L}\p{N}])|откаж|отказ|otkaz|цанцел|цанцелед|цанцеллед|само\s+да\s+те\s+извести|бол(?:ен|на|ест)|дојде\s+работа|имам\s+проблем|не\s+مى\s+е\s+полесно|жал|поплаќа|поплаки|болест|одлагам|одложувам|odlagam|odlozhuvam)/iu;
// The EXPLICIT cancel tokens — the only ones allowed to cancel a visit. Kept
// apart from the fuzzy CANCEL_RE because the fuzzy arms («поплаќа», «болен»,
// «имам проблем», «жал»…) can appear in a message that PROPOSES a term, and
// such a message is scheduling language, not a cancellation (the [21:56]
// capture cancelled a client's visit on exactly that kind of turn).
const EXPLICIT_CANCEL_RE =
  /(?:(?<![\p{L}\p{N}])(?:откаж|отказ|otkaz)|(?<![\p{L}\p{N}])(?:не\s+можам|неможам|ne\s+mozam|не\s+мозам|не\s+сум\s+во\s+можност)(?![\p{L}\p{N}])|одлагам|odlagam|одложувам|odlozhuvam|(?<![\p{L}\p{N}])(?:болен|bolen|болна|bolna|болест|bolest)(?![\p{L}\p{N}])|дојде\s+работа|dojde\s+rabota|имам\s+проблем|imam\s+problem|се\s+извинувам|se\s+izvinuvam)/iu;

/** True when the message itself carries a cancel token (never a fuzzy match). */
export function detectExplicitCancel(text: string): boolean {
  return EXPLICIT_CANCEL_RE.test(text);
}

/** True when the message PROPOSES a viewing term: a day plus a time window or
 *  clock, a bare "после N", or a bare clock. Used to keep scheduling language
 *  out of the cancellation lane — a proposal is the opposite of a cancellation. */
export function proposesVisitTerm(text: string): boolean {
  const windowWord = /(?:попладне|popladne|напладне|napladne|претпладне|pretpladne|утро|utro|навечер|navecher|вечер|vecher|afternoon|morning|evening)/iu.test(text);
  const clockish = /(?<![\p{L}\p{N}])(?:после|posle|по)\s*\d{1,2}(?![\p{L}\p{N}])/iu.test(text)
    || /\d{1,2}\s*(?:часот|casot|ч\.|h\b)/iu.test(text)
    || /\d{1,2}[:.]\d{2}/u.test(text);
  if (clockish) return true;
  return windowWord && hasDayWord(text);
}

export function detectVisitCancellation(text: string): boolean {
  // A PROPOSED TERM IS NOT A CANCELLATION (the [21:56] capture): «CETVRTOK
  // POPLADNE MOZAM POSLE 6» offers Thursday after 18:00, yet the visit was
  // CANCELLED for the client, under a stale appointment's Евидентен број.
  // Scheduling language never cancels unless it carries its OWN cancel token;
  // a message with both halves is a counter-offer, which the handler routes to
  // the scheduling lanes rather than to this detector.
  if (proposesVisitTerm(text) && !detectExplicitCancel(text)) return false;
  return matchesBoth(CANCEL_RE, text) || extFires('visit-cancel', text);
}

function extractSlotsImpl(text: string): DetectedSlots {
  // THE OBSERVED TYPO FOLD (дбе→две, бо→во) runs once for the whole extractor:
  // every detector below sees the canonical spelling.
  text = foldKnownTypos(text);
  const out: DetectedSlots = {};
  const service = detectService(text);
  if (service) out.service = service;
  if (detectBusiness(text)) out.business = true;
  // house is set ONLY when the message actually names a property type (true =
  // куќа, false = explicit стан). A type-less detail message ("DVE SPALNI…")
  // leaves it undefined so the session's established куќа survives.
  // EITHER RESIDENTIAL TYPE FIRST, a named type second (the [23:49]/[23:50]
  // capture): «ЗА ЖИВЕЕЊЕ МИ Е» / «СТАН ИЛИ КУЌА» answer the category with the
  // whole family. detectHouse collapses the union to FALSE ("an explicit
  // стан"), which made the funnel ask «колку спални… во станот» and pool flats
  // only, so the 250 € house in the same neighbourhood was never offered.
  // A NAMED single type still wins (house true/false with no union, no living
  // clause), and business/plac are never residential.
  const residential = detectResidentialNeed(text);
  const house = detectHouse(text);
  if (residential && !out.business && !detectPlac(text) && !detectYardNeed(text)) out.residential = true;
  else if (house !== undefined) out.house = house;
  const beds = detectBedrooms(text);
  if (beds) out.bedrooms = beds;
  // Bedroom RANGE ([09:17]): "edna ili dve" — a flexible answer the single
  // detectors cannot hold. The exact categories (2…3 rooms here) drive the
  // alternating 1-спална/2-спални presentation; the exact slots stay untouched
  // so a later single count ("daj so edna") retires the range cleanly.
  const bedsRange = detectBedroomsRange(text);
  if (bedsRange) {
    out.bedroomsMin = bedsRange.min;
    out.bedroomsMax = bedsRange.max;
    delete out.bedrooms; // a range is NOT a minimum — exact-category semantics
  }
  const sqm = detectSqm(text);
  if (sqm) out.sqm = sqm;
  const budget = detectBudget(text);
  if (budget) out.budget = budget;
  const priceMin = detectPriceFloor(text);
  if (priceMin) out.priceMin = priceMin;
  // THE SAME FIGURE IS NOT ALSO A CAP (the [01:50] capture): «поскапи од
  // 180.000» names ONE number, and the number matcher reads every figure as a
  // budget — a 180 000 floor with a 180 000 ceiling is an empty window. A cap
  // the client states separately («до 200 000») survives.
  if (priceMin && out.budget === priceMin) delete out.budget;
  // THE RATE, NOT A CAP (the [02:09] capture): «PO 1500E ZA KVADRAT» caps the
  // €/m². The same figure must NOT also land in `budget` — a 1.500 € sum buys
  // no flat, so the funnel would claim «нема станови до 1.500 евра» while
  // holding 1.250 €/m² rows. A rate is a BUY metric; on a rent search (or one
  // whose service is not yet known) the figure keeps its money reading.
  const rate = detectSqmRate(text);
  // A PURCHASE-PRICED SQUARE METRE IS THE MARKET (the [17:17] capture): «SO CENA
  // DO 2000 EVRA ZA M2» is a purchase ceiling — no rent on this market reaches
  // 400 €/m² — yet the funnel asked «купување или изнајмување?» of a client who
  // had just named one. THE RULE IS GLOBAL, not a case: any per-m² cap at or
  // above the purchase band answers the market question, exactly like a
  // purchase-sized total (see applySlots). A rent word, a declared rent market
  // and a both-service funnel all win.
  const rateIsPurchase = !!rate && rate >= PURCHASE_MIN_PLAUSIBLE_EUR_PER_SQM;
  if (rateIsPurchase && !out.service && service !== 'rent' && !detectBothServices(text)
    && !/(кириј|изнајм|kirij|iznajm|najm)/iu.test(text)) out.service = 'buy';
  if (rate && service !== 'rent') {
    out.sqmRate = rate;
    // THE RATE'S OWN FIGURE IS NOT ALSO A FLOOR AREA (the [21:33] capture):
    // «ЦЕНА ЗА КВАДРАТ ДО 2000 М2» holds ONE number, and detectSqm read the
    // «М2» after it as a 2.000 м² flat while the rate arm read the same figure
    // as the €/m² ceiling. Two criteria from one figure emptied every pool and
    // the client heard «нема двособни» over the stock he had asked for.
    if (out.sqm === rate) delete out.sqm;
    if (out.budget && Number(String(out.budget).replace(/[^\d]/g, '')) === rate) delete out.budget;
    if (out.countBudget && Number(String(out.countBudget.single).replace(/[^\d]/g, '')) === rate) delete out.countBudget;
  }
  // ALTERNATIVE BUDGET (the [20:08] capture): «so edna do 80000 ili dve do
  // 140000» — one card under the first figure, or two under the second. The
  // event carries BOTH (countBudget) and `budget` keeps the STRICTER one, so
  // every single-card lane is honest by construction; the pair total is
  // enforced where a batch is carved.
  const countBudget = detectCountBudget(text);
  if (countBudget) {
    out.countBudget = countBudget;
    out.budget = countBudget.single;
  }
  // PER-CATEGORY MONEY (the [19:14] capture): «DVOSOBEN MOZE DO 90000 I
  // TROSOBEN DO 150000» is TWO room categories, each with its OWN cap — not
  // one rooms slot plus one budget (that read served two двособни, one of
  // them 20.000 over the cap the client had just named for that category).
  // The categories ride bedroomsMin/Max (the existing alternation ladder) and
  // slots.budget keeps the HIGHEST cap so every other lane is unaffected.
  const catBudgets = detectCategoryBudgets(text);
  if (catBudgets) {
    out.categoryBudgets = catBudgets;
    delete out.bedrooms;
    out.bedroomsMin = catBudgets[0].rooms;
    out.bedroomsMax = catBudgets[catBudgets.length - 1].rooms;
    out.budget = catBudgets.reduce((hi, c) => (Number(c.budget) > Number(hi) ? c.budget : hi), catBudgets[0].budget);
  }
  // PURCHASE MAGNITUDE (the [20:11] sweep): every money slot the message
  // carries, through ONE rule — a small euro cap on a BUY search is thousands.
  // The whole family (budget, either-or pair, per-category caps) is scaled so
  // the lanes can never disagree about the client's money.
  if (service === 'buy') {
    if (out.budget) out.budget = purchaseBudgetMagnitude(out.budget, text);
    if (out.countBudget) {
      out.countBudget = {
        single: purchaseBudgetMagnitude(out.countBudget.single, text),
        pair: purchaseBudgetMagnitude(out.countBudget.pair, text),
      };
    }
    if (out.categoryBudgets) {
      out.categoryBudgets = out.categoryBudgets
        .map(c => ({ ...c, budget: purchaseBudgetMagnitude(c.budget, text) }));
    }
  }
  if (detectAnywhere(text)) out.anywhere = true;
  if (detectApartmentNeed(text)) out.need = true;
  if (detectRejection(text)) out.rejected = true;
  if (detectSizeWaived(text)) out.sizeWaived = true;
  if (detectPricePriority(text)) out.pricePriority = true;
  if (detectGarsonjera(text) && !detectNegatedGarsonjera(text)) {
    out.garsonjera = true;
    // "garsonjera" is a TYPE, not a bedrooms answer: the 19:34 transcript bug
    // ("garsonjera mi treba do 250" → fabricated "1 спална" criterion). A
    // bedroom count survives ONLY when the message also names bedrooms
    // explicitly ("garsonjera so edna spalna"); the heuristic мал-стан 1 is
    // stripped so the funnel speaks about the category, not a спални number.
    if (out.bedrooms === 1 && !/(спалн|spaln|соби|sobi|соба|soba)/i.test(text)) {
      delete out.bedrooms;
    }
  } else if (detectNegatedGarsonjera(text)) {
    // NEGATED studio mention ("NE GARSONJERI I KUKJI"): the studio category
    // must stay UNARMED so the pool keeps ordinary apartments.
    delete out.garsonjera;
  }
  // Land plots and yard needs are CATEGORIES (like garsonjera/house): a plac
  // names the type outright; a yard need implies the house category (a yard
  // in the feed rides only on house rows). Beds/sqm stay — "куќа со двор и
  // две спални" keeps both signals. Explicit other types win over the
  // implication: "деловен простор со двор" stays business, "стан со дворче"
  // stays a flat (ground-floor flats carry yards too), and "плац со двор" is
  // a plac, not a house.
  if (detectPlac(text)) {
    out.plac = true;
    delete out.house;
    delete out.business;
  }
  if (detectYardNeed(text)) {
    out.yard = true;
    if (!out.plac && !out.business && house !== false) out.house = true;
  }
  return out;
}

// Price reference: "та цена", "та cenа", "таа цена", "та cenа",
// "истата цена", "онaa цена" — client refers to a previously discussed price.
// Used when detectBudget returns undefined but the client clearly references
// a prior price ("DO TA CENA").
const PRICE_REF_RE = /(?:та|таа|таa|таa|истата|онaa|онaa|онaa|истата|таа?)\s+(?:цена|цена|cena|cenа)/iu;
/** True when the client references a previously discussed price ("та цена"). */
export function detectPriceReference(text: string): boolean {
  return matchesBoth(PRICE_REF_RE, text);
}

// =========================================================================
// OWNER CONTACT REFUSAL — the client asks for the owner's phone number
// or direct contact. The agency NEVER shares owner contacts before a
// visit is arranged. This triggers a privacy-refusal + redirect to
// visit scheduling.
// =========================================================================
const OWNER_CONTACT_RE = /(?:контакт|контакт|број|број|телефон|телефон|емаил|емаилл?|линија|линија)\s*(?:од|от|од|на|на|за|за|наш|нас)?\s*(?:сопственик|сопственик|власник|власник)|(?:сопственик|сопственик|власник|власник)(?:от|от)?(?:\s+(?:е|e))?\s*(?:телефон|телефон|број|број|контакт|контакт)|(?:може|мозе)\s+ли\s+(?:контакт|контакт|број|број)\s+(?:од|от|од|на|на)\s*(?:сопственик|сопственик|власник|власник)|(?:дад(?:и|иј|ете|иите)|дади(?:j|те)?)\s+(?:ми|ми)?\s*(?:го|го)?\s*(?:сопственикот|сопственикот|власникот|власникот|бројот|бројот|телефонот|телефонот)|(?:сакам|сакам)\s+(?:да|да)\s+(?:разговарам|разговарам|контактирам|контактирам|звонам|звонам|зборувам|зборувам)\s+(?:со|са|со)\s*(?:сопственик|сопственик|власник|власник)|(?:имам|имам)\s+(?:ли|ли)\s+(?:можност|можност|могућност|могуцност)\s+(?:да|да)\s+(?:звам|звам|контактирам|контактирам)/iu;
/** PROXY-CONTACT (2026-09-22, misroute audit #47/#49/#61/#63): the client asks
 *  the AGENCY to reach the owner and report back — "STAPI VO KONTAKT I
 *  INFORMIRAJ ME", "KONTAKTIRAJTE GO I KAZETE MI", "javete se na
 *  sopstvenikot", "povrzi go". Imperatives aimed at Lina/agency, NOT asks for
 *  the owner's own number (those stay in OWNER_CONTACT_RE). Historical bug:
 *  the class was invisible to every detector — "STAPI VO KONTAKT I INFORMIRAJ
 *  ME" fell into the documents lecture (audit row #47) because the inform
 *  guard only BLOCKED documents without giving the intent a home.
 *
 *  Routing contract: the FSM fee flow in `closing` keeps claiming these
 *  first (fee-before-contact is the judged-correct protocol), and in every
 *  OTHER position the owner-contact refusal owns them — never documents,
 *  never an info facet. `detectDocumentsAsk` carries the structural veto. */
const PROXY_CONTACT_RE = new RegExp(
  // стапи/стапете/ставете (во) контакт — Latin + Cyrillic + typos
  String.raw`(?:стап[\p{L}]{0,3}|став[\p{L}]{0,3}|stap[\p{L}]{0,3}|stav[\p{L}]{0,3})\s*(?:во|vo|в)?\s*контакт`
  // контактирај(те) + object clitic ("go/ja/mu"), OR the bare imperative as
  // the whole message. "kontaktirajte ME na 070..." (client offers their own
  // number → contact collection) must NOT fire: 'me' is deliberately not a
  // clitic here, and mid-sentence bare imperatives don't match.
  + '|' + String.raw`(?:контактира[\p{L}]{0,3}|kontaktira[\p{L}]{0,3})\s*(?:го|ја|ja|je|mu|ни|ni|со|so)(?![\p{L}\p{N}])`
  + '|' + String.raw`(?:контактира[\p{L}]{0,3}|kontaktira[\p{L}]{0,3})\s*[,!?]?\s*$`
  // јавете(ми) се (на сопственик) — javete (mi) se. NEVER \b after Cyrillic:
  // \b is ASCII-based (Cyrillic letters are not \w) and silently never fires.
  + '|' + String.raw`(?:јав[\p{L}]{0,4}|jav[\p{L}]{0,4})\s*(?:ми|mi)?\s*(?:се|se)(?![\p{L}\p{N}])`
  // поврзи(те) го/ме — povrzi go / povrzete me
  + '|' + String.raw`(?:поврз[\p{L}]{0,4}|povrz[\p{L}]{0,4})\s*(?:го|go|ја|ja|ме|me)(?![\p{L}\p{N}])`
  // кажете МУ (на сопственик) — relay to owner; "кажете ми" (tell ME) is an
  // info ask and must NOT fire (the 2nd person is the contact target)
  + '|' + String.raw`(?:каж[\p{L}]{0,4}|kaz[\p{L}]{0,4})\s*(?:му|mu)(?![\p{L}\p{N}])`
  // информирај(те) го (сопственикот) — relay form; "informiraj ME" alone is an
  // info request and is deliberately excluded
  + '|' + String.raw`(?:информира[\p{L}]{0,3}|informira[\p{L}]{0,3})\s*(?:го|ја|ja)(?![\p{L}\p{N}])`,
  'iu');

/** True when the client asks the agency to contact the owner and report back. */
export function detectContactRequest(text: string): boolean {
  return matchesBoth(PROXY_CONTACT_RE, text);
}

/** True when the client asks for the owner's direct contact/phone. NOTE: the
 *  proxy-contact family (detectContactRequest) is deliberately NOT part of
 *  this — inbound handles it in its own STATE-GATED block, because in
 *  `closing` the FSM fee protocol must claim proxy requests first
 *  (fee-before-contact is the judged-correct order) while direct phone asks
 *  are always refused. */
export function detectOwnerContact(text: string): boolean {
  // BOTH SCRIPTS AND THE DEFINITE FORMS (the 2026-11-13 dynamic-gate find): the
  // family list is Cyrillic-indefinite («телефон на сопственик»), while the live
  // captures are Latin («DAJ MI GO TELEFONOT NA SOPSTVENIKOT») — the detector
  // said false, so the owner-contact lane never fired and the ask fell to
  // generated prose. normalizeMc maps the Latin typing; the request arm below
  // carries the definite/inflected forms the noun list cannot enumerate.
  const cyr = normalizeMc(text);
  return matchesBoth(OWNER_CONTACT_RE, text) || matchesBoth(OWNER_CONTACT_RE, cyr)
    || matchesBoth(OWNER_PHONE_REQUEST_RE, cyr)
    || extFires('owner-contact', text);
}

// «дај(те) ми го телефонот/бројот/контактот (на сопственикот)» — the direct phone
// ask in any inflection. `број` alone is the ЕВИДЕНТЕН БРОЈ ask («дај ми го
// бројот на станот»), so the номер noun requires the OWNER noun beside it;
// телефон/контакт/мобилен/мејл carry the owner implicitly.
const OWNER_PHONE_REQUEST_RE = new RegExp(
  // «сакам контакт со сопственикот» — the want-contact noun shape (the verb list
  // below carries «сакам да контактирам», which this wording does not use).
  B + '(?:сакам|sakam)\\s+(?:да\\s+)?контакт\\p{L}*\\s*(?:со|so|на|na)?\\s*'
  + B + '(?:сопственик|власник|sopstvenik|vlasnik)\\p{L}*' + E
  + '|' + B + '(?:да[јд]|daj|dajte|дајте)\\p{L}*' + E + '[^.!?\\n]{0,24}'
  + '(?:телефон|мобилен|контакт|мејл|e-пошта|е-пошта)\\p{L}*'
  + '|' + B + '(?:да[јд]|daj|dajte|дајте)\\p{L}*' + E + '[^.!?\\n]{0,24}'
  + B + '(?:број|broj|brojot|бројот)' + E + '[^.!?\\n]{0,20}'
  + B + '(?:сопственик|власник|sopstvenik|vlasnik)\\p{L}*',
  'iu',
);

// OWNER-CONTACT HOLD — the client pumps the brakes on the owner contact or
// says the deal is not agreed yet (the [22:47] transcript): "NE GO KONTAKTIRAJ
// USTE" (don't contact him yet), "NE SME SE DOGOVORILE" (we haven't agreed).
// Before this lane the first read as the "contact me" agreement token (the
// funnel advanced) and the second hit the documents regex's bare "договор"
// arm inside "договориле" (a paperwork lecture). Both are HOLD signals: Lina
// must acknowledge and not proceed. Deliberately narrow — the contact arm
// needs a negation directly on a third-person contact imperative (never
// "контактирај ме", which IS agreement), the agreement arm needs the negated
// "не сме се договори/согласи/сложи" shape.
const CONTACT_HOLD_RE = new RegExp(
  // negation + (≤2 fillers) + optional third-person clitic + contact verb,
  // where the verb is NOT followed by "ме/me/ни/ni" (that would be "contact
  // ME" = consent). Covers "не го контактирај", "немој да го контактираш",
  // "не сакам да го контактирате", "ne go kontaktiraj".
  String.raw`(?<![\p{L}\p{N}])(?:не|ne|nemoj|немој)(?![\p{L}\p{N}])`
  + String.raw`(?:\s+\S+){0,2}\s*(?:го|go|ја|ja|му|mu)?\s*`
  // stems consume the whole word (`[\p{L}]*`), else the trailing boundary
  // rejects on the verb's remaining letters ("контактир" | "контактирај").
  + String.raw`(?:контактир[\p{L}]*|kontaktir[\p{L}]*|јавува[\p{L}]*|javuva[\p{L}]*|повика[\p{L}]*|povika[\p{L}]*|пишува[\p{L}]*|pisuva[\p{L}]*|звон[\p{L}]*|zvon[\p{L}]*)`
  + String.raw`(?![\p{L}\p{N}])(?!\s*(?:ме|me|ни|ni)(?![\p{L}\p{N}]))`
  // "не сме се договориле" / "nismo se dogovorile" — not agreed yet.
  + '|' + String.raw`(?<![\p{L}\p{N}])(?:не|nismo|niso|niste|nisu)(?![\p{L}\p{N}])`
  + String.raw`(?:\s+(?:сме|sme|сте|ste|се|se))*\s+(?:се\s+)?(?:договори|dogovori|согласи|soglasi|сложи|slozi)`,
  'iu');

/** True when the client HOLDS the owner contact / says it is not agreed yet. */
export function detectOwnerContactHold(text: string): boolean {
  return matchesBoth(CONTACT_HOLD_RE, text);
}

// SEND-TO-OWNER ARROW (the [18:59] bundle): the client's GO-AHEAD arrow —
// "prasaj" / "прашај" (imperative "ask [the owner]"), "kontaktiraj go
// sopstvenikot", "povezi go". Alone the arrow is served by downstream
// catch-alls; when it arrives BUNDLED with an availability ask (one typing
// window = one combined turn, both the TUI flushClient() and the relay
// enqueueForChat() join the burst), the availability-ack arm reads the
// bundle as a FRESH availability question and re-animates the permission
// ask the same turn's arrow half just answered. This detector marks the
// arrow so the ack lane can step straight to the fee disclosure instead.
// Deliberately narrow (same discipline as CONTACT_HOLD_RE): the bare
// "prati mi ponudi" / "прати ми понуди" offer-send family stays OUT — only
// owner-directed imperatives fire. A negated imperative ("ne go prasaj",
// "не го контактирај") never fires — detectOwnerContactHold owns holds.
const SEND_OWNER_RE = new RegExp(
  // prasaj/prashaј family: "prasaj", "прашај", "prasajte", "prashaj go"
  String.raw`(?<![\p{L}\p{N}])(?:prash?aj\p{L}*|праш?ај\p{L}*|прашаш?\p{L}*|prasha[љj]\p{L}*)`
  + String.raw`(?![\p{L}\p{N}])`
  // kontaktiraj/povezi/go-sredi imperatives not aimed at ME ("ме/me/ни/ni"
  // tails are the contact-ME register family — WIDEN_EXCLUDE_RE's lane).
  + '|' + String.raw`(?<![\p{L}\p{N}])(?:kontaktir[аa]j\p{L}*|контактирај\p{L}*|povez[аi]?j?\p{L}*|поврзи?\p{L}*|stapni|стапни|javи?\s*se|јави\s*се)`
  + String.raw`(?![\p{L}\p{N}])(?!\s*(?:ме|me|ни|ni)(?![\p{L}\p{N}])|\s+mi\b)`,
  'iu');

/** True when the message carries a send/ask-the-owner GO-AHEAD arrow. */
export function detectSendToOwnerAsk(text: string): boolean {
  if (detectOwnerContactHold(text)) return false;
  return matchesBoth(SEND_OWNER_RE, text);
}

// ── memoized detector wrappers ────────────────────────────────────────────────
// The router, the classifier and the handler ask the SAME question about the
// SAME message from many lanes in one turn. These detectors are pure functions
// of the text, so their results are memoized (see memoByText); the bodies keep
// their `…Impl` names above.

export const detectExplicitWiden = memoByText(detectExplicitWidenImpl);
export const detectAvailabilityAsk = memoByText(detectAvailabilityAskImpl);
export const detectVisitTimingQuestion = memoByText(detectVisitTimingQuestionImpl);
export const detectGeneralMarketClarify = memoByText(detectGeneralMarketClarifyImpl);
export const detectPropertyDescription = memoByText(detectPropertyDescriptionImpl);
export const isPoiConfirmQuestion = memoByText(isPoiConfirmQuestionImpl);
export const isPlaceAcquisition = memoByText(isPlaceAcquisitionImpl);
export const detectComparison = memoByText(detectComparisonImpl);
export const detectComparisonRequest = memoByText(detectComparisonRequestImpl);
export const detectService = memoByText(detectServiceImpl);
export const detectPlac = memoByText(detectPlacImpl);
export const detectYardNeed = memoByText(detectYardNeedImpl);
export const detectGarsonjera = memoByText(detectGarsonjeraImpl);
export const detectNegatedGarsonjera = memoByText(detectNegatedGarsonjeraImpl);
export const detectRejection = memoByText(detectRejectionImpl);
export const detectAnywhere = memoByText(detectAnywhereImpl);
export const detectSizeWaived = memoByText(detectSizeWaivedImpl);
export const detectPricePriority = memoByText(detectPricePriorityImpl);
export const detectSqm = memoByText(detectSqmImpl);
export const detectSqmRate = memoByText(detectSqmRateImpl);
export const detectPriceFloor = memoByText(detectPriceFloorImpl);
export const detectApartmentNeed = memoByText(detectApartmentNeedImpl);
export const detectBothServices = memoByText(detectBothServicesImpl);

const DETECT_LOCATION_CACHE = new Map<string, string | null>();
const DETECT_LOCATION_CACHE_MAX = 2048;
export function detectLocation(text: string, feedLocations: string[]): string | undefined {
  const key = `${text}\u0000${feedLocations.join('\u0001')}`;
  const hit = DETECT_LOCATION_CACHE.get(key);
  if (hit !== undefined) return hit === null ? undefined : hit;
  const out = detectLocationImpl(text, feedLocations);
  if (DETECT_LOCATION_CACHE.size >= DETECT_LOCATION_CACHE_MAX) DETECT_LOCATION_CACHE.clear();
  DETECT_LOCATION_CACHE.set(key, out ?? null);
  return out;
}

const EXTRACT_SLOTS_CACHE = new Map<string, DetectedSlots>();
const EXTRACT_SLOTS_CACHE_MAX = 2048;
export function extractSlots(text: string): DetectedSlots {
  const hit = EXTRACT_SLOTS_CACHE.get(text);
  if (hit) return cloneDetectedSlots(hit);
  const out = extractSlotsImpl(text);
  if (EXTRACT_SLOTS_CACHE.size >= EXTRACT_SLOTS_CACHE_MAX) EXTRACT_SLOTS_CACHE.clear();
  EXTRACT_SLOTS_CACHE.set(text, out);
  return cloneDetectedSlots(out);
}
/** The returned slots object is mutated by some callers (`slots.location = …`
 *  in classify), so the memo never hands out its stored instance. */
function cloneDetectedSlots(s: DetectedSlots): DetectedSlots {
  const out: DetectedSlots = { ...s };
  if (s.countBudget) out.countBudget = { ...s.countBudget };
  if (s.categoryBudgets) out.categoryBudgets = s.categoryBudgets.map(c => ({ ...c }));
  return out;
}
export const detectFeeUniversalClaim = memoByText(detectFeeUniversalClaimImpl);
