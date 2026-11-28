#!/usr/bin/env npx tsx
// route:backfill — the three months of MISROUTES, turned into something usable.
//
//   npx tsx scripts/route-backfill.ts                # dedupe + emit review file
//   npx tsx scripts/route-backfill.ts --dir data --out data/route-drift-review.jsonl
//
// WHAT THE DRIFT LOG IS: `data/route-drift-*.jsonl`, one row per turn the router
// got wrong — `{at, chatId, text, predicted, actual, kind}`. 189k of them on this
// machine. The label is a recorded CORRECTION (what the turn should have been),
// which is exactly the provenance the build rules allow: never the model's own
// verdict.
//
// WHAT IT IS NOT: a corpus the LOCAL MODEL can be trained on, for two reasons
// that do not go away with more data —
//   • the label space is the ROUTER's intent space (RECOMMEND_ASK, TABLE_COMPARE,
//     …), not the classifier's event space (STAY, DETAILS_PROVIDED,
//     SEARCH_REQUESTED, INTERESTED, REJECTED, UNKNOWN);
//   • it contains ONLY failures, so its class priors are the priors of our
//     mistakes, and the ~79 % of turns the detectors answered right are absent.
//
// WHAT IT IS GOOD FOR, and what this script produces: a deduped review artifact
// (`predicted → actual`, with counts and first/last sighting) that is (a) the
// seed material for the router's golden corpus and (b) the hard-negative slice
// every future evaluation should include. It writes NO route rows: a route key
// is `(norm, state, sigKey)` and the drift log carries no state and no
// signature, so a row built from it would be a guess dressed as memory.

import * as fs from 'fs';
import * as path from 'path';
import { normalizedKey } from '../src/store/capture';

interface DriftRow { at?: number; chatId?: string; text?: string; predicted?: string; actual?: string; kind?: string }
interface Group {
  norm: string; text: string; predicted: string; actual: string;
  count: number; firstSeen: number; lastSeen: number;
}

const args = process.argv.slice(2);
const argOf = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i !== -1 ? args[i + 1]! : fallback;
};
const dir = argOf('--dir', 'data');
const out = argOf('--out', path.join('data', 'route-drift-review.jsonl'));

const files = fs.readdirSync(dir)
  .filter(f => /^route-drift-.*\.jsonl$/.test(f))
  .map(f => path.join(dir, f))
  .sort();

if (files.length === 0) {
  console.error(`[route:backfill] no route-drift-*.jsonl in ${dir}`);
  process.exit(2);
}

let rows = 0;
let torn = 0;
const groups = new Map<string, Group>();
for (const file of files) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let row: DriftRow;
    try { row = JSON.parse(line) as DriftRow; } catch { torn++; continue; }
    rows++;
    const text = (row.text ?? '').trim();
    const predicted = (row.predicted ?? '').trim().toUpperCase();
    const actual = (row.actual ?? '').trim().toUpperCase();
    if (!text || !predicted || !actual) continue;
    const norm = normalizedKey(text);
    const key = `${norm}\u0001${predicted}\u0001${actual}`;
    const at = Number(row.at) || 0;
    const g = groups.get(key);
    if (g) {
      g.count++;
      g.firstSeen = Math.min(g.firstSeen, at || g.firstSeen);
      g.lastSeen = Math.max(g.lastSeen, at);
    } else {
      groups.set(key, { norm, text, predicted, actual, count: 1, firstSeen: at, lastSeen: at });
    }
  }
}

const list = [...groups.values()].sort((a, b) => b.count - a.count);
fs.writeFileSync(out, list.map(g => JSON.stringify(g)).join('\n') + '\n', 'utf8');

console.log(`[route:backfill] files=${files.length} rows=${rows}${torn > 0 ? ` torn=${torn}` : ''}`);
console.log(`[route:backfill] distinct (text, predicted→actual) identities=${list.length}`);
console.log(`[route:backfill] wrote ${out}`);
for (const g of list.slice(0, 10)) {
  console.log(`  ${String(g.count).padStart(5)} × ${g.predicted} → ${g.actual}  «${g.text.slice(0, 60)}»`);
}
console.log('[route:backfill] NOTE: no route rows were written — the drift log has no state/sig, so it cannot key the table.');
console.log('[route:backfill] The route table is seeded from the LEDGER (route:seed); this file is review/golden-corpus material.');
