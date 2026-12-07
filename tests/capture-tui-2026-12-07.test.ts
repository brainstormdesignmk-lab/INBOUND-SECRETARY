// THE LAST TUI CHAT (2026-12-07, client-1@1ayly) — two turns that lost the
// client's actual question:
//
//   [08:56] КАЖИ МИ КОЛКУ ОДАТ СТАНОВИТЕ ПО КВАДРАТ СЕГА ВО АЕРОДРОМ И НОВО ЛИСИЧЕ
//   ЛИНА:   За која недвижност да Ви одговорам? Знаете ли го Евидентниот број?
//   [08:57] ТЕ ПРАШУВАМ ОПШТО
//   ЛИНА:   Повелете. Дали барате недвижност што би ја купиле или сакате да изнајмите?
//
// Both areas were IN the message, and the second turn is the client saying so.
// The per-m² SUBJECT arm only knew the WORD «населба» as a market signal, so it
// claimed the first turn; and no lane owned a general clarification, so after
// the classifier's 8 s deadline the idle responder restarted the funnel.
//
// The contracts pinned here: a named area makes it the BAND's question (never
// the EB ask), and «те прашувам општо» re-serves the band (never the opener).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { detectSubjectPerM2Ask, detectGeneralMarketClarify } from '../src/llm/deterministic';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('LLM unavailable'); }
}

/** The two areas the client named, plus one outside them. All buy rows: the
 *  segment is not the subject of this test, the AREA is. */
const ROWS: Property[] = [
  { eb: 201, id: 201, address: 'Јане Сандански 1', location: 'Аеродром', price: 69000, sqm: 62, service: 'buy', bedrooms: 2 },
  { eb: 202, id: 202, address: 'Јане Сандански 3', location: 'Аеродром', price: 95000, sqm: 78, service: 'buy', bedrooms: 3 },
  { eb: 203, id: 203, address: 'Стив Наумов 7', location: 'Ново Лисиче', price: 80000, sqm: 65, service: 'buy', bedrooms: 2 },
  { eb: 204, id: 204, address: 'Македонија 10', location: 'Центар', price: 120000, sqm: 70, service: 'buy', bedrooms: 2 },
  { eb: 205, id: 205, address: 'Македонија 12', location: 'Центар', price: 350, sqm: 45, service: 'rent', bedrooms: 1 },
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async locations(): Promise<string[]> {
    return [...new Set(this.rows.map(r => (r.location ?? '').trim()).filter(Boolean))];
  }
  get healthy(): boolean { return true; }
}

const cfg = loadConfig();
function makeHandler(): { handler: InboundHandler; sessions: SessionStore; sent: string[] } {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const sent: string[] = [];
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
  const llm = new FailingLlm();
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, properties),
    responder: new Responder(llm, cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  return { handler, sessions, sent };
}

const T2 = 'КАЖИ МИ КОЛКУ ОДАТ СТАНОВИТЕ ПО КВАДРАТ СЕГА ВО АЕРОДРОМ И НОВО ЛИСИЧЕ';
const T3 = 'ТЕ ПРАШУВАМ ОПШТО';

test('a €/m² ask that NAMES areas is the band, never the EB ask (the [08:56] turn)', async () => {
  const { handler, sent, sessions } = makeHandler();
  await handler.handle('test', 'client-1@1ayly', T2);
  const reply = sent.at(-1) ?? '';
  assert.doesNotMatch(reply, /За која недвижност|Евидентен број/u);
  assert.match(reply, /за м²/u);
  // BOTH areas are answered, each with its own measured band.
  assert.match(reply, /Аеродром/u);
  assert.match(reply, /Ново Лисиче/u);
  assert.match(sessions.get('client-1@1ayly')?.slots.location ?? '', /Аеродром/u);
});

test('«ТЕ ПРАШУВАМ ОПШТО» re-serves the band, never the buy/rent opener (the [08:57] turn)', async () => {
  const { handler, sent } = makeHandler();
  await handler.handle('test', 'client-1@1ayly', T2);
  assert.match(sent.at(-1) ?? '', /за м²/u);
  await handler.handle('test', 'client-1@1ayly', T3);
  const reply = sent.at(-1) ?? '';
  assert.doesNotMatch(reply, /купување или изнајмување|Повелете/u);
  assert.match(reply, /за м²/u);
});

test('a general clarification after the subject clarify answers the CITY band', async () => {
  const { handler, sent } = makeHandler();
  await handler.handle('test', 'cold', 'КОЛКУ Е ЦЕНАТА ПО КВАДРАТ?');
  assert.match(sent.at(-1) ?? '', /За која недвижност/u);
  await handler.handle('test', 'cold', T3);
  const reply = sent.at(-1) ?? '';
  assert.doesNotMatch(reply, /купување или изнајмување|Повелете/u);
  assert.match(reply, /за м²/u);
});

test('the predicates: the area stand-down and the clarification family', () => {
  // The captured turn: two areas named → not the subject's rate.
  assert.equal(detectSubjectPerM2Ask(T2), false);
  assert.equal(detectSubjectPerM2Ask('КОЛКУ Е ЦЕНАТА ПО КВАДРАТ ВО АЕРОДРОМ?'), false);
  // The [13:15] subject case is untouched: no area, no figure → the flat's rate.
  assert.equal(detectSubjectPerM2Ask('KOLKU BI MU DOSLA CENATA PO KVADRAT ?'), true);
  assert.equal(detectSubjectPerM2Ask('КОЛКУ Е ЦЕНАТА ПО КВАДРАТ?'), true);
  // The clarification family, in the word orders the client may use.
  for (const yes of [T3, 'ОПШТО ПРАШУВАМ', 'НЕ ПРАШУВАМ ЗА КОНКРЕТЕН СТАН', 'ГЕНЕРАЛНО ЗА ЦЕНИТЕ'])
    assert.equal(detectGeneralMarketClarify(yes), true, yes);
  // …and the shapes it must NOT steal.
  for (const no of ['ОПШТО ДА', 'ОПШТО ЗА СТАНОТ', 'ТЕ ПРАШУВАМ ЗА СТАНОТ НА ЛЕНИНОВА', 'КОЛКУ Е ЦЕНАТА?', 'ТЕ ПРАШУВАМ ЗА 201'])
    assert.equal(detectGeneralMarketClarify(no), false, no);
});
