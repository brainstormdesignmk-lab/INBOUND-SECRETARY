/**
 * CLASS B — FEE STANCE CLASS TABLE (the [10:10] joined-line capture and the
 * [10:11] acceptance capture).
 *
 * A queued-message flush joins two client messages with a newline. The fee
 * stance predicates flattened that newline, so «RAZGLEDUVAM SVASTA\nSVE E
 * SKAPO» became ONE fee complaint and drained a visit-fee rung — while the
 * second message alone («SVE E SKAPO») is only a price opinion. A fee lane
 * must also never fire from the closing state or an empty property list, and
 * «DA LI …» is a yes/no question, not fee acceptance.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, POOL } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import {
  detectFeeNag, isFeeTraffic, isFeeFrame, detectFeeAcceptance,
} from '../../src/llm/deterministic';
import { isFeeLaneContent } from '../../src/llm/feeEntry';

const ROWS: Property[] = [
  ...POOL,
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. Ц 1', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy' } as Property,
];

const STANDALONE_CONTROLS = [
  'SKAPO', 'CENA', 'CENATA', 'NAJEFTINI', 'NAJSKAPI', 'PARI',
  'SVE E SKAPO', 'CENA E VISOKA', 'SAKAM NAJEFTINI STANOVI',
  'SAKAM NAJSKAPI STANOVI', 'KADE PO SKOPJEVO IMA NAJEFTINI STANOVI A KADE NAJSKAPI',
  'RAZGLEDUVAM SVASTA',
];

const TRUE_FEE_ROWS = [
  'PARI ZA POSETA BARAS',
  'NE SAKAM DA PLATAM ZA POSETA',
  'RAZGLEDUVAM SVASTA\nPARI ZA POSETA BARAS',
];

function seedClosingWithProperty(): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    s.state = 'closing';
    s.slots.service = 'buy';
    s.slots.propertyId = 84;
    s.slots.interestedPropertyId = 84;
    s.slots.feeDisclosed = true;
    s.slots.presentedIds = [84];
    s.slots.currentBatch = [84];
    s.slots.servedSet = [84];
    s.slots.lastServedEntities = [{ type: 'property', propertyId: 84 }];
    s.turnSeq = 5;
  };
}

function seedClosingEmptyFeed(): (s: ChatSession) => void {
  return (s: ChatSession): void => {
    s.state = 'closing';
    s.slots.service = 'buy';
    s.slots.feeDisclosed = true;
    s.turnSeq = 5;
  };
}

function assertNoFeeStance(text: string): void {
  assert.equal(detectFeeNag(text), false, `detectFeeNag false: ${JSON.stringify(text)}`);
  assert.equal(isFeeTraffic(text), false, `isFeeTraffic false: ${JSON.stringify(text)}`);
  assert.equal(isFeeFrame(text), false, `isFeeFrame false: ${JSON.stringify(text)}`);
  assert.equal(isFeeLaneContent(text), false, `isFeeLaneContent false: ${JSON.stringify(text)}`);
}

test('fee stance class table: standalone price/market controls never enter the fee lane', () => {
  const failures: string[] = [];
  for (const text of STANDALONE_CONTROLS) {
    try {
      assertNoFeeStance(text);
    } catch (e) {
      failures.push(`${JSON.stringify(text)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.join('\n')}`);
});

test('fee stance class table: message boundaries are preserved — a joined non-fee line never becomes fee content', () => {
  const joined = 'RAZGLEDUVAM SVASTA\nSVE E SKAPO';
  assertNoFeeStance(joined);
  // The reverse contains an explicit fee line and must stay fee traffic.
  assert.equal(detectFeeNag('RAZGLEDUVAM SVASTA\nPARI ZA POSETA BARAS'), true);
  assert.equal(isFeeTraffic('RAZGLEDUVAM SVASTA\nPARI ZA POSETA BARAS'), true);
  assert.equal(isFeeFrame('RAZGLEDUVAM SVASTA\nPARI ZA POSETA BARAS'), true);
  assert.equal(isFeeLaneContent('RAZGLEDUVAM SVASTA\nPARI ZA POSETA BARAS'), true);
  for (const text of TRUE_FEE_ROWS) {
    assert.equal(detectFeeNag(text), true, `true fee row detects nag: ${JSON.stringify(text)}`);
    assert.equal(isFeeTraffic(text), true, `true fee row is fee traffic: ${JSON.stringify(text)}`);
    assert.equal(isFeeFrame(text), true, `true fee row is fee frame: ${JSON.stringify(text)}`);
    assert.equal(isFeeLaneContent(text), true, `true fee row is fee lane content: ${JSON.stringify(text)}`);
  }
});

test('fee stance class table: DA LI is a question, not fee acceptance', () => {
  assert.equal(detectFeeAcceptance('DA LI E SEUSTE DOSTAPEN ?'), false);
  assert.equal(detectFeeAcceptance('DALI E SEUSTE DOSTAPEN ?'), false);
  assert.equal(detectFeeAcceptance('DA LI E DOSTAPEN ?'), false);
  assert.equal(isFeeLaneContent('DA LI E SEUSTE DOSTAPEN ?'), false);
  assert.equal(detectFeeAcceptance('DA, SE SOGLASUVAM SO USLOVITE'), true);
  assert.equal(detectFeeAcceptance('DA'), true);
  assert.equal(detectFeeAcceptance('NE'), false);
});

test('fee stance class table: joined client lines do not burn a visit-fee rung', async () => {
  const h = makeClassHandler('ct-fee-boundary', ROWS);
  const { reply, s } = await h.run(
    (s: ChatSession) => { s.state = 'idle'; s.slots.service = 'buy'; s.turnSeq = 5; },
    'RAZGLEDUVAM SVASTA\nSVE E SKAPO',
  );
  const lanes = s.lastTurn?.lanes ?? [];
  assert.ok(!lanes.some(l => /^FEE_/.test(l)),
    `no fee lane: lanes=${lanes.join(',')} reply=${reply.slice(0, 240)}`);
  assert.equal(s.slots.feeRejections ?? 0, 0, `no fee rung burned: reply=${reply.slice(0, 240)}`);
  assert.equal(s.slots.provisionRejections ?? 0, 0, `no commission rung burned: reply=${reply.slice(0, 240)}`);
});

test('fee stance class table: closing state + empty feed never triggers the fee fallback for non-fee text', async () => {
  const h = makeClassHandler('ct-fee-empty', []);
  const failures: string[] = [];
  for (const text of ['SVE E SKAPO', 'CENA', 'NAJEFTINI', 'PARI', 'DALI E SEUSTE DOSTAPEN ?', 'DA LI E SEUSTE DOSTAPEN ?']) {
    const { reply, s } = await h.run(seedClosingEmptyFeed(), text);
    try {
      const lanes = s.lastTurn?.lanes ?? [];
      assert.ok(!lanes.some(l => /^FEE_/.test(l)),
        `no fee lane from empty list/state for ${JSON.stringify(text)}: lanes=${lanes.join(',')} reply=${reply.slice(0, 220)}`);
      assert.equal(s.slots.feeRejections ?? 0, 0, `no fee rung for ${JSON.stringify(text)}`);
      assert.equal(s.slots.provisionRejections ?? 0, 0, `no commission rung for ${JSON.stringify(text)}`);
    } catch (e) {
      failures.push(`${JSON.stringify(text)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.join('\n')}`);
});

test('fee stance class table: real fee content still reaches the fee answer in the closing state', async () => {
  const h = makeClassHandler('ct-fee-real', ROWS);
  const { reply, s } = await h.run(seedClosingWithProperty(), 'KOLKU E ZA POSETA?');
  const lanes = s.lastTurn?.lanes ?? [];
  assert.ok(lanes.some(l => /^FEE_/.test(l)) || /(?:500|посета|надомест)/iu.test(reply),
    `fee content still served: lanes=${lanes.join(',')} reply=${reply.slice(0, 240)}`);
  assert.equal(s.slots.provisionRejections ?? 0, 0, 'fee content never burns a commission rung');
});

test('fee stance class table: DA LI acceptance false-positive does not enter the fee lane in closing', async () => {
  const h = makeClassHandler('ct-fee-dali', ROWS);
  const { reply, s } = await h.run(seedClosingWithProperty(), 'DA LI E SEUSTE DOSTAPEN ?');
  const lanes = s.lastTurn?.lanes ?? [];
  assert.ok(!lanes.some(l => /^FEE_/.test(l)),
    `DA LI question is not fee lane: lanes=${lanes.join(',')} reply=${reply.slice(0, 240)}`);
  assert.equal(s.slots.feeRejections ?? 0, 0, 'no fee rung burned by DA LI');
});
