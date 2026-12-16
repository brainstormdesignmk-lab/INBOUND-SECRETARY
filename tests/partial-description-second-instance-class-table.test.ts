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
import { LlmClient } from '../src/llm/types';
import { loadTypoFile, tableRows } from './class-table-harness';
import { extractPartialDescription } from '../src/llm/partialDescription';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class PoolProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb || r.id === eb); }
  get healthy(): boolean { return true; }
}

const POOL: Property[] = [
  { eb: 50, id: 50, location: 'Центар', address: 'ул. Рузвелтова 51', price: 300, service: 'rent', house: true, sqm: 74, size: '74 м²', floor: 1, details: 'Куќа за издавање', lat: 41.9975, lon: 21.4320, geo_source: 'stored' } as Property,
  { eb: 60, id: 60, location: 'Центар', address: 'ул. Рузвелтова 12', price: 220, service: 'rent', studio: true, sqm: 25, size: '25 м²', floor: -1, details: 'Ефтина гарсоњера за изнајмување во сутерен, Центар', lat: 41.9971, lon: 21.4318, geo_source: 'stored' } as Property,
  { eb: 63, id: 63, location: 'Центар', address: 'Цетињска 12', price: 280, service: 'rent', studio: true, sqm: 28, size: '28 м²', floor: 2, details: 'Ефтина гарсоњера кај Црногорска амбасада', lat: 41.9959, lon: 21.4182, geo_source: 'stored' } as Property,
  { eb: 89, id: 89, location: 'Центар', address: 'Цетињска 20', price: 310, service: 'rent', studio: true, sqm: 30, size: '30 м²', floor: 2, details: 'Гарсоњера кај Црногорска амбасада', lat: 41.9965, lon: 21.4190, geo_source: 'stored' } as Property,
  { eb: 61, id: 61, location: 'Центар', address: 'ул. Рузвелтова 20', price: 500, service: 'rent', studio: true, sqm: 32, size: '32 м²', floor: 3, details: 'Гарсоњера за изнајмување', lat: 41.9972, lon: 21.4322, geo_source: 'stored' } as Property,
  { eb: 70, id: 70, location: 'Центар', address: 'ул. Рузвелтова 30', price: 180000, service: 'buy', bedrooms: 2, sqm: 62, size: '62 м²', details: 'Двособен стан за продажба', lat: 41.9970, lon: 21.4325, geo_source: 'stored' } as Property,
];

function makeHandler() {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const props = new PoolProps(POOL);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, google: false }),
  });
  let n = 0;
  const run = async (messages: string[]) => {
    const chatId = `partial2-${++n}`;
    const s = freshSession('test', chatId);
    s.state = 'presentation';
    s.slots.service = 'rent';
    s.slots.location = 'Центар';
    s.slots.propertyId = 50;
    s.slots.interestedPropertyId = 50;
    s.slots.currentBatch = [50];
    s.slots.presentedIds = [50];
    sessions.set(s);
    const replies: string[] = [];
    for (const m of messages) {
      sent.length = 0;
      await handler.handle('test', chatId, m);
      replies.push(sent.join('\n'));
    }
    return { replies, s: sessions.get(chatId)!, reply: replies[replies.length - 1] ?? '' };
  };
  return { run };
}

const file = loadTypoFile('partial-description-second');
const rows = tableRows(file);
const fullRows = rows.filter(r => r.form === 'full_description_second' || r.form === 'full_description_first');
const PRICE_EVAL = /цената е одлична|Се согласувам, цената|Да, цената е навистина поволна/iu;
const FEE_PITCH = /(?:Надомест\w*|300\s*денари|500\s*денари|промените мислењето|символич\w*)/iu;

test('partial-description second instance class table: attributes include same-area, basement floor, had-it, help request and typed business states', () => {
  assert.ok(rows.length >= 200, `expected >=200 generated rows, got ${rows.length}`);
  for (const r of rows) {
    const a = extractPartialDescription(r.variant) as ReturnType<typeof extractPartialDescription> & {
      area?: string; sameArea?: boolean; hadIt?: boolean; helpRequest?: boolean;
      fieldStates?: Record<string, { state: string; value?: unknown }>;
    };
    if (r.form === 'type_studio') assert.equal(a.type, 'studio', `studio type: ${r.variant}`);
    else if (r.form === 'type_one_bedroom') assert.equal(a.type, 'one-bedroom', `one-bedroom: ${r.variant}`);
    else if (r.form === 'type_two_bedroom') assert.equal(a.type, 'two-bedroom', `two-bedroom: ${r.variant}`);
    else if (r.form === 'type_three_bedroom') assert.equal(a.type, 'three-bedroom', `three-bedroom: ${r.variant}`);
    else if (r.form === 'type_house') assert.equal(a.type, 'house', `house: ${r.variant}`);
    else if (r.form === 'area_same') assert.equal(a.sameArea, true, `same area: ${r.variant}`);
    else if (r.form === 'area_direct') assert.ok(a.area, `direct area: ${r.variant}: ${JSON.stringify(a)}`);
    else if (r.form === 'price_cheap') assert.deepEqual(a.priceBand, { kind: 'cheap' }, `cheap: ${r.variant}`);
    else if (r.form === 'price_max') assert.equal((a.priceBand as any)?.max, 300, `max price: ${r.variant}`);
    else if (r.form === 'floor_basement') assert.equal(a.floor, -1, `basement floor: ${r.variant}`);
    else if (r.form === 'floor_ground') assert.equal(a.floor, 0, `ground floor: ${r.variant}`);
    else if (r.form === 'floor_number') assert.ok(a.floor === 1 || a.floor === 2, `numbered floor: ${r.variant}`);
    else if (r.form === 'had_it') assert.equal(a.hadIt, true, `had-it marker: ${r.variant}`);
    else if (r.form === 'help_request') assert.equal(a.helpRequest, true, `help request: ${r.variant}`);
    else if (r.form === 'disclaimer_no_eb') assert.equal(a.fieldStates?.eb?.state, 'declined', `typed EB declined: ${r.variant}: ${JSON.stringify(a.fieldStates)}`);
    else if (r.form === 'disclaimer_no_sqm') assert.equal(a.fieldStates?.sqm?.state, 'declined', `typed m² declined: ${r.variant}: ${JSON.stringify(a.fieldStates)}`);
    else if (r.form === 'disclaimer_no_memory') assert.ok(a.fieldStates?.eb?.state === 'unknown' || a.fieldStates?.eb?.state === 'declined', `typed memory state: ${r.variant}: ${JSON.stringify(a.fieldStates)}`);
    if (r.form === 'type_studio') assert.equal(a.fieldStates?.type?.state, 'provided', `typed type provided: ${r.variant}`);
  }
});

test('partial-description second instance class table: the 10:50–10:51 studio search and the 08:44 instance present feed candidates, never price evaluation or fee pitch', async () => {
  const h = makeHandler();
  for (const r of fullRows) {
    const isFirst = r.form === 'full_description_first';
    const isSecondTurn = !isFirst && /ИСТО|ISTO/i.test(r.variant);
    const messages = isSecondTurn
      ? ['ПОМОГНИ МИ СО ЕДНА ГАРСОЊЕРА ВО ТОЈ РЕОН ШТО ЈА ИМАВТЕ', r.variant]
      : [r.variant];
    const { reply } = await h.run(messages);
    assert.doesNotMatch(reply, PRICE_EVAL, `price evaluation fired on the description (${r.variant}): ${reply}`);
    assert.doesNotMatch(reply, FEE_PITCH, `fee pitch fired on the description (${r.variant}): ${reply}`);
    if (isFirst) {
      assert.match(reply, /Евидентен број (?:63|89)/u, `first-instance candidate presented (${r.variant}): ${reply}`);
    } else {
      assert.match(reply, /Евидентен број 60/u, `second-instance candidate presented (${r.variant}): ${reply}`);
    }
    assert.match(reply, /Дали/iu, `confirmation question asked (${r.variant}): ${reply}`);
    if (/не знам|не го знам|не памтам|не се сеќавам|do not know|do not remember/i.test(r.variant)) {
      assert.doesNotMatch(reply, /кажете ми го Евидентен број|Ако го знаете Евидентен број|колку квадрати|по која цена беше/iu,
        `no disclaimed field asked (${r.variant}): ${reply}`);
    }
  }
});
