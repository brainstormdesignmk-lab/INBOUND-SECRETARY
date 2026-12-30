import { test } from 'node:test';
import assert from 'node:assert';
import { Db } from '../src/store/db';
import { EventStore } from '../src/store/events';
import { OwnerStore } from '../src/store/owners';
import { DeferredOwnerAgent, OwnerVerdict } from '../src/backoffice/ownerAgent';

// THE 21:34 BUG: a leftover pending owner_check_result ("counter 19:00") on
// the events bus from an EARLIER visit instantly satisfied the NEXT check for
// the same chatId+EB — Lina relayed a time-shift the owner NEVER GAVE. The
// freshness guard must consume-and-drop stale events and only accept events
// created after the current check started.

test('stale pending owner_check_result is dropped, never consumed by a later check', async () => {
  const db = new Db(':memory:');
  const events = new EventStore(db);
  const owners = new OwnerStore(db);
  const agent = new DeferredOwnerAgent(owners, events, 30_000, 25);

  // An answer from THE PAST sits on the bus: nobody consumed it (process died
  // between insert and poll), it lingers pending forever.
  events.insert('owner_check_result', 'chat-x', 79, {
    status: 'counter', ownerTime: 'Во 19:00',
  } satisfies OwnerVerdict);

  // Small delay so the stale event's createdAt is strictly BEFORE the new check.
  await new Promise(r => setTimeout(r, 15));

  const p = agent.check('chat-x', 79, 'VO SABOTA VO 12:00');
  const race = await Promise.race([
    p.then(v => ({ kind: 'verdict' as const, v })),
    new Promise<{ kind: 'timeout' }>(r => setTimeout(() => r({ kind: 'timeout' }), 250)),
  ]);
  assert.equal(race.kind, 'timeout', 'stale event must NOT resolve the new check');
  // The stale event was consumed-and-dropped at request time (never fires again)
  assert.equal(events.listPending('owner_check_result').length, 0, 'stale event must be resolved/dropped');
});

test('a stale owner_check_result from the SAME millisecond is dropped by event order', async () => {
  const db = new Db(':memory:');
  const events = new EventStore(db);
  const owners = new OwnerStore(db);
  const agent = new DeferredOwnerAgent(owners, events, 30_000, 25);

  // The price-only owner turn records its answer for the current check and
  // immediately re-arms the follow-up question inside the same millisecond.
  // A clock-only guard (`createdAt >= requestedAt`) consumes that PRIOR
  // answer as the answer to the NEW question; the monotonic event id keeps it
  // stale even when both rows carry the same timestamp.
  const realNow = Date.now;
  Date.now = () => 1_000_000;
  try {
    events.insert('owner_check_result', 'chat-same-ms', 79, {
      status: 'counter', ownerTime: 'Во 19:00',
    } satisfies OwnerVerdict);
    const p = agent.check('chat-same-ms', 79, 'VO SABOTA VO 12:00');
    const race = await Promise.race([
      p.then(v => ({ kind: 'verdict' as const, v })),
      new Promise<{ kind: 'timeout' }>(r => setTimeout(() => r({ kind: 'timeout' }), 120)),
    ]);
    assert.equal(race.kind, 'timeout', 'same-millisecond stale event must NOT resolve the new check');
    assert.equal(events.listPending('owner_check_result').length, 0, 'stale event must be resolved/dropped');
  } finally {
    Date.now = realNow;
  }
});

test('a FRESH owner_check_result (after the request) still resolves the check', async () => {
  const db = new Db(':memory:');
  const events = new EventStore(db);
  const owners = new OwnerStore(db);
  const agent = new DeferredOwnerAgent(owners, events, 30_000, 25);

  const p = agent.check('chat-y', 79, 'VO SABOTA VO 12:00');
  // Answer arrives after the request — must resolve.
  await new Promise(r => setTimeout(r, 60));
  assert.equal(agent.answer('chat-y', 79, { status: 'ok', ownerTime: 'Сабота 12:00' }), true);
  const v = await p;
  assert.equal(v.status, 'ok');
  assert.equal(v.ownerTime, 'Сабота 12:00');
});

// A HARNESS/ROUTE WITH MANY PENDING CHECKS: one interval per pending check
// scanned the whole pending-result table once per check per tick. In the
// owner-price class table that armed 1731 checks, so the event loop spent
// every tick in O(checks × results) SQLite scans and starved a background
// tsx cache write until the test runner watchdog killed the file. Pending
// checks must share ONE bus poll, and an externally inserted answer must
// still resolve the right check through it.
test('many pending checks share ONE bus poll per tick and still resolve from the bus', async () => {
  const db = new Db(':memory:');
  const events = new EventStore(db);
  const owners = new OwnerStore(db);
  const agent = new DeferredOwnerAgent(owners, events, 30_000, 10);
  const promises: Array<Promise<OwnerVerdict>> = [];
  for (let i = 0; i < 40; i++) promises.push(agent.check(`chat-many-${i}`, 80 + i, 'VO SABOTA VO 12:00'));
  let scans = 0;
  const orig = events.listPending.bind(events);
  events.listPending = ((type: string) => {
    if (type === 'owner_check_result') scans++;
    return orig(type as Parameters<EventStore['listPending']>[0]);
  }) as EventStore['listPending'];
  try {
    await new Promise(r => setTimeout(r, 65));
    assert.ok(scans >= 1, 'the shared poller ticked');
    assert.ok(scans <= 12, `40 pending checks must not scan the bus per check per tick: ${scans} scans`);
    // An answer written by ANOTHER process (not agent.answer) lands via the poll.
    events.insert('owner_check_result', 'chat-many-5', 85, { status: 'ok', ownerTime: 'Сабота 12:00' });
    const v = await Promise.race([
      promises[5]!,
      new Promise<OwnerVerdict>(r => setTimeout(() => r({ status: 'counter' }), 250)),
    ]);
    assert.equal(v.status, 'ok', 'the shared poller resolves the external owner answer');
    assert.equal(v.ownerTime, 'Сабота 12:00');
  } finally {
    events.listPending = orig;
    for (let i = 0; i < 40; i++) agent.answer(`chat-many-${i}`, 80 + i, { status: 'ok' });
  }
});
