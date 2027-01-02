/**
 * ALL-CLASSES WORD FAMILY + TYPO RECOGNITION CONTRACT (the 11:57 class fix
 * expanded beyond landmark-protocol).
 *
 * The shared class matcher (`variants.ts`) is the one typo/family fold every
 * one of the 102 CLASS_DEFS lexicons reads. These assertions pin the shared
 * capabilities plus a per-class grid check so no class silently loses typo
 * recognition:
 *   • one-letter typo on a long token (including the opening letter);
 *   • inflection family (адреса ↔ адресата, улица ↔ улицата);
 *   • every class lexicon loads and its class-table grammar matches a typo
 *     row generated for that class.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASS_DEFS } from '../src/llm/variantGrammar';
import {
  tokenMatches, sameWordFamily, matchVariantPhrase,
} from '../src/llm/variants';
import { matchAllClassForms } from '../src/llm/v1Classes';
import { loadTypoFile, tableRows } from './class-table-harness';

test('shared typo fold: one-letter typo (including first letter) on long tokens and word-family inflections', () => {
  // First-letter typo on a long token (>=6 letters).
  assert.equal(tokenMatches('пдресата', 'адресата'), true, 'opening-letter typo on адресата');
  assert.equal(tokenMatches('улицта', 'улицата'), true, 'dropped-letter typo on улицата');
  // Short function words stay exact.
  assert.equal(tokenMatches('да', 'не'), false);
  assert.equal(tokenMatches('дс', 'да'), false, 'short words never fuzz');
  // Inflections join in both directions.
  for (const [a, b] of [
    ['адреса', 'адресата'], ['улица', 'улицата'], ['посета', 'посетата'],
  ]) {
    assert.equal(sameWordFamily(a!, b!), true, `${a} ↔ ${b} is one word family`);
  }
  assert.equal(sameWordFamily('станот', 'станови'), false, 'different stems do not merge');
  assert.equal(matchVariantPhrase('ТОЧНАТА АДРЕСА АКО МОЖЕ', 'точната адреса'), true);
  assert.equal(matchVariantPhrase('ТОЧНАТ УЛИЦА АКО МОЖЕ', 'точната улица'), true,
    'typo + inflection family reaches the canonical class phrase');
});

test('all CLASS_DEFS: every class lexicon has a typo grid and its matcher reaches a typo row', () => {
  const classes = Object.keys(CLASS_DEFS);
  assert.ok(classes.length >= 90, `all classes registered (got ${classes.length})`);
  const errors: string[] = [];
  for (const cls of classes) {
    try {
      const def = CLASS_DEFS[cls]!;
      for (const form of def.structural_forms) {
        const lex = (def.lexical.cyrillic[form] ?? []).concat(def.lexical.latin[form] ?? [], def.lexical.english[form] ?? []);
        if (lex.length === 0) errors.push(`${cls}/${form}: no lexical variant`);
      }
      const file = loadTypoFile(cls);
      const rows = tableRows(file);
      if (rows.length === 0) { errors.push(`${cls}: empty typo table`); continue; }
      // One generated typo row per class must reach the class matcher's form
      // grid (canonical/upper/punctuation rows always count; prefer a
      // misspelling/case row when present).
      const sample = rows.find(r => r.rules.includes('misspelling'))
        ?? rows.find(r => r.rules.includes('case'))
        ?? rows[0]!;
      const hits = matchAllClassForms(sample.variant, cls);
      if (!hits.some(h => h.form === sample.form)) {
        errors.push(`${cls}/${sample.form}: typo row ${JSON.stringify(sample.variant)} (${sample.rules.join('+')}) did not reach matcher`);
      }
    } catch (e) {
      errors.push(`${cls}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(errors.length, 0, `${errors.length} class-grid errors:\n${errors.slice(0, 20).join('\n')}`);
});
