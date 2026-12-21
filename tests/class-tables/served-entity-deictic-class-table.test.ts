/**
 * CLASS 1 — SERVED-ENTITY DEICTIC REFERENCE.
 *
 * A deictic ("овој", "оваа", "тој", "this one", "that one") plus a location or
 * landmark attribute matches the LAST SERVED ENTITY, not the presentation set.
 * The reported replay:
 *   «DAJ MI INFORMACII ZA OVOJ NA VODNO» after EB 51 in Vodno was served
 *   -> EB 51's details, never EB 66 + EB 53.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-served-entity-deictic-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards, ebsIn } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { canonicalClassPhrase } from '../../src/llm/variantGrammar';
import { canonicalFold, compactFold } from '../../src/llm/variants';

const ROWS: Property[] = [
  {
    eb: 51, id: 51, location: 'Водно', address: 'УЛ. ВОДНО 1', price: 139400,
    bedrooms: 2, sqm: 100, size: '100 м²', service: 'buy',
    landmark: 'Католичка', landmarks: [{ type: 'church', landmark: 'Католичка', distance_m: 450 }],
  },
  {
    eb: 66, id: 66, location: 'Центар', address: 'УЛ. ЦЕНТАР 1', price: 137000,
    bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy',
    landmark: 'СЈО', landmarks: [{ type: 'institution', landmark: 'СЈО', distance_m: 200 }],
  },
  {
    eb: 53, id: 53, location: 'Аеродром', address: 'УЛ. АЕРОДРОМ 1', price: 55000,
    bedrooms: 2, sqm: 44, size: '44 м²', service: 'buy',
    landmark: 'Дени Маркет', landmarks: [{ type: 'supermarket', landmark: 'Дени Маркет', distance_m: 150 }],
  },
];

/** The state of the capture: EB 51 was served last; the stale presentation
 *  batch is still [66, 53], so the property-match lane WOULD serve those two
 *  if the deictic resolver did not run first. */
function seedDeictic(s: ChatSession): void {
  seedCards(s, [66, 53]);
  s.slots.location = 'Центар';
  s.slots.propertyId = 66;
  s.slots.servedSet = [66, 53, 51];
  s.slots.currentBatch = [66, 53];
  s.slots.presentedIds = [66, 53];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 66 },
    { type: 'property', propertyId: 53 },
    { type: 'property', propertyId: 51 },
  ];
}

function expectedEbFor(row: { form: string; variant: string }): number {
  if (row.form === 'deictic_alone') return 51; // last served entity
  const compact = compactFold(canonicalClassPhrase(row.variant));
  if (compact.includes(compactFold('Водно'))) return 51;
  if (compact.includes(compactFold('Центар'))) return 66;
  if (compact.includes(compactFold('Аеродром'))) return 53;
  if (compact.includes(compactFold('Дени Маркет'))) return 53;
  if (/католиц/u.test(canonicalFold(row.variant)) || compact.includes(compactFold('Католичка'))) return 51;
  return -1;
}

const file = loadTypoFile('served-entity-deictic');
const rows = tableRows(file);

test('served-entity-deictic class table: every deictic row serves the single matching served entity', async () => {
  const h = makeClassHandler('ct-deictic', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const expected = expectedEbFor(row);
        assert.ok(expected > 0, `the row names a served attribute for ${label}`);
        const { reply, s } = await h.run(seedDeictic, row.variant);
        const served = ebsIn(reply);
        assert.deepEqual(served, [expected],
          `resolves only EB ${expected}: ${label} → ${reply.slice(0, 320)}`);
        assert.equal(s.slots.propertyId, expected, `binds EB ${expected} as the subject: ${label}`);
        assert.doesNotMatch(reply, /Кажете ми што барате|куќа, деловен простор/iu,
          `never the generic discovery fallback: ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('served-entity-deictic reported replay: «DAJ MI INFORMACII ZA OVOJ NA VODNO» serves EB 51, not EB 66 + EB 53', async () => {
  const h = makeClassHandler('ct-deictic-replay', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  let reply = '';
  let s: ChatSession;
  try {
    const res = await h.run(seedDeictic, 'DAJ MI INFORMACII ZA OVOJ NA VODNO');
    reply = res.reply;
    s = res.s;
  } finally {
    console.log = origLog;
  }
  assert.deepEqual(ebsIn(reply), [51], `serves only EB 51: ${reply.slice(0, 360)}`);
  assert.doesNotMatch(reply, /Евидентен број (?:66|53)/u, `never the stale presentation set: ${reply.slice(0, 360)}`);
  assert.equal(s!.slots.propertyId, 51, 'the chosen served entity becomes the subject');
  assert.ok(logs.some(l => /\[served-entity\].*EB 51/u.test(l)),
    `the mechanism counter names EB 51: ${logs.filter(l => l.includes('[served-entity]')).join(' | ')}`);
});
