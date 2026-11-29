#!/usr/bin/env npx tsx
// route:veto — REFUSE A TURN THE OPERATOR KNOWS WAS WRONG.
//
//   npx tsx scripts/route-veto.ts --list 20          # what the tiers decided
//   npx tsx scripts/route-veto.ts --vetoed           # everything already refused
//   npx tsx scripts/route-veto.ts --id 30 --reason "said nothing near Beverly Hills while EB 78 was 80 m away"
//   npx tsx scripts/route-veto.ts --id 30 --clear    # undo; the row is relinked
//   --db data/tui.db | $DB_PATH | the first data/*.db that exists
//
// WHY: the corpus learns a ROUTE from a turn (text + state + signature → event),
// never the sentence that was served. A wrong ANSWER therefore cannot be
// replayed by the model — but a wrong TURN that the outcome reader scored as
// landed ("clean": the client ignored it and went quiet) would teach its event
// as correct. A human who read the answer is the only signal that knows better,
// so the veto excludes the row from the corpus ENTIRELY: it teaches neither the
// event nor UNKNOWN. The ledger keeps the row; nothing is deleted.
import * as fs from 'fs';
import { Db } from '../src/store/db';
import { ClassifyTurnStore, ClassifyTurnRow } from '../src/store/classifyTurns';

const args = process.argv.slice(2);
const argOf = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i !== -1 ? args[i + 1] : undefined;
};

const dbPath = argOf('--db') ?? process.env.DB_PATH
  ?? ['data/tui.db', 'data/lina.db'].find(f => fs.existsSync(f));
if (!dbPath) {
  console.error('[route:veto] no database (pass --db, set DB_PATH, or create data/lina.db)');
  process.exit(2);
}

const store = new ClassifyTurnStore(new Db(dbPath));
const stamp = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const line = (r: ClassifyTurnRow): string =>
  `${String(r.id).padStart(4)} ${stamp(r.createdAt)} ${String(r.state).padEnd(18)} `
  + `${String(r.event).padEnd(22)} ${String(r.outcome ?? '(unlinked)').padEnd(10)} `
  + `${r.degraded ? 'DEGRADED ' : ''}${r.tier.padEnd(7)} «${r.norm.slice(0, 60)}»`;

if (args.includes('--list')) {
  const n = Number(argOf('--list') ?? 20);
  for (const r of store.recent(Number.isFinite(n) && n > 0 ? n : 20)) console.log(line(r));
  process.exit(0);
}

if (args.includes('--vetoed')) {
  const rows = store.vetoed();
  for (const r of rows) console.log(line(r));
  console.log(`[route:veto] ${rows.length} refused turn(s) in ${dbPath}`);
  process.exit(0);
}

const id = Number(argOf('--id'));
if (Number.isFinite(id) && id > 0) {
  const row = store.byId(id);
  if (!row) {
    console.error(`[route:veto] no turn ${id} in ${dbPath}`);
    process.exit(1);
  }
  if (args.includes('--clear')) {
    const ok = store.clearVeto(id);
    console.log(ok
      ? `[route:veto] cleared the veto on ${id} — it returns to the linker's queue`
      : `[route:veto] turn ${id} is not vetoed (outcome=${row.outcome ?? 'unlinked'})`);
    process.exit(ok ? 0 : 1);
  }
  store.veto(id);
  console.log(`[route:veto] refused turn ${id} (${row.outcome ?? 'unlinked'} → vetoed): ${line(row)}`);
  const why = argOf('--reason');
  if (why) console.log(`[route:veto] reason: ${why}`);
  process.exit(0);
}

console.error('usage: route-veto.ts --list [N] | --vetoed | --id N [--reason "…"] | --id N --clear  [--db path]');
process.exit(2);
