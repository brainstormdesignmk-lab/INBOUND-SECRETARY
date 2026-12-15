/**
 * THE [13:34] CAPTURE — THE STREET HAS A 200 m BAND, NOT A 1 km RING.
 *
 *   КЛИЕНТ: «на Ленинова или Рузвелтова»
 *   ЛИНА:  «Еве по една опција на Рузвелтова и на Ленинова:
 *           … EB 66 … Се наоѓа на 970 m од Ленинова.»
 *
 * TWO defects in one card:
 *  1. A flat by Рузвелтова was served under Ленинова although the client named
 *     BOTH streets. A property belongs to the CLOSEST named street (60 m from
 *     Ленинова / 105 m from Рузвелтова = Ленинова takes it), never to whichever
 *     leg still needed a card.
 *  2. The street band was the landmark ring (1 km). «На Ленинова» means stock
 *     at the street: 200 m. Beyond that the serve ASKS «дали би Ви одговарало
 *     нешто подалеку од <street>?» and only a yes measures to 500 m.
 *
 * The rows are at real map points: EB 91 stands 300 m from Ленинова (inside the
 * widen, outside the band), EB 92 stands 80 m from Рузвелтова, EB 93 stands
 * 600 m from Ленинова (outside even the widen).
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
const hasMap = map.available;
const LEN = 'Ленинова';
const RUZ = 'Рузвелтова';
const lenPoint = hasMap ? map.geocodeAddress(LEN) : undefined;
const ruzPoint = hasMap ? map.geocodeAddress(RUZ) : undefined;

/** A point `north` metres from a map point (a row beside the street line). */
const near = (p: { lat: number; lon: number }, northM: number, eastM = 0): { lat: number; lon: number } => ({
  lat: p.lat + northM / 111132,
  lon: p.lon + eastM / (111132 * Math.cos(p.lat * Math.PI / 180)),
});

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private props: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.props; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.props.find(p => p.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.props.find(p => p.id === id); }
  get healthy(): boolean { return true; }
}

function makeHandler(id: string, rows: Property[]) {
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map }),
  });
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', id, m);
    return sent.join('\n');
  };
  return { handler, say, sessions, chatId: id };
}

const ebIn = (text: string, eb: number): boolean =>
  new RegExp(`Евидентен број ${eb}(?!\\\\d)`, 'u').test(text);

const base = (eb: number, id: number, at: { lat: number; lon: number }, extra: Partial<Property> = {}): Property => ({
  eb, id, location: 'Центар', address: `УЛ. ТЕСТ ${eb}`, price: 99000,
  bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', ...at, ...extra,
});

test('two named streets: the CLOSEST street owns the row (60 m / 105 m)', () => {
  // A synthetic pair 100 m apart — the owner's own example. The row is 60 m
  // from A and 105 m from B: A takes it, and B may never ride the card.
  const lat = 41.99, lon = 21.42;
  const east = (m: number) => lon + m / (111132 * Math.cos(lat * Math.PI / 180));
  const A = { name: 'Тест Прва', lat, lon, street: 'Тест Прва' };
  const B = { name: 'Тест Втора', lat, lon: east(100), street: 'Тест Втора' };
  // 60 m from A at 77.6° from the A→B line (60² + 100² − 105² = 2·60·100·cos).
  const row = base(91, 91, { lat: lat + 58.6 / 111132, lon: east(12.9) });
  const { handler } = makeHandler('closest-street', [row]);
  const slots = freshSession('test', 'closest-street').slots;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const queue = (handler as any).placePairQueue([row], [A, B], slots) as number[];

  assert.deepEqual(queue, [row.id], 'the row is served once, under one street');
  assert.equal(slots.pairStreetOf?.[String(row.id)]?.street, A.name,
    `the closest named street owns the row: ${JSON.stringify(slots.pairStreetOf)}`);
  const alsoNear = slots.pairAlsoNearOf?.[String(row.id)] ?? [];
  assert.equal(alsoNear.some(a => a.name === B.name), false,
    `the other street is NOT «also near»: ${JSON.stringify(alsoNear)}`);
});

test('the [13:34] capture: 200 m band, the widen question, 500 m on yes', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  if (!lenPoint || !ruzPoint) { t.skip('the map has no Ленинова/Рузвелтова rows'); return; }
  const rows: Property[] = [
    base(91, 91, near(lenPoint, 300)),
    base(92, 92, near(ruzPoint, 80)),
    base(93, 93, near(lenPoint, 600)),
  ];
  const { say, sessions, chatId } = makeHandler('capture-1334', rows);

  const first = await say('SAKAM DA KUPAM DVOSOBEN STAN NA LENINOVA ILI RUZVELTOVA DO 180000');
  let s = sessions.get(chatId)!;
  assert.equal(ebIn(first, 92), true, `the Рузвелтова flat is at its street: ${first}`);
  // THE BAND NAMES ITS MEASURED ROW (the [21:25] contract): EB 91 is in the
  // widen question as the near-miss, but it is not SERVED as a card on the
  // street before the widen.
  assert.doesNotMatch(first, /Станот под Евидентен број 91/u,
    `a flat 300 m from Ленинова is not «на Ленинова»: ${first} / ask=${JSON.stringify(s.slots.streetBandAsk)}`);
  assert.equal(ebIn(first, 93), false, `a flat 600 m away is not the street's: ${first}`);
  // The card never measures from the OTHER street's pin (the 970 m defect).
  assert.doesNotMatch(first, /\d+\s*m\s+од\s+Ленинова/u,
    `no card claims a distance from Ленинова before the widen: ${first}`);
  // The band doubles as the question, and the widen is not silently taken.
  assert.match(first, /Дали би Ви одговарало нешто подалеку од Ленинова/u,
    `the street band question is asked: ${first}`);
  // …AND IT IS THE LAST SENTENCE: a visit closer after it would make a bare
  // «ДА» ambiguous, and the handler reads that «ДА» as the widen.
  assert.match(first.trimEnd(), /Дали би Ви одговарало нешто подалеку од Ленинова\?$/u,
    `the band question ends the turn: ${first}`);
  assert.equal(s.slots.streetWidenScope, undefined, `nothing was widened without a yes: ${first}`);
  assert.ok((s.slots.streetBandAsk ?? []).some(a => a.street === LEN),
    `the pending answer is about Ленинова: ${JSON.stringify(s.slots.streetBandAsk)}`);

  const yes = await say('DA');
  s = sessions.get(chatId)!;
  assert.deepEqual(s.slots.streetWidenScope, [LEN],
    `the yes moves Ленинова to the 500 m band: ${yes}`);
  assert.equal(ebIn(yes, 91), true, `the 300 m flat is served after the yes: ${yes}`);
  assert.equal(ebIn(yes, 93), false, `500 m is the cap, not a new 1 km ring: ${yes}`);
  // The widened card states its own LINE distance from the street.
  assert.match(yes, /\d{2,3}\s*m\s+од\s+Ленинова/u,
    `the widened card measures from Ленинова's line: ${yes}`);
  const m = Number(/(\d{2,3})\s*m\s+од\s+Ленинова/u.exec(yes)?.[1]);
  assert.ok(m > 200 && m <= 500, `the stated distance is inside the widened band: ${m}`);
});
