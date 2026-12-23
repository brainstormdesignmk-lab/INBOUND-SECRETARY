// The tier split is data (`tests/tiers.json`). These tests keep it honest:
// every test file belongs to exactly ONE tier, the pinned fee/commission/visit
// contracts AND every class-table test stay in the fast tier (the fix gate), the
// seed audit stays in slow, the real TUI frame/PTY checks live in the separate
// predeploy tier, and the eval tier names its commands. A file silently falling
// out of the gate is the failure this prevents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface TierConfig {
  fast: { include?: string[]; files?: string[]; exclude?: string[]; concurrency?: number; fileCeilingSeconds?: number };
  slow: { files?: string[]; checks?: string[]; commands?: string[]; concurrency?: number; fileCeilingSeconds?: number };
  eval: { files?: string[]; commands?: string[]; concurrency?: number };
  predeploy?: { files?: string[]; checks?: string[]; commands?: string[]; concurrency?: number };
}

const ROOT = process.cwd();
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'tiers.json'), 'utf8')) as TierConfig;

function listTests(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listTests(p, out);
    else if (e.name.endsWith('.test.ts')) out.push(path.relative(ROOT, p).split(path.sep).join('/'));
  }
  return out;
}

function glob(pattern: string): RegExp {
  let out = '^';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') { out += '(?:.*/)?'; i += 2; }
      else { out += '.*'; i += 1; }
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += /[.+^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
  }
  return new RegExp(out + '$');
}

function tierFiles(t: { include?: string[]; files?: string[]; exclude?: string[] }, all: string[]): string[] {
  const patterns = t.files ?? t.include ?? [];
  const picked = new Set<string>();
  for (const pat of patterns) {
    if (/[*?]/.test(pat)) {
      const re = glob(pat);
      for (const f of all) if (re.test(f)) picked.add(f);
    } else picked.add(pat.replace(/^\.\//, ''));
  }
  for (const pat of t.exclude ?? []) {
    const re = /[*?]/.test(pat) ? glob(pat) : null;
    for (const f of [...picked]) if (re ? re.test(f) : f === pat.replace(/^\.\//, '')) picked.delete(f);
  }
  return [...picked];
}

const all = listTests(path.join(ROOT, 'tests')).sort();
const slowFiles = new Set(tierFiles(cfg.slow, all));
const evalFiles = new Set(tierFiles(cfg.eval, all));
const predeployFiles = new Set(tierFiles(cfg.predeploy ?? {}, all));
const fastFiles = new Set(tierFiles(cfg.fast, all).filter(f => !slowFiles.has(f) && !evalFiles.has(f) && !predeployFiles.has(f)));

test('tier config: every test file belongs to exactly one tier', () => {
  const seen = new Map<string, string[]>();
  for (const [tier, set] of [['fast', fastFiles], ['slow', slowFiles], ['eval', evalFiles], ['predeploy', predeployFiles]] as const) {
    for (const f of set) seen.set(f, [...(seen.get(f) ?? []), tier]);
  }
  const missing = all.filter(f => !seen.has(f));
  const duplicated = [...seen.entries()].filter(([, tiers]) => tiers.length !== 1);
  assert.deepEqual(missing, [], `test files missing from every tier: ${missing.join(', ')}`);
  assert.deepEqual(duplicated, [], `test files in more than one tier: ${JSON.stringify(duplicated)}`);
});

test('tier config: slow, eval and predeploy name only real test files and no overlap', () => {
  for (const f of [...slowFiles, ...evalFiles, ...predeployFiles]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `tier names a missing file: ${f}`);
  }
  const overlap = [...slowFiles].filter(f => evalFiles.has(f) || predeployFiles.has(f))
    .concat([...evalFiles].filter(f => predeployFiles.has(f)));
  assert.deepEqual(overlap, [], `tiers overlap: ${overlap.join(', ')}`);
});

test('tier config: pinned fee/commission/booking/visit contracts and every class table stay fast', () => {
  // Operator decision 2026-12-22: the class-table sweeps are the fix gate's
  // tests and live in the fast tier beside the core contracts.
  const pinned = [
    'tests/fee-serve-routing.test.ts',
    'tests/fee-nag-ladder.test.ts',
    'tests/visits.test.ts',
    'tests/route-fee-ownership.test.ts',
  ];
  for (const f of pinned) assert.ok(fastFiles.has(f), `pinned test is not in the fast tier: ${f}`);
  const classTables = all.filter(f => /class-table/i.test(f));
  assert.ok(classTables.length > 0, 'class-table tests must exist');
  for (const f of classTables) {
    assert.ok(fastFiles.has(f), `class-table test must be in the fast tier: ${f}`);
    assert.ok(!slowFiles.has(f), `class-table test must not be in the slow tier: ${f}`);
  }
});

test('tier config: predeploy carries the real TUI checks; slow carries the seed audit; eval carries the eval commands', () => {
  assert.ok(cfg.predeploy?.checks?.includes('scripts/tui-frame-check.ts'), 'predeploy tier must run the frame check');
  assert.ok(cfg.predeploy?.checks?.includes('scripts/tui-pty-check.ts'), 'predeploy tier must run the real PTY check');
  assert.ok(predeployFiles.has('tests/tui-pty-funnel.test.ts'), 'the PTY funnel must run in the predeploy tier');
  assert.ok(predeployFiles.has('tests/tui-crash-restore.test.ts'), 'the PTY crash-restore test must run in the predeploy tier');
  assert.ok(!fastFiles.has('tests/tui-pty-funnel.test.ts'), 'the PTY funnel must stay out of fast');
  assert.ok(cfg.slow.commands?.includes('npm run bank:audit-seeds'), 'slow tier must run the seed audit');
  assert.ok(evalFiles.has('tests/turn-eval.test.ts'), 'the turn eval must be in the eval tier');
  assert.ok(cfg.eval.commands?.some(c => c.includes('exam:offline')), 'eval tier must run the offline exam');
});

test('tier config: every tier sets a concurrency and the fast tier is the remainder', () => {
  for (const name of ['fast', 'slow', 'eval', 'predeploy'] as const) {
    const n = cfg[name]?.concurrency;
    assert.ok(typeof n === 'number' && n >= 1 && n <= 32, `${name}.concurrency must be a sane positive number`);
  }
  assert.ok(fastFiles.size > 0 && slowFiles.size > 0, 'fast and slow tiers must both be non-empty');
  assert.ok(predeployFiles.size > 0, 'predeploy tier must be non-empty');
  // The 641-row answer-forms class table makes real progress for longer than
  // the generic 30-minute ceiling when 8 processes share the 4 laptop threads;
  // fast (the fix gate) and slow each name their own ceiling rather than
  // weakening any assertion.
  assert.ok(typeof cfg.fast.fileCeilingSeconds === 'number' && cfg.fast.fileCeilingSeconds >= 3600,
    'fast tier needs a long-file ceiling for the class tables');
  assert.ok(typeof cfg.slow.fileCeilingSeconds === 'number' && cfg.slow.fileCeilingSeconds >= 3600,
    'slow tier needs a long-file ceiling for its large-session tests');
});
