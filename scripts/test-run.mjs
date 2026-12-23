#!/usr/bin/env node
// test-run.mjs — the sharded suite runner: one process, one TAP file per test
// file, merged verdict.
//
// WHY THIS EXISTS
//   `node --test tests/*.test.ts` already runs every file in its own process,
//   but it pipes all children into ONE reporter, so their TAP interleaves. Twice
//   on 2026-11-13 a parallel run printed `# fail 3` with ZERO `not ok` detail
//   lines — the failure blocks were shredded between two files' output. The only
//   trustworthy gate was `--test-concurrency=1`, which costs ~55 min.
//
//   Here each file's TAP goes to its own file (`.bench/tap/<file>.tap`). Nothing
//   can interleave, a failure keeps its `not ok` line and YAML block verbatim,
//   and the files still run in parallel. It is the same execution model as
//   `npm test` (separate process per file, same esbuild define), so assertions
//   and isolation are unchanged — only the REPORTING changes.
//
// LEVELS (see LEVELS below)
//   smoke        fast, dependency-light units: the inner loop (<1 min)
//   integration  everything that builds the real handler / sqlite / geo / net
//   full         all 276 files (= tests/*.test.ts, exactly what `npm test` runs)
//   targeted     only the files you name: `npm run test:t -- tests/a.test.ts`
//
//   `npm test` is deliberately NOT redirected through this script: it stays the
//   original full-regression command, so the safety net has an independent path.
//
// Usage:
//   node scripts/test-run.mjs                       # full, sharded
//   node scripts/test-run.mjs --tier fast           # tests/tiers.json fast tier
//   node scripts/test-run.mjs --tier slow           # slow tier + its checks/commands
//   node scripts/test-run.mjs --tier eval           # eval tier + its checks/commands
//   node scripts/test-run.mjs --tier predeploy      # TUI frame/PTY checks (pre-deploy gate)
//   node scripts/test-run.mjs --tier fast --test-concurrency=4 --test-shard=1/2
//                         # one shard on one machine; both shards together
//                         # cover the tier (checks run only unsharded)
//   node scripts/test-run.mjs --level smoke
//   node scripts/test-run.mjs --level integration
//   node scripts/test-run.mjs tests/a.test.ts tests/b.test.ts
//   node scripts/test-run.mjs --changed             # only tests that reach git diff
//   node scripts/test-run.mjs --changed --base origin/main
//   node scripts/test-run.mjs --profile             # + per-file timings table
//   node scripts/test-run.mjs --list --level smoke  # resolve a level, run nothing
//   node scripts/test-run.mjs --match "fee ladder"  # node --test-name-pattern
//
// Knobs:
//   TEST_CONCURRENCY=n    files in flight (default tier concurrency, else cores*2).
//                         MEASURED 2026-11-13: 6,317 s of per-file wall in
//                         831 s — 7.6x of the 8 slots, so the pool is already
//                         near-linear and the rest of the wall is INSIDE the
//                         files (landmark sweeps, ~35 ms per nearestPois call).
//                         Raising it further does not buy much; lowering it
//                         below cores wastes the CPU.
//   TEST_FILE_TIMEOUT=s   per-file IDLE watchdog in seconds (default 300): a file
//                         that emits no TAP for this long is KILLED and reported
//                         FAILED, never skipped. Silence is the signal, not wall
//                         time — a slow file with passing subtests is not hung.
//   TEST_FILE_FIRST_RESULT_TIMEOUT=s
//                         grace before the FIRST completed test (default 900).
//                         The TAP header is not progress: a file with ONE long
//                         sweep test prints `TAP version 13` at once, then
//                         nothing until the test ends. Measured 2026-12-13:
//                         street-band-anchor-sweep takes 154 s alone, >300 s
//                         under the 8-way pool, and was killed as a "hang"
//                         even though it was working. After the first result,
//                         silence is a hang again (TEST_FILE_TIMEOUT).
//   TEST_FILE_CEILING=s   hard cap on one file (default 1800, or the tier's
//                         `fileCeilingSeconds` from tests/tiers.json) for the
//                         pathological case that keeps printing forever
//   TEST_NO_BUNDLE=1      run the .ts files through tsx instead of bundling
//
// --skip-slow skips the slow tier plus the predeploy tier files (the measured
// pre-deploy-only set; legacy fallback scripts/test-slow.json). The gate never
// passes the flag.
// --changed reads `git diff <base>` plus untracked files, follows STATIC
// relative imports upward, and runs every test that reaches a changed file —
// plus the smoke set, so a no-op diff still proves the core is alive.
//
// Exit: 0 only when every selected file passed.

import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = path.join(ROOT, 'tests');
const OUT = path.join(ROOT, 'dist-test');
const TAP_DIR = path.join(ROOT, '.bench', 'tap');
const PROFILE = path.join(ROOT, '.bench', 'test-profile.json');

// ── levels ───────────────────────────────────────────────────────────────────
// smoke: pure units — no handler, no SQLite, no feed/geo/network. They type
// check nothing (tsc does) but they cover the grammar/lexicon/normalisation core
// every other file depends on, and together they boot in seconds.
const SMOKE = [
  'normalize.test.ts',
  'classify.test.ts',
  'offlineMap.test.ts',
  'bank-constraints.test.ts',
  'offensive-lexicon-audit.test.ts',
  'route-coverage.test.ts',
  'router.test.ts',
];

const MARKERS_INTEGRATION = [
  /new InboundHandler/,
  /new Db\(/,
  /new OfflineMapStore/,
  /PtySession|script\(1\)/,
  /createServer|http\.request/,
];

const TIERS_FILE = path.join(ROOT, 'tests', 'tiers.json');
const argv = process.argv.slice(2);
const opts = { level: 'full', tier: null, profile: false, list: false, match: null, skipSlow: false, changed: false, base: 'HEAD', concurrency: null, shard: null, files: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const eq = a.indexOf('=');
  const flag = eq > 0 ? a.slice(0, eq) : a;
  const inline = eq > 0 ? a.slice(eq + 1) : null;
  const value = () => inline ?? argv[++i];
  if (flag === '--level') opts.level = value();
  else if (flag === '--tier') opts.tier = value();
  else if (flag === '--profile') opts.profile = true;
  else if (flag === '--list') opts.list = true;
  else if (flag === '--skip-slow') opts.skipSlow = true;
  else if (flag === '--changed') opts.changed = true;
  else if (flag === '--base') opts.base = value() || 'HEAD';
  else if (flag === '--match') opts.match = value();
  else if (flag === '--test-concurrency' || flag === '--concurrency') opts.concurrency = Number(value());
  else if (flag === '--test-shard' || flag === '--shard') opts.shard = value();
  else if (flag === '-h' || flag === '--help') opts.help = true;
  else if (flag.startsWith('-')) { console.error(`unknown flag: ${a}`); process.exit(2); }
  else opts.files.push(a);
}
if (opts.concurrency !== null && (!Number.isInteger(opts.concurrency) || opts.concurrency < 1)) {
  console.error(`--test-concurrency needs a positive integer (got ${opts.concurrency})`);
  process.exit(2);
}

function listTestFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listTestFiles(p));
    else if (e.name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}
const allFiles = listTestFiles(TESTS).sort();

function loadTiers() {
  let data;
  try { data = JSON.parse(fs.readFileSync(TIERS_FILE, 'utf8')); }
  catch (err) { console.error(`cannot read tests/tiers.json: ${err.message}`); process.exit(2); }
  return data;
}

function globToRe(pattern) {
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

function matchesPattern(file, pattern) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (!/[*?]/.test(pattern)) return rel === pattern.replace(/^\.\//, '');
  return globToRe(pattern.replace(/^\.\//, '')).test(rel);
}

function resolveTierFiles(tier) {
  const patterns = Array.isArray(tier.files) ? tier.files : (Array.isArray(tier.include) ? tier.include : []);
  const out = new Set();
  for (const pat of patterns) {
    if (/[*?]/.test(pat)) {
      for (const f of allFiles) if (matchesPattern(f, pat)) out.add(f);
    } else {
      const f = path.resolve(ROOT, pat);
      if (!fs.existsSync(f)) { console.error(`tier names missing file: ${pat}`); process.exit(2); }
      out.add(f);
    }
  }
  return [...out];
}

function tierSelection(name) {
  if (!name) { console.error('--tier needs a name (fast|slow|eval|predeploy)'); process.exit(2); }
  const tiers = loadTiers();
  const tier = tiers[name];
  if (!tier) { console.error(`unknown --tier ${name} (have: ${Object.keys(tiers).filter(k => !k.startsWith('$')).join(', ')})`); process.exit(2); }
  let picked = resolveTierFiles(tier);
  if (name === 'fast') {
    // A test lives in exactly ONE tier: the fast tier is everything included
    // minus every file named by slow and eval. Pinned files stay fast unless a
    // tier explicitly lists them elsewhere.
    const other = new Set();
    for (const n of ['slow', 'eval', 'predeploy']) if (tiers[n]) for (const f of resolveTierFiles(tiers[n])) other.add(f);
    picked = picked.filter(f => !other.has(f));
  }
  if (Array.isArray(tier.exclude) && tier.exclude.length) {
    picked = picked.filter(f => !tier.exclude.some(p => matchesPattern(f, p)));
  }
  return [...new Set(picked)].sort();
}

function select() {
  if (opts.tier) return tierSelection(opts.tier);
  if (opts.files.length) return opts.files.map(f => path.resolve(ROOT, f));
  if (opts.level === 'full') return allFiles;
  if (opts.level === 'smoke') {
    const want = new Set(SMOKE);
    const picked = allFiles.filter(f => want.has(path.basename(f)));
    const missing = SMOKE.filter(n => !picked.some(f => path.basename(f) === n));
    // A level that silently loses a file is a check that stops checking.
    if (missing.length) { console.error(`smoke level names missing files: ${missing.join(', ')}`); process.exit(2); }
    return picked;
  }
  if (opts.level === 'targeted') {
    // Named files only. `npm run test:t` with no argument must NOT quietly
    // become the 14-minute full suite — that is how a fast loop stops being one.
    if (!opts.files.length) {
      console.error('targeted needs files: npm run test:t -- tests/a.test.ts [tests/b.test.ts …]');
      process.exit(2);
    }
    return opts.files.map(f => path.resolve(ROOT, f));
  }
  if (opts.level === 'integration') {
    return allFiles.filter(f => {
      const src = fs.readFileSync(f, 'utf8');
      return MARKERS_INTEGRATION.some(re => re.test(src));
    });
  }
  console.error(`unknown --level ${opts.level} (smoke|targeted|integration|full)`);
  process.exit(2);
}

// ── changed mode: git diff → the tests that reach the changed files ─────────
// Static relative imports only: that is how this repo wires tests to modules.
// A runtime path (e.g. the classifier's `require(scripts/route-nightly.ts)`) is
// not in the graph, so the smoke set always rides along and a changed TEST file
// always runs itself.
const IMPORT_RE = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]/g;

function listTs(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist' || e.name === 'dist-test' || e.name === '.test-run-tmp') continue;
    const p = path.join(dir, e.name);
    // A symlink is a DIFFERENT repo (src/geo → maps-realestate): never walk out.
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { listTs(p, out); continue; }
    if (/\.[cm]?[jt]s$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Resolve a relative specifier to a real file, the way Node/tsx does it:
 *  extensionless, an explicit `.js` that means `.ts`, or an index file. */
function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  const cands = [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.cts`,
    `${base}.js`, `${base}.mjs`, `${base}.cjs`,
    path.join(base, 'index.ts'), path.join(base, 'index.tsx'), path.join(base, 'index.js')];
  if (/\.js$/.test(base)) cands.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'));
  for (const c of cands) {
    try { if (fs.statSync(c).isFile()) return c; } catch { /* try next */ }
  }
  return null;
}

function gitChangedFiles() {
  const run = (args) => {
    const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) { console.error(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`); process.exit(2); }
    return r.stdout.split('\n').map(s => s.trim()).filter(Boolean);
  };
  const tracked = run(['diff', '--name-only', opts.base, '--']);
  const untracked = run(['ls-files', '--others', '--exclude-standard']);
  return [...new Set([...tracked, ...untracked])]
    .map(f => path.resolve(ROOT, f))
    .filter(f => f.startsWith(`${ROOT}${path.sep}`) && /\.[cm]?[jt]s$/.test(f) && fs.existsSync(f));
}

function changedSelection() {
  const changed = gitChangedFiles();
  // Build the importer graph once, then walk UP from every changed file.
  const graphFiles = [
    ...listTs(path.join(ROOT, 'src')),
    ...listTs(path.join(ROOT, 'tests')),
    ...listTs(path.join(ROOT, 'scripts')),
  ];
  const importers = new Map();
  for (const f of graphFiles) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4];
      const target = spec ? resolveImport(f, spec) : null;
      if (!target) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(f);
    }
  }
  const reached = new Set(changed);
  const queue = [...changed];
  while (queue.length) {
    const f = queue.pop();
    for (const imp of importers.get(f) ?? []) {
      if (reached.has(imp)) continue;
      reached.add(imp);
      queue.push(imp);
    }
  }
  const changedTests = allFiles.filter(f => reached.has(f));
  const smoke = allFiles.filter(f => SMOKE.includes(path.basename(f)));
  const picked = [...new Set([...changedTests, ...smoke])];
  console.error(`[test] changed: ${changed.length} changed file(s) vs ${opts.base} ` +
    `(+untracked) → ${changedTests.length} reaching test(s) + ${smoke.length} smoke = ${picked.length}`);
  if (!picked.length) { console.error('[test] changed: no test reaches the diff'); process.exit(2); }
  return picked;
}

if (opts.help) {
  // Print the header comment, from Usage: to the end of the comment block —
  // sliced by MARKER, not by line numbers, so editing the header cannot make
  // `--help` print half a sentence.
  const lines = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
  const start = lines.findIndex(l => /^\/\/ Usage:/.test(l));
  const end = lines.findIndex((l, i) => i > start && !/^\/\//.test(l));
  console.log(lines.slice(start, end === -1 ? start + 20 : end).join('\n'));
  process.exit(0);
}

let tierConfig = null;
if (opts.tier) {
  const tiers = loadTiers();
  tierConfig = tiers[opts.tier];
}
let files = select();
if (opts.changed) files = changedSelection();
// --skip-slow: the pre-deploy-only files are data (`tests/tiers.json` slow and
// predeploy files, legacy fallback scripts/test-slow.json), measured by
// `npm run test:profile`, never a guess and never the gate. Missing/invalid
// data falls back to the PTY funnel (the original rule).
if (opts.skipSlow) {
  let slow = ['tests/tui-pty-funnel.test.ts'];
  try {
    const tiers = loadTiers();
    const lists = [...(tiers.slow?.files ?? []), ...(tiers.predeploy?.files ?? [])];
    if (lists.length > 0) slow = lists;
  } catch {
    try {
      const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'test-slow.json'), 'utf8'));
      if (Array.isArray(list.files) && list.files.length > 0) slow = list.files;
    } catch { /* keep the fallback */ }
  }
  const slowAbs = new Set(slow.map(f => path.resolve(ROOT, f)));
  files = files.filter(f => !slowAbs.has(f));
}
if (opts.shard) {
  const m = /^(\d+)\/(\d+)$/.exec(String(opts.shard));
  if (!m) { console.error(`--test-shard needs i/n (got ${opts.shard})`); process.exit(2); }
  const index = Number(m[1]);
  const count = Number(m[2]);
  if (count < 1 || index < 1 || index > count) {
    console.error(`--test-shard out of range (got ${opts.shard})`); process.exit(2);
  }
  // Sorted, deterministic round-robin: each shard gets an independent slice of
  // the tier and both shards together cover it exactly once.
  files = [...files].sort().filter((_, i) => i % count === index - 1);
  if (!files.length) { console.error(`shard ${opts.shard} selected no test files`); process.exit(2); }
}
if (!files.length) { console.error('no test files selected'); process.exit(2); }

// EVERY selected file must exist: a typo in a path must not pass as "green".
const absent = files.filter(f => !fs.existsSync(f));
if (absent.length) { console.error(`no such test file:\n  ${absent.join('\n  ')}`); process.exit(2); }

if (opts.list) { for (const f of files) console.log(path.relative(ROOT, f)); process.exit(0); }

const CONCURRENCY = Number(opts.concurrency ?? process.env.TEST_CONCURRENCY ?? tierConfig?.concurrency ?? Math.max(2, os.cpus().length * 2));
if (!Number.isInteger(CONCURRENCY) || CONCURRENCY < 1) {
  console.error(`invalid test concurrency: ${CONCURRENCY}`);
  process.exit(2);
}
// THE WATCHDOG MEASURES SILENCE, NOT WALL TIME. It exists to catch a HANG, and
// a file emitting a passing subtest every few seconds is not hung: `stuck.test.ts`
// is 129 real handler turns over 278 s on its own (all passing), so a flat 300 s
// budget killed it at 4-way concurrency and reported "hang" for a file that had
// 53 passes on the board. The child writes TAP to its own file, so the parent
// watches that file grow: no growth for TEST_FILE_TIMEOUT = a hang; the ceiling
// bounds a pathological file that dribbles output forever.
const IDLE_TIMEOUT_MS = Number(process.env.TEST_FILE_TIMEOUT || 300) * 1000;
const FIRST_RESULT_TIMEOUT_MS = Number(process.env.TEST_FILE_FIRST_RESULT_TIMEOUT || 900) * 1000;
const FILE_TIMEOUT_MS = IDLE_TIMEOUT_MS;
const TIER_CEILING_SECONDS = Number(tierConfig?.fileCeilingSeconds);
const DEFAULT_CEILING_SECONDS = Number.isFinite(TIER_CEILING_SECONDS) && TIER_CEILING_SECONDS > 0
  ? TIER_CEILING_SECONDS : 1800;
const FILE_CEILING_MS = Number(process.env.TEST_FILE_CEILING || DEFAULT_CEILING_SECONDS) * 1000;
const NO_BUNDLE = process.env.TEST_NO_BUNDLE === '1';

// ── bundle (one esbuild invocation, exact same contract as the old script) ───
async function bundle() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const rel = files.map(f => path.relative(ROOT, f));
  // --define:require.main=undefined — hermesLandmarks.ts & co. guard their CLI
  // body with `require.main === module`; inside a bundle that is TRUE and the
  // whole CLI (live LLM calls, a hang) runs whenever a test imports a helper.
  // This define is what keeps the suite hermetic. Do not drop it.
  const args = [
    '--bundle', '--platform=node', '--format=cjs', '--packages=external',
    '--define:require.main=undefined',
    '--outbase=.', `--outdir=${OUT}`, '--log-level=error',
    ...rel,
  ];
  const esbuild = path.join(ROOT, 'node_modules', '.bin', 'esbuild');
  const t0 = Date.now();
  await new Promise((resolve, reject) => {
    const child = spawn(esbuild, args, { cwd: ROOT, stdio: 'inherit' });
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`esbuild exit ${code}`))));
    child.on('error', reject);
  });
  // Fixtures are read relative to __dirname by some tests.
  const fixtures = path.join(TESTS, 'fixtures');
  if (fs.existsSync(fixtures)) fs.cpSync(fixtures, path.join(OUT, 'tests', 'fixtures'), { recursive: true });
  return Date.now() - t0;
}

function toBundle(f) {
  const rel = path.relative(ROOT, f).replace(/\.ts$/, '.js');
  return path.join(OUT, rel);
}

// ── run one file, own TAP file, watchdog ─────────────────────────────────────
// Every live child, so ONE signal handler can reap them all: a per-file
// listener would mean N listeners (and a MaxListeners warning) at high
// concurrency, and an orphaned child after Ctrl-C is a test process nobody sees.
const live = new Set();
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    for (const c of live) { try { c.kill('SIGKILL'); } catch { /* already gone */ } }
    process.exit(sig === 'SIGINT' ? 130 : 143);
  });
}

function runFile(file, bundleRuntime) {
  const rel = path.relative(ROOT, file);
  const tapPath = path.join(TAP_DIR, rel.replace(/[\/]/g, '_') + '.tap');
  const t0 = Date.now();
  return new Promise(resolve => {
    const nodeArgs = [];
    // ALWAYS (bundled too): a test may load a module by a RUNTIME path that
    // esbuild cannot see — `src/bank/classifier.ts` loads the nightly loop as
    // `require(path.join(root, 'scripts', 'route-nightly.ts'))` (scripts/ is
    // outside the tsconfig rootDir, so the import must stay dynamic). Plain
    // `node` refuses the .ts extension, and classifier-panel/classify-turns
    // failed here while passing under `npm test` — the compiled runner must
    // load the same tests, so the tsx hook (which covers require) is registered
    // for every child.
    nodeArgs.push('--import', 'tsx');
    nodeArgs.push('--test', '--test-reporter=tap');
    if (opts.match) nodeArgs.push(`--test-name-pattern=${opts.match}`);
    nodeArgs.push(bundleRuntime ? toBundle(file) : file);

    const out = fs.openSync(tapPath, 'w');
    const child = spawn(process.execPath, nodeArgs, { cwd: ROOT, stdio: ['ignore', out, out] });
    live.add(child);
    let killed = false;
    let killedWhy = '';
    let settled = false;
    // Idle-based, but the TAP HEADER is not progress. A file with ONE long
    // sweep test prints `TAP version 13` immediately and then nothing until the
    // test ends (street-band-anchor-sweep: 154 s alone, >300 s under the pool),
    // so silence before the FIRST completed test is a slow start, not a hang.
    // After that first `ok`/`not ok`, growth is progress and TEST_FILE_TIMEOUT
    // is the hang guard again.
    let lastSize = 0;
    let lastGrowth = Date.now();
    let firstResult = false;
    const timer = setInterval(() => {
      let size = 0;
      try { size = fs.statSync(tapPath).size; } catch { /* not created yet */ }
      if (size > lastSize) {
        lastSize = size;
        lastGrowth = Date.now();
        if (!firstResult) {
          try { firstResult = /^\s*(?:not )?ok \d+ - /m.test(fs.readFileSync(tapPath, 'utf8')); } catch { /* still none */ }
        }
      }
      const idle = Date.now() - lastGrowth;
      const total = Date.now() - t0;
      const idleLimit = firstResult ? IDLE_TIMEOUT_MS : FIRST_RESULT_TIMEOUT_MS;
      if (idle >= idleLimit || total >= FILE_CEILING_MS) {
        killedWhy = total >= FILE_CEILING_MS
          ? `watchdog killed after ${Math.round(total / 1000)}s (ceiling — still printing)`
          : firstResult
            ? `watchdog killed after ${Math.round(idle / 1000)}s with no output (hang)`
            : `watchdog killed after ${Math.round(idle / 1000)}s before the first completed test (slow start)`;
        killed = true;
        try { child.kill('SIGKILL'); } catch { /* already gone */ }
      }
    }, 2000);
    timer.unref?.();
    // One settle per child: a spawn error emits 'error' and 'close' (not
    // 'exit'), and closing the same fd twice throws.
    const settle = (code, error) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      try { fs.closeSync(out); } catch { /* already closed */ }
      live.delete(child);
      resolve({ file: rel, ms: Date.now() - t0, code, killed, killedWhy, tapPath, error });
    };
    child.on('error', err => settle(-1, String(err)));
    child.on('close', code => settle(code ?? -1));
  });
}

// ── TAP parsing (per file, so nothing can interleave) ────────────────────────
function parseTap(tapPath) {
  let text = '';
  try { text = fs.readFileSync(tapPath, 'utf8'); } catch { return { pass: 0, fail: 0, failures: [], shown: 0 }; }
  const lines = text.split('\n');
  let pass = 0, fail = 0, shown = 0;
  const failures = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^# Subtest: /.test(line)) shown++;
    // Leading whitespace allowed: a failure inside describe()/suite() is
    // INDENTED, and an unindented-only match would report `# fail 1` while
    // printing no detail at all — the very failure mode this runner exists for.
    const ok = /^\s*ok \d+ - /.test(line);
    const notOk = /^\s*not ok \d+ - /.test(line);
    if (ok) pass++;
    if (notOk) {
      fail++;
      // Keep the failure line plus its YAML diagnostic block (--- … ...), which
      // is where the assertion message actually lives.
      const block = [line.trimStart()];
      for (let j = i + 1; j < lines.length && j < i + 40; j++) {
        block.push(lines[j]);
        if (/^\s*\.\.\.\s*$/.test(lines[j])) break;
      }
      failures.push(block.join('\n'));
    }
  }
  const passSummary = /^# pass (\d+)/m.exec(text);
  const failSummary = /^# fail (\d+)/m.exec(text);
  return {
    pass: passSummary ? Number(passSummary[1]) : pass,
    fail: failSummary ? Number(failSummary[1]) : fail,
    failures,
    shown,
    canceled: /^# cancelled/m.test(text),
  };
}

// ── pool ─────────────────────────────────────────────────────────────────────
const t0 = Date.now();
let bundleMs = 0;
if (!NO_BUNDLE) {
  try { bundleMs = await bundle(); }
  catch (err) { console.error(`bundle failed: ${err.message}`); process.exit(1); }
}
console.log(`[test] ${files.length} file(s), concurrency ${CONCURRENCY}, ` +
  (opts.shard ? `shard ${opts.shard}, ` : '') +
  (NO_BUNDLE ? 'tsx (no bundle)' : `bundled in ${(bundleMs / 1000).toFixed(1)}s`));

fs.rmSync(TAP_DIR, { recursive: true, force: true });
fs.mkdirSync(TAP_DIR, { recursive: true });

const results = [];
let next = 0;
async function worker() {
  while (next < files.length) {
    const file = files[next++];
    const r = await runFile(file, !NO_BUNDLE);
    const tap = parseTap(r.tapPath);
    // `pass === 0` is a failure, never a pass: a file that tests nothing (or
    // crashed before the reporter ran) must not read as green. The ONE exception
    // is a deliberate --match filter, where a file with no matching name is not
    // a failure — but then the TOTAL match count is checked below, so a typo'd
    // pattern cannot pass as a green run either.
    const emptyIsBad = !opts.match;
    const bad = r.code !== 0 || r.killed || tap.fail > 0 || (emptyIsBad && tap.pass === 0);
    const rec = { ...r, ...tap, ok: !bad, total: tap.pass + tap.fail };
    if (r.killed) rec.failReason = r.killedWhy || `watchdog killed after ${FILE_TIMEOUT_MS / 1000}s (hang)`;
    else if (r.code !== 0 && tap.fail === 0) rec.failReason = `process exit ${r.code}`;
    else if (bad && tap.pass === 0 && tap.fail === 0) rec.failReason = 'zero passing subtests';
    results.push(rec);
    const status = rec.ok ? 'ok  ' : 'FAIL';
    console.log(`[test] ${status} ${(rec.ms / 1000).toFixed(1).padStart(6)}s ${rec.pass}p/${rec.fail}f ${rec.file}` +
      (rec.failReason ? `  ← ${rec.failReason}` : ''));
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));

const wallMs = Date.now() - t0;
// A --match run that matched NOTHING is an error (exit 2), not a green pass.
if (opts.match && results.every(r => r.pass === 0)) {
  console.error(`[test] --match ${JSON.stringify(opts.match)} matched no test in ${results.length} file(s)`);
  process.exit(2);
}

const failed = results.filter(r => !r.ok);
const sumPass = results.reduce((n, r) => n + r.pass, 0);
const sumFail = results.reduce((n, r) => n + r.fail, 0);
const slowest = [...results].sort((a, b) => b.ms - a.ms);

if (failed.length) {
  console.log(`\n${'='.repeat(72)}\nFAILURES (isolated TAP per file — detail cannot interleave)\n${'='.repeat(72)}`);
  for (const r of failed) {
    console.log(`\n── ${r.file} (${r.pass}p/${r.fail}f, ${(r.ms / 1000).toFixed(1)}s)` +
      (r.failReason ? ` — ${r.failReason}` : ''));
    const text = fs.existsSync(r.tapPath) ? fs.readFileSync(r.tapPath, 'utf8') : '';
    if (r.failures.length) console.log(r.failures.join('\n\n'));
    else {
      // No `not ok` at all: the process died before/after the reporter. Show the
      // tail, which is the stack that killed it.
      console.log(text.split('\n').filter(l => !/^\s*(#|TAP version)/.test(l)).slice(-25).join('\n'));
    }
  }
}

console.log(`\n[test] files ${results.length}, pass ${sumPass}, fail ${sumFail}, ` +
  `failed files ${failed.length}`);
console.log(`[test] wall ${(wallMs / 1000).toFixed(1)}s ` +
  `(bundle ${(bundleMs / 1000).toFixed(1)}s, concurrency ${CONCURRENCY}${opts.shard ? `, shard ${opts.shard}` : ''})`);
console.log(`[test] slowest: ` + slowest.slice(0, 8)
  .map(r => `${path.basename(r.file, '.test.ts')} ${(r.ms / 1000).toFixed(1)}s`).join(', '));

if (opts.profile) {
  fs.mkdirSync(path.dirname(PROFILE), { recursive: true });
  fs.writeFileSync(PROFILE, JSON.stringify({
    when: new Date().toISOString(), wallMs, bundleMs, concurrency: CONCURRENCY, shard: opts.shard,
    files: results.map(r => ({ file: r.file, ms: r.ms, pass: r.pass, fail: r.fail, ok: r.ok })),
  }, null, 2));
  console.log(`[test] profile → ${path.relative(ROOT, PROFILE)}`);
}

// Tier-specific non-node:test checks and commands (frame check, PTY check,
// seed audit, eval scripts). A tier that names them runs them only after all
// its test files passed — a failed test file must never be hidden by later
// checks, and a failed check must fail the tier.
if (failed.length === 0 && tierConfig && opts.shard) {
  console.log(`[test] shard ${opts.shard}: tier checks/commands skipped (run the tier unsharded for those)`);
}
if (failed.length === 0 && tierConfig && !opts.shard) {
  for (const check of tierConfig.checks || []) {
    const checkPath = path.resolve(ROOT, check);
    if (!fs.existsSync(checkPath)) { console.error(`tier ${opts.tier} check missing: ${check}`); process.exit(2); }
    console.log(`\n[test] tier ${opts.tier} check: ${check}`);
    // Use the local tsx CLI, not `node --import tsx`: on Node 18 the ESM import
    // hook registers only after the main entry is resolved and a .ts entry dies
    // with ERR_UNKNOWN_FILE_EXTENSION (the predeploy frame check hit this).
    const tsxBin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');
    const r = spawnSync(tsxBin, [checkPath], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) { console.error(`tier ${opts.tier} check failed: ${check} (exit ${r.status})`); process.exit(r.status || 1); }
  }
  for (const command of tierConfig.commands || []) {
    console.log(`\n[test] tier ${opts.tier} command: ${command}`);
    const r = spawnSync(command, { cwd: ROOT, stdio: 'inherit', shell: true });
    if (r.status !== 0) { console.error(`tier ${opts.tier} command failed: ${command} (exit ${r.status})`); process.exit(r.status || 1); }
  }
}

process.exit(failed.length ? 1 : 0);
