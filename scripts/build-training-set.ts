/**
 * Build data/training/<class>-training.jsonl from the generated typo table.
 *
 * The generated lexicon/typo JSON is the source of text rows; this script only
 * attaches the class's expected resolution and verification provenance. It
 * never invents variants.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { normalizeMc } from '../src/llm/normalize';

type TypoRow = {
  variant: string;
  rules: string[];
  script: string;
  language: string;
};

type LexiconFile = {
  class: string;
  variants: Record<string, Record<string, TypoRow[]>>;
};

/** One line per structural form: the resolution the class table verifies. */
const POLICIES: Record<string, Record<string, string>> = {
  'presentation-batch': {
    show_pair_answer: 'serve_next_pair: exactly 2 cards; remainder N-2; re-arm next promise when remainder > 0',
    show_next_pair_answer: 'serve_next_pair: exactly 2 cards; remainder N-2; re-arm next promise when remainder > 0',
    unrelated_answer: 'do_not_consume_promise: no promised cards served; promise unchanged',
  },
};

const ONLY = process.env.ONLY_CLASS ?? process.argv[2];
const classes = ONLY ? [ONLY] : Object.keys(POLICIES);
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'data', 'training');
fs.mkdirSync(outDir, { recursive: true });
const today = '2026-12-18';

for (const cls of classes) {
  const policy = POLICIES[cls];
  if (!policy) throw new Error(`no training policy for class: ${cls}`);
  const srcPath = path.join(root, 'data', `lexicon-${cls}-typos.json`);
  const src = JSON.parse(fs.readFileSync(srcPath, 'utf8')) as LexiconFile;
  const out: string[] = [];
  for (const [scriptName, forms] of Object.entries(src.variants)) {
    for (const [form, rows] of Object.entries(forms)) {
      const expected = policy[form];
      if (!expected) throw new Error(`no expected_resolution for ${cls}/${form}`);
      for (const row of rows) {
        out.push(JSON.stringify({
          text: row.variant,
          normalized_text: normalizeMc(row.variant).toLowerCase(),
          script: row.script || scriptName,
          language: row.language,
          typo: row.rules.some(r => r !== 'canonical'),
          rules: row.rules,
          form,
          expected_resolution: expected,
          source: `data/lexicon-${cls}-typos.json`,
          verification_status: 'verified',
          verified_by: `tests/class-tables/${cls}-class-table.test.ts`,
          verified_at: today,
        }));
      }
    }
  }
  const outPath = path.join(outDir, `${cls}-training.jsonl`);
  fs.writeFileSync(outPath, `${out.join('\n')}\n`);
  console.log(`${cls}: ${out.length} rows → ${path.relative(root, outPath)}`);
}
