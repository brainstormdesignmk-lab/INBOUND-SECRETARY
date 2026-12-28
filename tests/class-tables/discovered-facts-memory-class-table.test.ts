/**
 * CLASS — DISCOVERED-FACTS MEMORY (the 13:24 capture).
 *
 * The client says «SAKAM DA IZNAJMAM STAN VO GJORCE», then «DVOSOBEN 300»,
 * then «300 EVRA». The region (Gjorče), the bedrooms (2) and the rent (300)
 * are ONE spec kept across turns; «300» is the rent, never an EB; the served
 * properties must match ALL the specs (Gjorče + two-bedroom + rent <= 300).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-discovered-facts-memory-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { freshSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf, ebsIn, seedCards } from '../class-table-harness';
import { matchClassVariant } from '../../src/llm/v1Classes';

const ROWS: Property[] = [
  { eb: 101, id: 101, location: 'Ѓорче Петров', address: 'Ѓорче Петров', price: 300, bedrooms: 2, sqm: 55, size: '55 м²', service: 'rent', features: ['лифт', 'парно'], lat: 42.03, lon: 21.38, details: 'двособен стан во Ѓорче Петров' },
  { eb: 102, id: 102, location: 'Ѓорче Петров', address: 'Ѓорче Петров', price: 280, bedrooms: 2, sqm: 50, size: '50 м²', service: 'rent', features: ['парно'], lat: 42.031, lon: 21.381, details: 'двособен стан во Ѓорче Петров' },
  { eb: 103, id: 103, location: 'Ѓорче Петров', address: 'Ѓорче Петров', price: 350, bedrooms: 3, sqm: 70, size: '70 м²', service: 'rent', features: ['лифт'], lat: 42.032, lon: 21.382, details: 'трисобен стан во Ѓорче Петров' },
  { eb: 104, id: 104, location: 'Ѓорче Петров', address: 'Ѓорче Петров', price: 250, bedrooms: 1, sqm: 30, size: '30 м²', service: 'rent', studio: true, features: [], lat: 42.033, lon: 21.383, details: 'гарсоњера во Ѓорче Петров' },
  { eb: 76, id: 76, location: 'Центар', address: 'Центар', price: 200, bedrooms: 0, sqm: 24, size: '24 м²', service: 'rent', studio: true, features: [], lat: 41.998, lon: 21.43, details: 'гарсоњера' },
  { eb: 48, id: 48, location: 'Карпош III', address: 'Карпош III', price: 250, bedrooms: 3, sqm: 70, size: '70 м²', service: 'rent', features: ['лифт'], lat: 42.0, lon: 21.39, details: 'трисобен стан' },
  { eb: 52, id: 52, location: 'Аеродром', address: 'Аеродром', price: 290, bedrooms: 2, sqm: 60, size: '60 м²', service: 'rent', features: ['паркинг', 'лифт'], lat: 41.98, lon: 21.46, details: 'двособен стан во Аеродром' },
  { eb: 62, id: 62, location: 'Тафталиџе', address: 'Тафталиџе', price: 450, bedrooms: 2, sqm: 100, size: '100 м²', service: 'rent', house: true, features: [], lat: 41.99, lon: 21.40, details: 'куќа за издавање' },
];

type Facts = { location?: string; bedrooms?: number; rentBudget?: number; service?: string; type?: string };
type SlotsWithFacts = ChatSession['slots'] & { discoveredFacts?: Facts };

const rows = tableRows(loadTypoFile('discovered-facts-memory'));

function roomsOf(variant: string): number {
  const t = variant.toLowerCase();
  if (/трособен|trosoben|three[-\s]?bedroom/u.test(t)) return 3;
  if (/две\s+спални|dve\s+spalni/u.test(t)) return 3; // two bedrooms = three rooms (feed convention)
  if (/еднособен|ednosoben/u.test(t)) return 1;
  return 2;
}

function isStudioVariant(variant: string): boolean {
  return /гарсоњер|garsonjer|studio/u.test(variant.toLowerCase());
}

/** The class keeps the market the row STATES: the lexicon includes a few
 *  explicit buy siblings («сакам да купам стан», «i want to buy a flat»,
 *  «baram stan za kupuvanje»); those must record buy, not be flipped to rent. */
function serviceOf(variant: string): 'rent' | 'buy' {
  return /купам|kupam|kupuv|kupuvanje|\bbuy\b|prodazh/iu.test(variant) ? 'buy' : 'rent';
}

function seedForRow(form: string): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    if (form === 'region_wish' || form === 'region_only' || form === 'type_wish') {
      s.state = form === 'type_wish' ? 'discovery' : 'idle';
      if (form === 'region_only') {
        // The region alone answers the area criterion of an open rent/flat discovery.
        s.state = 'discovery';
        s.slots.service = 'rent';
        s.slots.house = false;
        s.slots.flat = true;
      }
      return;
    }
    // Bedroom / rent answers land on the discovery memory already holding Gjorče.
    s.state = 'discovery';
    s.slots.service = 'rent';
    s.slots.location = 'Ѓорче Петров';
    s.slots.house = false;
    s.slots.flat = true;
    if (form === 'rent_only') {
      s.slots.bedrooms = 2;
    }
  };
}

test('discovered-facts-memory class table: every row records the fact and never reads 300 as an EB', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-dfm', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn log for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const hit = matchClassVariant(row.variant, 'discovered-facts-memory');
        assert.ok(hit, `the class grammar matches the row itself: ${label}`);
        const canonical = hit!.variant.toLowerCase();
        const expectedService = serviceOf(canonical);
        const { reply, s } = await h.run(seedForRow(row.form), row.variant);
        const slots = s.slots as SlotsWithFacts;
        const facts = slots.discoveredFacts;
        assert.doesNotMatch(reply, /Евидентен број 300|Евидентен број 300 го нема|300 не постои|го нема во системот|не постои во нашата база/iu,
          `the 300 is never read as an EB in ${label}: ${reply.slice(0, 240)}`);
        assert.equal(s.slots.unavailableProperty, undefined, `no missing-EB record for ${label}`);
        assert.notEqual(s.state, 'property_query', `no property_query ghost state for ${label}`);
        if (row.form === 'region_wish' || row.form === 'region_only') {
          assert.equal(s.slots.location, 'Ѓорче Петров', `the Gjorče region is recorded for ${label}`);
          assert.equal(facts?.location, 'Ѓорче Петров', `the discovered-facts record keeps Gjorče for ${label}`);
          if (row.form === 'region_wish') {
            assert.equal(s.slots.service, expectedService, `the market wish is recorded for ${label}`);
            assert.match(reply, /спални/iu, `the discovery asks bedrooms for ${label}: ${reply.slice(0, 240)}`);
            assert.match(reply, /кирија|евра|цена/iu, `the discovery asks the rent for ${label}: ${reply.slice(0, 240)}`);
            assert.equal(s.state, 'discovery', `the discovery stays open for ${label}`);
          } else {
            assert.equal(s.state, 'discovery', `the discovery stays open for ${label}`);
            assert.match(reply, /спални/iu, `the discovery asks bedrooms for ${label}: ${reply.slice(0, 240)}`);
            assert.match(reply, /кирија|евра|цена/iu, `the discovery asks the rent for ${label}: ${reply.slice(0, 240)}`);
          }
        } else if (row.form === 'type_wish') {
          assert.equal(s.slots.service, expectedService, `the market wish is recorded for ${label}`);
          assert.equal(s.slots.location, undefined, `no location invented for ${label}`);
          assert.match(reply, /дел од градот|населба|каде|локација/iu,
            `the discovery asks the area for ${label}: ${reply.slice(0, 240)}`);
        } else if (row.form === 'bedrooms_rent_bare') {
          const wantRooms = roomsOf(canonical);
          assert.equal(s.slots.location, 'Ѓорче Петров', `the Gjorče spec is kept for ${label}`);
          assert.equal(s.slots.bedrooms, wantRooms, `bedrooms are recorded for ${label}`);
          assert.equal(s.slots.budget, '300', `the 300 is the rent/budget for ${label}`);
          assert.equal(facts?.location, 'Ѓорче Петров', `discovered-facts location for ${label}`);
          assert.equal(facts?.rentBudget, 300, `discovered-facts rent for ${label}`);
          // If the turn served cards, they must obey ALL specs: Gjorče, the
          // requested rooms, rent <= 300 (never a city-wide variety).
          for (const eb of ebsIn(reply)) {
            const p = ROWS.find(x => x.eb === eb)!;
            assert.equal(p.location, 'Ѓорче Петров', `served EB ${eb} matches Gjorče for ${label}`);
            assert.equal(p.bedrooms, wantRooms, `served EB ${eb} matches the bedrooms for ${label}`);
            assert.ok((p.price ?? Infinity) <= 300, `served EB ${eb} matches the rent cap for ${label}`);
          }
        } else if (row.form === 'rent_only') {
          assert.equal(s.slots.budget, '300', `the rent is recorded for ${label}`);
          assert.equal(s.slots.location, 'Ѓорче Петров', `the Gjorče spec survives «300 EVRA» for ${label}`);
          assert.equal(s.slots.bedrooms, 2, `the bedrooms spec survives for ${label}`);
          assert.equal(facts?.rentBudget, 300, `discovered-facts rent for ${label}`);
          assert.deepEqual(ebsIn(reply), [101, 102],
            `the full-spec Gjorče/two-bedroom/300 matches are served for ${label}: ${reply.slice(0, 300)}`);
          assert.doesNotMatch(reply, /разновидни опции|најпопуларните и најбараните населби/iu,
            `never the city-wide variety for ${label}`);
        } else if (row.form === 'bedrooms_only') {
          assert.equal(s.slots.location, 'Ѓорче Петров', `the Gjorče spec is kept for ${label}`);
          assert.equal(s.slots.budget, undefined, `no rent invented before it is given for ${label}`);
          if (isStudioVariant(canonical)) {
            assert.ok(s.slots.garsonjera === true || s.slots.bedrooms === 0,
              `the studio category is remembered for ${label}`);
          } else {
            assert.equal(s.slots.bedrooms, roomsOf(canonical), `bedrooms are recorded for ${label}`);
          }
          assert.match(reply, /кирија|евра|цена|буџет/iu,
            `the discovery asks the remaining rent criterion for ${label}: ${reply.slice(0, 240)}`);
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

test('discovered-facts-memory reported replay 13:24: Gjorče + DVOSOBEN 300 + 300 EVRA serves only the full-spec matches', async () => {
  const h = makeClassHandler('ct-dfm-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const chatId = 'dfm-replay';
    const s = freshSession('test', chatId);
    h.sessions.set(s);
    const send = async (text: string): Promise<string> => {
      h.sent.length = 0;
      await h.handler.handle('test', chatId, text);
      return h.sent.join('\n');
    };

    const r1 = await send('SAKAM DA IZNAJMAM STAN VO GJORCE');
    const s1 = h.sessions.get(chatId)!;
    assert.equal(s1.slots.location, 'Ѓорче Петров', `turn 1 records Gjorče: ${r1.slice(0, 220)}`);
    assert.equal(s1.slots.service, 'rent', 'turn 1 records the rent service');
    assert.equal(s1.state, 'discovery', 'turn 1 opens discovery');
    assert.match(r1, /спални/iu, `turn 1 asks bedrooms: ${r1.slice(0, 240)}`);
    assert.match(r1, /кирија|евра|цена/iu, `turn 1 asks the rent: ${r1.slice(0, 240)}`);

    const r2 = await send('DVOSOBEN 300');
    const s2 = h.sessions.get(chatId)!;
    assert.equal(s2.slots.bedrooms, 2, `turn 2 records bedrooms = 2: ${r2.slice(0, 220)}`);
    assert.equal(s2.slots.budget, '300', `turn 2 records rent = 300: ${r2.slice(0, 220)}`);
    assert.equal(s2.slots.location, 'Ѓорче Петров', 'turn 2 keeps Gjorče');
    assert.notEqual(s2.state, 'property_query', `turn 2 does not become a missing-EB query: ${r2.slice(0, 220)}`);
    assert.equal(s2.slots.unavailableProperty, undefined, 'turn 2 records no missing EB 300');
    assert.doesNotMatch(r2, /Евидентен број 300|300 не постои|го нема во системот|не постои во нашата база/iu,
      `turn 2 never answers «EB 300 does not exist»: ${r2.slice(0, 240)}`);
    assert.deepEqual([...(s2.slots as SlotsWithFacts).discoveredFacts ? [(s2.slots as SlotsWithFacts).discoveredFacts!.location, (s2.slots as SlotsWithFacts).discoveredFacts!.bedrooms, (s2.slots as SlotsWithFacts).discoveredFacts!.rentBudget] : []], ['Ѓорче Петров', 2, 300],
      'the discovered-facts record holds location, bedrooms and rent');

    const r3 = await send('300 EVRA');
    const s3 = h.sessions.get(chatId)!;
    assert.equal(s3.slots.budget, '300', `turn 3 keeps rent = 300: ${r3.slice(0, 220)}`);
    assert.equal(s3.slots.location, 'Ѓорче Петров', 'turn 3 keeps Gjorče');
    assert.deepEqual(ebsIn(r3), [101, 102],
      `turn 3 serves every full-spec match and nothing else: ${r3.slice(0, 320)}`);
    assert.doesNotMatch(r3, /Евидентен број 76|Евидентен број 48|Евидентен број 52/iu,
      `turn 3 never serves city-wide 300-EUR variety: ${r3.slice(0, 320)}`);
    assert.doesNotMatch(r3, /разновидни опции|најпопуларните и најбараните населби/iu,
      `turn 3 never says «various options»: ${r3.slice(0, 320)}`);
  } finally {
    console.log = origLog;
  }
});

test('discovered-facts-memory replay from a cards presentation keeps the memory too', async () => {
  // A sibling shape: the same facts arrive after a stale card batch. The
  // memory is the source — the last shown flat cannot replace Gjorče.
  const h = makeClassHandler('ct-dfm-sibling', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seed => {
      seedCards(seed, [76, 48]);
      seed.slots.location = 'Ѓорче Петров';
      seed.slots.service = 'rent';
      seed.slots.bedrooms = 2;
    }, '300 EVRA');
    assert.deepEqual(ebsIn(reply), [101, 102], `the memory still serves both Gjorče matches: ${reply.slice(0, 320)}`);
    assert.equal(s.slots.location, 'Ѓорче Петров', 'the sibling keeps Gjorče');
  } finally {
    console.log = origLog;
  }
});
