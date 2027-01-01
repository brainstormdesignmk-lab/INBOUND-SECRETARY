/**
 * THE [10:52]–[10:59] CAPTURE (2027-01-01).
 *
 *   [10:52] client: MNOGU VI E OVA AMA AJDE
 *   [10:58] owner EB 78: USTE NE SUM GO PRODAL STANOT
 *   [10:59] owner EB 78: AMA NE E TAA CENA . SEG SE PRODAVA ZA 180000
 *   [10:59] Lina to client: «Сопственикот на Евидентен број 78 потврди …»
 *   [10:59] Lina to owner: «Не разбрав. Евидентен број 78 — дали недвижноста …»
 *
 * Rules pinned here:
 *   1. A hedged yes is a NAG for safety (operator directive): burns one fee
 *      rung, answers with the clear-decision copy (fee.decide), never reads as
 *      consent / contact collection, and the NEXT turn's clear yes or no is
 *      honoured honestly.
 *   2. AVAILABILITY IS NOT TERM CONSENT: «уште не сум го продал» / «уште не сум
 *      го дал» / «уште е мој» / «во моја сопственост е» keep the route stop
 *      asked, release the next owner, and re-ask THIS owner for the term.
 *   3. A price-only owner sentence on a route is applied (clean 180000 →
 *      agency 183600) with the client kept silent and the owner re-asked term;
 *      the TUI default parser now accepts the price class (classAnswers).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../src/fsm/session';
import { RESPONSE_BANK } from '../src/data/responses';
import { detectOwnerVerdict } from '../src/llm/deterministic';
import { parseOwnerAvailabilityClass } from '../src/llm/v1Classes';
import { makeClassHandler } from './class-table-harness';

const DECIDE: string[] = RESPONSE_BANK['fee.decide'] ?? [];
// A clear NO to the decision question closes politely (soft refusal / graceful
// close), never contact collection (the decision copy asks book-or-not).
const SOFT_CLOSE: string[] = [
  ...(RESPONSE_BANK['fee.graceful.close'] ?? []),
  ...(RESPONSE_BANK['soft.refusal.close'] ?? []),
];
const CONTACT_RE = /Вашето име|име и презиме|телефонскиот број|телефонски број|да стапам во комуникација/iu;
const inPool = (pool: string[], reply: string): boolean => pool.some(line => reply.includes(line));

function seedFeeDisclosed(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.feeDisclosed = true;
  s.slots.feeRejections = undefined;
  s.slots.viewingFeeAgreed = undefined;
}

test('capture 10:52: a hedged yes is a nag — one rung and a clear decision next turn, never consent', async () => {
  const h = makeClassHandler('capture-hedged-yes');
  const orig = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const msg of ['MNOGU VI E OVA AMA AJDE', 'многу ви е ова ама ајде', 'too much for you but okay']) {
      const r = await h.run(seedFeeDisclosed, msg);
      assert.ok(inPool(DECIDE, r.reply), `${msg}: the clear-decision copy is served: ${r.reply.slice(0, 260)}`);
      assert.match(r.reply, /\?/u, `${msg}: the decision copy ends with a question`);
      assert.doesNotMatch(r.reply, CONTACT_RE, `${msg}: never contact collection`);
      assert.equal(r.s.slots.feeRejections, 1, `${msg}: the hedged complaint burns one fee rung`);
      assert.notEqual(r.s.slots.viewingFeeAgreed, true, `${msg}: a hedged yes is never fee consent`);
      assert.notEqual(r.s.state, 'contact_collection', `${msg}: not pushed to contact collection`);
    }
    // THE NEXT TURN — a clear yes is consent: the funnel moves to contact
    // collection and does not burn another rung.
    const yes = await h.runSeq(seedFeeDisclosed, ['MNOGU VI E OVA AMA AJDE', 'DOBRO, SE SOGLASUVAM SO USLOVITE']);
    assert.ok(inPool(DECIDE, yes.replies[0] ?? ''), `first turn asks for a clear decision: ${yes.replies[0]?.slice(0, 220)}`);
    assert.match(yes.replies[1] ?? '', CONTACT_RE,
      `the next-turn clear yes goes to contact collection: ${yes.replies[1]?.slice(0, 260)}`);
    assert.equal(yes.s.slots.feeRejections, 1, 'the clear yes does not burn another rung');

    // THE NEXT TURN — a clear no closes the decision politely, no contact.
    const no = await h.runSeq(seedFeeDisclosed, ['MNOGU VI E OVA AMA AJDE', 'NE, NE SAKAM']);
    assert.ok(inPool(SOFT_CLOSE, no.replies[1] ?? ''),
      `the next-turn clear no closes politely: ${no.replies[1]?.slice(0, 240)}`);
    assert.doesNotMatch(no.replies[1] ?? '', CONTACT_RE, 'the refusal never moves to contact collection');
    assert.notEqual(no.s.slots.viewingFeeAgreed, true, 'the clear no is never fee consent');
  } finally {
    console.log = orig;
  }
});

test('capture 10:58: availability variations (not given, mine, ownership) are caught as still available', async () => {
  const messages = [
    'USTE NE SUM GO DAL', 'УШТЕ НЕ СУМ ГО ДАЛ', 'USTE E MOJ', 'MOJA', 'МОЈА',
    'NE E PRODADEN - A', 'НЕ Е ПРОДАДЕН - А', 'VO MOJA SOPSTVENOST E',
    'ВО МОЈА СОПСТВЕНОСТ Е', 'moja sopstvenost', 'it is mine', 'i have not given it yet',
    'УШТЕ НЕ СУМ ГО ДАЛ СТАНОТ', 'УШТЕ Е МОЈОТ СТАН',
  ];
  for (const msg of messages) {
    const hit = parseOwnerAvailabilityClass(msg);
    assert.ok(hit, `${msg}: parsed by the availability class`);
    assert.equal(hit!.availability, 'available', `${msg}: read as still available`);
  }
  // e2e through the handler: the owner-check record is available and the
  // client is informed (never sold / never the fallback).
  const h = makeClassHandler('capture-avail-variants');
  const orig = console.log;
  console.log = () => { /* quiet */ };
  let seq = 0;
  try {
    for (const msg of ['USTE NE SUM GO DAL', 'USTE E MOJ', 'MOJA', 'NE E PRODADEN - A', 'VO MOJA SOPSTVENOST E']) {
      const chatId = `capture-avail-${++seq}`;
      const s = freshSession('test', chatId);
      s.state = 'owner_checking';
      s.slots.service = 'buy';
      s.slots.propertyId = 78;
      s.slots.interestedPropertyId = 78;
      s.slots.currentBatch = [78];
      s.slots.presentedIds = [78];
      s.slots.visitTime = 'Понеделник, 04.01.2027 во 18:00';
      s.slots.ownerAskTime = s.slots.visitTime;
      h.sessions.set(s);
      h.sent.length = 0;
      const res = await h.handler.ownerMessage(chatId, msg, { eb: 78 });
      const row = h.db.db.prepare(
        `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
      ).get(chatId) as { payload: string } | undefined;
      const rec = row ? JSON.parse(row.payload) as { availability?: string } : undefined;
      assert.equal(rec?.availability, 'available', `${msg}: availability recorded available`);
      assert.match(h.sent.join('\n'), /Евидентен број 78/u, `${msg}: client is told EB 78: ${h.sent.join('\n').slice(0, 200)}`);
      assert.match(h.sent.join('\n'), /достап/iu, `${msg}: client is told it is available`);
      assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, `${msg}: not the fallback: ${res.replyText}`);
    }
  } finally {
    console.log = orig;
  }
});

const TERM_78 = 'Понеделник, 04.01.2027 во 18:00';
const TERM_69 = 'Понеделник, 04.01.2027 во 19:00';

test('capture 10:58–10:59: availability keeps EB 78 open, price 180000 applies, no false client confirmation', async () => {
  const h = makeClassHandler('capture-owner-route');
  const chatId = 'capture-owner-route';
  const s = freshSession('test', chatId);
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.visitEbs = [78, 69];
  s.slots.servedSet = [78, 69];
  s.slots.visitWanted = true;
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78, 69];
  s.slots.presentedIds = [78, 69];
  s.slots.askedEbs = [78, 69];
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.name = 'Test Client';
  s.slots.phone = '078123456';
  s.slots.visitTime = TERM_78;
  s.slots.ownerAskTime = TERM_78;
  s.slots.visitPlan = {
    dayMs: new Date(2027, 0, 4).getTime(),
    targetHour: 18,
    term: TERM_78,
    roundAt: Date.now(),
    stops: [
      { eb: 78, status: 'asked', askedHour: 18, askedAt: Date.now() },
      { eb: 69, status: 'pending' },
    ],
  };
  h.sessions.set(s);
  h.handler.events.insert('owner_check_requested', chatId, 78, { proposedTime: TERM_78 });
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => asks.push({ eb, q });
  const orig = console.log;
  console.log = () => { /* quiet */ };
  try {
    // THE TUI PATH (no explicit classAnswers flag): the price sentence must
    // parse as price_changed with clean 180000 and an unaddressed term.
    const tuiVerdict = detectOwnerVerdict('AMA NE E TAA CENA . SEG SE PRODAVA ZA 180000', TERM_78);
    assert.ok(tuiVerdict, 'detectOwnerVerdict parses the price sentence by default');
    assert.equal(tuiVerdict!.answerType, 'price_changed', 'answerType price_changed');
    assert.equal(tuiVerdict!.price, 180000, 'clean 180,000 read from the sentence');
    assert.equal((tuiVerdict as { termDecision?: string }).termDecision, 'unaddressed',
      'the term is unaddressed — the sentence is about the price only');

    // [10:58] owner answer: availability only. The stop stays asked, the other
    // owner is released, and the client is NOT told 78 confirmed the term.
    h.sent.length = 0;
    const avail = await h.handler.ownerMessage(chatId, 'USTE NE SUM GO PRODAL STANOT', { eb: 78 });
    await new Promise(r => setTimeout(r, 150));
    assert.notEqual(avail.effect, 'no_pending', `availability processed: ${JSON.stringify(avail)}`);
    assert.doesNotMatch(avail.replyText ?? '', /Не разбрав/u, `availability is understood: ${avail.replyText}`);
    const afterAvail = h.sessions.get(chatId)!;
    const stop78 = afterAvail.slots.visitPlan?.stops.find(st => st.eb === 78);
    const stop69 = afterAvail.slots.visitPlan?.stops.find(st => st.eb === 69);
    assert.equal(stop78?.status, 'asked', '7: EB 78 stays asked');
    assert.equal(stop78?.availabilityOnly, true, 'EB 78 is flagged availabilityOnly');
    assert.equal(stop78?.hours, undefined, 'EB 78 has no confirmed hours');
    assert.equal(stop69?.status, 'asked', 'EB 69 is released and asked');
    assert.match(stop69?.hours ? '' : (asks.find(a => a.eb === 69)?.q ?? ''), /19:00/u,
      `owner 69 is asked 19:00: ${JSON.stringify(asks)}`);
    assert.ok(asks.some(a => a.eb === 78 && /18:00/u.test(a.q)),
      `owner 78 is re-asked the term: ${JSON.stringify(asks)}`);
    const clientAfterAvail = h.sent.join('\n');
    assert.doesNotMatch(clientAfterAvail, /потврди/u,
      `the client hears NO confirmation: ${clientAfterAvail}`);

    // [10:59] owner price message: clean 180000 imported, agency 183600 stored,
    // the client stays silent, the owner is re-asked about the term.
    h.sent.length = 0;
    const price = await h.handler.ownerMessage(chatId, 'AMA NE E TAA CENA . SEG SE PRODAVA ZA 180000', { eb: 78 });
    await new Promise(r => setTimeout(r, 150));
    assert.notEqual(price.effect, 'no_pending', `price message processed: ${JSON.stringify(price)}`);
    assert.doesNotMatch(price.replyText ?? '', /Не разбрав/u, `price message is understood: ${price.replyText}`);
    assert.match(price.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
      `the owner is re-asked about the term: ${price.replyText}`);
    const rowDb = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { cleanNew: number; newPrice: number } | undefined;
    assert.ok(rowDb, 'a price_changes row is written for EB 78');
    assert.equal(rowDb!.cleanNew, 180000, 'clean 180,000 imported');
    assert.equal(rowDb!.newPrice, 183600, 'agency 183,600 = clean + 2% stored');
    assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing from the price-only owner turn');

    // EB 69 confirms its term: progress names 69 confirmed and 78 open, never
    // the route offer and never «78 confirmed».
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'MOZE', { eb: 69 });
    await new Promise(r => setTimeout(r, 150));
    const after69 = h.sessions.get(chatId)!;
    assert.equal(after69.state, 'owner_checking', 'EB 78 term still open — route not offered');
    assert.equal(after69.slots.visitPlan?.stops.find(st => st.eb === 69)?.status, 'ok', 'EB 69 confirmed its term');
    assert.equal(after69.slots.visitPlan?.stops.find(st => st.eb === 78)?.status, 'asked', 'EB 78 still owes the term');
    const mid = h.sent.join('\n');
    assert.doesNotMatch(mid, /Дали да ги потврдам посетите/u,
      `the route is offered only after both terms: ${mid}`);
    assert.doesNotMatch(mid, /Евидентен број 78\s+потврди/u, `never says 78 confirmed: ${mid}`);

    // EB 78 finally confirms the term: the route offer names both visits.
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'DOBAR E TERMINOT', { eb: 78 });
    await new Promise(r => setTimeout(r, 200));
    const done = h.sessions.get(chatId)!;
    assert.equal(done.state, 'time_confirm', 'both terms confirmed → one route offer');
    const done78 = done.slots.visitPlan?.stops.find(st => st.eb === 78);
    assert.equal(done78?.status, 'ok', 'EB 78 confirmed its term');
    assert.ok(!done78?.availabilityOnly, 'availabilityOnly is cleared by the term confirmation');
    assert.deepEqual(done78?.hours, [18], 'EB 78 holds its confirmed hour');
    const offer = h.sent.join('\n');
    assert.match(offer, /18:00 — Евидентен број 78/u, offer);
    assert.match(offer, /19:00 — Евидентен број 69/u, offer);
    assert.match(offer, /Дали да ги потврдам посетите/u, offer);
    assert.doesNotMatch(offer, /Не разбрав/u, 'never the fallback');
  } finally {
    console.log = orig;
  }
});
