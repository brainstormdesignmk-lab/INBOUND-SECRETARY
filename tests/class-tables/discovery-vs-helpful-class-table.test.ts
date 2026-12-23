/**
 * CLASS C — "THE DISCOVERY PATH IS THE WRONG REPLY WHEN THE CLIENT REFERS TO A
 * SPECIFIC PROPERTY".
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-discovery-vs-helpful-typos.json. A specific
 * property reference enters the helpful mode and resolves EB 50; a general
 * search keeps the discovery questions.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';
import { UNIVERSAL_ROWS } from './v1-fixture';

const rows = tableRows(loadTypoFile('discovery-vs-helpful'));
// A general search may ask the area/location first (when no area was given),
// or bedrooms/budget (when it was); every one of these is the discovery ask.
// The location-ask bank rotates its seeds: one is «Дали имате одредена
// локација во градот …» with neither «населба» nor «дел од градот», so the
// contract matches the location-ask family (see tests/respond.test.ts for the
// same wording-agnostic lesson), not two pinned nouns.
const DISCOVERY_RE = /спални соби|колку евра|буџет|bedrooms|budget|колку соби|во кој дел од градот|населба|на која локација|која локација|во кој дел|дел од градот|омилен дел|точн[ао] локација|одредена локација|омилена локација|локација во градот|where in the city|which (?:part|area|location)|what area|what location/iu;

function namesEb50(reply: string): boolean {
  return ebsIn(reply).includes(50) || /Евидентен број 50|EB 50|ЕБ 50/iu.test(reply);
}

test('discovery-vs-helpful class table: specific references resolve EB 50, general searches keep discovery', async () => {
  const h = makeClassHandler('ct-discovery-vs-helpful', UNIVERSAL_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seed => { seed.slots.service = 'rent'; }, row.variant);
        if (row.form === 'specific_property_ref') {
          assert.equal(s.slots.propertyId, 50, `resolves the specific property EB 50 for ${label}: ${reply.slice(0, 220)}`);
          assert.ok(namesEb50(reply), `specific reference names EB 50 for ${label}: ${reply.slice(0, 260)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `specific reference never asks discovery for ${label}: ${reply.slice(0, 220)}`);
        } else {
          assert.match(reply, DISCOVERY_RE, `general search keeps the discovery ask for ${label}: ${reply.slice(0, 260)}`);
          assert.ok(!namesEb50(reply), `general search does not pretend to resolve a specific house for ${label}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('discovery-vs-helpful reported replay: a specific house reference is not a discovery ask', async () => {
  const h = makeClassHandler('ct-discovery-vs-helpful-replay', UNIVERSAL_ROWS);
  const { reply, s } = await h.run(
    seed => { seed.slots.service = 'rent'; },
    'SAKAM DA IZNAJMAM KUKJA VO CENTAR\nIMAVTE EDNA EFTINA KAJ UNIVERZALNA NEGDE',
  );
  assert.equal(s.slots.propertyId, 50);
  assert.ok(namesEb50(reply), `resolves EB 50: ${reply.slice(0, 300)}`);
  assert.doesNotMatch(reply, DISCOVERY_RE, `does not ask bedrooms/budget: ${reply.slice(0, 300)}`);
});
