/**
 * CLASS E — DETAILS ACTION CLASS TABLE.
 *
 * The live capture:
 *   [10:16] 69 I 75 GI GLEDAV …  -> pair identity answer asking "За кој од нив
 *                                 сакате повеќе детали?" (no pending record)
 *   [10:17] ZA DVATA             -> duplicate per-m² rate summary, not details.
 *
 * The details offer is a pending typed action over the pair the answer named.
 * A set marker resolves through the existing served-set resolver against that
 * proposal; the answer is built from actual feed fields, never invented.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, POOL } from '../class-table-harness';
import { freshSession } from '../../src/fsm/session';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { buildPropertyContext } from '../../src/llm/prompts';
import { setMarkerSizeOf } from '../../src/llm/setReference';

const P69: Property = {
  eb: 69, id: 69, location: 'Центар', landmark: 'Универзална сала',
  address: 'УЛ. А 1', price: 99000, bedrooms: 2, sqm: 51, size: '51 м²',
  service: 'buy', floor: 4, totalFloors: 8, yearBuilt: 2015,
  features: ['паркет', 'клима', 'лифт'],
  details: 'Реновиран стан со паркет, светла дневна и нова кујна. Има тераса кон југ.',
  landmarks: [{ landmark: 'Универзална сала', distance_m: 320 }],
} as Property;

const P75: Property = {
  eb: 75, id: 75, location: 'Карпош', landmark: 'Железничка станица',
  address: 'УЛ. Б 1', price: 154000, bedrooms: 3, sqm: 76, size: '76 м²',
  service: 'buy', floor: 2, totalFloors: 5, yearBuilt: 2019,
  features: ['ново', 'гараж'],
  details: 'Светол трисобен стан со поглед кон Водно.',
  landmarks: [{ landmark: 'Железничка станица', distance_m: 410 }],
} as Property;

const EMPTY_69: Property = {
  eb: 69, id: 69, location: 'Центар', address: 'УЛ. А 1',
  price: 99000, bedrooms: 2, sqm: 51, size: '51 м²', service: 'buy',
} as Property;

const EMPTY_75: Property = {
  eb: 75, id: 75, location: 'Карпош', address: 'УЛ. Б 1',
  price: 154000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy',
} as Property;

const ROWS: Property[] = [
  ...POOL,
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. Ц 1', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy' } as Property,
  P69, P75,
];

const PAIR_TURN = '69 I 75 GI GLEDAV';

function seedStalePair(): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    s.state = 'presentation';
    s.slots.service = 'buy';
    s.slots.presentedIds = [78, 74];
    s.slots.currentBatch = [78, 74];
    s.slots.servedSet = [78, 74];
    s.slots.lastServedEntities = [
      { type: 'property', propertyId: 78 },
      { type: 'property', propertyId: 74 },
    ];
    s.turnSeq = 5;
  };
}

const DETAIL_MARKERS = [
  'ZA DVATA',
  'ЗА ДВАТА',
  'ZA DVA',
  'ЗА ДВА',
  'ZA DVETE',
  'ЗА ДВЕТЕ',
  'ZA DVE',
  'ЗА ДВЕ',
  'both',
  'for both',
  'the two',
  'these two',
  'ZA OVIE',
  'ЗА ОВИЕ',
  'ZA SITE',
  'ЗА СИТЕ',
];

function assertDetailsFor69And75(reply: string): void {
  for (const eb of [69, 75]) {
    assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
      `details for EB ${eb}: ${reply.slice(0, 320)}`);
  }
  for (const eb of [74, 78, 84, 66]) {
    assert.doesNotMatch(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'),
      `stale/other EB ${eb} is not in the details set: ${reply.slice(0, 320)}`);
  }
}

test('details action class table: pair identity records the pending details action and GI GLEDAV visits both', async () => {
  const h = makeClassHandler('ct-details-pair', ROWS);
  const { replies, s } = await h.runSeq(seedStalePair(), [PAIR_TURN]);
  assert.match(replies[0]!, /За кој од нив сакате повеќе детали\?/iu,
    `pair identity asks the details question: ${replies[0]}`);
  assert.deepEqual(s.slots.visitedEbs, [69, 75],
    'GI GLEDAV records the visited pair from the message, not the stale presented set');
  assert.deepEqual(s.slots.lastNamedSet, [69, 75], 'the named pair is recorded');
  assert.deepEqual(s.pendingActionProposal?.propertyIds, [69, 75],
    'the pending details proposal carries the pair');
  assert.equal(s.pendingActionProposal?.action, 'details',
    'the proposal is a typed details action');
  assert.equal(s.slots.feeRejections ?? 0, 0, 'pair identity burns no fee rung');
  assert.equal(s.slots.provisionRejections ?? 0, 0, 'pair identity burns no commission rung');
});

test('details action class table: every set marker serves actual details for the pending pair, no stale cards', async () => {
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const marker of DETAIL_MARKERS) {
      try {
        assert.ok(setMarkerSizeOf(marker) !== undefined, `existing set resolver knows ${JSON.stringify(marker)}`);
        const h = makeClassHandler('ct-details-marker', ROWS);
        const { replies, s } = await h.runSeq(seedStalePair(), [PAIR_TURN, marker]);
        const reply = replies[replies.length - 1]!;
        assertDetailsFor69And75(reply);
        assert.match(reply, /паркет/iu, `actual details of EB 69: ${marker} -> ${reply.slice(0, 320)}`);
        assert.match(reply, /гараж/iu, `actual details of EB 75: ${marker} -> ${reply.slice(0, 320)}`);
        assert.match(reply, /2015/u, `actual yearBuilt of EB 69: ${marker}`);
        assert.match(reply, /2019/u, `actual yearBuilt of EB 75: ${marker}`);
        assert.match(reply, /4 од 8 кат/u, `actual floor of EB 69: ${marker}`);
        assert.match(reply, /2 од 5 кат/u, `actual floor of EB 75: ${marker}`);
        assert.equal(s.state, 'presentation', `answering details does not move the funnel: ${marker}`);
        assert.equal(s.pendingActionProposal, undefined, `the answered details action is cleared: ${marker}`);
        assert.deepEqual(s.slots.visitedEbs, [69, 75], `visited history is preserved: ${marker}`);
        assert.equal(s.slots.feeRejections ?? 0, 0, `no fee rung: ${marker}`);
        assert.equal(s.slots.provisionRejections ?? 0, 0, `no commission rung: ${marker}`);
      } catch (e) {
        failures.push(`${JSON.stringify(marker)}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('details action class table: actual fields come from the row and buildPropertyContext, never invented', async () => {
  const h = makeClassHandler('ct-details-fields', ROWS);
  const { replies } = await h.runSeq(seedStalePair(), [PAIR_TURN, 'ZA DVATA']);
  const reply = replies[1]!;
  const ctx = JSON.parse(buildPropertyContext([P69, P75])) as Array<Record<string, unknown>>;
  assert.deepEqual(ctx[0]?.features, ['паркет', 'клима', 'лифт']);
  assert.deepEqual(ctx[1]?.features, ['ново', 'гараж']);
  assert.match(String(ctx[0]?.details), /Реновиран стан со паркет/iu);
  assert.match(String(ctx[1]?.details), /Светол трисобен стан/iu);
  assert.match(reply, /паркет, клима, лифт/u, `features of EB 69: ${reply}`);
  assert.match(reply, /ново, гараж/u, `features of EB 75: ${reply}`);
  assert.match(reply, /Реновиран стан со паркет/iu, `details of EB 69: ${reply}`);
  assert.match(reply, /Светол трисобен стан/iu, `details of EB 75: ${reply}`);
  assert.match(reply, /51 м²/u, `size of EB 69: ${reply}`);
  assert.match(reply, /76 м²/u, `size of EB 75: ${reply}`);
  assert.match(reply, /99\.000/u, `price of EB 69: ${reply}`);
  assert.match(reply, /154\.000/u, `price of EB 75: ${reply}`);
  assert.match(reply, /Универзална сала/u, `landmark of EB 69: ${reply}`);
  assert.match(reply, /Железничка станица/u, `landmark of EB 75: ${reply}`);
  assert.match(reply, /Изградена е во 2015 година/u, `yearBuilt of EB 69: ${reply}`);
  assert.match(reply, /Изградена е во 2019 година/u, `yearBuilt of EB 75: ${reply}`);
});

test('details action class table: missing fields are reported honestly, never filled with invented facts', async () => {
  const h = makeClassHandler('ct-details-missing', [EMPTY_69, EMPTY_75]);
  const { replies, s } = await h.runSeq(seedStalePair(), [PAIR_TURN, 'ZA DVATA']);
  const reply = replies[1]!;
  assertDetailsFor69And75(reply);
  assert.match(reply, /Немам посебен податок за состојбата/iu,
    `missing condition is honest: ${reply.slice(0, 400)}`);
  assert.match(reply, /Немам запишан кат/iu,
    `missing floor is honest: ${reply.slice(0, 400)}`);
  assert.match(reply, /Немам зачувани фотографии/iu,
    `missing photos is honest: ${reply.slice(0, 400)}`);
  assert.doesNotMatch(reply, /паркет|лифт|гараж|реновир|Изградена е во|\d+\s*од\s*\d+\s*кат/iu,
    `no invented details/year/floor: ${reply.slice(0, 400)}`);
  assert.equal(s.slots.feeRejections ?? 0, 0, 'no fee rung');
});

test('details action class table: an unrelated price question replays without consuming the pending details action', async () => {
  const h = makeClassHandler('ct-details-price-replay', ROWS);
  const { replies, s } = await h.runSeq(seedStalePair(), [PAIR_TURN, 'KOLKU E CENA NA 69 ?', 'ZA DVATA']);
  assert.match(replies[1]!, /99\.000/u, `the price question is answered: ${replies[1]}`);
  assertDetailsFor69And75(replies[2]!);
  assert.match(replies[2]!, /паркет/iu, `details still served after price question: ${replies[2]!.slice(0, 320)}`);
  assert.equal(s.pendingActionProposal, undefined, 'details action consumed by ZA DVATA');
});

test('details action class table: a new pair identity supersedes the previous details proposal', async () => {
  const h = makeClassHandler('ct-details-supersede', ROWS);
  const { replies, s } = await h.runSeq(seedStalePair(), [
    PAIR_TURN,
    '84 I 66 GI GLEDAV',
    'ZA DVATA',
  ]);
  assert.match(replies[1]!, /Евидентен број 84/u, `second pair served: ${replies[1]}`);
  assert.match(replies[2]!, /Евидентен број 84/u, `details for the new pair: ${replies[2]!.slice(0, 320)}`);
  assert.match(replies[2]!, /Евидентен број 66/u);
  assert.doesNotMatch(replies[2]!, /Евидентен број (?:69|75)(?!\d)/u,
    `the old pair is not served after supersede: ${replies[2]!.slice(0, 320)}`);
  assert.equal(s.slots.feeRejections ?? 0, 0);
});

test('details action class table: an offense before the answer is a strike, and the clean details answer decays it', async () => {
  const h = makeClassHandler('ct-details-offense', ROWS);
  const { replies, s } = await h.runSeq(seedStalePair(), [PAIR_TURN, 'PUSIS KUR', 'ZA DVATA']);
  assert.match(replies[1]!, /професионал/iu, `offense gets the professional warning: ${replies[1]}`);
  assertDetailsFor69And75(replies[2]!);
  assert.equal(s.strikes, 0, 'the clean details answer decays strike 1');
  assert.equal(s.slots.feeRejections ?? 0, 0);
});

test('details action class table: an ambiguous arithmetic clarification preserves the pending details action and fee/visit state', async () => {
  const h = makeClassHandler('ct-details-ambiguous', ROWS);
  const seed = (s: ChatSession): void => {
    seedStalePair()(s);
    s.slots.visitEbs = [69, 75];
    s.slots.feeDisclosed = true;
    s.slots.feeRejections = 2;
    s.slots.provisionRejections = 1;
  };
  const { replies, s } = await h.runSeq(seed, [PAIR_TURN, '2% OD CENATA', 'ZA DVATA']);
  assert.match(replies[1]!, /69[\s\S]*75|75[\s\S]*69/iu,
    `ambiguous arithmetic clarifies rather than guessing: ${replies[1]}`);
  assert.match(replies[1]!, /[?？]/u, `clarification is a question: ${replies[1]}`);
  assertDetailsFor69And75(replies[2]!);
  assert.deepEqual(s.slots.visitedEbs, [69, 75], 'visited set is preserved');
  assert.deepEqual(s.slots.visitEbs, [69, 75], 'visit set is preserved');
  assert.deepEqual(s.slots.lastNamedSet, [69, 75], 'named set is preserved');
  assert.deepEqual(s.slots.presentedIds, [78, 74, 69, 75], 'presented history is preserved and extended');
  assert.equal(s.slots.feeRejections, 2, 'fee ladder state is preserved');
  assert.equal(s.slots.provisionRejections, 1, 'commission ladder state is preserved');
  assert.equal(s.pendingActionProposal, undefined, 'details action consumed after the clarification');
});

test('details action class table: the pending proposal expires after its five-turn TTL', async () => {
  const h = makeClassHandler('ct-details-ttl', ROWS);
  const chatId = 'ct-details-ttl-chat';
  const s = freshSession('test', chatId);
  seedStalePair()(s);
  h.sessions.set(s);
  await h.handler.handle('test', chatId, PAIR_TURN);
  const afterPair = h.sessions.get(chatId)!;
  assert.equal(afterPair.pendingActionProposal?.action, 'details', 'proposal recorded on the pair turn');
  for (let i = 0; i < 6; i++) {
    await h.handler.handle('test', chatId, 'KOLKU E CENA NA 69 ?');
  }
  const afterTtl = h.sessions.get(chatId)!;
  assert.equal(afterTtl.pendingActionProposal, undefined,
    'the un-answered details proposal expires after the five-turn TTL');
});
