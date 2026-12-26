/**
 * CLASS live-status-owner-consent (the 2026-12-26 [21:26]–[21:28] capture).
 *
 * The client asks whether a property is still active/available. When the
 * property IS live in the feed and no missing/taken record is armed, the
 * answer must be the standard availability answer: the feed's availability
 * claim PLUS the owner-contact consent question («Дали да го контактирам
 * сопственикот за да ги потврдиме моменталната достапност и цената?»), with
 * the property bound and the contact_owner proposal recorded so the follow-up
 * resolves. The old bare claim left the session in `idle`, and the contact
 * go-ahead then hit the privacy refusal instead of the fee-first protocol.
 *
 * Table 1: every status_question row of the sold-or-withdrawn class table and
 * every missing_status_question row of the unavailable-followup class table,
 * against a live property on the table.
 * Table 2: every contact_* row of the availability-followup class table as
 * the follow-up to a live status ask (fee-first, never the refusal).
 * Table 3: the proxy-contact phrasing family outside closing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, loadTypoFile, tableRows, POOL, seedCards } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';

const LIVE_69: Property = {
  eb: 69, id: 69, location: 'Центар', address: 'УЛ. Е 6', price: 99000,
  bedrooms: 2, sqm: 51, size: '51 м²', service: 'buy', dostapnoOd: '2026-12-01',
} as Property;

const CONSENT_RE = /Дали да го контактирам сопственикот за да ги потврдиме моменталната достапност и цената\?/u;
const CLAIM_RE = /достапен|достапна|достапно/iu;
const REFUSAL_RE = /споделуваат само по организирана посета|не се споделува|чуваат приватни|заштита на сопствениците|приватност/iu;
const FEE_RE = /500 денари|10 евра/iu;

const statusRows = [
  ...tableRows(loadTypoFile('sold-or-withdrawn')).filter(r => r.form === 'status_question'),
  ...tableRows(loadTypoFile('unavailable-followup')).filter(r => r.form === 'missing_status_question'),
];
const contactRows = tableRows(loadTypoFile('availability-followup'))
  .filter(r => r.form.startsWith('contact_'));

function seedLiveStatus(s: ChatSession): void {
  seedCards(s, [69]);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.propertyId = 69;
  s.slots.interestedPropertyId = 69;
  s.slots.askedEb = 69;
  s.slots.askedEbs = [69];
  s.turnSeq = 2;
}

const PROXY_PHRASES = [
  'STAPI VO KONTAKT I INFORMIRAJ ME',
  'STAPETE VO KONTAKT VE MOLAM',
  'KONTAKTIRAJTE GO I KAZETE MI',
  'KONTAKTIRAJ GO , PRASAJ KAKO STOJAT RABOTITE',
  'javete se na sopstvenikot',
  'поврзи го сопственикот',
  'СТАПИ ВО КОНТАКТ',
  'кажете му на сопственикот',
];

test('live-status class table: every status question about a live property answers the availability claim + owner-contact consent question', async () => {
  assert.ok(statusRows.length > 0, 'the status class table has rows');
  const h = makeClassHandler('ct-live-status', [...POOL, LIVE_69]);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (let i = 0; i < statusRows.length; i++) {
      const row = statusRows[i]!;
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { reply, s } = await h.run(seedLiveStatus, row.variant);
        assert.equal(s.state, 'closing', `state moves to closing: ${label}`);
        assert.equal(s.slots.ownerContactPending, true, `owner contact awaits consent: ${label}`);
        assert.equal(s.slots.propertyId, 69, `the live property is bound: ${label}`);
        assert.equal(s.pendingActionProposal?.action, 'contact_owner', `the consent question is a contact_owner proposal: ${label}`);
        assert.ok((s.pendingActionProposal?.propertyIds ?? []).includes(69), `the proposal names EB 69: ${label}`);
        assert.match(reply, CLAIM_RE, `the answer quotes availability: ${label} -> ${reply.slice(0, 200)}`);
        assert.match(reply, CONSENT_RE, `the answer asks the owner-contact consent question: ${label} -> ${reply.slice(0, 240)}`);
        assert.doesNotMatch(reply, REFUSAL_RE, `never the privacy refusal: ${label} -> ${reply.slice(0, 200)}`);
        assert.doesNotMatch(reply, FEE_RE, `the fee is not disclosed before consent: ${label} -> ${reply.slice(0, 200)}`);
        assert.notEqual(s.slots.feeDisclosed, true, `fee stays undisclosed: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${statusRows.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('live-status follow-up class table: every contact go-ahead after the live status ask gets the visit fee (never the privacy refusal)', async () => {
  assert.ok(contactRows.length > 0, 'the contact follow-up class table has rows');
  const h = makeClassHandler('ct-live-status-follow', [...POOL, LIVE_69]);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const row of contactRows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        const { replies, s } = await h.runSeq(seedLiveStatus, ['дали е активен 69', row.variant]);
        const first = replies[0] ?? '';
        const reply = replies[1] ?? '';
        assert.match(first, CONSENT_RE, `turn 1 asks the consent question: ${label} -> ${first.slice(0, 200)}`);
        assert.doesNotMatch(reply, REFUSAL_RE, `the contact go-ahead is never the privacy refusal: ${label} -> ${reply.slice(0, 200)}`);
        assert.match(reply, FEE_RE, `the contact go-ahead gets the visit fee: ${label} -> ${reply.slice(0, 240)}`);
        assert.equal(s.slots.feeDisclosed, true, `fee disclosed: ${label}`);
        assert.equal(s.state, 'closing', `state stays closing: ${label}`);
        assert.equal(s.slots.feeRejections ?? 0, 0, `a go-ahead burns no fee rung: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${contactRows.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('reported replay [21:26–21:28]: status ask on EB 69 gets the availability + owner-contact question, then the contact go-ahead gets the visit fee', async () => {
  const h = makeClassHandler('ct-live-replay', [...POOL, LIVE_69]);
  const { replies, s } = await h.runSeq(() => {}, [
    'ZDRAVO',
    'KAZI MI DALI E AKTIVEN EVIDENTEN BROJ 69',
    'KONTAKTIRAJ GO , PRASAJ KAKO STOJAT RABOTITE',
  ]);
  const ack = replies[1] ?? '';
  const fee = replies[2] ?? '';
  assert.match(ack, CLAIM_RE, `the status answer quotes availability: ${ack}`);
  assert.match(ack, CONSENT_RE, `the status answer asks the owner-contact consent question: ${ack}`);
  assert.doesNotMatch(ack, REFUSAL_RE, `no privacy refusal: ${ack}`);
  assert.doesNotMatch(ack, FEE_RE, `no fee before consent: ${ack}`);
  assert.match(fee, FEE_RE, `the contact go-ahead gets the visit fee: ${fee}`);
  assert.doesNotMatch(fee, REFUSAL_RE, `the contact go-ahead is never the privacy refusal: ${fee}`);
  assert.equal(s.slots.propertyId, 69, 'EB 69 stays bound');
  assert.equal(s.slots.feeDisclosed, true, 'fee disclosed after the go-ahead');
  assert.equal(s.state, 'closing', 'state stays closing');
});

test('proxy-contact family outside closing: every phrasing answers the availability claim + consent question (never the privacy refusal), then the go-ahead gets the fee', async () => {
  const h = makeClassHandler('ct-proxy-consent', [...POOL, LIVE_69]);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const phrase of PROXY_PHRASES) {
      try {
        const { replies, s } = await h.runSeq(seedLiveStatus, [phrase, 'DA MOZE']);
        const ack = replies[0] ?? '';
        const fee = replies[1] ?? '';
        assert.match(ack, CLAIM_RE, `proxy "${phrase}": quotes availability -> ${ack.slice(0, 200)}`);
        assert.match(ack, CONSENT_RE, `proxy "${phrase}": asks the owner-contact consent question -> ${ack.slice(0, 240)}`);
        assert.doesNotMatch(ack, REFUSAL_RE, `proxy "${phrase}": never the privacy refusal -> ${ack.slice(0, 200)}`);
        assert.match(fee, FEE_RE, `proxy "${phrase}": the go-ahead gets the visit fee -> ${fee.slice(0, 240)}`);
        assert.doesNotMatch(fee, REFUSAL_RE, `proxy "${phrase}": the go-ahead is never the refusal -> ${fee.slice(0, 200)}`);
      } catch (e) {
        failures.push(`${phrase}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${PROXY_PHRASES.length} phrases failed:\n${failures.join('\n')}`);
});
