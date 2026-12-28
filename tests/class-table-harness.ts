/**
 * The shared fixture for the class-table tests (the generated tables in
 * data/lexicon-<class>-typos.json drive every test; this file only builds the
 * in-memory handler and the state each row starts from).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property, TakenProperty, areaKey } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';
import { foldKnownTypos } from '../src/llm/normalize';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

/** The four flats of the 21:59 capture (74, 78, 84, 66) plus a fifth for the
 *  numeral «five» rows of the set-marker table. */
export const POOL: Property[] = [
  { eb: 74, id: 74, location: 'Центар', address: 'УЛ. А 1', price: 190000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy', features: ['паркинг'] },
  { eb: 78, id: 78, location: 'Центар', address: 'УЛ. Б 2', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', features: ['лифт'] },
  { eb: 84, id: 84, location: 'Центар', address: 'УЛ. В 3', price: 156000, bedrooms: 2, sqm: 64, size: '64 м²', service: 'buy', features: ['паркинг'] },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Г 4', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
  { eb: 90, id: 90, location: 'Центар', address: 'УЛ. Д 5', price: 180000, bedrooms: 3, sqm: 75, size: '75 м²', service: 'buy', features: ['лифт'] },
];

/** The rate of each flat, as the locale formats it (2.639 / 2.256 / …). */
export const RATE: Record<number, string> = {
  74: '2.639', 78: '2.256', 84: '2.438', 66: '1.734', 90: '2.400',
};

class PoolProps extends PropertyService {
  constructor(private rows: Property[], private taken: TakenProperty[] = []) { super('http://fake-feed'); }
  private filtered(opts: Record<string, unknown> = {}): Property[] {
    const loc = typeof opts.location === 'string' ? opts.location : undefined;
    const service = typeof opts.service === 'string' ? opts.service : undefined;
    const budget = opts.budget !== undefined ? Number(String(opts.budget).replace(/[^\d]/g, '')) : undefined;
    return this.rows.filter(p => {
      if (service && p.service && p.service !== service) return false;
      if (loc) {
        const want = areaKey(loc);
        const have = areaKey(p.location ?? '');
        if (have !== want && !(p.location ?? '').toLowerCase().includes(loc.toLowerCase())) return false;
      }
      if (opts.house === true && p.house !== true) return false;
      if (opts.house === false && (p.house === true || p.business === true || p.plac === true)) return false;
      if (opts.house === 'both' && (p.business === true || p.plac === true || p.studio === true)) return false;
      if (opts.business === true && p.business !== true) return false;
      if (opts.plac === true && p.plac !== true) return false;
      if (opts.plac !== true && p.plac === true) return false;
      if (opts.business !== true && opts.house === undefined && p.business === true) {
        // an untyped context does not silently surface business stock unless asked
        return false;
      }
      if (opts.bedrooms !== undefined && p.bedrooms !== opts.bedrooms) return false;
      if (opts.maxSqm !== undefined && (p.sqm === undefined || p.sqm > Number(opts.maxSqm))) return false;
      if (budget !== undefined && Number.isFinite(budget) && p.price !== undefined && p.price > budget) return false;
      return true;
    });
  }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getTakenByEb(eb: number): Promise<TakenProperty | undefined> { return this.taken.find(t => t.eb === eb); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  async locations(): Promise<string[]> { return [...new Set(this.rows.map(r => r.location).filter((x): x is string => !!x))]; }
  async placesNamedIn(_text: string): Promise<string[]> { return []; }
  async search(): Promise<Property[]> { return this.rows; }
  async closestMatches(opts: Record<string, unknown> = {}): Promise<Property[]> { return this.filtered(opts); }
  async candidates(opts: Record<string, unknown> = {}): Promise<Property[]> { return this.filtered(opts); }
  get healthy(): boolean { return true; }
}

export function seedCards(s: ChatSession, ebs: number[]): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [...ebs];
  s.slots.presentedIds = [...ebs];
  s.slots.askedEbs = [...ebs];
  s.slots.describedEbs = [...ebs];
  s.slots.servedSet = [...ebs];
  s.slots.lastServedEntities = ebs.map(id => ({ type: 'property' as const, propertyId: id }));
}

/** The pending action proposal of the 19:19 comparison: the visit for the
 *  pair [66, 78], recommended 66. */
export function seedProposal(s: ChatSession, ids: number[] = [66, 78], recommended = 66): void {
  seedCards(s, [78, 66, 74]);
  s.turnSeq = 3;
  s.pendingActionProposal = {
    action: 'book_visit',
    question: 'Дали да Ви го закажам разгледувањето за него, или сакате да го видите и другиот?',
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    recommended,
    alternatives: ids.filter(n => n !== recommended),
    propertyIds: [...ids],
    source: 'comparison',
  };
}

export function seedPromised(s: ChatSession): void {
  seedCards(s, [74, 78]);
  s.turnSeq = 3;
  s.pendingActionProposal = {
    action: 'present_set',
    question: 'Има уште 2 станови што одговараат. Дали би сакале да Ви ги покажам?',
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [78, 84],
    promisedSet: [78, 84],
    promisedAction: 'show_promised_set',
    source: 'remainder',
  };
}

export function makeClassHandler(prefix: string, rows: Property[] = POOL, taken: TakenProperty[] = []) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new PoolProps(rows, taken);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const offlineMap = new OfflineMapStore(cfg.skopjePoisDb);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: offlineMap.available ? offlineMap : undefined }),
  });
  let seq = 0;
  const run = async (
    seed: (s: ChatSession) => void,
    message: string,
  ): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `${prefix}-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  /** A multi-turn conversation on ONE session (for exact replay rows). */
  const runSeq = async (
    seed: (s: ChatSession) => void,
    messages: string[],
  ): Promise<{ replies: string[]; s: ChatSession }> => {
    const chatId = `${prefix}-seq-${++seq}`;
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
  return { run, runSeq, db, sessions, handler, sent };
}

export interface TypoRow {
  form: string;
  bucket: 'cyrillic' | 'latin' | 'english';
  variant: string;
  script: 'Cyrillic' | 'Latin';
  language: 'Macedonian' | 'English';
  rules: string[];
}

export interface TypoFile {
  class: string;
  rules: string[];
  variants: Record<string, Record<string, TypoRow[]>>;
}

export function loadTypoFile(cls: string): TypoFile {
  // Read from the repo root (not a bundled require): the compiled runner
  // bundles this file into dist-test/tests/, where a relative require points at
  // a non-existent dist-test/data copy. The data file lives in <root>/data.
  const file = path.resolve(process.cwd(), 'data', `lexicon-${cls}-typos.json`);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as TypoFile;
}

/** Every row of the class table: structural form × script × language ×
 *  lexicon variant × typo variant. */
export function tableRows(file: TypoFile): TypoRow[] {
  const out: TypoRow[] = [];
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const [form, entries] of Object.entries(file.variants[bucket] ?? {})) {
      for (const e of entries) {
        out.push({ ...e, form, bucket });
      }
    }
  }
  return out;
}

export function detectScriptOf(variant: string): 'Cyrillic' | 'Latin' {
  return /[\u0400-\u04FF]/u.test(variant) ? 'Cyrillic' : 'Latin';
}

export function ebsIn(text: string): number[] {
  return [...new Set([...text.matchAll(/Евидентен број (\d{1,5})(?!\d)/gu)].map(m => Number(m[1])))];
}

/** The numeral value a set-marker variant names (Cyrillic/Latin/English,
 *  fused spacing included), or undefined when the variant carries none. */
export function numeralOf(v: string): number | undefined {
  // Fold the sanctioned «дбе → две» / «dbe → dve» slip before reading the
  // numeral; the generated typo row names the same set as «две»/«dve».
  const folded = foldKnownTypos(v);
  // The rate unit carries a digit (m2/м²) that is not a set numeral.
  const l = folded.toLowerCase().replace(/(?:m|м)\s*[²2]/gu, ' ');
  if (/четири|цетири|chetiri|cetiri|four|(?<!\d)4(?!\d)/u.test(l)) return 4;
  if (/три|tri|three|(?<!\d)3(?!\d)/u.test(l)) return 3;
  if (/пет|pet|five|(?<!\d)5(?!\d)/u.test(l)) return 5;
  if (/дв[ае]|dv[ае]|dv[ae]|both|two|(?<!\d)2(?!\d)/u.test(l)) return 2;
  return undefined;
}

export function numbersIn(v: string): number[] {
  return [...v.matchAll(/\d{1,5}/gu)].map(m => Number(m[0]));
}
