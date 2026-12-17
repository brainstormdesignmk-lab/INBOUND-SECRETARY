/**
 * THE PLACE LEXICON — a POINT, an AREA, or the place already bound.
 *
 * «кај/до/близу + X» reads a landmark the map can resolve; «во + X» reads a
 * district. That distinction is a CONTRACT in this appliance (AGENTS.md §4r):
 * the place lane owns the point answer, the recall/discovery lanes own the
 * area. It was spelled out locally in three places (the one-place reading, the
 * description precedence, the recall gate) and a local copy drifts — the first
 * version of the recall gate read «до» as a landmark even when it was a PRICE
 * («имавте куќа во Скопје Север ДО 130.000»), which silently handed the turn
 * back to the criteria grill.
 *
 * The guards that make it correct, encoded here once:
 *   • the preposition must be followed by a NON-NUMERIC word (a price is not a
 *     place);
 *   • «кај вас/нас» is the AGENCY anchor (a memory line), not a place name;
 *   • «таму/тамо/там» points at the place already bound in the session.
 */

import { NB, NA, WS } from './text';
import { normalizeMc } from '../normalize';
import { readPropertyNoun, PROPERTY_WORDS } from './property';

/** Prepositions that introduce a landmark (both scripts). */
export const LANDMARK_PREPS = [
  'кај', 'kaj', 'кaj', 'до', 'do', 'близу', 'blizu', 'наспроти', 'nasproti',
  'спроти', 'sproti', 'околу', 'okolu', 'near', 'close',
];
/** The adverb that points at the place already on the table. */
export const ANCHOR_ADVERBS = ['таму', 'тамо', 'там', 'tamu', 'tamo', 'tam'];
/** Prepositions that introduce an area/district (never a point). */
export const AREA_PREPS = ['во', 'vo', 'на', 'na', 'низ', 'niz', 'по', 'po'];

/** «во близина на» — a landmark phrase, not two separate prepositions. */
const NEAR_PHRASE = `(?:во\\s+близина\\s+на|vo\\s+blizina\\s+na)`;
/** The agency anchor — a memory line, never a landmark. */
const AGENCY_ANCHOR = '(?:вас|нас|vas|nas)';

/**
 * A landmark PREPOSITION with something that can be a place after it:
 * not a digit, not the agency pronoun. Used as a test, not for extraction.
 */
export function landmarkPrepPattern(): RegExp {
  // THE LATIN «do» HAS AN ENGLISH HOMONYM (the 09:14 English rows): «DO YOU
  // HAVE A FLAT …» is a question, not «до <landmark>». The Latin arm is
  // guarded against the English auxiliary subject; the Cyrillic «до» stays
  // unconditional.
  const preps = LANDMARK_PREPS
    .map(p => p === 'do' ? 'do(?!\\s+(?:you|i|we|they|he|she|it|not)\\b)' : p)
    .join('|');
  return new RegExp(
    `${NB}(?:${preps})${NA}${WS}`
    + `(?!\\d|${AGENCY_ANCHOR}${NA})`,
    'iu',
  );
}

/** «во близина на» alone (it carries its own «на», so it needs no complement test). */
export function nearPhrasePattern(): RegExp {
  return new RegExp(`${NB}${NEAR_PHRASE}${NA}`, 'iu');
}

export function anchorAdverbPattern(): RegExp {
  return new RegExp(`${NB}(?:${ANCHOR_ADVERBS.join('|')})${NA}`, 'iu');
}

/** Compiled matchers (the handler asks these once per message). */
export const LANDMARK_PREP_RE = landmarkPrepPattern();
export const NEAR_PHRASE_RE = nearPhrasePattern();
export const ANCHOR_ADVERB_RE = anchorAdverbPattern();

/**
 * THE ONE PREDICATE: does this clause read a POINT (a landmark or the bound
 * place) rather than a district? Every lane that has to decide between the
 * two calls THIS — never a local copy of the list.
 */
export function isLandmarkAnchored(text: string): boolean {
  return LANDMARK_PREP_RE.test(text)
    || NEAR_PHRASE_RE.test(text)
    || ANCHOR_ADVERB_RE.test(text);
}

// ── A DESTINATION NAMED BY ITS TYPE ─────────────────────────────────────────
// «НА КОЛКАВО РАСТОЈАНИЕ Е ОД ГРАДИНКАВА ?» (the [12:28] capture) arrived one
// turn after Lina had named the kindergarten, so «градинкава» IS that place —
// but it is a TYPE NOUN with a definite suffix, not a name: the map has nothing
// to look up, and the distance lane therefore had no destination and dropped
// the question (the POI-confirm lane then answered it with an unrelated place).
//
// This table is the other half of that reference: the client's own word for a
// place class → the map's `type` values for it. It is the vocabulary of the
// rotation, not a new taxonomy — every entry names a type the map really
// carries (see src/geo/types.ts and DURABLE_CLAIM_TYPES).
const PLACE_TYPE_NOUNS: Array<{ types: string[]; nouns: string[] }> = [
  { types: ['kindergarten', 'preschool'], nouns: ['градинка', 'градинки', 'kindergarten', 'gradinka', 'vrticka'] },
  { types: ['school', 'primary_school', 'secondary_school'], nouns: ['училиште', 'школо', 'училишта', 'uciliste', 'skolo', 'school'] },
  { types: ['university', 'faculty', 'college'], nouns: ['факултет', 'универзитет', 'fakultet', 'univerzitet', 'university'] },
  { types: ['pharmacy', 'chemist'], nouns: ['аптека', 'аптеки', 'apteka', 'apteki', 'pharmacy'] },
  { types: ['hospital'], nouns: ['болница', 'болници', 'bolnica', 'hospital'] },
  { types: ['clinic', 'doctors', 'dentist'], nouns: ['клиника', 'амбуланта', 'klinika', 'ambulanta', 'clinic'] },
  { types: ['church', 'cathedral', 'place_of_worship', 'mosque', 'monastery'], nouns: ['црква', 'цркви', 'катедрала', 'џамија', 'манастир', 'crkva', 'dzamija', 'church'] },
  { types: ['park', 'garden', 'playground'], nouns: ['парк', 'паркче', 'park', 'parkce'] },
  { types: ['square', 'plaza'], nouns: ['плоштад', 'плоштадот', 'plostad', 'square'] },
  { types: ['market', 'marketplace', 'bazaar'], nouns: ['пазар', 'пазарче', 'pazar', 'pazarce', 'market'] },
  { types: ['supermarket', 'grocery', 'convenience'], nouns: ['супермаркет', 'маркет', 'продавница', 'supermarket', 'prodavnica'] },
  { types: ['mall', 'shopping_mall', 'department_store'], nouns: ['мол', 'молот', 'трговски', 'тц', 'mol', 'molot', 'mall'] },
  { types: ['museum', 'gallery'], nouns: ['музеј', 'галерија', 'muzej', 'galerija', 'museum'] },
  { types: ['theatre', 'theater'], nouns: ['театар', 'театарот', 'teatar', 'theatre'] },
  { types: ['cinema'], nouns: ['кино', 'киното', 'kino', 'cinema'] },
  { types: ['library'], nouns: ['библиотека', 'biblioteka', 'library'] },
  { types: ['stadium', 'arena', 'sports_hall', 'hall', 'community_centre', 'cultural_center'], nouns: ['стадион', 'сала', 'салата', 'stadion', 'sala', 'stadium'] },
  { types: ['embassy', 'diplomatic'], nouns: ['амбасада', 'амбасадата', 'ambasada', 'embassy'] },
  { types: ['courthouse', 'government', 'townhall', 'police', 'post_office'], nouns: ['суд', 'општина', 'влада', 'полиција', 'пошта', 'sud', 'opstina', 'policija', 'posta'] },
  { types: ['hotel', 'hostel', 'motel'], nouns: ['хотел', 'хотелот', 'hotel', 'hotelot'] },
  { types: ['cafe', 'restaurant', 'bar', 'fast_food'], nouns: ['кафе', 'кафеана', 'кафич', 'ресторан', 'kafe', 'kafic', 'restoran', 'cafe'] },
  { types: ['bank', 'atm'], nouns: ['банка', 'банкомат', 'banka', 'bankomat', 'bank'] },
  { types: ['fitness_centre', 'gym', 'swimming_pool'], nouns: ['теретана', 'фитнес', 'базен', 'teretana', 'fitnes', 'bazen'] },
  { types: ['fuel', 'gas_station'], nouns: ['бензинска', 'пумпа', 'benzinska', 'pumpa'] },
  { types: ['bridge'], nouns: ['мост', 'мостот', 'most', 'mostot', 'bridge'] },
];

/** Nouns that LOOK like a class word but name something else («паркинг» is a
 *  parking lot, not a park) — checked before the table so a stem never wins on
 *  a prefix. */
const NOUN_FALSE_FRIENDS = ['паркинг', 'паркет', 'паркиралиште', 'parking', 'parket', 'parkiraliste'];

/** The words that may STAND BESIDE a class noun without turning the phrase into
 *  a NAME: prepositions and the demonstratives the client wraps around it
 *  («до градинкава», «во молот», «кај тоа училиште»). Everything else is
 *  content — a name, a district, a street — and a name is the map search's
 *  job. This is not pedantry: the bare-suffix match read «SITI MOL» as the
 *  shopping-mall CLASS (a real name ends in the noun) and bound a mall
 *  question to the last mall slot on the rotation (the [04:46] regression). */
const CLASS_FILLER_WORDS = new Set([
  ...LANDMARK_PREPS, ...AREA_PREPS,
  'од', 'od', 'кон', 'kon', 'покрај', 'pokraj', 'измеѓу', 'izmegju',
  'близина', 'blizina', 'наспроти', 'nasproti', 'спроти', 'sproti',
  'тој', 'таа', 'тоа', 'ова', 'оваа', 'оваа', 'тие', 'тој', 'истиот', 'истата', 'истото',
  'toj', 'taa', 'toa', 'ova', 'ovaa', 'tie', 'istiot', 'istata', 'istoto',
]);

/**
 * The map TYPE values a destination phrase names — «градинкава» →
 * ['kindergarten'], «од училиштето» → the school family — or undefined when
 * the phrase is not a bare class noun (a real name belongs to the map search).
 *
 * A noun matches as a whole word with at most three inflection letters after
 * it (градинка|та/ва/те, училиште|то, аптека|ва): a phrase carrying a NAME
 * («училиште Димитар Миладинов») is not a class reference, so only a phrase
 * whose words are the noun plus a short suffix is accepted.
 */
export function placeTypesFromNoun(phrase: string): string[] | undefined {
  const raw = String(phrase ?? '').toLowerCase().replace(/[^\p{L}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return undefined;
  const forms = [raw];
  const norm = normalizeMc(raw);
  if (norm && norm !== raw) forms.push(norm.toLowerCase());
  for (const f of forms) {
    if (NOUN_FALSE_FRIENDS.some(w => new RegExp(`(?:^|\\s)${w}\\p{L}*`, 'u').test(f))) return undefined;
  }
  for (const row of PLACE_TYPE_NOUNS) {
    for (const noun of row.nouns) {
      // THE NOUN MUST BE THE WHOLE PHRASE (fillers aside). «градинкава» is the
      // class; «Kindergarten "Kocho Racin"» and «SITI MOL» are NAMES — the
      // word appearing inside them says nothing about what the client means,
      // and a name lookup is exactly what the map search is for.
      const bare = new RegExp(`^${noun.trim()}\\p{L}{0,3}$`, 'u');
      const words = forms.map(f => f.split(' '))
        .map(ws => ws.filter(w => !CLASS_FILLER_WORDS.has(w)));
      if (words.some(ws => ws.length === 1 && bare.test(ws[0]!))) return row.types;
    }
  }
  return undefined;
}

// ── WHAT A PLACE NAME CANNOT BE ─────────────────────────────────────────────
// Every place reader in this appliance ends at one door (the handler's
// `resolvePlace`), and the readers that find nothing are GUESSES: the last words
// of a clause, the whole message read as one name, each side of a conjunction.
// When such a guess fails, the miss recorder wrote it down as "a place the map
// does not know" — so the weekly map-gap list filled with the client's grammar
// and the real gaps (`црногорска амбасада`, `лептокарија`, `маѓар`) sat under
// it. The field corpus (30 days, 74.7k miss rows) ranked «KAJ» 141 times, «SEGA»
// 35, «ЗДРАВО» 39, «AKO SI CELOSNO POSVETENA» 26, «DUKJAN» 10 — 33 of the 74
// "names the map does not know" were not names at all, and 4 of the top 5 were
// grammar. Worse than noise: the same candidates were offered to the FUZZY map
// lookup first, which is how «ZDRAVO» bound the bar «Bidi Zdrav» and «VIDI»
// bound «Вода 93» — a wrong geography from a greeting.
//
// THE RULE IS STRUCTURAL, not a word count: a place is named by the client's
// own words, so a candidate can be a name only when
//   1. it is not a command (a `/…` TUI line is never a client's place);
//   2. after its OPENERS are peeled (`кај`, `до`, `во близина на`, `околу`) a
//      word is left — the opener is grammar that INTRODUCES a name, so peeling
//      it classifies the rest (`КАЈ БИСЕР АЕРОДРОМ` is «БИСЕР АЕРОДРОМ»);
//   3. its FIRST word can head a name — function words, ask/see/want verbs,
//      greetings, question words, time adverbs and quantifiers never do. A
//      name is headed by its own first word, and no place is called «сега»;
//   4. it is not a bare TYPE noun (`DUKJAN`, `APARTMAN`, `STAN`): that names the
//      category the client wants, which is the funnel's question, not a place;
//   5. not EVERY word is ask grammar (`SAKAM DA KUPAM STAN` names nothing).
// The test is deliberately one-sided: a mixed phrase keeps its name
// («MADJAR MAALO SO DVE», «ДИМИТАР МИЛАДИНОВ СЕГА»), because losing a real gap is
// worse than one noisy row. Both scripts are listed (`normalizeMc` cannot fold
// every spelling, and the raw text is always tried first).

/** The words a client ASKS with — greetings, modals, auxiliaries and the
 *  ask/see/want verbs in the person forms the field types. Every word of a
 *  candidate must be one of these before the candidate names nothing; one set,
 *  read by `looksLikePlaceName` and by `isPlaceAskGrammar` (the handler's
 *  request-clause veto). Moved here from `deterministic.ts` so the store's miss
 *  recorder and the extractor cannot disagree about what "the client asks" is. */
export const PLACE_ASK_WORDS: readonly string[] = [
  'zdravo', 'здраво', 'pozdrav', 'поздрав', 'cao', 'чао', 'dobar', 'добар',
  'dobro', 'добро', 'utro', 'утро', 'vecer', 'вечер', 'popladne', 'попладне',
  'mozda', 'можда', 'moze', 'може', 'mozam', 'можам', 'mozeme', 'можеме',
  'kje', 'ќе', 'ke', 'ке', 'bide', 'биде', 'sum', 'сум', 'sme', 'сме', 'ste', 'сте',
  'sakam', 'сакам', 'sakame', 'сакаме', 'sakas', 'сакаш', 'sakate', 'сакате',
  'baram', 'барам', 'barame', 'бараме', 'baras', 'бараш', 'barate', 'барате',
  'kupam', 'купам', 'kupuvas', 'купуваш', 'kupuvame', 'купуваме', 'kupuvate', 'купувате',
  'iznajmam', 'изнајмам', 'iznajmuvam', 'изнајмувам', 'iznajmuvas', 'изнајмуваш',
  'iznajmuvame', 'изнајмуваме', 'iznajmuvate', 'изнајмувате',
  'gledam', 'гледам', 'gledav', 'гледав', 'gledame', 'гледаме',
  'vidi', 'види', 'vidov', 'видов', 'videte', 'видете', 'videl', 'видел',
  'mislam', 'мислам', 'mislim', 'мислим', 'misle', 'мисле',
  'dali', 'дали', 'zavisi', 'зависи', 'treba', 'треба', 'trebaat', 'требаат',
  'imam', 'имам', 'imame', 'имаме', 'imate', 'имате', 'ima', 'има',
  'znam', 'знам', 'nemozam', 'неможам',
];
const ASK = new Set(PLACE_ASK_WORDS);

/** Is this word one the client ASKS with (never a word a place is named with)? */
export function isPlaceAskGrammar(word: string): boolean {
  return ASK.has(String(word ?? '').toLowerCase());
}

/** The request/quantity frame — the words a wish is made of. Kept apart from
 *  `PLACE_ASK_WORDS` because the two are asked different questions: this set
 *  decides that a phrase is a REQUEST (so it can never be a name at all), the
 *  ask set also decides that a candidate is the client's grammar even when a
 *  place word rides along. `src/store/placeMisses.ts` re-exports it — the
 *  digest, the writer and the extractor read THIS list. */
export const PLACE_REQUEST_WORDS: readonly string[] = [
  // THE REQUEST FRAME
  'sakam', 'сакам', 'sakame', 'treba', 'треба', 'baram', 'барам', 'barame', 'iznajmam',
  'изнајмам', 'iznajmuvanje', 'изнајмување',   'kupam', 'купам', 'kupuvanje', 'купување', 'kupovina', 'куповина',
  'prodazba', 'продажба', 'prodavam', 'продавам', 'opcii', 'опции', 'opcija', 'опција',
  'ponuda', 'понуда', 'imate', 'имате', 'dali', 'дали', 'nebitno', 'небитно', 'dobro',
  'добро', 'daj', 'дај', 'pokazi', 'покажи', 'pokazhi', 'nesto', 'нешто', 'uste', 'уште',
  'mislam', 'мислам', 'deka', 'дека', 'bese', 'беше', 'kontaktiraj', 'контактирај',
  'me', 'ме', 'tamu', 'таму', 'ova', 'ова', 'ovaa', 'оваа', 'ovoj', 'овој', 'toj', 'тој',
  'taa', 'таа', 'normalno', 'нормално', 'novo', 'ново', 'nov', 'нов',
  // THE PROPERTY / TERMS FRAME
  'edna', 'една', 'eden', 'еден', 'edno', 'едно', 'dve', 'две', 'dva', 'два', 'tri', 'три',
  'sobi', 'соби', 'soba', 'соба', 'stan', 'стан', 'stn', 'kukja', 'куќа', 'kukji', 'куќи',
  'dvosoben', 'двособен', 'garsonjera', 'гарсоњера', 'potkrovje', 'поткровје',
  'potkrovlje', 'поткровље', 'sum', 'сум', 'sme', 'ne', 'не', 'go', 'го', 'ja', 'ја',
  'mi', 'ми', 'za', 'за', 'vo', 'во', 'na', 'на', 'so', 'со', 'od', 'од', 'do', 'до',
  'ili', 'или',
  'cena', 'цена', 'ceni', 'цени', 'kiri', 'кири', 'kirija', 'кирија', 'kirijata',
  'renta', 'рента', 'kvadrati', 'квадрати', 'kvadrat', 'квадрат', 'triesetina',
  // THE QUESTION FRAME
  'sto', 'што', 'koj', 'кој', 'koja', 'која', 'koi', 'кои', 'kade', 'каде', 'kako', 'како',
  'koga', 'кога', 'kolku', 'колку', 'zosto', 'зошто', 'se', 'се', 'naogja', 'наоѓа',
  'ima', 'има', 'li', 'ли', 'da', 'да',
  // COMPARATIVES / QUANTIFIERS / OTHER
  'poskapo', 'поскапо', 'poeftino', 'поефтино', 'pomalo', 'помало', 'poveke', 'повеќе',
  'najevtini', 'најевтини', 'eftino', 'евтино', 'bilo', 'било', 'drugo', 'друго',
  'drugi', 'други',
  // THE NAV / SITE FRAME (the client is reading our page, not naming a place)
  'sajt', 'сајт', 'stranica', 'страница', 'vashata', 'вашата', 'vas', 'вас',
  // THE ANSWER/DISCOURSE FRAME, found by replaying the 2026-11-16 day file: the
  // wish grammar logs the client's filler as a "place" («МОЖЕ» = maybe, «СЛИЧНО»
  // = similar, «ПОЗНАТО» = familiar, «БРОЈОТ» = the number, «ЖИВО» from «живо ме
  // интересира»). Each is a whole-message fragment on its own, and ranking it
  // as a map gap is instrument noise the operator cannot close.
  'mozhe', 'може', 'slicno', 'слично', 'poznato', 'познато', 'broj', 'број',
  'zivo', 'живо', 'vakvo', 'вакво', 'takvo', 'такво', 'veke', 'веќе',
  // A PHRASE IS NOT A NAME, and the same replay showed the wish grammar logging
  // whole ones: a criterion after the area («CENTAR . SPALNI»), a conjunction
  // joining TWO places the map can never bind as one («капитол и бисер»), and
  // pure time/comment talk («pred nekoe vreme» = some time ago, «prekrasen
  // izbor» = lovely choice). None of them is a place the operator could add.
  'i', 'и', 'e', 'е', 'po', 'по', 'nad', 'над', 'pred', 'пред', 'oko', 'око',
  'spalni', 'спални', 'spalna', 'спална', 'kupuvam', 'купувам',
  'seuste', 'сеуште', 'nekoe', 'некое', 'vreme', 'време',
  'prekrasen', 'прекрасен', 'izbor', 'избор', 'imas', 'имаш', 'имас',
  'hmm', 'hmmm', 'interesno', 'интересно', 'okolu', 'околу', 'a', 'а',
  // …and a VENUE-TYPE noun with a definite article is the category, not a name
  // («КАФИЧОТ» = the café they are standing in, «ЌЕБАПОТ», «ПИЦЕРИЈАТА»). A real
  // venue name carries another word, and then this list cannot fire.
  'kafic', 'кафич', 'kebab', 'кебап', 'picerija', 'пицерија', 'pekara', 'пекара',
  // Place-type nouns with a determiner / a proximity word (asking to narrow)
  'naselba', 'населба', 'reon', 'реон', 'blizina', 'близина', 'blixina', 'близу',
];

/** Words that can never HEAD a place name. Function words first (a name is not
 *  introduced by its own preposition — the opener is peeled before this test),
 *  then the verbs/adverbs/quantifiers the field corpus logged as "names".
 *  MATCHED EXACTLY: a prefix rule here would refuse «Солид»/«Дојранска» for
 *  starting with «со»/«до», and a name is only ever misread by a whole word. */
const NON_HEAD = new Set<string>([
  ...PLACE_ASK_WORDS, ...PLACE_REQUEST_WORDS,
  // prepositions / conjunctions / particles
  'kaj', 'кај', 'do', 'до', 'od', 'од', 'vo', 'во', 'na', 'на', 'so', 'со', 'za', 'за',
  'po', 'по', 'niz', 'низ', 'kon', 'кон', 'pokraj', 'покрај', 'izmegju', 'измеѓу',
  'blizu', 'близу', 'okolu', 'околу', 'около', 'sproti', 'спроти', 'nasproti', 'наспроти',
  'nakaj', 'накај', 'nad', 'над', 'pod', 'под', 'pred', 'пред', 'zad', 'зад', 'megju', 'меѓу',
  'duri', 'дури', 'preku', 'преку', 'naspram', 'наспрам', 'prema', 'према',
  'ako', 'ако', 'ama', 'ама', 'no', 'но', 'pa', 'па', 'ama', 'ама', 'znaci', 'значи',
  // pronouns / determiners
  'jas', 'јас', 'ti', 'ти', 'vie', 'вие', 'nie', 'ние', 'toa', 'тоа', 'ovie', 'овие',
  'ovi', 'ови', 'onoj', 'оној', 'onie', 'оние', 'site', 'сите', 'sekoj', 'секој',
  'sekoja', 'секоја', 'sekoe', 'секое', 'nitu', 'ниту', 'nego', 'него', 'niv', 'нив',
  'mene', 'мене', 'tebe', 'тебе', 'sebe', 'себе', 'nas', 'нас',
  // ask / see / want verbs in the forms the field types
  'barav', 'барав', 'razgleduvam', 'разгледувам', 'razgleduvav', 'разгледував',
  'razgleduvame', 'разгледуваме', 'razgleduvate', 'разгледувате', 'razgleduva', 'разгледува',
  'odgovara', 'одговара', 'prodolzi', 'продолжи', 'prodolzhi', 'продолжи', 'kazi', 'кажи',
  'najdi', 'најди', 'najdete', 'најдете', 'pisi', 'пиши', 'prati', 'прати',
  // greetings / discourse openers
  'ajde', 'ајде', 'vrska', 'врска', 'samo', 'само', 'sve', 'све', 'site', 'сите',
  'malku', 'малку', 'mnogu', 'многу', 'malce', 'малце', 'pomalce', 'помалце',
  'najmalce', 'најмалце', 'veke', 'веќе', 'sega', 'сега', 'momentov', 'моментов',
  'momentot', 'моментот', 'denes', 'денес', 'utre', 'утре', 'vcera', 'вчера',
  'posle', 'после', 'porano', 'порано', 'taka', 'така', 'vaka', 'вака',
  'zosto', 'зошто', 'kako', 'како', 'kolku', 'колку', 'kolkavo', 'колкаво',
  'kade', 'каде', 'koga', 'кога', 'dali', 'дали',
  // quantifiers / ordinals / comparatives that never head a name
  'prviot', 'првиот', 'posledniot', 'последниот', 'pogolem', 'поголем',
  'ostanati', 'останати', 'ostanatite', 'останатите', 'red', 'ред', 'denot', 'денот',
  'sto', 'сто', 'cetiri', 'четири', 'pet', 'пет', 'deset', 'десет', 'sest', 'шест',
]);

/** Grammar that INTRODUCES a place and is not part of its name. Peeled before
 *  the head test, never for the map lookup: `resolvePlace` must keep trying the
 *  client's own words, so classification and binding stay apart. */
const OPENERS = new Set<string>([
  ...LANDMARK_PREPS, ...AREA_PREPS, 'близина', 'blizina', 'реон', 'reon', 'на', 'na',
  'во', 'vo', 'кај', 'kaj', 'kon', 'кон', 'покрај', 'pokraj', 'крај', 'kraj',
]);

/** The needle with its leading openers peeled (`кај Бисер` → `Бисер`,
 *  `во близина на Порто` → `Порто`), or '' when it is openers alone. */
export function stripPlaceOpeners(text: string): string {
  const words = String(text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < words.length && OPENERS.has(words[i]!.toLowerCase())) i++;
  return words.slice(i).join(' ');
}

/** THE PROPERTY STEMS, inflected by at most three letters — the same bound
 *  `placeTypesFromNoun` uses, so «DUKJANCE» (a shop) is a bare category word
 *  while «Стандард» (стан + дард) is not. A stem is a word the client uses for
 *  WHAT HE WANTS, never for where it is. */
const PROPERTY_STEMS: readonly string[] = Object.values(PROPERTY_WORDS)
  .flatMap(w => [...w.stems, ...(w.formStems ?? [])]);
function isBarePropertyWord(word: string): boolean {
  const w = word.toLowerCase();
  if (readPropertyNoun(w) !== undefined) return true;
  return PROPERTY_STEMS.some(s => s.length >= 3 && w.startsWith(s)
    && w.length > s.length && w.length - s.length <= 3);
}

/**
 * IS THIS CANDIDATE A PLACE **NAME**, OR THE CLIENT'S GRAMMAR? The one predicate
 * behind three readers (see the note above `PLACE_ASK_WORDS`): the handler's
 * `resolvePlace` refuses to offer grammar to the map, the miss recorder refuses
 * to write it as a map gap, and the digest files it in the `intent` lane.
 */
export function looksLikePlaceName(text: string): boolean {
  const raw = String(text ?? '').trim();
  if (!raw) return false;
  // 1. A COMMAND IS NOT A PLACE («/brain gemini» reached the chat path from the
  //    operator's own terminal and ranked in the map-gap list four ways).
  if (/^[/!>]/.test(raw)) return false;
  // 2. Peel the openers; grammar alone leaves nothing to name.
  const rest = stripPlaceOpeners(raw);
  const words = rest.split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  // 3. The head decides: no place is called «сега», «кај», «знам», «сакам».
  if (NON_HEAD.has(words[0]!.toLowerCase())) return false;
  // 4. A BARE PROPERTY NOUN IS THE CATEGORY, NOT A NAME («DUKJAN»,
  //    «APARTMAN», «STAN», «PLAC»): the client is saying what he WANTS, which is
  //    the funnel's question back to us, and the map holds no such place. A POI
  //    CLASS noun is NOT in this rule («амбасадата», «градинката») — that is a
  //    reference to a destination by its type, which `placeTypesFromNoun`
  //    exists to read; refusing it here would contradict that reader and lose
  //    the «амбасадата» gap (5 turns in the corpus, all real).
  if (words.length === 1 && isBarePropertyWord(words[0]!)) return false;
  return true;
}

/** Does every word of this needle come from the ask grammar? (`SAKAM DA KUPAM
 *  STAN` names nothing.) The handler's original request-clause veto. */
export function isPlaceAskGrammarNeedle(name: string): boolean {
  const words = String(name ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every(w => ASK.has(w));
}
