/**
 * CLASS 2 — MIXED-ANCHOR INCONSISTENCY IN THE SAME REPLY.
 * One anchor per distance sentence, named; the house-number point is a
 * separate secondary reference; the geocoder marker «тука некаде» never
 * reaches the reply. The class table is the generated reply-template ×
 * anchor-selection rules × script × language × typo table.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalFold } from '../src/llm/variants';
import { foldKnownTypos } from '../src/llm/normalize';
import { buildPropertyCard } from '../src/llm/prompts';
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';
import { SIX_ROWS } from './six-fixture';

const file = loadTypoFile('mixed-anchor');
const rows = tableRows(file);
const cf = (s: string): string => canonicalFold(s).replace(/\s+/gu, '');
const P = SIX_ROWS[1]!; // EB 54, Прашка 24, 41.9992 / 21.4011

function cardFor(variant: string, opts: { anchor?: boolean; also?: boolean; landmark?: boolean } = { anchor: true }): string {
  const p = { ...P };
  if (opts.landmark) p.landmark = variant;
  return buildPropertyCard(p, {
    anchor: opts.anchor === false ? undefined : { name: variant, lat: 41.9992, lon: 21.4011 },
    alsoAnchors: opts.also ? [{ name: variant, lat: 41.9992, lon: 21.4011 }] : undefined,
  });
}

test('class 2: the mixed-anchor class table never prints the uncertainty marker or a house-point distance', () => {
  for (const row of rows) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    const v = row.variant;
    const vClean = v.replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/gu, '');
    if (row.form === 'street_anchor') {
      const card = cardFor(vClean);
      assert.ok(cf(card).includes(cf('во близина на')) || cf(card).includes(cf(vClean)),
        `${v} → street anchor is named: ${card}`);
      assert.ok(!cf(card).includes(cf('тука некаде')), `${v} → no marker: ${card}`);
      continue;
    }
    if (row.form === 'house_number_point') {
      const card = cardFor(v);
      assert.ok(cf(card).includes(cf('во близина на')), `${v} → house point is a location reference: ${card}`);
      assert.ok(!new RegExp(`од\\s*${vClean.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'iu').test(card),
        `${v} → never "from <house number>": ${card}`);
      assert.ok(!cf(card).includes(cf('тука некаде')), `${v} → no marker: ${card}`);
      continue;
    }
    if (row.form === 'uncertain_marker') {
      const card = cardFor(v, { landmark: true, anchor: true });
      assert.ok(!cf(card).includes(cf('тука некаде')), `${v} → no marker: ${card}`);
      continue;
    }
    if (row.form === 'secondary_reference') {
      // The sanctioned «во → бо» slip («бо близина на») is the same secondary
      // wording; fold known typos before the surface check.
      const vn = foldKnownTypos(v).replace(/\s+/gu, '').toLowerCase();
      assert.ok(vn.includes('воблизинана') || vn.includes('voblizinana') || /near|неар/iu.test(v), `${v} → secondary reference wording`);
      const card = cardFor('Прашка 24а');
      assert.ok(cf(card).includes(cf('во близина на')), `${v} → card states near reference: ${card}`);
      continue;
    }
    // reply_template: the old mixed template must never be reproduced; the card
    // built with the template's street anchor and its house-point landmark
    // carries no marker and no 740 m house-point distance.
    const card = cardFor('Прашка', { anchor: true, landmark: true });
    assert.ok(!cf(card).includes(cf('тука некаде')), `${v} → no marker: ${card}`);
    assert.ok(!/740\s*m\s*од\s*Прашка/iu.test(card), `${v} → no house-point distance: ${card}`);
  }
});

test('class 2: the 22:42 replay has one anchor per sentence, named, without «тука некаде»', () => {
  const p = { ...P, landmark: 'Прашка 24а тука некаде' };
  const card = buildPropertyCard(p, {
    anchor: { name: 'Прашка', lat: 42.001, lon: 21.405 },
    alsoAnchors: [{ name: 'Прашка 24а тука некаде', lat: 41.9982669, lon: 21.4010749 }],
  });
  assert.ok(!cf(card).includes(cf('тука некаде')), `no geocoder marker: ${card}`);
  const sentences = card.split(/\.\s+/u).filter(Boolean);
  for (const sentence of sentences) {
    // One anchor per distance sentence: a sentence with «од» names ONE place
    // and never carries the house-number point as a distance.
    if (/\bод\b/iu.test(sentence)) {
      assert.ok(!/Прашка\s*24/iu.test(sentence), `one anchor per distance sentence: ${sentence}`);
    }
  }
  // The street anchor is present (one named distance), and the house-number
  // point, if shown, is a «во близина на» reference.
  assert.ok(/од Прашка/iu.test(card), `street distance named: ${card}`);
  assert.ok(!/од Прашка 24/iu.test(card), `no distance from the house-number point: ${card}`);
  if (card.includes('24')) assert.ok(cf(card).includes(cf('во близина на')), `house point shown as near reference: ${card}`);
});
