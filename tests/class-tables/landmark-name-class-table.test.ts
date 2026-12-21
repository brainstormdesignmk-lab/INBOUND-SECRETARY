/**
 * CLASS 2 — LANDMARK-NAME RESOLUTION.
 *
 * A named landmark is looked up in the map/landmark feed. Found -> its own
 * location. Not found -> an honest clarification; NEVER a property near a
 * different landmark and NEVER a map link to a different landmark.
 *
 * Every row is one structural form × landmark name × script × language × typo
 * variant from data/lexicon-landmark-name-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';

const ROWS: Property[] = [
  {
    eb: 53, id: 53, location: 'Аеродром', address: 'УЛ. АЕРОДРОМ 1', price: 55000,
    bedrooms: 2, sqm: 44, size: '44 м²', service: 'buy', lat: 41.9843, lon: 21.4653,
    landmark: 'Дени Маркет',
    landmarks: [{ type: 'supermarket', landmark: 'Дени Маркет', distance_m: 150 }],
  },
  {
    eb: 46, id: 46, location: 'Аеродром', address: 'УЛ. АГРОТЕХНА 1', price: 72000,
    bedrooms: 2, sqm: 43, size: '43 м²', service: 'buy', lat: 42.0032, lon: 21.4074,
    landmark: 'Агротехна',
    landmarks: [{ type: 'houseware', landmark: 'Агротехна', distance_m: 120 }],
  },
];

function seedLandmark(s: ChatSession): void {
  seedCards(s, [53]);
  s.slots.location = 'Аеродром';
  s.slots.propertyId = 53;
  s.slots.interestedPropertyId = 53;
}

const file = loadTypoFile('landmark-name');
const rows = tableRows(file);

function isUnknownRow(variant: string): boolean {
  return /непознат|nepoznat|unknown/iu.test(variant);
}

function expectedKnownPattern(variant: string): RegExp {
  if (/deni|дени/iu.test(variant)) return /Deni Market|Дени Маркет/iu;
  if (/katolichka|католич|katolicka|католиц/iu.test(variant)) return /Католичка/iu;
  if (/beverl|beverli|beverly|беверли/iu.test(variant)) return /Беверли Хилс/iu;
  if (/agroteh|агротех/iu.test(variant)) return /Агротехна/iu;
  return /Deni Market|Дени Маркет|Католичка|Беверли Хилс|Агротехна/iu;
}

test('landmark-name class table: known landmarks answer their own location, unknown names clarify honestly', async () => {
  const h = makeClassHandler('ct-landmark-name', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply } = await h.run(seedLandmark, row.variant);
        if (isUnknownRow(row.variant)) {
          assert.match(reply, /немам податоци/iu,
            `honest no-data line for an unknown landmark: ${label} → ${reply.slice(0, 300)}`);
          assert.match(reply, /[?？]/u, `asks the client to clarify: ${label} → ${reply.slice(0, 300)}`);
          assert.doesNotMatch(reply, /Евидентен број|Агротехна|Дени Маркет|maps\.google|41\.97899/iu,
            `no property or different landmark is served: ${label} → ${reply.slice(0, 300)}`);
        } else {
          assert.match(reply, expectedKnownPattern(row.variant),
            `the named landmark is answered from the share map feed: ${label} → ${reply.slice(0, 300)}`);
          assert.doesNotMatch(reply, /Евидентен број 46/u,
            `never EB 46 near a different landmark: ${label} → ${reply.slice(0, 300)}`);
          if (!/agroteh|агротех/iu.test(row.variant)) {
            assert.doesNotMatch(reply, /Агротехна|41\.97899/u,
              `never a different landmark's answer: ${label} → ${reply.slice(0, 300)}`);
          }
          assert.doesNotMatch(reply, /не ми е познато во нашата база/iu,
            `a known landmark is not called unknown: ${label} → ${reply.slice(0, 300)}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('landmark-name reported replay: «KAJ E TOA DENI MARKET?» answers Deni Market, never EB 46 near Agrotehna', async () => {
  const h = makeClassHandler('ct-landmark-name-replay', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  let reply = '';
  try {
    const res = await h.run(seedLandmark, 'KAJ E TOA DENI MARKET?');
    reply = res.reply;
  } finally {
    console.log = origLog;
  }
  assert.match(reply, /Deni Market|Дени Маркет/iu, `the landmark itself is named: ${reply.slice(0, 320)}`);
  assert.doesNotMatch(reply, /Евидентен број 46|Агротехна|41\.97899/u,
    `never EB 46 near Agrotehna: ${reply.slice(0, 320)}`);
  assert.ok(logs.some(l => /\[landmark-name\].*Deni Market/u.test(l)), 'the mechanism counter records the map hit');
});

test('landmark-name unknown replay: an unknown landmark is an honest clarification, not a different landmark', async () => {
  const h = makeClassHandler('ct-landmark-name-unknown', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  let reply = '';
  try {
    const res = await h.run(seedLandmark, 'KAJ E TOA NEZNANA FIRMA?');
    reply = res.reply;
  } finally {
    console.log = origLog;
  }
  assert.match(reply, /немам податоци/iu, `honest miss: ${reply.slice(0, 320)}`);
  assert.doesNotMatch(reply, /Евидентен број|Агротехна|Дени Маркет|maps\.google/iu,
    `no property, no wrong landmark, no wrong map pin: ${reply.slice(0, 320)}`);
  assert.ok(logs.some(l => /\[landmark-name\].*NEZNANA FIRMA.*clarify/iu.test(l)),
    'the mechanism counter records the honest clarify');
});
