/**
 * CLASS — OWNER TERM CONFIRMATION (the 09:38–09:39 capture).
 *
 * The owner proposed «Четврток, 31.12.2026 во 18:00». The client accepted with
 * «PRED NOVA GODINA» / «MI ODGOVARA, ZAKAZI». The visit must be booked for the
 * owner's proposed time; the old fallback («Сопственикот е достапен во друг
 * термин…») is never the answer. Every row is structural form × lexicon
 * variant × script × language × typo variant from
 * data/lexicon-owner-term-confirmation-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-term-confirmation'));
const OWNER_TERM = 'Четврток, 31.12.2026 во 18:00';
const CLIENT_TERM = 'Петок, 01.01.2027 во 17:00';
const FALLBACK_RE = /Сопственикот е достапен во друг термин/iu;

function seedTimeConfirm(s: ChatSession): void {
  s.state = 'time_confirm';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.ownerTime = OWNER_TERM;
  s.slots.ownerCounterTime = OWNER_TERM;
  s.slots.visitTime = CLIENT_TERM;
  s.slots.ownerAskTime = CLIENT_TERM;
}

function visitConfirmed(h: ReturnType<typeof makeClassHandler>, chatId: string): { eb: number | null; time: string } | undefined {
  const row = h.db.db.prepare(
    `SELECT eb, payload FROM events WHERE chat_id = ? AND type = 'visit_confirmed' ORDER BY id DESC LIMIT 1`,
  ).get(chatId) as { eb: number | null; payload: string } | undefined;
  if (!row) return undefined;
  try {
    const p = JSON.parse(row.payload) as { time?: string };
    return { eb: row.eb, time: p.time ?? '' };
  } catch { return undefined; }
}

test('owner-term-confirmation class table: every confirmation books the owner-proposed time, never the fallback', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-term');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      if (row.form === 'reject_owner_term' || row.form === 'new_time_stated') continue; // owner-side forms covered below
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedTimeConfirm, row.variant);
        assert.match(reply, /Договорена посета на стан ЕБ 78/u,
          `${label}: the visit confirmation is served: ${reply.slice(0, 260)}`);
        assert.match(reply, /31\.12\.2026/u, `${label}: the owner's proposed date is booked: ${reply.slice(0, 260)}`);
        assert.match(reply, /18:00/u, `${label}: the owner's proposed clock is booked: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, FALLBACK_RE, `${label}: never the fallback line`);
        assert.doesNotMatch(reply, /Не разбрав/u, `${label}: never «Не разбрав»`);
        assert.equal(s.state, 'pending', `${label}: the chat is booked (pending)`);
        const ev = visitConfirmed(h, s.chatId);
        assert.ok(ev, `${label}: a visit_confirmed event is recorded`);
        assert.equal(ev!.eb, 78, `${label}: the confirmed flat is EB 78`);
        assert.match(ev!.time, /31\.12\.2026/u, `${label}: the event time carries the owner term date: ${ev!.time}`);
        assert.match(ev!.time, /18:00/u, `${label}: the event time carries the owner term clock: ${ev!.time}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('owner-term-confirmation reported replay: «PRED NOVA GODINA» books 31.12.2026 18:00 and logs the counter', async () => {
  const h = makeClassHandler('ct-owner-term-replay');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const r = await h.run(seedTimeConfirm, 'PRED NOVA GODINA');
    assert.match(r.reply, /Договорена посета на стан ЕБ 78, Четврток, 31\.12\.2026 во 18:00/u,
      `the exact confirmed visit line: ${r.reply}`);
    assert.ok(logs.some(l => /\[owner-term-confirmation\]/u.test(l)
      && /owner term confirmation caught: the client confirmed the owner's proposed time; the visit booked; not the fallback/u.test(l)),
      `the owner-term confirmation counter is logged: ${logs.join('\n')}`);
  } finally {
    console.log = origLog;
  }
});

test('owner-term-confirmation guard: a rejection is never read as confirmation', async () => {
  const h = makeClassHandler('ct-owner-term-neg');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const message of ['NE MI ODGOVARA', 'NE MI ODGOVARA TERMINOT']) {
      const r = await h.run(seedTimeConfirm, message);
      assert.doesNotMatch(r.reply, /Договорена посета/u, `${message}: a rejection must not book: ${r.reply.slice(0, 200)}`);
      assert.equal(visitConfirmed(h, r.s.chatId), undefined, `${message}: no visit_confirmed event on a rejection`);
    }
  } finally {
    console.log = origLog;
  }
});

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = OWNER_TERM;
  s.slots.ownerAskTime = OWNER_TERM;
}

function ownerCheckRecord(h: ReturnType<typeof makeClassHandler>, chatId: string): {
  answerType?: string; answerForm?: string; propertyId?: number; answerTime?: string; timestamp?: number;
} | undefined {
  const row = h.db.db.prepare(
    `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
  ).get(chatId) as { payload: string } | undefined;
  if (!row) return undefined;
  try { return JSON.parse(row.payload) as { answerType?: string; answerForm?: string; propertyId?: number; answerTime?: string; timestamp?: number }; } catch { return undefined; }
}

test('owner-term-confirmation owner side: DOBAR E TERMINOT books the proposed term; rejection asks a new term; VO 18:30 relays the new time', async () => {
  const h = makeClassHandler('ct-owner-term-owner');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    // The 23:09 capture: «DOBAR E TERMINOT» accepts the term on the table and
    // books it; the owner-check record carries answer type time_accepted.
    const chatOk = 'ct-owner-term-ok';
    const okSession = freshSession('test', chatOk);
    seedOwnerAsk(okSession);
    h.sessions.set(okSession);
    h.sent.length = 0;
    logs.length = 0;
    const ok = await h.handler.ownerMessage(chatOk, 'DOBAR E TERMINOT', { eb: 78 });
    assert.doesNotMatch(ok.replyText ?? '', /Не разбрав/u, 'accepted owner term is not the fallback');
    const clientOk = h.sent.join('\n');
    assert.match(clientOk, /Договорена посета на стан ЕБ 78/u, `the visit is booked: ${clientOk.slice(0, 260)}`);
    assert.match(clientOk, /31\.12\.2026/u, 'the proposed date is booked');
    assert.match(clientOk, /18:00/u, 'the proposed clock is booked');
    assert.equal(h.sessions.get(chatOk)!.state, 'pending', 'the chat is booked (pending)');
    const recOk = ownerCheckRecord(h, chatOk);
    assert.ok(recOk, 'the owner-check record is written');
    assert.equal(recOk!.answerType, 'time_accepted', 'answer type time_accepted recorded');
    assert.equal(recOk!.answerForm, 'accept_owner_term', 'form accept_owner_term recorded');
    assert.equal(recOk!.propertyId, 78, 'property ID recorded');
    assert.ok(typeof recOk!.timestamp === 'number' && recOk!.timestamp > 0, 'timestamp recorded');
    assert.ok(logs.some(l => /\[owner-term-confirmation\]/u.test(l) || /\[owner-term\]/u.test(l)),
      `the owner-term acceptance is logged: ${logs.join('\n')}`);

    // Every generated reject / new-time row across scripts and typos.
    const failures: string[] = [];
    let seq = 0;
    for (const row of rows) {
      if (row.form !== 'reject_owner_term' && row.form !== 'new_time_stated') continue;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const chatId = `ct-owner-term-own-${++seq}`;
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const clientReply = h.sent.join('\n');
        const rec = ownerCheckRecord(h, chatId);
        if (row.form === 'reject_owner_term') {
          assert.match(res.replyText ?? '', /Кој ден и час Ви одговараат/u,
            `${label}: the owner is asked for a new term: ${res.replyText}`);
          assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, `${label}: not the fallback`);
          assert.match(clientReply, /Сопственикот не е слободен/u, `${label}: the client hears the holding line: ${clientReply.slice(0, 220)}`);
          assert.doesNotMatch(clientReply, /Договорена посета/u, `${label}: no visit is booked on a rejected term`);
          assert.equal(h.sessions.get(chatId)!.state, 'owner_checking', `${label}: the term stays open with the owner`);
          assert.ok(rec, `${label}: the owner-check record is written`);
          assert.equal(rec!.answerType, 'time_not_accepted', `${label}: answer type time_not_accepted recorded`);
          assert.equal(rec!.answerForm, 'reject_owner_term', `${label}: form recorded`);
          assert.equal(rec!.propertyId, 78, `${label}: property ID recorded`);
        } else {
          const clock = /(\d{1,2}:\d{2})/u.exec(row.variant)?.[1] ?? '18:30';
          assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, `${label}: not the fallback`);
          assert.ok(clientReply.includes(clock),
            `${label}: the client is informed of the new time ${clock}: ${clientReply.slice(0, 260)}`);
          assert.match(clientReply, /Новиот термин|нов предлог|предлог/iu,
            `${label}: the new time is relayed as a proposal: ${clientReply.slice(0, 260)}`);
          assert.equal(h.sessions.get(chatId)!.state, 'time_confirm', `${label}: the client's decision is armed`);
          assert.ok(rec, `${label}: the owner-check record is written`);
          assert.equal(rec!.answerType, 'time_changed', `${label}: answer type time_changed recorded`);
          assert.equal(rec!.answerForm, 'new_time_stated', `${label}: form recorded`);
          assert.equal(rec!.propertyId, 78, `${label}: property ID recorded`);
          assert.equal(rec!.answerTime, clock, `${label}: the new clock is recorded`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
  } finally {
    console.log = origLog;
  }
});
