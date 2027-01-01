/**
 * THE TYPO AND VARIANT GENERATOR (Part B/C §2).
 *
 * Applies the deterministic rules of runbook §2.1 to every lexicon variant and
 * writes data/lexicon-<class>-typos.json:
 *   translit_standard, translit_ambiguous, latin_to_cyrillic,
 *   diacritic_omission, case, spacing, punctuation, misspelling, numeral,
 *   colloquial (and combination typos via the numeral rule inside a phrase).
 *
 * Each generated entry records the typed script and language, so the class
 * table has its script and language columns.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CLASS_DEFS } from '../src/llm/variantGrammar';
import {
  DIACRITIC_OMISSION, toLatinStandard, toLatinAmbiguous, toCyrillicLatin,
} from '../src/llm/variants';

const ROOT = process.cwd();

type Bucket = 'cyrillic' | 'latin' | 'english';
type Language = 'Macedonian' | 'English';

interface TypoEntry {
  variant: string;
  rules: string[];
  script: 'Cyrillic' | 'Latin';
  language: Language;
}

const NUMERAL_DIGIT: Record<string, string> = {
  'два': '2', 'две': '2', 'двата': '2', 'двете': '2',
  'три': '3', 'трите': '3', 'четири': '4', 'четирите': '4', 'пет': '5', 'петте': '5',
  'two': '2', 'both': '2', 'three': '3', 'four': '4', 'five': '5',
  'десет': '10', 'десетте': '10', 'deset': '10', 'desette': '10', 'ten': '10',
  'дваесет': '20', 'дваесетте': '20', 'dvaeset': '20', 'dvaesette': '20', 'twenty': '20',
};
// The definite numeral form (runbook §2.1: "три" → "трите", "два" → "двата").
const NUMERAL_DEFINITE: Record<string, string> = {
  'два': 'двата', 'две': 'двете', 'три': 'трите', 'четири': 'четирите', 'пет': 'петте',
  'dva': 'dvata', 'dve': 'dvete', 'tri': 'trite', 'chetiri': 'chetirite', 'pet': 'pette',
  'two': 'two', 'three': 'three', 'four': 'four', 'five': 'five',
  'десет': 'десетте', 'дваесет': 'дваесетте', 'deset': 'desette', 'dvaeset': 'dvaesette',
  'ten': 'ten', 'twenty': 'twenty',
};
const AMBIGUOUS_CHARS = /[ѓќжчшљњџѕ]/u;
const DIACRITIC_CHARS = /[ќѓѕљњџј]/u;

function scriptOf(v: string): 'Cyrillic' | 'Latin' {
  return /[\u0400-\u04FF]/u.test(v) ? 'Cyrillic' : 'Latin';
}

function mapCase(m: string, target: string): string {
  return [...target].map((ch, i) => {
    const src = m[i] ?? '';
    return src && src === src.toUpperCase() && src !== src.toLowerCase()
      ? ch.toUpperCase()
      : ch;
  }).join('');
}

function misspell(v: string): string {
  // Rule 1 (runbook example "станови" → "станои"): a «в» between two vowels
  // drops. Rule 2 (runbook example "недвижности" → "недвижнсти"): the «о» in
  // the «ност» sequence drops. Rule 3: the observed sale-verb «ц» slip
  // (продава → продаца, prodava → prodaca) and the Latin «kade» → «cate»
  // slip share one phonological-confusion rule family, not a one-off phrase.
  return v
    .replace(/(?<![\p{L}])(прода)в/giu, (_m, s: string) => `${s}${s === s.toUpperCase() ? 'Ц' : 'ц'}`)
    .replace(/(?<![\p{L}])prodav/giu, 'prodac')
    .replace(/([аеиоу])в(?=[аеиоу])/gu, '$1')
    .replace(/ност/gu, 'нст')
    .replace(/(?<![\p{L}])kade(?![\p{L}])/giu, m => /^[A-Z]/u.test(m) ? 'Cate' : 'cate')
    // Rule 4 (operator brief 2026-12-22, Class I): the observed «две» → «дбе»
    // slip (and Latin dve → dbe), plus the observed preposition slip во → бо
    // (vo → bo). Whole-token only so normal words stay untouched.
    .replace(/(?<![\p{L}])две(?![\p{L}])/giu, m => (m[0] === 'Д' ? 'Дбе' : 'дбе'))
    .replace(/(?<![\p{L}])dve(?![\p{L}])/giu, m => (m[0] === 'D' ? 'Dbe' : 'dbe'))
    .replace(/(?<![\p{L}])во(?![\p{L}])/giu, m => (m[0] === 'В' ? 'Бо' : 'бо'))
    .replace(/(?<![\p{L}])vo(?![\p{L}])/giu, m => (m[0] === 'V' ? 'Bo' : 'bo'))
    // Rule 5 (operator brief 2026-12-23, Class O): the observed «што» → «шро»
    // slip (and Latin standard «shto» → «shro») — whole token, case kept.
    .replace(/(?<![\p{L}])што(?![\p{L}])/giu, m => (
      m === m.toUpperCase() && m === m.toLowerCase() ? m
        : m[0] === 'Ш' || m[0] === 'ш' ? (m === 'што' ? 'шро' : m === 'ШТО' ? 'ШРО' : 'Шро')
          : m.replace(/т/u, 'р')
    ))
    .replace(/(?<![\p{L}])shto(?![\p{L}])/giu, m => (/^SHT/.test(m) ? 'SHRO' : /^Sht/.test(m) ? 'Shro' : 'shro'))
    // Rule 6 (field capture 2026-12-31: «KOLKU VI E PROCIZIJATA ?»): the
    // observed «в» → «ц» slip in «провизија» / «provizija». Stem-level so every
    // inflection and casing gets its own generated misspelling row.
    .replace(/провизиј/giu, m => mapCase(m, 'процизиј'))
    .replace(/provizij/giu, m => mapCase(m, 'procizij'));
}

function numeralVariant(v: string, phase: 'digit' | 'definite'): string | undefined {
  let changed = false;
  const parts = v.split(/(\s+)/u);
  const out = parts.map(part => {
    const low = part.toLowerCase();
    if (phase === 'digit') {
      const d = NUMERAL_DIGIT[low];
      if (d) { changed = true; return d; }
    } else {
      const d = NUMERAL_DEFINITE[low];
      if (d && d !== low) { changed = true; return d; }
    }
    return part;
  });
  return changed ? out.join('') : undefined;
}

function colloquialVariant(v: string): string | undefined {
  if (/(?:становиве|становите)$/u.test(v)) return v.replace(/(?:становиве|становите)$/u, 'станови');
  if (/(?:недвижностиве|недвижностите)$/u.test(v)) return v.replace(/(?:недвижностиве|недвижностите)$/u, 'недвижности');
  if (/(?:stanovive|stanovite)$/iu.test(v)) return v.replace(/(?:stanovive|stanovite)$/iu, 'stanovi');
  if (/(?:nedviznostive|nedviznostite)$/iu.test(v)) return v.replace(/(?:nedviznostive|nedviznostite)$/iu, 'nedviznosti');
  return undefined;
}

function generate(variant: string, bucket: Bucket, combos = false): TypoEntry[] {
  const isEnglish = bucket === 'english';
  const lang: Language = isEnglish ? 'English' : 'Macedonian';
  const out: TypoEntry[] = [];
  const seen = new Set<string>();
  const add = (v: string | undefined, rules: string[], script = scriptOf(v ?? ''), language = lang): void => {
    if (!v) return;
    const t = v.trim();
    if (!t || t.length < 2) return;
    if (seen.has(t)) return;
    seen.add(t);
    out.push({ variant: t, rules, script, language });
  };

  // Canonical form (the lexicon variant as typed in its own script/language).
  add(variant, ['canonical'], scriptOf(variant), lang);

  // Case folding ("СТАНОВИВЕ" → "становиве": the generated variant is the
  // upper-case spelling; the resolver lowercases both sides).
  const upper = variant.toUpperCase();
  if (upper !== variant) add(upper, ['case']);

  // Punctuation variants ("становиве?").
  if (!/[?!.,]$/u.test(variant)) {
    add(variant + '?', ['punctuation']);
  }

  // Spacing variants ("овие три" → "овиетри").
  if (/\s/u.test(variant)) {
    add(variant.replace(/\s+/gu, ''), ['spacing']);
  }

  const script = scriptOf(variant);

  // Transliteration rules (Macedonian only — English words stay English).
  if (!isEnglish) {
    if (script === 'Cyrillic') {
      add(toLatinStandard(variant), ['translit_standard'], 'Latin', 'Macedonian');
      if (AMBIGUOUS_CHARS.test(variant)) {
        add(toLatinAmbiguous(variant), ['translit_ambiguous'], 'Latin', 'Macedonian');
      }
    } else {
      add(toCyrillicLatin(variant), ['latin_to_cyrillic'], 'Cyrillic', 'Macedonian');
    }
  }

  // Diacritic omission ("ќ" → "к", "ѓ" → "г", …).
  if (DIACRITIC_CHARS.test(variant)) {
    let d = variant;
    for (const [k, v] of Object.entries(DIACRITIC_OMISSION)) d = d.split(k).join(v);
    if (d !== variant) add(d, ['diacritic_omission']);
  }

  // Common misspellings.
  const miss = misspell(variant);
  if (miss !== variant) add(miss, ['misspelling']);

  // Numeral word variants ("три" → "3", "три" → "трите", "овие три" → "овие 3").
  add(numeralVariant(variant, 'digit'), ['numeral']);
  add(numeralVariant(variant, 'definite'), ['numeral']);
  // Combination typos: apply the misspelling/diacritic rules to the numeral
  // variant as well ("овие 3" stays; the phrase's own typo rides along).

  // Colloquial forms ("становиве" → "станови").
  add(colloquialVariant(variant), ['colloquial']);

  // COMBINATION TYPOS (the two 2026-12-23 classes): the observed field row is
  // not canonical, upper, punctuation or misspelling alone — it is upper +
  // misspelling + punctuation together («ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?»).
  // Opt-in per class so the older generated tables stay unchanged.
  if (combos && miss !== variant) {
    if (miss !== miss.toUpperCase()) add(miss.toUpperCase(), ['case', 'misspelling']);
    if (/\s/u.test(miss)) add(miss.replace(/\s+/gu, ''), ['spacing', 'misspelling']);
    if (!/[?!.,]$/u.test(miss)) add(miss + '?', ['punctuation', 'misspelling']);
    if (!isEnglish) {
      if (scriptOf(miss) === 'Cyrillic') {
        add(toLatinStandard(miss), ['translit_standard', 'misspelling'], 'Latin', 'Macedonian');
        if (AMBIGUOUS_CHARS.test(miss)) {
          add(toLatinAmbiguous(miss), ['translit_ambiguous', 'misspelling'], 'Latin', 'Macedonian');
        }
      } else {
        add(toCyrillicLatin(miss), ['latin_to_cyrillic', 'misspelling'], 'Cyrillic', 'Macedonian');
      }
    }
    if (DIACRITIC_CHARS.test(miss)) {
      let dm = miss;
      for (const [k, v] of Object.entries(DIACRITIC_OMISSION)) dm = dm.split(k).join(v);
      if (dm !== miss) add(dm, ['diacritic_omission', 'misspelling']);
    }
  }

  return out;
}

const RULES = [
  'canonical', 'translit_standard', 'translit_ambiguous', 'latin_to_cyrillic',
  'diacritic_omission', 'case', 'spacing', 'punctuation', 'misspelling',
  'numeral', 'colloquial',
];

let totalClasses = 0;
let totalRows = 0;
const onlyClass = process.env.ONLY_CLASS;
for (const [cls, def] of Object.entries(CLASS_DEFS)) {
  if (onlyClass && cls !== onlyClass) continue;
  const lexPath = path.join(ROOT, def.file);
  if (!fs.existsSync(lexPath)) {
    console.error(`[typos] missing lexicon ${def.file} — run scripts/build-lexicon.ts first`);
    process.exit(1);
  }
  const lex = JSON.parse(fs.readFileSync(lexPath, 'utf8')) as {
    variants: Record<Bucket, Record<string, string[]>>;
  };
  const outVariants: Record<Bucket, Record<string, TypoEntry[]>> = {
    cyrillic: {}, latin: {}, english: {},
  };
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of def.structural_forms) {
      const list = lex.variants[bucket]?.[form] ?? [];
      const entries: TypoEntry[] = [];
      for (const v of list) entries.push(...generate(v, bucket, def.combination_typos === true));
      // Dedupe merged across source variants, keeping the first rule label.
      const dedup: TypoEntry[] = [];
      const seen = new Set<string>();
      for (const e of entries) {
        if (seen.has(e.variant)) continue;
        seen.add(e.variant);
        dedup.push(e);
      }
      outVariants[bucket][form] = dedup;
    }
  }
  const typoPath = path.join(ROOT, `data/lexicon-${cls}-typos.json`);
  fs.writeFileSync(typoPath, JSON.stringify({
    class: def.class,
    rules: RULES,
    variants: outVariants,
  }, null, 2) + '\n');
  totalClasses++;
  let rows = 0;
  console.log(`[typos] data/lexicon-${cls}-typos.json`);
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of def.structural_forms) {
      const n = outVariants[bucket][form]!.length;
      rows += n;
      console.log(`  ${bucket}/${form}: ${n}`);
    }
  }
  totalRows += rows;
  console.log(`  class total: ${rows}`);
}
console.log(`[typos] classes=${totalClasses} rows=${totalRows}`);
