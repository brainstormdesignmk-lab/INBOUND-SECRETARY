/**
 * THE CLIENT'S OWN SPELLING OF A PLACE HE LIVES NEXT TO (the [06:58] field
 * capture): «SAKAM DA KUPAM STAN KAJ BEVERI HILS» and «NUNJAKOVEC» both failed
 * — «beveri hils» has a dropped «l», and «nunjakovec» is «Буњаковец» with the
 * first letter slipped (n/b are adjacent on the Macedonian layout).
 *
 * The fuzzy reader refuses a first-letter slip ON PURPOSE: a slip at position
 * one is how a different name starts. That rule is not weakened here — these
 * two places get an ALIAS, which is bounded, vouched for by the field capture,
 * and names exactly one official row. The alias table is the appliance's
 * spelling bridge; the slip budget stays a slip budget.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { officialPlaceName } from '../src/geo/offlineMap';

test('a first-letter slip on a place the client lives next to resolves', () => {
  assert.equal(officialPlaceName('nunjakovec'), 'Буњаковец');
  assert.equal(officialPlaceName('NUNJAKOVEC'), 'Буњаковец');
  assert.equal(officialPlaceName('нуњаковец'), 'Буњаковец');
  assert.equal(officialPlaceName('nunjakovecot'), 'Буњаковец', 'a case ending rides the same entry');
});

test('a dropped letter in «Беверли Хилс» resolves in either spelling', () => {
  assert.equal(officialPlaceName('beveri hils'), 'Беверли Хилс');
  assert.equal(officialPlaceName('BEVERI HILS'), 'Беверли Хилс');
  assert.equal(officialPlaceName('beverli hils'), 'Беверли Хилс');
  assert.equal(officialPlaceName('beverly hills'), 'Беверли Хилс');
  assert.equal(officialPlaceName('beveri-hils'), 'Беверли Хилс');
  assert.equal(officialPlaceName('кај beveri hils'), 'Беверли Хилс',
    'the preposition is stripped by the shared alias entry point');
});

test('the alias stays bounded — no other name is rewritten by it', () => {
  // A bounded table must not swallow a similar-looking word: the alias matches
  // the whole token, never a prefix of an unrelated place.
  assert.equal(officialPlaceName('nunjakovecpolje'), undefined);
  assert.equal(officialPlaceName('beveri'), undefined,
    'the quarter without its second word is not the official row');
  assert.equal(officialPlaceName('њуњак'), undefined);
});
