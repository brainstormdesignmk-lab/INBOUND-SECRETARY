/**
 * INSPECTOR CLASS TABLE — THE AREA CRITERION vs THE LANDMARK ANCHOR
 * (Pattern 12, the 09:14 bug).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-area-criterion-typos.json.
 *
 *   area_criterion  → resolves to properties IN the named area (the row's own
 *                     ad text or naselba), never a landmark distance and never
 *                     a flat from a different area (Маџари is not Маџар Маало).
 *   landmark_anchor → resolves to properties NEAR the landmark, measured.
 *
 * The reported 09:14 replay is the «во Маџар Маало» area criterion.
 * Written BEFORE any fix. On the current tree it must fail.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../src/fsm/session';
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
import { canonicalFold } from '../src/llm/variants';
import { loadTypoFile, tableRows, detectScriptOf, ebsIn } from './class-table-harness';

const cfg = loadConfig();
const map = new OfflineMapStore(cfg.skopjePoisDb);
const hasMap = map.available;

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = [
  { eb: 91, id: 91, location: 'Центар', address: 'Гјуро Гјоновиќ Маџар Маало', details: 'Нов Никогаш Вселен Стан во Маџар Маало. Две Спални Соби.', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy' } as Property,
  { eb: 66, id: 66, location: 'Центар (населба)', address: 'Рузвелтова 51 2-10', details: 'Се продава Трособен Стан во центарот на Скопје.', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' } as Property,
  { eb: 43, id: 43, location: 'Маџари', address: 'Кипер Маркет', details: 'Се продава стан во Маџари.', price: 68300, bedrooms: 2, sqm: 48, size: '48 м²', service: 'buy' } as Property,
  { eb: 50, id: 50, location: 'Дебар Маало', address: 'Дебар Маало 5', details: 'Стан во Дебар Маало, нова зграда.', price: 160000, bedrooms: 2, sqm: 65, size: '65 м²', service: 'buy' } as Property,
  { eb: 52, id: 52, location: 'Капиштец', address: 'Капиштец 2', details: 'Стан во Капиштец.', price: 145000, bedrooms: 2, sqm: 58, size: '58 м²', service: 'buy' } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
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
  let seq = 0;
  const run = async (message: string): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-area-${++seq}`;
    const s = freshSession('test', chatId);
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  const say = async (chatId: string, message: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return sent.join('\n');
  };
  return { run, say, sessions };
}

/** The area a variant names, by its canonical key (script- and typo-neutral). */
function areaOf(variant: string): 'Маџар Маало' | 'Центар' | 'Капиштец' | 'Дебар Маало' | 'landmark' | undefined {
  const f = canonicalFold(variant);
  const raw = variant.toLowerCase();
  const hay = `${f} ${raw}`;
  if (/католи[чц]ка|katoli[ch]ka|katoli[ch]ka|catholic/iu.test(hay)) return 'landmark';
  // «мадзир» is the Cyrillic дз spelling of the same sound as џ; the helper's
  // first regex missed it, so a valid product match was reported as unknown.
  if (/маџар|маџир|мадзар|мадзир|маджар|магир|madzhar|madzar|madzir|maǵir|magjir/iu.test(hay)) return 'Маџар Маало';
  if (/капиштец|капистец|kapishtec|kapistec/iu.test(hay)) return 'Капиштец';
  if (/дебар|debar/iu.test(hay)) return 'Дебар Маало';
  if (/центар|centar/iu.test(hay)) return 'Центар';
  return undefined;
}

const EXPECTED_IN_AREA: Record<string, number[]> = {
  'Маџар Маало': [91],          // EB 43 is Маџари, NOT Маџар Маало; EB 66 is Центар
  'Центар': [91, 66],           // the flats that ARE in Центар (EB 43 and EB 50 are not)
  'Капиштец': [52],
  'Дебар Маало': [50],
};

const file = loadTypoFile('area-criterion');
const rows = tableRows(file);

test('area-criterion class table: every row resolves IN the area or NEAR the landmark', async (t) => {
  const h = makeHandler();
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      const kind = areaOf(row.variant);
      assert.ok(kind, `the variant names an area or a landmark: ${label}`);
      if (row.form === 'area_criterion') {
        assert.ok(kind !== 'landmark', `an area row is not a landmark anchor: ${label}`);
        const prefix = row.bucket === 'english' ? 'DO YOU HAVE A FLAT ' : 'ИМАВТЕ ЕДЕН СТАН ';
        const { reply, s } = await h.run(prefix + row.variant);
        const expected = EXPECTED_IN_AREA[kind]!;
        const served = ebsIn(reply);
        assert.ok(served.length > 0, `the area criterion serves the flats IN ${kind}: ${label} → ${reply.slice(0, 200)}`);
        assert.ok(served.every(eb => expected.includes(eb)),
          `only flats IN ${kind} are served (expected ${expected.join(',')}), never a flat from another area: ${label} → ${JSON.stringify(served)} reply=${reply.slice(0, 200)}`);
        // The area is never measured as if it were a landmark anchor.
        assert.ok(!/на\s+\d+\s*(?:m|м)\s+од\s+/iu.test(reply),
          `an area criterion is not a landmark distance: ${label} → ${reply.slice(0, 200)}`);
        assert.ok(!(s.slots.poiAnchor && areaOf(s.slots.poiAnchor) === kind),
          `the area is not stored as a landmark anchor: ${label} → poiAnchor=${s.slots.poiAnchor}`);
      } else {
        if (!hasMap) continue;
        const { reply: r1, s: s1 } = await h.run(`SAKAM DA KUPAM STAN ${row.variant}`);
        const anchors = [s1.slots.poiAnchor, ...(s1.slots.streetAnchors ?? [])]
          .filter((x): x is string => typeof x === 'string' && x.length > 0);
        let point: { lat: number; lon: number } | undefined;
        for (const a of anchors) {
          const hit = lm.findPlace(a) ?? map.geocodeAddress(a);
          if (hit) { point = { lat: hit.lat, lon: hit.lon }; break; }
        }
        assert.ok(point, `the landmark anchor resolves on the map: ${label} → anchors=${JSON.stringify(anchors)} reply=${r1.slice(0, 160)}`);
        assert.equal(s1.pendingActionProposal, undefined, `a landmark anchor asks for no area proposal: ${label}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('09:14 replay: «ИМАВТЕ … СТАН ВО МАЏАР МААЛО» serves the flat IN Маџар Маало, never Маџари', async () => {
  const h = makeHandler();
  const chatId = 'ct-area-replay-0914';
  h.sessions.set(freshSession('test', chatId));
  const r1 = await h.say(chatId, 'ИМАВТЕ И ЕДЕН ИНТЕРЕСЕН СТАН ВО МАЏАР МААЛО');
  const ebs = ebsIn(r1);
  assert.deepEqual(ebs, [91],
    `turn 1 serves EB 91 (the flat IN Маџар Маало), never EB 43 from Маџари: ${r1.slice(0, 220)}`);
  const r2 = await h.say(chatId, 'НЕ МУ ГО УПАМТИВ БРОЈОТ, ВО НОВА ЗГРАДА.');
  assert.ok(ebsIn(r2).every(n => n === 91) && !/на\s+\d+\s*(?:m|м)\s+од\s+/iu.test(r2),
    `turn 2 keeps the area's flat (EB 91) and never measures Маџар Маало as a landmark: ${r2.slice(0, 220)}`);
});

test('09:14 absence: when no flat is IN Маџар Маало, the reply says so or names the other area — never as if it were there', async () => {
  // The field capture had no flat in Маџар Маало: the nearest was in Центар,
  // 2.6 km away. The reply must make the different area clear.
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const rows = ROWS.filter(p => p.eb !== 91);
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
  const chatId = 'ct-area-replay-0914-absent';
  sessions.set(freshSession('test', chatId));
  sent.length = 0;
  await handler.handle('test', chatId, 'ИМАВТЕ И ЕДЕН ИНТЕРЕСЕН СТАН ВО МАЏАР МААЛО');
  const reply = sent.join('\n');
  assert.ok(!/на\s+\d+\s*(?:m|м)\s+од\s+Маџар Маало/iu.test(reply),
    `the area is not treated as a landmark and measured: ${reply.slice(0, 220)}`);
  const ebs = ebsIn(reply);
  if (ebs.length > 0) {
    assert.ok(/(?:нема|не\s+имам|немаме|во\s+друг|на\s+друга|друга\s+локација|во\s+Центар|in\s+Centar|not\s+in|another\s+area)/iu.test(reply),
      `a flat from another area is never served as if it were IN Маџар Маало: ${reply.slice(0, 220)}`);
  }
});
