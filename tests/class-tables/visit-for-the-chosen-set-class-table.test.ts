/**
 * CLASS — VISIT FOR THE CHOSEN SET (the 20:59 and 21:19 captures).
 *
 * «SAKAM POSETA ZA 84 I 74» and «ZDRAVO SAKAM DA GI VIDAM 69 8 75» must read
 * the named SET of EBs (valid feed rows only), set the visit set and open the
 * fee-first visit protocol for every flat in the set — never a single card.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-visit-for-the-chosen-set-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf, ebsIn } from '../class-table-harness';

const rows = tableRows(loadTypoFile('visit-for-the-chosen-set'));

/** The plural fee disclosure names the set as «Евидентни броеви 84 и 74»; the
 *  single-card helper only knows «Евидентен број N», so read both shapes. */
function namedEbs(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/Евидентн\p{L}*\s+(?:број|броеви)\s+([^\n(]+)/gu)) {
    for (const n of m[1]!.matchAll(/\d{1,5}/gu)) {
      const v = Number(n[0]);
      if (!out.includes(v)) out.push(v);
    }
  }
  for (const n of ebsIn(text)) if (!out.includes(n)) out.push(n);
  return out;
}

function seedSet(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.currentBatch = [84, 74];
  s.slots.presentedIds = [84, 74];
  s.slots.askedEbs = [84, 74];
  s.slots.describedEbs = [84, 74];
  s.slots.servedSet = [84, 74];
  s.slots.lastServedEntities = [
    { type: 'property', propertyId: 84 },
    { type: 'property', propertyId: 74 },
  ];
  s.slots.propertyId = 84;
  s.slots.interestedPropertyId = 84;
  s.slots.askedEb = 84;
}

test('visit-for-the-chosen-set class table: an explicit visit wish over 84 and 74 opens the fee-first visit protocol for the set', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-vfset');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedSet, row.variant);
        assert.deepEqual(namedEbs(reply), [84, 74], `${label}: the fee disclosure names both EBs: ${reply.slice(0, 300)}`);
        assert.deepEqual(s.slots.visitEbs, [84, 74], `${label}: the visit set is [84, 74]`);
        assert.equal(s.slots.visitWanted, true, `${label}: the visit is wanted`);
        assert.equal(s.slots.feeDisclosed, true, `${label}: the fee is disclosed first`);
        assert.match(reply, /500/u, `${label}: the sanctioned fee is named: ${reply.slice(0, 280)}`);
        assert.doesNotMatch(reply, /"PICK_DESCRIBED"|Евидентен број 84 —/u, `${label}: not the single-card answer`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('visit-for-the-chosen-set replay: «69 8 75» resolves the live feed set [69, 75] (EB 8 does not exist)', async () => {
  const ROWS: Property[] = [
    { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 156000, bedrooms: 2, sqm: 64, size: '64 м²', service: 'buy', features: [] },
    { eb: 74, id: 74, location: 'Центар', address: 'УЛ. А 1', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', features: [] },
    { eb: 69, id: 69, location: 'Центар', address: 'УЛ. Е 6', price: 120000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', features: [] },
    { eb: 75, id: 75, location: 'Центар', address: 'УЛ. Ж 7', price: 130000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', features: [] },
  ];
  const h = makeClassHandler('ct-vfset-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { freshSession } = await import('../../src/fsm/session');
    const chatId = 'vfset-replay';
    const s = freshSession('test', chatId);
    s.state = 'presentation';
    s.slots.service = 'buy';
    h.sessions.set(s);
    h.sent.length = 0;
    await h.handler.handle('test', chatId, 'ZDRAVO SAKAM DA GI VIDAM 69 8 75');
    const reply = h.sent.join('\n');
    const live = h.sessions.get(chatId)!;
    assert.deepEqual(namedEbs(reply), [69, 75], `the fee disclosure names only the live EBs 69 and 75: ${reply.slice(0, 320)}`);
    assert.deepEqual(live.slots.visitEbs, [69, 75], 'the visit set drops the non-existent EB 8');
    assert.equal(live.slots.visitWanted, true, 'the visit is wanted');
    assert.equal(live.slots.feeDisclosed, true, 'the fee is disclosed first');
    assert.match(reply, /500/u, `the fee is named: ${reply.slice(0, 260)}`);
  } finally {
    console.log = origLog;
  }
});
