/**
 * THE [21:25] CAPTURE — the reply measured the nearest flat and did not name it:
 *
 *   «Околу Ленинова во моментов немам ништо во 200 m, а најблиску што имам
 *    е на 490 m.»
 *   «КОЈ Е ТОЈ СТАН НА 490 М ОД ЛЕНИНОВА?»
 *
 * The row was remembered (`streetBandAsk`) so the follow-up worked, but the
 * customer-visible reply named only the distance — no Евидентен број. The same
 * gap the [12:26] capture named («490 не се појавува»).
 *
 * THE CONTRACT: a reply that names a distance-based candidate names its EB,
 * and the turn records the served entity (type distance, anchor, metres) so
 * the next reference resolves against the same facts.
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

test('[21:25] the measured candidate is NAMED by its EB, and the entity is recorded', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const lenPoint = map.geocodeAddress(LEN);
  const ruzPoint = map.geocodeAddress(RUZ);
  if (!lenPoint || !ruzPoint) { t.skip('the map has no Ленинова/Рузвелтова rows'); return; }
  const at66 = pointAtStreetDistance(LEN, lenPoint, 490, RUZ);
  const at92 = pointAtStreetDistance(RUZ, ruzPoint, 80, LEN);
  if (!at66 || !at92) { t.skip('the map cannot place the fixtures at these distances'); return; }
  const rows: Property[] = [base(66, at66, { price: 137000 }), base(92, at92, { price: 128000 })];
  const { say, sessions, chatId } = makeHandler('capture-2125', rows);

  const reply = await say('SAKAM DA KUPAM DVOSOBEN STAN NA LENINOVA ILI RUZVELTOVA DO 180000');
  const s = sessions.get(chatId)!;
  // The band question is the capture's sentence.
  assert.match(reply, /најблиску што имам е/u, `the near-miss sentence is served: ${reply}`);
  // …and it names the flat it measured.
  assert.match(reply, /најблиску што имам е (?:Евидентен број )?66\b/u,
    `the reply names the measured EB: ${reply}`);
  // The record carries the same fact for the next reference.
  const record = s.slots.lastServedEntities ?? [];
  assert.ok(record.some(e => e.type === 'distance' && e.propertyId === 66
    && Math.abs((e.distanceM ?? 0) - 490) <= 20),
    `the distance entity is recorded: ${JSON.stringify(record)}`);
  // The follow-up resolves against the record, not a fresh guess.
  const answer = await say('КОЈ Е ТОЈ СТАН НА 490 М ОД ЛЕНИНОВА');
  assert.match(answer, /Евидентен број 66/u, `the follow-up names EB 66: ${answer}`);
});
