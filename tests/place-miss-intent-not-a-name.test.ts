// GRAMMAR IS NOT A MAP GAP (the 2026-12-03 audit).
//
// The place-miss file is the appliance's weekly "which words does the map not
// know" list, and the 30-day audit (74,727 rows, 648 distinct names) found 33 of
// its 74 "names the map does not know" were the client's GRAMMAR: «KAJ» 141
// times, «ЗДРАВО» 39, «SEGA» 35, «SEGA NEKOJ» 25, «AKO SI CELOSNO POSVETENA» 26,
// «DUKJAN» 10, «MOMENTOV» 27 — 467 of the list's 754 turns. They got there
// because the readers that find nothing are GUESSES (the tail of a clause, the
// whole message read as one name) and every failed guess was written down as a
// place the map lacks; and they were offered to the FUZZY map lookup first,
// which is how «ЗДРАВО» bound the bar «Bidi Zdrav» and «VIDI» bound «Вода 93».
//
// The rule is the shared `looksLikePlaceName` (src/llm/lexicon/place.ts): peel
// the openers, then the HEAD word decides, plus a bare property noun and a
// `/command`. Three readers ask it the same question — the handler's
// `resolvePlace` (may this reach the map?), the recorder (may this be written?)
// and the digest (which lane?). The expectations below are the corpus itself,
// so the next regression shows up as a count, not as a hunch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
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
import { looksLikePlaceName } from '../src/llm/lexicon';
import {
  recordPlaceMiss, readPlaceMisses, flushPlaceMisses, setPlaceMissDir,
  looksPlaceShaped, namesNoPlace,
} from '../src/store/placeMisses';

// ── 1. THE PREDICATE, ON THE CORPUS'S OWN ROWS ─────────────────────────────

test('the client\'s grammar is not a name (the audit\'s top rows)', () => {
  const grammar = [
    'KAJ',                               // 141 turns — a preposition on its own
    'ЗДРАВО',                            // 39 — the greeting, bound to «Bidi Zdrav»
    'SEGA', 'SEGA NEKOJ', 'MOMENTOV',    // 35 / 25 / 27 — time adverbs
    'AKO SI CELOSNO POSVETENA',          // 26 — a whole clause
    'РАЗГЛЕДУВАВ',                       // 25 — "I was browsing"
    'ЗНАМ Д',                            // 25 — "I know t…"
    'SAMO PARI SEGDE. SEGA',             // 25
    'MNOGU DOBRA',                       // 25 — "very good"
    'samo vie rabotite taka',            // 12 — "only you work like that"
    'НАЈМАЛЦЕ ЦВЕ',                      // 11 — "at least"
    'DUKJAN', 'APARTMAN',                // 10 / 5 — the client's CATEGORY
    'MOZE MALCE PODALEKU',               // 6 — "maybe a bit farther"
    'ОСТАНАТИТЕ', 'KOLKAVO', 'KOLKAVO RASTOJANIE', 'POSLEDNIOT', 'PRVIOT',
    'ПОГОЛЕМ', 'ОДГОВАРА', 'ЗАВИСИ', 'ови', 'ВРСКА', 'ПРОДОЛЖИ', 'АЈДЕ',
    'MOZE KAJ RAMPA', 'ZNACI PODRUM', '/brain llm',
  ];
  for (const t of grammar) {
    assert.equal(looksLikePlaceName(t), false, `«${t}» is how the client speaks, not a place`);
    assert.equal(looksPlaceShaped(t), false, `«${t}» must not be ranked as a map gap`);
    assert.equal(namesNoPlace(t), true, `«${t}» names nothing and must not be written`);
  }
});

test('a name the map lacks is still a name (the gaps the list exists for)', () => {
  const gaps = [
    'маѓар', 'MADJAR MAALO', 'РАМПА КИСЕЛА ВОДА', 'лептокарија становите',
    'рампа', 'амбасадата', 'КАТОЛИШЧКА', 'bunjakovec debar maalo',
    'УНИВЕРЗАЛНА НЕГДЕ', 'црногорска амбасада бесе', 'olympicо' /* typo kept */,
    // A MIXED PHRASE KEEPS ITS NAME: a criteria word beside the place is not a
    // reason to lose the gap (the map really spells «Маџир Маало»).
    'MADJAR MAALO SO DVE', 'ДИМИТАР МИЛАДИНОВ СЕГА',
    // …and a place introduced by its own opener is still that place.
    'КАЈ БИСЕР АЕРОДРОМ', 'KISELA VODA KAJ RAMPA',
  ];
  for (const t of gaps) {
    assert.equal(looksLikePlaceName(t), true, `«${t}» is a name the map must learn`);
    assert.equal(namesNoPlace(t), false, `«${t}» names something and must be written`);
  }
  // The shape rule's own limits are unchanged (4 words, no digits).
  assert.equal(looksPlaceShaped('маѓар'), true);
  assert.equal(looksPlaceShaped('Маџар Маало 1'), false);
});

test('a three-letter acronym still binds — the rule refuses grammar, not length', () => {
  // The [23:00] capture: «кај СЈО» must keep working (see tests/acronym-sweep).
  for (const t of ['СЈО', 'УЈП', 'ГОБ', 'ТТК']) {
    assert.equal(looksLikePlaceName(t), true, `«${t}» is an institution the map carries`);
  }
  // …while a three-letter preposition is exactly what the rule is for.
  assert.equal(looksLikePlaceName('KAJ'), false);
});

// ── 2. THE WRITER: NO ROW FOR GRAMMAR, A ROW FOR THE GAP ───────────────────

test('the recorder writes the gap and drops the grammar around it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'place-intent-'));
  setPlaceMissDir(dir);
  const at = Date.now();
  for (const [i, t] of ['SEGA NEKOJ', 'ЗДРАВО', 'DUKJAN', 'MNOGU DOBRA', 'KAJ'].entries()) {
    recordPlaceMiss({ at: at + i, chatId: 'c1', text: t });
  }
  recordPlaceMiss({ at: at + 10, chatId: 'c1', text: 'лептокарија становите' });
  recordPlaceMiss({ at: at + 11, chatId: 'c1', text: 'MADJAR MAALO' });
  await flushPlaceMisses();
  const texts = (await readPlaceMisses()).map(r => r.text).sort();
  assert.deepEqual(texts, ['MADJAR MAALO', 'лептокарија становите'].sort(),
    `only rows that name a place may be written, got ${texts.join(' | ')}`);
});

// ── 3. THE REAL PIPELINE ───────────────────────────────────────────────────

const cfg = loadConfig();
const hasMap = !!cfg.skopjePoisDb && fs.existsSync(cfg.skopjePoisDb);

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Аеродром', address: 'ул. Аеродромска 1', price: 120000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'rent', lat: 41.9789, lon: 21.4570, geo_source: 'stored', details: '' },
] as Property[];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler(chatId: string) {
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.at(-1) ?? '';
  };
  return { handler, sessions, chatId, say };
}

// THE EXACT FIELD LINES the corpus rows came from. «PRV PAT DO SEGA NEKOJ MI BAA
// PARI ZA VAKVO NESTO» = "first time, until now nobody charged me for this
// thing": the extractor's «до» opener (a real proximity preposition) reads it as
// a place tail and produced «SEGA NEKOJ» (25 rows) and «SEGA» (35). The turn must
// write neither.
test('e2e: a message that names no place writes no map-gap row', { skip: !hasMap }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'place-intent-e2e-'));
  setPlaceMissDir(dir);
  const h = makeHandler('intent-1');
  await h.say('PRV PAT DO SEGA NEKOJ MI BAA PARI ZA VAKVO NESTO');
  await flushPlaceMisses();
  const misses = await readPlaceMisses();
  assert.deepEqual(misses.map(m => m.text), [],
    `grammar is not a gap: ${misses.map(m => m.text).join(' | ')}`);
});

// THE [09:38] LINE: the greeting and the grammatical «кај вас на страницата»
// must neither become a place nor displace the real one. The greeting reached
// the fuzzy map as «ЗДРАВО» and bound the bar «Bidi Zdrav» before the
// request-clause veto existed; that veto already holds this line TODAY, so this
// test is a guard rather than the failing-before case (tests 4/5 are those, and
// they fail with «SEGA | SEGA NEKOJ | SEGA NEKOJ MI | SEGA NEKOJ MI BAA» when
// the rule is removed). Its job is to keep the head rule from silencing the
// real place beside the greeting.
test('e2e: the greeting does not bind, and the place the client named still does', { skip: !hasMap }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'place-intent-e2e2-'));
  setPlaceMissDir(dir);
  const h = makeHandler('intent-2');
  await h.say('ЗДРАВО, ГЛЕДАВ ЕДНА КУЌА КАЈ ВАС НА СТРАНИЦАТА , КАЈ ОЛИМПИКО СО МЕСЕЧНА КИРИЈА');
  const s = h.sessions.get(h.chatId)!;
  const anchor = String(s.slots.poiAnchor ?? '');
  assert.match(anchor, /Олимпико/u,
    `the place he named is the anchor, got «${anchor}»`);
  assert.doesNotMatch(anchor, /Bidi|Zdrav/u, 'a greeting is not a geography');
  await flushPlaceMisses();
  const misses = await readPlaceMisses();
  assert.ok(!misses.some(m => /здраво|bidi|zdrav/iu.test(m.text)),
    `the greeting must not be logged as a map gap: ${misses.map(m => m.text).join(' | ')}`);
});
