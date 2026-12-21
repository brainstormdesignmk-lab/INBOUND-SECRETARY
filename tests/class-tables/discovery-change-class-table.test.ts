/**
 * CLASS 4 — DISCOVERY-CRITERION CHANGE.
 *
 * A message that names a new type and a location («PONUDI MI TROSOBEN VO
 * DEBAR MAALO», «SAKAM GARSONJERA VO AERODROM», «OFFER ME A STUDIO IN
 * AERODROM») updates the slot signature and serves the matching properties.
 * It never falls through to the generic discovery question.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-discovery-change-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards, ebsIn } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';

const ROWS: Property[] = [
  { eb: 84, id: 84, location: 'Дебар Маало', address: 'УЛ. ДМ 1', price: 150000, bedrooms: 3, sqm: 80, size: '80 м²', service: 'buy' },
  { eb: 85, id: 85, location: 'Дебар Маало', address: 'УЛ. ДМ 2', price: 145000, bedrooms: 3, sqm: 78, size: '78 м²', service: 'buy' },
  { eb: 86, id: 86, location: 'Дебар Маало', address: 'УЛ. ДМ 3', price: 180000, house: true, sqm: 150, size: '150 м²', service: 'buy' },
  { eb: 87, id: 87, location: 'Центар', address: 'УЛ. Ц 1', price: 120000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy' },
  { eb: 88, id: 88, location: 'Центар', address: 'УЛ. Ц 2', price: 125000, bedrooms: 2, sqm: 62, size: '62 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Ц 3', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 89, id: 89, location: 'Аеродром', address: 'УЛ. А 1', price: 45000, studio: true, sqm: 30, size: '30 м²', service: 'buy' },
  { eb: 90, id: 90, location: 'Аеродром', address: 'УЛ. А 2', price: 47000, studio: true, sqm: 32, size: '32 м²', service: 'buy' },
  { eb: 46, id: 46, location: 'Аеродром', address: 'УЛ. А 3', price: 72000, bedrooms: 2, sqm: 43, size: '43 м²', service: 'buy' },
];

/** A stale presentation + action proposal from the previous comparison. */
function seedStale(s: ChatSession): void {
  seedCards(s, [66, 46]);
  s.slots.location = 'Аеродром';
  s.slots.bedrooms = 2;
  s.slots.garsonjera = true;
  s.slots.propertyId = 46;
  s.slots.interestedPropertyId = 46;
  s.slots.currentBatch = [66, 46];
  s.slots.presentedIds = [66, 46];
  s.slots.servedSet = [66, 46];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 66 }, { type: 'property', propertyId: 46 }];
  s.turnSeq = 3;
  s.pendingActionProposal = {
    action: 'book_visit',
    question: 'Дали да Ви го закажам разгледувањето за него, или сакате да го видите и другиот?',
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    recommended: 66,
    alternatives: [46],
    propertyIds: [66, 46],
    source: 'comparison',
  };
}

interface Expectation {
  ebs: number[];
  location: string;
  bedrooms?: number;
  house?: boolean;
  garsonjera?: boolean;
}

function expectationFor(row: { variant: string }): Expectation | undefined {
  const raw = row.variant.toLowerCase();
  const loc = /дебар|debar/u.test(raw) ? 'Дебар Маало'
    : /центар|centar/u.test(raw) ? 'Центар'
      : /аеродром|aerodrom/u.test(raw) ? 'Аеродром' : '';
  if (!loc) return undefined;
  if (/куќа|кука|kukja|kuka|house/u.test(raw)) {
    return { ebs: loc === 'Дебар Маало' ? [86] : [], location: loc, house: true };
  }
  if (/гарсоњера|гарсонера|garsonjera|garsonera|студио|studio/u.test(raw)) {
    return { ebs: loc === 'Аеродром' ? [89, 90] : [], location: loc, garsonjera: true };
  }
  if (/трособен|trosoben|three[\s-]*bedroom|3[\s-]*bedroom/u.test(raw)) {
    return { ebs: loc === 'Дебар Маало' ? [84, 85] : [], location: loc, bedrooms: 3 };
  }
  if (/двособен|dvosoben|two[\s-]*bedroom|2[\s-]*bedroom/u.test(raw)) {
    return { ebs: loc === 'Центар' ? [87, 88] : [], location: loc, bedrooms: 2 };
  }
  return undefined;
}

const file = loadTypoFile('discovery-change');
const rows = tableRows(file);
const GENERIC = /Кажете ми што барате|куќа, деловен простор или нешто друго|Не, Станот со Евидентен број 53/iu;

test('discovery-change class table: every type+location row updates the slots and serves the matching rows', async () => {
  const h = makeClassHandler('ct-discovery-change', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const exp = expectationFor(row);
        assert.ok(exp && exp.ebs.length > 0, `the row names a type + location with fixture stock: ${label}`);
        const { reply, s } = await h.run(seedStale, row.variant);
        const served = ebsIn(reply);
        assert.deepEqual(served.slice().sort((a, b) => a - b), [...exp.ebs].sort((a, b) => a - b),
          `serves exactly the matching rows: ${label} → ${reply.slice(0, 320)}`);
        assert.ok(served.every(eb => !([66, 46].includes(eb))),
          `never the stale distractors: ${label} → ${JSON.stringify(served)}`);
        assert.equal(s.slots.location, exp.location, `location slot updated: ${label}`);
        if (exp.bedrooms !== undefined) assert.equal(s.slots.bedrooms, exp.bedrooms, `bedrooms slot updated: ${label}`);
        if (exp.house) assert.equal(s.slots.house, true, `house slot set: ${label}`);
        if (exp.garsonjera) assert.equal(s.slots.garsonjera, true, `garsonjera slot set: ${label}`);
        if (exp.garsonjera) assert.equal(s.slots.bedrooms, undefined, `stale bedroom count cleared for studio: ${label}`);
        if (exp.house) assert.equal(s.slots.bedrooms, undefined, `stale bedroom count cleared for house: ${label}`);
        assert.equal(s.slots.propertyId, undefined, `stale property cleared: ${label}`);
        assert.doesNotMatch(reply, GENERIC, `never the generic discovery or stale location-correction reply: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('discovery-change reported replay: the three-turn capture ends with the matching Debar Maalo flats', async () => {
  const h = makeClassHandler('ct-discovery-change-replay', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  let replies: string[] = [];
  let s: ChatSession;
  try {
    const res = await h.runSeq(seedStale, [
      'SPOREDI MI KAKVA CENA IMAAT PO KVADRAT STANOVIVE',
      'NI EDEN NE SAKAM DA VIDAM',
      'PONUDI MI TROSOBEN VO DEBAR MAALO',
    ]);
    replies = res.replies;
    s = res.s;
  } finally {
    console.log = origLog;
  }
  const reply = replies[2] ?? '';
  assert.deepEqual(ebsIn(reply).slice().sort((a, b) => a - b), [84, 85],
    `serves the three-bedroom Debar Maalo flats: ${reply.slice(0, 360)}`);
  assert.doesNotMatch(reply, GENERIC, `never the generic discovery fallback: ${reply.slice(0, 360)}`);
  assert.equal(s!.slots.location, 'Дебар Маало', 'the new location is in the slot signature');
  assert.equal(s!.slots.bedrooms, 3, 'the new room count is in the slot signature');
  assert.equal(s!.slots.propertyId, undefined, 'the stale property is cleared');
  assert.ok(logs.some(l => /\[discovery-change\] type .*Дебар Маало.*served 2 properties/u.test(l)),
    `the mechanism counter records the change: ${logs.filter(l => l.includes('[discovery-change]')).join(' | ')}`);
});

test('discovery-change reported replays: two-bedroom in Centar and studio in Aerodrom serve their matches', async () => {
  const h = makeClassHandler('ct-discovery-change-replays', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet this replay */ };
  try {
    for (const [variant, expected] of [
      ['PONUDI MI DVOSOBEN VO CENTAR', [87, 88]],
      ['SAKAM GARSONJERA VO AERODROM', [89, 90]],
    ] as const) {
      const { reply, s } = await h.run(seedStale, variant);
      assert.deepEqual(ebsIn(reply).slice().sort((a, b) => a - b), [...expected],
        `serves the matching rows for «${variant}»: ${reply.slice(0, 320)}`);
      assert.doesNotMatch(reply, GENERIC, `never the generic fallback for «${variant}»: ${reply.slice(0, 260)}`);
      assert.equal(s.slots.propertyId, undefined, `stale property cleared for «${variant}»`);
    }
  } finally {
    console.log = origLog;
  }
});
