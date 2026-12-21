/**
 * CLASS B — "300 EUR IS THE RENT, NOT THE VIEWING FEE".
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-rent-not-fee-typos.json. The amount is the
 * monthly rent, the property is resolved (EB 50, rent 300), the rent is
 * recorded, and the viewing-fee ladder does not fire.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';
import { UNIVERSAL_ROWS } from './v1-fixture';
import { detectFeeNag, isFeeTraffic } from '../../src/llm/deterministic';

const rows = tableRows(loadTypoFile('rent-not-fee'));
const FEE_COPY_RE = /300\s*денари|5\s*евра|симболична|симболична|организација на гледањето|за посета|за гледање/iu;

function namesEb50(reply: string): boolean {
  return ebsIn(reply).includes(50) || /Евидентен број 50|EB 50|ЕБ 50/iu.test(reply);
}

test('rent-not-fee class table: every rent mention records the rent and never triggers the fee ladder', async () => {
  const h = makeClassHandler('ct-rent-not-fee', UNIVERSAL_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(
          seed => { seed.slots.service = 'rent'; seed.slots.location = 'Центар'; },
          row.variant,
        );
        assert.equal((s.slots as any).rentStated, 300, `records rent 300 for ${label}: ${reply.slice(0, 220)}`);
        assert.equal(s.slots.feeRejections ?? 0, 0, `no fee rung burned for ${label}`);
        assert.equal(s.slots.propertyId, 50, `resolves the 300 EUR rent property EB 50 for ${label}`);
        assert.ok(namesEb50(reply), `reply names EB 50 for ${label}: ${reply.slice(0, 260)}`);
        assert.doesNotMatch(reply, FEE_COPY_RE, `no viewing-fee copy for ${label}: ${reply.slice(0, 220)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('rent-not-fee detector isolation: rent mentions are neither fee traffic nor fee nags', () => {
  const samples = [
    'NEZNAM KOLKU SPALNI IMASE OVAA, AMA BESE 300E KIRIJA',
    'bese 300e kirija',
    'беше 300 евра кирија',
    '300 EUR rent',
    'киријата е 300 евра',
    '300 евра месечно',
    'the rent was 300 EUR',
    'i do not know how many bedrooms it had, but the rent was 300 EUR',
  ];
  for (const text of samples) {
    assert.equal(detectFeeNag(text), false, `not a fee nag: ${text}`);
    assert.equal(isFeeTraffic(text), false, `not fee traffic: ${text}`);
  }
  // A real viewing-fee objection still climbs the fee ladder.
  assert.equal(detectFeeNag('NE SAKAM DA PLATAM ZA POSETA'), true);
});

test('rent-not-fee reported replay: 23:05 records the 300 EUR rent instead of serving the viewing fee', async () => {
  const h = makeClassHandler('ct-rent-not-fee-replay', UNIVERSAL_ROWS);
  const { replies, s } = await h.runSeq(
    seed => { seed.slots.service = 'rent'; },
    [
      'SAKAM DA IZNAJMAM KUKJA VO CENTAR\nIMAVTE EDNA EFTINA KAJ UNIVERZALNA NEGDE',
      'A TAA STO JA VIDOV KAJ VAS NA SAJT DALI E SLOBODNA SEGA?',
      'NEZNAM KOLKU SPALNI IMASE OVAA, AMA BESE 300E KIRIJA',
    ],
  );
  const last = replies[2] ?? '';
  assert.equal(s.slots.propertyId, 50);
  assert.equal((s.slots as any).rentStated, 300);
  assert.equal(s.slots.feeRejections ?? 0, 0);
  assert.ok(namesEb50(last), `names the resolved house EB 50: ${last.slice(0, 300)}`);
  assert.doesNotMatch(last, FEE_COPY_RE, `never says the 300 is a viewing fee: ${last.slice(0, 300)}`);
});
