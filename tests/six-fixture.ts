/**
 * The fixture for the six new class tables (Classes 1–6):
 * the real handler, the real offline map DB (via src/geo) and the recorded
 * 22:41 / 22:57 / 22:58 rows. Two flats are on Митрополит Теодосиј Гологанов
 * (52) and three are on Прашка (54, 95, 77).
 */
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { EnrichmentStore } from '../src/store/enrichment';
import { BankStore } from '../src/store/bank';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

export const SIX_ROWS: Property[] = [
  { eb: 52, id: 52, location: 'Козле', address: 'Митрополит Теодосиј Гологанов 96', price: 167600, bedrooms: 3, sqm: 73, size: '73 м²', service: 'buy', lat: 41.9973, lon: 21.3965 },
  { eb: 54, id: 54, location: 'Карпош', address: 'Прашка 24', price: 69500, bedrooms: 2, sqm: 35, size: '35 м²', service: 'buy', lat: 41.9992, lon: 21.4011 },
  { eb: 95, id: 95, location: 'Карпош', address: 'Прашка 30', price: 190000, bedrooms: 2, sqm: 69, size: '69 м²', service: 'buy', lat: 41.9995, lon: 21.4020 },
  { eb: 77, id: 77, location: 'Карпош', address: 'Прашка 20', price: 150000, bedrooms: 2, sqm: 52, size: '52 м²', service: 'buy', lat: 41.9990, lon: 21.4015 },
];

class SixProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  async locations(): Promise<string[]> { return [...new Set(this.rows.map(r => r.location ?? '').filter(Boolean))]; }
  get healthy(): boolean { return true; }
}

export function seedSix(s: ChatSession, ebs: number[]): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Карпош';
  s.slots.currentBatch = [...ebs];
  s.slots.presentedIds = [...ebs];
  s.slots.askedEbs = [...ebs];
  s.slots.describedEbs = [...ebs];
  s.slots.servedSet = [...ebs];
  s.slots.lastServedEntities = ebs.map(id => ({ type: 'property' as const, propertyId: id }));
}

export function makeSixHandler(rows: Property[] = SIX_ROWS) {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new SixProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions, bank: new BankStore(db),
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
    enrichment: new EnrichmentStore(db),
  });
  let seq = 0;
  const run = async (
    seed: (s: ChatSession) => void,
    message: string,
  ): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `six-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  const runSeq = async (
    seed: (s: ChatSession) => void,
    messages: string[],
  ): Promise<{ replies: string[]; s: ChatSession }> => {
    const chatId = `six-seq-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    const replies: string[] = [];
    for (const message of messages) {
      sent.length = 0;
      await handler.handle('test', chatId, message);
      replies.push(sent.join('\n'));
    }
    return { replies, s: sessions.get(chatId)! };
  };
  return { run, runSeq };
}
