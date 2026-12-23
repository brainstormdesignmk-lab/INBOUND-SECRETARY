/**
 * Builds the unavailable-followup class lexicon files from the single class
 * grammar in src/llm/variantGrammar.ts:
 *   data/lexicon-unavailable-followup.json
 *   data/lexicon-unavailable-followup-typos.json
 *
 * The class covers follow-up questions after a missing/taken property notice:
 *   missing_status_question — "what about it / is it sold / I saw it on the ad"
 *   release_date_question   — "when will it be free / from which date"
 *
 * Rows are structural form × script × language × typo rule (case, punctuation,
 * fused spacing, transliteration, Latin→Cyrillic, diacritic omission and the
 * shared misspelling rule). The class-table test consumes the typo file.
 */
import fs from 'node:fs';
import {
  DIACRITIC_OMISSION, TRANSLITERATION, toLatinStandard, toLatinAmbiguous, toCyrillicLatin,
} from '../src/llm/variants';
import { CLASS_DEFS } from '../src/llm/variantGrammar';

type Bucket = 'cyrillic' | 'latin' | 'english';
type Language = 'Macedonian' | 'English';
interface Entry { variant: string; rules: string[]; script: 'Cyrillic' | 'Latin'; language: Language; }

const def = CLASS_DEFS['unavailable-followup'];
if (!def) throw new Error('unavailable-followup class is missing from CLASS_DEFS');

// 1) The base lexicon (canonical variants, structural forms, fold maps).
const base = {
  class: def.class,
  structural_forms: def.structural_forms,
  variants: def.lexical,
  transliteration: TRANSLITERATION,
  diacritic_omission: DIACRITIC_OMISSION,
  colloquial: def.colloquial,
  inflections: def.inflections,
  sources: { operator_brief_2026_12_22: true },
  observed: {},
};
fs.writeFileSync(def.file, JSON.stringify(base, null, 2) + '\n');

// 2) The generated typo table.
const RULES = ['canonical', 'translit_standard', 'translit_ambiguous', 'latin_to_cyrillic',
  'diacritic_omission', 'case', 'spacing', 'punctuation', 'misspelling'];
const scriptOf = (v: string): 'Cyrillic' | 'Latin' => /[\u0400-\u04FF]/u.test(v) ? 'Cyrillic' : 'Latin';
const DIACRITIC_CHARS = /[ќѓѕљњџј]/u;

function misspell(v: string): string {
  return v
    .replace(/([аеиоу])в(?=[аеиоу])/gu, '$1')
    .replace(/ност/gu, 'нст');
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
  if (miss !== variant) add(miss, ['misspelling']);
  return out;
}

const outVariants: Record<Bucket, Record<string, Entry[]>> = { cyrillic: {}, latin: {}, english: {} };
for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
  for (const form of def.structural_forms) {
    const list = def.lexical[bucket][form] ?? [];
    const entries: Entry[] = [];
    for (const v of list) entries.push(...generate(v, bucket));
    const dedup: Entry[] = [];
    const seen = new Set<string>();
    for (const e of entries) { if (seen.has(e.variant)) continue; seen.add(e.variant); dedup.push(e); }
    outVariants[bucket][form] = dedup;
  }
}
fs.writeFileSync('data/lexicon-unavailable-followup-typos.json', JSON.stringify({
  class: def.class, rules: RULES, variants: outVariants,
}, null, 2) + '\n');

let rows = 0;
for (const b of ['cyrillic', 'latin', 'english'] as const) {
  for (const f of def.structural_forms) rows += outVariants[b][f]!.length;
}
console.log(`[lexicon] unavailable-followup rows=${rows}`);
