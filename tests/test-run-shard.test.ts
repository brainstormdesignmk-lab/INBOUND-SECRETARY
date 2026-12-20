// THE SHARD CONTRACT (operator correction, 2026-12-19): the fast tier is
// split across two machines with --test-shard=1/2 and 2/2, each running
// --test-concurrency=4 on a 2-core/4-thread laptop. Both shards together must
// cover the tier exactly once; a bad shard/concurrency flag must fail loudly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = process.cwd();
const script = path.join(ROOT, 'scripts', 'test-run.mjs');

function list(args: string[]): string[] {
  return execFileSync(process.execPath, [script, '--list', ...args], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').map(s => s.trim()).filter(Boolean);
}

test('fast shards 1/2 and 2/2 cover the tier exactly once', () => {
  const full = list(['--tier', 'fast']);
  const a = list(['--tier', 'fast', '--test-shard=1/2']);
  const b = list(['--tier', 'fast', '--test-shard=2/2']);
  assert.ok(full.length > 0);
  assert.equal(a.length + b.length, full.length, 'halves sum to the whole tier');
  assert.equal(new Set([...a, ...b]).size, full.length, 'no test appears twice or falls out');
  assert.deepEqual([...a, ...b].sort(), [...full].sort(), 'union equals the fast tier');
  assert.equal(a.filter(f => b.includes(f)).length, 0, 'shards are disjoint');
});

test('bad shard and concurrency flags fail with exit code 2', () => {
  for (const args of [
    ['--tier', 'fast', '--test-shard=0/2'],
    ['--tier', 'fast', '--test-shard=3/2'],
    ['--tier', 'fast', '--test-shard=bad'],
    ['--tier', 'fast', '--test-concurrency=0'],
    ['--tier', 'fast', '--test-concurrency=abc'],
  ]) {
    const r = spawnSync(process.execPath, [script, '--list', ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 2, `expected exit 2 for ${args.join(' ')}, got ${r.status}: ${r.stderr}`);
  }
});

test('tier data sets fast concurrency 8 and slow concurrency 8', () => {
  // Operator decision (2026-12-20): fast runs at 8 so the fast gate is ~13 min
  // on the 8-slot host; the slow tier stays at 8.
  const tiers = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'tiers.json'), 'utf8')) as {
    fast?: { concurrency?: number }; slow?: { concurrency?: number };
  };
  assert.equal(tiers.fast?.concurrency, 8, 'fast tier concurrency raised to 8 by operator');
  assert.equal(tiers.slow?.concurrency, 8, 'slow tier measured at concurrency 8');
});
