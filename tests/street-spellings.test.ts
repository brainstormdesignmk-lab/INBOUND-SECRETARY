import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import {
  OfflineMapStore, pickFoldedStreetKey, streetKey, streetSkeleton,
} from '../src/geo/offlineMap';

/**
 * A CLIENT'S SPELLING IS NOT THE MAP'S (2026-12-07).
 *
 * `addressRowsForStreet` was an EXACT key lookup: «Gorgija Pulevski» died even
 * though the map holds «Ѓорѓија Пулевски» (gjorgjija → grg). The fold is the
 * sound skeleton the place names already use, applied word by word, with two
 * guards that make it safe:
 *   • EXACT FIRST — if the exact key knows the street, the fold is never
 *     consulted (the map's own row outranks a guess at a spelling);
 *   • UNIQUENESS — a skeleton shared by two streets names nothing (39 of the
 *     map's 817 street skeletons collide, e.g. «Баница»/«Банатска»).
 */

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);

test.after(() => { map.close(); });

test('the fold equates the transliterations a client actually types', () => {
  // Ѓ → gj, and a Latin typist writes both the j and no j.
  assert.equal(streetSkeleton('Gorgija Pulevski'), streetSkeleton('Ѓорѓија Пулевски'));
  assert.equal(streetSkeleton('Guro Strugar'), streetSkeleton('Ѓуро Стругар'));
  // Doubled/single letters and j/i are the same sound inside a word.
  assert.equal(streetSkeleton('Boris Traikovski'), streetSkeleton('Борис Трајковски'));
  // Len / Lenininova / Cyrillic spellings normalise through streetKey first.
  assert.equal(streetSkeleton('ул. Ленинова 9'), streetSkeleton('Leninova'));
});

test('a street the exact key does not know is found through the fold', () => {
  // The map's key is «gjorgjija pulevski»; this spelling misses it exactly.
  const rows = map.addressRowsForStreet('Gorgija Pulevski');
  assert.ok(rows.length >= 2, `expected the fold to bind Ѓорѓија Пулевски, got ${rows.length}`);
  assert.ok(rows.every(r => streetKey(r.street) !== streetKey('Gorgija Pulevski')),
    'the rows must come from the map key, not the client key');
  assert.ok(rows.some(r => /ПУЛЕВСКИ/iu.test(r.street)), JSON.stringify(rows.map(r => r.street)));

  const guro = map.addressRowsForStreet('Guro Strugar');
  assert.ok(guro.length >= 2);
  assert.ok(guro.some(r => /Стругар/iu.test(r.street)));
});

test('EXACT FIRST: a known key is never re-read through the fold', () => {
  // The map holds BOTH «Горче Петров 5» (2 rows, the exact key) and the much
  // larger «Ѓорче Петров» (23 rows, the fold). The exact key must win: the
  // handler reads the street the map actually filed under those words.
  const exact = map.addressRowsForStreet('Gorce Petrov');
  assert.equal(exact.length, 2, 'the exact key is authoritative, even when the fold has more rows');
  const folded = map.addressRowsForStreet('Ѓорче Петров');
  assert.ok(folded.length > exact.length);
});

test('the fold never merges two REAL streets', () => {
  // Roosevelt: the bank's boulevard and the Центар street are two keys.
  assert.notEqual(streetSkeleton('Франклин Рузвелт'), streetSkeleton('Рузвелтова'));
  const a = map.addressRowsForStreet('Франклин Рузвелт');
  const b = map.addressRowsForStreet('Рузвелтова');
  assert.ok(a.length > 0 && b.length > 0);
  assert.notDeepEqual(a.map(r => r.street), b.map(r => r.street));

  // Word count is part of the identity: the bare name is not the boulevard.
  assert.notEqual(streetSkeleton('Кузман Јосифовски'), streetSkeleton('Кузман Јосифовски Питу'));
});

test('a colliding skeleton names NOTHING — uniqueness is the gate', () => {
  // The real map has «Баница» and «Банатска» on one skeleton (bnk).
  assert.equal(streetSkeleton('Баница'), streetSkeleton('Банатска'));
  assert.equal(pickFoldedStreetKey(['banica', 'banatska']), undefined);
  assert.equal(pickFoldedStreetKey([]), undefined);
  assert.equal(pickFoldedStreetKey(undefined), undefined);
  assert.equal(pickFoldedStreetKey(['banica']), 'banica');
});

test('the house-number marker never eats the first letters of a street', () => {
  // The 2026-12-07 audit caught this on EB 85: «КАЈ БРАНКА» normalized to
  // «кај анка» because the free stem «бр» was stripped as the «Бр.» marker
  // from the middle of a word. «Браќа …» lost its first two letters the same
  // way, and a key that lost its opening syllable can never meet the map.
  assert.equal(streetKey('КАЈ БРАНКА'), 'kaj branka');
  assert.equal(streetKey('БРАЌА МИЛАДИНОВИ 8'), 'brakja miladinovi');
  // The marker itself still works, before a Cyrillic or a Latin house number.
  assert.equal(streetKey('Бул. АСНОМ Бр.134'), 'asnom');
  assert.equal(streetKey('Leninova br. 9'), 'leninova');
});

test('an unknown street still resolves to nothing', () => {
  assert.deepEqual(map.addressRowsForStreet('НЕПОСТОЕЧКА'), []);
  assert.deepEqual(map.addressRowsForStreet(''), []);
});
