/**
 * CLASS O — SOLD OR WITHDRAWN.
 *
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-sold-or-withdrawn-typos.json:
 *   status_question  — "what about it / sold or / is it taken / is it gone /
 *                      уште е достапен / ..."
 *   release_date_question — "when will it be free / from which date ..."
 *
 * Each row runs against the missing EB 65 record (sold/withdrawn answer) and
 * the taken rental EB 61 record (release-date answer), with no fee and never
 * the greeting + buy/rent discovery. The reported replay row
 * «ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?» is itself a row of the table.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, POOL } from '../class-table-harness';
import { freshSession, type ChatSession } from '../../src/fsm/session';

const MISSING_EB = 65;
const TAKEN_EB = 61;
const TAKEN_ROWS = [{ eb: TAKEN_EB, service: 'rent' as const, availableFrom: '2026-02-06' }];
const SOLD_OR_WITHDRAWN_RE =
  /Недвижноста е продадена или тргната од агенциската понуда по желба на сопственикот\./u;
const RELEASE_DATE_RE = /Евидентен број 61 ќе биде слободен од 06\.02\.2026/u;
const FEE_RE = /500 денар|300 денар|Посетата е за|надоместок за посета|вкупно .*денари/iu;
const DISCOVERY_RE = /Добредојдовте|купување или изнајмување|Дали Ве интересира купување|колку соби|кој буџет|budget|bedrooms/iu;

const rows = tableRows(loadTypoFile('sold-or-withdrawn'));

function armMissing(s: ChatSession): void {
  s.slots.service = 'buy';
  s.slots.unavailableProperty = {
    eb: MISSING_EB, kind: 'missing',
    expiresAt: Date.now() + 30 * 60_000, expiresTurn: 20,
  };
  s.slots.lastGhostEb = MISSING_EB;
}

function armTaken(s: ChatSession): void {
  s.slots.service = 'rent';
  s.slots.unavailableProperty = {
    eb: TAKEN_EB, kind: 'taken', service: 'rent', releaseDate: '2026-02-06',
    expiresAt: Date.now() + 30 * 60_000, expiresTurn: 20,
  };
  s.slots.lastGhostEb = TAKEN_EB;
}

test('sold-or-withdrawn class table: every generated variant answers the property status', async () => {
  const hMissing = makeClassHandler('ct-sold-missing', POOL, TAKEN_ROWS);
  const hTaken = makeClassHandler('ct-sold-taken', POOL, TAKEN_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);

        const miss = await hMissing.run(armMissing, row.variant);
        assert.match(miss.reply, SOLD_OR_WITHDRAWN_RE,
          `sold/withdrawn status answer for ${label}: ${miss.reply.slice(0, 240)}`);
        assert.doesNotMatch(miss.reply, FEE_RE, `status question triggers no fee for ${label}`);
        assert.doesNotMatch(miss.reply, DISCOVERY_RE, `status question never enters greeting/discovery for ${label}: ${miss.reply.slice(0, 240)}`);
        assert.equal(miss.s.slots.feeDisclosed, undefined, `fee stays undisclosed for ${label}`);

        const taken = await hTaken.run(armTaken, row.variant);
        assert.match(taken.reply, RELEASE_DATE_RE,
          `release-date status answer for ${label}: ${taken.reply.slice(0, 240)}`);
        assert.doesNotMatch(taken.reply, FEE_RE, `taken status question triggers no fee for ${label}`);
        assert.doesNotMatch(taken.reply, DISCOVERY_RE, `taken status question never enters greeting/discovery for ${label}: ${taken.reply.slice(0, 240)}`);
        assert.equal(taken.s.slots.feeDisclosed, undefined, `taken fee stays undisclosed for ${label}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('sold-or-withdrawn reported replay row: «ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?» answers EB 65 status, not discovery', async () => {
  const replay = rows.find(r => r.variant === 'ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?');
  assert.ok(replay, 'the reported replay text is a row of the generated class table');
  assert.equal(replay!.form, 'status_question');
  assert.equal(replay!.bucket, 'cyrillic');
  assert.equal(replay!.script, 'Cyrillic');
  assert.equal(replay!.language, 'Macedonian');
  assert.ok(replay!.rules.includes('misspelling'), `the row carries the typo rule: ${JSON.stringify(replay!.rules)}`);

  const h = makeClassHandler('ct-sold-replay', POOL, TAKEN_ROWS);
  const logs: string[] = [];
  const origLog = console.log;
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  let replies: string[] = [];
  let s: ChatSession;
  try {
    const res = await h.runSeq(seed => { seed.slots.service = 'buy'; }, [
      'DALI E DOSTAPEN 65?',
      'ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?',
    ]);
    replies = res.replies;
    s = res.s;
  } finally {
    console.log = origLog;
  }
  assert.match(replies[0] ?? '', /Евидентен број 65/u, replies[0]);
  assert.match(replies[1] ?? '', SOLD_OR_WITHDRAWN_RE, `reported status answer: ${replies[1]}`);
  assert.doesNotMatch(replies[1] ?? '', DISCOVERY_RE, `no greeting/discovery: ${replies[1]}`);
  assert.doesNotMatch(replies[1] ?? '', FEE_RE, `no fee: ${replies[1]}`);
  assert.equal(s!.slots.feeDisclosed, undefined);
  assert.ok(logs.some(l => l.includes('sold-or-withdrawn resolved: EB 65, status sold/withdrawn')),
    `the mechanism counter names EB 65 and sold/withdrawn: ${logs.filter(l => l.includes('sold-or-withdrawn')).join(' | ')}`);
});

test('sold-or-withdrawn resolver reads the session, the history and the feed when no unavailable record is armed', async () => {
  const h = makeClassHandler('ct-sold-resolver', POOL, TAKEN_ROWS);
  const origLog = console.log;
  const logs: string[] = [];
  console.log = (...args: unknown[]) => { logs.push(args.join(' ')); };
  try {
    // Session: EB 66 is the active property and is live in the feed.
    const session = await h.run(s => {
      s.state = 'presentation';
      s.slots.service = 'buy';
      s.slots.propertyId = 66;
      s.slots.interestedPropertyId = 66;
    }, 'ШРО Е СО НЕГО . ПРОДАДЕН ИЛИ ?');
    assert.ok(logs.some(l => l.includes('sold-or-withdrawn resolved: EB 66, status available')),
      `session status resolution: ${logs.filter(l => l.includes('sold-or-withdrawn')).join(' | ')}`);
    assert.match(session.reply, /Евидентен број 66/u, `live status names EB 66: ${session.reply}`);
    assert.match(session.reply, /достапен|активен|слободен/iu, `live status says available: ${session.reply}`);
    assert.doesNotMatch(session.reply, DISCOVERY_RE, `live status no discovery: ${session.reply}`);
    assert.doesNotMatch(session.reply, FEE_RE, `live status no fee: ${session.reply}`);

    // History: the last recorded property is EB 65 (missing from the feed).
    const history = await h.run(s => {
      s.state = 'idle';
      s.slots.service = 'buy';
      s.slots.propertyHistory = [66, 65];
      s.slots.lastGhostEb = 65;
    }, 'продаден или');
    assert.match(history.reply, SOLD_OR_WITHDRAWN_RE, `history status answer: ${history.reply}`);
    assert.doesNotMatch(history.reply, DISCOVERY_RE, `history status no discovery: ${history.reply}`);
    assert.ok(logs.some(l => l.includes('sold-or-withdrawn resolved: EB 65, status sold/withdrawn')),
      `history status counter: ${logs.filter(l => l.includes('sold-or-withdrawn')).join(' | ')}`);

    // Feed: the message itself names EB 66 (live) or EB 65 (missing).
    // CONTRACT UPDATE (2026-12-26 live-status class): a status question about
    // a LIVE property gets the standard availability ack (feed claim + the
    // owner-contact consent question), the same answer shape as
    // «DALI E DOSTAPEN 87» — the named EB is the client's own subject and is
    // not repeated.
    const feedLive = await h.run(() => {}, 'дали е продаден 66 ?');
    assert.match(feedLive.reply, /достапен|активен|слободен/iu, `feed live says available: ${feedLive.reply}`);
    assert.match(feedLive.reply, /Дали да го контактирам сопственикот за да ги потврдиме моменталната достапност и цената\?/u,
      `feed live asks the owner-contact consent question: ${feedLive.reply}`);
    const feedMissing = await h.run(() => {}, 'дали е продаден 65 ?');
    assert.match(feedMissing.reply, SOLD_OR_WITHDRAWN_RE, `feed missing status: ${feedMissing.reply}`);
    assert.ok(logs.some(l => l.includes('sold-or-withdrawn resolved: EB 65, status sold/withdrawn')),
      `feed missing counter: ${logs.filter(l => l.includes('sold-or-withdrawn')).join(' | ')}`);
    assert.doesNotMatch(feedMissing.reply, DISCOVERY_RE);
  } finally {
    console.log = origLog;
  }
});

test('unavailable record survives a non-matching turn and clears when another EB is named', async () => {
  const h = makeClassHandler('ct-sold-persist', POOL, TAKEN_ROWS);
  const chatId = 'ct-sold-persist-chat';
  const s = freshSession('test', chatId);
  s.slots.service = 'buy';
  h.sessions.set(s);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    await h.handler.handle('test', chatId, 'DALI E DOSTAPEN 65?');
    assert.equal(h.sessions.get(chatId)!.slots.unavailableProperty?.eb, 65, 'turn 1 armed EB 65');
    await h.handler.handle('test', chatId, 'ЗДРАВО');
    assert.equal(h.sessions.get(chatId)!.slots.unavailableProperty?.eb, 65,
      'a non-matching message does not clear the unavailable record');
    await h.handler.handle('test', chatId, 'DALI E DOSTAPEN 66?');
    assert.equal(h.sessions.get(chatId)!.slots.unavailableProperty, undefined,
      'naming another EB clears the old unavailable record');
  } finally {
    console.log = origLog;
  }
});

test('a status question with no resolvable property asks which EB, never greeting + discovery', async () => {
  const h = makeClassHandler('ct-sold-clarify', POOL, TAKEN_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  let reply = '';
  try {
    const res = await h.run(() => {}, 'продаден или');
    reply = res.reply;
  } finally {
    console.log = origLog;
  }
  assert.doesNotMatch(reply, DISCOVERY_RE, `never greeting + discovery: ${reply}`);
  assert.match(reply, /Кој Евидентен број|Која недвижност|кажете ми го Евидентниот број/iu,
    `asks which property: ${reply}`);
});
