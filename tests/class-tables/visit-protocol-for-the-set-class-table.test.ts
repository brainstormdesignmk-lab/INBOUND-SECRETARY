/**
 * CLASS — VISIT PROTOCOL FOR THE SET, including OWNER-CONTACT FOR THE SET
 * (the [10:41] capture, classes 3 and 6).
 *
 * After the last flat was shown, `currentBatch` held only EB 57 while the
 * served set was [42, 59, 57]. «KOGA BI MOZELO DA SE POGLEDNAT?» was answered
 * with the singular owner ask for 57 only. The timing/owner-contact protocol
 * must resolve the full served set, name all three EBs, and use plural owners.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-visit-protocol-for-the-set-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler } from '../class-table-harness';

const SET_ROWS: Property[] = [
  { eb: 42, id: 42, location: 'Центар', address: 'Центар', price: 1000, bedrooms: 0, sqm: 126, size: '126 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 59, id: 59, location: 'Центар', address: 'Центар', price: 950, bedrooms: 0, sqm: 105, size: '105 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 57, id: 57, location: 'Центар', address: 'Строг Центар', price: 1000, bedrooms: 0, sqm: 95, size: '95 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
];

const ALL = [42, 59, 57];
const rows = tableRows(loadTypoFile('visit-protocol-for-the-set'));

function seedAfterLastOne(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'rent';
  s.slots.business = true;
  s.slots.location = 'Центар';
  s.slots.currentBatch = [57];
  s.slots.presentedIds = [...ALL];
  s.slots.askedEbs = [...ALL];
  s.slots.describedEbs = [...ALL];
  s.slots.servedSet = [...ALL];
  s.slots.propertyHistory = [...ALL];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 57 }];
  s.slots.propertyId = 57;
  s.slots.interestedPropertyId = 57;
  s.slots.askedEb = 57;
  s.slots.visitEbs = [57];
  s.slots.resolvedVisitSet = [57];
  s.slots.resolvedVisitTurn = 7;
  s.turnSeq = 8;
  s.pendingActionProposal = {
    action: 'price_per_m2_list',
    question: 'Целата листа досега (3): ЕБ 42 · ЕБ 59 · ЕБ 57',
    chatId: s.chatId,
    turnId: 7,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...ALL],
    promisedSet: [...ALL],
    promisedAction: 'price_per_m2_list',
    source: 'served_set',
  };
}

function assertSetOwnerAsk(reply: string, label: string): void {
  for (const eb of ALL) {
    assert.match(reply, new RegExp(`(?:Евидентн\\p{L}*\\s+(?:број|броеви)[^\\n]*?(?<!\\d)${eb}(?!\\d))`, 'u'),
      `the set reply names EB ${eb} for ${label}: ${reply.slice(0, 320)}`);
  }
  assert.match(reply, /(?:деловните простори|становите|недвижностите)\s+со\s+Евидентни\s+броеви\s+42,\s*59\s+и\s+57/u,
    `the reply names the full set in one subject line for ${label}: ${reply.slice(0, 320)}`);
  assert.match(reply, /сопствениц(?:ите|и)/iu,
    `the owner contact is plural for ${label}: ${reply.slice(0, 320)}`);
  assert.doesNotMatch(reply, /сопственикот|(?<![\p{L}])сопственик(?![\p{L}])/iu,
    `never one owner for the set for ${label}: ${reply.slice(0, 320)}`);
  assert.doesNotMatch(reply, /Посетата е за (?:станот|деловниот простор) со Евидентен број 57/u,
    `never the one-flat subject for ${label}: ${reply.slice(0, 320)}`);
}

test('visit-protocol-for-the-set class table: every row resolves the full served set and plural owners', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-visit-set', SET_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedAfterLastOne, row.variant);
        assertSetOwnerAsk(reply, label);
        assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [...ALL].sort((a, b) => a - b),
          `the visit protocol resolves the full set for ${label}: ${JSON.stringify(s.slots.visitEbs)}`);
        assert.deepEqual([...(s.slots.resolvedVisitSet ?? [])].sort((a, b) => a - b), [...ALL].sort((a, b) => a - b),
          `the resolved visit set is the whole set for ${label}: ${JSON.stringify(s.slots.resolvedVisitSet)}`);
        assert.equal(s.state, 'closing', `the timing protocol keeps the closing state for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('visit-protocol-for-the-set reported replay: owner-contact-for-the-set stays plural through fee and contact', async () => {
  const h = makeClassHandler('ct-visit-set-replay', SET_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const out = await h.runSeq(seedAfterLastOne, [
      'KOGA BI MOZELO DA SE POGLEDNAT?',
      'DA',
      'DA',
    ]);
    const [timing, feeAsk, contactAsk] = out.replies;
    assertSetOwnerAsk(timing ?? '', 'reported timing question');
    assert.match(feeAsk ?? '', new RegExp(`Евидентни\\s+броеви\\s+42,\\s*59\\s+и\\s+57`, 'u'),
      `the fee ask keeps the whole set: ${(feeAsk ?? '').slice(0, 360)}`);
    assert.match(feeAsk ?? '', /сопствениц(?:ите|и)/iu,
      `the fee ask keeps the owners plural: ${(feeAsk ?? '').slice(0, 360)}`);
    assert.match(feeAsk ?? '', /(?<!\d)300(?!\d)/u,
      `the fee ask states the rent rate: ${(feeAsk ?? '').slice(0, 360)}`);
    assert.match(feeAsk ?? '', /900/u,
      `the fee ask states the three-property total: ${(feeAsk ?? '').slice(0, 360)}`);
    assert.match(contactAsk ?? '', /сопствениц(?:ите|и)/iu,
      `owner-contact-for-the-set stays plural: ${(contactAsk ?? '').slice(0, 360)}`);
    assert.doesNotMatch(contactAsk ?? '', /сопственикот|(?<![\p{L}])сопственик(?![\p{L}])/iu,
      `never one owner after the set protocol: ${(contactAsk ?? '').slice(0, 360)}`);
    assert.match(contactAsk ?? '', /име|презиме|телефон/iu,
      `the contact ask is served: ${(contactAsk ?? '').slice(0, 360)}`);
    assert.equal(out.s.state, 'contact_collection', `the protocol reaches contact collection: ${out.s.state}`);
  } finally {
    console.log = origLog;
  }
});
