/**
 * CLASS — DISCOVERY ANSWER UNDERSTANDING (the 16:32–16:34 captures).
 *
 * The discovery funnel asks for bedrooms and the monthly rent. A combined
 * answer («DVE ILI POVEKJE , 500E KIRIJA»), a bedrooms-only answer
 * («DVE SPALNI») and a rent-only answer («500E KIRIJA») must each record
 * their slot, must ask only the still-missing slot, and must never re-ask a
 * question the client already answered.
 *
 * Slot convention (AGENTS.md): slots.bedrooms stores ROOMS, so two bedrooms =
 * 3 rooms. «DVE ILI POVEKJE» is two or more bedrooms = min 3 rooms, marked
 * bedroomsPlus (no upper bedroom cap). In the class-table fixture the houses
 * are EB 50 (3 rooms), EB 62 (4 rooms), EB 48 (2 rooms), and the business EB
 * 56 / flat EB 70 are same-price distractors.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-discovery-answer-understanding-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';
import { parseDiscoveryAnswerClass } from '../../src/llm/v1Classes';

const rows = tableRows(loadTypoFile('discovery-answer-understanding'));

const ROWS: Property[] = [
  { eb: 50, id: 50, location: 'Центар', address: 'Центар 1', price: 450, bedrooms: 3, sqm: 74, size: '74 м²', service: 'rent', house: true, details: 'куќа' },
  { eb: 62, id: 62, location: 'Центар', address: 'Центар 2', price: 480, bedrooms: 4, sqm: 100, size: '100 м²', service: 'rent', house: true, details: 'куќа' },
  { eb: 48, id: 48, location: 'Центар', address: 'Центар 3', price: 400, bedrooms: 2, sqm: 55, size: '55 м²', service: 'rent', house: true, details: 'куќа' },
  { eb: 56, id: 56, location: 'Центар', address: 'Центар 4', price: 450, bedrooms: 0, sqm: 40, size: '40 м²', service: 'rent', business: true, details: 'деловен простор' },
  { eb: 70, id: 70, location: 'Центар', address: 'Центар 5', price: 450, bedrooms: 2, sqm: 39, size: '39 м²', service: 'rent', details: 'двособен стан' },
];

const REASK_RE = /(?:колку спални|колку евра месечно|која е горната граница|до кој месечен буџет|дали куќата ја барате за купување или за изнајмување|дали Ве интересира купување)/iu;

function seedDiscovery(s: ChatSession, opts: { budget?: string; bedrooms?: number } = {}): void {
  s.state = 'discovery';
  s.slots.service = 'rent';
  s.slots.house = true;
  s.slots.location = 'Центар';
  if (opts.budget !== undefined) s.slots.budget = opts.budget;
  if (opts.bedrooms !== undefined) s.slots.bedrooms = opts.bedrooms;
}

test('discovery room-count vs bedroom-count grammar: «DVE SOBI» / «две соба» mean 2 rooms, not 3', () => {
  for (const text of ['DVE SOBI', 'две соби', 'две соба', '2 sobi', 'two room']) {
    assert.equal(parseDiscoveryAnswerClass(text)?.bedrooms, 2, `${text}: two rooms is the room count 2`);
  }
  for (const text of ['DVE SPALNI', 'две спални', '2 bedrooms', 'две спални соби']) {
    assert.equal(parseDiscoveryAnswerClass(text)?.bedrooms, 3, `${text}: two bedrooms is the 3-room convention`);
  }
  for (const text of ['две или повеќе собата', 'dve ili povekje sobata', 'две или повеќе соби', 'two or more rooms']) {
    assert.equal(parseDiscoveryAnswerClass(text)?.bedroomsPlus, 2, `${text}: two or more rooms is min 2 rooms`);
  }
});

test('discovery-answer-understanding class table: combined, bedrooms-only and rent-only answers land and never re-ask', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-discovery-answer', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const seed = row.form.startsWith('combined_')
          ? (s: ChatSession) => seedDiscovery(s)
          : row.form.startsWith('bedrooms_')
            ? (s: ChatSession) => seedDiscovery(s, { budget: '500' })
            : (s: ChatSession) => seedDiscovery(s, { bedrooms: 3 });
        const { reply, s } = await h.run(seed, row.variant);
        const ebs = ebsIn(reply);
        // A room-count phrasing («две соба»/«two room»/«две или повеќе соба»)
        // is already the feed's room count; a BEDROOM phrasing («две спални»)
        // uses the feed convention two bedrooms = 3 rooms. Expectation is
        // derived from the variant's own words, never one fixed number.
        const variantLower = row.variant.toLowerCase();
        const roomCountPhrasing = /(?:соб|soba|sobi|sobe|room)/u.test(variantLower)
          && !/(?:спалн|spaln|bedroom)/u.test(variantLower);
        const plusRooms = roomCountPhrasing ? 2 : 3;
        const exactRooms = roomCountPhrasing ? 2 : 3;
        if (row.form === 'combined_bedrooms_plus_rent' || row.form === 'bedrooms_plus_only') {
          assert.equal(s.slots.bedroomsMin, plusRooms, `2+ ${roomCountPhrasing ? 'rooms' : 'bedrooms'} is min ${plusRooms} rooms for ${label}: ${JSON.stringify(s.slots)}`);
          assert.equal(s.slots.bedroomsPlus, true, `bedroomsPlus is recorded for ${label}`);
          assert.equal(s.slots.bedrooms, undefined, `no exact room count for a 2+ answer for ${label}`);
          assert.ok(ebs.includes(50) && ebs.includes(62),
            `houses EB 50 and EB 62 (3 and 4 rooms) are served for ${label}: ${reply.slice(0, 300)}`);
          if (plusRooms === 3) {
            assert.ok(!ebs.includes(48), `the 2-room house EB 48 is excluded for ${label}: ${JSON.stringify(ebs)}`);
          } else {
            assert.ok(ebs.every(eb => [48, 50, 62].includes(eb)),
              `a 2-room minimum serves only houses (EB 48/50/62) for ${label}: ${JSON.stringify(ebs)}`);
          }
        } else if (row.form === 'combined_bedrooms_exact_rent' || row.form === 'bedrooms_exact_only') {
          assert.equal(s.slots.bedrooms, exactRooms, `two ${roomCountPhrasing ? 'rooms' : 'bedrooms'} is recorded as ${exactRooms} rooms for ${label}: ${JSON.stringify(s.slots)}`);
          assert.equal(s.slots.bedroomsPlus, undefined, `no plus flag for exact two ${roomCountPhrasing ? 'rooms' : 'bedrooms'} for ${label}`);
          if (exactRooms === 3) {
            assert.ok(ebs.includes(50), `house EB 50 (3 rooms) is served for ${label}: ${reply.slice(0, 300)}`);
            assert.ok(!ebs.includes(62), `the 4-room house EB 62 is excluded for an exact 3-room ask for ${label}: ${JSON.stringify(ebs)}`);
            assert.ok(!ebs.includes(48), `the 2-room house EB 48 is excluded for ${label}: ${JSON.stringify(ebs)}`);
          } else {
            assert.ok(ebs.includes(48), `the 2-room house EB 48 is served for a two-room ask for ${label}: ${reply.slice(0, 300)}`);
            assert.ok(!ebs.includes(50) && !ebs.includes(62), `3 and 4-room houses are excluded for an exact 2-room ask for ${label}: ${JSON.stringify(ebs)}`);
          }
        } else if (row.form === 'rent_only') {
          assert.equal(s.slots.bedrooms, 3, `the known bedrooms slot survives the rent answer for ${label}`);
          assert.ok(ebs.includes(50), `house EB 50 is served for ${label}: ${reply.slice(0, 300)}`);
          assert.ok(!ebs.includes(62), `the 4-room house EB 62 is excluded for ${label}: ${JSON.stringify(ebs)}`);
        }
        if (row.form.includes('rent')) {
          assert.equal(s.slots.budget, '500', `the 500 EUR rent is recorded for ${label}: ${String(s.slots.budget)}`);
        } else {
          assert.equal(s.slots.budget, '500', `the standing 500 EUR rent survives for ${label}: ${String(s.slots.budget)}`);
        }
        assert.equal(s.state, 'presentation', `the search presents after the answer for ${label}: state=${s.state}`);
        assert.ok(!ebs.includes(56), `the business EB 56 is never served for a house answer for ${label}: ${JSON.stringify(ebs)}`);
        assert.ok(!ebs.includes(70), `the flat EB 70 is never served for a house answer for ${label}: ${JSON.stringify(ebs)}`);
        assert.doesNotMatch(reply, REASK_RE,
          `no already-answered discovery question is repeated for ${label}: ${reply.slice(0, 300)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('discovery-answer partial: records what was answered and asks ONLY the missing criterion', async () => {
  const h = makeClassHandler('ct-discovery-answer-partial', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  // The bank rotates all shipped variants, so match the QUESTION AXIS, never
  // one sentence: every rent-budget variant names кирија/буџет/износ/горната
  // граница (e.g. «Кој е максималниот месечен износ во евра…»), and every
  // location variant names дел од градот / населба / локација (including
  // «во која конкретна населба или локација…» — the old adjacent phrase
  // `која населба` missed that shipped wording in the suite run).
  const BUDGET_AXIS = /кирија|горната граница|месечен буџет|колку евра месечно/iu;
  const LOCATION_AXIS = /населба|локација|дел од градот|во кој дел|каде/iu;
  try {
    // Bedrooms only, budget missing: record 2 bedrooms (3 rooms), ask the rent
    // question only — never the bedrooms question again.
    const bedroomsOnly = await h.run((s: ChatSession) => {
      s.state = 'discovery'; s.slots.service = 'rent'; s.slots.house = true; s.slots.location = 'Центар';
    }, 'DVE SPALNI');
    assert.equal(bedroomsOnly.s.slots.bedrooms, 3, JSON.stringify(bedroomsOnly.s.slots));
    assert.equal(bedroomsOnly.s.state, 'discovery', bedroomsOnly.reply.slice(0, 200));
    assert.match(bedroomsOnly.reply, BUDGET_AXIS, bedroomsOnly.reply);
    // The bank rotates the bedrooms ask («Колкав број на спални соби…» is a
    // shipped variant), so match the axis, not one sentence.
    assert.doesNotMatch(bedroomsOnly.reply, /колку спални|колку соби|колкав број на спални|спални соби/iu, bedroomsOnly.reply);
    assert.equal(ebsIn(bedroomsOnly.reply).length, 0, `no cards until criteria complete: ${bedroomsOnly.reply}`);

    // Rent only, bedrooms missing: record 500 EUR, ask the bedrooms question only.
    const rentOnly = await h.run((s: ChatSession) => {
      s.state = 'discovery'; s.slots.service = 'rent'; s.slots.house = true; s.slots.location = 'Центар';
    }, '500E KIRIJA');
    assert.equal(rentOnly.s.slots.budget, '500', JSON.stringify(rentOnly.s.slots));
    assert.equal(rentOnly.s.slots.bedrooms, undefined, JSON.stringify(rentOnly.s.slots));
    assert.equal(rentOnly.s.state, 'discovery', rentOnly.reply.slice(0, 200));
    assert.match(rentOnly.reply, /колку спални|колку соби|колкав број на спални|спални соби/iu, rentOnly.reply);
    assert.doesNotMatch(rentOnly.reply, BUDGET_AXIS, rentOnly.reply);
    assert.equal(ebsIn(rentOnly.reply).length, 0, `no cards until criteria complete: ${rentOnly.reply}`);

    // Combined answer with location missing: both slots land, only location is asked.
    const combined = await h.run((s: ChatSession) => {
      s.state = 'discovery'; s.slots.service = 'rent'; s.slots.house = true;
    }, 'DVE ILI POVEKJE , 500E KIRIJA');
    assert.equal(combined.s.slots.bedroomsMin, 3, JSON.stringify(combined.s.slots));
    assert.equal(combined.s.slots.bedroomsPlus, true, JSON.stringify(combined.s.slots));
    assert.equal(combined.s.slots.budget, '500', JSON.stringify(combined.s.slots));
    assert.equal(combined.s.state, 'discovery', combined.reply.slice(0, 200));
    assert.match(combined.reply, LOCATION_AXIS, combined.reply);
    assert.doesNotMatch(combined.reply, /колку спални|колку соби|колкав број на спални|спални соби/iu, combined.reply);
    assert.doesNotMatch(combined.reply, BUDGET_AXIS, combined.reply);
    assert.equal(ebsIn(combined.reply).length, 0, `no cards until criteria complete: ${combined.reply}`);
  } finally {
    console.log = origLog;
  }
});

test('discovery-answer reported replay: combined answer completes the funnel once, never re-asks rent or bedrooms', async () => {
  const h = makeClassHandler('ct-discovery-answer-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run((s: ChatSession) => seedDiscovery(s), 'DVE ILI POVEKJE , 500E KIRIJA');
    assert.equal(s.slots.bedroomsMin, 3, JSON.stringify(s.slots));
    assert.equal(s.slots.bedroomsPlus, true, JSON.stringify(s.slots));
    assert.equal(s.slots.budget, '500', JSON.stringify(s.slots));
    assert.equal(s.state, 'presentation', `the completed answer presents: ${reply.slice(0, 300)}`);
    assert.doesNotMatch(reply, REASK_RE, `no repeated discovery question: ${reply.slice(0, 300)}`);
    const ebs = ebsIn(reply);
    assert.ok(ebs.includes(50) && ebs.includes(62), `house EB 50 + EB 62 served: ${reply.slice(0, 300)}`);
    assert.ok(!ebs.includes(56) && !ebs.includes(70), `no business or flat: ${JSON.stringify(ebs)}`);

    const bedroomsOnly = await h.run((s: ChatSession) => seedDiscovery(s, { budget: '500' }), 'DVE SPALNI');
    assert.equal(bedroomsOnly.s.slots.bedrooms, 3, JSON.stringify(bedroomsOnly.s.slots));
    assert.equal(bedroomsOnly.s.state, 'presentation', bedroomsOnly.reply.slice(0, 300));
    assert.doesNotMatch(bedroomsOnly.reply, REASK_RE, bedroomsOnly.reply.slice(0, 300));
    assert.ok(ebsIn(bedroomsOnly.reply).includes(50), bedroomsOnly.reply.slice(0, 300));

    const rentOnly = await h.run((s: ChatSession) => seedDiscovery(s, { bedrooms: 3 }), '500E KIRIJA');
    assert.equal(rentOnly.s.slots.budget, '500', JSON.stringify(rentOnly.s.slots));
    assert.equal(rentOnly.s.slots.bedrooms, 3, JSON.stringify(rentOnly.s.slots));
    assert.equal(rentOnly.s.state, 'presentation', rentOnly.reply.slice(0, 300));
    assert.doesNotMatch(rentOnly.reply, REASK_RE, rentOnly.reply.slice(0, 300));
    assert.ok(ebsIn(rentOnly.reply).includes(50), rentOnly.reply.slice(0, 300));
  } finally {
    console.log = origLog;
  }
});
