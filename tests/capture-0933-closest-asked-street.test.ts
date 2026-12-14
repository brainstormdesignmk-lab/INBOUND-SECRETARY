/**
 * THE [09:33]/[09:35] CAPTURE — THE CLOSEST ASKED STREET OWNS THE CARD, ON
 * EVERY LANE THAT SERVES A PAIR.
 *
 *   [09:33] КЛИЕНТ: «… двособен до 130.000 и трособен до 180.000 … на
 *                  Партизанска или Ленинова»
 *   ЛИНА:  «… EB 66 … Се наоѓа на 970 m од Ленинова.»
 *   [09:37] КЛИЕНТ: «на колкаво растојание се сите станови што ми ги покажа
 *                  од Партизанска?»
 *   ЛИНА (the distance list): EB 66 — 130 m.
 *
 * Two defects:
 *  1. The category×place lane (two room categories, each with its own cap) was
 *     the one pair lane that never got the street rule: it measured a street
 *     from its PIN, so EB 66 (130 m from the boulevard, 970 m from Ленинова)
 *     was filed under Ленинова and the card printed the pin distance. A row
 *     belongs to the CLOSEST named street.
 *  2. The pricier batch («а поскапи станови околу улициве») carries no
 *     `pairStreetOf` (it carves its own pool), so its cards stated no
 *     geography at all. Every card of a street search must name the closest
 *     street the client asked about, measured on its LINE.
 *
 * The rows are the capture's own EBs, placed at the distances the [09:37]
 * distance list reported: EB 95 at 50 m, EB 66 at 130 m, EB 74 at 190 m from
 * Булевар Партизански Одреди, EB 91 at 1,5 km. Ленинова is ~1 km away.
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
const PART = 'Булевар Партизански Одреди';
const LEN = 'Ленинова';

const lenPoint = hasMap ? map.geocodeAddress(LEN) : undefined;
const boulevardRow = (() => {
  const rows = hasMap ? map.addressRowsForStreet(PART) : [];
  if (!lenPoint || rows.length === 0) return undefined;
  const d2 = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number =>
    (a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2;
  return rows.reduce((best, r) => (d2(r, lenPoint) < d2(best, lenPoint) ? r : best));
})();

/** A point `north` metres from a map point (beside the street line). */
const near = (p: { lat: number; lon: number }, northM: number): { lat: number; lon: number } => ({
  lat: p.lat + northM / 111132,
  lon: p.lon,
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
  return { say, sessions, chatId: id };
}

const base = (eb: number, at: { lat: number; lon: number }, extra: Partial<Property> = {}): Property => ({
  eb, id: eb, location: 'Центар', address: `УЛ. ТЕСТ ${eb}`, price: 99000,
  bedrooms: 3, sqm: 55, size: '55 м²', service: 'buy', ...at, ...extra,
});

const card = (reply: string, eb: number): string =>
  reply.split('\n\n').find(b => new RegExp(`Евидентен број ${eb}(?!\\d)`, 'u').test(b)) ?? '';

test('the closest named street owns EB 66 — not the pin of the other street (the [09:33] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  if (!boulevardRow) { t.skip('the map has no Булевар Партизански Одреди rows'); return; }
  const rows: Property[] = [
    base(95, near(boulevardRow, 50), { price: 204000, sqm: 74, size: '74 м²' }),
    base(66, near(boulevardRow, 130), { price: 137000, sqm: 79, size: '79 м²' }),
    base(74, near(boulevardRow, 190), { price: 190000, sqm: 72, size: '72 м²' }),
    base(91, near(boulevardRow, 1500), { bedrooms: 2, price: 150000, sqm: 55, size: '55 м²' }),
  ];
  const { say, sessions, chatId } = makeHandler('capture-0933', rows);

  const first = await say('SAKAM DA KUPAM DVOSOBEN DO 130000 I TROSOBEN DO 180000 STAN NA PARTIZANSKA ILI LENINOVA');
  const s = sessions.get(chatId)!;
  assert.match(first, /Евидентен број 66/u, `EB 66 answers the two-budget pair: ${first}`);
  assert.equal(s.slots.pairStreetOf?.['66']?.street, PART,
    `the closest named street owns EB 66: ${JSON.stringify(s.slots.pairStreetOf)}`);
  const d = s.slots.pairStreetOf?.['66']?.d ?? 0;
  assert.ok(d >= 110 && d <= 150, `EB 66's OWN line distance to the boulevard is stored: ${d}`);
  assert.equal(s.slots.pairAnchorOf?.['66'], undefined,
    `a street card is never measured from a pin: ${JSON.stringify(s.slots.pairAnchorOf)}`);
  const eb66 = card(first, 66);
  assert.match(eb66, /на \d{2,3} m од Булевар Партизански Одреди/u,
    `the card states its distance to the street it belongs to: ${eb66}`);
  assert.doesNotMatch(first, /од Ленинова/u,
    `EB 66 is not linked to the street it stands far from: ${first}`);
  assert.match(first, /на Булевар Партизански Одреди/u,
    `the opener names the street as a place (на), never a landmark (до): ${first}`);
  assert.ok((s.slots.pairEmpty ?? []).includes(LEN),
    `Ленинова honestly has nothing inside its band: ${JSON.stringify(s.slots.pairEmpty)}`);
  assert.equal((s.slots.pairEmpty ?? []).includes(PART), false,
    `the boulevard is not called empty over its own card: ${JSON.stringify(s.slots.pairEmpty)}`);
  // ONE ABSENCE, ONE SENTENCE: the category drain note and the pair's empty
  // line must not both say «околу Ленинова нема…» in the same turn.
  assert.equal((first.match(/Околу Ленинова/gu) ?? []).length, 1,
    `the empty street is said once: ${first}`);
});

test('a pricier batch states the closest asked street on every card (the [09:35] capture)', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  if (!boulevardRow) { t.skip('the map has no Булевар Партизански Одреди rows'); return; }
  const rows: Property[] = [
    base(95, near(boulevardRow, 50), { price: 204000, sqm: 74, size: '74 м²' }),
    base(66, near(boulevardRow, 130), { price: 137000, sqm: 79, size: '79 м²' }),
    base(74, near(boulevardRow, 190), { price: 190000, sqm: 72, size: '72 м²' }),
  ];
  const { say } = makeHandler('capture-0935', rows);
  await say('SAKAM DA KUPAM DVOSOBEN DO 130000 I TROSOBEN DO 180000 STAN NA PARTIZANSKA ILI LENINOVA');
  const more = await say('A POSKAPI STANOVI OKOLU ULICIVE STO TI GI SPOMNAV');
  const cards = more.split('\n\n').filter(b => /Евидентен број/u.test(b));
  assert.ok(cards.length >= 2, `the pricier pair is served: ${more}`);
  for (const c of cards) {
    assert.match(c, /на \d{1,4} m од Булевар Партизански Одреди/u,
      `every card names the closest asked street with its line distance: ${c}`);
    assert.doesNotMatch(c, /од Ленинова/u,
      `no card carries the far asked street: ${c}`);
  }
});

test('the category×place lane asks the street band question, and a yes widens only that street', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  if (!boulevardRow || !lenPoint) { t.skip('the map lacks the streets this case needs'); return; }
  const rows: Property[] = [
    // The 2-room cell is stocked at the boulevard (the serve still has a card).
    base(82, near(boulevardRow, 100), { bedrooms: 2, price: 120000, sqm: 50, size: '50 м²' }),
    // The 3-room cell stands 300 m from Ленинова: outside its 200 m band,
    // inside the 500 m widen. It belongs to Ленинова (the closest street).
    base(66, near(lenPoint, 300), { price: 137000, sqm: 79, size: '79 м²' }),
  ];
  const { say, sessions, chatId } = makeHandler('capture-0933-band', rows);
  const first = await say('SAKAM DA KUPAM DVOSOBEN DO 130000 I TROSOBEN DO 180000 STAN NA PARTIZANSKA ILI LENINOVA');
  let s = sessions.get(chatId)!;
  assert.match(first, /Дали би Ви одговарало нешто подалеку од Ленинова/u,
    `the category lane asks the band question: ${first} / ask=${JSON.stringify(s.slots.streetBandAsk)}`);
  assert.match(first.trimEnd(), /Дали би Ви одговарало нешто подалеку од Ленинова\?$/u,
    `the band question is the turn's last sentence: ${first}`);
  assert.equal(s.slots.streetWidenScope, undefined, `no silent widen: ${first}`);
  assert.ok((s.slots.streetBandAsk ?? []).some(a => a.street === LEN && a.from === 'pair'),
    `the pending answer is about Ленинова: ${JSON.stringify(s.slots.streetBandAsk)}`);

  const yes = await say('DA');
  s = sessions.get(chatId)!;
  assert.deepEqual(s.slots.streetWidenScope, [LEN],
    `the yes widens the street the question named: ${yes}`);
  const served = card(yes, 66);
  assert.ok(served.length > 0, `the 300 m flat is served after the yes: ${yes}`);
  assert.match(served, /на \d{2,3} m од Ленинова/u,
    `the widened card measures from Ленинова's LINE: ${served}`);
});
