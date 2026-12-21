/**
 * CLASS D — "THE SITE-LISTING REFERENT".
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-site-listing-typos.json. After the house was
 * resolved and recorded in propertyHistory, a site-listing reference resolves
 * that property and answers availability, never discovery.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';
import { UNIVERSAL_ROWS, UNIVERSAL_HOUSE_RECALL } from './v1-fixture';

const rows = tableRows(loadTypoFile('site-listing'));
const DISCOVERY_RE = /спални соби|колку евра|буџет|bedrooms|budget|колку соби/iu;
const AVAILABILITY_RE = /достапн|слободн|сè уште|active|available|free/iu;

function namesEb50(reply: string): boolean {
  return ebsIn(reply).includes(50) || /Евидентен број 50|EB 50|ЕБ 50/iu.test(reply);
}

test('site-listing class table: every site referent resolves the recorded property and answers availability', async () => {
  const h = makeClassHandler('ct-site-listing', UNIVERSAL_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { replies, s } = await h.runSeq(
          seed => { seed.slots.service = 'rent'; },
          [UNIVERSAL_HOUSE_RECALL, row.variant],
        );
        const reply = replies[1] ?? '';
        assert.ok((s.slots.propertyHistory ?? []).includes(50), `property history holds the viewed house for ${label}`);
        assert.equal(s.slots.propertyId, 50, `site-listing referent binds EB 50 for ${label}`);
        assert.ok(namesEb50(reply), `site-listing reply names EB 50 for ${label}: ${reply.slice(0, 260)}`);
        assert.match(reply, AVAILABILITY_RE, `answers availability for ${label}: ${reply.slice(0, 220)}`);
        assert.doesNotMatch(reply, DISCOVERY_RE, `does not ask discovery for ${label}: ${reply.slice(0, 220)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('site-listing reported replay: 23:04 "the one I saw on your site" answers availability', async () => {
  const h = makeClassHandler('ct-site-listing-replay', UNIVERSAL_ROWS);
  const { replies, s } = await h.runSeq(
    seed => { seed.slots.service = 'rent'; },
    [
      'SAKAM DA IZNAJMAM KUKJA VO CENTAR\nIMAVTE EDNA EFTINA KAJ UNIVERZALNA NEGDE',
      'A TAA STO JA VIDOV KAJ VAS NA SAJT DALI E SLOBODNA SEGA?',
    ],
  );
  const second = replies[1] ?? '';
  assert.ok((s.slots.propertyHistory ?? []).includes(50));
  assert.equal(s.slots.propertyId, 50);
  assert.ok(namesEb50(second), `resolves the site-listing EB 50: ${second.slice(0, 300)}`);
  assert.match(second, AVAILABILITY_RE, `answers availability: ${second.slice(0, 300)}`);
  assert.doesNotMatch(second, DISCOVERY_RE, `does not ask discovery: ${second.slice(0, 300)}`);
});
