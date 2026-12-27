/**
 * THE CLASS GRAMMARS — structural forms and their word classes.
 *
 * One definition of the structural forms, shared by the lexicon builder
 * (scripts/build-lexicon.ts), the typo generator (scripts/generate-typos.ts),
 * the class-table tests and the runtime resolvers. The grammar is the class
 * fix; the lexicon files are its variants.
 */
import { canonicalFold, compactFold } from './variants';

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
      where_is_ask: ['мора да знам кај се наоѓа за да знам дали е за мене', 'каде е', 'каде се наоѓа'],
      address_ask: ['која му е адресата', 'точната адреса', 'на која улица е'],
      area_confirm_location_ask: ['во Маџар Маало ли е\nќе може ли локација', 'во Маџар Маало ли е. ќе може ли локација'],
      far_landmark_distance: ['на колкаво растојание е од Вип пошта', 'колку е далеку од Вип пошта', 'на кое растојание е од Вип пошта'],
    },
    latin: {
      where_is_ask: ['moram da znam kaj se naogja za da znam dali e za mene', 'kade e', 'kade se naogja'],
      address_ask: ['koja mu e adresata', 'tocnata adresa', 'na koja ulica e'],
      area_confirm_location_ask: ['vo Madjar Maalo li e\nke moze li lokacija', 'vo Madjar Maalo li e. ke moze li lokacija'],
      far_landmark_distance: ['na kolkavo rastojanie e od Vip posta', 'kolku e daleku od Vip posta', 'na koe rastojanie e od Vip posta'],
    },
    english: {
      where_is_ask: ['where is it', 'where is the flat', 'i need to know where it is'],
      address_ask: ['what is the address', 'exact address', 'which street is it on'],
      area_confirm_location_ask: ['is it in Madjar Maalo? can i get the location', 'is it in Madjar Maalo and can you give me the location'],
      far_landmark_distance: ['how far is Vip Posta', 'what is the distance from Vip Posta', 'how far is it from Vip Posta'],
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
  structural_forms: ['day_statement', 'clock_followup', 'day_confirmation', 'owner_day_only'],
  lexical: {
    cyrillic: {
      day_statement: ['денес', 'денеска', 'утре', 'петок'],
      clock_followup: ['во 5', 'во 5 и пол', 'во 7', 'во 17:30', 'во 5 и 30'],
      day_confirmation: ['денес', 'денеска'],
      // The [01:17]/[01:20] class: during an owner exchange a day-only
      // counter is a NEW day proposal and must not inherit the refused clock.
      owner_day_only: ['понеделник', 'вторник', 'среда', 'петок'],
    },
    latin: {
      day_statement: ['denes', 'deneska', 'utre', 'petok'],
      clock_followup: ['vo 5', 'vo 5 i pol', 'vo 7', 'vo 17:30', 'vo 5 i 30'],
      day_confirmation: ['denes', 'deneska'],
      owner_day_only: ['ponedelnik', 'vtornik', 'sreda', 'petok'],
    },
    english: {
      day_statement: ['today', 'tomorrow', 'friday'],
      clock_followup: ['at 5', 'at 5:30', 'at 7', '17:30', '5 pm'],
      day_confirmation: ['today'],
      owner_day_only: ['today', 'tomorrow'],
    },
  },
  colloquial: ['денес', 'утре', 'today'],
  inflections: ['денеска', 'утре'],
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
      type: ['куќа', 'стан', 'гарсоњера', 'деловен простор', 'плац'],
      type_region: ['куќа кај Католичка', 'куќа во Центар', 'куќа кај Католичка реонот'],
      previous_ref: ['имавте една куќа кај Католичка', 'имаше една куќа кај Католичка', 'имавте една куќа кај Католичка реонот', 'куќата што ја видов', 'една куќа кај Католичка'],
      availability: ['дали е слободна', 'дали уште се издава', 'дали е достапна', 'дали е слободна куќата', 'дали уште се издава куќата'],
      info: ['информации за куќата', 'информации за куќиве', 'информации за куќата кај Католичка', 'кажи ми повеќе за куќата', 'што има за куќата'],
    },
    latin: {
      type: ['kukja', 'stan', 'garsonjera', 'deloven prostor', 'plac'],
      type_region: ['kukja kaj Katolichka', 'kukja vo Centar', 'kukja kaj Katolichka reonot'],
      previous_ref: ['imavte edna kukja kaj Katolichka', 'imase edna kukja kaj Katolichka', 'imavte edna kukja kaj Katolichka reonot', 'kukjata sto ja vidov', 'edna kukja kaj Katolichka'],
      availability: ['dali e slobodna', 'dali uste se izdava', 'dali e dostapna', 'dali e slobodna kukjata', 'dali uste se izdava kukjata'],
      info: ['informacii za kukjata', 'informacii za kukjive', 'informacii za kukjata kaj Katolichka', 'kazi mi poveke za kukjata', 'sto ima za kukjata'],
    },
    english: {
      type: ['house', 'apartment', 'flat', 'studio', 'business premises', 'land'],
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
  structural_forms: ['list_by_sqm', 'sqm_criterion', 'sqm_desc'],
  lexical: {
    cyrillic: {
      list_by_sqm: ['дај ми листа на м2', 'дај ми листа по м2', 'направи ми листа по квадратура', 'направи ми список по квадратни метри', 'листа на квадратура', 'дај ми список по квадратура'],
      sqm_criterion: ['листа по квадратура како критериум', 'список по квадратура како критериум', 'подреди ги становите по квадратура', 'прикажи ги по квадратура', 'подреди по квадратура'],
      sqm_desc: ['листа по квадратура од најголема до најмала', 'листа по квадратура од најголем до најмал', 'дај ми листа на м2 од најголем до најмал', 'најголема квадратура прво'],
    },
    latin: {
      list_by_sqm: ['daj mi lista na m2', 'daj mi lista po m2', 'napravi mi lista po kvadratura', 'napravi mi spisok po kvadratni metri', 'lista na kvadratura', 'daj mi spisok po kvadratura'],
      sqm_criterion: ['lista po kvadratura kako kriterium', 'spisok po kvadratura kako kriterium', 'podredi gi stanovite po kvadratura', 'prikazi gi po kvadratura', 'podredi po kvadratura'],
      sqm_desc: ['lista po kvadratura od najgolema do najmala', 'lista po kvadratura od najgolem do najmal', 'daj mi lista na m2 od najgolem do najmal', 'najgolema kvadratura prvo'],
    },
    english: {
      list_by_sqm: ['give me a list by square meters', 'give me a list by square metres', 'make me a list by size', 'list by square meters', 'list by area'],
      sqm_criterion: ['list by square meters as criterion', 'sort the flats by square meters', 'sort by square meters', 'order by area', 'show them by square meters'],
      sqm_desc: ['list by square meters from largest to smallest', 'sort by square meters largest first', 'list from biggest to smallest square meters', 'largest area first'],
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
  'visit-protocol-for-the-set': VISIT_PROTOCOL_FOR_THE_SET_CLASS,
  'one-more-to-serve': ONE_MORE_TO_SERVE_CLASS,
  'the-next-two-when-there-is-one': THE_NEXT_TWO_WHEN_THERE_IS_ONE_CLASS,
};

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
