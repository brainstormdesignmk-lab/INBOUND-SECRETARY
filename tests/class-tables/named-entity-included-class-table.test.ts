/**
 * CLASS P — NAMED ENTITY INCLUDED.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-named-entity-typos.json:
 *   bare_eb, eb_marker, definite_eb, pair_eb, deictic_seen,
 *   correction_reminder, pronoun_plus_eb.
 *
 * Context: EB 66 was just answered as available (state closing, active 66),
 * EB 91 is live in the feed and NOT on screen; EB 65 is missing from the feed.
 * Every row must resolve EB 91 into the reply and action (never the old active
 * 66), pair rows act on both live EBs and state the 1,000-denar arithmetic,
 * missing+live pair reports the missing EB and keeps the live one, and the
 * reported replay «ПА ВИДИ ДА ЗА НЕГО И ЗА 91» is itself a row of the table.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, POOL, numbersIn } from '../class-table-harness';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import { Property } from '../../src/data/properties';

const EB91 = {
  eb: 91, id: 91, location: 'Центар', address: 'УЛ. 91', price: 178000,
  bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', features: [],
} as Property;
const ROWS = [...POOL, EB91];

const rows = tableRows(loadTypoFile('named-entity'));
const DISCOVERY_RE = /Добредојдовте|купување или изнајмување|Дали Ве интересира купување|колку соби|кој буџет|budget|bedrooms/iu;
const MISSING_65_RE = /Евидентен број 65 (?:не постои во нашата база на податоци|не е активна понуда на агенцијата|го нема во системот на агенцијата)/u;
const TWO_FEE_RE = /1\.000|1000/u;

/** Names an EB in a singular subject/card/notice or in a plural subject line. */
function namesEb(reply: string, eb: number): boolean {
  const n = String(eb);
  return new RegExp(
    `(?:Евидентен број ${n}(?!\\d)|Евидентни броеви[^\\n]*\\b${n}(?!\\d)|\\b${n}\\b[^\\n]{0,24}Евидентен број|Евидентен број ${n}\\b)`,
    'u',
  ).test(reply);
}

/** After EB 66's availability answer: active 66, closing, 91 not on screen. */
function seedAfter66(s: ChatSession): void {
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.propertyId = 66;
  s.slots.interestedPropertyId = 66;
  s.slots.ownerContactPending = true;
  s.slots.askedEbs = [66];
  s.slots.propertyHistory = [65, 66];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 66 }];
}

/** Same chat, but the last served/shown property was EB 91. */
function seedLastShown91(s: ChatSession): void {
  seedAfter66(s);
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 91 }];
  s.slots.servedSet = [91];
}

test('named-entity class table: every generated reference row resolves the named set', async () => {
  const h = makeClassHandler('ct-named', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const nums = numbersIn(row.variant);

        if (row.form === 'deictic_seen') {
          const { reply, s } = await h.run(seedLastShown91, row.variant);
          assert.ok(namesEb(reply, 91), `deictic binds last shown/served EB 91 for ${label}: ${reply.slice(0, 260)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `deictic never discovery for ${label}: ${reply.slice(0, 200)}`);
          assert.equal(s.slots.propertyId, 91, `deictic subject is EB 91 for ${label}`);
          assert.equal(s.slots.feeDisclosed, true, `deictic fee is disclosed for EB 91 for ${label}`);
        } else if (row.form === 'pronoun_plus_eb') {
          const { reply, s } = await h.run(seedAfter66, row.variant);
          assert.ok(namesEb(reply, 66), `pronoun referent EB 66 is named for ${label}: ${reply.slice(0, 320)}`);
          assert.ok(namesEb(reply, 91), `named EB 91 is named for ${label}: ${reply.slice(0, 320)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `pronoun pair never discovery for ${label}`);
          assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [66, 91],
            `resolved set is [66, 91] for ${label}: ${JSON.stringify(s.slots.visitEbs)}`);
          assert.match(reply, TWO_FEE_RE, `two-property fee arithmetic for ${label}: ${reply.slice(0, 400)}`);
          assert.equal(s.slots.feeDisclosed, true, `fee disclosed for pair ${label}`);
        } else if (row.form === 'pair_eb') {
          assert.ok(nums.length >= 2, `pair row names two EBs for ${label}: ${JSON.stringify(nums)}`);
          const missing = nums.filter(n => n === 65);
          const live = nums.filter(n => n !== 65);
          const { reply, s } = await h.run(seedAfter66, row.variant);
          for (const n of nums) assert.ok(namesEb(reply, n), `pair names EB ${n} for ${label}: ${reply.slice(0, 340)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `pair never discovery for ${label}: ${reply.slice(0, 200)}`);
          if (missing.length > 0) {
            assert.match(reply, MISSING_65_RE, `missing EB 65 is reported for ${label}: ${reply.slice(0, 340)}`);
            assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [...new Set(live)].sort((a, b) => a - b),
              `live EBs survive the missing partner for ${label}: ${JSON.stringify(s.slots.visitEbs)}`);
            assert.equal(s.slots.propertyId, live[0], `live named EB ${live[0]} is the subject for ${label}`);
          } else {
            assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [...new Set(nums)].sort((a, b) => a - b),
              `pair acts on both EBs for ${label}: ${JSON.stringify(s.slots.visitEbs)}`);
            assert.match(reply, TWO_FEE_RE, `two-property fee arithmetic for ${label}: ${reply.slice(0, 400)}`);
          }
          assert.equal(s.slots.feeDisclosed, true, `fee disclosed for pair ${label}`);
        } else if (row.form === 'correction_reminder') {
          const { reply, s } = await h.run(seedAfter66, row.variant);
          assert.ok(namesEb(reply, 91), `correction answers with EB 91 for ${label}: ${reply.slice(0, 280)}`);
          assert.ok(!namesEb(reply, 66), `correction does not substitute the active EB 66 for ${label}: ${reply.slice(0, 280)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `correction never discovery for ${label}`);
          assert.equal(s.slots.propertyId, 91, `correction subject is EB 91 for ${label}`);
        } else {
          const { reply, s } = await h.run(seedAfter66, row.variant);
          assert.ok(namesEb(reply, 91), `reference names EB 91 for ${label}: ${reply.slice(0, 280)}`);
          assert.ok(!namesEb(reply, 66), `reference does not substitute the active EB 66 for ${label}: ${reply.slice(0, 280)}`);
          assert.doesNotMatch(reply, DISCOVERY_RE, `reference never discovery for ${label}: ${reply.slice(0, 220)}`);
          assert.equal(s.slots.propertyId, 91, `reference subject is EB 91 for ${label}`);
          assert.equal(s.slots.feeDisclosed, true, `fee disclosed for named EB 91 for ${label}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('named-entity reported replay row: «ПА ВИДИ ДА ЗА НЕГО И ЗА 91» names EB 66 and EB 91 with the two-property fee', async () => {
  const replay = rows.find(r => r.variant === 'ПА ВИДИ ДА ЗА НЕГО И ЗА 91');
  assert.ok(replay, 'the reported replay text is a row of the generated class table');
  assert.equal(replay!.form, 'pronoun_plus_eb');
  assert.equal(replay!.bucket, 'cyrillic');
  assert.equal(replay!.script, 'Cyrillic');
  assert.equal(replay!.language, 'Macedonian');

  const h = makeClassHandler('ct-named-replay', ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  let reply = '';
  let s: ChatSession;
  try {
    const res = await h.runSeq(seedAfter66, ['ПА ВИДИ ДА ЗА НЕГО И ЗА 91']);
    reply = res.replies[0] ?? '';
    s = res.s;
  } finally {
    console.log = origLog;
  }
  assert.ok(namesEb(reply, 66), `automated replay names EB 66: ${reply.slice(0, 400)}`);
  assert.ok(namesEb(reply, 91), `automated replay names EB 91: ${reply.slice(0, 400)}`);
  assert.match(reply, TWO_FEE_RE, `automated replay states 1,000 денари for two: ${reply.slice(0, 420)}`);
  assert.doesNotMatch(reply, DISCOVERY_RE, `automated replay never discovery: ${reply.slice(0, 200)}`);
  assert.deepEqual([...(s!.slots.visitEbs ?? [])].sort((a, b) => a - b), [66, 91]);
  assert.ok(logs.some(l => l.includes('named entity resolved: [66, 91], fee arithmetic for 2')),
    `the mechanism counter names [66, 91] and the two-property arithmetic: ${logs.filter(l => l.includes('named entity')).join(' | ')}`);
});

test('named-entity TUI forms: 91 / EB 91 / 91-от / the one 91 / 91 not taken in consideration all answer with EB 91', async () => {
  const h = makeClassHandler('ct-named-forms', ROWS);
  const forms = ['91', 'EB 91', '91-от', 'the one 91', '91 not taken in consideration'];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const text of forms) {
      const { reply, s } = await h.run(seedAfter66, text);
      assert.ok(namesEb(reply, 91), `"${text}" answers with EB 91: ${reply.slice(0, 320)}`);
      assert.ok(!namesEb(reply, 66), `"${text}" does not answer as active EB 66: ${reply.slice(0, 320)}`);
      assert.doesNotMatch(reply, DISCOVERY_RE, `"${text}" never discovery: ${reply.slice(0, 220)}`);
      assert.equal(s.slots.propertyId, 91, `"${text}" binds EB 91`);
    }
  } finally {
    console.log = origLog;
  }
});

test('deictic "the one I saw" binds the last shown/served EB and ambiguity asks clarification', async () => {
  const h = makeClassHandler('ct-named-deictic', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const last91 = await h.run(seedLastShown91, 'the one I saw');
    assert.ok(namesEb(last91.reply, 91), `binds last shown EB 91: ${last91.reply.slice(0, 300)}`);
    assert.equal(last91.s.slots.propertyId, 91);

    const last66 = await h.run(seedAfter66, 'the one I saw');
    assert.ok(namesEb(last66.reply, 66), `binds last shown EB 66: ${last66.reply.slice(0, 300)}`);
    assert.equal(last66.s.slots.propertyId, 66);

    const ambiguous = await h.run(s => {
      seedAfter66(s);
      s.slots.lastServedEntities = [
        { type: 'property', propertyId: 66 },
        { type: 'property', propertyId: 91 },
      ];
      s.slots.servedSet = [66, 91];
    }, 'the one I saw');
    assert.match(ambiguous.reply, /Која недвижност|Кој Евидентен број|which property|which flat/iu,
      `ambiguity asks a clarification: ${ambiguous.reply}`);
    assert.ok(namesEb(ambiguous.reply, 66) && namesEb(ambiguous.reply, 91),
      `clarification names both candidates: ${ambiguous.reply}`);
    assert.notEqual(ambiguous.s.slots.propertyId, 91,
      'ambiguity never silently switches to the other property');
    assert.equal(ambiguous.s.slots.feeDisclosed, undefined, 'ambiguity fires no fee');
  } finally {
    console.log = origLog;
  }
});

test('missing named EB beside a live EB reports the missing one and keeps the live one', async () => {
  const h = makeClassHandler('ct-named-missing-pair', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  let reply = '';
  let s: ChatSession;
  try {
    const res = await h.run(seedAfter66, '65 и 91');
    reply = res.reply;
    s = res.s;
  } finally {
    console.log = origLog;
  }
  assert.match(reply, MISSING_65_RE, `missing EB 65 notice: ${reply.slice(0, 340)}`);
  assert.ok(namesEb(reply, 91), `live EB 91 is named: ${reply.slice(0, 340)}`);
  assert.equal(s!.slots.propertyId, 91, 'live EB 91 is the subject, not dropped');
  assert.deepEqual(s!.slots.visitEbs, [91], 'visit set keeps the live EB');
  assert.equal(s!.slots.feeDisclosed, true, 'fee disclosed for the live EB');
});
