/**
 * FIELD CAPTURE [2026-12-31] — THE FOUR LIVE TUI FAILURES.
 *
 * 1. Visit time memory: «DOGOVORI MI ZA 78 I 69» → «VO 6» (busy) → «4» →
 *    «7 JANUAR» must keep 16:00, start the route on 07.01.2027 and survive the
 *    later «4» / «VO CETIRI» turns. Before the fix the calendar date and clock
 *    were merged wrongly and the day question repeated.
 * 2. Owner system entry: «KAKO STE ME VNESLE VO SISTEM?» must answer exactly
 *    PRI VNESUVANJE NA VASATA NEDVIZNOST SE VNESENI I VASITE PODATOCI VO SISTEMOT.
 * 3. Owner counter question: «NE MOZAM TOGAS , DALI VI ODGOVARA 5 ?» against
 *    Четврток, 07.01.2027 во 16:00 is a 17:00 counter on the SAME date, never
 *    today's Thursday; it opens time_confirm for the client.
 * 4. Route availability: on a two-flat route, the first owner's «USTE GO IMAM
 *    STANOT» confirms his stop and releases the SECOND owner's ask — the client
 *    is never sent back into a single-flat availability loop.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession } from '../src/fsm/session';
import type { Property } from '../src/data/properties';
import { detectOwnerSystemEntryQuestion, detectAgencyIdentityAsk } from '../src/llm/deterministic';
import { AGENCY_IDENTITY_ANSWER } from '../src/llm/deterministic';
import { OWNER_SALE_COMMISSION_RULE } from '../src/data/responseBank';
import { parseVisitDateTime } from '../src/visits/time';
import { makeClassHandler, POOL } from './class-table-harness';

const ROWS: Property[] = [
  ...POOL,
  { eb: 69, id: 69, location: 'Центар', address: 'УЛ. Е 6', price: 117000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy' } as Property,
];

const SYSTEM_ENTRY_ANSWER = 'PRI VNESUVANJE NA VASATA NEDVIZNOST SE VNESENI I VASITE PODATOCI VO SISTEMOT.';
const PROPOSED = 'Четврток, 07.01.2027 во 16:00';
const COUNTER_17 = 'Четврток, 07.01.2027 во 17:00';

function seedOwnerAsk84(s: ReturnType<typeof freshSession>, term = PROPOSED): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.currentBatch = [84];
  s.slots.presentedIds = [84];
  s.slots.visitTime = term;
  s.slots.ownerAskTime = term;
}

function ownerRecord(h: ReturnType<typeof makeClassHandler>, chatId: string): {
  status?: string;
  answerType?: string;
  ownerTime?: string | null;
  form?: string;
} | undefined {
  const row = h.db.db.prepare(
    `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
  ).get(chatId) as { payload: string } | undefined;
  return row ? JSON.parse(row.payload) : undefined;
}

test('[12:30–12:32] visit sequence remembers 4 → 16:00 on 7 JANUAR and keeps it after route start', async () => {
  const h = makeClassHandler('batch-visit-memory', ROWS);
  const chatId = 'batch-visit-memory';
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.turnSeq = 3;
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.visitEbs = [78, 69];
  s.slots.visitWanted = true;
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78, 69];
  s.slots.presentedIds = [78, 69];
  s.slots.askedEbs = [78, 69];
  s.slots.servedSet = [78, 69];
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.name = 'Test Client';
  s.slots.phone = '078123456';
  h.sessions.set(s);
  // 18:00 ON THE DAY «VO 6» RESOLVES TO is already booked for EB 78, so «VO 6»
  // must report busy and offer 17:00/19:00 — the first step of the reported
  // sequence. A bare clock rolls to the next day after the visit window, so the
  // booking is anchored to the parser's own resolution (never a fixed calendar
  // date, which made the test pass before 18:00 and fail afterwards).
  const wantedSix = parseVisitDateTime('VO 6');
  assert.ok(wantedSix, 'the bare clock resolves to a visit instant');
  const busy = wantedSix.getTime();
  const busyLocal = `${wantedSix.getFullYear()}-${String(wantedSix.getMonth() + 1).padStart(2, '0')}-${String(wantedSix.getDate()).padStart(2, '0')}T18:00`;
  h.db.db.prepare(
    `INSERT INTO appointments (chat_id, client_name, client_phone, property_id, service, viewing_fee, status, time, visit_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run('other-chat', 'X', '070000000', 78, 'buy', 500, 'finalized', busyLocal, busy, Date.now());
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => asks.push({ eb, q });
  const say = async (m: string): Promise<string> => {
    h.sent.length = 0;
    await h.handler.handle('test', chatId, m);
    return h.sent.join('\n');
  };

  const first = await say('DOGOVORI MI ZA 78 I 69');
  // Contract-level: the vague.time pool guarantees the exact-time question
  // («Во колку?» / «во колку часот» are rotating bank variants).
  assert.match(first, /колку/iu, `the exact time is asked first: ${first}`);
  assert.equal(asks.length, 0, 'no owner is asked before a time');
  assert.deepEqual(h.sessions.get(chatId)!.slots.visitEbs, [78, 69], 'both flats are the visit');

  const busyReply = await say('VO 6');
  assert.match(busyReply, /18:00.*зафатен/iu, `18:00 is busy: ${busyReply}`);
  assert.match(busyReply, /17:00/u, busyReply);
  assert.match(busyReply, /19:00/u, busyReply);
  assert.equal(asks.length, 0, 'no owner is asked while the slot is busy');

  const clockReply = await say('4');
  assert.match(clockReply, /Забележав 16:00/u, `the 4 is stored as 16:00: ${clockReply}`);
  assert.match(clockReply, /Кој ден/u, `the missing day is asked: ${clockReply}`);
  assert.equal(asks.length, 0, 'no owner is asked before the day');

  const routeReply = await say('7 JANUAR');
  assert.match(routeReply, /договарам посетата/u, `the route starts: ${routeReply}`);
  assert.match(routeReply, /Четврток, 07\.01\.2027/u, `the date is remembered: ${routeReply}`);
  assert.match(routeReply, /78, 69/u, `both flats stay in the route: ${routeReply}`);
  assert.doesNotMatch(routeReply, /во колку часот/iu, `no repeated time question: ${routeReply}`);
  const live = h.sessions.get(chatId)!;
  assert.equal(live.state, 'owner_checking');
  assert.equal(live.slots.visitTime, PROPOSED, 'the stored term is the canonical dated 16:00');
  assert.equal(live.slots.visitProposal?.dateIso, '2027-01-07');
  assert.equal(live.slots.visitProposal?.time, '16:00');
  assert.deepEqual(live.slots.visitPlan?.stops.map(st => [st.eb, st.status]), [[78, 'asked'], [69, 'pending']]);
  assert.equal(live.slots.visitPlan?.stops[0]?.askedHour, 16);
  assert.equal(asks.length, 1, 'the first owner is asked exactly once');
  assert.equal(asks[0].eb, 78);
  assert.match(asks[0].q, /Четврток, 07\.01\.2027 во 16:00/u, `owner ask carries the dated term: ${asks[0].q}`);

  for (const later of ['4', 'VO CETIRI']) {
    const reply = await say(later);
    const after = h.sessions.get(chatId)!;
    assert.equal(after.state, 'owner_checking', `${later}: the route stays live`);
    assert.equal(after.slots.visitTime, PROPOSED, `${later}: does not corrupt the stored term`);
    assert.equal(after.slots.visitProposal?.canonical, PROPOSED, `${later}: the proposal stays dated`);
    assert.equal(asks.length, 1, `${later}: the owner is not asked again`);
    assert.doesNotMatch(reply, /Моментално немам соодветна опција/iu, `${later}: no empty-stock fallback: ${reply}`);
    assert.match(reply, /договарам посетата/u, `${later}: the live route hold line stays: ${reply}`);
  }
});

test('[12:39] owner system-entry question answers the exact sentence and its sibling shapes', async () => {
  const h = makeClassHandler('batch-system-entry', ROWS);
  const messages = [
    'KAKO STE ME VNESLE VO SISTEM?',
    'како се внесени моите податоци во системот?',
    'how did my data get into the system?',
  ];
  for (const message of messages) {
    assert.equal(detectOwnerSystemEntryQuestion(message), true, `detected: ${message}`);
    const chatId = `batch-system-entry-${messages.indexOf(message)}`;
    const s = freshSession('test', chatId);
    seedOwnerAsk84(s);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb: 84 });
    assert.equal(res.effect, 'answered', `${message}: answered: ${JSON.stringify(res)}`);
    // OPERATOR RULE (live [20:01]): the exact fact sentence is followed by the
    // pending visit-term ask, never closed without it.
    assert.ok((res.replyText ?? '').trim().startsWith(SYSTEM_ENTRY_ANSWER), `${message}: exact fact opens the answer: ${res.replyText}`);
    assert.match(res.replyText ?? '', /Прашав дали Ви одговара посета во/u, `${message}: pending term ask stays attached: ${res.replyText}`);
    assert.equal(h.sent.join('\n').trim(), '', `${message}: client hears nothing`);
    assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', `${message}: owner check unchanged`);
  }
});

test('[12:44] owner refusal-question counter «DALI VI ODGOVARA 5 ?» registers 17:00 on 07.01.2027', async () => {
  const h = makeClassHandler('batch-owner-counter', ROWS);
  const cases: Array<{ message: string; expectedTerm: string }> = [
    { message: 'NE MOZAM TOGAS , DALI VI ODGOVARA 5 ?', expectedTerm: COUNTER_17 },
    { message: 'не можам тогаш, дали ви одговара пет?', expectedTerm: COUNTER_17 },
    { message: 'I cannot then, does 5 work for you?', expectedTerm: COUNTER_17 },
  ];
  for (let i = 0; i < cases.length; i++) {
    const { message, expectedTerm } = cases[i];
    const chatId = `batch-owner-counter-${i}`;
    const s = freshSession('test', chatId);
    seedOwnerAsk84(s);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb: 84 });
    assert.equal(res.state, 'time_confirm', `${message}: counter opens the client decision: ${JSON.stringify(res)}`);
    const reply = h.sent.join('\n');
    assert.match(reply, /Четврток, 07\.01\.2027 во 16:00/u, `${message}: refused term is dated: ${reply}`);
    assert.match(reply, new RegExp(expectedTerm.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'),
      `${message}: counter stays on 07.01.2027: ${reply}`);
    assert.doesNotMatch(reply, /31\.12\.2026/u, `${message}: never collapses to today's Thursday: ${reply}`);
    assert.match(reply, /\?$/u, `${message}: asks the client to accept: ${reply}`);
    const rec = ownerRecord(h, chatId);
    assert.equal(rec?.status, 'counter', `${message}: recorded status counter`);
    assert.equal(rec?.answerType, 'time_changed', `${message}: recorded time_changed`);
    assert.equal(rec?.form, 'refusal_question_counter', `${message}: recorded class form`);
    assert.equal(rec?.ownerTime, expectedTerm, `${message}: record keeps the dated counter term`);
    const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
    assert.equal(appts, 0, `${message}: nothing books on a counter`);
    assert.equal(h.sessions.get(chatId)?.state, 'time_confirm');
  }
});

test('[12:50] route availability keeps the stop asked and asks the second owner; the route is offered only after both terms', async () => {
  const h = makeClassHandler('batch-route-availability', POOL);
  const chatId = 'batch-route-availability';
  const s = freshSession('test', chatId);
  s.state = 'visit_scheduling';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.visitEbs = [84, 66];
  s.slots.visitWanted = true;
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.currentBatch = [84, 66];
  s.slots.presentedIds = [84, 66];
  s.slots.askedEbs = [84, 66];
  s.slots.servedSet = [84, 66];
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.name = 'Test Client';
  s.slots.phone = '078123456';
  h.sessions.set(s);
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => asks.push({ eb, q });

  h.sent.length = 0;
  await h.handler.handle('test', chatId, '7 JANUAR VO 4');
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking');
  assert.equal(asks.length, 1, 'the first owner is asked');
  assert.equal(asks[0].eb, 84);
  assert.match(asks[0].q, /Четврток, 07\.01\.2027 во 16:00/u, asks[0].q);

  h.sent.length = 0;
  const firstAnswer = await h.handler.ownerMessage(chatId, 'USTE GO IMAM STANOT', { eb: 84 });
  await new Promise(r => setTimeout(r, 120));
  assert.notEqual(firstAnswer.effect, 'no_pending', `the route stop answer is processed: ${JSON.stringify(firstAnswer)}`);
  const afterFirst = h.sessions.get(chatId)!;
  assert.equal(afterFirst.state, 'owner_checking', 'the route remains open for the second owner');
  // CONTRACT CHANGED (the 10:58 capture): availability alone never confirms
  // the visit term. Stop 84 stays asked with availabilityOnly, the client is
  // NOT told 84 confirmed, and owner 84 is re-asked the term while 66 is asked.
  assert.equal(afterFirst.slots.visitPlan?.stops.find(st => st.eb === 84)?.status, 'asked',
    'owner 84 availability does not confirm the term');
  assert.equal(afterFirst.slots.visitPlan?.stops.find(st => st.eb === 84)?.availabilityOnly, true,
    'stop 84 is flagged availabilityOnly');
  assert.equal(afterFirst.slots.visitPlan?.stops.find(st => st.eb === 66)?.status, 'asked',
    'owner 66 is released and asked');
  const ask66 = asks.filter(a => a.eb === 66);
  assert.equal(ask66.length, 1, `the second owner is contacted: ${JSON.stringify(asks)}`);
  assert.match(ask66[0]!.q, /Четврток, 07\.01\.2027 во 17:00/u, ask66[0]!.q);
  assert.ok(asks.some(a => a.eb === 84 && /16:00/u.test(a.q)),
    `owner 84 is re-asked the term: ${JSON.stringify(asks)}`);
  const progress = h.sent.join('\n');
  assert.doesNotMatch(progress, /Евидентен број 84\s+потврди/u,
    `the client is NOT told 84 confirmed the term: ${progress}`);
  assert.doesNotMatch(progress, /потврди Четврток, 07\.01\.2027 во 16:00/u,
    `no confirmed time for 84 is relayed: ${progress}`);
  assert.doesNotMatch(progress, /Дали сакате да закажеме посета/iu,
    `no single-flat availability loop for the client: ${progress}`);
  assert.doesNotMatch(progress, /сè уште достапен/iu, `no repeated availability question: ${progress}`);
  const apptsBefore = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
  assert.equal(apptsBefore, 0, 'nothing books before both owners agree and the client confirms');

  h.sent.length = 0;
  await h.handler.ownerMessage(chatId, 'MOZE', { eb: 66 });
  await new Promise(r => setTimeout(r, 120));
  const after66 = h.sessions.get(chatId)!;
  assert.equal(after66.state, 'owner_checking', 'stop 84 still owes the term; no route offer yet');
  assert.equal(after66.slots.visitPlan?.stops.find(st => st.eb === 66)?.status, 'ok',
    'owner 66 confirmed the term');
  assert.equal(after66.slots.visitPlan?.stops.find(st => st.eb === 84)?.status, 'asked',
    'owner 84 term is still open');
  const progress2 = h.sent.join('\n');
  assert.doesNotMatch(progress2, /Дали да ги потврдам посетите/u,
    `the route is not offered before both terms are confirmed: ${progress2}`);

  h.sent.length = 0;
  await h.handler.ownerMessage(chatId, 'MOZE', { eb: 84 });
  await new Promise(r => setTimeout(r, 120));
  const done = h.sessions.get(chatId)!;
  assert.equal(done.state, 'time_confirm', 'both stops agreed → one route ask to the client');
  assert.deepEqual(done.slots.visitPlan?.stops.map(st => [st.eb, st.status, st.hours]),
    [[84, 'ok', [16]], [66, 'ok', [17]]]);
  const offer = h.sent.join('\n');
  assert.match(offer, /16:00 — Евидентен број 84/u, offer);
  assert.match(offer, /17:00 — Евидентен број 66/u, offer);
  assert.match(offer, /Дали да ги потврдам посетите/u, offer);
});

const PRICE_78: Property = {
  eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640,
  cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy',
  createdAt: '2025-10-24T23:20:45.082631+00:00',
} as Property;
const ROWS_78: Property[] = [PRICE_78, ...ROWS.filter(p => p.eb !== 78)];

function seedOwnerQa(s: ReturnType<typeof freshSession>, eb: number): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = eb;
  s.slots.interestedPropertyId = eb;
  s.slots.currentBatch = [eb];
  s.slots.presentedIds = [eb];
  s.slots.visitTime = PROPOSED;
  s.slots.ownerAskTime = PROPOSED;
}

test('[23:3x] owner batch: agency identity + commission wording/typo + old clean-price answer', async () => {
  const h = makeClassHandler('batch-owner-questions', ROWS_78);
  const ask = async (chatId: string, message: string, eb = 78) => {
    const s = freshSession('test', chatId);
    seedOwnerQa(s, eb);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb });
    return { res, reply: res.replyText ?? '', sent: h.sent.join('\n').trim(), live: h.sessions.get(chatId)! };
  };

  const agencyMessages = ['KOJA AGENCIJA BEVTE VIE ?', 'која агенција бевте вие?', 'which agency are you from?'];
  for (let i = 0; i < agencyMessages.length; i++) {
    const m = agencyMessages[i]!;
    assert.equal(detectAgencyIdentityAsk(m), true, `agency identity detected: ${m}`);
    const r = await ask(`batch-agency-${i}`, m);
    assert.equal(r.res.effect, 'answered', `${m}: ${JSON.stringify(r.res)}`);
    assert.ok(r.reply.includes(AGENCY_IDENTITY_ANSWER), `${m}: names the agency: ${r.reply}`);
    assert.match(r.reply, /Прашав дали/u, `${m}: repeats the pending ask: ${r.reply}`);
    assert.equal(r.sent, '', `${m}: client hears nothing`);
    assert.equal(r.live.state, 'owner_checking', `${m}: state unchanged`);
  }

  const commissionMessages = [
    'KAKVI SE USLOVITE ZA PROVIZIJATA',
    'KOLKU VI E PROCIZIJATA ?',
    'KOLKU VI E PROVIZIJA ?',
  ];
  for (let i = 0; i < commissionMessages.length; i++) {
    const m = commissionMessages[i]!;
    const r = await ask(`batch-commission-${i}`, m);
    assert.equal(r.res.effect, 'answered', `${m}: ${JSON.stringify(r.res)}`);
    assert.ok(r.reply.includes(OWNER_SALE_COMMISSION_RULE),
      `${m}: correct sale-commission rule, not fallback: ${r.reply}`);
    assert.match(r.reply, /чиста цена/u, `${m}: owner clean price stays intact: ${r.reply}`);
    assert.match(r.reply, /Прашав дали/u, `${m}: pending ask repeated: ${r.reply}`);
    assert.ok(r.reply.trim().endsWith('?'), `${m}: ends on the ask: ${r.reply}`);
    assert.doesNotMatch(r.reply, /Не разбрав/u, `${m}: no fallback failure: ${r.reply}`);
    assert.equal(r.sent, '', `${m}: client hears nothing`);
  }

  const price = await ask('batch-agreed-price', 'ZA KOJA CENA SE DOGOVORIVME TOGAS ?');
  assert.equal(price.res.effect, 'answered', `agreed price answered: ${JSON.stringify(price.res)}`);
  assert.match(price.reply,
    /За Евидентен број 78 договорената чиста цена е 182\.000 евра\./u,
    `the stored clean price for EB 78 is answered: ${price.reply}`);
  assert.doesNotMatch(price.reply, /КАКОВ ДОГОВОР|условите на соработка/u,
    `never the generic contract-terms answer: ${price.reply}`);
  assert.match(price.reply, /Прашав дали/u, `pending ask repeated: ${price.reply}`);
  assert.ok(price.reply.trim().endsWith('?'), `ends on the ask: ${price.reply}`);
  assert.equal(price.sent, '', 'client hears nothing');
});

test('[23:4x] owner says he still has the flat + asks where we got his number: source, availability ack, clean price and term', async () => {
  const h = makeClassHandler('batch-owner-contact-compound', ROWS_78);
  const chatId = 'batch-owner-contact-compound';
  const s = freshSession('test', chatId);
  seedOwnerQa(s, 78);
  h.sessions.set(s);
  h.sent.length = 0;
  const res = await h.handler.ownerMessage(
    chatId, 'USTE GO IMAM STANOT . OD KADE VI E BROJOT ?', { eb: 78 },
  );
  const reply = res.replyText ?? '';
  assert.equal(res.effect, 'answered', `answered: ${JSON.stringify(res)}`);
  assert.match(reply,
    /Вашите податоци се во системот на агенцијата како сопственик на недвижност со Евидентен број \(78\)/u,
    `number source is answered: ${reply}`);
  assert.match(reply, /(?:достапна|слободна)/u, `availability is acknowledged: ${reply}`);
  assert.match(reply, /Четврток, 07\.01\.2027 во 16:00/u, `visit term stays on the table: ${reply}`);
  assert.match(reply, /182\.000 евра/u, `stored clean price is asked: ${reply}`);
  assert.match(reply, /чиста цена/u, `price question is asked: ${reply}`);
  assert.ok(reply.trim().endsWith('?'), `ends on the price/term question, owner not left hanging: ${reply}`);
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');
  const live = h.sessions.get(chatId)!;
  assert.equal(live.state, 'owner_checking', 'owner check stays open');
  assert.equal(live.slots.ownerAvailability?.status, 'available', 'availability half is recorded');
  assert.equal(live.slots.ownerAvailability?.eb, 78, 'availability recorded for EB 78');
  assert.equal(live.slots.ownerAskCleanPrice, 182000, 'clean-price baseline is remembered');
  assert.equal(live.slots.feeRejections ?? 0, 0, 'fee counter untouched');
  assert.equal(live.slots.provisionRejections ?? 0, 0, 'provision counter untouched');

  // Question-only compound keeps the pure contact-source behavior (no false
  // availability claim from the question itself).
  const qChat = 'batch-owner-contact-question-only';
  const qs = freshSession('test', qChat);
  seedOwnerQa(qs, 78);
  h.sessions.set(qs);
  h.sent.length = 0;
  const qr = await h.handler.ownerMessage(qChat, 'DALI E DOSTAPNA ? OD KADE VI E BROJOT ?', { eb: 78 });
  assert.equal(qr.effect, 'answered');
  assert.match(qr.replyText ?? '', /Вашите податоци се во системот на агенцијата/u, qr.replyText);
  assert.equal(h.sessions.get(qChat)?.slots.ownerAvailability, undefined,
    'a question about availability is not recorded as an availability answer');
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');
});
