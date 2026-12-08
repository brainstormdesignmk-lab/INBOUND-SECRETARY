/**
 * FIELD CAPTURE [17:13]/[17:17] — «IT ENDS AFTER THE FIRST OWNER», «IT NEVER
 * ESCALATES TO THE SECOND OWNER», and the per-m² market.
 *
 *   [17:13] КЛИЕНТ: ВТОРНИК ВО 6
 *   [17:13] ЛИНА: …последователни термини на Вторник, 01.12.2026: 18:00 и 19:00…
 *   [17:13] СОПСТВЕНИК: НЕ МОЖЕ ВО 7 . КАСНО МИЕ. 6 АКО САКАТЕ
 *   …and the client never hears a confirmation and the second owner is never
 *   asked. The owner had just ACCEPTED 18:00.
 *
 *   [17:17] КЛИЕНТ: MI TREBA STAN KAJ KAPITOL ILI DEBAR MAALO
 *   [17:17] КЛИЕНТ: EDNA ILI DVE SPALNI SOBI SO CENA DO 2000 EVRA ZA M2
 *   [17:18] ЛИНА: …дали планирате да купите стан или барате стан под закуп?
 *
 * Three global contracts, each pinned here so the next case of the same family
 * fails the suite instead of the operator:
 *   1. a counter that names an hour beside the refusal IS that hour (never a
 *      dropped flat, never a dead route);
 *   2. a purchase-priced €/m² ceiling answers the market question by itself;
 *   3. a how-are-you greeting is a greeting — the deterministic lane owns it,
 *      no model call, no self-description.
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
import { detectOwnerVerdict, extractSlots, GREETING_ONLY_RE } from '../src/llm/deterministic';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

// ── 1. the parser: the hour beside the refusal ─────────────────────────────

test('[17:13] «6 АКО САКАТЕ» beside «НЕ МОЖЕ ВО 7» is 18:00, not a clock-less refusal', () => {
  const v = detectOwnerVerdict('НЕ МОЖЕ ВО 7 . КАСНО МИЕ. 6 АКО САКАТЕ',
    'Вторник, 01.12.2026 во 19:00');
  assert.equal(v?.status, 'counter', `the owner refused 19:00: ${JSON.stringify(v)}`);
  assert.match(v?.ownerTime ?? '', /18:00/u,
    `the hour he offered must survive: ${JSON.stringify(v)}`);
  // The bare hour he refused (7) is never the offer, in either word order.
  for (const text of ['6 АКО САКАТЕ', 'АКО САКАТЕ 6', 'МОЖЕ ВО 6', '18:00 MI E OK']) {
    const got = detectOwnerVerdict(text, 'Вторник, 01.12.2026 во 19:00');
    assert.match(got?.ownerTime ?? '', /18:00/u, `${text} → ${JSON.stringify(got)}`);
  }
});

// ── 2. the market: a purchase-priced square metre ──────────────────────────

test('[17:17] «DO 2000 EVRA ZA M2» is a purchase search without a buy verb', () => {
  const s = extractSlots('EDNA ILI DVE SPALNI SOBI SO CENA DO 2000 EVRA ZA M2');
  assert.equal(s.sqmRate, 2000, `the rate is on file: ${JSON.stringify(s)}`);
  assert.equal(s.service, 'buy', `the rate names the market: ${JSON.stringify(s)}`);
  // The rent veto is absolute: a rate plus a rent word never becomes a sale.
  for (const t of ['KIRIJA DO 2000 EVRA ZA M2', 'IZNAJMUVANJE 2000 ZA KVADRAT']) {
    assert.notEqual(extractSlots(t).service, 'buy', `${t} stays a rent search`);
  }
  // And a rent-sized rate says nothing about the market.
  assert.equal(extractSlots('CENA DO 8 EVRA ZA M2').service, undefined);
});

// ── 3. the greeting family ─────────────────────────────────────────────────

test('[17:08] «ЗДРАВО КАКО ИДЕ» is a greeting, not a model turn', () => {
  for (const t of ['ЗДРАВО КАКО ИДЕ', 'ЗДРАВО КАКО СИ', 'KAKO SI', 'ZDRAVO KAKO IDE', 'ЗДРАВО КАКО ОДИ']) {
    assert.equal(GREETING_ONLY_RE.test(t), true, `${t} is a courtesy, nothing else`);
  }
  // A question with a real subject is NOT swallowed by the courtesy words.
  assert.equal(GREETING_ONLY_RE.test('КАКО ДА СТИГНАМ ДО КАПИТОЛ'), false);
});

// ── 4. the route: one owner answering cannot end it ────────────────────────

const EBS = [78, 75];
const ROWS: Property[] = EBS.map(eb => ({
  eb, id: eb, location: 'Аеродром', address: `Улица ${eb}`, price: 180000,
  bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy',
} as Property));

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

test('[17:13] the owner who offers 18:00 keeps his flat and the route goes on', async () => {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, t: string) => { sent.push(t); } });
  const properties = new FakeProps(ROWS);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
  });
  const chatId = 'route-1713';
  const state = () => sessions.get(chatId)!;
  const stops = () => state().slots.visitPlan?.stops ?? [];
  const s = freshSession('test', chatId);
  s.state = 'visit_scheduling';
  s.slots.service = 'buy';
  s.slots.currentBatch = EBS;
  s.slots.presentedIds = EBS;
  s.slots.viewingFeeAgreed = true;
  s.slots.feeDisclosed = true;
  s.slots.visitWanted = true;
  s.slots.visitEbs = EBS;
  s.slots.visitDayChoice = 'same';
  sessions.set(s);

  sent.length = 0;
  await handler.handle('test', chatId, 'ВТОРНИК ВО 18:00, САКАМ ДА ГИ ВИДАМ СИТЕ');
  // ONE OWNER AT A TIME (the owner's 2026-12-07 protocol): the first flat's
  // owner is asked now; his verdict is what releases the next question. A
  // round must never put two owners on the same negotiation.
  const firstAsked = stops().filter(st => st.status === 'asked');
  assert.equal(firstAsked.length, 1, `one owner at a time: ${JSON.stringify(stops())}`);
  assert.equal(firstAsked[0]!.eb, 78,
    `the client's first flat is asked first: ${JSON.stringify(firstAsked)}`);

  // The first owner answers his own hour cleanly, so the route has both men.
  sent.length = 0;
  await handler.ownerMessage(chatId, 'МОЖЕ ВО 18:00');
  await new Promise(res => setTimeout(res, 250));
  // …and ONLY NOW is the second owner asked 19:00. His answer accepts 18:00
  // while refusing 19:00; the parser fix must carry 18:00.
  const nextAsked = stops().filter(st => st.status === 'asked');
  assert.equal(nextAsked.length, 1,
    `the next owner is asked after the first answers: ${JSON.stringify(stops())}`);
  const second = nextAsked[0]!;
  assert.equal(second.eb, 75, `the other flat's owner: ${JSON.stringify(nextAsked)}`);
  assert.deepEqual(second.askedHours, [19], `his slot is 19:00: ${JSON.stringify(second)}`);
  sent.length = 0;
  await handler.ownerMessage(chatId, 'НЕ МОЖЕ ВО 7 . КАСНО МИЕ. 6 АКО САКАТЕ');
  await new Promise(res => setTimeout(res, 250));

  const after = stops().find(st => st.eb === second.eb);
  assert.ok(after, `his stop is still in the route: ${JSON.stringify(stops())}`);
  assert.notEqual(after!.status, 'dropped',
    `an owner who offers 18:00 is not unavailable: ${JSON.stringify(after)}`);
  assert.deepEqual(after!.hours, [18], `his hour survives: ${JSON.stringify(after)}`);
  const served = sent.join('\n');
  assert.doesNotMatch(served, /не е слободен|не се слободни/iu,
    `the client is never told an answering owner is unavailable: ${served}`);
});
