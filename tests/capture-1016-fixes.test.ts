import { test } from 'node:test';
import assert from 'node:assert';
import { classifyOffensive } from '../src/antiabuse/offensive';
import { locMatches } from '../src/data/properties';
import { detectRecallCategory } from '../src/llm/deterministic';

test('[10:16] «ЛЕШИНАРИ» is a heavy insult, in both scripts', () => {
  const hit = classifyOffensive('МА КАКВА ПОЧИТ , ЛЕШИНАРИ ЕДНИ');
  assert.equal(hit.isOffensive, true, JSON.stringify(hit));
  assert.equal(hit.category, 'heavy_insult');
  assert.equal(classifyOffensive('LESINARI').isOffensive, true);
  assert.equal(classifyOffensive('LESINARITE').isOffensive, true);
  assert.equal(classifyOffensive('DALI E SLOBODEN STANOT?').isOffensive, false);
});

test('[10:07] the inflected quarter name still matches its base', () => {
  assert.equal(locMatches('КАРПОШИТЕ', 'Карпош III'), true);
  assert.equal(locMatches('KARPOSITE', 'Карпош III'), true);
  assert.equal(locMatches('Карпош', 'Карпош III'), true);
  // A sibling settlement with the same base is never folded into it.
  assert.equal(locMatches('Ново Лисиче', 'Лисиче'), false);
});

test('[10:11] a doubled letter does not hide the garsonjera', () => {
  const got = detectRecallCategory('А ОНАА ГААРСОЊЕРАТА КАЈ ЦРНОГОРСКА АМБАСАДА ДАЛИ Е СЛОБОДНА');
  assert.equal(got.garsonjera, true, JSON.stringify(got));
  assert.equal(detectRecallCategory('ГАРСОЊЕРАТА').garsonjera, true);
});
