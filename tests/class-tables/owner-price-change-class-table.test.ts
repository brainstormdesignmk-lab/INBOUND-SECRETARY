/**
 * CLASS — OWNER PRICE CHANGE (the 09:23 capture).
 *
 * The owner said «TOA E STARA CENA. STANOT SE PRODAVA SEGA ZA 182000». The
 * new clean price must be imported (182,000), the agency price computed as
 * clean + 2% = 185,640 and stored for the feed/Hermes, and the client informed
 * with the availability + visit term + price correction and offered the visit.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-owner-price-change-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { VisitPlanState } from '../../src/visits/chain';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-price-change'));
const VISIT_TERM = 'Петок, 01.01.2027 во 17:00';
const ROUTE_TERM = 'Петок, 01.01.2027 во 16:00';

async function waitFor(pred: () => boolean, ms = 1500): Promise<void> {
  const start = Date.now();
  while (!pred() && Date.now() - start < ms) await new Promise(r => setTimeout(r, 10));
}

/** The live client-2 session at 10:53 local: the route for [69,66] on Friday
 *  01.01.2027 has EB 69 confirmed at 16:00 and EB 66 asked at 16:00 (he
 *  answered «NE MOZAM VO 4 . MOZAM VO 5. I CENATA E SEA 135000 ZA STANOT»). */
function seedRouteTerms(s: ChatSession): void {
  seedRoute66And69(s);
  s.slots.visitEbs = [66, 69];
  s.slots.servedSet = [66, 69];
  s.slots.visitWanted = true;
  s.slots.visitDayAsked = true;
  s.slots.visitDayChoice = 'same';
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.name = 'Dfgdg';
  s.slots.phone = '078987675';
  s.slots.visitTime = ROUTE_TERM;
  s.slots.ownerAskTime = ROUTE_TERM;
  s.slots.ownerCleanConfirmed = { 69: 97000 };
  s.slots.visitPlan = {
    dayMs: new Date(2027, 0, 1).getTime(),
    targetHour: 16,
    term: ROUTE_TERM,
    roundAt: Date.now() - 60_000,
    stops: [
      { eb: 69, status: 'ok', askedHour: 16, hours: [16] },
      { eb: 66, status: 'asked', askedHour: 16 },
    ],
  };
}

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = VISIT_TERM;
  s.slots.ownerAskTime = VISIT_TERM;
}

function seedPriceDecision(s: ChatSession): void {
  s.state = 'time_confirm';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.ownerTime = VISIT_TERM;
  s.slots.visitTime = VISIT_TERM;
  s.slots.ownerAskTime = VISIT_TERM;
  s.slots.priceChangePending = true;
}

test('owner-price-change class table: a stated new price imports clean 182000, stores agency 185640 (clean + 2%), informs the client and offers the visit', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-price');
  const failures: string[] = [];
  let seq = 0;
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const chatId = `ct-price-${++seq}`;
        if (row.form === 'price_change_with_term') {
          // COMBINED TERM + PRICE: the owner answered the route ask with both
          // a counter hour and a new price («NE MOZAM VO 4 . MOZAM VO 5. I
          // CENATA E SEA 135000 ZA STANOT»). Both facts must land: the hour in
          // the route solution, the price as clean 135000 -> agency 137700 for
          // EB 66, and the route summary must carry the price change with an
          // approve-or-decline question.
          const s = freshSession('test', chatId);
          seedRouteTerms(s);
          h.sessions.set(s);
          h.handler.events.insert('owner_check_requested', chatId, 66, { proposedTime: ROUTE_TERM });
          h.sent.length = 0;
          await h.handler.ownerMessage(chatId, row.variant, { eb: 66 });
          await waitFor(() => h.sessions.get(chatId)?.state === 'time_confirm' && h.sent.join('\n').includes('Посети по ред'));
          const live = h.sessions.get(chatId)!;
          const clientReply = h.sent.join('\n');
          assert.equal(live.state, 'time_confirm', `${label}: the route summary arms the decision: ${clientReply.slice(0, 240)}`);
          const rowDb = h.db.db.prepare(
            `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 66 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
          assert.ok(rowDb, `${label}: a price_changes row is written for EB 66`);
          assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported for EB 66`);
          assert.equal(rowDb!.newPrice, 137700, `${label}: agency price = clean + 2% = 137,700 stored`);
          assert.equal(rowDb!.pct, 2, `${label}: the 2% agency percent is recorded`);
          assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: the last-control date is stamped`);
          const recRow = h.db.db.prepare(
            `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { payload: string } | undefined;
          const rec = recRow ? JSON.parse(recRow.payload) as { answerType?: string; price?: number; propertyId?: number; ownerTime?: string } : undefined;
          assert.equal(rec?.answerType, 'price_changed', `${label}: answerType price_changed recorded`);
          assert.equal(rec?.price, 135000, `${label}: clean 135,000 recorded`);
          assert.equal(rec?.propertyId, 66, `${label}: propertyId 66 recorded`);
          assert.equal(live.slots.ownerCleanConfirmed?.[66], 135000, `${label}: clean price confirmed for EB 66`);
          assert.equal(live.slots.ownerPriceChanges?.[66]?.clean, 135000, `${label}: ownerPriceChanges records clean 135,000`);
          assert.equal(live.slots.ownerPriceChanges?.[66]?.agency, 137700, `${label}: ownerPriceChanges records agency 137,700`);
          assert.equal(live.slots.priceChangePending, true, `${label}: the client price decision is pending`);
          assert.equal(live.slots.ownerTime, 'Во 5', `${label}: the counter hour is recorded`);
          assert.deepEqual(live.slots.visitPlan?.assignments, [{ eb: 69, hour: 16 }, { eb: 66, hour: 17 }],
            `${label}: the route solution uses the counter hour 17:00 for EB 66`);
          assert.match(clientReply, /16:00 — Евидентен број 69/u, `${label}: route stop EB 69 16:00 named: ${clientReply.slice(0, 300)}`);
          assert.match(clientReply, /17:00 — Евидентен број 66/u, `${label}: route stop EB 66 17:00 named: ${clientReply.slice(0, 300)}`);
          assert.match(clientReply, /137,700 евра/u, `${label}: the client hears the new agency price 137,700`);
          assert.match(clientReply, /претходно 137,000 евра/u, `${label}: the previous agency price is named`);
          assert.doesNotMatch(clientReply, /135[.,\s]?000/u, `${label}: clean 135,000 never reaches the client`);
          assert.match(clientReply, /(?:потврдам посетите|потврдите посетите)/u, `${label}: the summary asks to approve the visits`);
          assert.match(clientReply, /(?:откажете|одбиете|не се согласувате)/u, `${label}: the summary offers to decline`);
          continue;
        }
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        if (row.form === 'still_available_price_changed') s.slots.ownerCleanConfirmed = { 78: 127500 };
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        if (row.form === 'still_available_price_changed') {
          // The client send runs after the owner re-ask settles; wait for the
          // frame before every branch reads clientReply.
          await waitFor(() => h.sent.join('\n').includes('достапен'));
        }
        const clientReply = h.sent.join('\n');
        const live = h.sessions.get(chatId)!;
        if (row.form === 'price_same') {
          // «цената е иста» / «the price is the same»: the owner confirms the
          // current price; the client hears the unchanged price and the visit
          // ask; no price-change row is written and the check stays open.
          assert.equal(res.state, 'owner_checking', `${label}: stays on the owner check (price unchanged)`);
          assert.match(res.replyText ?? '', /останува иста/iu,
            `${label}: the owner is told the price stays: ${res.replyText}`);
          assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, `${label}: not the fallback`);
          assert.match(clientReply, /185,000/u, `${label}: the client hears the current price 185,000: ${clientReply.slice(0, 260)}`);
          assert.match(clientReply, /цената останува иста/iu, `${label}: the client is told the price is the same`);
          assert.match(clientReply, /посета/iu, `${label}: the visit is asked`);
          const countSame = h.db.db.prepare('SELECT COUNT(*) AS c FROM price_changes WHERE eb = 78 AND chat_id = ?').get(chatId) as { c: number };
          assert.equal(countSame.c, 0, `${label}: no price change row is written for a same-price answer`);
          const recRow = h.db.db.prepare(
            `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { payload: string } | undefined;
          assert.ok(recRow, `${label}: an owner_check_result record is written`);
          const rec = JSON.parse(recRow!.payload) as { answerType?: string; price?: number; propertyId?: number; timestamp?: number };
          assert.equal(rec.answerType, 'price_same', `${label}: answer type price_same recorded`);
          assert.equal(rec.price, 185000, `${label}: current price recorded`);
          assert.equal(rec.propertyId, 78, `${label}: property ID recorded`);
          assert.ok(typeof rec.timestamp === 'number' && rec.timestamp > 0, `${label}: timestamp recorded`);
          continue;
        }
        if (row.form === 'price_changed_generic') {
          // A generic «the price changed» carries no figure. The class must
          // still catch it instead of «Не разбрав»; with no amount it asks the
          // owner for the new clean price and never invents or sends a number.
          assert.equal(res.state, 'owner_checking', `${label}: stays on the owner check while the clean price is missing`);
          assert.match(res.replyText ?? '', /новата чиста цена/iu,
            `${label}: the owner is asked for the new clean price: ${res.replyText}`);
          assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, `${label}: not the fallback`);
          assert.equal(clientReply.trim(), '', `${label}: no client relay without a price`);
          const count = h.db.db.prepare('SELECT COUNT(*) AS c FROM price_changes WHERE eb = 78 AND chat_id = ?').get(chatId) as { c: number };
          assert.equal(count.c, 0, `${label}: no price change row is written without a new price`);
          const pendingQ = h.sessions.get(chatId)?.slots.ownerPendingQuestion;
          assert.ok(pendingQ && pendingQ.kind === 'clean_price' && pendingQ.eb === 78,
            `${label}: the owner question is recorded as a pending clean-price question for EB 78`);
          continue;
        }
        if (row.form === 'new_price_number_only') {
          // THE FOLLOW-UP TURN (contract changed by the operator's 2026-12-29
          // rule): after «цената е променета» Lina asked EB 78 for the new
          // clean price. The figure updates the app immediately (agency price
          // + control_date) but the owner has NOT answered the visit term, so
          // the client hears NOTHING and the owner is re-asked about the term.
          const first = await h.handler.ownerMessage(chatId, 'CENATA E PROMENETA', { eb: 78 });
          assert.match(first.replyText ?? '', /новата чиста цена за Евидентен број 78/iu,
            `${label}: first turn asks for the new clean price`);
          assert.ok(h.sessions.get(chatId)?.slots.ownerPendingQuestion?.eb === 78,
            `${label}: pending clean-price question recorded for EB 78`);
          h.sent.length = 0;
          const res = await h.handler.ownerMessage(chatId, row.variant);
          const clientReply = h.sent.join('\n');
          assert.equal(res.state, 'owner_checking', `${label}: stays on owner_checking until the owner answers the term`);
          assert.equal(clientReply.trim(), '', `${label}: the client is NOT informed before the owner answers the term`);
          assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
            `${label}: the owner is re-asked about the visit term: ${res.replyText}`);
          const rowDb = h.db.db.prepare(
            `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, old_price AS oldPrice, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; oldPrice: number; controlDate: string } | undefined;
          assert.ok(rowDb, `${label}: a price_changes row is written`);
          assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported`);
          assert.equal(rowDb!.newPrice, 137700, `${label}: agency price = clean + 2% = 137,700 stored`);
          assert.equal(rowDb!.pct, 2, `${label}: the 2% agency percent is recorded`);
          assert.equal(rowDb!.oldPrice, 185000, `${label}: previous agency price recorded`);
          assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: the last-control date is stamped`);
          const recRow = h.db.db.prepare(
            `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { payload: string } | undefined;
          const rec = recRow ? JSON.parse(recRow.payload) as { answerType?: string; price?: number; propertyId?: number } : undefined;
          assert.ok(rec, `${label}: an owner_check_result record is written`);
          assert.equal(rec!.answerType, 'price_changed', `${label}: answerType price_changed`);
          assert.equal(rec!.price, 135000, `${label}: new clean price recorded`);
          assert.equal(rec!.propertyId, 78, `${label}: property ID 78 recorded`);
          assert.equal(h.sessions.get(chatId)?.slots.ownerPendingQuestion, undefined,
            `${label}: pending clean-price question cleared after the answer`);
          assert.equal(h.sessions.get(chatId)?.slots.ownerPriceChangeAsked, undefined,
            `${label}: the old asked flag is not left set`);
          assert.equal(h.sessions.get(chatId)?.slots.priceChangePending ?? false, false,
            `${label}: no client price gate before the term answer`);
          assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[78]?.agency, 137700,
            `${label}: the deferred price notice is stashed for the term answer`);
          continue;
        }
        if (row.form === 'still_available_price_changed') {
          // STILL AVAILABLE + A NEW PRICE (the 09:23 capture): the owner says he
          // still has the flat and the price is now 130000. The old clean
          // 127500 was confirmed before; the new clean 130000 must replace it,
          // the agency price is 132600 (clean + 2%), the availability is
          // recorded, the client hears availability + the price-change notice
          // (never the clean figure), the price decision arms, and the owner is
          // re-asked about the visit term. A later owner ask must quote the NEW
          // clean price, never the old 127500.
          assert.equal(res.state, 'owner_checking', `${label}: stays on owner_checking for the term`);
          assert.match(clientReply, /Евидентен број 78 е сè уште достапен/u,
            `${label}: the client hears the flat is still available: ${clientReply.slice(0, 300)}`);
          assert.match(clientReply, /Цената за Евидентен број 78 е променета/u,
            `${label}: the client hears the price-change notice: ${clientReply.slice(0, 360)}`);
          assert.match(clientReply, /132[.,]600 евра/u, `${label}: the client hears the new agency price 132,600`);
          assert.doesNotMatch(clientReply, /130[.,\s]?000/u, `${label}: the clean price never reaches the client`);
          assert.equal(live.slots.priceChangePending, true, `${label}: the client price decision is armed`);
          assert.equal(live.slots.ownerPriceNoticeAwaiting?.[78], undefined, `${label}: no deferred notice is left behind`);
          assert.equal(live.slots.ownerAvailability?.status, 'available', `${label}: availability recorded on the session`);
          assert.equal(live.slots.ownerCleanConfirmed?.[78], 130000, `${label}: the new clean price replaces the old confirmed one`);
          assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
            `${label}: the owner is re-asked about the visit term: ${res.replyText}`);
          assert.match(res.replyText ?? '', /130[.,\s]?000/u, `${label}: the owner ask quotes the new clean price 130,000`);
          assert.doesNotMatch(res.replyText ?? '', /127[.,\s]?500/u, `${label}: the old clean price 127,500 is gone: ${res.replyText}`);
          const rowDb = h.db.db.prepare(
            `SELECT clean_old AS cleanOld, clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, old_price AS oldPrice, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { cleanOld: number; cleanNew: number; newPrice: number; pct: number; oldPrice: number; controlDate: string } | undefined;
          assert.ok(rowDb, `${label}: a price_changes row is written`);
          assert.equal(rowDb!.cleanOld, 127500, `${label}: old clean 127,500 recorded`);
          assert.equal(rowDb!.cleanNew, 130000, `${label}: new clean 130,000 imported`);
          assert.equal(rowDb!.newPrice, 132600, `${label}: agency price = clean + 2% = 132,600 stored`);
          assert.equal(rowDb!.pct, 2, `${label}: the 2% agency percent is recorded`);
          assert.equal(rowDb!.oldPrice, 185000, `${label}: previous agency price recorded`);
          assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: the last-control date is stamped`);
          const recRow = h.db.db.prepare(
            `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { payload: string } | undefined;
          const rec = recRow ? JSON.parse(recRow.payload) as { answerType?: string; price?: number; availability?: string; propertyId?: number } : undefined;
          assert.ok(rec, `${label}: an owner_check_result record is written`);
          assert.equal(rec!.answerType, 'price_changed', `${label}: answerType price_changed recorded`);
          assert.equal(rec!.price, 130000, `${label}: new clean price recorded`);
          assert.equal(rec!.availability, 'available', `${label}: the availability half is recorded`);
          assert.equal(rec!.propertyId, 78, `${label}: property ID 78 recorded`);
          continue;
        }
        if (row.form === 'price_change_with_time_yes') {
          // Explicit owner confirmation of the term in the same message as the
          // price change: the client IS informed and the visit decision arms.
          const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
          const clientReply = h.sent.join('\n');
          assert.equal(res.state, 'time_confirm', `${label}: the confirmed term arms the client decision`);
          assert.match(clientReply, /Евидентен број 78 е достапен и возможна е посета во/u,
            `${label}: the client hears availability and term: ${clientReply.slice(0, 260)}`);
          assert.match(clientReply, /Петок, 01\.01\.2027 во 17:00/u, `${label}: the term is named`);
          // The client sentence uses the Macedonian price format (137.700);
          // the operator log/route summary keeps its separate en-US style.
          assert.match(clientReply, /137\.700 евра/u, `${label}: the client hears agency 137,700`);
          assert.doesNotMatch(clientReply, /135[.,\s]?000/u, `${label}: clean 135,000 never reaches the client`);
          assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, `${label}: the price decision is pending`);
          assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[78], undefined,
            `${label}: no deferred notice is left when the term was confirmed`);
          const rowDb = h.db.db.prepare(
            `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
          assert.ok(rowDb, `${label}: a price_changes row is written`);
          assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported`);
          assert.equal(rowDb!.newPrice, 137700, `${label}: agency 137,700 stored`);
          assert.equal(rowDb!.pct, 2, `${label}: 2% recorded`);
          assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: control date stamped`);
          continue;
        }
        if (row.form === 'price_change_with_time_no') {
          // Explicit owner negation of the term with the price change: the
          // client hears the price correction and the honest holding line; the
          // owner is re-asked for an alternative term; never a false confirmation.
          const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
          const clientReply = h.sent.join('\n');
          assert.equal(res.state, 'owner_checking', `${label}: negated term asks the owner for another term`);
          assert.match(clientReply, /137[.,]700 евра/u, `${label}: the client hears agency 137,700: ${clientReply.slice(0, 260)}`);
          assert.match(clientReply, /Сопственикот не е слободен/u, `${label}: the client hears the honest refusal: ${clientReply.slice(0, 300)}`);
          assert.doesNotMatch(clientReply, /достапен и возможна е посета/u, `${label}: no false confirmation on a negation`);
          assert.match(res.replyText ?? '', /(?:Кој термин|предлог|термин)/u,
            `${label}: the owner is asked for another term: ${res.replyText}`);
          assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, `${label}: the client price decision is armed`);
          assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[78], undefined,
            `${label}: the deferred notice is consumed by the negation`);
          const rowDb = h.db.db.prepare(
            `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
          assert.ok(rowDb, `${label}: a price_changes row is written`);
          assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported`);
          assert.equal(rowDb!.newPrice, 137700, `${label}: agency 137,700 stored`);
          assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: control date stamped`);
          continue;
        }
        const availabilityForm = row.form === 'availability_price_changed'
          || row.form === 'availability_price_same'
          || row.form === 'availability_term_price_yes'
          || row.form === 'availability_term_price_no'
          || row.form === 'availability_term_price_counter';
        if (availabilityForm) {
          const recRow = h.db.db.prepare(
            `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { payload: string } | undefined;
          const rec = recRow ? JSON.parse(recRow.payload) as { answerType?: string; availability?: string; propertyId?: number } : undefined;
          assert.ok(rec, `${label}: an owner_check_result record is written`);
          assert.equal(rec!.availability, 'available', `${label}: the availability half is recorded with the price answer`);
          assert.equal(rec!.propertyId, 78, `${label}: property ID 78 recorded`);
          assert.equal(h.sessions.get(chatId)?.slots.ownerAvailability?.status, 'available',
            `${label}: the session ownerAvailability slot records available`);
          if (row.form === 'availability_price_changed') {
            // AVAILABILITY + PRICE ONLY: the app row is queued, the client stays
            // silent until the owner answers the visit term, and the owner is
            // re-asked about the term.
            assert.equal(res.state, 'owner_checking', `${label}: stays owner_checking until the owner answers the term`);
            assert.equal(clientReply.trim(), '', `${label}: the client is NOT informed before the owner answers the term`);
            assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
              `${label}: the owner is re-asked about the visit term: ${res.replyText}`);
            assert.equal(rec!.answerType, 'price_changed', `${label}: answerType price_changed recorded`);
            const rowDb = h.db.db.prepare(
              `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, old_price AS oldPrice, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
            ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; oldPrice: number; controlDate: string } | undefined;
            assert.ok(rowDb, `${label}: a price_changes row is written`);
            assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported`);
            assert.equal(rowDb!.newPrice, 137700, `${label}: agency price = clean + 2% = 137,700 stored`);
            assert.equal(rowDb!.pct, 2, `${label}: the 2% agency percent is recorded`);
            assert.equal(rowDb!.oldPrice, 185000, `${label}: previous agency price recorded`);
            assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: the last-control date is stamped`);
            assert.equal(h.sessions.get(chatId)?.slots.priceChangePending ?? false, false, `${label}: no client price gate before the term answer`);
            assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[78]?.agency, 137700,
              `${label}: the deferred price notice is stashed with the new agency price`);
            continue;
          }
          if (row.form === 'availability_price_same') {
            // AVAILABILITY + SAME PRICE: availability recorded, price unchanged
            // (no price_changes row), client silent until the owner answers the
            // term, owner re-asked.
            assert.equal(res.state, 'owner_checking', `${label}: stays owner_checking until the owner answers the term`);
            assert.equal(clientReply.trim(), '', `${label}: the client is NOT informed before the owner answers the term`);
            assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
              `${label}: the owner is re-asked about the visit term: ${res.replyText}`);
            assert.equal(rec!.answerType, 'price_same', `${label}: answerType price_same recorded`);
            const countSame = h.db.db.prepare('SELECT COUNT(*) AS c FROM price_changes WHERE eb = 78 AND chat_id = ?').get(chatId) as { c: number };
            assert.equal(countSame.c, 0, `${label}: no price change row is written for a same-price answer`);
            continue;
          }
          if (row.form === 'availability_term_price_yes') {
            assert.equal(res.state, 'time_confirm', `${label}: the confirmed term arms the client decision`);
            assert.equal(rec!.answerType, 'price_changed', `${label}: answerType price_changed recorded`);
            assert.match(clientReply, /Евидентен број 78 е достапен и возможна е посета во/u,
              `${label}: the client hears availability and term: ${clientReply.slice(0, 280)}`);
            assert.match(clientReply, /137\.700 евра/u, `${label}: the client hears agency 137,700`);
            assert.doesNotMatch(clientReply, /135[.,\s]?000/u, `${label}: clean 135,000 never reaches the client`);
            assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, `${label}: the price decision is pending`);
            assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[78], undefined,
              `${label}: no deferred notice is left when the term was confirmed`);
            const rowDb = h.db.db.prepare(
              `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
            ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
            assert.ok(rowDb, `${label}: a price_changes row is written`);
            assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported`);
            assert.equal(rowDb!.newPrice, 137700, `${label}: agency 137,700 stored`);
            assert.equal(rowDb!.pct, 2, `${label}: 2% recorded`);
            assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: control date stamped`);
            continue;
          }
          if (row.form === 'availability_term_price_no') {
            assert.equal(res.state, 'owner_checking', `${label}: negated term asks the owner for another term`);
            assert.equal(rec!.answerType, 'price_changed', `${label}: answerType price_changed recorded`);
            assert.match(clientReply, /137[.,]700 евра/u, `${label}: the client hears agency 137,700: ${clientReply.slice(0, 280)}`);
            assert.match(clientReply, /Сопственикот не е слободен/u, `${label}: the client hears the honest refusal: ${clientReply.slice(0, 300)}`);
            assert.doesNotMatch(clientReply, /достапен и возможна е посета/u, `${label}: no false confirmation on a negation`);
            assert.match(res.replyText ?? '', /(?:Кој термин|предлог|термин)/u,
              `${label}: the owner is asked for another term: ${res.replyText}`);
            assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, `${label}: the client price decision is armed`);
            continue;
          }
          // availability_term_price_counter: explicit counter hour + new price +
          // availability. The counter is stored/offered with the price change.
          assert.equal(res.state, 'time_confirm', `${label}: the counter arms the client term decision`);
          assert.equal(rec!.answerType, 'price_changed', `${label}: answerType price_changed recorded`);
          assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, `${label}: the client price decision is armed`);
          // The lexicon carries both «во 6» and «во 18:00» variants; both normalize to 18:00.
          assert.match(String(h.sessions.get(chatId)?.slots.ownerTime ?? ''), /(?:18:00|Во 6)/u, `${label}: the counter hour 18:00 recorded`);
          assert.match(clientReply, /137[.,]700 евра/u, `${label}: the client hears agency 137,700: ${clientReply.slice(0, 300)}`);
          assert.match(clientReply, /18:00/u, `${label}: the client hears the counter 18:00: ${clientReply.slice(0, 300)}`);
          assert.doesNotMatch(clientReply, /135[.,\s]?000/u, `${label}: clean 135,000 never reaches the client`);
          const rowDb = h.db.db.prepare(
            `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
          ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
          assert.ok(rowDb, `${label}: a price_changes row is written`);
          assert.equal(rowDb!.cleanNew, 135000, `${label}: clean 135,000 imported`);
          assert.equal(rowDb!.newPrice, 137700, `${label}: agency 137,700 stored`);
          assert.equal(rowDb!.pct, 2, `${label}: 2% recorded`);
          assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: control date stamped`);
          continue;
        }
        // Expected clean figure follows the variant's own stated amount: the
        // original 182000 loop, the 131000 stale-price rows, the reported
        // 174000 rows added with the «CENATA SEGA E 174000» class fix, and the
        // 180000 rows added from the [10:59] «AMA NE E TAA CENA . SEG SE
        // PRODAVA ZA 180000» capture.
        const compactVariant = row.variant.replace(/\s+/gu, '');
        const expectedClean = /131[.,]?000/u.test(compactVariant) ? 131000
          : /174[.,]?000/u.test(compactVariant) ? 174000
            : /180[.,]?000/u.test(compactVariant) ? 180000 : 182000;
        const expectedAgency = Math.round(expectedClean * 1.02);
        const cleanDigits = String(expectedClean);
        const cleanRegex = new RegExp(`${cleanDigits.slice(0, 3)}[.,]?${cleanDigits.slice(3)}`, 'u');
        // PRICE-ONLY FORMS (contract changed by the operator's 2026-12-29 rule):
        // the app/Hermes row is queued with control_date immediately, but the
        // client is NOT informed and the state stays owner_checking because the
        // owner never answered the visit term. Lina re-asks him about the term.
        assert.equal(res.state, 'owner_checking', `${label}: stays owner_checking until the owner answers the term`);
        assert.equal(clientReply.trim(), '', `${label}: the client is NOT informed before the owner answers the term`);
        assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
          `${label}: the owner is re-asked about the visit term: ${res.replyText}`);
        const rowDb = h.db.db.prepare(
          `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, old_price AS oldPrice, control_date AS controlDate
           FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
        ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; oldPrice: number; controlDate: string } | undefined;
        assert.ok(rowDb, `${label}: a price_changes row is recorded for the app/Hermes sync`);
        assert.equal(rowDb!.cleanNew, expectedClean, `${label}: new clean price ${expectedClean} imported`);
        assert.equal(rowDb!.newPrice, expectedAgency, `${label}: agency price = clean + 2% = ${expectedAgency} stored`);
        assert.equal(rowDb!.pct, 2, `${label}: the 2% agency percent is recorded`);
        assert.equal(rowDb!.oldPrice, 185000, `${label}: previous agency price recorded`);
        assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, `${label}: the last-control date is stamped`);
        assert.doesNotMatch(clientReply, cleanRegex, `${label}: the clean price never reaches the client`);
        const recRow = h.db.db.prepare(
          `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
        ).get(chatId) as { payload: string } | undefined;
        assert.ok(recRow, `${label}: the owner-check result is recorded`);
        const rec = JSON.parse(recRow!.payload) as { answerType?: string; price?: number; propertyId?: number; timestamp?: number };
        assert.equal(rec.answerType, 'price_changed', `${label}: answer type price_changed recorded`);
        assert.equal(rec.price, expectedClean, `${label}: new clean price recorded`);
        assert.equal(rec.propertyId, 78, `${label}: property ID recorded`);
        assert.ok(typeof rec.timestamp === 'number' && rec.timestamp > 0, `${label}: timestamp recorded`);
        const stored = h.sessions.get(chatId)!;
        assert.equal(stored.slots.priceChangePending ?? false, false, `${label}: no client price gate before the term answer`);
        assert.equal(stored.slots.ownerCleanConfirmed?.[78], expectedClean, `${label}: the clean figure is confirmed for EB 78`);
        assert.equal(stored.slots.ownerPriceNoticeAwaiting?.[78]?.clean, expectedClean,
          `${label}: the deferred price notice is stashed with the new clean price`);
        assert.equal(stored.slots.ownerPriceNoticeAwaiting?.[78]?.agency, expectedAgency,
          `${label}: the deferred price notice is stashed with the new agency price`);
        assert.equal(stored.slots.ownerPriceNoticeAwaiting?.[78]?.previousAgency, 185000,
          `${label}: the deferred price notice carries the previous agency price`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('owner-price-change reported replay: clean 182000 → agency 185640, price-only owner turn defers the client, owner term yes informs and books, no offers alternatives', async () => {
  const h = makeClassHandler('ct-owner-price-replay');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const chatA = 'ct-price-replay-a';
    const a = freshSession('test', chatA);
    seedOwnerAsk(a);
    h.sessions.set(a);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatA, 'TOA E STARA CENA. STANOT SE PRODAVA SEGA ZA 182000', { eb: 78 });
    // CONTRACT CHANGED (operator 2026-12-29 rule 2): the owner reported only
    // the price change and did NOT answer the visit term. The app row is
    // queued immediately; the client hears nothing; the owner is re-asked.
    assert.equal(res.state, 'owner_checking', 'a price-only owner turn stays on owner_checking');
    assert.equal(h.sent.join('\n').trim(), '', 'the client is NOT informed before the owner answers the term');
    assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
      `the owner is re-asked about the visit term: ${res.replyText}`);
    assert.ok(logs.some(l => /\[owner-price-change\]/u.test(l)
      && /new clean price 182,000/u.test(l) && /agency price 185,640/u.test(l)
      && /owner has NOT answered the visit term yet; client NOT informed/u.test(l)),
      `the owner price-change deferred log is written: ${logs.join('\n')}`);
    const rowA = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatA) as { cleanNew: number; newPrice: number; controlDate: string } | undefined;
    assert.ok(rowA, 'the app price row is queued immediately even before any visit outcome');
    assert.equal(rowA!.cleanNew, 182000);
    assert.equal(rowA!.newPrice, 185640);
    assert.match(rowA!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, 'the last-control date is stamped');
    // The owner then explicitly confirms the visit term -> client informed.
    h.sent.length = 0;
    const confirm = await h.handler.ownerMessage(chatA, 'DA, DOBAR E TERMINOT', { eb: 78 });
    assert.equal(confirm.state, 'time_confirm', 'the owner term confirmation relays the price and asks the client');
    const relayA = h.sent.join('\n');
    assert.match(relayA, /185[.,]640 евра/u, `client hears 185,640: ${relayA}`);
    assert.match(relayA, /185[.,]000 евра/u, `client hears the previous agency price: ${relayA}`);
    assert.match(relayA, /Сопственикот е слободен за посета на Евидентен број 78/u, `the term is relayed: ${relayA}`);
    assert.equal(h.sessions.get(chatA)?.slots.priceChangePending, true, 'the price decision is pending after the term answer');
    // YES → first-turn visit confirmed.
    h.sent.length = 0;
    await h.handler.handle('test', chatA, 'DA');
    const sA = h.sessions.get(chatA)!;
    assert.equal(sA.state, 'pending', 'yes books the visit');
    assert.match(h.sent.join('\n'), /Договорена посета на стан ЕБ 78/u, `the visit confirmation is served: ${h.sent.join('\n').slice(0, 240)}`);
    assert.equal(sA.slots.priceChangePending, undefined, 'the pending price flag is consumed by the booking');

    // NO → something else from the agency offer.
    const chatB = 'ct-price-replay-b';
    const b = freshSession('test', chatB);
    seedOwnerAsk(b);
    h.sessions.set(b);
    h.sent.length = 0;
    await h.handler.ownerMessage(chatB, 'TOA E STARA CENA. STANOT SE PRODAVA SEGA ZA 182000', { eb: 78 });
    assert.equal(h.sent.join('\n').trim(), '', 'price-only owner turn keeps the client silent');
    await h.handler.ownerMessage(chatB, 'DA, DOBAR E TERMINOT', { eb: 78 });
    assert.match(h.sent.join('\n'), /185[.,]640 евра/u, 'the client hears the price only after the owner confirms the term');
    h.sent.length = 0;
    await h.handler.handle('test', chatB, 'NE, NE SAKAM');
    const sB = h.sessions.get(chatB)!;
    assert.equal(sB.state, 'presentation', 'no returns to the offer');
    const answerB = h.sent.join('\n');
    assert.doesNotMatch(answerB, /Договорена посета/u, 'no visit is booked on a no');
    assert.match(answerB, /Евидентен број \d+/u, `alternatives from the agency list are offered: ${answerB.slice(0, 260)}`);
    assert.doesNotMatch(answerB, /Евидентен број 78\s/u, 'the repriced flat is not offered back as an alternative');

    // No client action at all before a test ends is fine; this test drives both paths.
    void seedPriceDecision;
  } finally {
    console.log = origLog;
  }
});

test('owner-price-change reported replay: «CENATA SEGA E 174000» imports clean 174000 → agency 177480', async () => {
  const h = makeClassHandler('ct-owner-price-174000');
  const chatId = 'ct-price-174000';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s);
  h.sessions.set(s);
  h.sent.length = 0;
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const res = await h.handler.ownerMessage(chatId, 'CENATA SEGA E 174000', { eb: 78 });
    assert.equal(res.state, 'owner_checking', 'price-only turn stays on the owner check');
    assert.equal(h.sent.join('\n').trim(), '', 'the client stays silent until the owner answers the term');
    assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
      `the owner is re-asked about the term: ${res.replyText}`);
    assert.doesNotMatch(res.replyText ?? '', /Не разбрав/u, 'not the fallback');
    const row = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { cleanNew: number; newPrice: number; pct: number } | undefined;
    assert.ok(row, 'a price_changes row is written for the arbitrary figure');
    assert.equal(row!.cleanNew, 174000, 'clean 174,000 imported');
    assert.equal(row!.newPrice, 177480, 'agency price = clean + 2% = 177,480');
    assert.equal(row!.pct, 2, 'the 2% agency percent is recorded');
    const recRow = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { payload: string } | undefined;
    const rec = recRow ? JSON.parse(recRow.payload) as { answerType?: string; price?: number } : undefined;
    assert.equal(rec?.answerType, 'price_changed', 'answerType price_changed recorded');
    assert.equal(rec?.price, 174000, 'the new clean price is recorded');
  } finally {
    console.log = origLog;
  }
});

test('owner-price-change reported replay: stale-price sentence with new figure 131000 and price-same answer', async () => {
  const h = makeClassHandler('ct-owner-price-replay-2');
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    const chatId = 'ct-price-capture-131';
    const s = freshSession('test', chatId);
    seedOwnerAsk(s);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, 'ZDRAVO TOA E STARA CENA . CENATA NA STANOT E SEGA 131000', { eb: 78 });
    // CONTRACT CHANGED (operator 2026-12-29 rule 2): this price-only sentence
    // does not answer the visit term, so the app row is queued while the client
    // stays silent and the owner is re-asked about the term.
    assert.equal(res.state, 'owner_checking', 'the price-only sentence stays on owner_checking');
    const clientReply = h.sent.join('\n');
    assert.equal(clientReply.trim(), '', 'the client is NOT informed before the owner answers the term');
    assert.match(res.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
      `the owner is re-asked about the visit term: ${res.replyText}`);
    const rowDb = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
    assert.ok(rowDb, 'a price_changes row is written');
    assert.equal(rowDb!.cleanNew, 131000, 'new clean price 131,000 imported');
    assert.equal(rowDb!.newPrice, 133620, 'agency price = clean + 2% = 133,620 stored');
    assert.equal(rowDb!.pct, 2, 'the 2% agency percent is recorded');
    assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, 'the control date is stamped');
    const recRow = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { payload: string } | undefined;
    const rec = recRow ? JSON.parse(recRow.payload) as { answerType?: string; price?: number; propertyId?: number; timestamp?: number } : undefined;
    assert.ok(rec, 'the answer is recorded');
    assert.equal(rec!.answerType, 'price_changed', 'answer type price_changed recorded');
    assert.equal(rec!.price, 131000, 'the new clean price is recorded');
    assert.equal(rec!.propertyId, 78, 'property ID recorded');
    assert.ok(typeof rec!.timestamp === 'number' && rec!.timestamp > 0, 'timestamp recorded');
    assert.ok(logs.some(l => /\[owner-price-change\]/u.test(l) && /131,000/u.test(l) && /133,620/u.test(l)),
      `the price-change counter is logged: ${logs.join('\n')}`);

    const chatSame = 'ct-price-same-replay';
    const b = freshSession('test', chatSame);
    seedOwnerAsk(b);
    h.sessions.set(b);
    h.sent.length = 0;
    const same = await h.handler.ownerMessage(chatSame, 'CENATA E ISTA', { eb: 78 });
    assert.equal(same.state, 'owner_checking', 'price same keeps the check open');
    assert.match(h.sent.join('\n'), /цената останува иста/iu, 'the client hears the price is the same');
    assert.match(h.sent.join('\n'), /посета/iu, 'the visit is asked');
    assert.doesNotMatch(same.replyText ?? '', /Не разбрав/u, 'not the fallback');
    const sameRow = h.db.db.prepare(
      `SELECT payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatSame) as { payload: string } | undefined;
    assert.equal((JSON.parse(sameRow!.payload) as { answerType?: string }).answerType, 'price_same',
      'answer type price_same recorded');
  } finally {
    console.log = origLog;
  }
});

function seedRoute66And69(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 66;
  s.slots.interestedPropertyId = 66;
  s.slots.currentBatch = [66, 69];
  s.slots.presentedIds = [66, 69];
  s.slots.visitTime = VISIT_TERM;
  s.slots.ownerAskTime = VISIT_TERM;
  s.slots.ownerAskCleanPrice = 134300;
}

test('[2026-12-29 capture] the owner clean-price follow-up binds EB 66 while EB 69 is open: 135000 imports clean 135000 -> agency 137700 + control_date; client silent until owner confirms the term', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-followup-66');
    const chatId = 'ct-price-followup-eb66';
    const s = freshSession('test', chatId);
    seedRoute66And69(s);
    h.sessions.set(s);
    // Both owners were asked; EB 69's check is the NEWEST on the bus (the
    // pane used to route the owner's next answer to it instead of EB 66).
    h.handler.events.insert('owner_check_requested', chatId, 66, { proposedTime: VISIT_TERM });
    h.handler.events.insert('owner_check_requested', chatId, 69, { proposedTime: VISIT_TERM });
    h.sent.length = 0;
    const first = await h.handler.ownerMessage(chatId, 'CENATA E PROMENETA', { eb: 66 });
    assert.equal(first.state, 'owner_checking', 'the generic price change keeps the owner check open');
    assert.match(first.replyText ?? '', /новата чиста цена за Евидентен број 66/iu,
      `the owner is asked for EB 66 clean price: ${first.replyText}`);
    const q = h.sessions.get(chatId)?.slots.ownerPendingQuestion;
    assert.ok(q && q.kind === 'clean_price' && q.eb === 66, 'the pending question is recorded for EB 66');
    assert.equal(q!.baselineClean, 134300, 'the asked clean baseline is kept on the record');
    assert.equal(h.handler.ownerLastAskedEb(chatId), 66,
      'the owner pane target is the flat with the pending question, not the newest bus check EB 69');
    h.sent.length = 0;
    const second = await h.handler.ownerMessage(chatId, '135000');
    assert.equal(second.state, 'owner_checking', 'the numeric follow-up is price-only: the owner still owes the visit term');
    const clientReply = h.sent.join('\n');
    assert.equal(clientReply.trim(), '', 'the client is NOT informed before the owner answers the term');
    assert.match(second.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
      `the owner is re-asked about EB 66 term: ${second.replyText}`);
    const rowDb = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, control_date AS controlDate FROM price_changes WHERE eb = 66 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; controlDate: string } | undefined;
    assert.ok(rowDb, 'an EB 66 price_changes row is written');
    assert.equal(rowDb!.cleanNew, 135000, 'clean 135,000 imported for EB 66');
    assert.equal(rowDb!.newPrice, 137700, 'agency 137,700 = clean + 2% stored');
    assert.equal(rowDb!.pct, 2, 'the 2% agency percent is recorded');
    assert.match(rowDb!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, 'the last-control date is stamped for EB 66');
    const eb69 = h.db.db.prepare(
      `SELECT COUNT(*) AS c FROM price_changes WHERE eb = 69 AND chat_id = ?`,
    ).get(chatId) as { c: number };
    assert.equal(eb69.c, 0, 'EB 69 is never touched by the EB 66 answer');
    const recRow = h.db.db.prepare(
      `SELECT eb, payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { eb: number; payload: string } | undefined;
    assert.ok(recRow, 'the owner_check_result record is written');
    assert.equal(recRow!.eb, 66, 'the result is filed against EB 66');
    const rec = JSON.parse(recRow!.payload) as { answerType?: string; price?: number; propertyId?: number };
    assert.equal(rec.answerType, 'price_changed', 'answerType price_changed recorded');
    assert.equal(rec.price, 135000, 'clean 135,000 recorded');
    assert.equal(rec.propertyId, 66, 'propertyId 66 recorded');
    const after = h.sessions.get(chatId)!;
    assert.equal(after.slots.ownerPendingQuestion, undefined, 'the pending question is cleared after the answer');
    assert.equal(after.slots.budget, undefined, 'the owner price never becomes the client budget');
    assert.equal(after.slots.priceChangePending ?? false, false, 'no client price gate before the term answer');
    assert.equal(after.slots.ownerPriceNoticeAwaiting?.[66]?.agency, 137700,
      'the deferred EB 66 price notice waits for the term answer');
    // The owner is re-asked about the term, so the EB 66 check stays open.
    assert.ok(h.handler.pendingOwnerEbs(chatId).includes(66), 'the EB 66 owner check stays open for the term answer');
    assert.ok(h.handler.pendingOwnerEbs(chatId).includes(69), 'the EB 69 check stays open');
    // Explicit owner confirmation of the EB 66 term -> client informed.
    h.sent.length = 0;
    const confirm = await h.handler.ownerMessage(chatId, 'DA', { eb: 66 });
    assert.equal(confirm.state, 'time_confirm', 'the owner term confirmation arms the EB 66 client decision');
    const relay = h.sent.join('\n');
    assert.match(relay, /137[.,]700 евра/u, `the client hears agency 137,700: ${relay.slice(0, 300)}`);
    assert.match(relay, /137[.,]000 евра/u, `the client hears the previous agency price: ${relay.slice(0, 300)}`);
    assert.match(relay, /Сопственикот е слободен за посета на Евидентен број 66/u, `the term is relayed: ${relay.slice(0, 300)}`);
    assert.doesNotMatch(relay, /135[.,\s]?000/u, 'clean 135,000 never reaches the client');
    assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, 'the EB 66 price decision is pending after the term answer');
    assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[66], undefined, 'the deferred notice is consumed');
    assert.equal(h.handler.pendingOwnerEbs(chatId).includes(66), false, 'the EB 66 bus check settles after the term answer');
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-29 capture 08:47] a repeated price-change sentence stays bound to the pending EB 66 question and never leaves EB 66', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-repeat-66');
    const chatId = 'ct-price-repeat-eb66';
    const s = freshSession('test', chatId);
    seedRoute66And69(s);
    h.sessions.set(s);
    h.handler.events.insert('owner_check_requested', chatId, 66, { proposedTime: VISIT_TERM });
    h.handler.events.insert('owner_check_requested', chatId, 69, { proposedTime: VISIT_TERM });
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'CENATA E PROMENETA', { eb: 66 });
    assert.equal(h.handler.ownerLastAskedEb(chatId), 66, 'pending question pins the pane target to EB 66');
    h.sent.length = 0;
    const repeat = await h.handler.ownerMessage(chatId, 'VI REKOV DEKA CENATA E PROMENETA');
    assert.match(repeat.replyText ?? '', /новата чиста цена за Евидентен број 66/iu,
      `the repeat asks EB 66 again for the clean price: ${repeat.replyText}`);
    assert.doesNotMatch(repeat.replyText ?? '', /Евидентен број 69/u, 'EB 69 is not asked');
    const eb66Rows = h.db.db.prepare(
      `SELECT COUNT(*) AS c FROM price_changes WHERE eb = 66 AND chat_id = ?`,
    ).get(chatId) as { c: number };
    const eb69Rows = h.db.db.prepare(
      `SELECT COUNT(*) AS c FROM price_changes WHERE eb = 69 AND chat_id = ?`,
    ).get(chatId) as { c: number };
    assert.equal(eb66Rows.c, 0, 'no price imported without a figure');
    assert.equal(eb69Rows.c, 0, 'EB 69 gets no price row');
    assert.equal(h.sessions.get(chatId)?.slots.ownerPendingQuestion?.eb, 66,
      'the pending question remains pinned to EB 66');
    assert.equal(h.sent.join('\n').trim(), '', 'the client gets no price relay without a figure');
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-29 capture] availability answer while the clean-price question is pending keeps EB 66 and the question, then 135000 completes', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-avail-66');
    const chatId = 'ct-price-followup-avail-66';
    const s = freshSession('test', chatId);
    seedRoute66And69(s);
    h.sessions.set(s);
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'CENATA E PROMENETA', { eb: 66 });
    assert.equal(h.handler.ownerLastAskedEb(chatId), 66, 'target pinned to EB 66');
    h.sent.length = 0;
    const avail = await h.handler.ownerMessage(chatId, 'сè уште е достапен');
    assert.match(h.sent.join('\n'), /Евидентен број 66 е сè уште достапен/u,
      `the client hears EB 66 is available: ${h.sent.join('\n').slice(0, 260)}`);
    assert.equal(h.sessions.get(chatId)?.slots.ownerPendingQuestion?.eb, 66,
      'the clean-price question stays pending after the availability answer');
    h.sent.length = 0;
    const done = await h.handler.ownerMessage(chatId, '135.000');
    // CONTRACT CHANGED (operator 2026-12-29 rule 2): the formatted number
    // completes the price follow-up (app row + control_date) but is price-only,
    // so the client stays silent until the owner answers the term.
    assert.equal(done.state, 'owner_checking', 'the formatted number is price-only; the term is still owed');
    assert.equal(h.sent.join('\n').trim(), '', 'the client is NOT informed before the owner answers the term');
    assert.match(done.replyText ?? '', /(?:Дали Ви одговара тој термин|Кој ден и час)/u,
      `the owner is re-asked about the term: ${done.replyText}`);
    assert.equal(h.sessions.get(chatId)?.slots.ownerPendingQuestion, undefined, 'the question is cleared');
    assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[66]?.agency, 137700, 'the deferred notice is stashed');
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-30 capture] owner re-asked after still-available price change quotes the new clean price 130000, not the old 127500', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-reask');
    const chatId = 'ct-price-reask-new-clean';
    const s = freshSession('test', chatId);
    seedOwnerAsk(s);
    s.slots.ownerCleanConfirmed = { 78: 127500 };
    h.sessions.set(s);
    const res = await h.handler.ownerMessage(chatId, 'VIDI STANOT GO IMAM USTE AMA SEGA CENATA MU E 130000', { eb: 78 });
    assert.equal(res.state, 'owner_checking', 'the owner turn leaves the term open');
    assert.match(res.replyText ?? '', /130[.,\s]?000/u, `the immediate ask quotes 130,000: ${res.replyText}`);
    assert.doesNotMatch(res.replyText ?? '', /127[.,\s]?500/u, `the immediate ask drops 127,500: ${res.replyText}`);
    const asks: Array<{ eb: number; ask: string }> = [];
    (h.handler as any).onOwnerAsk = (_c: string, eb: number, ask: string) => { asks.push({ eb, ask }); };
    const live = h.sessions.get(chatId)!;
    live.state = 'owner_checking';
    // A NEW proposed term: the identical-term guard would suppress a duplicate
    // ask for VISIT_TERM while the armed check is still pending. The re-ask
    // path must quote the NEW clean price, never the old confirmed 127500.
    void (h.handler as any).runOwnerCheck(live, 78, 'Понеделник, 04.01.2027 во 17:00', { firstAsk: true });
    await waitFor(() => asks.length > 0);
    assert.ok(asks.length > 0, 'the owner is asked again');
    const ask = asks[asks.length - 1]!.ask;
    assert.match(ask, /130[.,\s]?000/u, `the re-ask quotes the new clean price 130,000: ${ask}`);
    assert.doesNotMatch(ask, /127[.,\s]?500/u, `the re-ask never quotes the old clean 127,500: ${ask}`);
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-29 guard] a bare amount without a pending clean-price question is not a price change', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-guard');
    const chatId = 'ct-price-no-pending-form';
    const s = freshSession('test', chatId);
    seedRoute66And69(s);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, '135000', { eb: 66 });
    assert.notEqual(res.state, 'time_confirm', 'no pending question: a bare number never arms a price decision');
    const count = h.db.db.prepare(
      `SELECT COUNT(*) AS c FROM price_changes WHERE chat_id = ?`,
    ).get(chatId) as { c: number };
    assert.equal(count.c, 0, 'no price_changes row without a pending question');
    assert.doesNotMatch(h.sent.join('\n'), /137,700/u, 'the client gets no price correction');
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-29 route drop] a late clean-price answer after the route moved to visit_scheduling still applies to EB 66', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-late');
    const chatId = 'ct-price-followup-late-eb66';
    const s = freshSession('test', chatId);
    seedRoute66And69(s);
    h.sessions.set(s);
    await h.handler.ownerMessage(chatId, 'CENATA E PROMENETA', { eb: 66 });
    // The route expired while the clean-price question was pending (the live
    // [07:22] session state after the 30-minute timeout).
    const afterTimeout = h.sessions.get(chatId)!;
    afterTimeout.state = 'visit_scheduling';
    h.sessions.set(afterTimeout);
    h.sent.length = 0;
    const done = await h.handler.ownerMessage(chatId, '135000');
    // CONTRACT CHANGED (operator 2026-12-29 rule 2): the late numeric answer is
    // applied to the app (row + control_date) even after the route moved, but
    // the client stays silent until the owner answers the term.
    assert.equal(done.state, 'owner_checking', 'the late price-only answer is applied but the term is still owed');
    assert.equal(h.sent.join('\n').trim(), '', 'the client is NOT informed before the owner answers the term');
    const row = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice, control_date AS controlDate FROM price_changes WHERE eb = 66 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { cleanNew: number; newPrice: number; controlDate: string } | undefined;
    assert.ok(row, 'the price_changes row is written after the late answer');
    assert.equal(row!.cleanNew, 135000, 'clean 135,000 imported');
    assert.equal(row!.newPrice, 137700, 'agency 137,700 stored');
    assert.match(row!.controlDate, /^\d{4}-\d{2}-\d{2}$/u, 'the last-control date is stamped');
    assert.equal(h.sessions.get(chatId)?.slots.ownerPendingQuestion, undefined, 'the pending question is cleared');
    assert.equal(h.sessions.get(chatId)?.slots.ownerPriceNoticeAwaiting?.[66]?.agency, 137700, 'the deferred notice is stashed');
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-29 route expiry] a dropped stop clears its stale pending clean-price question and settles its bus request', async () => {
  const h = makeClassHandler('ct-owner-price-expire');
  const chatId = 'ct-price-followup-expire-66';
  const s = freshSession('test', chatId);
  seedRoute66And69(s);
  const old = Date.now() - 31 * 60_000;
  const plan: VisitPlanState = {
    dayMs: Date.now(), targetHour: 17, term: VISIT_TERM,
    stops: [
      { eb: 66, status: 'asked', askedHour: 17, askedAt: old },
      { eb: 69, status: 'asked', askedHour: 18, askedAt: Date.now() },
    ],
  };
  s.slots.visitPlan = plan;
  s.slots.ownerPendingQuestion = { kind: 'clean_price', eb: 66, askedAt: old, baselineClean: 134300 };
  h.sessions.set(s);
  h.handler.events.insert('owner_check_requested', chatId, 66, { proposedTime: VISIT_TERM });
  const watchdog = h.handler as unknown as {
    expireSilentStops: (p: VisitPlanState, session: ChatSession) => boolean;
  };
  assert.equal(watchdog.expireSilentStops(plan, s), true, 'the silent stop expires');
  assert.equal(plan.stops.find(st => st.eb === 66)?.status, 'dropped', 'EB 66 is dropped from the route');
  assert.equal(plan.stops.find(st => st.eb === 69)?.status, 'asked', 'EB 69 remains in the route');
  h.sessions.set(s);
  assert.equal(h.sessions.get(chatId)?.slots.ownerPendingQuestion, undefined,
    'the stale pending question is cleared with the dropped stop');
  assert.equal(h.handler.pendingOwnerEbs(chatId).includes(66), false,
    'the dropped stop no longer binds owner messages via its pending question or bus');
});

test('[2026-12-29 capture] combined owner counter + price 135000 summaries the route for [69,66]; DA books both visits at the new price', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-route-approve');
    const chatId = 'ct-price-route-approve';
    const s = freshSession('test', chatId);
    seedRouteTerms(s);
    h.sessions.set(s);
    h.handler.events.insert('owner_check_requested', chatId, 66, { proposedTime: ROUTE_TERM });
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'NE MOZAM VO 4 . MOZAM VO 5. I CENATA E SEA 135000 ZA STANOT', { eb: 66 });
    await waitFor(() => h.sessions.get(chatId)?.state === 'time_confirm' && h.sent.join('\n').includes('Посети по ред'));
    const summary = h.sent.join('\n');
    assert.match(summary, /16:00 — Евидентен број 69\n17:00 — Евидентен број 66/u, `the route summary is in visit order: ${summary.slice(0, 300)}`);
    assert.match(summary, /137,700 евра/u, 'the summary names the new agency price 137,700');
    assert.match(summary, /(?:откажете|одбиете)/u, 'the summary lets the client decline the visits');
    assert.equal(h.sessions.get(chatId)?.slots.priceChangePending, true, 'the price decision is pending');

    h.sent.length = 0;
    await h.handler.handle('test', chatId, 'DA');
    await waitFor(() => (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c >= 2);
    const rowsDb = h.db.db.prepare('SELECT property_id AS eb FROM appointments WHERE chat_id = ? ORDER BY id')
      .all(chatId) as Array<{ eb: number }>;
    assert.deepEqual(rowsDb.map(r => r.eb).sort((a, b) => a - b), [66, 69], `both visits are booked: ${JSON.stringify(rowsDb)}`);
    const live = h.sessions.get(chatId)!;
    assert.equal(live.slots.priceChangePending, undefined, 'the pending price flag is consumed by the booking');
    assert.match(h.sent.join('\n'), /Договорена посета/u, `the visit confirmation is served: ${h.sent.join('\n').slice(0, 240)}`);
  } finally {
    console.log = origLog;
  }
});

test('[2026-12-29 capture] declining the repriced route cancels the visits and offers alternatives that exclude the repriced EBs', async () => {
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const h = makeClassHandler('ct-owner-price-route-decline');
    const chatId = 'ct-price-route-decline';
    const s = freshSession('test', chatId);
    seedRouteTerms(s);
    h.sessions.set(s);
    h.handler.events.insert('owner_check_requested', chatId, 66, { proposedTime: ROUTE_TERM });
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'NE MOZAM VO 4 . MOZAM VO 5. I CENATA E SEA 135000 ZA STANOT', { eb: 66 });
    await waitFor(() => h.sessions.get(chatId)?.state === 'time_confirm' && h.sent.join('\n').includes('Посети по ред'));
    h.sent.length = 0;
    await h.handler.handle('test', chatId, 'NE, NE SAKAM');
    const live = h.sessions.get(chatId)!;
    const answer = h.sent.join('\n');
    assert.equal(live.state, 'presentation', 'a decline returns to the offer lane');
    assert.equal(live.slots.priceChangePending, undefined, 'the pending price flag is cleared');
    assert.equal(live.slots.visitPlan, undefined, 'the declined route is cancelled');
    assert.equal(live.slots.ownerPriceChanges?.[66]?.agency, 137700, 'the applied price change is kept on record');
    const count = h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number };
    assert.equal(count.c, 0, 'no visit is booked on a decline');
    assert.match(answer, /слични недвижности/u, `alternatives from the agency list are offered: ${answer.slice(0, 260)}`);
    assert.doesNotMatch(answer, /Евидентен број (?:66|69)(?!\d)/u, `the repriced route EBs are not offered back: ${answer.slice(0, 260)}`);
  } finally {
    console.log = origLog;
  }
});
