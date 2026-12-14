/**
 * THE [11:47]–[11:51] CAPTURE — THE STREETS ARE THE SEARCH, NOT A DECORATION.
 *
 *   [11:47] КЛИЕНТ: «SAKAM DA KUPAM STAN DO 2500E ZA M2 NA PARTIZANSKA ILI
 *                  LENINOVA / DVOSOBEN ILI TROSOBEN MOZE»
 *   [11:48] ЛИНА:  EB 69 + EB 84 — a generic Центар pair, no distance from
 *                  either street the client named.
 *   [11:48] КЛИЕНТ: «POKAZI GI»
 *   [11:49] ЛИНА:  EB 38 (Кисела Вода) + EB 66 — the ladder left the streets.
 *   [11:50] КЛИЕНТ: «DAJ MI RASTOJANIE NA STANOVIVE OD PARTIZANSKA»
 *   [11:50] ЛИНА:  ONE flat (EB 66), not the flats on the table.
 *   [11:50] КЛИЕНТ: «A OD LENINOVA ?»
 *   [11:50] ЛИНА:  EB 66 again — one flat, again.
 *   [11:51] КЛИЕНТ: «SITE STANOVI LENINOVA I PARTIZANSKA»
 *   [11:51] ЛИНА:  EB 63, a гарсоњера — outside the 2–3 room band — and a
 *                  generic «кој од овие предлози» ask.
 *
 * THE CONTRACTS:
 *  1. A message whose ONLY geographies are streets makes the streets the
 *     search legs: the serve names them and every card states its distance
 *     (within the street's honest ring), even when no landmark was named.
 *  2. The ladder ('POKAZI GI') stays inside that geography: a Кисела Вода row
 *     may not follow two street rows.
 *  3. A plural distance ask («STANOVIVE», «SITE STANOVI») measures EVERY flat
 *     the search served, not the tail of the last pair; the bare follow-up
 *     («A OD LENINOVA ?») repeats the same set for the second street.
 *  4. A 2–3 room search never serves a studio/гарсоњера as an answer.
 *
 * The rows are the capture's own EBs at real map points: EB 69/84 near the
 * boulevard, EB 66 at its east end beside Ленинова, EB 63 a studio, EB 38 in
 * Кисела Вода kilometres away.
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
import { distanceAskIsPlural } from '../src/llm/deterministic';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;
const PART = 'Булевар Партизански Одреди';
const LEN = 'Ленинова';

const partRows = hasMap ? map.addressRowsForStreet(PART) : [];
const lenRows = hasMap ? map.addressRowsForStreet(LEN) : [];
const lenPoint = hasMap ? map.geocodeAddress(LEN) : undefined;

const dist = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
const eastRow = lenPoint && partRows.length > 0
  ? partRows.reduce((best, r) => (dist(r, lenPoint) < dist(best, lenPoint) ? r : best))
  : undefined;

/** A point `north`/`east` metres from a map row. */
const near = (row: { lat: number; lon: number }, northM: number, eastM = 0): { lat: number; lon: number } => {
  const lat = row.lat + northM / 111132;
  const lon = row.lon + eastM / (111132 * Math.cos(row.lat * Math.PI / 180));
  return { lat, lon };
};

// The capture's flats are filed under Центар and stand by the boulevard's
// east end (EB 66 is 130 m from it and 760 m from Ленинова), not by the
// Карпош end — the search's own area ring must see them.
const BOULEVARD = eastRow ?? partRows[0];
const rows: Property[] = hasMap && BOULEVARD && eastRow
  ? [
    { eb: 69, id: 69, location: 'Центар', address: 'УЛ. СОСЕДНА 1', price: 99000, bedrooms: 2, sqm: 51, size: '51 м²', service: 'buy', ...near(BOULEVARD, 120) },
    // 180 m, not 200: the street band's edge is 200 m, and a fixture exactly
    // on it measures 200,0x m through the map's row set — a boundary the old
    // 1 km ring never exercised. Bands are inclusive, the fixture is not on it.
    { eb: 84, id: 84, location: 'Центар', address: 'УЛ. СОСЕДНА 2', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', ...near(BOULEVARD, 180) },
    { eb: 66, id: 66, location: 'Центар', address: 'УЛ. СОСЕДНА 3', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy', ...near(eastRow, 130) },
    { eb: 63, id: 63, location: 'Центар', address: 'УЛ. СОСЕДНА 4', price: 36000, bedrooms: undefined, studio: true, sqm: 28, size: '28 м²', service: 'buy', ...near(BOULEVARD, 100) },
    // Kisela Voda, ~4 km from both streets — never an answer to this search.
    { eb: 38, id: 38, location: 'Кисела Вода', address: 'УЛ. ДАЛЕЧНА 1', price: 101750, bedrooms: 3, sqm: 57, size: '57 м²', service: 'buy', ...near(BOULEVARD, 3800, 2200) },
  ]
  : [];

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

function makeHandler(id: string) {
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

const ebIn = (text: string, eb: number): boolean =>
  new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u').test(text);

test('«STANOVIVE» is a plural distance subject', () => {
  assert.equal(distanceAskIsPlural('DAJ MI RASTOJANIE NA STANOVIVE OD PARTIZANSKA'), true);
  assert.equal(distanceAskIsPlural('DAJ MI RASTOJANIE NA STANOVITE OD PARTIZANSKA'), true);
});

test('the [11:47] capture: streets bound the search, the ladder and the distances', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  if (rows.length === 0) { t.skip('the map has no boulevard rows'); return; }
  const { say, sessions, chatId } = makeHandler('capture-1150');

  // [11:47] — a cold search whose only geographies are the two streets.
  const first = await say('SAKAM DA KUPAM STAN DO 2500E ZA M2 NA PARTIZANSKA ILI LENINOVA\nDVOSOBEN ILI TROSOBEN MOZE');
  let s = sessions.get(chatId)!;
  assert.deepEqual((s.slots.streetAnchors ?? []).map(x => x.toLowerCase()).sort(),
    [PART, LEN].map(x => x.toLowerCase()).sort(),
    `both named streets are search legs: ${JSON.stringify(s.slots.streetAnchors)} / ${first}`);
  assert.equal(ebIn(first, 38), false, `a Кисела Вода row is not an answer: ${first}`);
  assert.equal(ebIn(first, 63), false, `a studio is not a 2–3 room answer: ${first}`);
  // THE CLOSEST STREET OWNS A ROW (the owner's 2026-12-13 rule): EB 84 stands
  // 200 m from the boulevard and ~360 m from Ленинова, so it is the
  // boulevard's row — the first two boulevard rows are EB 69 (120 m) and
  // EB 66 (130 m), and EB 84 follows on the next ladder turn. Asserting EB 84
  // in the FIRST pair pinned the old feed order, not the geography.
  assert.ok(ebIn(first, 69) && (ebIn(first, 66) || ebIn(first, 84)),
    `the near pair is served from Партизански: ${first}`);
  // The cards carry the distance from the street the client named.
  assert.match(first, /(?:на\s+(?:околу\s+)?\d+\s*(?:m|метри)|околу\s+\d+\s*(?:m|метри))[^.\n]*(?:од\s+)?(?:Булевар\s+Партизански\s+Одреди|Партизанск|Ленинова)/iu,
    `a served card states its distance from a named street: ${first}`);

  // [11:48] — the next pair stays inside the same two streets.
  const more = await say('POKAZI GI');
  s = sessions.get(chatId)!;
  assert.equal(ebIn(more, 38), false,
    `the ladder never leaves the streets for Кисела Вода: ${more} / ids=${s.slots.presentedIds?.join(',')}`);
  assert.equal(ebIn(more, 63), false, `no studio in the street ladder: ${more}`);

  // [11:50] — plural: every flat the search served, not the last pair's tail.
  const dPart = await say('DAJ MI RASTOJANIE NA STANOVIVE OD PARTIZANSKA');
  assert.ok(ebIn(dPart, 69), `EB 69 is measured: ${dPart}`);
  assert.ok(ebIn(dPart, 84), `EB 84 is measured: ${dPart}`);
  assert.equal(ebIn(dPart, 38), false, `a row never served is not measured: ${dPart}`);
  assert.equal(ebIn(dPart, 63), false, `the studio was never served: ${dPart}`);

  // [11:50] — the bare follow-up repeats the SAME set for the other street.
  const dLen = await say('A OD LENINOVA ?');
  assert.ok(ebIn(dLen, 69), `EB 69 is measured from Ленинова too: ${dLen}`);
  assert.ok(ebIn(dLen, 84), `EB 84 is measured from Ленинова too: ${dLen}`);

  // [11:51] — «SITE STANOVI» is the street set, never a studio beside it.
  const all = await say('SITE STANOVI LENINOVA I PARTIZANSKA');
  s = sessions.get(chatId)!;
  assert.equal(ebIn(all, 63), false, `no studio in the street set: ${all} / ids=${s.slots.presentedIds?.join(',')}`);
  // The honest answer to the same set after it was served is the street set
  // again or the drained line — never a NEW unrelated card (the capture's
  // EB 63). Both streets must be named.
  assert.match(all, /Ленинова[\s\S]*Партизанск|Партизанск[\s\S]*Ленинова/iu,
    `the answer is about the two named streets: ${all}`);
  assert.ok(ebIn(all, 66) || ebIn(all, 69) || ebIn(all, 84)
    // CONTRACT-LEVEL, never one bank wording (AGENTS §2): the drained street
    // set is «ги исцрпивме», «веќе ги погледнавме» or «сè што имавме … веќе
    // прикажано» — all three say the same fact.
    || /исцрпивме|немам повеќе|нема повеќе|веќе ги погледнавме|немаме друга опција|сè што имавме|веќе прикажано/iu.test(all),
    `the street set or its honest drain answers «SITE STANOVI»: ${all}`);
});
