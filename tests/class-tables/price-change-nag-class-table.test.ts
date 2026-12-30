/**
 * CLASS — PRICE CHANGE NAG (the 2026-12-29 capture, client-1@s7djp EB 66).
 *
 * The owner corrected the clean price mid-exchange; the client pushed back with
 * «JAS GO VIDOV STANOT PO DRUGA CENA» and Lina answered as if the word «друга»
 * was an area («Моментално немам стан во друга во понудата»). Every price
 * complaint AFTER a relayed price change gets the operator's verbatim
 * owners-may-reprice disclaimer — old price quoted, two prices, why different,
 * ad shows another price, change complaint — in all scripts, languages and
 * generated typos. The nags also run AFTER the deferred-price path: the client
 * is not told anything until the owner answers the visit term, so the captured
 * sentence is replayed both after a pending correction and after an owner time
 * confirmation (priceChangePending armed).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import { PRICE_CHANGE_DISCLAIMER } from '../../src/pricing/cleanPrice';
import { detectPriceChangeComplaint, isFeeTraffic } from '../../src/llm/deterministic';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('price-change-nag'));
const VISIT_TERM = 'Петок, 01.01.2027 во 17:00';
const EXPECTED_DISCLAIMER =
  'Сопствениците го задржуваат правото на промена на цените на недвижностите без да ја известат агенцијата. Моменталната цена и достапност на недвижноста се проверува по непосреден интерес од клиент. Ви благодарам на разбирањето.';

function seedPricePending(s: ChatSession): void {
  s.state = 'time_confirm';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = VISIT_TERM;
  s.slots.ownerAskTime = VISIT_TERM;
  s.slots.ownerTime = VISIT_TERM;
  s.slots.priceChangePending = true;
}

test('price-change-nag copy is the operator wording verbatim', () => {
  assert.equal(PRICE_CHANGE_DISCLAIMER, EXPECTED_DISCLAIMER);
});

test('price-change-nag class table: every wording/script/typo gets the exact disclaimer and keeps the price decision open', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-price-nag');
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
        const chatId = `ct-price-nag-${++seq}`;
        const s = freshSession('test', chatId);
        seedPricePending(s);
        h.sessions.set(s);
        h.sent.length = 0;
        await h.handler.handle('test', chatId, row.variant);
        const reply = h.sent.join('\n').trim();
        assert.equal(reply, PRICE_CHANGE_DISCLAIMER, `${label}: the exact owners-may-reprice disclaimer: ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, /Моментално немам стан во друга/u, `${label}: never answered as an area miss`);
        const live = h.sessions.get(chatId)!;
        assert.equal(live.state, 'time_confirm', `${label}: state stays time_confirm`);
        assert.equal(live.slots.priceChangePending, true, `${label}: the price decision stays pending`);
        assert.equal(live.slots.interestedPropertyId, 78, `${label}: the flat stays bound`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('[2026-12-29 capture] client complaint with the representative wordings gets the disclaimer and never the area miss', async () => {
  const h = makeClassHandler('ct-price-nag-replay');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const cases = [
      'JAS GO VIDOV STANOT PO DRUGA CENA',
      'PA KAJ VAS E PO CENA OD 134300',
      'PA KAJ VAS E PO CENA OD 119500',
      'KAKO MOZE DA GO PRODAVATE PO EDNA CENA I SEGA ODEDNAS PO DRUGA',
      'KAKO DO VCERA BESE PO DRUGA CENA',
      'KAKO NA OGLASIVE E PO DRUGA CENA',
      'НА ОГЛАС Е ДРУГА ЦЕНА',
      'ZOSTO RAZLICNA CENA ?',
      'NE GO VIDOV JAS PO TAA CENA',
      'ЗОШТО РАЗЛИЧНА ЦЕНА ?',
      'НЕ ГО ВИДОВ ЈАС ПО ТАА ЦЕНА',
    ];
    for (const [i, variant] of cases.entries()) {
      const chatId = `ct-price-nag-replay-${i + 1}`;
      const s = freshSession('test', chatId);
      seedPricePending(s);
      h.sessions.set(s);
      h.sent.length = 0;
      await h.handler.handle('test', chatId, variant);
      assert.equal(h.sent.join('\n').trim(), PRICE_CHANGE_DISCLAIMER, `${variant}: exact disclaimer`);
      assert.equal(h.sessions.get(chatId)!.state, 'time_confirm', `${variant}: not demoted to presentation`);
      assert.equal(h.sessions.get(chatId)!.slots.priceChangePending, true, `${variant}: decision still open`);
    }
    // The arbitrary old-price figure is extracted from the class grammar.
    assert.equal(detectPriceChangeComplaint('PA KAJ VAS E PO CENA OD 134300'), true);
    assert.equal(detectPriceChangeComplaint('KAKO NA OGLASIVE E PO DRUGA CENA'), true);
    // The product-price sentence with «може»/«продавате» is NOT fee traffic —
    // the fee stems are word-start anchored (a prefix stem inside «продавате»
    // used to burn the fee ladder and book the visit).
    assert.equal(isFeeTraffic('KAKO MOZE DA GO PRODAVATE PO EDNA CENA I SEGA ODEDNAS PO DRUGA'), false);
    assert.equal(isFeeTraffic('како може да го продавате по една цена и сега одеднаш по друга'), false);
    assert.equal(isFeeTraffic('NE MOZAM DA PLATAM ZA POSETA'), true, 'real fee refusal stays fee traffic');
    // A plain price question is not a nag.
    assert.equal(detectPriceChangeComplaint('KOLKU E CENATA?'), false);
    // The 2026-12-30 capture: adjective-before-noun why-different and the
    // negated-see at that price are both class forms, with unseen paraphrases
    // carried by the structural fallback.
    const { parsePriceChangeNagClass } = await import('../../src/llm/v1Classes');
    assert.equal(parsePriceChangeNagClass('ZOSTO RAZLICNA CENA ?')?.form, 'why_different');
    assert.equal(parsePriceChangeNagClass('NE GO VIDOV JAS PO TAA CENA')?.form, 'saw_other_price');
    assert.equal(parsePriceChangeNagClass('ЗОШТО РАЗЛИЧНА ЦЕНА ?')?.form, 'why_different');
    assert.equal(parsePriceChangeNagClass('НЕ ГО ВИДОВ ЈАС ПО ТАА ЦЕНА')?.form, 'saw_other_price');
    assert.equal(parsePriceChangeNagClass('ZOSTO E RAZLICNA CENATA ?')?.form, 'why_different');
    assert.equal(parsePriceChangeNagClass('NE GO VIDOV STANOT PO TAA CENA')?.form, 'saw_other_price');
    assert.equal(parsePriceChangeNagClass('why is the price different?')?.form, 'why_different');
    assert.equal(parsePriceChangeNagClass('I did not see it at that price')?.form, 'saw_other_price');
  } finally {
    console.log = origLog;
  }
});

test('price-change-nag does not fire without a pending price change or on fee traffic', async () => {
  const h = makeClassHandler('ct-price-nag-guard');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    // No pending price correction: the disclaimer lane stays closed.
    const chatA = 'ct-price-nag-no-pending';
    const a = freshSession('test', chatA);
    seedPricePending(a);
    a.slots.priceChangePending = undefined;
    h.sessions.set(a);
    h.sent.length = 0;
    await h.handler.handle('test', chatA, 'JAS GO VIDOV STANOT PO DRUGA CENA');
    assert.notEqual(h.sent.join('\n').trim(), PRICE_CHANGE_DISCLAIMER,
      'without priceChangePending the price-change disclaimer is not served');

    // Fee traffic keeps its own lanes (the fee is not a product-price nag).
    const chatB = 'ct-price-nag-fee';
    const b = freshSession('test', chatB);
    seedPricePending(b);
    b.slots.feeDisclosed = true;
    h.sessions.set(b);
    h.sent.length = 0;
    await h.handler.handle('test', chatB, 'PARI ZA POSETA ZEMATE ? KAKO MOZE DA NAPLATUVATE TAKSA ZA POSETA');
    assert.notEqual(h.sent.join('\n').trim(), PRICE_CHANGE_DISCLAIMER,
      'fee traffic never receives the price-change disclaimer');
  } finally {
    console.log = origLog;
  }
});
