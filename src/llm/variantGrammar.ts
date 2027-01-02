/**
 * THE CLASS GRAMMARS — structural forms and their word classes.
 *
 * One definition of the structural forms, shared by the lexicon builder
 * (scripts/build-lexicon.ts), the typo generator (scripts/generate-typos.ts),
 * the class-table tests and the runtime resolvers. The grammar is the class
 * fix; the lexicon files are its variants.
 */
import { canonicalFold, compactFold } from './variants';
import { expandClassFamilyLexical } from './lexicon/families';

export interface ClassDef {
  class: string;
  file: string;
  structural_forms: string[];
  lexical: {
    cyrillic: Record<string, string[]>;
    latin: Record<string, string[]>;
    english: Record<string, string[]>;
  };
  colloquial: string[];
  inflections: string[];
  /** Combine the observed misspelling with the case/punctuation/spacing/script/
   *  diacritic rules so a field row («ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?») is itself
   *  a generated class-table row. Kept opt-in: the older tables are frozen. */
  combination_typos?: boolean;
}

export const SET_MARKER_CLASS: ClassDef = {
  class: 'set-markers',
  file: 'data/lexicon-set-markers.json',
  structural_forms: [
    'demonstrative', 'definite', 'quantifier', 'numeral',
    'demonstrative+noun', 'quantifier+noun', 'combination',
  ],
  lexical: {
    cyrillic: {
      demonstrative: ['овие', 'тие', 'ова', 'тоа', 'овиеве', 'тиеве'],
      definite: ['становите', 'становиве', 'недвижностите', 'недвижностиве'],
      quantifier: ['сите', 'сите овие', 'сите станови', 'на сите'],
      numeral: ['два', 'двата', 'две', 'двете', 'три', 'трите', 'четири', 'четирите', 'пет', 'петте', '2', '3', '4', '5'],
      'demonstrative+noun': ['овие станови', 'тие станови', 'овие недвижности'],
      'quantifier+noun': ['сите станови', 'на сите станови', 'сите недвижности'],
      combination: ['овие три', 'овие три станови', 'сите три', 'овие два', 'овие 3', 'сите овие'],
    },
    latin: {
      demonstrative: ['ovie', 'tie', 'ova', 'toa', 'ovieve', 'tieve'],
      definite: ['stanovite', 'stanovive', 'nedviznostite', 'nedviznostive'],
      quantifier: ['site', 'site ovie', 'site stanovi', 'na site'],
      numeral: ['dva', 'dvata', 'dve', 'dvete', 'tri', 'trite', 'chetiri', 'chetirite', 'pet', 'pette', '2', '3', '4', '5'],
      'demonstrative+noun': ['ovie stanovi', 'tie stanovi', 'ovie nedviznosti'],
      'quantifier+noun': ['site stanovi', 'na site stanovi', 'site nedviznosti'],
      combination: ['ovie tri', 'ovie tri stanovi', 'site tri', 'ovie dva', 'ovie 3', 'site ovie'],
    },
    english: {
      demonstrative: ['these', 'those', 'this', 'that'],
      definite: ['the flats', 'the properties', 'the listings'],
      quantifier: ['all', 'all of these', 'all the flats', 'all of them', 'for all of them'],
      numeral: ['two', 'both', 'three', 'four', 'five', '2', '3', '4', '5'],
      'demonstrative+noun': ['these flats', 'those flats', 'these properties', 'those properties'],
      'quantifier+noun': ['all the flats', 'all the properties', 'all these flats'],
      combination: ['these three', 'these three flats', 'all three', 'these two', 'all of these'],
    },
  },
  colloquial: [
    'овие 3', 'овие трите', 'сите 3', 'станови', 'становиве', 'становите',
    'ovie 3', 'ovie trite', 'site 3', 'stanovi', 'stanovive', 'stanovite',
  ],
  inflections: ['-от/-та/-то', '-ов/-ва/-во', '-он/-на/-но', '-те/-ве/-не'],
};

export const ANSWER_FORM_CLASS: ClassDef = {
  class: 'answer-forms',
  file: 'data/lexicon-answer-forms.json',
  structural_forms: ['affirmative', 'negative', 'correction', 'addition', 'unrelated', 'promised_answer', 'contact_owner_ask'],
  lexical: {
    cyrillic: {
      affirmative: ['да', 'закажи', 'може', 'во ред', 'добро', 'се согласувам', 'да закажи', 'секако', 'важи'],
      negative: ['не', 'не фала', 'не закажувај', 'откажи', 'не сакам'],
      correction: ['само 66', 'само 74', 'само 78', 'не 66 туку 74', 'не 66 туку 78'],
      addition: ['за него и за 78', 'него и 74', 'и за 78', 'него и 74 стана', 'двата'],
      unrelated: ['која е површината на 66', 'колку чини 66 по м2', 'кој е тој стан', 'каде е станот'],
      promised_answer: ['покажи ги', 'покажи', 'покажи ми ги', 'покажи ми', 'да покажи', 'прикажи ги', 'продолжи'],
      contact_owner_ask: ['прашај за него', 'прашај за неа', 'прашај го', 'прашај ја', 'прашај за него и провери', 'прашај за неа и провери'],
    },
    latin: {
      affirmative: ['da', 'zakazi', 'moze', 'vo red', 'dobro', 'se soglasuvam', 'da zakazi', 'sekako', 'vazi'],
      negative: ['ne', 'ne fala', 'ne zakazuvaj', 'otkazi', 'ne sakam'],
      correction: ['samo 66', 'samo 74', 'samo 78', 'ne 66 tuku 74', 'ne 66 tuku 78'],
      addition: ['za nego i za 78', 'nego i 74', 'i za 78', 'nego i 74 stana', 'dvata'],
      unrelated: ['koja e povrsinata na 66', 'kolku cini 66 po m2', 'koj e toj stan', 'kade e stanot'],
      promised_answer: ['pokazi gi', 'pokazi', 'pokazi mi gi', 'pokazi mi', 'da pokazi', 'prikazi gi', 'prodolzi'],
      contact_owner_ask: ['prasaj za nego', 'prasaj za nea', 'prasaj go', 'prasaj ja', 'prasaj za nego i proveri', 'prasaj za nea i proveri'],
    },
    english: {
      affirmative: ['yes', 'yes please', 'ok', 'okay', 'sure', 'book it', 'book the visit', 'go ahead', 'do it', 'please do'],
      negative: ['no', 'nope', 'no thanks', 'no thank you', "don't", 'do not', "don't book", 'cancel', 'not now'],
      correction: ['only 66', 'only 74', 'only 78', 'just 66', 'not 66 but 74', 'not 66 but 78'],
      addition: ['him and 78', 'it and 78', 'him and 74', 'the one and 78', 'that one and 74', 'both'],
      unrelated: ['what is the area of 66', 'how much is 66 per m2', 'which flat is that', 'where is the flat'],
      promised_answer: ['show them', 'show me', 'show', 'show the rest', 'show me the rest', 'show the others', 'the rest', 'the others', 'all of them', 'continue'],
      contact_owner_ask: ['ask about it', 'ask about him', 'ask about her', 'ask the owner', 'ask the owner about it', 'ask the owner for me'],
    },
  },
  colloquial: ['да', 'даа', 'yes', 'ok', 'nope'],
  inflections: [],
};

export const LANDMARK_CLASS: ClassDef = {
  class: 'landmarks',
  file: 'data/lexicon-landmarks.json',
  structural_forms: [
    'kaj+landmark', 'do+landmark', 'blizu+landmark', 'pokraj+landmark',
    'near+landmark', 'close_to+landmark',
  ],
  lexical: {
    cyrillic: {
      'kaj+landmark': ['кај Католичка', 'кај Католичка црква', 'кај Железничка станица', 'кај Универзална', 'кај Сити Мол', 'кај Партизанска', 'кај Ленинова'],
      'do+landmark': ['до Католичка', 'до Железничка станица', 'до Универзална', 'до Сити Мол', 'до Партизанска', 'до Ленинова'],
      'blizu+landmark': ['близу Католичка', 'близу Железничка станица', 'близу Универзална', 'близу Сити Мол', 'близу Партизанска', 'близу Ленинова'],
      'pokraj+landmark': ['покрај Католичка', 'покрај Железничка станица', 'покрај Универзална', 'покрај Сити Мол', 'покрај Партизанска', 'покрај Ленинова'],
      'near+landmark': [],
      'close_to+landmark': [],
    },
    latin: {
      'kaj+landmark': ['kaj Katolichka', 'kaj Katolicka', 'kaj Zeleznicka stanica', 'kaj Univerzalna', 'kaj City Mall', 'kaj Partizanska', 'kaj Leninova'],
      'do+landmark': ['do Katolichka', 'do Zeleznicka stanica', 'do Univerzalna', 'do City Mall', 'do Partizanska', 'do Leninova'],
      'blizu+landmark': ['blizu Katolichka', 'blizu Zeleznicka stanica', 'blizu Univerzalna', 'blizu City Mall', 'blizu Partizanska', 'blizu Leninova'],
      'pokraj+landmark': ['pokraj Katolichka', 'pokraj Zeleznicka stanica', 'pokraj Univerzalna', 'pokraj City Mall', 'pokraj Partizanska', 'pokraj Leninova'],
      'near+landmark': [],
      'close_to+landmark': [],
    },
    english: {
      'kaj+landmark': [],
      'do+landmark': [],
      'blizu+landmark': [],
      'pokraj+landmark': [],
      'near+landmark': ['near the Catholic church', 'near the railway station', 'near the Universal Hall', 'near the City Mall', 'near Partizanska', 'near Leninova'],
      'close_to+landmark': ['close to the Catholic church', 'close to the railway station', 'close to the City Mall', 'close to Partizanska'],
    },
  },
  colloquial: ['кај католичка', 'kaj katolicka', 'near the catholic church'],
  inflections: ['-а/-та/-от/-те', '-и/-те/-ве'],
};

export const COMPARISON_CLASS: ClassDef = {
  class: 'comparison',
  file: 'data/lexicon-comparison.json',
  structural_forms: ['comparison_command', 'list_ask', 'set_2', 'set_3', 'set_4'],
  lexical: {
    cyrillic: {
      comparison_command: ['спореди ги', 'направи споредба', 'направи ми споредба на цени по квадрат', 'споредба на цени по м²', 'споредба', 'спореди ги овие станови'],
      list_ask: ['направи ми листа на становиве со цена за м²', 'дај ми листа на станови со цени по м²', 'листа на цени по квадрат', 'излистај станови по м²', 'направи ми листа со цени'],
      set_2: ['овие два по м²', 'двете по м²', 'овие два по квадрат', 'колку е овие два по м²'],
      set_3: ['овие три по м²', 'овие три по квадрат', 'колку е овие три по м²', 'сите три по м²', 'КОЛКУ БИ ДОШЛЕ ОВИЕ ТРИ СТАНА ПО М2'],
      set_4: ['овие четири по м²', 'сите четири по квадрат', 'колку е овие четири по м²'],
    },
    latin: {
      comparison_command: ['sporedi gi', 'napravi sporedba', 'napravi mi sporedba na ceni po kvadrat', 'sporedba na ceni po m2', 'sporedi gi ovie stanovi', 'SPOREDI GI PO CENA ZA KVADRAT'],
      list_ask: ['napravi mi lista na stanovive so cena za m2', 'daj mi lista na stanovi so ceni po m2', 'lista na ceni po kvadrat', 'izlistaj stanovi po m2', 'NAPRAVI MI LISTA NA STANOVIVE SO CENA ZA M2'],
      set_2: ['ovie dva po m2', 'dvete po m2', 'ovie dva po kvadrat', 'kolku e ovie dva po m2'],
      set_3: ['ovie tri po m2', 'ovie tri po kvadrat', 'kolku e ovie tri po m2', 'site tri po m2', 'OVIE TRI PO M2'],
      set_4: ['ovie cetiri po m2', 'site cetiri po kvadrat', 'kolku e ovie cetiri po m2'],
    },
    english: {
      comparison_command: ['compare them', 'compare these flats', 'make a comparison', 'comparison of prices per square metre', 'compare these three flats'],
      list_ask: ['list of flats with price per m²', 'make a list of flats with price per m²', 'list of properties with price per m²', 'give me the list with prices per square metre'],
      set_2: ['these two by price per m²', 'both by price per m²', 'price per m² for these two'],
      set_3: ['these three by price per m²', 'these three flats price per m²', 'price per m² for these three', 'these three by square metre'],
      set_4: ['these four by price per m²', 'price per m² for these four'],
    },
  },
  colloquial: ['спореди ги', 'споредба', 'листа со цени', 'sporedi gi', 'lista so ceni'],
  inflections: [],
};

export const DISTANCE_CLASS: ClassDef = {
  class: 'distance',
  file: 'data/lexicon-distance.json',
  structural_forms: ['distance_question', 'which_distance', 'deictic_distance', 'anchor_distance'],
  lexical: {
    cyrillic: {
      distance_question: ['што е тоа на 490 м од Ленинова', 'што е тоа на 490 метри од Ленинова', 'што е тоа на 80 м од Рузвелтова'],
      which_distance: ['кој е тој стан на 490 м од Ленинова', 'кој е тој стан на 490 метри од Ленинова', 'кој е тој стан на 80 м од Рузвелтова'],
      deictic_distance: ['тој на 490 м од Ленинова', 'тоа на 490 метри од Ленинова', 'тој стан на 490 м од Ленинова'],
      anchor_distance: ['кој е тој од Ленинова', 'кој е тој стан од Ленинова', 'што е тоа од Ленинова'],
    },
    latin: {
      distance_question: ['sto e toa na 490 m od Leninova', 'sto e toa na 490 metri od Leninova', 'sto e toa na 80 m od Ruzveltova'],
      which_distance: ['koj e toj stan na 490 m od Leninova', 'koj e toj stan na 490 metri od Leninova', 'koj e toj stan na 80 m od Ruzveltova'],
      deictic_distance: ['toj na 490 m od Leninova', 'toa na 490 metri od Leninova', 'toj stan na 490 m od Leninova'],
      anchor_distance: ['koj e toj od Leninova', 'koj e toj stan od Leninova', 'sto e toa od Leninova'],
    },
    english: {
      distance_question: ['what is that one at 490 m from Leninova', 'what is that flat at 490 m from Leninova', 'what is that one at 80 m from Ruzveltova'],
      which_distance: ['which flat is at 490 m from Leninova', 'which one is at 490 m from Leninova', 'which flat is at 80 m from Ruzveltova'],
      deictic_distance: ['that one at 490 m from Leninova', 'the one at 490 m from Leninova', 'that flat at 490 m from Leninova'],
      anchor_distance: ['which one from Leninova', 'which flat from Leninova', 'what is that one from Leninova'],
    },
  },
  colloquial: ['тој на 490 м од Ленинова', 'кој е тој', 'that one', 'the one from Leninova'],
  inflections: [],
};

export const FEE_SCALING_CLASS: ClassDef = {
  class: 'fee-scaling',
  file: 'data/lexicon-fee-scaling.json',
  structural_forms: [
    'if_i_look_at_n_flats', 'n_flats_total', 'how_much_for_n_flats',
    'n_times_fee', 'for_n_flats_how_much', 'each_flat', 'per_flat',
    'per_visit', 'for_the_visit', 'n_visits',
  ],
  lexical: {
    cyrillic: {
      if_i_look_at_n_flats: ['ако разгледам 2 стана', 'ако посетам 3 стана', 'ако видам 4 стана', 'ако гледам 5 стана', 'ако разгледам 10 стана', 'ако посетам 20 стана', 'ако посетам десет стана'],
      n_flats_total: ['10 стана 5000', '2 стана 1000', '3 стана 1500', '4 стана 2000', '5 стана 2500', '20 стана 10000', 'АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?'],
      how_much_for_n_flats: ['колку за 2 стана', 'колку за 3 станови', 'колку за 4 стана', 'колку за 5 станови', 'колку за 10 станови', 'колку за 20 станови', 'колку за десет станови'],
      n_times_fee: ['10 × 500', '2 × 500', '3 × 500', '4 × 500', '5 × 500', '20 × 500', '10 × 500 = 5000'],
      for_n_flats_how_much: ['за 2 станови колку', 'за 3 станови колку', 'за 4 стана колку', 'за 5 станови колку', 'за 10 станови колку', 'за 20 станови колку'],
      each_flat: ['за секој стан 500', 'секој стан 500', 'по 500 за секој стан', 'за секоја недвижност 500', 'за секој стан што ќе го видам 500'],
      per_flat: ['500 по стан', '500 денари по стан', '500 ден по недвижност', '500 по недвижност', '500 за секој стан', '500 по недвижностите'],
      per_visit: ['500 по посета', '500 за секоја посета', '500 денари по посета', '500 за секое разгледување'],
      for_the_visit: ['500 за посетата', 'дали 500 е за посетата?', '500 за посетата или по стан?', '500 за разгледување'],
      n_visits: ['10 посети 5000', '2 посети 1000', '3 посети 1500', '5 посети 2500', '20 посети 10000', '4 посети 2000'],
    },
    latin: {
      if_i_look_at_n_flats: ['ako razgledam 2 stana', 'ako posetam 3 stana', 'ako vidam 4 stana', 'ako gledam 5 stana', 'ako razgledam 10 stana', 'ako posetam 20 stana', 'ako posetam deset stana'],
      n_flats_total: ['10 stana 5000', '2 stana 1000', '3 stana 1500', '4 stana 2000', '5 stana 2500', '20 stana 10000', 'ako razgledam 10 stana ? 5000 ?'],
      how_much_for_n_flats: ['kolku za 2 stana', 'kolku za 3 stanovi', 'kolku za 4 stana', 'kolku za 5 stanovi', 'kolku za 10 stanovi', 'kolku za 20 stanovi', 'kolku za deset stanovi'],
      n_times_fee: ['10 x 500', '2 x 500', '3 x 500', '4 x 500', '5 x 500', '20 x 500', '10 x 500 = 5000'],
      for_n_flats_how_much: ['za 2 stanovi kolku', 'za 3 stanovi kolku', 'za 4 stana kolku', 'za 5 stanovi kolku', 'za 10 stanovi kolku', 'za 20 stanovi kolku'],
      each_flat: ['za sekoj stan 500', 'sekoj stan 500', 'po 500 za sekoj stan', 'za sekoja nedviznost 500', 'za sekoj stan sto kje go vidam 500'],
      per_flat: ['500 po stan', '500 denari po stan', '500 den po nedviznost', '500 po nedvizhnost', '500 za sekoj stan', '500 po nedviznostite'],
      per_visit: ['500 po poseta', '500 za sekoja poseta', '500 denari po poseta', '500 za sekoe razgleduvanje'],
      for_the_visit: ['500 za posetata', 'dali 500 e za posetata?', '500 za posetata ili po stan?', '500 za razgleduvanje'],
      n_visits: ['10 poseti 5000', '2 poseti 1000', '3 poseti 1500', '5 poseti 2500', '20 poseti 10000', '4 poseti 2000'],
    },
    english: {
      if_i_look_at_n_flats: ['if i look at 2 flats', 'if i look at 3 flats', 'if i see 4 flats', 'if i look at 5 flats', 'if i look at 10 flats', 'if i see 20 flats', 'if i look at ten flats'],
      n_flats_total: ['10 flats 5000', '2 flats 1000', '3 flats 1500', '4 flats 2000', '5 flats 2500', '20 flats 10000'],
      how_much_for_n_flats: ['how much for 2 flats', 'how much for 3 flats', 'how much for 4 flats', 'how much for 5 flats', 'how much for 10 flats', 'how much for 20 flats'],
      n_times_fee: ['10 x 500', '2 x 500', '3 x 500', '4 x 500', '5 x 500', '20 x 500', '10 x 500 = 5000'],
      for_n_flats_how_much: ['for 2 flats how much', 'for 3 flats how much', 'for 4 flats how much', 'for 5 flats how much', 'for 10 flats how much', 'for 20 flats how much'],
      each_flat: ['each flat 500', '500 each flat', '500 for each flat', 'each property 500', '500 for each property'],
      per_flat: ['500 per flat', '500 per property', '500 per apartment'],
      per_visit: ['500 per visit', '500 for each visit', 'per visit 500', '500 per viewing'],
      for_the_visit: ['500 for the visit', 'is 500 for the visit?', '500 for the viewing', 'for the visit 500'],
      n_visits: ['10 visits 5000', '2 visits 1000', '3 visits 1500', '5 visits 2500', '20 visits 10000', '4 visits 2000'],
    },
  },
  colloquial: ['500 по недвижности', '500 po nedviznosti', '500 per flat', '500 за посета'],
  inflections: [],
};

const GOLOGANOV_CLASS: ClassDef = {
  class: 'gologanov',
  file: 'data/lexicon-gologanov.json',
  structural_forms: ['street_short', 'street_full', 'street_pair', 'street_single'],
  lexical: {
    cyrillic: {
      street_short: ['Гологанов', 'Прашка'],
      street_full: ['Митрополит Теодосиј Гологанов'],
      street_pair: ['на Гологанов или на Прашка', 'Гологанов или Прашка'],
      street_single: ['на Гологанов', 'на Прашка'],
    },
    latin: {
      street_short: ['Gologanov', 'Prashka'],
      street_full: ['Mitropolit Teodosij Gologanov'],
      street_pair: ['na Gologanov ili na Prashka', 'Gologanov ili Prashka'],
      street_single: ['na Gologanov', 'na Prashka'],
    },
    english: {
      street_short: ['Gologanov', 'Prashka'],
      street_full: ['Mitropolit Teodosij Gologanov'],
      street_pair: ['on Gologanov or on Prashka', 'Gologanov or Prashka'],
      street_single: ['on Gologanov', 'on Prashka'],
    },
  },
  colloquial: ['Гологанов или Прашка', 'Gologanov ili Prashka'],
  inflections: [],
};

const MIXED_ANCHOR_CLASS: ClassDef = {
  class: 'mixed-anchor',
  file: 'data/lexicon-mixed-anchor.json',
  structural_forms: ['street_anchor', 'house_number_point', 'uncertain_marker', 'secondary_reference', 'reply_template'],
  lexical: {
    cyrillic: {
      street_anchor: ['Прашка', 'Гологанов', 'Партизанска'],
      house_number_point: ['Прашка 24а', 'Прашка 24 а', 'Гологанов 63', 'Партизанска 5'],
      uncertain_marker: ['тука некаде', 'Прашка 24а тука некаде', 'Гологанов 63 тука некаде'],
      secondary_reference: ['во близина на Прашка 24а', 'во близина на Гологанов 63'],
      reply_template: ['Се наоѓа на 740 m од Прашка 24а тука некаде.'],
    },
    latin: {
      street_anchor: ['Prashka', 'Gologanov', 'Partizanska'],
      house_number_point: ['Prashka 24a', 'Prashka 24 a', 'Gologanov 63', 'Partizanska 5'],
      uncertain_marker: ['tuka nekade', 'Prashka 24a tuka nekade'],
      secondary_reference: ['near Prashka 24a', 'near Gologanov 63'],
      reply_template: ['Се наоѓа на 740 m од Prashka 24a tuka nekade.'],
    },
    english: {
      street_anchor: ['Prashka', 'Gologanov', 'Partizanska'],
      house_number_point: ['Prashka 24a', 'Gologanov 63', 'Partizanska 5'],
      uncertain_marker: ['tuka nekade', 'Prashka 24a tuka nekade'],
      secondary_reference: ['near Prashka 24a', 'near Gologanov 63'],
      reply_template: ['Distance 740 m from Prashka 24a tuka nekade.'],
    },
  },
  colloquial: ['тука некаде', 'tuka nekade'],
  inflections: [],
};

const ANCHOR_SELECTION_CLASS: ClassDef = {
  class: 'anchor-selection',
  file: 'data/lexicon-anchor-selection.json',
  structural_forms: ['client_street_anchor', 'house_number_point', 'primary_distance', 'secondary_reference'],
  lexical: {
    cyrillic: {
      client_street_anchor: ['Прашка', 'Гологанов', 'Партизанска', 'на Прашка'],
      house_number_point: ['Прашка 24а', 'Прашка 24 а', 'Гологанов 63', 'Партизанска 5'],
      primary_distance: ['Се наоѓа на 340 m од Прашка.', 'Се наоѓа на 10 m од Гологанов.'],
      secondary_reference: ['Се наоѓа во близина на Прашка 24а.', 'во близина на Гологанов 63'],
    },
    latin: {
      client_street_anchor: ['Prashka', 'Gologanov', 'Partizanska', 'na Prashka'],
      house_number_point: ['Prashka 24a', 'Prashka 24 a', 'Gologanov 63', 'Partizanska 5'],
      primary_distance: ['Се наоѓа на 340 m од Prashka.', 'Се наоѓа на 10 m од Gologanov.'],
      secondary_reference: ['near Prashka 24a', 'near Gologanov 63'],
    },
    english: {
      client_street_anchor: ['Prashka', 'Gologanov', 'Partizanska', 'on Prashka'],
      house_number_point: ['Prashka 24a', 'Gologanov 63', 'Partizanska 5'],
      primary_distance: ['Distance 340 m from Prashka.', 'Distance 10 m from Gologanov.'],
      secondary_reference: ['near Prashka 24a', 'near Gologanov 63'],
    },
  },
  colloquial: ['на Прашка', 'on Prashka'],
  inflections: [],
};

const COMPARISON_LIST_CLASS: ClassDef = {
  class: 'comparison-list',
  file: 'data/lexicon-comparison-list.json',
  structural_forms: ['list_request', 'list_reference'],
  lexical: {
    cyrillic: {
      list_request: ['дај ми цена по м2', 'дај ми листа', 'овие три по м²', 'сите по м²', 'на сите по м²'],
      list_reference: ['листата', 'што има во листата', 'покажи ми ја листата'],
    },
    latin: {
      list_request: ['daj mi cena po m2', 'daj mi lista', 'ovie tri po m²'],
      list_reference: ['listata', 'sto ima vo listata'],
    },
    english: {
      list_request: ['list of flats with price per m²', 'comparison of prices per square', 'all of them', 'price per m2 list', 'give me the list'],
      list_reference: ['the list', 'what is in the list'],
    },
  },
  colloquial: ['дај ми цена по м2', 'give me the list'],
  inflections: [],
};

const LIST_APPEND_CLASS: ClassDef = {
  class: 'list-append',
  file: 'data/lexicon-list-append.json',
  structural_forms: ['append_action', 'additive_lead'],
  lexical: {
    cyrillic: {
      append_action: ['стави ги во листата', 'додај ги', 'вклучи ги', 'приклучи ги', 'стави ги', 'додади ги'],
      additive_lead: ['и тие', 'и овие', 'плус тие'],
    },
    latin: {
      append_action: ['stavi gi vo listata', 'dodaj gi', 'vkluci gi', 'prikluci gi'],
      additive_lead: ['i tie', 'i ovie'],
    },
    english: {
      append_action: ['add them', 'put them in the list', 'include them', 'attach them', 'add those'],
      additive_lead: ['and those', 'and these', 'and them', 'also those'],
    },
  },
  colloquial: ['стави ги во листата', 'add them'],
  inflections: [],
};

const AREA_CRITERION_CLASS: ClassDef = {
  class: 'area-criterion',
  file: 'data/lexicon-area-criterion.json',
  structural_forms: ['area_criterion', 'landmark_anchor'],
  lexical: {
    cyrillic: {
      area_criterion: ['во Маџар Маало', 'во Центар', 'во Капиштец', 'во Дебар Маало'],
      landmark_anchor: ['кај Католичка', 'близу Католичка', 'до Католичка', 'покрај Католичка'],
    },
    latin: {
      area_criterion: ['vo Madzhar Maalo', 'vo Madzar Maalo', 'vo Madzir Maalo', 'vo Centar', 'vo Kapishtec', 'vo Debar Maalo'],
      landmark_anchor: ['kaj Katolichka', 'blizu Katolichka', 'do Katolichka', 'pokraj Katolichka'],
    },
    english: {
      area_criterion: ['in Maǵir Maalo', 'in Madzir Maalo', 'in Centar', 'in Kapishtec', 'in Debar Maalo'],
      landmark_anchor: ['near the Catholic church', 'close to the Catholic church'],
    },
  },
  colloquial: ['во Маџар Маало', 'vo Madzar Maalo', 'in Maǵir Maalo'],
  inflections: ['-от/-та/-то', '-те/-ве/-не'],
};

const SET_REFERENCE_PLACE_CLASS: ClassDef = {
  class: 'set-reference-plus-place',
  file: 'data/lexicon-set-reference-plus-place.json',
  structural_forms: ['set_marker', 'place_criterion', 'set_place_reference'],
  lexical: {
    cyrillic: {
      set_marker: ['тие', 'овие', 'тиеве', 'овиеве'],
      place_criterion: ['кај Прашка', 'на Прашка', 'до Прашка', 'близу Прашка', 'близу до Прашка', 'кај Гологанов', 'на Гологанов'],
      set_place_reference: ['тие кај Прашка', 'овие кај Прашка', 'тие на Прашка', 'тие до Прашка', 'тие кај Гологанов'],
    },
    latin: {
      set_marker: ['tie', 'ovie', 'tieve', 'ovieve'],
      place_criterion: ['kaj Prashka', 'na Prashka', 'do Prashka', 'blizu Prashka', 'kaj Gologanov', 'na Gologanov'],
      set_place_reference: ['tie kaj Prashka', 'ovie kaj Prashka', 'tie na Prashka', 'tie kaj Gologanov'],
    },
    english: {
      set_marker: ['those', 'these'],
      place_criterion: ['near Prashka', 'on Prashka', 'by Prashka', 'near Gologanov', 'on Gologanov'],
      set_place_reference: ['those near Prashka', 'these near Prashka', 'those on Prashka', 'those by Prashka', 'those near Gologanov'],
    },
  },
  colloquial: ['тие кај Прашка', 'those near Prashka'],
  inflections: [],
};

const NEW_BUILDING_VISIT_CLASS: ClassDef = {
  class: 'new-building-visit',
  file: 'data/lexicon-new-building-visit.json',
  structural_forms: ['new_building_criterion', 'visit_conditions_ask', 'area_stock_with_building_and_visit'],
  lexical: {
    cyrillic: {
      new_building_criterion: ['во нова зграда', 'нова зграда', 'во понова зграда', 'во новоградба', 'во нов објект'],
      visit_conditions_ask: ['кои Ви се условите за посета', 'условите за посета', 'какви се условите за посета', 'што е потребно за посета'],
      area_stock_with_building_and_visit: [
        'кажи ми еден стан имавте во Маџар Маало. во понова зграда беше и кажи ми кои Ви се условите за посета',
        'имавте стан во Маџар Маало во нова зграда и кои се условите за посета',
      ],
    },
    latin: {
      new_building_criterion: ['vo nova zgrada', 'nova zgrada', 'vo ponova zgrada', 'vo novogradba', 'vo nov objekt'],
      visit_conditions_ask: ['koi Vi se uslovite za poseta', 'uslovite za poseta', 'kakvi se uslovite za poseta', 'sto e potrebno za poseta'],
      area_stock_with_building_and_visit: [
        'kazi mi eden stan imavte vo Madjar Maalo. vo ponova zgrada bese i kazi mi koi Vi se uslovite za poseta',
        'imavte stan vo Madjar Maalo vo nova zgrada i koi se uslovite za poseta',
      ],
    },
    english: {
      new_building_criterion: ['in a new building', 'new building', 'in a newer building', 'new construction', 'in a new build'],
      visit_conditions_ask: ['what are the visit conditions', 'visit conditions', 'what are your terms for a visit', 'what is needed for a visit'],
      area_stock_with_building_and_visit: [
        'do you have a flat in Madjar Maalo in a new building and what are the visit conditions',
        'tell me a flat you had in Madjar Maalo. it was in a newer building and tell me the visit conditions',
      ],
    },
  },
  colloquial: ['во нова зграда', 'in a new building', 'условите за посета', 'visit conditions'],
  inflections: ['-а/-ата/-и/-ите'],
};

const TYPO_RESOLUTION_CLASS: ClassDef = {
  class: 'typo-resolution',
  file: 'data/lexicon-typo-resolution.json',
  structural_forms: ['availability_question', 'location_question'],
  lexical: {
    cyrillic: {
      availability_question: ['дали се продава уште тоа', 'дали се продава уште', 'се продава ли уште', 'уште ли се продава'],
      location_question: ['каде е', 'каде се наоѓа', 'каде е тоа', 'каде се наоѓа станот'],
    },
    latin: {
      availability_question: ['dali se prodava uste toa', 'dali se prodava uste', 'se prodava li uste', 'uste li se prodava'],
      location_question: ['kade e', 'kade se naogja', 'kade e toa', 'kade se naogja stanot'],
    },
    english: {
      availability_question: ['is it still for sale', 'is it still available for sale', 'is that still for sale'],
      location_question: ['where is it', 'where is the flat', 'where is the property'],
    },
  },
  colloquial: ['дали се продава уште тоа', 'каде е', 'kade e', 'is it still for sale'],
  inflections: [],
};

const LANDMARK_PROTOCOL_CLASS: ClassDef = {
  class: 'landmark-protocol',
  file: 'data/lexicon-landmark-protocol.json',
  structural_forms: ['where_is_ask', 'address_ask', 'area_confirm_location_ask', 'far_landmark_distance'],
  lexical: {
    cyrillic: {
      where_is_ask: [
        'мора да знам кај се наоѓа за да знам дали е за мене', 'каде е', 'каде се наоѓа',
        'каде е станот', 'каде се наоѓа станот', 'каде се наоѓа недвижноста',
        'каде е недвижноста', 'каде е адресата', 'каде се наоѓа адресата',
        'каде е локацијата', 'каде се наоѓа локацијата', 'каде ви е станот',
        'каде ви се наоѓа станот', 'каде е тој стан', 'каде се наоѓа тој стан',
        'каде е оваа недвижност', 'каде се наоѓа оваа недвижност', 'каде е местото',
        'каде се наоѓа местото', 'која му е локацијата', 'која му е адресата',
        'која му е локацијата на станот', 'кажи ми каде е', 'кажи ми каде се наоѓа',
        'сакам да знам каде е', 'морам да знам каде е', 'каде е станот што го видов',
        'каде е станот што го покажавте',
      ],
      address_ask: [
        'која му е адресата', 'точната адреса', 'на која улица е',
        'која е точната адреса', 'која е адресата', 'точната адреса ако може',
        'адресата ако може', 'улицата ако може', 'локацијата ако може',
        'точната локација ако може', 'точно адресата', 'точната адреса ве молам',
        'адресата ве молам', 'дај ми ја адресата', 'дај ми ја точната адреса',
        'кажи ми ја точната адреса', 'кажи ми ја адресата', 'кажи ми точната локација',
        'на која адреса е', 'на која адреса се наоѓа', 'која е улицата и бројот',
        'улица и број', 'улицата и бројот', 'точната улица и број', 'адреса и број',
        'прецизна адреса', 'прецизната локација', 'целосна адреса', 'целосната адреса',
        'која е точната локација', 'која е улицата', 'точната адреса на станот',
        'адресата на недвижноста',
        'дај ми ја локацијата', 'прати ми ја адресата', 'испрати ми ја точната адреса',
        'сакам да ја знам адресата', 'сакам да знам точната адреса',
        'морам да ја знам адресата', 'треба да ја знам локацијата',
        'точната адреса и број на станот', 'кој е точниот број и улица',
        'точната улица и бројот на станот', 'адресата и бројот на станот',
      ],
      area_confirm_location_ask: [
        'во Маџар Маало ли е\nќе може ли локација', 'во Маџар Маало ли е. ќе може ли локација',
        'во Маџар Маало ли е? дај ми локација', 'во Маџар Маало ли е, може ли локација',
        'во Маџар Маало ли се наоѓа? ќе може ли локација', 'во Маџар Маало е? кажи ми ја локацијата',
        'во Маџар Маало ли е? сакам локација', 'во Маџар Маало ли е? може ли да ми кажете локација',
        'дали е во Маџар Маало? дај ми ја локацијата', 'во Маџар Маало ли е станот? покажи ми локација',
      ],
      far_landmark_distance: [
        'на колкаво растојание е од Вип пошта', 'колку е далеку од Вип пошта',
        'на кое растојание е од Вип пошта', 'колку е оддалечено од Вип пошта',
        'кое е растојанието од Вип пошта', 'која е оддалеченоста од Вип пошта',
        'дали е далеку од Вип пошта', 'колку е далеку Вип пошта од станот',
        'оддалеченост од Вип пошта', 'растојание од Вип пошта',
        'на кое растојание се наоѓа Вип пошта',
      ],
    },
    latin: {
      where_is_ask: [
        'moram da znam kaj se naogja za da znam dali e za mene', 'kade e', 'kade se naogja',
        'kade e stanot', 'kade se naogja stanot', 'kade se naogja nedviznosta',
        'kade e nedviznosta', 'kade e adresata', 'kade se naogja adresata',
        'kade e lokacijata', 'kade se naogja lokacijata', 'kade vi e stanot',
        'kade vi se naogja stanot', 'kade e toj stan', 'kade se naogja toj stan',
        'kade e ovaa nedviznost', 'kade se naogja ovaa nedviznost', 'kade e mestoto',
        'kade se naogja mestoto', 'koja mu e lokacijata', 'koja mu e adresata',
        'koja mu e lokacijata na stanot', 'kazi mi kade e', 'kazi mi kade se naogja',
        'sakam da znam kade e', 'moram da znam kade e', 'kade e stanot sto go vidov',
        'kade e stanot sto go pokazavte',
      ],
      address_ask: [
        'koja mu e adresata', 'tocnata adresa', 'na koja ulica e',
        'koja e tocnata adresa', 'koja e adresata', 'tocnata adresa ako moze',
        'adresata ako moze', 'ulicata ako moze', 'lokacijata ako moze',
        'tocnata lokacija ako moze', 'tochnata adresa', 'tochnata adresa ako mozhe',
        'tocno adresata', 'tocnata adresa ve molam', 'adresata ve molam',
        'daj mi ja adresata', 'daj mi ja tocnata adresa', 'kazi mi ja tocnata adresa',
        'kazi mi ja adresata', 'kazi mi tocnata lokacija', 'na koja adresa e',
        'na koja adresa se naogja', 'koja e ulicata i brojot', 'ulica i broj',
        'ulicata i brojot', 'tocnata ulica i broj', 'adresa i broj', 'precizna adresa',
        'preciznata lokacija', 'celosna adresa', 'celosnata adresa',
        'koja e tocnata lokacija', 'koja e ulicata', 'tocnata adresa na stanot',
        'adresata na nedviznosta',
        'daj mi ja lokacijata', 'prati mi ja adresata', 'isprati mi ja tocnata adresa',
        'sakam da ja znam adresata', 'sakam da znam tocnata adresa',
        'moram da ja znam adresata', 'treba da ja znam lokacijata',
        'tocnata adresa i broj na stanot', 'koj e tochniot broj i ulica',
        'tocnata ulica i brojot na stanot', 'adresata i brojot na stanot',
      ],
      area_confirm_location_ask: [
        'vo Madjar Maalo li e\nke moze li lokacija', 'vo Madjar Maalo li e. ke moze li lokacija',
        'vo Madjar Maalo li e? daj mi lokacija', 'vo Madjar Maalo li e, moze li lokacija',
        'vo Madjar Maalo li se naogja? ke moze li lokacija', 'vo Madjar Maalo e? kazi mi ja lokacijata',
        'vo Madjar Maalo li e? sakam lokacija', 'vo Madjar Maalo li e? moze li da mi kazhete lokacija',
        'dali e vo Madjar Maalo? daj mi ja lokacijata', 'vo Madjar Maalo li e stanot? pokazi mi lokacija',
      ],
      far_landmark_distance: [
        'na kolkavo rastojanie e od Vip posta', 'kolku e daleku od Vip posta',
        'na koe rastojanie e od Vip posta', 'kolku e oddaleceno od Vip posta',
        'koe e rastojanieto od Vip posta', 'koja e oddalecenosta od Vip posta',
        'dali e daleku od Vip posta', 'kolku e daleku Vip posta od stanot',
        'oddalecenost od Vip posta', 'rastojanie od Vip posta',
        'na koe rastojanie se naogja Vip posta',
      ],
    },
    english: {
      where_is_ask: [
        'where is it', 'where is the flat', 'i need to know where it is',
        'where is the apartment', 'where is the property', 'where is the unit',
        'where is the house', 'where is it located', 'where is the flat located',
        'where can i find it', 'can you tell me where it is', 'can you tell me where the flat is',
        'i want to know where it is', 'where exactly is it', 'where exactly is the flat',
        'where is that flat', 'where is this property', 'where is the place',
      ],
      address_ask: [
        'what is the address', 'exact address', 'which street is it on',
        'what is the exact address', 'what is the exact address please', 'exact address please',
        'can i get the exact address', 'can you give me the exact address', 'what street is it on',
        'what is the street and number', 'street and number', 'full address', 'full address please',
        'complete address', 'precise address', 'precise location', 'exact location',
        'what is the exact location', 'which street and number', 'address please',
        'can you send me the address', 'tell me the exact address', 'give me the address',
        'i need the exact address', 'i want to know the exact address',
        'what is the address of the flat', 'what is the address of the property',
      ],
      area_confirm_location_ask: [
        'is it in Madjar Maalo? can i get the location', 'is it in Madjar Maalo and can you give me the location',
        'is it in Madjar Maalo? give me the location', 'is it in Madjar Maalo? can you tell me the location',
        'is it in Madjar Maalo? please share the location', 'is the flat in Madjar Maalo? can i get the location',
        'is the property in Madjar Maalo? send me the location', 'is it located in Madjar Maalo? show me the location',
      ],
      far_landmark_distance: [
        'how far is Vip Posta', 'what is the distance from Vip Posta', 'how far is it from Vip Posta',
        'how far away is Vip Posta', 'what is the distance to Vip Posta',
        'how far is Vip Posta from the flat', 'distance from Vip Posta',
        'is Vip Posta far from the property', 'how far is the property from Vip Posta',
        'how many meters is Vip Posta from the flat',
      ],
    },
  },
  colloquial: ['каде е', 'kade e', 'what is the address', 'how far is Vip Posta'],
  inflections: [],
};

const PRESENTATION_BATCH_CLASS: ClassDef = {
  class: 'presentation-batch',
  file: 'data/lexicon-presentation-batch.json',
  structural_forms: ['show_pair_answer', 'show_next_pair_answer', 'unrelated_answer'],
  lexical: {
    cyrillic: {
      show_pair_answer: [
        'покажи ги', 'покажи ги сите', 'да', 'да покажи', 'покажи', 'прикажи ги',
        'продолжи', 'продолжи со листата', 'дај ги', 'дај ги тие', 'може',
      ],
      show_next_pair_answer: [
        'покажи ги следните две', 'дај ми ги следните два', 'само следните две',
        'следните две', 'покажи ми ги следните две',
      ],
      unrelated_answer: ['колку чини', 'каде е', 'сакам да ја видам', 'не фала', 'колку е цената'],
    },
    latin: {
      show_pair_answer: [
        'pokazi gi', 'pokazi gi site', 'da', 'da pokazi', 'pokazi', 'prikazi gi',
        'prodolzi', 'prodolzi so listata', 'daj gi', 'daj gi tie', 'moze',
      ],
      show_next_pair_answer: [
        'pokazi gi slednite dve', 'daj mi gi slednite dva', 'samo slednite dve',
        'slednite dve', 'pokazi mi gi slednite dve',
      ],
      unrelated_answer: ['kolku cini', 'kade e', 'sakam da ja vidam', 'ne fala', 'kolku e cenata'],
    },
    english: {
      show_pair_answer: [
        'show them', 'show me', 'show', 'yes', 'yes please', 'go ahead',
        'continue', 'show the rest', 'show the others',
      ],
      show_next_pair_answer: [
        'show the next two', 'show next pair', 'just the next two', 'next two',
        'show me the next two flats',
      ],
      unrelated_answer: ['how much is it', 'where is it', 'i want to see it', 'no thanks', 'what is the price'],
    },
  },
  colloquial: ['покажи ги', 'да', 'show them', 'next two'],
  inflections: ['-и/-ете/-ат', '-от/-та/-то', '-те/-ве/-не'],
};

const TWO_ANCHOR_PLACE_CLASS: ClassDef = {
  class: 'two-anchor-place',
  file: 'data/lexicon-two-anchor-place.json',
  structural_forms: ['area_and_landmark', 'area_or_landmark', 'landmark_and_area', 'landmark_or_area'],
  lexical: {
    cyrillic: {
      area_and_landmark: ['во Дебар Маало и кај Капитол Мол', 'во Центар и кај Католичка', 'во Аеродром и близу Три Бисери'],
      area_or_landmark: ['во Дебар Маало или кај Капитол Мол', 'во Центар или кај Католичка', 'во Аеродром или близу Три Бисери'],
      landmark_and_area: ['кај Капитол Мол и во Дебар Маало', 'близу Католичка и во Центар', 'кај Три Бисери и во Аеродром'],
      landmark_or_area: ['кај Капитол Мол или во Дебар Маало', 'близу Католичка или во Центар', 'кај Три Бисери или во Аеродром'],
    },
    latin: {
      area_and_landmark: ['vo Debar Maalo i kaj Kapitol Mol', 'vo Centar i kaj Katolicka', 'vo Aerodrom i blizu Tri Biseri'],
      area_or_landmark: ['vo Debar Maalo ili kaj Kapitol Mol', 'vo Centar ili kaj Katolicka', 'vo Aerodrom ili blizu Tri Biseri'],
      landmark_and_area: ['kaj Kapitol Mol i vo Debar Maalo', 'blizu Katolicka i vo Centar', 'kaj Tri Biseri i vo Aerodrom'],
      landmark_or_area: ['kaj Kapitol Mol ili vo Debar Maalo', 'blizu Katolicka ili vo Centar', 'kaj Tri Biseri ili vo Aerodrom'],
    },
    english: {
      area_and_landmark: ['in Debar Maalo and near Capitol Mall', 'in Centar and near the Catholic church', 'in Aerodrom and near Tri Biseri'],
      area_or_landmark: ['in Debar Maalo or near Capitol Mall', 'in Centar or near the Catholic church', 'in Aerodrom or near Tri Biseri'],
      landmark_and_area: ['near Capitol Mall and in Debar Maalo', 'near the Catholic church and in Centar', 'near Tri Biseri and in Aerodrom'],
      landmark_or_area: ['near Capitol Mall or in Debar Maalo', 'near the Catholic church or in Centar', 'near Tri Biseri or in Aerodrom'],
    },
  },
  colloquial: ['во Дебар Маало и кај Капитол Мол', 'vo Debar Maalo i kaj Kapitol Mol', 'in Debar Maalo and near Capitol Mall'],
  inflections: ['-от/-та/-то', '-и/-те/-ве'],
};

const RENT_DISCOVERY_ASK_CLASS: ClassDef = {
  class: 'rent-discovery-ask',
  file: 'data/lexicon-rent-discovery-ask.json',
  structural_forms: ['business_rent', 'house_rent', 'flat_rent'],
  lexical: {
    cyrillic: {
      business_rent: ['сакам да изнајмам деловен простор во Центар', 'барам деловен простор под кирија во Центар'],
      house_rent: ['сакам да изнајмам куќа во Центар', 'барам куќа под кирија во Центар'],
      flat_rent: ['сакам да изнајмам стан во Центар', 'барам стан под кирија во Центар'],
    },
    latin: {
      business_rent: ['sakam da iznajmam deloven prostor vo Centar', 'baram deloven prostor pod kirija vo Centar'],
      house_rent: ['sakam da iznajmam kukja vo Centar', 'baram kukja pod kirija vo Centar'],
      flat_rent: ['sakam da iznajmam stan vo Centar', 'baram stan pod kirija vo Centar'],
    },
    english: {
      business_rent: ['i want to rent a business space in Centar', 'looking for a commercial space for rent in Centar'],
      house_rent: ['i want to rent a house in Centar', 'looking for a house for rent in Centar'],
      flat_rent: ['i want to rent a flat in Centar', 'looking for an apartment for rent in Centar'],
    },
  },
  colloquial: ['сакам да изнајмам деловен простор во Центар', 'sakam da iznajmam kukja vo Centar', 'i want to rent a flat in Centar'],
  inflections: ['-от/-та/-то', '-и/-те/-ве'],
};

const BEDROOM_RELEASE_CLASS: ClassDef = {
  class: 'bedroom-release',
  file: 'data/lexicon-bedroom-release.json',
  structural_forms: ['flat_bedrooms_ask', 'house_bedrooms_ask', 'release_clear', 'release_uncertain'],
  lexical: {
    cyrillic: {
      flat_bedrooms_ask: ['сакам да купам стан во Центар', 'барам стан за купување во Центар'],
      house_bedrooms_ask: ['сакам да купам куќа во Центар', 'барам куќа за купување во Центар'],
      release_clear: ['сеедно', 'свеедно', 'нема врска', 'како сакате', 'по ваша желба', 'било која', 'било кој', 'any', 'whatever', "doesn't matter", 'any number'],
      release_uncertain: ['не знам', 'не сум сигурен', 'не ми е гајле', 'немам преференција'],
    },
    latin: {
      flat_bedrooms_ask: ['sakam da kupam stan vo Centar', 'baram stan za kupuvanje vo Centar'],
      house_bedrooms_ask: ['sakam da kupam kukja vo Centar', 'baram kukja za kupuvanje vo Centar'],
      release_clear: ['seedno', 'sveedno', 'nema vrska', 'kako sakate', 'po vasa zelba', 'bilo koja', 'bilo koj', 'any', 'whatever', "doesn't matter", 'any number'],
      release_uncertain: ['ne znam', 'ne sum siguren', 'ne mi e gajle', 'nemam preferencija'],
    },
    english: {
      flat_bedrooms_ask: ['i want to buy a flat in Centar', 'looking for an apartment to buy in Centar'],
      house_bedrooms_ask: ['i want to buy a house in Centar', 'looking for a house to buy in Centar'],
      release_clear: ['any', 'whatever', "doesn't matter", 'any number', 'any bedrooms', 'no preference'],
      release_uncertain: ['i do not know', 'not sure', 'i do not care'],
    },
  },
  colloquial: ['сеедно', 'нема врска', 'не знам', 'seedno', 'whatever', 'not sure'],
  inflections: ['-от/-та/-то', '-и/-те/-ве'],
};

const MALL_NEARBY_CLASS: ClassDef = {
  class: 'mall-nearby',
  file: 'data/lexicon-mall-nearby.json',
  structural_forms: ['blizu_mall', 'kaj_mall', 'near_mall', 'blizu_center_mall'],
  lexical: {
    cyrillic: {
      blizu_mall: ['близу мол', 'близу молот', 'во близина на мол'],
      kaj_mall: ['кај мол', 'кај молот'],
      near_mall: ['near the mall', 'close to the mall', 'next to the mall'],
      blizu_center_mall: ['во Центар близу мол', 'во Аеродром близу мол'],
    },
    latin: {
      blizu_mall: ['blizu mol', 'blizu molot', 'vo blizina na mol'],
      kaj_mall: ['kaj mol', 'kaj molot'],
      near_mall: ['near the mall', 'close to the mall', 'next to the mall'],
      blizu_center_mall: ['vo Centar blizu mol', 'vo Aerodrom blizu mol'],
    },
    english: {
      blizu_mall: ['near the mall', 'close to the mall', 'next to the mall'],
      kaj_mall: ['by the mall', 'at the mall'],
      near_mall: ['near the mall', 'close to the mall', 'next to the mall'],
      blizu_center_mall: ['in Centar near the mall', 'in Aerodrom near the mall'],
    },
  },
  colloquial: ['близу мол', 'кај мол', 'near the mall'],
  inflections: ['-от/-та/-то', '-и/-те/-ве'],
};

const TRANSFER_TAX_CLASS: ClassDef = {
  class: 'transfer-tax',
  file: 'data/lexicon-transfer-tax.json',
  structural_forms: ['who_pays_tax', 'tax_inflection', 'tax_typo', 'tax_phrase'],
  lexical: {
    cyrillic: {
      who_pays_tax: ['кој плаќа данок', 'кој го плаќа данокот', 'дали јас плаќам данок'],
      tax_inflection: ['даноци', 'даночен', 'даночна', 'данок на пренос', 'даночната обврска'],
      tax_typo: ['данак', 'данакот', 'даноц', 'даноците'],
      tax_phrase: ['данок при купување', 'данок за пренос на сопственост', 'transfer tax', 'property tax'],
    },
    latin: {
      who_pays_tax: ['koj plakja danok', 'koj go plakja danokot', 'dali jas plakjam danok'],
      tax_inflection: ['danoci', 'danocen', 'danocna', 'danok na prenos', 'danocnata obvrska'],
      tax_typo: ['danak', 'danakot', 'danoc', 'danocite'],
      tax_phrase: ['danok pri kupuvanje', 'danok za prenos na sopstvenost', 'transfer tax', 'property tax'],
    },
    english: {
      who_pays_tax: ['who pays the tax', 'who pays the transfer tax', 'do i pay the tax'],
      tax_inflection: ['taxes', 'taxable', 'tax obligation', 'transfer tax'],
      tax_typo: ['taxx', 'trasnfer tax', 'proprty tax'],
      tax_phrase: ['tax on purchase', 'property transfer tax', 'transfer tax', 'property tax'],
    },
  },
  colloquial: ['кој плаќа данок', 'данак', 'koj plakja danok', 'who pays the tax'],
  inflections: ['-от/-та/-то', '-и/-те/-ве'],
};

const ARITHMETIC_CLASS: ClassDef = {
  class: 'arithmetic',
  file: 'data/lexicon-arithmetic.json',
  structural_forms: ['percent_of', 'percent_add', 'percent_sub', 'divide', 'multiply', 'half_of'],
  lexical: {
    cyrillic: {
      percent_of: ['колку е 3% од 100000', 'колку е 10% од 150000', '3 проценти од 100000'],
      percent_add: ['100000 плус 3%', '100000 + 3%'],
      percent_sub: ['100000 минус 10%', '100000 - 10%'],
      divide: ['100000 поделено на 2', '100000 / 2'],
      multiply: ['50000 помножено со 2', '50000 * 2'],
      half_of: ['половина од 100000', 'пола од 100000'],
    },
    latin: {
      percent_of: ['kolku e 3% od 100000', 'kolku e 10% od 150000', '3 procenti od 100000'],
      percent_add: ['100000 plus 3%', '100000 + 3%'],
      percent_sub: ['100000 minus 10%', '100000 - 10%'],
      divide: ['100000 podeleno na 2', '100000 / 2'],
      multiply: ['50000 pomnozeno so 2', '50000 * 2'],
      half_of: ['polovina od 100000', 'pola od 100000'],
    },
    english: {
      percent_of: ['how much is 3% of 100000', 'what is 10% of 150000', '3 percent of 100000'],
      percent_add: ['100000 plus 3%', '100000 + 3%'],
      percent_sub: ['100000 minus 10%', '100000 - 10%'],
      divide: ['100000 divided by 2', '100000 / 2'],
      multiply: ['50000 multiplied by 2', '50000 * 2'],
      half_of: ['half of 100000', 'one half of 100000'],
    },
  },
  colloquial: ['колку е 3% од 100000', '100000 + 3%', 'half of 100000'],
  inflections: [],
};

const SORT_FILTER_CLASS: ClassDef = {
  class: 'sort-filter',
  file: 'data/lexicon-sort-filter.json',
  structural_forms: ['sort_price_asc', 'sort_price_desc', 'sort_sqm_asc', 'sort_sqm_desc', 'filter_bedrooms', 'filter_price_max', 'filter_feature'],
  lexical: {
    cyrillic: {
      sort_price_asc: ['подреди по цена', 'сортирај по цена', 'најевтино прво', 'подреди ги по цена растечки'],
      sort_price_desc: ['подреди по цена опаѓачки', 'најскапо прво', 'сортирај од најскапо'],
      sort_sqm_asc: ['подреди по квадратура', 'најмали прво', 'сортирај по м² растечки'],
      sort_sqm_desc: ['подреди по квадратура опаѓачки', 'најголеми прво', 'сортирај по м² од најголеми'],
      filter_bedrooms: ['само двособни', 'прикажи само двособни', 'филтрирај само двособни'],
      filter_price_max: ['само до 150000', 'прикажи само под 150000', 'филтрирај до 150000'],
      filter_feature: ['само со паркинг', 'само со лифт', 'прикажи само со паркинг'],
    },
    latin: {
      sort_price_asc: ['podredi po cena', 'sortiraj po cena', 'najevtino prvo', 'podredi gi po cena rastecki'],
      sort_price_desc: ['podredi po cena opagjacki', 'najskapo prvo', 'sortiraj od najskapo'],
      sort_sqm_asc: ['podredi po kvadratura', 'najmali prvo', 'sortiraj po m2 rastecki'],
      sort_sqm_desc: ['podredi po kvadratura opagjacki', 'najgolemi prvo', 'sortiraj po m2 od najgolemi'],
      filter_bedrooms: ['samo dvosobni', 'prikazi samo dvosobni', 'filtriraj samo dvosobni'],
      filter_price_max: ['samo do 150000', 'prikazi samo pod 150000', 'filtriraj do 150000'],
      filter_feature: ['samo so parking', 'samo so lift', 'prikazi samo so parking'],
    },
    english: {
      sort_price_asc: ['sort by price', 'cheapest first', 'sort by price ascending'],
      sort_price_desc: ['sort by price descending', 'most expensive first', 'sort from highest price'],
      sort_sqm_asc: ['sort by size', 'smallest first', 'sort by square metres ascending'],
      sort_sqm_desc: ['sort by size descending', 'largest first', 'sort by square metres from largest'],
      filter_bedrooms: ['only two bedroom', 'show only two bedroom', 'filter only two bedroom'],
      filter_price_max: ['only up to 150000', 'show only under 150000', 'filter up to 150000'],
      filter_feature: ['only with parking', 'only with lift', 'show only with parking'],
    },
  },
  colloquial: ['подреди по цена', 'само со паркинг', 'sort by price', 'only with parking'],
  inflections: ['-от/-та/-то', '-и/-те/-ве'],
};

const TODAY_VISIT_CLASS: ClassDef = {
  class: 'today-visit',
  file: 'data/lexicon-today-visit.json',
  structural_forms: ['today', 'today_at_time', 'today_period'],
  lexical: {
    cyrillic: {
      today: ['денес', 'денеска', 'днес', 'днеска'],
      today_at_time: ['денеска во 5 и пол', 'денеска во 5 и 30', 'денес во 7', 'денес во 5 и 30', 'денеска во 7', 'денеска во 17:30'],
      today_period: ['денес попладне', 'денес навечер', 'денес напладне', 'денеска попладне'],
    },
    latin: {
      today: ['denes', 'deneska', 'dnes', 'dneska'],
      today_at_time: ['deneska vo 5 i pol', 'deneska vo 5 i 30', 'denes vo 7', 'denes vo 5 i 30', 'deneska vo 7', 'deneska vo 17:30'],
      today_period: ['denes popladne', 'denes navecer', 'denes napladne', 'deneska popladne'],
    },
    english: {
      today: ['today'],
      today_at_time: ['today at 5:30', 'today at 7', 'today at 19:00'],
      today_period: ['today in the afternoon', 'today in the evening', 'today at noon'],
    },
  },
  colloquial: ['денес', 'денеска', 'today'],
  inflections: ['денеска', 'deneska'],
};

const DAY_MEMORY_CLASS: ClassDef = {
  class: 'day-memory',
  file: 'data/lexicon-day-memory.json',
  structural_forms: ['day_statement', 'clock_followup', 'day_confirmation', 'owner_day_only', 'route_clock_followup'],
  lexical: {
    cyrillic: {
      day_statement: ['денес', 'денеска', 'утре', 'петок'],
      clock_followup: ['во 5', 'во 5 и пол', 'во 7', 'во 17:30', 'во 5 и 30'],
      day_confirmation: ['денес', 'денеска'],
      // The [01:17]/[01:20] class: during an owner exchange a day-only
      // counter is a NEW day proposal and must not inherit the refused clock.
      owner_day_only: ['понеделник', 'вторник', 'среда', 'петок'],
      route_clock_followup: ['може во 6', 'може во 6 часот', 'може во 18:00', 'во 6 може'],
    },
    latin: {
      day_statement: ['denes', 'deneska', 'utre', 'petok'],
      clock_followup: ['vo 5', 'vo 5 i pol', 'vo 7', 'vo 17:30', 'vo 5 i 30'],
      day_confirmation: ['denes', 'deneska'],
      owner_day_only: ['ponedelnik', 'vtornik', 'sreda', 'petok'],
      route_clock_followup: ['moze vo 6', 'moze vo 6 casot', 'moze vo 18:00', 'vo 6 moze'],
    },
    english: {
      day_statement: ['today', 'tomorrow', 'friday'],
      clock_followup: ['at 5', 'at 5:30', 'at 7', '17:30', '5 pm'],
      day_confirmation: ['today'],
      owner_day_only: ['today', 'tomorrow'],
      route_clock_followup: ['at 6 works', 'can we do 6 pm', 'at 18:00 works', 'maybe at 6'],
    },
  },
  colloquial: ['денес', 'утре', 'today'],
  inflections: ['денеска', 'утре'],
};

const VISIT_CALENDAR_TERM_CLASS: ClassDef = {
  class: 'visit-calendar-term',
  file: 'data/lexicon-visit-calendar-term.json',
  structural_forms: ['ordinal_day_month', 'digit_day_month', 'month_day', 'date_with_clock', 'date_with_year'],
  lexical: {
    cyrillic: {
      ordinal_day_month: ['втори јануари', 'први јануари', 'трети март', 'четврти јануари', 'петти февруари', 'осми март'],
      digit_day_month: ['2 јануари', '3 март', '4 јануари', '15 февруари', '25 мај'],
      month_day: ['јануари 2', 'март 3', 'мај 25'],
      date_with_clock: ['на втори јануари во 6', 'на 2 јануари во 17:30', 'втори јануари во 5'],
      date_with_year: ['2 јануари 2027', 'втори јануари 2027'],
    },
    latin: {
      ordinal_day_month: ['vtori januar', 'prvi januari', 'treti mart', 'cetvrti januar'],
      digit_day_month: ['2 januar', '4 januar', '15 mart', '25 maj'],
      month_day: ['januar 2', 'mart 3', 'maj 25'],
      date_with_clock: ['na vtori januar vo 6', 'na 2 januar vo 17:30', 'vtori januar vo 5'],
      date_with_year: ['2 januar 2027', 'vtori januar 2027'],
    },
    english: {
      ordinal_day_month: ['second january', 'first january', 'third march', 'fourth january'],
      digit_day_month: ['2 january', '4 january', '15 february', '25 may'],
      month_day: ['january 2', 'march 3', 'february 15'],
      date_with_clock: ['on january 2 at 5', 'on 2 january at 17:30', 'second january at 6'],
      date_with_year: ['2 january 2027', 'january 2 2027'],
    },
  },
  colloquial: ['втори јануари', 'vtori januar', 'january 2'],
  inflections: ['јануари', 'januari', 'january'],
};

const POI_WISH_CURRENCY_CLASS: ClassDef = {
  class: 'poi-wish-currency',
  file: 'data/lexicon-poi-wish-currency.json',
  structural_forms: ['do_n_evra', 'around_n_evra', 'do_n_denari', 'do_n_square', 'do_n_evra_q'],
  lexical: {
    cyrillic: {
      do_n_evra: ['до 250 евра', 'до 200 000 евра'],
      around_n_evra: ['околу 250 евра', 'околу 100 000 евра'],
      do_n_denari: ['до 50000 денари', 'до 25000 денари'],
      do_n_square: ['до 60 квадрати', 'до 45 квадрати'],
      do_n_evra_q: ['до 250 евра?', 'дали е до 250 евра?'],
    },
    latin: {
      do_n_evra: ['do 250 evra', 'do 200 000 evra'],
      around_n_evra: ['okolu 250 evra', 'okolu 100 000 evra'],
      do_n_denari: ['do 50000 denari', 'do 25000 denari'],
      do_n_square: ['do 60 kvadrati', 'do 45 kvadrati'],
      do_n_evra_q: ['do 250 evra?', 'dali e do 250 evra?'],
    },
    english: {
      do_n_evra: ['up to 250 euros', 'up to 200000 euros'],
      around_n_evra: ['around 250 euros', 'around 100000 euros'],
      do_n_denari: ['up to 50000 denars', 'up to 25000 denars'],
      do_n_square: ['up to 60 square meters', 'up to 45 square meters'],
      do_n_evra_q: ['up to 250 euros?', 'is it up to 250 euros?'],
    },
  },
  colloquial: ['do 250 evra', 'до 250 евра', 'up to 250 euros'],
  inflections: [],
};

const ROUTE_LANE_CLASS: ClassDef = {
  class: 'route-lanes',
  file: 'data/lexicon-route-lanes.json',
  structural_forms: ['arithmetic', 'sort_filter', 'property_match_class'],
  lexical: {
    cyrillic: {
      arithmetic: ['колку 500+300?', 'колку 250+500?'],
      sort_filter: ['подреди по цена', 'подреди по квадратура'],
      property_match_class: ['куќа кај Католичка', 'куќа во Центар'],
    },
    latin: {
      arithmetic: ['kolku 500+300?', 'kolku 250+500?'],
      sort_filter: ['podredi po cena', 'podredi po kvadratura'],
      property_match_class: ['kukja kaj Katolichka', 'kukja vo Centar'],
    },
    english: {
      arithmetic: ['calculate 500+300?', 'calculate 250+500?'],
      sort_filter: ['sort by price', 'sort by size'],
      property_match_class: ['house near the Catholic church', 'house in Centar'],
    },
  },
  colloquial: ['подреди по цена', 'sort by price', 'куќа кај Католичка'],
  inflections: [],
};

const PROPERTY_MATCH_CLASS: ClassDef = {
  class: 'property-match',
  file: 'data/lexicon-property-match.json',
  structural_forms: ['type', 'type_region', 'previous_ref', 'availability', 'info'],
  lexical: {
    cyrillic: {
      type: [
        'куќа', 'куќичка', 'куќиче', 'вила', 'стан', 'станче', 'станчиња',
        'апартман', 'апартманче', 'апартманчето', 'апартманчиња', 'дуплекс',
        'гарсоњера', 'гарсоњерче', 'студио', 'деловен простор', 'локал', 'локалче',
        'дуќан', 'дуќанче', 'бутик', 'плац', 'плацче', 'земјиште',
      ],
      type_region: ['куќа кај Католичка', 'куќа во Центар', 'куќа кај Католичка реонот'],
      previous_ref: ['имавте една куќа кај Католичка', 'имаше една куќа кај Католичка', 'имавте една куќа кај Католичка реонот', 'куќата што ја видов', 'една куќа кај Католичка'],
      availability: ['дали е слободна', 'дали уште се издава', 'дали е достапна', 'дали е слободна куќата', 'дали уште се издава куќата'],
      info: ['информации за куќата', 'информации за куќиве', 'информации за куќата кај Католичка', 'кажи ми повеќе за куќата', 'што има за куќата'],
    },
    latin: {
      type: [
        'kukja', 'kukjichka', 'kukjiche', 'vila', 'stan', 'stanche', 'stanchinja',
        'apartman', 'apartmanche', 'apartmance', 'apartmancheto', 'duplex',
        'garsonjera', 'garsonjerche', 'studio', 'deloven prostor', 'lokal', 'lokalche',
        'dukjan', 'dukjanche', 'butik', 'plac', 'placche', 'zemjiste',
      ],
      type_region: ['kukja kaj Katolichka', 'kukja vo Centar', 'kukja kaj Katolichka reonot'],
      previous_ref: ['imavte edna kukja kaj Katolichka', 'imase edna kukja kaj Katolichka', 'imavte edna kukja kaj Katolichka reonot', 'kukjata sto ja vidov', 'edna kukja kaj Katolichka'],
      availability: ['dali e slobodna', 'dali uste se izdava', 'dali e dostapna', 'dali e slobodna kukjata', 'dali uste se izdava kukjata'],
      info: ['informacii za kukjata', 'informacii za kukjive', 'informacii za kukjata kaj Katolichka', 'kazi mi poveke za kukjata', 'sto ima za kukjata'],
    },
    english: {
      type: [
        'house', 'houses', 'home', 'villa', 'apartment', 'apartments', 'flat', 'flats',
        'studio', 'duplex', 'condo', 'business premises', 'office', 'shop', 'store',
        'warehouse', 'land', 'plot',
      ],
      type_region: ['house near the Catholic church', 'house in Centar'],
      previous_ref: ['the house you had', 'the house I saw', 'the house you had near the Catholic church', 'you had a house near the Catholic church'],
      availability: ['is it available', 'is it free', 'is it still for rent', 'is it still available', 'is the house still available'],
      info: ['information about the house', 'information for the house', 'information for the houses', 'tell me more about the house', 'details about the house'],
    },
  },
  colloquial: ['куќа кај Католичка', 'имавте една куќа кај Католичка', 'house near the Catholic church'],
  inflections: ['куќата', 'куќиве', 'kukjata', 'kukjive'],
};

const LIST_SORT_CLASS: ClassDef = {
  class: 'list-sort',
  file: 'data/lexicon-list-sort.json',
  structural_forms: ['price_asc', 'price_desc', 'sqm_asc', 'sqm_desc', 'rate_asc', 'rate_desc'],
  lexical: {
    cyrillic: {
      price_asc: ['од најефтино до најскапо', 'од најевтино до најскупо', 'дај ми листа од најефтино до најскапо', 'направи ми листа од најевтино до најскупо', 'најевтино прво'],
      price_desc: ['од најскапо до најефтино', 'од најскупо до најевтино', 'направи ми листа од најскапо до најефтино', 'дај ми листа од најскупо до најевтино', 'најскапо прво'],
      sqm_asc: ['од најмал до најголем', 'од најмала до најголема', 'подреди по квадратура растечки', 'од најмалку квадрати до најмногу квадрати'],
      sqm_desc: ['од најголем до најмал', 'од најголема до најмала', 'подреди по квадратура опаѓачки', 'од најмногу квадрати до најмалку квадрати'],
      rate_asc: ['по цена за квадрат растечки', 'од најефтин квадрат до најскап квадрат'],
      rate_desc: ['по цена за квадрат опаѓачки', 'од најскап квадрат до најефтин квадрат'],
    },
    latin: {
      price_asc: ['od najeftino do najskapo', 'od najevtino do najskupo', 'daj mi lista od najeftino do najskapo', 'napravi mi lista od najevtino do najskupo', 'najevtino prvo'],
      price_desc: ['od najskapo do najeftino', 'od najskupo do najevtino', 'napravi mi lista od najskapo do najeftino', 'daj mi lista od najskupo do najevtino', 'najskapo prvo'],
      sqm_asc: ['od najmal do najgolem', 'od najmala do najgolema', 'podredi po kvadratura rastecki', 'od najmalku kvadrati do najmnogu kvadrati'],
      sqm_desc: ['od najgolem do najmal', 'od najgolema do najmala', 'podredi po kvadratura opagjacki', 'od najmnogu kvadrati do najmalku kvadrati'],
      rate_asc: ['po cena za kvadrat rastecki', 'od najeftin kvadrat do najskap kvadrat'],
      rate_desc: ['po cena za kvadrat opagjacki', 'od najskap kvadrat do najeftin kvadrat'],
    },
    english: {
      price_asc: ['cheapest to most expensive', 'list from cheapest to most expensive', 'cheapest first', 'ascending', 'ascending order', 'sort by price ascending'],
      price_desc: ['most expensive to cheapest', 'list from most expensive to cheapest', 'most expensive first', 'descending', 'descending order', 'sort by price descending'],
      sqm_asc: ['smallest to largest', 'sort by size ascending', 'ascending by size'],
      sqm_desc: ['largest to smallest', 'sort by size descending', 'descending by size'],
      rate_asc: ['cheapest per square metre to most expensive', 'sort by price per square metre ascending'],
      rate_desc: ['most expensive per square metre to cheapest', 'sort by price per square metre descending'],
    },
  },
  colloquial: ['од најефтино до најскапо', 'од најскапо до најефтино', 'cheapest to most expensive', 'most expensive to cheapest'],
  inflections: [],
};

const PLACE_STOCK_CLASS: ClassDef = {
  class: 'place-stock',
  file: 'data/lexicon-place-stock.json',
  structural_forms: ['availability', 'info'],
  lexical: {
    cyrillic: {
      availability: ['дали е слободна', 'дали уште се издава', 'дали е достапна', 'дали е слободна куќата', 'дали уште се издава куќата'],
      info: ['информации за куќата', 'информации за куќиве', 'информации за куќата кај Католичка', 'кажи ми повеќе за куќата', 'што има за куќата'],
    },
    latin: {
      availability: ['dali e slobodna', 'dali uste se izdava', 'dali e dostapna', 'dali e slobodna kukjata', 'dali uste se izdava kukjata'],
      info: ['informacii za kukjata', 'informacii za kukjive', 'informacii za kukjata kaj Katolichka', 'kazi mi poveke za kukjata', 'sto ima za kukjata'],
    },
    english: {
      availability: ['is it available', 'is it free', 'is it still for rent', 'is it still available', 'is the house still available'],
      info: ['information about the house', 'information for the house', 'information for the houses', 'tell me more about the house', 'details about the house'],
    },
  },
  colloquial: ['дали е слободна', 'дали уште се издава', 'информации за куќата', 'is it available'],
  inflections: ['слободна', 'куќата', 'куќиве'],
};

const SERVED_ENTITY_DEICTIC_CLASS: ClassDef = {
  class: 'served-entity-deictic',
  file: 'data/lexicon-served-entity-deictic.json',
  structural_forms: ['deictic_location', 'deictic_landmark', 'deictic_alone'],
  lexical: {
    cyrillic: {
      deictic_location: [
        'дај ми информации за овој на Водно',
        'дај ми информации за оваа во Центар',
        'дај ми информации за тој во Аеродром',
        'какви се овој на Водно',
        'какви се оваа во Центар',
        'покажи ми го овој на Водно',
        'покажи ми ја оваа во Центар',
        'информации за овој на Водно',
        'повеќе за тој во Аеродром',
      ],
      deictic_landmark: [
        'дај ми информации за овој кај Дени Маркет',
        'дај ми информации за оваа кај Католичка',
        'покажи ми го овој кај Дени Маркет',
        'информации за оваа кај Католичка',
      ],
      deictic_alone: [
        'дај ми информации за овој',
        'дај ми информации за оваа',
        'дај ми информации за тој',
        'какви се ова',
        'покажи ми го тој',
        'информации за овој',
      ],
    },
    latin: {
      deictic_location: [
        'daj mi informacii za ovoj na Vodno',
        'daj mi informacii za ovaa vo Centar',
        'daj mi informacii za toj vo Aerodrom',
        'kakvi se ovoj na Vodno',
        'prikazi mi go ovoj na Vodno',
        'informacii za ovoj na Vodno',
        'poveke za toj vo Aerodrom',
      ],
      deictic_landmark: [
        'daj mi informacii za ovoj kaj Deni Market',
        'daj mi informacii za ovaa kaj Katolichka',
        'prikazi mi go ovoj kaj Deni Market',
        'informacii za ovaa kaj Katolichka',
      ],
      deictic_alone: [
        'daj mi informacii za ovoj',
        'daj mi informacii za ovaa',
        'daj mi informacii za toj',
        'kakvi se ova',
        'prikazi mi go toj',
        'informacii za ovoj',
      ],
    },
    english: {
      deictic_location: [
        'give me information about this one in Vodno',
        'give me information about that one in Centar',
        'show me this one in Aerodrom',
        'show me that one in Aerodrom',
        'tell me about this one in Vodno',
      ],
      deictic_landmark: [
        'give me information about this one near Deni Market',
        'show me that one near Katolichka',
        'tell me about this one near Deni Market',
        'show me this one near Katolichka',
      ],
      deictic_alone: [
        'give me information about this one',
        'give me information about that one',
        'show me this one',
        'show me that one',
        'give me information about the one',
      ],
    },
  },
  colloquial: ['дај ми информации за овој', 'give me information about this one'],
  inflections: ['овој', 'оваа', 'ова', 'тој', 'ovoj', 'ovaa', 'ova', 'toj'],
};

const LANDMARK_NAME_CLASS: ClassDef = {
  class: 'landmark-name',
  file: 'data/lexicon-landmark-name.json',
  structural_forms: ['kaj_e', 'kade_e', 'kade_se_naogja', 'where_is'],
  lexical: {
    cyrillic: {
      kaj_e: ['кај е Дени Маркет', 'кај е Католичка', 'кај е Беверли Хилс', 'кај е Непозната Локација', 'кај е Агротехна'],
      kade_e: ['каде е Дени Маркет', 'каде е Католичка', 'каде е Беверли Хилс', 'каде е Непозната Локација', 'каде е Агротехна'],
      kade_se_naogja: ['каде се наоѓа Дени Маркет', 'каде се наоѓа Католичка', 'каде се наоѓа Беверли Хилс', 'каде се наоѓа Непозната Локација'],
    },
    latin: {
      kaj_e: ['kaj e Deni Market', 'kaj e Katolichka', 'kaj e Beverli Hils', 'kaj e Nepoznata Lokacija', 'kaj e Agrotehna'],
      kade_e: ['kade e Deni Market', 'kade e Katolichka', 'kade e Beverli Hils', 'kade e Nepoznata Lokacija', 'kade e Agrotehna'],
      kade_se_naogja: ['kade se naogja Deni Market', 'kade se naogja Katolichka', 'kade se naogja Beverli Hils', 'kade se naogja Nepoznata Lokacija'],
    },
    english: {
      where_is: ['where is Deni Market', 'where is Katolichka', 'where is Beverly Hills', 'where is Unknown Landmark', 'where is Agrotehna'],
    },
  },
  colloquial: ['кај е Дени Маркет', 'kade e Deni Market', 'where is Deni Market'],
  inflections: ['каде', 'кај', 'kade', 'kaj'],
};

const ARITHMETIC_COMPOUND_CLASS: ClassDef = {
  class: 'arithmetic-compound',
  file: 'data/lexicon-arithmetic-compound.json',
  structural_forms: ['sum_and_percent', 'sum_and_subtract', 'sum_and_multiply', 'sum_and_divide', 'sum_and_root'],
  lexical: {
    cyrillic: {
      sum_and_percent: [
        'пресметај ми збир на цените и 2% од цената',
        'колку е збирот на цените и 10% од цената',
        'пресметај ми збир на цените и 10% од цената',
        'збир на цените и 2% од цената',
        'пресметај ми збир на цените плус 2% од цената',
      ],
      sum_and_subtract: [
        'пресметај ми збир на цените и цената минус 10000',
        'збир на цените и цената минус 10000',
        'пресметај ми збир на цените плус цената минус 10000',
      ],
      sum_and_multiply: [
        'пресметај ми збир на цените и цената помножена со 2',
        'збир на цените и цената помножена со 2',
        'пресметај ми збир на цените и 2 пати цената',
      ],
      sum_and_divide: [
        'пресметај ми збир на цените и цената поделена на 2',
        'збир на цените и цената поделена на 2',
      ],
      sum_and_root: [
        'пресметај ми збир на цените и корен од 9',
        'збир на цените и корен од 9',
      ],
    },
    latin: {
      sum_and_percent: [
        'presmetaj mi zbir na cenite i 2% od cenata',
        'kolku e zbirot na cenata i 10% od cenata',
        'zbir na cenite i 2% od cenata',
        'zbir na cenite plus 10% od cenata',
        'suma na cenite i 2% od cenata',
      ],
      sum_and_subtract: [
        'zbir na cenite i cenata minus 10000',
        'suma na cenite i cenata minus 10000',
      ],
      sum_and_multiply: [
        'zbir na cenite i cenata pomnozena so 2',
        'zbir na cenite i 2 pati cenata',
      ],
      sum_and_divide: ['zbir na cenite i cenata podelena na 2'],
      sum_and_root: ['zbir na cenite i koren od 9'],
    },
    english: {
      sum_and_percent: [
        'sum of the prices and 2% of the price',
        'compute the sum of the prices and 10% of the price',
        'summ and 2%',
        'sum and 2%',
        'sum of the prices plus 2% of the price',
        'sum and 10%',
      ],
      sum_and_subtract: [
        'sum of the prices and price minus 10000',
        'compute the sum of the prices and price minus 10000',
      ],
      sum_and_multiply: [
        'sum of the prices and price times 2',
        'sum of the prices and price multiplied by 2',
      ],
      sum_and_divide: ['sum of the prices and price divided by 2'],
      sum_and_root: ['sum of the prices and square root of 9', 'sum of the prices and root of 9'],
    },
  },
  colloquial: ['збир на цените и 2% од цената', 'sum and 2%'],
  inflections: [],
};

const DISCOVERY_CHANGE_CLASS: ClassDef = {
  class: 'discovery-change',
  file: 'data/lexicon-discovery-change.json',
  structural_forms: ['ponudi_type_location', 'sakam_type_location', 'offer_type_location', 'want_type_location'],
  lexical: {
    cyrillic: {
      ponudi_type_location: [
        'понуди ми трособен во Дебар Маало',
        'понуди ми двособен во Центар',
        'понуди ми гарсоњера во Аеродром',
        'понуди ми куќа во Дебар Маало',
        'понуди ми трособен стан во Дебар Маало',
        'понуди ми двособен стан во Центар',
      ],
      sakam_type_location: [
        'сакам трособен во Дебар Маало',
        'сакам двособен во Центар',
        'сакам гарсоњера во Аеродром',
        'сакам куќа во Дебар Маало',
        'сакам трособен стан во Дебар Маало',
        'сакам двособен стан во Центар',
      ],
    },
    latin: {
      ponudi_type_location: [
        'ponudi mi trosoben vo Debar Maalo',
        'ponudi mi dvosoben vo Centar',
        'ponudi mi garsonjera vo Aerodrom',
        'ponudi mi kukja vo Debar Maalo',
        'ponudi mi trosoben stan vo Debar Maalo',
      ],
      sakam_type_location: [
        'sakam trosoben vo Debar Maalo',
        'sakam dvosoben vo Centar',
        'sakam garsonjera vo Aerodrom',
        'sakam kukja vo Debar Maalo',
        'sakam trosoben stan vo Debar Maalo',
      ],
    },
    english: {
      offer_type_location: [
        'offer me a three-bedroom in Debar Maalo',
        'offer me a two-bedroom in Centar',
        'offer me a studio in Aerodrom',
        'offer me a house in Debar Maalo',
        'offer me a three-bedroom apartment in Debar Maalo',
      ],
      want_type_location: [
        'i want a three-bedroom in Debar Maalo',
        'i want a two-bedroom in Centar',
        'i want a studio in Aerodrom',
        'i want a house in Debar Maalo',
      ],
    },
  },
  colloquial: ['понуди ми трособен во Дебар Маало', 'offer me a three-bedroom in Debar Maalo'],
  inflections: ['трособен', 'двособен', 'гарсоњера', 'куќа', 'trosoben', 'dvosoben', 'garsonjera', 'kukja'],
};

const FIND_THE_HOUSE_CLASS: ClassDef = {
  class: 'find-the-house',
  file: 'data/lexicon-find-the-house.json',
  structural_forms: ['house_place', 'cheap_house_place', 'cheap_house_area', 'site_listing', 'site_listing_availability'],
  lexical: {
    cyrillic: {
      house_place: [
        'куќа кај Универзална',
        'куќа кај Универзална Сала',
        'куќа близу Универзална',
        'куќа во близина на Универзална',
        'куќата кај Универзална',
        'ја видов куќата кај Универзална',
        'кука кај Универзална',
      ],
      cheap_house_place: [
        'имавте една ефтина куќа кај Универзална',
        'имавте една ефтина кај Универзална негде',
        'имавте една ефтина кај Универзална',
        'ефтината куќа кај Универзална',
        'ефтина куќа кај Универзална',
        'имаше една ефтина куќа кај Универзална',
      ],
      cheap_house_area: [
        'куќа во центар ефтина',
        'куќа во Центар ефтина',
        'ефтина куќа во центар',
        'ефтината куќа во центар',
        'сакам да изнајмам куќа во центар, имавте една ефтина кај Универзална',
        'имавте една ефтина куќа во центар',
      ],
      site_listing: [
        'таа што ја видов кај вас на сајт',
        'таа што ја видов кај вас на сајтот',
        'онаа што ја видов на сајтот',
        'куќата што ја видов',
        'таа што ја видов',
        'онаа што ја видов',
        'куќата од сајтот',
        'таа од сајтот',
      ],
      site_listing_availability: [
        'а таа што ја видов кај вас на сајт дали е слободна сега',
        'таа што ја видов кај вас на сајт дали е слободна сега',
        'таа што ја видов кај вас на сајт дали е слободна',
        'онаа што ја видов на сајтот дали е слободна',
      ],
    },
    latin: {
      house_place: [
        'kukja kaj Univerzalna',
        'kukja kaj Univerzalna Sala',
        'kukja blizu Univerzalna',
        'kukja kaj Univerzarna',
        'kukjata kaj Univerzalna',
        'ja vidov kukjata kaj Univerzalna',
      ],
      cheap_house_place: [
        'imavte edna eftina kukja kaj Univerzalna',
        'imavte edna eftina kaj Univerzalna negde',
        'imavte edna eftina kaj Univerzalna',
        'imavte edna eftina kaj Univerzarna',
        'eftinata kukja kaj Univerzalna',
        'eftina kukja kaj Univerzalna',
        'imase edna eftina kukja kaj Univerzalna',
      ],
      cheap_house_area: [
        'kukja vo centar eftina',
        'kukja vo Centar eftina',
        'eftina kukja vo centar',
        'sakam da iznajmam kukja vo centar, imavte edna eftina kaj Univerzalna',
        'imavte edna eftina kukja vo centar',
      ],
      site_listing: [
        'taa sto ja vidov kaj vas na sajt',
        'taa sto ja vidov kaj vas na sajtot',
        'onaa sto ja vidov na sajtot',
        'kukjata sto ja vidov',
        'taa sto ja vidov',
        'kukjata od sajtot',
        'taa od sajtot',
      ],
      site_listing_availability: [
        'a taa sto ja vidov kaj vas na sajt dali e slobodna sega',
        'taa sto ja vidov kaj vas na sajt dali e slobodna sega',
        'taa sto ja vidov kaj vas na sajt dali e slobodna',
        'onaa sto ja vidov na sajtot dali e slobodna',
      ],
    },
    english: {
      house_place: [
        'the house near Universal Hall',
        'house near Universal Hall',
        'the house near the Universal Hall',
        'the house by Universal Hall',
      ],
      cheap_house_place: [
        'the cheap house near Universal Hall',
        'cheap house near Universal Hall',
        'you had a cheap house near Universal Hall',
        'you had a cheap one near Universal Hall',
      ],
      cheap_house_area: [
        'the house in the center, cheap',
        'cheap house in the center',
        'house in the center, cheap',
        'a cheap house in the center',
        'i want to rent a house in the center, you had a cheap one near Universal Hall',
      ],
      site_listing: [
        'the one I saw on your site',
        'the one I saw on the site',
        'the house I saw on your site',
        'the house I saw',
        'the one I saw',
        'the listing I saw on your site',
        'the house from your site',
      ],
      site_listing_availability: [
        'the one I saw on your site, is it available now',
        'the one I saw on the site, is it available',
        'is the one I saw on your site available now',
        'the house I saw on your site, is it still available',
      ],
    },
  },
  colloquial: ['имавте една ефтина кај Универзална негде', 'taa sto ja vidov kaj vas na sajt', 'the one I saw on your site'],
  inflections: ['куќата', 'kukjata', 'куќи', 'kukji'],
};

const RENT_NOT_FEE_CLASS: ClassDef = {
  class: 'rent-not-fee',
  file: 'data/lexicon-rent-not-fee.json',
  structural_forms: ['rent_was', 'rent_is', 'rent_amount_noun', 'rent_monthly', 'full_replay'],
  lexical: {
    cyrillic: {
      rent_was: [
        'беше 300 евра кирија',
        'киријата беше 300 евра',
        'беше 300 евра месечно',
        'киријата беше 300 евра месечно',
        'беше 300 евра кирија месечно',
      ],
      rent_is: [
        'киријата е 300 евра',
        'кирија е 300 евра',
        'киријата изнесува 300 евра',
        'киријата е 300 евра месечно',
      ],
      rent_amount_noun: ['300 евра кирија', '300 евра кирија месечно', '300 евра за кирија'],
      rent_monthly: ['300 евра месечно', 'кирија 300 евра месечно', '300 евра месечна кирија'],
      full_replay: [
        'незнам колку спални имаше оваа, ама беше 300 евра кирија',
        'не знам колку спални имаше оваа, ама беше 300 евра кирија',
        'незнам колку спални имаше, ама киријата беше 300 евра',
      ],
    },
    latin: {
      rent_was: [
        'bese 300e kirija',
        'kirijata bese 300 evra',
        'bese 300 evra mesecno',
        'kirijata bese 300 evra mesecno',
        'bese 300 evra kirija',
      ],
      rent_is: [
        'kirijata e 300 evra',
        'kirija e 300 evra',
        'kirijata iznesuva 300 evra',
        'kirijata e 300 evra mesecno',
      ],
      rent_amount_noun: ['300e kirija', '300 evra kirija', '300 evra mesecno kirija'],
      rent_monthly: ['300 evra mesecno', 'kirija 300 evra mesecno', '300 evra mesecna kirija'],
      full_replay: [
        'NEZNAM KOLKU SPALNI IMASE OVAA, AMA BESE 300E KIRIJA',
        'neznam kolku spalni imase ovaa, ama bese 300e kirija',
        'ne znam kolku spalni imase ovaa, ama kirijata bese 300 evra',
      ],
    },
    english: {
      rent_was: [
        'the rent was 300 EUR',
        'the rent was 300 euros',
        'it was 300 EUR rent',
        'the monthly rent was 300 EUR',
      ],
      rent_is: ['the rent is 300 EUR', 'the rent is 300 euros', 'the monthly rent is 300 EUR'],
      rent_amount_noun: ['300 EUR rent', '300 euros rent', '300 EUR monthly rent'],
      rent_monthly: ['300 EUR monthly', '300 euros a month', '300 EUR per month', '300 euros monthly'],
      full_replay: [
        "i don't know how many bedrooms it had, but the rent was 300 EUR",
        'i do not know how many bedrooms it had, but it was 300 EUR rent',
        'no idea how many bedrooms, but the rent was 300 EUR',
      ],
    },
  },
  colloquial: ['bese 300e kirija', 'беше 300 евра кирија', 'the rent was 300 EUR'],
  inflections: ['киријата', 'kirijata'],
};

const DISCOVERY_VS_HELPFUL_CLASS: ClassDef = {
  class: 'discovery-vs-helpful',
  file: 'data/lexicon-discovery-vs-helpful.json',
  structural_forms: ['specific_property_ref', 'general_search'],
  lexical: {
    cyrillic: {
      specific_property_ref: [
        'сакам да изнајмам куќа во центар, имавте една ефтина кај Универзална',
        'имавте една ефтина куќа кај Универзална',
        'имавте една ефтина кај Универзална негде',
        'куќа кај Универзална',
        'куќа во центар ефтина',
        'ефтината куќа кај Универзална',
        'ефтина куќа кај Универзална',
        'кука кај Универзална',
      ],
      general_search: [
        'сакам да изнајмам куќа во Центар',
        'барам куќа под кирија во Центар',
        'сакам да изнајмам стан во Центар',
        'барам стан под кирија во Центар',
        'сакам да изнајмам куќа',
        'сакам стан во Центар',
      ],
    },
    latin: {
      specific_property_ref: [
        'sakam da iznajmam kukja vo centar, imavte edna eftina kaj Univerzalna',
        'imavte edna eftina kukja kaj Univerzalna',
        'imavte edna eftina kaj Univerzalna negde',
        'kukja kaj Univerzalna',
        'kukja kaj Univerzarna',
        'kukja vo centar eftina',
        'eftinata kukja kaj Univerzalna',
        'eftina kukja kaj Univerzalna',
      ],
      general_search: [
        'sakam da iznajmam kukja vo Centar',
        'baram kukja pod kirija vo Centar',
        'sakam da iznajmam stan vo Centar',
        'baram stan pod kirija vo Centar',
        'sakam da iznajmam kukja',
        'sakam stan vo Centar',
      ],
    },
    english: {
      specific_property_ref: [
        'i want to rent a house in the center, you had a cheap one near Universal Hall',
        'you had a cheap house near Universal Hall',
        'the house near Universal Hall',
        'the cheap house near Universal Hall',
        'the house in the center, cheap',
      ],
      general_search: [
        'i want to rent a house in Centar',
        'looking for a house for rent in Centar',
        'i want to rent a flat in Centar',
        'i want to rent a house',
        'i want to rent a flat',
      ],
    },
  },
  colloquial: ['sakam da iznajmam kukja vo centar, imavte edna eftina kaj Univerzalna', 'i want to rent a house in Centar'],
  inflections: ['куќата', 'kukjata'],
};

const SITE_LISTING_CLASS: ClassDef = {
  class: 'site-listing',
  file: 'data/lexicon-site-listing.json',
  structural_forms: ['site_listing_ref', 'site_listing_availability'],
  lexical: {
    cyrillic: {
      site_listing_ref: [
        'таа што ја видов кај вас на сајт',
        'таа што ја видов кај вас на сајтот',
        'онаа што ја видов на сајтот',
        'куќата што ја видов',
        'таа што ја видов',
        'онаа што ја видов',
        'куќата од сајтот',
        'таа од сајтот',
      ],
      site_listing_availability: [
        'а таа што ја видов кај вас на сајт дали е слободна сега',
        'таа што ја видов кај вас на сајт дали е слободна сега',
        'таа што ја видов кај вас на сајт дали е слободна',
        'онаа што ја видов на сајтот дали е слободна',
      ],
    },
    latin: {
      site_listing_ref: [
        'taa sto ja vidov kaj vas na sajt',
        'taa sto ja vidov kaj vas na sajtot',
        'onaa sto ja vidov na sajtot',
        'kukjata sto ja vidov',
        'taa sto ja vidov',
        'kukjata od sajtot',
        'taa od sajtot',
      ],
      site_listing_availability: [
        'a taa sto ja vidov kaj vas na sajt dali e slobodna sega',
        'taa sto ja vidov kaj vas na sajt dali e slobodna sega',
        'taa sto ja vidov kaj vas na sajt dali e slobodna',
        'onaa sto ja vidov na sajtot dali e slobodna',
      ],
    },
    english: {
      site_listing_ref: [
        'the one I saw on your site',
        'the one I saw on the site',
        'the house I saw on your site',
        'the house I saw',
        'the one I saw',
        'the listing I saw on your site',
        'the house from your site',
      ],
      site_listing_availability: [
        'the one I saw on your site, is it available now',
        'the one I saw on the site, is it available',
        'is the one I saw on your site available now',
        'the house I saw on your site, is it still available',
      ],
    },
  },
  colloquial: ['taa sto ja vidov kaj vas na sajt', 'the one I saw on your site'],
  inflections: ['куќата', 'kukjata'],
};

const THE_LAST_ONE_CLASS: ClassDef = {
  class: 'the-last-one',
  file: 'data/lexicon-the-last-one.json',
  structural_forms: ['last_one_command', 'last_one_bare', 'rest', 'all'],
  lexical: {
    cyrillic: {
      last_one_command: ['дај го и последниот', 'дај ми го последниот', 'покажи го и последниот', 'покажи ми го последниот'],
      last_one_bare: ['последниот', 'последниов', 'последната', 'последното', 'последните'],
      rest: ['останатите', 'останатиот', 'сите останати', 'останативе'],
      all: ['сите', 'сите нив', 'целата листа'],
    },
    latin: {
      last_one_command: ['daj go i posledniot', 'daj mi go posledniot', 'pokazi go i posledniot', 'pokazi mi go posledniot'],
      last_one_bare: ['posledniot', 'posledniov', 'poslednata', 'poslednoto', 'poslednite'],
      rest: ['ostanatite', 'ostanatiot', 'site ostanati'],
      all: ['site', 'site niv', 'celata lista'],
    },
    english: {
      last_one_command: ['give me the last one', 'show me the last one', 'give me the last property', 'show the last one'],
      last_one_bare: ['the last one', 'the last flat', 'the last property'],
      rest: ['the rest', 'the rest of them', 'the remaining ones'],
      all: ['all of them', 'all of the flats', 'all the flats'],
    },
  },
  colloquial: ['дај го и последниот', 'give me the last one'],
  inflections: ['последниот', 'последниов', 'последната', 'последното', 'последните'],
};

const PRICE_PER_M2_LIST_CLASS: ClassDef = {
  class: 'price-per-m2-list',
  file: 'data/lexicon-price-per-m2-list.json',
  structural_forms: ['list_with_rate', 'rate_for_flats', 'list_rate', 'comparison_rate', 'comparison_command'],
  lexical: {
    cyrillic: {
      list_with_rate: [
        'направи ми листа со цена за м2 на становиве',
        'направи ми листа со цена за м2 на сите станови',
        'направи ми листа на становиве со цена за м2',
        'дај ми листа со цена за м2 на становиве',
        'направи ми листа со цени по м2',
        'направи ми листа со цена по квадрат на становите',
      ],
      rate_for_flats: [
        'цена за м2 на становиве', 'цена за м2 на сите станови',
        'цени по м2 на становиве', 'цена по квадрат на становиве',
        'цени по квадрат на сите станови',
      ],
      list_rate: ['листа со цена за м2', 'листа со цени по м2', 'листа со цена по квадрат', 'листа на цени по м2'],
      comparison_rate: ['споредба на цени по квадрат', 'споредба на цените по м2', 'споредба на цени по м2'],
      comparison_command: ['направи ми компарација', 'направи ми споредба', 'направи ми табела со цени по м2'],
    },
    latin: {
      list_with_rate: [
        'napravi mi lista so cena za m2 na stanovive',
        'napravi mi lista so cena za m2 na site stanovi',
        'napravi mi lista na stanovive so cena za m2',
        'daj mi lista so cena za m2 na stanovive',
        'napravi mi lista so ceni po m2',
        'napravi mi lista so cena po kvadrat na stanovite',
      ],
      rate_for_flats: [
        'cena za m2 na stanovive', 'cena za m2 na site stanovi',
        'ceni po m2 na stanovive', 'cena po kvadrat na stanovive',
        'ceni po kvadrat na site stanovi',
      ],
      list_rate: ['lista so cena za m2', 'lista so ceni po m2', 'lista so cena po kvadrat', 'lista na ceni po m2'],
      comparison_rate: ['sporedba na ceni po kvadrat', 'sporedba na cenite po m2', 'sporedba na ceni po m2'],
      comparison_command: ['napravi mi komparacija', 'napravi mi sporedba', 'napravi mi tabela so ceni po m2'],
    },
    english: {
      list_with_rate: [
        'make me a list with the price per m² for the flats',
        'make me a list with price per m² for the flats',
        'make a list of flats with price per square metre',
        'list with the price per m2 for the flats',
      ],
      rate_for_flats: [
        'the price per m² for the flats', 'price per m² for the flats',
        'the price per m² for all the flats', 'price per square for all flats',
      ],
      list_rate: ['price per square list', 'price per m² list', 'price per m2 list', 'list of prices per square'],
      comparison_rate: ['comparison of prices per square', 'comparison of prices per m²', 'comparison of price per square metre'],
      comparison_command: ['make me a comparison', 'make a comparison', 'compare the flats', 'make me a comparison table'],
    },
  },
  colloquial: ['направи ми листа со цена за м2 на становиве', 'price per square list'],
  inflections: ['становиве', 'становите', 'stanovive', 'stanovite'],
};

const OFFERED_FOLLOW_UP_CLASS: ClassDef = {
  class: 'offered-follow-up',
  file: 'data/lexicon-offered-follow-up.json',
  structural_forms: [
    'accept_bare', 'named_rate', 'named_comparison', 'named_list',
    'named_details', 'named_last_one', 'named_saw_one',
    'named_this_one', 'named_that_one', 'named_both',
  ],
  lexical: {
    cyrillic: {
      accept_bare: ['сакам', 'да', 'може', 'во ред'],
      named_rate: ['цена за м2', 'цени по м2', 'цена по квадрат', 'цените по квадрат', 'дај ми ги цените по квадрат', 'сакам ги цените по м2'],
      named_comparison: ['компарација', 'споредба', 'компарација сакам'],
      named_list: ['листа', 'листата', 'цени'],
      named_details: ['детали', 'деталите', 'прикажи детали'],
      named_last_one: ['последниот', 'последниот стан'],
      named_saw_one: ['тој што го видов'],
      named_this_one: ['овој', 'оваа', 'ова'],
      named_that_one: ['тој', 'таа', 'тоа'],
      named_both: ['двата', 'двете'],
    },
    latin: {
      accept_bare: ['sakam', 'da', 'moze', 'vo red'],
      named_rate: ['cena za m2', 'ceni po m2', 'cena po kvadrat', 'cenite po kvadrat', 'daj mi gi cenite po kvadrat', 'sakam gi cenite po m2'],
      named_comparison: ['komparacija', 'sporedba', 'komparacija sakam'],
      named_list: ['lista', 'listata'],
      named_details: ['detali', 'detalite', 'prikazi detali'],
      named_last_one: ['posledniot', 'posledniot stan'],
      named_saw_one: ['toj sto go vidov'],
      named_this_one: ['ovoj', 'ovaa', 'ova'],
      named_that_one: ['toj', 'taa', 'toa'],
      named_both: ['dvata', 'dvete'],
    },
    english: {
      accept_bare: ['yes', 'ok', 'please', 'sure', 'go ahead'],
      named_rate: ['price per m2', 'price per square metre', 'price per m²', 'give me the prices per square metre'],
      named_comparison: ['comparison', 'compare them', 'comparison please'],
      named_list: ['list', 'the list'],
      named_details: ['details', 'the details', 'show details'],
      named_last_one: ['the last one', 'the last flat'],
      named_saw_one: ['the one i saw'],
      named_this_one: ['this one'],
      named_that_one: ['that one'],
      named_both: ['both'],
    },
  },
  colloquial: ['сакам', 'цена за м2', 'sakam', 'price per m2'],
  inflections: ['-от/-та/-то/-те', '-от/-иот/-ата'],
  combination_typos: true,
};

const REGION_FILTER_CLASS: ClassDef = {
  class: 'region-filter',
  file: 'data/lexicon-region-filter.json',
  structural_forms: ['around_region', 'on_street', 'region_around', 'near_region_or_street', 'street_or_street', 'reported_phrase'],
  lexical: {
    cyrillic: {
      around_region: ['околу Буњаковец', 'околу Рузвелтова'],
      on_street: ['на Рузвелтова', 'на Ленинова'],
      region_around: ['реонот околу Буњаковец', 'реонот околу Рузвелтова'],
      near_region_or_street: ['близу Буњаковец или Рузвелтова', 'околу Буњаковец или Рузвелтова'],
      street_or_street: ['на Рузвелтова или на Ленинова', 'на Рузвелтова или Ленинова'],
      reported_phrase: ['околу Буњаковец реонот ми е интересен или на Рузвелтова'],
    },
    latin: {
      around_region: ['okolu Bunjakovec', 'okolu Bunyakovets', 'okolu Ruzveltova', 'okolu Roosevelt'],
      on_street: ['na Ruzveltova', 'na Roosevelt', 'na Leninova'],
      region_around: ['reonot okolu Bunjakovec', 'reonot okolu Bunyakovets', 'reonot okolu Ruzveltova'],
      near_region_or_street: ['near Bunjakovec or Roosevelt', 'near Bunyakovets or Roosevelt', 'around Bunjakovec or Roosevelt', 'around Bunyakovets or Roosevelt'],
      street_or_street: ['na Ruzveltova ili na Leninova', 'na Ruzveltova ili Leninova'],
      reported_phrase: ['okolu Bunyakovets reonot mi e interesen ili na Ruzveltova', 'okolu Bunjakovec reonot mi e interesen ili na Ruzveltova'],
    },
    english: {
      around_region: ['around Bunjakovets', 'around Bunyakovets', 'around Roosevelt'],
      on_street: ['on Roosevelt', 'on Ruzveltova'],
      region_around: ['the region around Bunyakovets', 'the region around Bunjakovets', 'the region around Roosevelt'],
      near_region_or_street: ['near Bunyakovets or Roosevelt', 'near Bunjakovets or Roosevelt', 'around Bunyakovets or Roosevelt', 'near Roosevelt or Bunyakovets'],
      street_or_street: ['on Roosevelt or on Ruzveltova', 'on Roosevelt or Ruzveltova'],
      reported_phrase: ['around Bunyakovets region is interesting or on Roosevelt'],
    },
  },
  colloquial: ['околу Буњаковец', 'near Bunyakovets or Roosevelt'],
  inflections: [],
};

/** THE MISSING/TAKEN PROPERTY FOLLOW-UP CLASS (the operator's 2026-12-22
 *  brief). After Lina said EB 65 does not exist (or a rental is taken until
 *  a date), the client asks TWO families of follow-up: why is it gone / is
 *  it sold (answered with the sold-or-withdrawn sentence) and when is it
 *  free again (answered with the system release date). The forms are
 *  structural; the wording rotates through the script/language/typo fold, so
 *  every generated inflection reaches the same resolver. */
const UNAVAILABLE_FOLLOWUP_CLASS: ClassDef = {
  class: 'unavailable-followup',
  file: 'data/lexicon-unavailable-followup.json',
  structural_forms: ['missing_status_question', 'release_date_question'],
  lexical: {
    cyrillic: {
      missing_status_question: [
        'а што е со него', 'што е со него', 'а што е со неа', 'што е со неа',
        'што се случи со него', 'што се случи со неа',
        'дали е продаден', 'дали е продадена', 'дали е изнајмен', 'дали е изнајмена',
        'дали е издаден', 'дали е издадена', 'дали е тргнат', 'дали е тргната',
        'дали е повлечен', 'дали е повлечена', 'дали е активен', 'дали е активна',
        'го видов на оглас', 'ја видов на оглас', 'видов на оглас',
        'го видов на сајт', 'ја видов на сајтот', 'го видов на страната',
        'зошто го нема', 'зошто ја нема', 'зошто го нема на оглас',
        'дали уште е достапен', 'дали сè уште е достапен', 'дали е сè уште достапен',
      ],
      release_date_question: [
        'кога ќе биде слободен', 'кога ќе биде слободна',
        'кога ќе се ослободи', 'кога се ослободува', 'кога ќе се празни',
        'кога ќе биде достапен', 'кога ќе биде достапна',
        'од кој датум би бил слободен', 'од кој датум ќе биде слободен',
        'од кој датум е слободен', 'од кога е слободен', 'од кога ќе биде слободен',
        'кога повторно ќе биде достапен', 'кога излегува од оглас',
        'дали е слободен', 'дали е слободна', 'дали е достапен', 'дали е достапна',
      ],
    },
    latin: {
      missing_status_question: [
        'a sto e so nego', 'sto e so nego', 'a sto e so nea', 'sto e so nea',
        'sto se sluci so nego', 'sto se sluci so nea',
        'dali e prodaden', 'dali e prodadena', 'dali e iznajmen', 'dali e iznajmena',
        'dali e izdaden', 'dali e izdadena', 'dali e trgnat', 'dali e trgnata',
        'dali e povlecen', 'dali e povlecena', 'dali e aktiven', 'dali e aktivna',
        'go vidov na oglas', 'ja vidov na oglas', 'vidov na oglas',
        'go vidov na sajt', 'ja vidov na sajtot', 'go vidov na stranata',
        'zosto go nema', 'zosto ja nema', 'zosto go nema na oglas',
        'dali uste e dostapen', 'dali se uste e dostapen', 'dali e se uste dostapen',
      ],
      release_date_question: [
        'koga kje bide sloboden', 'koga kje bide slobodna',
        'koga kje se oslobodi', 'koga se oslobodova', 'koga kje se prazni',
        'koga kje bide dostapen', 'koga kje bide dostapna',
        'od koj datum bi bil sloboden', 'od koj datum kje bide sloboden',
        'od koj datum e sloboden', 'od koga e sloboden', 'od koga kje bide sloboden',
        'koga povtorno kje bide dostapen', 'koga izleguva od oglas',
        'dali e sloboden', 'dali e slobodna', 'dali e dostapen', 'dali e dostapna',
      ],
    },
    english: {
      missing_status_question: [
        'what about it', 'what about the flat', 'what happened to it',
        'is it sold', 'was it sold', 'is it rented', 'has it been rented',
        'is it withdrawn', 'is it still available', 'is it active', 'why is it gone',
        'i saw it on the listing', 'i saw it on the website', 'i saw it in the ad',
        'i saw it on your site',
      ],
      release_date_question: [
        'when will it be free', 'when will it be available again', 'when is it released',
        'when does it become available', 'from which date will it be available',
        'from what date will it be free', 'what date will it be free',
        'is it free', 'is it available', 'when is it free again',
      ],
    },
  },
  colloquial: ['а што е со него', 'дали е продаден', 'кога ќе биде слободен', 'is it sold', 'when will it be free'],
  inflections: ['-ен/-ена/-ено', '-ат/-ата', '-от/-та'],
};

/** CLASS O — SOLD OR WITHDRAWN: after the missing/taken notice (or when the
 *  chat/session/history/feed names the property), the client asks whether the
 *  property is sold/withdrawn/taken/available or when it is free again. The
 *  grammar folds the known «што»→«шро» typo through foldKnownTypos; the class
 *  table is generated from these forms and all typo dimensions. */
const SOLD_OR_WITHDRAWN_CLASS: ClassDef = {
  class: 'sold-or-withdrawn',
  file: 'data/lexicon-sold-or-withdrawn.json',
  structural_forms: ['status_question', 'release_date_question'],
  lexical: {
    cyrillic: {
      status_question: [
        'што е со него', 'што е со неа', 'што се случи со него', 'што се случи со неа',
        'што е со него . продаден или ?',
        'продаден или', 'продаден или тргнат', 'продаден или тргнат по барање на сопственикот',
        'дали е продаден', 'дали е продадена', 'дали е изнајмен', 'дали е изнајмена',
        'дали е издаден', 'дали е издадена', 'дали е тргнат', 'дали е тргната',
        'дали е повлечен', 'дали е повлечена', 'дали е активен', 'дали е активна',
        'дали е достапен', 'дали е достапна', 'дали е резервиран', 'дали е резервирана',
        'уште е достапен', 'дали уште е достапен', 'дали сè уште е достапен',
        'зошто го нема', 'зошто ја нема', 'зошто го нема на оглас',
        'го видов на оглас', 'ја видов на оглас', 'видов на оглас',
        'го видов на сајт', 'ја видов на сајтот', 'го видов на страната',
        'каков е статусот', 'дали е слободен', 'дали е слободна', 'достапен ли е уште',
      ],
      release_date_question: [
        'кога ќе биде слободен', 'кога ќе биде слободна',
        'кога ќе се ослободи', 'кога се ослободува', 'кога ќе се празни',
        'кога ќе биде достапен', 'кога ќе биде достапна',
        'од кој датум би бил слободен', 'од кој датум ќе биде слободен',
        'од кој датум е слободен', 'од кога е слободен', 'од кога ќе биде слободен',
        'кога повторно ќе биде достапен', 'кога излегува од оглас',
      ],
    },
    latin: {
      status_question: [
        'sto e so nego', 'sto e so nea', 'sto se sluci so nego', 'sto se sluci so nea',
        'sto e so nego . prodaden ili ?', 'shto e so nego . prodaden ili ?',
        'prodaden ili', 'prodaden ili trgnat', 'prodaden ili trgnat po baranie na sopstvenikot',
        'dali e prodaden', 'dali e prodadena', 'dali e iznajmen', 'dali e iznajmena',
        'dali e izdaden', 'dali e izdadena', 'dali e trgnat', 'dali e trgnata',
        'dali e povlecen', 'dali e povlecena', 'dali e aktiven', 'dali e aktivna',
        'dali e dostapen', 'dali e dostapna', 'dali e rezerviran', 'dali e rezervirana',
        'uste e dostapen', 'dali uste e dostapen', 'dali se uste e dostapen',
        'zosto go nema', 'zosto ja nema', 'zosto go nema na oglas',
        'go vidov na oglas', 'ja vidov na oglas', 'vidov na oglas',
        'go vidov na sajt', 'ja vidov na sajtot', 'go vidov na stranata',
        'kakov e statusot', 'dali e sloboden', 'dali e slobodna', 'dostapen li e uste',
      ],
      release_date_question: [
        'koga kje bide sloboden', 'koga kje bide slobodna',
        'koga kje se oslobodi', 'koga se oslobodova', 'koga kje se prazni',
        'koga kje bide dostapen', 'koga kje bide dostapna',
        'od koj datum bi bil sloboden', 'od koj datum kje bide sloboden',
        'od koj datum e sloboden', 'od koga e sloboden', 'od koga kje bide sloboden',
        'koga povtorno kje bide dostapen', 'koga izleguva od oglas',
      ],
    },
    english: {
      status_question: [
        'what about it', 'what about the flat', 'what happened to it',
        'sold or', 'sold or withdrawn', "sold or withdrawn at owner's request", 'is it sold or withdrawn', 'still available',
        'is it sold', 'was it sold', 'is it rented', 'has it been rented',
        'is it withdrawn', 'is it taken', 'is it gone', 'is it still available',
        'is it available', 'is it active', 'is it reserved', 'why is it gone',
        'i saw it on the listing', 'i saw it on the website', 'i saw it in the ad',
        'i saw it on your site',
      ],
      release_date_question: [
        'when will it be free', 'when will it be available again', 'when is it released',
        'when does it become available', 'from which date will it be available',
        'from what date will it be free', 'what date will it be free',
        'is it free', 'when is it free again',
      ],
    },
  },
  colloquial: ['што е со него', 'продаден или', 'кога ќе биде слободен', 'is it sold', 'sold or'],
  inflections: ['-ен/-ена/-ено', '-ат/-ата', '-от/-та'],
  combination_typos: true,
};

/** CLASS P — NAMED ENTITY INCLUDED: a property named by bare EB, marker,
 *  definite/ordinal, pair, deictic-seen, correction-reminder or pronoun+EB is
 *  resolved into the full set the handler acts on in every state (including
 *  closing). The grammar is the structural reference table; the resolver
 *  reads arbitrary EB numbers through the same fold. */
const NAMED_ENTITY_CLASS: ClassDef = {
  class: 'named-entity',
  file: 'data/lexicon-named-entity.json',
  structural_forms: [
    'bare_eb', 'eb_marker', 'definite_eb', 'pair_eb', 'deictic_seen',
    'correction_reminder', 'pronoun_plus_eb',
  ],
  lexical: {
    cyrillic: {
      bare_eb: ['91'],
      eb_marker: [
        'евидентен број 91', 'евидентен бр. 91', 'ев 91', 'еб 91', 'број 91',
      ],
      definite_eb: ['91-от', '91-та', '91-тиот', 'тој 91', 'таа 91'],
      pair_eb: ['91 и 66', '65 и 91', '66 и 91', '91, 66'],
      deictic_seen: [
        'тој што го видов', 'онаа што ја видов', 'таа што ја видов', 'станов што го видов',
      ],
      correction_reminder: [
        '91 не е земен во предвид', '91 не е земена предвид', 'не си го зела 91 предвид',
        'не е земен 91 во предвид',
      ],
      pronoun_plus_eb: [
        'па види да за него и за 91', 'за него и за 91', 'него и 91', 'за неа и за 91',
      ],
    },
    latin: {
      bare_eb: ['91'],
      eb_marker: [
        'evidenten broj 91', 'evidenten br 91', 'ev 91', 'eb 91', 'eb broj 91',
        'broj 91', 'sifra 91',
      ],
      definite_eb: ['91-ot', '91-ta', 'toj 91', 'taa 91'],
      pair_eb: ['91 i 66', '65 i 91', '66 i 91', '91, 66'],
      deictic_seen: [
        'toj sto go vidov', 'onaa sto ja vidov', 'taa sto ja vidov', 'stanot sto go vidov',
      ],
      correction_reminder: [
        '91 ne e zemen vo predvid', '91 ne e zemena predvid', 'ne si go zela 91 predvid',
        'ne e zemen 91 vo predvid',
      ],
      pronoun_plus_eb: [
        'pa vidi da za nego i za 91', 'za nego i za 91', 'nego i 91', 'za nea i za 91',
      ],
    },
    english: {
      bare_eb: ['91'],
      eb_marker: ['EB 91', 'eb 91', 'number 91', 'listing 91', 'unit 91', 'property 91'],
      definite_eb: ['the 91', 'the one 91', 'that 91', 'flat 91'],
      pair_eb: ['91 and 66', '65 and 91', '66 and 91', '91 & 66'],
      deictic_seen: ['the one I saw', 'the one i saw', 'the flat I saw', 'that one I saw'],
      correction_reminder: [
        '91 not taken in consideration', '91 is not taken in consideration',
        "91 wasn't taken into consideration", 'you did not take 91 into consideration',
      ],
      pronoun_plus_eb: ['for it and 91', 'it and 91'],
    },
  },
  colloquial: ['91', 'EB 91', 'the one I saw', 'за него и за 91', 'за него и за 91'],
  inflections: ['-от/-та/-тиот', '-ot/-ta'],
  combination_typos: true,
};

/** CLASS H — the land-plot request on the discovery path (operator brief
 *  2026-12-22, [17:44] capture: «ПЛАЦ САКАМ ДАА КУПАМ ВО ЦЕНТАР» → price ask →
 *  no area ask → immediate no-match). The lexicon carries the request and the
 *  price-answer shapes; the handler/discovery contract is that a плац asks
 *  sqm (area) beside the price, never only the cap. */
const PLATZ_AREA_CLASS: ClassDef = {
  class: 'platz-area',
  file: 'data/lexicon-platz-area.json',
  structural_forms: ['plac_request', 'plac_price_given'],
  lexical: {
    cyrillic: {
      plac_request: [
        'плац сакам да купам во центар', 'плац сакам да купам',
        'сакам да купам плац во центар', 'сакам да купам плац',
        'барам плац за купување во центар', 'треба ми плац во центар',
        'ми треба плац за купување', 'купете ми плац во центар',
        'ми треба плац во центар за купување', 'плац во центар барам да купувам',
        'во центар сакам да купувам плац',
      ],
      plac_price_given: ['до 500000', 'до 500.000 евра', 'буџет до 500000', 'до 300000 евра'],
    },
    latin: {
      plac_request: [
        'plac sakam da kupam vo centar', 'plac sakam da kupam',
        'sakam da kupam plac vo centar', 'baram plac za kupuvanje vo centar',
        'treba mi plac vo centar', 'mi treba plac za kupuvanje',
        'mi treba plac vo centar za kupuvanje', 'plac vo centar baram da kupuvam',
        'vo centar sakam da kupuvam plac',
      ],
      plac_price_given: ['do 500000', 'do 500.000 evra', 'budzet do 500000', 'do 300000 evra'],
    },
    english: {
      plac_request: [
        'i want to buy a plot in centar', 'i want to buy a land plot',
        'looking for a plot in centar', 'looking for a land plot for sale in centar',
        'i need a plot in centar', 'i need a plot for sale', 'i need a plot in centar to buy',
      ],
      plac_price_given: ['up to 500000', 'budget up to 500000', 'up to 500,000 euros'],
    },
  },
  colloquial: ['плац сакам да купам', 'до 500000'],
  inflections: ['-от/-та/-и'],
};

/** CLASS I — the «две спални» typo and the told-you correction (operator
 *  2026-12-22, [17:34] capture: «ДБЕ СПАЛНИ» / «ДБЕ СПАЛНИ ТИ КАЖАВ»).
 *  A slip in a numeral word is a typo, not a new criterion; the correction
 *  turn carries the criterion it repeats, so the answer applies it and never
 *  re-asks it. */
const DBE_TOLD_YOU_CLASS: ClassDef = {
  class: 'dbe-told-you',
  file: 'data/lexicon-dbe-told-you.json',
  structural_forms: ['dbe_bedrooms', 'dbe_told_you'],
  lexical: {
    cyrillic: {
      dbe_bedrooms: ['дбе спални', 'две спални', 'дбе спална', 'две спални соби', 'две соби'],
      dbe_told_you: [
        'дбе спални ти кажав', 'дбе спални ти реков', 'две спални ти кажав',
        'две спални веќе ти реков', 'две спални ти напишав',
        'две спални веќе ти кажав', 'две спални соби ти реков',
      ],
    },
    latin: {
      dbe_bedrooms: ['dbe spalni', 'dve spalni', 'dbe spalna', 'dve spalni sobi'],
      dbe_told_you: [
        'dbe spalni ti kazav', 'dbe spalni ti rekov', 'dve spalni ti kazav',
        'dve spalni vekje ti rekov', 'dve spalni ti napisav',
        'dve spalni vekje ti kazav', 'dve spalni sobi ti rekov',
      ],
    },
    english: {
      dbe_bedrooms: ['2 bedrooms', 'two bedrooms'],
      dbe_told_you: ['i told you 2 bedrooms', 'i already told you two bedrooms', 'two bedrooms i told you'],
    },
  },
  colloquial: ['две спални', 'две спални ти кажав'],
  inflections: ['-а/-и'],
};

/** CLASS J — a house search anchored on a place (the place ring). The ring
 *  and every fallback tier must keep the category: a house search is never
 *  answered with an apartment because it stood closer to the place. */
const PLACE_RING_HOUSE_CLASS: ClassDef = {
  class: 'place-ring-house',
  file: 'data/lexicon-place-ring-house.json',
  structural_forms: ['house_near_place', 'house_area_search'],
  lexical: {
    cyrillic: {
      house_near_place: [
        'сакам да купам куќа во близина на влае', 'куќа во близина на влае',
        'барам куќа во близина на влае', 'куќа близу влае', 'сакам куќа накај влае',
        'во близина на влае сакам да купам куќа', 'близу влае барам куќа',
      ],
      house_area_search: [
        'куќа сакам да купам во влае', 'сакам да купам куќа во влае',
        'куќа во влае', 'барам куќа во влае', 'куќа накај влае', 'во влае сакам куќа',
      ],
    },
    latin: {
      house_near_place: [
        'sakam da kupam kukja vo blizina na vlae', 'kukja vo blizina na vlae',
        'baram kukja vo blizina na vlae', 'kukja blizu vlae', 'sakam kukja nakaj vlae',
        'vo blizina na vlae sakam da kupam kukja', 'blizu vlae baram kukja',
      ],
      house_area_search: [
        'kukja sakam da kupam vo vlae', 'sakam da kupam kukja vo vlae',
        'kukja vo vlae', 'baram kukja vo vlae', 'kukja nakaj vlae', 'vo vlae sakam kukja',
      ],
    },
    english: {
      house_near_place: [
        'i want to buy a house near vlae', 'house near vlae', 'house close to vlae',
        'looking for a house near vlae', 'a house near vlae i want to buy',
      ],
      house_area_search: [
        'i want to buy a house in vlae', 'house for sale in vlae',
        'house in vlae', 'looking for a house in vlae',
      ],
    },
  },
  colloquial: ['куќа во близина на влае', 'куќа во влае'],
  inflections: ['-а/-и/-ата'],
};

/** CLASS K — the neighborhood list question («во која населба имате куќи на
 *  продажба»): an inventory answer grouped by neighborhood with count and price
 *  range per neighborhood, never one pair and never a location ask. */
const WHICH_NEIGHBORHOOD_CLASS: ClassDef = {
  class: 'which-neighborhood',
  file: 'data/lexicon-which-neighborhood.json',
  structural_forms: ['which_neighborhood_has', 'which_areas_have_type'],
  lexical: {
    cyrillic: {
      which_neighborhood_has: [
        'во која населба имате добри куќи на продажба',
        'во која населба имате куќи на продажба',
        'во која населба има куќи на продажба',
        'во која населба имате куќи',
        'каде имате куќи на продажба', 'каде има куќи на продажба',
        'куќи на продажба во која населба имате',
      ],
      which_areas_have_type: [
        'во кои населби имате куќи на продажба',
        'во кои населби има куќи на продажба',
        'во кои населби имате куќи', 'во кои населби има куќи',
        'во кои населби има куќи за продажба',
      ],
    },
    latin: {
      which_neighborhood_has: [
        'vo koja naselba imate dobri kukji na prodazba',
        'vo koja naselba imate kukji na prodazba',
        'vo koja naselba ima kukji na prodazba',
        'vo koja naselba imate kukji', 'kade imate kukji na prodazba',
        'kukji na prodazba vo koja naselba imate',
      ],
      which_areas_have_type: [
        'vo koi naselbi imate kukji na prodazba', 'vo koi naselbi ima kukji na prodazba',
        'vo koi naselbi imate kukji', 'vo koi naselbi ima kukji za prodazba',
      ],
    },
    english: {
      which_neighborhood_has: [
        'which neighborhood has houses for sale', 'in which neighborhood do you have houses for sale',
        'where do you have houses for sale', 'which neighborhood has houses',
        'houses for sale in which neighborhood do you have',
      ],
      which_areas_have_type: [
        'which neighborhoods have houses for sale', 'in which neighborhoods do you have houses for sale',
        'where do you have houses', 'houses for sale in which neighborhoods do you have',
      ],
    },
  },
  colloquial: ['во која населба имате куќи на продажба', 'каде има куќи на продажба'],
  inflections: ['-а/-и/-ите'],
};

/** CLASS L — «во Визбегово имате нешто?»: a neighborhood-scoped stock probe.
 *  Named neighborhoods are searched with the current criteria; an empty result
 *  says so and offers the neighborhoods that DO hold matching stock. */
const NEIGHBORHOOD_SEARCH_CLASS: ClassDef = {
  class: 'neighborhood-search',
  file: 'data/lexicon-neighborhood-search.json',
  structural_forms: ['have_something_in_place', 'something_in_place'],
  lexical: {
    cyrillic: {
      have_something_in_place: [
        'во визбегово имате нешто', 'имате нешто во визбегово',
        'има ли нешто во визбегово', 'во визбегово има ли нешто',
        'нешто во визбегово имате', 'да не имате нешто во визбегово',
        'во визбегово има нешто',
      ],
      something_in_place: ['нешто во визбегово', 'нешто за визбегово', 'нешто има во визбегово'],
    },
    latin: {
      have_something_in_place: [
        'vo vizbegovo imate nesto', 'imate nesto vo vizbegovo',
        'ima li nesto vo vizbegovo', 'vo vizbegovo ima li nesto',
        'nesto vo vizbegovo imate', 'da ne imate nesto vo vizbegovo',
        'vo vizbegovo ima nesto',
      ],
      something_in_place: ['nesto vo vizbegovo', 'nesto za vizbegovo', 'nesto ima vo vizbegovo'],
    },
    english: {
      have_something_in_place: [
        'do you have something in vizbegovo', 'is there anything in vizbegovo',
        'do you have anything in vizbegovo',
      ],
      something_in_place: ['something in vizbegovo', 'anything in vizbegovo'],
    },
  },
  colloquial: ['во визбегово имате нешто', 'имате нешто во визбегово'],
  inflections: ['-а/-и'],
};

/** CLASS M — the price extension («поскапо», «поскапо ти реков»). The old
 *  cap becomes the floor, the ceiling is released, the named neighborhoods
 *  become the geography, and a told-you correction records the same extension
 *  without re-asking the cap the client just rejected. */
const MORE_EXPENSIVE_CLASS: ClassDef = {
  class: 'more-expensive',
  file: 'data/lexicon-more-expensive.json',
  structural_forms: ['more_expensive', 'more_expensive_with_places', 'more_expensive_told_you'],
  lexical: {
    cyrillic: {
      more_expensive: [
        'поскапо', 'нешто поскапо', 'може и поскапо', 'може поскапо',
        'сакам поскапо', 'дај нешто поскапо', 'поскапо нешто', 'поскапи опции',
      ],
      more_expensive_with_places: [
        'може и поскапо нешто во бутел или визбегово',
        'поскапо нешто во бутел', 'поскапо во визбегово',
        'поскапо нешто во бутел или влае',
        'во визбегово нешто поскапо', 'во бутел нешто поскапо',
        'нешто поскапо во бутел', 'поскапо во бутел или визбегово може',
      ],
      more_expensive_told_you: [
        'поскапо ти реков', 'поскапо ти кажав', 'веќе ти реков поскапо',
        'поскапо ти напишав', 'поскапо реков',
      ],
    },
    latin: {
      more_expensive: [
        'poskapo', 'nesto poskapo', 'moze i poskapo', 'moze poskapo',
        'sakam poskapo', 'daj nesto poskapo', 'poskapo nesto',
      ],
      more_expensive_with_places: [
        'moze i poskapo nesto vo butel ili vizbegovo',
        'poskapo nesto vo butel', 'poskapo vo vizbegovo',
        'poskapo nesto vo butel ili vlae',
        'vo vizbegovo nesto poskapo', 'vo butel nesto poskapo',
        'nesto poskapo vo butel', 'poskapo vo butel ili vizbegovo moze',
      ],
      more_expensive_told_you: [
        'poskapo ti rekov', 'poskapo ti kazav', 'vekje ti rekov poskapo',
        'poskapo ti napisav',
      ],
    },
    english: {
      more_expensive: [
        'more expensive', 'something more expensive', 'can it be more expensive',
        'more expensive please', 'something pricier',
      ],
      more_expensive_with_places: [
        'something more expensive in butel or vizbegovo',
        'something pricier in butel or vizbegovo',
        'something more expensive in butel', 'i want something more expensive in butel',
      ],
      more_expensive_told_you: [
        'i told you more expensive', 'more expensive i told you',
        'i already said more expensive',
      ],
    },
  },
  colloquial: ['поскапо', 'поскапо ти реков'],
  inflections: ['-о/-и'],
};

/** CLASS P — FIND THE PROPERTY HELPFUL (the 10:20–10:45 capture): a client
 *  refers to a specific property already seen (region + type/rooms + sale
 *  status + forgotten reference number). The reply enters the helpful
 *  protocol: searches the feed and serves the row, never buy/rent or budget
 *  discovery. */
const FIND_THE_PROPERTY_HELPFUL_CLASS: ClassDef = {
  class: 'find-the-property-helpful',
  file: 'data/lexicon-find-the-property-helpful.json',
  structural_forms: [
    'named_property_area', 'forgot_number', 'sale_status_this',
    'seen_property_area', 'type_area_ref', 'one_in_area',
  ],
  lexical: {
    cyrillic: {
      named_property_area: [
        'имавте еден трособен стан во маџар маало',
        'имавте еден трисобен стан во маџар маало',
        'имавте еден двособен стан во маџар маало',
        'имавте трособен стан во маџар маало',
        'во маџар маало имавте еден трособен стан',
        'во маџар маало имавте трособен стан',
        'трособен стан во маџар маало имавте',
      ],
      forgot_number: [
        'евидентниот број не го запишав',
        'не го запишав евидентниот број',
        'евидентниот број не ми е запишан',
        'не ми е запишан евидентниот број',
      ],
      sale_status_this: [
        'за продажба беше овој',
        'за продажба беше',
        'беше за продажба',
        'овој беше за продажба',
      ],
      seen_property_area: [
        'станот што го видов во маџар маало',
        'трисобниот стан што го видов во маџар маало',
        'станот во маџар маало што го видов',
        'го видов станот во маџар маало',
        'во маџар маало го видов станот',
        'станот во маџар маало го видов',
      ],
      type_area_ref: [
        'станот во маџар маало',
        'трисобниот стан во маџар маало',
        'трособниот стан во маџар маало',
        'двособниот стан во маџар маало',
        'еден трособен стан во маџар маало',
        'трособен стан во маџар маало',
      ],
      one_in_area: [
        'тој во маџар маало',
        'оној во маџар маало',
        'едниот во маџар маало',
      ],
    },
    latin: {
      named_property_area: [
        'imavte eden trosoben stan vo Madzhar Maalo',
        'imavte eden trisoben stan vo Madzhar Maalo',
        'imavte eden dvosoben stan vo Madzhar Maalo',
        'imavte trosoben stan vo Madzhar Maalo',
        'vo Madzhar Maalo imavte eden trosoben stan',
        'vo Madzhar Maalo imavte trosoben stan',
        'trosoben stan vo Madzhar Maalo imavte',
      ],
      forgot_number: [
        'evidentskiot broj ne go zapisav',
        'ne go zapisav evidentskiot broj',
        'evidentskiot broj ne mi e zapisan',
        'ne mi e zapisan evidentskiot broj',
      ],
      sale_status_this: [
        'za prodazba bese ovoj',
        'za prodazba bese',
        'bese za prodazba',
        'ovoj bese za prodazba',
      ],
      seen_property_area: [
        'stanot sto go vidov vo Madzhar Maalo',
        'trosobniot stan sto go vidov vo Madzhar Maalo',
        'stanot vo Madzhar Maalo sto go vidov',
        'go vidov stanot vo Madzhar Maalo',
        'vo Madzhar Maalo go vidov stanot',
        'stanot vo Madzhar Maalo go vidov',
      ],
      type_area_ref: [
        'stanot vo Madzhar Maalo',
        'trosobniot stan vo Madzhar Maalo',
        'trisobniot stan vo Madzhar Maalo',
        'dvosobniot stan vo Madzhar Maalo',
        'eden trosoben stan vo Madzhar Maalo',
        'trosoben stan vo Madzhar Maalo',
      ],
      one_in_area: [
        'toj vo Madzhar Maalo',
        'onoj vo Madzhar Maalo',
        'edniot vo Madzhar Maalo',
      ],
    },
    english: {
      named_property_area: [
        'you had a three-bedroom flat in Madzhar Maalo',
        'you had a three-bedroom apartment in Madzhar Maalo',
        'you had a two-bedroom flat in Madzhar Maalo',
        'you had a three-bedroom flat in Madjar Maalo',
        'in Madzhar Maalo you had a three-bedroom flat',
      ],
      forgot_number: [
        'i did not write down the reference number',
        'i did not write the reference number down',
        'the reference number i did not write down',
        'i forgot the reference number',
      ],
      sale_status_this: [
        'it was for sale',
        'this one was for sale',
        'it was for sale, this one',
        'that one was for sale',
      ],
      seen_property_area: [
        'the flat i saw in Madzhar Maalo',
        'the flat that i saw in Madzhar Maalo',
        'the three-bedroom flat i saw in Madzhar Maalo',
        'the flat in Madzhar Maalo that i saw',
        'i saw the flat in Madzhar Maalo',
      ],
      type_area_ref: [
        'the flat in Madzhar Maalo',
        'the three-bedroom flat in Madzhar Maalo',
        'the two-bedroom flat in Madzhar Maalo',
        'a three-bedroom flat in Madzhar Maalo',
      ],
      one_in_area: [
        'the one in Madzhar Maalo',
        'that one in Madzhar Maalo',
      ],
    },
  },
  colloquial: ['имавте еден трособен стан во маџар маало', 'you had a three-bedroom flat in Madzhar Maalo'],
  inflections: ['-от/-ата/-иот', 'стан/станот/станoви'],
};

/** CLASS Q — PRICES NOT SET BY THE AGENCY (the 10:45 capture): «СКАПИ СЕ
 *  ЦЕНИВЕ» and its families are evaluations of the owner-set prices, not the
 *  exhausted-options reply. The reply states that the agency does not form
 *  property prices; owners do. */
const PRICES_NOT_SET_BY_AGENCY_CLASS: ClassDef = {
  class: 'prices-not-set-by-agency',
  file: 'data/lexicon-prices-not-set-by-agency.json',
  structural_forms: [
    'plural_prices_expensive', 'singular_price_expensive', 'bare_expensive',
    'english_prices_expensive', 'english_bare_expensive',
  ],
  lexical: {
    cyrillic: {
      plural_prices_expensive: ['скапи се цениве', 'цените се скапи', 'цените се многу скапи', 'многу скапи цени'],
      singular_price_expensive: ['цената е скапа', 'цената е многу скапа', 'скапа е цената'],
      bare_expensive: ['скапо е', 'скапи'],
    },
    latin: {
      plural_prices_expensive: ['skapi se cenive', 'cenite se skapi', 'cenite se mnogu skapi', 'mnogu skapi ceni'],
      singular_price_expensive: ['cenata e skapa', 'cenata e mnogu skapa', 'skapa e cenata'],
      bare_expensive: ['skapo e', 'skapi'],
    },
    english: {
      english_prices_expensive: [
        'the prices are expensive',
        'the price is high',
        'the price is expensive',
        'the prices are high',
        'the prices are too high',
        'prices are high',
        'the price is too high',
      ],
      english_bare_expensive: ['too expensive', 'expensive'],
    },
  },
  colloquial: ['скапи се цениве', 'the prices are expensive'],
  inflections: ['-и/-а/-ата'],
};

/** CLASS R — THE INTERRUPTED SERVE (the 15:29 capture): the client interrupts
 *  the current serve (the next-two pair / promised remainder / offer) with a
 *  new reference — a specific property, a new criterion or a new question —
 *  or resumes the paused serve later with a resume command. The grammar is the
 *  structural form family; the resolver pauses the active serve, records the
 *  served/leftover/remaining sets, answers the new reference first in helpful
 *  mode and re-enters the recorded serve on a resume command. */
const INTERRUPTED_SERVE_CLASS: ClassDef = {
  class: 'interrupted-serve',
  file: 'data/lexicon-interrupted-serve.json',
  structural_forms: [
    'property_ref_rooms_area', 'property_ref_area_rooms', 'property_ref_area', 'property_ref_seen',
    'property_ref_rooms', 'property_ref_eb', 'property_ref_feature',
    'new_criterion_area', 'new_criterion_cheaper', 'new_criterion_feature',
    'new_question_price', 'new_question_availability', 'new_question_per_m2',
    'resume_continue', 'resume_next_two', 'resume_rest',
    'resume_back_to_list', 'resume_others',
  ],
  lexical: {
    cyrillic: {
      property_ref_rooms_area: [
        'имавте еден стан со две спални во маџар маало',
      ],
      property_ref_area_rooms: [
        'имавте еден стан во маџар маало со две спални',
      ],
      property_ref_area: ['станот во маџар маало'],
      property_ref_seen: ['станот што го видов во маџар маало'],
      property_ref_rooms: ['станот со две спални во маџар маало', 'две спални во маџар маало'],
      property_ref_eb: ['евидентен број 91'],
      property_ref_feature: ['оној со паркинг', 'станот со паркинг'],
      new_criterion_area: ['во аеродром'],
      new_criterion_cheaper: ['поевтино'],
      new_criterion_feature: ['со паркинг'],
      new_question_price: ['колку чини станот во маџар маало', 'колку чини евидентен број 91'],
      new_question_availability: ['дали е достапен', 'дали е станот во маџар маало достапен', 'дали е достапен евидентен број 91'],
      new_question_per_m2: ['цена по квадрат', 'колку е цената по м²', 'цена за м²'],
      resume_continue: ['продолжи'],
      resume_next_two: ['следните две'],
      resume_rest: ['останатите'],
      resume_back_to_list: ['врати се на листата', 'назад кон листата'],
      resume_others: ['другите'],
    },
    latin: {
      property_ref_rooms_area: [
        'imavte eden stan so dve spalni vo Madzhar Maalo',
        'imavte eden stan so dve spalni vo Madjar Maalo',
      ],
      property_ref_area_rooms: [
        'imavte eden stan vo Madzhar Maalo so dve spalni',
        'imavte eden stan vo Madjar Maalo so dve spalni',
      ],
      property_ref_area: ['stanot vo Madzhar Maalo'],
      property_ref_seen: ['stanot sto go vidov vo Madzhar Maalo'],
      property_ref_rooms: ['stanot so dve spalni vo Madzhar Maalo', 'dve spalni vo Madzhar Maalo'],
      property_ref_eb: ['EB 91', 'evidenten broj 91'],
      property_ref_feature: ['onoj so parking', 'stanot so parking'],
      new_criterion_area: ['vo Aerodrom'],
      new_criterion_cheaper: ['poevtino'],
      new_criterion_feature: ['so parking'],
      new_question_price: ['kolku cini stanot vo Madzhar Maalo', 'kolku cini EB 91'],
      new_question_availability: ['dali e dostapen', 'dali e stanot vo Madzhar Maalo dostapen', 'dali e dostapen EB 91'],
      new_question_per_m2: ['cena po kvadrat', 'kolku e cenata po m2', 'cena za m2'],
      resume_continue: ['prodolzi'],
      resume_next_two: ['slednite dve'],
      resume_rest: ['ostanatite'],
      resume_back_to_list: ['vrati se na listata', 'nazad kon listata'],
      resume_others: ['drugite'],
    },
    english: {
      property_ref_rooms_area: [
        'you had a two-bedroom flat in Madzhar Maalo',
      ],
      property_ref_area_rooms: [
        'you had a flat in Madzhar Maalo with two bedrooms',
      ],
      property_ref_area: ['the flat in Madzhar Maalo'],
      property_ref_seen: ['the one I saw in Madzhar Maalo'],
      property_ref_rooms: ['the two-bedroom in Madzhar Maalo', 'the two-bedroom flat in Madzhar Maalo'],
      property_ref_eb: ['EB 91'],
      property_ref_feature: ['the one with the parking', 'the one with parking'],
      new_criterion_area: ['in Aerodrom'],
      new_criterion_cheaper: ['cheaper'],
      new_criterion_feature: ['with parking'],
      new_question_price: ['how much is the flat in Madzhar Maalo', 'how much is EB 91'],
      new_question_availability: ['is it available', 'is the flat in Madzhar Maalo available', 'is EB 91 available', 'is it still available'],
      new_question_per_m2: ['the price per m²', 'price per m2', 'what is the price per square meter'],
      resume_continue: ['continue', 'go on'],
      resume_next_two: ['the next two', 'next two'],
      resume_rest: ['the rest'],
      resume_back_to_list: ['go back to the list', 'back to the list'],
      resume_others: ['the others'],
    },
  },
  colloquial: ['имавте еден стан со две спални во маџар маало', 'IMAVTE EDEN STAN SO DVE SPALNI VO MADJAR MAALO', 'continue', 'продолжи'],
  inflections: ['-от/-та/-то', 'стан/станот/станови', '-ен/-на'],
  combination_typos: true,
};

/** CLASS N — the terminal echo (the reflected frame captured after
 *  inactivity). Echoes are the layout's own gutters or the chat-log header;
 *  the input layer ignores them silently and re-sends the client message, never
 *  repeating a warning. */
const TERMINAL_ECHO_CLASS: ClassDef = {
  class: 'terminal-echo',
  file: 'data/lexicon-terminal-echo.json',
  structural_forms: ['screen_echo_gutter', 'screen_echo_header'],
  lexical: {
    cyrillic: {
      screen_echo_gutter: [
        '│ [17:35] ЛИНА [без LLM]: Да, имаме делови простори во близина   │',
        '│ > Да    │', '│ [02:50] КЛИЕНТ: здраво   │',
      ],
      screen_echo_header: [
        '[17:35] ЛИНА [без LLM]: Да, имаме делови простори во близина',
        '[02:50] КЛИЕНТ: здраво',
      ],
    },
    latin: {
      screen_echo_gutter: [
        '│ [17:35] LINA [no LLM]: Da, imame delovni prostori vo blizina   │',
        '│ > Da    │', '│ [02:50] CLIENT: zdravo   │',
      ],
      screen_echo_header: [
        '[17:35] LINA [no LLM]: Da, imame delovni prostori vo blizina',
        '[02:50] CLIENT: zdravo',
      ],
    },
    english: {
      screen_echo_gutter: [
        '│ [17:35] LINA [no LLM]: Yes, we have properties nearby   │',
        '│ > Yes    │',
      ],
      screen_echo_header: [
        '[17:35] LINA [no LLM]: Yes, we have properties nearby',
        '[02:50] CLIENT: hello',
      ],
    },
  },
  colloquial: ['│ > Да    │'],
  inflections: [],
};

/** CLASS S — SPECIFIC PROPERTY INFO (the [13:42] capture): the client asks
 *  for information about a specific property named by type + area (often a
 *  definite adjective without the noun: «двособниот во Ѓорче»). The class
 *  resolves the feed row by region + type/bedrooms and serves THAT property,
 *  never the previous described pair or a nearest alternative. */
const SPECIFIC_PROPERTY_INFO_CLASS: ClassDef = {
  class: 'specific-property-info',
  file: 'data/lexicon-specific-property-info.json',
  structural_forms: [
    'info_ask_type_area', 'type_area_ref', 'flat_area_ref',
    'info_about_flat_area', 'what_about_type_area',
  ],
  lexical: {
    cyrillic: {
      info_ask_type_area: [
        'дај ми инфо за двособниот во ѓорче',
        'дај ми инфо за двособниот во ѓорче петров',
        'дај ми инфо за станот во ѓорче',
        'дај ми информации за двособниот во ѓорче',
        'инфо за двособниот во ѓорче',
        'информирај ме за двособниот во ѓорче',
      ],
      type_area_ref: [
        'двособниот во ѓорче',
        'двособниот во ѓорче петров',
        'двособниот стан во ѓорче',
        'двособниот стан во ѓорче петров',
      ],
      flat_area_ref: [
        'станот во ѓорче',
        'станот во ѓорче петров',
      ],
      info_about_flat_area: [
        'инфото за станот во ѓорче',
        'информациите за станот во ѓорче',
      ],
      what_about_type_area: [
        'што е со двособниот во ѓорче',
        'што со двособниот во ѓорче',
      ],
    },
    latin: {
      info_ask_type_area: [
        'daj mi info za dvosobniot vo Gjorche',
        'daj mi info za dvosobniot vo Gjorche Petrov',
        'daj mi info za dvosobniot vo Gjorce',
        'daj mi info za dvosobniot vo Gjorce Petrov',
        'daj mi info za stanot vo Gjorche',
        'daj mi informacii za dvosobniot vo Gjorche',
        'info za dvosobniot vo Gjorche',
      ],
      type_area_ref: [
        'dvosobniot vo Gjorche',
        'dvosobniot vo Gjorche Petrov',
        'dvosobniot vo Gjorce',
        'dvosobniot vo Gjorce Petrov',
        'dvosobniot stan vo Gjorche',
        'dvosobniot stan vo Gjorche Petrov',
      ],
      flat_area_ref: [
        'stanot vo Gjorche',
        'stanot vo Gjorche Petrov',
        'stanot vo Gjorce',
      ],
      info_about_flat_area: [
        'infoto za stanot vo Gjorche',
        'informaciite za stanot vo Gjorche',
      ],
      what_about_type_area: [
        'sto e so dvosobniot vo Gjorche',
        'sto so dvosobniot vo Gjorche',
      ],
    },
    english: {
      info_ask_type_area: [
        'give me info about the two-bedroom flat in Gjorche',
        'give me info about the two-bedroom flat in Gjorche Petrov',
        'give me information about the two-bedroom flat in Gjorche',
        'info about the two-bedroom flat in Gjorche',
        'show me info about the two-bedroom flat in Gjorche',
      ],
      type_area_ref: [
        'the two-bedroom flat in Gjorche',
        'the two-bedroom flat in Gjorche Petrov',
        'the flat with two bedrooms in Gjorche',
      ],
      flat_area_ref: [
        'the flat in Gjorche',
        'the flat in Gjorche Petrov',
        'the apartment in Gjorche',
      ],
      info_about_flat_area: [
        'the info about the flat in Gjorche',
        'the information about the flat in Gjorche',
        'info about the flat in Gjorche Petrov',
      ],
      what_about_type_area: [
        'what about the two-bedroom flat in Gjorche',
        'what about the two-bedroom flat in Gjorche Petrov',
        'what about the flat in Gjorche',
      ],
    },
  },
  colloquial: ['двособниот во ѓорче', 'the two-bedroom flat in Gjorche'],
  inflections: ['-от/-иот/-ата', 'двособен/двособниот'],
};

/** CLASS fee-resistance: fee objections, refusals, charge accusations and
 *  practice disapproval (the visit-fee rungs). The lexicon/typo table is
 *  generated from this grammar. */
export const FEE_RESISTANCE_CLASS: ClassDef = {
  "class": "fee-resistance",
  "file": "data/lexicon-fee-resistance.json",
  "structural_forms": [
    "charge_money_viewing",
    "charge_accusation",
    "charge_question",
    "trailing_why_accusation",
    "refusal_viewing",
    "universal_claim",
    "value_complaint",
    "practice_disapproval",
    "practice_disbelief",
    "negated_evaluation",
    "hesitation",
    "rhetorical_challenge",
    "fee_existence_refusal"
  ],
  "lexical": {
    "cyrillic": {
      "charge_money_viewing": [
        "аман бе , сега пари и за разгледување",
        "пари за разгледување",
        "пари за гледање",
        "пари за отворање стан"
      ],
      "charge_accusation": [
        "пари за разгледување барате",
        "земате пари за разгледување",
        "наплаќате за разгледување"
      ],
      "charge_question": [
        "наплатувате",
        "наплаќате",
        "дали наплаќате"
      ],
      "trailing_why_accusation": [
        "пари за разгледување земате зошто",
        "пари за разгледување барате зошто"
      ],
      "refusal_viewing": [
        "не сакам да платам за разгледување",
        "не платам за разгледување",
        "не прифаќам надомест за разгледување"
      ],
      "universal_claim": [
        "никој не наплатува за разгледување",
        "само вие земате пари за разгледување",
        "сите други не наплатуваат за разгледување"
      ],
      "value_complaint": [
        "300 денари за разгледување е скапо",
        "многу е скапо за разгледување",
        "превисоко е за разгледување"
      ],
      "practice_disapproval": [
        "не ми се допаѓа ваков принцип на работа",
        "не ми се допаѓа вашиот пристап",
        "не ми е ок оваа политика"
      ],
      "practice_disbelief": [
        "па ова е невидено до сега",
        "ова е невидено до сега",
        "ова е нечуено до сега",
        "ова не е видено до сега",
        "ова не е слушнато никогаш",
        "не сум видел вакво нешто до сега",
        "не сум чул вакво нешто досега",
        "не сме виделе вакво нешто",
        "вакво нешто не се гледа"
      ],
      "negated_evaluation": [
        "ова не ви е добро уопште",
        "ова не е добро",
        "не е добро",
        "не е во ред",
        "ова не е ок",
        "не е нормално",
        "не е фер",
        "не е прифатливо",
        "не е логично",
        "не е тоа тоа",
        "не чини",
        "не вреди"
      ],
      "hesitation": [
        "не знам",
        "се мислам",
        "не сум сигурен"
      ],
      "rhetorical_challenge": [
        "каде се видело пари за разгледување",
        "од каде пари за разгледување",
        "каде пишува дека се плаќа за разгледување"
      ],
      "fee_existence_refusal": [
        "не треба такса за разгледување",
        "нема пари за разгледување",
        "нема наплата за разгледување"
      ]
    },
    "latin": {
      "charge_money_viewing": [
        "aman be , sega pari i za razgleduvanje",
        "pari za razgleduvanje",
        "pari za gledanje",
        "pari za otvaranje stan"
      ],
      "charge_accusation": [
        "pari za razgleduvanje barate",
        "zemate pari za razgleduvanje",
        "naplakjate za razgleduvanje"
      ],
      "charge_question": [
        "naplatuvate",
        "naplakjate",
        "dali naplakjate"
      ],
      "trailing_why_accusation": [
        "pari za razgleduvanje zemate zosto",
        "pari za razgleduvanje barate zosto"
      ],
      "refusal_viewing": [
        "ne sakam da platam za razgleduvanje",
        "ne platam za razgleduvanje",
        "ne prifakjam nadomest za razgleduvanje"
      ],
      "universal_claim": [
        "nikoj ne naplatuva za razgleduvanje",
        "samo vie zemate pari za razgleduvanje",
        "site drugi ne naplatuvaat za razgleduvanje"
      ],
      "value_complaint": [
        "300 denari za razgleduvanje e skapo",
        "mnogu e skapo za razgleduvanje",
        "previsoko e za razgleduvanje"
      ],
      "practice_disapproval": [
        "ne mi se dopagja vakov princip na rabota",
        "ne mi se dopagja vasiot pristap",
        "ne mi e ok ovaa politika"
      ],
      "practice_disbelief": [
        "pa ova e nevideno do sega",
        "ova e nevideno do sega",
        "ova e nechueno do sega",
        "ova ne e videno do sega",
        "ova ne e slushato nikogas",
        "ne sum videl vakvo neshto do sega",
        "ne sum chul vakvo neshto dosega",
        "ne sme videle vakvo neshto",
        "vakvo neshto ne se gleda"
      ],
      "negated_evaluation": [
        "ne , ova ne vi e dobro uopste",
        "ova ne e dobro",
        "ne e dobro",
        "ne e vo red",
        "ova ne e ok",
        "ne e normalno",
        "ne e fer",
        "ne e prifatlivo",
        "ne e logicno",
        "ne e toa toa",
        "ne cini",
        "ne vredi"
      ],
      "hesitation": [
        "ne znam",
        "se mislam",
        "ne sum siguren"
      ],
      "rhetorical_challenge": [
        "kade se videlo pari za razgleduvanje",
        "od kade pari za razgleduvanje",
        "kade pisuva deka se plakja za razgleduvanje"
      ],
      "fee_existence_refusal": [
        "ne treba taksa za razgleduvanje",
        "nema pari za razgleduvanje",
        "nema naplata za razgleduvanje"
      ]
    },
    "english": {
      "charge_money_viewing": [
        "money for viewing",
        "money for the viewing",
        "money for visit"
      ],
      "charge_accusation": [
        "you charge money for viewing",
        "you charge for the viewing",
        "you ask money for viewing"
      ],
      "charge_question": [
        "do you charge",
        "do you charge a fee",
        "are you charging"
      ],
      "trailing_why_accusation": [
        "you charge money for viewing, why",
        "money for viewing, why"
      ],
      "refusal_viewing": [
        "i will not pay for the viewing",
        "i refuse to pay for the viewing",
        "i do not want to pay for the viewing"
      ],
      "universal_claim": [
        "nobody charges for viewing",
        "other agencies do not charge for viewing",
        "only you charge for viewing"
      ],
      "value_complaint": [
        "the viewing fee is too expensive",
        "the viewing fee is too high",
        "500 denars for viewing is too much"
      ],
      "practice_disapproval": [
        "i do not like this policy",
        "i do not like your approach",
        "i don't like this practice"
      ],
      "practice_disbelief": [
        "this has never been seen before",
        "this is unheard of",
        "i have never seen such a thing",
        "never seen anything like this before",
        "i have never heard of this",
        "this is unseen"
      ],
      "negated_evaluation": [
        "no, this is not good for you at all",
        "this is not good",
        "this is not ok",
        "this is not okay",
        "this is not fine",
        "this is not acceptable",
        "this is not fair",
        "this is not normal",
        "i do not accept this",
        "i do not agree with this"
      ],
      "hesitation": [
        "i do not know",
        "i am not sure",
        "i need to think"
      ],
      "rhetorical_challenge": [
        "where did you see money for viewing",
        "where did you see a viewing fee",
        "where did you read about the viewing fee"
      ],
      "fee_existence_refusal": [
        "there should be no viewing fee",
        "you should not charge for viewing",
        "no fee for viewing"
      ]
    }
  },
  "colloquial": [
    "пари за разгледување",
    "pari za razgleduvanje",
    "money for viewing"
  ],
  "inflections": [
    "-а/-ата/-и/-ите"
  ]
};

/** CLASS availability-followup (the 2026-12-26 case 2 capture): the client
 *  follows up the availability ack with a verify/status/contact request. The
 *  standard visit protocol owns the answer: the visit fee is disclosed first,
 *  then the normal fee -> contact -> time -> owner-confirm flow runs. */
export const AVAILABILITY_FOLLOWUP_CLASS: ClassDef = {
  class: 'availability-followup',
  file: 'data/lexicon-availability-followup.json',
  structural_forms: [
    'verify_status',
    'verify_availability',
    'check_and_report',
    'see_whats_up',
    'contact_general',
    'contact_price',
    'contact_wait',
    'contact_imperative',
  ],
  lexical: {
    cyrillic: {
      verify_status: [
        'провери што е како е',
        'провери како е',
        'провери што се случува',
        'провери што има ново',
        'провери што е со тоа',
      ],
      verify_availability: [
        'провери достапност па кажи ми',
        'провери достапно ли е',
        'провери дали е достапен',
        'провери дали е достапна',
        'провери уште ли е достапен',
        'провери дали сè уште се продава',
        'провери дали е уште на продажба',
      ],
      check_and_report: [
        'провери молим те па кажи',
        'провери молким те па кажи',
        'провери го те молам па кажи ми',
        'провери и кажи ми',
        'провери па кажи ми',
        'провери го и извести ме',
        'провери и јави ми',
      ],
      see_whats_up: [
        'па види како стојат стварите па кажи ми',
        'види како стојат работите па кажи ми',
        'види што е со него па кажи ми',
        'види што е со неа па кажи ми',
        'види што е со нејзе',
        'да да , види што е со нејзе',
        'да да види што е со неа',
        'види што е како е',
      ],
      contact_general: [
        'контактирај го, прашај како стојат работите',
        'контактирај го сопственикот',
        'контактирај го сопственикот и прашај како стојат работите',
        'контактирај го и прашај како стојат работите',
        'прашај го сопственикот како стојат работите',
        'прашај како стојат работите',
        'прашај го како стојат работите',
        'прашај за него',
        'прашај го за него',
        'прашај за неа',
        'прашај го за неа',
      ],
      contact_price: [
        'контактирај го сопственикот, прашај за цената',
        'прашај го сопственикот за цената',
        'контактирај го и прашај за цената',
        'прашај за цената кај сопственикот',
        'прашај го сопственикот колку е цената',
      ],
      contact_wait: [
        'контактирај го и извести ме',
        'контактирај го сопственикот и извести ме',
        'прашај го и кажи ми',
        'прашај го сопственикот и кажи ми',
        'контактирај го па кажи ми',
        'контактирај го и јави ми',
      ],
      contact_imperative: [
        'контактирај го обавезно',
        'контактирај го веднаш',
        'контактирај го сопственикот веднаш',
        'контактирај го итно',
        'веднаш контактирај го сопственикот',
      ],
    },
    latin: {
      verify_status: [
        'proveri sto e kako e',
        'proveri kako e',
        'proveri sto se slucuva',
        'proveri sto ima novo',
        'proveri sto e so toa',
      ],
      verify_availability: [
        'proveri dostapnost pa kazi mi',
        'proveri dostapno li e',
        'proveri dali e dostapen',
        'proveri dali e dostapna',
        'proveri uste li e dostapen',
        'proveri dali se uste prodava',
        'proveri dali e uste na prodazba',
      ],
      check_and_report: [
        'proveri molim te pa kazi',
        'proveri molkim te pa kazi',
        'proveri go te molam pa kazi mi',
        'proveri i kazi mi',
        'proveri pa kazi mi',
        'proveri go i izvesti me',
        'proveri i javi mi',
      ],
      see_whats_up: [
        'pa vidi kako stojat stvarite pa kazi mi',
        'vidi kako stojat rabotite pa kazi mi',
        'vidi sto e so nego pa kazi mi',
        'vidi sto e so nea pa kazi mi',
        'vidi sto e so nejze',
        'da da, vidi sto e so nejze',
        'da da vidi sto e so nea',
        'vidi sto e kako e',
      ],
      contact_general: [
        'kontaktiraj go, prasaj kako stojat rabotite',
        'kontaktiraj go sopstvenikot',
        'kontaktiraj go sopstvenikot i prasaj kako stojat rabotite',
        'kontaktiraj go i prasaj kako stojat rabotite',
        'prasaj go sopstvenikot kako stojat rabotite',
        'prasaj kako stojat rabotite',
        'prasaj go kako stojat rabotite',
        'prasaj za nego',
        'prasaj go za nego',
        'prasaj za nea',
        'prasaj go za nea',
      ],
      contact_price: [
        'kontaktiraj go sopstvenikot, prasaj za cenata',
        'prasaj go sopstvenikot za cenata',
        'kontaktiraj go i prasaj za cenata',
        'prasaj za cenata kaj sopstvenikot',
        'prasaj go sopstvenikot kolku e cenata',
      ],
      contact_wait: [
        'kontaktiraj go i izvesti me',
        'kontaktiraj go sopstvenikot i izvesti me',
        'prasaj go i kazi mi',
        'prasaj go sopstvenikot i kazi mi',
        'kontaktiraj go pa kazi mi',
        'kontaktiraj go i javi mi',
      ],
      contact_imperative: [
        'kontaktiraj go obavezno',
        'kontaktiraj go vednas',
        'kontaktiraj go sopstvenikot vednas',
        'kontaktiraj go itno',
        'vednas kontaktiraj go sopstvenikot',
      ],
    },
    english: {
      verify_status: [
        'check what is going on',
        'check how it is',
        'check what is happening',
        'check what is new',
      ],
      verify_availability: [
        'check if it is still available',
        'check availability and tell me',
        'check if it is still for sale',
        'check whether it is still available',
      ],
      check_and_report: [
        'check please and tell me',
        'check it and tell me',
        'please check and tell me',
        'check and let me know',
      ],
      see_whats_up: [
        'see how things stand and tell me',
        'see what is up with it and tell me',
        'see what is going on with it',
        'yes yes, see what is up with it',
        'yes, check what is going on',
      ],
      contact_general: [
        'contact the owner and ask how things stand',
        'contact the owner',
        'ask the owner how things stand',
        'ask how things stand',
        'ask him about it',
        'ask about it',
      ],
      contact_price: [
        'contact the owner and ask about the price',
        'ask the owner about the price',
        'ask about the price',
        'contact him and ask for the price',
      ],
      contact_wait: [
        'contact him and let me know',
        'contact the owner and let me know',
        'ask him and tell me',
        'ask the owner and tell me',
      ],
      contact_imperative: [
        'contact him immediately',
        'contact him right away',
        'contact the owner right away',
        'contact him now',
      ],
    },
  },
  colloquial: ['провери што е како е', 'proveri sto e kako e', 'check what is up'],
  inflections: ['-и/-ете', 'провери/проверете'],
};

export const SINGLE_PROPERTY_VISIT_ASK_CLASS: ClassDef = {
  class: 'single-property-visit-ask',
  file: 'data/lexicon-single-property-visit-ask.json',
  structural_forms: [
    'eb_visit_time', 'eb_visit_seen',
    'the_eb_visit', 'the_one_eb_visit', 'the_one_i_saw_visit',
    'it_visit', 'this_one_visit', 'he_visit',
    'explicit_pair_visit',
  ],
  lexical: {
    cyrillic: {
      eb_visit_time: [
        'кога може да се посети 66',
        'кога ќе може да се посети 66',
        'кога може да се посетат 66',
        'кога може да се посети 82',
      ],
      eb_visit_seen: [
        'кога може да се види 66',
        'кога ќе може да се види 66',
        'кога може да се погледне 66',
      ],
      the_eb_visit: [
        'кога може да се посети 66-от',
        'кога може да се види 66-от',
        'кога може да се посети станот 66',
      ],
      the_one_eb_visit: [
        'кога може да се посети едниот 66',
        'кога може да се посети тој 66',
        'кога може да се посети оној 66',
      ],
      the_one_i_saw_visit: [
        'кога може да се посети тој што го видов',
        'кога може да се посети тоа што го видов',
        'кога може да се посети оној што го видов',
      ],
      it_visit: [
        'кога може да се посети тоа',
        'кога може да се посети него',
        'кога може да се види тоа',
      ],
      this_one_visit: [
        'кога може да се посети овој',
        'кога може да се посети оваа',
        'кога може да се посети ова',
      ],
      he_visit: [
        'кога може да се посети тој',
        'кога може да се посети него',
        'кога може да се посети станот',
      ],
      explicit_pair_visit: [
        'кога може да се посети 66 и 82',
        'кога може да се посети 66 и 82-от',
        'кога ќе може да се посетат 66 и 82',
        'кога може да се видат 66 и 82',
      ],
    },
    latin: {
      eb_visit_time: [
        'koga moze da se poseti 66',
        'koga kje moze da se poseti 66',
        'koga moze da se posetat 66',
        'koga moze da se poseti 82',
      ],
      eb_visit_seen: [
        'koga moze da se vidi 66',
        'koga kje moze da se vidi 66',
        'koga moze da se pogledne 66',
      ],
      the_eb_visit: [
        'koga moze da se poseti 66-ot',
        'koga moze da se vidi 66-ot',
        'koga moze da se poseti stanot 66',
      ],
      the_one_eb_visit: [
        'koga moze da se poseti edniot 66',
        'koga moze da se poseti toj 66',
        'koga moze da se poseti onoj 66',
      ],
      the_one_i_saw_visit: [
        'koga moze da se poseti toj sto go vidov',
        'koga moze da se poseti toa sto go vidov',
        'koga moze da se poseti onoj sto go vidov',
      ],
      it_visit: [
        'koga moze da se poseti toa',
        'koga moze da se poseti nego',
        'koga moze da se vidi toa',
      ],
      this_one_visit: [
        'koga moze da se poseti ovoj',
        'koga moze da se poseti ovaa',
        'koga moze da se poseti ova',
      ],
      he_visit: [
        'koga moze da se poseti toj',
        'koga moze da se poseti nego',
        'koga moze da se poseti stanot',
      ],
      explicit_pair_visit: [
        'koga moze da se poseti 66 i 82',
        'koga moze da se poseti 66 i 82-ot',
        'koga kje moze da se posetat 66 i 82',
        'koga moze da se vidat 66 i 82',
      ],
    },
    english: {
      eb_visit_time: [
        'when can 66 be visited',
        'when can 66 be shown',
        'when could 66 be visited',
      ],
      eb_visit_seen: [
        'when can 66 be seen',
        'when can 66 be viewed',
        'when could 66 be seen',
      ],
      the_eb_visit: [
        'when can the 66 be visited',
        'when can the 66 be seen',
        'when can flat 66 be visited',
      ],
      the_one_eb_visit: [
        'when can the one 66 be visited',
        'when can the one at 66 be visited',
      ],
      the_one_i_saw_visit: [
        'when can the one i saw be visited',
        'when can the one i saw be seen',
        'when can that one i saw be visited',
      ],
      it_visit: [
        'when can it be visited',
        'when can it be seen',
        'when could it be visited',
      ],
      this_one_visit: [
        'when can this one be visited',
        'when can this flat be visited',
        'when can this property be visited',
      ],
      he_visit: [
        'when can he be visited',
        'when can him be visited',
        'when can that one be visited',
      ],
      explicit_pair_visit: [
        'when can 66 and 82 be visited',
        'when can 66 and 82 be seen',
        'when can flats 66 and 82 be visited',
      ],
    },
  },
  colloquial: [
    'кога може да се посети 66', 'koga moze da se poseti 66', 'when can 66 be visited',
  ],
  inflections: ['-от/-иот/-ата/-ите'],
  combination_typos: true,
};

export const FEE_PER_PROPERTY_QUESTION_CLASS: ClassDef = {
  class: 'fee-per-property-question',
  file: 'data/lexicon-fee-per-property-question.json',
  structural_forms: ['buy_per_flat_question', 'rent_per_flat_question', 'per_property_question', 'per_visit_or_flat'],
  lexical: {
    cyrillic: {
      buy_per_flat_question: ['дали за секој стан треба 500 ден за посета', 'дали за секој стан треба да се платат 500 денари за посета', 'дали 500 денари се плаќаат за секој стан', 'за секој имот ли треба 500 денари за разгледување', 'дали 500 денари се за секој стан или за посета'],
      rent_per_flat_question: ['дали за секој стан треба 300 ден за посета', 'дали за секој стан треба да се платат 300 денари за посета', 'дали 300 денари се плаќаат за секој стан', 'за секој имот ли треба 300 денари за разгледување'],
      per_property_question: ['дали надоместот е за секој стан одделно', 'дали се плаќа надомест за секоја недвижност', 'гледањето се плаќа за секој стан одделно ли', 'дали надоместот е по недвижност'],
      per_visit_or_flat: ['дали надоместот е за посета или за секој стан', 'дали се плаќа по стан или по посета', 'надоместот е за секој стан или за сите заедно'],
    },
    latin: {
      buy_per_flat_question: ['dali za sekoj stan treba 500 den za poseta', 'dali za sekoj stan treba da se platat 500 denari za poseta', 'dali 500 denari se plakjaat za sekoj stan', 'za sekoj imot li treba 500 denari za razgleduvanje', 'dali 500 denari se za sekoj stan ili za poseta'],
      rent_per_flat_question: ['dali za sekoj stan treba 300 den za poseta', 'dali za sekoj stan treba da se platat 300 denari za poseta', 'dali 300 denari se plakjaat za sekoj stan', 'za sekoj imot li treba 300 denari za razgleduvanje'],
      per_property_question: ['dali nadomestot e za sekoj stan oddelno', 'dali se plakja nadomest za sekoja nedviznost', 'gledanjeto se plakja za sekoj stan oddelno li', 'dali nadomestot e po nedviznost'],
      per_visit_or_flat: ['dali nadomestot e za poseta ili za sekoj stan', 'dali se plakja po stan ili po poseta', 'nadomestot e za sekoj stan ili za site zaedno'],
    },
    english: {
      buy_per_flat_question: ['do i pay 500 denars for each flat for a viewing', 'is 500 denars per flat for a viewing', 'is the viewing fee 500 denars per property', 'do i pay 500 denars for every property i view'],
      rent_per_flat_question: ['do i pay 300 denars for each flat for a viewing', 'is 300 denars per flat for a viewing', 'is the viewing fee 300 denars per property'],
      per_property_question: ['is the viewing fee charged per property', 'is the fee for each flat separately', 'is the viewing fee per flat'],
      per_visit_or_flat: ['is the viewing fee per flat or per visit', 'is the fee per property or for all together', 'do i pay per flat or per visit'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const LIST_BY_SQUARE_METERS_CLASS: ClassDef = {
  class: 'list-by-square-meters',
  file: 'data/lexicon-list-by-square-meters.json',
  structural_forms: ['list_by_sqm', 'sqm_criterion', 'sqm_asc', 'sqm_desc'],
  lexical: {
    cyrillic: {
      list_by_sqm: [
        'дај ми листа на м2', 'дај ми листа по м2', 'дај ми листа на м²', 'дај ми листа по м²',
        'направи ми листа по квадратура', 'направи листа по квадратура', 'направи листа на м2',
        'направи ми листа на м2', 'направи ми список по квадратни метри', 'направи список по квадратни метри',
        'листа на квадратура', 'листа по квадратура', 'дај ми список по квадратура',
        'дај ми листа по квадратура', 'дај ми список по м2', 'прикажи листа по квадратура',
      ],
      sqm_criterion: [
        'листа по квадратура како критериум', 'список по квадратура како критериум',
        'квадратура како критериум', 'подреди ги становите по квадратура',
        'прикажи ги по квадратура', 'подреди по квадратура', 'подреди по м2',
        'прикажи по квадратура', 'прикажи по м2',
      ],
      sqm_asc: [
        'направи листа по квадратура од најмала до најголема',
        'направи листа по квадратура од најмал до најголем',
        'направи ми листа по квадратура од најмала до најголема',
        'направи ми листа по квадратура од најмал до најголем',
        'дај ми листа по квадратура од најмала до најголема',
        'дај ми листа по квадратура од најмал до најголем',
        'дај ми листа на м2 од најмала до најголема',
        'дај ми листа на м2 од најмал до најголем',
        'листа по квадратура од најмала до најголема',
        'листа по квадратура од најмал до најголем',
        'листа по квадратура од најмала до најголема квадратура',
        'список по квадратура од најмала до најголема',
        'по квадратура од најмала до најголема',
        'по квадратура од најмал до најголем',
        'од најмала до најголема квадратура',
        'најмала квадратура прво', 'растечки по квадратура',
      ],
      sqm_desc: [
        'направи листа по квадратура од најголема до најмала',
        'направи листа по квадратура од најголем до најмал',
        'направи ми листа по квадратура од најголема до најмала',
        'направи ми листа по квадратура од најголем до најмал',
        'дај ми листа по квадратура од најголема до најмала',
        'дај ми листа по квадратура од најголем до најмал',
        'дај ми листа на м2 од најголема до најмала',
        'дај ми листа на м2 од најголем до најмал',
        'листа по квадратура од најголема до најмала',
        'листа по квадратура од најголем до најмал',
        'листа по квадратура од најголема до најмала квадратура',
        'список по квадратура од најголема до најмала',
        'по квадратура од најголема до најмала',
        'по квадратура од најголем до најмал',
        'од најголема до најмала квадратура',
        'најголема квадратура прво', 'опаѓачки по квадратура',
      ],
    },
    latin: {
      list_by_sqm: [
        'daj mi lista na m2', 'daj mi lista po m2', 'daj mi lista na m²', 'daj mi lista po m²',
        'napravi mi lista po kvadratura', 'napravi lista po kvadratura', 'napravi lista na m2',
        'napravi mi lista na m2', 'napravi mi spisok po kvadratni metri', 'napravi spisok po kvadratni metri',
        'lista na kvadratura', 'lista po kvadratura', 'daj mi spisok po kvadratura',
        'daj mi lista po kvadratura', 'daj mi spisok po m2', 'prikazi lista po kvadratura',
      ],
      sqm_criterion: [
        'lista po kvadratura kako kriterium', 'spisok po kvadratura kako kriterium',
        'kvadratura kako kriterium', 'podredi gi stanovite po kvadratura',
        'prikazi gi po kvadratura', 'podredi po kvadratura', 'podredi po m2',
        'prikazi po kvadratura', 'prikazi po m2',
      ],
      sqm_asc: [
        'napravi lista po kvadratura od najmala do najgolema',
        'napravi lista po kvadratura od najmal do najgolem',
        'napravi mi lista po kvadratura od najmala do najgolema',
        'napravi mi lista po kvadratura od najmal do najgolem',
        'daj mi lista po kvadratura od najmala do najgolema',
        'daj mi lista po kvadratura od najmal do najgolem',
        'daj mi lista na m2 od najmala do najgolema',
        'daj mi lista na m2 od najmal do najgolem',
        'lista po kvadratura od najmala do najgolema',
        'lista po kvadratura od najmal do najgolem',
        'lista po kvadratura od najmala do najgolema kvadratura',
        'spisok po kvadratura od najmala do najgolema',
        'po kvadratura od najmala do najgolema',
        'po kvadratura od najmal do najgolem',
        'od najmala do najgolema kvadratura',
        'najmala kvadratura prvo', 'rastecki po kvadratura',
      ],
      sqm_desc: [
        'napravi lista po kvadratura od najgolema do najmala',
        'napravi lista po kvadratura od najgolem do najmal',
        'napravi mi lista po kvadratura od najgolema do najmala',
        'napravi mi lista po kvadratura od najgolem do najmal',
        'daj mi lista po kvadratura od najgolema do najmala',
        'daj mi lista po kvadratura od najgolem do najmal',
        'daj mi lista na m2 od najgolema do najmala',
        'daj mi lista na m2 od najgolem do najmal',
        'lista po kvadratura od najgolema do najmala',
        'lista po kvadratura od najgolem do najmal',
        'lista po kvadratura od najgolema do najmala kvadratura',
        'spisok po kvadratura od najgolema do najmala',
        'po kvadratura od najgolema do najmala',
        'po kvadratura od najgolem do najmal',
        'od najgolema do najmala kvadratura',
        'najgolema kvadratura prvo', 'opagjacki po kvadratura',
      ],
    },
    english: {
      list_by_sqm: [
        'give me a list by square meters', 'give me a list by square metres',
        'give me a list of m2', 'give me a list of m²', 'make me a list by size',
        'list by square meters', 'list by square metres', 'list by area',
        'list by m2', 'list by m²', 'make a list by square meters',
      ],
      sqm_criterion: [
        'list by square meters as criterion', 'sort the flats by square meters',
        'sort by square meters', 'sort by square metres', 'sort by m2', 'sort by m²',
        'sort by area', 'order by area', 'order by square meters',
        'show them by square meters', 'sort by size',
      ],
      sqm_asc: [
        'list by square meters from smallest to largest',
        'list by square meters, smallest to largest',
        'list by square meters smallest to largest',
        'make a list by square meters, from smallest to largest',
        'sort by square meters smallest first',
        'sort by square meters smallest to largest',
        'sort by square meters ascending',
        'smallest to largest square meters',
        'smallest area first', 'ascending by area',
      ],
      sqm_desc: [
        'list by square meters from largest to smallest',
        'list by square meters, largest to smallest',
        'list by square meters largest to smallest',
        'make a list by square meters, from largest to smallest',
        'sort by square meters largest first',
        'sort by square meters largest to smallest',
        'sort by square meters descending',
        'largest to smallest square meters',
        'list from biggest to smallest square meters', 'largest area first',
        'descending by area',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const DISCOVERED_FACTS_MEMORY_CLASS: ClassDef = {
  class: 'discovered-facts-memory',
  file: 'data/lexicon-discovered-facts-memory.json',
  structural_forms: ['region_wish', 'region_only', 'type_wish', 'bedrooms_rent_bare', 'rent_only', 'bedrooms_only'],
  lexical: {
    cyrillic: {
      region_wish: [
        'сакам да изнајмам стан во ѓорче', 'сакам да изнајмам стан во горче',
        'сакам да изнајмам стан во ѓорче петров', 'сакам да изнајмам стан во горче петров',
        'сакам да изнајмам во ѓорче', 'барам стан за изнајмување во ѓорче',
        'барам стан под кирија во ѓорче', 'изнајмувам стан во ѓорче',
        'сакам стан во ѓорче', 'сакам да купам стан во ѓорче',
      ],
      region_only: ['ѓорче', 'во ѓорче', 'горче', 'во горче', 'ѓорче петров', 'во ѓорче петров', 'горче петров'],
      type_wish: [
        'сакам да изнајмам стан', 'сакам да изнајмам', 'барам стан за изнајмување',
        'барам стан под кирија', 'изнајмувам стан', 'сакам стан',
        'сакам да купам стан', 'барам стан за купување',
      ],
      bedrooms_rent_bare: [
        'двособен 300', '300 двособен', 'двособен 300 евра', 'двособен стан 300',
        'две спални 300', '300 две спални', 'трособен 300', 'еднособен 300',
        'двособен 300 евра месечно', 'двособен за 300 евра',
      ],
      rent_only: [
        '300', '300 евра', '300 евра месечно', 'кирија 300 евра', '300 евра кирија',
        '300 европски евра', '300 евра за кирија', '300 евра рента', 'месечна кирија 300 евра',
      ],
      bedrooms_only: [
        'двособен', 'двособен стан', 'две спални', 'две спални соби',
        'трособен', 'трособен стан', 'еднособен', 'еднособен стан', 'гарсоњера',
      ],
    },
    latin: {
      region_wish: [
        'sakam da iznajmam stan vo gjorce', 'sakam da iznajmam stan vo gjorce petrov',
        'sakam da iznajmam vo gjorce', 'baram stan za iznajmuvanje vo gjorce',
        'baram stan pod kirija vo gjorce', 'iznajmuvam stan vo gjorce',
        'sakam stan vo gjorce', 'sakam da kupam stan vo gjorce',
      ],
      region_only: ['gjorce', 'vo gjorce', 'gjorce petrov', 'vo gjorce petrov'],
      type_wish: [
        'sakam da iznajmam stan', 'sakam da iznajmam', 'baram stan za iznajmuvanje',
        'baram stan pod kirija', 'iznajmuvam stan', 'sakam stan',
        'sakam da kupam stan', 'baram stan za kupuvanje',
      ],
      bedrooms_rent_bare: [
        'dvosoben 300', '300 dvosoben', 'dvosoben 300 evra', 'dvosoben stan 300',
        'dve spalni 300', '300 dve spalni', 'trosoben 300', 'ednosoben 300',
        'dvosoben 300 evra mesecno', 'dvosoben za 300 evra',
      ],
      rent_only: [
        '300', '300 evra', '300 evra mesecno', 'kirija 300 evra', '300 evra kirija',
        '300 eur', '300 eur rent', '300 euro', '300 evra rent', '300 evra za kirija',
        'mesecna kirija 300 evra', '300 evra renta',
      ],
      bedrooms_only: [
        'dvosoben', 'dvosoben stan', 'dve spalni', 'dve spalni sobi',
        'trosoben', 'trosoben stan', 'ednosoben', 'ednosoben stan', 'garsonjera',
      ],
    },
    english: {
      region_wish: [
        'i want to rent a flat in gjorce', 'i want to rent a flat in gjorce petrov',
        'i want to rent in gjorce', 'looking for a flat to rent in gjorce',
        'rent a flat in gjorce', 'i want to buy a flat in gjorce',
      ],
      region_only: ['gjorce', 'in gjorce', 'gjorce petrov'],
      type_wish: ['i want to rent a flat', 'rent a flat', 'i want to rent', 'looking for a flat to rent'],
      bedrooms_rent_bare: [
        'two-bedroom 300', 'two bedroom 300', '300 two-bedroom', '2 bedroom 300',
        '2 bedrooms 300', 'two-bedroom 300 eur', 'two-bedroom 300 euros',
      ],
      rent_only: ['300 eur', '300 eur rent', '300 euros', '300 euros rent', 'rent 300 eur', 'monthly rent 300 eur'],
      bedrooms_only: ['two-bedroom', 'two bedroom', '2 bedroom', '2 bedrooms', 'three-bedroom', 'studio'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const SERVED_SET_PROPERTY_QUERY_CLASS: ClassDef = {
  class: 'served-set-property-query',
  file: 'data/lexicon-served-set-property-query.json',
  structural_forms: ['which_served_criteria'],
  lexical: {
    cyrillic: {
      which_served_criteria: [
        'кој од становиве има лифт', 'кој од становите има лифт',
        'кое од становиве има лифт', 'кој од овие станови има лифт',
        'кој од становиве има паркинг', 'кој од становите има паркинг',
        'кој од становиве има гаража', 'кој од становите има гаража',
        'кој од становиве има парно', 'кој од становите има парно',
        'кој од становиве има греење', 'кој од становите има греење',
        'кој од становиве има тераса', 'кој од становите има тераса',
        'кој од становиве има подрум', 'кој од становите има подрум',
        'кој од становиве е наместен', 'кој од становите е наместен',
        'кој од становиве има лифт паркинг или гаража и парно',
        'кој од становите има лифт паркинг или гаража и парно',
        'кој од становиве има лифт паркинг и парно',
        'кој од становиве има паркинг и лифт',
        'кое од становиве има паркинг или гаража',
        'кој од становиве има клима', 'кој од становиве е реновиран',
      ],
    },
    latin: {
      which_served_criteria: [
        'koj od stanovive ima lift', 'koj od stanovite ima lift',
        'koe od stanovive ima lift', 'koj od ovie stanovi ima lift',
        'koj od stanovive ima parking', 'koj od stanovite ima parking',
        'koj od stanovive ima garaza', 'koj od stanovite ima garaza',
        'koj od stanovive ima parno', 'koj od stanovite ima parno',
        'koj od stanovive ima greenje', 'koj od stanovite ima greenje',
        'koj od stanovive ima terasa', 'koj od stanovite ima terasa',
        'koj od stanovive ima podrum', 'koj od stanovite ima podrum',
        'koj od stanovive e namesten', 'koj od stanovite e namesten',
        'koj od stanovive ima lift parking ili garaza i parno',
        'koj od stanovite ima lift parking ili garaza i parno',
        'koj od stanovive ima lift parking i parno',
        'koj od stanovive ima parking i lift',
        'koe od stanovive ima parking ili garaza',
        'koj od stanovive ima klima', 'koj od stanovive e renoviran',
      ],
    },
    english: {
      which_served_criteria: [
        'which of the flats has a lift', 'which of the flats has lift',
        'which of them has a lift', 'which one of these has a lift',
        'which of these has a lift', 'which of the served properties has a lift',
        'which of the flats has a lift, parking or garage, and central heating',
        'which of the flats has parking', 'which of them has a parking',
        'which one of these has a garage', 'which of these has a garage',
        'which of them has parking or garage',
        'which of the flats has central heating',
        'which of the served properties has central heating',
        'which of these has a terrace', 'which of them has a basement',
        'which of the flats is furnished', 'which of these has air conditioning',
        'which of them is renovated',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const PROVISION_ASK_ANSWER_CLASS: ClassDef = {
  class: 'provision-ask-answer',
  file: 'data/lexicon-provision-ask-answer.json',
  structural_forms: ['ask_how_much_take', 'ask_how_much_is', 'ask_rate_percentage', 'ask_agency_commission', 'ask_bare_commission'],
  lexical: {
    cyrillic: {
      ask_how_much_take: [
        'кажи ми прво колку земате провизија', 'кажи ми колку земате провизија',
        'колку земате провизија', 'колку земате вие провизија', 'колку наплаќате провизија',
        'колку провизија земате', 'колку е вашата провизија',
      ],
      ask_how_much_is: [
        'колку ви е провизија', 'колку ви е провизијата', 'колку е провизијата',
        'колку е вашата провизија', 'колку изнесува провизијата', 'која е провизијата',
      ],
      ask_rate_percentage: [
        'колку проценти е провизијата', 'кој е процентот на провизија',
        'колкав е процентот на провизија', 'процент на провизија',
        'стапка на провизија', 'колку е процентот на агенциската провизија',
      ],
      ask_agency_commission: [
        'колку зема агенцијата', 'колку зема агенцијата провизија', 'колку е агенциската провизија',
        'како ја наплаќате провизијата', 'дали наплаќате провизија', 'агенциска провизија',
      ],
      ask_bare_commission: ['провизија', 'провизијата', 'провизија?', 'провизијата?', 'комисија', 'комисијата'],
    },
    latin: {
      ask_how_much_take: [
        'kazi mi prvo kolku zemate provizija', 'kazi mi kolku zemate provizija',
        'kolku zemate provizija', 'kolku zemate vie provizija', 'kolku naplakjate provizija',
        'kolku naplakate provizija', 'kolku provizija zemate', 'kolku e vasata provizija',
      ],
      ask_how_much_is: [
        'kolku vi e provizija', 'kolku vi e provizijata', 'kolku e provizijata',
        'kolku e vasata provizija', 'kolku iznesuva provizijata', 'koja e provizijata',
      ],
      ask_rate_percentage: [
        'kolku procenti e provizijata', 'koj e procentot na provizija',
        'kolkav e procentot na provizija', 'procent na provizija',
        'stapka na provizija', 'kolku e procentot na agenciiskata provizija',
      ],
      ask_agency_commission: [
        'kolku zema agencijata', 'kolku zema agencijata provizija', 'kolku e agenciiskata provizija',
        'kako ja naplakjate provizijata', 'dali naplakjate provizija', 'agenciiska provizija',
      ],
      ask_bare_commission: ['provizija', 'provizijata', 'provizija?', 'provizijata?', 'komisija', 'komisijata'],
    },
    english: {
      ask_how_much_take: [
        'tell me first how much commission do you take', 'tell me how much commission do you take',
        'how much commission do you take', 'how much commission you take',
        'how much commission do you charge', 'how much commission does the agency take',
        'how much commission', 'how much commission?', 'how much provision do you take',
      ],
      ask_how_much_is: [
        'how much is your commission', 'how much is the commission', 'what is the commission',
        'how much is your provision', 'what is your commission',
      ],
      ask_rate_percentage: [
        'what is the commission rate', 'the commission rate', 'what is the commission percentage',
        'the commission percentage', 'commission percentage', 'commission rate',
        'what percentage is the commission', 'what is the agency commission percentage',
      ],
      ask_agency_commission: [
        'how much does the agency take', 'what is the agency commission', 'do you charge commission',
        'do you take commission', 'agency commission', 'how do you charge commission',
      ],
      ask_bare_commission: ['commission', 'the commission', 'provision', 'the provision', 'commission?', 'the commission?'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const TWO_PROPERTIES_VISIT_CLASS: ClassDef = {
  class: 'two-properties-visit',
  file: 'data/lexicon-two-properties-visit.json',
  structural_forms: ['ask_for_pair', 'pair_numbers', 'arrange_pair', 'both_marker'],
  lexical: {
    cyrillic: {
      ask_for_pair: [
        'тогаш прашај за овој 82 и за 84', 'прашај за овој 82 и за 84',
        'прашај за 82 и 84', 'прашај за овие 82 и 84', 'прашај за овие два 82 и 84',
        'прашај за 82 и за 84', 'кажи ми за 82 и 84',
      ],
      pair_numbers: ['82 и 84', '82 и 84 ?', '82, 84', '82/84'],
      arrange_pair: [
        'договори ги', 'договори ги двете', 'договори ги двата', 'договори ги двете заедно',
        'закажи ги', 'закажи ги двете', 'закажи посета за двете', 'закажи посета за двата',
        'организирај ги', 'организирај посета за двете', 'договори посета за двете',
      ],
      both_marker: ['двете', 'двата', 'двете заедно', 'двата заедно', 'обата', 'обете'],
    },
    latin: {
      ask_for_pair: [
        'togash prashaj za ovoj 82 i za 84', 'prashaj za ovoj 82 i za 84',
        'prasaj za ovoj 82 i za 84', 'prashaj za 82 i 84', 'prasaj za 82 i 84',
        'prashaj za ovie 82 i 84', 'prashaj za ovie dva 82 i 84', 'prashaj za 82 i za 84',
        'kazi mi za 82 i 84',
      ],
      pair_numbers: ['82 i 84', '82 i 84 ?', '82, 84', '82/84'],
      arrange_pair: [
        'dogovori gi', 'dogovori gi dvete', 'dogovori gi dvata', 'dogovori gi dvete zaedno',
        'zakazi gi', 'zakazi gi dvete', 'zakazi poseta za dvete', 'zakazi poseta za dvata',
        'organiziraj gi', 'organiziraj poseta za dvete', 'dogovori poseta za dvete',
      ],
      both_marker: ['dvete', 'dvata', 'dvete zaedno', 'dvata zaedno', 'obata', 'obete'],
    },
    english: {
      ask_for_pair: [
        'ask for 82 and 84', 'ask for this 82 and for 84', 'ask about 82 and 84',
        'ask for this 82 and 84', 'ask for both 82 and 84', 'tell me about 82 and 84',
      ],
      pair_numbers: ['82 and 84', '82 & 84', '82, 84', '82/84'],
      arrange_pair: [
        'arrange them', 'arrange both', 'arrange the visit for both',
        'arrange the visits for both', 'arrange the visit for the two',
        'arrange the visits for the two', 'book both', 'book both visits',
        'book the visit for both', 'organize them', 'schedule them',
      ],
      both_marker: ['both', 'both of them', 'the two', 'these two', 'the pair', 'both together'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const VISIT_PROTOCOL_FOR_THE_SET_CLASS: ClassDef = {
  class: 'visit-protocol-for-the-set',
  file: 'data/lexicon-visit-protocol-for-the-set.json',
  structural_forms: ['set_visit_time'],
  lexical: {
    cyrillic: {
      set_visit_time: ['кога би можело да се погледнат', 'кога би можело да се посетат', 'кога може да се погледнат', 'кога може да се видат', 'кога би можеле да се видат', 'кога може да се посетат сите'],
    },
    latin: {
      set_visit_time: ['koga bi mozelo da se poglednat', 'koga bi mozelo da se posetat', 'koga moze da se poglednat', 'koga moze da se vidat', 'koga bi mozele da se vidat', 'koga moze da se posetat site'],
    },
    english: {
      set_visit_time: ['when can they be viewed', 'when could they be visited', 'when can the flats be viewed', 'when can the properties be visited', 'when can they all be viewed', 'when could the flats be seen'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const ONE_MORE_TO_SERVE_CLASS: ClassDef = {
  class: 'one-more-to-serve',
  file: 'data/lexicon-one-more-to-serve.json',
  structural_forms: ['third_one_show', 'one_more_show'],
  lexical: {
    cyrillic: {
      third_one_show: ['дај да го видам и третиот', 'покажи ми го и третиот', 'дај ми го третиот', 'сакам да го видам и третиот', 'прикажи ми го третиот'],
      one_more_show: ['покажи ми го уште едниот', 'дај ми го уште едниот', 'дај да го видам и останатиот', 'покажи го преостанатиот', 'сакам да го видам уште едниот', 'отвори го останатиот'],
    },
    latin: {
      third_one_show: ['daj da go vidam i tretiot', 'pokazi mi go i tretiot', 'daj mi go tretiot', 'sakam da go vidam i tretiot', 'prikazi mi go tretiot'],
      one_more_show: ['pokazi mi go uste edniot', 'daj mi go uste edniot', 'daj da go vidam i ostanatiot', 'pokazi go preostanatiot', 'sakam da go vidam uste edniot', 'otvori go ostanatiot'],
    },
    english: {
      third_one_show: ['let me see the third one too', 'show me the third one', 'give me the third one too', 'i want to see the third one', 'show the third one'],
      one_more_show: ['show me the one more', 'show me the remaining one', 'let me see the remaining one', 'show the last remaining one', 'give me the remaining one'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const THE_NEXT_TWO_WHEN_THERE_IS_ONE_CLASS: ClassDef = {
  class: 'the-next-two-when-there-is-one',
  file: 'data/lexicon-the-next-two-when-there-is-one.json',
  structural_forms: ['ambiguous_yes', 'ambiguous_no', 'ambiguous_want'],
  lexical: {
    cyrillic: {
      ambiguous_yes: ['да', 'може', 'ајде', 'ок', 'добро', 'во ред', 'секако', 'се согласувам'],
      ambiguous_no: ['не', 'не фала', 'не сакам'],
      ambiguous_want: ['сакам', 'сака', 'сакам да видам'],
    },
    latin: {
      ambiguous_yes: ['da', 'moze', 'ajde', 'ok', 'dobro', 'vo red', 'sekako', 'se soglasuvam'],
      ambiguous_no: ['ne', 'ne fala', 'ne sakam'],
      ambiguous_want: ['sakam', 'saka', 'sakam da vidam'],
    },
    english: {
      ambiguous_yes: ['yes', 'ok', 'okay', 'sure', 'fine', 'go ahead', 'sounds good'],
      ambiguous_no: ['no', 'no thanks', 'not now'],
      ambiguous_want: ['i want', 'i want to see', 'i want them'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

const SALE_RENT_MISMATCH_CORRECTION_CLASS: ClassDef = {
  class: 'sale-rent-mismatch-correction',
  file: 'data/lexicon-sale-rent-mismatch-correction.json',
  structural_forms: [
    'sale_ask_on_rent_eb', 'rent_ask_on_buy_eb',
    'sale_ask_current_rent', 'rent_ask_current_buy',
    'correction_to_rent', 'correction_to_buy',
  ],
  lexical: {
    cyrillic: {
      sale_ask_on_rent_eb: [
        'дали е уште на продажба ев бр 70 ?',
        'дали е уште на продажба еб 70',
        'дали се уште се продава станот 70',
        'може ли да се купи станот 70',
        'сакам да го купам 70',
        'дали 70 е за продажба',
      ],
      rent_ask_on_buy_eb: [
        'сакам да изнајмам 69',
        'дали е за изнајмување 69 ?',
        'може ли да се изнајми 69',
        'дали се издава 69',
        'сакам да го изнајмам станот 69',
        'дали 69 е под кирија ?',
      ],
      sale_ask_current_rent: [
        'дали е уште на продажба ?',
        'дали уште се продава ?',
        'дали е за продажба ?',
        'може ли да се купи ?',
        'дали е ова за продажба ?',
        'уште ли е на продажба ?',
      ],
      rent_ask_current_buy: [
        'дали е за изнајмување ?',
        'дали уште се издава ?',
        'може ли да се изнајми ?',
        'сакам да го изнајмам ?',
        'дали е ова за кирија ?',
        'дали е под кирија ?',
      ],
      correction_to_rent: [
        'ова е за изнајмување не продажба',
        'ова се издава не се продава',
        'не е за продажба туку за изнајмување',
        'ова е под кирија',
        'станот е за изнајмување',
        'оваа е за изнајмување',
      ],
      correction_to_buy: [
        'ова е за продажба не изнајмување',
        'ова се продава не се издава',
        'не е за изнајмување туку за продажба',
        'станот е за продажба',
        'оваа е за продажба',
        'ова е за купување',
      ],
    },
    latin: {
      sale_ask_on_rent_eb: [
        'dali e uste na prodazba ev br 70 ?',
        'dali e uste na prodazba eb 70',
        'dali se uste prodava stanot 70',
        'moze li da se kupi stanot 70',
        'sakam da go kupam 70',
        'dali 70 e za prodazba',
      ],
      rent_ask_on_buy_eb: [
        'sakam da iznajmam 69',
        'dali e za iznajmuvanje 69 ?',
        'moze li da se iznajmi 69',
        'dali se izdava 69',
        'sakam da go iznajmam stanot 69',
        'dali 69 e pod kirija ?',
      ],
      sale_ask_current_rent: [
        'dali e uste na prodazba ?',
        'dali uste se prodava ?',
        'dali e za prodazba ?',
        'moze li da se kupi ?',
        'dali e ova za prodazba ?',
        'uste li e na prodazba ?',
      ],
      rent_ask_current_buy: [
        'dali e za iznajmuvanje ?',
        'dali uste se izdava ?',
        'moze li da se iznajmi ?',
        'sakam da go iznajmam ?',
        'dali e ova za kirija ?',
        'dali e pod kirija ?',
      ],
      correction_to_rent: [
        'ova e za iznajmuvanje ne prodazba',
        'ova se izdava ne se prodava',
        'ne e za prodazba tuku za iznajmuvanje',
        'ova e pod kirija',
        'stanot e za iznajmuvanje',
        'ovaa e za iznajmuvanje',
      ],
      correction_to_buy: [
        'ova e za prodazba ne iznajmuvanje',
        'ova se prodava ne se izdava',
        'ne e za iznajmuvanje tuku za prodazba',
        'stanot e za prodazba',
        'ovaa e za prodazba',
        'ova e za kupuvanje',
      ],
    },
    english: {
      sale_ask_on_rent_eb: [
        'is EB 70 still for sale ?',
        'is number 70 still for sale',
        'can I buy number 70',
        'is property 70 for sale',
        'I want to buy 70',
        'is flat 70 still on sale',
      ],
      rent_ask_on_buy_eb: [
        'I want to rent 69',
        'is 69 for rent',
        'can I rent number 69',
        'is property 69 for rent',
        'I want to rent EB 69',
        'is flat 69 for rent',
      ],
      sale_ask_current_rent: [
        'is it still for sale ?',
        'is it still for sale',
        'is this for sale ?',
        'can I buy it ?',
        'is the flat still for sale ?',
        'is it for sale',
      ],
      rent_ask_current_buy: [
        'is it for rent ?',
        'is it still for rent ?',
        'can I rent it ?',
        'I want to rent it',
        'is this for rent',
        'is it available for rent',
      ],
      correction_to_rent: [
        'this is for rent not sale',
        'this is rented not sold',
        'it is for rent not for sale',
        'this is a rental not a sale',
        'this flat is for rent',
        'it is under rent',
      ],
      correction_to_buy: [
        'this is for sale not rent',
        'this is sold not rented',
        'it is for sale not for rent',
        'this is a sale not a rental',
        'this flat is for sale',
        'it is for sale',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

const DISCOVERY_ANSWER_UNDERSTANDING_CLASS: ClassDef = {
  class: 'discovery-answer-understanding',
  file: 'data/lexicon-discovery-answer-understanding.json',
  structural_forms: [
    'combined_bedrooms_plus_rent', 'combined_bedrooms_exact_rent',
    'bedrooms_plus_only', 'bedrooms_exact_only', 'rent_only',
  ],
  lexical: {
    cyrillic: {
      combined_bedrooms_plus_rent: [
        'две или повеќе , 500 евра кирија',
        'две или повеќе 500 евра кирија',
        'две или повеќе 500 евра месечно',
        'две или повеќе спални , 500 евра кирија',
        '2 или повеќе , 500 евра кирија',
        'најмалку две спални , 500 евра кирија',
      ],
      combined_bedrooms_exact_rent: [
        'две спални , 500 евра кирија',
        'две спални 500 евра месечно',
        'две спални и 500 евра кирија',
        '2 спални , 500 евра кирија',
        'две спални , 500 евра месечно',
        'две спални 500 евра кирија',
      ],
      bedrooms_plus_only: [
        'две или повеќе',
        'две или повеќе спални',
        'две или повеќе спални соби',
        '2 или повеќе',
        '2 или повеќе спални',
        'најмалку две спални',
      ],
      bedrooms_exact_only: [
        'две спални',
        'две спални соби',
        '2 спални',
        'два спални',
        'две',
        '2',
      ],
      rent_only: [
        '500 евра кирија',
        '500 евра месечно',
        '500 евра месечна кирија',
        'кирија 500 евра',
        '500 евра за кирија',
        'до 500 евра кирија',
      ],
    },
    latin: {
      combined_bedrooms_plus_rent: [
        'dve ili povekje , 500 evra kirija',
        'dve ili povekje 500 evra kirija',
        'dve ili povekje\n500e kirija',
        'dve ili povekje spalni , 500 evra kirija',
        '2 ili povekje , 500 evra kirija',
        'najmalku dve spalni , 500 evra kirija',
      ],
      combined_bedrooms_exact_rent: [
        'dve spalni , 500 evra kirija',
        'dve spalni 500 evra mesecno',
        'dve spalni i 500 evra kirija',
        '2 spalni , 500 evra kirija',
        'dve spalni , 500 evra mesecno',
        'dve spalni 500 evra kirija',
      ],
      bedrooms_plus_only: [
        'dve ili povekje',
        'dve ili povekje spalni',
        'dve ili povekje spalni sobi',
        '2 ili povekje',
        '2 ili povekje spalni',
        'najmalku dve spalni',
      ],
      bedrooms_exact_only: [
        'dve spalni',
        'dve spalni sobi',
        '2 spalni',
        'dve',
        '2',
        'dva spalni',
      ],
      rent_only: [
        '500e kirija',
        '500 evra kirija',
        '500 evra mesecno',
        'kirija 500 evra',
        '500 evra za kirija',
        'do 500 evra kirija',
      ],
    },
    english: {
      combined_bedrooms_plus_rent: [
        'two or more bedrooms, 500 euros rent',
        'two or more bedrooms 500 EUR rent',
        '2+ bedrooms, 500 euros monthly rent',
        'at least two bedrooms, 500 euros rent',
        'two or more bedrooms and 500 euros rent',
        '2 or more bedrooms, 500 EUR a month',
      ],
      combined_bedrooms_exact_rent: [
        'two bedrooms, 500 euros rent',
        'two bedrooms 500 EUR rent',
        '2 bedrooms, 500 euros rent',
        'two bedrooms and 500 euros monthly rent',
        'two bedrooms, 500 EUR monthly rent',
        '2 bedrooms 500 euros a month',
      ],
      bedrooms_plus_only: [
        'two or more bedrooms',
        '2+ bedrooms',
        'at least two bedrooms',
        '2 or more bedrooms',
        'two or more bedrooms please',
        'minimum two bedrooms',
      ],
      bedrooms_exact_only: [
        'two bedrooms',
        '2 bedrooms',
        'two bedrooms please',
        '2 bedrooms please',
        'two',
        '2',
      ],
      rent_only: [
        '500 EUR rent',
        '500 euros rent',
        '500 euros monthly rent',
        'rent 500 euros',
        '500 euros a month',
        'up to 500 euros rent',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

const PROPERTY_TYPE_FILTER_CLASS: ClassDef = {
  class: 'property-type-filter',
  file: 'data/lexicon-property-type-filter.json',
  structural_forms: [
    'house_rent_budget_in_funnel', 'house_search_budget', 'house_search_show', 'business_search_show',
  ],
  lexical: {
    cyrillic: {
      house_rent_budget_in_funnel: [
        '500 евра кирија',
        '500 евра месечно',
        'до 500 евра кирија',
        'кирија 500 евра',
        '500 евра месечна кирија',
        '500 евра за кирија',
      ],
      house_search_budget: [
        'куќа до 500 евра',
        'куќа за изнајмување до 500 евра',
        'сакам куќа до 500 евра',
        'куќа под 500 евра месечно',
        'бар куќа до 500 евра',
        'покажи куќа до 500 евра',
      ],
      house_search_show: [
        'покажи ми ги куќите',
        'кои куќи ги имате',
        'сакам да видам куќи',
        'дај ми ги куќите',
        'прикажи ги куќите',
        'кои куќи се достапни',
      ],
      business_search_show: [
        'покажи ми ги деловните простори',
        'кои деловни простори ги имате',
        'сакам да видам деловен простор',
        'деловен простор за изнајмување',
        'дај ми деловни простори',
        'деловни простори до 500 евра',
      ],
    },
    latin: {
      house_rent_budget_in_funnel: [
        '500e kirija',
        '500 evra kirija',
        '500 evra mesecno',
        'do 500 evra kirija',
        'kirija 500 evra',
        '500 evra mesecna kirija',
      ],
      house_search_budget: [
        'kukja do 500 evra',
        'kukja za iznajmuvanje do 500 evra',
        'sakam kukja do 500 evra',
        'kukja pod 500 evra mesecno',
        'bar kukja do 500 evra',
        'pokazi kukja do 500 evra',
      ],
      house_search_show: [
        'pokazi mi gi kukjite',
        'koi kukji gi imate',
        'sakam da vidam kukji',
        'daj mi gi kukjite',
        'prikazi gi kukjite',
        'koi kukji se dostapni',
      ],
      business_search_show: [
        'pokazi mi gi delovnite prostori',
        'koi delovni prostori gi imate',
        'sakam da vidam deloven prostor',
        'deloven prostor za iznajmuvanje',
        'daj mi delovni prostori',
        'delovni prostori do 500 evra',
      ],
    },
    english: {
      house_rent_budget_in_funnel: [
        '500 EUR rent',
        '500 euros rent',
        '500 euros monthly rent',
        'rent 500 euros',
        '500 euros a month',
        'up to 500 euros rent',
      ],
      house_search_budget: [
        'house up to 500 euros',
        'house for rent up to 500 euros',
        'I want a house up to 500 euros',
        'house under 500 euros a month',
        'show a house up to 500 euros',
        'house rental up to 500 euros',
      ],
      house_search_show: [
        'show me the houses',
        'which houses do you have',
        'I want to see houses',
        'give me the houses',
        'show the houses',
        'which houses are available',
      ],
      business_search_show: [
        'show me the business premises',
        'which business premises do you have',
        'I want to see business premises',
        'business premises for rent',
        'give me business premises',
        'business premises up to 500 euros',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

const LOCATION_FOR_THE_SET_CLASS: ClassDef = {
  class: 'location-for-the-set',
  file: 'data/lexicon-location-for-the-set.json',
  structural_forms: [
    'where_exactly_plural', 'where_located_plural', 'where_short_plural', 'map_noun_plural',
  ],
  lexical: {
    cyrillic: {
      where_exactly_plural: [
        'каде точно се наоѓаат?', 'каде точно се наоѓаат',
        'каде точно се наогаат?', 'каде точно се наоѓаат двете?',
      ],
      where_located_plural: [
        'каде се наоѓаат?', 'каде се наоѓаат',
        'каде се наогаат?', 'каде се наоѓаат становите?',
      ],
      where_short_plural: ['каде се?', 'каде?', 'каде се двата?', 'каде се двете?'],
      map_noun_plural: ['локациите?', 'каде се локациите?', 'мапите?', 'пиновите?'],
    },
    latin: {
      where_exactly_plural: [
        'kade tocno se naogjaat?', 'kade tocno se naogjaat',
        'kade tocno se naogaat?', 'kade tochno se naogjaat?',
      ],
      where_located_plural: [
        'kade se naogjaat?', 'kade se naogjaat',
        'kade se naogaat?', 'kade se naogjaat stanovite?',
      ],
      where_short_plural: ['kade se?', 'kade?', 'kade se dvata?', 'kade se dvete?'],
      map_noun_plural: ['lokaciite?', 'kade se lokaciite?', 'mapite?', 'pinovite?'],
    },
    english: {
      where_exactly_plural: [
        'where exactly are they located?', 'where exactly are they?',
        'where exactly are the locations?',
      ],
      where_located_plural: [
        'where are they located?', 'where are they?', 'where are the locations?',
      ],
      where_short_plural: ['where?', 'where are the maps?', 'where are the pins?'],
      map_noun_plural: ['the locations?', 'the maps?', 'the pins?', 'locations?', 'maps?', 'pins?'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

const LANDMARK_PRIORITY_CLASS: ClassDef = {
  class: 'landmark-priority',
  file: 'data/lexicon-landmark-priority.json',
  structural_forms: ['small_shop_candidate', 'well_known_candidate'],
  lexical: {
    cyrillic: {
      small_shop_candidate: [
        'Дени Маркет', 'мал локален дуќан', 'малиот локален дуќан', 'непознат локален дуќан',
      ],
      well_known_candidate: [
        'Бисер Шопинг Центар', 'ТЦ Бисер', 'Бисер',
        'познатиот ориентир', 'приоритетниот ориентир', 'добро познат ориентир',
      ],
    },
    latin: {
      small_shop_candidate: [
        'Deni Market', 'mal lokalen dukan', 'mal lokalen dukjan', 'the small local shop',
      ],
      well_known_candidate: [
        'Biser Shopping Center', 'TC Biser', 'Biser',
        'near the well-known landmark', 'the well-known landmark', 'the priority landmark',
      ],
    },
    english: {
      small_shop_candidate: [
        'Deni Market', 'the small local shop', 'the local shop', 'small local shop',
      ],
      well_known_candidate: [
        'Biser Shopping Center', 'the well-known landmark', 'near the well-known landmark',
        'the priority landmark', 'well-known landmark',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

const MULTIPLE_QUESTIONS_ALL_ANSWERED_CLASS: ClassDef = {
  class: 'multiple-questions-all-answered',
  file: 'data/lexicon-multiple-questions-all-answered.json',
  structural_forms: [
    'feature_pair_bare', 'feature_pair_conjunction', 'feature_pair_comma',
    'feature_pair_definite', 'feature_pair_swapped', 'heating_followup',
  ],
  lexical: {
    cyrillic: {
      feature_pair_bare: ['клима парно?', 'клима парно'],
      feature_pair_conjunction: ['клима и парно?', 'има ли клима и парно?', 'дали има клима и парно?'],
      feature_pair_comma: ['клима, парно?'],
      feature_pair_definite: ['климата и парното?', 'дали има климата и парното?'],
      feature_pair_swapped: ['парно клима?', 'парно и клима?'],
      heating_followup: ['а парно?', 'парно?', 'а греењето?', 'греењето?'],
    },
    latin: {
      feature_pair_bare: ['klima parno?', 'klima parno'],
      feature_pair_conjunction: ['klima i parno?', 'ima li klima i parno?', 'dali ima klima i parno?'],
      feature_pair_comma: ['klima, parno?'],
      feature_pair_definite: ['klimata i parnoto?', 'dali ima klimata i parnoto?'],
      feature_pair_swapped: ['parno klima?', 'parno i klima?'],
      heating_followup: ['a parno?', 'parno?', 'a greenjeto?', 'greenjeto?'],
    },
    english: {
      feature_pair_bare: [
        'air conditioning? heating?', 'air conditioning heating',
        'air conditioning? heating', 'air conditioning heating?',
      ],
      feature_pair_conjunction: [
        'is there air conditioning and heating?', 'air conditioning and heating?',
        'does it have air conditioning and heating?',
      ],
      feature_pair_comma: ['air conditioning, heating?'],
      feature_pair_definite: ['the air conditioning and the heating?', 'air conditioning and the heating?'],
      feature_pair_swapped: ['heating? air conditioning?', 'heating and air conditioning?'],
      heating_followup: ['and the heating?', 'and heating?', 'the heating?', 'and the heating'],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

// ── SIX OPERATOR-CAPTURED CLASSES (2026-12-28) ─────────────────────────────
// Batch: fee-nag-deterministic, fee-nag-not-caught, owner-price-change,
// owner-availability-not-caught, owner-term-confirmation,
// see-you-there-deterministic. The lexicon is expanded with every phrasing of
// the same meaning (both scripts + English); the class table is generated from
// these shapes and the typo generator.

export const FEE_NAG_DETERMINISTIC_CLASS: ClassDef = {
  class: 'fee-nag-deterministic',
  file: 'data/lexicon-fee-nag-deterministic.json',
  structural_forms: [
    'fee_challenge_source', 'fee_question', 'fee_objection_high',
    'fee_refusal', 'fee_question_why_pay',
  ],
  lexical: {
    cyrillic: {
      fee_challenge_source: [
        'од каде ова сега', 'од каде ова', 'од каде сега', 'од каде е ова',
        'од каде е ова сега', 'од каде дојде ова', 'од каде 500 денари',
        'од каде 500', 'од каде е надоместокот', 'од каде таксата',
        'од каде оваа такса', 'од каде оваа цена', 'од каде сега оваа глупост',
        'од каде оваа глупост', 'од каде глупоста', 'од каде сега оваа будалаштина',
        'од каде оваа будалаштина', 'од каде сега оваа бесмислица',
        'од каде оваа бесмислица',         'од каде оваа глупост сега', 'од каде оваа такса сега',
        'од каде 500 денари сега', 'од каде дојде таксата',
      ],
      fee_question_why_pay: [
        'зошто да платам за посета', 'зошто да плаќам за посета',
        'зошто плаќам за посета', 'зошто се плаќа за посета',
        'зошто треба да платам за посета', 'зашто морам да плаќам за посета',
      ],
      fee_question: [
        'што е овој надоместок', 'што е оваа такса', 'што е тоа 500 денари',
        'што е ова сега', 'каков е овој надоместок', 'за што е овој надоместок',
        'за што е оваа такса', 'зошто надоместок', 'зошто има надоместок',
        'зошто има такса', 'зошто оваа такса', 'што е ова', 'што е тоа',
        'што е оваа цена сега', 'каква е оваа такса', 'за што плаќам',
      ],
      fee_objection_high: [
        'надоместокот е висок', 'надоместокот е превисок', 'висок надоместок',
        'висока такса', 'таксата е висока', 'цената за посета е висока',
        'скапо е за посета', 'превисок е надоместокот', 'висок е надоместокот',
        'надоместокот е висок?', 'таксата е превисока', '500 денари е многу',
        'многу е за посета',
      ],
      fee_refusal: [
        'не плаќам', 'не платам', 'не сакам да платам', 'не сакам да плаќам',
        'нема да платам', 'нема да плаќам', 'не плаќам за посета',
        'не сакам да платам за посета', 'не плаќам надомест', 'не давам пари',
        'без надомест', 'без такса', 'без пари', 'одбивам да платам',
        'нема шанси да платам', 'не плаќам такса', 'нема шанси да плаќам',
        'не сакам да дадам пари',
      ],
    },
    latin: {
      fee_challenge_source: [
        'od kade ova sega', 'od kade ova', 'od kade sega', 'od kade e ova',
        'od kade e ova sega', 'od kade dojde ova', 'od kade 500 denari',
        'od kade 500', 'od kade e nadomestokot', 'od kade taksata',
        'od kade ovaa taksa', 'od kade ovaa cena', 'od kade sega ovaa glupost',
        'od kade ovaa glupost', 'od kade ova glupost', 'od kade gluposta',
        'od kade sega ovaa budalastina', 'od kade ovaa budalastina',
        'od kade sega ovaa besmislica', 'od kade ovaa besmislica',
        'od kade ovaa taksa sega', 'od kade 500 denari sega', 'od kade dojde taksata',
      ],
      fee_question_why_pay: [
        'zosto da platam za poseta', 'zosto da plakjam za poseta',
        'zosto plakjam za poseta', 'zosto se plakja za poseta',
        'zosto treba da platam za poseta', 'zasto moram da plakjam za poseta',
      ],
      fee_question: [
        'sto e ovoj nadomestok', 'sto e ovaa taksa', 'sto e toa 500 denari',
        'sto e ova sega', 'kakov e ovoj nadomestok', 'za sto e ovoj nadomestok',
        'za sto e ovaa taksa', 'zosto nadomestok', 'zosto ima nadomestok',
        'zosto ima taksa', 'zosto ovaa taksa', 'sto e ova', 'sto e toa',
        'sto e ovaa cena sega', 'kakva e ovaa taksa', 'za sto plakjam',
      ],
      fee_objection_high: [
        'nadomestokot e visok', 'nadomestokot e previsok', 'visok nadomestok',
        'visoka taksa', 'taksata e visoka', 'cenata za poseta e visoka',
        'skapo e za poseta', 'previsok e nadomestokot', 'visok e nadomestokot',
        'taksata e previsoka', '500 denari e mnogu', 'mnogu e za poseta',
      ],
      fee_refusal: [
        'ne plakjam', 'ne platam', 'ne sakam da platam', 'ne sakam da plakjam',
        'nema da platam', 'nema da plakjam', 'ne plakjam za poseta',
        'ne sakam da platam za poseta', 'ne plakjam nadomestok', 'ne davam pari',
        'bez nadomestok', 'bez taksa', 'bez pari', 'odbivam da platam',
        'nema sansi da platam', 'ne plakjam taksa', 'nema sansi da plakjam',
        'ne sakam da dadam pari',
      ],
    },
    english: {
      fee_challenge_source: [
        'where is this from now', 'where is this from', 'where does this come from',
        'where does this come from now', 'where did this come from',
        'where is the fee from', 'where does the fee come from',
        'from where is this', 'where is this charge from', 'where is this 500 from',
        'where does this nonsense come from', 'where is this nonsense from',
        'where does this crap come from', 'where does this absurdity come from',
        'where does this rubbish come from', 'from where is this nonsense',
        'where does this fee come from now', 'where did this charge come from',
      ],
      fee_question_why_pay: [
        'why do i pay for a visit', 'why should i pay for a visit',
        'why do i have to pay for a visit', 'why pay for a visit',
        'why must i pay for a viewing', 'why should i pay for the visit',
      ],
      fee_question: [
        'what is this fee', 'what is this fee for', 'what is the fee',
        'what is this charge', 'what is this 500 denars', 'what are the 500 denars for',
        'why the fee', 'why this fee', 'why is there a fee', 'why are you charging',
        'the fee', 'the 500 denars', 'what is this charge for', 'what is this price now',
      ],
      fee_objection_high: [
        'the fee is too high', 'the fee is high', 'that fee is too high',
        'this fee is too high', 'the charge is too high', 'too high',
        'the viewing fee is too high', '500 denars is too high', '500 is too high',
        'this charge is too high', 'the viewing fee is really steep',
      ],
      fee_refusal: [
        "i don't pay the fee", 'i do not pay the fee', "i won't pay the fee",
        'i will not pay the fee', "i don't pay", "i won't pay",
        "i don't want to pay", 'i refuse to pay', 'i am not paying', 'not paying',
        'no fee', 'without fee', 'without the fee', "i don't pay for a visit",
        "i won't pay for a viewing", 'i will never pay the fee',
        'i am not paying the charge',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

// CLASS fee-surprise (the 12:19 capture): the client reacts to the disclosed
// viewing fee with «OVA E NESTO NOVO» / «OVA NESTO NOVO ?» — surprise at the
// practice, NOT resistance. Per AGENTS §2 the reply is the fee.why rationale
// and NO fee rung is burned. The grammar carries the copula and the copula-less
// form, both scripts and English, plus the bare-practice reaction.
export const FEE_SURPRISE_CLASS: ClassDef = {
  class: 'fee-surprise',
  file: 'data/lexicon-fee-surprise.json',
  structural_forms: ['surprise_reaction'],
  lexical: {
    cyrillic: {
      surprise_reaction: [
        'што е сега па ова', 'што е сега па ова ?', 'што е ова па сега', 'што е ова па сега ?',
        'што е сега ова', 'што е сега ова ?', 'што е ова сега', 'што е ова сега ?',
        'што е па ова', 'што е па ова ?', 'што е тоа сега', 'што е тоа па сега',
        'ова е нешто ново', 'ова е нешто ново ?', 'ова нешто ново', 'ова нешто ново ?',
        'ова е нешто ново за мене', 'ова нешто ново за мене', 'нешто ново за мене',
        'ова е нова пракса', 'ова е нова практика', 'оваа пракса е нова',
        'оваа практика е нова', 'нова пракса некоја', 'нова пракса',
        'нова правка', 'нова практика', 'ова е ново', 'ова е ново ?',
        'ова е сосема ново', 'ова е новина за мене',
        'ова е нова појава', 'ова е нова процедура',
      ],
    },
    latin: {
      surprise_reaction: [
        'sto e sega pa ova', 'sto e sega pa ova ?', 'sto e ova pa sega', 'sto e ova pa sega ?',
        'sto e sega ova', 'sto e sega ova ?', 'sto e ova sega', 'sto e ova sega ?',
        'sto e pa ova', 'sto e pa ova ?', 'sto e toa sega', 'sto e toa pa sega',
        'ova e nesto novo', 'ova e nesto novo ?', 'ova nesto novo', 'ova nesto novo ?',
        'ova e nesto novo za mene', 'ova nesto novo za mene', 'nesto novo za mene',
        'ova e nova praksa', 'ova e nova praktika', 'ovaa praksa e nova',
        'ovaa praktika e nova', 'nova praksa nekoja', 'nova praksa',
        'nova pravka', 'nova praktika', 'ova e novo', 'ova e novo ?',
        'ova e sosema novo', 'ova e novina za mene',
        'ova e nova pojava', 'ova e nova procedura',
      ],
    },
    english: {
      surprise_reaction: [
        'what is this now', 'what is this now?', 'what is that now', 'what is that now?',
        'what is this again', 'what is this again?', "what's this now", 'whats this now',
        'what is this then', 'what is all this now',
        'is this something new', 'is this something new?', 'this is something new',
        'is this new', 'is this new?', 'something new for me',
        'this is new to me', 'is this new to you', 'this is a new practice',
        'this is a new practice?', 'new practice', 'is there a viewing fee?',
        'this is new to me', 'this is something new to me', 'first time i hear about this',
        'this is a new procedure', 'this is completely new',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const FEE_NAG_NOT_CAUGHT_CLASS: ClassDef = {
  class: 'fee-nag-not-caught',
  file: 'data/lexicon-fee-nag-not-caught.json',
  structural_forms: [
    'pay_millions_until_flat', 'pay_every_flat', 'fee_too_much', 'pay_to_view',
    'strange_stance', 'universal_only_you', 'hedged_yes_nag',
  ],
  lexical: {
    cyrillic: {
      pay_millions_until_flat: [
        'па така треба да платам милиони додека да си најдам стан за мене',
        'па така треба да платам милиони додека да најдам стан',
        'така треба да платам милиони додека да си најдам стан за мене',
        'треба да платам милиони додека да си најдам стан',
        'треба да платам милиони', 'дали треба да платам милиони',
        'дали да платам милиони', 'да платам милиони', 'платам милиони',
        'плаќам милиони', 'треба ли да платам милиони', 'морам да платам милиони',
        'милиони',
      ],
      pay_every_flat: [
        'плаќам за секој стан', 'платам за секој стан', 'за секој стан плаќам',
        'за секој стан платам', 'плаќам секоја посета', 'платам секоја посета',
        'секој пат плаќам', 'секој пат платам', 'секоја посета се плаќа',
        'плаќам за секое гледање', 'за секој стан што ќе го видам плаќам',
        'плаќам додека не најдам стан',
      ],
      fee_too_much: [
        'премногу пари', 'премногу е', 'толку многу пари', 'зошто толку многу',
        'зошто толку многу пари', '500 денари е премногу', '500 денари се премногу',
        '500 е премногу', '300 денари е премногу', '300 е премногу',
        'тоа е премногу пари', 'превише е', 'висока е таксата',
        'висока е таксата?', 'висока е цената за посета',
      ],
      pay_to_view: [
        'треба да плаќам за да видам стан', 'треба да платам за да видам стан',
        'да плаќам за да видам стан', 'да платам за да видам стан',
        'плаќам за да видам стан', 'платам за да видам стан',
        'плаќам само за да погледнам', 'плаќам за разгледување', 'ова е грабеж',
        'плаќање за разгледување', 'треба да се плати за да се види станот',
        'зошто да плаќам за разгледување', 'наплаќате за посета',
        'наплаќате за посета?', 'наплаќате за посетата',
      ],
      strange_stance: [
        'држи тој став, ама чудно ми е', 'држи тој став ама чудно ми е',
        'држи го тој став, ама чудно ми е', 'држи го тој став ама чудно ми е',
        'чудно ми е', 'чудно ми е ова', 'ова ми е чудно',
        'држи тој став, но чудно ми е', 'чудно ми е за посетата',
      ],
      universal_only_you: [
        'никој не наплаќа освен вие', 'никој не наплаќа освен вас',
        'никој освен вие не наплаќа', 'само вие наплаќате',
        'само вие наплаќате за посета', 'само вие земате пари за посета',
      ],
      hedged_yes_nag: [
        'многу ви е ова ама ајде', 'многу ви е ова али ајде', 'многу ви е ова но ајде',
        'многу ви е ова ама добро', 'многу ви е ова ама во ред',
        'многу ви е ова ама ок', 'многу ви е ова ама океј',
        'многу ви е ова ама може', 'многу ви е ова ама да',
        'многу ми е ова ама ајде', 'многу ни е ова ама ајде',
        'многу е ова ама ајде', 'многу е ама ајде', 'многу е ама добро',
        'многу е ама во ред', 'многу е ама ок', 'многу е ама може',
        'скапо е ама ајде', 'скапо е ама добро', 'скапо е ама во ред',
        'скапо е ама ок', 'скапо е ама може', 'прескапо е ама ајде',
        'превише е ама ајде', 'премногу е ама ајде',
        'висока е цената ама ајде', 'висок е надоместот ама ајде',
        'голема е таксата ама ајде', 'многу ви е ова но добро',
        'многу ви е ова али добро', 'многу ви е ова ама добро е',
      ],
    },
    latin: {
      pay_millions_until_flat: [
        'pa taka treb da platam milioni dodeka da si najdam stan za mene',
        'pa taka treba da platam milioni dodeka da si najdam stan za mene',
        'pa taka treba da platam milioni dodeka da najdam stan',
        'taka treba da platam milioni dodeka da si najdam stan',
        'treba da platam milioni dodeka da si najdam stan',
        'treba da platam milioni', 'dali treba da platam milioni',
        'dali da platam milioni', 'da platam milioni', 'platam milioni',
        'plakjam milioni', 'treba li da platam milioni', 'moram da platam milioni',
        'milioni',
      ],
      pay_every_flat: [
        'plakjam za sekoj stan', 'platam za sekoj stan', 'za sekoj stan plakjam',
        'za sekoj stan platam', 'plakjam sekoja poseta', 'platam sekoja poseta',
        'sekoj pat plakjam', 'sekoj pat platam', 'sekoja poseta se plakja',
        'plakjam za sekoe gledanje', 'za sekoj stan sto ke go vidam plakjam',
        'plakjam dodeka ne najdam stan',
      ],
      fee_too_much: [
        'premnogu pari', 'premnogu e', 'tolku mnogu pari', 'zosto tolku mnogu',
        'zosto tolku mnogu pari', '500 denari e premnogu', '500 denari se premnogu',
        '500 e premnogu', '300 denari e premnogu', '300 e premnogu',
        'toa e premnogu pari', 'previshe e', 'visoka e taksata',
        'visoka e taksata?', 'visoka e cenata za poseta',
      ],
      pay_to_view: [
        'treba da plakjam za da vidam stan', 'treba da platam za da vidam stan',
        'da plakjam za da vidam stan', 'da platam za da vidam stan',
        'plakjam za da vidam stan', 'platam za da vidam stan',
        'plakjam samo za da poglednam', 'plakjam za razgleduvanje', 'ova e grabezh',
        'plakjanje za razgleduvanje', 'treba da se plati za da se vidi stanot',
        'zosto da plakjam za razgleduvanje', 'naplakjate za poseta',
        'naplakjate za poseta?', 'naplakjate za posetata',
      ],
      strange_stance: [
        'drzi toj stav, ama cudno mi e', 'drzi toj stav ama cudno mi e',
        'drzi go toj stav, ama cudno mi e', 'drzi go toj stav ama cudno mi e',
        'cudno mi e', 'cudno mi e ova', 'ova mi e cudno',
        'drzi toj stav, no cudno mi e', 'cudno mi e za posetata',
      ],
      universal_only_you: [
        'nikoj ne naplakja osven vie', 'nikoj ne naplakja osven vas',
        'nikoj osven vie ne naplakja', 'samo vie naplakjate',
        'samo vie naplakjate za poseta', 'samo vie zemate pari za poseta',
      ],
      hedged_yes_nag: [
        'mnogu vi e ova ama ajde', 'mnogu vi e ova ali ajde', 'mnogu vi e ova no ajde',
        'mnogu vi e ova ama dobro', 'mnogu vi e ova ama vo red',
        'mnogu vi e ova ama ok', 'mnogu vi e ova ama okej',
        'mnogu vi e ova ama moze', 'mnogu vi e ova ama da',
        'mnogu mi e ova ama ajde', 'mnogu ni e ova ama ajde',
        'mnogu e ova ama ajde', 'mnogu e ama ajde', 'mnogu e ama dobro',
        'mnogu e ama vo red', 'mnogu e ama ok', 'mnogu e ama moze',
        'skapo e ama ajde', 'skapo e ama dobro', 'skapo e ama vo red',
        'skapo e ama ok', 'skapo e ama moze', 'preskapo e ama ajde',
        'previshe e ama ajde', 'premnogu e ama ajde',
        'visoka e cenata ama ajde', 'visok e nadomestokot ama ajde',
        'golema e taksata ama ajde', 'mnogu vi e ova no dobro',
        'mnogu vi e ova ali dobro', 'mnogu vi e ova ama dobro e',
      ],
    },
    english: {
      pay_millions_until_flat: [
        'should i pay millions until i find a flat',
        'should i pay millions until i find a flat for myself',
        'so i should pay millions until i find a flat',
        'so i have to pay millions until i find a flat',
        'i pay millions until i find a flat', 'pay millions until i find a flat',
        'should i pay millions', 'pay millions', 'so i have to pay millions',
        'do i have to pay millions', 'i have to pay millions', 'millions',
      ],
      pay_every_flat: [
        'i pay for every flat', 'i pay for every flat i see', 'i pay every time',
        'i pay each time', 'pay for every flat', 'pay every time', 'pay each time',
        'every flat costs me 500', 'every viewing costs 500',
        'i pay every time i see a flat', 'i pay until i find a flat',
      ],
      fee_too_much: [
        'the fee is too much', 'the fee is too much money', 'too much money',
        'why so much', 'why so much money', 'that is too much money',
        '500 is too much', '500 denars is too much', '300 is too much',
        '300 denars is too much', 'this is too expensive', 'this is too much',
        'the visit fee is high', 'the visit fee is too high',
      ],
      pay_to_view: [
        'i have to pay to see a flat', 'do i have to pay to see a flat',
        'i pay to see a flat', 'i pay to view a flat', 'pay to see a flat',
        'pay to view a flat', 'pay just to look', 'i pay just to look',
        "i don't want to pay to see a flat", 'this is a rip off',
        'why should i pay to view a flat', 'you are charging too much',
        'you charge for a visit', 'do you charge for a visit',
        'you charge for a viewing', 'why do i pay for a visit',
      ],
      strange_stance: [
        "it's strange to me", 'it is strange to me', 'that is strange to me',
        'strange to me', 'keep that stance, but it is strange to me',
        'keep that stance but it is strange to me', 'that seems strange to me',
      ],
      universal_only_you: [
        'nobody charges except you', 'nobody charges but you',
        'no one charges except you', 'only you charge',
        'only you charge for a visit', 'everyone else is free',
      ],
      hedged_yes_nag: [
        'this is too much for you but okay', 'it is too much for you but okay',
        'a lot for you but okay', 'too much for you but okay',
        'too much but okay', 'too much but fine', 'too much but ok',
        'too much but alright', 'too expensive but okay', 'too expensive but fine',
        'too expensive but ok', 'too expensive for you but okay',
        'expensive but okay', 'expensive but fine', 'expensive but ok',
        'pricey but okay', 'a bit expensive but okay',
        'that is a lot but okay', 'that is too much but okay',
        'this is expensive but okay', 'too much money but okay',
        'too much money but fine',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const PRICE_CHANGE_NAG_CLASS: ClassDef = {
  class: 'price-change-nag',
  file: 'data/lexicon-price-change-nag.json',
  structural_forms: [
    'old_price_quoted', 'two_prices', 'why_different', 'saw_other_price', 'price_changed_complaint',
  ],
  lexical: {
    cyrillic: {
      old_price_quoted: [
        'па кај вас е по цена од 131000',
        'кај вас е по цена од 131000',
        'кај вас беше по цена од 131000',
        'кај вас на оглас е по цена од 131000',
        'кај вас цената беше 131000',
        'кај вас беше цената 131000 евра',
        'на оглас е по цена од 131000',
        'на огласот е по цена од 131000',
        'на огласот беше по цена од 131000',
        'на огласот пишуваше 131000',
        'на оглас пишува 131000',
        'на оглас пишуваше по цена од 131000',
        'на огласот стоеше цена од 131000',
        'на оглас е 131000 евра',
        'во огласот беше 131000',
      ],
      two_prices: [
        'како може да го продавате по една цена и сега одеднаш по друга',
        'како може да го продавате по една цена а сега одеднаш по друга',
        'како може да го продавате по една цена и сега по друга',
        'како може да го продавате по една цена а сега по друга',
        'како може по една цена и сега одеднаш по друга',
        'како може по една цена а сега по друга',
        'продавате по една цена и сега одеднаш по друга',
        'по една цена сега одеднаш по друга',
        'како може да го нудите по една цена и сега по друга',
      ],
      why_different: [
        'како до вчера беше по друга цена',
        'како до вчера беше друга цена',
        'како до вчера беше по друга цена сега е по друга',
        'зошто до вчера беше по друга цена',
        'до вчера беше по друга цена',
        'до вчера цената беше друга',
        'како сега е друга цена',
        'зошто сега е друга цената',
        'зошто цената е друга сега',
        'како до вчера беше една цена а сега друга',
        'зошто различна цена',
        'зошто е различна цената',
        'зошто е различна цена',
        'зошто цената е различна',
        'како е различна цената',
      ],
      saw_other_price: [
        'на оглас е друга цена',
        'на огласот е друга цена',
        'на огласиве е по друга цена',
        'на огласот пишува друга цена',
        'на оглас пишува друга цена',
        'на огласот пишуваше друга цена',
        'на огласот стои друга цена',
        'јас го видов станот по друга цена',
        'го видов станот по друга цена',
        'видов стан по друга цена',
        'го видов по друга цена',
        'на оглас беше друга цена',
        'на оглас е поинаква цена',
        'на огласот е различна цена',
        'на оглас пишува друга цена а вие барате друга',
        'не го видов јас по таа цена',
        'не го видов по таа цена',
        'јас не го видов по таа цена',
        'не видов по таа цена',
        'не го видов станот по таа цена',
      ],
      price_changed_complaint: [
        'зошто ја сменивте цената',
        'како ја сменивте цената',
        'зошто е поскапа од огласот',
        'цената е поскапа од огласот',
        'зошто е цената поскапа од огласот',
        'цената е сменета',
        'цената се смени одеднаш',
        'зошто цената е променета',
        'зошто одеднаш цената е друга',
        'како може цената да се смени',
        'не е истата цена како на оглас',
        'цената не е истата како на оглас',
        'на оглас беше поевтина',
        'на огласот беше поевтина цена',
      ],
    },
    latin: {
      old_price_quoted: [
        'pa kaj vas e po cena od 131000',
        'kaj vas e po cena od 131000',
        'kaj vas beshe po cena od 131000',
        'kaj vas na oglas e po cena od 131000',
        'kaj vas cenata beshe 131000',
        'kaj vas beshe cenata 131000 evra',
        'na oglas e po cena od 131000',
        'na oglasot e po cena od 131000',
        'na oglasot beshe po cena od 131000',
        'na oglasot pishuvashe 131000',
        'na oglas pishuva 131000',
        'na oglas pishuvashe po cena od 131000',
        'na oglasot stoeshe cena od 131000',
        'na oglas e 131000 evra',
        'vo oglasot beshe 131000',
      ],
      two_prices: [
        'kako moze da go prodavate po edna cena i sega odednas po druga',
        'kako moze da go prodavate po edna cena a sega odednas po druga',
        'kako moze da go prodavate po edna cena i sega po druga',
        'kako moze da go prodavate po edna cena a sega po druga',
        'kako moze po edna cena i sega odednas po druga',
        'kako moze po edna cena a sega po druga',
        'prodavate po edna cena i sega odednas po druga',
        'po edna cena sega odednas po druga',
        'kako moze da go nudite po edna cena i sega po druga',
      ],
      why_different: [
        'kako do vcera bese po druga cena',
        'kako do vcera beshe po druga cena',
        'kako do vcera bese druga cena',
        'zosto do vcera bese po druga cena',
        'do vcera bese po druga cena',
        'do vcera cenata bese druga',
        'kako sega e druga cena',
        'zosto sega e drugata cena',
        'zosto cenata e druga sega',
        'kako do vcera bese edna cena a sega druga',
        'zosto razlicna cena',
        'zosto e razlicna cenata',
        'zosto e razlicna cena',
        'zosto cenata e razlicna',
        'kako e razlicna cenata',
      ],
      saw_other_price: [
        'na oglas e druga cena',
        'na oglasot e druga cena',
        'na oglasive e po druga cena',
        'na oglasot pishuva druga cena',
        'na oglas pishuva druga cena',
        'na oglasot pishuvashe druga cena',
        'na oglasot stoi druga cena',
        'jas go vidov stanot po druga cena',
        'go vidov stanot po druga cena',
        'vidov stan po druga cena',
        'go vidov po druga cena',
        'na oglas beshe druga cena',
        'na oglas e poinakva cena',
        'na oglasot e razlicna cena',
        'na oglasot pishuva druga cena a vie barate druga',
        'ne go vidov jas po taa cena',
        'ne go vidov po taa cena',
        'jas ne go vidov po taa cena',
        'ne vidov po taa cena',
        'ne go vidov stanot po taa cena',
      ],
      price_changed_complaint: [
        'zosto ja smenivte cenata',
        'kako ja smenivte cenata',
        'zosto e poskapa od oglasot',
        'cenata e poskapa od oglasot',
        'zosto e cenata poskapa od oglasot',
        'cenata e smeneta',
        'cenata se smeni odednas',
        'zosto cenata e promeneta',
        'zosto odednas cenata e druga',
        'kako moze cenata da se smeni',
        'ne e istata cena kako na oglas',
        'cenata ne e istata kako na oglas',
        'na oglas beshe poevtina',
        'na oglasot beshe poevtina cena',
      ],
    },
    english: {
      old_price_quoted: [
        'at your place it is priced at 131000',
        'at your agency it was priced at 131000',
        'on the ad it says 131000',
        'on the ad the price is 131000',
        'on the ad it was 131000',
        'in the ad the price was 131000',
        'the ad says 131000',
        'it was priced at 131000 on the ad',
      ],
      two_prices: [
        'how can you sell it at one price and now suddenly at another',
        'how can you sell it at one price and now at another',
        'how can you offer it at one price and now suddenly at another price',
        'you sell it at one price and now suddenly at another price',
        'one price before and now suddenly another price',
        'one price then and now a different price',
      ],
      why_different: [
        'why was it a different price until yesterday',
        'how come it was a different price until yesterday',
        'until yesterday it was a different price',
        'why is the price different now',
        'why is the price suddenly different',
        'how is the price different now',
        'why is the price different',
        'why is there a different price',
        'why a different price',
      ],
      saw_other_price: [
        'on the ad it is a different price',
        'on the ad the price is different',
        'the ad shows a different price',
        'the ad says a different price',
        'i saw the flat at a different price',
        'i saw the apartment at a different price',
        'i saw it at another price',
        'on the ad there is another price',
        'the price on the ad is different',
        'the ad has a different price',
        'i did not see it at that price',
        'i did not see it for that price',
        'i never saw it at that price',
        'did not see it at that price',
      ],
      price_changed_complaint: [
        'why did you change the price',
        'how did you change the price',
        'why is it more expensive than the ad',
        'the price is higher than the ad',
        'why is the price higher than the ad',
        'the price has changed suddenly',
        'why has the price changed',
        'why is the price different all of a sudden',
        'how can the price change',
        'the price is not the same as on the ad',
        'it was cheaper on the ad',
        'the ad had a cheaper price',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const OWNER_PRICE_CHANGE_CLASS: ClassDef = {
  class: 'owner-price-change',
  file: 'data/lexicon-owner-price-change.json',
  structural_forms: ['old_price_new_price', 'new_price_stated', 'price_changed_generic', 'price_same', 'new_price_number_only', 'price_change_with_term', 'price_change_with_time_yes', 'price_change_with_time_no', 'availability_price_changed', 'availability_price_same', 'availability_term_price_yes', 'availability_term_price_no', 'availability_term_price_counter', 'still_available_price_changed'],
  lexical: {
    cyrillic: {
      old_price_new_price: [
        'тоа е стара цена. станот се продава сега за 182000',
        'тоа е стара цена станот се продава сега за 182000',
        'тоа е старата цена. станот се продава сега за 182000',
        'тоа е стара цена. се продава сега за 182000',
        'тоа е стара цена, станот се продава за 182000',
        'тоа е стара цена. станот сега се продава за 182000',
        'стара цена. станот се продава сега за 182000',
        'тоа е старата цена. цената на станот сега е 131000',
        'тоа е стара цена. цената на станот е сега 131000',
        'тоа е старата цена. цената на станот е сега 131000',
        'здраво тоа е стара цена. цената на станот е сега 131000',
        'здраво тоа е старата цена. цената на станот е сега 131000',
        'цената на станот е сега 131000', 'цената на станот сега е 131000',
        'старата цена. цената на станот е сега 131000',
        'ама не е таа цена . сега се продава за 180000',
        'ама не е таа цена. сега се продава за 180000',
        'не е таа цена . сега се продава за 180000',
        'не е таа цена. сега се продава за 180000',
        'ама не е таа цена сега се продава за 180000',
        'не е таа цена сега се продава за 180000',
      ],
      new_price_stated: [
        'цената е променета. го намалив на 180000', 'цената е променета. ја намалив на 180000',
        'цената е намалена на 180000', 'цената ја намалив на 180000',
        'cena e promeneta. go namaliv na 180000', 'cena e promeneta. ja namaliv na 180000',
        'новата цена е 182000', 'нова цена е 182000', 'цената е сега 182000',
        'цената сега е 182000', 'цената сега изнесува 182000', 'сега цената е 182000',
        'станот се продава сега за 182000', 'станот сега се продава за 182000',
        'станот сега е 182000', 'корекција на цената на 182000',
        'новата цена изнесува 182000', 'новата цена е 182.000',
        'цената сега е 174000', 'цената сега изнесува 174000', 'новата цена е 174000',
      ],
      price_same: [
        'цената е иста', 'цената останува иста', 'иста е цената',
        'цената не се смени', 'цената не е променета', 'цената е непроменета',
      ],
      price_changed_generic: [
        'цената се смени', 'цената се промени', 'цената е променета',
        'новата цена е', 'има корекција на цената', 'корекција на цената',
        'нова цена', 'сопственикот ја смени цената', 'сопственикот ја промени цената',
        'цената се менува', 'станот има нова цена',
        'тоа е старата цена', 'тоа е стара цена', 'ова е старата цена',
        'старата цена е',
        'ти реков дека цената е променета', 'ви реков дека цената е променета',
        'ве кажав дека цената е променета', 'кажав дека цената е променета',
        'цената е променета веќе', 'веќе ви реков цената е променета',
      ],
      new_price_number_only: [
        '135000', '135.000', '135,000', '135 000',
        '135000 евра', '135000 евра.',
        'цената е 135000', 'новата цена е 135000', 'нова цена е 135000',
        'новата чиста цена е 135000', 'чистата цена е 135000',
        'новата цена е 135.000', 'цената е 135.000',
        'чистата цена е 135,000', 'цената е 135 000',
      ],
      price_change_with_term: [
        'не можам во 4. можам во 5. и цената е сега 135000 за станот',
        'не можам во 4. можам во 5. цената е сега 135000',
        'можам во 5. цената е сега 135000 за станот',
        'можам во 5 и цената сега е 135000',
      ],
      price_change_with_time_yes: [
        'да, цената е сега 135000. терминот е во ред',
        'да, терминот е во ред. цената е сега 135000',
        'да, добар е терминот. цената е сега 135000',
        'се согласувам со терминот. цената е сега 135000',
        'потврдено, терминот е во ред. цената е сега 135000',
      ],
      price_change_with_time_no: [
        'не можам тој термин. цената е сега 135000',
        'не можам во тој термин. цената е сега 135000',
        'не ми одговара терминот. цената е сега 135000',
        'не, тој термин не ми одговара. цената е сега 135000',
        'не можам тој термин. новата цена е 135000',
      ],
      availability_price_changed: [
        'достапен е, цената е сега 135000',
        'достапна е, цената е сега 135000',
        'достапен е. цената е сега 135000',
        'слободен е, цената е сега 135000',
        'достапен е, новата цена е 135000',
        'достапен е, новата чиста цена е 135000',
        'станoт е достапен, цената е сега 135000',
      ],
      availability_price_same: [
        'достапен е, цената е иста',
        'достапна е, цената е иста',
        'достапен е, цената останува иста',
        'достапна е, цената останува иста',
        'достапен е, цената не се смени',
        'слободен е, цената е иста',
      ],
      availability_term_price_yes: [
        'достапен е, терминот е во ред, цената е сега 135000',
        'достапен е, да, терминот е во ред. цената е сега 135000',
        'достапна е, терминот е во ред. цената е сега 135000',
        'достапен е, добар е терминот, цената е сега 135000',
        'слободен е, терминот е во ред. цената е сега 135000',
      ],
      availability_term_price_no: [
        'достапен е, не можам тој термин. цената е сега 135000',
        'достапен е, не ми одговара терминот. цената е сега 135000',
        'достапна е, не можам тој термин. цената е сега 135000',
        'достапен е, тој термин не ми одговара. цената е сега 135000',
        'слободен е, не можам тој термин. цената е сега 135000',
      ],
      availability_term_price_counter: [
        'достапен е, можам во 6, цената е сега 135000',
        'достапен е, можам во 18:00, цената е сега 135000',
        'достапен е, можам во 18, цената е сега 135000',
        'достапна е, можам во 6. цената е сега 135000',
        'слободен е, можам во 6, цената е сега 135000',
      ],
      still_available_price_changed: [
        'види станот го имам уште ама сега цената му е 130000',
        'станот го имам уште ама сега цената му е 130000',
        'станот го имам уште но сега цената му е 130000',
        'станот го имам уште а сега цената му е 130000',
        'станот сè уште го имам ама сега цената му е 130000',
        'станот уште го имам ама сега цената му е 130000',
        'го имам станот уште ама сега цената е 130000',
        'станот е сè уште достапен ама сега цената му е 130000',
        'станот е уште достапен ама сега цената му е 130000',
        'уште го имам станот ама цената е 130000',
        'уште го имам станот но цената е 130000',
        'уште го имам станот, цената е 130000',
      ],
    },
    latin: {
      price_change_with_term: [
        'ne mozam vo 4. mozam vo 5. i cenata e sea 135000 za stanot',
        'ne mozam vo 4 . mozam vo 5. i cenata e sea 135000 za stanot',
        'mozam vo 5. cenata e sega 135000 za stanot',
        'mozam vo 5 i cenata e sega 135000',
      ],
      price_change_with_time_yes: [
        'da, cenata e sega 135000. terminot e vo red',
        'da, terminot e vo red. cenata e sega 135000',
        'da, dobar e terminot. cenata e sega 135000',
        'se soglasuvam so terminot. cenata e sega 135000',
        'potvrdeno, terminot e vo red. cenata e sega 135000',
      ],
      price_change_with_time_no: [
        'ne mozam toj termin. cenata e sega 135000',
        'ne mozam vo toj termin. cenata e sega 135000',
        'ne mi odgovara terminot. cenata e sega 135000',
        'ne, toj termin ne mi odgovara. cenata e sega 135000',
        'ne mozam toj termin. novata cena e 135000',
      ],
      availability_price_changed: [
        'dostapen e, cenata e sega 135000',
        'dostapna e, cenata e sega 135000',
        'dostapen e. cenata e sega 135000',
        'sloboden e, cenata e sega 135000',
        'dostapen e, novata cena e 135000',
        'dostapen e, novata cista cena e 135000',
        'stanot e dostapen, cenata e sega 135000',
      ],
      availability_price_same: [
        'dostapen e, cenata e ista',
        'dostapna e, cenata e ista',
        'dostapen e, cenata ostanuva ista',
        'dostapna e, cenata ostanuva ista',
        'dostapen e, cenata ne se smeni',
        'sloboden e, cenata e ista',
      ],
      availability_term_price_yes: [
        'dostapen e, terminot e vo red, cenata e sega 135000',
        'dostapen e, da, terminot e vo red. cenata e sega 135000',
        'dostapna e, terminot e vo red. cenata e sega 135000',
        'dostapen e, dobar e terminot, cenata e sega 135000',
        'sloboden e, terminot e vo red. cenata e sega 135000',
      ],
      availability_term_price_no: [
        'dostapen e, ne mozam toj termin. cenata e sega 135000',
        'dostapen e, ne mi odgovara terminot. cenata e sega 135000',
        'dostapna e, ne mozam toj termin. cenata e sega 135000',
        'dostapen e, toj termin ne mi odgovara. cenata e sega 135000',
        'sloboden e, ne mozam toj termin. cenata e sega 135000',
      ],
      availability_term_price_counter: [
        'dostapen e, mozam vo 6, cenata e sega 135000',
        'dostapen e, mozam vo 18:00, cenata e sega 135000',
        'dostapen e, mozam vo 18, cenata e sega 135000',
        'dostapna e, mozam vo 6. cenata e sega 135000',
        'sloboden e, mozam vo 6, cenata e sega 135000',
      ],
      still_available_price_changed: [
        'vidi stanot go imam uste ama sega cenata mu e 130000',
        'stanot go imam uste ama sega cenata mu e 130000',
        'stanot go imam uste no sega cenata mu e 130000',
        'stanot go imam uste a sega cenata mu e 130000',
        'stanot se uste go imam ama sega cenata mu e 130000',
        'stanot uste go imam ama sega cenata mu e 130000',
        'go imam stanot uste ama sega cenata e 130000',
        'stanot e se uste dostapen ama sega cenata mu e 130000',
        'stanot e uste dostapen ama sega cenata mu e 130000',
        'uste go imam stanot ama cenata e 130000',
        'uste go imam stanot no cenata e 130000',
      ],
      old_price_new_price: [
        'toa e stara cena. stanot se prodava sega za 182000',
        'toa e stara cena stanot se prodava sega za 182000',
        'toa e starata cena. stanot se prodava sega za 182000',
        'toa e stara cena. se prodava sega za 182000',
        'toa e stara cena, stanot se prodava za 182000',
        'toa e stara cena. stanot sega se prodava za 182000',
        'stara cena. stanot se prodava sega za 182000',
        'toa e starata cena. cenata na stanot e sega 131000',
        'toa e stara cena. cenata na stanot e sega 131000',
        'toa e stara cena . cenata na stanot e sega 131000',
        'toa e starata cena . cenata na stanot e sega 131000',
        'zdravo toa e stara cena . cenata na stanot e sega 131000',
        'zdravo toa e starata cena . cenata na stanot e sega 131000',
        'cenata na stanot e sega 131000', 'cenata na stanot sega e 131000',
        'starata cena. cenata na stanot e sega 131000',
        'ama ne e taa cena . sega se prodava za 180000',
        'ama ne e taa cena. sega se prodava za 180000',
        'ne e taa cena . sega se prodava za 180000',
        'ne e taa cena. sega se prodava za 180000',
        'ama ne e taa cena sega se prodava za 180000',
        'ne e taa cena sega se prodava za 180000',
      ],
      new_price_stated: [
        'novata cena e 182000', 'nova cena e 182000', 'cenata sega e 182000',
        'cenata e sega 182000', 'cenata sega iznesuva 182000', 'sega cenata e 182000',
        'stanot se prodava sega za 182000', 'stanot sega se prodava za 182000',
        'stanot sega e 182000', 'korekcija na cenata na 182000',
        'novata cena iznesuva 182000', 'novata cena e 182.000',
        'cenata sega e 174000', 'cenata sega iznesuva 174000', 'novata cena e 174000',
      ],
      price_same: [
        'cenata e ista', 'cenata ostanuva ista', 'istata e cenata',
        'cenata ne se smeni', 'cenata ne e promeneta', 'cenata e nepromeneta',
      ],
      price_changed_generic: [
        'cenata se smeni', 'cenata se promeni', 'cenata e promeneta',
        'novata cena e', 'ima korekcija na cenata', 'korekcija na cenata',
        'nova cena', 'sopstvenikot ja smeni cenata', 'sopstvenikot ja promeni cenata',
        'cenata se menuva', 'stanot ima nova cena',
        'toa e starata cena', 'toa e stara cena', 'ova e starata cena',
        'starata cena e',
        'ti rekov deka cenata e promeneta', 'vi rekov deka cenata e promeneta',
        've kazav deka cenata e promeneta', 'kazav deka cenata e promeneta',
        'cenata e promeneta vekje', 'vekje vi rekov cenata e promeneta',
      ],
      new_price_number_only: [
        '135000', '135.000', '135,000', '135 000',
        '135000 evra', '135000 eur', '135000 euros',
        'cenata e 135000', 'novata cena e 135000', 'nova cena e 135000',
        'novata cista cena e 135000', 'cistata cena e 135000',
        'cenata e 135.000', 'novata cena e 135 000',
      ],
    },
    english: {
      old_price_new_price: [
        'that is the old price. the flat is now sold for 182000',
        'that is the old price the flat is now sold for 182000',
        'that is the old price. the flat is now selling for 182000',
        'that is the old price. the flat is now on sale for 182000',
        'the old price is no longer valid. the flat is now sold for 182000',
        'that is the old price. the apartment is now sold for 182000',
        'old price. the flat is now sold for 182000',
        'that is the old price. the price of the flat is now 131000',
        'that is the old price . the price of the flat is now 131000',
        'hello that is the old price. the price of the flat is now 131000',
        'the price of the flat is now 131000', 'the flat price is now 131000',
        'no, that is not the price. it is now selling for 180000',
        'that is not the price. it now sells for 180000',
        'that is not the price. it is now selling for 180000',
        'but that is not the price. it is now for sale at 180000',
        'that is not the price now selling for 180000',
      ],
      new_price_stated: [
        'the new price is 182000', 'new price is 182000', 'new price 182000',
        'the price is now 182000', 'the price is now 182,000',
        'the new price is 182,000', 'the price is now 182.000',
        'the flat is now sold for 182000', 'the flat is now selling for 182000',
        'the flat now costs 182000', 'price correction to 182000',
        'the price changed to 182000', 'now the price is 182000',
        'the price is now 174000', 'the new price is 174000',
      ],
      price_changed_generic: [
        'the price changed', 'the price has changed', 'price changed',
        'price correction', 'price adjustment', 'the owner changed the price',
        'the owner corrected the price', 'new price', 'the flat has a new price',
        'the price is different now', 'the price was updated',
        'the new price is', 'the price is now',
        'that is the old price', 'that is an old price',
        'i told you the price is changed', 'i told you the price changed',
        'i already told you the price changed', 'i told you the price has changed',
        'the price is already changed', 'i said the price is changed',
      ],
      price_same: [
        'the price is the same', 'the price is unchanged', 'the price did not change',
        'the price has not changed', 'same price', 'the price stays the same',
      ],
      new_price_number_only: [
        '135000', '135.000', '135,000', '135 000',
        '135000 eur', '135000 euros',
        'the price is 135000', 'the new price is 135000', 'new price 135000',
        'clean price 135000', 'the clean price is 135000',
        'the new clean price is 135000',
        'the price is 135.000', 'the price is 135,000',
      ],
      price_change_with_term: [
        'i cannot at 4. i can at 5. and the price is now 135000 for the flat',
        'i can at 5 and the price is now 135000',
        'i can do 5 and the price is now 135000',
        'i can make it at 5 and the price is now 135000',
      ],
      price_change_with_time_yes: [
        'yes, the visit time works for me. the new price is 135000',
        'yes, the time is fine. the new price is 135000',
        'i confirm the time. the new price is 135000',
        'yes, the time is okay. the new price is 135000',
      ],
      price_change_with_time_no: [
        'no, i cannot do that time. the new price is 135000',
        'i cannot make that time. the new price is 135000',
        'that time does not work for me. the new price is 135000',
        'no, that time is not good. the new price is 135000',
      ],
      availability_price_changed: [
        'it is available, the price is now 135000',
        'available, the price is now 135000',
        'still available, the price is now 135000',
        'it is available, the new price is 135000',
        'the flat is available, the price is now 135000',
        'it is available. the price is now 135000',
      ],
      availability_price_same: [
        'it is available, the price is the same',
        'available, the price is the same',
        'it is available, the price is unchanged',
        'still available, the price is unchanged',
        'the flat is available, the price did not change',
        'it is available, the price stays the same',
      ],
      availability_term_price_yes: [
        'it is available, the time is fine, the new price is 135000',
        'it is available, the time works for me, the price is now 135000',
        'available, the time is okay, the new price is 135000',
        'it is available, yes, the time is fine, the new price is 135000',
        'the flat is available, the time is fine, the price is now 135000',
      ],
      availability_term_price_no: [
        'it is available, i cannot do that time, the new price is 135000',
        'it is available, that time does not work for me, the price is now 135000',
        'available, i cannot make that time, the new price is 135000',
        'it is available, the time is not good, the price is now 135000',
        'the flat is available, i cannot do that time, the price is now 135000',
      ],
      availability_term_price_counter: [
        'it is available, i can at 6, the price is now 135000',
        'it is available, i can at 18:00, the price is now 135000',
        'available, i can at 6, the new price is 135000',
        'it is available, i can do 6, the price is now 135000',
        'the flat is available, i can at 6, the new price is 135000',
      ],
      still_available_price_changed: [
        'look i still have the flat but the price is now 130000',
        'i still have the flat but the price is now 130000',
        'i still have the flat, but now its price is 130000',
        'the flat is still available but the price is now 130000',
        'the flat is still available, but the new price is 130000',
        'still available, but the price is now 130000',
        'i still have the apartment but the price is now 130000',
        'the apartment is still available but the price is now 130000',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const OWNER_AVAILABILITY_NOT_CAUGHT_CLASS: ClassDef = {
  class: 'owner-availability-not-caught',
  file: 'data/lexicon-owner-availability-not-caught.json',
  structural_forms: ['still_available', 'not_available_or_sold'],
  lexical: {
    cyrillic: {
      still_available: [
        'уште не сум го продал', 'уште не сум ја продал', 'уште не е продадено',
        'уште не е продаден', 'уште не е продадена', 'уште го имам',
        'уште ја имам', 'сè уште го имам', 'се уште го имам',
        'сè уште е достапно', 'се уште е достапно', 'сè уште е достапен',
        'се уште е достапен', 'достапно', 'достапна', 'достапен', 'слободно',
        'слободна', 'слободен', 'уште е достапно', 'уште е достапен',
        'уште е слободно', 'сè уште е слободно', 'го имам уште', 'ја имам уште',
        'сè уште е на продажба', 'уште се продава', 'се уште се продава',
        'не е продадено', 'не е продаден', 'не е продадена',
        'исте го имаме станот', 'исте го имаме', 'го имаме станот',
        'уште го имам станот', 'уште го имаме станот', 'сè уште го имам станот',
        'се уште го имам станот', 'станот уште го имам', 'станот сè уште го имам',
        'го имам станот уште', 'уште ја имам куќата', 'куќата уште ја имам',
        'уште е достапен станот', 'станот е уште достапен', 'станот е сè уште достапен',
        'уште не сум го продал станот', 'уште не е продаден станот',
        'станот уште не е продаден',         'уште го имам апартманот', 'уште ја имаме недвижноста',
        'уште не сум го дал', 'уште не сум го дала', 'уште не сум ја дал',
        'уште не сум ја дала', 'уште не сме го дале', 'не сум го дал',
        'не сум го дала', 'не сум ја дал', 'не сум ја дала', 'не сме го дале',
        'не е даден', 'не е дадена', 'не е дадено', 'уште не е даден',
        'уште не е дадена', 'уште не е дадено', 'уште не сум го дал станот',
        'уште не сум ја дала куќата', 'не сум го дал станот',
        'не сме го дале станот', 'уште е мој', 'уште е моја', 'уште е мое',
        'уште е наш', 'уште е наша', 'уште е наше', 'уште е мојот стан',
        'уште е мојата куќа', 'мој', 'моја', 'мое', 'мои', 'наш', 'наша', 'наше', 'наши',
        'мојот стан', 'мојата куќа', 'мојата недвижност', 'станот е мој',
        'куќата е моја', 'не е продаден - а', 'не е продадена - а',
        'не е продадено - а', 'не е продаден а', 'не е продадена а',
        'не е продадено а', 'во моја сопственост е', 'во моја сопственост',
        'моја сопственост', 'во мојата сопственост', 'во наша сопственост е',
        'во наша сопственост', 'наша сопственост', 'во нашата сопственост',
        'во сопственост е', 'во сопственост', 'сопственост', 'сопственоста',
        'во моја сопственост е станот', 'станот е во моја сопственост',
        'станот е во наша сопственост', 'куќата е моја сопственост',
        'во моја сопственост е куќата',
      ],
      not_available_or_sold: [
        'продадено', 'продаден', 'продадена', 'продадено е', 'продаден е',
        'продадена е', 'станот е продаден', 'веќе е продаден', 'веќе е продадена',
        'веќе е продадено', 'не е достапно', 'не е достапен', 'не е достапна',
        'веќе не е достапно', 'веќе не е достапен', 'веќе не е достапна',
        'нема веќе', 'повеќе не е достапно', 'повеќе не е достапен',
        'повеќе не е достапна', 'не се продава', 'не е на продажба',
        'издадено', 'издаден', 'издадена', 'под опција', 'резервирано',
        'резервиран', 'резервирана', 'го немаме', 'ја немаме',
        'ја немаме повеќе', 'го немаме повеќе',
        'го немаме станот', 'станот го немаме', 'станот го немаме повеќе',
        'ја немаме куќата', 'куќата ја немаме', 'веќе го продадов станот',
        'го продадов станот', 'станот го продадов', 'продаден е станот',
        'веќе е продаден станот', 'станот не е достапен', 'не е достапен станот',
        'станот веќе не е достапен', 'веќе не е достапен станот',
        'станот е издаден', 'издаден е станот', 'станот е резервиран',
        'резервиран е станот', 'станот е под опција', 'под опција е станот',
      ],
    },
    latin: {
      still_available: [
        'uste ne sum go prodal', 'uste ne sum ja prodal', 'uste ne e prodadeno',
        'uste ne e prodaden', 'uste ne e prodadena', 'uste go imam',
        'uste ja imam', 'se uste go imam', 'se uste e dostapno',
        'se uste e dostapen', 'dostapno', 'dostapna', 'dostapen', 'slobodno',
        'slobodna', 'sloboden', 'uste e dostapno', 'uste e dostapen',
        'uste e slobodno', 'se uste e slobodno', 'go imam uste', 'ja imam uste',
        'se uste e na prodazba', 'uste se prodava', 'se uste se prodava',
        'ne e prodadeno', 'ne e prodaden', 'ne e prodadena',
        'iste go imame stanot', 'iste go imame', 'go imame stanot',
        'uste go imam stanot', 'uste go imame stanot', 'se uste go imam stanot',
        'stanot uste go imam', 'stanot se uste go imam', 'go imam stanot uste',
        'uste ja imam kukjata', 'kukjata uste ja imam', 'uste e dostapen stanot',
        'stanot e uste dostapen', 'stanot e se uste dostapen',
        'uste ne sum go prodal stanot', 'uste ne e prodaden stanot',
        'stanot uste ne e prodaden', 'uste go imam apartmanot', 'uste ja imame nedviznosta',
        'uste ne sum go dal', 'uste ne sum go dala', 'uste ne sum ja dal',
        'uste ne sum ja dala', 'uste ne sme go dale', 'ne sum go dal',
        'ne sum go dala', 'ne sum ja dal', 'ne sum ja dala', 'ne sme go dale',
        'ne e daden', 'ne e dadena', 'ne e dadeno', 'uste ne e daden',
        'uste ne e dadena', 'uste ne e dadeno', 'uste ne sum go dal stanot',
        'uste ne sum ja dala kukjata', 'ne sum go dal stanot',
        'ne sme go dale stanot', 'uste e moj', 'uste e moja', 'uste e moe',
        'uste e nas', 'uste e nasa', 'uste e nase', 'uste e mojot stan',
        'uste e mojata kukja', 'moj', 'moja', 'moe', 'moi', 'nas', 'nasa', 'nase', 'nasi',
        'mojot stan', 'mojata kukja', 'mojata nedviznost', 'stanot e moj',
        'kukjata e moja', 'ne e prodaden - a', 'ne e prodadena - a',
        'ne e prodadeno - a', 'ne e prodaden a', 'ne e prodadena a',
        'ne e prodadeno a', 'vo moja sopstvenost e', 'vo moja sopstvenost',
        'moja sopstvenost', 'vo mojata sopstvenost', 'vo nasa sopstvenost e',
        'vo nasa sopstvenost', 'nasa sopstvenost', 'vo nasata sopstvenost',
        'vo sopstvenost e', 'vo sopstvenost', 'sopstvenost', 'sopstvenosta',
        'vo moja sopstvenost e stanot', 'stanot e vo moja sopstvenost',
        'stanot e vo nasa sopstvenost', 'kukjata e moja sopstvenost',
        'vo moja sopstvenost e kukjata',
      ],
      not_available_or_sold: [
        'prodadeno', 'prodaden', 'prodadena', 'prodadeno e', 'prodaden e',
        'prodadena e', 'stanot e prodaden', 'veke e prodaden', 'veke e prodadena',
        'veke e prodadeno', 'ne e dostapno', 'ne e dostapen', 'ne e dostapna',
        'veke ne e dostapno', 'veke ne e dostapen', 'veke ne e dostapna',
        'nema veke', 'poveke ne e dostapno', 'poveke ne e dostapen',
        'poveke ne e dostapna', 'ne se prodava', 'ne e na prodazba',
        'izdadeno', 'izdaden', 'izdadena', 'pod opcija', 'rezervirano',
        'rezerviran', 'rezervirana', 'go nemame', 'ja nemame',
        'ja nemame poveke', 'go nemame poveke',
        'go nemame stanot', 'stanot go nemame', 'stanot go nemame poveke',
        'ja nemame kukjata', 'kukjata ja nemame', 'veke go prodadov stanot',
        'go prodadov stanot', 'stanot go prodadov', 'prodaden e stanot',
        'veke e prodaden stanot', 'stanot ne e dostapen', 'ne e dostapen stanot',
        'stanot veke ne e dostapen', 'veke ne e dostapen stanot',
        'stanot e izdaden', 'izdaden e stanot', 'stanot e rezerviran',
        'rezerviran e stanot', 'stanot e pod opcija', 'pod opcija e stanot',
      ],
    },
    english: {
      still_available: [
        'i have not sold it yet', 'i have not sold it', 'not sold yet', 'not sold',
        'i still have it', 'still have it', 'still available', 'it is still available',
        'it is still for sale', 'still for sale', 'still on the market',
        'i still own it', 'we still have it', 'the flat is still available',
        'available', 'it is available', 'yes it is available',
        'we still have the flat', 'we still have the apartment',
        'we have the flat', 'we have the apartment', 'we still own the flat',
        'i still have the flat', 'i still have the apartment',
        'the apartment is still available', 'the property is still available',
        'we still own the apartment', 'we still have the house', 'i still own the apartment',
        'i have not given it yet', 'i have not given it', 'not given yet',
        'not given', 'i have not handed it over', 'i have not handed it over yet',
        'we have not given it', 'we have not given it yet', 'it is not sold yet',
        'it is not sold', 'it is still mine', 'still mine', 'it is mine', 'mine',
        'it is ours', 'ours', 'my property', 'my apartment', 'my flat',
        'my own flat', 'my own apartment', 'my own property', 'still my flat',
        'still my apartment', 'still my property', 'it is my property',
        'it is my flat', 'it is my apartment', 'i own it', 'we own it',
        'i still own it', 'in my ownership', 'in my possession',
        'it is in my ownership', 'it is in my possession', 'it is my own property',
        'our property', 'our apartment', 'our flat', 'my flat is not sold',
        'my apartment is not sold', 'my property is not sold',
        'my flat is still available', 'my apartment is still available',
      ],
      not_available_or_sold: [
        'sold', 'it is sold', 'already sold', 'the flat is sold',
        'the flat has been sold', 'the flat is already sold', 'we sold it',
        'i sold it', 'the property is sold', 'not available',
        'not available anymore', 'no longer available', 'it is not available',
        'the flat is not available', 'unavailable', 'rented', 'it is rented',
        'reserved', 'under option', 'withdrawn', 'we do not have it anymore',
        'we no longer have it', 'we no longer have the flat',
        'we sold the apartment', 'we sold the flat', 'the apartment is sold',
        'the apartment is not available', 'the apartment is already sold',
        'we do not have the apartment anymore', 'we no longer have the apartment',
        'the apartment is rented', 'the house is rented', 'the house is not available',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const OWNER_TERM_CONFIRMATION_CLASS: ClassDef = {
  class: 'owner-term-confirmation',
  file: 'data/lexicon-owner-term-confirmation.json',
  structural_forms: ['relative_before_new_year', 'accept_owner_term', 'reject_owner_term', 'new_time_stated'],
  lexical: {
    cyrillic: {
      relative_before_new_year: [
        'пред нова година', 'пред новата година', 'до нова година',
        'пред нова година е', 'пред нова година ми одговара',
        'пред нова година ми е ок', 'пред нова година може',
        'пред нова година, закажи', 'пред нова година закажи',
        'до новата година', 'пред новата година може',
      ],
      accept_owner_term: [
        'ми одговара, закажи', 'ми одговара закажи', 'ми одговара',
        'тој термин ми одговара', 'терминот ми одговара', 'да, закажи',
        'да закажи', 'закажи', 'закажи го', 'закажи ја посетата',
        'закажи посета', 'да, закажи ја посетата', 'договори',
        'договори ја посетата', 'да, договори', 'да, потврди', 'потврди',
        'потврди ја посетата', 'во ред, закажи', 'добро, закажи', 'ок, закажи',
        'океј, закажи', 'прифаќам', 'се согласувам', 'супер, закажи',
        'важи, закажи', 'ми одговара, потврди', 'добар е терминот',
        'терминот е добар', 'терминот е во ред', 'тој термин е добар',
        'добар термин', 'терминот ми е ок', 'ми одговара терминот',
        'да, потврдувам', 'во ред, потврди',
      ],
      reject_owner_term: [
        'не ми одговара терминот', 'не ми одговара тој термин',
        'тој термин не ми одговара', 'терминот не ми одговара',
        'не ми е добар терминот', 'не можам тој термин',
        'терминот не ми е добар', 'не можам во тој термин',
      ],
      new_time_stated: [
        'во 18:30', 'во 18:30 часот', 'во 19:00', 'во 17:00',
        'во 18:30 часот, ок',
      ],
    },
    latin: {
      relative_before_new_year: [
        'pred nova godina', 'pred novata godina', 'do nova godina',
        'pred nova godina e', 'pred nova godina mi odgovara',
        'pred nova godina mi e ok', 'pred nova godina moze',
        'pred nova godina, zakazi', 'pred nova godina zakazi',
        'do novata godina', 'pred novata godina moze',
      ],
      accept_owner_term: [
        'mi odgovara, zakazi', 'mi odgovara zakazi', 'mi odgovara',
        'toj termin mi odgovara', 'terminot mi odgovara', 'da, zakazi',
        'da zakazi', 'zakazi', 'zakazi go', 'zakazi ja posetata',
        'zakazi poseta', 'da, zakazi ja posetata', 'dogovori',
        'dogovori ja posetata', 'da, dogovori', 'da, potvrdi', 'potvrdi',
        'potvrdi ja posetata', 'vo red, zakazi', 'dobro, zakazi', 'ok, zakazi',
        'okej, zakazi', 'prifakjam', 'se soglasuvam', 'super, zakazi',
        'vazi, zakazi', 'mi odgovara, potvrdi', 'dobar e terminot',
        'terminot e dobar', 'terminot e vo red', 'toj termin e dobar',
        'dobar termin', 'terminot mi e ok', 'mi odgovara terminot',
        'da, potvrduvam', 'vo red, potvrdi',
      ],
      reject_owner_term: [
        'ne mi odgovara terminot', 'ne mi odgovara toj termin',
        'toj termin ne mi odgovara', 'terminot ne mi odgovara',
        'ne mi e dobar terminot', 'ne mozam toj termin',
        'terminot ne mi e dobar', 'ne mozam vo toj termin',
      ],
      new_time_stated: [
        'vo 18:30', 'vo 18:30 casot', 'vo 19:00', 'vo 17:00',
        'vo 18:30 casot, ok',
      ],
    },
    english: {
      relative_before_new_year: [
        'before new year', 'before the new year', 'before new years',
        'before new year is fine', 'before new year works for me',
        'before new year works', 'before new year, book it',
        'before new year book it', 'before the new year works for me',
      ],
      accept_owner_term: [
        'it suits me, book it', 'it suits me book it', 'it suits me',
        'that time suits me', 'that time works for me', 'that term suits me',
        'that term works for me', 'yes, book it', 'yes book it', 'book it',
        'book it please', 'ok, book it', 'okay, book it', 'okay book it',
        'yes, book the visit', 'book the visit', 'please book it', 'confirm it',
        'yes, confirm it', 'yes, confirm the visit', 'confirm the visit',
        'go ahead and book it', 'sounds good, book it', 'works for me, book it',
        'the time is good', 'that time is good', 'the term is good',
        'that term is good', 'the time works', 'that time works',
        'the time suits me', 'works for me', 'yes, please book it',
      ],
      reject_owner_term: [
        'the time is not good', 'that time does not work for me',
        'that time does not suit me', 'that term does not work for me',
        'the time does not work for me', 'i cannot do that time',
        'the time is not good for me', 'that time is not good for me',
        'that term does not suit me',
      ],
      new_time_stated: [
        'at 18:30', 'at 19:00', 'at 17:00', 'at 18:30 works',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const SEE_YOU_THERE_DETERMINISTIC_CLASS: ClassDef = {
  class: 'see-you-there-deterministic',
  file: 'data/lexicon-see-you-there-deterministic.json',
  structural_forms: ['see_you_there', 'see_you_generic'],
  lexical: {
    cyrillic: {
      see_you_there: [
        'се гледаме таму', 'се гледаме таму на посетата',
        'се гледаме на посетата', 'се гледаме на разгледувањето',
        'се гледаме во станот', 'се видиме таму', 'се видиме на посетата',
        'се гледаме таму, ок', 'добро, се гледаме таму', 'ок, се гледаме таму',
        'се гледаме таму кај станот', 'во ред, се гледаме таму', 'супер, се гледаме таму',
      ],
      see_you_generic: [
        'се гледаме', 'се видиме', 'ок, се гледаме', 'океј, се гледаме',
        'добро, се гледаме', 'во ред, се гледаме', 'супер, се гледаме',
        'поздрав, се гледаме', 'пријатно, се гледаме', 'ајде, се гледаме',
        'ајде се гледаме', 'до гледање', 'до скоро', 'чао, се гледаме',
        'во ред, се видиме', 'пријатно, се видиме', 'поздрав, се гледаме',
      ],
    },
    latin: {
      see_you_there: [
        'se gledame tamu', 'se gledame tamu na posetata',
        'se gledame na posetata', 'se gledame na razgleduvanjeto',
        'se gledame vo stanot', 'se vidime tamu', 'se vidime na posetata',
        'se gledame tamu, ok', 'dobro, se gledame tamu', 'ok, se gledame tamu',
        'se gledame tamu kaj stanot', 'vo red, se gledame tamu', 'super, se gledame tamu',
      ],
      see_you_generic: [
        'se gledame', 'se vidime', 'ok, se gledame', 'okej, se gledame',
        'dobro, se gledame', 'vo red, se gledame', 'super, se gledame',
        'pozdrav, se gledame', 'prijatno, se gledame', 'ajde, se gledame',
        'ajde se gledame', 'do gledanje', 'do skoro', 'cao, se gledame',
        'vo red, se vidime', 'prijatno, se vidime', 'pozdrav, se gledame',
      ],
    },
    english: {
      see_you_there: [
        'see you there', 'see you there at the visit', 'see you at the visit',
        'see you at the viewing', 'see you at the flat', 'see you at the property',
        'see you there then', 'ok, see you there', 'great, see you there',
        'all right, see you there', 'sounds good, see you there', 'see you at the property',
      ],
      see_you_generic: [
        'see you', 'see you soon', 'see you then', 'see ya', 'ok, see you',
        'okay, see you', 'okay see you', 'good, see you', 'great, see you',
        'bye, see you', 'goodbye, see you', 'see you around',
        'alright, see you', 'see you later', 'take care, see you',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const SERVED_SET_AVAILABILITY_CLASS: ClassDef = {
  class: 'served-set-availability',
  file: 'data/lexicon-served-set-availability.json',
  structural_forms: [
    'demonstrative_availability', 'definite_availability', 'quantifier_availability',
    'short_marker_availability', 'bare_plural_availability', 'state_question',
    'english_availability',
  ],
  lexical: {
    cyrillic: {
      demonstrative_availability: [
        'дали се овие станови слободни', 'дали се овие станови достапни',
        'дали се овие станови уште слободни', 'дали се овие станови сеуште достапни',
        'дали се овие станови на продажба', 'дали се овие станови уште на продажба',
        'дали се овие куќи слободни', 'дали се овие недвижности слободни',
        'дали овие станови се слободни', 'дали овие станови се уште достапни',
        'овие станови дали се слободни', 'овие станови дали се достапни',
      ],
      definite_availability: [
        'дали се становиве слободни', 'дали се становиве достапни',
        'дали се становите слободни', 'дали се становите уште достапни',
        'дали се становиве на продажба', 'дали се становиве уште на продажба',
        'дали се становите издадени', 'становиве дали се слободни',
        'становите дали се достапни', 'становиве се уште слободни',
      ],
      quantifier_availability: [
        'дали се сите станови слободни', 'дали се сите станови достапни',
        'дали се сите достапни', 'дали се сите овие станови слободни',
        'дали се сите овие достапни', 'сите станови дали се слободни',
        'дали се сите куќи слободни', 'дали се сите на продажба',
      ],
      short_marker_availability: [
        'дали се овие слободни', 'дали се овие достапни',
        'дали се тие слободни', 'дали се тие достапни',
        'дали се тие уште на продажба', 'овие слободни', 'тие слободни',
      ],
      // The set reference is the plural copula+adjective itself (the sibling
      // plural lane's own terms): «DALI SE SLOBODNI?» asks about the served
      // set, not just the last flat, even while an interrupted-serve offer is
      // active. Explicit markers/EBs keep their own forms/turns.
      bare_plural_availability: [
        'дали се слободни', 'дали се достапни',
        'дали се уште слободни', 'дали се сеуште слободни',
        'дали се уште достапни', 'дали се сеуште достапни',
        'дали се слободни уште', 'дали се достапни уште',
      ],
      state_question: [
        'каква е состојбата на овие станови', 'која е состојбата на овие станови',
        'каква е состојбата на становиве', 'каква е состојбата на сите станови',
        'дали се сите овие станови во понуда', 'дали се овие станови во понуда',
      ],
      english_availability: [],
    },
    latin: {
      demonstrative_availability: [
        'dali se ovie stanovi slobodni', 'dali se ovie stanovi dostapni',
        'dali se ovie stanovi uste slobodni', 'dali se ovie stanovi seuste dostapni',
        'dali se ovie stanovi na prodazba', 'dali se ovie stanovi uste na prodazba',
        'dali se ovie kuki slobodni', 'dali se ovie nedviznosti slobodni',
        'dali ovie stanovi se slobodni', 'dali ovie stanovi se uste dostapni',
        'ovie stanovi dali se slobodni', 'ovie stanovi dali se dostapni',
      ],
      definite_availability: [
        'dali se stanovive slobodni', 'dali se stanovive dostapni',
        'dali se stanovite slobodni', 'dali se stanovite uste dostapni',
        'dali se stanovive na prodazba', 'dali se stanovive uste na prodazba',
        'dali se stanovite izdadeni', 'stanovive dali se slobodni',
        'stanovite dali se dostapni', 'stanovive se uste slobodni',
      ],
      quantifier_availability: [
        'dali se site stanovi slobodni', 'dali se site stanovi dostapni',
        'dali se site dostapni', 'dali se site ovie stanovi slobodni',
        'dali se site ovie dostapni', 'site stanovi dali se slobodni',
        'dali se site kuki slobodni', 'dali se site na prodazba',
      ],
      short_marker_availability: [
        'dali se ovie slobodni', 'dali se ovie dostapni',
        'dali se tie slobodni', 'dali se tie dostapni',
        'dali se tie uste na prodazba', 'ovie slobodni', 'tie slobodni',
      ],
      bare_plural_availability: [
        'dali se slobodni', 'dali se dostapni',
        'dali se uste slobodni', 'dali se seuste slobodni',
        'dali se uste dostapni', 'dali se seuste dostapni',
        'dali se slobodni uste', 'dali se dostapni uste',
      ],
      state_question: [
        'kakva e sostojbata na ovie stanovi', 'koja e sostojbata na ovie stanovi',
        'kakva e sostojbata na stanovive', 'kakva e sostojbata na site stanovi',
        'dali se site ovie stanovi vo ponuda', 'dali se ovie stanovi vo ponuda',
      ],
      english_availability: [],
    },
    english: {
      demonstrative_availability: [],
      definite_availability: [],
      quantifier_availability: [],
      short_marker_availability: [],
      bare_plural_availability: [],
      state_question: [
        'what is the status of these flats', 'what is the status of the flats',
        'what is the status of these properties', 'tell me the status of these flats',
      ],
      english_availability: [
        'are these flats available', 'are these flats still available',
        'are these properties available', 'are these flats free',
        'are these flats still on sale', 'are these flats for sale',
        'are all these flats available', 'are all of them available',
        'are the flats still available', 'are they available',
        'are they still available', 'are they all free',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const VISIT_PROTOCOL_FOR_THE_CHOSEN_TWO_CLASS: ClassDef = {
  class: 'visit-protocol-for-the-chosen-two',
  file: 'data/lexicon-visit-protocol-for-the-chosen-two.json',
  structural_forms: ['want_to_see_pair_live', 'want_to_see_pair'],
  lexical: {
    cyrillic: {
      want_to_see_pair_live: [
        'сакам да ги видам во живо', 'сакам да ги видам двете во живо',
        'сакам да ги видам двата во живо', 'сакам да ги видам сите во живо',
        'да ги видам во живо', 'да ги видам двете во живо',
        'да ги видам двата во живо', 'сакам да ги видам и двата во живо',
        'сакам да ги видам и двете во живо', 'сакаме да ги видам во живо',
      ],
      want_to_see_pair: [
        'сакам да ги видам', 'сакам да ги видам двете', 'сакам да ги видам двата',
        'сакам да ги видам сите', 'да ги видам двете', 'да ги видам двата',
        'сакам да ги посетам', 'сакам да ги посетам двете', 'сакам да ги посетам двата',
        'сакам да ги видам и двата', 'сакам да ги видам и двете',
      ],
    },
    latin: {
      want_to_see_pair_live: [
        'sakam da gi vidam vo zivo', 'sakam da gi vidam dvete vo zivo',
        'sakam da gi vidam dvata vo zivo', 'sakam da gi vidam site vo zivo',
        'da gi vidam vo zivo', 'da gi vidam dvete vo zivo',
        'da gi vidam dvata vo zivo', 'sakam da gi vidam i dvata vo zivo',
        'sakam da gi vidam i dvete vo zivo', 'sakame da gi vidam vo zivo',
      ],
      want_to_see_pair: [
        'sakam da gi vidam', 'sakam da gi vidam dvete', 'sakam da gi vidam dvata',
        'sakam da gi vidam site', 'da gi vidam dvete', 'da gi vidam dvata',
        'sakam da gi posetam', 'sakam da gi posetam dvete', 'sakam da gi posetam dvata',
        'sakam da gi vidam i dvata', 'sakam da gi vidam i dvete',
      ],
    },
    english: {
      want_to_see_pair_live: [
        'i want to see them in person', 'i want to see them live',
        'i want to see both in person', 'i want to see both live',
        'i want to see both of them in person', 'i want to see both of them live',
        'i want to see the two in person', 'i want to see the pair in person',
        'let me see them in person', 'let me see both in person',
      ],
      want_to_see_pair: [
        'i want to see them', 'i want to see both', 'i want to see both of them',
        'i want to see the two', 'i want to see the pair', 'let me see both',
        'let me see them', 'i want to visit both', 'i want to visit them',
        'i would like to see both',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const VISIT_FOR_THE_CHOSEN_SET_CLASS: ClassDef = {
  class: 'visit-for-the-chosen-set',
  file: 'data/lexicon-visit-for-the-chosen-set.json',
  structural_forms: ['set_visit_wish', 'set_visit_wish_numbers'],
  lexical: {
    cyrillic: {
      set_visit_wish: [
        'сакам посета за 84 и 74', 'сакам посета на 84 и 74',
        'сакам посети за 84 и 74', 'сакам посета за 84 и за 74',
        'сакам да посетам 84 и 74', 'сакам да ги посетам 84 и 74',
        'сакам да ги видам 84 и 74', 'да ги посетам 84 и 74',
        'да ги видам 84 и 74', 'сакам посета за 84 74',
      ],
      set_visit_wish_numbers: [
        'посета за 84 и 74', 'посета на 84 и 74', 'посети за 84 и 74',
        'посети на 84 и 74', 'посета за 84 и за 74', 'посета 84 и 74',
        'посета за 84 74', 'посета на 84 74',
      ],
    },
    latin: {
      set_visit_wish: [
        'sakam poseta za 84 i 74', 'sakam poseta na 84 i 74',
        'sakam poseti za 84 i 74', 'sakam poseta za 84 i za 74',
        'sakam da posetam 84 i 74', 'sakam da gi posetam 84 i 74',
        'sakam da gi vidam 84 i 74', 'da gi posetam 84 i 74',
        'da gi vidam 84 i 74', 'sakam poseta za 84 74',
      ],
      set_visit_wish_numbers: [
        'poseta za 84 i 74', 'poseta na 84 i 74', 'poseti za 84 i 74',
        'poseti na 84 i 74', 'poseta za 84 i za 74', 'poseta 84 i 74',
        'poseta za 84 74', 'poseta na 84 74',
      ],
    },
    english: {
      set_visit_wish: [
        'i want a visit for 84 and 74', 'i want to visit 84 and 74',
        'i want to see 84 and 74', 'i would like a visit for 84 and 74',
        'can i visit 84 and 74', 'i want a viewing for 84 and 74',
        'i want a visit for 84 and for 74', 'i want to visit 84 74',
      ],
      set_visit_wish_numbers: [
        'visit for 84 and 74', 'visits for 84 and 74', 'viewing for 84 and 74',
        'a visit for 84 and 74', 'visit 84 and 74', 'visit for 84 74',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const OWNER_ANSWER_UNDERSTANDING_CLASS: ClassDef = {
  class: 'owner-answer-understanding',
  file: 'data/lexicon-owner-answer-understanding.json',
  structural_forms: ['same_clock_short', 'different_clock_counter', 'earlier_clock_counter', 'agreement_yes', 'refusal_counter', 'agreement_that_time', 'refusal_question_counter'],
  lexical: {
    cyrillic: {
      same_clock_short: [
        'во 7', 'во 7 часот', '7 часот', 'во 19:00', '19:00', 'во 7:00', '7:00',
        'можам во 7', 'може во 7', 'да, во 7', 'во ред, во 7', 'во 7, може',
        'во 7 ми одговара', 'во 7 сум слободен',
      ],
      different_clock_counter: [
        'во 6', 'во 6 часот', 'во 18:00', '18:00', 'во 18', 'можам во 6',
        'може во 6', 'не можам во 7, можам во 6', 'не можам, во 6',
        'во 6, не во 7', 'во 6 ми одговара', 'во 18 часот',
      ],
      earlier_clock_counter: [
        'не можам во 6 малце порано 5 би ми одговарало',
        'не можам во 6 малку порано 5 би ми одговарало',
        'не можам во 6 малце порано во 5',
        'не можам во 6 малку порано во 5',
        'не можам во 6, порано во 5',
        'не можам во 18:00 малце порано 17:00',
        'не можам во 18:00, порано во 17:00',
        'не можам во 6, 5 ми одговара',
        'во 6 не можам, порано во 5',
      ],
      agreement_yes: [
        'да', 'може', 'можам', 'во ред', 'ок', 'добро', 'се согласувам',
        'важи', 'можам да', 'да, може', 'во ред, може', 'секако', 'океј',
      ],
      agreement_that_time: [
        'може тоа време', 'може то време', 'тоа време може',
        'да, тоа време', 'во ред тоа време', 'може тоа времето', 'тоа време е во ред',
      ],
      refusal_counter: [
        'не можам', 'не можам тој термин', 'не ми одговара',
        'не ми одговара терминот', 'не', 'невозможно', 'не тој термин',
      ],
      refusal_question_counter: [
        'не можам тогаш, дали ви одговара 5', 'не можам тогаш дали ви одговара 5',
        'не можам тој ден, дали ви одговара 5', 'не можам, дали ви одговара 5',
        'не можам тогаш, дали ви одговара пет', 'не можам тогаш дали ви одговара во 5',
        'не можам тогаш, дали може во 5', 'не можам, дали ви одговара 5 часот',
        'не можам тогаш, би ви одговарало 5', 'не можам тогаш, дали ви пасува 5',
      ],
    },
    latin: {
      same_clock_short: [
        'vo 7', 'vo 7 casot', '7 casot', 'vo 19:00', '19:00', 'vo 7:00', '7:00',
        'mozam vo 7', 'moze vo 7', 'da, vo 7', 'vo red, vo 7', 'vo 7, moze',
        'vo 7 mi odgovara', 'vo 7 sum sloboden',
      ],
      different_clock_counter: [
        'vo 6', 'vo 6 casot', 'vo 18:00', '18:00', 'vo 18', 'mozam vo 6',
        'moze vo 6', 'ne mozam vo 7, mozam vo 6', 'ne mozam, vo 6',
        'vo 6, ne vo 7', 'vo 6 mi odgovara', 'vo 18 casot',
      ],
      earlier_clock_counter: [
        'nemozam vo 6 malce porano 5 bi mi odgovaralo',
        'ne mozam vo 6 malku porano 5 bi mi odgovaralo',
        'ne mozam vo 6 malce porano vo 5',
        'ne mozam vo 6 malku porano vo 5',
        'ne mozam vo 6, porano vo 5',
        'ne mozam vo 18:00 malce porano 17:00',
        'ne mozam vo 18:00, porano vo 17:00',
        'ne mozam vo 6, 5 mi odgovara',
        'vo 6 ne mozam, porano vo 5',
      ],
      agreement_yes: [
        'da', 'moze', 'mozam', 'vo red', 'ok', 'dobro', 'se soglasuvam',
        'vazi', 'mozam da', 'da, moze', 'vo red, moze', 'sekako', 'okej',
      ],
      agreement_that_time: [
        'moze toa vreme', 'moze to vreme', 'toa vreme moze',
        'da, toa vreme', 'vo red toa vreme', 'moze toa vremeto', 'toa vreme e vo red',
      ],
      refusal_counter: [
        'ne mozam', 'ne mozam toj termin', 'ne mi odgovara',
        'ne mi odgovara terminot', 'ne', 'nemozno', 'ne toj termin',
      ],
      refusal_question_counter: [
        'ne mozam togas, dali vi odgovara 5', 'ne mozam togas dali vi odgovara 5',
        'ne mozam toj den, dali vi odgovara 5', 'ne mozam, dali vi odgovara 5',
        'ne mozam togas, dali vi odgovara pet', 'ne mozam togas dali vi odgovara vo 5',
        'ne mozam togas, dali moze vo 5', 'ne mozam, dali vi odgovara 5 casot',
        'ne mozam togas, bi vi odgovaralo 5', 'ne mozam togas, dali vi pasuva 5',
      ],
    },
    english: {
      same_clock_short: [
        'at 7', 'at 7 the hour', '7 pm', '7:00 pm', 'at 19:00', '19:00',
        'at 7:00', '7', 'i can at 7', 'yes, at 7', 'ok, at 7', 'at 7 works',
        '7 o clock',
      ],
      different_clock_counter: [
        'at 6', 'at 6 pm', '6 pm', '6:00 pm', 'at 18:00', '18:00',
        'i can at 6', 'i cannot at 7, i can at 6', 'not at 7, at 6',
        'at 6 instead', '6 o clock',
      ],
      earlier_clock_counter: [
        'i cannot at 6, earlier at 5',
        'i cannot at 6 pm, earlier at 5 pm',
        'cannot at 6, a little earlier at 5',
        'not at 6, earlier at 5 works for me',
        'i can not at 6, earlier at 5',
        'cannot do 6, 5 earlier works for me',
      ],
      agreement_yes: [
        'yes', 'ok', 'okay', 'sure', 'fine', 'i agree', 'sounds good',
        'works for me', 'yes, that works', 'ok, fine', 'yes, ok',
      ],
      agreement_that_time: [
        'yes, that time', 'ok, that time', 'that time is fine', 'that time is ok',
        'yes that time is fine', 'that time works for me too',
      ],
      refusal_counter: [
        'no', 'i cannot', 'i can not', 'cannot', 'that does not work',
        'i cannot do that time', 'no, that time does not work',
      ],
      refusal_question_counter: [
        'i cannot then, does 5 work for you', 'i cannot then, does 5 suit you',
        'i cannot then, would 5 work', 'i cannot do that time, does 5 work for you',
        'i cannot make it then, does 5 work for you', 'i cannot then, how about 5',
        'i cannot then, is 5 ok', 'i cant then, does 5 work',
        'not possible then, does 5 work for you', 'i cannot then, would 5 suit you',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const OWNER_AVAILABILITY_AND_TIME_CLASS: ClassDef = {
  class: 'owner-availability-and-time',
  file: 'data/lexicon-owner-availability-and-time.json',
  structural_forms: ['available_with_counter_time', 'available_with_same_time', 'available_only'],
  lexical: {
    cyrillic: {
      available_with_counter_time: [
        'достапен е во 6', 'достапен е, можам во 6', 'достапен е во 18:00',
        'достапен е, можам во 18:00', 'достапна е во 6', 'слободен е во 6',
        'слободна е во 6', 'достапен е, слободен сум во 6', 'во 6 е достапен',
        'можам во 6, достапен е', 'достапно е во 6',
        'достапен е станот во 6', 'станот е достапен во 6',
        'уште го имам станот во 6', 'уште го имам апартманот во 6',
      ],
      available_with_same_time: [
        'достапен е во 7', 'достапен е, можам во 7', 'достапен е во 19:00',
        'достапен е, можам во 19:00', 'достапна е во 7', 'слободен е во 7',
        'слободна е во 7', 'достапен е во 7 часот', 'во 7 е достапен',
        'можам во 7, достапен е', 'достапно е во 7',
        'достапен е станот во 7', 'станот е достапен во 7',
        'уште го имам станот во 7', 'уште го имам станот во 19:00',
      ],
      available_only: [
        'достапен е', 'достапна е', 'достапно е', 'слободен е', 'слободна е',
        'слободно е', 'сè уште е достапен', 'се уште е достапен',
        'уште е достапен', 'достапен', 'слободен', 'слободна',
      ],
    },
    latin: {
      available_with_counter_time: [
        'dostapen e vo 6', 'dostapen e, mozam vo 6', 'dostapen e vo 18:00',
        'dostapen e, mozam vo 18:00', 'dostapna e vo 6', 'sloboden e vo 6',
        'slobodna e vo 6', 'dostapen e, sloboden sum vo 6', 'vo 6 e dostapen',
        'mozam vo 6, dostapen e', 'dostapno e vo 6',
        'dostapen e stanot vo 6', 'stanot e dostapen vo 6',
        'uste go imam stanot vo 6', 'uste go imam apartmanot vo 6',
      ],
      available_with_same_time: [
        'dostapen e vo 7', 'dostapen e, mozam vo 7', 'dostapen e vo 19:00',
        'dostapen e, mozam vo 19:00', 'dostapna e vo 7', 'sloboden e vo 7',
        'slobodna e vo 7', 'dostapen e vo 7 casot', 'vo 7 e dostapen',
        'mozam vo 7, dostapen e', 'dostapno e vo 7',
        'dostapen e stanot vo 7', 'stanot e dostapen vo 7',
        'uste go imam stanot vo 7', 'uste go imam stanot vo 19:00',
      ],
      available_only: [
        'dostapen e', 'dostapna e', 'dostapno e', 'sloboden e', 'slobodna e',
        'slobodno e', 'se uste e dostapen', 'uste e dostapen', 'dostapen',
        'sloboden', 'slobodna',
      ],
    },
    english: {
      available_with_counter_time: [
        'it is available at 6', 'it is available at 6 pm', 'it is available at 18:00',
        'available at 6', 'available at 18:00', 'still available at 6',
        'still available at 18:00', 'it is available, i can at 6',
        'available, i can at 6', 'it is free at 6',
        'the flat is still available at 6', 'the apartment is still available at 6',
      ],
      available_with_same_time: [
        'it is available at 7', 'it is available at 7 pm', 'it is available at 19:00',
        'available at 7', 'available at 19:00', 'still available at 7',
        'still available at 19:00', 'it is available, i can at 7',
        'available, i can at 7', 'it is free at 7',
        'the flat is still available at 7', 'the apartment is still available at 7',
      ],
      // The English bare-availability half (the same three forms exist for
      // CYR/LATIN): the legacy owner-availability-not-caught rows own phrases
      // with «still»; these property-subject and availability-only shapes must
      // reach the ack path with the availability recorded and the term asked.
      available_only: [
        'the flat is available', 'the apartment is available',
        'the property is available', 'the house is available',
        'available for viewing', 'available for a visit',
        'it is available for viewing', 'the flat is available for viewing',
        'available now', 'it is available now', 'the flat is available now',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const TIME_NOT_AVAILABLE_CLIENT_CHOOSES_CLASS: ClassDef = {
  class: 'time-not-available-client-chooses',
  file: 'data/lexicon-time-not-available-client-chooses.json',
  structural_forms: ['new_day_and_time', 'ack_and_choose', 'new_day_only', 'availability_statement'],
  lexical: {
    cyrillic: {
      new_day_and_time: [
        'петок во 6', 'петок во 18:00', 'во петок во 6', 'во петок во 18:00',
        'петок 6', 'петок од 6', 'за петок во 6', 'за петок во 18:00',
        'петок во 6 часот', 'петок навечер во 6',
      ],
      ack_and_choose: [
        'да, петок во 6', 'да, петок во 18:00', 'во ред, петок во 6',
        'добро, петок во 6', 'ок, петок во 6', 'може, петок во 6',
        'да, во петок во 6', 'добро, во петок во 18:00',
      ],
      new_day_only: [
        'петок', 'во петок', 'за петок', 'петок ми одговара', 'петок може',
        'може петок', 'петок нека биде', 'нека биде петок',
      ],
      availability_statement: [
        'достапен е', 'достапна е', 'достапно е', 'слободен е', 'слободна е',
        'слободно е', 'сè уште е достапен', 'се уште е достапен',
      ],
    },
    latin: {
      new_day_and_time: [
        'petok vo 6', 'petok vo 18:00', 'vo petok vo 6', 'vo petok vo 18:00',
        'petok 6', 'petok od 6', 'za petok vo 6', 'za petok vo 18:00',
        'petok vo 6 casot', 'petok navecer vo 6',
      ],
      ack_and_choose: [
        'da, petok vo 6', 'da, petok vo 18:00', 'vo red, petok vo 6',
        'dobro, petok vo 6', 'ok, petok vo 6', 'moze, petok vo 6',
        'da, vo petok vo 6', 'dobro, vo petok vo 18:00',
      ],
      new_day_only: [
        'petok', 'vo petok', 'za petok', 'petok mi odgovara', 'petok moze',
        'moze petok', 'petok neka bide', 'neka bide petok',
      ],
      availability_statement: [
        'dostapen e', 'dostapna e', 'dostapno e', 'sloboden e', 'slobodna e',
        'slobodno e', 'se uste e dostapen', 'uste e dostapen',
      ],
    },
    english: {
      new_day_and_time: [
        'friday at 6', 'friday at 18:00', 'on friday at 6', 'on friday at 18:00',
        'friday 6 pm', 'friday at 6 pm', 'for friday at 6', 'friday at 6 the hour',
      ],
      ack_and_choose: [
        'yes, friday at 6', 'ok, friday at 6', 'sure, friday at 6',
        'yes, friday at 18:00', 'ok, friday at 18:00', 'fine, friday at 6',
        'yes, on friday at 6', 'ok, on friday at 18:00',
      ],
      new_day_only: [
        'friday', 'on friday', 'for friday', 'friday works', 'friday is fine',
        'friday suits me', 'let it be friday',
      ],
      // English counterpart of the availability-statement form (CYR/LATIN
      // already carry it): the dispreferred term is cleared and the client is
      // asked for a new day and time.
      availability_statement: [
        'available', 'it is available', 'still available', 'it is still available',
        'the flat is available', 'the apartment is available',
        'the property is available', 'the flat is still available',
        'the apartment is still available', 'it is free', 'still free',
        'the flat is free',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const BOOKING_WITHOUT_CONFIRMATION_CLASS: ClassDef = {
  class: 'booking-without-confirmation',
  file: 'data/lexicon-booking-without-confirmation.json',
  structural_forms: ['owner_off_hour_round_up', 'owner_off_hour_after_window', 'client_confirm_yes'],
  lexical: {
    cyrillic: {
      owner_off_hour_round_up: [
        'можам во 7 и пол', 'можам во 7:30', 'во 7:30 часот', 'можам во 19:30',
        'во 19:30', 'само во 19:30', 'можам во 19:15', 'во 19:15',
        'можам во 7 и 30', 'во 7 и 30',
      ],
      owner_off_hour_after_window: [
        'можам во 21:03', 'во 21:03', 'само во 21:03', 'можам во 21:45',
        'во 21:45', 'само во 21:15', 'можам во 21:30', 'во 21:30',
      ],
      client_confirm_yes: [
        'да', 'потврдам', 'да, потврди', 'да, потврди ги', 'во ред, закажи',
        'во ред, потврди', 'добро, потврди', 'закажи ги', 'потврди ги посетите',
        'да, закажи ги посетите',
      ],
    },
    latin: {
      owner_off_hour_round_up: [
        'mozam vo 7 i pol', 'mozam vo 7:30', 'vo 7:30 casot', 'mozam vo 19:30',
        'vo 19:30', 'samo vo 19:30', 'mozam vo 19:15', 'vo 19:15',
        'mozam vo 7 i 30', 'vo 7 i 30',
      ],
      owner_off_hour_after_window: [
        'mozam vo 21:03', 'vo 21:03', 'samo vo 21:03', 'mozam vo 21:45',
        'vo 21:45', 'samo vo 21:15', 'mozam vo 21:30', 'vo 21:30',
      ],
      client_confirm_yes: [
        'da', 'potvrdam', 'da, potvrdi', 'da, potvrdi gi', 'vo red, zakazi',
        'vo red, potvrdi', 'dobro, potvrdi', 'zakazi gi', 'potvrdi gi posetite',
        'da, zakazi gi posetite',
      ],
    },
    english: {
      owner_off_hour_round_up: [
        'at 7:30', 'at 7:30 pm', 'i can at 7:30', 'at 19:30', 'i can at 19:30',
        'can at 7:30', 'at 19:15', 'i can at 19:15',
      ],
      owner_off_hour_after_window: [
        'at 21:03', 'i can at 21:03', 'can at 21:03', 'at 21:45',
        'i can at 21:45', 'at 21:15', 'at 21:30', 'i can at 21:30',
      ],
      client_confirm_yes: [
        'yes', 'confirm', 'yes, confirm', 'yes, confirm them', 'book them',
        'book both', 'book the visits', 'yes, book them', 'confirm the visits',
        'go ahead and book them',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const OWNER_CONTACT_SOURCE_CLASS: ClassDef = {
  class: 'owner-contact-source',
  file: 'data/lexicon-owner-contact-source.json',
  structural_forms: ['contact_source', 'communication_date', 'system_entry'],
  lexical: {
    cyrillic: {
      contact_source: [
        'од каде ви е мојот број', 'од каде ви е бројот', 'од каде ви е контактот',
        'од каде ви е мојот контакт', 'од каде ви е мојот телефон',
        'од каде го имате мојот број', 'од каде го имате мојот контакт',
        'од каде ги имате моите податоци', 'од каде ме знаете',
        'од каде знаете за мене', 'од каде знаете дека продавам',
        'од каде знаете дека издавам', 'од кај ви е мојот број',
        'од кај ви е бројот', 'од кај ви е контактот',
        'од каде го знаете мојот број', 'од каде го добивте мојот број',
        'како ме најдовте', 'како го најдовте мојот број',
        'како дојдовте до мене', 'како дојде до мојот број',
        'како сте дошле до мојот број', 'како го имате мојот број',
        'како имате мој број', 'како сте го добиле мојот број',
        'кој ви кажа за мене', 'кој ви го кажа мојот број',
        'кој ви го даде бројот', 'кој ви го даде бројов',
        'кој ви го даде мојот број', 'кој ви го даде мојот контакт',
        'кој ви го даде контактот', 'кој ви рече за мене',
        'кој ви го кажа бројот', 'кој ви кажа дека продавам',
        'кој ви кажа дека издавам', 'кој ве упати кај мене',
        'кој ви го даде мојот телефон', 'кој ви го кажа мојот телефон',
        'каде го најдовте мојот број', 'со чија помош имате мој број',
        'дали некој ви кажа за мене', 'дали некој ви го даде мојот број',
        'да ли некој ви кажа за мене', 'кој ве запозна со мене',
        'од како ви е бројот', 'како сте се запознале со мене',
      ],
      communication_date: [
        'кога било тоа', 'кога било тоа ?', 'кога беше тоа', 'кога беше тоа ?',
        'кога е тоа', 'кога е тоа ?', 'од кога е тоа', 'кога тоа',
        'кога се случи тоа', 'кога се случило тоа',
        'кога сме комуницирале за станот', 'кога сме комуницирале за куќата',
        'кога сме комуницирале за деловниот простор', 'кога сме комуницирале за плацот',
        'кога сме комуницирале за недвижноста', 'кога сме комуницирале',
        'кога сме разговарале за станот', 'кога сме разговарале за куќата',
        'кога сме разговарале за деловниот простор', 'кога сме разговарале за плацот',
        'кога сме разговарале', 'кога сме зборувале за станот',
        'кога сме зборувале за куќата', 'кога сме зборувале за деловниот простор',
        'кога сме зборувале за плацот', 'кога сме зборувале',
        'кога сме се слушнале', 'кога сме се слушнале за станот',
        'кога сме контактирале за станот', 'кога сме се договориле за соработка',
        'кога сме почнале соработка', 'од кога сме во соработка',
        'откога соработуваме', 'кога сме се запознале',
        'кога сме комуницирале за мојот стан', 'кога сме разговарале за мојот стан',
        'кога е внесен станот во системот', 'кога е внесена недвижноста во системот',
        'кога го внесовте станот во системот', 'кога сте ја внеле недвижноста во системот',
        'откако сме во соработка', 'кога сме почнале да соработуваме',
      ],
      system_entry: [
        'како сте ме внесле во системот', 'како сте ме внесле во систем',
        'како сте ме внеле во системот', 'како ме внесовте во системот',
        'како ме внесовте во систем', 'како ме внеле во системот',
        'како сум внесен во системот', 'како сум внесена во системот',
        'како се внесени моите податоци во системот', 'како се внесени моите податоци',
        'како ги внесовте моите податоци во системот', 'како ги внесовте моите податоци',
        'како сте ги внеле моите податоци', 'како сте ме регистрирале во системот',
        'како сте ме запишале во системот', 'како сте ме евидентирале во системот',
      ],
    },
    latin: {
      contact_source: [
        'od kade vi e mojot broj', 'od kade vi e brojot', 'od kade vi e kontaktot',
        'od kade vi e mojot kontakt', 'od kade vi e mojot telefon',
        'od kade go imate mojot broj', 'od kade go imate mojot kontakt',
        'od kade gi imate moite podatoci', 'od kade me znaete',
        'od kade znaete za mene', 'od kade znaete deka prodavam',
        'od kade znaete deka izdavam', 'od kaj vi e mojot broj',
        'od kaj vi e brojot', 'od kaj vi e kontaktot',
        'od kade go znaete mojot broj', 'od kade go dobivte mojot broj',
        'kako me najdovte', 'kako go najdovte mojot broj',
        'kako dojdovte do mene', 'kako dojde do mojot broj',
        'kako ste doshle do mojot broj', 'kako go imate mojot broj',
        'kako imate moj broj', 'kako ste go dobile mojot broj',
        'koj vi kaza za mene', 'koj vi go kaza mojot broj',
        'koj vi go dade brojot', 'koj vi go dade brojov',
        'koj vi go dade mojot broj', 'koj vi go dade mojot kontakt',
        'koj vi go dade kontaktot', 'koj vi rece za mene',
        'koj vi go kaza brojot', 'koj vi kaza deka prodavam',
        'koj vi kaza deka izdavam', 'koj ve upati kaj mene',
        'koj vi go dade mojot telefon', 'koj vi go kaza mojot telefon',
        'kade go najdovte mojot broj', 'so cija pomosh imate moj broj',
        'da li nekoj vi kaza za mene', 'da li nekoj vi go dade mojot broj',
        'koj ve zapozna so mene', 'od kako vi e brojot',
        'kako ste se zapoznale so mene',
      ],
      communication_date: [
        'koga bilo toa', 'koga bilo toa ?', 'koga beshe toa', 'koga beshe toa ?',
        'koga e toa', 'koga e toa ?', 'od koga e toa', 'koga toa',
        'koga se sluci toa', 'koga se slucilo toa',
        'koga sme komunicirale za stanot', 'koga sme komunicirale za kukjata',
        'koga sme komunicirale za delovniot prostor', 'koga sme komunicirale za placot',
        'koga sme komunicirale za nedviznosta', 'koga sme komunicirale',
        'koga sme razgovarale za stanot', 'koga sme razgovarale za kukjata',
        'koga sme razgovarale za delovniot prostor', 'koga sme razgovarale za placot',
        'koga sme razgovarale', 'koga sme zboruvale za stanot',
        'koga sme zboruvale za kukjata', 'koga sme zboruvale za delovniot prostor',
        'koga sme zboruvale za placot', 'koga sme zboruvale',
        'koga sme se slusnale', 'koga sme se slusnale za stanot',
        'koga sme kontaktirale za stanot', 'koga sme se dogovorile za sorabotka',
        'koga sme pocnale sorabotka', 'od koga sme vo sorabotka',
        'otkoga sorabotuvame', 'koga sme se zapoznale',
        'koga sme komunicirale za mojot stan', 'koga sme razgovarale za mojot stan',
        'koga e vnesen stanot vo sistemot', 'koga e vnesena nedviznosta vo sistemot',
        'koga go vnesovte stanot vo sistemot', 'otkako sme vo sorabotka',
        'koga sme pocnale da sorabotuvame',
      ],
      system_entry: [
        'kako ste me vnesle vo sistemot', 'kako ste me vnesle vo sistem',
        'kako ste me vnele vo sistemot',
        'kako me vnesovte vo sistemot', 'kako me vnesovte vo sistem',
        'kako me vnele vo sistemot', 'kako sum vnesen vo sistemot',
        'kako sum vnesena vo sistemot', 'kako se vneseni moite podatoci vo sistemot',
        'kako se vneseni moite podatoci', 'kako gi vnesovte moite podatoci vo sistemot',
        'kako gi vnesovte moite podatoci', 'kako ste gi vnsele moite podatoci',
        'kako ste me registrirale vo sistemot', 'kako ste me zapisale vo sistemot',
        'kako ste me evidenitrale vo sistemot',
      ],
    },
    english: {
      contact_source: [
        'how did you find me', 'how did you find my number', 'how did you get my number',
        'how did you get my contact', 'how did you get my phone number',
        'how did you obtain my number', 'how did you obtain my phone number',
        'how did you reach me', 'how did you know my number',
        'how do you have my number', 'where did you get my number',
        'where did you get my contact', 'where did you get my phone number',
        'where is my contact from', 'where did you find my number',
        'where did you find my contact', 'who told you about me',
        'who told you my number', 'who gave you my number',
        'who gave you my contact', 'who gave you my phone number',
        'who gave you my details', 'who gave you my phone',
        'who said i am selling', 'who told you i am selling',
        'who told you i am renting', 'who told you that i am selling',
        'how did you hear about me', 'who gave you my information',
        'did someone tell you about me', 'who passed my number to you',
        'who introduced you to me', 'where did you get my data',
      ],
      communication_date: [
        'when did we communicate', 'when did we communicate about the flat',
        'when did we communicate about the house', 'when did we communicate about the business premises',
        'when did we communicate about the plot', 'when did we communicate about the property',
        'when did we talk', 'when did we talk about the flat',
        'when did we talk about the house', 'when did we talk about the business premises',
        'when did we talk about the plot', 'when did we talk about the property',
        'when did we speak', 'when did we speak about the flat',
        'when did we speak about the house', 'when did we speak about the property',
        'when did we first speak', 'when did we first talk',
        'when did we first communicate', 'when did you contact me',
        'when did you contact me about the flat', 'when did you contact me about the property',
        'when did we get in touch', 'when did we agree on cooperation',
        'when did we start cooperating', 'since when do we cooperate',
        'when did we start cooperation', 'when did we sign the cooperation',
        'when did we sign the agreement', 'when did we discuss the flat',
        'when did we discuss the property', 'when did we correspond',
        'when was my property entered in the system',
        'when was the property entered in the agency system',
        'when did you enter my flat in the system',
        'when did i give you consent', 'when were we in touch',
      ],
      system_entry: [
        'how did you enter me in the system', 'how did you enter me into the system',
        'how was i entered into the system', 'how are my details entered in the system',
        'how are my data entered in the system', 'how did you enter my data in the system',
        'how did you register me in the system', 'how did you record me in the system',
        'how did my details get into the system', 'how did my data get into the system',
        'how are my details in the system', 'how are my data in the system',
        'how did you put me in the system', 'how did you add me to the system',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: false,
};

export const AGENCY_IDENTITY_CLASS: ClassDef = {
  class: 'agency-identity',
  file: 'data/lexicon-agency-identity.json',
  structural_forms: ['identity_ask'],
  lexical: {
    cyrillic: {
      identity_ask: [
        'која агенција сте вие', 'која агенција сте', 'која агенција бевте вие',
        'која агенција бевте', 'која агенција е ова', 'која е оваа агенција',
        'каква е оваа агенција', 'од која агенција сте', 'од која агенција сте вие',
        'од која агенција бевте', 'од која агенција бевте вие', 'како се вика агенцијата',
        'кое е името на агенцијата', 'кое е името на вашата агенција', 'кој сте вие',
      ],
    },
    latin: {
      identity_ask: [
        'koja agencija ste vie', 'koja agencija ste', 'koja agencija bevte vie',
        'koja agencija bevte', 'koja agencija e ova', 'koja e ovaa agencija',
        'kakva e ovaa agencija', 'od koja agencija ste', 'od koja agencija ste vie',
        'od koja agencija bevte', 'od koja agencija bevte vie', 'kako se vika agencijata',
        'koe e imeto na agencijata', 'koe e imeto na vashata agencija', 'koj ste vie',
      ],
    },
    english: {
      identity_ask: [
        'which agency are you', 'which agency are you from', 'what agency are you',
        'what agency are you from', 'what agency is this', 'which agency is this',
        'what is the name of the agency', 'what is the name of your agency',
        'what is your agency name', 'which real estate agency are you',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: true,
};

export const OWNER_QA_CLASS: ClassDef = {
  class: 'owner-qa',
  file: 'data/lexicon-owner-qa.json',
  structural_forms: [
    'what_if_not_sold', 'discount', 'legal_costs', 'payment_timing',
    'contract_terms', 'agreed_price', 'exclusivity', 'documents', 'commission', 'timeline',
    'next_step', 'office_visit', 'marketing', 'client_quality', 'client_type',
    'valuation', 'who_handles', 'agent_visit',
  ],
  lexical: {
    cyrillic: {
      what_if_not_sold: [
        'што ако не се продаде', 'што ако не најдете купувач',
        'што ако не најдете закупец', 'дали ќе остане непродаден',
      ],
      discount: [
        'може ли помала провизија', 'дали има попуст на провизијата',
        'дали може да се намали провизијата',
      ],
      legal_costs: [
        'кој го плаќа нотарот', 'кој плаќа адвокат и нотар', 'кои се правните трошоци',
      ],
      payment_timing: [
        'кога ќе ги добијам парите', 'кога ќе ми ја исплатите цената', 'како ќе ми платите',
      ],
      contract_terms: [
        'каков договор потпишуваме', 'колку е долг договорот',
        'дали може да се раскине договорот',
      ],
      agreed_price: [
        'за која цена се договоривме', 'која цена се договоривме',
        'која е договорената цена', 'која цена беше договорена',
        'колку беше договорената цена', 'што се договоривме за цената',
        'по која цена се договоривме', 'за која цена се договоривме тогаш',
        'колку се договоривме за цената', 'која чиста цена се договоривме',
      ],
      exclusivity: [
        'дали е ексклузивно', 'дали можам и сам да го продавам',
        'дали можам и сама да го издавам', 'дали смеам и на друго место',
      ],
      documents: [
        'кои документи ми требаат', 'какви документи се потребни', 'што документи ми требаат',
      ],
      commission: [
        'колку е провизијата', 'која е вашата провизија', 'колку земате вие',
        'дали јас плаќам провизија',
      ],
      timeline: [
        'колку време ќе трае продажбата', 'колку брзо ќе се продаде', 'колку брзо ќе се издаде',
      ],
      next_step: [
        'што е следниот чекор', 'што понатаму', 'што следува', 'од каде почнуваме',
      ],
      office_visit: [
        'дали треба да дојдам во канцеларија', 'дали морам да дојдам кај вас',
        'каде ви е канцеларијата',
      ],
      marketing: [
        'каде ќе го објавите', 'кои портали ги користите', 'како ќе го промовирате',
        'имате ли сајт',
      ],
      client_quality: [
        'дали клиентите се проверени', 'дали клиентите се сериозни',
        'како ги проверувате клиентите', 'дали клиентите се озбилни',
        'дали имате озбилни клиенти', 'озбилен ли е клиентот? не сакам само шетачи',
        'дали клиентите се проверени и озбилни',
        'не сакам само шетачи, имате ли озбилни клиенти',
      ],
      client_type: [
        'каков тип на клиенти имате', 'каков профил на клиенти нудите', 'какви клиенти имате',
      ],
      valuation: [
        'колку вреди мојот стан', 'колку можам да добијам за станот',
        'дали може проценка на станот',
      ],
      who_handles: [
        'кој ќе работи со мојот стан', 'кој ќе го води мојот случај',
        'кој ќе се грижи за мојот стан',
      ],
      agent_visit: [
        'дали ти ќе доаѓаш на посета', 'дали ти ќе ги носиш клиентите',
        'дали ти ќе ја покажеш недвижноста',
      ],
    },
    latin: {
      what_if_not_sold: [
        'sto ako ne se prodade', 'sto ako ne najdete kupuvac',
        'sto ako ne najdete zakupci', 'dali ke ostane neprodan',
      ],
      discount: [
        'moze li pomala provizija', 'dali ima popust na provizijata',
        'dali moze da se namali provizijata',
      ],
      legal_costs: [
        'koj go plakja notarot', 'koj plakja advokat i notar', 'koi se pravnite troshoci',
      ],
      payment_timing: [
        'koga ke gi dobijam parite', 'koga ke mi ja isplatite cenata', 'kako ke mi platite',
      ],
      contract_terms: [
        'kakov dogovor potpisuvame', 'kolku e dolg dogovorot',
        'dali moze da se raskine dogovorot',
      ],
      agreed_price: [
        'za koja cena se dogovorivme', 'koja cena se dogovorivme',
        'koja e dogovorenata cena', 'koja cena bese dogovorena',
        'kolku bese dogovorenata cena', 'sto se dogovorivme za cenata',
        'po koja cena se dogovorivme', 'za koja cena se dogovorivme togas',
        'kolku se dogovorivme za cenata', 'koja cista cena se dogovorivme',
      ],
      exclusivity: [
        'dali e ekskluzivno', 'dali mozam i sam da go prodavam',
        'dali mozam i sama da go izdavam', 'dali smeam i na drugo mesto',
      ],
      documents: [
        'koi dokumenti mi trebaat', 'kakvi dokumenti se potrebni', 'sto dokumenti mi trebaat',
      ],
      commission: [
        'kolku e provizijata', 'koja e vashata provizija', 'kolku zemate vie',
        'dali jas plakjam provizija',
      ],
      timeline: [
        'kolku vreme ke trae prodazbata', 'kolku brzo ke se prodade', 'kolku brzo ke se izdade',
      ],
      next_step: [
        'sto e sledniot cekor', 'sto ponatamu', 'sto sleduva', 'od kade pocnuvame',
      ],
      office_visit: [
        'dali treba da dojdam vo kancelarija', 'dali moram da dojdam kaj vas',
        'kade vi e kancelarijata',
      ],
      marketing: [
        'kade ke go objavite', 'koi portali gi koristite', 'kako ke go promovirate',
        'imate li sajt',
      ],
      client_quality: [
        'dali klientite se provereni', 'dali klientite se seriozni',
        'kako gi proveruvate klientite', 'dali klientite se ozbilni',
        'dali imate ozbilni klienti', 'ozbilen li e klientov? ne sakam samo setaci',
        'dali klientite se provereni i ozbilni',
        'ne sakam samo setaci, imate li ozbilni klienti',
      ],
      client_type: [
        'kakov tip na klienti imate', 'kakov profil na klienti nudite', 'kakvi klienti imate',
      ],
      valuation: [
        'kolku vredi mojot stan', 'kolku mozam da dobijam za stanot',
        'dali moze procenka na stanot',
      ],
      who_handles: [
        'koj ke raboti so mojot stan', 'koj ke go vodi mojot slucaj',
        'koj ke se grizi za mojot stan',
      ],
      agent_visit: [
        'dali ti ke doagjas na poseta', 'dali ti ke gi nosis klientite',
        'dali ti ke ja pokazes nedviznosta',
      ],
    },
    english: {
      what_if_not_sold: [
        'what if it does not sell', 'what if you do not find a buyer',
        'what if you do not find a tenant',
      ],
      discount: [
        'can you lower the commission', 'is there a discount on the commission',
        'can we negotiate the commission',
      ],
      legal_costs: [
        'who pays the notary', 'who pays the lawyer and notary', 'what are the legal costs',
      ],
      payment_timing: [
        'when will i get paid', 'when do i receive the money', 'how will you pay me',
      ],
      contract_terms: [
        'what contract do we sign', 'how long is the contract',
        'can the contract be cancelled',
      ],
      agreed_price: [
        'what price did we agree', 'what price did we agree on',
        'which price did we agree', 'what was the agreed price',
        'what is the agreed price', 'what price was agreed',
        'what clean price did we agree', 'what price did we settle on',
      ],
      exclusivity: [
        'is it exclusive', 'can i also sell it myself', 'can i rent it myself too',
        'can i list it with another agency',
      ],
      documents: [
        'what documents do i need', 'which documents are required', 'what papers do i need',
      ],
      commission: [
        'how much is your commission', 'what is your commission', 'do i pay a commission',
      ],
      timeline: [
        'how long will it take to sell', 'how fast will it sell', 'how long to find a tenant',
      ],
      next_step: [
        'what is the next step', 'what happens next', 'how do we start',
      ],
      office_visit: [
        'do i need to come to your office', 'do i have to visit your office',
        'where is your office',
      ],
      marketing: [
        'where will you advertise it', 'which portals do you use', 'how will you promote it',
        'do you have a website',
      ],
      client_quality: [
        'are your clients verified', 'are your clients serious', 'how do you verify clients',
        'are your clients serious and reliable', 'do you have serious clients',
        'is the client serious? i do not want just window shoppers',
        'i do not want tire kickers, are your clients serious',
      ],
      client_type: [
        'what type of clients do you have', 'what kind of clients do you offer',
        'what client profile do you have',
      ],
      valuation: [
        'how much is my flat worth', 'how much can i get for my property',
        'can you estimate my flat',
      ],
      who_handles: [
        'who will handle my property', 'who will manage my case',
        'who will take care of my flat',
      ],
      agent_visit: [
        'will you come to the viewing', 'will you bring the clients yourself',
        'will you show the property yourself',
      ],
    },
  },
  colloquial: [],
  inflections: [],
  combination_typos: true,
};
export const CLASS_DEFS: Record<string, ClassDef> = {
  'find-the-house': FIND_THE_HOUSE_CLASS,
  'rent-not-fee': RENT_NOT_FEE_CLASS,
  'discovery-vs-helpful': DISCOVERY_VS_HELPFUL_CLASS,
  'site-listing': SITE_LISTING_CLASS,
  'presentation-batch': PRESENTATION_BATCH_CLASS,
  'two-anchor-place': TWO_ANCHOR_PLACE_CLASS,
  'rent-discovery-ask': RENT_DISCOVERY_ASK_CLASS,
  'bedroom-release': BEDROOM_RELEASE_CLASS,
  'mall-nearby': MALL_NEARBY_CLASS,
  'transfer-tax': TRANSFER_TAX_CLASS,
  'arithmetic': ARITHMETIC_CLASS,
  'sort-filter': SORT_FILTER_CLASS,
  'set-markers': SET_MARKER_CLASS,
  'answer-forms': ANSWER_FORM_CLASS,
  'landmarks': LANDMARK_CLASS,
  'comparison': COMPARISON_CLASS,
  'distance': DISTANCE_CLASS,
  'fee-scaling': FEE_SCALING_CLASS,
  'fee-resistance': FEE_RESISTANCE_CLASS,
  'gologanov': GOLOGANOV_CLASS,
  'mixed-anchor': MIXED_ANCHOR_CLASS,
  'anchor-selection': ANCHOR_SELECTION_CLASS,
  'comparison-list': COMPARISON_LIST_CLASS,
  'list-append': LIST_APPEND_CLASS,
  'set-reference-plus-place': SET_REFERENCE_PLACE_CLASS,
  'area-criterion': AREA_CRITERION_CLASS,
  'new-building-visit': NEW_BUILDING_VISIT_CLASS,
  'typo-resolution': TYPO_RESOLUTION_CLASS,
  'landmark-protocol': LANDMARK_PROTOCOL_CLASS,
  'today-visit': TODAY_VISIT_CLASS,
  'day-memory': DAY_MEMORY_CLASS,
  'visit-calendar-term': VISIT_CALENDAR_TERM_CLASS,
  'property-match': PROPERTY_MATCH_CLASS,
  'list-sort': LIST_SORT_CLASS,
  'place-stock': PLACE_STOCK_CLASS,
  'poi-wish-currency': POI_WISH_CURRENCY_CLASS,
  'route-lanes': ROUTE_LANE_CLASS,
  'served-entity-deictic': SERVED_ENTITY_DEICTIC_CLASS,
  'landmark-name': LANDMARK_NAME_CLASS,
  'arithmetic-compound': ARITHMETIC_COMPOUND_CLASS,
  'discovery-change': DISCOVERY_CHANGE_CLASS,
  'the-last-one': THE_LAST_ONE_CLASS,
  'price-per-m2-list': PRICE_PER_M2_LIST_CLASS,
  'region-filter': REGION_FILTER_CLASS,
  'unavailable-followup': UNAVAILABLE_FOLLOWUP_CLASS,
  'sold-or-withdrawn': SOLD_OR_WITHDRAWN_CLASS,
  'named-entity': NAMED_ENTITY_CLASS,
  'offered-follow-up': OFFERED_FOLLOW_UP_CLASS,
  'platz-area': PLATZ_AREA_CLASS,
  'dbe-told-you': DBE_TOLD_YOU_CLASS,
  'place-ring-house': PLACE_RING_HOUSE_CLASS,
  'which-neighborhood': WHICH_NEIGHBORHOOD_CLASS,
  'neighborhood-search': NEIGHBORHOOD_SEARCH_CLASS,
  'more-expensive': MORE_EXPENSIVE_CLASS,
  'find-the-property-helpful': FIND_THE_PROPERTY_HELPFUL_CLASS,
  'prices-not-set-by-agency': PRICES_NOT_SET_BY_AGENCY_CLASS,
  'interrupted-serve': INTERRUPTED_SERVE_CLASS,
  'terminal-echo': TERMINAL_ECHO_CLASS,
  'specific-property-info': SPECIFIC_PROPERTY_INFO_CLASS,
  'single-property-visit-ask': SINGLE_PROPERTY_VISIT_ASK_CLASS,
  'availability-followup': AVAILABILITY_FOLLOWUP_CLASS,
  'fee-per-property-question': FEE_PER_PROPERTY_QUESTION_CLASS,
  'list-by-square-meters': LIST_BY_SQUARE_METERS_CLASS,
  'discovered-facts-memory': DISCOVERED_FACTS_MEMORY_CLASS,
  'served-set-property-query': SERVED_SET_PROPERTY_QUERY_CLASS,
  'provision-ask-answer': PROVISION_ASK_ANSWER_CLASS,
  'two-properties-visit': TWO_PROPERTIES_VISIT_CLASS,
  'visit-protocol-for-the-set': VISIT_PROTOCOL_FOR_THE_SET_CLASS,
  'one-more-to-serve': ONE_MORE_TO_SERVE_CLASS,
  'the-next-two-when-there-is-one': THE_NEXT_TWO_WHEN_THERE_IS_ONE_CLASS,
  'sale-rent-mismatch-correction': SALE_RENT_MISMATCH_CORRECTION_CLASS,
  'discovery-answer-understanding': DISCOVERY_ANSWER_UNDERSTANDING_CLASS,
  'property-type-filter': PROPERTY_TYPE_FILTER_CLASS,
  'location-for-the-set': LOCATION_FOR_THE_SET_CLASS,
  'landmark-priority': LANDMARK_PRIORITY_CLASS,
  'multiple-questions-all-answered': MULTIPLE_QUESTIONS_ALL_ANSWERED_CLASS,
  'fee-nag-deterministic': FEE_NAG_DETERMINISTIC_CLASS,
  'fee-surprise': FEE_SURPRISE_CLASS,
  'fee-nag-not-caught': FEE_NAG_NOT_CAUGHT_CLASS,
  'price-change-nag': PRICE_CHANGE_NAG_CLASS,
  'owner-price-change': OWNER_PRICE_CHANGE_CLASS,
  'owner-availability-not-caught': OWNER_AVAILABILITY_NOT_CAUGHT_CLASS,
  'owner-term-confirmation': OWNER_TERM_CONFIRMATION_CLASS,
  'see-you-there-deterministic': SEE_YOU_THERE_DETERMINISTIC_CLASS,
  'served-set-availability': SERVED_SET_AVAILABILITY_CLASS,
  'visit-protocol-for-the-chosen-two': VISIT_PROTOCOL_FOR_THE_CHOSEN_TWO_CLASS,
  'visit-for-the-chosen-set': VISIT_FOR_THE_CHOSEN_SET_CLASS,
  'owner-answer-understanding': OWNER_ANSWER_UNDERSTANDING_CLASS,
  'owner-availability-and-time': OWNER_AVAILABILITY_AND_TIME_CLASS,
  'owner-contact-source': OWNER_CONTACT_SOURCE_CLASS,
  'agency-identity': AGENCY_IDENTITY_CLASS,
  'owner-qa': OWNER_QA_CLASS,
  'time-not-available-client-chooses': TIME_NOT_AVAILABLE_CLIENT_CHOOSES_CLASS,
  'booking-without-confirmation': BOOKING_WITHOUT_CONFIRMATION_CLASS,
};

// ROW 526 — WORD-FAMILY EXPANSION FOR THE REMAINING 92 CLASSES.
// property-match (row 524) and landmark-protocol (row 525) already received
// their complete hand-expanded word families; the other 92 class definitions
// expand through the shared family source in one deterministic pass so the
// runtime class parser, the lexicon files, the typo tables, the class tables
// and the training set all carry the same family forms.
for (const def of Object.values(CLASS_DEFS)) expandClassFamilyLexical(def);

/** THE GENERATED SPACING TYPO, MAPPED BACK TO ITS CANONICAL PHRASE.
 *
 *  The typo generator emits a fused-spacing row for every multi-word class
 *  variant («подредипоцена», «nearthemall», «воДебарМаалоикајКапитолМол»).
 *  The handler's own extractors are word-boundary based, so a fused row would
 *  otherwise be a dead table entry. This lookup is the class-level normaliser:
 *  a message with no whitespace that compacts to a known class variant is
 *  replaced by that variant before any lane reads it. It never touches a
 *  normal spaced message, and it never invents a phrase the class table does
 *  not already carry. */
let CLASS_COMPACT_MAP: Map<string, string> | undefined;
export function canonicalClassPhrase(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || /\s/u.test(trimmed)) return text;
  // The compact map drops punctuation, so a fused open-minimum token
  // («2+bedrooms») shares its key with the exact form («2bedrooms»).
  // Preserve the plus token verbatim; the class parser reads it as the
  // open minimum instead of letting the map rewrite it to «2 bedrooms».
  if (/\+/u.test(trimmed)) return text;
  if (!CLASS_COMPACT_MAP) {
    CLASS_COMPACT_MAP = new Map();
    for (const def of Object.values(CLASS_DEFS)) {
      for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
        for (const variants of Object.values(def.lexical[bucket])) {
          for (const variant of variants) {
            // Remove the spaces BEFORE folding: canonicalFold drops «в»
            // between vowels, so a fused row («куќаво») and its spaced
            // canonical («куќа во») must take the same key.
            const key = compactFold(variant.replace(/\s+/gu, ''));
            if (key.length >= 3 && !CLASS_COMPACT_MAP.has(key)) CLASS_COMPACT_MAP.set(key, variant);
          }
        }
      }
    }
  }
  return CLASS_COMPACT_MAP.get(compactFold(trimmed)) ?? text;
}

// THE BEDROOM-RELEASE FORMS BY FOLDED KEY (Gap 3): the generated typo table
// includes fused spacing («немаврска», «anynumber»), mixed script («анy»,
// «wхатевер») and Cyrillic-spelled English («доесн'т маттер»). The handler's
// word-boundary regexes cannot see those; the folded set is the class-level
// answer and covers every row the generator emits. Clear forms waive size on
// their own; uncertain forms waive only when the bedrooms ask is on the table.
let BEDROOM_RELEASE_FOLDS: { clear: Set<string>; uncertain: Set<string> } | undefined;
function bedroomReleaseFolds(): { clear: Set<string>; uncertain: Set<string> } {
  if (!BEDROOM_RELEASE_FOLDS) {
    const clear = new Set<string>();
    const uncertain = new Set<string>();
    for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
      const lex = BEDROOM_RELEASE_CLASS.lexical[bucket];
      for (const v of lex.release_clear ?? []) clear.add(compactFold(v.replace(/\s+/gu, '')));
      for (const v of lex.release_uncertain ?? []) uncertain.add(compactFold(v.replace(/\s+/gu, '')));
    }
    BEDROOM_RELEASE_FOLDS = { clear, uncertain };
  }
  return BEDROOM_RELEASE_FOLDS;
}

export function isBedroomReleaseForm(text: string, includeUncertain = false): boolean {
  const key = compactFold(text.replace(/\s+/gu, ''));
  const folds = bedroomReleaseFolds();
  return folds.clear.has(key) || (includeUncertain && folds.uncertain.has(key));
}

// THE GENERATED EMBEDDED CLASS PHRASE (Gap 4): a class variant can arrive
// fused («nearthemall», «воблизинанамол») or transliterated into the other
// script («неар тхе малл», «цлосе то тхе малл») inside a full sentence. The
// compact fold keeps script, spacing and punctuation neutral, so the variant
// is found as a substring of the folded message and mapped back to its
// canonical spaced spelling.
let CLASS_FOLDED: Map<string, Array<{ key: string; variant: string }>> | undefined;
export function classPhraseMatch(text: string, cls: string): string | undefined {
  if (!CLASS_FOLDED) CLASS_FOLDED = new Map();
  let list = CLASS_FOLDED.get(cls);
  if (!list) {
    const def = CLASS_DEFS[cls];
    const entries: Array<{ key: string; variant: string }> = [];
    if (def) {
      for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
        for (const variants of Object.values(def.lexical[bucket])) {
          for (const variant of variants) entries.push({ key: compactFold(variant), variant });
        }
      }
    }
    entries.sort((a, b) => b.key.length - a.key.length);
    list = entries;
    CLASS_FOLDED.set(cls, list);
  }
  const folded = compactFold(text);
  return list.find(e => e.key.length >= 4 && folded.includes(e.key))?.variant;
}

const NUMERAL_WORDS: Array<[string, number]> = [
  ['два', 2], ['двата', 2], ['две', 2], ['двете', 2], ['2', 2], ['two', 2], ['both', 2],
  ['три', 3], ['трите', 3], ['3', 3], ['three', 3],
  ['четири', 4], ['четирите', 4], ['4', 4], ['four', 4],
  ['пет', 5], ['петте', 5], ['5', 5], ['five', 5],
  ['десет', 10], ['десетте', 10], ['10', 10], ['ten', 10],
  ['дваесет', 20], ['дваесетте', 20], ['20', 20], ['twenty', 20],
];
let NUMERAL_KEYS: Map<string, number> | undefined;

/** The numeral's value (the size a set marker names), or undefined.
 *  `folded` must be a canonicalFold() token. */
export function numeralSize(folded: string): number | undefined {
  if (!NUMERAL_KEYS) {
    NUMERAL_KEYS = new Map();
    for (const [w, n] of NUMERAL_WORDS) NUMERAL_KEYS.set(canonicalFold(w), n);
  }
  const t = folded.trim();
  if (/^[2-5]$/u.test(t)) return Number(t);
  return NUMERAL_KEYS.get(t);
}
