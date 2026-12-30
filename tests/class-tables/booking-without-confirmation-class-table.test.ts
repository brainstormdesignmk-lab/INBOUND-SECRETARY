/**
 * CLASS — BOOKING WITHOUT CONFIRMATION (the 21:01–21:24 capture).
 *
 * An owner's non-whole-hour counter (19:30 / 21:03) must never be truncated
 * into a whole hour the owner never confirmed: 19:30 rounds LATER to 20:00 and
 * re-asks the owner; 21:03 has no full hour left in the visit window and drops
 * the stop. A route books its stops only after the client's explicit YES.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-booking-without-confirmation-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

const rows = tableRows(loadTypoFile('booking-without-confirmation'));
const DAY = new Date(2027, 0, 1).getTime();
const ASK_TERM = 'Петок, 01.01.2027 во 19:00';

async function waitFor(pred: () => boolean, ms = 400): Promise<void> {
  const start = Date.now();
  while (!pred() && Date.now() - start < ms) await new Promise(r => setTimeout(r, 5));
}

function seedOffHour(s: ChatSession, otherHours: number[] = [18]): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.currentBatch = [84, 74];
  s.slots.presentedIds = [84, 74];
  s.slots.askedEbs = [84, 74];
  s.slots.describedEbs = [84, 74];
  s.slots.servedSet = [84, 74];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 84 },
    { type: 'property', propertyId: 74 },
  ];
  s.slots.visitEbs = [84, 74];
  s.slots.visitWanted = true;
  s.slots.feeDisclosed = true;
  s.slots.viewingFeeAgreed = true;
  s.slots.name = 'Dfgdg';
  s.slots.phone = '078987867';
  s.slots.visitTime = ASK_TERM;
  s.slots.ownerAskTime = ASK_TERM;
  s.slots.visitPlan = {
    dayMs: DAY,
    targetHour: 18,
    term: ASK_TERM,
    roundAt: Date.now() - 60_000,
    stops: [
      { eb: 84, status: 'asked', askedHour: 19, askedHours: [19], asks: 1, askedAt: Date.now() },
      { eb: 74, status: 'ok', askedHour: otherHours[0]!, hours: [...otherHours] },
    ],
  };
}

function seedConfirm(s: ChatSession): void {
  s.state = 'time_confirm';
  s.slots.service = 'buy';
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.currentBatch = [84, 74];
  s.slots.presentedIds = [84, 74];
  s.slots.askedEbs = [84, 74];
  s.slots.describedEbs = [84, 74];
  s.slots.servedSet = [84, 74];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 84 },
    { type: 'property', propertyId: 74 },
  ];
  s.slots.visitEbs = [84, 74];
  s.slots.visitWanted = true;
  s.slots.feeDisclosed = true;
  s.slots.viewingFeeAgreed = true;
  s.slots.name = 'Dfgdg';
  s.slots.phone = '078987867';
  s.slots.visitTime = 'Петок, 01.01.2027 во 19:00';
  s.slots.visitPlan = {
    dayMs: DAY,
    targetHour: 19,
    term: 'Петок, 01.01.2027 во 19:00',
    roundAt: Date.now() - 60_000,
    stops: [
      { eb: 84, status: 'ok', askedHour: 19, hours: [19] },
      { eb: 74, status: 'ok', askedHour: 20, hours: [20] },
    ],
    assignments: [
      { eb: 84, hour: 19 },
      { eb: 74, hour: 20 },
    ],
  };
}

function apptCount(h: ReturnType<typeof makeClassHandler>, chatId: string): number {
  return (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
}

test('booking-without-confirmation class table: off-hour owner counter never truncates into a confirmed hour; a route books only on explicit client yes', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-book-confirm');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  const ownerAsks: string[] = [];
  h.handler.onOwnerAsk = (_c, _eb, q) => { ownerAsks.push(q); };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const chatId = `ct-book-${row.bucket}-${row.form}-${Math.random().toString(36).slice(2, 8)}`;
        const { freshSession } = await import('../../src/fsm/session');
        const s = freshSession('test', chatId);
        if (row.form === 'owner_off_hour_round_up' || row.form === 'owner_off_hour_after_window') {
          const afterWindow = row.form === 'owner_off_hour_after_window';
          seedOffHour(s, afterWindow ? [20] : [18]);
          // Fixture corrected: with EB 84 dropped, the remaining stop EB 74 is
          // confirmed at 20:00, so the route target is that confirmed hour
          // (a target 18:00 would ask EB 74 a connection question first).
          if (afterWindow && s.slots.visitPlan) s.slots.visitPlan.targetHour = 20;
          h.sessions.set(s);
          h.handler.events.insert('owner_check_requested', chatId, 84, { proposedTime: ASK_TERM });
          h.sent.length = 0;
          ownerAsks.length = 0;
          await h.handler.ownerMessage(chatId, row.variant, { eb: 84 });
          if (!afterWindow) {
            // 19:30 (or 7:30 pm) → the NEXT full hour 20:00; owner is re-asked at
            // 20:00; the stop is not confirmed at 19 or at 19:30 and nothing books.
            await waitFor(() => {
              const st = h.sessions.get(chatId)?.slots.visitPlan?.stops.find(x => x.eb === 84);
              return st?.status === 'asked' && st?.askedHour === 20;
            });
            const live = h.sessions.get(chatId)!;
            const stop = live.slots.visitPlan?.stops.find(x => x.eb === 84);
            assert.ok(stop, `${label}: the plan survives the off-hour counter`);
            assert.equal(stop!.askedHour, 20, `${label}: EB 84 is re-asked at the next full hour 20:00: status=${stop!.status} hours=${JSON.stringify(stop!.hours)}`);
            assert.deepEqual(stop!.hours ?? [], [], `${label}: 19:30 never marks any hour as confirmed`);
            assert.equal(live.state, 'owner_checking', `${label}: the owner check continues`);
            assert.equal(live.slots.visitPlan?.assignments, undefined, `${label}: no route is presented from an unconfirmed hour`);
            assert.equal(apptCount(h, chatId), 0, `${label}: nothing books`);
            assert.ok(ownerAsks.some(q => /20:00/u.test(q)), `${label}: the owner is re-asked for 20:00: ${ownerAsks.join(' | ')}`);
          } else {
            // 21:03 / 21:45 → beyond the visit window (21:00); the stop is dropped,
            // never truncated to 21:00; EB 74 alone is summarized for the client,
            // nothing books without his yes.
            await waitFor(() => {
              const live = h.sessions.get(chatId);
              return live?.state === 'time_confirm' || live?.slots.visitPlan === undefined;
            });
            const live = h.sessions.get(chatId)!;
            const plan = live.slots.visitPlan;
            assert.ok(plan, `${label}: the remaining stop is summarized, not dropped whole: state=${live.state}`);
            const stop = plan!.stops.find(x => x.eb === 84);
            assert.equal(stop?.status, 'dropped', `${label}: the off-window stop is dropped, never truncated into 21:00`);
            assert.ok(!(stop?.hours ?? []).includes(21), `${label}: 21 is never recorded as a confirmed hour`);
            assert.deepEqual(plan!.assignments?.map(a => a.eb), [74], `${label}: only EB 74 is in the route: ${JSON.stringify(plan!.assignments)}`);
            assert.equal(live.state, 'time_confirm', `${label}: the route summary waits for the client's yes`);
            assert.equal(apptCount(h, chatId), 0, `${label}: nothing books before the client confirms`);
          }
        } else {
          // client_confirm_yes: the explicit client confirmation books BOTH stops.
          seedConfirm(s);
          h.sessions.set(s);
          assert.equal(apptCount(h, chatId), 0, `${label}: no appointment exists before the client confirms`);
          h.sent.length = 0;
          await h.handler.handle('test', chatId, row.variant);
          await waitFor(() => apptCount(h, chatId) >= 2);
          const rowsDb = h.db.db.prepare('SELECT property_id AS eb FROM appointments WHERE chat_id = ? ORDER BY id')
            .all(chatId) as Array<{ eb: number }>;
          assert.deepEqual(rowsDb.map(r => r.eb).sort((a, b) => a - b), [74, 84], `${label}: both visits are booked on the client's yes: ${JSON.stringify(rowsDb)}`);
          const live = h.sessions.get(chatId)!;
          assert.equal(live.slots.visitPlan, undefined, `${label}: the plan is consumed by the booking`);
          assert.match(h.sent.join('\n'), /Договорена посета/u, `${label}: the visit confirmation is served: ${h.sent.join('\n').slice(0, 240)}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('booking-without-confirmation replay: 19:30 re-asks 20:00; after the owner confirms, the route waits for the client YES before booking', async () => {
  const h = makeClassHandler('ct-book-confirm-replay');
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => { asks.push({ eb, q }); };
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const chatId = 'book-confirm-replay';
    const { freshSession } = await import('../../src/fsm/session');
    const s = freshSession('test', chatId);
    seedOffHour(s, [18]);
    h.sessions.set(s);
    h.handler.events.insert('owner_check_requested', chatId, 84, { proposedTime: ASK_TERM });
    await h.handler.ownerMessage(chatId, 'MOZAM VO 7 I POL', { eb: 84 });
    await waitFor(() => h.sessions.get(chatId)?.slots.visitPlan?.stops.find(x => x.eb === 84)?.askedHour === 20);
    const live = h.sessions.get(chatId)!;
    assert.equal(live.slots.visitPlan?.stops.find(x => x.eb === 84)?.askedHour, 20, 'the off-hour rounds up to 20:00 and re-asks');
    assert.equal(apptCount(h, chatId), 0, 'nothing is booked from an off-hour owner answer');
    assert.ok(asks.some(a => /20:00/u.test(a.q)), `the owner is asked 20:00: ${asks.map(a => a.q).join(' | ')}`);
    // Owner confirms 20:00; the route summary arms at time_confirm, nothing books yet.
    const t20 = live.slots.ownerAskTime ?? 'Петок, 01.01.2027 во 20:00';
    h.handler.events.insert('owner_check_requested', chatId, 84, { proposedTime: t20 });
    await h.handler.ownerMessage(chatId, 'DA, MOZE', { eb: 84 });
    await waitFor(() => h.sessions.get(chatId)?.state === 'time_confirm');
    await new Promise(r => setTimeout(r, 40));
    assert.equal(h.sessions.get(chatId)?.state, 'time_confirm', 'the route waits for the client confirmation');
    assert.equal(apptCount(h, chatId), 0, 'the owner yes alone never books');
    h.sent.length = 0;
    await h.handler.handle('test', chatId, 'DA, POTVRDI GI');
    await waitFor(() => apptCount(h, chatId) >= 2);
    assert.equal(apptCount(h, chatId), 2, 'the client explicit yes books both stops');
    assert.match(h.sent.join('\n'), /Договорена посета/u, 'the client hears the booking confirmation');
  } finally {
    console.log = origLog;
  }
});
