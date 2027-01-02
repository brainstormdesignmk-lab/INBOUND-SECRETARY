/**
 * THE COMPARISON-LIST GRAMMAR (Classes 4, 5, 6).
 *
 * Class 4 — a served comparison / per-m² list is a RECORD, not prose. The
 *   handler records `session.slots.comparisonList` (ids, type, state); a later
 *   «листата» / «the list» resolves against that record.
 * Class 5 — a list-append action («стави ги во листата», «додај ги»,
 *   «add them», «put them in the list», «и тие», «and those», «вклучи ги»,
 *   «include them», «приклучи ги», «attach them») adds the resolved set X to
 *   the record and serves the updated list.
 * Class 6 — the set reference with a place criterion («тие кај Прашка»,
 *   «those near Prashka», «тие на Прашка», «those on Prashka», «овие кај …»,
 *   «these near …», «тие до …», «those by …»): set marker + place preposition
 *   + place name. The resolver filters the last served set by the place.
 *
 * All matching uses the shared class fold (scripts, case, punctuation,
 * diacritic omission, ambiguous transliteration, spacing all meet one key).
 */
import { canonicalFold } from './variants';
import { CLASS_DEFS } from './variantGrammar';

/** The class lexicons are the single source for the set-marker and additive-
 *  lead phrases: a word-family expansion (row 526) added «оние»/«ониеве» to the
 *  set markers and the additive leads, and the handler reads the same list. */
function classPhrases(cls: string, form: string): string[] {
  const def = CLASS_DEFS[cls];
  if (!def) return [];
  const out: string[] = [];
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const v of def.lexical[bucket][form] ?? []) {
      const t = v.trim();
      if (t && !out.includes(t)) out.push(t);
    }
  }
  return out;
}
const SET_MARKER_CLASS_PHRASES = classPhrases('set-reference-plus-place', 'set_marker');
const ADDITIVE_LEAD_CLASS_PHRASES = classPhrases('list-append', 'additive_lead');

export interface SetPlaceReference {
  marker: string;
  prep: string;
  place: string;
}

interface Words {
  raw: string[];
  keys: string[];
}

function splitWords(text: string): Words {
  const raw = String(text ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const keys = raw.map(w => canonicalFold(w).replace(/[^\p{L}\p{N}]+/gu, ''));
  return { raw, keys };
}

function phraseKeys(phrase: string): string[] {
  return splitWords(phrase).keys.filter(Boolean);
}

function hasPhrase(keys: string[], phrase: string[]): boolean {
  if (phrase.length === 0 || phrase.length > keys.length) return false;
  for (let i = 0; i + phrase.length <= keys.length; i++) {
    let ok = true;
    for (let j = 0; j < phrase.length; j++) {
      if (keys[i + j] !== phrase[j]) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function stemKey(word: string): string {
  return canonicalFold(word).replace(/[^\p{L}\p{N}]+/gu, '');
}

function hasStem(keys: string[], word: string): boolean {
  const stem = stemKey(word);
  if (!stem) return false;
  return keys.some(k => k === stem || (k.startsWith(stem) && k.length <= stem.length + 3));
}

function isListWord(k: string): boolean {
  return k.startsWith('лист') && k.length >= 4;
}

const APPEND_VERB_STEMS = [
  'стави', 'ставам', 'ставаме', 'ставиме',
  'додај', 'додади', 'додава', 'додадете',
  'вклучи', 'вклучете', 'вклучува',
  'приклучи', 'приклучете',
  'add', 'put', 'include', 'attach', 'append',
];

function hasAppendVerb(keys: string[]): boolean {
  return APPEND_VERB_STEMS.some(w => hasStem(keys, w));
}

function compactOf(text: string): string {
  return canonicalFold(String(text ?? '')).replace(/[^\p{L}\p{N}]+/gu, '');
}

function hasListNoun(keys: string[]): boolean {
  return keys.some(isListWord);
}

function compactHasListNoun(text: string): boolean {
  const c = compactOf(text);
  return c.includes(compactOf('листа')) || c.includes(compactOf('list'));
}

function hasPluralPronoun(keys: string[]): boolean {
  return hasPhrase(keys, phraseKeys('ги'))
    || hasPhrase(keys, phraseKeys('them'))
    || hasPhrase(keys, phraseKeys('those'))
    || hasPhrase(keys, phraseKeys('these'));
}

/** «и тие» / «and those» — the additive lead that names a set to append. */
export function hasAdditiveSetLead(text: string): boolean {
  const { keys } = splitWords(text);
  const c = compactOf(text);
  const leads = [...new Set(['и тие', 'и овие', 'и нив', 'плус тие', 'исто така тие', 'and those', 'and these', 'and them', 'also those', 'plus those', 'plus them', ...ADDITIVE_LEAD_CLASS_PHRASES])];
  for (const p of leads) {
    if (hasPhrase(keys, phraseKeys(p))) return true;
    const cp = compactOf(p);
    if (cp && c.includes(cp)) return true;
  }
  return false;
}

/** Class 5: the message is a list-append action. */
export function detectListAppendAction(text: string): boolean {
  const { keys } = splitWords(text);
  let verb = hasAppendVerb(keys);
  let list = hasListNoun(keys);
  let pron = hasPluralPronoun(keys);
  // The spacing typo joins the words («ставигиволистата»): the compact fold
  // still finds the verb stem, the list noun and the pronoun.
  if (!verb || !list) {
    const c = compactOf(text);
    if (!verb) verb = APPEND_VERB_STEMS.some(w => {
      const cs = compactOf(w);
      // Short Latin stems fold to three letters (add → адд, put → пут); as bare
      // substrings they fire inside ordinary words («address» contains адд,
      // «output» contains пут). A fused command opens with its verb («addthem»,
      // «puttheminthelist»), so short stems are accepted only at the START;
      // longer stems may appear anywhere in the fused run.
      if (cs.length < 4) return c.startsWith(cs);
      return c.includes(cs);
    });
    if (!list) list = compactHasListNoun(text);
    if (!pron) {
      // «them»/«those»/«these» are long enough to survive the compact fold; the
      // two-letter «ги» matches inside «give» (гие), so the short Cyrillic
      // pronouns are read only beside a real fused append verb («ставиги»).
      pron = c.includes(compactOf('them')) || c.includes(compactOf('those'))
        || c.includes(compactOf('these'))
        || (verb && (c.includes(compactOf('ги')) || c.includes(compactOf('тие')) || c.includes(compactOf('овие'))));
    }
  }
  if (verb && (list || pron)) return true;
  if (hasAdditiveSetLead(text) && (list || verb)) return true;
  return false;
}

/** The rate / list ask words (Class 4). */
const RATE_UNIT_PHRASES = [
  'по м2', 'за м2', 'по м²', 'за м²', 'по квадрат', 'за квадрат',
  'per m2', 'per m²', 'per square', 'price per square', 'price per m',
  'price per m²', 'per square metre', 'per square meter',
];

const ASK_WORDS = [
  'цена', 'цени', 'цената', 'дај', 'дади', 'прикажи', 'покажи',
  'price', 'prices', 'rate', 'rates', 'show', 'give', 'list',
];

/** Class 4: a request for a comparison / price-per-m² list. */
export function detectListRequest(text: string): boolean {
  const { keys } = splitWords(text);
  const c = compactOf(text);
  const list = hasListNoun(keys) || compactHasListNoun(text);
  const rateUnit = RATE_UNIT_PHRASES.some(p => hasPhrase(keys, phraseKeys(p)))
    || RATE_UNIT_PHRASES.some(p => c.includes(compactOf(p)));
  const ask = ASK_WORDS.some(w => hasStem(keys, w) || hasPhrase(keys, phraseKeys(w)))
    || ASK_WORDS.some(w => compactOf(w).length >= 3 && c.includes(compactOf(w)));
  // «ПРОДОЛЖИ СО ЛИСТАТА» / «continue the list» is the MORE_STOCK offer,
  // never a request to re-read the comparison record.
  const continueOffer = hasStem(keys, 'продолжи') || hasStem(keys, 'continue')
    || hasStem(keys, 'останат') || hasStem(keys, 'rest') || hasStem(keys, 'next');
  if (continueOffer) return false;
  if (list) {
    // A bare reference («листата», «the list») is the referral lane, not a new
    // list ask: the request lane needs an ask word or a rate/list unit.
    return ask || rateUnit || hasStem(keys, 'направи') || hasStem(keys, 'make');
  }
  if (rateUnit && (ask || hasSetQuantity(text))) return true;
  // «all of them» / «сите» is the all-served list ask after a presentation.
  if (hasPhrase(keys, phraseKeys('all of them'))
    || compactOf(text).includes(compactOf('all of them'))) return true;
  return false;
}

/** Class 4: a bare reference to the recorded list («листата»). */
export function detectListReferral(text: string): boolean {
  const { keys } = splitWords(text);
  if (!hasListNoun(keys) && !compactHasListNoun(text)) return false;
  if (detectListAppendAction(text)) return false;
  // A new list request is not a referral to the old record.
  if (detectListRequest(text)) return false;
  const continueOffer = hasStem(keys, 'продолжи') || hasStem(keys, 'continue')
    || hasStem(keys, 'останат') || hasStem(keys, 'rest') || hasStem(keys, 'next');
  return !continueOffer;
}

/** Class 6: does the message carry a set marker at all? */
export function hasSetMarker(text: string): boolean {
  const { keys } = splitWords(text);
  return SET_MARKER_PHRASES.some(m => hasPhrase(keys, phraseKeys(m)));
}

/** Does the message mention a list noun at all? */
export function hasListNounMention(text: string): boolean {
  return hasListNoun(splitWords(text).keys) || compactHasListNoun(text);
}

function hasSetQuantity(text: string): boolean {
  if (hasSetMarker(text)) return true;
  const { keys } = splitWords(text);
  for (const q of ['сите', 'all', 'all of them', 'both', 'двата', 'двете', 'тие', 'овие']) {
    if (hasPhrase(keys, phraseKeys(q))) return true;
    const cq = compactOf(q);
    if (cq.length >= 3 && compactOf(text).includes(cq)) return true;
  }
  return false;
}

/** Set-marker words that open a set reference (Class 6). */
const SET_MARKER_PHRASES = [
  ...new Set(['тие', 'овие', 'тиеве', 'овиеве', 'those', 'these', ...SET_MARKER_CLASS_PHRASES]),
];

/** Place prepositions of the place criterion (Class 6). */
const PLACE_PREP_PHRASES = [
  'кај', 'на', 'до', 'близу до', 'близу', 'покрај', 'крај', 'наспроти', 'спроти',
  'near', 'by', 'on', 'close to', 'next to', 'beside',
];

/** Words that END the place run (the action or the sentence tail). */
const PLACE_STOP_PHRASES = [
  'стави', 'додај', 'додади', 'вклучи', 'приклучи', 'add', 'put', 'include',
  'attach', 'append', 'ги', 'them', 'во', 'in', 'into', 'листа', 'листата',
  'list', 'the', 'and', 'и', 'или', 'or', 'дали', 'покажи', 'show', 'кажи',
  'tell', 'што', 'what', 'кои', 'which', 'сака', 'want', 'sakam',
];

function isStopWord(k: string): boolean {
  return PLACE_STOP_PHRASES.some(p => hasPhrase([k], phraseKeys(p)));
}

function parseCompactSetPlace(text: string): SetPlaceReference | undefined {
  const c = compactOf(text);
  if (!c) return undefined;
  let marker = '';
  let markerEnd = -1;
  for (const m of SET_MARKER_PHRASES) {
    const cm = compactOf(m);
    if (!cm) continue;
    const at = c.indexOf(cm);
    if (at >= 0 && (markerEnd < 0 || at < markerEnd)) {
      marker = m;
      markerEnd = at + cm.length;
    }
  }
  if (markerEnd < 0) return undefined;
  let prep = '';
  let prepEnd = -1;
  for (const p of PLACE_PREP_PHRASES) {
    const cp = compactOf(p);
    if (!cp) continue;
    const at = c.indexOf(cp, markerEnd);
    if (at >= 0 && at <= markerEnd + 6 && (prepEnd < 0 || at < prepEnd)) {
      prep = p;
      prepEnd = at + cp.length;
    }
  }
  if (prepEnd < 0) return undefined;
  let rest = c.slice(prepEnd);
  let cut = rest.length;
  for (const s of PLACE_STOP_PHRASES) {
    const cs = compactOf(s);
    if (cs.length < 3) continue;
    const at = rest.indexOf(cs);
    if (at >= 0 && at < cut) cut = at;
  }
  rest = rest.slice(0, cut);
  if (!rest) return undefined;
  return { marker, prep, place: rest };
}

/**
 * Class 6: parse "set marker + place criterion" and return the raw place
 * words as typed. Undefined when the message carries no such combination.
 */
export function parseSetPlaceReference(text: string): SetPlaceReference | undefined {
  const { raw, keys } = splitWords(text);
  if (keys.length === 0) return undefined;
  // Find the first set-marker phrase.
  let markerStart = -1;
  let markerLen = 0;
  let markerRaw = '';
  outer: for (const m of SET_MARKER_PHRASES) {
    const pk = phraseKeys(m);
    if (pk.length === 0) continue;
    for (let i = 0; i + pk.length <= keys.length; i++) {
      let ok = true;
      for (let j = 0; j < pk.length; j++) {
        if (keys[i + j] !== pk[j]) { ok = false; break; }
      }
      if (ok) {
        if (markerStart < 0 || i < markerStart) {
          markerStart = i;
          markerLen = pk.length;
          markerRaw = raw.slice(i, i + pk.length).join(' ');
        }
        break outer;
      }
    }
  }
  if (markerStart < 0) return parseCompactSetPlace(text);
  // Find the place preposition after the marker (allowing one filler word).
  let prepStart = -1;
  let prepLen = 0;
  let prepRaw = '';
  for (let i = markerStart + markerLen; i < keys.length && i <= markerStart + markerLen + 2; i++) {
    for (const p of PLACE_PREP_PHRASES) {
      const pk = phraseKeys(p);
      if (pk.length === 0 || i + pk.length > keys.length) continue;
      let ok = true;
      for (let j = 0; j < pk.length; j++) {
        if (keys[i + j] !== pk[j]) { ok = false; break; }
      }
      if (ok && (prepStart < 0 || i < prepStart)) {
        prepStart = i;
        prepLen = pk.length;
        prepRaw = raw.slice(i, i + pk.length).join(' ');
      }
    }
  }
  if (prepStart < 0) return parseCompactSetPlace(text);
  const out: string[] = [];
  for (let i = prepStart + prepLen; i < keys.length; i++) {
    const k = keys[i]!;
    if (!k || isStopWord(k) || /^\d+$/u.test(k)) break;
    out.push(raw[i]!);
    if (out.length >= 5) break;
  }
  if (out.length === 0) return parseCompactSetPlace(text);
  return { marker: markerRaw, prep: prepRaw, place: out.join(' ') };
}

/** A set reference that is ONLY a marker + place (no list action) — used by
 *  the class-table resolver assertions and by a direct set lookup. */
export function isSetPlaceReference(text: string): boolean {
  return parseSetPlaceReference(text) !== undefined;
}
