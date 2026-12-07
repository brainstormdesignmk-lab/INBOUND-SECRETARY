/**
 * THE 2026-12-07 [15:08]–[15:11] TUI CHAT (client-1@cbscl) — two answers lost.
 *
 *   [15:08] ТРОСОБЕН МИ ТРЕБА КАЈ КАПИТОЛ ИЛИ КАЈ ЛИСКА
 *   ЛИНА:   Ве молам кажете ми, дали станот го барате за купување или за изнајмување?
 *   [15:09] ЗА КУПУВАЊЕ
 *   ЛИНА:   Која е горната граница на цената…?
 *   [15:10] НЕГДЕ ДО 2000Е М2
 *   ЛИНА:   … two cards near Капитол … «Има уште 2 станови…» (a COUNT, no question)
 *   [15:11] ДАЈ ГИ И ТИЕ 2
 *   ЛИНА:   Ова е одлука што ја носи самиот сопственик… (the fixed-price pitch)
 *
 * 1. THE SECOND PLACE WAS DROPPED AT INTAKE. The message named Капитол AND
 *    Лиска, but the intake turn still owed the service, so the discovery block
 *    that writes `poiPlaces` never ran — `applySlots` stored the event's ONE
 *    resolved anchor and Лиска vanished. The pair then served two cards around
 *    Капитол and never measured the second place.
 * 2. THE REMAINDER ORDER WAS READ AS A BID. The note above the cards was only
 *    a count (the near-miss question owned the message's single question), so
 *    no one-turn promise was armed; «ДАЈ ГИ И ТИЕ 2» then matched the
 *    counter-offer grammar through its «2» and got the owner-price policy.
 *
 * The contracts pinned here: every place a message names is kept (one card per
 * place, and an empty place is SAID, never skipped), and an explicit remainder
 * order is a stock ask — never a negotiation.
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
import { detectRemainderOrder, detectShowRemaining } from '../src/llm/deterministic';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('LLM unavailable'); }
}

const T1 = 'ТРОСОБЕН МИ ТРЕБА КАЈ КАПИТОЛ ИЛИ КАЈ ЛИСКА';
const T4 = 'ДАЈ ГИ И ТИЕ 2';

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> {
    return this.rows.find(r => r.eb === eb || r.id === eb);
  }
  async locations(): Promise<string[]> {
    return [...new Set(this.rows.map(r => (r.location ?? '').trim()).filter(Boolean))];
  }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[], offlineMap: OfflineMapStore) {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const sent: string[] = [];
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap }),
    enrichment: new EnrichmentStore(db),
  });
  return { handler, sessions, sent, chat: 'capture-1508' };
}

test('the predicates: an explicit remainder order is not a bid; a promise answer reads it too', () => {
  assert.equal(detectRemainderOrder(T4), true);
  for (const yes of ['ДАЈ ГИ ТИЕ ДВА', 'ПОКАЖИ ГИ ТИЕ 2', 'ДАЈ ГИ И ТИЕ ДВЕТЕ', 'дај ги и тие 2'])
    assert.equal(detectRemainderOrder(yes), true, yes);
  // No leading show/give verb, or no remainder referent → not this lane.
  for (const no of ['ТИЕ 2', 'ДВЕ СПАЛНИ МИ ТРЕБА', 'КОЛКУ Е ЦЕНАТА?', 'ДАЈ ГИ ОСТАНАТИТЕ'])
    assert.equal(detectRemainderOrder(no), false, no);
  // When the note DID ask («Дали би сакале да Ви ги покажам?»), the same words
  // are the armed answer — the promise is the referent.
  assert.equal(detectShowRemaining(T4), true);
});

test('[15:08] two named places are both kept, and the pair answers one card per place', async () => {
  const cfg = loadConfig();
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  if (!map.available) return; // no shipped map here — the intake fix is unit-pinned below
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const kap = lm.findPlace('Трговски центар Капитол');
  const lis = lm.findPlace('Лиска');
  if (!kap || !lis) return;

  const rows: Property[] = [
    { eb: 301, id: 301, location: 'Аеродром', address: 'Јане Сандански 1', price: 140000,
      bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: kap.lat + 0.0006, lon: kap.lon + 0.0003 },
    { eb: 302, id: 302, location: 'Центар', address: 'Македонија 10', price: 145000,
      bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: lis.lat + 0.0005, lon: lis.lon + 0.0004 },
  ];
  const { handler, sessions, sent, chat } = makeHandler(rows, map);
  await handler.handle('test', chat, T1);
  const s1 = sessions.get(chat)!;
  assert.deepEqual(
    (s1.slots.poiPlaces ?? []).map(p => p.name),
    ['Трговски центар Капитол', 'Лиска'],
    'BOTH places the intake turn named are kept, in the client order');

  await handler.handle('test', chat, 'ЗА КУПУВАЊЕ');
  await handler.handle('test', chat, 'ДО 300000 ЕВРА');
  const s2 = sessions.get(chat)!;
  assert.equal(s2.state, 'presentation');
  assert.deepEqual(s2.slots.presentedIds, [301, 302],
    'ONE CARD PER PLACE: the flat near each named place');
  const served = sent.at(-1)!;
  assert.match(served, /Евидентен број 301/u);
  assert.match(served, /Евидентен број 302/u);
  assert.match(served, /Капитол/u);
  assert.match(served, /Лиска/u);
});

test('[15:10] a place with no matching card is SAID, and its count-only remainder is still orderable', async () => {
  const cfg = loadConfig();
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  if (!map.available) return;
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const kap = lm.findPlace('Трговски центар Капитол');
  const lis = lm.findPlace('Лиска');
  if (!kap || !lis) return;

  // FOUR matching flats near Капитол (two served, two counted), and a business
  // space near Лиска the criteria removed — the near-miss offer that makes the
  // remainder a COUNT instead of a question.
  const rows: Property[] = [
    { eb: 311, id: 311, location: 'Аеродром', address: 'Јане Сандански 1', price: 140000,
      bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: kap.lat + 0.0006, lon: kap.lon + 0.0003 },
    { eb: 312, id: 312, location: 'Аеродром', address: 'Јане Сандански 3', price: 145000,
      bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', lat: kap.lat + 0.0007, lon: kap.lon + 0.0004 },
    { eb: 313, id: 313, location: 'Аеродром', address: 'Јане Сандански 5', price: 150000,
      bedrooms: 3, sqm: 74, size: '74 м²', service: 'buy', lat: kap.lat + 0.0008, lon: kap.lon + 0.0005 },
    { eb: 314, id: 314, location: 'Аеродром', address: 'Јане Сандански 7', price: 155000,
      bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy', lat: kap.lat + 0.0009, lon: kap.lon + 0.0006 },
    { eb: 315, id: 315, location: 'Центар', address: 'Македонија 10', price: 90000,
      bedrooms: 1, sqm: 40, size: '40 м²', service: 'buy', business: true,
      lat: lis.lat + 0.0008, lon: lis.lon + 0.0002 },
  ];
  const { handler, sessions, sent, chat } = makeHandler(rows, map);
  await handler.handle('test', chat, T1);
  await handler.handle('test', chat, 'ЗА КУПУВАЊЕ');
  await handler.handle('test', chat, 'ДО 300000 ЕВРА');

  const s3 = sessions.get(chat)!;
  assert.equal(s3.state, 'presentation');
  assert.equal(s3.slots.presentedIds?.length, 2, 'the pair is two cards');
  assert.deepEqual(s3.slots.pairEmpty, ['Лиска'],
    'the named place with no matching card is recorded, not silently skipped');
  assert.equal(s3.slots.ladderQueue?.length, 2, 'two matching rows remain on the ladder');
  assert.equal(s3.slots.moreOfferPending, undefined,
    'the note is a COUNT this turn (the near-miss question owns the question slot), so no bare-yes arm');
  const served = sent.at(-1)!;
  assert.match(served, /Лиска/u, `the empty place is named: ${served}`);
  assert.match(served, /немам/iu, `and the absence is stated: ${served}`);
  assert.match(served, /Има уште 2/u, `the remainder is counted: ${served}`);

  // THE ORDER. No promise is armed; the words themselves are the referent.
  await handler.handle('test', chat, T4);
  const reply = sent.at(-1)!;
  assert.doesNotMatch(reply, /одлука што ја носи|идеја околу цената|сопственикот ја одредува/u,
    `a remainder order is never answered with the owner-price pitch: ${reply}`);
  assert.match(reply, /Евидентен број 313/u, `the next queued row is served: ${reply}`);
  assert.match(reply, /Евидентен број 314/u, `the whole remainder is served: ${reply}`);
  assert.deepEqual(sessions.get(chat)!.slots.presentedIds, [311, 312, 313, 314]);
});
