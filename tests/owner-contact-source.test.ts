/**
 * CLASS — OWNER CONTACT SOURCE / PROPERTY ENTRY DATE (the 18:01 capture, EB 69).
 *
 * The owner asked «OD KADE VI E MOJOT BROJ ?» and Lina repeated the visit-term
 * question instead of answering that his data are in the agency system as the
 * owner of the property with that EB. The follow-up asks when the agency
 * communicated with him about the flat/house/business premises/plot: the answer
 * is the property's entry date in the system when he gave cooperation consent.
 *
 * These tests pin the productive grammar (unseen word orders, property nouns,
 * scripts, English), the two-turn replay, EB binding among parallel owner
 * checks, the feed createdAt contract, and the no-client-notification rule.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { freshSession, type ChatSession } from '../src/fsm/session';
import { mapRow, type Property } from '../src/data/properties';
import { makeClassHandler } from './class-table-harness';
import {
  detectOwnerContactSourceQuestion,
  detectOwnerCommunicationDateQuestion,
  detectOwnerVerdict,
} from '../src/llm/deterministic';

const ENTERED_69 = '2025-10-24T23:20:45.082631+00:00';
const ENTERED_66 = '2025-10-13T18:29:52.842028+00:00';
const DATE_69 = '24.10.2025';

const ROWS: Property[] = [
  { eb: 69, id: 69, location: 'Центар', address: 'УЛ. Б 2', price: 99000, cleanPrice: 97000, bedrooms: 2, sqm: 51, size: '51 м²', service: 'buy', createdAt: ENTERED_69 } as Property,
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, cleanPrice: 134300, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', createdAt: ENTERED_66 } as Property,
];

function seedOwnerAsk(s: ChatSession, eb = 69): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = eb;
  s.slots.interestedPropertyId = eb;
  s.slots.currentBatch = [eb];
  s.slots.presentedIds = [eb];
  s.slots.visitTime = 'Четврток, 07.01.2027 во 17:00';
  s.slots.ownerAskTime = 'Четврток, 07.01.2027 во 17:00';
}

const CONTACT_RE = /Вашите податоци се во системот на агенцијата како сопственик на недвижност со Евидентен број \(69\) за која моментално имаме сериозен интерес\./u;
const DATE_RE = new RegExp(`Вашата недвижност е внесена во системот на ${DATE_69.replace('.', '\\.')} кога сте дале согласност за соработка\\.`, 'u');

test('owner contact-source grammar: all listed variations and unseen shapes are detected', () => {
  const contact = [
    'OD KADE VI E MOJOT BROJ ?',
    'Од каде ви е мојот број?',
    'KAKO ME NAJDOVTE',
    'Како ме најдовте',
    'KOJ VI KAZA ZA MENE',
    'Кој ви кажа за мене',
    'KOJ VI GO KAZA MOJOT BROJ',
    'Кој ви го кажа мојот број',
    'KOJ VI GO DADE BROJOV',
    'Кој ви го даде бројот',
    'OD KADE VI E KONTAKTOT',
    'Од каде ви е контактот',
    'KOJ VI KAZA DEKA PRODAVAM',
    'Кој ви кажа дека продавам',
    'KOJ VI KAZA DEKA IZDAVAM',
    'Кој ви кажа дека издавам',
    'OD KAJ VI E BROJOT',
    'Од кај ви е бројот',
    // unseen/inflected grammar shapes
    'од каде го имате мојот телефон',
    'од каде ги имате моите податоци',
    'како сте дошле до моето име',
    'кој ви го даде мојот контакт',
    'кој ве упати кај мене',
    'од каде ме знаете',
    'who told you about me',
    'who gave you my number',
    'where did you get my contact',
    'how did you find my number',
    'how did you obtain my phone number',
    'who told you i am selling',
    'дали некој ви кажа за мене',
    'кој ве запозна со мене',
    'од како ви е бројот',
    'did someone tell you about me',
    'who passed my number to you',
    'who introduced you to me',
    'where did you get my data',
    'како сте се запознале со мене',
  ];
  for (const m of contact) {
    assert.equal(detectOwnerContactSourceQuestion(m), true, `contact-source: ${m}`);
    assert.equal(detectOwnerCommunicationDateQuestion(m), false, `not date: ${m}`);
  }
  const dates = [
    'KOGA SME KOMUNICIRALE ZA STANOT',
    'Кога сме комуницирале за станот',
    'KOGA SME KOMUNICIRALE ZA KUKJATA',
    'Кога сме комуницирале за куќата',
    'KOGA SME KOMUNICIRALE ZA DELOVNIOT',
    'Кога сме комуницирале за деловниот простор',
    'KOGA SME KOMUNICIRALE ZA PLACOT',
    'Кога сме комуницирале за плацот',
    'кога сме разговарале за деловниот простор',
    'кога сме зборувале за плацот',
    'кога сме се слушнале за куќата',
    'when did we communicate about the flat',
    'when did we talk about the house',
    'when did we first speak',
    'since when do we cooperate',
    'when did we start cooperating',
    'кога е внесен станот во системот',
    'кога го внесовте станот во системот',
    'откако сме во соработка',
    'when was my property entered in the system',
    'when was the property entered in the agency system',
    'when did you enter my flat in the system',
    'when did i give you consent',
    'when were we in touch',
  ];
  for (const m of dates) {
    assert.equal(detectOwnerCommunicationDateQuestion(m), true, `date: ${m}`);
    assert.equal(detectOwnerContactSourceQuestion(m), false, `not contact: ${m}`);
  }
  // Unrelated owner sentences and visit/time proposals stay out of the class.
  for (const m of ['MOZE VO SABOTA ?', 'VO NEDELA RABOTITE ?', 'KOJA AGENCIJA STE VIE ?', 'ГО ПРОДАДОВ СТАНОТ', 'НЕ МОЖАМ ВО ВТОРНИК']) {
    assert.equal(detectOwnerContactSourceQuestion(m), false, `not contact: ${m}`);
    assert.equal(detectOwnerCommunicationDateQuestion(m), false, `not date: ${m}`);
  }
  assert.equal(detectOwnerVerdict('OD KADE VI E MOJOT BROJ ?', 'Четврток, 07.01.2027 во 17:00'), undefined);
  assert.equal(detectOwnerVerdict('KOGA SME KOMUNICIRALE ZA STANOT ?', 'Четврток, 07.01.2027 во 17:00'), undefined);
  // A spaced «DA LI» / «ДА ЛИ» question with no question mark is still a question:
  // «DA LI NEKOJ VI KAZA ZA MENE» used to read the leading «DA» as agreement and
  // relay a verdict instead of answering the owner's contact-source question.
  for (const q of ['DA LI NEKOJ VI KAZA ZA MENE', 'DA LI NEKOJ VI GO DADE MOJOT BROJ', 'ДА ЛИ НЕКОЈ ВИ КАЖА ЗА МЕНЕ']) {
    assert.equal(detectOwnerVerdict(q, 'Вторник, 06.01.2027 во 12:00'), undefined, `a question is never a verdict: ${q}`);
  }
});

test('owner asks OD KADE VI E MOJOT BROJ ? → agency-system answer with the subject EB; client hears nothing', async () => {
  const h = makeClassHandler('owner-contact-src', ROWS);
  const chatId = 'owner-contact-1';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 69);
  h.sessions.set(s);
  h.sent.length = 0;
  const res = await h.handler.ownerMessage(chatId, 'OD KADE VI E MOJOT BROJ ?', { eb: 69 });
  assert.equal(res.effect, 'answered', `owner answered: ${JSON.stringify(res)}`);
  assert.match(res.replyText ?? '', CONTACT_RE, `the agency-system fact with EB 69: ${res.replyText}`);
  // OPERATOR RULE (live [20:01]): a pure fact answer NEVER closes without the
  // pending visit-term question — the owner must not forget the reason of the
  // contact. (This expectation was reversed from “not the fallback ask”.)
  assert.match(res.replyText ?? '', /Прашав дали Ви одговара посета/u, `the pending term ask stays on the fact answer: ${res.replyText}`);
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing');
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', 'the owner check stays open');
});

test('two-turn owner conversation: contact source then when did we communicate about the flat', async () => {
  const h = makeClassHandler('owner-contact-two-turn', ROWS);
  const chatId = 'owner-contact-2';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 69);
  h.sessions.set(s);
  h.sent.length = 0;
  const first = await h.handler.ownerMessage(chatId, 'OD KADE VI E MOJOT BROJ ?', { eb: 69 });
  assert.equal(first.effect, 'answered');
  assert.match(first.replyText ?? '', CONTACT_RE, `turn 1 answer: ${first.replyText}`);
  const follow = await h.handler.ownerMessage(chatId, 'KOGA SME KOMUNICIRALE ZA STANOT ?', { eb: 69 });
  assert.equal(follow.effect, 'answered', `follow-up answered: ${JSON.stringify(follow)}`);
  assert.match(follow.replyText ?? '', DATE_RE, `turn 2 entry date: ${follow.replyText}`);
  // Same operator rule on the date answer — the pending ask stays attached.
  assert.match(follow.replyText ?? '', /Прашав дали Ви одговара посета/u, `the pending term ask stays on the date answer: ${follow.replyText}`);
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing on either owner question');
});

test('communication date answers every property type and question language with the owner’s own EB date', async () => {
  const h = makeClassHandler('owner-contact-date-types', ROWS);
  const messages = [
    'KOGA SME KOMUNICIRALE ZA STANOT ?',
    'КОГА СМЕ КОМУНИЦИРАЛЕ ЗА КУЌАТА ?',
    'koga sme komunicirale za delovniot prostor',
    'Кога сме комуницирале за плацот?',
    'when did we communicate about the flat',
    'When did we talk about the house?',
    'since when do we cooperate',
  ];
  let seq = 0;
  for (const message of messages) {
    const chatId = `owner-contact-date-${++seq}`;
    const s = freshSession('test', chatId);
    seedOwnerAsk(s, 69);
    h.sessions.set(s);
    h.sent.length = 0;
    const res = await h.handler.ownerMessage(chatId, message, { eb: 69 });
    assert.equal(res.effect, 'answered', `${message}: ${JSON.stringify(res)}`);
    assert.match(res.replyText ?? '', DATE_RE, `${message}: ${res.replyText}`);
    assert.equal(h.sent.join('\n').trim(), '', `${message}: client hears nothing`);
  }
});

test('parallel owners: the answer names the owner being answered (EB 69, not EB 66)', async () => {
  const h = makeClassHandler('owner-contact-parallel', ROWS);
  const chatId = 'owner-contact-parallel';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 66);
  h.sessions.set(s);
  const insert = h.db.db.prepare(
    `INSERT INTO events (type, chat_id, eb, payload, status, created_at) VALUES ('owner_check_requested', ?, ?, ?, 'pending', ?)`,
  );
  insert.run(chatId, 66, JSON.stringify({ proposedTime: 'Четврток, 07.01.2027 во 17:00' }), Date.now() - 1000);
  insert.run(chatId, 69, JSON.stringify({ proposedTime: 'Четврток, 07.01.2027 во 17:00' }), Date.now());
  const src = await h.handler.ownerMessage(chatId, 'OD KADE VI E MOJOT BROJ ?', { eb: 69 });
  assert.match(src.replyText ?? '', CONTACT_RE, `EB 69 is named: ${src.replyText}`);
  assert.doesNotMatch(src.replyText ?? '', /Евидентен број \(66\)/u, `EB 66 is not named: ${src.replyText}`);
  const date = await h.handler.ownerMessage(chatId, 'KOGA SME KOMUNICIRALE ZA STANOT ?', { eb: 69 });
  assert.match(date.replyText ?? '', DATE_RE, `EB 69 date is used: ${date.replyText}`);
  const other = await h.handler.ownerMessage(chatId, 'KOGA SME KOMUNICIRALE ZA STANOT ?', { eb: 66 });
  assert.match(other.replyText ?? '', /13\.10\.2025/u, `EB 66 date is used for EB 66: ${other.replyText}`);
});

test('feed contract: mapRow keeps created_at and both public-properties copies emit it', () => {
  const row = mapRow({ evidenten_broj: 69, naslov: 'Стан 2-собен', created_at: ENTERED_69 })!;
  assert.equal(row.createdAt, ENTERED_69, 'created_at is mapped to Property.createdAt');
  const files = [
    path.join(process.cwd(), 'supabase/functions/public-properties/index.ts'),
    '/home/metropolis3/Documents/PROJECTS/realestate_app_lovable/supabase/functions/public-properties/index.ts',
  ];
  for (const file of files) {
    assert.ok(fs.existsSync(file), `feed function exists: ${file}`);
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(src.includes('created_at: p.created_at ?? null'),
      `public-properties emits created_at in the JSON feed: ${file}`);
  }
});

test('TUI sync seam: ownerQuestionReply answers with the feed cache, and the durable slot survives a cache miss', async () => {
  const h = makeClassHandler('owner-contact-sync', ROWS);
  const chatId = 'owner-contact-sync';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 69);
  h.sessions.set(s);
  // The first owner message fetches the property and remembers it for the
  // synchronous reply seam (the TUI calls ownerQuestionReply directly).
  await h.handler.ownerMessage(chatId, 'OD KADE VI E MOJOT BROJ ?', { eb: 69 });
  const src = h.handler.ownerQuestionReply(chatId, 'OD KADE VI E MOJOT BROJ ?', 69);
  assert.match(src ?? '', CONTACT_RE, `sync contact reply: ${src}`);
  const date = h.handler.ownerQuestionReply(chatId, 'KOGA SME KOMUNICIRALE ZA STANOT ?', 69);
  assert.match(date ?? '', DATE_RE, `sync date reply from cache: ${date}`);
  // A fresh handler (as after a restart) with no loaded feed row still answers
  // the date from the durable owner entry-date record on the session.
  const h2 = makeClassHandler('owner-contact-sync-restart', []);
  s.slots.ownerPropertyEnteredAt = { '69': ENTERED_69 };
  h2.sessions.set(s);
  const restarted = h2.handler.ownerQuestionReply(chatId, 'KOGA SME KOMUNICIRALE ZA STANOT ?', 69);
  assert.match(restarted ?? '', DATE_RE, `sync date reply from durable slot: ${restarted}`);
});

test('combined question answers both facts; unknown owner questions keep the existing fallback', async () => {
  const h = makeClassHandler('owner-contact-combined', ROWS);
  const chatId = 'owner-contact-combined';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s, 69);
  h.sessions.set(s);
  h.sent.length = 0;
  const both = await h.handler.ownerMessage(chatId, 'OD KADE VI E MOJOT BROJ I KOGA SME KOMUNICIRALE ZA STANOT ?', { eb: 69 });
  assert.match(both.replyText ?? '', CONTACT_RE, `combined contact answer: ${both.replyText}`);
  assert.match(both.replyText ?? '', DATE_RE, `combined date answer: ${both.replyText}`);
  const unknown = await h.handler.ownerMessage(chatId, 'ШТО Е ОВА ?', { eb: 69 });
  assert.match(unknown.replyText ?? '', /Прашав дали/u, `unrelated question keeps the fallback: ${unknown.replyText}`);
});
