/**
 * CLASS — INTERRUPTED SERVE (the 15:29 capture).
 *
 * The client interrupts the active pair serve (Beverly Hills / Capitol pair,
 * next two promised from the five remaining) with a new reference:
 *   IMAVTE EDEN STAN SO DVE SPALNI VO MADJAR MAALO
 * The operator's 17:28 replay used the reversed order:
 *   IMAVTE EDEN STAN VO MADJAR MAALO SO DVE SPALNI
 * The parser is a compositional grammar (targets, questions and resume
 * commands in any word order); the lexicon rows below are the generated
 * acceptance corpus, including both orders and every typo/script row.
 * The class must jump to helpful mode for the new reference (the two-bedroom
 * flat in Madzhar Maalo, EB 91) and pause the interrupted serve, recording:
 *   pendingProposal { promisedSet, promisedAction, ... }
 *   servedSet, leftoverSet, remainingSet, interrupted-serve state
 * It must never continue the interrupted pair on the interruption and never
 * re-ask the current serve's question. A later resume command (continue / the
 * next two / the rest / go back to the list / the others / продолжи / следните
 * две / останатите) resumes the recorded serve with the next two and keeps
 * the remainder promised.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-interrupted-serve-typos.json. The reported replay
 * drives the real turn sequence through InboundHandler.handle().
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { foldKnownTypos, normalizeMc } from '../../src/llm/normalize';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

const rows = tableRows(loadTypoFile('interrupted-serve'));

const PROMISED = [51, 85, 66, 73, 74];
const SERVED_BEFORE = [78, 82, 84, 88];
const LEFTOVER = [66, 73, 74];

const ROWS: Property[] = [
  { eb: 91, id: 91, location: 'Центар', address: 'Маџар Маало 12', price: 178000, service: 'buy', bedrooms: 3, sqm: 71, size: '71 м²', features: ['паркинг'], dostapnoOd: 'Веднаш', lat: 42.0010, lon: 21.4320 } as Property,
  { eb: 51, id: 51, location: 'Водно', address: 'Кочо Рацин 4', price: 99000, service: 'buy', bedrooms: 3, sqm: 71, size: '71 м²', features: ['лифт'], dostapnoOd: 'Веднаш' } as Property,
  { eb: 85, id: 85, location: 'Ново Лисиче', address: 'АСНОМ 150', price: 125000, service: 'buy', bedrooms: 3, sqm: 100, size: '100 м²', features: ['лифт'], dostapnoOd: 'Веднаш' } as Property,
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 140000, service: 'buy', bedrooms: 3, sqm: 79, size: '79 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 73, id: 73, location: 'Ново Лисиче', address: 'АСНОМ 156', price: 150000, service: 'buy', bedrooms: 3, sqm: 72, size: '72 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. А 1', price: 160000, service: 'buy', bedrooms: 3, sqm: 72, size: '72 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 63, id: 63, location: 'Аеродром', address: 'Јане Сандански 11', price: 145000, service: 'buy', bedrooms: 3, sqm: 70, size: '70 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 64, id: 64, location: 'Аеродром', address: 'Јане Сандански 13', price: 155000, service: 'buy', bedrooms: 3, sqm: 75, size: '75 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 78, id: 78, location: 'Капиштец', address: 'УЛ. Б 2', price: 165000, service: 'buy', bedrooms: 3, sqm: 82, size: '82 м²', features: ['лифт'], dostapnoOd: 'Веднаш' } as Property,
  { eb: 82, id: 82, location: 'Аеродром', address: 'Јане Сандански 35', price: 170000, service: 'buy', bedrooms: 3, sqm: 77, size: '77 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 117000, service: 'buy', bedrooms: 3, sqm: 65, size: '65 м²', dostapnoOd: 'Веднаш' } as Property,
  { eb: 88, id: 88, location: 'Аеродром', address: 'Јане Сандански 25', price: 133000, service: 'buy', bedrooms: 3, sqm: 68, size: '68 м²', dostapnoOd: 'Веднаш' } as Property,
];

interface TestInterruptedRecord {
  state: 'active' | 'paused' | 'resumed';
  kind?: string;
  interruptedAt?: number;
  interruptedBy?: string;
  pendingProposal?: {
    action?: string;
    question?: string;
    propertyIds?: number[];
    promisedSet?: number[];
    promisedAction?: string;
    source?: string;
  };
  promisedSet?: number[];
  promisedAction?: string;
  servedSet?: number[];
  leftoverSet?: number[];
  remainingSet?: number[];
  nextTwo?: number[];
  resumeCommand?: string;
  resumeCommands?: string[];
  updatedAt?: number;
}

function recOf(s: ChatSession): TestInterruptedRecord | undefined {
  return (s.slots as unknown as { interruptedServe?: TestInterruptedRecord }).interruptedServe;
}

const ACTIVE_QUESTION = 'Секако — еве ги следните опции што одговараат на вашето барање:\n\nИма уште 5 станови кои одговараат на Вашите барања. Дали да Ви ги презентирам следните две?';

function activeRecord(question = ACTIVE_QUESTION): TestInterruptedRecord {
  return {
    state: 'active',
    kind: 'pair_serve',
    pendingProposal: {
      action: 'present_set',
      question,
      propertyIds: [...PROMISED],
      promisedSet: [...PROMISED],
      promisedAction: 'show_promised_set',
      source: 'promised_set',
    },
    promisedSet: [...PROMISED],
    promisedAction: 'show_promised_set',
    servedSet: [...SERVED_BEFORE],
    leftoverSet: [...LEFTOVER],
    remainingSet: [...PROMISED],
    nextTwo: [51, 85],
    resumeCommands: [],
    updatedAt: Date.now(),
  };
}

function seedActiveServe(s: ChatSession): void {
  s.state = 'presentation';
  s.turnSeq = 5;
  s.slots.service = 'buy';
  s.slots.flat = true;
  s.slots.bedrooms = 3;
  s.slots.budget = '200000';
  s.slots.currentBatch = [84, 88];
  s.slots.presentedIds = [...SERVED_BEFORE];
  s.slots.servedSet = [...SERVED_BEFORE];
  s.slots.propertyHistory = [...SERVED_BEFORE];
  s.slots.propertyId = 84;
  s.slots.askedEbs = [...SERVED_BEFORE];
  s.slots.describedEbs = [84, 88];
  s.slots.lastServedEntities = [84, 88].map(id => ({ type: 'property' as const, propertyId: id }));
  s.slots.ladderQueue = [...LEFTOVER];
  s.slots.moreOfferPending = [...PROMISED];
  s.slots.moreOfferInbound = s.lastInboundAt;
  s.pendingActionProposal = {
    action: 'present_set',
    question: ACTIVE_QUESTION,
    chatId: s.chatId,
    turnId: 5,
    expiresTurn: 10,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...PROMISED],
    promisedSet: [...PROMISED],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
  s.pendingQuestions = [{
    id: 'q-5-remainder',
    kind: 'show_remainder',
    action: 'present_set',
    question: ACTIVE_QUESTION,
    propertyIds: [...PROMISED],
    promisedSet: [...PROMISED],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
    turnId: 5,
    expiresTurn: 10,
    expiresAt: Date.now() + 30 * 60_000,
  }];
  (s.slots as unknown as { interruptedServe?: TestInterruptedRecord }).interruptedServe = activeRecord();
}

/** The state after the interruption was answered: EB 91 served, serve paused. */
function seedPausedServe(s: ChatSession): void {
  seedActiveServe(s);
  s.state = 'presentation';
  s.slots.currentBatch = [91];
  s.slots.presentedIds = [...SERVED_BEFORE, 91];
  s.slots.servedSet = [91];
  s.slots.propertyHistory = [...SERVED_BEFORE, 91];
  s.slots.propertyId = 91;
  s.slots.ladderQueue = undefined;
  s.slots.moreOfferPending = undefined;
  s.slots.moreOfferInbound = undefined;
  s.pendingActionProposal = undefined;
  s.pendingQuestions = undefined;
  const rec = activeRecord();
  rec.state = 'paused';
  rec.interruptedAt = Date.now();
  rec.interruptedBy = 'IMAVTE EDEN STAN VO MADJAR MAALO SO DVE SPALNI';
  (s.slots as unknown as { interruptedServe?: TestInterruptedRecord }).interruptedServe = rec;
}

function mentionsEb91(variant: string): boolean {
  const f = foldKnownTypos(variant);
  // The generated misspelling table includes «еидентен» (missing в) and the
  // Cyrillic abbreviation «еб»; both name EB 91, not the focus flat.
  return /(?:^|\D)91(?!\d)/u.test(f) && /(?:eb|еб|ев|евидентен|еидентен|evidenten|reference)/iu.test(`${f} ${normalizeMc(f)}`);
}

function mentionsMadzhar(variant: string): boolean {
  const f = `${variant} ${normalizeMc(variant)}`;
  // translit_ambiguous spells Маџар as «madzar» (z, not zh).
  return /маџар|маѓар|madzhar|madjar|madzar/iu.test(f);
}

function expectedInterruptionTarget(row: { form: string; variant: string }): { ebs: number[]; wantPrice?: boolean; wantAvailability?: boolean; wantRate?: boolean } {
  if (row.form === 'new_criterion_area') return { ebs: [63, 64] };
  if (row.form === 'new_criterion_cheaper') return { ebs: [51] };
  if (row.form === 'new_question_price') return { ebs: [91], wantPrice: true };
  if (row.form === 'new_question_availability') {
    return { ebs: mentionsEb91(row.variant) || mentionsMadzhar(row.variant) ? [91] : [84], wantAvailability: true };
  }
  if (row.form === 'new_question_per_m2') return { ebs: [84], wantRate: true };
  return { ebs: [91] };
}

function assertPausedRecord(s: ChatSession, label: string): void {
  const rec = recOf(s);
  assert.ok(rec, `the interrupted serve is recorded for ${label}`);
  assert.equal(rec.state, 'paused', `the interrupted serve is paused for ${label}`);
  assert.deepEqual(rec.pendingProposal?.promisedSet, PROMISED, `pendingProposal.promisedSet for ${label}`);
  assert.equal(rec.pendingProposal?.promisedAction, 'show_promised_set', `pendingProposal.promisedAction for ${label}`);
  assert.deepEqual(rec.promisedSet, PROMISED, `promisedSet for ${label}`);
  assert.equal(rec.promisedAction, 'show_promised_set', `promisedAction for ${label}`);
  assert.deepEqual([...(rec.servedSet ?? [])].sort((a, b) => a - b), [...SERVED_BEFORE].sort((a, b) => a - b),
    `servedSet records the flats served before the interruption for ${label}`);
  assert.deepEqual(rec.leftoverSet, LEFTOVER, `leftoverSet for ${label}`);
  assert.deepEqual(rec.remainingSet, PROMISED, `remainingSet for ${label}`);
  assert.deepEqual(rec.nextTwo, [51, 85], `nextTwo for ${label}`);
  assert.equal(s.pendingActionProposal, undefined, `the live proposal is cleared while paused for ${label}`);
  assert.equal(s.pendingQuestions, undefined, `the live pending questions are cleared while paused for ${label}`);
  assert.equal(s.slots.moreOfferPending, undefined, `the one-turn offer arm is cleared while paused for ${label}`);
}

const OLD_SERVE_QUESTION_RE = /Дали (?:би сакале да продолжам|да Ви ги (?:презентирам|покажам)|да Ви ги покажам) следните две\?/iu;

test('interrupted-serve class table: every row interrupts correctly, jumps to helpful mode and records the paused serve', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-interrupted-serve', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        if (row.form.startsWith('resume_')) {
          const { reply, s } = await h.run(seedPausedServe, row.variant);
          const ebs = ebsIn(reply);
          assert.deepEqual([...ebs].sort((a, b) => a - b), [51, 85],
            `resume serves the recorded next two for ${label}: ${reply.slice(0, 300)}`);
          assert.match(reply, /Има уште 3 /u,
            `resume leaves the three remaining promised for ${label}: ${reply.slice(-260)}`);
          assert.deepEqual(s.slots.currentBatch, [51, 85], `currentBatch is the resumed next two for ${label}`);
          assert.deepEqual(s.pendingActionProposal?.promisedSet, [66, 73, 74],
            `the rest stays promised after resume for ${label}: ${JSON.stringify(s.pendingActionProposal)}`);
          assert.equal(s.pendingActionProposal?.promisedAction, 'show_promised_set',
            `the resumed promise is armed for ${label}`);
          const rec = recOf(s);
          assert.ok(rec, `the interrupted-serve record survives resume for ${label}`);
          assert.notEqual(rec.state, 'paused', `the serve is no longer paused after resume for ${label}`);
          assert.equal(rec.resumeCommand, row.variant, `resumeCommand records ${JSON.stringify(row.variant)} for ${label}`);
          assert.ok((rec.resumeCommands ?? []).includes(row.variant), `resumeCommands records the command for ${label}`);
          assert.deepEqual(rec.promisedSet, [66, 73, 74], `remaining promised set after resume for ${label}`);
          assert.deepEqual(rec.nextTwo, [66, 73], `nextTwo after resume for ${label}`);
          // The record is recomputed from the new promised set [66,73,74]: the
          // next two are [66,73] and the leftover after them is [74]. (The old
          // expectation [73,74] was off by one; AGENTS §5.)
          assert.deepEqual(rec.leftoverSet, [74], `leftoverSet after resume for ${label}`);
          for (const old of SERVED_BEFORE) {
            assert.ok((rec.servedSet ?? []).includes(old), `servedSet keeps EB ${old} across resume for ${label}`);
          }
          for (const served of [51, 85]) {
            assert.ok((rec.servedSet ?? []).includes(served), `servedSet records resumed EB ${served} for ${label}`);
          }
          continue;
        }
        const { reply, s } = await h.run(seedActiveServe, row.variant);
        const expect = expectedInterruptionTarget(row);
        const ebs = ebsIn(reply);
        for (const eb of expect.ebs) {
          assert.ok(ebs.includes(eb), `new reference serves EB ${eb} for ${label}: ${reply.slice(0, 360)}`);
        }
        assert.ok(!ebs.includes(85), `the interrupted pair is not continued (EB 85 not served) for ${label}: ${reply.slice(0, 320)}`);
        assert.ok(!(ebs.includes(51) && ebs.includes(85)),
          `the interrupted pair [51, 85] is never served as a pair on interruption for ${label}: ${reply.slice(0, 320)}`);
        if (expect.wantPrice) {
          assert.match(reply, /178[.,\s]?000/u, `the price answer names 178.000 евра for ${label}: ${reply.slice(0, 400)}`);
        }
        if (expect.wantAvailability) {
          assert.match(reply, /достапен|достапна|активен|активна|сопственик/iu,
            `the availability answer states the feed availability for ${label}: ${reply.slice(0, 360)}`);
        }
        if (expect.wantRate) {
          assert.match(reply, /1[.,\s]?800/u, `the per-m² answer names 1.800 евра за м² for ${label}: ${reply.slice(0, 360)}`);
        }
        assertPausedRecord(s, label);
        assert.match(reply, /претходната листа|продолжи/iu,
          `the interruption reply offers the paused list for ${label}: ${reply.slice(-300)}`);
        assert.doesNotMatch(reply, OLD_SERVE_QUESTION_RE,
          `the interruption never re-asks the current serve's question for ${label}: ${reply.slice(-300)}`);
        assert.notDeepEqual(s.slots.currentBatch, [84, 88],
          `the interrupted pair is no longer the current batch for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

/** The state after the 14:28 pair serve: [78,82] served, seven rows promised. */
function seedBeforeContinue(s: ChatSession): void {
  s.state = 'presentation';
  s.turnSeq = 3;
  s.slots.service = 'buy';
  s.slots.flat = true;
  s.slots.bedrooms = 3;
  s.slots.budget = '200000';
  s.slots.currentBatch = [78, 82];
  s.slots.presentedIds = [78, 82];
  s.slots.servedSet = [78, 82];
  s.slots.propertyHistory = [78, 82];
  s.slots.propertyId = 84;
  s.slots.askedEbs = [78, 82];
  s.slots.describedEbs = [78, 82];
  s.slots.lastServedEntities = [78, 82].map(id => ({ type: 'property' as const, propertyId: id }));
  const promisedSeven = [84, 88, ...PROMISED];
  s.slots.moreOfferPending = [...promisedSeven];
  s.slots.moreOfferInbound = s.lastInboundAt;
  const q = 'Еве по една опција до Беверли Хилс и до Трговски центар Капитол:\n\nИма уште 7 станови кои одговараат на Вашите барања. Дали да Ви ги презентирам следните две?';
  s.pendingActionProposal = {
    action: 'present_set',
    question: q,
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 8,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [84, 88, 51, 85],
    promisedSet: [...promisedSeven],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
  s.pendingQuestions = [{
    id: 'q-3-remainder',
    kind: 'show_remainder',
    action: 'present_set',
    question: q,
    propertyIds: [...promisedSeven],
    promisedSet: [...promisedSeven],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
    turnId: 3,
    expiresTurn: 8,
    expiresAt: Date.now() + 30 * 60_000,
  }];
  const rec = activeRecord(q);
  rec.promisedSet = [...promisedSeven];
  rec.pendingProposal!.promisedSet = [...promisedSeven];
  rec.pendingProposal!.propertyIds = [...promisedSeven];
  rec.remainingSet = [...promisedSeven];
  rec.leftoverSet = [...promisedSeven].slice(2);
  rec.nextTwo = [84, 88];
  rec.servedSet = [78, 82];
  (s.slots as unknown as { interruptedServe?: TestInterruptedRecord }).interruptedServe = rec;
}

test('interrupted-serve compositional order matrix: every class form works in reordered wording', async () => {
  const h = makeClassHandler('ct-interrupted-order', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const interruptions = [
      { text: 'VO MADJAR MAALO IMAVTE EDEN STAN SO DVE SPALNI', ebs: [91] },
      { text: 'STANOT VO MADJAR MAALO IMA DVE SPALNI', ebs: [91] },
      { text: 'во Маџар Маало имате стан со 2 спални', ebs: [91] },
      { text: 'vo Madjar Maalo imate stan so dve spalni', ebs: [91] },
      { text: 'you had a flat in Madzhar Maalo with two bedrooms', ebs: [91] },
      { text: 'the flat in Madzhar Maalo has two bedrooms', ebs: [91] },
      { text: 'во Маџар Маало евидентен број 91', ebs: [91] },
      { text: 'во аеродром со две спални', ebs: [63, 64] },
      { text: 'vo Madzhar Maalo kolku cini stanot?', ebs: [91], price: /178[.,\s]?000/u },
      { text: 'dali e stanot vo Madzhar Maalo dostapen?', ebs: [91], availability: /достапен|достапна|активен|активна|сопственик/iu },
      { text: 'kolku e cenata za m2?', ebs: [84], rate: /1[.,\s]?800/u },
      { text: 'чините поевтино', ebs: [51] },
      { text: 'parking imate?', ebs: [91] },
    ];
    for (const c of interruptions) {
      const { reply, s } = await h.run(seedActiveServe, c.text);
      const ebs = ebsIn(reply);
      for (const eb of c.ebs) {
        assert.ok(ebs.includes(eb), `reordered wording serves EB ${eb} for ${JSON.stringify(c.text)}: ${reply.slice(0, 360)}`);
      }
      assert.ok(!ebs.includes(85),
        `reordered wording does not continue the interrupted pair for ${JSON.stringify(c.text)}: ${reply.slice(0, 320)}`);
      if (c.price) assert.match(reply, c.price, `price answer for ${JSON.stringify(c.text)}`);
      if (c.availability) assert.match(reply, c.availability, `availability answer for ${JSON.stringify(c.text)}`);
      if (c.rate) assert.match(reply, c.rate, `per-m² answer for ${JSON.stringify(c.text)}`);
      assertPausedRecord(s, JSON.stringify(c.text));
      assert.match(reply, /претходната листа|продолжи/iu,
        `reordered wording offers the paused list for ${JSON.stringify(c.text)}: ${reply.slice(-280)}`);
      assert.doesNotMatch(reply, OLD_SERVE_QUESTION_RE,
        `reordered wording never re-asks the pair question for ${JSON.stringify(c.text)}: ${reply.slice(-280)}`);
    }
    const resumes = [
      'ajde prodolzi', 'prodolzi so slednite dve', 'daj gi ostanatite',
      'vrati se na listata', 'pokazi gi drugite', 'continue please',
      'the next two', 'go back to the list',
    ];
    for (const text of resumes) {
      const { reply, s } = await h.run(seedPausedServe, text);
      assert.deepEqual([...ebsIn(reply)].sort((a, b) => a - b), [51, 85],
        `reordered resume serves the recorded next two for ${JSON.stringify(text)}: ${reply.slice(0, 360)}`);
      assert.equal(recOf(s)?.resumeCommand, text, `resumeCommand records ${JSON.stringify(text)}`);
    }
  } finally {
    console.log = origLog;
  }
});

test('interrupted-serve reported replay: pair serve → interruption → resume serves the recorded next two', async () => {
  const h = makeClassHandler('ct-interrupted-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    // First replay the first two turns only: runSeq returns the final session
    // snapshot, so the paused record must be asserted before the resume turn
    // runs (the paused state is what the interruption leaves behind).
    const pausedRun = await h.runSeq(
      seedBeforeContinue,
      [
        'продолжи',
        'IMAVTE EDEN STAN VO MADJAR MAALO SO DVE SPALNI',
      ],
    );
    const afterContinue = pausedRun.replies[0] ?? '';
    assert.deepEqual([...ebsIn(afterContinue)].sort((a, b) => a - b), [84, 88],
      `the «продолжи» turn serves the next pair [84, 88]: ${afterContinue.slice(0, 360)}`);
    const afterInterrupt = pausedRun.replies[1] ?? '';
    assert.ok(ebsIn(afterInterrupt).includes(91),
      `the interruption serves the Madzhar Maalo two-bedroom flat EB 91: ${afterInterrupt.slice(0, 400)}`);
    assert.ok(!ebsIn(afterInterrupt).includes(51) && !ebsIn(afterInterrupt).includes(85),
      `the interrupted pair [51, 85] is not served on the interruption: ${afterInterrupt.slice(0, 360)}`);
    assert.match(afterInterrupt, /претходната листа|продолжи/iu,
      `the interruption offers the paused list: ${afterInterrupt.slice(-280)}`);
    assert.doesNotMatch(afterInterrupt, OLD_SERVE_QUESTION_RE,
      `the interruption does not re-ask the pair question: ${afterInterrupt.slice(-280)}`);
    const paused = recOf(pausedRun.s);
    assert.ok(paused, 'the interrupted serve record exists after the interruption');
    assert.equal(paused.state, 'paused', 'the pair serve is paused by the interruption');
    assert.deepEqual(paused.servedSet, [78, 82, 84, 88], 'servedSet records all four earlier flats');
    assert.deepEqual(paused.promisedSet, PROMISED, 'the five remaining flats are recorded');
    assert.deepEqual(paused.leftoverSet, LEFTOVER, 'the leftover set is the three after the next two');
    assert.deepEqual(paused.remainingSet, PROMISED, 'the remaining set is the five promised flats');
    assert.deepEqual(paused.nextTwo, [51, 85], 'the recorded next two are [51, 85]');
    assert.deepEqual(paused.pendingProposal?.promisedSet, PROMISED, 'pendingProposal.promisedSet is recorded');
    assert.equal(paused.pendingProposal?.promisedAction, 'show_promised_set', 'pendingProposal.promisedAction is recorded');

    const resumedRun = await h.runSeq(
      seedBeforeContinue,
      [
        'продолжи',
        'IMAVTE EDEN STAN VO MADJAR MAALO SO DVE SPALNI',
        'continue',
      ],
    );
    const afterResume = resumedRun.replies[2] ?? '';
    assert.deepEqual([...ebsIn(afterResume)].sort((a, b) => a - b), [51, 85],
      `the resume command serves the recorded next two [51, 85]: ${afterResume.slice(0, 360)}`);
    assert.match(afterResume, /Има уште 3 /u, `the resume leaves three more promised: ${afterResume.slice(-260)}`);
    assert.deepEqual(resumedRun.s.slots.currentBatch, [51, 85], 'the resumed next two are on the table');
    assert.deepEqual(resumedRun.s.pendingActionProposal?.promisedSet, [66, 73, 74], 'the three leftover flats stay promised');
    const resumed = recOf(resumedRun.s);
    assert.equal(resumed?.resumeCommand, 'continue', 'the resume command is recorded');
    assert.ok((resumed?.resumeCommands ?? []).includes('continue'), 'resumeCommands keeps the resume command');
  } finally {
    console.log = origLog;
  }
});
