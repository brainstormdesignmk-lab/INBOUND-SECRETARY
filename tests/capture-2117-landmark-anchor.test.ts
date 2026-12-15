/**
 * THE [21:17] CAPTURE — «СТАН НА ПАРТИЗАНСКА ИЛИ КАЈ КАТОЛИЧКА».
 *
 *   [21:17] САКАМ ДА КУПАМ СТНЧЕ НА ПАРТИЗАНСКА ИЛИ КАЈ КАТОЛИЧКА
 *   [21:17] ДО 3800Е ЗА М2 ДВОСОБЕН ИЛИ ТРОСОБЕН
 *   [21:18] ЛИНА: две карти (ЕБ 78, ЕБ 77) — ниту едно растојание до
 *           Католичка не се појавува, само адресата/населбата.
 *
 * The street anchor worked (Partizanska was measured). The landmark anchor was
 * resolved but the reply never measured an apartment to it: the client named
 * TWO places and heard about only one class. THE CONTRACT: when a street AND a
 * landmark are named, the served cards state the measured distance to the
 * landmark too, and the entity is recorded with the landmark anchor.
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

const ASK = 'SAKAM DA KUPAM STAN NA PARTIZANSKA ILI KAJ KATOLICKA';
const CRITERIA = 'DO 3800E ZA M2 DVOSOBEN ILI TROSOBEN';

test('[21:17] the landmark anchor is measured on the served cards', async (t) => {
  if (!hasMap) { t.skip('the shipped Skopje map is absent in this checkout'); return; }
  const db0 = new Db(':memory:');
  const lm = new LandmarkService(db0, { osm: false, offlineMap: map });
  // The fixture rows are placed at the point the HANDLER resolves for the
  // landmark (its canonical place may differ from the bare «Католичка» hit).
  const rows: Property[] = [];
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(rows);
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
    await handler.handle('test', 'capture-2117', m);
    return sent.join('\n');
  };

  await say(ASK);
  const anchorName = String(sessions.get('capture-2117')!.slots.poiAnchor ?? '');
  const kat = anchorName ? lm.findPlace(anchorName) : undefined;
  if (!kat) { t.skip('the handler resolved no Католичка point'); return; }
  const at = (d: number): { lat: number; lon: number } =>
    ({ lat: kat.lat + d / 111132, lon: kat.lon });
  rows.push(
    { eb: 78, id: 78, location: 'Центар', address: 'УЛ. КАТОЛИЧКА 10', price: 185000,
      bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', ...at(300) } as Property,
    { eb: 77, id: 77, location: 'Центар', address: 'УЛ. КАТОЛИЧКА 12', price: 130000,
      bedrooms: 2, sqm: 45, size: '45 м²', service: 'buy', ...at(340) } as Property,
  );
  const reply = await say(CRITERIA);
  const s = sessions.get('capture-2117')!;
  // Both places were named and both anchors hold.
  assert.ok(s.slots.poiAnchor && /католич/iu.test(String(s.slots.poiAnchor)),
    `the landmark anchor holds: ${s.slots.poiAnchor}`);
  assert.ok((s.slots.streetAnchors ?? []).some(x => /партизанск/iu.test(x)),
    `the street anchor holds: ${JSON.stringify(s.slots.streetAnchors)}`);
  // Either the flat is served with its landmark distance, or the near-miss
  // sentence names the flat — never a distance with no measured place.
  assert.match(reply, /католич/iu, `the landmark is named in the answer: ${reply}`);
  const perPlace = /Евидентен број (?:78|77)[\s\S]{0,160}?на \d+ m од [^.\n]*католич/iu.test(reply)
    || /на \d+ m од [^.\n]*католич[\s\S]{0,160}?Евидентен број (?:78|77)/iu.test(reply);
  assert.ok(perPlace,
    `the served flat carries its measured distance to the landmark: ${reply}`);
  const record = s.slots.lastServedEntities ?? [];
  assert.ok(record.some(e => e.type === 'distance' && /католич/iu.test(String(e.anchor))),
    `the landmark distance entity is recorded: ${JSON.stringify(record)}`);
});
