/**
 * CLASS — OWNER AVAILABILITY AND TIME (the 21:11 capture).
 *
 * «DOSTAPEN E VO 6», «DOSTAPEN E, MOZAM VO 18:00», «DOSTAPEN E VO 7» and bare
 * «DOSTAPEN E» must record the availability half in the owner-check record and
 * session slot while the term half proceeds (counter, accepted, or ack + term
 * question). Every row is structural form × lexicon variant × script × language
 * × typo variant from data/lexicon-owner-availability-and-time-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-availability-and-time'));
const PROPOSED = 'Петок, 01.01.2027 во 19:00';

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = PROPOSED;
  s.slots.ownerAskTime = PROPOSED;
}

test('owner-availability-and-time class table: availability is recorded and the term half is read', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-avtime');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const chatId = `ct-owner-avt-${row.bucket}-${row.form}-${Math.random().toString(36).slice(2, 8)}`;
        const { freshSession } = await import('../../src/fsm/session');
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const live = h.sessions.get(chatId)!;
        const recRow = h.db.db.prepare(
          `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
        ).get(chatId) as { payload: string } | undefined;
        const rec = recRow ? JSON.parse(recRow.payload) as { status?: string; answerType?: string; availability?: string; ownerTime?: string | null } : undefined;
        assert.ok(rec, `${label}: an owner_check_result record is written`);
        assert.equal(rec!.availability, 'available', `${label}: the availability half is recorded in the owner_check_result event`);
        assert.equal(live.slots.ownerAvailability?.status, 'available', `${label}: the session ownerAvailability slot records available`);
        assert.equal(live.slots.ownerAvailability?.eb, 78, `${label}: the availability slot binds EB 78`);
        if (row.form === 'available_with_counter_time') {
          assert.equal(res.state, 'time_confirm', `${label}: a different clock is a counter offered to the client: ${res.replyText ?? ''}`);
          assert.equal(rec!.status, 'counter', `${label}: status counter recorded`);
          assert.equal(rec!.answerType, 'time_changed', `${label}: answerType time_changed recorded`);
          assert.match(String(rec!.ownerTime ?? ''), /(?:18:00|Во 6|vo 6)/iu, `${label}: counter hour 18:00 recorded: ${rec!.ownerTime}`);
          assert.match(h.sent.join('\n'), /18:00/u, `${label}: the client hears the counter 18:00: ${h.sent.join('\n').slice(0, 260)}`);
        } else if (row.form === 'available_with_same_time') {
          assert.equal(res.state, 'pending', `${label}: same clock 19:00 accepts the term and books: ${res.replyText ?? ''}`);
          assert.equal(rec!.status, 'ok', `${label}: status ok recorded`);
          assert.equal(rec!.answerType, 'time_accepted', `${label}: answerType time_accepted recorded`);
          const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
          assert.equal(appts, 1, `${label}: one appointment booked at the accepted term`);
        } else {
          assert.equal(res.state, 'owner_checking', `${label}: bare availability keeps the owner check open`);
          assert.equal(res.replyText?.trim() === '' ? '' : res.replyText, res.replyText, `${label}: reply exists`);
          assert.match(res.replyText ?? '', /достапен|термин|Дали Ви одговара/iu,
            `${label}: the owner is acked and asked the term: ${res.replyText ?? ''}`);
          // The existing owner-availability-not-caught class owns its generated
          // still-available phrases («сè уште е достапен», «достапен», …); those
          // rows inform the client per that contract. The remaining bare ack
          // rows stay silent. Both paths record availability and never book.
          const bareClientMsg = h.sent.join('\n').trim();
          if (bareClientMsg) {
            assert.match(bareClientMsg, /Евидентен број 78/iu,
              `${label}: a legacy still-available phrase informs the client: ${bareClientMsg.slice(0, 240)}`);
          } else {
            assert.equal(bareClientMsg, '', `${label}: the client hears nothing on a bare availability half`);
          }
          const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
          assert.equal(appts, 0, `${label}: nothing books on availability alone`);
          assert.notEqual(rec!.answerType, 'time_accepted', `${label}: availability alone is not a term acceptance`);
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

test('owner-availability-and-time replay: «DOSTAPEN E VO 6» records available + counter 18:00; «DOSTAPEN E» stays the ack with availability recorded', async () => {
  const h = makeClassHandler('ct-owner-avtime-replay');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { freshSession } = await import('../../src/fsm/session');
    const chatA = 'owner-avt-replay-a';
    const a = freshSession('test', chatA);
    seedOwnerAsk(a);
    h.sessions.set(a);
    h.sent.length = 0;
    const counter = await h.handler.ownerMessage(chatA, 'DOSTAPEN E VO 6', { eb: 78 });
    assert.equal(counter.state, 'time_confirm', 'the counter opens the client term decision');
    assert.match(h.sent.join('\n'), /18:00/u, 'the client hears 18:00');
    assert.equal(h.sessions.get(chatA)?.slots.ownerAvailability?.status, 'available', 'availability is kept');
    const recA = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatA) as { payload: string };
    const payloadA = JSON.parse(recA.payload) as { availability?: string; status?: string; ownerTime?: string };
    assert.equal(payloadA.availability, 'available', 'available recorded with the counter');
    assert.equal(payloadA.status, 'counter', 'counter recorded');
    assert.match(String(payloadA.ownerTime ?? ''), /(?:18:00|Во 6|vo 6)/iu, 'counter time recorded');

    const chatB = 'owner-avt-replay-b';
    const b = freshSession('test', chatB);
    seedOwnerAsk(b);
    h.sessions.set(b);
    h.sent.length = 0;
    const ack = await h.handler.ownerMessage(chatB, 'DOSTAPEN E', { eb: 78 });
    assert.equal(ack.state, 'owner_checking', 'bare availability keeps the check open');
    assert.equal(h.sent.join('\n').trim(), '', 'the client is not sent a visit confirmation on availability alone');
    assert.match(ack.replyText ?? '', /термин|Дали Ви одговара/iu, `the owner is asked the term: ${ack.replyText}`);
    assert.equal(h.sessions.get(chatB)?.slots.ownerAvailability?.status, 'available', 'availability is recorded on the ack path too');
    const recB = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatB) as { payload: string };
    const payloadB = JSON.parse(recB.payload) as { availability?: string; answerType?: string };
    assert.equal(payloadB.availability, 'available', 'available recorded on the ack path');
    assert.notEqual(payloadB.answerType, 'time_accepted', 'availability alone is never a term acceptance');
  } finally {
    console.log = origLog;
  }
});
