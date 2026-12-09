/**
 * THE [21:18]/[21:19] TUI BURST (2026-12-08, chat «client-2»).
 *
 *   [21:18] САКАМ ДА КУПАМ СТАНЧЕ КАЈ КАТОЛИЧКА ИЛИ ВЕРО ТАФТАЛИЏЕ
 *   [21:18] ЕДНА ИЛИ ДВЕ СПАЛНИ МОЖЕ
 *   [21:19] ЦЕНА ДО 2000Е ЗА КВАДРАТ
 *           ЛИНА: «За кое конкретно станува збор? Кажете ми Евидентен број и
 *                  ќе Ви ја соопштам цената.»                          ✗
 *
 * That answer is nonsense: the client has named no listing — he is ANSWERING
 * the funnel's budget question with a €/m² ceiling. `detectPriceAsk` reads the
 * word «ЦЕНА» and, because a rate is not a total budget, the fast PRICE_ASK
 * branch asked for an Евидентен број mid-discovery. A rate ceiling is the money
 * answer (the funnel's own `buildDiscoveryAsk` already treats it as such), so
 * the price-ask lane must stand down whenever `detectSqmRate` proves one.
 *
 *   [21:09] ЛИНА: «Споредба на недвижностите што ги разгледавме — цена,
 *                  квадратура и цена за м²: • 85 … • 88 … • 75 …»
 *   [21:10] A 82 ?
 *
 * EB 82 was served earlier in the same chat (its viewing is in the visits pane),
 * yet the comparison did not calculate it: `perM2TableSet` unions the table and
 * then silently `.slice(0, 3)`. The copy promises the flats «што ги разгледавме»
 * — every one of them, never the first three in insertion order.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Db } from '../src/store/db';
import { loadConfig } from '../src/config';
import { SessionStore, freshSession } from '../src/fsm/session';
import type { ChatSession } from '../src/fsm/session';
import { Property, PropertyService } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { LlmClient } from '../src/llm/types';
import { extractSlots } from '../src/llm/deterministic';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

// THE FOUR FLATS OF THE CAPTURE, with the feed's own columns: EB 82 (77 м²,
// 143.000), EB 85 (100 м², 133.000), EB 88 (68 м², 133.000) and EB 75
// (76 м², 154.000). All buy, all in the Тафталиџе quarter the pair of landmarks
// resolves to, one and two bedrooms so the discovery answer fits.
const ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Тафталиџе', address: 'Улица 82', price: 143000, bedrooms: 2, sqm: 77, size: '77 м²', service: 'buy', floor: 2, totalFloors: 5 } as Property,
  { eb: 85, id: 85, location: 'Тафталиџе', address: 'Улица 85', price: 133000, bedrooms: 2, sqm: 100, size: '100 м²', service: 'buy', floor: 3, totalFloors: 5 } as Property,
  { eb: 88, id: 88, location: 'Тафталиџе', address: 'Улица 88', price: 133000, bedrooms: 1, sqm: 68, size: '68 м²', service: 'buy', floor: 4, totalFloors: 6 } as Property,
  { eb: 75, id: 75, location: 'Тафталиџе', address: 'Улица 75', price: 154000, bedrooms: 2, sqm: 76, size: '76 м²', service: 'buy', floor: 1, totalFloors: 4 } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'capture-2118';
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, sessions, sent, chatId, say };
}

// ── 1. the budget answer is a €/m² ceiling, not a price question ────────────

test('[21:19] a €/m² ceiling answers the budget question — never the EB invite', async () => {
  const { say, sessions, chatId } = makeHandler();
  const s = freshSession('test', chatId);
  s.state = 'discovery';
  s.slots = { service: 'buy', flat: true, bedroomsMin: 1, bedroomsMax: 2, location: 'Тафталиџе' };
  sessions.set(s);

  const reply = await say('ЦЕНА ДО 2000Е ЗА КВАДРАТ');
  const after = sessions.get(chatId)!;
  assert.equal(after.slots.sqmRate, 2000, `the rate lands in the slot: ${reply}`);
  assert.doesNotMatch(reply, /За кое конкретно станува збор/u,
    `the client named no listing — asking for an Евидентен број is the capture: ${reply}`);
  // THE FUNNEL MOVES: the stock under the ceiling is served (1.810, 1.330 and
  // 1.956 €/м²; 2.026 is OVER it and must not appear). The presentation serves
  // its pair and offers the third — that is the funnel's own protocol, not this
  // test's subject, so the third flat is acknowledged rather than carded.
  assert.match(reply, /Евидентен број 82/u, `EB 82 is inside the ceiling: ${reply}`);
  assert.match(reply, /Евидентен број 88/u, `EB 88 is inside the ceiling: ${reply}`);
  assert.match(reply, /уште (?:еден|една) (?:стан|понуда)/u, `the third match is offered: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 75/u, `EB 75 (2.026 €/м²) is over the ceiling: ${reply}`);
  assert.equal(after.state, 'presentation', `discovery completed: ${after.state}`);
});

test('[21:19] the detector family keeps its lanes apart', async () => {
  // A rate ceiling is not a total budget, and it is the money ANSWER.
  assert.equal(extractSlots('ЦЕНА ДО 2000Е ЗА КВАДРАТ').sqmRate, 2000);
  assert.equal(extractSlots('ЦЕНА ДО 2000Е ЗА КВАДРАТ').budget, undefined);
  // A price question with NO rate keeps the EB-invite lane.
  const { say } = makeHandler();
  const reply = await say('КОЛКУ Е ЦЕНАТА?');
  assert.match(reply, /За кое конкретно станува збор/u,
    `a bare price question still asks which flat: ${reply}`);
});

// ── 2. the comparison counts every flat on the table ────────────────────────

test('[21:09] the comparison calculates EVERY served flat, not the first three', async () => {
  const { say, sessions, chatId } = makeHandler();
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots = {
    service: 'buy', location: 'Тафталиџе',
    // 82 was served earlier in the chat (the visits pane carries its viewing);
    // the newest batch is 85/88/75 — the three the broken answer listed.
    presentedIds: [82, 85, 88, 75],
    currentBatch: [85, 88, 75],
    describedEbs: [85, 88, 75],
  };
  sessions.set(s);

  const reply = await say('НАПРАВИ МИ СПОРЕДБА НА ЦЕНИТЕ');
  assert.match(reply, /Споредба на/u, `the comparison lane claims the turn: ${reply}`);
  assert.match(reply, /Евидентен број 82/u, `EB 82 was served — it belongs in the comparison: ${reply}`);
  // 143.000 / 77 = 1.857 €/м²
  assert.match(reply, /1[.\s]?857/u, `EB 82's own arithmetic rate: ${reply}`);
  for (const eb of [85, 88, 75]) {
    assert.match(reply, new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u'), `EB ${eb} is on the table too: ${reply}`);
  }
});
