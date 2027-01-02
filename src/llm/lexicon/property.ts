/**
 * THE PROPERTY-CATEGORY LEXICON — one vocabulary, several named readings.
 *
 * WHY THIS MODULE EXISTS: the same noun was spelled out in ~60 regexes across
 * deterministic.ts and inbound.ts, and they had already drifted apart:
 *
 *   • `HOUSE_RE` knew «куќ/кука/вила» but NOT latin `kukj*`, while the memory
 *     lane (`MEMORY_NOUN_RE`) accepted `kuk*` — so «kukja» was a house for one
 *     reader and nothing at all for another;
 *   • the strict flat reader knew «станче/станцеви» and the loose type reader
 *     `стан\p{L}*` additionally matched «станбен», «стандард» — same word,
 *     opposite verdicts, depending on which site asked;
 *   • the negated-category stripper listed a THIRD set (no «апартман»).
 *
 * A detector that answers "which category is this?" must not own its own word
 * list. It reads THIS one.
 *
 * TWO READINGS, both deliberate:
 *   - LOOSE (stems + `\p{L}*`): "does the message talk about a стан at all?" —
 *     matches «станбена површина», «стандард». Correct for *mentioning* a type
 *     in prose, WRONG for deciding the client wants one.
 *   - FORM (enumerated surface forms, whole-word): "did the client NAME this
 *     category?" — «стан/станот/станови/станче», never «станбен». This is the
 *     reading every category LOCK and funnel slot must use.
 */

import { NB, NA, stems as stemList } from './text';
import { normalizeMc, fuzzyHasToken } from '../normalize';

export type PropertyCategory =
  | 'house'
  | 'flat'
  | 'garsonjera'
  | 'apartment'
  | 'land'
  | 'business'
  | 'garage'
  | 'generic';

interface CategoryWords {
  /** Prefixes, safe to inflect with `\p{L}*` (the LOOSE reading). */
  stems: readonly string[];
  /** Real surface forms the clients type (the FORM reading). */
  forms: readonly string[];
  /** Singular + definite singular only. «имавте КУЌИ во Центар?» is a stock
   *  question about a market, «имавте ЕДНА куќа» names one listing — only a
   *  singular form may carry a unit-less recall. */
  singularForms: readonly string[];
  /** Plural forms only — the MARKET signal («станови», «плацеви»).
   *  NOT derived as `forms − singularForms`: deriving it read the definite
   *  singular «СТАНОВ» as a plural, and a client asking «STO MOZES DA MI KAZES
   *  ZA STANOV ?» was answered with the €/m² market band. A form belongs to
   *  exactly one of singular/plural, and tests/lexicon-agreement.test.ts
   *  enforces the partition. */
  pluralForms: readonly string[];
  /** Stems that are IDENTITY-SAFE: they may be inflected inside the FORM
   *  reading, because every word they can build is still this category and a
   *  typo of it («KUKJAA» = a doubled letter, the [20:56] capture). «стан» is
   *  deliberately absent: `стан\p{L}*` also builds «станбен», «стандард». */
  formStems?: readonly string[];
  /** The noun Lina says back about it. */
  label: string;
  /** Finer nouns inside one category, for copy that must say what the client
   *  actually named («Таа ЛОКАЛ е стара понуда…» reads better than «деловен
   *  простор» for a message that said «локал»). First match wins. */
  subNouns?: ReadonlyArray<{ forms: readonly string[]; label: string }>;
}

export const PROPERTY_WORDS: Record<PropertyCategory, CategoryWords> = {
  house: {
    stems: ['куќ', 'куч', 'kukj', 'kuka', 'kukata', 'kukuca', 'kuc', 'хоусе', 'vila', 'вила', 'куќич', 'kukjich'],
    // «куч» rides with «ќ» — the [02:00] capture itself typed «КУчА».
    // Diminutives are real property words: a «куќичка/куќиче» IS a house, not
    // a word the funnel should ask the client to re-classify (AGENTS §4r).
    forms: [
      'куќа', 'куќата', 'куќи', 'куќите', 'куќичка', 'куќичката',
      'куќиче', 'куќичето', 'куќичиња', 'куќичињата',
      'kukjichka', 'kukjichkata', 'kukjiche', 'kukjicheto', 'kukjichinja', 'kukjichinjata',
      'кука', 'куката', 'кукја', 'кукји', 'кукјата', 'кукуца', 'куча', 'кучата',
      'kukja', 'kukjata', 'kukji', 'kukjite', 'kuka', 'kukata', 'kukuca', 'kuca', 'kucata',
      'house', 'home', 'homes', 'хоусе', 'вила', 'вилата', 'вили', 'vila', 'vilata', 'vili',
    ],
    singularForms: [
      'куќа', 'куќата', 'куќичка', 'куќичката', 'куќиче', 'куќичето',
      'kukjichka', 'kukjichkata', 'kukjiche', 'kukjicheto',
      'кука', 'куката', 'кукја', 'кукјата', 'кукуца', 'куча', 'кучата',
      'kukja', 'kukjata', 'kuka', 'kukata', 'kukuca', 'kuca', 'kucata',
      'house', 'home', 'хоусе', 'вила', 'вилата', 'vila', 'vilata',
    ],
    pluralForms: ['куќи', 'куќите', 'куќичиња', 'куќичињата', 'кукји', 'kukji', 'kukjite', 'kukjichinja', 'kukjichinjata', 'homes', 'вили', 'vili'],
    formStems: ['куќ', 'kukj', 'куч', 'kuc'],
    label: 'куќа',
  },
  flat: {
    stems: ['стан', 'stan', 'stn', 'flat', 'apartment'],
    // «станбен»/«стандард» are NOT flats — see FLAT_WORD_RE's history: the
    // loose stem matched the most common word in this feed («станбена
    // површина») and the funnel served apartments the client never named.
    forms: [
      'стан', 'стана', 'стани', 'станот', 'станов', 'станови', 'становите',
      'станче', 'станчето', 'станце', 'станцеви', 'станцевите',
      'станчиња', 'станчињата', 'stanchinja', 'stanchinjata',
      'stan', 'stana', 'stani', 'stanot', 'stanov', 'stanovi', 'stanovite',
      'stance', 'stancevi', 'stancevite', 'stnovi', 'stnovite',
      'stn', 'stna', 'stni', 'stno', 'stnot',
      'flat', 'flats', 'apartment', 'apartments',
    ],
    singularForms: [
      'стан', 'станот', 'стана', 'станов', 'станче', 'станчето', 'станце',
      'stan', 'stanot', 'stana', 'stanov', 'stance', 'stn', 'stna', 'stni', 'stno', 'stnot',
      'flat', 'apartment',
    ],
    pluralForms: [
      'flats', 'apartments',
      'стани', 'станови', 'становите', 'станцеви', 'станцевите',
      'станчиња', 'станчињата', 'stanchinja', 'stanchinjata',
      'stani', 'stanovi', 'stanovite', 'stancevi', 'stancevite',
      'stnovi', 'stnovite',
    ],
    // NO «стан» stem here — see formStems. `stn` is the client's shorthand and
    // builds nothing else.
    formStems: ['stn'],
    label: 'стан',
  },
  garsonjera: {
    stems: ['гарсоњер', 'garsonjer', 'garsoњer', 'garson'],
    forms: [
      'гарсоњера', 'гарсоњерата', 'гарсоњери', 'гарсоњерита', 'гарсоњерка',
      'гарсоњерче', 'гарсоњерчето', 'гарсоњерчиња', 'гарсоњерчињата',
      'garsonjerche', 'garsonjercheto', 'garsonjerchinja', 'garsonjerchinjata',
      'garsonjera', 'garsonjerata', 'garsonjeri', 'garsonjerka',
      // A STUDIO IS THIS CATEGORY (AGENTS.md §4b-1: it carries no room count),
      // and the mention binder already read «студио» as one while the funnel
      // reader did not — the same word, two verdicts.
      'студио', 'студиото', 'studio', 'studioto',
    ],
    singularForms: [
      'гарсоњера', 'гарсоњерата', 'гарсоњерка',
      'гарсоњерче', 'гарсоњерчето', 'garsonjerche', 'garsonjercheto',
      'garsonjera', 'garsonjerata', 'garsonjerka',
      'студио', 'студиото', 'studio', 'studioto',
    ],
    pluralForms: ['гарсоњери', 'гарсоњерита', 'гарсоњерчиња', 'гарсоњерчињата', 'garsonjeri', 'garsonjerchinja', 'garsonjerchinjata'],
    formStems: ['гарсоњер', 'garsonjer'],
    label: 'гарсоњера',
    subNouns: [
      { forms: ['студио', 'студиото', 'studio', 'studioto'], label: 'студио' },
    ],
  },
  apartment: {
    stems: ['апартман', 'апартманч', 'apartman', 'apartmanch', 'apartmanc', 'апартмент', 'apartment', 'дуплекс', 'duplex', 'dupleks'],
    // The 12:51 capture «САКАМ ДА КУПАМ АПАРТМАНЧЕ …» was answered with the
    // type question because «апартманче» was not a surface form at all — the
    // apartment family listed only «апартман/апартмент/дуплекс». Every
    // diminutive/definite/plural/Latin spelling is listed here so every reader
    // (exact form, loose mention, mention binder, typo fallback) agrees.
    forms: [
      'апартман', 'апартманот', 'апартмани', 'апартманите',
      'апартманче', 'апартманчето', 'апартманчиња', 'апартманчињата',
      'apartmanche', 'apartmancheto', 'apartmanchinja', 'apartmanchinjata',
      'apartmance', 'apartmanceto', 'apartmancinja', 'apartmancinjata',
      'apartman', 'apartmanot', 'apartmani', 'apartmanite',
      'апартмент', 'apartment', 'condo', 'condos', 'дуплекс', 'дуплексот', 'дуплекси', 'дуплексите',
      'duplex', 'duplexes', 'dupleks', 'dupleksot', 'dupleksi', 'dupleksite',
    ],
    singularForms: [
      'апартман', 'апартманот', 'апартманче', 'апартманчето',
      'apartmanche', 'apartmancheto', 'apartmance', 'apartmanceto',
      'apartman', 'apartmanot', 'апартмент', 'apartment', 'condo',
      'дуплекс', 'дуплексот', 'duplex', 'dupleks', 'dupleksot',
    ],
    pluralForms: [
      'апартмани', 'апартманите', 'апартманчиња', 'апартманчињата',
      'apartmanchinja', 'apartmanchinjata', 'apartmancinja', 'apartmancinjata',
      'apartmani', 'apartmanite', 'condos', 'дуплекси', 'дуплексите',
      'duplexes', 'dupleksi', 'dupleksite',
    ],
    label: 'апартман',
  },
  land: {
    stems: ['плац', 'плацч', 'plac', 'placch', 'ploc', 'плоц', 'земјишт', 'zemjist'],
    forms: [
      'плац', 'плацот', 'плацови', 'плацовите', 'plac', 'placot', 'placovi',
      'плацче', 'плацчето', 'плацчиња', 'плацчињата',
      'placche', 'placcheto', 'placchinja', 'placchinjata',
      'ploc', 'plocot', 'земјиште', 'земјиштето', 'zemjiste', 'zemjisteto',
      'land', 'lands', 'plot', 'plots',
      'плацеви', 'плацевите', 'placevi',
    ],
    singularForms: [
      'плац', 'плацот', 'плацче', 'плацчето', 'placche', 'placcheto',
      'plac', 'placot', 'ploc', 'plocot',
      'земјиште', 'земјиштето', 'zemjiste', 'zemjisteto',
      'land', 'plot',
    ],
    pluralForms: [
      'плацови', 'плацовите', 'плацчиња', 'плацчињата', 'placovi', 'placchinja', 'placchinjata',
      'плацеви', 'плацевите', 'placevi', 'lands', 'plots',
    ],
    formStems: ['плац', 'plac'],
    label: 'плац',
  },
  business: {
    stems: [
      'локал', 'lokal', 'деловен', 'deloven', 'дуќан', 'dukjan', 'dukan',
      // THE n-FOR-k TYPO AND THE COLLOQUIAL SYNONYM (the [05:04] capture):
      // «DUNJAN» and «БУТКА» are what people actually type and say for a shop;
      // neither was in the vocabulary, so the funnel asked the client which
      // type of property he meant immediately after he named it. Every stem is
      // single-script: `normalizeMc` never emits a mixed word, so one would be a
      // rule that can never match (and `lexicon-agreement` fails it).
      'дуњан', 'dunjan', 'бутка', 'butka',
      'канцелари', 'kancelari', 'магацин', 'magacin', 'продавниц', 'prodavnic',
      'бизнис', 'biznis', 'офис', 'ofis', 'склад', 'sklad', 'хала', 'hala',
      'ателје', 'atelje', 'пословен', 'posloven',
      'локалч', 'lokalch', 'дуќанч', 'dukjanch', 'бутик', 'butik',
      // English business/commercial nouns (the rent-discovery class table):
      // «business space», «commercial space», «office», «shop», «store».
      'business', 'commercial', 'office', 'shop', 'store', 'warehouse',
    ],
    forms: [
      'локал', 'локалот', 'локали', 'локалите', 'lokal', 'lokalot', 'lokali',
      'локалче', 'локалчето', 'локалчиња', 'локалчињата',
      'lokalche', 'lokalcheto', 'lokalchinja', 'lokalchinjata',
      'деловен простор', 'деловниот простор', 'деловни простори',
      'deloven prostor', 'delovniot prostor', 'dukjan', 'dukjanot', 'dukan', 'dukanot',
      'дуќан', 'дуќанот', 'дукан', 'дуканот', 'дуњан', 'дуњанот',
      'дуќанче', 'дуќанчето', 'дуќанчиња', 'дуќанчињата',
      'dukjanche', 'dukjancheto', 'dukjanchinja', 'dukjanchinjata',
      'dukjance', 'dukjanceto', 'dukjancinja', 'dukjancinjata',
      'dunjan', 'dunjanot', 'ducan', 'ducanot',
      'бутка', 'бутката', 'butka', 'butkata', 'канцеларија', 'канцеларијата', 'kancelarija',
      'магацин', 'магацинот', 'magacin', 'склад', 'sklad', 'хала', 'hala',
      'продавница', 'продавницата', 'prodavnica', 'ателје', 'atelje',
      'бутик', 'бутикот', 'бутици', 'бутиците', 'butik', 'butikot', 'butici', 'buticite',
      'boutique', 'boutiques',
      'бизнис простор', 'biznis prostor',
      'business space', 'commercial space', 'office space', 'office', 'shop', 'store', 'warehouse',
    ],
    singularForms: [
      'локал', 'локалот', 'локалче', 'локалчето', 'lokal', 'lokalot', 'lokalche', 'lokalcheto',
      'деловен простор', 'деловниот простор',
      'deloven prostor', 'delovniot prostor', 'дуќан', 'дуќанот', 'дуќанче', 'дуќанчето',
      'dukjan', 'dukjanot', 'dukjanche', 'dukjancheto', 'dukjance', 'dukjanceto',
      'dukan', 'dukanot', 'дукан', 'дуканот', 'дуњан', 'дуњанот',
      'dunjan', 'dunjanot', 'ducan', 'ducanot', 'бутка', 'бутката', 'butka', 'butkata',
      'канцеларија', 'канцеларијата', 'kancelarija', 'магацин',
      'магацинот', 'magacin', 'склад', 'sklad', 'хала', 'hala',
      'продавница', 'продавницата', 'prodavnica', 'ателје', 'atelje',
      'бутик', 'бутикот', 'butik', 'butikot', 'boutique',
      'бизнис простор', 'biznis prostor',
      'business space', 'commercial space', 'office space', 'office', 'shop', 'store', 'warehouse',
    ],
    pluralForms: [
      'локали', 'локалите', 'lokali', 'локалчиња', 'локалчињата', 'lokalchinja', 'lokalchinjata',
      'дуќанчиња', 'дуќанчињата', 'dukjanchinja', 'dukjanchinjata', 'dukjancinja', 'dukjancinjata',
      'бутици', 'бутиците', 'butici', 'buticite', 'boutiques', 'деловни простори',
    ],
    formStems: ['локал', 'lokal', 'канцелари', 'kancelari', 'магацин', 'magacin'],
    label: 'деловен простор',
    subNouns: [
      { forms: ['локал', 'локалот', 'локали', 'локалите', 'lokal', 'lokalot', 'lokali', 'локалче', 'локалчето', 'lokalche', 'lokalcheto'], label: 'локал' },
      {
        forms: [
          'дуќан', 'дуќанот', 'dukjan', 'dukjanot', 'dukan', 'dukanot',
          'дуќанче', 'дуќанчето', 'dukjanche', 'dukjancheto', 'dukjance', 'dukjanceto',
          'дукан', 'дуканот', 'дуњан', 'дуњанот', 'dunjan', 'dunjanot',
          'ducan', 'ducanot', 'бутка', 'бутката', 'butka', 'butkata',
        ],
        label: 'дуќан',
      },
      { forms: ['канцеларија', 'канцеларијата', 'kancelarija'], label: 'канцеларија' },
      { forms: ['магацин', 'магацинот', 'magacin'], label: 'магацин' },
      { forms: ['склад', 'sklad'], label: 'склад' },
      { forms: ['хала', 'hala'], label: 'хала' },
      { forms: ['продавница', 'продавницата', 'prodavnica'], label: 'продавница' },
    ],
  },
  garage: {
    stems: ['гараж', 'гаражч', 'garaz', 'garazhch'],
    forms: [
      'гаража', 'гаражата', 'гаражи', 'гаражите',
      'гаражче', 'гаражчето', 'гаражчиња', 'гаражчињата',
      'garazhche', 'garazhcheto', 'garazhchinja', 'garazhchinjata',
      'garaza', 'garazha', 'garazhi',
    ],
    singularForms: ['гаража', 'гаражата', 'гаражче', 'гаражчето', 'garaza', 'garazha', 'garazhche', 'garazhcheto'],
    pluralForms: ['гаражи', 'гаражите', 'гаражчиња', 'гаражчињата', 'garazhi', 'garazhchinja', 'garazhchinjata'],
    formStems: ['гараж', 'garaz'],
    label: 'гаража',
  },
  /**
   * Words about a property that name NO category — they keep a search ("what
   * do you have") alive without narrowing it. A funnel that read «имотот» as a
   * flat served the wrong cards; the tail here is what "untyped" means.
   */
  generic: {
    stems: [
      'имот', 'imot', 'недвижност', 'nedviznost', 'некретнин', 'nekretnin',
      'објект', 'objekt', 'простор', 'prostor', 'зград', 'zgrad', 'соба', 'soba',
      'дом', 'dom', 'станбен', 'stamben', 'куќишт', 'kukjisht',
    ],
    forms: [
      'имот', 'имотот', 'imot', 'imotot', 'недвижност', 'недвижноста', 'nedviznost',
      'некретнина', 'nekretnina', 'објект', 'објектот', 'objekt', 'простор',
      'просторот', 'prostor', 'зграда', 'зградата', 'zgrada', 'соба', 'собата',
      'soba', 'дом', 'домот', 'dom',
      'простори', 'просторите', 'prostori',
    ],
    singularForms: [
      'имот', 'имотот', 'imot', 'imotot', 'недвижност', 'недвижноста', 'nedviznost',
      'некретнина', 'nekretnina', 'објект', 'објектот', 'objekt',
      'зграда', 'зградата', 'zgrada', 'соба', 'собата', 'soba',
      'простор', 'просторот', 'prostor', 'дом', 'домот', 'dom',
    ],
    pluralForms: ['простори', 'просторите', 'prostori'],
    label: 'недвижност',
  },
};

const ALL: readonly PropertyCategory[] = [
  'house', 'flat', 'garsonjera', 'apartment', 'land', 'business', 'garage', 'generic',
];

/** Categories that ARE a home (a гapсоњера and an апартман are flats too). */
export const HOME_CATEGORIES: readonly PropertyCategory[] = ['house', 'flat', 'garsonjera', 'apartment'];

/** The words Lina uses for a category in copy. */
export function categoryLabel(cat: PropertyCategory): string {
  return PROPERTY_WORDS[cat].label;
}

// The alternation strings are pure per category subset; detectors ask for the
// same subset on every turn, so build each string once instead of re-sorting
// and re-joining the form lists on every call.
const ALT_CACHE = new Map<string, string>();
function cachedAlternation(kind: string, cats: readonly PropertyCategory[], build: () => string): string {
  const key = `${kind}:${cats.join('|')}`;
  const hit = ALT_CACHE.get(key);
  if (hit !== undefined) return hit;
  const out = build();
  ALT_CACHE.set(key, out);
  return out;
}

/**
 * LOOSE reading — stem + `\p{L}*`, whole-word bounded. For "is this message
 * about a стан?" (mention/description reading), never for a category lock.
 */
export function looseTypePattern(cats: readonly PropertyCategory[] = ALL): string {
  // Stems AND forms: a form whose prefix is not a safe stem («кука», which
  // shares no stem with «куќа» because «кук» alone would match «кукуруз») must
  // still be inside the wider class — the FORM reading is a SUBSET of LOOSE by
  // contract, and the agreement sweep enforces it.
  return cachedAlternation('loose', cats, () => {
    const list = cats.flatMap((c) => [...PROPERTY_WORDS[c].stems, ...PROPERTY_WORDS[c].forms]);
    return `${NB}${stemList(list)}${NA}`;
  });
}

/**
 * FORM reading — the category is NAMED: enumerated surface forms, whole word.
 * Every category lock, funnel slot and negated-span stripper reads this.
 */
export function typeFormPattern(cats: readonly PropertyCategory[] = ALL): string {
  return `${NB}${typeFormAlternation(cats)}${NA}`;
}

/**
 * The FORM alternation WITHOUT boundaries — for a caller that already sits
 * inside its own guard (the recall detector composes `${NB}…${NA}` around it,
 * and two boundary pairs in one pattern is how a lookbehind silently eats the
 * word before it).
 */
export function typeFormAlternation(cats: readonly PropertyCategory[] = ALL): string {
  // LONGEST FIRST: «деловен простор» must win over «простор» alone, and
  // «гарсоњера» over the «гарсон»-prefixed accidents.
  //
  // An IDENTITY-SAFE stem (formStems) joins INFLECTED — a stem is a prefix by
  // definition, so the bare letters would match nothing («kukj» in «KUKJAA»).
  // Every other entry joins verbatim, which is what keeps «станбен» out.
  return cachedAlternation('form', cats, () => {
    const list = cats
      .flatMap((c) => [
        ...PROPERTY_WORDS[c].forms,
        ...(PROPERTY_WORDS[c].formStems ?? []).map((stem) => `${stem}\\p{L}*`),
      ])
      .sort((a, b) => b.length - a.length);
    return `(?:${list.join('|')})`;
  });
}

// THE NEGATED CATEGORY IS NOT THE CATEGORY (the [19:07] capture): «SAKAM DUKJAN
// DA ZEMAM , NE STAN» IS a business search — but `detectBusiness` vetoes itself
// on ANY residential word and `detectFlat` read the same «NE STAN» as "the
// client wants a flat", so the funnel kept asking about «станот» and the type
// the client had just corrected was never on file. A category word behind a
// CORRECTION negation («ne/не/namesto/наместо/без» + an optional want-verb) is
// the category being REFUSED: strip that span before every category reader,
// the same way the fee detectors strip a negated complaint (an «oваа политика
// не ми е ок» is not approval either). The rule is symmetric on purpose —
// «NE DUKJAN, STAN» releases the business category the same way.
//
// A CONJUNCTION CONTINUES THE NEGATED LIST («NE GARSONJERI I KUKJI», «ne X ni
// Y»), so every later noun belongs to the refused set too. A COMMA does NOT:
// «NE KUKJA, STAN» is a correction whose second noun is the POSITIVE choice.
const NEGATED_CATEGORY_LEAD =
  '(?<![\\p{L}\\p{N}])(?:ne|не|namesto|наместо|bez|без)\\s+'
  // The optional want-verb between the negation and the noun, including the
  // dative clitic the spoken language puts there («не МИ треба стан»).
  + '(?:(?:sakam|сакам|baram|барам|treba|треба|sum|сум|sme|сме|taka|така'
  + '|mi|ми|ni|ни|ti|ти|vi|ви|go|го|ja|ја|mu|му)\\s+){0,2}';
const NEGATED_CATEGORY_RE = new RegExp(
  `${NEGATED_CATEGORY_LEAD}${typeFormAlternation()}(?![\\p{L}\\p{N}])`
  + `(?:\\s*(?:\\b(?:i|и|or|или|ni|ни)\\b)\\s*${typeFormAlternation()}(?![\\p{L}\\p{N}]))*`,
  'giu');

/** The message with every NEGATED category mention removed — the input every
 *  category reader must use, so a correction («NE STAN») releases the category
 *  it names instead of arming it. */
export function stripNegatedCategoryWords(text: string): string {
  return text.replace(NEGATED_CATEGORY_RE, ' ');
}

/**
 * PLURAL FORM alternation (no boundaries) — «станови», «куќи», «плацеви».
 * The plural is the MARKET signal (a segment question), the singular is one
 * listing; deriving it from the same table is what keeps the two readers
 * honest (the router and `hasMarketTypePlural` each had their own list).
 */
export function typePluralAlternation(cats: readonly PropertyCategory[] = ALL): string {
  return cachedAlternation('plural', cats, () => {
    const list = cats
      .flatMap((c) => [...PROPERTY_WORDS[c].pluralForms])
      .sort((a, b) => b.length - a.length);
    return `(?:${list.join('|')})`;
  });
}

/** Singular-only FORM alternation (no boundaries) — the unit-less recall arm. */
export function typeSingularAlternation(cats: readonly PropertyCategory[] = ALL): string {
  return cachedAlternation('singular', cats, () => {
    const list = cats
      .flatMap((c) => [...PROPERTY_WORDS[c].singularForms])
      .sort((a, b) => b.length - a.length);
    return `(?:${list.join('|')})`;
  });
}

/** Compiled loose matcher (stems + inflection), for the mention reading. */
export const PROPERTY_TYPE_LOOSE_RE = new RegExp(looseTypePattern(), 'iu');

/**
 * THE ONE READER: which categories does this message NAME? Both scripts, raw
 * and normalised (a Latin spelling the normaliser cannot map still counts —
 * the FORM list carries the Latin forms itself).
 *
 * Build it once and reuse: `new RegExp(typeFormPattern(), 'iu')` is costly to
 * construct per message, so the module keeps the default matcher.
 */
let FORM_RE: RegExp | undefined;
function formRe(): RegExp {
  FORM_RE ??= new RegExp(typeFormPattern(), 'iu');
  return FORM_RE;
}

const CATEGORY_FORMS_RE = new Map<PropertyCategory, RegExp>();
const SUB_FORMS_RE = new WeakMap<object, RegExp>();
function compileFormsRe(forms: readonly string[]): RegExp {
  return new RegExp(`${NB}(?:${forms.map(escapeRe).join('|')})${NA}`, 'iu');
}
function categoryFormsRe(cat: PropertyCategory): RegExp {
  let re = CATEGORY_FORMS_RE.get(cat);
  if (!re) {
    re = compileFormsRe(PROPERTY_WORDS[cat].forms);
    CATEGORY_FORMS_RE.set(cat, re);
  }
  return re;
}
function subFormsRe(sub: { forms: readonly string[] }): RegExp {
  let re = SUB_FORMS_RE.get(sub);
  if (!re) {
    re = compileFormsRe(sub.forms);
    SUB_FORMS_RE.set(sub, re);
  }
  return re;
}

const CATEGORY_RESULTS_CACHE = new Map<string, PropertyCategory[]>();
const CATEGORY_RESULTS_CACHE_MAX = 1024;
export function propertyCategoriesIn(text: string): PropertyCategory[] {
  const hit = CATEGORY_RESULTS_CACHE.get(text);
  if (hit) return [...hit];
  const seen: PropertyCategory[] = [];
  const probe = `${text}\n${normalizeMc(text)}`;
  for (const cat of ALL) {
    if (categoryFormsRe(cat).test(probe)) seen.push(cat);
  }
  if (CATEGORY_RESULTS_CACHE.size >= CATEGORY_RESULTS_CACHE_MAX) CATEGORY_RESULTS_CACHE.clear();
  CATEGORY_RESULTS_CACHE.set(text, seen);
  return [...seen];
}

/** Does the message NAME this category (or, for a home, a narrower one)? */
export function namesCategory(text: string, cat: PropertyCategory): boolean {
  const named = propertyCategoriesIn(text);
  if (named.includes(cat)) return true;
  // A гapсоњера / апартман IS a flat; a flat is a home but not a house.
  if (cat === 'flat') return named.some((c) => c === 'garsonjera' || c === 'apartment');
  if (cat === 'house') return named.includes('house');
  return false;
}

/**
 * The single strongest category the message names, for the copy that has to
 * say one noun back («Таа куќа е стара понуда…»). Business first: a
 * «деловен простор» contains the generic «простор» and must never read as one.
 */
export function readPropertyCategory(text: string): PropertyCategory | undefined {
  const named = propertyCategoriesIn(text);
  const order: PropertyCategory[] = [
    'business', 'land', 'garsonjera', 'apartment', 'house', 'flat', 'garage', 'generic',
  ];
  return order.find((c) => named.includes(c));
}

/**
 * The NOUN to say back — the finest form the message names («локал» for a
 * локал, «деловен простор» for the family, «куќа» for a куќа). Used by the copy
 * readers so the ack never calls a локал a деловен простор.
 */
const READ_NOUN_CACHE = new Map<string, string | undefined>();
const READ_NOUN_CACHE_MAX = 1024;
export function readPropertyNoun(text: string): string | undefined {
  if (READ_NOUN_CACHE.has(text)) return READ_NOUN_CACHE.get(text);
  const out = readPropertyNounImpl(text);
  if (READ_NOUN_CACHE.size >= READ_NOUN_CACHE_MAX) READ_NOUN_CACHE.clear();
  READ_NOUN_CACHE.set(text, out);
  return out;
}

function readPropertyNounImpl(text: string): string | undefined {
  const probe = `${text}\n${normalizeMc(text)}`;
  const order: PropertyCategory[] = [
    'business', 'land', 'garsonjera', 'apartment', 'house', 'flat', 'garage', 'generic',
  ];
  for (const cat of order) {
    const words = PROPERTY_WORDS[cat];
    for (const sub of words.subNouns ?? []) {
      if (subFormsRe(sub).test(probe)) {
        return sub.label;
      }
    }
    if (categoryFormsRe(cat).test(probe)) {
      return words.label;
    }
  }
  return undefined;
}

/** `true` when the message names a category the funnel can serve as a home. */
export function namesHomeCategory(text: string): boolean {
  return propertyCategoriesIn(text).some((c) => HOME_CATEGORIES.includes(c));
}

/**
 * ONE-LETTER TYPOS OF THE CATEGORY NOUNS — the owner's 2026-11-22 directive:
 * "EXPAND THE WORD RECOGNITION, WITH TYPOS FOR ALL TYPES OF PROPERTIES".
 *
 *  THE [05:04] CAPTURE: «SAKAM DA IZNAJMAM DUNJAN VO CENTAR» — «дуќан» typed
 *  with n for k — matched nothing, so the discovery funnel asked «кој тип
 *  недвижност Ве интересира — стан, куќа, деловен простор или плац?» of a
 *  client who had just named it. Every category had the same hole (KUKAA,
 *  SALON → …), because the form lists are exact.
 *
 *  The FUZZY layer is deliberately narrow: a token of 5+ letters within ONE
 *  edit of a real form of exactly one category. Under 5 letters the distance-1
 *  neighbourhood is full of ordinary words («стан» vs «стана/стани» and
 *  «стада», «вила» vs «вина»), and a token that is a typo of TWO categories is
 *  ambiguous by construction and names nothing. The shared reader is
 *  `fuzzyHasToken` (normalize.ts) — the same one the day words use.
 */
const CATEGORY_TYPO_CACHE = new Map<string, PropertyCategory | undefined>();
const CATEGORY_TYPO_CACHE_MAX = 1024;
export function detectCategoryTypo(text: string): PropertyCategory | undefined {
  const probe = String(text ?? '').trim();
  if (!probe) return undefined;
  if (CATEGORY_TYPO_CACHE.has(probe)) return CATEGORY_TYPO_CACHE.get(probe);
  const out = detectCategoryTypoImpl(probe);
  if (CATEGORY_TYPO_CACHE.size >= CATEGORY_TYPO_CACHE_MAX) CATEGORY_TYPO_CACHE.clear();
  CATEGORY_TYPO_CACHE.set(probe, out);
  return out;
}

function detectCategoryTypoImpl(probe: string): PropertyCategory | undefined {
  // An EXACT name is never overruled by a fuzzy one (the caller asks the typo
  // reader only when the form reader found nothing, but this keeps the helper
  // honest on its own as well).
  if (propertyCategoriesIn(probe).length > 0) return undefined;
  const hits: PropertyCategory[] = [];
  for (const { cat, words } of FUZZY_CATEGORY_WORDS) {
    if (fuzzyHasToken(probe, words)) hits.push(cat);
  }
  return hits.length === 1 ? hits[0] : undefined;
}

const FUZZY_CATEGORY_WORDS: Array<{ cat: PropertyCategory; words: string[] }> = ALL
  .filter((cat) => cat !== 'generic')
  .map((cat) => ({
    cat,
    words: (PROPERTY_WORDS[cat].forms as readonly string[])
      .filter((w) => w.length >= 5 && !/\s/u.test(w)) as string[],
  }))
  .filter((entry) => entry.words.length > 0);

/** Unused import guard (formRe is kept for callers that want the raw matcher). */
export function propertyFormMatcher(): RegExp {
  return formRe();
}

function escapeRe(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
