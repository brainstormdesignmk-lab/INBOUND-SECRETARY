/**
 * CLASS — OWNER CONTACT SOURCE / PROPERTY ENTRY DATE (the 18:01 capture, EB 69).
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-owner-contact-source-typos.json:
 *   contact_source: the owner asks where the agency got his contact / who told
 *   the agency about him or gave his number;
 *   communication_date: the owner asks when the agency communicated with him
 *   about the flat/house/business premises/plot.
 * The owner is answered from the agency system with the subject EB and the
 * property's recorded entry date; the client hears nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('owner-contact-source'));
const ENTERED = '2025-10-24T23:20:45.082631+00:00';
const DATE = '24.10.2025';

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
  s.slots.visitTime = 'Четврток, 07.01.2027 во 17:00';
  s.slots.ownerAskTime = 'Четврток, 07.01.2027 во 17:00';
}

const CONTACT_RE = /Вашите податоци се во системот на агенцијата како сопственик на недвижност со Евидентен број \(78\) за која моментално имаме сериозен интерес\./u;
const DATE_RE = new RegExp(`Вашата недвижност е внесена во системот на ${DATE.replace('.', '\\.')} кога сте дале согласност за соработка\\.`, 'u');
const SYSTEM_ENTRY_ANSWER = 'PRI VNESUVANJE NA VASATA NEDVIZNOST SE VNESENI I VASITE PODATOCI VO SISTEMOT.';

test('owner-contact-source class table: every generated row is answered with the right fact and names the EB', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-contact', ROWS);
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
        const chatId = `ct-owner-contact-${++seq}`;
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const reply = res.replyText ?? '';
        assert.equal(res.effect, 'answered', `${label}: owner message must be answered: ${JSON.stringify(res)}`);
        assert.equal(h.sent.join('\n').trim(), '', `${label}: the client hears nothing`);
        if (row.form === 'system_entry') {
          // OPERATOR RULE (live [20:01]): the fact sentence stays exact, and the
          // pending visit-term question follows it on the same turn so the
          // owner never forgets the reason of the contact.
          assert.ok(reply.trim().startsWith(SYSTEM_ENTRY_ANSWER), `${label}: exact system-entry sentence opens the reply: ${reply.slice(0, 320)}`);
        } else if (row.form === 'communication_date') {
          assert.match(reply, DATE_RE, `${label}: date answer with recorded entry date: ${reply.slice(0, 320)}`);
        } else {
          assert.match(reply, CONTACT_RE, `${label}: agency-system contact answer with EB 78: ${reply.slice(0, 320)}`);
        }
        assert.match(reply, /Прашав дали Ви одговара посета во/u, `${label}: pending visit-term ask stays attached: ${reply.slice(0, 320)}`);
        assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', `${label}: owner check state unchanged`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('owner-contact-source reported replay: OD KADE VI E MOJOT BROJ ? then KOGA SME KOMUNICIRALE ZA STANOT ?', async () => {
  const h = makeClassHandler('ct-owner-contact-replay', ROWS);
  const chatId = 'ct-owner-contact-replay';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s);
  h.sessions.set(s);
  h.sent.length = 0;
  const first = await h.handler.ownerMessage(chatId, 'OD KADE VI E MOJOT BROJ ?', { eb: 78 });
  assert.match(first.replyText ?? '', CONTACT_RE, `the reported contact-source question is answered: ${first.replyText}`);
  const second = await h.handler.ownerMessage(chatId, 'KOGA SME KOMUNICIRALE ZA STANOT ?', { eb: 78 });
  assert.match(second.replyText ?? '', DATE_RE, `the reported follow-up is answered with the entry date: ${second.replyText}`);
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing');
});
