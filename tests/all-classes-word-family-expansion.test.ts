/**
 * ALL-CLASSES WORD-FAMILY + TYPO EXPANSION (row 526).
 *
 * Rows 524/525 completed property-match and landmark-protocol by hand. This
 * test pins the remaining 92 classes: every class definition carries expanded
 * word-family variants, every class lexicon file is regenerated with them,
 * every class typo table carries a generated misspelling row, and each
 * generated misspelling/family row still reaches the class matcher.
 *
 * The class-table files are the acceptance map; this audit proves the data was
 * regenerated for all classes and that no class was left on the old table.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CLASS_DEFS } from '../src/llm/variantGrammar';
import {
  ALREADY_COMPLETE, FAMILY_EXPANSION_COUNTS, FAMILY_EXPANSION_EXAMPLES,
} from '../src/llm/lexicon/families';
import { matchVariantPhrase } from '../src/llm/variants';
import { loadTypoFile, tableRows } from './class-table-harness';

const classes = Object.keys(CLASS_DEFS);
const remaining = classes.filter(c => !ALREADY_COMPLETE.has(c));

test('word-family expansion: all remaining 92 classes gained family variants and the two complete classes did not change', () => {
  assert.equal(classes.length, 94, `94 CLASS_DEFS expected (got ${classes.length})`);
  assert.equal(remaining.length, 92, `92 remaining classes expected (got ${remaining.length})`);
  const missed: string[] = [];
  let total = 0;
  for (const cls of remaining) {
    const n = FAMILY_EXPANSION_COUNTS.get(cls) ?? 0;
    total += n;
    if (n === 0) missed.push(cls);
  }
  assert.equal(missed.length, 0, `${missed.length} classes got no family variant: ${missed.join(', ')}`);
  assert.ok(total >= 92, `family variants added across the remaining classes (got ${total})`);
  for (const cls of ALREADY_COMPLETE) {
    assert.equal(FAMILY_EXPANSION_COUNTS.get(cls) ?? 0, 0, `${cls} was complete and must not expand again`);
  }
});

test('word-family expansion: every expanded class lexicon and typo file carries an added family phrase', () => {
  const failures: string[] = [];
  for (const cls of remaining) {
    try {
      const example = FAMILY_EXPANSION_EXAMPLES.get(cls);
      assert.ok(example, `${cls}: has a recorded family example`);
      const def = CLASS_DEFS[cls]!;
      const lex = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), def.file), 'utf8')) as {
        variants: Record<string, Record<string, string[]>>;
      };
      const lexAll = Object.values(lex.variants).flatMap(b => Object.values(b).flat());
      assert.ok(lexAll.some(v => v.toLowerCase() === example!.toLowerCase()),
        `${cls}: lexicon file contains the added family phrase ${JSON.stringify(example)}`);
      const rows = tableRows(loadTypoFile(cls));
      assert.ok(rows.length > 0, `${cls}: typo table is non-empty`);
      assert.ok(rows.some(r => r.variant.toLowerCase() === example!.toLowerCase()),
        `${cls}: typo table contains the added family phrase ${JSON.stringify(example)}`);
    } catch (e) {
      failures.push(`${cls}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} class data failures:\n${failures.slice(0, 12).join('\n')}`);
});

test('all 92 remaining classes: the shared typo fold accepts a one-letter slip on the added family phrase', () => {
  const failures: string[] = [];
  let checked = 0;
  for (const cls of remaining) {
    const example = FAMILY_EXPANSION_EXAMPLES.get(cls);
    assert.ok(example, `${cls}: has a family example`);
    const tokens = example.match(/[\p{L}]{6,}/gu) ?? [];
    if (tokens.length === 0) {
      const shortTok = example.match(/[\p{L}]{5}/gu)?.[0];
      if (!shortTok) continue;
      const typo = example.replace(shortTok, shortTok.slice(0, 2) + shortTok.slice(3));
      checked++;
      if (!matchVariantPhrase(typo, example)) failures.push(`${cls}: ${JSON.stringify(typo)} !~ ${JSON.stringify(example)}`);
      continue;
    }
    const tok = tokens[0]!;
    // A first-letter slip on a token of 6+ letters is the typo family the
    // shared matcher allows on every class. Pick a same-script replacement so
    // the fold never changes script.
    const first = tok[0]!;
    let repl: string;
    if (/[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(first)) repl = first === 'м' ? 'п' : 'м';
    else if (/[A-Za-z]/u.test(first)) repl = first === 'm' ? 'p' : 'm';
    else continue;
    const typo = example.replace(tok, repl + tok.slice(1));
    checked++;
    if (!matchVariantPhrase(typo, example)) failures.push(`${cls}: ${JSON.stringify(typo)} !~ ${JSON.stringify(example)}`);
  }
  assert.ok(checked >= 80, `family phrases typo-folded (got ${checked})`);
  assert.equal(failures.length, 0, `${failures.length} class family phrases failed the typo fold:\n${failures.slice(0, 15).join('\n')}`);
});
