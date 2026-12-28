/**
 * CLASS — TWO-PROPERTIES VISIT (the 13:42 capture).
 *
 * «ТОГАШ ПРАШАЈ ЗА ОВОЈ 82 И ЗА 84» puts BOTH flats on the table; «ДОГОВОРИ ГИ»
 * arranges the visit for the PAIR ([82, 84]): the visit protocol and the owner
 * contact are for both properties, never only EB 82.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-two-properties-visit-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { freshSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf, ebsIn } from '../class-table-harness';
import { detectOwnerVerdict } from '../../src/llm/deterministic';

const ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', address: 'Аеродром', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy', features: [], lat: 41.98, lon: 21.45, details: 'трисобен стан' },
  { eb: 84, id: 84, location: 'Центар', address: 'Центар', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', features: [], lat: 41.997, lon: 21.43, details: 'трисобен стан' },
  { eb: 76, id: 76, location: 'Центар', address: 'Центар', price: 200, bedrooms: 0, sqm: 24, size: '24 м²', service: 'rent', studio: true, features: [], lat: 41.998, lon: 21.43, details: 'гарсоњера' },
  { eb: 62, id: 62, location: 'Тафталиџе', address: 'Тафталиџе', price: 450, bedrooms: 2, sqm: 100, size: '100 м²', service: 'rent', house: true, features: [], lat: 41.99, lon: 21.40, details: 'куќа за издавање' },
];

const rows = tableRows(loadTypoFile('two-properties-visit'));

function seedAsk(s: ChatSession): void {
  // The client has one flat on the table and names the pair in this turn.
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.currentBatch = [82];
  s.slots.presentedIds = [82];
  s.slots.servedSet = [82];
  s.slots.propertyHistory = [82];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 82 }];
  s.slots.propertyId = 82;
  s.slots.askedEb = 82;
}

function seedPair(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.currentBatch = [82, 84];
  s.slots.presentedIds = [82, 84];
  s.slots.askedEbs = [82, 84];
  s.slots.describedEbs = [82, 84];
  s.slots.servedSet = [82, 84];
  s.slots.propertyHistory = [82, 84];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 82 },
    { type: 'property', propertyId: 84 },
  ];
  s.slots.propertyId = 82;
  s.slots.interestedPropertyId = 82;
  s.slots.askedEb = 82;
  s.slots.feeDisclosed = true;
  s.slots.viewingFeeAgreed = true;
}

function seedPairNoFee(s: ChatSession): void {
  seedPair(s);
  s.slots.feeDisclosed = undefined;
  s.slots.viewingFeeAgreed = undefined;
}

test('two-properties-visit class table: ask resolves the pair, arrange carries the visit and owner contact for both', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-tpv', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet per-turn log */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        if (row.form === 'ask_for_pair' || row.form === 'pair_numbers') {
          const { reply, s } = await h.run(seedAsk, row.variant);
          assert.deepEqual(ebsIn(reply), [82, 84], `both pair cards are served for ${label}: ${reply.slice(0, 300)}`);
          assert.deepEqual(s.slots.currentBatch, [82, 84], `the pair is the current set for ${label}`);
          assert.deepEqual(s.slots.visitEbs, [82, 84], `the pair is remembered for the visit for ${label}`);
          assert.deepEqual(s.slots.servedSet, [82, 84], `the pair is the served set for ${label}`);
          assert.doesNotMatch(reply, /Евидентен број 76|Евидентен број 62/iu, `no unrelated flat in the pair for ${label}`);
        } else if (row.form === 'arrange_pair') {
          const { reply, s } = await h.run(seedPair, row.variant);
          assert.deepEqual(ebsIn(reply), [82, 84], `the visit protocol names BOTH EBs for ${label}: ${reply.slice(0, 320)}`);
          assert.deepEqual(s.slots.visitEbs, [82, 84], `the visit set is the pair for ${label}`);
          assert.deepEqual(s.slots.resolvedVisitSet, [82, 84], `the resolved visit set is the pair for ${label}`);
          assert.equal(s.slots.visitWanted, true, `the visit is wanted for ${label}`);
          assert.equal(s.state, 'contact_collection', `the contact ask opens for ${label}`);
          assert.match(reply, /име|телефон/iu, `the contact info is asked for ${label}: ${reply.slice(0, 260)}`);
          assert.match(reply, /сопствениц(?:ите|и)/u, `the owner contact is plural for ${label}: ${reply.slice(0, 260)}`);
          assert.doesNotMatch(reply, /сопственикот/u, `never the singular owner for ${label}: ${reply.slice(0, 260)}`);
        } else {
          // both_marker: resolves the pair on the table (the visit context).
          const { reply, s } = await h.run(seedPairNoFee, row.variant);
          assert.deepEqual(ebsIn(reply), [82, 84], `the pair is resolved from the matching pair context for ${label}: ${reply.slice(0, 300)}`);
          assert.deepEqual(s.slots.visitEbs, [82, 84], `the pair is remembered for ${label}`);
          assert.deepEqual(s.slots.resolvedVisitSet, [82, 84], `the resolved set is the pair for ${label}`);
          assert.doesNotMatch(reply, /Евидентен број 76|Евидентен број 62/iu, `no unrelated flat for ${label}`);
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

test('two-properties-visit reported replay 13:42: ask pair → arrange → contact → both owners contacted', async () => {
  const h = makeClassHandler('ct-tpv-replay', ROWS);
  const asks: Array<{ eb: number; q: string }> = [];
  h.handler.onOwnerAsk = (_c, eb, q) => { asks.push({ eb, q }); };
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const chatId = 'tpv-replay';
    const s = freshSession('test', chatId);
    seedAsk(s);
    h.sessions.set(s);
    const send = async (text: string): Promise<string> => {
      h.sent.length = 0;
      await h.handler.handle('test', chatId, text);
      return h.sent.join('\n');
    };

    const r1 = await send('ТОГАШ ПРАШАЈ ЗА ОВОЈ 82 И ЗА 84');
    assert.deepEqual(ebsIn(r1), [82, 84], `turn 1 serves the two cards: ${r1.slice(0, 320)}`);
    const s1 = h.sessions.get(chatId)!;
    assert.deepEqual(s1.slots.currentBatch, [82, 84], 'turn 1 puts the pair on the table');
    assert.deepEqual(s1.slots.visitEbs, [82, 84], 'turn 1 remembers the pair as the visit set');

    const r2 = await send('ДОГОВОРИ ГИ');
    const s2 = h.sessions.get(chatId)!;
    assert.deepEqual(ebsIn(r2), [82, 84], `turn 2 visit protocol names both EBs: ${r2.slice(0, 360)}`);
    assert.match(r2, /сопствениц(?:ите|и)/u, `turn 2 speaks to both owners: ${r2.slice(0, 360)}`);
    assert.doesNotMatch(r2, /сопственикот/u, `turn 2 is not the one-owner bug: ${r2.slice(0, 360)}`);
    assert.match(r2, /име|телефон/iu, `turn 2 asks for contact info: ${r2.slice(0, 360)}`);
    assert.deepEqual(s2.slots.visitEbs, [82, 84], 'turn 2 keeps the pair');
    assert.deepEqual(s2.slots.resolvedVisitSet, [82, 84], 'turn 2 records the resolved pair');

    const r3 = await send('Ivan Ivanov 070123456');
    const s3 = h.sessions.get(chatId)!;
    assert.match(r3, /термин|кога|ден|час/iu,
      `turn 3 asks for the visit term after the contact info: ${r3.slice(0, 300)}`);
    assert.deepEqual(s3.slots.visitEbs, [82, 84], 'turn 3 keeps the pair after the contact');

    const r4 = await send('СРЕДА ВО 18:00');
    await new Promise(resolve => setTimeout(resolve, 180));
    const s4 = h.sessions.get(chatId)!;
    assert.equal(s4.state, 'owner_checking', `turn 4 opens the owner check: ${r4.slice(0, 260)}`);
    assert.deepEqual(s4.slots.visitPlan?.stops.map(x => x.eb), [82, 84],
      `turn 4 builds the route over BOTH flats: ${JSON.stringify(s4.slots.visitPlan?.stops)}`);
    assert.ok(asks.length >= 1, `turn 4 asks the first owner: ${JSON.stringify(asks)}`);

    // Walk the sequential owner round; both owners must be contacted.
    const contacted = new Set<number>();
    for (let i = 0; i < 6 && asks.length > 0; i++) {
      const ask = asks.shift()!;
      contacted.add(ask.eb);
      const term = ask.q.match(/(?:Понеделник|Вторник|Среда|Четврток|Петок|Сабота|Недела)[^,]*во \d{2}:\d{2}/u)?.[0]
        ?? ask.q.match(/во \d{2}:\d{2}/u)?.[0] ?? s4.slots.visitTime ?? 'СРЕДА ВО 18:00';
      const verdict = detectOwnerVerdict('MOZE', term);
      if (verdict) h.handler.ownerAnswer(chatId, ask.eb, verdict);
      await new Promise(resolve => setTimeout(resolve, 220));
    }
    assert.deepEqual([...contacted].sort((a, b) => a - b), [82, 84],
      `both owners were contacted (EB 82 and EB 84): ${JSON.stringify([...contacted])}`);
  } finally {
    console.log = origLog;
  }
});
