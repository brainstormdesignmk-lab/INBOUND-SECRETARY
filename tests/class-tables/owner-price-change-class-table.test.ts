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
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-price-change'));
const VISIT_TERM = 'Петок, 01.01.2027 во 17:00';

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
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const clientReply = h.sent.join('\n');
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
          continue;
        }
        assert.equal(res.state, 'time_confirm', `${label}: the client's visit decision is armed`);
        assert.match(clientReply, /Евидентен број 78 е достапен и возможна е посета во/u,
          `${label}: the client is told the flat is available and the visit is possible: ${clientReply.slice(0, 260)}`);
        assert.match(clientReply, /Петок, 01\.01\.2027 во 17:00/u, `${label}: the proposed visit term is named`);
        assert.match(clientReply, /Морам да ве информирам дека сопственикот има корекција на цената која сега изнесува 185,640 евра\./u,
          `${label}: the client is told the agency price 185,640: ${clientReply.slice(0, 260)}`);
        assert.match(clientReply, /Дали сте сеуште заинтересирани за посета\?/u, `${label}: the visit is offered`);
        assert.doesNotMatch(clientReply, /182[.,]?000/u, `${label}: the clean price never reaches the client`);
        const rowDb = h.db.db.prepare(
          `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct, old_price AS oldPrice
           FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
        ).get(chatId) as { cleanNew: number; newPrice: number; pct: number; oldPrice: number } | undefined;
        assert.ok(rowDb, `${label}: a price_changes row is recorded for the app/Hermes sync`);
        assert.equal(rowDb!.cleanNew, 182000, `${label}: new clean price 182,000 imported`);
        assert.equal(rowDb!.newPrice, 185640, `${label}: agency price = clean + 2% = 185,640 stored`);
        assert.equal(rowDb!.pct, 2, `${label}: the 2% agency percent is recorded`);
        const stored = h.sessions.get(chatId)!;
        assert.equal(stored.slots.priceChangePending, true, `${label}: the client decision is pending`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('owner-price-change reported replay: clean 182000 → agency 185640, client informed, yes books and no offers alternatives', async () => {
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
    assert.equal(res.state, 'time_confirm', 'the price change arms the client decision');
    assert.ok(logs.some(l => /\[owner-price-change\]/u.test(l)
      && /owner price change caught: the new clean price 182,000; the agency price 185,640 \(clean \+ 2%\); the client informed; the visit offered/u.test(l)),
      `the owner price-change counter is logged: ${logs.join('\n')}`);
    assert.match(h.sent.at(-1) ?? '', /185,640 евра/u, 'client hears 185,640');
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
