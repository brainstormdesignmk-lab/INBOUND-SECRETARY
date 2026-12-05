// «ПОКАЖИ УШТЕ ШТО ИМА» IS THE ANSWER TO HER OWN «Има уште 4 …»
// (the operator's [08:19] TUI simulation, 2026-12-05)
//
//   [08:19] ЛИНА: … Има уште 4 станови кои одговараат на Вашите барања.
//                  Дали би сакале да Ви ги покажам?
//   [08:19] КЛИЕНТ: ПОКАЖИ УШТЕ ШТО ИМА
//   [08:19] ЛИНА: Во Карпош III во моментов немам активни понуди во таа
//                  категорија. Можам да Ви покажам нешто слично на друго
//                  место — дали сакате?
//   route-drift-2026-12-05: predicted WHERE_IS / actual PRICE_EXTREME
//
// The four rows the note counted were still on the ladder. Three defects:
//
//  1. `detectMoreStockRequest` never read the show-MORE family. Its showRest
//     arm demanded the rest OBJECT immediately after the verb and carried a
//     lookbehind that can never pass across an intervening word, so even
//     «ПОКАЖИ ГИ И ОСТАНАТИТЕ» — which AGENTS.md claimed was covered — was
//     false. «ПОКАЖИ УШТЕ ШТО ИМА» then fell to the price lanes.
//  2. The price-extreme lane's entry gate (`detectPriceExtremeAsk` +
//     `unrankedStockAsk`) stands down only while NO criteria are banked: the
//     capture's funnel had a budget, so `unrankedStockAsk` was false and the
//     LIST lane answered a continuation with its empty-pool line.
//  3. The routing mirror's WHERE_IS row had no more-stock stand-down, while
//     the executor's where-is lane already declined the same text
//     (`mentionsMore` + no proximity anchor) — so the prediction disagreed
//     with the executor even before the serve was wrong.
//
// The contract this file pins:
//   a. the show-more family is the MORE_STOCK lane in every word order and
//      both scripts, and «ПОКАЖИ ГИ СИТЕ» (the whole-list ask) stays out;
//   b. the answer to the offer serves rows from the remainder the note named —
//      never the «немам активни понуди» line over stock that is still queued;
//   c. a re-show («уште еднаш») and an availability question are not more-ask.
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
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { detectFeeNag, detectMoreStockRequest } from '../src/llm/deterministic';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

// Six two-bedroom flats in Карпош III: the funnel serves a pair and the note
// must count exactly the FOUR rows left on the ladder (the capture's number).
const ROWS: Property[] = [
  { eb: 901, id: 901, location: 'Карпош III', address: 'Ул. А 1', price: 100000, service: 'buy', bedrooms: 2, sqm: 52, details: 'Двособен стан.' },
  { eb: 902, id: 902, location: 'Карпош III', address: 'Ул. Б 2', price: 105000, service: 'buy', bedrooms: 2, sqm: 55, details: 'Двособен стан.' },
  { eb: 903, id: 903, location: 'Карпош III', address: 'Ул. В 3', price: 110000, service: 'buy', bedrooms: 2, sqm: 58, details: 'Двособен стан.' },
  { eb: 904, id: 904, location: 'Карпош III', address: 'Ул. Г 4', price: 115000, service: 'buy', bedrooms: 2, sqm: 60, details: 'Двособен стан.' },
  { eb: 905, id: 905, location: 'Карпош III', address: 'Ул. Д 5', price: 120000, service: 'buy', bedrooms: 2, sqm: 62, details: 'Двособен стан.' },
  { eb: 906, id: 906, location: 'Карпош III', address: 'Ул. Е 6', price: 125000, service: 'buy', bedrooms: 2, sqm: 64, details: 'Двособен стан.' },
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://feed-not-used'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(p => p.id === id); }
  async locations(): Promise<string[]> { return [...new Set(this.rows.map(r => r.location ?? '').filter(Boolean))]; }
  get healthy(): boolean { return true; }
}

function makeHandler(): { handler: InboundHandler; sessions: SessionStore; sent: string[]; db: Db } {
  const db = new Db(':memory:');
  const cfg = loadConfig();
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
  const llm = new FailingLlm();
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(llm, cfg, properties),
    responder: new Responder(llm, cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  return { handler, sessions, sent, db };
}

/** Drive the real funnel until the pair is on the table and her remainder note
 *  counted the four rows the ladder still has. */
async function presentPair(
  handler: InboundHandler, sessions: SessionStore, sent: string[], chatId: string,
): Promise<{ first: number[]; remaining: number[] }> {
  await handler.handle('test', chatId, 'БАРАМ ДВОСОБЕН СТАН ВО КАРПОШ III ЗА КУПУВАЊЕ ДО 200 000 ЕВРА');
  let s = sessions.get(chatId)!;
  for (const answer of ['ДО 200 000 ЕВРА', 'СЕ ЕДНО КОЛКУ СОБИ']) {
    if ((s.slots.currentBatch?.length ?? 0) >= 2) break;
    await handler.handle('test', chatId, answer);
    s = sessions.get(chatId)!;
  }
  const first = (s.slots.currentBatch ?? []).slice();
  assert.equal(first.length, 2, `a pair must be on the table: ${JSON.stringify(first)}`);
  const note = sent[sent.length - 1] ?? '';
  assert.match(note, /Има уште 4 станови кои одговараат на Вашите барања\./u,
    `the note counts the ladder's own four rows: ${note}`);
  assert.ok(s.slots.moreOfferPending?.length === 4,
    `the offer is armed with its four rows: ${JSON.stringify(s.slots.moreOfferPending)}`);
  return { first, remaining: (s.slots.moreOfferPending ?? []).slice() };
}

// ── a. the family, both scripts, every word order ──────────────────────────
test('detector: the show-MORE family fires; the whole-list and one-flat asks do not', () => {
  for (const text of [
    'ПОКАЖИ УШТЕ ШТО ИМА',              // the [08:19] capture
    'ПОКАЖИ УШТЕ',
    'УШТЕ ПОКАЖИ',
    'ДАЈ МИ УШТЕ ШТО ИМАШ',
    'ПОКАЖИ МИ УШТЕ НЕШТО',
    'ПОКАЖИ ГИ И ОСТАНАТИТЕ',           // AGENTS.md claimed it; the arm was dead
    'ПОКАЖИ ГИ ОСТАНАТИТЕ',
    'ПОКАЖИ ГО ОСТАНАТИОТ',
    'ДАЈ ГИ ДРУГИТЕ',
    'ПОКАЖИ ШТО ДРУГО ИМА',
    'ШТО ДРУГО ИМАШ ?',
    'DAJ MI USTE STO IMAS',
    'POKAZI GI OSTANATITE',
    'IMATE LI USTE',
    'ШТО УШТЕ ИМАТЕ ?',
    // THE OWNER'S 2026-12-05 SWEEP — every way the same ask comes in, not the
    // one wording the capture used.
    'ДАЈ ДА ВИДАМ ШТО ИМАШ ?',
    'САКАМ ДА ВИДАМ СЕ ШТО ИМА',
    'САКАМ ДА ВИДАМ ШТО ИМАШ',
    'АЈДЕ ПОГОДИ МЕ , САКАМ ДА ВИДАМ СЕ ШТО ИМА',
    'АЈДЕ ПОГОДИ МЕ',
    'ПРЕЗЕНТИРАЈ МИ',
    'ПРЕЗЕНТИРАЈ МИ ШТО ИМАШ',
    'ПРЕЗЕНТИРАЈ ГИ ОСТАНАТИТЕ',
    'ПОКАЖИ МИ ШТО ИМАШ',
    'ПОКАЖИ МИ СЕ ШТО ИМА',
    'ПОКАЖИ МИ ЈА ПОНУДАТА',
    'ПОКАЖИ ГИ СИТЕ ШТО ИМАШ',
    // «ги сите» as the OBJECT is the batch («show them all»); «сите станови»
    // is the whole-list page and stays out (the negative table below).
    'ПОКАЖИ ГИ СИТЕ',
    'ПОКАЖИ ГИ ДРУГИТЕ',
    'САКАМ ДА ГИ ВИДАМ СИТЕ',
    'КАЖИ МИ ШТО ИМАШ',
    'ШТО ИМАШ ?',
    'DAJ DA VIDAM STO IMAS',
    'SAKAM DA VIDAM SE STO IMA',
    'PREZENTIRAJ MI',
    'POKAZI MI SE STO IMAS',
    // …AND THEIR TYPOS (one-letter slips land on the same lane)
    'ПРКАЖИ УШТЕ ШТО ИМА',
    'ПОКАКИ УШТЕ ШТО ИМА',
    'POKAZI USHE STO IMA',
    'DAJ MI DA VIDAM STO IMASHE',
    'PREZENTIRAJMI',
  ]) {
    assert.equal(detectMoreStockRequest(text), true, `«${text}» asks for more stock`);
  }
  for (const text of [
    'ДАЛИ Е УШТЕ ДОСТАПНА ?',
    'ПРОВЕРИ ДАЛИ ЈА ИМА УШТЕ , И АКО Е ДОСТАПНА БИ САКАЛ ДА ЈА ПОСЕТАМ',
    // «ги сите» (object, clause-final) is the batch and lives in the positive
    // table above; the whole-list page names the STOCK after it and stays out.
    'ПОКАЖИ ГИ СИТЕ СТАНОВИ',
    // A direction/other-area ask is the WIDEN lane, never «the rest of this
    // batch» (capture-0342's «DAJ MI STO IMAS PODALEKU» — reading it here made
    // the price gate stand down and swallowed the farther pair).
    'DAJ MI STO IMAS PODALEKU',
    'ПОКАЖИ МИ СТАНОВИ ВО ДРУГА НАСЕЛБА',
    'ПОКАЖИ МИ ГО УШТЕ ЕДНАШ',          // a re-show of ONE flat
    'ПОКАЖИ МИ ДАЛИ Е УШТЕ ДОСТАПНА',   // an availability question
    // A REJECTION OWNS THE TURN (tests/gone-alternatives.test.ts): «дај други»
    // after a dislike is the rejection ladder's widen, never MORE_STOCK on the
    // same drained search — the ladder must not be answered with its own drain.
    'NE MI SE DOPAGAAT, DAJ DRUGI',
    'не ми се допаѓаат, покажи ги другите',
    'УШТЕ КОЛКУ ВРЕМЕ Е ДО ВИДУВАЊЕТО ?',
    'КОЈА Е ЦЕНАТА НА 904 ?',
    // A FEATURE ASK ABOUT ONE FLAT IS NOT THE STOCK: «што има станот», «што
    // има во станот»; the seeing wish without a stock object is the VISIT.
    'ПОКАЖИ МИ ШТО ИМА ВО СТАНОТ',
    'ПОКАЖИ МИ ШТО ИМА СТАНОТ',
    'САКАМ ДА ГО ВИДАМ СТАНОТ',
    'ПОКАЖИ МИ ЈА ЦЕНАТА',
    // A third-person «што има?» can be the same feature ask — only the second
    // person («што имаш/имате?») is the stock question.
    'ШТО ИМА ?',
  ]) {
    assert.equal(detectMoreStockRequest(text), false, `«${text}» is not a more-stock ask`);
  }
});

// The nag grammar's viewing-noun family contains «покаж-» and its universal
// arm contains «сите», so a stock command used to be read as "all agencies
// show for free" and burned a visit-fee rung (FEE_PUSH:fast) — the e2e below
// asserts the serve, this asserts the fee counter's door is shut.
test('a show-more command is not a fee nag', () => {
  for (const text of ['ПОКАЖИ ГИ СИТЕ', 'ПОКАЖИ ГИ ДРУГИТЕ', 'ПОКАЖИ УШТЕ ШТО ИМА', 'САКАМ ДА ГИ ВИДАМ СИТЕ']) {
    assert.equal(detectFeeNag(text), false, `«${text}» is a stock command, not resistance`);
  }
  // …and real fee traffic still climbs (the same vocabulary, a charge claim).
  assert.equal(detectFeeNag('SITE AGENCII PRAVAT POSETI BESPLATNO'), true);
  assert.equal(detectFeeNag('USTE MI BARATE PARI'), true);
});

// ── b. e2e: the offer's answer serves the remainder, never an absence ──────
const WORDINGS = [
  'ПОКАЖИ УШТЕ ШТО ИМА',
  'ПОКАЖИ УШТЕ',
  'ДАЈ МИ УШТЕ ШТО ИМАШ',
  'ПОКАЖИ ГИ И ОСТАНАТИТЕ',
  'ПОКАЖИ ШТО ДРУГО ИМА',
  'DAJ MI USTE STO IMAS',
  // the owner's 2026-12-05 wordings, end to end (the detector table proves the
  // lane; these prove the SERVE was not intercepted on the way)
  'ДАЈ ДА ВИДАМ ШТО ИМАШ ?',
  'АЈДЕ ПОГОДИ МЕ , САКАМ ДА ВИДАМ СЕ ШТО ИМА',
  'ПРЕЗЕНТИРАЈ МИ',
  'ПОКАЖИ ГИ СИТЕ',                      // the armed answer, not the list page
  'ПРКАЖИ УШТЕ ШТО ИМА',
  'POKAZI MI SE STO IMAS',
];
for (const [n, wording] of WORDINGS.entries()) {
  test(`e2e [08:19]: «${wording}» serves the four rows the note counted`, async () => {
    const { handler, sessions, sent, db } = makeHandler();
    const chatId = `remainder-${n}-${wording.length}`;
    const { first, remaining } = await presentPair(handler, sessions, sent, chatId);

    await handler.handle('test', chatId, wording);
    const reply = sent[sent.length - 1] ?? '';
    const s = sessions.get(chatId)!;

    assert.ok(!/немам активни понуди|нема активни понуди|немам недвижност/u.test(reply),
      `the queued rows are not denied: ${reply}`);
    assert.match(reply, /Евидентен број/u, `a remainder card is served: ${reply}`);
    assert.ok((s.slots.currentBatch ?? []).length >= 1,
      `the batch advanced: ${JSON.stringify(s.slots.currentBatch)}`);
    for (const id of s.slots.currentBatch ?? []) {
      assert.ok(remaining.includes(id),
        `EB ${id} is one of the rows the note counted (${JSON.stringify(remaining)}): ${reply}`);
      assert.ok(!first.includes(id), `EB ${id} was already on the table: ${reply}`);
    }
    db.close();
  });
}
