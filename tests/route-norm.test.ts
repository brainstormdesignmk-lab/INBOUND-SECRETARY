/**
 * THE ROUTE IDENTITY KEEPS WORD BOUNDARIES (2026-11-30).
 *
 * The route table keys on `(norm, state, sigKey)`, and `norm` used to be
 * `normalizedKey` — the capture-dedupe fold, which strips ALL whitespace and
 * punctuation on purpose. As a route identity it fused across words: «за
 * купување» (to buy) and «закупување» (to lease) were the SAME key, two
 * opposite intents sharing one row and one label. The corpus even carried the
 * pair as one identity: `normalizedKey('ЗА КУПУВАЊЕ') === 'закупување'`.
 *
 * `routeNorm` keeps the boundaries, folds both scripts to one Cyrillic
 * spelling (the classifier's own canonical form), and joins a thousands group
 * — the ONE fusing case that is about a number, not a word. The capture fold is
 * untouched: its fusing is deliberate and pinned at the bottom of this file.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeNorm } from '../src/llm/normalize';
import { normalizedKey } from '../src/store/capture';

test('buying and leasing are different route identities', () => {
  // The defect, stated as an assertion: the old fold made these equal.
  assert.equal(normalizedKey('ЗА КУПУВАЊЕ'), normalizedKey('ЗАКУПУВАЊЕ'),
    'the capture fold fuses them — that is why it is not the route identity');
  assert.notEqual(routeNorm('ЗА КУПУВАЊЕ'), routeNorm('ЗАКУПУВАЊЕ'));
  assert.equal(routeNorm('ЗА КУПУВАЊЕ'), 'за купување');
  assert.equal(routeNorm('ЗАКУПУВАЊЕ'), 'закупување');
});

test('one phrase, one identity across scripts, case and punctuation', () => {
  assert.equal(routeNorm('kupuvam stan'), routeNorm('КУПУВАМ СТАН'));
  assert.equal(routeNorm('  Baram   trosoden stan! '), 'барам тросоден стан');
  // The transliteration is the classifier's own, so «iznajmuvanje» and
  // «изнајмување» cannot become two rows for the same question.
  assert.equal(routeNorm('iznajmuvanje'), routeNorm('ИЗНАЈМУВАЊЕ'));
});

test('a thousands group is one number; two words stay two words', () => {
  assert.equal(routeNorm('160 000 evra'), routeNorm('160000 evra'));
  assert.equal(routeNorm('160.000 евра'), '160000 евра');
  assert.equal(routeNorm('1,000'), '1000');
  // NOT a decimal, NOT a size: the join only fires on a 3-digit group.
  // «m» is Latin and folds with the rest of the phrase — the point here is that
  // «60 м2» keeps its space while «45 000» does not.
  assert.equal(routeNorm('stan od 60 m2 za 45 000'), 'стан од 60 м2 за 45000');
  // A decimal separator is a boundary, not a digit: the fold is not a parser,
  // and «2.5» reading as «2 5» is the same identity every time it is written.
  assert.equal(routeNorm('2.5 sobi'), '2 5 соби');
});

test('a negation is never the same identity as the bare verb', () => {
  assert.notEqual(routeNorm('NE SAKAM DA PLATAM'), routeNorm('SAKAM DA PLATAM'));
  assert.equal(routeNorm('NE SAKAM DA PLATAM'), 'не сакам да платам');
});

test('the capture fold still fuses on purpose (its own contract)', () => {
  // Pinned so a future "unify the two folds" refactor fails here first: capture
  // dedupe needs «160 000» = «160000» and «не сакам» = «несакам» is an
  // acceptable loss for a capture key, never for a route.
  assert.equal(normalizedKey('160 000'), normalizedKey('160000'));
  assert.equal(normalizedKey('ЗА КУПУВАЊЕ'), 'закупување');
});
