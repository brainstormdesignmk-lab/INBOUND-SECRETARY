/**
 * THE CLASS GRAMMARS — structural forms and their word classes.
 *
 * One definition of the structural forms, shared by the lexicon builder
 * (scripts/build-lexicon.ts), the typo generator (scripts/generate-typos.ts),
 * the class-table tests and the runtime resolvers. The grammar is the class
 * fix; the lexicon files are its variants.
 */
import { canonicalFold } from './variants';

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
      set_3: ['овие три по м²', 'овие три по квадрат', 'колку е овие три по м²', 'сите три по м²'],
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

export const CLASS_DEFS: Record<string, ClassDef> = {
  'presentation-batch': PRESENTATION_BATCH_CLASS,
  'set-markers': SET_MARKER_CLASS,
  'answer-forms': ANSWER_FORM_CLASS,
  'landmarks': LANDMARK_CLASS,
  'comparison': COMPARISON_CLASS,
  'distance': DISTANCE_CLASS,
  'fee-scaling': FEE_SCALING_CLASS,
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
};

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
