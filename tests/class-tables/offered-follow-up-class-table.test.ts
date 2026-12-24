/**
 * CLASS — OFFERED FOLLOW-UP (the 09:18 capture).
 *
 * Lina served the four flats EB 82/88/73/85, repeated the full list and offered
 * «Ако сакате, можам да Ви дадам цена за м² за сите станови од листата.»
 * The client answered «САКАМ» and the old turn drifted to the exhausted reply.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-offered-follow-up-typos.json. The offer is recorded
 * at send time with the full promised set [82, 88, 73, 85] and
 * promisedAction price_per_m2_list; every acceptance or named follow-up serves
 * the price-per-m² list for all four offered flats, never one property and
 * never the exhausted line.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

export const OFFERED_IDS = [82, 88, 73, 85] as const;

const OFFERED_RATES: Record<number, string> = {
  82: '1.857', 88: '1.956', 73: '1.944', 85: '1.330',
};

const OFFERED_ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', address: 'Јане Сандански 35', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy', lat: 41.9882, lon: 21.4665 },
  { eb: 88, id: 88, location: 'Аеродром', address: 'Јане Сандански 25 - 17', price: 133000, bedrooms: 3, sqm: 68, size: '68 м²', service: 'buy', lat: 41.9884, lon: 21.4633 },
  { eb: 73, id: 73, location: 'Ново Лисиче', address: 'АСНОМ 156', price: 140000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: 41.9858, lon: 21.4783 },
  { eb: 85, id: 85, location: 'Ново Лисиче', address: 'АСНОМ 150', price: 133000, bedrooms: 3, sqm: 100, size: '100 м²', service: 'buy', lat: 41.9890, lon: 21.4730 },
];

const rows = tableRows(loadTypoFile('offered-follow-up'));
const OFFER_LINE = 'Ако сакате, можам да Ви дадам цена за м² за сите станови од листата.';
const DRIFT_RE = /веќе прикажано|Сè што имавме околу|дали да ги запишам Вашите барања/iu;
const rateRe = (n: string) => new RegExp(n.replace('.', '[.\\s]?'), 'u');

/** State after the offer turn: all four flats are served and visible. */
function seedOffer(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Аеродром';
  s.slots.currentBatch = [73, 85];
  s.slots.presentedIds = [...OFFERED_IDS];
  s.slots.askedEbs = [...OFFERED_IDS];
  s.slots.describedEbs = [...OFFERED_IDS];
  s.slots.servedSet = [...OFFERED_IDS];
  s.slots.propertyHistory = [...OFFERED_IDS];
  s.slots.lastServedEntities = OFFERED_IDS.map(id => ({ type: 'property' as const, propertyId: id }));
  s.turnSeq = 3;
  s.pendingActionProposal = {
    action: 'price_per_m2_list',
    question: `Целата листа досега (4): ...\n\n${OFFER_LINE}`,
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 8,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...OFFERED_IDS],
    promisedSet: [...OFFERED_IDS],
    promisedAction: 'price_per_m2_list',
    source: 'served_set',
  };
}

/** The state before the offer turn: EB 82/88 served, EB 73/85 queued. */
function seedPriorTwo(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.flat = true;
  s.slots.location = 'Аеродром';
  s.slots.currentBatch = [82, 88];
  s.slots.presentedIds = [82, 88];
  s.slots.askedEbs = [82, 88];
  s.slots.describedEbs = [82, 88];
  s.slots.servedSet = [82, 88];
  s.slots.propertyHistory = [82, 88];
  s.slots.lastServedEntities = [82, 88].map(id => ({ type: 'property' as const, propertyId: id }));
  s.slots.ladderQueue = [73, 85];
  s.slots.moreOfferPending = [73, 85];
}

function assertFullRateList(reply: string, label: string): void {
  assert.deepEqual(ebsIn(reply), [...OFFERED_IDS],
    `the reply names all four offered flats in order for ${label}: ${reply.slice(0, 400)}`);
  for (const eb of OFFERED_IDS) {
    assert.match(reply, rateRe(OFFERED_RATES[eb]!),
      `the €/m² rate for EB ${eb} is served for ${label}: ${reply.slice(0, 500)}`);
  }
  assert.doesNotMatch(reply, DRIFT_RE,
    `never the exhausted/drift reply for ${label}: ${reply.slice(0, 300)}`);
}

test('offered-follow-up class table: every row serves the price-per-m² list for the full promised set', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-offered-follow-up', OFFERED_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedOffer, row.variant);
        assertFullRateList(reply, label);
        assert.equal(s.pendingActionProposal, undefined,
          `the offered follow-up is consumed for ${label}: ${JSON.stringify(s.pendingActionProposal)}`);
        assert.deepEqual([...(s.slots.servedSet ?? [])].sort((a, b) => a - b), [...OFFERED_IDS].sort((a, b) => a - b),
          `servedSet keeps all four offered flats for ${label}: ${JSON.stringify(s.slots.servedSet)}`);
        assert.deepEqual([...(s.slots.comparisonList?.ids ?? [])].sort((a, b) => a - b), [...OFFERED_IDS].sort((a, b) => a - b),
          `comparisonList records all four offered flats for ${label}: ${JSON.stringify(s.slots.comparisonList)}`);
        assert.ok(s.slots.comparisonList?.type === 'per_m2' || s.slots.comparisonList?.type === 'comparison',
          `list type recorded for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('offered-follow-up reported replay: the offer records the full promised set and «САКАМ» serves all four rates', async () => {
  const h = makeClassHandler('ct-offered-replay', OFFERED_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const chatId = 'ct-offered-replay-seq';
    const s = freshSession('test', chatId);
    seedPriorTwo(s);
    h.sessions.set(s);

    await h.handler.handle('test', chatId, 'ПРАШАВ САМО\nНЕ СУ СЕ ОДЛУЧИЛ\nПОКАЖИ МИ ГИ И ОСТАНАТИТЕ 2');
    const afterOffer = h.sessions.get(chatId)!;
    const offerReply = [...afterOffer.history].reverse().find(x => x.role === 'assistant')?.text ?? '';
    assert.match(offerReply, /Ако сакате, можам да Ви дадам цена за м² за сите станови од листата\./u,
      `the offer turn is served: ${offerReply.slice(0, 400)}`);
    assert.deepEqual(afterOffer.pendingActionProposal?.promisedSet, [...OFFERED_IDS],
      `the offer records the full promised set: ${JSON.stringify(afterOffer.pendingActionProposal)}`);
    assert.equal(afterOffer.pendingActionProposal?.promisedAction, 'price_per_m2_list',
      `the offer records promisedAction: ${JSON.stringify(afterOffer.pendingActionProposal)}`);
    assert.equal(afterOffer.pendingActionProposal?.source, 'served_set',
      `the offer records source served_set: ${JSON.stringify(afterOffer.pendingActionProposal)}`);

    await h.handler.handle('test', chatId, 'САКАМ');
    const after = h.sessions.get(chatId)!;
    const reply = [...after.history].reverse().find(x => x.role === 'assistant')?.text ?? '';
    assertFullRateList(reply, 'reported САКАМ');
    assert.equal(after.pendingActionProposal, undefined,
      `the proposal is consumed after the answer: ${JSON.stringify(after.pendingActionProposal)}`);
    assert.deepEqual([...(after.slots.servedSet ?? [])].sort((a, b) => a - b), [...OFFERED_IDS].sort((a, b) => a - b));
  } finally {
    console.log = origLog;
  }
});

test('offered-follow-up negative: «НЕ» declines the offered list and clears the proposal', async () => {
  const h = makeClassHandler('ct-offered-negative', OFFERED_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedOffer, 'НЕ');
    assert.doesNotMatch(reply, /евра за м²/u, `no rate list on refusal: ${reply.slice(0, 300)}`);
    assert.ok(ebsIn(reply).length === 0, `no flat rates on refusal: ${reply.slice(0, 300)}`);
    assert.match(reply, /цената за м²|цена за м²|нема да Ви ја дадам/iu,
      `the refusal names the price-per-m² offer: ${reply.slice(0, 300)}`);
    assert.equal(s.pendingActionProposal, undefined,
      `the refused proposal is consumed: ${JSON.stringify(s.pendingActionProposal)}`);
  } finally {
    console.log = origLog;
  }
});

void OFFER_LINE;
