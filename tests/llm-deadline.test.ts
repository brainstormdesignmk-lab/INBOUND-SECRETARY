/**
 * THE 60 s GEMINI ABORT LADDER — THE CALLER'S DEADLINE MUST REACH THE LEAF.
 *
 * The 2026-12-07 TUI log, after the 08:55 greeting turn had already been
 * answered, showed a detached ladder still running:
 *
 *   [gemini] attempt 1 failed: This operation was aborted  08:58:21
 *   [gemini] attempt 2 failed: …                           08:59:22
 *   [gemini] attempt 3 failed: …                           09:00:23
 *   [rotate] backend #1 failed
 *   … the second key repeats 09:01:23 – 09:03:24
 *
 * The classifier's `withDeadline(..., 8_000)` only abandoned the PROMISE; the
 * client kept its 3 × 60 s retries (and key rotation) alive. `CompleteOpts`
 * now carries an ABSOLUTE `deadlineAt`, every leaf client aborts its in-flight
 * request at it and skips further attempts/sleeps, and the wrappers stop
 * rotating once the budget is spent. The classifier and the responder both
 * hand their own budget down.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GeminiClient } from '../src/llm/geminiClient';
import { RotatingClient } from '../src/llm/rotatingClient';
import { Classifier } from '../src/llm/classify';
import { loadConfig } from '../src/config';
import { freshSession } from '../src/fsm/session';
import { CompleteOpts, LlmClient } from '../src/llm/types';

class SlowFail implements LlmClient {
  calls = 0;
  async complete(): Promise<string> {
    this.calls++;
    await new Promise(r => setTimeout(r, 120));
    throw new Error('backend stalled');
  }
}

class Healthy implements LlmClient {
  calls = 0;
  async complete(): Promise<string> { this.calls++; return 'ok'; }
}

/** Records the absolute deadline the caller handed down, then hangs. */
class RecordingHang implements LlmClient {
  seen: number | undefined;
  calls = 0;
  async complete(o: CompleteOpts): Promise<string> {
    this.seen = o.deadlineAt;
    this.calls++;
    return new Promise<string>(() => { /* never resolves on its own */ });
  }
}

test('the Gemini ladder aborts at the caller deadline instead of retrying 60 s per attempt', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = ((_url: unknown, init?: { signal?: AbortSignal }) => {
    calls++;
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')));
    });
  }) as typeof fetch;
  try {
    // The per-call timeout stays 60 s on purpose: the DEADLINE is the bound
    // being tested, not a shortened client default.
    const client = new GeminiClient('test-key', 'm', 'mc', 60_000);
    const t0 = Date.now();
    await assert.rejects(
      client.complete({
        role: 'classify', messages: [], temperature: 0, maxTokens: 10, topP: 1,
        deadlineAt: t0 + 120,
      }),
      /aborted|deadline/i,
    );
    const ms = Date.now() - t0;
    // Generous bound: the full suite runs files in parallel. What is pinned is
    // that a 120 ms budget cannot become a 60 s attempt.
    assert.ok(ms >= 80 && ms < 2_500, `the attempt is capped by the deadline (took ${ms}ms)`);
    assert.equal(calls, 1, 'no second attempt (and no sleep) after the budget is spent');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('rotation stops at the deadline instead of opening the next key', async () => {
  const slow = new SlowFail();
  const next = new Healthy();
  const rot = new RotatingClient([slow, next]);
  const t0 = Date.now();
  await assert.rejects(
    rot.complete({
      role: 'respond', messages: [], temperature: 0, maxTokens: 10, topP: 1,
      deadlineAt: t0 + 100,
    }),
    /stalled|deadline/,
  );
  const ms = Date.now() - t0;
  assert.equal(slow.calls, 1, 'the first key is still tried once');
  assert.equal(next.calls, 0, 'the next key is never opened after the caller stopped waiting');
  assert.ok(ms < 2_500, `bounded by the deadline (took ${ms}ms)`);
});

test('the classifier hands its 8 s verdict budget to the provider ladder', async () => {
  const cfg = { ...loadConfig(), classifyTimeoutMs: 500 };
  // WARM-UP: the classifier's first call in a process pays the lazy lexicon
  // load (~3 s, unrelated to any LLM). Measure the DEADLINE path, not module
  // initialization.
  await new Classifier(new Healthy(), cfg).classify(freshSession('test', 'warm'), 'ЗДРАВО');
  const llm = new RecordingHang();
  const classifier = new Classifier(llm, cfg);
  const session = freshSession('test', 'deadline-classify');
  const t0 = Date.now();
  const verdict = await classifier.classify(session, 'ОВА Е НЕКОЈА НОВА ПОРАКА');
  const ms = Date.now() - t0;
  assert.equal(verdict.event.type, 'STAY', 'an expired verdict is STAY, never a guess');
  assert.equal(typeof llm.seen, 'number', 'the leaf received an absolute deadline');
  const budget = llm.seen! - t0;
  assert.ok(budget > 300 && budget <= 600,
    `the leaf deadline is the classifier budget (${budget}ms), not its own 60 s ladder`);
  // NO WALL-CLOCK ASSERTION HERE: classify() keeps running its deterministic
  // guards after the verdict (and the suite runs files in parallel), so the
  // elapsed time is not the leaf's latency. The recorded deadline is.
  assert.ok(ms < 15_000, `the turn still settles (took ${ms}ms)`);
});
