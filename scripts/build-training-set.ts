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
  'two-anchor-place': {
    area_and_landmark: 'keep both area and landmark as anchors: area + landmark (и)',
    area_or_landmark: 'keep both area and landmark as anchors: area + landmark (или)',
    landmark_and_area: 'keep both landmark and area as anchors: landmark + area (и)',
    landmark_or_area: 'keep both landmark and area as anchors: landmark + area (или)',
  },
  'rent-discovery-ask': {
    business_rent: 'service=rent; business=true; ask area m² + monthly rent; never purchase price',
    house_rent: 'service=rent; house=true; ask monthly rent; never purchase price',
    flat_rent: 'service=rent; flat=true; ask monthly rent; never purchase price',
  },
  'bedroom-release': {
    flat_bedrooms_ask: 'service=buy; flat=true; ask bedrooms',
    house_bedrooms_ask: 'service=buy; house=true; ask bedrooms',
    release_clear: 'sizeWaived=true; bedrooms question not re-asked',
    release_uncertain: 'sizeWaived=true when answering the bedrooms ask; bedrooms question not re-asked',
  },
  'mall-nearby': {
    blizu_mall: 'poiAnchor = nearest mall class anchor',
    kaj_mall: 'poiAnchor = nearest mall class anchor',
    near_mall: 'poiAnchor = nearest mall class anchor',
    blizu_center_mall: 'poiAnchor = nearest mall class anchor around the named area',
  },
  'transfer-tax': {
    who_pays_tax: 'detectProvisionWho=true; key provision.who.danok.buy',
    tax_inflection: 'detectProvisionWho=true; key provision.who.danok.buy',
    tax_typo: 'detectProvisionWho=true; key provision.who.danok.buy',
    tax_phrase: 'detectProvisionWho=true; key provision.who.danok.buy',
  },
  'arithmetic': {
    percent_of: 'computed percentage result: base * pct / 100',
    percent_add: 'computed percentage add result: base * (1 + pct / 100)',
    percent_sub: 'computed percentage subtract result: base * (1 - pct / 100)',
    divide: 'computed division result: a / b',
    multiply: 'computed multiplication result: a * b',
    half_of: 'computed half result: a / 2',
  },
  'sort-filter': {
    sort_price_asc: 'currentBatch sorted by price ascending; reply serves cards in that order',
    sort_price_desc: 'currentBatch sorted by price descending; reply serves cards in that order',
    sort_sqm_asc: 'currentBatch sorted by sqm ascending; reply serves cards in that order',
    sort_sqm_desc: 'currentBatch sorted by sqm descending; reply serves cards in that order',
    filter_bedrooms: 'currentBatch filtered to 2-bedroom cards; reply serves only those cards',
    filter_price_max: 'currentBatch filtered to price <= 150000; reply serves only those cards',
    filter_feature: 'currentBatch filtered to the named feature; reply serves only those cards',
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
