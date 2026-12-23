/**
 * INCIDENT B CLASS TABLE — SERVICE-INTENT SPELLING AND SPACING.
 *
 * `DA KUPAM` is recognized; `DAKUPAM` (the same expression with the space
 * fused) was not. The class is every joined / separated / mixed-script form
 * of the buy-or-rent expression the service lexicon already knows, plus the
 * ambiguous and false-friend forms that must NOT be guessed as a market.
 *
 * The reported conversation is row 1 of the replay test. This table is written
 * BEFORE any fix and MUST fail on the current tree.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshSession, ChatSession } from '../../src/fsm/session';
import { normalizeMc } from '../../src/llm/normalize';
import { detectService, detectBothServices } from '../../src/llm/deterministic';
import { Property } from '../../src/data/properties';
import { makeClassHandler } from '../class-table-harness';

const ROWS: Property[] = [
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', lat: 41.994, lon: 21.417 },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', lat: 41.995, lon: 21.414 },
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 41.994, lon: 21.416 },
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. А 1', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: 41.996, lon: 21.413 },
  { eb: 51, id: 51, location: 'Центар', address: 'УЛ. Д 5', price: 150000, bedrooms: 3, sqm: 75, size: '75 м²', service: 'buy', lat: 41.995, lon: 21.415 },
] as Property[];

const BUY_VS_RENT_RE = /купување\s+или|под\s+закуп|купиле|изнајмиле/iu;
const BEDROOM_ASK_RE = /спални|соби/iu;
const BUDGET_ASK_RE = /цена|буџет|сума|кирија/iu;

const BUY_ROWS: Array<{ form: string; normalized: string }> = [
  { form: 'DA KUPAM', normalized: 'да купам' },
  { form: 'DAKUPAM', normalized: 'дакупам' },
  { form: 'ДА КУПАМ', normalized: 'да купам' },
  { form: 'ДАКУПАМ', normalized: 'дакупам' },
  { form: 'DA КУПАМ', normalized: 'да купам' },
  { form: 'ДА KUPAM', normalized: 'да купам' },
  { form: 'DA, KUPAM', normalized: 'да, купам' },
  { form: 'DA-KUPAM', normalized: 'да-купам' },
  { form: 'DA   KUPAM', normalized: 'да   купам' },
  { form: 'DA\nKUPAM', normalized: 'да\nкупам' },
  { form: 'SAKAM DA KUPAM', normalized: 'сакам да купам' },
  { form: 'SAKAM DAKUPAM', normalized: 'сакам дакупам' },
  { form: 'SAKAMDA KUPAM', normalized: 'сакамда купам' },
  { form: 'SAKAMDAKUPAM', normalized: 'сакамдакупам' },
  { form: 'САКАМ ДА КУПАМ', normalized: 'сакам да купам' },
  { form: 'САКАМ ДАКУПАМ', normalized: 'сакам дакупам' },
  { form: 'САКАМДАКУПАМ', normalized: 'сакамдакупам' },
  { form: 'BARAM DA KUPAM', normalized: 'барам да купам' },
  { form: 'BARAM DAKUPAM', normalized: 'барам дакупам' },
  { form: 'DA KUPUVAM', normalized: 'да купувам' },
  { form: 'DAKUPUVAM', normalized: 'дакупувам' },
  { form: 'SAKAM DA KUPUVAM', normalized: 'сакам да купувам' },
  { form: 'SAKAMDAKUPUVAM', normalized: 'сакамдакупувам' },
  { form: 'SAKAM DAKUPAM STANCE NA RUZVELTOVA ILI KAJ KATOLICKA', normalized: 'сакам дакупам станце на рузвелтова или кај католицка' },
  { form: 'SAKAM DA KUPAM STANCE NA RUZVELTOVA ILI KAJ KATOLICKA', normalized: 'сакам да купам станце на рузвелтова или кај католицка' },
];

const RENT_ROWS: Array<{ form: string; normalized: string }> = [
  { form: 'DA IZNAJMAM', normalized: 'да изнајмам' },
  { form: 'DAIZNAJMAM', normalized: 'даизнајмам' },
  { form: 'ДА ИЗНАЈМАМ', normalized: 'да изнајмам' },
  { form: 'ДАИЗНАЈМАМ', normalized: 'даизнајмам' },
  { form: 'SAKAM DA IZNAJMAM', normalized: 'сакам да изнајмам' },
  { form: 'SAKAM DAIZNAJMAM', normalized: 'сакам даизнајмам' },
  { form: 'SAKAMDAIZNAJMAM', normalized: 'сакамдаизнајмам' },
  { form: 'DAIZNAJMUVAM', normalized: 'даизнајмувам' },
  { form: 'SAKAM DAIZNAJMUVAM', normalized: 'сакам даизнајмувам' },
];

const AMBIGUOUS_ROWS: Array<{ form: string; normalized: string; note: string }> = [
  { form: 'MNOGU SKUPO', normalized: 'многу скупо', note: 'value complaint, not a market' },
  { form: 'SKUPO', normalized: 'скупо', note: 'expensive, not a market' },
  { form: 'СКУПО', normalized: 'скупо', note: 'expensive, not a market' },
  { form: 'KUPATILO', normalized: 'купатило', note: 'bathroom, not a market' },
  { form: 'КУПАТИЛО', normalized: 'купатило', note: 'bathroom, not a market' },
  { form: 'DA KUPAM ILI DA IZNAJMAM', normalized: 'да купам или да изнајмам', note: 'both markets named — never guess one' },
];

function makeServiceHandler(prefix: string) {
  const h = makeClassHandler(prefix, ROWS);
  const handler = h.handler as unknown as {
    handle(channel: string, chatId: string, text: string): Promise<void>;
  };
  let seq = 0;
  /** Discovery with location already on file and market still unknown. */
  const ask = async (message: string): Promise<{ reply: string; s: ChatSession; chatId: string }> => {
    const chatId = `${prefix}-${++seq}`;
    const s = freshSession('test', chatId);
    s.state = 'discovery';
    s.slots.location = 'Центар';
    s.slots.streetAnchors = ['Рузвелтова'];
    s.slots.streetAnchor = 'Рузвелтова';
    s.slots.house = false;
    s.slots.flat = true;
    h.sessions.set(s);
    await handler.handle('test', chatId, message);
    const after = h.sessions.get(chatId)!;
    return { reply: (after.lastTurn?.replies ?? []).join('\n'), s: after, chatId };
  };
  return { h, handler, ask };
}

test('Incident B replay: SAKAM DAKUPAM … preserves location and asks only missing criteria', async () => {
  const ctx = makeServiceHandler('ct-svc-replay');
  const chatId = 'ct-svc-replay-chat';
  const s = freshSession('test', chatId);
  ctx.h.sessions.set(s);
  const say = async (m: string): Promise<{ reply: string; s: ChatSession }> => {
    await ctx.handler.handle('test', chatId, m);
    const cur = ctx.h.sessions.get(chatId)!;
    return { reply: (cur.lastTurn?.replies ?? []).join('\n'), s: cur };
  };

  const turn1 = await say('SAKAM DAKUPAM STANCE NA RUZVELTOVA ILI KAJ KATOLICKA');
  assert.equal(turn1.s.slots.service, 'buy',
    `initial fused purchase intent is recognized: ${turn1.reply}`);
  assert.equal(turn1.s.state, 'discovery', 'the search enters discovery');
  assert.match(`${turn1.s.slots.streetAnchor ?? ''} ${(turn1.s.slots.streetAnchors ?? []).join(' ')}`,
    /Рузвелтов/iu, 'Roosevelt street location is preserved');
  assert.match(turn1.s.slots.poiAnchor ?? '', /Католич|Катедрал/iu,
    'Catholic Church landmark is preserved');
  assert.doesNotMatch(turn1.reply, BUY_VS_RENT_RE,
    `never re-asks buy-versus-rent after purchase intent is established: ${turn1.reply}`);
  assert.match(turn1.reply, BEDROOM_ASK_RE, `asks the missing bedroom count: ${turn1.reply}`);
  assert.match(turn1.reply, BUDGET_ASK_RE, `asks the missing budget: ${turn1.reply}`);

  const turn2 = await say('DAKUPAM');
  assert.equal(turn2.s.slots.service, 'buy', 'joined DAKUPAM keeps purchase intent');
  assert.doesNotMatch(turn2.reply, BUY_VS_RENT_RE,
    `DAKUPAM does not re-ask buy-versus-rent: ${turn2.reply}`);
  assert.match(turn2.reply, BEDROOM_ASK_RE, `still asks missing bedrooms: ${turn2.reply}`);
  assert.match(turn2.reply, BUDGET_ASK_RE, `still asks missing budget: ${turn2.reply}`);

  const turn3 = await say('DA KUPAM');
  assert.equal(turn3.s.slots.service, 'buy', 'separated DA KUPAM keeps purchase intent');
  assert.doesNotMatch(turn3.reply, BUY_VS_RENT_RE,
    `DA KUPAM does not re-ask buy-versus-rent: ${turn3.reply}`);
  assert.match(turn3.reply, BEDROOM_ASK_RE, `asks missing bedrooms: ${turn3.reply}`);
  assert.match(turn3.reply, BUDGET_ASK_RE, `asks missing budget: ${turn3.reply}`);
  assert.match(`${turn3.s.slots.streetAnchor ?? ''} ${(turn3.s.slots.streetAnchors ?? []).join(' ')}`,
    /Рузвелтов/iu, 'Roosevelt street survives the confirmation turns');
  assert.match(turn3.s.slots.poiAnchor ?? '', /Католич|Катедрал/iu,
    'Catholic Church landmark survives the confirmation turns');

  const turn4 = await say('TROSOBEN DO 190000');
  assert.equal(turn4.s.state, 'presentation', 'complete criteria present cards');
  assert.equal(turn4.s.slots.service, 'buy', 'purchase intent survives the search');
  assert.equal(turn4.s.slots.bedrooms, 3, 'bedrooms slot set');
  assert.equal(turn4.s.slots.budget, '190000', 'budget slot set');
  assert.match(`${turn4.s.slots.streetAnchor ?? ''} ${(turn4.s.slots.streetAnchors ?? []).join(' ')}`,
    /Рузвелтов/iu, 'Roosevelt street survives into presentation');
  assert.match(turn4.s.slots.poiAnchor ?? '', /Католич|Катедрал/iu,
    'Catholic Church landmark survives into presentation');
  assert.match(turn4.reply, /Евидентен број/iu, `cards are served: ${turn4.reply}`);
  assert.match(turn4.reply, /Рузвелтов|Католич|Катедрал/iu,
    `cards carry the retained location: ${turn4.reply}`);
});

test('Incident B class table: joined, separated, script and punctuation forms resolve to buy', async () => {
  const ctx = makeServiceHandler('ct-svc-buy');
  const failures: string[] = [];
  for (const row of BUY_ROWS) {
    const label = JSON.stringify(row.form);
    try {
      assert.equal(normalizeMc(row.form), row.normalized, `normalized form for ${label}`);
      const direct = detectService(row.form);
      assert.equal(direct, 'buy', `detectService recognizes ${label} as buy`);
      const { reply, s } = await ctx.ask(row.form);
      assert.equal(s.slots.service, 'buy', `handler records buy for ${label}: reply=${reply}`);
      assert.doesNotMatch(reply, BUY_VS_RENT_RE, `no buy-versus-rent re-ask for ${label}: ${reply}`);
      assert.match(reply, BEDROOM_ASK_RE, `asks missing bedrooms for ${label}: ${reply}`);
      assert.match(reply, BUDGET_ASK_RE, `asks missing budget for ${label}: ${reply}`);
      assert.equal(s.slots.location, 'Центар', `location preserved for ${label}`);
      assert.deepEqual(s.slots.streetAnchors, ['Рузвелтова'], `street preserved for ${label}`);
      assert.equal(s.slots.flat, true, `apartment type preserved for ${label}`);
      assert.equal(s.slots.house, false, `apartment type preserved for ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} buy rows failed:\n${failures.join('\n')}`);
});

test('Incident B class table: joined rent forms resolve to rent, not buy and not unknown', async () => {
  const ctx = makeServiceHandler('ct-svc-rent');
  const failures: string[] = [];
  for (const row of RENT_ROWS) {
    const label = JSON.stringify(row.form);
    try {
      assert.equal(normalizeMc(row.form), row.normalized, `normalized form for ${label}`);
      const direct = detectService(row.form);
      assert.equal(direct, 'rent', `detectService recognizes ${label} as rent`);
      const { reply, s } = await ctx.ask(row.form);
      assert.equal(s.slots.service, 'rent', `handler records rent for ${label}: reply=${reply}`);
      assert.doesNotMatch(reply, BUY_VS_RENT_RE, `no buy-versus-rent re-ask for ${label}: ${reply}`);
      assert.match(reply, BEDROOM_ASK_RE, `asks missing bedrooms for ${label}: ${reply}`);
      assert.match(reply, BUDGET_ASK_RE, `asks missing budget/rent for ${label}: ${reply}`);
      assert.equal(s.slots.location, 'Центар', `location preserved for ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rent rows failed:\n${failures.join('\n')}`);
});

test('Incident B class table: ambiguous and false-friend forms are not guessed as a market', async () => {
  const ctx = makeServiceHandler('ct-svc-ambiguous');
  const failures: string[] = [];
  for (const row of AMBIGUOUS_ROWS) {
    const label = `${JSON.stringify(row.form)} (${row.note})`;
    try {
      const direct = detectService(row.form);
      if (row.note.includes('both markets')) {
        // Either the dual-market reader owns it or the service stays unknown.
        // A single silent guess (`buy` or `rent`) is forbidden.
        assert.ok(direct === undefined || detectBothServices(row.form),
          `both-markets expression is not silently pinned to one market: ${label} → ${direct}`);
      } else {
        assert.equal(direct, undefined, `false friend is not a service: ${label}`);
      }
      const { s } = await ctx.ask(row.form);
      assert.notEqual(s.slots.service, 'buy', `false friend is not buy: ${label}`);
      assert.notEqual(s.slots.service, 'rent', `false friend is not rent: ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} ambiguous rows failed:\n${failures.join('\n')}`);
});
