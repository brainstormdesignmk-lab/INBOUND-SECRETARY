// A TYPO, A PAIR, AND THE FLAT AT THE TYPO'D PLACE (the [13:31] capture).
//
// «САКАМ ДА КУПАМ СТАН ОКОЛУ ДРЖАВНА БОЛНИЦА ИЛИ ЗЊЛЕНО ПАЗАРШЕ» named TWO
// places. Only ДРЖАВНА БОЛНИЦА anchored, so the radius covered that hospital
// alone and the flat at Зелено Пазарче (ЕБ 51) was never a candidate:
// «Еве ги најблиските опции до Клинички центар» — one place, half the question.
//
// The second word was never the problem («пазарше» folds into «пазарче» through
// the map's sh/ch sound key). «ЗЊЛЕНО» is «Зелено» with ONE slip — `е` typed as
// `њ`, neighbours on the MK layout — and the phrase still missed, because «њ»
// turns into the DIGRAPH `nj`: the Latin words compared are «znjleno» (7) and
// «zeleno» (6), two edits apart, while the Cyrillic ones are one apart. The
// general repair (fold a palatal's digraph before counting slips) lives in
// geo/offlineMap, in the maps checkout; here the reviewed spelling is written
// down in the handler's PLACE_CANON.
//
// A FATTER BUDGET WAS TRIED FIRST AND MEASURED WRONG, which is why this is a
// reviewed spelling and not a two-edit allowance: two slips anchored «MADJAR
// MAALO» on «Марјан-Кооп» (the same four-of-six letters a real typo shares) and
// let the bare venue word «центарот» bind a bus stop — the map's own contract
// test caught it. One slip per word stays.
//
// The pair, however, is the general contract: whatever two places a message
// names, both must anchor — not just the one that happens to be spelled right.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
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
import { InboundHandler, poiNameCoversClientWords } from '../src/handlers/inbound';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore, wordsAlmostEqual } from '../src/geo/offlineMap';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();
const hasMap = !!cfg.skopjePoisDb && fs.existsSync(cfg.skopjePoisDb);

// ── 1. THE BUDGET STAYS ONE SLIP ───────────────────────────────────────────

test('a palatal counts as ONE letter, so «њ» for «е» is a single slip', () => {
  // «њ» → `nj` is the transliteration, not the client's second mistake: the
  // field word is «зњлено» (з-њ-л-е-н-о) against «зелено», ONE substituted letter
  // that used to cost two.
  assert.equal(wordsAlmostEqual('зњлено', 'зелено'), true, 'one substituted letter');
  assert.equal(wordsAlmostEqual('Зелено', 'ЗЊЛЕНО'), true, 'and in the other direction');
  // FOLDING MUST NOT CONNECT WORDS THE BUDGET REFUSED: these pairs are unchanged
  // by the fold, and each is a different place.
  assert.equal(wordsAlmostEqual('маџар', 'марјан'), false);
  assert.equal(wordsAlmostEqual('центарот', 'центар'), false);
  assert.equal(wordsAlmostEqual('петар', 'петар'), true);
});

test('one slip per word — never two, and short words stay exact', () => {
  // One substitution, one insertion, one transposition: all the same word.
  assert.equal(wordsAlmostEqual('католичка', 'католицка'), true);
  assert.equal(wordsAlmostEqual('бунјаковац', 'буњаковец'), true);
  // TWO slips are a different word as often as the same one — the widening that
  // was tried and rejected here (see the file header).
  assert.equal(wordsAlmostEqual('маџар', 'марјан'), false, 'this is «Марјан-Кооп», not «Маџар Маало»');
  assert.equal(wordsAlmostEqual('центарот', 'центар'), false, 'a definite article is not a typo');
  assert.equal(wordsAlmostEqual('кам', 'кан'), false, 'three letters are never a typo match');
  assert.equal(wordsAlmostEqual('петар', 'петар'), true);
});

test('the anchor binds the typo the field typed, every spelling of it', { skip: !hasMap }, async () => {
  // The reviewed spelling lives in the handler (PLACE_CANON), so the assertion
  // goes through the resolver the handler really uses — the map's own fuzzy
  // pass cannot reach it (see the header: `nj` is two edits from `zeleno`).
  const h = makeHandler('typo-spellings');
  const resolve = (h.handler as unknown as {
    resolvePlace: (n: string, s: string) => { name: string; type: string } | undefined;
  }).resolvePlace;
  const full = 'САКАМ СТАН ОКОЛУ ЗЊЛЕНО ПАЗАРШЕ';
  for (const typed of ['ЗЊЛЕНО ПАЗАРШЕ', 'Зњено Пазарше', 'Зњено Пазарче', 'ЗЊЛЕНО пазарше',
    'ЗЕЛЕНО ПАЗАРШЕ', 'Зелено Пазарче']) {
    const hit = resolve.call(h.handler, typed, full);
    assert.ok(hit, `«${typed}» must reach the map`);
    assert.equal(hit!.name, 'Зелено Пазарче', `«${typed}» → ${hit!.name}`);
  }
  // THE GUARD AGREES WITH THE BINDING — one budget, one scale. «њ» is ONE
  // Cyrillic letter that transliterates to the digraph `nj`, so the pair used to
  // be two Latin edits apart and the guard refused the row the table had just
  // named; folding the palatal first makes both readers say the same thing.
  assert.equal(poiNameCoversClientWords('ЗЊЛЕНО ПАЗАРШЕ', 'Зелено Пазарче', 'Bus stop'), true,
    'the coverage guard must accept the same row the anchor bound');
  // …and the MAP now reaches it on its own, through the digraph-aware slip
  // comparison (geo/offlineMap: foldPalatalDigraphs). The reviewed row stays for
  // the spellings the letters alone cannot carry («Зњено Пазарше»).
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: map });
  assert.equal(lm.findPlace('зњлено')?.name, 'Зелено Пазарче',
    'the one-letter slip binds without the reviewed row too');
  map.close();
});

// ── 2. THE PAIR (the real pipeline) ────────────────────────────────────────

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

// TWO flats, one at each place the client named — the shape of the capture:
// ЕБ 51 sits at Зелено Пазарче, ЕБ 84 in Центар (the Државна/Клинички центар side).
const ROWS: Property[] = [
  { eb: 51, id: 51, location: 'Зелено Пазарче', address: 'ул. Зелено Пазарче 2', price: 115000, bedrooms: 3, sqm: 62, size: '62 м²', service: 'buy', lat: 42.0075, lon: 21.4660, geo_source: 'stored', details: '' },
  { eb: 84, id: 84, location: 'Центар', address: 'ул. Црногорска 4', price: 117000, bedrooms: 3, sqm: 48, size: '48 м²', service: 'buy', lat: 41.9975, lon: 21.4320, geo_source: 'stored', details: '' },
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

test('e2e: both named places anchor, so the flat at the typo\'d one can be served', { skip: !hasMap }, async () => {
  const h = makeHandler('pair-typo');
  await h.say('САКАМ ДА КУПАМ СТАН ОКОЛУ ДРЖАВНА БОЛНИЦА ИЛИ ЗЊЛЕНО ПАЗАРШЕ');
  const s = h.sessions.get(h.chatId)!;
  const anchors = (s.slots.poiPlaces ?? []).map(p => p.name);
  const one = String(s.slots.poiAnchor ?? '');
  const names = anchors.length > 0 ? anchors : [one];
  assert.ok(names.some(n => /Зелено Пазарче/u.test(n)),
    `the typo'd place must anchor: ${JSON.stringify({ anchors, anchor: one })}`);
  assert.ok(names.some(n => /Клинички центар|Државна/u.test(n)),
    `…beside the place that already bound: ${JSON.stringify({ anchors, anchor: one })}`);

  const reply = await h.say('ТРОСОБЕН ДО 180000');
  assert.match(reply, /Евидентен број 51/u,
    `the flat AT the typo'd place must be in the pair: ${reply}`);
});
