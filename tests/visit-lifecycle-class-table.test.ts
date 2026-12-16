import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows } from './class-table-harness';
import { lifecycleSchedule, buildLifecycleTurn1, buildLifecycleTurn2, buildLifecycleTurn3, buildLifecycleOperatorCopy, LifecycleVisit } from '../src/visits/lifecycle';

const file = loadTypoFile('visit-lifecycle');
const rows = tableRows(file);
const when = new Date(2026, 11, 18, 17, 0, 0, 0);
const visit: LifecycleVisit = { eb: 42, when, agentPhone: '070123456', clientName: 'Ана', clientPhone: '070000000', ownerName: 'Борис', ownerPhone: '071111111', address: 'Ул. Партизанска 12', location: 'Скопје' };

test('visit-lifecycle class table: generated rows and timing', () => {
  assert.ok(rows.length >= 50, `rows=${rows.length}`);
  const s = lifecycleSchedule(when);
  assert.equal(s.turn1.getDate(), 18, 'Turn 1 is the booking day');
  assert.equal(s.turn2.getDate(), 17, 'Turn 2 day before');
  assert.equal(s.turn2.getHours(), 18);
  assert.equal(s.turn2.getMinutes(), 0);
  assert.equal(s.turn3.getTime(), when.getTime() - 4 * 3600_000, 'Turn 3 exactly 4h before');
});

test('visit-lifecycle class table: templates, privacy and operator full copy', () => {
  const t1 = buildLifecycleTurn1(visit);
  const t2 = buildLifecycleTurn2(visit);
  const t3 = buildLifecycleTurn3(visit);
  assert.match(t1, /ЕБ 42/u);
  assert.match(t1, /4 часа/u, 'Turn 1 tells 4h before');
  assert.doesNotMatch(t1, /Партизанска/u, 'Turn 1 never leaks the street');
  assert.match(t2, /ЕБ 42/u);
  assert.doesNotMatch(t2, /Партизанска/u, 'Turn 2 never leaks the street');
  assert.match(t3, /Партизанска/u, 'Turn 3 carries exact location');
  assert.match(t3, /maps|google/u);
  for (const turn of [1, 2, 3] as const) {
    const op = buildLifecycleOperatorCopy(turn, visit);
    assert.ok(op.includes(t3), `operator copy at Turn ${turn} includes full Turn 3 message`);
    assert.ok(op.includes(visit.clientPhone), 'operator copy has client contact');
    assert.ok(op.includes(`[ЛОГ ПОСЕТА ЕБ ${visit.eb}] Turn ${turn}`), 'operator copy names the turn');
  }
  for (const r of rows) assert.ok(r.variant.trim().length > 0);
});
