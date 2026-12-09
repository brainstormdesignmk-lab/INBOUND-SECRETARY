/**
 * A STREET NAMED BESIDE A PLACE IS STILL A SEARCH GEOGRAPHY (the [14:40] and
 * [15:13] captures).
 *
 * «САКАМ ДА КУПАМ СТАНЧЕ НА РУЗВЕЛТОВА ИЛИ КАЈ БУЊАКОВЕЦ ПАЗАРЧЕТО» and
 * «САКАМ ДА КУПАМ СТАН КАЈ РУЗВЕЛТОВА ИЛИ ЛЕПТОКАРИЈА» were answered entirely
 * from the LANDMARK: the street hook ran only when the message named no place
 * (`wishPlaces.length === 0`), so Рузвелтова never reached the area, the pair or
 * the pool. The flat ON Рузвелтова (feed area Центар) could not enter a
 * Лептокарија (Карпош III) hunt at all, and the price answer priced only the
 * market's ring.
 *
 * The contract pinned here:
 *   • every naming records the canonical street (`slots.streetAnchor`) — the
 *     exact street is never echoed back;
 *   • the street's OWN feed stock files the area (Рузвелтова rows are Центар);
 *     the strict consensus stays the first evidence, and a split street falls
 *     back to this filing, never to a centroid guess;
 *   • beside a place, that area becomes the SECOND geography
 *     (`slots.areaAlternative`), which the pair queue already serves;
 *   • rows whose ADDRESS is the street are unioned into the pool regardless of
 *     the place's area lock.
 *
 * The [22:48] capture adds two precision rules: a street named MID-SENTENCE
 * («STANCE NA RUZVELTOVA ILI KAJ BEVERLI HILS») is read from a place
 * preposition, and a name the map tags as a suburb (Влае/Козле) stays an area.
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
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

// EB 66 is ON Рузвелтова but the feed files it under Центар; EB 54 is by ТЦ
// Лептокарија in Карпош III; EB 70 is noise in another district.
const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', address: 'Ул. Рузвелтова 20', price: 137000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy', lat: 42.0000, lon: 21.4140 },
  { eb: 54, id: 54, location: 'Карпош III', address: 'Ул. Роберт Кох 3', price: 69500, bedrooms: 2, sqm: 35, size: '35 м²', service: 'buy', lat: 42.0062, lon: 21.4000 },
  // District mates 1,5–2,5 km OFF the street: they skew a Центар centroid
  // towards themselves, but they are not answers to «Рузвелтова».
  // EB 64 is deliberately LOWER than the street's EB 66: on an area-centroid
  // draw (or an EB tie-break) it would win the leg, while the street ring
  // excludes it — that is what makes this test prove the ring.
  { eb: 64, id: 64, location: 'Центар', address: 'Ул. Мирче Оровчанец 86', price: 150000, bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', lat: 42.0080, lon: 21.4140 },
  { eb: 79, id: 79, location: 'Центар', address: 'Ул. Црвена Вода 5', price: 160000, bedrooms: 2, sqm: 58, size: '58 м²', service: 'buy', lat: 42.0120, lon: 21.4140 },
  { eb: 70, id: 70, location: 'Аеродром', address: 'Ул. Јане Сандански 35', price: 120000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy', lat: 41.9882, lon: 21.4665 },
];

function makeHandler(rows: Property[], id: string) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', id, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId: id };
}

const hasMap = map.available;

test('a street beside a landmark is recorded and gives the search its second geography', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-beside-place');
  const reply = await say('САКАМ ДА КУПАМ СТАН КАЈ РУЗВЕЛТОВА ИЛИ ЛЕПТОКАРИЈА');
  const s = sessions.get(chatId)!;
  assert.match(s.slots.streetAnchor ?? '', /Рузвелт/u,
    `the named street is on file even beside a landmark: ${JSON.stringify(s.slots)}`);
  // Рузвелтова straddles Тафталиџе/Карпош 1 (no consensus); its own stock files
  // it under Центар, and that is the second geography beside Лептокарија.
  assert.equal(s.slots.areaAlternative, 'Центар',
    `the street's own filing is the second geography: ${JSON.stringify(s.slots)}`);
  assert.doesNotMatch(reply, /Рузвелтова/iu,
    `the exact street is never echoed: ${reply}`);
  assert.match(reply, /спални|буџет|цена|износ/iu,
    `the funnel moves on to the missing criteria, not the area: ${reply}`);
});

// THE [22:48] CAPTURE'S OWN ROWS: the flat beside Beverly Hills (the place the
// message names), the flat ON Ruzveltova (the street named BEFORE the «или»),
// and a Vodno row far from both — the one the broken fallback described.
const CAPTURE_ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Капиштец', address: 'Ул. Беверли Хилс 8', price: 185000, bedrooms: 2, sqm: 82, size: '82 м²', service: 'buy', lat: 41.9938, lon: 21.4162 },
  { eb: 66, id: 66, location: 'Центар', address: 'Ул. Рузвелтова 20', price: 137000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy', lat: 41.9991, lon: 21.4131 },
  { eb: 51, id: 51, location: 'Водно', address: 'Ул. Кочо Рацин 5', price: 99000, bedrooms: 2, sqm: 71, size: '71 м²', service: 'buy', lat: 41.9650, lon: 21.4000 },
];

test('the street named BEFORE the «или» is still a geography (the [22:48] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(CAPTURE_ROWS, 'street-before-or');
  const first = await say('SAKAM DA KUPAM STANCE NA RUZVELTOVA ILI KAJ BEVERLI HILS');
  const s = sessions.get(chatId)!;
  // THE STREET IS MID-SENTENCE, not the clause tail: the window builder only
  // read the trailing words, so «BEVERLI HILS» was the only candidate and
  // Ruzveltova vanished from a sentence that named it as plainly as «КАЈ
  // РУЗВЕЛТОВА» does.
  assert.match(s.slots.streetAnchor ?? '', /Рузвелт/u,
    `a street named before the «или» is on file: ${JSON.stringify(s.slots)}`);
  assert.ok(s.slots.streetArea,
    `the street's own filing is read: ${JSON.stringify(s.slots)}`);
  assert.equal(s.slots.areaAlternative, s.slots.streetArea,
    `the street is the second geography beside the place: ${JSON.stringify(s.slots)}`);
  // The funnel still asks for the missing criteria (bedrooms, price).
  assert.match(first, /спални|буџет|цена|износ/iu, `the funnel moves on: ${first}`);

  await say('EDNA ILI DVE SPALNI');
  const reply = await say('DO 2600E ZA M2');
  const after = sessions.get(chatId)!;
  assert.ok((after.slots.presentedIds ?? []).includes(66) || reply.includes('Евидентен број 66'),
    `the flat ON Ruzveltova is served beside the Beverly Hills one: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 51(?!\d)/u,
    `a Vodno row 4 km away does not answer the pair: ${reply}`);
});

test('a quarter the map also holds as a street stays the AREA', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-quarter-name');
  // «Влае», «Козле» and «Ѓорче Петров» are neighbourhoods AND address keys.
  // The wider street reader must not narrow a hunt for the neighbourhood to
  // the address rows of the one street that shares its name.
  await say('SAKAM DA KUPAM STAN NA VLAE');
  const s = sessions.get(chatId)!;
  assert.equal(s.slots.streetAnchor, undefined,
    `a quarter is not a street anchor: ${JSON.stringify(s.slots)}`);
});

test('the street\'s own flat enters the pool despite the place area lock', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const { say, sessions, chatId } = makeHandler(ROWS, 'street-beside-place-serve');
  await say('САКАМ ДА КУПАМ СТАН КАЈ РУЗВЕЛТОВА ИЛИ ЛЕПТОКАРИЈА');
  // Rooms convention: «една спална» = a 2-room flat (living room + bedroom).
  await say('ЕДНА СПАЛНА');
  const reply = await say('DO 200000');
  const s = sessions.get(chatId)!;
  assert.ok((s.slots.presentedIds ?? []).includes(66) || reply.includes('Евидентен број 66'),
    `the flat ON the named street is served, not only the mall's quarter: ${reply}`);
  // THE RING, NOT THE DISTRICT: 78/79 share the feed area with the street but
  // stand 1,5–2,5 km off it (and nearer the area centroid), so they may not fill
  // the street's leg of the pair.
  assert.doesNotMatch(reply, /Евидентен број (?:64|79)(?!\d)/u,
    `a district mate off the street never answers the street leg: ${reply}`);
  // …and no false distance to the area centroid is claimed for the street card.
  assert.doesNotMatch(reply, /\d[.,]\d km од Центар/u,
    `the street leg states no area-centroid distance: ${reply}`);
});
