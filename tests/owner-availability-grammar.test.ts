/**
 * CLASS — OWNER AVAILABILITY GRAMMAR (the 17:14 capture, EB 66).
 *
 * «USTE GO IMAM STANOT» fell through to «Не разбрав» because the class matched
 * only whole fixed phrases: the bare «уште го имам» had no object slot, and
 * the only object-bearing row was the plural observed phrase «исте го имаме
 * станот». These rows are the PRODUCTIVE grammar — property noun, clitic,
 * word order, voice, script and negation — including nouns that were never in
 * the lexicon, plus the sibling availability-and-time and price-change lanes.
 * The class-table test in tests/class-tables covers the generated typo table;
 * this file pins the grammar itself so the next phrasing is not a new list row.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../src/fsm/session';
import type { Property } from '../src/data/properties';
import { makeClassHandler } from './class-table-harness';
import { detectOwnerVerdict, ownerAvailabilitySignal } from '../src/llm/deterministic';

const VISIT_TERM = 'Четврток, 31.12.2026 во 18:00';
const VISIT_TERM_19 = 'Четврток, 31.12.2026 во 19:00';

const ROWS4: Property[] = [
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640, cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', features: ['лифт'] } as Property,
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 156000, bedrooms: 2, sqm: 64, size: '64 м²', service: 'buy', features: ['паркинг'] } as Property,
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
];

function seedOwnerAsk(s: ChatSession, term: string = VISIT_TERM): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = term;
  s.slots.ownerAskTime = term;
}

interface CheckRecord { eb: number | null; payload: string }

function ownerRecord(h: ReturnType<typeof makeClassHandler>, chatId: string): { availability?: string; answerType?: string; status?: string; ownerTime?: string | null; propertyId?: number } | undefined {
  const row = h.db.db.prepare(
    `SELECT eb, payload FROM events WHERE chat_id = ? AND type = 'owner_check_result' ORDER BY id DESC LIMIT 1`,
  ).get(chatId) as CheckRecord | undefined;
  if (!row) return undefined;
  try {
    const p = JSON.parse(row.payload) as { availability?: string; answerType?: string; status?: string; ownerTime?: string | null; propertyId?: number };
    return { ...p, propertyId: p.propertyId ?? row.eb ?? undefined };
  } catch { return undefined; }
}

const AVAILABLE: string[] = [
  // reported 17:14 capture and bare variants with the object token
  'USTE GO IMAM STANOT',
  'уште го имам станот',
  'станот уште го имам',
  'го имам станот уште',
  'сè уште го имам станот',
  'се уште го имам станот',
  // feminine object + clitic
  'уште ја имам куќата',
  'куќата сè уште ја имам',
  // adjective predicate before/after the object
  'уште е достапен станот',
  'станот е уште достапен',
  'станот е сè уште достапен',
  // negated sold is still available (never sold)
  'уште не сум го продал станот',
  'станот уште не е продаден',
  'уште не е продаден станот',
  // property nouns not in the class lexicon (grammar must not need a row)
  'уште го имам апартманот',
  'апартманот уште го имам',
  'уште ја имаме недвижноста',
  'недвижноста ја имаме уште',
  'уште го имаме просторот',
  'имотот уште го имам',
  'плацот уште го имам',
  'објектот уште го имам',
  // Latin (ambiguous transliteration) and order variants
  'uste go imam apartmanot',
  'apartmanot uste go imam',
  'uste e dostapen prostorot',
  'prostorot e uste dostapen',
  'uste ne sum go prodal stanot',
  'stanot uste ne e prodaden',
  'se uste go imam stanot',
  'go imam stanot uste',
  // English unseen objects
  'i still have the apartment',
  'i still have the house',
  'the apartment is still available',
  'the property is still available',
  'we still own the house',
  'it is not sold yet',
];

const GONE: Array<{ message: string; availability: 'sold' | 'not_available' }> = [
  // negative possession
  { message: 'го немаме станот', availability: 'not_available' },
  { message: 'станот го немаме', availability: 'not_available' },
  { message: 'станот веќе го немаме', availability: 'not_available' },
  { message: 'ја немаме куќата', availability: 'not_available' },
  { message: 'куќата ја немаме', availability: 'not_available' },
  // active / passive sold
  { message: 'веќе го продадов станот', availability: 'sold' },
  { message: 'го продадов станот', availability: 'sold' },
  { message: 'станот го продадов', availability: 'sold' },
  { message: 'продаден е станот', availability: 'sold' },
  { message: 'станот е продаден', availability: 'sold' },
  { message: 'веќе е продаден станот', availability: 'sold' },
  // unavailable / rented / reserved
  { message: 'станот не е достапен', availability: 'not_available' },
  { message: 'не е достапен станот', availability: 'not_available' },
  { message: 'станот веќе не е достапен', availability: 'not_available' },
  { message: 'станот е издаден', availability: 'not_available' },
  { message: 'издаден е станот', availability: 'not_available' },
  { message: 'станот е резервиран', availability: 'not_available' },
  { message: 'станот е под опција', availability: 'not_available' },
  // Latin
  { message: 'go nemame stanot', availability: 'not_available' },
  { message: 'stanot go nemame', availability: 'not_available' },
  { message: 'ja nemame kukjata', availability: 'not_available' },
  { message: 'kukjata ja nemame', availability: 'not_available' },
  { message: 'veke go prodadov stanot', availability: 'sold' },
  { message: 'go prodadov stanot', availability: 'sold' },
  { message: 'prodaden e stanot', availability: 'sold' },
  { message: 'stanot e prodaden', availability: 'sold' },
  { message: 'stanot ne e dostapen', availability: 'not_available' },
  { message: 'ne e dostapen stanot', availability: 'not_available' },
  { message: 'stanot e izdaden', availability: 'not_available' },
  { message: 'stanot e rezerviran', availability: 'not_available' },
  { message: 'stanot e pod opcija', availability: 'not_available' },
  // English
  { message: 'we sold the apartment', availability: 'sold' },
  { message: 'the apartment is sold', availability: 'sold' },
  { message: 'the apartment is not available', availability: 'not_available' },
  { message: 'we do not have the apartment anymore', availability: 'not_available' },
  { message: 'we no longer have the apartment', availability: 'not_available' },
  { message: 'the house is rented', availability: 'not_available' },
];

test('owner availability grammar: object noun, clitic, word order, voice and script are productive (available + gone)', async () => {
  const h = makeClassHandler('ct-owner-avail-grammar', ROWS4);
  const failures: string[] = [];
  let seq = 0;
  const origLog = console.log;
  console.log = () => { /* quiet per-turn stream */ };
  try {
    for (const message of AVAILABLE) {
      const chatId = `ct-avail-g-a-${++seq}`;
      try {
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        await h.handler.ownerMessage(chatId, message, { eb: 78 });
        const reply = h.sent.join('\n');
        const rec = ownerRecord(h, chatId);
        assert.ok(rec, `${message}: owner_check_result written`);
        assert.equal(rec!.availability, 'available', `${message}: recorded available`);
        assert.equal(rec!.answerType, 'available', `${message}: answerType available`);
        assert.equal(rec!.propertyId, 78, `${message}: record binds EB 78`);
        assert.match(reply, /Евидентен број 78/u, `${message}: client told EB 78: ${reply.slice(0, 260)}`);
        assert.match(reply, /достап/iu, `${message}: client told it is available: ${reply.slice(0, 260)}`);
        assert.match(reply, /185[.,]640/u, `${message}: client told agency price 185,640: ${reply.slice(0, 260)}`);
        assert.match(reply, /посета/iu, `${message}: client offered the visit: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, /Не разбрав/u, `${message}: never the fallback`);
        assert.equal(h.sessions.get(chatId)!.state, 'owner_checking', `${message}: term still open with the owner`);
      } catch (e) {
        failures.push(`${message} (available): ${(e as Error).message.split('\n')[0]}`);
      }
    }
    for (const { message, availability } of GONE) {
      const chatId = `ct-avail-g-g-${++seq}`;
      try {
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        await h.handler.ownerMessage(chatId, message, { eb: 78 });
        const reply = h.sent.join('\n');
        const rec = ownerRecord(h, chatId);
        assert.ok(rec, `${message}: owner_check_result written`);
        assert.equal(rec!.availability, availability, `${message}: recorded ${availability}`);
        assert.equal(rec!.answerType, availability, `${message}: answerType ${availability}`);
        assert.match(reply, /За жал, недвижноста со Евидентен број 78/u, `${message}: client told EB 78 is gone: ${reply.slice(0, 260)}`);
        assert.match(reply, /Дали би сакале да Ви понудам нешто друго со слични карактеристики\?/u,
          `${message}: alternatives offered: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, /Не разбрав/u, `${message}: never the fallback`);
        const live = h.sessions.get(chatId)!;
        assert.equal(live.state, 'presentation', `${message}: alternatives lane armed`);
        assert.equal(live.slots.goneAlternativesEb, 78, `${message}: gone alternatives bind EB 78`);
      } catch (e) {
        failures.push(`${message} (gone): ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} grammar cases failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('owner availability grammar: questions and unrelated sentences never become availability verdicts', () => {
  // An interrogative to us is not the owner's availability answer. A trailing
  // question mark on a statement («уште го имам станот?») is a generated typo
  // row and stays available; the interrogative marker «дали/dali» must block.
  assert.equal(detectOwnerVerdict('DALI USTE GO IMATE STANOT?', VISIT_TERM), undefined);
  assert.equal(detectOwnerVerdict('DALI E DOSTAPEN STANOT?', VISIT_TERM), undefined);
  assert.equal(detectOwnerVerdict('дали уште е достапен станот', VISIT_TERM), undefined);
  assert.equal(detectOwnerVerdict('имам прашање за станот', VISIT_TERM), undefined);
  // THE PINNED [23:41] AVAILABILITY-ONLY CONTRACT: the bare adjective answer
  // (object + copula, no still marker) is the ack-and-ask-term lane and must
  // never be resolved as an availability-class verdict. The still forms above
  // («уште е достапен станот») stay class replies.
  assert.equal(detectOwnerVerdict('STANOT E SLOBODEN', VISIT_TERM), undefined);
  assert.equal(detectOwnerVerdict('достапен е станот', VISIT_TERM), undefined);
  assert.equal(detectOwnerVerdict('DOSTAPEN E', VISIT_TERM), undefined);
  assert.equal(detectOwnerVerdict('уште го имам станот?', VISIT_TERM)?.answerType, 'available');
  // Record signal is consistent for the same grammar (negated sold is AVAILABLE,
  // never misread as sold; negative possession is not_available).
  assert.equal(ownerAvailabilitySignal('уште го имам станот'), 'available');
  assert.equal(ownerAvailabilitySignal('станот уште го имам'), 'available');
  assert.equal(ownerAvailabilitySignal('уште не е продаден'), 'available');
  assert.equal(ownerAvailabilitySignal('уште не сум го продал станот'), 'available');
  assert.equal(ownerAvailabilitySignal('го немаме станот'), 'not_available');
  assert.equal(ownerAvailabilitySignal('станот е продаден'), 'sold');
  assert.equal(ownerAvailabilitySignal('станот е издаден'), 'not_available');
});

test('owner availability + time grammar: object noun beside a counter or same clock is recorded and the term half honoured', async () => {
  const h = makeClassHandler('ct-owner-avail-grammar-time', ROWS4);
  const failures: string[] = [];
  let seq = 0;
  const origLog = console.log;
  console.log = () => { /* quiet per-turn stream */ };
  try {
    const counterCases = [
      'DOSTAPEN E STANOT VO 6',
      'STANOT E DOSTAPEN VO 6',
      'уште го имам станот во 6',
      'станот е достапен во 6',
      'уште го имам апартманот во 6',
      'dostapen e apartmanot vo 6',
    ];
    for (const message of counterCases) {
      const chatId = `ct-avail-gt-c-${++seq}`;
      try {
        const s = freshSession('test', chatId);
        seedOwnerAsk(s, VISIT_TERM_19);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, message, { eb: 78 });
        const rec = ownerRecord(h, chatId);
        assert.ok(rec, `${message}: record written`);
        assert.equal(rec!.availability, 'available', `${message}: availability half recorded`);
        assert.equal(rec!.status, 'counter', `${message}: counter status recorded`);
        assert.equal(rec!.answerType, 'time_changed', `${message}: answerType time_changed`);
        assert.match(String(rec!.ownerTime ?? ''), /(?:18:00|Во 6|vo 6)/iu, `${message}: counter hour recorded: ${rec!.ownerTime}`);
        assert.match(h.sent.join('\n'), /18:00/u, `${message}: client hears 18:00: ${h.sent.join('\n').slice(0, 240)}`);
        assert.equal(res.state, 'time_confirm', `${message}: client term decision opened`);
        assert.equal(h.sessions.get(chatId)!.slots.ownerAvailability?.status, 'available', `${message}: session slot availability`);
      } catch (e) {
        failures.push(`${message} (counter): ${(e as Error).message.split('\n')[0]}`);
      }
    }
    for (const message of ['уште го имам станот во 19:00', 'STANOT E DOSTAPEN VO 19:00', 'уште го имам апартманот во 7']) {
      const chatId = `ct-avail-gt-s-${++seq}`;
      try {
        const s = freshSession('test', chatId);
        seedOwnerAsk(s, VISIT_TERM_19);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, message, { eb: 78 });
        const rec = ownerRecord(h, chatId);
        assert.ok(rec, `${message}: record written`);
        assert.equal(rec!.availability, 'available', `${message}: availability half recorded`);
        assert.equal(rec!.status, 'ok', `${message}: same clock accepted`);
        assert.equal(rec!.answerType, 'time_accepted', `${message}: answerType time_accepted`);
        assert.equal(res.state, 'pending', `${message}: visit booked: ${res.replyText ?? ''}`);
        const appts = (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments WHERE chat_id = ?').get(chatId) as { c: number }).c;
        assert.equal(appts, 1, `${message}: one appointment booked`);
      } catch (e) {
        failures.push(`${message} (same-time): ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} availability+time cases failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('owner price-change grammar: still-have with object noun plus a moved price is a price change, never availability-only', async () => {
  const h = makeClassHandler('ct-owner-avail-grammar-price', ROWS4);
  const origLog = console.log;
  console.log = () => { /* quiet per-turn stream */ };
  try {
    const chatId = 'ct-avail-gp-1';
    const s = freshSession('test', chatId);
    seedOwnerAsk(s);
    s.slots.ownerCleanConfirmed = { 78: 127500 };
    h.sessions.set(s);
    h.sent.length = 0;
    await h.handler.ownerMessage(chatId, 'уште го имам станот ама цената е 130000', { eb: 78 });
    const live = h.sessions.get(chatId)!;
    const reply = h.sent.join('\n');
    const rowDb = h.db.db.prepare(
      `SELECT clean_new AS cleanNew, new_price AS newPrice, agency_percent AS pct FROM price_changes WHERE eb = 78 AND chat_id = ? ORDER BY id DESC LIMIT 1`,
    ).get(chatId) as { cleanNew: number; newPrice: number; pct: number } | undefined;
    assert.ok(rowDb, 'a price_changes row is written for EB 78');
    assert.equal(rowDb!.cleanNew, 130000, 'clean 130,000 imported');
    assert.equal(rowDb!.newPrice, 132600, 'agency price = clean + 2% = 132,600 stored');
    assert.equal(rowDb!.pct, 2, 'agency percent 2 recorded');
    const rec = ownerRecord(h, chatId);
    assert.equal(rec?.availability, 'available', 'availability recorded on the price-change path');
    assert.equal(rec?.answerType, 'price_changed', 'answerType price_changed recorded');
    assert.equal(live.slots.ownerPriceChanges?.[78]?.clean, 130000, 'ownerPriceChanges clean 130,000');
    assert.equal(live.slots.ownerPriceChanges?.[78]?.agency, 132600, 'ownerPriceChanges agency 132,600');
    assert.equal(live.slots.priceChangePending, true, 'client price-change decision armed');
    assert.equal(live.state, 'owner_checking', 'owner re-asked about the term');
    assert.match(reply, /Евидентен број 78 е сè уште достапен/u, `client hears availability: ${reply.slice(0, 260)}`);
    assert.match(reply, /132[.,]600/u, `client hears agency price 132,600: ${reply.slice(0, 260)}`);
    assert.doesNotMatch(reply, /130[.,]000/u, `clean 130,000 never reaches the client: ${reply.slice(0, 260)}`);
  } finally {
    console.log = origLog;
  }
});
