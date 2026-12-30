/**
 * CLASS — VISIT PROTOCOL FOR THE CHOSEN TWO (the 20:57/20:58 capture).
 *
 * After the pair cards, «SAKAM DA GI VIDAM VO ZIVO» must open the visit
 * protocol for BOTH chosen flats (fee first when not agreed, contact ask when
 * agreed) instead of falling through to the property-match lane ("no suitable
 * option"). Every row is structural form × lexicon variant × script × language
 * × typo variant from data/lexicon-visit-protocol-for-the-chosen-two-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import { makeClassHandler, loadTypoFile, tableRows, detectScriptOf, ebsIn } from '../class-table-harness';

const rows = tableRows(loadTypoFile('visit-protocol-for-the-chosen-two'));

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

function seedPair(s: ChatSession): void {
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

test('visit-protocol-for-the-chosen-two class table: the wish opens the fee-first visit protocol for BOTH chosen flats', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-vptwo');
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedPair, row.variant);
        assert.deepEqual(namedEbs(reply), [84, 74], `${label}: the fee disclosure names the chosen pair: ${reply.slice(0, 300)}`);
        assert.deepEqual(s.slots.visitEbs, [84, 74], `${label}: the visit set is the chosen pair`);
        assert.equal(s.slots.visitWanted, true, `${label}: the visit is wanted`);
        assert.equal(s.slots.feeDisclosed, true, `${label}: the fee is disclosed first`);
        assert.equal(s.state, 'closing', `${label}: the turn lands on the fee agreement, not the property lane`);
        assert.match(reply, /500/u, `${label}: the sanctioned visit fee is named: ${reply.slice(0, 280)}`);
        assert.doesNotMatch(reply, /нема соодветна|no suitable/iu, `${label}: never the property-match miss`);
        assert.doesNotMatch(reply, /телефон|phone/iu, `${label}: contact is not asked before the fee is agreed`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('visit-protocol-for-the-chosen-two replay: fee yes then the same wish reaches the contact ask for both owners', async () => {
  const h = makeClassHandler('ct-vptwo-replay');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const chatId = 'vptwo-replay';
    const { freshSession } = await import('../../src/fsm/session');
    const s = freshSession('test', chatId);
    seedPair(s);
    h.sessions.set(s);
    const send = async (text: string): Promise<string> => {
      h.sent.length = 0;
      await h.handler.handle('test', chatId, text);
      return h.sent.join('\n');
    };
    const r1 = await send('SAKAM DA GI VIDAM VO ZIVO');
    assert.deepEqual(namedEbs(r1), [84, 74], `turn 1 fee disclosure names both flats: ${r1.slice(0, 280)}`);
    assert.match(r1, /500/u, 'turn 1 names the fee');
    // Client agrees to the fee, then repeats the wish: the visit protocol must
    // route to the plural owner contact ask for both flats.
    await send('DA');
    const live = h.sessions.get(chatId)!;
    live.slots.viewingFeeAgreed = true;
    live.slots.feeDisclosed = true;
    live.slots.visitEbs = undefined;
    live.slots.visitWanted = undefined;
    live.state = 'presentation';
    h.sessions.set(live);
    const r2 = await send('SAKAM DA GI VIDAM VO ZIVO');
    const after = h.sessions.get(chatId)!;
    assert.deepEqual(namedEbs(r2), [84, 74], `turn 2 names both flats again: ${r2.slice(0, 300)}`);
    assert.equal(after.state, 'contact_collection', `turn 2 asks the contact info: ${r2.slice(0, 300)}`);
    assert.match(r2, /име|телефон/iu, `turn 2 asks name/phone: ${r2.slice(0, 300)}`);
    assert.match(r2, /сопствениц(?:ите|и)/u, `turn 2 speaks to both owners: ${r2.slice(0, 300)}`);
    assert.doesNotMatch(r2, /сопственикот/u, `turn 2 is not the singular owner: ${r2.slice(0, 300)}`);
  } finally {
    console.log = origLog;
  }
});
