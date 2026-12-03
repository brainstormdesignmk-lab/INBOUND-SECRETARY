/**
 * THE OWNER PANE OVER A CHECK THIS PROCESS DOES NOT HOLD (the [21:45] capture,
 * 2026-12-02): «нема активна проверка за овој клиент» — three times in a row,
 * while BOTH stops of a live route were still `asked` and the client was never
 * told anything.
 *
 * The pane resolved the chat's pending check from `DeferredOwnerAgent.pending`,
 * the IN-PROCESS promise map. That map is only half the truth: a check is a
 * `owner_check_requested` row on the events bus, and the bus outlives the
 * process that asked it (a restart, or a check another process/Hermes owns).
 * With the map empty the pane refused a live check, and a route whose owners
 * were waiting stayed silent.
 *
 * The rules pinned here:
 *   1. `pendingOwnerEbs` = memory ∪ bus — the chat's wait is whatever the bus
 *      still lists, not what this process happens to remember.
 *   2. `ownerAskTerm` is the STOP's term (EB 82 was asked 18:00, not the
 *      client's 17:00 start), so a bare «ок» is filed against the instant the
 *      owner actually answered.
 *   3. A verdict delivered with no in-process check (`ownerVerdict`) still
 *      reaches the funnel — it is the restart shape — and settles the bus
 *      request so it stops being outstanding owner work.
 *   4. With SEVERAL open checks a bare sentence is not guessed onto a number:
 *      a typed flat number routes (`namedOpenEb`, and a number that is not an
 *      open check is never taken as routing), and when the operator types NONE
 *      the pane answers the check ASKED LAST (`ownerLastAskedEb`) — the
 *      operator is answering the message in front of him, and the [13:58]
 *      capture is the old prompt's cost: «Отворени проверки: 51, 91 —
 *      напишете го бројот пред одговорот», asked for the sixth time, and the
 *      «да» never entered.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';
import { namedOpenEb, ownerSentence } from '../src/tui/owner';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

const EBS = [66, 82];
const ROWS: Property[] = EBS.map(eb => ({
  eb, id: eb, location: 'Аеродром', address: `Улица ${eb}`, price: 100000 + eb * 100,
  bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy',
} as Property));

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

/** One handler over `db` — call it twice with the same db to model a restart. */
function makeHandler(db: Db, sent: string[]) {
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
  });
  return { handler, sessions };
}

const CHAT = 'owner-pane-bus';

/** Seed the client side and let the REAL route ask both owners. */
async function routeWaiting(db: Db, sent: string[]): Promise<{ handler: InboundHandler; sessions: SessionStore }> {
  const first = makeHandler(db, sent);
  const s = freshSession('test', CHAT);
  s.state = 'visit_scheduling';
  s.slots.service = 'buy';
  s.slots.currentBatch = EBS;
  s.slots.presentedIds = EBS;
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.visitWanted = true;
  s.slots.visitEbs = EBS;
  s.slots.visitDayChoice = 'same';
  first.sessions.set(s);
  sent.length = 0;
  await first.handler.handle('test', CHAT, 'ПЕТОК ВО 17:00, САКАМ ДА ГИ ВИДАМ СИТЕ');
  return first;
}

test('[21:45] the bus request is a check even when this process holds none', async () => {
  const db = new Db(':memory:');
  const sent: string[] = [];
  await routeWaiting(db, sent);
  // A RESTART: a fresh handler over the same database — its promise map is empty.
  const restarted = makeHandler(db, sent);

  assert.deepEqual(restarted.handler.pendingOwnerEbs(CHAT), EBS,
    'both open checks are read from the bus, not from this process\' memory');
});

test('[21:45] a verdict with no in-process check still reaches the funnel', async () => {
  const db = new Db(':memory:');
  const sent: string[] = [];
  await routeWaiting(db, sent);
  const restarted = makeHandler(db, sent);
  const plan = restarted.sessions.get(CHAT)!.slots.visitPlan!;
  const stop82 = plan.stops.find(s => s.eb === 82)!;
  assert.notEqual(stop82.status, undefined);

  // THE TERM IS THE STOP'S (rule 2): the client asked for 17:00, EB 82 was asked
  // 18:00 — a bare «ок» must mean 18:00 for this flat, not the client's start.
  const term = restarted.handler.ownerAskTerm(CHAT, 82);
  assert.match(term, /18:00/u, `EB 82's own hour, not the client's 17:00: ${term}`);

  const effect = restarted.handler.ownerVerdict(CHAT, 82, { status: 'ok', ownerTime: term });
  assert.equal(effect, 'relayed',
    'no promise held here — the funnel still takes the answer (the restart shape)');
  await new Promise(r => setTimeout(r, 150));

  const after = restarted.sessions.get(CHAT)!.slots.visitPlan!;
  const answered = after.stops.find(s => s.eb === 82)!;
  assert.notEqual(answered.status, 'asked', `EB 82 is answered: ${JSON.stringify(after.stops)}`);
  assert.equal(restarted.handler.pendingOwnerEbs(CHAT).includes(82), false,
    'the answered check is settled — it is no longer outstanding owner work');
  assert.deepEqual(restarted.handler.pendingOwnerEbs(CHAT), [66],
    'the other flat is still being waited on');
  assert.equal(restarted.sessions.get(CHAT)!.slots.visitPlan!.stops.find(s => s.eb === 66)!.status,
    'asked', 'one owner\'s answer does not silence the other stop');
});

test('[21:45] a verdict for a flat nobody is waiting on is refused, not filed', async () => {
  const db = new Db(':memory:');
  const sent: string[] = [];
  await routeWaiting(db, sent);
  const restarted = makeHandler(db, sent);
  assert.equal(restarted.handler.ownerVerdict(CHAT, 999, { status: 'ok' }), 'none',
    'nothing is waiting on EB 999 — the pane must say so');
});

test('[21:45] the /owner shortcut is adopted when the check lives on the bus', async () => {
  const db = new Db(':memory:');
  const sent: string[] = [];
  await routeWaiting(db, sent);
  const restarted = makeHandler(db, sent);
  assert.equal(restarted.handler.ownerAdopt(CHAT, 66, 'ok'), true,
    'the operator\'s answer is applied although this process never asked the owner');
  await new Promise(r => setTimeout(r, 150));
  assert.equal(restarted.handler.pendingOwnerEbs(CHAT).includes(66), false,
    'the adopted check is settled on the bus');
});

test('[21:45] a bare verdict is never guessed onto one of several open checks', () => {
  const open = [66, 82];
  assert.equal(namedOpenEb('ok', open), null, 'two open checks: the operator must name the flat');
  assert.equal(namedOpenEb('moze vo 18', open), null, 'a clock is not a flat number');
  assert.equal(namedOpenEb('82 ok', open), 82, 'a LEADING number routes the answer');
  assert.equal(namedOpenEb('EV. BROJ 66: ok', open), 66, 'an EB marker routes it anywhere');
  assert.equal(namedOpenEb('88 ok', open), null, 'a flat with no open check is never routing');
  assert.equal(namedOpenEb('300 evra ok', open), null, 'a price is content, not routing');
  // The routing number never becomes content for the parsers.
  assert.equal(ownerSentence('82 ok'), 'ok');
  assert.equal(ownerSentence('82 - moze vo 18'), '- moze vo 18');
  assert.equal(ownerSentence('ok vo 18'), 'ok vo 18', 'no leading number — nothing is stripped');
});

// THE [13:58] CONTRACT: the pane never asks the operator for a flat number.
test('[13:58] the pane answers the check asked LAST, and a typed number still routes', async () => {
  const db = new Db(':memory:');
  const sent: string[] = [];
  await routeWaiting(db, sent);
  const restarted = makeHandler(db, sent);
  const open = restarted.handler.pendingOwnerEbs(CHAT);
  assert.deepEqual(open, [66, 82], 'both stops are open');
  // The route asked 66 then 82, so 82 is the check in front of him.
  assert.equal(restarted.handler.ownerLastAskedEb(CHAT), 82,
    'the newest ask is the subject — never a prompt for a number');
  // An older check is still answerable EXPLICITLY (the number is routing).
  assert.equal(namedOpenEb('66 ok', open), 66);
  assert.equal(namedOpenEb('ok', open), null, 'a bare sentence names no flat — the pane supplies it');
  // And when the newest check is settled, the default moves to the one left.
  assert.equal(restarted.handler.ownerVerdict(CHAT, 82, { status: 'ok', ownerTime: restarted.handler.ownerAskTerm(CHAT, 82) }), 'relayed');
  await new Promise(r => setTimeout(r, 150));
  assert.equal(restarted.handler.ownerLastAskedEb(CHAT), 66,
    'the remaining check becomes the default answer target');
});
