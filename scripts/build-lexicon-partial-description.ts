/**
 * Builds data/lexicon-partial-description-typos.json from the partial-description
 * class lexicon. Applies the standard typo rules (transliteration, diacritic
 * omission, case, punctuation, spacing, misspelling) plus the class-specific
 * typos named in the report: гарсоњера without њ and Кирија without ј.
 */
import fs from 'node:fs';
import {
  DIACRITIC_OMISSION, toLatinStandard, toLatinAmbiguous, toCyrillicLatin,
} from '../src/llm/variants';

type Bucket = 'cyrillic' | 'latin' | 'english';
type Language = 'Macedonian' | 'English';
interface Entry { variant: string; rules: string[]; script: 'Cyrillic' | 'Latin'; language: Language; }
const base = JSON.parse(fs.readFileSync('data/lexicon-partial-description.json', 'utf8')) as {
  class: string; structural_forms: string[]; variants: Record<Bucket, Record<string, string[]>>;
  diacritic_omission: Record<string, string>;
};
const RULES = ['canonical', 'translit_standard', 'translit_ambiguous', 'latin_to_cyrillic',
  'diacritic_omission', 'case', 'spacing', 'punctuation', 'misspelling', 'class_typo'];
const scriptOf = (v: string): 'Cyrillic' | 'Latin' => /[\u0400-\u04FF]/u.test(v) ? 'Cyrillic' : 'Latin';
const DIACRITIC_CHARS = /[ќѓѕљњџј]/u;

function misspell(v: string): string {
  return v
    .replace(/([аеиоу])в(?=[аеиоу])/gu, '$1')
    .replace(/ност/gu, 'нст')
    .replace(/гарсоњера/gu, 'гарсојера')
    .replace(/garsonjera/giu, 'garsojera')
    .replace(/Кирија/gu, 'Кириа')
    .replace(/Kirija/gu, 'Kiria');
}

function generate(variant: string, bucket: Bucket): Entry[] {
  const isEnglish = bucket === 'english';
  const lang: Language = isEnglish ? 'English' : 'Macedonian';
  const out: Entry[] = [];
  const seen = new Set<string>();
  const add = (v: string | undefined, rules: string[], script = scriptOf(v ?? ''), language = lang): void => {
    if (!v) return;
    const t = v.trim();
    if (!t || t.length < 2 || seen.has(t)) return;
    seen.add(t);
    out.push({ variant: t, rules, script, language });
  };
  add(variant, ['canonical'], scriptOf(variant), lang);
  const upper = variant.toUpperCase();
  if (upper !== variant) add(upper, ['case']);
  if (!/[?!.,]$/u.test(variant)) add(variant + '?', ['punctuation']);
  if (/\s/u.test(variant)) add(variant.replace(/\s+/gu, ''), ['spacing']);
  if (!isEnglish) {
    if (scriptOf(variant) === 'Cyrillic') {
      add(toLatinStandard(variant), ['translit_standard'], 'Latin', 'Macedonian');
      if (/[ѓќжчшљњџѕ]/u.test(variant)) add(toLatinAmbiguous(variant), ['translit_ambiguous'], 'Latin', 'Macedonian');
    } else {
      add(toCyrillicLatin(variant), ['latin_to_cyrillic'], 'Cyrillic', 'Macedonian');
    }
  }
  if (DIACRITIC_CHARS.test(variant)) {
    let d = variant;
    for (const [k, v] of Object.entries(DIACRITIC_OMISSION)) d = d.split(k).join(v);
    if (d !== variant) add(d, ['diacritic_omission']);
  }
  const miss = misspell(variant);
  if (miss !== variant) add(miss, ['misspelling', 'class_typo']);
  return out;
}

const outVariants: Record<Bucket, Record<string, Entry[]>> = { cyrillic: {}, latin: {}, english: {} };
for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
  for (const form of base.structural_forms) {
    const list = base.variants[bucket]?.[form] ?? [];
    const entries: Entry[] = [];
    for (const v of list) entries.push(...generate(v, bucket));
    const dedup: Entry[] = [];
    const seen = new Set<string>();
    for (const e of entries) { if (seen.has(e.variant)) continue; seen.add(e.variant); dedup.push(e); }
    outVariants[bucket][form] = dedup;
  }
}
fs.writeFileSync('data/lexicon-partial-description-typos.json', JSON.stringify({
  class: base.class, rules: RULES, variants: outVariants,
}, null, 2) + '\n');
let rows = 0;
for (const b of ['cyrillic', 'latin', 'english'] as const) {
  for (const f of base.structural_forms) rows += outVariants[b][f]!.length;
}
console.log(`[lexicon] partial-description rows=${rows}`);
