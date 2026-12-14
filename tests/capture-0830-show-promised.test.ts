/**
 * THE [08:30] TUI CAPTURE — «ПОКАЖИ» IS THE ANSWER TO «Дали сакате да Ви го
 * покажам?».
 *
 *   [08:30] ЛИНА: «Во близина на Булевар Партизански Одреди имам трисобен
 *                  стан на 40 m, но не одговара на сите Ваши критериуми.
 *                  Дали сакате да Ви го покажам?»
 *   [08:30] КЛИЕНТ: «ПОКАЖИ»
 *   [08:30] ЛИНА: «Моментално имам техничка потешкотија со проверката на
 *                  понудата. Ве молам, обидете се повторно за неколку
 *                  минути.»            (source: deterministic:outage)
 *
 * The promise was armed (`pendingOffer.kind === 'show'`, `pairNearMiss` EB 95
 * at 45 m) and the row was in the feed. But the lane that cashes the promise
 * consulted only the AGREEMENT reader, and «ПОКАЖИ» is not a yes — it is the
 * show imperative the question itself used. The turn fell through to the
 * (unavailable) brain, threw, and the outage line answered a question Lina had
 * asked herself one message above.
 *
 * THE CONTRACT: while a show promise is armed, its answer family is the whole
 * show/give answer vocabulary (`detectShowRemaining` — «покажи», «дај ги»,
 * «да», «може»…) and the referent is `pendingOffer`, never the text alone.
 * Same gate in the router mirror (SHOW_PENDING), so the FSM and the classifier
 * can never disagree about the turn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectShowRemaining } from '../src/llm/deterministic';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property, interleaveMixedPairs } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const STREET = 'Булевар Партизански Одреди';
const SHOW = 'ПОКАЖИ';

test('«ПОКАЖИ» is the show-answer family, not the agreement reader', () => {
  // The row is the question's own verb: the answer lane must read it.
  assert.equal(detectShowRemaining(SHOW), true, 'the show imperative answers «Дали да Ви го покажам?»');
});

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const streetRows = hasMap ? map.addressRowsForStreet(STREET) : [];
const anchor = streetRows[0];
// 40 m north of the street's own address point: inside the 200 m band, so the
// row is «во близина на Булевар Партизански Одреди» exactly as the capture said.
const near = anchor ? { lat: anchor.lat + 0.00036, lon: anchor.lon } : { lat: 0, lon: 0 };

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('no brain available'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  get healthy(): boolean { return true; }
}

// EB 95 is the promised row: a three-room RENTAL 40 m from the street, inside
// the capture's 300 € budget — the reason it «не одговара на сите критериуми»
// is the funnel's own selection, not the feed. EB 76 is the garsonjera already
// presented (the conversation's batch).
const ROWS: Property[] = [
  { eb: 95, id: 95, location: 'Центар', address: 'БУЛЕВАР ПАРТИЗАНСКИ ОДРЕДИ 11', price: 280, bedrooms: 3, sqm: 74, size: '74 м²', service: 'rent', lat: near.lat, lon: near.lon },
  { eb: 76, id: 76, location: 'Центар', address: 'УЛ. ДРУГА 7', price: 200, bedrooms: 1, sqm: 24, size: '24 м²', service: 'rent', studio: true, lat: near.lat, lon: near.lon },
];

function makeHandler(chatId: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new FailingLlm();
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, properties),
    responder: new Responder(llm, cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  // THE CAPTURE'S EXACT STATE (read back from data/tui.db sessions).
  session.state = 'presentation';
  session.slots.house = false;
  session.slots.flat = true;
  session.slots.streetAnchor = STREET;
  session.slots.streetAnchors = [STREET];
  session.slots.service = 'rent';
  session.slots.bedrooms = 3;
  session.slots.garsonjera = true;
  session.slots.budget = '300';
  session.slots.presentedIds = [76];
  session.slots.currentBatch = [76];
  session.slots.pendingOffer = { kind: 'show', eb: 95 };
  session.slots.poiAnchor = STREET;
  session.slots.pairNearMiss = { name: STREET, eb: 95, d: 40, noun: 'трисобен стан' };
  session.slots.pairNearMissSaid = true;
  sessions.set(session);
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId };
}

test('the mixed-types interleave accepts an EMPTY side (the crash behind the outage)', () => {
  // The [08:30] turn: the regular pass had rows, the studio pass had none, and
  // `interleaveMixedPairs` read `.sqm` off `undefined` — the turn threw and the
  // outage line was served. An empty side is the surviving pool, never a crash.
  const row = { eb: 95, id: 95, location: 'Центар', price: 280, bedrooms: 3, sqm: 74, size: '74 м²', service: 'rent' } as Property;
  assert.deepEqual(interleaveMixedPairs([row], []).map(p => p.eb), [95]);
  assert.deepEqual(interleaveMixedPairs([], [row]).map(p => p.eb), [95]);
  assert.deepEqual(interleaveMixedPairs([], []), []);
});

test('the captured «ПОКАЖИ» serves the promised flat, never the outage line (the [08:30] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler('show-promised-0830');

  const reply = await say(SHOW);
  const after = sessions.get(chatId)!;
  // NEVER THE OUTAGE — the row was on the table the whole time.
  assert.doesNotMatch(reply, /техничка потешкотија|обидете се повторно/iu,
    `the promised row is in the feed; an outage sentence is false: ${reply}`);
  // THE PROMISED ROW, NAMED AS THE NEAR-MISS IT IS.
  assert.match(reply, /Евидентен број 95/u, `the promised EB is served: ${reply}`);
  assert.match(reply, /не одговара на сите Ваши критериуми/iu,
    `the card is introduced as the near-miss, never as a match: ${reply}`);
  assert.match(reply, /на 40 m од Булевар Партизански Одреди/u,
    `the measured distance and the street the promise used are repeated: ${reply}`);
  // THE PROMISE IS SPENT: a second «ПОКАЖИ» is a new turn, not the same offer.
  assert.equal(after.slots.pendingOffer, undefined, 'the one-turn promise is cashed once');
  // The served card is the batch on the table, so the focus lanes answer for it.
  assert.ok((after.slots.presentedIds ?? []).includes(95), 'the shown flat is on the table');
  assert.ok((after.slots.currentBatch ?? []).includes(95), 'the shown flat is the live batch');
});
