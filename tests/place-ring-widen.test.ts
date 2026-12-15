/**
 * NEAR IS ONE KILOMETRE — AND BEYOND IT THE FUNNEL ASKS (the owner's [23:29]
 * rule, stated for every type and both markets):
 *
 *   «NEAR means until 1 km from the mentioned landmark / a property distant
 *    1.5 km is not near the landmark. If they are exhausted she may ask to
 *    serve something more distant in the same naselba or change the naselba
 *    to some other. WAIT for the pick, then serve a pair again.»
 *
 * What the capture did instead: three turns in a row served far pairs under a
 * disclaimer («немам во непосредна близина … Еве ги најблиските опции во
 * Центар:»), measured from a school the client had never named («Драга
 * Стојановска»), and «DRUGI» re-served them. The client never got to choose.
 *
 * The contract pinned here:
 *   • nothing in the criteria inside 1 km → the turn NAMES the place, states the
 *     MEASURED distance and asks the ONE binary question — farther in THIS
 *     naselba, or ANOTHER one — with NO cards;
 *   • a card beyond 1 km never rides an anchored pair, even when a near card
 *     leads the same batch (the [23:38] pair at 250 m + 1.8 km);
 *   • the client's pick steers the next pair: «подалеку во истата населба»
 *     keeps the area lock; «друга населба» drops it and serves elsewhere;
 *   • a bare «DRUGI» while the question is open is NOT a pick — it re-asks,
 *     because serving would be the far pair the ring just refused.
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

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; }
}

// Градежен Факултет sits at 42.00013, 21.41868 (the map's own row); the anchor
// derives «Центар» from it, so the pool is area-locked to Центар.
const NEAR: Property = {
  eb: 901, id: 901, location: 'Центар', price: 95000, bedrooms: 3, sqm: 55, size: '55 м²',
  service: 'buy', lat: 42.0015, lon: 21.4210,
};
// ≈1.8 km east, still filed in Центар — the "farther in the SAME naselba" stock.
const FAR_SAME_AREA: Property = {
  eb: 902, id: 902, location: 'Центар', price: 99000, bedrooms: 3, sqm: 60, size: '60 м²',
  service: 'buy', lat: 42.0001, lon: 21.4407,
};
// ≈3.2 km east, Аеродром — the "another naselba" stock, outside the area lock.
const FAR_OTHER_AREA: Property = {
  eb: 903, id: 903, location: 'Аеродром', price: 98000, bedrooms: 3, sqm: 58, size: '58 м²',
  service: 'buy', lat: 42.0001, lon: 21.4567,
};

// EB 78's shape in the [06:58] field capture: filed under КАПИШТЕЦ while the
// anchor derives «Центар», and ~80 m north of the school. The locked pool never
// saw it, so the client was told nothing stood within 1 km of a flat 80 m away —
// then recalled it by number and got it described.
const HIDDEN_NEAR: Property = {
  eb: 904, id: 904, location: 'Капиштец', price: 95000, bedrooms: 3, sqm: 58, size: '58 м²',
  service: 'buy', lat: 42.00085, lon: 21.41868,
};

// A rent row 300 m from the school: it never rides the buy search, but it is
// what tells the map which naselba the place sits in (areaAtPlace reads the
// feed's own rows around the pin), so the area lock the widen works against
// exists exactly as it does in production.
const AREA_ANCHOR_ROW: Property = {
  eb: 900, id: 900, location: 'Центар', price: 300, bedrooms: 3, sqm: 50, size: '50 м²',
  service: 'rent', lat: 42.0010, lon: 21.4200,
};

function makeHandler(rows: Property[], id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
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
    await handler.handle('test', id, m);
    return sent[sent.length - 1] ?? '';
  };
  // `handler` is returned for the seam-level assertions (the ring line is a
  // private method; its copy is a contract, and driving a whole turn to reach
  // it would test the router, not the sentence).
  return { say, sessions, chatId: id, handler };
}

/** The intake the [23:27] capture used: a flat, buy, two rooms, up to 120.000. */
async function intake(say: (m: string) => Promise<string>): Promise<string> {
  await say('ZDRAVO SAKAM DA KUPAM STAN KAJ GRADEZEN FAKULTET');
  return say('DVE SPALNI DO 120000');
}

test('nothing inside 1 km but 1,8 km in the SAME naselba: the place, the distance, and the flat', async () => {
  // OWNER'S LANDMARK RULE («NEAR means until 1 km … a property 1.5 km away is
  // NOT near the landmark»): the ring still decides what may be called «близу
  // до X» — but the same-naselba flat beyond it is PROPOSED, not withheld
  // behind a question the client has to guess the answer to.
  const { say, sessions, chatId } = makeHandler([AREA_ANCHOR_ROW, FAR_SAME_AREA, FAR_OTHER_AREA], 'ring-far-same');
  const answer = await intake(say);
  const s = sessions.get(chatId)!;

  assert.equal(s.slots.poiAnchor, 'Градежен Факултет', `the place stays the anchor: ${s.slots.poiAnchor}`);
  assert.equal(s.slots.poiTooFarAsk, undefined, `no question is left hanging: ${answer}`);
  // Both facts first: the place is named, and the distance is MEASURED.
  assert.match(answer, /во непосредна близина на Градежен Факултет/u, `the place is named: ${answer}`);
  assert.match(answer, /најблиску што имам е (?:Евидентен број \d+ )?на [\d.,]+ km/u, `the distance is measured: ${answer}`);
  // Then the proposal itself — the 1,8 km row in that naselba, with its
  // distance on the card, and never the 3,2 km row from Аеродром.
  assert.match(answer, /Евидентен број 902/u, `the same-naselba stock is proposed: ${answer}`);
  assert.match(answer, /902[\s\S]*1,8 km/u, `the card carries its distance: ${answer}`);
  assert.doesNotMatch(answer, /Евидентен број 903/u, `another naselba is not «близу до»: ${answer}`);
  // The offer the sentence ends with is live (the widen arm reads it).
  assert.match(answer, /друга населба/u, `the other-naselba way out is offered: ${answer}`);
  assert.equal(s.slots.poiWidenScope, undefined, 'the proposal is not a widen the client picked');
  assert.equal(s.slots.poiAutoArea, 'Центар', 'the proposal is held inside the anchor naselba');
});

test('nothing inside 1 km and nothing in the anchor naselba either: the binary question, no cards', async () => {
  const { say, sessions, chatId } = makeHandler([AREA_ANCHOR_ROW, FAR_OTHER_AREA], 'ring-ask');
  const answer = await intake(say);
  const s = sessions.get(chatId)!;

  assert.equal(s.slots.poiAnchor, 'Градежен Факултет', `the place stays the anchor: ${s.slots.poiAnchor}`);
  assert.equal(s.slots.poiTooFarAsk, true, `the ring question is open: ${answer}`);
  assert.equal(s.state, 'presentation', `the funnel keeps its state: ${answer}`);
  // The rule is named with its number, so the client knows what "near" meant.
  assert.match(answer, /во непосредна близина на Градежен Факултет/u, `the place is named: ${answer}`);
  assert.match(answer, /\(до 1 km\)/u, `the ring is one kilometre: ${answer}`);
  assert.match(answer, /најблиску што имам е (?:Евидентен број \d+ )?на [\d.,]+ km/u, `the distance is measured: ${answer}`);
  // Both ways out, in one question.
  assert.match(answer, /истата населба/u, `the same-naselba option: ${answer}`);
  assert.match(answer, /друга населба/ui, `the other-naselba option: ${answer}`);
  // Nothing was served as a CARD — the whole point of the ask. The nearest EB
  // is named in the measured sentence (the [21:25] contract), not served.
  assert.doesNotMatch(answer, /Станот под Евидентен број/u,
    `no card rides the ring question: ${answer}`);
});

test('a near flat filed under ANOTHER naselba is measured, never hidden by the area lock', async () => {
  // The area lock is a GUESS made from the landmark's pin; the ring is a
  // MEASUREMENT. A flat 80 m away must not be reported as «nothing within 1 km»
  // because the feed filed it under a neighbouring naselba.
  const { say, sessions, chatId } = makeHandler([AREA_ANCHOR_ROW, HIDDEN_NEAR, FAR_SAME_AREA], 'ring-hidden-near');
  const answer = await intake(say);
  const s = sessions.get(chatId)!;
  assert.ok(!s.slots.poiTooFarAsk, `a flat ~80 m away exists, so no ring ask: ${answer}`);
  assert.doesNotMatch(answer, /немам недвижност во непосредна близина/u,
    `the client is never told a place is empty when he is 80 m from stock: ${answer}`);
  assert.match(answer, /Евидентен број 904/u, `the near flat is served: ${answer}`);
  assert.doesNotMatch(answer, /Евидентен број 902/u,
    `the 1,8 km row stays out of a «близу до» answer: ${answer}`);
});

test('a card beyond 1 km never rides an anchored pair, even behind a near card', async () => {
  const { say, sessions, chatId } = makeHandler([NEAR, FAR_SAME_AREA], 'ring-per-card');
  const answer = await intake(say);
  const s = sessions.get(chatId)!;
  assert.ok(!s.slots.poiTooFarAsk, `near stock exists, so no ask: ${answer}`);
  assert.match(answer, /Евидентен број 901/u, `the near flat is served: ${answer}`);
  assert.doesNotMatch(answer, /Евидентен број 902/u,
    `the 1,8 km flat is NOT "близу до Градежен Факултет": ${answer}`);
});

test('after the proposal drains the naselba, «подалеку во истата населба» never borrows another one', async () => {
  // The proposal already served the 1,8 km Центар row, so the same-naselba
  // widen has nothing left. The old fallback ("honest stock beats a blank
  // turn") then served the Аеродром row UNDER the opener «во истата населба» —
  // a geography claim the card itself contradicts a line later. The honest
  // turn is the drained one.
  const { say, sessions, chatId } = makeHandler([AREA_ANCHOR_ROW, FAR_SAME_AREA, FAR_OTHER_AREA], 'ring-area');
  await intake(say);
  const answer = await say('PODALEKU VO ISTATA NASELBA');
  const s = sessions.get(chatId)!;
  assert.equal(s.slots.poiWidenScope, 'area', `the pick is remembered: ${answer}`);
  assert.equal(s.slots.poiTooFarAsk, undefined, `no ring question is reopened: ${answer}`);
  assert.doesNotMatch(answer, /Евидентен број 903/u,
    `another naselba must not ride «во истата населба»: ${answer}`);
  // Nothing is left there, and the turn says so while keeping the way out.
  assert.match(answer, /немам|исцрпивме|веќе (ги )?(прикажано|погледнавме)|друга населба|друг дел/iu,
    `the drained naselba is stated with a way forward: ${answer}`);
});

test('«друга населба» drops the area lock and serves elsewhere', async () => {
  const { say, sessions, chatId } = makeHandler([AREA_ANCHOR_ROW, FAR_SAME_AREA, FAR_OTHER_AREA], 'ring-city');
  await intake(say);
  const answer = await say('DAJ VO DRUGA NASELBA');
  const s = sessions.get(chatId)!;
  assert.equal(s.slots.poiWidenScope, 'city', `the pick is remembered: ${answer}`);
  assert.equal(s.slots.location, undefined, `the old area lock is released: ${answer}`);
  assert.match(answer, /Евидентен број 903/u, `the other-naselba stock is served: ${answer}`);
  assert.doesNotMatch(answer, /Евидентен број 902/u, `the old naselba is not this answer: ${answer}`);
  assert.match(answer, /во друга населба/ui, `the opener names the widen it used: ${answer}`);
});

test('the ring question names BOTH places the client named', async () => {
  // The capture asked «кај Беверли Хилс ИЛИ ВО АЕРОДРОМ» and heard only the
  // first name back — the second had been consumed as the area lock, so the
  // sentence read as ignoring half the message.
  const { handler, say, sessions, chatId } = makeHandler([AREA_ANCHOR_ROW, FAR_SAME_AREA, FAR_OTHER_AREA], 'ring-two-names');
  await intake(say);
  const s = sessions.get(chatId)!;
  const line = (handler as unknown as { poiWidenAskLine: (x: typeof s) => string }).poiWidenAskLine(s);
  s.slots.poiArea = 'Центар';   // where the anchor's pin sits
  s.slots.location = 'Аеродром'; // the OTHER place he named, held as the area lock
  const both = (handler as unknown as { poiWidenAskLine: (x: typeof s) => string }).poiWidenAskLine(s);
  assert.match(both, /Градежен Факултет/u, `the anchor is named: ${both}`);
  assert.match(both, /или во Аеродром/u, `the second place he named is answered: ${both}`);
  // The anchor's OWN area is where the first place already is — not a second
  // request, and not a second name in the sentence.
  s.slots.location = 'Центар';
  const own = (handler as unknown as { poiWidenAskLine: (x: typeof s) => string }).poiWidenAskLine(s);
  assert.doesNotMatch(own, /или во/u, `his own area is not the second half of a request: ${own}`);
  assert.match(line, /во непосредна близина на/u, `one place keeps the plain sentence: ${line}`);
});

test('a bare «DRUGI» after the proposal is not a widen pick', async () => {
  // «DRUGI» alone names no geography: it may continue the list, but it must
  // not silently choose «друга населба» and re-anchor the search elsewhere.
  const { say, chatId, sessions } = makeHandler([AREA_ANCHOR_ROW, FAR_SAME_AREA, FAR_OTHER_AREA], 'ring-drugo');
  await intake(say);
  const answer = await say('DRUGI');
  assert.doesNotMatch(answer, /Евидентен број/u, `no card is smuggled in: ${answer}`);
  assert.equal(sessions.get(chatId)!.slots.poiWidenScope, undefined, `nothing was picked: ${answer}`);
  assert.match(answer, /населб|дел од градот|поскапо|регион/iu, `the turn still offers a way out: ${answer}`);
});
