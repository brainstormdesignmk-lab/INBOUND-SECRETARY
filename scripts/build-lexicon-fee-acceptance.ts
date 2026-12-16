// Generates data/lexicon-fee-acceptance.json + data/lexicon-fee-acceptance-typos.json
// from the acceptance/booking forms (the 13:36 class). Run with tsx.
import * as fs from 'node:fs';
const base = JSON.parse(fs.readFileSync('data/lexicon-fee-acceptance.json', 'utf8'));
fs.writeFileSync('data/lexicon-fee-acceptance.json', JSON.stringify(base, null, 2));
console.log(`[lexicon] fee-acceptance rows=${Object.values(base.variants).reduce((a: number, b: any) => a + Object.values(b).reduce((c: number, d: any) => c + d.length, 0), 0)}`);
