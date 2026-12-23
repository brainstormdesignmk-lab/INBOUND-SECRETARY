/**
 * ROUTE-LANE CLASS TABLE (three new lane tags).
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-route-lanes-typos.json. The handler canonicalises
 * fused-spacing class variants before the mirror runs, so the test calls the
 * same canonicalClassPhrase step before resolveIntent.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';
import { resolveIntent, ROUTE_LANES } from '../../src/handlers/router';
import { canonicalClassPhrase } from '../../src/llm/variantGrammar';

const file = loadTypoFile('route-lanes');
const rows = tableRows(file);
const FORMS = ['arithmetic', 'sort_filter', 'property_match_class'] as const;
const EXPECTED: Record<(typeof FORMS)[number], { lane: string; state: string }> = {
  arithmetic: { lane: 'ARITHMETIC', state: 'closing' },
  sort_filter: { lane: 'SORT_FILTER', state: 'presentation' },
  property_match_class: { lane: 'PROPERTY_MATCH_CLASS', state: 'discovery' },
};

test('route-lanes class coverage: three new lane tags are mirrored and tabulated', () => {
  assert.equal(file.class, 'route-lanes');
  assert.deepEqual(Object.keys(file.variants).sort(), ['cyrillic', 'english', 'latin']);
  for (const [tag, lane] of [
    ['ARITHMETIC', 'ARITHMETIC'],
    ['SORT_FILTER', 'SORT_FILTER'],
    ['PROPERTY_MATCH_CLASS', 'PROPERTY_MATCH_CLASS'],
  ]) {
    assert.equal(ROUTE_LANES[tag]?.intent, lane, `ROUTE_LANES row for ${tag}`);
  }
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of FORMS) {
      assert.ok((file.variants[bucket]?.[form]?.length ?? 0) > 0, `rows exist for ${bucket}/${form}`);
    }
  }
});

test('route-lanes guard: bare availability needs a specific context for the V1 property-match lane', () => {
  // The [20:58] capture: «DALI E SLOBODNA VO MOMENTOV?» after a recall names no
  // type, region, recall or bound flat. The mirror used to claim it and bind
  // the last batch row; it must stand down (and only fire when a flat/type is
  // already in context).
  assert.notEqual(
    resolveIntent('DALI E SLOBODNA VO MOMENTOV ?', 'discovery'),
    'PROPERTY_MATCH_CLASS',
    'a bare availability ask with no bound flat is not the V1 resolver lane',
  );
  assert.equal(
    resolveIntent('дали е слободна', 'presentation', { propertyId: 50, flat: true } as any),
    'PROPERTY_MATCH_CLASS',
    'availability with a bound flat keeps the V1 resolver lane',
  );
});

test('route-lanes class table: each structural form resolves through its lane tag', () => {
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const want = EXPECTED[row.form as (typeof FORMS)[number]];
      assert.ok(want, `known structural form for ${label}`);
      const canonical = canonicalClassPhrase(row.variant);
      // parseSortFilter sort rows need a live batch in the mirror's slots (the
      // lane is "sort the batch on the table"); the other two lanes need none.
      const slots = row.form === 'sort_filter' ? { currentBatch: [74, 78] } as any : undefined;
      const intent = resolveIntent(canonical, want.state, slots);
      assert.equal(intent, want.lane, `route lane for ${label} (canonical ${JSON.stringify(canonical)})`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});
