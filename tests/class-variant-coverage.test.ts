/**
 * CLASS AUDIT — every class in CLASS_DEFS must have a synced lexicon and typo
 * table, no unexplained empty language/form cell, and English coverage for the
 * two availability classes.
 *
 * The audit is metadata-level (definitions ↔ generated data files): the class
 * tables themselves prove the routing. Run this test after changing any class
 * definition, and regenerate with:
 *   LEXICON_ONLY=<class> npx tsx scripts/build-lexicon.ts
 *   ONLY_CLASS=<class> npx tsx scripts/generate-typos.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CLASS_DEFS, type ClassDef } from '../src/llm/variantGrammar';

type Bucket = 'cyrillic' | 'latin' | 'english';
const BUCKETS: Bucket[] = ['cyrillic', 'latin', 'english'];

interface LexiconFile {
  class?: string;
  structural_forms?: string[];
  variants?: Partial<Record<Bucket, Record<string, string[]>>>;
}

interface TypoFile {
  class?: string;
  variants?: Partial<Record<Bucket, Record<string, Array<{ variant: string; rules?: string[] }>>>>;
}

function readJson<T>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')) as T;
}

/** The structural-form cells that intentionally hold one language only:
 *  English forms live in the english bucket and Macedonian forms in
 *  cyrillic/latin. These are form slots, not missing translations. */
const INTENTIONAL_LANGUAGE_EMPTY = new Map<string, string>([
  // landmarks: Macedonian place prepositions vs English place prepositions.
  ['landmarks/cyrillic/near+landmark', 'Macedonian form only'],
  ['landmarks/cyrillic/close_to+landmark', 'Macedonian form only'],
  ['landmarks/latin/near+landmark', 'Macedonian form only'],
  ['landmarks/latin/close_to+landmark', 'Macedonian form only'],
  ['landmarks/english/kaj+landmark', 'Macedonian form only'],
  ['landmarks/english/do+landmark', 'Macedonian form only'],
  ['landmarks/english/blizu+landmark', 'Macedonian form only'],
  ['landmarks/english/pokraj+landmark', 'Macedonian form only'],
  // landmark-name: English where-is forms vs Macedonian where-is forms.
  ['landmark-name/cyrillic/where_is', 'English form only'],
  ['landmark-name/latin/where_is', 'English form only'],
  ['landmark-name/english/kaj_e', 'Macedonian form only'],
  ['landmark-name/english/kade_e', 'Macedonian form only'],
  ['landmark-name/english/kade_se_naogja', 'Macedonian form only'],
  // discovery-change: offer/want type+location forms are language-specific.
  ['discovery-change/cyrillic/offer_type_location', 'English form only'],
  ['discovery-change/cyrillic/want_type_location', 'English form only'],
  ['discovery-change/latin/offer_type_location', 'English form only'],
  ['discovery-change/latin/want_type_location', 'English form only'],
  ['discovery-change/english/ponudi_type_location', 'Macedonian form only'],
  ['discovery-change/english/sakam_type_location', 'Macedonian form only'],
  // prices-not-set-by-agency: the English-* forms are English-only, the
  // Macedonian plural/singular/bare forms are cyrillic/latin-only.
  ['prices-not-set-by-agency/cyrillic/english_prices_expensive', 'English form only'],
  ['prices-not-set-by-agency/cyrillic/english_bare_expensive', 'English form only'],
  ['prices-not-set-by-agency/latin/english_prices_expensive', 'English form only'],
  ['prices-not-set-by-agency/latin/english_bare_expensive', 'English form only'],
  ['prices-not-set-by-agency/english/plural_prices_expensive', 'Macedonian form only'],
  ['prices-not-set-by-agency/english/singular_price_expensive', 'Macedonian form only'],
  ['prices-not-set-by-agency/english/bare_expensive', 'Macedonian form only'],
  // served-set-availability: English availability is one umbrella form; the
  // demonstrative/definite/quantifier/short-marker/plural forms are Macedonian.
  ['served-set-availability/cyrillic/english_availability', 'English form only'],
  ['served-set-availability/latin/english_availability', 'English form only'],
  ['served-set-availability/english/demonstrative_availability', 'Macedonian form only'],
  ['served-set-availability/english/definite_availability', 'Macedonian form only'],
  ['served-set-availability/english/quantifier_availability', 'Macedonian form only'],
  ['served-set-availability/english/short_marker_availability', 'Macedonian form only'],
  ['served-set-availability/english/bare_plural_availability', 'Macedonian form only'],
]);

test('class audit: every CLASS_DEFS class has an in-sync lexicon and generated typo table', () => {
  const failures: string[] = [];
  const defs = Object.entries(CLASS_DEFS) as Array<[string, ClassDef]>;
  assert.ok(defs.length > 0, 'CLASS_DEFS has classes');

  for (const [cls, def] of defs) {
    try {
      assert.equal(def.class, cls, `${cls}: definition key matches class name`);
      const lex = readJson<LexiconFile>(def.file);
      const typoRel = def.file.replace(/\.json$/u, '-typos.json');
      const typo = readJson<TypoFile>(typoRel);
      assert.equal(lex.class, cls, `${cls}: lexicon class matches`);
      assert.equal(typo.class, cls, `${cls}: typo table class matches`);
      assert.deepEqual(
        [...(lex.structural_forms ?? [])].sort(),
        [...def.structural_forms].sort(),
        `${cls}: lexicon structural_forms match the class definition`,
      );

      for (const bucket of BUCKETS) {
        for (const form of def.structural_forms) {
          const defined = def.lexical[bucket]?.[form] ?? [];
          const lexicon = lex.variants?.[bucket]?.[form] ?? [];
          const typoRows = typo.variants?.[bucket]?.[form];
          assert.ok(Array.isArray(typoRows), `${cls}/${bucket}/${form}: typo table carries the form`);
          for (const phrase of defined) {
            assert.ok(lexicon.includes(phrase), `${cls}/${bucket}/${form}: lexicon contains ${JSON.stringify(phrase)}`);
          }
          const typoSet = new Set(typoRows.map(r => r.variant));
          for (const phrase of lexicon) {
            // The generator deliberately skips one-character surface forms
            // (e.g. the digits 2..5 in set-markers); they stay in the lexicon
            // for the structural parser.
            if (phrase.trim().length < 2) continue;
            // The generator trims each surface form before de-duplicating, so
            // a harvested lexicon row with trailing whitespace maps to its
            // trimmed canonical typo row.
            assert.ok(typoSet.has(phrase.trim()), `${cls}/${bucket}/${form}: typo table contains ${JSON.stringify(phrase)}`);
          }
        }
        for (const form of Object.keys(lex.variants?.[bucket] ?? {})) {
          assert.ok(def.structural_forms.includes(form), `${cls}/${bucket}/${form}: no stale lexicon form`);
        }
        for (const form of Object.keys(typo.variants?.[bucket] ?? {})) {
          assert.ok(def.structural_forms.includes(form), `${cls}/${bucket}/${form}: no stale typo form`);
        }
      }
    } catch (e) {
      failures.push(`${cls}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} class sync failures:\n${failures.slice(0, 20).join('\n')}`);
});

test('class audit: every class has a non-empty form and English bucket; no unexplained empty language cell', () => {
  const failures: string[] = [];
  const seenIntentional = new Set<string>();
  for (const [cls, def] of Object.entries(CLASS_DEFS) as Array<[string, ClassDef]>) {
    const lex = readJson<LexiconFile>(def.file);
    const typo = readJson<TypoFile>(def.file.replace(/\.json$/u, '-typos.json'));
    let englishTotal = 0;
    for (const bucket of BUCKETS) {
      for (const form of def.structural_forms) {
        const lexicon = lex.variants?.[bucket]?.[form] ?? [];
        const typoRows = typo.variants?.[bucket]?.[form] ?? [];
        if (bucket === 'english') englishTotal += lexicon.length;
        if (lexicon.length === 0) {
          const key = `${cls}/${bucket}/${form}`;
          if (INTENTIONAL_LANGUAGE_EMPTY.has(key)) {
            seenIntentional.add(key);
          } else {
            failures.push(`${key}: lexicon has no variant (add variants or document why it is language-specific)`);
          }
          if (typoRows.length !== 0) failures.push(`${key}: empty lexicon cell has ${typoRows.length} typo rows`);
        } else if (typoRows.length === 0) {
          failures.push(`${cls}/${bucket}/${form}: lexicon has ${lexicon.length} variants but the typo table is empty`);
        }
      }
    }
    for (const form of def.structural_forms) {
      const total = BUCKETS.reduce((n, b) => n + (lex.variants?.[b]?.[form]?.length ?? 0), 0);
      if (total === 0) failures.push(`${cls}/${form}: structural form has no variant in any language`);
    }
    if (englishTotal === 0) failures.push(`${cls}: no English variants at all`);
  }
  for (const key of INTENTIONAL_LANGUAGE_EMPTY.keys()) {
    if (!seenIntentional.has(key)) {
      failures.push(`${key}: allowlisted as language-specific but now has variants; remove it from INTENTIONAL_LANGUAGE_EMPTY`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} coverage failures:\n${failures.slice(0, 20).join('\n')}`);
});

test('class audit: English bare availability and availability statement variants are present', () => {
  const avt = CLASS_DEFS['owner-availability-and-time'];
  const timeNot = CLASS_DEFS['time-not-available-client-chooses'];
  assert.ok(avt, 'owner-availability-and-time is defined');
  assert.ok(timeNot, 'time-not-available-client-chooses is defined');
  assert.ok((avt.lexical.english.available_only ?? []).length > 0,
    'owner-availability-and-time has English available_only variants');
  assert.ok((timeNot.lexical.english.availability_statement ?? []).length > 0,
    'time-not-available-client-chooses has English availability_statement variants');
});
