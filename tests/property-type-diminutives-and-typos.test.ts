/**
 * PROPERTY TYPE WORD FAMILY + TYPO RECOGNITION (the 12:51 capture).
 *
 * The client wrote «САКАМ ДА КУПАМ АПАРТМАНЧЕ КАЈ БУЊАКОВЕЦ ИЛИ НА
 * РУЗВАЛТОВА» and Lina answered with the property-type question. Root cause:
 * `апартманче` was not a surface form in the shared property lexicon, so the
 * exact category readers (`detectFlat`, `FLAT_WORD_RE`, `extractSlots`) saw
 * nothing while the loose mention reader saw апартман. Every category family
 * now lists its diminutives/definites/plurals/Latin forms, and every reader
 * has the shared one-letter typo fallback.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler } from './class-table-harness';
import {
  detectFlat, detectHouse, detectBusiness, detectPlac, detectPropertyTypeWord,
  extractSlots,
} from '../src/llm/deterministic';
import {
  propertyCategoriesIn, detectCategoryTypo, readPropertyNoun, PROPERTY_WORDS,
} from '../src/llm/lexicon/property';

test('[12:51] «САКАМ ДА КУПАМ АПАРТМАНЧЕ КАЈ БУЊАКОВЕЦ ИЛИ НА РУЗВАЛТОВА» asks flat criteria, never the type question', async () => {
  const h = makeClassHandler('apt-che-1251');
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream */ };
  try {
    const { reply, s } = await h.run(() => {}, 'САКАМ ДА КУПАМ АПАРТМАНЧЕ КАЈ БУЊАКОВЕЦ ИЛИ НА РУЗВАЛТОВА');
    assert.doesNotMatch(reply, /каков вид на недвижност|барате стан, куќа|стан, куќа, деловен простор/iu,
      `no type question after the flat was named: ${reply}`);
    assert.equal(s.slots.service, 'buy', 'service is buy');
    assert.equal(s.slots.flat, true, `flat slot armed: ${JSON.stringify(s.slots)}`);
    assert.match(reply, /спалн/iu, `asks the flat's bedrooms: ${reply}`);
    assert.match(reply, /цена|буџет/iu, `asks the flat's price: ${reply}`);
  } finally {
    console.log = origLog;
  }
});

test('property diminutives and inflections are every category for every reader', () => {
  for (const cat of ['house', 'flat', 'garsonjera', 'apartment', 'land', 'business', 'garage'] as const) {
    const forms = PROPERTY_WORDS[cat].forms;
    assert.ok(forms.length > 0, `${cat} has forms`);
    for (const form of forms) {
      assert.ok(propertyCategoriesIn(form).includes(cat), `«${form}» reads as ${cat}`);
    }
  }
  for (const v of ['апартманче', 'апартманчето', 'апартманчиња', 'апартманчињата', 'apartmanche', 'apartmance', 'дуплекс', 'дуплексот']) {
    assert.equal(detectFlat(v), true, `«${v}» is a flat`);
    assert.notEqual(detectHouse(v), true, `«${v}» is not a house`);
    assert.equal(detectPropertyTypeWord(v), true, `«${v}» is a type word`);
  }
  for (const v of ['куќичка', 'куќиче', 'куќичиња', 'kukjiche', 'вила']) {
    assert.equal(detectHouse(v), true, `«${v}» is a house`);
    assert.equal(detectFlat(v), false, `«${v}» is not a flat`);
  }
  for (const v of ['гарсоњерче', 'гарсоњерчето', 'garsonjerche', 'студио']) {
    assert.equal(detectFlat(v), true, `«${v}» is a flat`);
    assert.equal(detectPropertyTypeWord(v), true, `«${v}» is a type word`);
  }
  for (const v of ['плацче', 'placche', 'земјиште']) {
    assert.equal(detectPlac(v), true, `«${v}» is land`);
    assert.equal(detectFlat(v), false, `«${v}» is not a flat`);
  }
  for (const v of ['локалче', 'локалчето', 'дуќанче', 'бутик', 'бутикот', 'butik', 'lokalche']) {
    assert.equal(detectBusiness(v), true, `«${v}» is business`);
    assert.equal(detectFlat(v), false, `«${v}» is not a flat`);
  }
  for (const v of ['гаражче', 'гаражчето', 'garazhche']) {
    assert.ok(propertyCategoriesIn(v).includes('garage'), `«${v}» is a garage`);
  }
});

test('every property category also accepts a one-letter typo through the shared fallback', () => {
  // One missing/changed letter of a real surface form is the same category.
  assert.equal(detectFlat('АПАРТМАНЧ'), true, 'dropped final е in апартманче');
  assert.equal(detectFlat('АПАРТМНЧЕ'), true, 'one missing letter inside апартманче');
  assert.equal(detectFlat('APARTMANCE'), true, 'Latin апартманче spelling');
  assert.equal(detectFlat('APRTMANCE'), true, 'one-letter typo of the Latin form');
  assert.equal(detectFlat('STANCCE'), true, 'one-letter typo of станче');
  assert.equal(detectHouse('КУЌИЧ'), true, 'one-letter typo of куќиче');
  assert.equal(detectPlac('ПЛАЦЧ'), true, 'one-letter typo of плацче');
  assert.equal(detectBusiness('ЛОКАЛЧ'), true, 'one-letter typo of локалче');
  assert.equal(detectCategoryTypo('АПАРТМАНЧ'), 'apartment');
  assert.equal(detectPropertyTypeWord('АПАРТМАНЧ'), true, 'a typo of the type word is still type named');
  // The typo reader refuses prose words that are not the category.
  assert.equal(detectFlat('станбена површина'), false, 'станбен is not a flat');
  assert.equal(detectFlat('стандард'), false, 'стандард is not a flat');
  assert.equal(readPropertyNoun('САКАМ ДА КУПАМ АПАРТМАНЧЕ'), 'апартман');
});

test('extractSlots arms flat/buy on the diminutive, and the typo does too', () => {
  for (const msg of [
    'САКАМ ДА КУПАМ АПАРТМАНЧЕ',
    'САКАМ ДА КУПАМ АПАРТМАНЧ',
    'SAKAM DA KUPAM APARTMANCE',
  ]) {
    const slots = extractSlots(msg);
    assert.equal(slots.service, 'buy', `service buy for ${msg}: ${JSON.stringify(slots)}`);
    assert.notEqual(slots.house, true, `not a house for ${msg}`);
  }
});

test('a house typo still lands on its category in the funnel', async () => {
  const h = makeClassHandler('cat-typo-funnel');
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(() => {}, 'САКАМ ДА КУПАМ КУЌИЧ');
    assert.doesNotMatch(reply, /каков вид на недвижност|стан, куќа/iu, `house typo did not ask type: ${reply}`);
    assert.equal(s.slots.house, true, `house slot armed on typo: ${JSON.stringify(s.slots)}`);
  } finally {
    console.log = origLog;
  }
});
