/**
 * THE [12:24] CAPTURE — THE FLAT THE BAND MEASURED IS NAMED BY ITS DISTANCE.
 *
 *   ЛИНА:  «Еве ја најблиската опција на Рузвелтова: Околу Ленинова во
 *           моментов немам ништо во 200 m, а најблиску што имам е на 490 m.»
 *   КЛИЕНТ: «КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА»
 *   ЛИНА:  «490 не се појавува во моменталната листа …»
 *
 * TWO defects in one turn:
 *  1. The street-band ask kept only the DISTANCE and the street, never the row
 *     it was measured on. The sentence pointed at a flat; the next question
 *     about it had nothing to name. (The ring's `pairNearMiss` keeps `{name,
 *     eb, d}` — the band ask must keep its row the same way, at BOTH write
 *     sites: the pair/category queue and the single-street arm.)
 *  2. `ebNumbersInText` read «490М» as Евидентен број 490, so the mention lane
 *     looked for a listing 490 in the feed and answered not-found. A number
 *     that carries a distance unit is a MEASUREMENT, never a listing.
 *
 * The fixture is the capture's own shape: Ленинова has in-criteria stock only
 * at 490 m from its line (outside the 200 m band, inside the 500 m widen), and
 * Рузвелтова carries a flat 80 m from its line. EB 66 is the 490 m row.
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
import { ebNumbersInText } from '../src/llm/ebNumber';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const LEN = 'Ленинова';
const RUZ = 'Рузвелтова';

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
  return { say, sessions, chatId: id };
}

/** A point about `metres` from the street's ADDRESS LINE, farthest from the
 *  `avoid` street so the closest-street rule files it under `street`. */
function pointAtStreetDistance(
  street: string,
  near: { lat: number; lon: number },
  metres: number,
  avoid?: string,
): { lat: number; lon: number } | undefined {
  const rows = hasMap ? map.addressRowsForStreet(street) : [];
  if (!rows.length) return undefined;
  const d2 = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number =>
    (a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2;
  const base = rows.reduce((best, r) => (d2(r, near) < d2(best, near) ? r : best));
  let best: { lat: number; lon: number; other: number } | undefined;
  for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
    for (const off of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      const r = metres + off;
      const rad = (deg * Math.PI) / 180;
      const cand = {
        lat: base.lat + (r * Math.cos(rad)) / 111132,
        lon: base.lon + (r * Math.sin(rad)) / (111132 * Math.cos((base.lat * Math.PI) / 180)),
      };
      const d = map.streetDistanceM(street, cand.lat, cand.lon);
      // The stored distance is rounded to 10 m AND must stay inside the 500 m
      // widen: 500,3 m is already outside it (the first run of this fixture
      // landed there and the band ask never fired).
      if (d == null || Math.round(d / 10) * 10 !== metres) continue;
      const other = avoid ? (map.streetDistanceM(avoid, cand.lat, cand.lon) ?? 0) : 0;
      if (!best || other > best.other) best = { ...cand, other };
    }
  }
  return best ? { lat: best.lat, lon: best.lon } : undefined;
}

const base = (eb: number, at: { lat: number; lon: number }, extra: Partial<Property> = {}): Property => ({
  eb, id: eb, location: 'Центар', address: `УЛ. ТЕСТ ${eb}`, price: 99000,
  bedrooms: 2, sqm: 55, size: '55 м²', service: 'buy', ...at, ...extra,
});

const ebIn = (text: string, eb: number): boolean =>
  new RegExp(`Евидентен број ${eb}(?!\\\\d)`, 'u').test(text);

test('a number with a distance unit is a measurement, never an Евидентен број', () => {
  for (const m of [
    'КОЈ ТИ Е ТОЈ НА 490М ОД ЛЕНИНОВА',
    'кој е тој на 490 м од Ленинова',
    'KOJ E TOJ NA 490 M OD LENINOVA',
    'а тој на 1,4 km?',
    'ДО 2КМ ОД ЛЕНИНОВА',
  ]) {
    assert.deepEqual(ebNumbersInText(m), [], `the distance figure is not a listing: ${m}`);
  }
  // …and a listing typed BESIDE a distance still binds: only the figure that
  // carries the unit is refused.
  assert.deepEqual(ebNumbersInText('EB 66 Е НА 490 М ОД ЛЕНИНОВА'), [66]);
});

test('the [12:24] capture: «КОЈ ТИ Е ТОЈ НА 490М» names EB 66, not a missing EB 490', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const lenPoint = map.geocodeAddress(LEN);
  const ruzPoint = map.geocodeAddress(RUZ);
  if (!lenPoint || !ruzPoint) { t.skip('the map has no Ленинова/Рузвелтова rows'); return; }
  const at66 = pointAtStreetDistance(LEN, lenPoint, 490, RUZ);
  const at92 = pointAtStreetDistance(RUZ, ruzPoint, 80, LEN);
  if (!at66 || !at92) { t.skip('the map cannot place the fixtures at these distances'); return; }
  const rows: Property[] = [
    base(66, at66, { price: 137000 }),
    base(92, at92, { price: 128000 }),
  ];
  const { say, sessions, chatId } = makeHandler('capture-1224', rows);

  const first = await say('SAKAM DA KUPAM DVOSOBEN STAN NA LENINOVA ILI RUZVELTOVA DO 180000');
  let s = sessions.get(chatId)!;
  // The turn serves the flat at its own street and ASKS about Ленинова.
  assert.equal(ebIn(first, 92), true, `Рузвелтова's own flat is served: ${first}`);
  // THE BAND'S SENTENCE NAMES THE FLAT (the [21:25] contract): the 490 m row
  // is the near-miss the sentence measures, so its EB IS in the copy. What the
  // assertion keeps is the original intent: it is not SERVED as a street card.
  assert.doesNotMatch(first, /Станот под Евидентен број 66/u,
    `a flat 490 m from Ленинова is not served as «на Ленинова»: ${first}`);
  assert.match(first.trimEnd(), /Дали би Ви одговарало нешто подалеку од Ленинова\?$/u,
    `the band question ends the turn: ${first}`);
  // THE ROW THE DISTANCE BELONGS TO IS KEPT WITH THE ASK.
  const ask = (s.slots.streetBandAsk ?? []).find(a => a.street === LEN);
  assert.ok(ask, `the pending answer is about Ленинова: ${JSON.stringify(s.slots.streetBandAsk)}`);
  assert.equal(ask!.eb, 66,
    `the band ask keeps the measured row: ${JSON.stringify(s.slots.streetBandAsk)}`);
  assert.ok(ask!.d >= 480 && ask!.d <= 500, `the stated distance is ~490 m: ${ask!.d}`);
  const said = Number(/а најблиску што имам е (?:Евидентен број \d+ )?на (\d+)\s*m/u.exec(first)?.[1]);
  assert.equal(said, ask!.d, `the sentence states the ask's own distance: ${first}`);

  // THE FOLLOW-UP NAMES THAT ROW — the distance is not an EB.
  const answer = await say(`КОЈ ТИ Е ТОЈ НА ${said}М ОД ЛЕНИНОВА`);
  s = sessions.get(chatId)!;
  assert.match(answer, /Евидентен број 66/u,
    `the row the band measured is named: ${answer}`);
  assert.doesNotMatch(answer, /не се појавува|немам објавено недвижност/iu,
    `the measured row is not denied or called missing: ${answer}`);
  assert.match(answer, /Тоа е недвижноста на \d{3} метри од Ленинова/u,
    `the answer repeats the measured distance and the street: ${answer}`);
  assert.equal(s.slots.propertyId, 66, 'the named row is the flat under discussion');
  assert.deepEqual(s.slots.describedEbs, [66], 'and the described table');
  // THE WIDEN QUESTION STAYS OPEN: naming the flat is not a yes/no to it.
  assert.ok((s.slots.streetBandAsk ?? []).some(a => a.street === LEN),
    `the band question survives the identity ask: ${JSON.stringify(s.slots.streetBandAsk)}`);
});
