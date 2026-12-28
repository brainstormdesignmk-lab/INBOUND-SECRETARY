/**
 * CLASS — PROVISION-ASK ANSWER (the 13:36 capture, expanded wording).
 *
 * «KAZI MI PRVO KOLKU ZEMATE PROVIZIJA?» must answer with the rent-commission
 * terms (50% under 1.000 €, one full month rent at 1.000 €+, owner deposit,
 * signing-day payment, one-year minimum) — never a property card (EB 62).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-provision-ask-answer-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';

const ROWS: Property[] = [
  { eb: 62, id: 62, location: 'Тафталиџе', address: 'Тафталиџе', price: 450, bedrooms: 2, sqm: 100, size: '100 м²', service: 'rent', house: true, features: [], lat: 41.99, lon: 21.40, details: 'куќа за издавање, достапна веднаш' },
  { eb: 61, id: 61, location: 'Аеродром', address: 'Аеродром', price: 450, bedrooms: 4, sqm: 120, size: '120 м²', service: 'rent', features: ['паркинг'], lat: 41.98, lon: 21.45, details: 'четирисобен стан' },
  { eb: 70, id: 70, location: 'Центар', address: 'Центар', price: 400, bedrooms: 2, sqm: 70, size: '70 м²', service: 'rent', features: [], lat: 41.997, lon: 21.43, details: 'двособен стан' },
];

const rows = tableRows(loadTypoFile('provision-ask-answer'));

function seedProvision(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'rent';
  s.slots.propertyId = 62;
  s.slots.interestedPropertyId = 62;
  s.slots.askedEb = 62;
  s.slots.currentBatch = [62];
  s.slots.presentedIds = [62];
  s.slots.describedEbs = [62];
  s.slots.servedSet = [62];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 62 }];
  s.slots.ownerContactPending = true;
  s.slots.feeDisclosed = true;
}

function assertProvisionAnswer(reply: string, label: string): void {
  assert.match(reply, /50%/u, `the 50% tier is stated for ${label}: ${reply.slice(0, 220)}`);
  assert.match(reply, /1\.000/u, `the 1.000 € threshold is stated for ${label}: ${reply.slice(0, 220)}`);
  assert.match(reply, /депозит/iu, `the owner deposit is stated for ${label}: ${reply.slice(0, 220)}`);
  assert.match(reply, /договор/iu, `the signing-of-contract condition is stated for ${label}: ${reply.slice(0, 220)}`);
  assert.match(reply, /година/iu, `the one-year minimum is stated for ${label}: ${reply.slice(0, 220)}`);
  assert.doesNotMatch(reply, /Евидентен број 62/iu, `never the EB 62 card for ${label}: ${reply.slice(0, 220)}`);
  assert.doesNotMatch(reply, /450 евра|100 м²|достапна веднаш/iu, `never the property-card facts for ${label}: ${reply.slice(0, 220)}`);
}

test('provision-ask-answer class table: every row returns the provision answer, never the property card', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-pa', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet per-turn log */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply } = await h.run(seedProvision, row.variant);
        assertProvisionAnswer(reply, label);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('provision-ask-answer reported replay 13:36: all four captured wordings give the provision answer', async () => {
  const h = makeClassHandler('ct-pa-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const text of [
      'KAZI MI PRVO KOLKU ZEMATE PROVIZIJA?',
      'KOLKU VI E PROVIZIJA?',
      'how much commission?',
      'what is the commission rate?',
    ]) {
      const { reply } = await h.run(seedProvision, text);
      assertProvisionAnswer(reply, text);
    }
  } finally {
    console.log = origLog;
  }
});

test('provision-ask-answer sibling: the same ask in a presentation session with a card on the table never re-serves the card', async () => {
  const h = makeClassHandler('ct-pa-sibling', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const seed = (s: ChatSession): void => {
      s.state = 'presentation';
      s.slots.service = 'rent';
      s.slots.currentBatch = [62, 61];
      s.slots.presentedIds = [62, 61];
      s.slots.servedSet = [62, 61];
      s.slots.propertyId = 62;
      s.slots.interestedPropertyId = 62;
      s.slots.lastServedEntities = [{ type: 'property', propertyId: 62 }, { type: 'property', propertyId: 61 }];
    };
    for (const text of ['провизија', 'commission', 'the commission percentage?', 'колку земате провизија?']) {
      const { reply } = await h.run(seed, text);
      assertProvisionAnswer(reply, text);
    }
  } finally {
    console.log = origLog;
  }
});
