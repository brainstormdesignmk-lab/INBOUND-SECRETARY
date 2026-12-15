/**
 * THE OWNER'S LANDMARK RULE (the field example: «NEAR KAPITOL — AERODROM IS
 * NASELBA IN QUESTION. BEVERLI HILS — KAPISTEC. IF THERE ARE MULTIPLE SHE
 * SERVES A PAIR»).
 *
 * NEAR means until 1 km of the named place: a flat 2 km away is NOT near the
 * landmark, so it may never be served as if it were. But it must not be
 * WITHHELD either. When nothing in the criteria sits inside the ring and the
 * anchor's own naselba still has stock farther out, the turn says both facts —
 * «немам недвижност во непосредна близина на X — најблиску што имам е на
 * 2,0 km» — and then PROPOSES those rows, every card carrying its own measured
 * distance to the landmark. Two or more ride as the usual pair.
 *
 * Before the fix the turn stopped at the binary question («Сакате ли да Ви
 * покажам нешто подалеку во истата населба…?») and served no card at all, so a
 * client who asked for «нешто кај Капитол» never saw the two Аеродром flats
 * that were his criteria to the letter — he had to guess that «да» would show
 * them. Only when the anchor's naselba has NOTHING is the question the honest
 * answer.
 *
 * Fed facts: ТЦ Капитол is pinned at 41.98612,21.46673 (map); the feed files
 * that quarter as «Аеродром». The rows below are placed by real distance:
 *   82 — 2,0 km, 2 rooms, 77 m², 143.000 (Аеродром);
 *   66 — 2,5 km, 2 rooms, 79 m², 137.000 (Аеродром);
 *   99 — 900 m, Аеродром, but a RENT row: it sets the feed's naselba for the
 *        anchor (areaAtPlace reads every row, not only the matching pool)
 *        without ever joining a buy search;
 *   70 — 5,7 km, Карпош: another naselba, never part of the proposal.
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
import { EnrichmentStore } from '../src/store/enrichment';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const KAPITOL = { lat: 41.9861228, lon: 21.466733 };
/** A point `m` metres straight SOUTH of the mall's pin (1° lat ≈ 111,32 km). */
const south = (m: number) => ({ lat: KAPITOL.lat - m / 111320, lon: KAPITOL.lon });

const areaRow: Property = {
  eb: 99, id: 99, location: 'Аеродром', address: 'Јане Сандански', price: 400,
  bedrooms: 5, sqm: 140, size: '140 м²', service: 'rent', ...south(900),
};

const pairRows: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', address: 'Крсте Мисирков', price: 143000, bedrooms: 2, service: 'buy', sqm: 77, size: '77 м²', ...south(2000) },
  { eb: 66, id: 66, location: 'Аеродром', address: 'Рузвелтова 51', price: 137000, bedrooms: 2, service: 'buy', sqm: 79, size: '79 м²', ...south(2500) },
];

const otherAreaRow: Property = {
  eb: 70, id: 70, location: 'Карпош', address: 'Лептокарија', price: 96000,
  bedrooms: 2, service: 'buy', sqm: 62, size: '62 м²', ...south(5700),
};

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> {
    return this.rows.find(r => r.eb === eb || r.id === eb);
  }
  get healthy(): boolean { return true; }
}

function makeHandler(id: string, rows: Property[]) {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
    enrichment: new EnrichmentStore(db),
  });
  return { handler, sessions, sent, chatId: id };
}

const ASK = 'SAKAM DVOSOBEN STAN DO 2000 EVRA ZA KVADRAT KAJ KAPITOL';

test('[landmark ring] two flats ~2 km away in the anchor naselba ride as a pair, with their distances', async () => {
  const { handler, sessions, sent, chatId } = makeHandler('ring-pair', [areaRow, ...pairRows, otherAreaRow]);
  await handler.handle('test', chatId, ASK);
  const answer = sent[sent.length - 1] ?? '';
  // The two FACTS first: no stock inside the ring, and the measured distance of
  // the nearest one. Without them the cards below would read as «близу до».
  assert.match(answer, /немам[^\n]*непосредна близина на Трговски центар Капитол/u,
    `the turn names the place it has nothing near: ${answer}`);
  assert.match(answer, /најблиску[^\n]*2,0 km/u,
    `the nearest flat's measured distance is stated: ${answer}`);
  // …then the proposal itself: the pair, each card measured from the landmark.
  assert.match(answer, /Евидентен број 82[\s\S]*Евидентен број 66|Евидентен број 66[\s\S]*Евидентен број 82/u,
    `both same-naselba flats are served: ${answer}`);
  assert.match(answer, /82[\s\S]*2,0 km/u, `card 82 carries its distance: ${answer}`);
  assert.match(answer, /66[\s\S]*2,5 km/u, `card 66 carries its distance: ${answer}`);
  // The old stop-at-the-question turn served nothing; it must be gone here.
  assert.doesNotMatch(answer, /покажам нешто подалеку/iu,
    `stock that answers the ask is proposed, not withheld behind a question: ${answer}`);
  const slots = sessions.get(chatId)!.slots;
  assert.deepEqual([...(slots.presentedIds ?? [])].sort((a, b) => a - b), [66, 82],
    'the served pair is recorded (so the next turn cannot re-serve it)');
  assert.equal(slots.poiAutoArea, 'Аеродром', 'the proposal is held inside the anchor naselba');
});

test('[landmark ring] a single flat 2 km away in the anchor naselba is proposed alone', async () => {
  const { handler, sent, chatId } = makeHandler('ring-single', [areaRow, pairRows[0], otherAreaRow]);
  await handler.handle('test', chatId, ASK);
  const answer = sent[sent.length - 1] ?? '';
  assert.match(answer, /немам[^\n]*непосредна близина на Трговски центар Капитол/u, answer);
  assert.match(answer, /Евидентен број 82/u, `the one same-naselba flat is served: ${answer}`);
  assert.match(answer, /2,0 km/u, `with its distance: ${answer}`);
  // Another naselba 5,7 km away is NOT part of an «истата населба» proposal.
  assert.doesNotMatch(answer, /Евидентен број 70/u, `another naselba is not smuggled in: ${answer}`);
});

test('[landmark ring] with nothing in the anchor naselba either, the binary question stands', async () => {
  const { handler, sent, chatId } = makeHandler('ring-ask', [otherAreaRow]);
  await handler.handle('test', chatId, ASK);
  const answer = sent[sent.length - 1] ?? '';
  assert.match(answer, /немам[^\n]*непосредна близина на Трговски центар Капитол/u, answer);
  assert.match(answer, /подалеку во истата населба|друга населба/u,
    `the client is asked which way to widen: ${answer}`);
  // THE WIDEN QUESTION NAMES ITS MEASURED ROW (the [21:25] contract): the
  // nearest EB appears in the sentence, but no card is served from another
  // area.
  assert.doesNotMatch(answer, /Станот под Евидентен број/u,
    `no card is served when nothing near or in the naselba exists: ${answer}`);
});
