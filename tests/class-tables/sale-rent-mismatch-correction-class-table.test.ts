/**
 * CLASS — SALE/RENT MISMATCH CORRECTION (the [16:47] / 16:49 captures).
 *
 * The client asks about EB 70 with a sale word, but EB 70 is a rental. The
 * handler must correct the market at the first ask ("EB 70 is for rent, not
 * for sale") and must NOT answer availability, offer the owner contact, or
 * open the fee/visit path. The reverse direction is the same contract for
 * EB 69 (for sale) asked with a rent word.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-sale-rent-mismatch-correction-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const rows = tableRows(loadTypoFile('sale-rent-mismatch-correction'));

const ROWS: Property[] = [
  { eb: 70, id: 70, location: 'Центар', address: 'Центар 1', price: 350, bedrooms: 2, sqm: 39, size: '39 м²', service: 'rent', details: 'двособен стан' },
  { eb: 69, id: 69, location: 'Центар', address: 'Центар 2', price: 120000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', details: 'двособен стан' },
  { eb: 56, id: 56, location: 'Центар', address: 'Центар 3', price: 500, bedrooms: 0, sqm: 40, size: '40 м²', service: 'rent', business: true, details: 'деловен простор' },
];

/** The availability / owner-contact / fee path this class must never enter. */
const FORBIDDEN_PATH_RE = /(?:достапн|слободн|активн|available|free|контакт|contact|сопственик|owner|посета|visit|надомест|fee|300\s*ден|500\s*ден|закаж)/iu;

function seedBound(s: ChatSession, eb: number, service: 'buy' | 'rent'): void {
  s.state = 'presentation';
  s.slots.service = service;
  s.slots.propertyId = eb;
  s.slots.interestedPropertyId = eb;
  s.slots.askedEb = eb;
  s.slots.currentBatch = [eb];
  s.slots.presentedIds = [eb];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: eb }];
  s.slots.propertyHistory = [eb];
  s.slots.servedSet = [eb];
}

function expectedFor(form: string): { eb: number; service: 'buy' | 'rent'; bound: boolean } {
  // The ASK form names the market the client said, not always the EB's market:
  // «rent_ask_on_buy_eb» asks to rent EB 69, whose TRUE market is BUY. The
  // expected service is the row's actual market (what the correction records).
  switch (form) {
    case 'sale_ask_on_rent_eb': return { eb: 70, service: 'rent', bound: false };
    case 'rent_ask_on_buy_eb': return { eb: 69, service: 'buy', bound: false };
    case 'sale_ask_current_rent':
    case 'correction_to_rent': return { eb: 70, service: 'rent', bound: true };
    case 'rent_ask_current_buy':
    case 'correction_to_buy': return { eb: 69, service: 'buy', bound: true };
    default: throw new Error(`unknown class form: ${form}`);
  }
}

test('sale-rent-mismatch-correction class table: every wrong-market ask corrects and never enters availability/contact/fee', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-sale-rent-mismatch', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const exp = expectedFor(row.form);
        const seed = exp.bound
          ? (s: ChatSession) => seedBound(s, exp.eb, exp.service === 'rent' ? 'buy' : 'rent')
          : () => {};
        const { reply, s } = await h.run(seed, row.variant);
        if (exp.service === 'rent') {
          assert.match(reply, new RegExp(`Евидентен број 70 е за изнајмување`, 'iu'),
            `the reply states EB 70 is for rent for ${label}: ${reply.slice(0, 300)}`);
          assert.match(reply, /не за продажба/iu,
            `the reply rejects the sale reading for ${label}: ${reply.slice(0, 300)}`);
        } else {
          assert.match(reply, new RegExp(`Евидентен број 69 е за продажба`, 'iu'),
            `the reply states EB 69 is for sale for ${label}: ${reply.slice(0, 300)}`);
          assert.match(reply, /не за изнајмување/iu,
            `the reply rejects the rent reading for ${label}: ${reply.slice(0, 300)}`);
        }
        assert.doesNotMatch(reply, FORBIDDEN_PATH_RE,
          `no availability/contact/fee path for ${label}: ${reply.slice(0, 300)}`);
        assert.notEqual(s.state, 'closing', `the state does not enter closing for ${label}`);
        assert.notEqual(s.slots.feeDisclosed, true, `no fee disclosure for ${label}`);
        assert.notEqual(s.slots.visitWanted, true, `no visit wanted for ${label}`);
        assert.notEqual(s.pendingActionProposal?.action, 'contact_owner',
          `no contact_owner proposal for ${label}: ${JSON.stringify(s.pendingActionProposal)}`);
        assert.equal(s.slots.service, exp.service,
          `the actual market is recorded for ${label}: ${String(s.slots.service)}`);
        if (!exp.bound) {
          assert.ok(!(s.slots.currentBatch ?? []).includes(exp.eb),
            `no property card batch is served for ${label}: ${JSON.stringify(s.slots.currentBatch)}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('sale-rent-mismatch-correction reported replay: EB 70 sale ask stays out of availability/contact', async () => {
  const h = makeClassHandler('ct-sale-rent-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(() => {}, 'DALI E USTE NA PRODAZBA EV BR 70 ?');
    assert.match(reply, /Евидентен број 70 е за изнајмување/iu, reply.slice(0, 300));
    assert.doesNotMatch(reply, FORBIDDEN_PATH_RE, `no availability/fee/contact: ${reply.slice(0, 300)}`);
    assert.equal(s.slots.service, 'rent');
    assert.notEqual(s.state, 'closing');
    assert.notEqual(s.slots.feeDisclosed, true);
    assert.notEqual(s.pendingActionProposal?.action, 'contact_owner');

    const rentAsk = await h.run(() => {}, 'I want to rent 69');
    assert.match(rentAsk.reply, /Евидентен број 69 е за продажба/iu, rentAsk.reply.slice(0, 300));
    assert.doesNotMatch(rentAsk.reply, FORBIDDEN_PATH_RE, `no availability/fee/contact: ${rentAsk.reply.slice(0, 300)}`);
    assert.equal(rentAsk.s.slots.service, 'buy');
    assert.notEqual(rentAsk.s.state, 'closing');
    assert.notEqual(rentAsk.s.slots.feeDisclosed, true);
  } finally {
    console.log = origLog;
  }
});
