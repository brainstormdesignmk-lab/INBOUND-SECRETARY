/**
 * CLASS availability-followup (the 2026-12-26 case 2 capture).
 *
 * After the availability ack («Според податокот ... достапен ... Дали да го
 * контактирам сопственикот ...?») the client follows up with a verify / status
 * / contact go-ahead («PROVERI STO E KAKO E», «KONTAKTIRAJ GO OBAVEZNO»,
 * «ПРАШАЈ ЗА НЕГО» ...). These messages were the old owner-contact protocol
 * (contact the owner BEFORE the visit fee) and one of them hit the OFFTOPIC
 * redirect because «како е» read as small talk. They must behave like every
 * other visit request: the visit fee is disclosed FIRST, then the standard
 * fee → contact → time → owner-confirm protocol runs.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-availability-followup-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, loadTypoFile, tableRows, POOL, seedCards } from '../class-table-harness';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { detectOfftopic, detectAvailabilityAsk } from '../../src/llm/deterministic';

const RENT_76: Property = {
  eb: 76, id: 76, location: 'Центар', address: 'УЛ. Х 1', price: 300,
  cleanPrice: 300, bedrooms: 1, sqm: 30, size: '30 м²', service: 'rent',
  studio: true, dostapnoOd: '2026-02-06',
} as Property;

const rows = tableRows(loadTypoFile('availability-followup'));

function seedFollowup(eb: number, service: 'buy' | 'rent'): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    seedCards(s, [eb]);
    s.state = 'closing';
    s.slots.service = service;
    s.slots.propertyId = eb;
    s.slots.interestedPropertyId = eb;
    s.slots.askedEb = eb;
    s.slots.currentBatch = [eb];
    s.slots.presentedIds = [eb];
    s.slots.describedEbs = [eb];
    s.slots.servedSet = [eb];
    s.slots.lastServedEntities = [{ type: 'property', propertyId: eb }];
    s.slots.ownerContactPending = true;
    s.turnSeq = 5;
  };
}

test('availability-followup class table: every row discloses the visit fee first, never the off-topic redirect or an owner contact', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-avail-followup', POOL);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, (/(?:^|[^\p{L}])[\u0400-\u04FF]/u.test(row.variant) ? 'Cyrillic' : 'Latin'),
          `script column matches the typed variant: ${label}`);
        const h2 = makeClassHandler(`ct-avail-followup-${i}`, POOL);
        const { reply, s } = await h2.run(seedFollowup(74, 'buy'), row.variant);
        assert.equal(s.state, 'closing', `state stays closing: ${label}`);
        assert.equal(s.slots.feeDisclosed, true, `the fee is disclosed: ${label}`);
        assert.equal(s.slots.ownerContactPending, false, `the owner contact waits for the fee: ${label}`);
        assert.equal(s.slots.visitWanted, true, `the visit request is armed: ${label}`);
        assert.ok((s.slots.visitEbs ?? []).includes(74), `the visit set carries EB 74: ${label}`);
        assert.match(reply, /500 денари|10 евра/iu, `the client hears the visit fee: ${label} -> ${reply.slice(0, 200)}`);
        assert.doesNotMatch(reply, /Мојата цел|Одете на темата/iu, `never the off-topic redirect: ${label}`);
        assert.doesNotMatch(reply, /е контактиран и чекам/u, `never the old owner-contact waiting copy: ${label}`);
        assert.equal(s.slots.feeRejections ?? 0, 0, `a go-ahead never burns a fee rung: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('case 2 replay [08:26]: «DALI E DOSTAPEN 76 ?» then «PROVERI STO E KAKO E» gets the rent visit fee, not the off-topic redirect', async () => {
  assert.equal(detectOfftopic('PROVERI STO E KAKO E'), false, 'the how-is follow-up is business, not small talk');
  assert.equal(detectOfftopic('PROVERI STO E KAKO E?'), false, 'the how-is follow-up with punctuation is business');
  assert.equal(detectOfftopic('КАКО СИ?'), false, 'a pure greeting keeps the greeting lane');
  assert.equal(detectOfftopic('ШТО ПРАВИШ?'), true, 'small talk still redirects');
  assert.equal(detectOfftopic('КАКО Е ВРЕМЕТО ДЕНЕС?'), true, 'weather small talk still redirects');
  assert.equal(detectOfftopic('DALI MOZE UTRE POSETA?'), false, 'a visit-tomorrow question is never weather small talk');
  assert.equal(detectOfftopic('КОЕ ВРЕМЕ ВИ ОДГОВАРА?'), false, 'a visit-time question is never weather small talk');

  const rowsIn = [...POOL.filter(p => p.eb !== 76), RENT_76];
  const h = makeClassHandler('ct-avail-replay-76', rowsIn);
  const chatId = 'ct-avail-replay-76';
  h.sessions.set(freshSession('test', chatId));
  await h.handler.handle('test', chatId, 'DALI E DOSTAPEN 76 ?');
  let s = h.sessions.get(chatId)!;
  assert.equal(s.state, 'closing', 'the availability ack leaves the chat in closing');
  assert.equal(s.slots.ownerContactPending, true, 'the ack proposes the owner contact');
  const ack = s.history.filter(m => m.role === 'assistant').at(-1)?.text ?? '';
  assert.match(ack, /достап/iu, `the ack answers availability: ${ack.slice(0, 200)}`);
  assert.doesNotMatch(ack, /300 денари|5 евра/iu, `the ack never discloses the fee: ${ack.slice(0, 200)}`);

  await h.handler.handle('test', chatId, 'PROVERI STO E KAKO E');
  s = h.sessions.get(chatId)!;
  const reply = s.history.filter(m => m.role === 'assistant').at(-1)?.text ?? '';
  assert.match(reply, /300 денари|5 евра/iu, `the rent fee is disclosed: ${reply.slice(0, 240)}`);
  assert.doesNotMatch(reply, /Мојата цел|Отедете на темата/iu, `not the off-topic redirect: ${reply.slice(0, 240)}`);
  assert.doesNotMatch(reply, /е контактиран и чекам/u, `the owner is not contacted before the fee: ${reply.slice(0, 240)}`);
  assert.equal(s.slots.feeDisclosed, true, 'the fee disclosure is remembered');
  assert.equal(s.slots.ownerContactPending, false, 'the pending owner contact is consumed by the fee ask');
  assert.equal(s.slots.service, 'rent', 'the rent service stays on the session');
  assert.equal(s.slots.feeRejections ?? 0, 0, 'the disclosure burns no fee rung');
});

test('cases 3-7 replay: the other go-ahead shapes also get the fee ask (not the old owner-contact flow)', async () => {
  const rowsIn = [...POOL.filter(p => p.eb !== 76), RENT_76];
  const msgs = [
    'PROVERI DOSTAPNOST PA KAZI MI',
    'ПРОВЕРИ МОЛКИМ ТЕ ПА КАЖИ',
    'ПА ВИДИ КАКО СТОЈАТ СТВАРИТЕ ПА КАЖИ МИ',
    'KONTAKTIRAJ GO OBAVEZNO',
    'DA DA , VIDI STO E SO NEJZE',
    'KONTAKTIRAJ GO , PRASAJ KAKO STOJAT RABOTITE',
    'ПРАШАЈ ЗА НЕГО',
  ];
  for (const msg of msgs) {
    const h = makeClassHandler('ct-avail-case', rowsIn);
    const { reply, s } = await h.run(seedFollowup(76, 'rent'), msg);
    assert.equal(s.state, 'closing', `${msg}: stays closing`);
    assert.equal(s.slots.feeDisclosed, true, `${msg}: the fee is disclosed`);
    assert.equal(s.slots.ownerContactPending, false, `${msg}: owner contact waits for the fee`);
    assert.match(reply, /300 денари|5 евра/iu, `${msg}: the rent fee is asked -> ${reply.slice(0, 200)}`);
    assert.doesNotMatch(reply, /е контактиран и чекам/u, `${msg}: no owner contact before the fee`);
  }
});

test('availability asks from the removed class stay on the standard availability lane (no fee, no owner contact)', async () => {
  const phrases = [
    'дали е сè уште за продажба',
    'дали се продава уште тоа',
    'дали се продава уште станот',
    'dali e se uste za prodazba',
    'dali se prodava uste toa',
    'дали е уште достапно',
    'дали е уште достапен',
    'dali e uste dostapno',
    'достапно ли е уште',
    'dostapno li e uste',
    'дали е сè уште достапна',
  ];
  const rowsIn = [...POOL.filter(p => p.eb !== 76), RENT_76];
  for (const msg of phrases) {
    assert.equal(detectAvailabilityAsk(msg), true, `${msg}: the standard availability detector owns it`);
    const h = makeClassHandler('ct-avail-old-phrase', rowsIn);
    const { reply, s } = await h.run(seedFollowup(76, 'rent'), msg);
    assert.equal(s.state, 'closing', `${msg}: stays closing`);
    assert.equal(s.slots.ownerContactPending, true, `${msg}: the ack asks for owner-contact consent`);
    assert.notEqual(s.slots.feeDisclosed, true, `${msg}: an availability question never discloses the fee`);
    assert.doesNotMatch(reply, /300 денари|5 евра|500 денари|10 евра/iu, `${msg}: no fee in the availability ack: ${reply.slice(0, 200)}`);
    assert.doesNotMatch(reply, /е контактиран и чекам/u, `${msg}: no owner contact before the consent: ${reply.slice(0, 200)}`);
    assert.match(reply, /достап|се води/u, `${msg}: the ack answers availability: ${reply.slice(0, 200)}`);
    assert.match(reply, /Дали да го контактирам сопственикот/u, `${msg}: the ack asks for owner-contact consent: ${reply.slice(0, 200)}`);
  }
});

test('old owner-contact protocol gone: full fee → contact → time → owner-confirm flow still runs from case 8', async () => {
  const h = makeClassHandler('ct-avail-flow', POOL);
  const chatId = 'ct-avail-flow';
  const s0 = freshSession('test', chatId);
  seedFollowup(74, 'buy')(s0);
  h.sessions.set(s0);
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => { asks.push({ eb, q }); };
  await h.handler.handle('test', chatId, 'KONTAKTIRAJ GO , PRASAJ KAKO STOJAT RABOTITE');
  let s = h.sessions.get(chatId)!;
  const fee = s.history.filter(m => m.role === 'assistant').at(-1)?.text ?? '';
  assert.match(fee, /500 денари|10 евра/iu, `the visit fee comes first: ${fee.slice(0, 200)}`);
  assert.equal(asks.length, 0, 'the owner is not contacted before the fee agreement');
  await h.handler.handle('test', chatId, 'DA, SE SOGLASUVAM');
  s = h.sessions.get(chatId)!;
  assert.equal(s.slots.viewingFeeAgreed, true, 'the fee agreement is recorded');
  // The contact lane asks for name + phone; supply them.
  const contactAsk = s.history.filter(m => m.role === 'assistant').at(-1)?.text ?? '';
  assert.match(contactAsk, /име|телефон|контакт/iu, `the contact ask follows the fee: ${contactAsk.slice(0, 200)}`);
});
