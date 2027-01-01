/**
 * CLASS — OWNER ANSWER UNDERSTANDING (the 21:01–21:24 capture).
 *
 * Against «Четврток, 31.12.2026 во 19:00» the owner's «VO 7» is the SAME clock
 * (19:00), never a counter; a different clock is a counter; a plain yes accepts
 * the term; a plain refusal declines it. The date «31.12» must never be read as
 * a clock. Every row is structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-owner-answer-understanding-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-answer-understanding'));
const PROPOSED = 'Четврток, 31.12.2026 во 19:00';

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 69;
  s.slots.interestedPropertyId = 69;
  s.slots.currentBatch = [69];
  s.slots.presentedIds = [69];
  s.slots.visitTime = PROPOSED;
  s.slots.ownerAskTime = PROPOSED;
}

test('owner-answer-understanding class table: same clock is ok, different clock is counter (date 31.12 is never a clock), yes accepts, refusal declines', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-understanding');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const chatId = `ct-owner-und-${row.bucket}-${row.form}-${Math.random().toString(36).slice(2, 8)}`;
        const { freshSession } = await import('../../src/fsm/session');
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 69 });
        const recRow = h.db.db.prepare(
          `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
        ).get(chatId) as { payload: string } | undefined;
        const rec = recRow ? JSON.parse(recRow.payload) as { status?: string; answerType?: string; ownerTime?: string | null; availability?: string } : undefined;
        if (row.form === 'same_clock_short' || row.form === 'agreement_yes' || row.form === 'agreement_that_time') {
          assert.equal(res.state, 'pending', `${label}: owner accepted the proposed term and the visit books: ${res.replyText ?? ''}`);
          assert.ok(rec, `${label}: the owner-check result is recorded`);
          assert.equal(rec!.status, 'ok', `${label}: verdict status ok`);
          assert.equal(rec!.answerType, 'time_accepted', `${label}: answerType time_accepted recorded`);
          const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
          assert.equal(appts, 1, `${label}: one appointment is booked on the accepted term`);
        } else if (row.form === 'different_clock_counter' || row.form === 'earlier_clock_counter' || row.form === 'refusal_question_counter') {
          assert.equal(res.state, 'time_confirm', `${label}: a different clock is the owner's counter, offered to the client: ${res.replyText ?? ''}`);
          assert.ok(rec, `${label}: the owner-check result is recorded`);
          assert.equal(rec!.status, 'counter', `${label}: verdict status counter`);
          assert.equal(rec!.answerType, 'time_changed', `${label}: answerType time_changed recorded`);
          // The earlier-clock and refusal-question forms offer 17:00 (5); the
          // plain different-clock class offers 18:00 (6). The date «31.12» is
          // never read as a clock.
          const expected = row.form === 'earlier_clock_counter' || row.form === 'refusal_question_counter'
            ? /(?:17:00|Во 5|vo 5)/iu : /(?:18:00|Во 6|vo 6)/iu;
          const expectedClient = row.form === 'earlier_clock_counter' || row.form === 'refusal_question_counter' ? /17:00/u : /18:00/u;
          assert.match(String(rec!.ownerTime ?? ''), expected, `${label}: the counter hour is the offered hour: ${rec!.ownerTime}`);
          const clientReply = h.sent.join('\n');
          assert.match(clientReply, expectedClient, `${label}: the client hears the offered hour: ${clientReply.slice(0, 260)}`);
          const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
          assert.equal(appts, 0, `${label}: nothing books on a counter`);
        } else {
          assert.notEqual(res.state, 'pending', `${label}: a refusal never books: ${res.replyText ?? ''}`);
          assert.ok(rec, `${label}: the owner-check result is recorded`);
          assert.equal(rec!.status, 'counter', `${label}: verdict status counter`);
          assert.equal(rec!.answerType, 'time_not_accepted', `${label}: answerType time_not_accepted recorded`);
          assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, `${label}: not the fallback`);
          const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
          assert.equal(appts, 0, `${label}: no appointment on a refusal`);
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

test('owner-answer-understanding route: «MOZE TOA VREME» on a live asked stop applies while the state is visit_scheduling', async () => {
  const h = makeClassHandler('ct-owner-und-route');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { freshSession } = await import('../../src/fsm/session');
    const chatId = 'owner-und-route';
    const s = freshSession('test', chatId);
    seedOwnerAsk(s);
    // The live client-2@ujlfl shape at 09:17: a route on a future day, EB 78
    // asked at 17:00, EB 66 counter at 18:00, and the state left in
    // visit_scheduling by the client's clock message. The owner's «MOZE TOA
    // VREME» must apply to the asked stop and finish the route, not drop as
    // no_pending.
    const day = new Date();
    day.setDate(day.getDate() + 7);
    day.setHours(0, 0, 0, 0);
    s.state = 'visit_scheduling';
    s.slots.service = 'buy';
    s.slots.visitWanted = true;
    s.slots.visitEbs = [78, 66];
    s.slots.propertyId = 78;
    s.slots.interestedPropertyId = 78;
    s.slots.currentBatch = [78, 66];
    s.slots.presentedIds = [78, 66];
    s.slots.visitPlan = {
      dayMs: day.getTime(),
      targetHour: 17,
      term: 'Четврток во 17:00',
      roundAt: Date.now() - 60_000,
      stops: [
        { eb: 78, status: 'asked', askedHour: 17, asks: 1, askedAt: Date.now() },
        { eb: 66, status: 'counter', hours: [18], askedHour: 18, asks: 1, askedAt: Date.now() },
      ],
    };
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, 'MOZE TOA VREME', { eb: 78 });
    assert.notEqual(res.effect, 'no_pending', `the owner answer is not dropped: ${JSON.stringify(res)}`);
    // ownerFollowup encodes the apply; finishChain sends the plan after the
    // session state is already time_confirm — wait for the sent frame.
    const waitStart = Date.now();
    while (!h.sent.join('\n').includes('17:00') && Date.now() - waitStart < 1500) {
      await new Promise(r => setTimeout(r, 10));
    }
    const live = h.sessions.get(chatId)!;
    const stop78 = live.slots.visitPlan?.stops.find(st => st.eb === 78);
    const stop66 = live.slots.visitPlan?.stops.find(st => st.eb === 66);
    assert.equal(stop78?.status, 'ok', 'EB 78 stop becomes ok');
    assert.deepEqual(stop78?.hours, [17], 'EB 78 keeps the asked hour 17:00');
    assert.equal(stop66?.status, 'counter', 'EB 66 counter stop is unchanged');
    assert.deepEqual(stop66?.hours, [18], 'EB 66 counter hour 18:00 is unchanged');
    assert.equal(live.state, 'time_confirm', `the finished route arms the client decision: ${res.replyText ?? ''}`);
    assert.deepEqual(live.slots.visitPlan?.assignments, [{ eb: 78, hour: 17 }, { eb: 66, hour: 18 }],
      `the route is solved EB 78 at 17:00 then EB 66 at 18:00: ${JSON.stringify(live.slots.visitPlan?.assignments)}`);
    const clientReply = h.sent.join('\n');
    assert.match(clientReply, /17:00 — Евидентен број 78/u, `the client hears EB 78 at 17:00: ${clientReply.slice(0, 320)}`);
    assert.match(clientReply, /18:00 — Евидентен број 66/u, `the client hears EB 66 at 18:00: ${clientReply.slice(0, 320)}`);
  } finally {
    console.log = origLog;
  }
});

test('owner-answer-understanding reported replay: «NEMOZAM VO 6 MALCE PORANO 5 BI MI ODGOVARALO» offers 17:00, not a bare counter', async () => {
  const message = 'NEMOZAM VO 6 MALCE PORANO 5 BI MI ODGOVARALO';
  const proposed = 'Вторник, 05.01.2027 во 18:00';
  const h = makeClassHandler('ct-owner-und-earlier');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { freshSession } = await import('../../src/fsm/session');
    const chatId = 'owner-und-earlier';
    const s = freshSession('test', chatId);
    seedOwnerAsk(s);
    s.slots.visitTime = proposed;
    s.slots.ownerAskTime = proposed;
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb: 69 });
    assert.equal(res.state, 'time_confirm', `the earlier clock is a counter offered to the client: ${res.replyText ?? ''}`);
    assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, 'not the fallback');
    const recRow = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { payload: string } | undefined;
    const rec = recRow ? JSON.parse(recRow.payload) as { status?: string; answerType?: string; ownerTime?: string | null } : undefined;
    assert.equal(rec?.status, 'counter', 'status counter');
    assert.equal(rec?.answerType, 'time_changed', 'answerType time_changed');
    assert.match(String(rec?.ownerTime ?? ''), /17:00|Во 5|vo 5/iu, `the offered hour 5 → 17:00 is recorded: ${rec?.ownerTime}`);
    assert.match(h.sent.join('\n'), /17:00/u, `the client hears 17:00: ${h.sent.join('\n').slice(0, 260)}`);
    // Structural sibling: another clock pair the lexicon does not carry.
    assert.equal(h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId)!.c, 0, 'no booking on a counter');
  } finally {
    console.log = origLog;
  }
});

test('owner-answer-understanding replay: «VO 7» against 19:00 is not a counter, «VO 6» is', async () => {
  const h = makeClassHandler('ct-owner-und-replay');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { freshSession } = await import('../../src/fsm/session');
    const chatId = 'owner-und-replay';
    const s = freshSession('test', chatId);
    seedOwnerAsk(s);
    h.sessions.set(s);
    h.sent.length = 0;
    const ok = await h.handler.ownerMessage(chatId, 'VO 7', { eb: 69 });
    assert.equal(ok.state, 'pending', 'the same clock on the proposed day books as ok');
    // Expectation corrected: the ok path stores the AGREED term in ownerTime;
    // the counter slot is what must stay empty for a same-clock ok.
    assert.equal(h.sessions.get(chatId)?.slots.ownerCounterTime, undefined, 'no counter time is stored for a same-clock ok');
    assert.equal(h.sessions.get(chatId)?.slots.ownerTime, PROPOSED, 'the agreed term is stored, never a counter');
    const recRow = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { payload: string };
    const rec = JSON.parse(recRow.payload) as { status?: string; answerType?: string };
    assert.equal(rec.status, 'ok', 'the owner-check record says ok');
    assert.equal(rec.answerType, 'time_accepted', 'the owner-check record says time_accepted');

    const chatB = 'owner-und-replay-b';
    const b = freshSession('test', chatB);
    seedOwnerAsk(b);
    h.sessions.set(b);
    h.sent.length = 0;
    const counter = await h.handler.ownerMessage(chatB, 'VO 6', { eb: 69 });
    assert.equal(counter.state, 'time_confirm', 'a different clock is a counter offered to the client');
    assert.match(h.sent.join('\n'), /18:00/u, 'the client hears the owner counter 18:00');
  } finally {
    console.log = origLog;
  }
});
