/**
 * CLASS — OWNER Q&A (ANA outbound protocol reuse).
 *
 * The owner asks a practical follow-up after first contact: commission,
 * discount, legal costs, payment timing, contract, agreed clean price, exclusivity, documents,
 * timeline, next step, office visit, marketing, client quality/type, valuation,
 * who handles the case, or whether the agent personally comes to the viewing.
 * Lina answers from the approved owner-QA pools and repeats the pending
 * availability/term ask. The owner check stays open, the client hears nothing,
 * and the client-side fee/provision counters are never touched.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { freshSession, type ChatSession } from '../src/fsm/session';
import type { Property } from '../src/data/properties';
import { makeClassHandler } from './class-table-harness';
import {
  detectOwnerQaQuestion,
  detectOwnerVerdict,
  isOwnerQuestion,
  AGENCY_IDENTITY_ANSWER,
} from '../src/llm/deterministic';
import { buildOwnerQaAnswer } from '../src/llm/prompts';
import type { OwnerQaQuestion } from '../src/llm/v1Classes';
import {
  FIXED_SEEDS,
  OWNER_QA_BANK_KEYS,
  OWNER_QA_RULES,
  OWNER_SALE_COMMISSION_RULE,
  OWNER_RENT_COMMISSION_RULE,
  POOL_CONTRACTS,
  matchesPoolContract,
  poolContractViolations,
} from '../src/data/responseBank';
import { FROZEN_BANK_KEYS } from '../src/store/bank';
import { constraintsFor } from '../src/llm/bankConstraints';

const TERM = 'Четврток, 07.01.2027 во 17:00';
const QA_KEYS: string[] = [...OWNER_QA_BANK_KEYS];

const ROWS: Property[] = [
  {
    eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640,
    cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy',
    createdAt: '2025-10-24T23:20:45.082631+00:00',
  } as Property,
  {
    eb: 79, id: 79, location: 'Центар', address: 'УЛ. В 3', price: 450,
    bedrooms: 2, sqm: 60, size: '60 м²', service: 'rent',
    createdAt: '2025-10-25T10:00:00.000000+00:00',
  } as Property,
];

const SPLIT_SLUGS: Partial<Record<OwnerQaQuestion, string>> = {
  what_if_not_sold: 'whatIfNotSold',
  discount: 'discount',
  legal_costs: 'legalCosts',
  payment_timing: 'paymentTiming',
  contract_terms: 'contractTerms',
  commission: 'commission',
  timeline: 'timeline',
};
const NEUTRAL_KEYS: Partial<Record<OwnerQaQuestion, string>> = {
  next_step: 'nextStep',
  office_visit: 'officeVisit',
  documents: 'documents',
  exclusivity: 'exclusivity',
  marketing: 'marketing',
  client_quality: 'clientQuality',
  client_type: 'clientType',
  valuation: 'valuation',
  who_handles: 'whoHandles',
  agent_visit: 'agentVisit',
};
const ALL_FORMS: OwnerQaQuestion[] = [
  'what_if_not_sold', 'discount', 'legal_costs', 'payment_timing',
  'contract_terms', 'agreed_price', 'exclusivity', 'documents', 'commission', 'timeline',
  'next_step', 'office_visit', 'marketing', 'client_quality', 'client_type',
  'valuation', 'who_handles', 'agent_visit',
];

function qaKey(form: OwnerQaQuestion, service?: 'buy' | 'rent'): string {
  const slug = SPLIT_SLUGS[form];
  if (slug) return service === 'buy' || service === 'rent'
    ? `owner.qa.${slug}.${service}`
    : `owner.qa.${slug}`;
  return `owner.qa.${NEUTRAL_KEYS[form]}`;
}

function seedOwnerAsk(
  s: ChatSession,
  eb: number,
  opts: { state?: 'owner_checking' | 'time_confirm'; service?: 'buy' | 'rent' } = {},
): void {
  s.state = opts.state ?? 'owner_checking';
  s.slots.service = opts.service ?? 'buy';
  s.slots.propertyId = eb;
  s.slots.interestedPropertyId = eb;
  s.slots.currentBatch = [eb];
  s.slots.presentedIds = [eb];
  s.slots.visitTime = TERM;
  s.slots.ownerAskTime = TERM;
  // Client-side money counters must stay untouched by any owner Q&A turn.
  s.slots.feeRejections = 2;
  s.slots.provisionRejections = 1;
}

type HandlerFixture = ReturnType<typeof makeClassHandler>;

function addPendingCheck(h: HandlerFixture, chatId: string, eb: number): void {
  h.db.db.prepare(
    `INSERT INTO events (type, chat_id, eb, payload, status, created_at)
     VALUES ('owner_check_requested', ?, ?, ?, 'pending', ?)`,
  ).run(chatId, eb, JSON.stringify({ proposedTime: TERM }), Date.now() - 1000);
}

function pendingSnapshot(h: HandlerFixture, chatId: string): unknown {
  return h.db.db.prepare(
    `SELECT id, eb, status, payload FROM events
     WHERE chat_id = ? AND type = 'owner_check_requested' ORDER BY id`,
  ).all(chatId);
}

test('owner QA grammar: all 18 families detected across scripts and unseen shapes; non-QA stays out', () => {
  const samples: Array<[OwnerQaQuestion, string[]]> = [
    ['what_if_not_sold', [
      'ШТО АКО НЕ СЕ ПРОДАДЕ?', 'sto ako ne najdete kupuvac', 'what if it does not sell',
      'Што ако не успеете да го продадете?', 'Ако не го издадете, што ќе биде?',
      'Што ако не се најде купувач?', 'what if nobody buys it',
    ]],
    ['discount', [
      'ДАЛИ ИМА ПОПУСТ НА ПРОВИЗИЈАТА?', 'dali ima popust na provizijata',
      'can you lower the commission', 'Може ли помал процент?',
      'Намалете ја провизијата, ве молам', 'can we negotiate the fee',
    ]],
    ['legal_costs', [
      'КОЈ ГО ПЛАЌА НОТАРОТ?', 'koj go plakja notarot', 'who pays the notary',
      'Кој плаќа за нотар?', 'Колку е нотарот?', 'шо плаќам за адвокат',
    ]],
    ['payment_timing', [
      'КОГА ЌЕ ГИ ДОБИЈАМ ПАРИТЕ?', 'koga ke gi dobijam parite',
      'when will i get paid', 'Кога се исплаќа?', 'Кога ќе ми легнат парите?',
      'Кога ќе ми платат?', 'when will i receive my money',
    ]],
    ['contract_terms', [
      'КАКОВ ДОГОВОР ПОТПИШУВАМЕ?', 'kakov dogovor potpisuvame',
      'what contract do we sign', 'Колку долго трае договорот?',
      'Какви се условите на соработка?', 'услови на соработка',
    ]],
    ['agreed_price', [
      'ZA KOJA CENA SE DOGOVORIVME TOGAS ?', 'за која цена се договоривме тогаш?',
      'која е договорената чиста цена?', 'колку беше договорената цена',
      'what price did we agree on', 'what is the agreed price',
    ]],
    ['exclusivity', [
      'ДАЛИ Е ЕКСКЛУЗИВНО?', 'dali e ekskluzivno', 'is it exclusive',
      'Дали сум обврзан само со вас?', 'Дали можам сама да ја издадам?',
    ]],
    ['documents', [
      'КОИ ДОКУМЕНТИ МИ ТРЕБААТ?', 'koi dokumenti mi trebaat',
      'what documents do i need', 'Кои документи се бараат?',
      'Што ми треба од документи?',
    ]],
    ['commission', [
      'КОЛКУ Е ПРОВИЗИЈАТА?', 'kolku e provizijata', 'how much is your commission',
      'Колку е вашата провизија?', 'Колку наплаќате?', 'Што е провизија?',
      'Има ли провизија?', 'KAKVI SE USLOVITE ZA PROVIZIJATA',
      'KOLKU VI E PROCIZIJATA ?', 'KOLKU VI E PROVIZIJA ?',
    ]],
    ['timeline', [
      'КОЛКУ БРЗО ЌЕ СЕ ПРОДАДЕ?', 'kolku brzo ke se prodade',
      'how long will it take to sell', 'Колку трае продажбата?',
      'Колку брзо се продава?', 'Колку време е потребно за продажба?',
      'how soon can you sell it',
    ]],
    ['next_step', [
      'ШТО Е СЛЕДНИОТ ЧЕКОР?', 'sto e sledniot cekor', 'what is the next step',
      'Што треба да направам?', 'Што да направиме сега?',
    ]],
    ['office_visit', [
      'ДАЛИ ТРЕБА ДА ДОЈДАМ ВО КАНЦЕЛАРИЈА?', 'dali treba da dojdam vo kancelarija',
      'do i need to come to your office', 'Која е адресата на канцеларијата?',
      'Каде се наоѓа агенцијата?',
    ]],
    ['marketing', [
      'КАДЕ ЌЕ ГО ОБЈАВИТЕ?', 'kade ke go objavite', 'where will you advertise it',
      'Каде ќе се објавува станот?', 'Каде ќе се рекламира?',
    ]],
    ['client_quality', [
      'ДАЛИ КЛИЕНТИТЕ СЕ ПРОВЕРЕНИ?', 'dali klientite se provereni',
      'are your clients verified', 'Дали вашите клиенти се проверени?',
      'Дали се сериозни купувачите?',
    ]],
    ['client_type', [
      'КАКОВ ТИП НА КЛИЕНТИ ИМАТЕ?', 'kakov tip na klienti imate',
      'what type of clients do you have', 'Каков профил на клиенти нудите?',
    ]],
    ['valuation', [
      'КОЛКУ ВРЕДИ МОЈОТ СТАН?', 'kolku vredi mojot stan',
      'how much is my flat worth', 'Колку пари можам да добијам за станот?',
      'Проценете го станот, ве молам',
    ]],
    ['who_handles', [
      'КОЈ ЌЕ РАБОТИ СО МОЈОТ СТАН?', 'koj ke raboti so mojot stan',
      'who will handle my property', 'Кој ќе биде мојот агент?',
      'Кој ќе ме контактира?', 'Кој е задолжен за мојот стан?',
    ]],
    ['agent_visit', [
      'ДАЛИ ТИ ЌЕ ДОАЃАШ НА ПОСЕТА?', 'dali ti ke doagjas na poseta',
      'will you come to the viewing', 'Дали ти ќе дојдеш?',
      'Ќе дојдеш ли на посета?', 'Ќе ме водиш ли ти кај клиентите?',
    ]],
  ];
  for (const [form, messages] of samples) {
    for (const m of messages) {
      assert.equal(detectOwnerQaQuestion(m), form, `${form}: ${m}`);
      assert.equal(isOwnerQuestion(m), true, `isOwnerQuestion: ${m}`);
      assert.equal(detectOwnerVerdict(m, TERM), undefined, `QA is never a verdict: ${m}`);
      assert.equal(detectOwnerVerdict(m, TERM, { awaitingCleanPrice: true }), undefined,
        `QA is never a pending clean-price verdict: ${m}`);
    }
  }
  // Owner non-QA messages keep their own lanes (verdicts, hours, identity,
  // contact source, tenant ask, greetings, refusals, gone reports).
  const nonQa = [
    'MOZE VO SABOTA ?', 'PETOK VO 6 ?', 'OK', 'DA', 'NE', 'DOSTAPNA E DA',
    'NE MOZAM VO VTORNIK', 'NA RABOTA SUM', 'KOJA AGENCIJA STE VIE ?',
    'TOA E DENES TAKA ?', 'DALI PRASUVATE ZA DENES ?', 'DALI PRASUVATE ZA UTRE ?',
    'VO SABOTA RABOTITE ?', 'OD KADE VI E MOJOT BROJ ?',
    'KOGA SME KOMUNICIRALE ZA STANOT ?', 'KOJ SAKA DA JA IZNAJMI ?',
    'ZDRAVO', 'NE SAKAM', 'NE FALAM', 'PRODADEN E', 'NEMA', 'NE MI E DOSTAPNA',
    'ЌЕ РАЗГЛЕДАМ', 'АКО СЕ ПРОДАДЕ ЌЕ ВИ КАЖАМ', 'if it sells i will tell you',
    'NE SAKAM PROVIZIJA', 'ПРОВИЗИЈАТА НЕ ЈА ПРИФАЌАМ',
    'DALI PRASUVATE ZA DENES ?',
  ];
  for (const m of nonQa) {
    assert.equal(detectOwnerQaQuestion(m), undefined, `not QA: ${m}`);
  }
  // The normal visit verdict parser still reads a proposal.
  assert.notEqual(detectOwnerVerdict('MOZE VO SABOTA ?', TERM), undefined,
    'a visit proposal is still a verdict');
});

test('owner QA pools: frozen keys, contracts, single commission rule, no forbidden copy', () => {
  assert.equal(OWNER_QA_RULES.sale, OWNER_SALE_COMMISSION_RULE);
  assert.equal(OWNER_QA_RULES.rent, OWNER_RENT_COMMISSION_RULE);
  assert.match(OWNER_SALE_COMMISSION_RULE, /чиста(?:та)?\s+цена/u);
  assert.match(OWNER_SALE_COMMISSION_RULE, /разлика|над\s+неа/u);
  assert.ok(!/\d/u.test(OWNER_SALE_COMMISSION_RULE), 'the sale rule quotes no percentage or tier figure');
  assert.match(OWNER_RENT_COMMISSION_RULE, /50\s*%/u);
  assert.match(OWNER_RENT_COMMISSION_RULE, /1\.000/u);
  assert.match(OWNER_RENT_COMMISSION_RULE, /месечна\s+кирија/u);

  const fixedKeys = Object.keys(FIXED_SEEDS).filter(k => k.startsWith('owner.qa.')).sort();
  assert.deepEqual(fixedKeys, [...QA_KEYS].sort(), 'OWNER_QA_BANK_KEYS lists every owner.qa pool');
  assert.equal(QA_KEYS.length, 24, '24 owner-Q&A pools (17 families, 7 split by service)');
  const IMOT_RE = /(?:^|[^\p{L}])имот(?:от|ите|и)?(?![\p{L}])/iu;
  for (const key of QA_KEYS) {
    assert.ok(FROZEN_BANK_KEYS.has(key), `key must be frozen: ${key}`);
    const seeds = FIXED_SEEDS[key] ?? [];
    assert.ok(seeds.length >= 3, `${key}: at least 3 approved variants`);
    assert.ok(POOL_CONTRACTS[key], `${key}: has a pool contract`);
    assert.deepEqual(poolContractViolations(key), [], `${key}: every seed meets its contract`);
    for (const seed of seeds) {
      assert.ok(!seed.includes('?'), `${key}: declarative seed (handler appends the ask): ${seed}`);
      assert.ok(!/заинтересирани\s+за\s+соработка/iu.test(seed), `${key}: no cooperation re-ask: ${seed}`);
      assert.ok(!IMOT_RE.test(seed), `${key}: general noun is недвижност: ${seed}`);
      assert.ok(!/гарант[\p{L}]*\s+(?:дека\b|достап|слобод|најевтин|цен)/iu.test(seed),
        `${key}: no outcome guarantee in seed copy: ${seed}`);
      const digits = seed.match(/\d[\d.,]*/g) ?? [];
      for (const d of digits) {
        assert.ok(d === '50' || d === '1.000', `${key}: only the sanctioned commission figures: ${d} in ${seed}`);
      }
    }
  }
  for (const svc of ['buy', 'rent'] as const) {
    const rule = svc === 'buy' ? OWNER_SALE_COMMISSION_RULE : OWNER_RENT_COMMISSION_RULE;
    for (const family of ['commission', 'discount'] as const) {
      const key = qaKey(family, svc);
      for (const seed of FIXED_SEEDS[key] ?? []) {
        assert.ok(seed.includes(rule), `${key}: every variant carries the one ${svc} rule: ${seed}`);
      }
    }
  }
  // Cross-service contamination is rejected by the contracts themselves.
  assert.equal(matchesPoolContract('owner.qa.commission.rent', OWNER_SALE_COMMISSION_RULE), false);
  assert.equal(matchesPoolContract('owner.qa.commission.buy', OWNER_RENT_COMMISSION_RULE), false);
  // The bank constraint layer sanctions the 1.000 eur tier threshold only on
  // the rent rule keys; the sale keys stay figure-free.
  assert.deepEqual(constraintsFor('owner.qa.commission.rent').allowedAmounts, ['1000:eur']);
  assert.deepEqual(constraintsFor('owner.qa.discount.rent').allowedAmounts, ['1000:eur']);
  assert.deepEqual(constraintsFor('owner.qa.contractTerms.rent').allowedAmounts, ['1000:eur']);
  assert.deepEqual(constraintsFor('owner.qa.commission.buy').allowedAmounts, []);
  assert.deepEqual(constraintsFor('owner.qa.discount.buy').allowedAmounts, []);
});

test('owner QA builder maps every family to its approved pool; unknown service stays figure-free', () => {
  for (const form of ALL_FORMS) {
    if (form === 'agreed_price') {
      const answer = buildOwnerQaAnswer(form, { service: 'buy', cleanPrice: 182000, eb: 78 });
      assert.equal(answer, 'За Евидентен број 78 договорената чиста цена е 182.000 евра.');
      const rent = buildOwnerQaAnswer(form, { service: 'rent', cleanPrice: 450, eb: 79 });
      assert.equal(rent, 'За Евидентен број 79 договорената чиста месечна кирија е 450 евра.');
      const none = buildOwnerQaAnswer(form, { service: 'buy', eb: 78 });
      assert.match(none, /За Евидентен број 78 немам запишана чиста цена/u);
      assert.ok(!/\d{3}/u.test(none), `no made-up figure without a clean price: ${none}`);
      continue;
    }
    if (SPLIT_SLUGS[form]) {
      for (const svc of ['buy', 'rent'] as const) {
        const key = qaKey(form, svc);
        const answer = buildOwnerQaAnswer(form, { service: svc });
        assert.ok(matchesPoolContract(key, answer), `${key}: contract: ${answer}`);
        assert.ok((FIXED_SEEDS[key] ?? []).includes(answer), `${key}: served from its fixed seed pool: ${answer}`);
      }
      const neutral = buildOwnerQaAnswer(form, {});
      assert.ok(neutral.length >= 10, `${form}: neutral fallback exists`);
      assert.ok(!/\d/u.test(neutral), `${form}: unknown-service fallback quotes no figure: ${neutral}`);
    } else {
      const key = qaKey(form);
      const answer = buildOwnerQaAnswer(form);
      assert.ok(matchesPoolContract(key, answer), `${key}: contract: ${answer}`);
      assert.ok((FIXED_SEEDS[key] ?? []).includes(answer), `${key}: served from its fixed seed pool: ${answer}`);
    }
  }
  assert.match(buildOwnerQaAnswer('commission', {}), /продажба или издавање/u);
});

test('owner QA end-to-end: every family answers the owner, appends the pending ask, keeps state/counters/check intact', async () => {
  const h = makeClassHandler('owner-qa-e2e', ROWS);
  const cases: Array<[OwnerQaQuestion, string]> = [
    ['what_if_not_sold', 'ШТО АКО НЕ СЕ ПРОДАДЕ?'],
    ['discount', 'ДАЛИ ИМА ПОПУСТ НА ПРОВИЗИЈАТА?'],
    ['legal_costs', 'КОЈ ГО ПЛАЌА НОТАРОТ?'],
    ['payment_timing', 'КОГА ЌЕ ГИ ДОБИЈАМ ПАРИТЕ?'],
    ['contract_terms', 'КАКОВ ДОГОВОР ПОТПИШУВАМЕ?'],
    ['agreed_price', 'ZA KOJA CENA SE DOGOVORIVME TOGAS ?'],
    ['exclusivity', 'ДАЛИ Е ЕКСКЛУЗИВНО?'],
    ['documents', 'КОИ ДОКУМЕНТИ МИ ТРЕБААТ?'],
    ['commission', 'КОЛКУ Е ПРОВИЗИЈАТА?'],
    ['timeline', 'КОЛКУ БРЗО ЌЕ СЕ ПРОДАДЕ?'],
    ['next_step', 'ШТО Е СЛЕДНИОТ ЧЕКОР?'],
    ['office_visit', 'ДАЛИ ТРЕБА ДА ДОЈДАМ ВО КАНЦЕЛАРИЈА?'],
    ['marketing', 'КАДЕ ЌЕ ГО ОБЈАВИТЕ?'],
    ['client_quality', 'ДАЛИ КЛИЕНТИТЕ СЕ ПРОВЕРЕНИ?'],
    ['client_type', 'КАКОВ ТИП НА КЛИЕНТИ ИМАТЕ?'],
    ['valuation', 'КОЛКУ ВРЕДИ МОЈОТ СТАН?'],
    ['who_handles', 'КОЈ ЌЕ РАБОТИ СО МОЈОТ СТАН?'],
    ['agent_visit', 'ДАЛИ ТИ ЌЕ ДОАЃАШ НА ПОСЕТА?'],
  ];
  for (let i = 0; i < cases.length; i++) {
    const [form, message] = cases[i]!;
    const chatId = `owner-qa-e2e-${i}`;
    const s = freshSession('test', chatId);
    seedOwnerAsk(s, 78);
    h.sessions.set(s);
    addPendingCheck(h, chatId, 78);
    const beforePending = pendingSnapshot(h, chatId);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb: 78 });
    assert.equal(res.effect, 'answered', `${form}: ${JSON.stringify(res)}`);
    const reply = res.replyText ?? '';
    if (form === 'agreed_price') {
      assert.match(reply, /За Евидентен број 78 договорената чиста цена е 182\.000 евра\./u,
        `${form}: stored clean price is answered: ${reply}`);
      assert.doesNotMatch(reply, /КАКОВ ДОГОВОР|условите на соработка/u,
        `${form}: never the generic contract-terms pool: ${reply}`);
    } else {
      const key = qaKey(form, 'buy');
      assert.ok(matchesPoolContract(key, reply), `${form}: answer meets ${key} contract: ${reply}`);
    }
    assert.match(reply, /Прашав дали/u, `${form}: repeats the pending ask: ${reply}`);
    assert.ok(reply.trim().endsWith('?'), `${form}: ends on the ask question: ${reply}`);
    assert.equal(h.sent.join('\n').trim(), '', `${form}: the client hears nothing`);
    const live = h.sessions.get(chatId)!;
    assert.equal(live.state, 'owner_checking', `${form}: state unchanged`);
    assert.equal(live.slots.feeRejections, 2, `${form}: visit-fee counter untouched`);
    assert.equal(live.slots.provisionRejections, 1, `${form}: commission counter untouched`);
    assert.equal(live.slots.propertyId, 78, `${form}: subject flat unchanged`);
    assert.deepEqual(pendingSnapshot(h, chatId), beforePending, `${form}: pending check unchanged`);
  }
});

test('owner QA binds sale/rent facts to the SUBJECT property service, not the client lane or a sibling flat', async () => {
  const h = makeClassHandler('owner-qa-service', ROWS);

  // Client lane says buy, but the subject flat EB 79 is a rent listing.
  const c1 = 'owner-qa-service-rent-subject';
  const s1 = freshSession('test', c1);
  seedOwnerAsk(s1, 79, { service: 'buy' });
  h.sessions.set(s1);
  h.sent.length = 0;
  const r1 = await h.handler.ownerMessage(c1, 'КОЛКУ Е ПРОВИЗИЈАТА?', { eb: 79 });
  const rep1 = r1.replyText ?? '';
  assert.equal(r1.effect, 'answered');
  assert.ok(matchesPoolContract('owner.qa.commission.rent', rep1), `rent subject uses rent rule: ${rep1}`);
  assert.ok(rep1.includes(OWNER_RENT_COMMISSION_RULE), `rent rule text: ${rep1}`);
  assert.ok(!rep1.includes(OWNER_SALE_COMMISSION_RULE), `sale rule absent: ${rep1}`);
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');

  // Client lane says rent, but the subject flat EB 78 is a sale listing.
  const c2 = 'owner-qa-service-buy-subject';
  const s2 = freshSession('test', c2);
  seedOwnerAsk(s2, 78, { service: 'rent' });
  h.sessions.set(s2);
  h.sent.length = 0;
  const r2 = await h.handler.ownerMessage(c2, 'КОЛКУ Е ПРОВИЗИЈАТА?', { eb: 78 });
  const rep2 = r2.replyText ?? '';
  assert.equal(r2.effect, 'answered');
  assert.ok(matchesPoolContract('owner.qa.commission.buy', rep2), `buy subject uses sale rule: ${rep2}`);
  assert.ok(rep2.includes(OWNER_SALE_COMMISSION_RULE), `sale rule text: ${rep2}`);
  assert.ok(!rep2.includes(OWNER_RENT_COMMISSION_RULE), `rent rule absent: ${rep2}`);

  // Parallel owners in ONE chat: each answer follows the EB being answered.
  const c3 = 'owner-qa-service-parallel';
  const s3 = freshSession('test', c3);
  seedOwnerAsk(s3, 78, { service: 'buy' });
  h.sessions.set(s3);
  addPendingCheck(h, c3, 78);
  addPendingCheck(h, c3, 79);
  const pBuy = await h.handler.ownerMessage(c3, 'КОЛКУ Е ПРОВИЗИЈАТА?', { eb: 78 });
  const pRent = await h.handler.ownerMessage(c3, 'КОЛКУ Е ПРОВИЗИЈАТА?', { eb: 79 });
  assert.ok(matchesPoolContract('owner.qa.commission.buy', pBuy.replyText ?? ''),
    `parallel EB 78 sale: ${pBuy.replyText}`);
  assert.ok(matchesPoolContract('owner.qa.commission.rent', pRent.replyText ?? ''),
    `parallel EB 79 rent: ${pRent.replyText}`);
  assert.equal(h.sessions.get(c3)?.slots.service, 'buy', 'the client lane service is not overwritten');
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');
});

test('owner QA keeps time_confirm and its pending ask; owner_checking with no term asks availability+term', async () => {
  const h = makeClassHandler('owner-qa-states', ROWS);

  const c1 = 'owner-qa-time-confirm';
  const s1 = freshSession('test', c1);
  seedOwnerAsk(s1, 79, { state: 'time_confirm', service: 'buy' });
  h.sessions.set(s1);
  addPendingCheck(h, c1, 79);
  const beforePending = pendingSnapshot(h, c1);
  h.sent.length = 0;
  const r1 = await h.handler.ownerMessage(c1, 'КОЛКУ Е ПРОВИЗИЈАТА?', { eb: 79 });
  const rep1 = r1.replyText ?? '';
  assert.equal(r1.effect, 'answered');
  assert.ok(matchesPoolContract('owner.qa.commission.rent', rep1), `time_confirm rent answer: ${rep1}`);
  assert.match(rep1, /Прашав дали Ви одговара посета во/u, `repeats the pending term ask: ${rep1}`);
  assert.match(rep1, /Дали е слободен тој термин\?/u, `ends on the term question: ${rep1}`);
  assert.equal(r1.state, 'time_confirm', 'reported state preserved');
  assert.equal(h.sessions.get(c1)?.state, 'time_confirm', 'session state preserved');
  assert.equal(h.sessions.get(c1)?.slots.feeRejections, 2, 'fee counter untouched');
  assert.equal(h.sessions.get(c1)?.slots.provisionRejections, 1, 'provision counter untouched');
  assert.deepEqual(pendingSnapshot(h, c1), beforePending, 'pending check unchanged');
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');

  const c2 = 'owner-qa-no-term';
  const s2 = freshSession('test', c2);
  seedOwnerAsk(s2, 78);
  s2.slots.visitTime = undefined;
  s2.slots.ownerAskTime = undefined;
  h.sessions.set(s2);
  addPendingCheck(h, c2, 78);
  const before2 = pendingSnapshot(h, c2);
  h.sent.length = 0;
  const r2 = await h.handler.ownerMessage(c2, 'ДАЛИ Е ЕКСКЛУЗИВНО?', { eb: 78 });
  const rep2 = r2.replyText ?? '';
  assert.equal(r2.effect, 'answered');
  assert.ok(matchesPoolContract('owner.qa.exclusivity', rep2), `no-term exclusivity answer: ${rep2}`);
  assert.match(rep2,
    /Прашав дали е достапна недвижноста \(Евидентен број 78\) за посета\. Дали е слободна, и кој термин Ви одговара\?/u,
    `no-term ask repeated: ${rep2}`);
  assert.equal(h.sessions.get(c2)?.state, 'owner_checking', 'state unchanged');
  assert.deepEqual(pendingSnapshot(h, c2), before2, 'pending check unchanged');
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');
});

test('owner QA bypasses a pending clean-price question even when the question contains a figure', async () => {
  const h = makeClassHandler('owner-qa-pending-price', ROWS);
  const chatId = 'owner-qa-pending-price';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 79, { service: 'buy' });
  s.slots.ownerPendingQuestion = {
    kind: 'clean_price', eb: 79, askedAt: Date.now() - 5000, baselineClean: 150000,
  };
  const pendingQuestion = { ...s.slots.ownerPendingQuestion };
  h.sessions.set(s);
  addPendingCheck(h, chatId, 79);
  const beforePending = pendingSnapshot(h, chatId);
  h.sent.length = 0;
  const message = 'КОЛКУ Е ПРОВИЗИЈАТА, 1500?';
  assert.equal(h.handler.ownerPendingPriceVerdict(chatId, 79, message), undefined,
    'a QA question is not a pending clean-price answer');
  const res = await h.handler.ownerMessage(chatId, message, { eb: 79 });
  const reply = res.replyText ?? '';
  assert.equal(res.effect, 'answered', `QA answered, not a price verdict: ${JSON.stringify(res)}`);
  assert.ok(matchesPoolContract('owner.qa.commission.rent', reply), `commission answer: ${reply}`);
  assert.match(reply, /Прашав дали Ви одговара посета во/u, `pending ask repeated: ${reply}`);
  const live = h.sessions.get(chatId)!;
  assert.equal(live.state, 'owner_checking', 'state unchanged');
  assert.deepEqual(live.slots.ownerPendingQuestion, pendingQuestion, 'pending clean-price question survives');
  assert.deepEqual(pendingSnapshot(h, chatId), beforePending, 'pending owner check survives');
  assert.equal(live.slots.feeRejections, 2, 'fee counter untouched');
  assert.equal(live.slots.provisionRejections, 1, 'provision counter untouched');
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');
});

test('owner QA with unknown service uses a neutral figure-free answer, then repeats the ask', async () => {
  const h = makeClassHandler('owner-qa-no-service', []);
  const chatId = 'owner-qa-no-service';
  const s = freshSession('test', chatId);
  s.state = 'owner_checking';
  h.sessions.set(s);
  h.sent.length = 0;
  const res = await h.handler.ownerMessage(chatId, 'КОЛКУ Е ПРОВИЗИЈАТА?');
  const reply = res.replyText ?? '';
  assert.equal(res.effect, 'answered', `answered without a property: ${JSON.stringify(res)}`);
  assert.match(reply, /продажба или издавање/u, `neutral service fallback: ${reply}`);
  assert.ok(!/\d/u.test(reply), `no commission figures when service is unknown: ${reply}`);
  assert.match(reply, /Прашав дали е достапна недвижноста/u, `pending ask repeated: ${reply}`);
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', 'state unchanged');
  assert.equal(h.sent.join('\n').trim(), '', 'client hears nothing');
});

test('TUI sync seam answers owner QA directly and uses session.slots.service when no feed row is cached', async () => {
  const h = makeClassHandler('owner-qa-tui', ROWS);
  const chatId = 'owner-qa-tui-1';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 78);
  h.sessions.set(s);
  await h.handler.ownerMessage(chatId, 'КОЛКУ Е ПРОВИЗИЈАТА?', { eb: 78 });
  const reply = h.handler.ownerQuestionReply(chatId, 'ДАЛИ Е ЕКСКЛУЗИВНО?', 78);
  assert.ok(reply && matchesPoolContract('owner.qa.exclusivity', reply), `sync exclusivity reply: ${reply}`);
  assert.match(reply!, /Прашав дали Ви одговара посета/u, `sync repeat ask: ${reply}`);
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', 'sync state unchanged');

  const h2 = makeClassHandler('owner-qa-tui2', []);
  const chat2 = 'owner-qa-tui-2';
  const s2 = freshSession('test', chat2);
  seedOwnerAsk(s2, 79, { service: 'rent' });
  h2.sessions.set(s2);
  const rent = h2.handler.ownerQuestionReply(chat2, 'КОЛКУ Е ПРОВИЗИЈАТА?', 79);
  assert.ok(rent && matchesPoolContract('owner.qa.commission.rent', rent), `sync service fallback: ${rent}`);
  assert.ok(rent!.includes(OWNER_RENT_COMMISSION_RULE), `sync rent rule: ${rent}`);
  assert.equal(h2.sessions.get(chat2)?.state, 'owner_checking', 'sync state unchanged');
});

test('legacy owner lanes stay untouched: agency identity, contact source, and the fallback ask', async () => {
  const h = makeClassHandler('owner-qa-legacy', ROWS);
  const ask = async (chatId: string, message: string) => {
    const s = freshSession('test', chatId);
    seedOwnerAsk(s, 78);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb: 78 });
    return { res, sent: h.sent.join('\n').trim() };
  };

  const agency = await ask('legacy-agency', 'КОЈА АГЕНЦИЈА СТЕ ВИЕ ?');
  assert.equal(agency.res.effect, 'answered');
  assert.ok((agency.res.replyText ?? '').includes(AGENCY_IDENTITY_ANSWER), `agency identity kept: ${agency.res.replyText}`);
  assert.match(agency.res.replyText ?? '', /Прашав дали/u);
  assert.equal(agency.sent, '', 'client hears nothing');

  const contact = await ask('legacy-contact', 'OD KADE VI E MOJOT BROJ ?');
  assert.equal(contact.res.effect, 'answered');
  assert.match(contact.res.replyText ?? '', /Вашите податоци се во системот на агенцијата/u);
  // OPERATOR RULE (live [20:01]): the fact answer keeps the pending visit-term
  // question attached — the owner must not forget the reason of the contact.
  assert.match(contact.res.replyText ?? '', /Прашав дали/u, 'fact answer carries the pending ask');
  assert.equal(contact.sent, '', 'client hears nothing');

  const unknown = await ask('legacy-unknown', 'ШТО Е ОВА ?');
  assert.equal(unknown.res.effect, 'answered');
  assert.match(unknown.res.replyText ?? '', /Прашав дали/u, 'unknown owner question keeps the ask fallback');
  assert.equal(unknown.sent, '', 'client hears nothing');
});

test('class-table training set includes the owner-qa class rows in train and eval', () => {
  const report = fs.readFileSync(path.join(process.cwd(), 'training/class-table-training-set-report.md'), 'utf8');
  assert.match(report, /\| owner-qa \| \d+ \|/u, 'report counts owner-qa rows');
  assert.match(report, /\| route_to_class:owner-qa \| \d+ \|/u, 'report counts owner-qa labels');
  assert.match(report, /\| owner-qa \| owner-qa:commission \| (?:train|eval) \|/u, 'commission semantic group in split table');
  const jsonl = fs.readFileSync(path.join(process.cwd(), 'training/class-table-training-set.jsonl'), 'utf8');
  const ownerRows = jsonl
    .split('\n')
    .filter(line => line.includes('"class":"owner-qa"'))
    .map(line => JSON.parse(line) as {
      class: string; state: string; verified_label: string; source: string; split: string;
    });
  assert.ok(ownerRows.length > 0, 'owner-qa rows exist in the training set');
  const splits = new Set(ownerRows.map(r => r.split));
  assert.ok(splits.has('train') && splits.has('eval'), 'both train and eval splits are present');
  for (const row of ownerRows) {
    assert.equal(row.class, 'owner-qa');
    assert.equal(row.state, 'owner_checking');
    assert.equal(row.verified_label, 'route_to_class:owner-qa');
    assert.equal(row.source, 'class_table');
  }
});
