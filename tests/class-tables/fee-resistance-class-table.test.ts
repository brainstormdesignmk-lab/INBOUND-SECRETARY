/**
 * CLASS — FEE RESISTANCE (the [22:05] field capture).
 *
 * After the 300/300 (total 600) denar disclosure for houses EB 50/62, the
 * client replied «AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE». The viewing-noun
 * family did not know «разгледување», so the fee detectors stood down and the
 * fast consent lane read the protest as agreement, jumping straight to the
 * name/phone ask.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-fee-resistance-typos.json. All rows must burn
 * exactly one visit-fee rung, stay out of contact collection, and never touch
 * the commission counter.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, loadTypoFile, tableRows, POOL } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import {
  detectFeeNag, isFeeTraffic, detectFeeWhy, detectFeeChargePushback,
  detectFeePaymentAgreement, detectFeeAcceptance, detectAgreement,
  detectNegatedAgreement, detectFeeSurprise,
} from '../../src/llm/deterministic';
import { RESPONSE_BANK } from '../../src/data/responses';

const HOUSE_ROWS: Property[] = [
  {
    eb: 50, id: 50, location: 'Карпош', address: 'УЛ. Х 50', price: 300,
    bedrooms: 3, sqm: 90, size: '90 м²', service: 'rent', house: true,
  } as Property,
  {
    eb: 62, id: 62, location: 'Карпош', address: 'УЛ. Х 62', price: 300,
    bedrooms: 3, sqm: 95, size: '95 м²', service: 'rent', house: true,
  } as Property,
];

const rows = tableRows(loadTypoFile('fee-resistance'));

function seedFeeOnTable(ebs: number[], service: 'rent' | 'buy'): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    s.state = 'closing';
    s.slots.service = service;
    s.slots.feeDisclosed = true;
    s.slots.viewingFeeAgreed = false;
    s.slots.propertyId = ebs[0]!;
    s.slots.interestedPropertyId = ebs[0]!;
    s.slots.visitEbs = [...ebs];
    s.slots.presentedIds = [...ebs];
    s.slots.currentBatch = [...ebs];
    s.slots.servedSet = [...ebs];
    s.turnSeq = 5;
  };
}

function assertOneFeeRung(s: ChatSession, reply: string, feeRe: RegExp, label: string): void {
  assert.equal(s.state, 'closing', `${label}: state stays closing, never contact_collection`);
  assert.equal(s.slots.feeRejections, 1, `${label}: exactly one visit-fee rung burned`);
  assert.equal(s.slots.provisionRejections, undefined, `${label}: commission counter untouched`);
  assert.equal(s.slots.viewingFeeAgreed ?? false, false, `${label}: resistance is never consent`);
  assert.ok((s.slots.contactAsks ?? 0) === 0, `${label}: no contact ask dispatched`);
  assert.doesNotMatch(reply, /име и презиме|телефонски број|Ве молам да ми ги дадете/iu,
    `${label}: never asks for name/phone: ${reply.slice(0, 180)}`);
  assert.match(reply, feeRe, `${label}: reply names the sanctioned fee: ${reply.slice(0, 180)}`);
  assert.doesNotMatch(reply, /Евидентен број \d+/u,
    `${label}: never answers with a property card: ${reply.slice(0, 180)}`);
}

test('fee-resistance class table: every row burns one visit-fee rung (rent, houses EB 50/62)', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-fee-resistance', HOUSE_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run(seedFeeOnTable([50, 62], 'rent'), row.variant);
        assertOneFeeRung(s, reply, /300 денари|5 евра/iu, label);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-resistance class table: money-for-viewing, practice-disbelief and negated-evaluation families also burn one rung in the buy market', async () => {
  const buyRows = rows.filter(r => r.form === 'charge_money_viewing' || r.form === 'negated_evaluation' || r.form === 'practice_disbelief');
  assert.ok(buyRows.some(r => r.form === 'charge_money_viewing'), 'charge_money_viewing rows exist');
  assert.ok(buyRows.some(r => r.form === 'negated_evaluation'), 'negated_evaluation rows exist');
  assert.ok(buyRows.some(r => r.form === 'practice_disbelief'), 'practice_disbelief rows exist');
  const h = makeClassHandler('ct-fee-resistance-buy', POOL);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const row of buyRows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run(seedFeeOnTable([74, 78], 'buy'), row.variant);
        assertOneFeeRung(s, reply, /500 денари|10 евра/iu, label);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('fee-resistance replay [22:05]: «AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE» gets rung 1, never contact collection', async () => {
  const rentH = makeClassHandler('ct-fee-resistance-replay-rent', HOUSE_ROWS);
  const { reply: rentReply, s: rent } = await rentH.run(
    seedFeeOnTable([50, 62], 'rent'),
    'AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE',
  );
  assertOneFeeRung(rent, rentReply, /300 денари|5 евра/iu, 'rent [22:05] replay');

  const buyH = makeClassHandler('ct-fee-resistance-replay-buy', POOL);
  const { reply: buyReply, s: buy } = await buyH.run(
    seedFeeOnTable([74, 78], 'buy'),
    'AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE',
  );
  assertOneFeeRung(buy, buyReply, /500 денари|10 евра/iu, 'buy [22:05] replay');
});

test('fee-resistance replay [23:18]: «NE , OVA NE VI E DOBRO UOPSTE» gets rung 1, never contact collection', async () => {
  const h = makeClassHandler('ct-fee-resistance-replay-2318', POOL);
  const { reply, s } = await h.run(
    seedFeeOnTable([74, 78], 'buy'),
    'NE , OVA NE VI E DOBRO UOPSTE',
  );
  assertOneFeeRung(s, reply, /500 денари|10 евра/iu, '[23:18] replay');
});

test('fee-resistance replay [22:49]: «ZA POSETA PARI BARATE?» → persuasion, then «PA OVA E NEVIDENO DO SEGA» → the agency rule (rung 2), never fallback', async () => {
  const h = makeClassHandler('ct-fee-resistance-replay-2249', POOL);
  const { replies, s } = await h.runSeq(seedFeeOnTable([74, 78], 'buy'), [
    'ZA POSETA PARI BARATE?',
    'PA OVA E NEVIDENO DO SEGA',
  ]);
  const [r1, r2] = replies;
  assert.ok(r1, 'turn 1 got a reply');
  assert.ok(/500 денари|10 евра/iu.test(r1!), `rung 1 names the sanctioned fee: ${r1!.slice(0, 180)}`);
  assert.equal(s.state, 'closing', 'both turns stay at the fee question');
  assert.equal(s.slots.feeRejections, 2, 'the accusation + the never-seen complaint burn exactly two visit-fee rungs');
  assert.equal(s.slots.provisionRejections, undefined, 'the commission counter is untouched');
  assert.equal(s.slots.viewingFeeAgreed ?? false, false, 'disbelief is never consent');
  const rulePool: string[] = RESPONSE_BANK['fee.rule.hold'] ?? [];
  assert.ok(r2 && rulePool.includes(r2.trim()), `rung 2 is the agency rule from the bank pool: ${(r2 ?? '').slice(0, 180)}`);
  assert.ok(!/\d/.test(r2 ?? ''), `the rule rung carries no figure: ${(r2 ?? '').slice(0, 180)}`);
  assert.doesNotMatch(r2 ?? '', /Евидентен број \d+|име и презиме|телефонски број/iu,
    `never a property or contact ask: ${(r2 ?? '').slice(0, 180)}`);
});

test('fee-resistance detectors: the reported nag and its typo siblings fire; leading why and consent controls do not', () => {
  assert.equal(detectFeeNag('AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE'), true);
  assert.equal(isFeeTraffic('AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE'), true);
  assert.equal(detectFeeChargePushback('AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE'), true);
  assert.equal(detectFeePaymentAgreement('AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE'), false);
  assert.equal(detectFeeAcceptance('AMAN BE , SEGA PARI I ZA RAZGLEDUVANJE'), false);

  // [23:18] the negated positive evaluation is a nag and NEVER a yes: the
  // consent word DOBRO sits inside the negation, so the old token scan read
  // the refusal as agreement and jumped to contact collection.
  for (const t of [
    'NE , OVA NE VI E DOBRO UOPSTE',
    'NE, OVA NE E DOBRO',
    'NE , OVA NE E OK',
    'НЕ , ОВА НЕ ВИ Е ДОБРО УОПШТЕ',
    'НЕ Е ВО РЕД',
    'не е добро',
    'не е ок',
    'не е нормално',
    'не е фер',
    'не е прифатливо',
    'не е логично',
    'не е тоа тоа',
    'не чини',
    'не вреди',
    'this is not good for you at all',
    'this is not ok',
    'this is not acceptable',
  ]) {
    assert.equal(detectNegatedAgreement(t), true, `negated evaluation is not agreement: ${t}`);
    assert.equal(detectAgreement(t), false, `must not read as a yes: ${t}`);
    assert.equal(detectFeeNag(t), true, `negated evaluation is a nag: ${t}`);
    assert.equal(detectFeePaymentAgreement(t), false, `must not read as fee consent: ${t}`);
    assert.equal(detectFeeAcceptance(t), false, `must not read as fee acceptance: ${t}`);
  }
  // A named property or price keeps its own lane: the bare negated evaluation
  // is the fee-model rejection only in the fee context. It is also never a YES
  // (the consent scan must not read DOBRO through the negation).
  for (const t of ['STANOT NE E DOBAR', 'CENATA NE E DOBRA', 'NE MI SE DOPAGJA STANOT']) {
    assert.equal(detectFeeNag(t), false, `property/price complaint must not burn a fee rung: ${t}`);
    assert.equal(detectAgreement(t), false, `property/price complaint must not read as a yes: ${t}`);
  }

  // Generated typo siblings (vowel-drop, diacritic omission) must not fall out
  // of the family.
  for (const t of [
    'пари за разгледуање',
    'пари за гледане',
    'пари за отворане стан',
    'наплакате за разгледуване',
    'не прифаќам надомест за разгледуване',
    'преисоко е за разгледуање',
    'не ми се допага ваков принцип на работа',
    'не ми се допаѓа ваков принцип на работа?',
  ]) {
    assert.equal(detectFeeNag(t), true, `typo sibling must be a nag: ${t}`);
  }

  // Position rule: a leading why-word is the explanation lane (no rung); a
  // trailing why after the accusation is the accusation itself (one rung).
  for (const t of [
    'ZOSTO BARATE PARI ZA RAZGLEDUVANJE ?',
    'ZOSTO NAPLATUVATE ZA RAZGLEDUVANJE ?',
    'IMATE LI TAKSA ZA RAZGLEDUVANJE ?',
  ]) {
    assert.equal(detectFeeWhy(t), true, `leading why is fee.why: ${t}`);
    assert.equal(detectFeeNag(t), false, `leading why burns no rung: ${t}`);
  }
  assert.equal(detectFeeNag('PARI ZA RAZGLEDUVANJE ZEMATE ? ZOSTO?'), true, 'trailing why is a nag');
  assert.equal(detectFeeChargePushback('PARI ZA RAZGLEDUVANJE ZEMATE ? ZOSTO?'), true, 'the accusation owns it');

  // Positive consent and neutral questions stay out of the ladder.
  assert.equal(detectFeeNag('DOBRO, SE SOGLASUVAM ZA RAZGLEDUVANJE'), false, 'positive consent');
  assert.equal(detectFeeAcceptance('DOBRO, SE SOGLASUVAM ZA RAZGLEDUVANJE'), true, 'and is acceptance');
  for (const t of [
    'KOLKU E ZA RAZGLEDUVANJE ?',
    'DA LI SE PLATKA ZA RAZGLEDUVANJE ?',
    'SAKAM DA RAZGLEDAM STAN',
    'NE ZNAM KADE E STANOT',
  ]) {
    assert.equal(detectFeeNag(t), false, `not a nag: ${t}`);
  }
});

test('fee-resistance detectors: practice disbelief («this was never seen before») is a fee nag; neutral surprise and property comments are not', () => {
  for (const t of [
    'PA OVA E NEVIDENO DO SEGA',
    'OVA E NEVIDENO DO SEGA',
    'НЕВИДЕНО ДО СЕГА',
    'OVA NE E VIDENO DO SEGA',
    'ова е нечуено до сега',
    'ова не е слушнато никогаш',
    'NE SUM VIDEL VAKVO NESTO DO SEGA',
    'не сме виделе вакво нешто',
    'VAKVO NESTO NE SE GLEDA',
    'this has never been seen before',
    'this is unheard of',
    'i have never seen such a thing',
    'never seen anything like this before',
    'i have never heard of this',
    'this is unseen',
  ]) {
    assert.equal(detectFeeNag(t), true, `practice disbelief is a fee nag: ${t}`);
    assert.equal(isFeeTraffic(t), true, `practice disbelief is fee traffic: ${t}`);
    assert.equal(detectFeeWhy(t), false, `practice disbelief is not the why lane: ${t}`);
    assert.equal(detectFeeSurprise(t), false, `practice disbelief is not the neutral surprise lane: ${t}`);
  }
  for (const t of [
    'OVA E NESTO NOVO ?',
    'NOVA PRAKSA NEKOJA',
    'OVA PRV PAT SLUSAM',
    'NE SUM GO VIDEL STANOT',
    'NE MI SE DOPAGJA STANOT',
    'CENATA E NEVIDENA',
    'i have never seen the flat',
    'the price is unheard of',
  ]) {
    assert.equal(detectFeeNag(t), false, `not a fee nag: ${t}`);
  }
});
