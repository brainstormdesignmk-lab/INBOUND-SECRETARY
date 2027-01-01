/**
 * CLASS — OWNER Q&A (ANA outbound protocol reuse).
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-owner-qa-typos.json. The owner asks about one of
 * the 18 approved families; Lina answers from the approved pool for that
 * family (sale facts for the buy subject EB 78), with the agreed-price family
 * answering the subject flat's stored clean price dynamically, appends the pending
 * availability/term ask, and leaves the owner check open and the client silent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';
import { detectOwnerQaQuestion, detectOwnerVerdict, isOwnerQuestion } from '../../src/llm/deterministic';
import { matchesPoolContract } from '../../src/data/responseBank';

const rows = tableRows(loadTypoFile('owner-qa'));
const TERM = 'Четврток, 07.01.2027 во 17:00';
const BUY_78: Property = {
  eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185640,
  cleanPrice: 182000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy',
  createdAt: '2025-10-24T23:20:45.082631+00:00',
} as Property;

const SPLIT_SLUGS: Record<string, string> = {
  what_if_not_sold: 'whatIfNotSold',
  discount: 'discount',
  legal_costs: 'legalCosts',
  payment_timing: 'paymentTiming',
  contract_terms: 'contractTerms',
  commission: 'commission',
  timeline: 'timeline',
};
const NEUTRAL_KEYS: Record<string, string> = {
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

function qaKey(form: string): string {
  const slug = SPLIT_SLUGS[form];
  return slug ? `owner.qa.${slug}.buy` : `owner.qa.${NEUTRAL_KEYS[form]}`;
}

function seedOwnerAsk(s: ChatSession): void {
  s.state = 'owner_checking';
  s.slots.service = 'buy';
  s.slots.propertyId = 78;
  s.slots.interestedPropertyId = 78;
  s.slots.currentBatch = [78];
  s.slots.presentedIds = [78];
  s.slots.visitTime = TERM;
  s.slots.ownerAskTime = TERM;
  s.slots.feeRejections = 2;
  s.slots.provisionRejections = 1;
}

test('owner-qa class table: every generated row is routed to its family, answered with the approved contract, and keeps the owner check open', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-owner-qa', [BUY_78]);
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
        assert.equal(detectOwnerQaQuestion(row.variant), row.form, `${label}: detected family`);
        assert.equal(isOwnerQuestion(row.variant), true, `${label}: owner question`);
        assert.equal(detectOwnerVerdict(row.variant, TERM), undefined, `${label}: never a verdict`);
        const chatId = `ct-owner-qa-${++seq}`;
        const s = freshSession('test', chatId);
        seedOwnerAsk(s);
        h.sessions.set(s);
        h.sent.length = 0;
        const res = await h.handler.ownerMessage(chatId, row.variant, { eb: 78 });
        const reply = res.replyText ?? '';
        assert.equal(res.effect, 'answered', `${label}: owner message must be answered: ${JSON.stringify(res)}`);
        assert.equal(h.sent.join('\n').trim(), '', `${label}: the client hears nothing`);
        if (row.form === 'agreed_price') {
          assert.match(reply, /За Евидентен број 78 договорената чиста цена е 182\.000 евра\./u,
            `${label}: stored clean price answered: ${reply.slice(0, 320)}`);
          assert.doesNotMatch(reply, /КАКОВ ДОГОВОР|условите на соработка/u,
            `${label}: never the generic contract pool: ${reply.slice(0, 320)}`);
        } else {
          const key = qaKey(row.form);
          assert.ok(matchesPoolContract(key, reply),
            `${label}: answer meets ${key} contract: ${reply.slice(0, 320)}`);
        }
        assert.match(reply, /Прашав дали/u, `${label}: pending ask repeated: ${reply.slice(0, 320)}`);
        assert.ok(reply.trim().endsWith('?'), `${label}: ends on the ask question: ${reply.slice(-120)}`);
        const live = h.sessions.get(chatId)!;
        assert.equal(live.state, 'owner_checking', `${label}: owner check state unchanged`);
        assert.equal(live.slots.feeRejections, 2, `${label}: fee counter unchanged`);
        assert.equal(live.slots.provisionRejections, 1, `${label}: provision counter unchanged`);
        assert.equal(live.slots.propertyId, 78, `${label}: subject flat unchanged`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('owner-qa reported replay: «OZBILEN LI E KLIENTOV? NE SAKAM SAMO SETACI» answers the serious-client policy, not fallback', async () => {
  const exact = 'OZBILEN LI E KLIENTOV? NE SAKAM SAMO SETACI';
  assert.equal(detectOwnerQaQuestion(exact), 'client_quality', 'the owner quality question is detected');
  assert.equal(isOwnerQuestion(exact), true, 'the message is an owner question');
  assert.equal(detectOwnerVerdict(exact, TERM), undefined, 'never a term/price verdict');
  const h = makeClassHandler('ct-owner-qa-setaci', [BUY_78]);
  const chatId = 'ct-owner-qa-setaci';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s);
  h.sessions.set(s);
  h.sent.length = 0;
  const res = await h.handler.ownerMessage(chatId, exact, { eb: 78 });
  const reply = res.replyText ?? '';
  assert.equal(res.effect, 'answered', `the owner question is answered: ${JSON.stringify(res)}`);
  assert.ok(reply.includes('NIE RABOTIME ISKLUCIVO SO OZBILNA FILTRIRANA KLIENTELA.'),
    `the approved serious-client answer is served: ${reply.slice(0, 360)}`);
  assert.ok(matchesPoolContract('owner.qa.clientQuality', reply), `contract holds: ${reply.slice(0, 320)}`);
  assert.match(reply, /Прашав/u, `the pending ask is repeated: ${reply.slice(0, 360)}`);
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing');
  assert.equal(h.sessions.get(chatId)!.state, 'owner_checking');
  assert.equal(h.sessions.get(chatId)!.slots.feeRejections, 2);
});

test('owner-qa class table replay: all 18 representative questions on one owner check', async () => {
  const h = makeClassHandler('ct-owner-qa-replay', [BUY_78]);
  const chatId = 'ct-owner-qa-replay';
  const s = freshSession('test', chatId);
  seedOwnerAsk(s);
  h.sessions.set(s);
  h.sent.length = 0;
  const messages: Array<[string, string]> = [
    ['ШТО АКО НЕ СЕ ПРОДАДЕ?', 'what_if_not_sold'],
    ['ДАЛИ ИМА ПОПУСТ НА ПРОВИЗИЈАТА?', 'discount'],
    ['КОЈ ГО ПЛАЌА НОТАРОТ?', 'legal_costs'],
    ['КОГА ЌЕ ГИ ДОБИЈАМ ПАРИТЕ?', 'payment_timing'],
    ['КАКОВ ДОГОВОР ПОТПИШУВАМЕ?', 'contract_terms'],
    ['ZA KOJA CENA SE DOGOVORIVME TOGAS ?', 'agreed_price'],
    ['ДАЛИ Е ЕКСКЛУЗИВНО?', 'exclusivity'],
    ['КОИ ДОКУМЕНТИ МИ ТРЕБААТ?', 'documents'],
    ['КОЛКУ Е ПРОВИЗИЈАТА?', 'commission'],
    ['КОЛКУ БРЗО ЌЕ СЕ ПРОДАДЕ?', 'timeline'],
    ['ШТО Е СЛЕДНИОТ ЧЕКОР?', 'next_step'],
    ['ДАЛИ ТРЕБА ДА ДОЈДАМ ВО КАНЦЕЛАРИЈА?', 'office_visit'],
    ['КАДЕ ЌЕ ГО ОБЈАВИТЕ?', 'marketing'],
    ['ДАЛИ КЛИЕНТИТЕ СЕ ПРОВЕРЕНИ?', 'client_quality'],
    ['КАКОВ ТИП НА КЛИЕНТИ ИМАТЕ?', 'client_type'],
    ['КОЛКУ ВРЕДИ МОЈОТ СТАН?', 'valuation'],
    ['КОЈ ЌЕ РАБОТИ СО МОЈОТ СТАН?', 'who_handles'],
    ['ДАЛИ ТИ ЌЕ ДОАЃАШ НА ПОСЕТА?', 'agent_visit'],
  ];
  for (const [message, form] of messages) {
    const res = await h.handler.ownerMessage(chatId, message, { eb: 78 });
    const reply = res.replyText ?? '';
    assert.equal(detectOwnerQaQuestion(message), form, `family for ${message}`);
    assert.equal(res.effect, 'answered', `${form}: ${JSON.stringify(res)}`);
    if (form === 'agreed_price') {
      assert.match(reply, /За Евидентен број 78 договорената чиста цена е 182\.000 евра\./u,
        `${form}: dynamic clean price: ${reply.slice(0, 280)}`);
    } else {
      assert.ok(matchesPoolContract(qaKey(form), reply), `${form}: contract: ${reply.slice(0, 280)}`);
    }
    assert.match(reply, /Прашав дали/u, `${form}: ask repeated`);
  }
  assert.equal(h.sent.join('\n').trim(), '', 'the client hears nothing across the whole replay');
  assert.equal(h.sessions.get(chatId)?.state, 'owner_checking', 'state unchanged');
  assert.equal(h.sessions.get(chatId)?.slots.feeRejections, 2, 'fee counter unchanged');
  assert.equal(h.sessions.get(chatId)?.slots.provisionRejections, 1, 'provision counter unchanged');
});
