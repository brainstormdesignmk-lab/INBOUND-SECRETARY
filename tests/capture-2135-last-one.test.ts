/**
 * THE [21:35] LIVE CAPTURE (2026-12-02) — «POKAZI MI GO I POSLEDNIOT».
 *
 *   [20:33] SAKAM DA KUPAM STAN KAJ BUNJAKOVEC ILI VO AERODROM
 *   [20:34] TROSOBEN STAN MI TREBA , DO 1900E ZA KVADRAT
 *   [20:34] ЛИНА: … две карти … «Има уште еден стан кој одговара на Вашите
 *                 барања. Дали би сакале да продолжам со листата?»
 *   [20:35] POKAZI MI GO I POSLEDNIOT            → route FALLTHROUGH
 *   [20:40] ЛИНА: «Направив избор на неколку интересни варијанти кои
 *                 одговараат на Вашите критериуми, па дали да одбереме термин
 *                 за нивна посета?»                                    ✗
 *
 * He asked for the ONE flat she had just said she still had, and the turn
 * served no card at all. The log shows the whole failure: `[route?] → FALLTHROUGH`
 * (no lane read the shape), `[classify] LLM failed: classify deadline 8000ms
 * exceeded` (the turn depended on the model), then the model's answer was an
 * OWNER/CONTACT ASK — blocked by the presentation-state guard — so the guard
 * served the state's bank fallback («Направив избор на неколку…»), a visit
 * question over a flat that was never shown.
 *
 * The rule pinned here:
 *   1. «POKAZI MI GO I POSLEDNIOT» (and its siblings — «ПОКАЖИ ГО ПОСЛЕДНИОТ»,
 *      «И ПОСЛЕДНИОТ», «ДАЈ МИ ГО ПОСЛЕДНИОТ», «последниот што го имате»)
 *      is a STOCK ask for the ladder's last remaining row. It is owned
 *      DETERMINISTICALLY: the turn must not reach the LLM, and it must serve
 *      the row the note promised.
 *   2. The referent is the LADDER's remainder, not the promise's one-turn arm:
 *      the same words two turns later still mean the last unshown flat.
 *   3. The words that only LOOK the same keep their own lanes: a top-floor
 *      question («DALI E NA POSLEDNIOT?», «POSLEDEN SPRAT?») and «последен
 *      пат» (last time) are NOT stock asks.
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
import { detectLastOneAsk } from '../src/llm/deterministic';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(p => p.id === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(p => p.eb === eb); }
  async getAllEbs(): Promise<number[]> { return this.rows.map(r => r.eb); }
  async locations(): Promise<string[]> { return [...new Set(this.rows.map(r => r.location ?? ''))]; }
  get healthy(): boolean { return true; }
}

// Three three-room flats in Аеродром: the pair goes out, ONE is left — the
// live capture's «Има уште еден стан кој одговара на Вашите барања». Every
// rate sits INSIDE the ask's 1.900 €/м² cap (the price of a row is data, and
// the cap is what makes the ladder three deep: a row over it never enters the
// carve, so the remainder would be empty and the note absent).
const ROWS: Property[] = [
  // Storeys: 3 of 5 — the floor question below has a real answer either way.
  { eb: 82, id: 82, location: 'Аеродром', address: 'Јане Сандански 35', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy', floor: 3, totalFloors: 5 }, // 1.857 €/m²
  { eb: 88, id: 88, location: 'Аеродром', address: 'Јане Сандански 25', price: 128000, bedrooms: 3, sqm: 68, size: '68 м²', service: 'buy', floor: 3, totalFloors: 5 }, // 1.882 €/m²
  { eb: 90, id: 90, location: 'Аеродром', address: 'Јане Сандански 21', price: 115000, bedrooms: 3, sqm: 62, size: '62 м²', service: 'buy', floor: 3, totalFloors: 5 }, // 1.855 €/m²
];

function makeHandler(rows: Property[] = ROWS, id = 'last-one') {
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
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
  });
  const say = async (m: string): Promise<string> => {
    const before = sent.length;
    await handler.handle('test', id, m);
    return sent.slice(before).join('\n');
  };
  return { say, sessions, chatId: id };
}

/** The live capture's own opening: the market and the area, then the size and
 *  the per-m² cap. The funnel answers the first with a question (no area yet)
 *  and the pair goes out on the second (discovery → presentation). */
const OPENING = ['SAKAM DA KUPAM STAN VO AERODROM', 'TROSOBEN STAN MI TREBA , DO 1900E ZA KVADRAT'];
const SEARCH = OPENING[OPENING.length - 1]!;

async function servePair(say: (m: string) => Promise<string>): Promise<string> {
  let reply = '';
  for (const m of OPENING) reply = await say(m);
  return reply;
}

test('[21:35] the last-one ask is read in every spelling and both scripts', () => {
  for (const text of [
    'POKAZI MI GO I POSLEDNIOT',
    'pokazi mi go i posledniot',
    'ПОКАЖИ МИ ГО И ПОСЛЕДНИОТ',
    'ПОКАЖИ ГО ПОСЛЕДНИОТ',
    'DAJ MI GO POSLEDNIOT',
    'I POSLEDNIOT',
    'и последниот',
    'ДА, ПОСЛЕДНИОТ',
    'SAMO POSLEDNIOT',
    'POSLEDNIOT OD LISTATA',
    'POKAZI MI JA POSLEDNATA',
    'DAJ GI POSLEDNITE',
    // a relative clause must not hide the object
    'POKAZI MI GO POSLEDNIOT STO GO IMATE',
    // THE [22:50] FIELD CAPTURE: «KAZI MI ZA POSLEDNIOT» was answered by the
    // LLM-less fallback with a Vodno card 600 m from Beverly Hills. A tell-about
    // verb is an ask for the same flat the show/give family names.
    'KAZI MI ZA POSLEDNIOT',
    'КАЖИ МИ ЗА ПОСЛЕДНИОТ',
    'RASKazi mi za posledniot',
    'OPISI MI GO POSLEDNIOT',
  ]) {
    assert.equal(detectLastOneAsk(text), true, `the last remaining flat must be read: ${text}`);
  }
  // A TOP FLOOR is not a flat, and «последен пат» is a time.
  for (const text of [
    'DALI E NA POSLEDNIOT ?',
    'DALI E POSLEDEN SPRAT ?',
    'POSLEDEN SPRAT ?',
    'NA POSLEDNIOT KAT ?',
    'POSLEDEN PAT',
    'posleden pat se dogovorivme',
    // «каталог» carries a «кат» spelling but is not a storey
    'POKAZI MI GO KATALOGOT',
    'SAKAM DA JA VIDAM',
    'DAJ MI GO',
    'KOJA E CENATA ?',
  ]) {
    assert.equal(detectLastOneAsk(text), false, `not the last-flat ask: ${text}`);
  }
});

test('[21:35] «POKAZI MI GO I POSLEDNIOT» serves the one flat she said she still has', async () => {
  const { say, sessions, chatId } = makeHandler();
  const pair = await servePair(say);
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'presentation', `the pair is on the table: ${pair}`);
  assert.equal(s.slots.currentBatch?.length, 2, `a pair was served: ${pair}`);
  assert.deepEqual(s.slots.moreOfferPending, [90],
    `the note promised the one remaining flat: ${pair}`);
  assert.match(pair, /Има уште еден стан кој одговара на Вашите барања\./u,
    `the count is stated: ${pair}`);

  const reply = await say('POKAZI MI GO I POSLEDNIOT');
  const after = sessions.get(chatId)!;
  // THE ROW IS SERVED — a card with its Евидентен број, not a visit question.
  assert.match(reply, /Евидентен број 90/u,
    `the last remaining flat is on the screen: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број (?:82|88)(?!\d)/u,
    `no card he has already seen is served again: ${reply}`);
  assert.deepEqual(after.slots.currentBatch, [90], 'the batch is the promised row');
  // ORDER is the ladder's business (it rotates); the SET is the contract.
  assert.deepEqual([...(after.slots.presentedIds ?? [])].sort((a, b) => a - b), [82, 88, 90],
    `the notebook advanced: ${JSON.stringify(after.slots.presentedIds)}`);
  assert.equal(after.slots.moreOfferPending, undefined, 'the promise is spent');
  // THE NONSENSE THAT WENT OUT: a bank/fallback presentation line with no card.
  assert.doesNotMatch(reply, /Направив избор на неколку|Најдов неколку интересни|подготвив неколку|презентирам/u,
    `never the stale «prepared several options» line: ${reply}`);
  // …and never the owner/contact ask the model produced and the guard blocked.
  assert.doesNotMatch(reply, /телефон|контакт|сопственик/u,
    `the stock ask is not a contact ask: ${reply}`);
});

test('[22:50] «KAZI MI ZA POSLEDNIOT» serves the promised row, never a fallback', async () => {
  const { say, sessions, chatId } = makeHandler(ROWS, 'last-one-tell');
  await servePair(say);
  const reply = await say('KAZI MI ZA POSLEDNIOT');
  assert.match(reply, /Евидентен број 90/u,
    `the last remaining flat is described: ${reply}`);
  assert.doesNotMatch(reply, /Еве ги најблиските опции|Најблиски опции/iu,
    `the ask is not a nearby search: ${reply}`);
  assert.deepEqual(sessions.get(chatId)!.slots.currentBatch, [90]);
});

test('[21:35] «останатиот» — the singular remainder — is the same ask', async () => {
  // The sibling of the capture's shape: the note counts ONE remaining row, and
  // the client names it in the singular definite. The plural-only object list
  // read this as no request at all.
  const { say, sessions, chatId } = makeHandler(ROWS, 'last-one-remaining');
  await servePair(say);
  const reply = await say('POKAZI MI GO OSTANATIOT');
  assert.match(reply, /Евидентен број 90/u,
    `the remaining row is served: ${reply}`);
  assert.deepEqual(sessions.get(chatId)!.slots.currentBatch, [90]);
});

test('[21:35] the last-one ask does not depend on the promise being one turn old', async () => {
  // The arm lives for ONE reply (sendRaw). The ladder's last row does not: a
  // client who says «и последниот» after another exchange still means it.
  const { say, sessions, chatId } = makeHandler(ROWS, 'last-one-stale');
  await servePair(say);
  const s = sessions.get(chatId)!;
  s.slots.moreOfferPending = undefined;
  s.slots.moreOfferInbound = undefined;
  sessions.set(s);

  const reply = await say('И ПОСЛЕДНИОТ');
  assert.match(reply, /Евидентен број 90/u,
    `the row is served without the arm: ${reply}`);
  assert.doesNotMatch(reply, /исцрпив|сите достапни опции|тие се сите/iu,
    `the ladder is not called drained over a row it still holds: ${reply}`);
});

test('[21:35] the bare «И ПОСЛЕДНИОТ» after a floor answer stays the floor reply', async () => {
  // The other meaning of the same two words (the [22:23] contract): once the
  // floor is on the table, the bare reply is the elliptical top-floor question,
  // NOT another stock ask — and a show verb takes it back to the flat.
  const { say, sessions, chatId } = makeHandler(ROWS, 'last-one-floor');
  await servePair(say);
  const floor = await say('NA KOJ SPRAT E ?');
  assert.match(floor, /кат/iu, `the floor is answered: ${floor}`);
  assert.equal(sessions.get(chatId)!.slots.lastReplyNamedFloor, true,
    `the floor is on the table: ${floor}`);

  const reply = await say('И ПОСЛЕДНИОТ');
  assert.match(reply, /последниот кат|најгорниот кат|кат од вкупно|Не, станот/iu,
    `the bare reply is the floor answer: ${reply}`);
  assert.doesNotMatch(reply, /Евидентен број 90/u,
    `it is not a stock serve: ${reply}`);

  // …and the show verb still means the flat.
  const stock = await say('POKAZI MI GO I POSLEDNIOT');
  assert.match(stock, /Евидентен број 90/u,
    `the command is the stock ask even after floor talk: ${stock}`);
});

test('[21:35] a floor question about the last floor keeps its info lane', async () => {
  const { say, sessions, chatId } = makeHandler();
  await servePair(say);
  const before = sessions.get(chatId)!.slots.presentedIds?.length ?? 0;
  const reply = await say('DALI E NA POSLEDNIOT ?');
  // It is about the flat on the table, never a new serve of the remaining row.
  assert.doesNotMatch(reply, /Евидентен број 90/u,
    `the top-floor question is not a stock ask: ${reply}`);
  assert.equal(sessions.get(chatId)!.slots.presentedIds?.length ?? 0, before,
    `nothing new was served: ${reply}`);
});
