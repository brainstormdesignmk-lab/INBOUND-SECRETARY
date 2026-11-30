/**
 * TWO PLACES, ONE OF THEM ALSO A FEED AREA (the [10:20] field capture,
 * 2026-11-29 — reported four times).
 *
 *   «САКАМ ДА КУПАМ СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ»
 *   «ФАМИЛИЈАРЕН МИ ТРЕБА , ТРОСОБЕН ДО 190000»
 *
 * The answer served Аеродром only and the next turn claimed everything was
 * looked at, while the flat 80 m from Беверли Хилс (EB 78, Капиштец) was never
 * offered. Three distinct defects are pinned here:
 *
 *  1. БЕВЕРЛИ ELIMINATED — «Аеродром» is BOTH a feed AREA and a map place, so
 *     only ONE place was extracted: the pool locked to `location: 'Аеродром'`
 *     and EB 78 never entered the candidate set. An area offered as an
 *     ALTERNATIVE («или ВО <area>») must be a second geography beside the place.
 *  2. A 190.000 € CAP IS A SALE — no rent on this market costs that much, so the
 *     funnel must never ask «купување или изнајмување» after the figure.
 *  3. NO FALSE ABSENCE — the stock exists; «нема слободна недвижност» over it is
 *     the same false-«нема» class the appliance already refuses.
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
import { EnrichmentStore } from '../src/store/enrichment';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';
import { BankStore } from '../src/store/bank';
import { detectBudget, detectSqmRate, detectBedroomsRange, extractSlots } from '../src/llm/deterministic';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

// The live feed's shapes: EB 75/82 are filed under Аеродром but their
// coordinates sit ~3 km from the map's Аеродром pin; EB 78 (Капиштец) is 80 m
// from Беверли Хилс.
const ROWS: Property[] = [
  { eb: 75, id: 75, location: 'Аеродром', price: 154000, bedrooms: 3, sqm: 76, size: '76 м²', service: 'buy', lat: 41.9930, lon: 21.4500 },
  { eb: 78, id: 78, location: 'Капиштец', price: 185000, bedrooms: 3, sqm: 82, size: '82 м²', service: 'buy', lat: 41.9933, lon: 21.417 },
  { eb: 82, id: 82, location: 'Аеродром', price: 143000, bedrooms: 3, sqm: 70, size: '70 м²', service: 'buy', lat: 41.9946, lon: 21.4505 },
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[] = ROWS) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async candidates(opts: { location?: string } = {}): Promise<Property[]> {
    return opts.location
      ? this.rows.filter(r => r.location === opts.location)
      : this.rows;
  }
  get healthy(): boolean { return true; }
}

function makeHandler(rows: Property[] = ROWS, chatId = 'or-pair') {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions, bank: new BankStore(db),
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: new OfflineMapStore(cfg.skopjePoisDb) }),
    enrichment: new EnrichmentStore(db),
  });
  const say = async (m: string): Promise<string> => {
    await handler.handle('test', chatId, m);
    return sent[sent.length - 1] ?? '';
  };
  return { say, sessions };
}

test('[10:20] «КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ» serves one flat per place, never Аеродром alone', async () => {
  const { say, sessions } = makeHandler();
  await say('САКАМ ДА КУПАМ СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ');
  const reply = await say('ФАМИЛИЈАРЕН МИ ТРЕБА , ТРОСОБЕН ДО 190000');

  // Both named places frame the pair…
  assert.match(reply, /Беверли Хилс/u, `the place he named is named back: ${reply}`);
  assert.match(reply, /Аеродром/u, `the area he named beside it is not dropped: ${reply}`);
  // …and BOTH geographies carry a card.
  const batch = sessions.get('or-pair')!.slots.currentBatch ?? [];
  assert.equal(batch.length, 2, `a pair, not a single card: ${JSON.stringify(batch)}`);
  assert.ok(batch.includes(78), `the flat 80 m from Беверли Хилс is served: ${reply}`);
  assert.ok(batch.includes(75) || batch.includes(82), `the Аеродром flat is served: ${reply}`);
  assert.match(reply, /78/u, `the near flat is on the table: ${reply}`);
});

test('[10:20] the follow-up turn serves the remaining Аеродром stock, it is not «ги погледнавме сите»', async () => {
  const { say } = makeHandler();
  await say('САКАМ ДА КУПАМ СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ');
  await say('ФАМИЛИЈАРЕН МИ ТРЕБА , ТРОСОБЕН ДО 190000');
  const third = await say('ШТО БИ МИ ПОНУБИЛЕ?');
  assert.doesNotMatch(third, /ги погледнавме сите|веќе ги погледнавме/iu,
    `two fitting flats were still on the shelf: ${third}`);
  assert.match(third, /Евидентен број/u, `the remaining flat is served: ${third}`);
});

test('[17:17] the pair states how many more match, the client never has to ask', async () => {
  const { say, sessions } = makeHandler();
  await say('САКАМ ДА КУПАМ СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ');
  const reply = await say('ФАМИЛИЈАРЕН МИ ТРЕБА , ТРОСОБЕН ДО 190000');
  assert.equal(sessions.get('or-pair')!.slots.currentBatch?.length, 2, 'a pair is served');
  // THE REPORT: two cards and not a word about the rest. The batch must say how
  // much stock the SAME search still holds, so «дали има уште?» is answered
  // before it is asked.
  // THE OWNER'S 2026-11-30 WORDING: the remainder is a QUESTION («Дали би
  // сакале…?»), never a command word the client has to repeat back.
  assert.match(reply, /Има уште (?:еден стан кој одговара|\d+ станови кои одговараат) на Вашите барања\./u,
    `the remainder is stated with the cards: ${reply}`);
  assert.match(reply, /Дали (?:би сакале|да Ви)/u,
    `…and offered as a question, not as «кажете „уште“»: ${reply}`);
  const next = await say('УШТЕ');
  assert.match(next, /Евидентен број/u, `«уште» serves the remaining stock: ${next}`);
  // …and the last card promises nothing it cannot deliver.
  assert.doesNotMatch(next, /Има уште (?:еден стан кој одговара|\d+ станови кои одговараат) на Вашите барања/u,
    `no remainder is promised when the queue is drained: ${next}`);
});

test('[10:20] the same ask as ONE three-line message: 190.000 € is a sale, Беверли survives, no «нема»', async () => {
  const { say, sessions } = makeHandler();
  const reply = await say(
    'МИ ТРЕБА СТАН ФАМИЛИЈАРЕН КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ\nТРОСОБЕН ДО 190 000\nШТО БИ МИ ПОНУДИЛЕ ?',
  );
  // A purchase-sized cap answers «купување или изнајмување» by itself.
  assert.doesNotMatch(reply, /купување или|за изнајмување|да изнајмите/iu,
    `a 190.000 € cap is a sale, not a question: ${reply}`);
  assert.equal(sessions.get('or-pair')!.slots.service, 'buy',
    'the market is the client\'s own figure');
  // The stock at both sides of the «или» is real — never a false absence.
  assert.doesNotMatch(reply, /нема слободна недвижност|немам ништо/iu,
    `the flats exist: ${reply}`);
  assert.match(reply, /Евидентен број/u, `it serves instead of asking: ${reply}`);
  assert.match(reply, /Беверли Хилс/u, `Беверли is not eliminated: ${reply}`);
});

// THE [21:32] BURST (2026-11-29) — the AREA first, the landmark after «или»:
//
//   «сакам ДА КУПАМ СТАН ВО ДЕБАР МААЛО ИЛИ КАЈ КАПИТОЛ МОЛ»
//   «ЦЕНА ЗА КВАДРАТ ДО 2000 М2»
//   «ДВОСОБЕН ИЛИ ТРОСОБЕН»
//
// The client stated 2.000 €/m² and heard «Моментално во системот нема двособни
// до 200 евра во Дебар Маало» — the 200-euro cap the report opened with. Four
// defects, all pinned here:
//
//  1. THE FIGURE WAS TRUNCATED to make the size guard pass: «2000 м2» was
//     rejected as a size, the money scan backtracked one digit and «200» became
//     the budget.
//  2. THE LEADING RATE NOUN was not read: «ЦЕНА ЗА КВАДРАТ ДО 2000» names its
//     axis BEFORE the figure, and only a trailing «евра за квадрат» was
//     accepted — so no €/m² ceiling existed at all.
//  3. THE SAME FIGURE WAS ALSO AN AREA: «М2» after it made a 2.000 м² flat.
//  4. THE PAIR WAS ONE GEOGRAPHY: the landmark after «или» stayed a wording
//     anchor, so the single-area lock (Дебар Маало, where the feed files no
//     rows) could report the search empty while Капитол held stock.

test('[21:32] a €/m² ceiling is not a 200-euro sum and not a 2.000 м² flat', () => {
  // The leading declaration reads as the rate…
  assert.equal(detectSqmRate('ЦЕНА ЗА КВАДРАТ ДО 2000 М2'), 2000);
  // …the figure is not a sum (the truncation bug)…
  assert.equal(detectBudget('ЦЕНА ЗА КВАДРАТ ДО 2000 М2'), undefined,
    'a 2.000 €/m² ceiling must never be read as a 200-euro cap');
  // …and not a floor area either.
  assert.equal(extractSlots('ЦЕНА ЗА КВАДРАТ ДО 2000 М2').sqm, undefined);
  assert.equal(extractSlots('ЦЕНА ЗА КВАДРАТ ДО 2000 М2').sqmRate, 2000);
  // The trailing shapes keep their reading, and a genuine total keeps its own.
  assert.equal(extractSlots('ДО 2000 ЕВРА ЗА КВАДРАТ').sqmRate, 2000);
  assert.equal(detectBudget('ДО 2000 ЕВРА'), '2000');
  // A figure is never cut down: a size-tagged number is not money at all.
  assert.equal(detectBudget('ДО 2000 М2'), undefined);

  // «ДВОСОБЕН ИЛИ ТРОСОБЕН» is a BAND — both room types, not only the first.
  assert.deepEqual(detectBedroomsRange('ДВОСОБЕН ИЛИ ТРОСОБЕН'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('двособниот или трособниот'), { min: 2, max: 3 });
  assert.deepEqual(detectBedroomsRange('DVOSOBEN ILI TROSOBEN'), { min: 2, max: 3 });
});

// The map's own pins: ТЦ Капитол (41.9861, 21.4667) and Дебар Маало as a
// suburb (42.0016, 21.4201). The feed files NO row under Дебар Маало — exactly
// the field's situation — so both sides of the pair ride their own geography.
const AREA_OR_MALL_ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', price: 137000, bedrooms: 2, sqm: 79, size: '79 м²', service: 'buy', lat: 42.0015, lon: 21.4200 },
  { eb: 73, id: 73, location: 'Центар', price: 120000, bedrooms: 1, sqm: 61, size: '61 м²', service: 'buy', lat: 42.0020, lon: 21.4210 },
  { eb: 53, id: 53, location: 'Аеродром', price: 55000, bedrooms: 1, sqm: 44, size: '44 м²', service: 'buy', lat: 41.9865, lon: 21.4665 },
  { eb: 89, id: 89, location: 'Аеродром', price: 110000, bedrooms: 2, sqm: 70, size: '70 м²', service: 'buy', lat: 41.9870, lon: 21.4670 },
];

test('[21:32] «ВО ДЕБАР МААЛО ИЛИ КАЈ КАПИТОЛ МОЛ» serves one flat per side, never «нема» over stock it holds', async () => {
  const { say, sessions } = makeHandler(AREA_OR_MALL_ROWS, 'area-or-mall');
  await say('САКАМ ДА КУПАМ СТАН ВО ДЕБАР МААЛО ИЛИ КАЈ КАПИТОЛ МОЛ');
  let slots = sessions.get('area-or-mall')!.slots;
  assert.match(slots.poiAnchor ?? '', /Капитол/u, 'the landmark after «или» is bound');
  assert.equal(slots.areaAlternative, 'Дебар Маало',
    'the named area is the second geography, not the only one');

  // The price answer must keep the pair alive and read as a ceiling.
  await say('ЦЕНА ЗА КВАДРАТ ДО 2000 М2');
  slots = sessions.get('area-or-mall')!.slots;
  assert.equal(slots.sqmRate, 2000, 'the rate the client stated is on file');
  assert.equal(slots.budget, undefined, 'and it is not also a 200-euro cap');
  assert.equal(slots.sqm, undefined, 'nor a 2.000 м² flat');
  assert.equal(slots.areaAlternative, 'Дебар Маало', 'a criterion turn does not dissolve the pair');

  const reply = await say('ДВОСОБЕН ИЛИ ТРОСОБЕН');
  slots = sessions.get('area-or-mall')!.slots;
  assert.equal(slots.bedroomsMin, 2, 'двособен is the band floor');
  assert.equal(slots.bedroomsMax, 3, 'трособен is the band ceiling');
  assert.equal(slots.bedrooms, undefined, 'the pair is not collapsed to one category');

  assert.doesNotMatch(reply, /до 200 евра/u, `the client's 2.000 €/m² is never a 200-euro cap: ${reply}`);
  assert.doesNotMatch(reply, /Моментално во системот нема/iu, `the stock exists: ${reply}`);
  const batch = slots.currentBatch ?? [];
  assert.equal(batch.length, 2, `a pair, not one card: ${JSON.stringify(batch)}`);
  // One card per geography: the landmark side and the area side.
  const anchors = Object.values(slots.pairAnchorOf ?? {}).map(a => a.name);
  assert.ok(anchors.some(n => /Капитол/u.test(n)), `a card stands at Капитол: ${JSON.stringify(anchors)}`);
  assert.ok(anchors.some(n => /Дебар Маало/u.test(n)), `a card stands at Дебар Маало: ${JSON.stringify(anchors)}`);
  assert.match(reply, /Капитол/u, `the client's landmark is named back: ${reply}`);
  assert.match(reply, /Дебар Маало/u, `the client's area is named back: ${reply}`);
  // …and the pair states the remainder, so «има уште?» never has to be asked.
  assert.match(reply, /Има уште (?:еден стан кој одговара|\d+ станови кои одговараат) на Вашите барања/u,
    `the remainder is stated: ${reply}`);
});

// THE [22:13–22:14] BURST (2026-11-29) — the client's OWN spelling of the unit,
// and the landmark with no opener in front of it:
//
//   «здраво како иде»
//   «МИ ТРЕБА СТАН ВО ДЕБАР МААЛО ИЛИ КАПИТОЛ ТРОСОБЕН СО ЦЕНА ДО 2000 ЕВРА ЗА ММ2»
//   «ЗА КУПУВАЊЕ»
//
// The TUI answered «За жал, моментално мојата понуда во Дебар Маало не содржи
// недвижности што одговараат на Вашите барања» — over the flats 160 m from the
// landmark in the client's own sentence. Three defects, all pinned here:
//
//  1. «ММ2» — the doubled м was not in the unit vocabulary, so the 2.000 €/m²
//     ceiling fell into the money scan as a 2.000 € TOTAL; nothing on the feed
//     costs that, so the pool was empty by construction.
//  2. «ИЛИ КАПИТОЛ» — no «во/кај» in front of the landmark (the extractor needs
//     a proximity opener) and the member's own criteria tail («ТРОСОБЕН СО
//     ЦЕНА ДО 2000 ЕВРА ЗА ММ2») vetoed the whole-piece read, so the second
//     geography never existed and the pool kept the single-area lock.
//  3. The serve then spoke of ONE area the feed files no rows under, and said
//     «нема» over stock the search holds.

test('[22:14] «ЗА ММ2» is the €/m² unit, never a 2.000 € total', () => {
  const t = 'МИ ТРЕБА СТАН ВО ДЕБАР МААЛО ИЛИ КАПИТОЛ ТРОСОБЕН СО ЦЕНА ДО 2000 ЕВРА ЗА ММ2';
  assert.equal(detectSqmRate(t), 2000, 'the doubled «М» is the same unit');
  // The raw money scan DOES see the figure — here the unit follows the currency
  // («2000 ЕВРА ЗА ММ2»), so the size lookahead cannot skip it. The RATE SEAM is
  // what retires it from the budget (same contract as «ДО 2000 ЕВРА ЗА
  // КВАДРАТ»), and that is what the slots assertion below pins.
  assert.equal(detectBudget(t), '2000');
  const slots = extractSlots(t);
  assert.equal(slots.sqmRate, 2000);
  assert.equal(slots.budget, undefined);
  assert.equal(slots.sqm, undefined, 'nor a 2.000 м² flat');
  // The sibling spellings keep their reading, and a genuine total keeps its own.
  assert.equal(detectSqmRate('ЦЕНА ДО 2000 ЕВРА ЗА М²'), 2000);
  assert.equal(detectSqmRate('DO 2000 EVRA ZA M2'), 2000);
  assert.equal(detectSqmRate('ЦЕНА ДО 2000 ЕВРА ЗА КВАДРАТ'), 2000);
  assert.equal(detectBudget('ДО 2000 ЕВРА'), '2000');
});

// THE [09:23–09:24] TUI BURST (2026-11-30) — the MIRROR of the pair above:
// the landmark comes FIRST behind «во близина на», the area is what follows
// «или», and the last answer is a bedroom BAND:
//
//   «ЗДРАВО КАКО ОДИ ?»
//   «САКАМ ДА ЗЕМАМ СТАН ДО 2000 ЕВРА ЗА М2 ВО БЛИЗИНА НА КАПИТОЛ ИЛИ ДЕБАР МААЛО»
//   «МОЖЕ ДВОСОБЕН ИЛИ ТРОСОБЕН»
//
// She asked the bedrooms, the client answered — and heard «Во ред, ги
// забележав Вашите критериуми»: no property, ever. Two causes, both pinned
// here:
//
//  1. THE BAND WAS NOT A CRITERION TO THE CLASSIFIER (src/llm/classify.ts):
//     the LLM-down rebuild handed buildEvent only the single-count fields, so
//     a message carrying nothing but «двособен или трособен» arrived as an
//     empty slots set and came back STAY. The handler banked the band anyway,
//     the criteria were then complete, and the turn ended in the responder's
//     zero-missing branch — the spec sheet. (The €/m² ceiling had the same
//     hole and is covered by the same list.)
//  2. THE AREA AFTER «или» WAS READ AS AN ECHO: «Дебар Маало» is a map POI as
//     well as a feed area, so the echo guard saw the area's own twin in
//     `placesWish` and dropped the area — the pair kept ONE geography.
test('[09:23] a landmark first and the area after «или» keep both geographies', async () => {
  const { say, sessions } = makeHandler(AREA_OR_MALL_ROWS, 'landmark-then-area');
  await say('ЗДРАВО КАКО ОДИ ?');
  const ask = await say('САКАМ ДА ЗЕМАМ СТАН ДО 2000 ЕВРА ЗА М2 ВО БЛИЗИНА НА КАПИТОЛ ИЛИ ДЕБАР МААЛО');
  const slots = sessions.get('landmark-then-area')!.slots;
  assert.equal(slots.sqmRate, 2000, 'the ceiling is the €/m² rate');
  assert.equal(slots.budget, undefined, 'never a 2.000 € sum');
  assert.equal(slots.service, 'buy', 'a 2.000 €/m² ceiling is a purchase');
  assert.match(slots.poiAnchor ?? '', /Капитол/u, 'the landmark is the anchor');
  assert.equal(slots.areaAlternative, 'Дебар Маало',
    'the area after «или» is the second geography, not an echo of a POI');
  // The funnel owes the rooms — a question, never a property claim.
  assert.match(ask, /\?/u, `a question is owed, not a verdict: ${ask}`);
  assert.doesNotMatch(ask, /ги забележав Вашите критериуми/iu, `still asking: ${ask}`);
});

test('[09:24] the bedroom band completes the criteria and is SERVED, never acknowledged', async () => {
  const { say, sessions } = makeHandler(AREA_OR_MALL_ROWS, 'band-serve');
  await say('ЗДРАВО КАКО ОДИ ?');
  await say('САКАМ ДА ЗЕМАМ СТАН ДО 2000 ЕВРА ЗА М2 ВО БЛИЗИНА НА КАПИТОЛ ИЛИ ДЕБАР МААЛО');
  const reply = await say('МОЖЕ ДВОСОБЕН ИЛИ ТРОСОБЕН');
  const s = sessions.get('band-serve')!;
  assert.equal(s.slots.bedroomsMin, 2, 'двособен is the band floor');
  assert.equal(s.slots.bedroomsMax, 3, 'трособен is the band ceiling');
  assert.equal(s.state, 'presentation', `the complete criteria are served: ${s.state}`);
  // THE CAPTURE: this is the exact line the client heard with no property under it.
  assert.doesNotMatch(reply, /ги забележав Вашите критериуми/iu,
    `an acknowledgement is never the answer to a completed search: ${reply}`);
  assert.match(reply, /Евидентен број/u, `a property is served: ${reply}`);
  // Both sides of the client's own sentence are answered, one card each.
  assert.match(reply, /Капитол/u, `the landmark is named back: ${reply}`);
  assert.match(reply, /Дебар Маало/u, `the area is named back: ${reply}`);
  const batch = s.slots.currentBatch ?? [];
  assert.equal(batch.length, 2, `a pair, one card per geography: ${JSON.stringify(batch)}`);
  const anchors = Object.values(s.slots.pairAnchorOf ?? {}).map(a => a.name);
  assert.ok(anchors.some(n => /Капитол/u.test(n)), `a card stands at Капитол: ${JSON.stringify(anchors)}`);
  assert.ok(anchors.some(n => /Дебар Маало/u.test(n)), `a card stands at Дебар Маало: ${JSON.stringify(anchors)}`);
});

// THE SAME BURST'S FOURTH LINE — «ЗА КУПУВАЊЕ» after the pair.
//
// The client restated the market that was already on file (the 2.000 €/m²
// ceiling had made it a purchase). Read as a SEARCH, the turn re-carved the
// pool behind the same criteria and, with both cards already in
// `presentedIds`, pushed the NEXT two («Еве ја најблиската опција…») — the
// operator's own note on this capture. On the [06:31] capture the same defect
// said «Околу Буњаковец моментално немаме друга опција» over two flats on the
// client's screen. A market echo is a CONFIRMATION: acknowledge the cards on
// the table and ask for the decision, consume nothing.
test('[22:14] «ЗА КУПУВАЊЕ» after the pair acknowledges it and serves no new cards', async () => {
  const { say, sessions } = makeHandler(AREA_OR_MALL_ROWS, 'market-echo');
  await say('ЗДРАВО КАКО ОДИ ?');
  await say('МИ ТРЕБА СТАН ВО ДЕБАР МААЛО ИЛИ КАПИТОЛ ТРОСОБЕН СО ЦЕНА ДО 2000 ЕВРА ЗА ММ2');
  await say('ДВОСОБЕН ИЛИ ТРОСОБЕН');
  const served = sessions.get('market-echo')!.slots.currentBatch ?? [];
  assert.equal(served.length, 2, `the pair is on the table: ${JSON.stringify(served)}`);

  const echo = await say('ЗА КУПУВАЊЕ');
  assert.deepEqual(sessions.get('market-echo')!.slots.currentBatch, served,
    'the cards on the table stay the cards on the table — no re-carve');
  // The pair is NAMED, so the confirmation is about something real.
  assert.match(echo, /Евидентн\p{L}* бро(?:ј|еви)/u, `the cards are named: ${echo}`);
  for (const eb of [66, 89]) {
    if (!served.includes(eb)) continue;
    assert.match(echo, new RegExp(`\\b${eb}\\b`, 'u'), `EB ${eb} is named: ${echo}`);
  }
  // Never the two failures this lane exists to prevent: more cards, or a
  // drained line over stock he is looking at.
  assert.doesNotMatch(echo, /Еве (?:по една опција|ја најблиската опција)|Евидентен број \d+ е/iu,
    `no new cards are pushed: ${echo}`);
  assert.doesNotMatch(echo, /ги погледнавме сите|веќе прикажано|немаме друга опција/iu,
    `the pair on the table is never called drained: ${echo}`);
  assert.match(echo, /\?/u, `the decision is asked for: ${echo}`);
  assert.equal(sessions.get('market-echo')!.slots.service, 'buy', 'the market is unchanged');
});

test('[22:14] «ВО <area> ИЛИ <landmark> <criteria>» binds the landmark and never says «нема» over stock', async () => {
  const { say, sessions } = makeHandler(AREA_OR_MALL_ROWS, 'area-or-mall-bare');
  await say('здраво како иде');
  const reply = await say('МИ ТРЕБА СТАН ВО ДЕБАР МААЛО ИЛИ КАПИТОЛ ТРОСОБЕН СО ЦЕНА ДО 2000 ЕВРА ЗА ММ2');
  const slots = sessions.get('area-or-mall-bare')!.slots;
  assert.equal(slots.sqmRate, 2000, 'the ceiling is on file');
  assert.equal(slots.budget, undefined, 'and not as a 2.000 € total');
  assert.equal(slots.service, 'buy', 'a 2.000 €/m² ceiling is a purchase');
  assert.match(slots.poiAnchor ?? '', /Капитол/u, 'the opener-less landmark after «или» is bound');
  assert.equal(slots.areaAlternative, 'Дебар Маало', 'the area is the second geography');
  assert.doesNotMatch(reply, /нема(?:м)? (?:недвижности|ништо)|не содржи недвижности/iu,
    `the stock exists: ${reply}`);
  const batch = slots.currentBatch ?? [];
  assert.equal(batch.length, 2, `one card per geography: ${JSON.stringify(batch)}`);
  const anchors = Object.values(slots.pairAnchorOf ?? {}).map(a => a.name);
  assert.ok(anchors.some(n => /Капитол/u.test(n)), `a card stands at Капитол: ${JSON.stringify(anchors)}`);
  assert.ok(anchors.some(n => /Дебар Маало/u.test(n)), `a card stands at Дебар Маало: ${JSON.stringify(anchors)}`);
});
