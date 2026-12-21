/**
 * CLASS A — "HE SAW THE HOUSE, FIND IT" (the helpful mode).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-find-the-house-typos.json. The client refers to
 * the house near Universal Hall (or the one seen on the site); the handler
 * resolves EB 50, answers availability and never enters discovery.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';
import { UNIVERSAL_ROWS, UNIVERSAL_HOUSE_RECALL } from './v1-fixture';

const rows = tableRows(loadTypoFile('find-the-house'));
const DISCOVERY_RE = /спални соби|колку евра|буџет|bedrooms|budget|колку соби/iu;
const AVAILABILITY_RE = /достапн|слободн|сè уште|active|available|free/iu;

function namesEb50(reply: string): boolean {
  return ebsIn(reply).includes(50) || /Евидентен број 50|EB 50|ЕБ 50/iu.test(reply);
}

test('find-the-house class table: every property/site reference resolves EB 50 without discovery', async () => {
  const h = makeClassHandler('ct-find-the-house', UNIVERSAL_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const siteRef = row.form === 'site_listing' || row.form === 'site_listing_availability';
        if (siteRef) {
          const { replies, s } = await h.runSeq(
            seed => { seed.slots.service = 'rent'; },
            [UNIVERSAL_HOUSE_RECALL, row.variant],
          );
          const reply = replies[1] ?? '';
          assert.equal(s.slots.propertyId, 50, `site-listing target EB 50 for ${label}`);
          assert.ok((s.slots.propertyHistory ?? []).includes(50), `property history records EB 50 for ${label}`);
          assert.ok(namesEb50(reply), `site-listing reply names EB 50 for ${label}: ${reply.slice(0, 260)}`);
          assert.match(reply, AVAILABILITY_RE, `site-listing answers availability for ${label}: ${reply.slice(0, 220)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `site-listing does not ask discovery for ${label}: ${reply.slice(0, 220)}`);
        } else {
          const { reply, s } = await h.run(seed => { seed.slots.service = 'rent'; }, row.variant);
          assert.equal(s.slots.propertyId, 50, `resolves the house EB 50 for ${label}: ${reply.slice(0, 220)}`);
          assert.ok((s.slots.propertyHistory ?? []).includes(50), `property history records EB 50 for ${label}`);
          assert.ok(namesEb50(reply), `helpful reply names EB 50 for ${label}: ${reply.slice(0, 260)}`);
          assert.match(reply, AVAILABILITY_RE, `helpful reply answers availability for ${label}: ${reply.slice(0, 220)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `helpful mode does not ask discovery for ${label}: ${reply.slice(0, 220)}`);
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

test('find-the-house reported replay: 23:02 message resolves the house near Universal Hall, not discovery', async () => {
  const h = makeClassHandler('ct-find-the-house-replay', UNIVERSAL_ROWS);
  const { reply, s } = await h.run(
    seed => { seed.slots.service = 'rent'; },
    'SAKAM DA IZNAJMAM KUKJA VO CENTAR\nIMAVTE EDNA EFTINA KAJ UNIVERZALNA NEGDE',
  );
  assert.equal(s.slots.propertyId, 50);
  assert.ok((s.slots.propertyHistory ?? []).includes(50));
  assert.ok(namesEb50(reply), `resolves EB 50: ${reply.slice(0, 300)}`);
  assert.doesNotMatch(reply, DISCOVERY_RE, `no discovery question: ${reply.slice(0, 300)}`);
});
