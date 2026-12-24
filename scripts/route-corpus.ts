#!/usr/bin/env npx tsx
// route:corpus — what the teachable corpus actually contains.
//
//   npm run route:corpus                     # stats by state, event, week
//   npm run route:corpus -- --emit out.jsonl # write corpus rows
//   npm run route:corpus -- --since 2026-11-01
//
// A corpus row is a CLEAN turn with its route identity (norm + state + sigKey).
// Distinct vs repeated identities is the honest coverage measure: an
// exact-match table can only ever serve the repeated ones.

import { writeFileSync } from 'fs';
import { Db } from '../src/store/db';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { selectCorpus, corpusStats, selectClassCorpus } from '../src/scripts/routeCorpus';

const args = process.argv.slice(2);
const emitIdx = args.indexOf('--emit');
const sinceIdx = args.indexOf('--since');
const dbIdx = args.indexOf('--db');
const dbPath = dbIdx !== -1 ? args[dbIdx + 1]! : (process.env.DB_PATH || 'data/lina.db');
const withNegatives = args.includes('--with-negatives');
const withClassExamples = args.includes('--include-class-examples');
const sinceMs = sinceIdx !== -1 ? Date.parse(args[sinceIdx + 1]!) : 0;
if (sinceIdx !== -1 && !Number.isFinite(sinceMs)) {
  console.error('[route:corpus] --since needs a parseable date');
  process.exit(2);
}

const db = new Db(dbPath);
const store = new ClassifyTurnStore(db);
const includeDet = args.includes('--include-det');
const { rows: turnRows, dropped } = selectCorpus(store, { sinceMs, includeNegatives: withNegatives, includeDet });
const classRows = withClassExamples ? selectClassCorpus(db) : [];
const rows = [...turnRows, ...classRows].sort((a, b) => a.createdAt - b.createdAt);
const stats = corpusStats(rows);

console.log(`[route:corpus] teachable rows=${stats.total}${withClassExamples ? ` (turns=${turnRows.length}, class_examples=${classRows.length})` : ''}`);
console.log(`[route:corpus] identities=${stats.distinctIdentities} repeated=${stats.repeatedIdentities}`);
// WHAT WAS LINKED BUT MAY NOT TEACH — printed, never silent: a corpus that
// quietly drops 57 of 72 rows is why the row count looked like a mystery.
const droppedLine = Object.entries(dropped).filter(([, n]) => n > 0)
  .map(([why, n]) => `${why}=${n}`).join(' ');
if (droppedLine) console.log(`[route:corpus] excluded: ${droppedLine}`);
const show = (label: string, m: Record<string, number>): void => {
  const entries = Object.entries(m).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return;
  console.log(`  ${label}:`);
  for (const [k, n] of entries.slice(0, 20)) console.log(`    ${k.padEnd(18)} ${n}`);
};
show('by state', stats.byState);
show('by event', stats.byEvent);
show('by tier', stats.byTier);
show('by day', stats.byWeek);

if (emitIdx !== -1) {
  const out = args[emitIdx + 1];
  if (!out) { console.error('[route:corpus] --emit needs a path'); process.exit(2); }
  writeFileSync(out, rows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  console.log(`[route:corpus] wrote ${rows.length} row(s) → ${out}`);
}
db.close();
