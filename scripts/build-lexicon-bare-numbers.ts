// Generates/validates data/lexicon-bare-numbers.json + typos (13:40 class).
import * as fs from 'node:fs';
const base = JSON.parse(fs.readFileSync('data/lexicon-bare-numbers.json', 'utf8'));
fs.writeFileSync('data/lexicon-bare-numbers.json', JSON.stringify(base, null, 2));
console.log(`[lexicon] bare-numbers forms=${Object.values(base.variants).reduce((a: number, b: any) => a + Object.values(b).length, 0)}`);
