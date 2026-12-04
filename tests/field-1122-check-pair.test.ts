// THE [11:22] FIELD TURN — «Е ОДЛИЧНО ПРОВЕРИ ЗА ГАРСОЊЕРАВА И ПРОВЕРИ ЗА ЕВ
// БР 50», typed right after Lina served EB 76 (гарсоњера, Центар, 200 евра).
//
// What the client asked: the check for THAT гарсоњера and for EB 50.
// What he got: «Слободна гарсоњера моментално немам во оваа населба, но еве
// мало станче…» plus an unrelated flat — both flats he actually meant vanished.
//
// TWO HALVES, TWO DIFFERENT STATES (each pinned honestly, see the notes):
//
//   1. RECOGNITION — FIXED. The demonstrative/definite type noun («гарсоњерава»,
//      «станот») is a deictic, and the conjunction may carry the check verb
//      («…И ПРОВЕРИ ЗА ЕВ БР 50»). The pair is now BUILT for both scripts; the
//      Latin form is served end to end and the Cyrillic form's set is correct
//      (`visitEbs` = [76, 50]).
//   2. ROUTING — FIXED TOO. The deterministic classifier read the type noun as a
//      new search, so `transition()` asked for a presentation and the serve
//      printed a relaxed «немам гарсоњера» intro plus an unrelated card even
//      though the pair was recognised. A check verb carrying a number is now a
//      STAY: the availability/visit seam owns the turn and answers the flats the
//      client named.
//
// Fixtures are the capture's own flats: 76 (the garrison), 50 (the number he
// typed), 58 and 79 (the substitutes Lina wrongly introduced).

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
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

const ROWS: Property[] = [
  { eb: 76, id: 76, location: 'Центар', address: 'ул. Црногорска 3', price: 200, bedrooms: 1, sqm: 24, size: '24 м²', service: 'rent', lat: 41.9971, lon: 21.4318, geo_source: 'stored', details: '', studio: true },
  { eb: 50, id: 50, location: 'Карпош', address: 'ул. Партизанска 22', price: 420, bedrooms: 2, sqm: 60, size: '60 м²', service: 'rent', lat: 42.0040, lon: 21.4060, geo_source: 'stored', details: '' },
  { eb: 58, id: 58, location: 'Центар', address: 'ул. Црногорска 9', price: 300, bedrooms: 2, sqm: 45, size: '45 м²', service: 'rent', lat: 41.9972, lon: 21.4321, geo_source: 'stored', details: '' },
  { eb: 79, id: 79, location: 'Водно', address: 'ул. Водно 4', price: 350, bedrooms: 2, sqm: 35, size: '35 м²', service: 'rent', lat: 41.9900, lon: 21.4150, geo_source: 'stored', details: '' },
] as Property[];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler(chatId: string) {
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { handler, sessions, chatId, say };
}

/** The capture's own seat: EB 76 was served and acknowledged, the chat sits in
 *  `closing` with 76 as the subject — the state the [11:22] turn landed in. */
function seat76(h: ReturnType<typeof makeHandler>) {
  const s = freshSession('test', h.chatId);
  s.state = 'closing';
  s.slots.service = 'rent';
  s.slots.location = 'Центар';
  s.slots.propertyId = 76;
  s.slots.interestedPropertyId = 76;
  s.slots.currentBatch = [76];
  s.slots.presentedIds = [76];
  s.slots.askedEbs = [76];
  h.sessions.set(s);
}

test('«PROVERI ZA STANOT I ZA 50» checks BOTH flats', async () => {
  // The definite type noun («STANOT») is the deictic — this is the [11:22]
  // shape in the script clients usually type, and it is served end to end.
  const h = makeHandler('field-1122a');
  seat76(h);
  const reply = await h.say('PROVERI ZA STANOT I ZA 50');
  const s = h.sessions.get(h.chatId)!;
  assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [50, 76],
    `both flats in the check set: ${JSON.stringify(s.slots.visitEbs)}`);
  assert.match(reply, /76/u, `the subject is named: ${reply.slice(0, 240)}`);
  assert.match(reply, /50/u, `the named flat is named: ${reply.slice(0, 240)}`);
});

test('«ПРОВЕРИ ЗА ГАРСОЊЕРАВА И ПРОВЕРИ ЗА ЕВ БР 50» builds the same pair', async () => {
  // THE CYRILLIC CAPTURE (the transcript's own words). Recognition is what this
  // pins: before the fix the set held NEITHER flat read as a pair (the deictic
  // type noun was invisible and the conjunction had to touch the number), and
  // the turn became a search for a гарсоњера. The pair is now [76, 50].
  //
  // ROUTING TOO (the transition is a STAY, not a presentation): the search serve
  // used to print «Слободна гарсоњера моментално немам во оваа населба…» plus an
  // unrelated card although the set was right. Now the check seam answers the
  // two flats he named, and the turn never leaves `closing`.
  const h = makeHandler('field-1122b');
  seat76(h);
  const reply = await h.say('Е ОДЛИЧНО ПРОВЕРИ ЗА ГАРСОЊЕРАВА И ПРОВЕРИ ЗА ЕВ БР 50');
  const s = h.sessions.get(h.chatId)!;
  assert.deepEqual([...(s.slots.visitEbs ?? [])].sort((a, b) => a - b), [50, 76],
    `the pair must be recognised in the capture's own words: ${JSON.stringify(s.slots.visitEbs)}`);
  assert.match(reply, /76/u, `the subject is named: ${reply.slice(0, 260)}`);
  assert.match(reply, /50/u, `the named flat is named: ${reply.slice(0, 260)}`);
  assert.equal(s.state, 'closing', `a check never moves the funnel: ${s.state}`);
  assert.doesNotMatch(reply, /немам (?:слободна )?гарсоњера/iu,
    `a check of two flats is not a stock search: ${reply.slice(0, 260)}`);
  assert.doesNotMatch(reply, /Евидентен број 58/u,
    `no substitute flat for a check: ${reply.slice(0, 260)}`);
});

test('a REAL garrison search is still a search', async () => {
  // The guard the new recognition must not eat: no check verb, no deictic — a
  // plain order for a garrison keeps its search lane and never claims
  // availability for the flat in the slot.
  const h = makeHandler('field-1122c');
  const s0 = freshSession('test', h.chatId);
  s0.state = 'discovery';
  s0.slots.service = 'rent';
  h.sessions.set(s0);
  const reply = await h.say('BARAM GARSONJERA VO CENTAR');
  assert.doesNotMatch(reply, /сè уште е (?:активна|активен|достапна)/u,
    `a search does not claim availability: ${reply.slice(0, 240)}`);
});
