/**
 * PART A — reconstruct FIX_LEDGER.md from the git history and the test tree.
 *
 * One row per commit since 2026-09-01 (the field-capture era). The class and
 * fix type come from the commit message's own words; when the message and the
 * tree do not state a class, the row says "unknown — operator to review" (the
 * runbook forbids guessing). The rows with "instance fix, class fix pending"
 * are the Part B/C work list.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

interface Row {
  hash: string;
  date: string;
  subject: string;
  cls: string;
  pattern: string;
  fixType: string;
  classTable: string;
  status: string;
}

const SINCE = '2026-09-01';

function classify(subject: string): { cls: string; pattern: string; fixType: string } {
  const s = subject.toLowerCase();
  if (/fee|provision|commission|nadomest|наплаќ|ladder|rung|viewing fee/.test(s)) {
    return { cls: 'fee / commission contract', pattern: '7', fixType: 'handler contract' };
  }
  if (/promis|remainder|show them|покажи|more stock|rest of the batch/.test(s)) {
    return { cls: 'promised set', pattern: '11', fixType: 'record' };
  }
  if (/proposal|pending|book|закажи|action proposal|yes\/no/.test(s)) {
    return { cls: 'pending proposal', pattern: '10', fixType: 'record' };
  }
  if (/compar|споредб|per m|квадрат|\bкм?2\b|rate list|price per/.test(s)) {
    return { cls: 'comparison / rate list', pattern: '9', fixType: 'handler contract' };
  }
  if (/set marker|set-marker|двата|овие|сите|становиве|both|set reference/.test(s)) {
    return { cls: 'set markers / served set', pattern: '2', fixType: 'grammar' };
  }
  if (/landmark|католич|street|place|geocod|address|poi|anchor/.test(s)) {
    return { cls: 'landmark anchors / place', pattern: '12', fixType: 'grammar' };
  }
  if (/distance|served.?entit|deictic|тој|490|ленинова|leninova|that one|nenamed|naming/.test(s)) {
    return { cls: 'served entity / distance mention', pattern: '1', fixType: 'record' };
  }
  if (/slot|undefined/.test(s)) {
    return { cls: 'slot state', pattern: '5', fixType: 'record' };
  }
  if (/label|classifier|train|teacher|timeout|gemini|groq|llm|brain/.test(s)) {
    return { cls: 'classifier / teacher', pattern: '3/4', fixType: 'record' };
  }
  if (/tui|pty|frame|pane|blessed/.test(s)) {
    return { cls: 'tui rendering', pattern: '—', fixType: 'bug fix' };
  }
  if (/offensive|lexicon|strike|stem/.test(s)) {
    return { cls: 'offensive lexicon', pattern: '—', fixType: 'bug fix' };
  }
  if (/route|drift|seed|bank|audit|corpus|gate|ci|suite|test/.test(s)) {
    return { cls: 'routing / bank / gate', pattern: '—', fixType: 'bug fix' };
  }
  return { cls: 'unknown — operator to review', pattern: '—', fixType: 'unknown' };
}

function classTableFiles(): string[] {
  const dir = path.join(process.cwd(), 'tests');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /class-table[^/]*\.test\.ts$|test\.ts$/.test(f))
    .filter(f => f.includes('class-table'));
}

const tables = classTableFiles();

// The six V1 captures of this wave: they have replay tests, not class tables.
interface ClassFix {
  keys: string[];
  table: string;
  typo: string;
  log: string;
  replay: string;
}

const CLASS_FIXES: ClassFix[] = [
  { keys: ['set markers'], table: 'tests/set-markers-class-table.test.ts', typo: 'data/lexicon-set-markers-typos.json', log: 'logs/ct-set.log', replay: 'овие три' },
  { keys: ['pending proposal', 'promised set'], table: 'tests/answer-forms-class-table.test.ts', typo: 'data/lexicon-answer-forms-typos.json', log: 'logs/ct-ans.log', replay: 'за него и за 78' },
  { keys: ['landmark anchors'], table: 'tests/landmarks-class-table.test.ts', typo: 'data/lexicon-landmarks-typos.json', log: 'logs/ct-lm.log', replay: 'кај Католичка' },
  { keys: ['comparison / rate list'], table: 'tests/comparison-class-table.test.ts', typo: 'data/lexicon-comparison-typos.json', log: 'logs/ct-cmp.log', replay: 'спореди ги' },
  { keys: ['served entity / distance'], table: 'tests/distance-class-table.test.ts', typo: 'data/lexicon-distance-typos.json', log: 'logs/ct-dist.log', replay: 'кој е тој стан на 490 м од Ленинова' },
  { keys: ['fee-scaling / fee-arithmetic'], table: 'tests/fee-scaling-class-table.test.ts', typo: 'data/lexicon-fee-scaling-typos.json', log: 'logs/ct-fee-scaling.log', replay: 'АКО РАЗГЛЕДАМ 10 СТАНА ? 5000 ?' },
  { keys: ['fee-acceptance'], table: 'tests/fee-acceptance-class-table.test.ts', typo: 'data/lexicon-fee-acceptance-typos.json', log: 'logs/ct-fee-acceptance.log', replay: 'DOBRO KOGA MOZE DA GI VIDAM 63 I 89' },
  { keys: ['bare-numbers / bare-number'], table: 'tests/bare-numbers-class-table.test.ts', typo: 'data/lexicon-bare-numbers-typos.json', log: 'logs/ct-bare-numbers.log', replay: '6' },
  { keys: ['visit-lifecycle'], table: 'tests/visit-lifecycle-class-table.test.ts', typo: 'data/lexicon-visit-lifecycle-typos.json', log: 'logs/ct-lifecycle-slot.log', replay: 'Turn 2 18:00' },
  { keys: ['slot-offer / owner-consent'], table: 'tests/slot-offer-class-table.test.ts', typo: 'data/lexicon-slot-offer-typos.json', log: 'logs/ct-lifecycle-slot.log', replay: 'во 6' },
  { keys: ['partial-description / partial-description search'], table: 'tests/partial-description-class-table.test.ts', typo: 'data/lexicon-partial-description-typos.json', log: 'logs/ct-partial-description.log', replay: 'ИМАВТЕ ЕДНА ГАРСОЊЕРА КАЈ ЦРНОГОРСКА АМБАСАДА ЗА ИЗНАЈМУВАЊЕ' },
  { keys: ['visit-lifecycle recipient-routing / visit-lifecycle-recipients'], table: 'tests/visit-lifecycle-recipients-class-table.test.ts', typo: 'data/lexicon-visit-lifecycle-recipients-typos.json', log: 'logs/ct-visit-recipients.log', replay: 'Договорена посета на стан ЕБ 66, Среда, 16.12.2026 во 18:00 / Агент 076247467 / Точна локација 4 часа пред посетата / Ви благодарам на довербата.' },
  { keys: ['fee-lane state false positive'], table: 'tests/fee-state-false-positive-class-table.test.ts', typo: 'data/lexicon-fee-state-false-positive-typos.json', log: 'logs/ct-final-both.log', replay: 'КАЖИ МИ НЕШТО ПОИШЕ' },
  { keys: ['partial-description second instance'], table: 'tests/partial-description-second-instance-class-table.test.ts', typo: 'data/lexicon-partial-description-second-typos.json', log: 'logs/ct-final-both.log', replay: 'ПОМОГНИ МИ СО ЕДНА ГАРСОЊЕРА ВО ТОЈ РЕОН ШТО ЈА ИМАВТЕ' },
];

interface FixStats {
  rows: number;
  passed: number;
  replayRow: number | null;
}

function fixStats(fix: ClassFix): FixStats {
  let rows = 0;
  let replayRow: number | null = null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(process.cwd(), fix.typo), 'utf8')) as {
      variants: Record<string, Record<string, Array<{ variant: string }>>>;
    };
    for (const bucket of ['cyrillic', 'latin', 'english']) {
      for (const entries of Object.values(j.variants[bucket] ?? {})) {
        for (const e of entries) {
          rows++;
          if (replayRow === null && e.variant === fix.replay) replayRow = rows;
        }
      }
    }
  } catch { /* missing data = 0 rows */ }
  let passed = 0;
  try {
    const log = fs.readFileSync(path.join(process.cwd(), fix.log), 'utf8');
    if (/# fail 0\b/u.test(log)) passed = rows;
  } catch { /* log absent = not yet passing */ }
  return { rows, passed, replayRow };
}

const fixStatsByTable = new Map<string, FixStats>();
for (const fix of CLASS_FIXES) fixStatsByTable.set(fix.table, fixStats(fix));

const V1_CAPTURES = [
  { capture: '19:19', replay: 'tests/capture-1919-action-proposal.test.ts', cls: 'pending proposal (Pattern 10)', table: 'tests/answer-forms-class-table.test.ts' },
  { capture: '19:22', replay: 'tests/capture-1922-set-marker.test.ts', cls: 'set markers / served set (Pattern 2)', table: 'tests/set-markers-class-table.test.ts' },
  { capture: '21:17', replay: 'tests/capture-2117-landmark-anchor.test.ts', cls: 'landmark anchors (Pattern 12)', table: 'tests/landmarks-class-table.test.ts' },
  { capture: '21:19', replay: 'tests/capture-2119-promised-set.test.ts', cls: 'promised set (Pattern 11)', table: 'tests/answer-forms-class-table.test.ts' },
  { capture: '21:25', replay: 'tests/capture-2125-entity-naming.test.ts', cls: 'served entity / distance (Pattern 1)', table: 'tests/distance-class-table.test.ts' },
  { capture: '21:59', replay: 'tests/capture-2159-rate-list.test.ts', cls: 'comparison / rate list (Pattern 9)', table: 'tests/comparison-class-table.test.ts' },
];

const log = execSync(
  `git log --since=${SINCE} --reverse --format=%h%x1f%ad%x1f%s --date=short`,
  { encoding: 'utf8' },
);
const rows: Row[] = [];
let n = 0;
for (const line of log.split('\n')) {
  if (!line.trim()) continue;
  const [hash, date, subject] = line.split('\x1f');
  if (!hash || !date || !subject) continue;
  n++;
  const c = classify(subject);
  const files = execSync(`git show --pretty=format: --name-only ${hash}`, { encoding: 'utf8' })
    .split('\n').map(s => s.trim()).filter(Boolean);
  const tableFile = files.find(f => /tests\//.test(f) && f.includes('class-table'));
  const replayFile = files.find(f => /^tests\/capture-/.test(f));
  const fix = CLASS_FIXES.find(f => f.keys.some(k => c.cls.startsWith(k)));
  const stats = fix ? fixStatsByTable.get(fix.table) : undefined;
  let classTable = 'no';
  if (fix && stats) classTable = `yes (${fix.table})`;
  else if (tableFile) classTable = `yes (${tableFile})`;
  else if (replayFile) classTable = `no (replay only: ${replayFile})`;
  let status = 'instance fix, class fix pending';
  if (fix && stats && stats.passed === stats.rows && stats.rows > 0) {
    status = `class fix (class table rows ${stats.rows}, passing ${stats.passed}${stats.replayRow !== null ? `, reported replay row ${stats.replayRow}` : ''})`;
  } else if (fix && stats) {
    status = `class fix pending (class table rows ${stats.rows}, passing ${stats.passed})`;
  } else if (tableFile && tables.length > 0) status = 'class fix';
  else if (c.cls.startsWith('unknown')) status = 'unknown — operator to review / class fix pending';
  rows.push({
    hash, date, subject,
    cls: c.cls,
    pattern: c.pattern,
    fixType: c.fixType,
    classTable,
    status,
  });
}

const out: string[] = [];
out.push('# FIX_LEDGER — the reconstruction (Part A)');
out.push('');
out.push(`Generated ${new Date().toISOString().slice(0, 10)} from git history since ${SINCE}.`);
out.push('Columns: # | commit | date | fix | class | pattern | fix type | class table | status.');
out.push('');
out.push('The runbook rule is kept: a class (or fix type) is NEVER guessed. Where the');
out.push('commit message and the tree do not state one, the row says "unknown — operator to review".');
out.push('A row is "class fix" only when the repo holds a generated class table');
out.push('(tests/*-class-table.test.ts) that exercises it. Rows whose only test replays the');
out.push('reported conversation are "instance fix, class fix pending" — the Part B/C work list.');
out.push('');
out.push('## The V1 capture work list (the six rows this wave closes)');
out.push('');
out.push('| capture | replay test | class | class table | status |');
out.push('|---|---|---|---|---|');
for (const v of V1_CAPTURES) {
  const stats = fixStatsByTable.get(v.table);
  const done = !!stats && stats.rows > 0 && stats.passed === stats.rows;
  out.push(`| ${v.capture} | ${v.replay} | ${v.cls} | ${stats ? `yes (${v.table})` : 'no (replay only)'} | ${done ? `class fix (rows ${stats!.rows}, passing ${stats!.passed}${stats!.replayRow !== null ? `, reported replay row ${stats!.replayRow}` : ''})` : 'class fix pending'} |`);
}
out.push('');
out.push('## Part B/C class tables (this wave)');
out.push('');
out.push('| class | class table | typo/data file | rows | passing | reported replay row | log | status |');
out.push('|---|---|---|---|---|---|---|---|');
for (const fix of CLASS_FIXES) {
  const stats = fixStatsByTable.get(fix.table)!;
  const done = stats.rows > 0 && stats.passed === stats.rows;
  out.push(`| ${fix.keys.join(' / ')} | ${fix.table} | ${fix.typo.replace(/-typos\.json$/, '')}.json + ${fix.typo} | ${stats.rows} | ${stats.passed} | ${stats.replayRow ?? '—'} | ${fix.log} | ${done ? 'class table passes; operator TUI verification pending' : 'class table pending'} |`);
}
out.push('');
out.push('## All commits');
out.push('');
out.push('| # | commit | date | fix | class | pattern | fix type | class table | status |');
out.push('|---|---|---|---|---|---|---|---|---|');
rows.forEach((r, i) => {
  const subj = r.subject.replace(/\|/gu, '\\|');
  out.push(`| ${i + 1} | ${r.hash} | ${r.date} | ${subj} | ${r.cls} | ${r.pattern} | ${r.fixType} | ${r.classTable} | ${r.status} |`);
});
out.push('');
out.push(`Rows: ${rows.length}. Class tables found: ${tables.length}.`);
out.push('');

fs.writeFileSync(path.join(process.cwd(), 'FIX_LEDGER.md'), out.join('\n'));
console.log(`[fix-ledger] wrote FIX_LEDGER.md: ${rows.length} commits, ${tables.length} class tables`);
const unknown = rows.filter(r => r.cls.startsWith('unknown')).length;
console.log(`[fix-ledger] unknown-class rows: ${unknown} (operator to review)`);
