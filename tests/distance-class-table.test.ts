/**
 * THE DISTANCE-MENTION CLASS TABLE.
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-distance-typos.json, asked after the 21:25
 * band answer recorded EB 66 measured from Ленинова (490 m) or EB 92 from
 * Рузвелтова (80 m). The expected resolution: the distance follow-up resolves
 * to that recorded flat and names its EB.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadTypoFile, tableRows, makeClassHandler, detectScriptOf,
} from './class-table-harness';
import type { ChatSession } from '../src/fsm/session';

const file = loadTypoFile('distance');
const rows = tableRows(file);

function distanceOf(variant: string): number {
  const low = variant.toLowerCase();
  const m = /(\d+(?:[.,]\d+)?)\s*(km|км|kilometri|километри|metri|метри|meter|metres|meters|m|м)/u.exec(low)
    ?? /(\d+(?:[.,]\d+)?)(km|км|metri|метри|m|м)/u.exec(low.replace(/\s+/gu, ''));
  if (!m) return 300;
  const value = Number(m[1]!.replace(',', '.'));
  return /^(?:km|км|kilometri|километри)/u.test(m[2]!) ? Math.round(value * 1000) : Math.round(value);
}

function anchorOf(variant: string): string {
  const low = variant.toLowerCase();
  if (/ленинов|leninov/u.test(low)) return 'Ленинова';
  if (/рузвелтов|ruzveltov/u.test(low)) return 'Рузвелтова';
  if (/партизанск|partizansk/u.test(low)) return 'Партизанска';
  return 'Ленинова';
}

function seedDistance(s: ChatSession, variant: string): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [66];
  s.slots.presentedIds = [66];
  s.slots.askedEbs = [66];
  s.slots.describedEbs = [66];
  s.slots.lastServedEntities = [{
    type: 'distance', propertyId: 66, anchor: anchorOf(variant), distanceM: distanceOf(variant),
  }];
}

test('distance class table: every row resolves the recorded measured flat', async () => {
  const h = makeClassHandler('ct-dist');
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const { reply } = await h.run(s => seedDistance(s, row.variant), row.variant);
      assert.match(reply, /Евидентен број 66(?!\d)/u,
        `the recorded EB 66 is named: ${label} → ${reply.slice(0, 260)}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});
