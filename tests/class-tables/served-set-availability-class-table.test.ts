/**
 * CLASS — SERVED-SET AVAILABILITY (the [19:28] capture).
 *
 * «DALI SE OVIE STANOVI SLOBODNI ?» asks whether the flats already served are
 * available. The reply must report the state of EVERY served property, not
 * only the last one (the capture left currentBatch=[70] while servedSet held
 * [70, 41, 48], and the turn answered EB 70 alone).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-served-set-availability-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf, ebsIn } from '../class-table-harness';
import { matchClassVariant } from '../../src/llm/v1Classes';
import { foldKnownTypos } from '../../src/llm/normalize';

// The live [19:28] capture served [41, 48] first, then the promised remainder
// EB 70. Served order is [41, 48, 70].
const SERVED = [41, 48, 70];
const ROWS: Property[] = [
  // now
  { eb: 70, id: 70, location: 'Центар', address: 'Центар', price: 350, bedrooms: 2, sqm: 39, size: '39 м²', service: 'rent', features: ['лифт', 'парно'], dostapnoOd: 'Веднаш', lat: 41.997, lon: 21.43, details: 'двособен стан' },
  // scheduled availability
  { eb: 41, id: 41, location: 'Ѓорче Петров', address: 'Ѓорче Петров', price: 250, bedrooms: 2, sqm: 55, size: '55 м²', service: 'rent', features: ['лифт'], dostapnoOd: 'од 01.01.2027', lat: 42.01, lon: 21.39, details: 'двособен стан' },
  // no feed datum: the owner confirms
  { eb: 48, id: 48, location: 'Карпош III', address: 'Карпош III', price: 250, bedrooms: 3, sqm: 70, size: '70 м²', service: 'rent', features: ['парно'], lat: 42.0, lon: 21.39, details: 'трисобен стан' },
  // a distractor that was never served must never appear
  { eb: 62, id: 62, location: 'Тафталиџе', address: 'Тафталиџе', price: 450, bedrooms: 2, sqm: 100, size: '100 м²', service: 'rent', house: true, dostapnoOd: 'Веднаш', features: [], lat: 41.99, lon: 21.4, details: 'куќа за издавање' },
];

const rows = tableRows(loadTypoFile('served-set-availability'));

function seedServed(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'rent';
  s.slots.budget = '400';
  s.slots.location = 'Центар';
  // THE REAL LIVE CAPTURE STATE (verified in the actual TUI chat before the
  // target turn): the initial batch served [41, 48] and the promised remainder
  // served [70], so the last answer left servedSet=[70] and currentBatch=[70],
  // while presentedIds/propertyHistory and the interrupted-serve flow hold all
  // three served cards. The class must report every served property.
  s.slots.currentBatch = [70];
  s.slots.presentedIds = [...SERVED];
  s.slots.servedSet = [70];
  s.slots.propertyHistory = [...SERVED];
  s.slots.propertyId = 70;
  s.slots.interestedPropertyId = 70;
  s.slots.askedEb = 70;
  s.slots.lastServedEntities = [{ type: 'property' as const, propertyId: 70 }];
  s.slots.recentServedEntities = [
    [41, 48].map(id => ({ type: 'property' as const, propertyId: id })),
    [{ type: 'property' as const, propertyId: 70 }],
  ];
  s.slots.interruptedServe = {
    state: 'active',
    kind: 'offer_serve',
    pendingProposal: {
      action: 'present_set',
      question: 'Дали би сакале да Ви го покажам?',
      propertyIds: [70],
      promisedSet: [70],
      promisedAction: 'show_promised_set',
      source: 'remainder',
    },
    promisedSet: [70],
    promisedAction: 'show_promised_set',
    servedSet: [41, 48],
    leftoverSet: [],
    remainingSet: [70],
    nextTwo: [70],
    resumeCommands: ['PRODOLZI'],
    updatedAt: Date.now(),
  };
}

function checkAllStates(reply: string, label: string): void {
  assert.deepEqual(ebsIn(reply), SERVED,
    `every served property is answered in the served-set order for ${label}: ${reply.slice(0, 500)}`);
  const lines = reply.split('\n');
  const lineFor = (eb: number): string =>
    lines.find(l => new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u').test(l)) ?? '';
  assert.match(lineFor(70), /веднаш/iu,
    `EB 70 answers its own feed state (now) for ${label}: ${lineFor(70)}`);
  assert.match(lineFor(41), /достапен од 01\.01\.2027/u,
    `EB 41 answers its own feed state (from date) for ${label}: ${lineFor(41)}`);
  assert.doesNotMatch(reply, /од од/iu,
    `a Cyrillic «од <date>» feed value is not rendered double-preposition for ${label}: ${lineFor(41)}`);
  assert.match(lineFor(48), /сопственикот/iu,
    `EB 48 answers its own unknown state (owner confirms) for ${label}: ${lineFor(48)}`);
  assert.doesNotMatch(reply, /Евидентен број 62(?!\d)/u,
    `a flat outside the served set is never reported for ${label}: ${reply.slice(0, 360)}`);
}

test('served-set-availability class table: every row reports the state of all served properties', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-ssa', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet per-turn log */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const hit = matchClassVariant(foldKnownTypos(row.variant), 'served-set-availability');
        assert.ok(hit, `the class grammar matches the row itself: ${label}`);
        const { reply, s } = await h.run(seedServed, row.variant);
        checkAllStates(reply, label);
        assert.deepEqual(s.slots.servedSet, SERVED, `the served set survives for ${label}`);
        assert.equal(s.state, 'closing', `the full availability answer opens closing for ${label}`);
        assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [41, 48, 70],
          `the visit set is all served flats for ${label}: ${JSON.stringify(s.slots.visitEbs)}`);
        assert.equal(s.slots.feeDisclosed, true, `the per-property fee is disclosed for ${label}`);
        assert.equal(s.slots.ownerContactPending, true, `owner consent is pending for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('served-set-availability reported replay [19:28]: answers EB 70, EB 41 and EB 48, not EB 70 alone', async () => {
  const h = makeClassHandler('ct-ssa-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedServed, 'DALI SE OVIE STANOVI SLOBODNI ?');
    checkAllStates(reply, 'reported replay');
    assert.deepEqual(s.slots.servedSet, SERVED, 'the served set is kept');
    assert.equal(s.state, 'closing');
    assert.doesNotMatch(reply, /Има уште 1 стан од претходната листа|пишете [„"]?продолжи/iu,
      `the state answer does not continue the old list for the replay: ${reply.slice(0, 300)}`);
  } finally {
    console.log = origLog;
  }
});

test('sibling plural availability without a marker also reads the full served set', async () => {
  const h = makeClassHandler('ct-ssa-sibling', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply } = await h.run(seedServed, 'DALI SE SLOBODNI ?');
    checkAllStates(reply, 'sibling plural ask');
  } finally {
    console.log = origLog;
  }
});
