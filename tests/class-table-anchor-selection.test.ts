/**
 * CLASS 3 — PRIMARY ANCHOR SELECTION (house-number point used as anchor).
 * The client-named street is the primary anchor; its measured distance is the
 * street distance. A house-number point is a secondary location reference
 * («во близина на»), never the primary anchor / never a contradicting distance.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalFold } from '../src/llm/variants';
import { foldKnownTypos } from '../src/llm/normalize';
import { buildPropertyCard } from '../src/llm/prompts';
import { loadTypoFile, tableRows, detectScriptOf } from './class-table-harness';
import { SIX_ROWS } from './six-fixture';

const file = loadTypoFile('anchor-selection');
const rows = tableRows(file);
const cf = (s: string): string => canonicalFold(s).replace(/\s+/gu, '');
const P = SIX_ROWS[1]!; // EB 54, Прашка 24

const STREET_RE = /(Прашка|Гологанов|Партизанска|Prashka|Gologanov|Partizanska)/iu;
const streetOf = (v: string): string => (v.match(STREET_RE)?.[1] ?? 'Прашка');

test('class 3: the anchor-selection class table keeps the street anchor primary', () => {
  for (const row of rows) {
    assert.equal(detectScriptOf(row.variant), row.script, `script column: ${row.variant}`);
    assert.ok(row.language === 'Macedonian' || row.language === 'English', `language column: ${row.variant}`);
    const v = row.variant;
    if (row.form === 'client_street_anchor') {
      const street = streetOf(v);
      const card = buildPropertyCard(P, { anchor: { name: street, lat: 42.001, lon: 21.405 } });
      assert.ok(cf(card).includes(cf(street)), `${v} → street anchor named: ${card}`);
      assert.ok(/Се наоѓа на \d/iu.test(card), `${v} → primary distance from the street: ${card}`);
      continue;
    }
    if (row.form === 'house_number_point') {
      const card = buildPropertyCard(P, {
        anchor: { name: streetOf(v), lat: 42.001, lon: 21.405 },
        alsoAnchors: [{ name: v, lat: 41.9982669, lon: 21.4010749 }],
      });
      assert.ok(cf(card).includes(cf(v)) || cf(card).includes(cf('Прашка 24')) || cf(card).includes(cf('Гологанов 63'))
        || cf(card).includes(cf('Партизанска 5')),
        `${v} → secondary house point may be referenced: ${card}`);
      assert.ok(cf(card).includes(cf('во близина на')), `${v} → house point is a near reference: ${card}`);
      assert.ok(!new RegExp(`од\\s*${v.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'iu').test(card),
        `${v} → house point is not a distance anchor: ${card}`);
      continue;
    }
    if (row.form === 'primary_distance') {
      const street = streetOf(v);
      const card = buildPropertyCard(P, { anchor: { name: street, lat: 42.001, lon: 21.405 } });
      assert.ok(cf(card).includes(cf('се наоѓа на')) && cf(card).includes(cf('од')), `${v} → primary distance sentence: ${card}`);
      assert.ok(/од|from|od/iu.test(v), `${v} → row carries the primary distance rule`);
      continue;
    }
    // secondary_reference: the canonical secondary wording is «во близина на» / «near», and
    // the card renders the house point that way. The generated typo table
    // includes the sanctioned «во → бо» slip, so fold known typos before the
    // surface check — «бо близина на» is the same secondary wording.
    const vn = foldKnownTypos(v).replace(/\s+/gu, '').toLowerCase();
    assert.ok(vn.includes('воблизинана') || vn.includes('voblizinana') || /near|неар/iu.test(v), `${v} → secondary reference wording`);
    const card = buildPropertyCard(P, {
      anchor: { name: 'Прашка', lat: 42.001, lon: 21.405 },
      alsoAnchors: [{ name: 'Прашка 24а', lat: 41.9982669, lon: 21.4010749 }],
    });
    assert.ok(cf(card).includes(cf('во близина на')), `${v} → card uses the near reference: ${card}`);
  }
});

test('class 3: the 22:42 replay uses the street anchor as primary and the house point only as a near reference', () => {
  const card = buildPropertyCard(
    { ...P, landmark: 'Прашка 24а тука некаде' },
    {
      anchor: { name: 'Прашка', lat: 42.001, lon: 21.405 },
      alsoAnchors: [{ name: 'Прашка 24а тука некаде', lat: 41.9982669, lon: 21.4010749 }],
    },
  );
  assert.ok(/Се наоѓа на \d[\d.,]*\s*m\s*од Прашка|од Прашка/iu.test(card), `street is primary anchor: ${card}`);
  assert.ok(!/од Прашка 24/iu.test(card), `house-number point is not a distance anchor: ${card}`);
  assert.ok(!cf(card).includes(cf('тука некаде')), `no uncertainty marker: ${card}`);
  assert.ok(cf(card).includes(cf('во близина на')), `house point is a near reference: ${card}`);
});
