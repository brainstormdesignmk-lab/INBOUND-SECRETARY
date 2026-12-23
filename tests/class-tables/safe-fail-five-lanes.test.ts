/**
 * P0 SAFE-FAIL PROOF — THE FIVE HIGH-RISK LANES.
 *
 * Owner rule: every high-risk trigger must fail closed. On unclear input it
 * must ask one useful question or use the lane's fallback. It must not guess.
 * The five lanes are:
 *   1. location            — do not answer about another flat or invent a place;
 *   2. property identity   — do not pick one of two cards on a vague reference;
 *   3. fee                 — unclear reply never becomes consent or wrong rung;
 *   4. commission          — wrong premise / unclear mention never burns a rung;
 *   5. commitment          — vague time or incomplete contact books nothing.
 *
 * These tests drive the real InboundHandler pipeline (same fixture as the
 * other class tables). They are written BEFORE the P0 property/location fixes
 * and must fail on the old tree where those lanes guessed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Property } from '../../src/data/properties';
import { makeClassHandler } from '../class-table-harness';

const ROWS: Property[] = [
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 78, id: 78, location: 'Капиштец', price: 185000, service: 'buy', bedrooms: 3, size: '82 м²', address: 'Народен Фронт' },
  { eb: 79, id: 79, location: 'Капиштец', price: 250, service: 'rent', bedrooms: 2, size: '55 м²', address: 'Партенија' },
] as Property[];

function fixture(prefix: string) {
  const h = makeClassHandler(prefix, ROWS);
  const appointments = (): number =>
    (h.db.db.prepare('SELECT COUNT(*) AS c FROM appointments').get() as { c: number }).c;
  return { ...h, appointments };
}

test('P0 lane 1 — LOCATION: an unknown EB never answers with the bound flat\'s area', async () => {
  const h = fixture('p0-location');
  const s = {
    state: 'discovery' as const,
    slots: { service: 'buy' as const, propertyId: 66, interestedPropertyId: 66 },
  };
  const r = await h.run((x) => {
    x.state = s.state;
    x.slots.service = s.slots.service;
    x.slots.propertyId = s.slots.propertyId;
    x.slots.interestedPropertyId = s.slots.interestedPropertyId;
  }, 'KADE SE NAOGJA 999 ?');

  assert.match(r.reply, /999/u, `the missing EB must be named: ${r.reply}`);
  assert.doesNotMatch(r.reply, /Тоа се наоѓа|се наоѓа во населбата/u,
    `must not answer with EB 66's area as a fact: ${r.reply}`);
  assert.doesNotMatch(r.reply, /Евидентен број 66/u, `must not answer about EB 66: ${r.reply}`);
  // POLICY UPDATE (operator brief 2026-12-22): a missing EB gets one of the
  // three exact missing-property variants (property.missing); the old notFound
  // pivot wording is retired. The contract stays an honest not-found line
  // that names EB 999.
  assert.ok(/не постои во нашата база на податоци|не е активна понуда на агенцијата|го нема во системот на агенцијата|не (?:го гледам|се наоѓа|се појавува|можам)|го нема|немаме|повеќе не|не ми е познато|not found/iu.test(r.reply),
    `the safe path is an honest not-found/fallback line: ${r.reply}`);
  assert.equal(r.s.slots.propertyId, 66, 'existing context is preserved, not silently replaced');
  assert.equal(r.s.slots.interestedPropertyId, 66, 'existing interested flat is preserved');
});

test('P0 lane 2 — PROPERTY IDENTITY: vague singular reference on two cards asks which one', async () => {
  const h1 = fixture('p0-identity-availability');
  const avail = await h1.run((x) => {
    x.state = 'presentation';
    x.slots.service = 'buy';
    x.slots.currentBatch = [84, 66];
    x.slots.presentedIds = [84, 66];
  }, 'DA LI E DOSTAPEN OVOJ STAN ?');

  assert.equal((avail.reply.match(/\?/gu) ?? []).length, 1,
    `one clarification question: ${avail.reply}`);
  assert.match(avail.reply, /84/u, `names EB 84: ${avail.reply}`);
  assert.match(avail.reply, /66/u, `names EB 66: ${avail.reply}`);
  assert.doesNotMatch(avail.reply, /сè уште е активен|достапен веднаш|во нашата понуда/iu,
    `must not guess availability for one flat: ${avail.reply}`);
  assert.equal(avail.s.slots.propertyId, undefined, 'no pointer was guessed for availability');
  assert.equal(avail.s.slots.interestedPropertyId, undefined, 'no interest was guessed');
  assert.equal(avail.s.pendingActionProposal, undefined,
    'no contact-owner proposal may be recorded for a guessed flat');
  assert.notEqual(avail.s.slots.ownerContactPending, true,
    'no owner-contact permission may be armed for a guessed flat');

  const h2 = fixture('p0-identity-viewing');
  const visit = await h2.run((x) => {
    x.state = 'presentation';
    x.slots.service = 'buy';
    x.slots.currentBatch = [84, 66];
    x.slots.presentedIds = [84, 66];
  }, 'SAKAM DA GO VIDAM STANOT');

  assert.equal((visit.reply.match(/\?/gu) ?? []).length, 1,
    `one clarification question: ${visit.reply}`);
  assert.match(visit.reply, /84/u, `names EB 84: ${visit.reply}`);
  assert.match(visit.reply, /66/u, `names EB 66: ${visit.reply}`);
  assert.doesNotMatch(visit.reply, /500\s*ден|надомест|провизиј/iu,
    `must not disclose the visit fee for a guessed flat: ${visit.reply}`);
  assert.equal(visit.s.state, 'presentation', 'state stays at the presentation');
  assert.equal(visit.s.slots.propertyId, undefined, 'viewing must not bind a guessed flat');
  assert.equal(visit.s.slots.interestedPropertyId, undefined, 'viewing must not mark a guessed flat');
  assert.equal(visit.s.slots.feeDisclosed, undefined, 'no fee disclosure on unclear identity');
  assert.equal(visit.s.slots.visitEbs, undefined, 'no visit set on unclear identity');
  assert.equal(h2.appointments(), 0, 'no appointment is created on unclear identity');

  // Positive control: an explicit EB still resolves directly, without a question.
  const h3 = fixture('p0-identity-explicit');
  const explicit = await h3.run((x) => {
    x.state = 'presentation';
    x.slots.service = 'buy';
    x.slots.currentBatch = [84, 66];
    x.slots.presentedIds = [84, 66];
  }, 'DA LI E DOSTAPEN STAN 84 ?');
  assert.doesNotMatch(explicit.reply, /Која недвижност|За кој стан/iu,
    `explicit EB must not clarify: ${explicit.reply}`);
  assert.match(explicit.reply, /84/u, `explicit EB resolves to 84: ${explicit.reply}`);
});

test('P0 lane 3 — FEE: unclear reply after disclosure never becomes consent', async () => {
  const h = fixture('p0-fee');
  const r = await h.runSeq(() => {}, [
    'ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78',
    'DALI E SEUSTE DOSTAPEN ?',
    'KONTAKTIRAJTE GO I KAZETE MI',
    'NE ZNAM',
  ]);
  const disclosure = r.replies[2] ?? '';
  assert.match(disclosure, /500\s*ден/u, `fixture must disclose the buy fee: ${disclosure}`);
  const unclear = r.replies[3] ?? '';
  assert.equal(r.s.slots.feeRejections, 1, 'unclear reply climbs one fee rung, not consent');
  assert.equal(r.s.state, 'closing', 'turn stays at the fee question');
  assert.equal(r.s.slots.viewingFeeAgreed, undefined, 'unclear reply is not fee consent');
  assert.equal(r.s.slots.name, undefined, 'no contact collection was started');
  assert.equal(r.s.slots.phone, undefined, 'no phone was collected');
  assert.equal(h.appointments(), 0, 'no appointment was created');
  assert.ok(/500\s*ден|надомест/iu.test(unclear), `the fee rung copy stays in the fee lane: ${unclear}`);
  assert.doesNotMatch(unclear, /име и презиме|телефонски|број на телефон/iu,
    `unclear reply must not ask for contact details: ${unclear}`);
});

test('P0 lane 4 — COMMISSION: wrong premise or unclear mention never burns a rung', async () => {
  // Buyer misconception: a commission refusal on the buy side is clarified as
  // 0% and cannot burn either ladder.
  const buy = fixture('p0-commission-buy');
  const buyRun = await buy.runSeq(() => {}, [
    'ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78',
    'DALI E SEUSTE DOSTAPEN ?',
    'KONTAKTIRAJTE GO I KAZETE MI',
    'NE SAKAM DA PLATAM PROVIZIJA',
  ]);
  const buyReply = buyRun.replies[3] ?? '';
  assert.match(buyReply, /0\s*%/u, `buyer hears the 0% commission fact: ${buyReply}`);
  assert.equal(buyRun.s.slots.provisionRejections, undefined, 'buyer cannot burn a commission rung');
  assert.equal(buyRun.s.slots.feeRejections, undefined, 'buyer commission talk cannot burn a fee rung');
  assert.equal(buyRun.s.slots.viewingFeeAgreed, undefined, 'buyer commission talk is not fee consent');
  assert.equal(buyRun.s.state, 'closing', 'state remains at the terms');

  // Rent side: an unclear "what does commission mean" gets the terms answer,
  // not a refusal rung or a guessed agreement.
  const rent = fixture('p0-commission-rent');
  const rentRun = await rent.runSeq(() => {}, [
    'ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 79',
    'DALI E SEUSTE DOSTAPEN ?',
    'KONTAKTIRAJTE GO I KAZETE MI',
    'NE RAZBIрам STO E PROVIZIJA',
  ]);
  const rentReply = rentRun.replies[3] ?? '';
  assert.ok(/50\s*%|1\.000|една целосна|кириј/iu.test(rentReply),
    `the rent commission terms answer: ${rentReply}`);
  assert.equal(rentRun.s.slots.provisionRejections, undefined, 'unclear commission mention burns no rung');
  assert.equal(rentRun.s.slots.feeRejections, undefined, 'unclear commission mention burns no fee rung');
  assert.equal(rentRun.s.slots.viewingFeeAgreed, undefined, 'unclear commission mention is not agreement');
  assert.equal(rentRun.s.slots.provisionRejections ?? 0, 0, 'commission counter stays zero');
});

test('P0 lane 5 — COMMITMENT: vague time or incomplete contact books nothing', async () => {
  const h = fixture('p0-commitment');
  const r = await h.runSeq(() => {}, [
    'ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 66',
    'DALI E SEUSTE DOSTAPEN ?',
    'DA',
    'DA, SE SOGLASUVAM',
    'MARKO 078/914 196',
    'UTRE POPLADNE',
  ]);
  const vague = r.replies[5] ?? '';
  assert.match(vague, /точн|колку/iu,
    `vague time must ask for the exact hour: ${vague}`);
  assert.equal(r.s.state, 'visit_scheduling', 'vague time does not advance to owner check or booking');
  assert.equal(r.s.slots.visitTime, 'UTRE POPLADNE', 'the vague term is kept, not invented');
  assert.equal(h.appointments(), 0, 'a vague time creates no appointment');
  const ownerChecks = h.db.db.prepare(
    'SELECT COUNT(*) AS c FROM visit_turns WHERE status = ?',
  ).get('asked') as { c: number };
  assert.equal(ownerChecks.c, 0, 'no owner check is started on a vague time');

  // An agreement to arrange with no contact details books nothing either.
  const h2 = fixture('p0-commitment-contact');
  const r2 = await h2.runSeq(() => {}, [
    'ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 66',
    'DALI E SEUSTE DOSTAPEN ?',
    'DA',
    'SAKAM DA ZAKAZHAM POSETA',
  ]);
  const ask = r2.replies[3] ?? '';
  assert.ok(/име|телефон|контакт/iu.test(ask),
    `incomplete commitment asks for missing contact data: ${ask}`);
  assert.equal(r2.s.state, 'contact_collection', 'stays at contact collection until details exist');
  assert.equal(h2.appointments(), 0, 'an incomplete commitment creates no appointment');
});
