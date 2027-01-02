/**
 * CLASS — OWNER ANAPHORIC “WHEN WAS THAT?” FOLLOW-UP AFTER A FACT ANSWER.
 *
 * The owner asked «КАКО СТЕ ДОШЛЕ ДО МЕНЕ ?»; Lina answered that his data are
 * in the agency system as owner of the flat with a serious client interest.
 * The owner then asked «КОГА БИЛО ТОА ?» ("when was that?") and got the visit
 * term question back instead of the recorded fact: the property entered the
 * system on its createdAt date, when the owner gave cooperation consent.
 *
 * The fix is a whole-message anaphoric-when grammar (when-word + copula/past
 * + demonstrative/pronoun, both scripts and English) mapped to the existing
 * communication-date family; the answer names the recorded entry date and
 * keeps the pending visit-term question on the same turn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../src/fsm/session';
import type { Property } from '../src/data/properties';
import { makeClassHandler } from './class-table-harness';
import {
  detectOwnerVerdict,
  detectOwnerCommunicationDateQuestion,
  detectOwnerContactSourceQuestion,
} from '../src/llm/deterministic';

const ENTERED = '2025-10-24T23:20:45.082631+00:00';
const DATE = '24.10.2025';
const DATE_RE = /Вашата недвижност е внесена во системот на 24\.10\.2025 кога сте дале согласност за соработка\./u;
const PENDING_ASK_RE = /Прашав дали Ви одговара посета во/u;
const TERM_Q_RE = /Дали е слободен тој термин\?/u;

const ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640, cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', createdAt: ENTERED } as Property,
];

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = 'Вторник, 05.01.2027 во 18:00';
  s.slots.ownerAskTime = 'Вторник, 05.01.2027 во 18:00';
}

test('anaphoric when-follow-up class table: every short “when was that” shape resolves to the entry-date family', () => {
  const rows = [
    'КОГА БИЛО ТОА ?',
    'КОГА БИЛО ТОА',
    'Кога беше тоа?',
    'кога е тоа',
    'од кога е тоа',
    'кога тоа',
    'кога се случи тоа',
    'кога се случило тоа',
    'KOGA BILO TOA ?',
    'koga beshe toa',
    'koga e toa',
    'when was that?',
    'when was that',
    'when was it?',
    'when did that happen?',
    'when did that happen',
  ];
  for (const m of rows) {
    assert.equal(detectOwnerCommunicationDateQuestion(m), true, `date follow-up: ${m}`);
    assert.equal(detectOwnerContactSourceQuestion(m), false, `not contact source: ${m}`);
    assert.equal(detectOwnerVerdict(m, 'Вторник, 05.01.2027 во 18:00'), undefined, `never a visit verdict: ${m}`);
  }
  const notRows = [
    'when can we visit',
    'кога може да се види станот',
    'кога е достапен станот',
    'KOGA MOZE DA SE VIDI STANOT ?',
    'MOZE VO SABOTA ?',
  ];
  for (const m of notRows) {
    assert.equal(detectOwnerCommunicationDateQuestion(m), false, `not the anaphoric class: ${m}`);
  }
});

test('two-turn owner conversation: contact source then «КОГА БИЛО ТОА ?» answers the entry date and re-asks the term', async () => {
  const h = makeClassHandler('owner-anaphoric-when', ROWS);
  const chatId = 'owner-anaphoric-when';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s);
  h.sessions.set(s);
  h.sent.length = 0;

  const first = await h.handler.ownerMessage(chatId, 'КАКО СТЕ ДОШЛЕ ДО МЕНЕ ?', { eb: 78 });
  assert.equal(first.effect, 'answered', `turn 1 answered: ${JSON.stringify(first)}`);
  assert.match(first.replyText ?? '', /Вашите податоци се во системот на агенцијата/u, `contact fact: ${first.replyText}`);
  assert.match(first.replyText ?? '', PENDING_ASK_RE, `turn 1 carries the pending visit-term ask: ${first.replyText}`);
  assert.match(first.replyText ?? '', /Вторник, 05\.01\.2027 во 18:00/u, `the asked term is named: ${first.replyText}`);
  assert.match(first.replyText ?? '', TERM_Q_RE, `the question part stays: ${first.replyText}`);
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing');

  for (const message of ['КОГА БИЛО ТОА ?', 'koga bilo toa?', 'when was that?']) {
    const follow = await h.handler.ownerMessage(chatId, message, { eb: 78 });
    assert.equal(follow.effect, 'answered', `${message}: follow-up answered: ${JSON.stringify(follow)}`);
    assert.match(follow.replyText ?? '', DATE_RE, `${message}: entry date answer: ${follow.replyText}`);
    assert.match(follow.replyText ?? '', PENDING_ASK_RE, `${message}: pending term ask is re-added: ${follow.replyText}`);
    assert.match(follow.replyText ?? '', TERM_Q_RE, `${message}: ends with the term question: ${follow.replyText}`);
    assert.doesNotMatch(follow.replyText ?? '', /Не разбрав/u, `${message}: not a fallback: ${follow.replyText}`);
  }
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing on any owner question');
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', 'the owner check stays open');
});
