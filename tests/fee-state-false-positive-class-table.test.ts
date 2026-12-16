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
  { eb: 50, id: 50, location: 'Центар', address: 'ул. Рузвелтова 51', price: 300, service: 'rent', house: true, sqm: 74, size: '74 м²', floor: 1, features: ['тераса', 'паркинг'], details: 'Куќа за издавање во добра состојба, реновирана, со двор.', lat: 41.9975, lon: 21.4320, geo_source: 'stored' } as Property,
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
  const sendInFeeState = async (message: string) => {
    const chatId = `fee-state-${++n}`;
    const s = freshSession('test', chatId);
    s.state = 'closing';
    s.slots.service = 'rent';
    s.slots.propertyId = 50;
    s.slots.interestedPropertyId = 50;
    s.slots.currentBatch = [50];
    s.slots.presentedIds = [50];
    s.slots.feeDisclosed = true;
    s.slots.feeRejections = 1;
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  return { sendInFeeState };
}

const file = loadTypoFile('fee-state-false-positive');
const rows = tableRows(file);
const FEE_PITCH = /(?:Надомест\w*|300\s*денари|500\s*денари|симболич\w*|промените мислењето|организација на посета|надомест\w* за посета|минимален|цената за посета|провизи\w*)/iu;

test('fee lane state-based false positive class table: non-fee messages in a fee state get property details, never the fee pitch', async () => {
  const h = makeHandler();
  assert.ok(rows.length >= 100, `expected >=100 generated rows, got ${rows.length}`);
  for (const r of rows) {
    const { reply } = await h.sendInFeeState(r.variant);
    assert.doesNotMatch(reply, FEE_PITCH, `fee pitch fired on non-fee message (${r.form} / ${r.variant}): ${reply}`);
    assert.match(reply, /Евидентен број 50|Куќата|куќа|74\s*м²/iu, `the property details are the answer (${r.form} / ${r.variant}): ${reply}`);
    if (r.form === 'photos') assert.match(reply, /фотограф|слик/iu, `photos ask (${r.variant}): ${reply}`);
    if (r.form === 'floor') assert.match(reply, /кат|приземје|сутерен/iu, `floor ask (${r.variant}): ${reply}`);
    if (r.form === 'condition') assert.match(reply, /состојба|реновир|добра|одлична/iu, `condition ask (${r.variant}): ${reply}`);
    if (r.form === 'location') assert.match(reply, /Центар|локација|Рузвелтова/iu, `location ask (${r.variant}): ${reply}`);
  }
});

test('fee lane state-based false positive: reported 10:36–10:37 replay (more-info after the fee disclosure)', async () => {
  const h = makeHandler();
  // Two-turn sequence: the fee state exists from the prior reply; the
  // client then asks for more information about the house.
  const { reply } = await h.sendInFeeState('КАЖИ МИ НЕШТО ПОИШЕ');
  assert.doesNotMatch(reply, FEE_PITCH, `the 10:37 replay must not get the fee pitch: ${reply}`);
  assert.match(reply, /Евидентен број 50|Куќата|куќа|74\s*м²/iu, `the 10:37 replay gets the property details: ${reply}`);
});
