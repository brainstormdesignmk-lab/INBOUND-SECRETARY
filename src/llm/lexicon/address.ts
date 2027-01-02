/**
 * THE ADDRESS / EXACT-LOCATION WORD FAMILY (one source for every reader).
 *
 * The 11:57 capture: «ТОЧНАТА АДРЕСА АКО МОЖЕ» was recognised by the exact
 * address reader only because the fixed substring «точната адреса» happened to
 * be present. Its siblings — «адресата ако може», «улицата ве молам»,
 * «точната локација», typos of адреса/улица/локација — were not. The class
 * lexicon, the deterministic reader and the pending-question guard must agree
 * on the whole family, not on one phrase.
 *
 * The family has three parts:
 *   • the NOUN: адреса / улица / локација / адрес (and Latin/English forms);
 *   • the EXACTNESS / DEMAND cue: точна, прецизна, целосна, exact, full, …
 *     or an ask/request word (која, дај, кажи, ако може, please, …);
 *   • a typo fallback (one edit on long tokens) from the shared fuzzy reader.
 */
import { normalizeMc, fuzzyHasToken } from '../normalize';

/** Every surface form of the address/location noun, both scripts + English. */
export const ADDRESS_NOUN_FORMS: readonly string[] = [
  // Macedonian Cyrillic
  'адреса', 'адресата', 'адресава', 'адреси', 'адресите', 'адресу', 'адресов',
  'адрес', 'адресот',
  'улица', 'улицата', 'улицава', 'улици', 'улиците', 'улицу',
  'локација', 'локацијата', 'локацијава', 'локации', 'локациите', 'локацију',
  // Latin (standard + ambiguous transliterations)
  'adresa', 'adresata', 'adresava', 'adresi', 'adresite', 'adresu', 'adresot',
  'ulica', 'ulicata', 'ulicava', 'ulici', 'ulicite', 'ulicu',
  'lokacija', 'lokacijata', 'lokacijava', 'lokacii', 'lokaciite',
  // English
  'address', 'addresses', 'street', 'streets', 'location', 'locations',
];

/** Exactness adjectives: they turn an address noun into an exact-address demand. */
export const ADDRESS_EXACT_FORMS: readonly string[] = [
  'точна', 'точната', 'точниот', 'точно', 'точни', 'поточна', 'поточната',
  'прецизна', 'прецизната', 'прецизниот', 'прецизно',
  'целосна', 'целосната', 'целосниот', 'целосно', 'комплетна', 'комплетната',
  'полна', 'полната', 'вистинска', 'вистинската',
  'tochna', 'tochnata', 'tochniot', 'tochno', 'tochni', 'potocna', 'potocnata',
  'precizna', 'preciznata', 'precizno', 'celosna', 'celosnata', 'kompletna',
  'polna', 'vistinska',
  'exact', 'exactly', 'precise', 'precisely', 'full', 'complete', 'entire', 'accurate', 'actual', 'specific', 'real',
];

/** Ask/request cues that make an address noun a request for the address. */
const ADDRESS_ASK_CUES = [
  'која', 'кој', 'кое', 'кои', 'што', 'каде', 'дали', 'може', 'можеш', 'можете',
  'молам', 'дај', 'кажи', 'прати', 'испрати', 'покажи', 'сподели', 'сакам', 'барам', 'треба', 'морам', 'знам', 'ако',
  'koja', 'koj', 'koe', 'koi', 'sto', 'shto', 'kade', 'kaj', 'dali', 'moze', 'mozhe', 'mozes', 'mozhete',
  'molam', 'daj', 'kazi', 'prati', 'isprati', 'pokazi', 'spodeli', 'sakam', 'baram', 'treba', 'moram', 'znam', 'ako',
  'what', 'which', 'where', 'can', 'could', 'would', 'please', 'give', 'send', 'tell', 'show', 'share', 'need', 'want', 'know', 'may', 'ask',
];
const ADDRESS_ASK_CUE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${ADDRESS_ASK_CUES.join('|')})(?![\\p{L}\\p{N}])`
  + `|ако\\s+може|ako\\s+moze|ako\\s+mo?zhe|може\\s+ли|moze\\s+li|mozhe\\s+li`
  + `|ве\\s+молам|ve\\s+molam|би\\s+сакал|bi\\s+sakal|би\\s+сакала|bi\\s+sakala`,
  'iu',
);

const ADDRESS_NOUN_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...ADDRESS_NOUN_FORMS].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}])`,
  'iu',
);
const ADDRESS_EXACT_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...ADDRESS_EXACT_FORMS].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}])`,
  'iu',
);

/** True when the text carries an address/location noun (or a one-letter typo). */
export function hasAddressNoun(text: string): boolean {
  const raw = String(text ?? '');
  if (!raw.trim()) return false;
  if (ADDRESS_NOUN_RE.test(raw) || ADDRESS_NOUN_RE.test(normalizeMc(raw))) return true;
  return fuzzyHasToken(raw, ADDRESS_NOUN_FORMS as string[]);
}

/** True when the text carries exactness wording (or a one-letter typo). */
export function hasAddressExactness(text: string): boolean {
  const raw = String(text ?? '');
  if (!raw.trim()) return false;
  if (ADDRESS_EXACT_RE.test(raw) || ADDRESS_EXACT_RE.test(normalizeMc(raw))) return true;
  return fuzzyHasToken(raw, ADDRESS_EXACT_FORMS as string[]);
}

/** True when the text carries an ask/request cue around the address noun. */
export function hasAddressAskCue(text: string): boolean {
  const raw = String(text ?? '');
  if (!raw.trim()) return false;
  if (ADDRESS_ASK_CUE_RE.test(raw) || ADDRESS_ASK_CUE_RE.test(normalizeMc(raw))) return true;
  return fuzzyHasToken(raw, ['молам', 'molam', 'можеш', 'mozes', 'можете', 'mozhete', 'испрати', 'isprati', 'сподели', 'spodeli']);
}

/** A bare qualified address phrase (the noun is the object itself). */
const ADDRESS_QUALIFIED_RE = /(?:адрес|улиц|локациј)\p{L}*\s+на\s+(?:стан|недвиж|недвиз|куќ|објект|имот|плац|локал)\p{L}*/iu;
/** An area-confirmation question («во Маџар Маало ли е? ќе може ли
 *  локација») asks WHETHER THE FLAT IS IN AN AREA + a location request; it
 *  belongs to the area-confirm lane (which prefixes «Точно.» and rotates the
 *  nearby landmarks), not the exact-address privacy ladder. The exactness
 *  adjective (точната адреса) still overrides this guard. */
const AREA_CONFIRM_RE = /(?:дали\s+е|ли\s+е|ли\s+се\s+наоѓа|dali\s+e|li\s+e|li\s+se\s+naogja|is\s+it\s+(?:located\s+)?in|is\s+the\s+(?:flat|property|house|apartment)\s+(?:located\s+)?in)/iu;
/** Street/address + number: a structured address demand with no verb. */
const ADDRESS_NUMBER_RE = /(?:адрес|улиц|локациј)\p{L}*\s+(?:и|со)\s+(?:број|бро[јj])\p{L}*/iu;
const ADDRESS_STEM_FUSED = /(?:адрес|улиц|локаци)|(?:address|street|location)/iu;
const ADDRESS_CUE_FUSED = /(?:тоцн|точн|прециз|целосн|комплетн|поточн|акомо[зж]|можели|можеш|можете|молам|да[јj]|кажи|кази|прати|испрати|покажи|покази|сподели|сакам|барам|треба|морам|знам|ко[јj][ае]|што|дали|exact|precise|full|complete|please|what|which|where|can|could|give|send|tell|show|share|need|want|ask)/iu;
const ADDRESS_NUMBER_FUSED = /(?:адрес|улиц)[\p{L}]*(?:и|со)?бро[јj]|(?:street|address)[a-z]*(?:and|with)?number/iu;
const ADDRESS_QUALIFIED_FUSED = /(?:адрес|улиц|локаци)[\p{L}]*на(?:стан|недви|куќ|објект|имот|плац|локал)/iu;

/**
 * The fused-spacing family: the class typo generator removes spaces, so
 * «адресатаакоможе» / «adresataakomoze» / «exactaddressplease» must read the
 * same as their spaced forms. Read on the canonical normalization (spaces and
 * punctuation removed), not on the ambiguous fold (which turns ж→з, ј→j).
 */
function hasFusedAddressDemand(text: string): boolean {
  const compact = normalizeMc(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const rawCompact = String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '');
  if (!compact) return false;
  for (const key of [compact, rawCompact]) {
    if (!ADDRESS_STEM_FUSED.test(key)) continue;
    if (ADDRESS_CUE_FUSED.test(key) || ADDRESS_NUMBER_FUSED.test(key) || ADDRESS_QUALIFIED_FUSED.test(key)) return true;
  }
  return false;
}

/**
 * The whole-family demand predicate: an address noun PLUS an exactness word,
 * an ask/request cue, a property qualifier, or a street+number structure.
 * Statements about an address («адресата е тајна», «станот има адреса во
 * Центар») carry none of these and stay out.
 */
/**
 * An area-confirmation question («во Маџар Маало ли е? ќе може ли локација»,
 * «во Маџар Маало е? кажи ми ја локацијата», fused spellings, English «is it
 * in Madjar Maalo? give me the location») belongs to the area-confirm lane
 * (which prefixes «Точно.» and rotates the nearby landmarks), not the
 * exact-address privacy ladder. The exactness adjective (точната адреса)
 * still overrides this guard.
 */
export function isAreaConfirmationAsk(text: string): boolean {
  const raw = String(text ?? '');
  if (hasAddressExactness(raw)) return false;
  const norm = normalizeMc(raw);
  const compactNorm = norm.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const rawCompact = raw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return AREA_CONFIRM_RE.test(raw) || AREA_CONFIRM_RE.test(norm)
    || /(?:далие|лие|лисенаоѓа|лисенаога)/u.test(compactNorm)
    || /^\s*(?:во|vo|бо|bo)\s+[^?]{1,50}\s+е\s*\?/u.test(norm)
    || /^\s*(?:во|vo|бо|bo)[^?]{1,50}е\?/u.test(norm)
    || /(?:isitin|isitlocatedin|isthe(?:flat|property|house|apartment)(?:located)?in)/u.test(rawCompact);
}

export function isAddressFamilyDemand(text: string): boolean {
  const raw = String(text ?? '');
  const norm = normalizeMc(raw);
  const exact = hasAddressExactness(raw);
  if (isAreaConfirmationAsk(raw)) return false;
  if (ADDRESS_QUALIFIED_RE.test(norm) || ADDRESS_NUMBER_RE.test(norm)) return true;
  if (hasFusedAddressDemand(raw)) return true;
  if (!hasAddressNoun(raw)) return false;
  return exact || hasAddressAskCue(raw);
}
