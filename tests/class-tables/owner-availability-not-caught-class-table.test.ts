/**
 * CLASS — OWNER AVAILABILITY NOT CAUGHT (the 09:35–09:37 capture).
 *
 * The owner answered «USTE NE SUM GO PRODAL» / «USTE GO IMAM» / «PRODADENO».
 * The availability answer must be recorded in the owner-check record, the
 * client informed (available + price + visit ask; sold + alternatives), and the
 * legacy availability-only ack («DOSTAPNA E DA») must keep its pinned silence.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-owner-availability-not-caught-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-availability-not-caught'));
const VISIT_TERM = 'Четврток, 31.12.2026 во 18:00';

const ROWS4: Property[] = [
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640, cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', features: ['лифт'] } as Property,
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 156000, bedrooms: 2, sqm: 64, size: '64 м²', service: 'buy', features: ['паркинг'] } as Property,
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
];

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

interface CheckRecord { eb: number | null; payload: string }

function ownerRecord(h: ReturnType<typeof makeClassHandler>, chatId: string): { availability?: string; answerType?: string; propertyId?: number; timestamp?: number } | undefined {
  const row = h.db.db.prepare(
    `SELECT eb, payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
  ).get(chatId) as CheckRecord | undefined;
  if (!row) return undefined;
  try {
    const p = JSON.parse(row.payload) as { availability?: string; answerType?: string; propertyId?: number; timestamp?: number };
    return { ...p, propertyId: p.propertyId ?? row.eb ?? undefined };
  } catch { return undefined; }
}

test('owner-availability-not-caught class table: available is registered + client informed, sold is registered + alternatives offered', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-avail', ROWS4);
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
        const chatId = `ct-avail-${++seq}`;
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const reply = h.sent.join('\n');
        const rec = ownerRecord(h, chatId);
        assert.ok(rec, `${label}: the owner-check record has the availability answer`);
        assert.equal(rec!.propertyId, 78, `${label}: the record carries property ID 78`);
        assert.ok(typeof rec!.timestamp === 'number' && rec!.timestamp > 0, `${label}: the record carries a timestamp`);
        assert.equal(rec!.answerType, rec!.availability, `${label}: the record carries the answer type`);
        const stored = h.sessions.get(chatId)!;
        if (row.form === 'still_available') {
          assert.equal(rec!.availability, 'available', `${label}: availability recorded as available`);
          assert.match(reply, /Евидентен број 78/u, `${label}: the client is told EB 78: ${reply.slice(0, 260)}`);
          assert.match(reply, /достап/iu, `${label}: the client is told it is available: ${reply.slice(0, 260)}`);
          assert.match(reply, /185[.,]640/u, `${label}: the client is told the agency price 185,640: ${reply.slice(0, 260)}`);
          assert.match(reply, /посета/iu, `${label}: the client is offered the visit: ${reply.slice(0, 260)}`);
          assert.equal(stored.state, 'owner_checking', `${label}: the term is still open with the owner`);
        } else {
          assert.ok(rec!.availability === 'sold' || rec!.availability === 'not_available',
            `${label}: availability recorded as sold/not_available (got ${rec!.availability})`);
          assert.match(reply, /За жал, недвижноста со Евидентен број 78/u,
            `${label}: the client is told the flat is not available: ${reply.slice(0, 260)}`);
          assert.match(reply, /Дали би сакале да Ви понудам нешто друго со слични карактеристики\?/u,
            `${label}: alternatives outside the agency offer are offered: ${reply.slice(0, 260)}`);
          assert.equal(stored.state, 'presentation', `${label}: the alternatives offer is armed`);
          assert.equal(stored.slots.goneAlternativesEb, 78, `${label}: the gone-alternatives lane is armed for EB 78`);
          if (/^(?:prodadeno|prodaden|prodadena|продадено|продаден|продадена|sold|it is sold)$/iu.test(row.variant.trim())) {
            assert.equal(rec!.availability, 'sold', `${label}: an explicit sold answer is recorded as sold`);
          }
        }
        assert.ok(res.state, `${label}: the owner turn reports a state`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('owner-availability-not-caught reported replays: USTE NE SUM GO PRODAL / USTE GO IMAM / PRODADENO', async () => {
  const h = makeClassHandler('ct-owner-avail-replay', ROWS4);
  const logs: string[] = [];
  let seq = 0;
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')); };
  try {
    // The 17:14 capture (EB 66): «USTE GO IMAM STANOT» is the bare still-have
    // plus the property noun; the earlier fixes only added the bare phrase and
    // a plural observed row, so the object token fell through to «Не разбрав».
    for (const message of ['USTE NE SUM GO PRODAL', 'USTE GO IMAM', 'USTE GO IMAM STANOT', 'уште го имам станот']) {
      const chatId = `ct-avail-r-${++seq}`;
      const s = freshSession('test', chatId);
      seedOwnerAsk(s);
      h.sessions.set(s);
      h.sent.length = 0;
      logs.length = 0;
      await h.handler.ownerMessage(chatId, message, { eb: 78 });
      assert.equal(ownerRecord(h, chatId)?.availability, 'available', `${message}: availability recorded`);
      assert.match(h.sent.join('\n'), /185,640/u, `${message}: client hears the price 185,640`);
      assert.ok(logs.some(l => /\[owner-availability\]/u.test(l)
        && /owner availability caught: EB 78 available; the client informed; the visit offered/u.test(l)),
        `${message}: the availability counter is logged: ${logs.join('\n')}`);
    }
    const chatSold = 'ct-avail-r-sold';
    const sold = freshSession('test', chatSold);
    seedOwnerAsk(sold);
    h.sessions.set(sold);
    h.sent.length = 0;
    logs.length = 0;
    await h.handler.ownerMessage(chatSold, 'PRODADENO', { eb: 78 });
    assert.match(h.sent.join('\n'), /е продадена/u, 'the client is told EB 78 is sold');
    assert.match(h.sent.join('\n'), /што друго|нешто друго/u, 'the client is offered alternatives');
    assert.equal(ownerRecord(h, chatSold)?.availability, 'sold', 'the owner-check record says sold');
    assert.ok(logs.some(l => /\[owner-availability\]/u.test(l) && /EB 78 sold/u.test(l)),
      `the sold counter is logged: ${logs.join('\n')}`);
    // The 23:09 capture: «ISTE GO IMAME STANOT» (same flat still ours) and
    // «GO NEMAME» must be recorded and relayed, never «Не разбрав».
    const chatSame = 'ct-avail-r-same';
    const same = freshSession('test', chatSame);
    seedOwnerAsk(same);
    h.sessions.set(same);
    h.sent.length = 0;
    logs.length = 0;
    await h.handler.ownerMessage(chatSame, 'ISTE GO IMAME STANOT', { eb: 78 });
    assert.equal(ownerRecord(h, chatSame)?.availability, 'available', 'ISTE GO IMAME STANOT is recorded available');
    assert.match(h.sent.join('\n'), /достап/iu, 'the client is told EB 78 is still available');
    assert.match(h.sent.join('\n'), /посета/iu, 'the client is offered the visit');
    const chatGone = 'ct-avail-r-gone';
    const gone = freshSession('test', chatGone);
    seedOwnerAsk(gone);
    h.sessions.set(gone);
    h.sent.length = 0;
    await h.handler.ownerMessage(chatGone, 'GO NEMAME', { eb: 78 });
    assert.equal(ownerRecord(h, chatGone)?.availability, 'not_available', 'GO NEMAME is recorded not available');
    assert.match(h.sent.join('\n'), /За жал, недвижноста со Евидентен број 78/u,
      'the client is told EB 78 is no longer available');
  } finally {
    console.log = origLog;
  }
});
