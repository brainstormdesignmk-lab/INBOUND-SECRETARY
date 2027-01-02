/**
 * CLASS — OWNER PRICE CHANGE IN A MULTI-MESSAGE TUI WINDOW (live [20:08] capture).
 *
 * The owner typed two lines inside the TUI typing window:
 *   [20:08] «ЦЕНАТА Е ПРОМЕНЕТА . ГО НАМАЛИВ НА 180 000»
 *   [20:09] «АКО САКАТЕ НАКАЈ 7 ПОСЕТА»
 * The pane kept only the LAST parsed verdict (counter 19:00), so the price drop
 * never reached price_changes, never reached the client, and the final route
 * plan at 20:15 never mentioned the correction. The class contract:
 *   • a generic price-changed phrase that states a figure is the
 *     new_price_stated form (the figure is not dropped into a generic form);
 *   • the owner typing window merges independent facts (price + term) instead
 *     of discarding the earlier sentence;
 *   • the handler imports clean 180,000 -> agency 183,600 and the route summary
 *     names the new and previous agency price.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession } from '../src/fsm/session';
import type { Property } from '../src/data/properties';
import { detectOwnerVerdict } from '../src/llm/deterministic';
import { parseOwnerPriceChangeClass } from '../src/llm/v1Classes';
import { mergeOwnerWindowVerdict } from '../src/backoffice/ownerAgent';
import { makeClassHandler } from './class-table-harness';
import { buildChainAsk } from '../src/visits/messages';

async function waitFor(pred: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!pred() && Date.now() - start < ms) await new Promise(r => setTimeout(r, 10));
}

const ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Капиштец', price: 185000, cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy' } as Property,
  { eb: 66, id: 66, location: 'Центар', price: 137000, cleanPrice: 134300, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
];

test('price-change parser class table: any stated figure is new_price_stated, an amount-less phrase stays generic', () => {
  const rows: Array<{ text: string; form: string; amount?: number }> = [
    { text: 'ЦЕНАТА Е ПРОМЕНЕТА . ГО НАМАЛИВ НА 180 000', form: 'new_price_stated', amount: 180000 },
    { text: 'ЦЕНАТА Е ПРОМЕНЕТА . ЈА НАМАЛИВ НА 179 500', form: 'new_price_stated', amount: 179500 },
    { text: 'CENA E PROMENETA . GO NAMALIV NA 180000', form: 'new_price_stated', amount: 180000 },
    { text: 'цената е сменета на 181.000', form: 'new_price_stated', amount: 181000 },
    { text: 'ЦЕНАТА Е ПРОМЕНЕТА', form: 'price_changed_generic' },
  ];
  for (const row of rows) {
    const hit = parseOwnerPriceChangeClass(row.text);
    assert.ok(hit, `${row.text}: parsed`);
    assert.equal(hit!.form, row.form, `${row.text}: form ${hit!.form}`);
    assert.equal(hit!.amount, row.amount, `${row.text}: amount ${hit!.amount}`);
  }
});

test('owner typing-window merge: price and term facts from separate lines survive together', () => {
  const proposed = 'Вторник, 05.01.2027 во 20:00';
  const price = detectOwnerVerdict('ЦЕНАТА Е ПРОМЕНЕТА . ГО НАМАЛИВ НА 180 000', proposed, { classAnswers: true })!;
  const counter = detectOwnerVerdict('АКО САКАТЕ НАКАЈ 7 ПОСЕТА', proposed, { classAnswers: true })!;
  assert.ok(price && counter, `both lines parse: ${JSON.stringify({ price, counter })}`);
  const merged = mergeOwnerWindowVerdict(price, counter);
  assert.equal(merged.answerType, 'price_changed', `price fact survives: ${JSON.stringify(merged)}`);
  assert.equal(merged.price, 180000, `clean 180,000 survives: ${JSON.stringify(merged)}`);
  assert.equal(merged.status, 'counter', `term answer survives: ${JSON.stringify(merged)}`);
  assert.ok(merged.ownerTime, `counter hour survives: ${JSON.stringify(merged)}`);
  assert.equal(merged.answerForm, 'price_change_with_term', `combined form: ${JSON.stringify(merged)}`);
  // Reverse order: a counter line followed by the price line keeps both.
  const reverse = mergeOwnerWindowVerdict(counter, price);
  assert.equal(reverse.price, 180000, `reverse keeps the price: ${JSON.stringify(reverse)}`);
  assert.equal(reverse.status, 'counter', `reverse keeps the counter: ${JSON.stringify(reverse)}`);
  assert.ok(reverse.ownerTime, `reverse keeps the hour: ${JSON.stringify(reverse)}`);
  // A newer price supersedes an older price.
  const newer = detectOwnerVerdict('ЦЕНАТА Е СЕГА 175000', proposed, { classAnswers: true })!;
  const superseded = mergeOwnerWindowVerdict(price, newer);
  assert.equal(superseded.price, 175000, `latest price wins: ${JSON.stringify(superseded)}`);
});

test('reported replay: merged window price + counter reach the app and the final route summary names 183,600 vs 185,000', async () => {
  const h = makeClassHandler('owner-price-burst', ROWS);
  const chatId = 'owner-price-burst';
  const s = freshSession('test', chatId);
  const term = 'Петок, 01.01.2027 во 20:00';
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [66, 78];
  s.slots.presentedIds = [66, 78];
  s.slots.visitEbs = [66, 78];
  s.slots.visitWanted = true;
  s.slots.visitDayAsked = true;
  s.slots.visitDayChoice = 'same';
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.visitTime = term;
  s.slots.ownerAskTime = term;
  // EB 66 is already confirmed at 19:00; EB 78 is being asked 20:00 (the
  // emitted route's connecting slot). His two lines inside the typing window
  // are the price drop (clean 180,000 -> agency 183,600 vs the feed's 185,000)
  // and the visit line accepting 20:00. The route solves 19:00 EB 66 + 20:00
  // EB 78 (the captured at [20:15] plan) and the final summary must carry the
  // price note.
  s.slots.visitPlan = {
    dayMs: new Date(2027, 0, 1).getTime(),
    targetHour: 18,
    term,
    roundAt: Date.now() - 60_000,
    stops: [
      // Both owners have spent the per-owner question budget (the captured
      // round had already asked EB 66 once and EB 78 twice); the solver now
      // settles the route at 19:00 + 20:00 (one hour later, as disclosed)
      // instead of opening another round.
      { eb: 66, status: 'ok', askedHour: 19, hours: [19], asks: 3 },
      { eb: 78, status: 'asked', askedHour: 20, askedHours: [20], asks: 3, counteredTerm: 'Петок, 01.01.2027 во 19:00' },
    ],
  };
  h.sessions.set(s);
  h.sent.length = 0;

  const price = detectOwnerVerdict('ЦЕНАТА Е ПРОМЕНЕТА . ГО НАМАЛИВ НА 180 000', term, { classAnswers: true })!;
  const visitLine = detectOwnerVerdict('АКО САКАТЕ НАКАЈ 8 ПОСЕТА', term, { classAnswers: true })!;
  const merged = mergeOwnerWindowVerdict(price, visitLine);
  assert.equal(h.handler.ownerFollowup(chatId, 78, merged), true, 'the merged verdict is accepted');
  await waitFor(() => h.sent.join('\n').includes('Посети по ред') || h.sessions.get(chatId)?.state === 'time_confirm');
  await waitFor(() => h.db.db.prepare('SELECT COUNT(*) AS c FROM price_changes WHERE chat_id = ?').get(chatId)!.c > 0 || false);
  const live = h.sessions.get(chatId)!;
  const clientReply = h.sent.join('\n');
  const row = h.db.db.prepare(
    `SELECT clean_new AS cleanNew, new_price AS newPrice, old_price AS oldPrice, agency_percent AS pct
     FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
  ).get(chatId) as { cleanNew: number; newPrice: number; oldPrice: number; pct: number } | undefined;
  assert.ok(row, `price_changes row written: ${clientReply.slice(0, 300)}`);
  assert.equal(row!.cleanNew, 180000, 'clean 180,000 imported');
  assert.equal(row!.newPrice, 183600, 'agency clean + 2% = 183,600 stored');
  assert.equal(row!.oldPrice, 185000, 'previous agency price recorded');
  assert.equal(row!.pct, 2, 'agency percent recorded');
  assert.equal(live.slots.ownerPriceChanges?.[78]?.agency, 183600, 'route summary price record holds agency 183,600');
  assert.match(clientReply, /Нова агенциска цена за Евидентен број 78: 183,600 евра/u,
    `the final route summary names the new agency price: ${clientReply.slice(0, 600)}`);
  assert.match(clientReply, /претходно 185,000 евра/u,
    `the final route summary names the previous agency price: ${clientReply.slice(0, 600)}`);
  assert.match(clientReply, /19:00 — Евидентен број 66/u, `the route keeps EB 66 at 19:00: ${clientReply.slice(0, 600)}`);
  assert.match(clientReply, /20:00 — Евидентен број 78/u, `the route keeps EB 78 at 20:00: ${clientReply.slice(0, 600)}`);
  assert.doesNotMatch(clientReply, /180[.,\s]?000 евра/u, `clean 180,000 never reaches the client: ${clientReply.slice(0, 500)}`);

  // The route-summary builder itself carries the price note for every form.
  const ask = buildChainAsk([{ eb: 78, hour: 20 }], { priceChanges: [{ eb: 78, agency: 183600, previousAgency: 185000 }] });
  assert.match(ask, /183,600 евра/u, ask);
  assert.match(ask, /185,000 евра/u, ask);
  await waitFor(() => live.state === 'time_confirm' || clientReply.length > 0);
});
