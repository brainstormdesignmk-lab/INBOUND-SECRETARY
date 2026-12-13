/**
 * THE STREET-NAME READER SWEEP — one resolver, every lane.
 *
 * `namedStreets` is the ONE reader that turns a message's words into a street
 * the map files (short form «РУЗВЕЛТОВА»/«ПАРТИЗАНСКА» included). Two lanes
 * still read streets their own way and were blind to the reader's rules:
 *
 *  • THE PRICE BAND (the [14:40] sibling): «КОЛКУ ОДАТ ЦЕНИТЕ ЗА СТАНОВИТЕ НА
 *    РУЗВЕЛТОВА?» answered the whole district's spread («Во Центар … 1.286 до
 *    2.889 евра за м²»), because `placeWish` refuses a street and the band's
 *    only street evidence was a slot a previous turn had written. The street
 *    the ask names must scope the band to the rows FILED ON IT.
 *  • THE AREA+STREET SEARCH (the [15:13] sibling): «САКАМ СТАН НА РУЗВЕЛТОВА
 *    ИЛИ ВО АЕРОДРОМ» dropped the street entirely (`!namedArea` gate): the
 *    pool locked to Аеродром and the flat ON Рузвелтова (filed in Центар)
 *    never entered, so one of the two geographies the client named was
 *    silently ignored. The area stays the lock; the street's own rows join
 *    the pool by identity and lead it (`poolStreetNames`).
 *
 * Both contracts are pinned through the real pipeline.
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

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  get healthy(): boolean { return true; }
}

function makeHandler(chatId: string, rows: Property[]) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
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
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions, chatId };
}

test('«цените на Рузвелтова» scopes the band to the STREET, not the district', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const rows: Property[] = [
    // EB 66 is the row ON the street (1.734 €/m²).
    { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
    // Two district rows with their own, wider rates (2.639 / 2.507 €/m²).
    { eb: 74, id: 74, location: 'Центар', address: 'УЛ. ДЕБАР МААЛО', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
    { eb: 91, id: 91, location: 'Центар', address: 'УЛ. МАКЕДОНИЈА', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy' },
  ];
  const { say, sessions, chatId } = makeHandler('sweep-price-band', rows);
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'discovery';
  session.slots.service = 'buy';
  sessions.set(session);

  const reply = await say('КОЛКУ ОДАТ ЦЕНИТЕ ЗА СТАНОВИТЕ НА РУЗВЕЛТОВА?');
  const after = sessions.get(chatId)!;
  // THE STREET IS THE SCOPE — read by `namedStreets`, and kept for the
  // follow-up («како одат цените таму»).
  assert.match(reply, /Рузвелтова/iu, `the band names the street the client asked about: ${reply}`);
  assert.equal(after.slots.streetAnchor, 'Рузвелтова',
    `the named street is on file: ${JSON.stringify(after.slots.streetAnchor)}`);
  // THE STREET'S OWN FIGURE, NOT THE DISTRICT'S SPREAD.
  assert.match(reply, /1\.734/u, `EB 66's measured rate is the band: ${reply}`);
  assert.doesNotMatch(reply, /2\.639|2\.507/u,
    `the district's other rows must not stretch a street band: ${reply}`);
});

test('a street named beside an area is still a geography: its own rows enter and lead the pool', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  // EB 66 is ON Рузвелтова but filed in Центар; the area the client named is
  // Аеродром — the only way the street's flat can answer is the identity leg
  // the sweep now records (`poolStreetNames`).
  const rows: Property[] = [
    { eb: 66, id: 66, location: 'Центар', address: 'РУЗВЕЛТОВА 51', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
    { eb: 74, id: 74, location: 'Аеродром', address: 'УЛ. АЕРОДРОМ', price: 180000, bedrooms: 3, sqm: 90, size: '90 м²', service: 'buy' },
  ];
  const { say, sessions, chatId } = makeHandler('sweep-area-street', rows);
  const session = sessions.get(chatId) ?? freshSession('test', chatId);
  session.state = 'discovery';
  session.slots.service = 'buy';
  session.slots.bedrooms = 3;
  sessions.set(session);

  const reply = await say('САКАМ СТАН НА РУЗВЕЛТОВА ИЛИ ВО АЕРОДРОМ ДО 200000');
  const after = sessions.get(chatId)!;
  // THE AREA KEEPS THE LOCK; THE STREET IS RECORDED BESIDE IT.
  assert.equal(after.slots.location, 'Аеродром',
    `the named area stays the search lock: ${JSON.stringify(after.slots.location)}`);
  assert.ok((after.slots.streetAnchors ?? []).some(s => /Рузвелтова/iu.test(s)),
    `the street beside the area is on file: ${JSON.stringify(after.slots.streetAnchors)}`);
  // …AND THE FLAT ON THE STREET IS SERVED, though the feed files it elsewhere.
  assert.match(reply, /Евидентен број 66/u,
    `the flat ON Рузвелтова is one of the two geographies: ${reply}`);
});
