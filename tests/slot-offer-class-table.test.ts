import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows } from './class-table-harness';
import { parseOwnerConsentTime, buildFreeSlots, parseClientConsentTime, recordClientConsent, ownerConsentMismatch } from '../src/visits/slotOffer';

const file = loadTypoFile('slot-offer');
const rows = tableRows(file);

test('slot-offer class table: all-day and window offers cover earlier and later one-hour slots', () => {
  assert.ok(rows.length >= 50, `rows=${rows.length}`);
  const allDay = parseOwnerConsentTime('цел ден');
  assert.equal(allDay.allDay, true);
  const slots = buildFreeSlots(allDay);
  assert.ok(slots.length >= 10, `all-day slots ${slots.length}`);
  assert.equal(slots[0].label, '08:00');
  assert.ok(slots.some(s => s.label === '18:00'));
  assert.ok(slots.some(s => s.label === '10:00') && slots.some(s => s.label === '19:00'), 'earlier and later slots');
  for (let i = 1; i < slots.length; i++) assert.equal(slots[i].start - slots[i - 1].start, 3600_000, 'one-hour grid');
  const win = parseOwnerConsentTime('од 16');
  assert.equal(win.allDay, false);
  assert.equal(win.from, 16);
  assert.ok(buildFreeSlots(win).some(s => s.label === '16:00'));
});

test('slot-offer class table: client consent records match; non-offered hour is a mismatch', () => {
  const all = parseOwnerConsentTime('цел ден');
  const offered = buildFreeSlots(all);
  const ok = recordClientConsent('во 6', offered);
  assert.equal(ok.accepted, true);
  assert.equal(ok.slot?.label, '18:00');
  const late = parseOwnerConsentTime('од 17');
  const lateOffered = buildFreeSlots(late);
  const bad = recordClientConsent('во 10', lateOffered);
  assert.equal(bad.accepted, false, 'owner did not consent to 10:00');
  assert.ok(bad.mismatch, 'mismatch recorded');
  const mm = ownerConsentMismatch('по 16', 'во 18');
  assert.equal(mm.mismatch, false);
  const mm2 = ownerConsentMismatch('по 16', 'во 10');
  assert.equal(mm2.mismatch, true, 'must stop booking an unconsented hour');
  for (const r of rows) {
    if (r.form === 'client_mismatch') continue;
    if (r.form === 'owner_all_day' || r.form === 'owner_window') {
      assert.ok(parseOwnerConsentTime(r.variant), `owner parse ${r.variant}`);
    }
    if (r.form === 'client_yes') assert.notEqual(parseClientConsentTime(r.variant), undefined, `client parse ${r.variant}`);
  }
});

test('slot-offer runtime: an unconsented client hour is refused, not booked', async () => {
  const { makeClassHandler } = await import('./class-table-harness');
  const { run } = makeClassHandler('slot-offer-runtime');
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try {
    const { reply, s } = await run(seed => {
      seed.state = 'time_confirm';
      seed.slots.propertyId = 42;
      seed.slots.ownerConsentWindows = { '42': { allDay: false, from: 17, to: 21 } };
      seed.slots.visitPlan = {
        dayMs: new Date(2026, 11, 18).getTime(), targetHour: 18, term: 'Петок во 18:00',
        stops: [{ eb: 42, status: 'ok', hours: [17, 18, 19, 20] }],
        assignments: [{ eb: 42, hour: 18 }],
      } as any;
    }, 'ВО 10');
    assert.match(reply, /не е согласен/u, `mismatch copy: ${reply}`);
    assert.match(reply, /17:00/u);
    assert.match(reply, /18:00/u);
    assert.equal(s.state, 'time_confirm', 'must not book the unconsented hour');
    assert.equal(s.slots.clientConsent?.[0]?.accepted, false);
    assert.ok(logs.some(l => l.includes('[slot-offer] owner-consent mismatch')), 'mechanism log');
  } finally {
    console.log = orig;
  }
});
