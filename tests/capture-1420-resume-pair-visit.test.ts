/**
 * THE [14:20] CAPTURE — A PLURAL VISIT WISH SURVIVES THE TTL GAP, AND THE
 * BRIDGE'S OWN QUESTION IS ANSWERABLE.
 *
 *   [14:20] КЛИЕНТ: «ДВАТА БИ ГИ ПОСЕТИЛ»   (the pair served before the gap)
 *   [14:20] ЛИНА:  «Се враќаме на вашиот избор. Дали организираме посета?»
 *   [14:20] КЛИЕНТ: «ДА»
 *   [14:20] ЛИНА:  «Врз основа на Вашите барања, подготвив неколку избрани
 *                   предлози:» + NEW cards (EB 47, EB 74 …)
 *
 * TWO defects in one chain:
 *  1. The resume bridge swallowed a PLURAL visit wish over the flats already on
 *     the table. The client picked up the visit he had been offered; the bridge
 *     answered with a generic re-anchor, and the wish was lost. (A SINGLE-flat
 *     visit command still bridges — that path is pinned by the [22:18] test and
 *     its «ДА» reaches the fee gate.)
 *  2. The bridge ASKS «Дали организираме посета?» and nothing remembers it, so
 *     the «ДА» was parsed as ordinary presentation traffic and served a NEW
 *     batch. A question the funnel cannot read is a broken promise: the bridge
 *     now arms the visit for the flats on the table, and the agreement
 *     discloses the fee for THEM (500 each — 1.000 for the pair).
 */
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
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(p => p.id === id); }
  get healthy(): boolean { return true; }
}

// The [11:47] Аеродром block: two three-room flats under the 160.000 cap.
const ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', price: 158000, service: 'buy', bedrooms: 3, sqm: 78,
    size: '78 м²', address: 'Христо Узунов', lat: 41.9859, lon: 21.4666, geo_source: 'stored' } as Property,
  { eb: 88, id: 88, location: 'Аеродром', price: 152000, service: 'buy', bedrooms: 3, sqm: 74,
    size: '74 м²', address: 'Јане Сандански', lat: 41.9862, lon: 21.4670, geo_source: 'stored' } as Property,
  { eb: 90, id: 90, location: 'Аеродром', price: 165000, service: 'buy', bedrooms: 3, sqm: 80,
    size: '80 м²', address: 'Реонски', lat: 41.9865, lon: 21.4680, geo_source: 'stored' } as Property,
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
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.join('\n');
  };
  return { say, sessions, chatId };
}

/** Serve the Аеродром pair the capture is about. */
async function servePair(h: ReturnType<typeof makeHandler>): Promise<string> {
  await h.say('САКАМ ДА КУПАМ СТАНЧЕ ВО АЕРОДРОМ КАЈ КАПИТОЛ');
  const pair = await h.say('ТРОСОБЕН МИ ТРЕБА ДО 160 000 ВО ТОЈ РЕОН');
  assert.match(pair, /Евидентен број 82/u, `the pair is served: ${pair}`);
  assert.match(pair, /Евидентен број 88/u, `the pair is served: ${pair}`);
  return pair;
}

const ageOut = (h: ReturnType<typeof makeHandler>): void => {
  const s = h.sessions.get(h.chatId)!;
  s.lastInboundAt = Date.now() - 90 * 60_000;
  s.lastOutboundAt = Date.now() - 90 * 60_000;
  h.sessions.set(s);
};

test('[14:20] «ДВАТА БИ ГИ ПОСЕТИЛ» after the TTL gap is the visit for the pair, not a bridge', async () => {
  const h = makeHandler('capture-1420-bridge');
  await servePair(h);
  ageOut(h);
  const reply = await h.say('ДВАТА БИ ГИ ПОСЕТИЛ');
  const s = h.sessions.get(h.chatId)!;
  assert.doesNotMatch(reply, /Враќаме се на вашиот избор/u,
    `the bridge must not eat a plural visit wish: ${reply}`);
  // The fee for TWO visits, naming both flats — the live-session contract.
  assert.match(reply, /1\.000/u, `the pair total is disclosed: ${reply}`);
  // The subject follows the SERVE order (the pair was served 88, 82); the
  // contract is that it names both flats, not the wording of one run.
  assert.match(reply, /Евидентни броеви (?:82 и 88|88 и 82)/u, `the subject names both flats: ${reply}`);
  assert.deepEqual((s.slots.visitEbs ?? []).slice().sort((a, b) => a - b), [82, 88],
    `the visit set is the pair on the table: ${JSON.stringify(s.slots.visitEbs)}`);
});

test('[14:20] the bridge question «Дали организираме посета?» — «ДА» discloses the fee for the pair', async () => {
  const h = makeHandler('capture-1420-resume-yes');
  const pair = await servePair(h);
  ageOut(h);
  // A neutral turn after the gap gets the bridge — and the bridge asks the
  // visit question, so it must remember that it asked.
  const bridge = await h.say('ZDRAVO');
  assert.match(bridge, /Дали организираме посета/u, `the bridge asks the visit question: ${bridge}`);
  const answer = await h.say('ДА');
  assert.doesNotMatch(answer, /подготвив неколку|издвоив следниве/iu,
    `a yes to the bridge is never a new presentation: ${answer}`);
  assert.match(answer, /500 денари/u, `the fee is disclosed: ${answer}`);
  assert.match(answer, /1\.000/u, `the pair arithmetic is stated: ${answer}`);
  assert.match(answer, /Евидентни броеви (?:82 и 88|88 и 82)/u, `the subject names both flats: ${answer}`);
  // The bridge did not change the cards on the table: the pair is still the pair.
  assert.ok(/Евидентен број 82/u.test(pair) && /Евидентен број 88/u.test(pair));
  const odd = await h.say('КОЛКУ ЧИНИ 82?');
  assert.match(odd, /158\.000|158 000/u, `the pair is still the subject: ${odd}`);
});
