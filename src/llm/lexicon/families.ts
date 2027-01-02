/**
 * THE SHARED WORD-FAMILY LEXICON FOR ALL CLASSES (row 526).
 *
 * The class grammars list one or two surface forms for each domain word
 * («стан», «цена», «посета»). A client writes the same word in its inflected
 * or related surface form («станот», «станови», «цените», «посетата»). The
 * property-match fix (row 524) hand-listed those families only for the
 * property-type words; this module is the reusable family source every class
 * definition expands through, so the remaining classes get the same treatment.
 *
 * Families are MORPHOLOGICAL forms of one lemma (no unrelated synonyms), in
 * Cyrillic; the Latin family is derived with the one standard transliteration
 * (`toLatinStandard`) and the English family is listed explicitly. The
 * expansion replaces ONE token per generated phrase and is capped per class so
 * the lexicon/typo tables stay bounded and a class table remains runnable.
 */
import { canonicalFold, toLatinStandard } from '../variants';

interface FamilyGroup {
  /** Cyrillic word-family forms. */
  cyr: string[];
  /** English word-family forms (only where the English word exists). */
  eng?: string[];
}

/** The domain word families. Each group is one lemma in its real inflected /
 *  related noun/adjective/verb forms; unrelated meanings stay in separate
 *  groups. Keep the first form the canonical one. */
export const WORD_FAMILIES: FamilyGroup[] = [
  // Property types and parts.
  { cyr: ['стан', 'стана', 'станот', 'станови', 'становите', 'станче', 'станчето', 'станчиња', 'станчињата'], eng: ['flat', 'flats', 'apartment', 'apartments', 'unit', 'units'] },
  { cyr: ['куќа', 'куќата', 'куќи', 'куќите', 'куќичка', 'куќичката', 'куќиче', 'куќичето', 'куќичиња', 'куќичињата', 'вила', 'вилата', 'вили', 'вилите'], eng: ['house', 'houses', 'home', 'homes', 'villa', 'villas'] },
  { cyr: ['недвижност', 'недвижноста', 'недвижности', 'недвижностите'], eng: ['property', 'properties', 'real estate'] },
  { cyr: ['имот', 'имотот', 'имоти', 'имотите'], eng: ['property', 'properties', 'estate', 'estates'] },
  { cyr: ['гарсоњера', 'гарсоњерата', 'гарсоњери', 'гарсоњерита', 'гарсоњерче', 'гарсоњерчето', 'гарсоњерка'], eng: ['studio', 'studios', 'garsonjera'] },
  { cyr: ['апартман', 'апартманот', 'апартмани', 'апартманите', 'апартманче', 'апартманчето', 'апартманчиња', 'апартманчињата'], eng: ['apartment', 'apartments', 'flat', 'flats'] },
  { cyr: ['простор', 'просторот', 'простори', 'просториите', 'просторија', 'просторијата', 'простории'], eng: ['space', 'spaces', 'premises'] },
  { cyr: ['плац', 'плацот', 'плацови', 'плацовите', 'плацче', 'плацчето', 'плацчиња'], eng: ['land', 'plot', 'plots', 'lot', 'lots'] },
  { cyr: ['земјиште', 'земјиштето', 'земјишта', 'земјиштата'], eng: ['land', 'plot', 'plots'] },
  { cyr: ['локал', 'локалот', 'локали', 'локалите', 'локалче', 'локалчето', 'локалчиња'], eng: ['business', 'shop', 'store', 'office', 'premises'] },
  { cyr: ['дуќан', 'дуќанот', 'дуќани', 'дуќаните', 'дуќанче', 'дуќанчето'], eng: ['shop', 'store', 'shop', 'stores'] },
  { cyr: ['бутик', 'бутикот', 'бутици', 'бутиците'], eng: ['boutique', 'boutiques', 'shop', 'shops'] },
  { cyr: ['зграда', 'зградата', 'згради', 'зградите', 'новоградба', 'новоградбата', 'новоградби', 'новоградбите'], eng: ['building', 'buildings', 'new building', 'new buildings'] },
  { cyr: ['спрат', 'спратот', 'спратови', 'спратовите', 'кат', 'катот', 'катови', 'катовите'], eng: ['floor', 'floors', 'storey', 'storeys'] },
  { cyr: ['соба', 'собата', 'соби', 'собите', 'спална', 'спалната', 'спални', 'спалните'], eng: ['room', 'rooms', 'bedroom', 'bedrooms'] },
  { cyr: ['кујна', 'кујната', 'кујни', 'кујните'], eng: ['kitchen', 'kitchens'] },
  { cyr: ['бања', 'бањата', 'бањи', 'бањите'], eng: ['bathroom', 'bathrooms'] },
  { cyr: ['тераса', 'терасата', 'тераси', 'терасите'], eng: ['terrace', 'terraces', 'balcony', 'balconies'] },
  { cyr: ['паркинг', 'паркингот', 'паркинзи', 'паркинзите'], eng: ['parking'] },
  { cyr: ['лифт', 'лифтот', 'лифтови', 'лифтовите'], eng: ['lift', 'lifts', 'elevator', 'elevators'] },
  { cyr: ['клима', 'климата', 'клими', 'климите'], eng: ['air conditioning', 'air conditioner'] },
  { cyr: ['парно', 'парното'], eng: ['heating'] },
  { cyr: ['греење', 'греењето'], eng: ['heating'] },
  // Money, fees, rent, price.
  { cyr: ['цена', 'цената', 'цени', 'цените'], eng: ['price', 'prices', 'cost', 'costs', 'rate', 'rates'] },
  { cyr: ['квадратура', 'квадратурата', 'квадратури', 'квадратурите', 'квадрат', 'квадратите', 'квадрати'], eng: ['area', 'size', 'square meters', 'sqm'] },
  { cyr: ['површина', 'површината', 'површини', 'површините'], eng: ['area', 'size'] },
  { cyr: ['рата', 'ратата', 'рати', 'ратите'], eng: ['installment', 'installments', 'instalment', 'instalments'] },
  { cyr: ['кирија', 'киријата', 'кирии', 'кириите'], eng: ['rent', 'rents', 'rental', 'rentals', 'lease', 'leases'] },
  { cyr: ['провизија', 'провизијата', 'провизии', 'провизиите'], eng: ['commission', 'commissions', 'provision', 'provisions'] },
  { cyr: ['посета', 'посетата', 'посети', 'посетите', 'разгледување', 'разгледувањето'], eng: ['visit', 'visits', 'viewing', 'viewings', 'showing', 'showings'] },
  { cyr: ['надоместок', 'надоместокот', 'надоместоци', 'надоместоците', 'такса', 'таксата', 'такси', 'таксите'], eng: ['fee', 'fees', 'charge', 'charges'] },
  { cyr: ['евра', 'евро', 'еур'], eng: ['euro', 'euros'] },
  { cyr: ['денари', 'денар', 'ден'], eng: ['denar', 'denars', 'denari'] },
  { cyr: ['попуст', 'попустот', 'попусти', 'попустите'], eng: ['discount', 'discounts'] },
  { cyr: ['вкупно', 'вкупен', 'вкупна', 'вкупното', 'вкупни'], eng: ['total', 'totals'] },
  { cyr: ['месечно', 'месечен', 'месечна', 'месечното', 'месечни'], eng: ['monthly', 'month'] },
  // Agreement, ownership, agency, documents.
  { cyr: ['договор', 'договорот', 'договори', 'договорите'], eng: ['contract', 'contracts', 'agreement', 'agreements'] },
  { cyr: ['сопственик', 'сопственикот', 'сопствениците', 'сопственици', 'газда', 'газдата', 'газди', 'газдите'], eng: ['owner', 'owners', 'landlord', 'landlords'] },
  { cyr: ['агенција', 'агенцијата', 'агенции', 'агенциите'], eng: ['agency', 'agencies'] },
  { cyr: ['агент', 'агентот', 'агенти', 'агентите'], eng: ['agent', 'agents'] },
  { cyr: ['документ', 'документот', 'документи', 'документите'], eng: ['document', 'documents', 'paper', 'papers'] },
  { cyr: ['потврда', 'потврдата', 'потврди', 'потврдите'], eng: ['confirmation', 'confirmations'] },
  { cyr: ['датум', 'датумот', 'датуми', 'датумите'], eng: ['date', 'dates'] },
  { cyr: ['време', 'времето', 'времиња', 'времињата'], eng: ['time', 'times'] },
  { cyr: ['час', 'часот', 'часови', 'часовите', 'саат', 'саатот', 'саати', 'саатите'], eng: ['hour', 'hours', 'time', 'times'] },
  { cyr: ['ден', 'денот', 'денови', 'деновите', 'дена', 'дни', 'дните'], eng: ['day', 'days'] },
  { cyr: ['недела', 'неделата', 'недели', 'неделите'], eng: ['week', 'weeks'] },
  { cyr: ['месец', 'месецот', 'месеци', 'месеците'], eng: ['month', 'months'] },
  { cyr: ['година', 'годината', 'години', 'годините'], eng: ['year', 'years'] },
  // Place, address, distance.
  { cyr: ['адреса', 'адресата', 'адреси', 'адресите', 'улица', 'улицата', 'улици', 'улиците', 'локација', 'локацијата', 'локации', 'локациите'], eng: ['address', 'addresses', 'street', 'streets', 'location', 'locations'] },
  { cyr: ['населба', 'населбата', 'населби', 'населбите', 'маало', 'маалото', 'маала', 'маалата', 'реон', 'реонот', 'реони', 'реоните', 'четврт', 'четвртата', 'четврти'], eng: ['neighborhood', 'neighborhoods', 'neighbourhood', 'neighbourhoods', 'area', 'areas'] },
  { cyr: ['град', 'градот', 'градови', 'градовите'], eng: ['city', 'cities', 'town', 'towns'] },
  { cyr: ['центар', 'центарот', 'центри'], eng: ['center', 'centre', 'downtown'] },
  { cyr: ['место', 'местото', 'места', 'местата'], eng: ['place', 'places', 'location', 'locations'] },
  { cyr: ['растојание', 'растојанието', 'растојанија', 'растојанијата', 'оддалеченост', 'оддалеченоста', 'далечина', 'далечината'], eng: ['distance', 'distances'] },
  { cyr: ['станица', 'станицата', 'станици', 'станиците'], eng: ['station', 'stations'] },
  { cyr: ['мол', 'молот', 'молови', 'моловите'], eng: ['mall', 'malls'] },
  { cyr: ['продажба', 'продажбата', 'продажби', 'продажбите'], eng: ['sale', 'sales'] },
  { cyr: ['издавање', 'издавањето', 'издавања', 'издавањата'], eng: ['rental', 'rentals', 'lease', 'leases'] },
  // Adjectives that describe availability, price, state.
  { cyr: ['достапен', 'достапна', 'достапно', 'достапни', 'достапноста', 'достапниот', 'достапната'], eng: ['available', 'availability', 'free', 'vacant'] },
  { cyr: ['слободен', 'слободна', 'слободно', 'слободни', 'слободноста'], eng: ['free', 'available', 'vacant'] },
  { cyr: ['активен', 'активна', 'активно', 'активни'], eng: ['active', 'available'] },
  { cyr: ['скап', 'скапа', 'скапо', 'скапи', 'поскап', 'поскапа', 'поскапо', 'поскапи'], eng: ['expensive', 'pricey', 'costly'] },
  { cyr: ['евтин', 'евтина', 'евтино', 'евтини', 'поевтин', 'поевтина', 'поевтино', 'поевтини'], eng: ['cheap', 'cheaper', 'affordable'] },
  { cyr: ['голем', 'голема', 'големо', 'големи', 'поголем', 'поголема', 'поголемо', 'поголеми'], eng: ['big', 'large', 'bigger', 'larger'] },
  { cyr: ['мал', 'мала', 'мало', 'мали', 'помал', 'помала', 'помало', 'помали'], eng: ['small', 'little', 'smaller'] },
  { cyr: ['нов', 'нова', 'ново', 'нови', 'понов', 'понова', 'поново', 'понови'], eng: ['new', 'newer'] },
  { cyr: ['стар', 'стара', 'старо', 'стари', 'постар', 'постара', 'постаро', 'постари'], eng: ['old', 'older'] },
  { cyr: ['продаден', 'продадена', 'продадено', 'продадени'], eng: ['sold'] },
  { cyr: ['издаден', 'издадена', 'издадено', 'издадени'], eng: ['rented', 'leased'] },
  { cyr: ['поврзан', 'поврзана', 'поврзано', 'поврзани'], eng: ['related', 'connected'] },
  // Common verbs in the class phrasings (same lemma, finite forms).
  { cyr: ['сакам', 'сакаш', 'сака', 'сакаме', 'сакате', 'сакаат', 'сакал', 'сакала'], eng: ['want', 'wants', 'wish'] },
  { cyr: ['барам', 'бараш', 'бара', 'бараме', 'барате', 'бараат'], eng: ['look for', 'looking for', 'search', 'seek'] },
  { cyr: ['гледам', 'гледаш', 'гледа', 'гледаме', 'гледате', 'гледаат', 'гледање', 'гледањето'], eng: ['see', 'look', 'view', 'viewing'] },
  { cyr: ['видам', 'видиш', 'види', 'видиме', 'видите', 'видат', 'видов', 'виде', 'виделе'], eng: ['see', 'saw', 'seen', 'view'] },
  { cyr: ['посетам', 'посетиш', 'посети', 'посетиме', 'посетите', 'посетат', 'посетете', 'посетувам', 'посетува'], eng: ['visit', 'visits', 'view', 'viewing'] },
  { cyr: ['разгледам', 'разгледаш', 'разгледа', 'разгледаме', 'разгледате', 'разгледаат', 'разгледај', 'разгледајте'], eng: ['view', 'visit', 'look at'] },
  { cyr: ['платам', 'плаќаш', 'плаќа', 'плаќаме', 'плаќате', 'плаќаат', 'плаќам', 'плати', 'платат', 'плаќање', 'плаќањето'], eng: ['pay', 'pays', 'payment', 'payments'] },
  { cyr: ['кажам', 'кажеш', 'каже', 'кажеме', 'кажете', 'кажат', 'кажи', 'кажувам', 'кажува'], eng: ['say', 'tell', 'tell me', 'explain'] },
  { cyr: ['прашам', 'прашаш', 'праша', 'прашаме', 'прашате', 'прашаат', 'прашај', 'прашајте'], eng: ['ask', 'asks', 'question'] },
  { cyr: ['закажам', 'закажеш', 'закаже', 'закажеме', 'закажете', 'закажат', 'закажи', 'закажувам', 'закажување', 'закажувањето'], eng: ['book', 'books', 'schedule', 'appointment', 'appointments'] },
  { cyr: ['откажам', 'откажеш', 'откаже', 'откажеме', 'откажете', 'откажат', 'откажи', 'откажувам', 'откажување'], eng: ['cancel', 'cancels', 'cancellation'] },
  { cyr: ['потврдам', 'потврдиш', 'потврди', 'потврдиме', 'потврдите', 'потврдат', 'потврдувам', 'потврдување'], eng: ['confirm', 'confirms', 'confirmation'] },
  { cyr: ['издавам', 'издаваш', 'издава', 'издаваме', 'издавате', 'издаваат'], eng: ['rent', 'rents', 'lease', 'leases'] },
  { cyr: ['продавам', 'продаваш', 'продава', 'продаваме', 'продавате', 'продаваат', 'продавање', 'продавањето'], eng: ['sell', 'sells', 'sale', 'sales'] },
  { cyr: ['купувам', 'купуваш', 'купува', 'купуваме', 'купувате', 'купуваат', 'купување', 'купувањето', 'купам', 'купи'], eng: ['buy', 'buys', 'purchase', 'purchases'] },
  { cyr: ['изнајмувам', 'изнајмуваш', 'изнајмува', 'изнајмуваме', 'изнајмувате', 'изнајмуваат', 'изнајмување', 'изнајмувањето', 'изнајмам', 'изнајми'], eng: ['rent', 'rents', 'lease', 'leases'] },
  { cyr: ['имам', 'имаш', 'има', 'имаме', 'имате', 'имаат', 'имаше', 'имало'], eng: ['have', 'has', 'had'] },
  { cyr: ['немам', 'немаш', 'нема', 'немаме', 'немате', 'немаат', 'немаше', 'немало'], eng: ['no', 'not have', 'without'] },
  { cyr: ['можам', 'можеш', 'може', 'можеме', 'можете', 'можат', 'можеше', 'можело'], eng: ['can', 'could', 'may'] },
  { cyr: ['треба', 'требам', 'требаше', 'требало'], eng: ['need', 'needs', 'should', 'must'] },
  { cyr: ['чекам', 'чекаш', 'чека', 'чекаме', 'чекате', 'чекаат', 'чекање', 'чекањето'], eng: ['wait', 'waits', 'waiting'] },
  { cyr: ['останувам', 'остануваш', 'останува', 'остануваме', 'останувате', 'остануваат', 'остана', 'останав', 'останаа'], eng: ['remain', 'remains', 'left', 'stay'] },
  { cyr: ['наоѓам', 'наоѓаш', 'наоѓа', 'наоѓаме', 'наоѓате', 'наоѓаат', 'најдам', 'најдеш', 'најде', 'најдете', 'најдено'], eng: ['find', 'finds', 'located'] },
  { cyr: ['разговарам', 'разговараш', 'разговара', 'разговараме', 'разговарате', 'разговараат', 'разговор', 'разговорот'], eng: ['talk', 'talks', 'speak', 'speaks', 'conversation'] },
  { cyr: ['зборувам', 'зборуваш', 'зборува', 'зборуваме', 'зборувате', 'зборуваат'], eng: ['talk', 'speak', 'speaks'] },
  { cyr: ['контактирам', 'контактираш', 'контактира', 'контактираме', 'контактирате', 'контактираат', 'контакт', 'контактот'], eng: ['contact', 'contacts', 'call'] },
  // Referential / list / time / arithmetic / street words used by the small
  // classes that hold no property or fee noun.
  { cyr: ['тие', 'овие', 'тиеве', 'овиеве', 'оние', 'ониеве'], eng: ['these', 'those'] },
  { cyr: ['листа', 'листата', 'листи', 'листите'], eng: ['list', 'lists'] },
  { cyr: ['денес', 'денеска', 'днес', 'днеска'], eng: ['today'] },
  { cyr: ['процент', 'проценти', 'процентот', 'процентите'], eng: ['percent', 'percentage'] },
  { cyr: ['половина', 'половината', 'половини', 'половините', 'пола'], eng: ['half'] },
  { cyr: ['митрополит', 'митрополитот', 'митрополити', 'митрополитите'] },
];

/** The token index for the Cyrillic/Latin families: key = canonicalFold of any
 *  family form in either script, value = the family group. */
interface ScriptFamily {
  cyr: string[];
  lat: string[];
}

const SCRIPT_INDEX = new Map<string, ScriptFamily>();
const ENGLISH_INDEX = new Map<string, string[]>();
for (const group of WORD_FAMILIES) {
  const cyr = group.cyr;
  const lat = group.cyr.map(w => toLatinStandard(w));
  const fam: ScriptFamily = { cyr, lat };
  for (const w of cyr) {
    const k = canonicalFold(w);
    if (k && !SCRIPT_INDEX.has(k)) SCRIPT_INDEX.set(k, fam);
  }
  for (const w of lat) {
    const k = canonicalFold(w);
    if (k && !SCRIPT_INDEX.has(k)) SCRIPT_INDEX.set(k, fam);
  }
  const eng = (group.eng ?? []).map(e => e.toLowerCase());
  for (const e of eng) ENGLISH_INDEX.set(e, eng);
}

function preserveCase(source: string, target: string): string {
  if (!source || !target) return target;
  const isUpper = source === source.toUpperCase() && source !== source.toLowerCase();
  if (isUpper) return target.toUpperCase();
  const isTitle = source[0] === source[0]?.toUpperCase() && source[0] !== source[0]?.toLowerCase()
    && source.slice(1) === source.slice(1).toLowerCase();
  if (isTitle) return target.charAt(0).toUpperCase() + target.slice(1);
  return target;
}

/** The replacement tokens for one typed token in one bucket. Returns an empty
 *  array when the token is not a member of any family. */
export function familyReplacementTokens(token: string, bucket: 'cyrillic' | 'latin' | 'english'): string[] {
  if (!token) return [];
  const lower = token.toLowerCase();
  if (bucket === 'english') {
    const group = ENGLISH_INDEX.get(lower);
    if (!group || group.length < 2) return [];
    return group.filter(w => w !== lower).map(w => preserveCase(token, w));
  }
  const fam = SCRIPT_INDEX.get(canonicalFold(token));
  if (!fam) return [];
  const members = bucket === 'cyrillic' ? fam.cyr : fam.lat;
  const key = canonicalFold(token);
  const out: string[] = [];
  for (const m of members) {
    if (canonicalFold(m) === key) continue;
    const t = preserveCase(token, m);
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** All one-token family replacements for a phrase (bounded by the caller). */
export function familyPhraseCandidates(
  phrase: string,
  bucket: 'cyrillic' | 'latin' | 'english',
): string[] {
  const parts = phrase.split(/([^\p{L}\p{N}]+)/u);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (!/^[\p{L}]+$/u.test(part)) continue;
    for (const repl of familyReplacementTokens(part, bucket)) {
      const next = [...parts];
      next[i] = repl;
      const phraseOut = next.join('');
      if (phraseOut !== phrase && !out.includes(phraseOut)) out.push(phraseOut);
    }
  }
  return out;
}

/** The classes whose complete word-family expansion was already shipped in
 *  rows 524/525. The remaining 92 classes are expanded here. */
const ALREADY_COMPLETE = new Set(['property-match', 'landmark-protocol']);

/** How many family variants one class may gain; keeps every class table and
 *  the generated training set bounded while still covering the class. */
const MAX_NEW_PER_CLASS = 24;
/** How many family variants may be added to one (bucket, structural_form). */
const MAX_NEW_PER_CELL = 4;

const EXPANDED = new WeakSet<object>();
export const FAMILY_EXPANSION_COUNTS = new Map<string, number>();
/** One added phrase per class (the first family variant), so the audit test can
 *  prove the lexicon and typo table really carry the expansion. */
export const FAMILY_EXPANSION_EXAMPLES = new Map<string, string>();

/** Expand one class definition's lexical arrays with the word families. The
 *  mutations are idempotent and deterministic. Returns the number of added
 *  phrase variants. */
export function expandClassFamilyLexical(def: {
  class: string;
  structural_forms: string[];
  lexical: {
    cyrillic: Record<string, string[]>;
    latin: Record<string, string[]>;
    english: Record<string, string[]>;
  };
}): number {
  if (ALREADY_COMPLETE.has(def.class)) return 0;
  if (EXPANDED.has(def)) return FAMILY_EXPANSION_COUNTS.get(def.class) ?? 0;
  EXPANDED.add(def);
  let added = 0;
  const buckets = ['cyrillic', 'latin', 'english'] as const;
  // Gather candidates per (bucket, form), then add round-robin so the cap of
  // 4 per cell is spread across structural forms instead of filling the first
  //  form of a class.
  const pending = new Map<string, string[]>();
  for (const bucket of buckets) {
    for (const form of def.structural_forms) {
      const base = def.lexical[bucket][form] ?? [];
      if (base.length === 0) continue;
      const existing = new Set(base.map(v => v.toLowerCase()));
      const cand: string[] = [];
      for (const variant of base) {
        for (const c of familyPhraseCandidates(variant, bucket)) {
          if (!existing.has(c.toLowerCase()) && !cand.includes(c)) cand.push(c);
        }
      }
      if (cand.length) pending.set(`${bucket}|${form}`, cand);
    }
  }
  const cellAdded = new Map<string, number>();
  const order = [...pending.keys()];
  let changed = true;
  while (added < MAX_NEW_PER_CLASS && changed) {
    changed = false;
    for (const key of order) {
      if (added >= MAX_NEW_PER_CLASS) break;
      const cand = pending.get(key);
      if (!cand || cand.length === 0) continue;
      const [bucket, form] = key.split('|') as ['cyrillic' | 'latin' | 'english', string];
      const n = cellAdded.get(key) ?? 0;
      if (n >= MAX_NEW_PER_CELL) { pending.set(key, []); continue; }
      const next = cand.shift();
      if (!next) continue;
      def.lexical[bucket][form]!.push(next);
      if (!FAMILY_EXPANSION_EXAMPLES.has(def.class)) FAMILY_EXPANSION_EXAMPLES.set(def.class, next);
      cellAdded.set(key, n + 1);
      added++;
      changed = true;
    }
  }
  FAMILY_EXPANSION_COUNTS.set(def.class, added);
  return added;
}

/** Every remaining class should receive at least one family variant. */
export function remainingClassesWithoutFamily(): string[] {
  const out: string[] = [];
  for (const [cls, n] of FAMILY_EXPANSION_COUNTS) {
    if (n === 0) out.push(cls);
  }
  return out;
}

export { ALREADY_COMPLETE };
