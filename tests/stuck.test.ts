import { test } from 'node:test';
import assert from 'node:assert';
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
import { detectOwnerVerdict, detectPlac, detectYardNeed, detectHouse, extractSlots, detectPositiveEval, detectPriceAsk, detectBedrooms, isValidPhone, hasDayWord } from '../src/llm/deterministic';
import { LandmarkService } from '../src/geo/landmarks';
import { RESPONSE_BANK } from '../src/data/responses';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

// A REMARK-BRAIN for the 22:05 compliment regression. With remark.ack seeded
// the BANK answers (zero brain calls — the stub's text must never surface);
// this stub still matters as the escalation target if the bank were empty.
class RemarkLlm implements LlmClient {
  async complete(args: { role: string }): Promise<string> {
    if (args.role === 'respond') return 'Локацијата е навистина одлична — уживајте во неа!';
    return JSON.stringify({ event: 'STAY' });
  }
}

// An LLM that is UP but hallucinates: answers PROPERTY_ID_REQUESTED with no
// propertyId for a budget refinement ("A NESTO POSKAPO DO 1000 EVRA").
class HallucinatingLlm implements LlmClient {
  async complete(): Promise<string> {
    return JSON.stringify({ event: 'PROPERTY_ID_REQUESTED', propertyId: null, reason: 'neshto poskapo' });
  }
}

// An LLM that is UP but fills the budget slot with GARBAGE ("кукја пофтина
// евра") even though the message has a real price. The garbage must never
// reach the reply — the real budget from the message wins.
class GarbageBudgetLlm implements LlmClient {
  async complete(args: { role: string }): Promise<string> {
    if (args.role === 'respond') return 'Еве ги деталите.';
    return JSON.stringify({ event: 'DETAILS_PROVIDED', service: 'buy', budget: 'кукја пофтина евра' });
  }
}

// An LLM that is UP but returns a SENTENCE as the location — it must be
// canonicalized to the feed neighborhood, never echoed verbatim.
class SloppyLocationLlm implements LlmClient {
  async complete(args: { role: string }): Promise<string> {
    if (args.role === 'respond') return 'Еве ги деталите.';
    return JSON.stringify({ event: 'DETAILS_PROVIDED', service: 'buy', location: 'во Кисела Вода кај пазар' });
  }
}

// An LLM that is UP but returns GARBAGE as the location — it must be dropped
// so the deterministic detector fills the real one from the message.
class GarbageLocationLlm implements LlmClient {
  async complete(args: { role: string }): Promise<string> {
    if (args.role === 'respond') return 'Еве ги деталите.';
    return JSON.stringify({ event: 'DETAILS_PROVIDED', service: 'buy', location: 'кукја пофтина' });
  }
}

// An LLM that is UP but MISREADS the visit-time message as DETAILS_PROVIDED
// ("MOZAM UTRE POSLE 18:00" → criteria, not a time). The deterministic
// visit-time override must still start the owner ping-pong.
class MisreadTimeLlm implements LlmClient {
  async complete(args: { role: string; messages: { role: string; content: string }[] }): Promise<string> {
    const last = args.messages[args.messages.length - 1].content;
    if (args.role === 'respond') return 'Еве ги деталите за имотот.';
    if (/DALI E SEUSTE|кога може|KOGA BI/i.test(last)) return JSON.stringify({ event: 'INTERESTED', propertyId: 78 });
    if (/SOGLASUVAM/i.test(last)) return JSON.stringify({ event: 'FEE_AGREED' });
    if (/ZORAN/i.test(last)) return JSON.stringify({ event: 'CONTACT_PROVIDED', name: 'Zoran', phone: '078914196' });
    if (/UTRE|MOZAM/i.test(last)) return JSON.stringify({ event: 'DETAILS_PROVIDED', reason: 'misread the time as criteria' });
    return JSON.stringify({ event: 'PROPERTY_ID_REQUESTED', propertyId: 78 });
  }
}

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; } // the real getAll sets this.ok — the fake never runs it
}

// The exhausted-area ask is bank-backed (wording varies) — the contract is the
// widen/register ASK itself, never the exact code-built sentence.
const EXHAUSTED_ASK = /(?:друга населба|друг дел од градот|друга локаци|други населби|друга можност|забележам|запишам|зачувам|сочувам|регистрирам|контактирам)/iu;

// GORAN's session: buy, Кисела Вода, 60.000 € budget. Карпош's only apartment
// (EB 54) is OVER budget; EB 48 in Карпош is a rental.
const ROWS: Property[] = [
  { eb: 80, id: 80, location: 'Кисела Вода', price: 46000, service: 'buy' },
  { eb: 46, id: 46, location: 'Кисела Вода', price: 72300, service: 'buy' },
  { eb: 53, id: 53, location: 'Аеродром', address: 'Бисер', price: 55000, service: 'buy' },   // address present — addressless rows now serve the no-address protocol (EB 58 fix)
  { eb: 55, id: 55, location: 'Влае', price: 40000, service: 'buy' },
  { eb: 54, id: 54, location: 'Карпош III', price: 69500, service: 'buy' },
  { eb: 78, id: 78, location: 'Капиштец', price: 185000, service: 'buy', bedrooms: 3, size: '82 м²', address: 'Народен Фронт' },
  { eb: 63, id: 63, location: 'Центар', price: 36000, service: 'buy' },
  { eb: 48, id: 48, location: 'Карпош III', price: 250, service: 'rent' },
  { eb: 56, id: 56, location: undefined, price: 500, service: 'rent', business: true, sqm: 40 },
  { eb: 59, id: 59, location: 'Центар', address: 'Палома Бјанка', price: 950, service: 'rent', business: true, sqm: 105 },
  { eb: 77, id: 77, location: 'Водно', price: 300, service: 'rent', bedrooms: 2, size: '35 м²' },
];

// Variant of makeHandler with a custom property fixture — for tests that
// need feed rows the shared ROWS cannot express (e.g. a price-less rental).
function makeHandlerWithRows(rows: Property[]): { handler: InboundHandler; sessions: SessionStore; sent: string[] } {
  const h = makeHandler();
  const properties = new FakeProps(rows);
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const classifier = new Classifier(new FailingLlm(), cfg, properties);
  const responder = new Responder(new FailingLlm(), cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  void h; // the throwaway makeHandler() instance only warms module state
  return { handler, sessions, sent };
}

function makeHandler(withFeeRefusal: boolean = false): { handler: InboundHandler; sessions: SessionStore; sent: string[] } {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    // Address-privacy landmark resolver — deterministic table layer only, so
    // tests never hit the OSM/Google network.
    landmarks: new LandmarkService(db, { osm: false }),
  });
  // Production-premise override (see the 21:05 regression): the fee talk
  // already happened before the visit command — one refusal/persuasion round
  // (feeRejections), exactly like the 21:02–21:05 transcript. The hook sets
  // the flag at the moment the visit-order message arrives, mirroring the
  // classifier's FEE_REFUSED run from the earlier turn.
  if (withFeeRefusal) {
    const orig = handler.handle.bind(handler);
    handler.handle = async (channel: string, chatId: string, text: string) => {
      if (/DOGOVORI MI/i.test(text)) {
        const cur = sessions.get(chatId);
        if (cur && cur.state === 'closing') {
          cur.slots.feeRejections = 1;
          sessions.set(cur);
        }
      }
      return orig(channel, chatId, text);
    };
  }
  return { handler, sessions, sent };
}

test('stuck loop: an area switch re-targets, exhaustion ASKS, agreement widens', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'goran';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) search Кисела Вода up to 60.000 € -> only EB 80 fits
  let s = await send('SAKAM DA KUPAM MALO STANCE VO KISELA VODA, DO 60.000 EVRA');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[0].includes('Евидентен број 80'), sent[0]);

  // 2) rejection -> Кисела Вода is DRAINED -> the exhausted line ASKS about a
  //    different area FIRST — never a silent Влае/Аеродром spill. Bank-backed
  //    (wording varies): the contract is the widen/register ASK, not the text.
  s = await send('NE MI SE DOPAGA, DRUGI OPCII');
  assert.equal(s.state, 'presentation');
  assert.ok(EXHAUSTED_ASK.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('Евидентен број 53'), sent[1]); // no spill
  assert.equal(s.slots.areaExhausted, true);

  // 3) "STO IMAS VO KARPOS?" -> location must RE-TARGET to Карпош (was the bug).
  //    Since nothing in Карпош fits the 60k budget, the answer must SAY so.
  //    THE STOCK LIST IS THE NEW CONTRACT (the operator's [12:02] live rule:
  //    «A KAZI MI STO IMATE VO CENTAR?» over a zero match must list what
  //    EXISTS there with its sizes/prices, never repeat the absence sentence).
  //    So a card may now appear — but only after the honest limit line, and
  //    only a row OF THIS AREA: the old silent Маџари-style spill is still
  //    forbidden, and the reply still ends by asking before widening.
  s = await send('STO IMAS VO KARPOS ?');
  assert.equal(s.slots.location, 'Карпош III');
  assert.ok(sent[2].includes('Карпош III'), `the re-targeted area is named: ${sent[2]}`);
  assert.match(sent[2], /немам[^.]*60\.000/iu, `his own cap is named as unmet: ${sent[2]}`);
  for (const eb of sent[2].matchAll(/Евидентен број (\d+)/gu)) {
    assert.equal(eb[1], '54', `only a KARPOŠ row may be listed (EB 54), never another area: ${sent[2]}`);
  }
  assert.match(sent[2], /Дали/u, `the widen is still ASKED, never taken: ${sent[2]}`);

  // 4) rejection of the ask -> the exhausted line re-asks (still no spill)
  s = await send('NE MI SE DOPAGA');
  assert.ok(EXHAUSTED_ASK.test(sent[3]), sent[3]);
  assert.ok(!sent[3].includes('Евидентен број 63'), sent[3]);

  // 5) pure agreement on the ask -> the search WIDENS: options from the rest of
  //    the city appear ONLY after the ask, never silently before it
  s = await send('DOBRO');
  assert.equal(s.state, 'presentation');
  assert.equal(s.slots.location, undefined);   // area lock released
  assert.equal(s.slots.areaExhausted, false);
  assert.ok(sent[4].includes('Евидентен број 53'), sent[4]); // price-closest to 60k

  // 6) rejection of the widened batch -> next batch from the rest of the city
  s = await send('NE MI SE DOPAGA');
  assert.ok(sent[5].includes('Евидентен број 63'), sent[5]);
  assert.ok(!sent[5].includes('Ги исцрпивме'), sent[5]);
});

test('stuck loop: after exhaustion, fresh criteria is a NEW SEARCH, not an exhausted-loop answer (the 23:26 transcript)', async () => {
  // Mirror the transcript shape: rent, Центар, garsonjera/budget exhausted, then
  // the client pivots with fresh criteria. Custom rows so the re-search has a
  // concrete target for each pivot.
  const rows: Property[] = [
    { eb: 60, id: 60, location: 'Центар', price: 200, service: 'rent', size: '24 м²' },   // garsonjera-ish (24 м²)
    { eb: 61, id: 61, location: 'Центар', price: 250, service: 'rent', size: '35 м²' },
    // msg1 release batch. It MUST be a гapсоњера: the category lock serves only
    // studios under a studio ask (the [04:04] fix — a двособен ridden in as
    // «гарсоњера» was that very bug), so this row carries the feed flag.
    { eb: 62, id: 62, location: 'Карпош III', price: 220, service: 'rent', studio: true, size: '30 м²' },
    { eb: 63, id: 63, location: 'Аеродром', price: 230, service: 'rent', bedrooms: 2, size: '50 м²' },
    { eb: 64, id: 64, location: 'Аеродром', price: 240, service: 'rent', bedrooms: 2, size: '55 м²' },  // msg2 fresh targets —
    { eb: 65, id: 65, location: 'Аеродром', price: 245, service: 'rent', bedrooms: 2, size: '52 м²' },  // two spare: msg1's wide release may consume one
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2326';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Exhaust the Центар garsonjera search: shown EB 60, rejected, exhausted ask.
  let s = await send('SAKAM DA IZNAJMAM GARSONJERA VO CENTAR DO 250 EVRA');
  assert.ok(sent[0].includes('Евидентен број 60'), sent[0]);
  s = await send('NE MI SE DOPAGA');
  assert.equal(s.slots.areaExhausted, true);
  assert.ok(EXHAUSTED_ASK.test(sent[1]), sent[1]);

  // MSG 1 — "drugi garsonjeri nemate ?": extractSlots.garsonjera with NO trigger.
  // Must NOT re-serve the exhausted line — the release re-searches with the
  // fresh criteria and the re-present branch answers the actual question.
  s = await send('drugi garsonjeri nemate ?');
  assert.equal(s.slots.areaExhausted, false, 'criteria message must release the area lock');
  assert.ok(!EXHAUSTED_ASK.test(sent[2]), 'must not loop the exhausted ask again: ' + sent[2]);

  // MSG 2 — "a so edna spalna nesto": bare bedrooms (2 rooms) with NO trigger.
  // applySlots never sees it (classifier STAY), so the release must apply the
  // extracted criteria itself before re-searching. Fresh session — the pivot
  // after exhaustion must re-search with the NEW criteria, never loop the ask.
  const chat2 = 'lina-2326b';
  const send2 = async (m: string) => { await handler.handle('test', chat2, m); return sessions.get(chat2)!; };
  await send2('SAKAM DA IZNAJMAM GARSONJERA VO CENTAR DO 250 EVRA');
  await send2('NE MI SE DOPAGA');
  const s2 = await send2('a so edna spalna nesto');
  assert.equal(s2.slots.areaExhausted, false, 'bedroom pivot must release the area lock');
  assert.equal(s2.slots.bedrooms, 2, 'fresh bedroom criteria must reach slots (STAY event would drop it)');
  assert.ok(/Евидентен број \d+/.test(sent.at(-1)!), 'must re-present property cards for the NEW criteria: ' + sent.at(-1)!);
  assert.ok(!EXHAUSTED_ASK.test(sent.at(-1)!), 'must not loop the exhausted ask again: ' + sent.at(-1)!);
});
test('bare-city ask: "stance vo skopje" never pins a district; openness answers city-wide', async () => {
  // The [21:19] transcript: a client from another city asks for an apartment in
  // the CAPITAL ("skopje") — Lina resolved it to the district Скопје Север,
  // then looped the location ask at "otvoren sum". The contract:
  //   1. bare "skopje" fills NO location slot -> the standard full question
  //      (населба/дел од градот) is asked like for any other criteria gap;
  //   2. "otvoren sum" ANSWERING that ask = "no preference" -> city-wide
  //      presentation, never a loop and never a contact-collection push.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'vlade';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  let s = await send('sakam da kupam stan vo skopje');
  assert.notEqual(s.slots.location, 'Скопје Север');
  assert.equal(s.state, 'discovery');

  s = await send('minimum 2 spalni');
  assert.equal(s.state, 'discovery');

  s = await send('do 180 000');
  // Criteria incomplete (no location) -> the standard location question, NOT a
  // no-match line about a district the client never named.
  assert.equal(s.state, 'discovery');
  assert.ok(/населба|дел од градот|локација/i.test(sent[sent.length - 1]), sent[sent.length - 1]);

  // The openness answer means "anywhere" -> the funnel completes city-wide.
  s = await send('otvoren sum');
  assert.equal(s.state, 'presentation');
  assert.equal(s.slots.anywhere, true);
  assert.ok(/Евидентен број \d+/.test(sent[sent.length - 1]), sent[sent.length - 1]);

  // Anti-regression: an EXPLICIT district ask still pins the district.
  const chat2 = 'gordana';
  await handler.handle('test', chat2, 'sakam da kupam stan vo kisela voda');
  assert.equal(sessions.get(chat2)!.slots.location, 'Кисела Вода');
});

test('multi-area selection: "помало нешто" and bedroom follow-ups stay INSIDE the named areas (never Влае)', async () => {
  // The Влае-spill transcript: "pa moze centar, kisela voda, aerodrom" then
  // "pomalo nesto" / "nesto so edna spalna?" — every presentation must stay in
  // the union of the THREE named areas. EB 55 (Влае) must never appear.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'jovan';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  let s = await send('ve kontaktiram okolu kupuvanje na stan');
  assert.equal(s.state, 'discovery');

  // the multi-area answer captures ALL THREE neighborhoods
  s = await send('pa moze centar, kisela voda, aerodrom');
  const loc = s.slots.location ?? '';
  assert.ok(loc.includes('Центар') && loc.includes('Кисела Вода') && loc.includes('Аеродром'), loc);
  assert.ok(!loc.includes('Влае'), loc);

  // [17:14] pomalo spec: "pomalo nesto" mid-discovery is a SIZE intent —
  // smaller could be garsonjera OR 1-спална — so Lina asks bedrooms (budget
  // still stored, areas kept) instead of presenting a guess. The ask answers
  // with "edna spalna" here; the buy funnel then still needs the budget, so
  // the presentation lands after it.
  s = await send('pomalo nesto');
  assert.equal(s.state, 'discovery');
  assert.ok(sent[2].includes('спални'), sent[2]);
  s = await send('edna spalna');
  assert.equal(s.state, 'discovery');
  s = await send('do 60000 evra');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[4].includes('Евидентен број 53') || sent[4].includes('Евидентен број 63'), sent[4]);
  assert.ok(!sent[4].includes('Влае'), sent[4]); // the spill bug: never Влае

  // "nesto so edna spalna?" -> the NEXT batch, still inside the 3 areas
  s = await send('nesto so edna spalna?');
  assert.equal(s.state, 'presentation');
  assert.ok(!sent[5].includes('Влае'), sent[5]);
  assert.ok(!sent[5].includes('Евидентен број 55'), sent[5]);
});

test('business: деловен простор never asks bedrooms — location/sqm/price, then presentation', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'biz';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  let s = await send('ZDRAVO, SAKAM DA IZNAJMAM DELOVEN PROSTOR VO KARPOS');
  assert.equal(s.slots.business, true);
  assert.equal(s.slots.service, 'rent');
  assert.equal(s.state, 'discovery');
  assert.ok(/(површина|м²|m²|квадрат)/iu.test(sent[0]), sent[0]);
  assert.ok(/(цена|евра)/iu.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('спални'), sent[0]);

  // sqm + price -> complete, but Карпош has NO business space ≤ 500 (EB 56 is
  // locationless, EB 59 is Центар) -> honest no-match: names the drained area
  // and offers registration. [09:29] contract change — the old answer asked
  // "other areas?" after the city-wide retry had already found nothing there,
  // and its last-resort tier then served APARTMENTS to a business ask; a typed
  // miss must never swap the category (see widen-flow test G).
  s = await send('40 KVADRATI, DO 500 EVRA');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[1].includes('Карпош'), sent[1]);
  assert.ok(/запишам|забележам/iu.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('Евидентен број 56'), sent[1]);
  assert.ok(!/Евидентен број/.test(sent[1]), 'never offer another category: ' + sent[1]);
});

test('ZOKI: visit interest ("дали е достапен?") -> fee disclosed -> agreement -> owner ping-pong — never a phone ask before the fee', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'zoki';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) "ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78" -> property_query, property shown
  let s = await send('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  assert.equal(s.state, 'property_query');
  assert.ok(sent[0].includes('Евидентен број 78'), sent[0]);

  // 2) "DALI E SEUSTE DOSTAPEN ?" -> availability ACK asks permission to contact
  //    owner. NO fee yet — the client must confirm they WANT the owner contacted.
  s = await send('DALI E SEUSTE DOSTAPEN ?');
  assert.equal(s.state, 'closing');
  // Bank-backed (20 variants): the anchor word varies — достапен/достапн(а/ост)/слободен/
  // база/активен/евиденција/располагање/понуда/систем — so the regex must span them all.
  assert.ok(/(?:достапен|достапн|постои|база|слободен|активен|евиденциј|располагање|понуда|систем)/i.test(sent[1]), sent[1]); // availability ack
  assert.ok(sent[1].includes('?'), sent[1]); // must be a QUESTION (permission ask)
  assert.ok(!sent[1].includes('500 денари'), sent[1]); // fee NOT yet disclosed
  assert.ok(!sent[1].includes('телефонски'), sent[1]); // no phone ask
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set');

  // 3) "DA" -> client confirms they want the owner contacted -> NOW the fee
  s = await send('DA');
  assert.equal(s.state, 'closing');
  assert.ok(sent[2].includes('500 денари'), sent[2]); // buy fee disclosed
  assert.ok(!s.slots.ownerContactPending, 'ownerContactPending should be cleared');

  // 4) "DA, SE SOGLASUVAM" -> FEE_AGREED -> contact_collection (name+phone now)
  s = await send('DA, SE SOGLASUVAM');
  assert.equal(s.state, 'contact_collection');
  assert.ok(sent[3].includes('име'), sent[3]);

  // 5) name + phone -> visit_scheduling -> preferred time question
  s = await send('ZORAN 078/914 196');
  assert.equal(s.state, 'visit_scheduling');
  assert.ok(sent[4].includes('Кој термин'), sent[4]);

  // 6) proposed time -> owner_checking (the owner ping-pong starts)
  s = await send('UTRE POPLADNE POSLE 6');
  assert.equal(s.state, 'owner_checking');
  assert.ok(s.slots.visitTime?.includes('UTRE'), JSON.stringify(s.slots));
  assert.ok(sent[5].includes('потврдам'), sent[5]); // OWNER_CHECK_ACK
});

test('availability first-ask: "DALI 78 SE IZDAVA USTE ?" hits the availability funnel, never the card', async () => {
  // The 21:09 field transcript (EB 79 there): fresh chat, the FIRST message
  // is an availability ask with the EB embedded. The client knows the
  // property from the website — the answer must be the availability ack
  // ("Би требало да е достапен… да го контактирам сопственикот?"), NOT the
  // full property card re-describing what they already know.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'izdava78';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  let s = await send('DALI 78 SE IZDAVA USTE ?');
  assert.equal(s.state, 'closing');
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending set');
  // availability ack wording (all bank variants), not a card
  assert.ok(/(?:достапен|достапн|постои|база|слободен|активен|евиденциј|располагање|понуда|систем)/i.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('м²'), sent[0]); // no square-meters = no card
  assert.ok(!sent[0].includes('Цената е'), sent[0]); // no price = no card
  // …and the EB he named himself is never read back as an identity line: the
  // cold-read naming ("Евидентен број 63 · гарсоњера, 28 м² · 36.000 евра")
  // exists for a flat the client described by PLACE, not for the number he
  // just typed.
  assert.ok(!/Евидентен број 78 ·/u.test(sent[0]), sent[0]);

  // and the follow-up "DA" proceeds to the fee disclosure (the funnel works)
  s = await send('DA');
  assert.ok(/(?:денари|евра|провизи)/i.test(sent[1]), sent[1]);
});

test('location confirm: "ZNACI NA VODNO E" confirms the discussed property\'s neighborhood, never re-searches', async () => {
  // The 21:27 field transcript: after a nearby-landmark answer, the client
  // concludes the property is in Водно. The old behavior parsed "Водно" as a
  // fresh search and replied "немам слободен имот во Водно" — about a
  // property that IS in Водно. Lina must confirm or correct from the feed.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'vodno-confirm';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // property under discussion: EB 77 (Водно, rent)
  await send('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 77');
  const s = await send('ZNACI NA VODNO E');
  // CONFIRMATION, not a no-match search (Водно is a mountain: "на Водно")
  assert.ok(/Точно, Станот со Евидентен број 77 се наоѓа на Водно/i.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('За жал'), sent[1]); // never the no-match line
  assert.ok(!sent[1].includes('други локации'), sent[1]);
  assert.equal(s.state, 'property_query'); // stays put

  // a WRONG conclusion gets corrected from the feed
  const { handler: h2, sessions: ss2, sent: sent2 } = makeHandler();
  const send2 = async (m: string) => { await h2.handle('test', 'vodno-wrong', m); return ss2.get('vodno-wrong')!; };
  await send2('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 77');
  await send2('ZNACI NA KARPOS E');
  assert.ok(/всушност се наоѓа на Водно/i.test(sent2[1]), sent2[1]);

  // NA/VO agreement: Водно is a mountain — "на Водно", never "во Водно"
  assert.ok(/се наоѓа на Водно/i.test(sent[1]), sent[1]);
  assert.ok(!/се наоѓа во Водно/i.test(sent[1]), sent[1]);

  // Bare QUESTION forms hit the same confirm/correct branch (the property is
  // explicitly identified — EB 77 — which is the question-form anchor)
  const { handler: h3, sessions: ss3, sent: sent3 } = makeHandler();
  const send3 = async (m: string) => { await h3.handle('test', 'vodno-q', m); return ss3.get('vodno-q')!; };
  await send3('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 77');
  await send3('dali e vo vodno?');
  assert.ok(/се наоѓа на Водно/i.test(sent3[1]), sent3[1]);

  const { handler: h4, sessions: ss4, sent: sent4 } = makeHandler();
  const send4 = async (m: string) => { await h4.handle('test', 'vodno-li', m); return ss4.get('vodno-li')!; };
  await send4('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 77');
  await send4('vo vodno li e?');
  assert.ok(/се наоѓа на Водно/i.test(sent4[1]), sent4[1]);
});

test('STAPI VO KONTAKT I INFORMIRAJ ME in closing = contact order, not the documents lecture', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'stapi';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // The exact 12:51 field transcript: availability ack -> ownerContactPending,
  // then the client ORDERS the contact.
  await send('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  let s = await send('DALI E SEUSTE DOSTAPEN ?');
  assert.equal(s.state, 'closing');
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set');

  s = await send('STAPI VO KONTAKT I INFORMIRAJ ME');
  // NEVER the documents.info text (the inform-stem used to match forms?).
  assert.ok(!sent.some(t => t.includes('лична карта')), `documents lecture leaked: ${sent.join(' | ')}`);
  // The funnel proceeds: fee disclosed (buy: 500 денари) — the fee is the
  // gate before the owner is contacted, and "informiraj me" is satisfied by
  // the owner's availability+price relay that follows.
  assert.equal(s.state, 'closing');
  assert.ok(sent[2].includes('500 денари'), `expected fee disclosure, got: ${sent[2]}`);
  assert.ok(!s.slots.ownerContactPending, 'ownerContactPending cleared after the contact order');

  // The funnel continues normally from there.
  s = await send('DA, SE SOGLASUVAM');
  assert.equal(s.state, 'contact_collection');
  s = await send('MARKO 078/914 196');
  assert.equal(s.state, 'visit_scheduling');
});

test('ZOKI: "кога може да се погледне" is visit interest too — enters the fee funnel at the confirm gate', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'zoki2';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  const s = await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');
  assert.equal(s.state, 'closing');
  // The [19:56] rule: a timing QUESTION gets the owner-contact confirm ask
  // (amount-free), never the fee disclosure — the fee comes after "во ред".
  assert.ok(/сопствени/iu.test(sent[1]), sent[1]);
  assert.ok(/\?\s*$/u.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('500 денари'), sent[1]);
  assert.ok(!sent[1].includes('телефонски'), sent[1]);
  const s2 = await send('VO RED');
  assert.ok((sent[sent.length - 1] ?? '').includes('500 денари'), sent[sent.length - 1]);
  // CHANGED CONTRACT (the 300-ден capture): "VO RED" agreed to the VISIT,
  // which is exactly why the fee is now being disclosed. The turn that
  // DISCLOSES the fee cannot also register fee consent — the next message
  // (even a fee question) used to jump straight to contact collection.
  assert.equal(s2.slots.viewingFeeAgreed, undefined, 'the disclosure turn is not fee consent');
});

// The LLM is UP but (mis)classifies the fee-why question as FEE_REFUSED — its
// own rules literally list "зошто надомест" as a refusal. The handler must
// detect the why-question and answer the agency's rationale WITHOUT burning a
// persuasion rung; a GENUINE refusal still uses the ladder.
class FeeWhyMisclassifyingLlm implements LlmClient {
  async complete(args: { role: string; messages: { role: string; content: string }[] }): Promise<string> {
    const last = args.messages[args.messages.length - 1].content;
    if (args.role === 'respond') return 'Еве ги деталите за имотот.';
    if (/DALI E SEUSTE|KOGA BI|кога може|КОГА БИ/i.test(last)) return JSON.stringify({ event: 'INTERESTED', propertyId: 78 });
    if (/ZOSTO|NIKOJ|ЗОШТО|НАПЛАЌАТЕ|NAPLATUVATE/i.test(last)) return JSON.stringify({ event: 'FEE_REFUSED', reason: 'зошто надомест' });
    if (/не сакам да платам|NE SAKAM DA PLATAM/i.test(last)) return JSON.stringify({ event: 'FEE_REFUSED', reason: 'refusal' });
    if (/NE MI SE DOPAGA|DOPAGA/i.test(last)) return JSON.stringify({ event: 'REJECTED', reason: 'rejection' });
    return JSON.stringify({ event: 'PROPERTY_ID_REQUESTED', propertyId: 78 });
  }
}

// The pivot answer is bank-backed (wording varies) — the contract is the
// OFFER itself (other neighborhoods), never the exact sentence.
const PIVOT_OFFER = /(?:друга населба|други населби|друг дел од градот|други делови|друга локаци|други опции|други имоти|останати)/iu;

// Build a handler with the given feed rows + LLM.
function makeFeeHandler(rows: Property[], llm: LlmClient): { handler: InboundHandler; sessions: SessionStore; sent: string[] } {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  return { handler, sessions, sent };
}

// Reach closing on EB 78 (Капиштец) — the [19:56] funnel order: the timing
// question gets the owner-contact CONFIRM ask; the fee is disclosed only
// after the client agrees ("во ред").
async function reachClosing(send: (m: string) => Promise<unknown>): Promise<void> {
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');
}

test('fee resistance runs the LADDER: one persuasion → the agency rule → the decision (never a neighborhood pivot)', async () => {
  const { handler, sessions, sent } = makeFeeHandler(ROWS, new FeeWhyMisclassifyingLlm());
  const chatId = 'zoki3';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await reachClosing(send);
  // [19:56]: the timing question armed the confirm gate; the fee itself is
  // disclosed only after "во ред" — the refusal ladder below is unchanged.
  assert.ok(/сопствени/iu.test(sent[1]), sent[1]); // the confirm ask came first

  // "зощо наплаќате?" is a WHY question, not a refusal — Lina answers
  // with the agency rationale (fee.why) and stays at closing. The pivot to
  // alternatives only fires for actual refusals (FEE_REFUSED), not questions.
  let s = await send('zosto naplatuvate poseta ?');
  assert.equal(s.state, 'closing', JSON.stringify(s)); // stays at closing — not a refusal
  assert.equal(s.slots.feeRejections, undefined, JSON.stringify(s.slots)); // a question, not a refusal
  const why = sent[2];
  assert.ok(/(?:филтер|филтрираме|препознава|издвојуваме|селекци)/iu.test(why), why); // the filter rationale
  assert.ok(!why.includes('500 денари'), why); // never a disclosure repeat
  assert.ok(!/Евидентен број/.test(why), why); // no property cards in a why-answer

  // 1st genuine refusal → the ONE persuasion (value framing, the buy copy)
  s = await send('не сакам да платам');
  assert.equal(s.state, 'closing'); // the fee question is still on the table
  assert.equal(s.slots.feeRejections, 1); // 1st resistance counted
  assert.ok(sent[3].includes('500 денари'), sent[3]); // persuade.1 anchors the amount
  assert.ok(!PIVOT_OFFER.test(sent[3]), sent[3]); // no alternatives dumped mid-fee-fight

  // 2nd resistance → the AGENCY RULE (the fee is in our published price list),
  // never a second persuasion and never a property pivot
  s = await send('не сакам да платам');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.feeRejections, 2); // 2nd resistance counted
  const rule = sent[4];
  assert.ok(/правил|ценовник|политик/iu.test(rule), rule); // the rule is stated
  assert.ok(!rule.includes('500 денари'), rule); // no second disclosure
  assert.ok(!/Евидентен број/.test(rule), rule); // never property cards

  // 3rd resistance → THE DECISION: book under these conditions, or not
  s = await send('не сакам да платам');
  assert.equal(s.state, 'closing'); // the answer (not the question) moves the funnel
  assert.equal(s.slots.feeRejections, 3);
  const decision = sent[5];
  assert.ok(/дали\s+да\s+(?:ја\s+)?закажам/iu.test(decision), decision); // the binary ask
  assert.ok(/Одлуката е Ваша/iu.test(decision), decision); // the decision is the client's
  assert.ok(!PIVOT_OFFER.test(decision), decision); // still no pivot

  // 4th resistance → the bye protocol: the client answered the decision with NO
  s = await send('NE, NEMA DA PLATAM');
  assert.equal(s.state, 'queued', JSON.stringify(s));
  assert.equal(s.slots.feeRejections, 4);
  // The graceful close is a POOL of ten variants and TWO of them are
  // "Благодарам"-only (no "пријатен ден"/"Убав ден"/"најдобро"), so pinning
  // those three words made this check depend on which variant the rotation
  // happened to serve that run. The contract is: the bye protocol answered —
  // i.e. the reply IS a fee.graceful.close variant and it asks nothing.
  assert.ok(RESPONSE_BANK['fee.graceful.close'].includes(sent[6].trim()), sent[6]);
  assert.ok(!/\?/.test(sent[6]), sent[6]);
});

test('the DECISION answered with YES continues the workflow (contact collection), never a re-persuasion', async () => {
  const { handler, sessions, sent } = makeFeeHandler(ROWS, new FeeWhyMisclassifyingLlm());
  const chatId = 'zoki4';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // The fee is DISCLOSED but not agreed: the visit interest serves the ask.
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  let s = await send('SAKAM DA JA VIDAM');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.viewingFeeAgreed, undefined, 'disclosed, not agreed');
  assert.ok(sent[1].includes('500 денари'), sent[1]);

  s = await send('не сакам да платам'); // 1st resistance → the one persuasion
  assert.equal(s.slots.feeRejections, 1);
  assert.ok(sent[2].includes('500 денари'), sent[2]);
  s = await send('не сакам да платам'); // 2nd → the agency rule
  assert.equal(s.slots.feeRejections, 2);
  assert.ok(/правил|ценовник|политик/iu.test(sent[3]), sent[3]);
  s = await send('не сакам да платам'); // 3rd → the decision question
  assert.equal(s.slots.feeRejections, 3);
  assert.ok(/дали\s+да\s+(?:ја\s+)?закажам/iu.test(sent[4]), sent[4]);

  // The client answers the decision with YES → the workflow continues.
  s = await send('DOBRO, ZAKAZI');
  assert.equal(s.state, 'contact_collection', JSON.stringify(s));
  assert.ok(/име|презиме|телефон/iu.test(sent[5]), sent[5]); // the contact ask, not a fee line
});

test('no alternatives anywhere: the fee question stays — filter rationale for why, persuasion ladder for refusals', async () => {
  // A feed with ONLY EB 78 — nothing else exists in any neighborhood.
  const single = new FakeProps([{ eb: 78, id: 78, location: 'Капиштец', price: 185000, service: 'buy' }]);
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const llm = new FeeWhyMisclassifyingLlm();
  const classifier = new Classifier(llm, cfg, single);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties: single,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'zoki5';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await reachClosing(send);

  // why-question with NOTHING else available -> the filter rationale (fee.why),
  // state stays at the fee question — no cards, no pivot.
  let s = await send('zosto naplatuvate poseta ?');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.feeRejections, undefined);
  const why = sent[2];
  assert.ok(/(?:филтер|филтрираме|препознава|издвојуваме|селекци)/iu.test(why), why); // the filter rationale
  assert.ok(/(?:симболич)/iu.test(why), why); // symbolic for serious clients
  assert.ok(/Дали (?:се согласувате|го прифаќате|Ви одговара|би прифатиле)/u.test(why), why); // agreement re-ask
  assert.ok(!why.includes('500 денари'), why); // never a disclosure repeat
  assert.ok(!why.includes('Евидентен број'), why); // no cards

  // a genuine REFUSAL with nothing else -> the persuasion ladder burns a rung
  s = await send('не сакам да платам');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.feeRejections, 1);
  assert.ok(sent[3].includes('500 денари'), sent[3]); // persuade.1 anchors the amount
});

test('"DOGOVORI MI ZA OVOJ SO BROJ 89" is visit interest — fee disclosed first, never the property-query re-ask', async () => {
  // EB 89 must be LIVE in this fixture: the 2026-12-22 operator policy serves
  // the missing notice (no fee) for an EB that is not on the live page, so a
  // visit-command test needs a real listing to reach the fee disclosure.
  const visitRows: Property[] = [
    ...ROWS,
    { eb: 89, id: 89, location: 'Аеродром', price: 60000, service: 'buy' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(visitRows);
  const chatId = 'dogovori';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact paste: the client is in presentation and explicitly asks to
  // ARRANGE the visit for EB 89 — the bare number must not downgrade this to
  // "tell me about 89" (property_query + card + "Дали овој имот Ви одговара?").
  let s = await send('SAKAM DA KUPAM MALO STANCE VO AERODROM, DO 120.000 EVRA');
  assert.equal(s.state, 'presentation');
  s = await send('DOGOVORI MI ZA OVOJ SO BROJ 89');
  assert.equal(s.state, 'closing'); // straight to the fee, not a card re-ask
  assert.equal(s.slots.interestedPropertyId, 89);
  assert.ok(sent[1].includes('500 денари'), sent[1]); // buy fee disclosed (code-built)
  assert.ok(!sent[1].includes('Дали овој имот Ви одговара'), sent[1]); // never the closing question again

  // the same message with the Latin imperative must also route to closing
  const { handler: h2, sessions: s2, sent: sent2 } = makeHandlerWithRows(visitRows);
  const chatId2 = 'dogovori2';
  const send2 = async (m: string) => { await h2.handle('test', chatId2, m); return s2.get(chatId2)!; };
  let t = await send2('SAKAM DA KUPAM MALO STANCE VO AERODROM, DO 120.000 EVRA');
  assert.equal(t.state, 'presentation');
  t = await send2('ZAKAZI MI ZA OVOJ SO BROJ 89');
  assert.equal(t.state, 'closing');
  void sent2;
});

test('an LLM sloppy location ("во Кисела Вода кај пазар") is stripped — deterministic is the source of truth for slots', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new SloppyLocationLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'sloppy';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  const s = await send('SAKAM DA KUPAM STAN'); // the LLM invents the location
  assert.equal(s.state, 'discovery');
  // GLOBAL FIX: LLM-invented slots are stripped. The deterministic layer is
  // the source of truth — 'SAKAM DA KUPAM STAN' has no location, so
  // location stays undefined. The discovery ask should ask about location.
  assert.equal(s.slots.location, undefined); // LLM-invented location stripped
  assert.ok(/дел од градот|населба|локаци/.test(sent[0]), sent[0]); // asks location
  assert.ok(!sent[0].includes('кај пазар'), sent[0]); // garbage never reaches reply
  assert.ok(!sent[0].includes('Разбрав — барате'), sent[0]);
});

test('an LLM garbage location ("кукја пофтина") never reaches the reply — the real location from the message wins', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new GarbageLocationLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'gloc';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  const s = await send('SAKAM DA KUPAM STAN VO KISELA VODA'); // message carries the real location
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.location, 'Кисела Вода');
  // no recap — the reply asks what's missing, and the garbage never reaches it
  assert.ok(/спални/.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('кукја'), sent[0]);
  assert.ok(!sent[0].includes('пофтина'), sent[0]);
  assert.ok(!sent[0].includes('Разбрав — барате'), sent[0]);
});

test('an LLM garbage budget ("кукја пофтина евра") never reaches the reply — the real budget wins', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new GarbageBudgetLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'budget';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the LLM says budget="кукја пофтина евра" but the message says DO 50000
  // EVRA — the garbage is dropped and the REAL budget is stored
  const s = await send('SAKAM DA KUPAM STAN DO 50000 EVRA');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.budget, '50000');
  // no recap — the reply asks the missing location, never echoes the budget
  assert.ok(/(дел од градот|населба|локаци)/iu.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('50.000'), sent[0]);
  assert.ok(!sent[0].includes('кукја'), sent[0]);
  assert.ok(!sent[0].includes('пофтина'), sent[0]);
  assert.ok(!sent[0].includes('Разбрав — барате'), sent[0]);
});

test('"SAKAM DA KUPAM KUKJA" is a HOUSE request — discovery speaks куќа, never стан', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'kukja';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  let s = await send('SAKAM DA KUPAM KUKJA');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.service, 'buy');
  assert.equal(s.slots.house, true);
  // NO recap — just the missing question, house-wording intact
  assert.ok(/куќ/.test(sent[0]) && /(дел од градот|населба|локаци)/iu.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('барате куќа за купување'), sent[0]);
  assert.ok(!sent[0].includes('стан'), sent[0]);
  assert.ok(!sent[0].includes('Разбрав — барате'), sent[0]);
});

test('Viber: the contacting number (sender id) is known and stored — contact completes with the name alone', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = '38970123456'; // real Viber sender id = the caller's phone number
  const send = async (m: string) => { await handler.handle('viber', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  let s = await send('GORAN MOZE NA OVOJ BROJ');
  assert.equal(s.state, 'visit_scheduling'); // name alone completes the contact
  assert.equal(s.slots.phone, '38970123456'); // THE contacting number is stored
  assert.ok(s.slots.name === 'Goran' || s.slots.name === 'Горан', JSON.stringify(s.slots));
  // the contact ask was name-only — Lina never asks for a number she already has
  assert.ok(sent[3].includes('име и презиме'), sent[3]);
  assert.ok(!sent[3].includes('телефонски'), sent[3]);
});

test('LLM-free: "lile" then "078914198" — the phone is never eaten as a budget, and the re-ask never repeats the known name', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'lile';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // reach contact_collection (LLM-down, the transcript flow: EB -> availability -> confirm contact -> fee -> agree)
  await send('ve kontaktiram vo vrska so oglasot so evidenten broj 53');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  let s = await send('lile');
  assert.equal(s.state, 'contact_collection');
  assert.equal(s.slots.name, 'Lile', JSON.stringify(s.slots));
  assert.equal(s.slots.phone, undefined);
  // with the name known, the ask is PHONE-ONLY — never repeats the name
  const askPhone = sent[sent.length - 1];
  assert.ok(/телефон|број/i.test(askPhone), askPhone);
  assert.ok(!/име и презиме/i.test(askPhone), askPhone);

  s = await send('078914198');
  // the digits must be a PHONE, not a budget — contact completes to visit_scheduling
  assert.equal(s.state, 'visit_scheduling', JSON.stringify(s.slots));
  assert.equal(s.slots.phone, '078914198', JSON.stringify(s.slots));
  assert.equal(s.slots.name, 'Lile', JSON.stringify(s.slots));
  assert.equal(s.slots.budget, undefined, JSON.stringify(s.slots));
});

test('LLM-free: "па ти ги напишав" never overwrites the stored name', async () => {
  const { handler, sessions } = makeHandler();
  const chatId = 'napisav';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ve kontaktiram vo vrska so oglasot so evidenten broj 53');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  let s = await send('lile');
  assert.equal(s.slots.name, 'Lile');
  s = await send('pa ti gi napisav');
  assert.equal(s.slots.name, 'Lile', JSON.stringify(s.slots)); // NOT "Napisav"
  assert.equal(s.state, 'contact_collection');
});

// An LLM that is UP but fills the contact/time fields with GARBAGE ("кукја
// пофтина" as name/phone/visitTime). parseClassified must drop the garbage
// and the deterministic intake must fill the REAL values from the message —
// the appointment record can never store the garbage.
class GarbageContactLlm implements LlmClient {
  async complete(args: { role: string; messages: { role: string; content: string }[] }): Promise<string> {
    const last = args.messages[args.messages.length - 1].content;
    if (args.role === 'respond') return 'Еве ги деталите за имотот.';
    if (/DALI E SEUSTE|кога може|KOGA BI/i.test(last)) return JSON.stringify({ event: 'INTERESTED', propertyId: 78 });
    if (/SOGLASUVAM/i.test(last)) return JSON.stringify({ event: 'FEE_AGREED' });
    if (/ZORAN/i.test(last)) return JSON.stringify({ event: 'CONTACT_PROVIDED', name: 'кукја пофтина', phone: 'кукја пофтина' });
    if (/UTRE|MOZAM/i.test(last)) return JSON.stringify({ event: 'VISIT_TIME_PROVIDED', visitTime: 'кукја пофтина' });
    return JSON.stringify({ event: 'PROPERTY_ID_REQUESTED', propertyId: 78 });
  }
}

test('garbage name/phone/visitTime from the LLM never reach the appointment record — deterministic intake fills the real values', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new GarbageContactLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const appointments = new AppointmentStore(db);
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments, escalations: new EscalationStore(db), meta: new MetaStore(db), channels });
  const chatId = 'garbcontact';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  let s = await send('ZORAN PETROVSKI 078/914 196');
  // the garbage name/phone were dropped -> deterministic detectContact filled
  // the real ones from the message
  assert.equal(s.state, 'visit_scheduling');
  assert.equal(s.slots.name, 'Zoran Petrovski', JSON.stringify(s.slots));
  assert.equal(s.slots.phone, '078914196', JSON.stringify(s.slots));

  s = await send('MOZAM UTRE POPLADNE POSLE 6');
  assert.equal(s.state, 'owner_checking');
  assert.ok(s.slots.visitTime?.includes('UTRE'), JSON.stringify(s.slots));

  handler.ownerAnswer(chatId, 78, detectOwnerVerdict('да, може', s.slots.visitTime ?? '')!);
  await new Promise(r => setTimeout(r, 50));
  const rows = appointments.listByChat(chatId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].clientName, 'Zoran Petrovski');
  assert.equal(rows[0].clientPhone, '078914196');
  assert.ok(rows[0].time?.includes('UTRE'), JSON.stringify(rows[0]));
  // NOT a single trace of the LLM garbage in the persisted record
  assert.ok(!rows[0].clientName.includes('кукја'), JSON.stringify(rows[0]));
  assert.ok(!rows[0].clientPhone.includes('кукја'), JSON.stringify(rows[0]));
  assert.ok(!rows[0].time?.includes('кукја'), JSON.stringify(rows[0]));
});

test('owner_checking: the client rejects the proposed time -> new time collected, owner re-asked with it (ping-pong survives)', async () => {
  const { handler, sessions, sent } = makeHandler();
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const chatId = 'ping4';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  // A WEEKDAY-ANCHORED TERM ON PURPOSE: the appliance refuses weekend terms
  // (the [10:33] working-hours rule), and «утре» is a Saturday/Sunday whenever
  // this suite runs on a Friday or a Saturday — a date-dependent pin. The
  // ping-pong under test (a clock-only counter inherits the day under
  // negotiation) is what matters, and a named weekday keeps it deterministic.
  let s = await send('VO PONEDELNIK VO 18:00');
  assert.equal(s.state, 'owner_checking');
  assert.equal(ownerAsks.length, 1);
  // The [14:22] contract: the owner reads the TRANSLATED term (canonical
  // dated form), never the client's raw shorthand.
  // Weekday enumerated across the WEEK: "утре" resolves to a concrete date
  // whose name rolls over at midnight (written Saturday → Недела; run past
  // midnight → Недела). The contract being pinned is the CANONICAL dated
  // form (day name + dd.mm.yyyy + clock) — never the raw client shorthand.
  assert.match(ownerAsks[0], /посета: (?:Понеделник|Вторник|Среда|Четврток|Петок|Сабота|Недела), \d{2}\.\d{2}\.\d{4} во 18:00/u, ownerAsks[0]);

  // the client can't do the proposed time -> back to the time question, NOT
  // the patience line, and no new owner ask for a time the client rejected
  s = await send('NE MOZAM VO 18:00 DALI MOZE POKASNO');
  assert.equal(s.state, 'visit_scheduling');
  assert.ok(sent[6].includes('Кој термин'), sent[6]);
  assert.equal(ownerAsks.length, 1);

  // a NEW concrete time -> owner_checking again, owner re-asked WITH it
  s = await send('MOZAM VO 19:00');
  assert.equal(s.state, 'owner_checking');
  assert.equal(ownerAsks.length, 2);
  assert.ok(ownerAsks[1].includes('19:00'), ownerAsks[1]);
  // SECOND OWNER TURN (the [00:23] contract): the re-ask names BOTH the term
  // the client cannot do and the new proposal — it is no longer a repeat of
  // the first-time intro and no longer drops the refused term.
  assert.match(ownerAsks[1], /^\d+: Клиентот не е во можност за посета во .*18:00.*Има друг предлог: .*19:00.*\?$/u, ownerAsks[1]);
  assert.ok(!/Дали е сè уште достапна|Ве контактирам во врска/u.test(ownerAsks[1]), ownerAsks[1]);
});

test('visit time survives an LLM misread: "MOZAM UTRE POSLE 18:00" as DETAILS_PROVIDED still starts the owner ping-pong', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new MisreadTimeLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  const ownerAsks: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  handler.onOwnerAsk = (_c, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const chatId = 'misread';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  let s = await send('MOZAM UTRE POSLE 18:00'); // the user's paste wording
  assert.equal(s.state, 'owner_checking'); // NOT stuck re-asking the time
  assert.ok(s.slots.visitTime?.includes('UTRE'), JSON.stringify(s.slots));
  assert.equal(ownerAsks.length, 1);
  assert.ok(ownerAsks[0].includes('78') && /достап|слободн/iu.test(ownerAsks[0]), ownerAsks[0]);
  assert.ok(sent[5].includes('потврдам'), sent[5]); // to the client: waiting
});

test('owner ping-pong: Lina ASKS the owner, his plain-text answer is relayed — ok / counter / gone', async () => {
  const { handler, sessions, sent } = makeHandler();
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const tick = () => new Promise(r => setTimeout(r, 50));
  const toOwner = (chatId: string, eb: number, t: string) =>
    handler.ownerAnswer(chatId, eb, detectOwnerVerdict(t, 'UTRE POPLADNE POSLE 6')!);
  const last = () => sent[sent.length - 1];

  // --- scenario 1: owner says OK -> the visit is confirmed at the client's time
  const c1 = 'ping1';
  const s1 = async (m: string) => { await handler.handle('test', c1, m); return sessions.get(c1)!; };
  await s1('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await s1('DALI E SEUSTE DOSTAPEN ?');
  await s1('DA'); // confirm owner contact
  await s1('DA, SE SOGLASUVAM');
  await s1('ZORAN 078/914 196');
  let s = await s1('UTRE POPLADNE POSLE 6');
  assert.equal(s.state, 'owner_checking');
  assert.ok(last().includes('потврдам'), last()); // to the client: waiting
  // the ping-pong QUESTION reached the owner (available now? agree to the time?)
  assert.equal(ownerAsks.length, 1);
  assert.ok(ownerAsks[0].includes('78') && /достап|слободн/iu.test(ownerAsks[0]), ownerAsks[0]);
  // Weekday enumerated across the WEEK: "утре" resolves to a concrete date
  // whose name rolls over at midnight (written Saturday → Недела; run past
  // midnight → Недела). The contract being pinned is the CANONICAL dated
  // form (day name + dd.mm.yyyy + clock) — never the raw client shorthand.
  assert.match(ownerAsks[0], /посета: (?:Понеделник|Вторник|Среда|Четврток|Петок|Сабота|Недела), \d{2}\.\d{2}\.\d{4} во 18:00/u, ownerAsks[0]);
  // owner: "да, може" (plain text) -> ok -> confirmed at the proposed time
  toOwner(c1, 78, 'da, moze');
  await tick();
  s = sessions.get(c1)!;
  assert.equal(s.state, 'pending');
  assert.ok(last().includes('Договорена посета'), last());

  // --- scenario 2: owner COUNTERS with петок во 11 -> relayed -> client accepts
  const c2 = 'ping2';
  const s2 = async (m: string) => { await handler.handle('test', c2, m); return sessions.get(c2)!; };
  await s2('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await s2('DALI E SEUSTE DOSTAPEN ?');
  await s2('DA'); // confirm owner contact
  await s2('DA, SE SOGLASUVAM');
  await s2('ZORAN 078/914 196');
  s = await s2('UTRE POPLADNE POSLE 6');
  assert.equal(ownerAsks.length, 2);
  toOwner(c2, 78, 'ne, samo vo petok vo 11');
  await tick();
  s = sessions.get(c2)!;
  assert.equal(s.state, 'time_confirm');
  // Canonical counter display (the [19:29] capture): day + date + 24h clock —
  // the lossy mkTimePhrase bare clock ('Петок во 11') is gone.
  assert.ok(/Петок, \d{2}\.\d{2}\.\d{4} во 11:00/u.test(last()), last()); // relayed to the client
  s = await s2('VO RED, TOA VREME E DOBRO');
  assert.equal(s.state, 'pending');
  assert.ok(last().includes('Договорена посета'), last());

  // --- scenario 3: owner says GONE -> honest message, no fake confirmation
  const c3 = 'ping3';
  const s3 = async (m: string) => { await handler.handle('test', c3, m); return sessions.get(c3)!; };
  await s3('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await s3('DALI E SEUSTE DOSTAPEN ?');
  await s3('DA'); // confirm owner contact
  await s3('DA, SE SOGLASUVAM');
  await s3('ZORAN 078/914 196');
  s = await s3('UTRE POPLADNE POSLE 6');
  assert.equal(ownerAsks.length, 3);
  toOwner(c3, 78, 'prodaden e');
  await tick();
  s = sessions.get(c3)!;
  assert.equal(s.state, 'presentation');
  assert.ok(last().includes('продаден'), last());
  assert.ok(!last().includes('Договорена'), last());
});

test('owner counter-offer: accept/reject the owner time works with every LLM down', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'bob';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // reach owner_checking (interest -> fee -> agree -> contact -> time)
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  let s = await send('UTRE POPLADNE POSLE 6');
  assert.equal(s.state, 'owner_checking');

  // owner counter-proposes a different time -> time_confirm
  const agent = handler.ownerAgent as unknown as {
    simulate?: (chatId: string, eb: number, action: 'ok' | 'sold' | 'rented' | 'counter', ownerTime?: string) => boolean;
  };
  assert.ok(agent.simulate?.(chatId, 78, 'counter', 'петок во 17:00'));
  await new Promise(r => setTimeout(r, 50)); // let the enqueued verdict land
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'time_confirm');
  assert.ok(/Петок, \d{2}\.\d{2}\.\d{4} во 17:00/u.test(sent[6]), sent[6]); // canonical 24h counter relay

  // accept the counter-time -> pending (confirmed appointment), LLM down
  s = await send('VO RED, TOA VREME E DOBRO');
  assert.equal(s.state, 'pending');
  assert.ok(sent[7].includes('Договорена посета'), sent[7]);
});

test('owner refusal "denes nema da mozam" is a COUNTER — the visit is never confirmed, the owner text never stored as the time', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'odbi';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // reach owner_checking (interest -> fee -> agree -> contact -> time)
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  // WEEKDAY-ANCHORED START (see the ping-pong test): the counter below inherits
  // the day under negotiation, and on a Friday/Saturday run «денеска» resolves
  // to a weekend the agency refuses — a date-dependent pin, not a defect.
  let s = await send('VO PONEDELNIK VO 18:00');
  assert.equal(s.state, 'owner_checking');

  // THE PASTE: the owner says he CAN'T today but proposes tomorrow 16:00.
  // The refusal must NEVER resolve to ok (that closed the deal in the field)
  // and the raw owner text must never become the stored visit time.
  handler.ownerAnswer(chatId, 78, detectOwnerVerdict('denes nema da mozam. utre vo 16:00 ?', 'VO PONEDELNIK VO 18:00')!);
  await new Promise(r => setTimeout(r, 50)); // let the enqueued verdict land
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'time_confirm');
  const relay = sent[sent.length - 1];
  // The counter time is relayed canonically (the [12:42] normalizeOwnerTime
  // contract: dated form, never the raw owner/client shorthand).
  assert.ok(/Утре во 16:00|(?:Недела|Понеделник|Вторник|Среда|Четврток|Петок|Сабота), \d{2}\.\d{2}\.\d{4} во 16:00/u.test(relay), relay);
  assert.ok(!relay.includes('Договорена посета'), relay); // NOT closed
  assert.ok(!relay.includes('nema da mozam'), relay);      // raw owner text never relayed verbatim
  assert.ok(!(s.slots.ownerTime ?? '').includes('nema da mozam'), JSON.stringify(s.slots));

  // client accepts the counter -> pending (confirmed at the OWNER's time)
  s = await send('VO RED, TOA VREME E DOBRO');
  assert.equal(s.state, 'pending');
  assert.ok(sent[sent.length - 1].includes('Договорена посета'), sent[sent.length - 1]);
  assert.ok(/Утре во 16:00|(?:Недела|Понеделник|Вторник|Среда|Четврток|Петок|Сабота), \d{2}\.\d{2}\.\d{4} во 16:00/u.test(sent[sent.length - 1]), sent[sent.length - 1]);
});

// EXPECTATIONS UPDATED (the [00:11] rule): a bare owner refusal no longer asks
// the CLIENT for another time. The OWNER is asked for a term of his own and the
// client hears the holding line; the invariants this test owns are unchanged —
// no fabricated «по договор» term, nothing booked at the refused time, and the
// owner is re-asked with whatever the client proposes next.
test('owner BARE refusal (no alternative time): no fabricated "по договор" term — the OWNER is asked for his term', async () => {
  const { handler, sessions, sent } = makeHandler();
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const chatId = 'bare';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  // WEEKDAY-ANCHORED START (see the ping-pong test): «утре» is a weekend on a
  // Friday/Saturday run, and the weekday makes the clock-only counter below
  // deterministic.
  let s = await send('VO PONEDELNIK VO 18:00');
  assert.equal(s.state, 'owner_checking');

  // THE FIELD: the owner refuses the proposed time without offering another
  handler.ownerAnswer(chatId, 78, detectOwnerVerdict('ne mozam vo toj termin', 'VO PONEDELNIK VO 18:00')!);
  await new Promise(r => setTimeout(r, 50)); // let the enqueued verdict land
  s = sessions.get(chatId)!;
  const relay = sent[sent.length - 1];
  assert.equal(s.state, 'owner_checking');       // NOT time_confirm — nothing to accept
  // The OWNER is asked for his own day and hour (a second ask on his channel).
  assert.equal(ownerAsks.length, 2, JSON.stringify(ownerAsks));
  assert.match(ownerAsks[1], /Кој ден и час Ви одговараат/iu, ownerAsks[1]);
  // Refusal invariant (bank variants paraphrase: не може / не му одговара /
  // спречен / зафатен / не е во можност …) — the client hears WHY.
  assert.ok(/(?:не\s+може|нема\s+можност|не\s+е\s+во\s+можност|не\s+му\s+одговара|спречен|зафатен|не\s+е\s+слободен|не\s+е\s+изведлив|не\s+можам\s+да\s+го\s+потврдам)/iu.test(relay), relay);
  // …and NO question back at him: the calendar is not his to fix.
  assert.ok(!/\?/u.test(relay), `no client-side re-ask: ${relay}`);
  assert.ok(!relay.includes('по договор'), relay); // no fabricated term
  assert.ok(!relay.includes('Договорена посета'), relay); // never closed at the refused time

  // the client proposes ANOTHER time -> the owner is re-asked with it
  s = await send('MOZAM VO 19:00');
  assert.equal(s.state, 'owner_checking');
  assert.equal(ownerAsks.length, 3);
  assert.ok(ownerAsks[2].includes('19:00'), ownerAsks[2]);
  // SECOND OWNER TURN (the [00:23] contract): the re-ask names BOTH the term
  // the client cannot do and the new proposal — it is no longer a repeat of
  // the first-time intro and no longer drops the refused term.
  assert.match(ownerAsks[2], /^\d+: Клиентот не е во можност за посета во .*18:00.*Има друг предлог: .*19:00.*\?$/u, ownerAsks[2]);
  assert.ok(!/Дали е сè уште достапна|Ве контактирам во врска/u.test(ownerAsks[2]), ownerAsks[2]);
});

test('TUI /owner counter WITHOUT a time = bare refusal: same honest path, never "по договор"', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'bare2';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  let s = await send('UTRE VO 18:00');
  assert.equal(s.state, 'owner_checking');

  const agent = handler.ownerAgent as unknown as {
    simulate?: (chatId: string, eb: number, action: 'ok' | 'sold' | 'rented' | 'counter', ownerTime?: string) => boolean;
  };
  assert.ok(agent.simulate?.(chatId, 78, 'counter')); // no time → bare refusal
  await new Promise(r => setTimeout(r, 50));
  s = sessions.get(chatId)!;
  const relay = sent[sent.length - 1];
  // The [00:11] rule: the owner is asked for his term, so the check stays open
  // and the client hears the holding line — never another time request.
  assert.equal(s.state, 'owner_checking');
  assert.ok(/(?:не\s+може|нема\s+можност|не\s+е\s+во\s+можност|не\s+му\s+одговара|спречен|зафатен|не\s+е\s+слободен|не\s+е\s+изведлив|не\s+можам\s+да\s+го\s+потврдам)/iu.test(relay), relay);
  assert.match(relay, /Ќе го прашам/iu, relay);
  assert.ok(!/\?/u.test(relay), `no client-side re-ask: ${relay}`);
  assert.ok(!relay.includes('по договор'), relay);
  assert.ok(!relay.includes('Договорена посета'), relay);
});

test('JANE burst: "ZDRAVO / MI TREBA STAN POD KIRIJA / DO 250 EVRA" as ONE turn → one rent-aware reply, never EB 250', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'jane';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // The TUI joins the client's burst into ONE pipeline message (flushClient).
  const s = await send('ZDRAVO\nMI TREBA STAN POD KIRIJA\nDO 250 EVRA');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.service, 'rent');
  assert.equal(s.slots.budget, '250');
  // ONE reply, rent-aware slots stored — never the buy/rent battery, never EB 250,
  // and NO recap (the burst's own words are not echoed back)
  assert.equal(sent.length, 1, sent.join(' | '));
  assert.ok(/стан/.test(sent[0]) && /(дел од градот|населба|локаци)/iu.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('за изнајмување'), sent[0]); // no recap echo
  assert.ok(!sent[0].includes('до 250 евра'), sent[0]);
  assert.ok(!sent[0].includes('купување или за изнајмување'), sent[0]);
  assert.ok(!sent[0].includes('Евидентен број 250'), sent[0]);
  assert.ok(!sent[0].includes('не можам да го најдам'), sent[0]);
  assert.ok(!sent[0].includes('Разбрав — барате'), sent[0]);
});

test('GORAN TUI regression: "MI TREBA STANCE VO AERODROM" is NOT a buy statement — intent is asked, never claimed', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'goran3';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact paste from the TUI: no buy/rent marker -> discovery must ASK the
  // intent question, never claim "барате стан за купување". NO recap anywhere.
  let s = await send('MI TREBA STANCE VO AERODROM');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.service, undefined);
  assert.equal(s.slots.location, 'Аеродром');
  assert.ok(!sent[0].includes('Разбрав — барате'), sent[0]);
  // The client SAID «STANCE», so the flat wording is correct here — «стан» is
  // only an assumption when nothing named a type (the [04:17] rule, which is
  // why the flat is recorded as `slots.flat` now: this ask used to say «станот»
  // by DEFAULT, which is the same sentence for the right and the wrong case).
  assert.ok(/стан/.test(sent[0]) && /(куп|изнајм|кириј)/iu.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('барате стан за купување'), sent[0]); // never the false claim
  assert.ok(!sent[0].includes('Евидентен број'), sent[0]); // no property before intent

  // the client answers the intent question -> only bedrooms + budget remain.
  // No recap on any ask — plain questions only.
  s = await send('ZA KUPUVANJE');
  assert.equal(s.slots.service, 'buy');
  assert.equal(s.state, 'discovery');
  assert.ok(!sent[1].includes('Разбрав — барате'), sent[1]);
  assert.ok(/спални/.test(sent[1]), sent[1]);
  assert.ok(/(цена|евра)/iu.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('купување или за изнајмување'), sent[1]);
});

test('bare "MI TREBA STANCE" (no details at all) still enters discovery, intent asked', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'bareneed';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the smoke-test case: not even a location — the funnel must still move
  // idle -> discovery and ask the intent question, never claim buy.
  let s = await send('MI TREBA STANCE');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.service, undefined);
  // bare need -> generic greeting + intent question (bank greeting.open),
  // never "барате стан за купување" and never the apartment intro
  assert.ok(/куп|изнајм|кириј/i.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('барате стан за купување'), sent[0]);
  assert.ok(!sent[0].includes('најсоодветни станови'), sent[0]);

  // answer the intent -> normal discovery continues (location asked next)
  s = await send('ZA KUPUVANJE');
  assert.equal(s.slots.service, 'buy');
  assert.ok(/стан/.test(sent[1]) && /(дел од градот|населба|локаци)/iu.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('купување или за изнајмување'), sent[1]); // intent never re-asked
});

test('LLM-provided phone is normalized like the deterministic path (078/914 196 → 078914196)', async () => {
  // an LLM that is UP and hands back the phone with separators — parseClassified
  // must store the SAME canonical number detectContact produces.
  class SloppyPhoneLlm implements LlmClient {
    async complete(args: { role: string }): Promise<string> {
      if (args.role === 'respond') return 'Еве ги деталите.';
      return JSON.stringify({ event: 'CONTACT_PROVIDED', name: 'Zoran', phone: '078/914 196' });
    }
  }
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new SloppyPhoneLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'sloppyphone';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // reach contact_collection (LLM responds INTERESTED/FEE_AGREED via the override-free path:
  // use FailingLlm-style messages that the funnel overrides catch deterministically)
  await send('DALI E SEUSTE DOSTAPEN ?'); // visit interest -> INTERESTED -> closing
  await send('DA, SE SOGLASUVAM');        // agreement in closing -> FEE_AGREED -> contact_collection
  const s = await send('ZORAN 078/914 196');
  assert.equal(s.slots.phone, '078914196');
  assert.equal(s.slots.name, 'Zoran');
});

test('"A NESTO POSKAPO DO 1000 EVRA": a hallucinated EB-0 property query stays in the funnel', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new HallucinatingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'poskapo';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // business discovery flow, then the budget refinement (the paste scenario)
  await send('ZDRAVO, MI TREBA DUKJAN POD KIRIJA');
  await send('VO CENTAR');
  const s = await send('A NESTO POSKAPO DO 1000 EVRA');
  assert.equal(s.state, 'discovery'); // never property_query
  assert.equal(s.slots.budget, '1000');
  assert.equal(s.slots.propertyId, undefined);
  // the recap was on the FIRST ask — this ask is plain (never echoes "до 1.000 евра")
  assert.ok(!sent[2].includes('Разбрав — барате'), sent[2]);
  assert.ok(!sent[2].includes('до 1.000 евра'), sent[2]);
  assert.ok(/(површина|м²|m²|квадрат)/iu.test(sent[2]), sent[2]);
  assert.ok(!sent[2].includes('Евидентен број 0'), sent[2]);
  assert.ok(!sent[2].includes('не можам да го најдам'), sent[2]);
});

test('"KADE E TOA PALOMA BJANKA ?" — a place question is answered from the DB, never a search/exhausted reply', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'kade';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact paste: "каде е X?" must be ANSWERED (EB 59's address is in the
  // feed), never misread as a search in Палома Бјанка with zero matches.
  let s = await send('KADE E TOA PALOMA BJANKA ?');
  assert.equal(s.state, 'idle'); // the where-answer does not change the funnel
  // ADDRESS PRIVACY: the street is never named — the answer gives the
  // neighborhood or a resolved landmark ("во близина на …"). DB-only chain:
  // without feed landmarks or an offline map in this harness there is no
  // fabricatable landmark, so the honest "населба" fallback is the answer.
  assert.ok(!sent[0].includes('Палома Бјанка'), sent[0]); // the address stays hidden
  assert.ok(/мин пеш до|во близина на|приближно|населба/i.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('улица'), sent[0]);
  assert.ok(!sent[0].includes('исцрпивме'), sent[0]);
  assert.ok(!sent[0].includes('немам слободни'), sent[0]);

  // generic referent: "каде се наоѓа тој стан?" right after a presentation
  // answers with the SHOWN property's location, not a new search.
  await send('SAKAM DA KUPAM STAN VO CENTAR, 2 SPALNI, DO 40.000 EVRA');
  assert.ok(sent[1].includes('Евидентен број 63'), sent[1]);
  s = await send('KADE SE NAOGA TOJ STAN ?');
  assert.equal(s.state, 'presentation'); // state untouched
  // EB 63 is in Центар (населба) — the DB-only chain answers with a landmark
  // when one is resolvable, else the honest "населба" fallback. Never the
  // street, never an exhausted/search reply.
  assert.ok(/мин пеш до|во близина на|приближно|населба/i.test(sent[2]), sent[2]);
  assert.ok(!sent[2].includes('улица'), sent[2]);
  assert.ok(!sent[2].includes('исцрпивме'), sent[2]);
});

test('exact-address ask: "потoчно која улица?" gets the privacy line, never the street', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'adresa';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact pastes, both scripts — LOCATION LADDER: turn 1 gives the
  // landmark rotation (approximate for every lurker), turn 2 the protocol,
  // turn 3 the shut-down. The street is NEVER named on any turn.
  await send('SAKAM DA KUPAM STAN VO CENTAR, 2 SPALNI, DO 40.000 EVRA');
  assert.ok(sent[0].includes('Евидентен број 63'), sent[0]);
  let s = await send('potocno koja ulica ?');
  assert.equal(s.state, 'presentation'); // the answer does not change the funnel
  // TURN 1: rotation 1 — the approximate answer: the landmark rotation
  // ("во близина на …") or, for an addressless row (EB 63), the honest
  // neighborhood approximation ("во населбата …"). INVARIANT: no street,
  // no protocol on turn 1.
  assert.ok(!sent[1].includes('улица'), sent[1]);
  assert.ok(/во близина на|во населбата/i.test(sent[1]), sent[1]);

  // TURN 2: the same insistence → the agency privacy protocol
  s = await send('точно која адреса?');
  assert.equal(s.state, 'presentation');
  assert.ok(!sent[2].includes('улица'), sent[2]);
  assert.ok(/час[аи]?\s+пред|денот\s+на\s+посета|на\s+самата\s+посета|на\s+самиот\s+ден|непосредно\s+пред|пред\s+средбата|термин[аот]*\s+|на\s+закажаното\s+гледање|два\s+часа\s+пред/i.test(sent[2]), sent[2]);
});

test('stuck loop: the exhausted line never repeats for contact requests', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'goran2';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };
  // search + reject until every option is shown (exhausted line fires ONCE legitimately)
  await send('SAKAM DA KUPAM MALO STANCE VO KISELA VODA, DO 60.000 EVRA');
  await send('NE MI SE DOPAGA');
  await send('NE MI SE DOPAGA');
  let s = await send('NE MI SE DOPAGA');
  assert.ok(EXHAUSTED_ASK.test(sent[3]), sent[3]); // honest exhausted ask, once
  // contact intent must then move forward — never repeat the exhausted line
  s = await send('KONTAKTIRAJ ME');
  assert.equal(s.state, 'contact_collection');
  assert.ok(sent[4].includes('име и презиме'), sent[4]);
  assert.ok(/телефон/.test(sent[4]), sent[4]);
  assert.ok(!sent[4].includes('Ги исцрпивме'), sent[4]);
});

test('"не барам стан" pivots — Lina asks what the client DOES want, never repeats the same ask', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'denial';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) bare greeting -> generic buy/rent ask (no apartment assumption)
  let s = await send('zdravo');
  const first = sent[0];
  assert.ok(/куп|изнајм|кириј/i.test(first), first);
  assert.ok(!first.includes('најсоодветни станови'), first);

  // 2) type denial -> PIVOT (what DO you want), NOT the same ask repeated
  s = await send('ne baram stan');
  assert.equal(s.state, 'discovery');
  const second = sent[1];
  assert.notEqual(second, first);
  assert.ok(second.includes('што барате'), second);
  assert.ok(second.includes('куќа'), second);
  assert.ok(!second.includes('најсоодветни станови'), second);

  // 3) the client names a NEW direction -> house discovery, house questions
  s = await send('baram kukja');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.house, true);
  assert.ok(sent[2].includes('куќа'), sent[2]);
});

test('discovery asks are ALWAYS plain (no recap, no flourish); the contact ask carries the last-info prefix once', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'prefixes';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) bare need -> generic greeting + intent question, NO prefix (the flourish
  //    never collides with the greeting opener).
  let s = await send('MI TREBA STANCE');
  assert.equal(s.state, 'discovery');
  assert.ok(/куп|изнајм|кириј/i.test(sent[0]), sent[0]);
  assert.ok(!sent[0].includes('Супер. Уште неколку прашања.'), sent[0]);

  // 2) intent answered -> the missing location question, PLAIN — the discovery
  //    flourish ("Супер. Уште неколку прашања.") is gone entirely: it echoed
  //    the client's own words back, which reads robotic. Never on discovery.
  s = await send('ZA KUPUVANJE');
  assert.ok(/стан/.test(sent[1]) && /(дел од градот|населба|локаци)/iu.test(sent[1]), sent[1]);
  assert.ok(!sent[1].includes('Супер. Уште неколку прашања.'), sent[1]);
  assert.ok(!sent[1].includes('Разбрав — барате'), sent[1]);

  // 3-5) all later discovery questions are PLAIN — the flourish never repeats
  s = await send('VO AERODROM');
  assert.ok(/спални/.test(sent[2]), sent[2]);
  assert.ok(!sent[2].includes('Супер. Уште неколку прашања.'), sent[2]);
  s = await send('2 SPALNI');
  assert.ok(/(цена|евра)/iu.test(sent[3]), sent[3]);
  assert.ok(!sent[3].includes('Супер. Уште неколку прашања.'), sent[3]);
  s = await send('DO 60.000 EVRA');
  assert.equal(s.state, 'presentation');

  // 6) interest -> closing (fee) -> contact_collection
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  // the FIRST contact ask opens with a plain „Одлично.“ ONCE — never the old
  // „уште последниве информации и завршуваме“ (the funnel is not ending there)
  assert.ok(sent[7].startsWith('Одлично.'), sent[7]);
  assert.ok(!sent[7].includes('последниве информации'), sent[7]);
  assert.ok(sent[7].includes('име и презиме'), sent[7]);
  assert.ok(/телефон/.test(sent[7]), sent[7]);

  // 7) a retry (garbage instead of a name) repeats the PLAIN ask — no prefix
  s = await send('NE ZNAM');
  assert.equal(s.state, 'contact_collection');
  assert.ok(sent[8].includes('име и презиме'), sent[8]);
  assert.ok(!sent[8].includes('Одлично.'), sent[8]);
  assert.ok(!sent[8].includes('последниве информации'), sent[8]);
});

test('rent EB without declared intent: the fee is the RENT script (300 денари), never the buy 500 — the property service is pinned', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'filip';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact field flow: the client jumps straight to the property ("sifra 62"
  // in the paste) WITHOUT ever declaring buy/rent — EB 48 is a RENT (250 евра).
  let s = await send('zainteresiran sum za sifra 48');
  assert.equal(s.state, 'property_query');
  assert.equal(s.slots.propertyId, 48);
  assert.equal(s.slots.service, 'rent'); // pinned from the property itself
  assert.ok(sent[0].includes('Евидентен број 48'), sent[0]);

  // visit interest -> closing (still no declared intent) — the fee MUST be
  // the rent script: 300 денари (5 евра), never the buy 500 / 0% commission.
  s = await send('sakam da ja vidam');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.service, 'rent');
  assert.equal(s.slots.interestedPropertyId, 48);
  assert.ok(sent[1].includes('300 денари'), sent[1]);
  assert.ok(!sent[1].includes('500 денари'), sent[1]);
  assert.ok(!sent[1].includes('0%'), sent[1]);
  assert.ok(!sent[1].includes('провизија'), sent[1]);
});

test('insult protocol: "DA SE EBETE VO GAZOT" is a strike — 3 strikes terminate + permanent blocklist, ZERO output', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = '070123456'; // viber: the sender id IS the caller's phone
  const send = async (m: string) => { await handler.handle('viber', chatId, m); return sessions.get(chatId)!; };

  // rent flow into closing (the field: rent declared, bilo kade do 250, fee agreed)
  let s = await send('mi treba stan pod kirija');
  s = await send('bilo kade do 250');
  assert.equal(s.state, 'presentation');
  s = await send('sakam da ja vidam');
  assert.equal(s.state, 'closing');
  assert.ok(sent[2].includes('300 денари'), sent[2]); // rent fee
  s = await send('DA');
  assert.equal(s.state, 'contact_collection'); // fee agreed -> contact ask
  assert.ok(sent[3].includes('име'), sent[3]);

  // THE FIELD BUG: the burst "DA MOZE DA SE EBETE VO GAZOT" must be a STRIKE
  // (deterministic scan, LLM-free path) — never read as agreement and answered
  // with "Одлично, уште последниве информации...". The funnel does NOT advance.
  s = await send('DA MOZE DA SE EBETE VO GAZOT');
  assert.equal(s.state, 'contact_collection');
  assert.equal(s.strikes, 1);
  assert.ok(/професионалн|Господине|ве молам/i.test(sent[4]), sent[4]);
  assert.ok(!sent[4].includes('Одлично'), sent[4]);
  assert.ok(!sent[4].includes('име и презиме'), sent[4]);

  // two more offenses -> final warning, then strike 3 = terminate + blocklist
  s = await send('debilu');
  assert.equal(s.strikes, 2);
  assert.ok(/последна опомена/i.test(sent[5]), sent[5]);
  s = await send('glupava si');
  assert.equal(s.strikes, 3);
  assert.equal(s.state, 'terminated');
  assert.equal(sent.length, 7); // ban notice IS sent on strike 3
  assert.equal(sent[6], 'Разговорот е завршен.');

  // absolute silence afterwards — even with a FRESH session (the blocklist is
  // permanent, the session TTL can never resurrect a strike-3 chat)
  await send('zdravo, izvinete');
  assert.equal(sent.length, 7);
  sessions.delete(chatId);
  await send('zdravo');
  assert.equal(sent.length, 7);
  assert.equal(sessions.get(chatId), null); // blocked at entry — session never re-created
});

// THE [16:42] BURST — three abuses in one minute. Only the FIRST was caught:
// „MA KAKVA POCIT KURVETINO EDNA“ and „DA TI GO ZBIBERAM MEGJU NOZE“ were
// read as clean, so strike 1 decayed to 0 and the funnel answered a repeat
// offender with the discovery greeting („Добредојдовте… купување или
// изнајмување?“). Every turn must escalate now: warning → final warning →
// terminated + permanent blocklist, with no greeting anywhere in between.
test('insult protocol: [16:42] every message of the abuse burst escalates', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = '070123999'; // viber: the sender id IS the caller's phone
  const send = async (m: string) => { await handler.handle('viber', chatId, m); return sessions.get(chatId)!; };

  let s = await send('PRETERAVTE SO CENIVE PICKA VI MATERINA VISE');
  assert.equal(s.strikes, 1);
  assert.ok(/професионалн|Господине|ве молам/i.test(sent[0]), sent[0]);

  s = await send('MA KAKVA POCIT KURVETINO EDNA');
  assert.equal(s.strikes, 2);
  assert.ok(/последна опомена/i.test(sent[1]), sent[1]);
  assert.ok(!/Добредојдовте/.test(sent[1]), sent[1]);

  s = await send('DA TI GO ZBIBERAM MEGJU NOZE');
  assert.equal(s.strikes, 3);
  assert.equal(s.state, 'terminated');
  assert.equal(sent[2], 'Разговорот е завршен.');

  // Absolute silence afterwards — even with a fresh session the phone is
  // blocked, so nothing can resurrect the chat.
  await send('zdravo, izvinete');
  assert.equal(sent.length, 3);
  sessions.delete(chatId);
  await send('zdravo');
  assert.equal(sent.length, 3);
});

test('insult protocol: [14:01] "ZIMI KUROV" is a strike — never a funnel answer', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'viber-kurov';
  const send = async (m: string) => { await handler.handle('viber', chatId, m); return sessions.get(chatId)!; };

  // The possessive 'kurov' was absent from the lexicon, so the deterministic
  // scan stayed clean and the insult was answered like ordinary chat traffic.
  // It is a severity-3 offense: strike 1 = professional rebuff, funnel untouched.
  let s = await send('mi treba stan pod kirija');
  assert.equal(s.state, 'discovery');
  s = await send('zimi kurov');
  assert.equal(s.strikes, 1, 'kurov is an offense');
  assert.equal(s.state, 'discovery', 'the funnel does not advance on an insult');
  assert.ok(/професионалн|Господине|ве молам/i.test(sent.at(-1)!), sent.at(-1));
  assert.ok(!/Иден стан|градска населба|Евидентен број/i.test(sent.at(-1)!), sent.at(-1));

  // Two more offenses follow the normal ladder: final warning, then terminate.
  s = await send('kurov ti');
  assert.equal(s.strikes, 2);
  assert.ok(/последна опомена/i.test(sent.at(-1)!), sent.at(-1));
  s = await send('glupava si');
  assert.equal(s.strikes, 3);
  assert.equal(s.state, 'terminated');
});

test('insult protocol: the [00:29] disappointment burst ("NE ZNAM KONKRETEN STAN" / "SE NADEVAV…") is never a strike — both lines are answered and the discovery funnel advances', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'viber-disappointment';
  const send = async (m: string) => { await handler.handle('viber', chatId, m); return sessions.get(chatId)!; };

  // rent declared, then the disappointment burst — verbatim from the [00:29]
  // transcript (the second line used to follow a WRONG strike-1 warning).
  let s = await send('mi treba stan pod kirija');
  assert.equal(s.state, 'discovery');
  s = await send('NE ZNAM KONKRETEN STAN');
  assert.equal(s.strikes, 0, 'konkreten is property talk — no strike');
  assert.equal(s.state, 'discovery');
  assert.ok(!/професионалн/i.test(sent[1]), sent[1]); // no rebuff
  s = await send('SE NADEVAV DEKA VIE KE MI PREDLOZITE NESTO');
  assert.equal(s.strikes, 0, 'polite disappointment is not an offense');
  assert.equal(s.state, 'discovery');
  assert.ok(!/професионалн/i.test(sent[2]), sent[2]);
  // the funnel still lives: a concrete criteria line gets the presentation,
  // never the strike lane
  s = await send('bilo kade do 250');
  assert.equal(s.state, 'presentation');
});

test('insult protocol: strike 1 decays on the next clean message — the funnel continues from strike 1 again', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'decay1';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  let s = await send('mi treba stan pod kirija');
  s = await send('bilo kade do 250');
  assert.equal(s.state, 'presentation');

  s = await send('glupava si');
  assert.equal(s.strikes, 1);
  const warnCount = sent.length;

  // a clean follow-up resets the counter and is ANSWERED (not silence)
  s = await send('ne mi se dopaga');
  assert.equal(s.strikes, 0);
  assert.ok(sent.length > warnCount, 'clean message must be answered');

  // the next offense starts from strike 1 again — a warning, never a terminate
  s = await send('debilu');
  assert.equal(s.strikes, 1);
  assert.equal(s.state, 'presentation'); // funnel untouched
});

test('fee why-question: "KAKO TOA ? DA PLATAM ZA POSETA ?" is fee resistance, never FEE_AGREED', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'kako1';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // rent flow into closing (the fee was just disclosed)
  let s = await send('mi treba stan pod kirija');
  s = await send('bilo kade do 250');
  assert.equal(s.state, 'presentation');
  s = await send('sakam da ja vidam');
  assert.equal(s.state, 'closing');
  assert.ok(sent[2].includes('300 денари'), sent[2]); // rent fee

  // THE FIELD BUG: "KAKO TOA ? DA PLATAM ZA POSETA ?" was read as FEE_AGREED
  // (the bare "da" token) and jumped to contact collection ("Одлично, уште
  // последниве информации..."). It is a fee QUESTION — answered as fee
  // resistance (fee.why here, since no other ≤250 € rent exists to pivot to),
  // the funnel STAYS at the fee question, viewingFeeAgreed is never set.
  s = await send('KAKO TOA ? DA PLATAM ZA POSETA ?');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.viewingFeeAgreed, undefined, JSON.stringify(s.slots)); // NOT agreed
  assert.ok(/(филтер|сериоз(?:н|ен)|симболич|услов|согласувате)/iu.test(sent[3]), sent[3]);
  assert.ok(!sent[3].includes('Одлично'), sent[3]);
  assert.ok(!sent[3].includes('име и презиме'), sent[3]);
  assert.ok(!sent[3].includes('телефонски'), sent[3]);

  // a real "да" still agrees and the funnel advances normally
  s = await send('da, se soglasuvam');
  assert.equal(s.state, 'contact_collection');
  assert.equal(s.slots.viewingFeeAgreed, true);
});

test('anywhere + rent + "do 250": a budget, not EB 250 — city-wide presentation from the most popular neighborhoods', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'goran2';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact field flow: rent declared, then "bilo kade do 250" — the 250 is
  // a RENT PRICE (up to 250 €/месец), never an Евидентен број. The funnel must
  // NOT ask "кој дел од градот?" again (било каде answers it) and must NOT
  // claim "не можам да го најдам имотот со Евидентен број 250".
  let s = await send('mi treba stan pod kirija');
  assert.equal(s.state, 'discovery');

  s = await send('bilo kade do 250');
  assert.equal(s.state, 'presentation');
  assert.equal(s.slots.anywhere, true);
  assert.equal(s.slots.budget, '250');
  assert.equal(s.slots.service, 'rent');
  assert.equal(s.slots.location, undefined); // no area was named
  // rent offers ≤ 250 € only, never the over-budget EB 59 (950 € business) and
  // never a "не можам да го најдам имотот со Евидентен број 250" dead-end
  assert.ok(sent[1].includes('Евидентен број'), sent[1]);
  assert.ok(!sent[1].includes('Евидентен број 250'), sent[1]);
  assert.ok(!sent[1].includes('не можам да го најдам'), sent[1]);
  // the descriptive opener names the budget (the LLM-free card path)
  assert.ok(sent[1].includes('250'), sent[1]);

  // rejection after the single ≤250€ match -> the exhausted line asks about
  // other areas / registering — NEVER a location question, never an EB dead-end
  s = await send('ne mi se dopaga');
  assert.equal(s.state, 'presentation');
  assert.equal(s.slots.location, undefined);
  assert.ok(!sent[2].includes('кој дел од градот'), sent[2]);
  assert.ok(!sent[2].includes('Евидентен број 250'), sent[2]);
});

test('[23:47/23:48] a bare area dismissal IS the location answer — the budget is what matters, and the funnel stops asking for an area', async () => {
  // The field capture: house + buy declared → Lina asks "во кој дел од градот?".
  // The client releases the area and names the one criterion he does care about
  // ("VAZNO E DA E DO 80000"). Two dismissal shapes came back to back —
  // "NEBITNO KADE" (nothing specific matters) and "BILO KOJA" (any [naselba]
  // will do) — and BOTH were unread, so the funnel asked for a neighbourhood a
  // second time to a client who had already said the area is free.
  const HOUSES: Property[] = [
    { eb: 90, id: 90, location: 'Центар', price: 75000, service: 'buy', house: true, bedrooms: 3, size: '150 м²' },
    { eb: 91, id: 91, location: 'Аеродром', price: 79000, service: 'buy', house: true, bedrooms: 4, size: '180 м²' },
    { eb: 92, id: 92, location: 'Влае', price: 95000, service: 'buy', house: true, bedrooms: 3 },
  ];
  for (const dismissal of ['NEBITNO KADE', 'BILO KOJA', 'NEBITNO']) {
    const { handler, sessions, sent } = makeHandlerWithRows(HOUSES);
    const chatId = `dismiss-${dismissal.replace(/\s+/g, '-').toLowerCase()}`;
    const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

    let s = await send('SAKAM DA KUPAM KUKJA');
    assert.equal(s.state, 'discovery');
    assert.ok(/дел од градот|населба/iu.test(sent[0]), `the location ask must come first: ${sent[0]}`);

    s = await send(dismissal);
    assert.equal(s.slots.anywhere, true, `"${dismissal}" must release the location slot`);
    // The regression: the same slot asked twice. The next question must be the
    // one thing still missing (the price), never the area again.
    assert.ok(!/дел од градот|населба/iu.test(sent[1]), `"${dismissal}": the area was just released, not re-asked: ${sent[1]}`);
    assert.ok(/цена|буџет|граница/iu.test(sent[1]), `"${dismissal}": the missing criterion is the budget: ${sent[1]}`);

    s = await send('VAZNO E DA E DO 80000');
    assert.equal(s.state, 'presentation');
    assert.equal(s.slots.budget, '80000');
    assert.equal(s.slots.location, undefined, 'no area was ever named');
    assert.ok(/Евидентен број (?:90|91)/u.test(sent[2]), `the city-wide houses serve: ${sent[2]}`);
    assert.ok(!sent[2].includes('Евидентен број 92'), `the over-budget house never serves: ${sent[2]}`);
    // …and the opener names the budget it filtered by. Asserted as the FIGURE,
    // not as one intro phrasing: the bank rotates openers (a size-waived client
    // gets the "reduced by size" intro instead of the neighborhood one), and
    // pinning wording would make this fail the first time copy is regenerated.
    assert.ok(/80000|80\.000/u.test(sent[2]), `the budget the search used must be named: ${sent[2]}`);
  }
});

test('[23:12] a fee objection while the client is LOOKING at a batch climbs the ladder — never another batch of properties', async () => {
  // The field session was in `presentation` (the client already had cards in
  // front of him) when he objected to the fee. The funnel treated the objection
  // as criteria traffic and re-entered the criteria/present machinery, so a fee
  // complaint was answered with MORE PROPERTIES — the pivot the transcript
  // shows. Presentation IS a fee context: the objection climbs the same ladder,
  // on the same counter, and the cards on screen stay where they are.
  const HOUSES: Property[] = [
    { eb: 90, id: 90, location: 'Центар', price: 75000, service: 'buy', house: true, bedrooms: 3, size: '150 м²' },
    { eb: 91, id: 91, location: 'Аеродром', price: 79000, service: 'buy', house: true, bedrooms: 4, size: '180 м²' },
    { eb: 78, id: 78, location: 'Капиштец', price: 60000, service: 'buy', bedrooms: 2, size: '60 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(HOUSES);
  const chatId = 'pres-nag';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return { s: sessions.get(chatId)!, reply: sent.at(-1) ?? '' }; };

  await send('SAKAM DA KUPAM KUKJA');
  await send('NEBITNO KADE');
  let r = await send('VAZNO E DA E DO 80000');
  assert.equal(r.s.state, 'presentation');
  assert.ok(/Евидентен број 90/u.test(r.reply), `the batch is on screen first: ${r.reply}`);
  const presentedIds = [...(r.s.slots.presentedIds ?? [])];

  // The objection. Its own counter starts at 0 and must reach 1 (rung 1).
  r = await send('SKAPO E TOA . ZA SEKOJ STAN PO 300DEN');
  assert.equal(r.s.state, 'presentation', 'the client keeps looking at his batch');
  assert.equal(r.s.slots.feeRejections, 1, 'the objection is a nag in presentation too');
  assert.ok(!/Евидентен број \d+/u.test(r.reply), `a fee objection must never serve a property: ${r.reply}`);
  assert.ok(!/најпопуларните|најбараните/iu.test(r.reply), `no new search opener: ${r.reply}`);
  assert.deepEqual(r.s.slots.presentedIds, presentedIds, 'the shown-set must not grow on a fee objection');

  // …and the ladder keeps its order on the SAME counter.
  r = await send('MNOGU SE 300 DENARI');
  assert.equal(r.s.slots.feeRejections, 2, 'rung 2 on the same counter');
  assert.ok(/ценовник|правил|политик/iu.test(r.reply), `rung 2 is the agency rule: ${r.reply}`);
  r = await send('NE SAKAM DA PLATAM');
  assert.equal(r.s.slots.feeRejections, 3, 'rung 3');
  assert.ok(/дали да ја закажам посетата|Одлуката е Ваша/iu.test(r.reply), `rung 3 is the decision: ${r.reply}`);
  // The fee amount never became an Евидентен број along the way.
  assert.ok(!/Евидентен број 300/u.test(sent.join('\n')), sent.join('\n'));
});

test('unknown EB escape: "predlozi mi" / "drugi lokaciii" / "да" pivot to real alternatives, never repeat the not-found line', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'dile';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // A non-existent EB lands in property_query with the not-found line — which
  // itself INVITES "Дали би сакале да Ви предложам слични имоти од други
  // локации?". The follow-ups must PIVOT to real alternatives (the stuck loop
  // repeated the not-found line on every "predlozi mi" / "drugi lokaciii").
  let s = await send('sifra 250');
  assert.equal(s.state, 'property_query');
  // The policy is the 2026-12-22 operator missing copy (three exact variants,
  // EB filled at serve) — it replaces the old property.notfound variants here.
  assert.ok(/(^|\s)250(\s|$|[.,!?])/.test(sent[0])
    && /не постои во нашата база на податоци|не е активна понуда на агенцијата|го нема во системот на агенцијата/i.test(sent[0]), sent[0]);

  // "predlozi mi" -> presentation with REAL offers (EB 48, rent in Карпош III)
  s = await send('predlozi mi');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[1].includes('Евидентен број 48'), sent[1]);
  assert.ok(!sent[1].includes('не можам да го најдам имотот со Евидентен број 250'), sent[1]);
  // the bad EB is cleared so a later INTERESTED never grabs it
  assert.equal(s.slots.propertyId, undefined);

  // "drugi lokaciii" -> next batch (exhausted here, but NEVER the EB-250 line)
  s = await send('drugi lokaciii');
  assert.ok(!sent[2].includes('не можам да го најдам имотот со Евидентен број 250'), sent[2]);
});

test('seen property without a number: Lina asks for Евидентен број first, then finds the closest matches by details', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'zoki';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) "go gledav oglasot za stan vo karpos na internet. dali go imate uste ?"
  //    — a SPECIFIC seen property with NO number: location (Карпош) is already
  //    extracted, so Lina skips the generic EB-number ask and goes straight to
  //    collecting the remaining specs (m², price).
  let s = await send('dobar den. go gledav oglasot za stan vo karpos na internet. dali go imate uste ?');
  assert.equal(s.state, 'property_locate');
  assert.ok(sent[0].includes('Карпош'), sent[0]); // acknowledges the known area
  assert.ok(!sent[0].includes('купување или изнајмување'), sent[0]);

  // 2) the client does NOT know the number — location (Карпош) is known but
  //    m² / price are missing, so Lina asks for more specs before showing
  s = await send('ne go znam brojot');
  assert.equal(s.state, 'property_locate');
  assert.ok(sent[1].includes('Карпош'), sent[1]); // acknowledges the area
  assert.ok(!sent[1].includes('Евидентен број 54'), sent[1]); // NOT showing yet

  // 3) "triesetina kvadrati nekade" (≈30 м²) — word-form sqm is extracted;
  //    now sqm is set → closest matches are shown
  s = await send('triesetina kvadrati nekade');
  assert.equal(s.state, 'property_locate');
  assert.equal(s.slots.sqm, 30);
  assert.ok(sent[2].includes('Евидентен број 54'), sent[2]); // 69.500 € in Карпош III
  assert.ok(sent[2].includes('првиот'), sent[2]);

  // 4) "okolu 70 000 evra bese" — the price detail re-ranks the WHOLE pool;
  //    EB 54 (69.500) stays the closest match (the exclude bug hid it before)
  s = await send('okolu 70 000 evra bese');
  assert.equal(s.state, 'property_locate');
  assert.ok(sent[3].includes('Евидентен број 54'), sent[3]);

  // 5) the client picks it by position — INTERESTED -> closing (fee disclosed)
  s = await send('да, првиот е тој');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.interestedPropertyId, 54);
  assert.ok(sent[4].includes('500 денари'), sent[4]);
});

test('availability ask: "ve kontaktiram ... broj 53 \n dali e seuste dostapen?" → ack (permission) → fee, NEVER a re-description', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'lidija';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // The exact transcript: the client knows the property from the website and
  // asks about AVAILABILITY — Lina must NOT re-describe it. She answers the
  // availability ack (still available) and ASKS PERMISSION to contact the owner.
  // The fee comes only after the client confirms.
  let s = await send('ve kontaktiram vo vrska so oglasot so evidenten broj 53\ndali e seuste dostapen?');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.interestedPropertyId, 53);
  // availability ack anchor (bank-backed — pickVariant rotates, so the anchor
  // must cover every legitimate ack wording: available/in-database/free)
  // Stems, not the masculine ending: the masculine pool rotates «слободен /
  // активен / достапен / во евиденција», and «слободн»/«активн»/«евидентиран»
  // never match those forms.
  assert.ok(/(?:достап|постои|баз|слобод|актив|располагање|евиденц)/i.test(sent[0]), sent[0]);
  assert.ok(sent[0].includes('?'), sent[0]); // must be a QUESTION (permission ask)
  assert.ok(!sent[0].includes('500 денари'), sent[0]); // fee NOT yet disclosed
  assert.ok(!sent[0].includes('Станот под Евидентен'), sent[0]); // never the card
  // Location is NOT in the ack — revealed only on explicit "каде?" ask.
  assert.ok(!sent[0].includes('во близина на'), sent[0]); // no landmark in ack
  assert.ok(!sent[0].includes('Бисер'), sent[0]); // the street stays hidden
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set');

  // client confirms they want owner contacted -> NOW the fee
  await send('DA');
  s = sessions.get(chatId)!; // re-read session after send
  assert.ok(sent[1].includes('500 денари'), sent[1]); // buy fee disclosed (EB 53 is buy)
  assert.ok(!s.slots.ownerContactPending, 'ownerContactPending should be cleared');

  // fee ok -> contact -> time -> the owner ping-pong starts
  await send('DA, SE SOGLASUVAM');
  s = await send('LIDIJA 078/914 196');
  assert.equal(s.state, 'visit_scheduling');
  // [22:31] contract: a bare day+period re-asks the exact hour first — the
  // owner never receives an unresolved afternoon.
  await send('UTRE POPLADNE');
  assert.equal(sessions.get(chatId)!.state, 'visit_scheduling');
  s = await send('OKOLU 16');
  assert.equal(s.state, 'owner_checking');
  assert.equal(s.slots.interestedPropertyId, 53);
});

test('availability ask: the client asks about a SHOWN property → ack (permission), no card again', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'avail2';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the property was already shown in property_query ("кој е 78?") — now the
  // client asks availability; Lina answers ack (permission ask), no re-description
  let s = await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  assert.equal(s.state, 'property_query');
  assert.ok(sent[0].includes('Евидентен број 78'), sent[0]);
  s = await send('dali e seuste dostapen?');
  assert.equal(s.state, 'closing');
  assert.ok(/(?:достапен|достапна|постои|база|слободен|слободна|активен|активна|води| располагање)/i.test(sent[1]), sent[1]);
  assert.ok(sent[1].includes('?'), sent[1]); // must be a QUESTION (permission ask)
  assert.ok(!sent[1].includes('500 денари'), sent[1]); // fee NOT yet disclosed
  assert.ok(!sent[1].includes('Станот под Евидентен'), sent[1]);
  // …and no identity line either: EB 78 was named one turn ago, so the short
  // ack is the whole answer (naming it again is a re-description).
  assert.ok(!/Евидентен број 78 ·/u.test(sent[1]), sent[1]);
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set');
});

test('owner dictates a NEW price: stored for Hermes + relayed to the client before the confirmation', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'cena';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_c, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const tick = () => new Promise(r => setTimeout(r, 50));

  // reach owner_checking (interest -> fee -> agree -> contact -> time)
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  let s = await send('UTRE POPLADNE POSLE 6');
  assert.equal(s.state, 'owner_checking');
  assert.equal(ownerAsks.length, 1);

  // the owner answers: available, BUT his CLEAN price is 200.000 €. The owner
  // communicates the clean price; the client hears the computed AGENCY price
  // (200.000 + 2% = 204.000; round-up to 500 already met).
  const ok = handler.ownerAnswer(chatId, 78, detectOwnerVerdict('да, ама цената е 200.000 евра', s.slots.visitTime ?? '')!);
  assert.ok(ok);
  await tick();
  s = sessions.get(chatId)!;
  // A MOVED PRICE IS THE CLIENT'S DECISION (the [09:54] field capture): the
  // owner's yes to the TERM must not book a flat whose published price has
  // moved. The relay arrives and the chat PARKS at time_confirm — this used to
  // assert 'pending' (booked in the owner's own turn), which is the bug: the
  // client read «цената е променета» and «Договорена посета» back to back with
  // no turn of his own in between.
  assert.equal(s.state, 'time_confirm');
  // the price change was STORED (pending for Hermes) with old -> new
  const pending = handler.priceChanges.listPending();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].eb, 78);
  assert.equal(pending[0].oldPrice, 185000); // the feed price of EB 78
  assert.equal(pending[0].newPrice, 204000, 'clean 200.000 → agency 204.000');
  // the relay reached him BEFORE any confirmation… (agency figure, never clean)
  const relayIdx = sent.findIndex(m => m.includes('204.000 евра'));
  assert.ok(!sent.some(m => m.includes('200.000 евра')), 'the clean figure never reaches the client');
  assert.ok(relayIdx !== -1, sent.join(' | '));
  assert.ok(!sent.some(m => m.includes('Договорена посета')), 'nothing is booked before the client answers');
  // …and HIS OWN yes runs the booking seam, with the relay still first.
  s = await send('DA');
  assert.equal(s.state, 'pending'); // visit confirmed by the client
  const confirmIdx = sent.findIndex(m => m.includes('Договорена посета'));
  assert.ok(confirmIdx !== -1, sent.join(' | '));
  assert.ok(relayIdx < confirmIdx, 'price relay must precede the confirmation');
  // the local price must follow the owner's word ("нашата цена се менува")
  assert.ok(pending[0].status === 'pending', 'Hermes has not applied it yet');
});

test('seen property: the client KNOWS the number — easy property_query lookup, then interest', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'sifra';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // "го видов станот, broj 78" — the number is known: straight to property_query.
  let s = await send('go vidov stanot, broj 78');
  assert.equal(s.state, 'property_query');
  assert.equal(s.slots.propertyId, 78);
  assert.ok(sent[0].includes('Евидентен број 78'), sent[0]);

  // then the normal flow: availability ack (permission) -> fee -> agree
  s = await send('DALI E SEUSTE DOSTAPEN ?');
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.interestedPropertyId, 78);
  assert.ok(sent[1].includes('?'), sent[1]); // permission question
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set');
  // confirm owner contact -> fee
  await send('DA');
  assert.ok(sent[2].includes('500 денари'), sent[2]);
});

test('the recap NEVER appears on any discovery ask — only the missing question', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'marija';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) "zdravo" -> generic greeting (never apartment talk)
  let s = await send('zdravo');
  assert.equal(s.state, 'idle');

  // 2) "mi treba dukjan pod kirija" -> business + rent known -> the missing
  //    location question, NO recap, NO flourish
  s = await send('mi treba dukjan pod kirija');
  assert.equal(s.state, 'discovery');
  assert.ok(!sent[1].includes('Разбрав — барате'), sent[1]);
  assert.ok(!sent[1].includes('Супер. Уште неколку прашања.'), sent[1]);
  assert.ok(/(дел од градот|населба|локаци)/iu.test(sent[1]), sent[1]);

  // 3) budget arrives -> SECOND ask: still just the location question
  s = await send('do 500 evra');
  assert.equal(s.state, 'discovery');
  assert.ok(!sent[2].includes('Разбрав — барате'), sent[2]);
  // the recap structure is gone — the ask never echoes the full criteria set
  // („деловен простор, за изнајмување, до 500 евра“); the location question
  // itself may naturally mention „деловниот простор“ (bank wording)
  assert.ok(!sent[2].includes('деловен простор, за изнајмување'), sent[2]);
  assert.ok(/(дел од градот|населба|локаци)/iu.test(sent[2]), sent[2]);

  // 4) location arrives -> THIRD ask: plain sqm question, never the recap
  s = await send('centar i okolu centar');
  assert.equal(s.state, 'discovery');
  assert.ok(/(површина|м²|m²|квадрат)/iu.test(sent[3]), sent[3]);
  assert.ok(!sent[3].includes('Разбрав — барате'), sent[3]);
  assert.ok(!sent[3].includes('Центар'), sent[3]);
});

test('a куќа funnel stays куќа through type-less detail messages — a стан is NEVER presented', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  // Ново Лисиче has BOTH a house (EB 91) and a стан (EB 92) — only the house
  // may be presented to a куќа buyer, even after type-less detail messages
  // ("DVE SPALNI…") that used to reset house:false and show the apartment.
  const rows: Property[] = [
    { eb: 91, id: 91, location: 'Ново Лисиче', price: 90000, service: 'buy', house: true, bedrooms: 3, size: '120 м²' },
    { eb: 92, id: 92, location: 'Ново Лисиче', price: 88000, service: 'buy', bedrooms: 3, size: '75 м²' },
  ];
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'kukja';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // the exact transcript flow — куќа buyer, then location/budget/bedrooms
  let s = await send('SAKAM DA KUPAM KUKJA');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.house, true);
  // Unambiguous compound names — bare "lisice" is now its OWN neighborhood
  // (sibling of Ново Лисиче) and must not silently widen to the compound.
  s = await send('VO NOVO LISICE ILI BUTEL');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.house, true);
  s = await send('DO 100.000');
  assert.equal(s.state, 'discovery');
  assert.equal(s.slots.house, true);
  // the regression: "DVE SPALNI…" (no type word) must NOT flip the funnel to стан
  s = await send('DVE SPALNI OBAVEZNO A MOZE I TRI');
  assert.equal(s.state, 'presentation');
  assert.equal(s.slots.house, true);
  assert.equal(s.slots.bedrooms, 3); // "DVE SPALNI" = 2 bedrooms → 3-room (feed stores room count)
  assert.ok(sent[3].includes('Евидентен број 91'), sent[3]); // the HOUSE
  assert.ok(!sent[3].includes('Евидентен број 92'), sent[3]); // never the стан
  assert.ok(!sent[3].includes('станот под'), sent[3]);
});

test('"помало нешто" mid-discovery answers with SMALLEST м² offers — an empty business area answers in its OWN category', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'ponuda';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // build up: business + rent + budget 500 + location Центар (sqm still missing)
  await send('mi treba dukjan pod kirija');
  await send('do 500 evra');
  let s = await send('centar i okolu centar');
  assert.equal(s.state, 'discovery');
  assert.ok(/(површина|м²|m²|квадрат)/iu.test(sent[2]), sent[2]);

  // "што имате во понуда?" -> REAL DB offers, not the repeated sqm question.
  // ROWS has NO Центар business ≤ 500 (EB 59 is 950, EB 56 has no location) —
  // so the honest typed miss names the area and offers registration. The
  // [09:29] contract: never swap the category (this lane used to widen to
  // apartments); see widen-flow test G.
  // THE STOCK-LIST CONTRACT (the operator's [12:02] live rule): an inventory
  // ask over a zero match lists what the AREA holds, with its prices, after
  // saying his own cap is unmet — it never re-asks the question he answered
  // and never swaps the category. (Before that rule this turn was the bare
  // absence + register line.)
  s = await send('sto imate vo ponuda?');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[3].includes('Центар'), sent[3]);
  assert.match(sent[3], /немам[^.]*500/iu, `his own cap is named as unmet: ${sent[3]}`);
  assert.ok(!/Евидентен број 48|Евидентен број 56|Евидентен број 77/.test(sent[3]),
    'never offer another category or a row outside the area: ' + sent[3]);
  for (const eb of sent[3].matchAll(/Евидентен број (\d+)/gu)) {
    assert.equal(eb[1], '59', `only the Центар business row may be listed, never a flat/house: ${sent[3]}`);
  }
  assert.ok(!sent[3].includes('Која површина'), sent[3]);
  assert.match(sent[3], /Дали/u, `a question keeps the funnel moving: ${sent[3]}`);

  // the client keeps asking — a pomalo more-ask while in presentation pulls
  // the next candidates from the alternatives engine (business search: the
  // size axis is м², never a bedrooms ask — never the sqm question either)
  s = await send('pomalo nesto');
  assert.equal(s.state, 'presentation');
  assert.ok(!sent[4].includes('Која површина'), sent[4]);
});

test('"помало нешто" with matches: smallest м² presented first, going up', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const rows: Property[] = [
    { eb: 71, id: 71, location: 'Центар', price: 300, service: 'rent', business: true, sqm: 80 },
    { eb: 72, id: 72, location: 'Центар', price: 350, service: 'rent', business: true, sqm: 35 },
    { eb: 73, id: 73, location: 'Центар', price: 400, service: 'rent', business: true, sqm: 55 },
  ];
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  // viber: the sender id IS the caller's phone (prefillViberPhone) — the
  // insult-protocol tests exercise the phone-backed blocklist through it.
  channels.register({ name: 'viber', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels });
  const chatId = 'malo';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('mi treba dukjan pod kirija');
  await send('do 500 evra');
  let s = await send('centar i okolu centar');
  assert.equal(s.state, 'discovery');

  // "помало нешто" -> presentation with the SMALLEST м² (EB 72 = 35 м²) first
  s = await send('pomalo nesto');
  assert.equal(s.state, 'presentation');
  const eb72 = sent[3].indexOf('Евидентен број 72');
  const eb73 = sent[3].indexOf('Евидентен број 73');
  assert.ok(eb72 !== -1 && eb73 !== -1 && eb72 < eb73, sent[3]); // 35 м² before 55 м²
  assert.ok(!sent[3].includes('Евидентен број 71'), sent[3]); // only 2 shown

  // a follow-up "што имате?" in presentation pulls the NEXT candidate
  // (EB 71 = 80 м² — the only one left), never re-shows EB 72 (already shown)
  s = await send('sto imate?');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[4].includes('Евидентен број 71'), sent[4]);
  assert.ok(!sent[4].includes('Евидентен број 72'), sent[4]);
});

test('contact with property interest: even if queueAfterContact was set, a specific property means visit_scheduling, not goodbye', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = '070123456';
  const send = async (text: string) => {
    await handler.handle('test', chatId, text);
    return sessions.get(chatId);
  };

  // 1) property_query: client requests EB 53, property shown
  await send('sifra 53');
  let s = sessions.get(chatId)!;
  assert.equal(s.state, 'property_query');
  assert.ok(sent[0].includes('Евидентен број 53'), sent[0]);

  // 2) availability ask → closing (permission ask)
  await send('dali e dostapen?');
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'closing');
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set');
  assert.ok(!/500/.test(sent[1]), sent[1]); // fee NOT yet disclosed

  // 2b) confirm owner contact → fee disclosed
  await send('da');
  assert.ok(/(?:500|300|надомест|провизија)/i.test(sent[2]), sent[2]); // fee disclosed

  // 3) fee agreement → contact_collection
  await send('da, soglasuvam');
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'contact_collection');

  // 3) Simulate the queueAfterContact flag being set incorrectly
  //    (this can happen when the LLM misroutes through exhausted-options escape)
  s.slots.queueAfterContact = true;
  sessions.set(s);

  // 4) Client gives name + phone — should STILL go to visit_scheduling
  //    because there IS a specific property of interest (EB 53)
  await send('Vanesa 076 873 697');
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'visit_scheduling', `expected visit_scheduling but got ${s.state}`);
  assert.ok(sent[sent.length - 1].includes('термин'), sent[sent.length - 1]);
  // The goodbye (QUEUED_CONFIRM) must NOT appear
  assert.ok(!sent[sent.length - 1].includes('забележани'), sent[sent.length - 1]);
});

test('"каде се наоѓа 89" — EB number lookup gives a deterministic landmark answer, NOT a property card', async () => {
  // EB 89 lives in Аеродром with an address — the where-is handler must
  // find it by EB number and answer with a landmark or neighborhood, never
  // with the full property card (price, bedrooms, etc.) that Gemini used to
  // spill.
  const eb89Rows: Property[] = [
    { eb: 89, id: 89, location: 'Аеродром', address: 'Парк Авионче', price: 110000, service: 'buy', bedrooms: 2, size: '70 м²' },
  ];
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(eb89Rows);
  const llm = new FailingLlm(); // must NEVER be called — deterministic path
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'eb89-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  const s = await send('КАДЕ СЕ НАОЃА 89 ?');
  const reply = sent[0];

  // The handler must NOT call the LLM — FailingLlm would throw 429.
  // If we got here, the deterministic path handled it.

  // The reply must be a short deterministic answer (landmark or neighborhood),
  // NOT the full property card Gemini was sending.
  assert.ok(reply, 'must get a reply');
  assert.ok(!reply.includes('110.000'), `reply must NOT include price: ${reply}`);
  assert.ok(!reply.includes('70 м²'), `reply must NOT include size: ${reply}`);
  assert.ok(!reply.includes('2 спални'), `reply must NOT include bedrooms: ${reply}`);
  assert.ok(!reply.includes('наместен'), `reply must NOT include features: ${reply}`);

  // The reply should contain a location reference (landmark or neighborhood)
  assert.ok(/(мин пеш до|наоѓа|населб|близина)/iu.test(reply), `reply should mention location: ${reply}`);
});

test('burst: "go gledav ova 89" then "kaj se naogja" — where-is after seen-property never crashes (TDZ bug)', async () => {
  // Regression: props[0] was referenced before `let props` was declared —
  // a ReferenceError when detectWhereIs(generic) fires before loadProps.
  const eb89Rows: Property[] = [
    { eb: 89, id: 89, location: 'Аеродром', address: 'Парк Авионче', price: 110000, service: 'buy', bedrooms: 2, size: '70 м²' },
  ];
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(eb89Rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'burst-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) Start the funnel
  await send('ZDRAVO');
  // 2) Declare intent
  await send('SAKM DA KUPAM STANCE');
  // 3) Reference a property (seen-property → property_locate)
  await send('GO GLEDAV OVA 89');
  const s3 = sessions.get(chatId)!;
  assert.ok(s3.state === 'property_query' || s3.state === 'property_locate', `state after seen-property: ${s3.state}`);

  // 4) Where-is question — must NOT crash and must reply
  await send('KAJ SE NAOGJA');
  const s4 = sessions.get(chatId)!;
  assert.ok(sent[3], 'must get a reply for where-is after seen-property');
  assert.ok(!sent[3].includes('110.000'), `no price card: ${sent[3]}`);
});

test('E2E: "ovoj 76 kade se naogja?" after presenting 48+41 answers about EB 76, not shown[last] (13:12 bug)', async () => {
  // The 13:12 transcript: presentation showed EB 48 (Карпош III) + EB 41
  // (Ѓорче Петров). The client then asked "ovoj 76 kade se naogja ?" — the
  // EB sits BEFORE the каде-phrase, the extractor read only what follows
  // the verb → generic:true → the handler served shown[last] = EB 41 and
  // gave a Карпош-area landmark for a Центар property.
  const rows: Property[] = [
    { eb: 48, id: 48, location: 'Карпош III', price: 250, service: 'rent' },
    { eb: 41, id: 41, location: 'Ѓорче Петров', price: 250, service: 'rent' },
    { eb: 76, id: 76, location: 'Центар', address: 'Партизанска', price: 200, service: 'rent', lat: 41.9960, lon: 21.4172, geo_source: 'google' },
  ];
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'eb-prefix-whereis';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZDRAVO');
  await send('SAKAM DA IZNAJMAM STAN');
  await send('minimum 2 spalni');
  await send('do 250 evra');
  await send('bilo kade');
  // Presentation fills shown[] → shown[last] = EB 48 (Карпош III)
  const s5 = sessions.get(chatId)!;
  assert.ok((s5.slots.presentedIds ?? []).length >= 2, `presentation must show properties: ${JSON.stringify(s5.slots.presentedIds)}`);

  // The client asks about 76 BY NUMBER, pre-verbal — must resolve EB 76
  await send('ovoj 76 kade se naogja ?');
  const s6 = sessions.get(chatId)!;
  assert.equal(s6.slots.propertyId, 76, `the named EB must become the context property: ${s6.slots.propertyId}`);
  const preReply = sent[sent.length - 1];
  assert.ok(preReply, 'must answer');
  assert.ok(preReply.includes('Центар'), `must answer about EB 76 (Центар): ${preReply}`);
  assert.ok(!preReply.includes('Карпош') && !preReply.includes('Ѓорче') && !preReply.includes('Горче'),
    `must NOT answer with the last shown property's area (EB 48, Карпош III): ${preReply}`);
});

test('E2E: post-verbal "kade se naogja 76?" after presentation still resolves EB 76', async () => {
  const rows: Property[] = [
    { eb: 48, id: 48, location: 'Карпош III', price: 250, service: 'rent' },
    { eb: 41, id: 41, location: 'Ѓорче Петров', price: 250, service: 'rent' },
    { eb: 76, id: 76, location: 'Центар', address: 'Партизанска', price: 200, service: 'rent', lat: 41.9960, lon: 21.4172, geo_source: 'google' },
  ];
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'eb-postverbal-whereis';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZDRAVO');
  await send('SAKAM DA IZNAJMAM STAN');
  await send('minimum 2 spalni');
  await send('do 250 evra');
  await send('bilo kade');
  await send('kade se naogja 76?');
  const s6 = sessions.get(chatId)!;
  assert.equal(s6.slots.propertyId, 76, `named EB must win: ${s6.slots.propertyId}`);
  const postReply = sent[sent.length - 1];
  assert.ok(postReply, 'must answer');
  assert.ok(postReply.includes('Центар'), `must answer about EB 76 (Центар): ${postReply}`);
  assert.ok(!postReply.includes('Карпош') && !postReply.includes('Ѓорче') && !postReply.includes('Горче'),
    `must NOT answer with EB 48's area: ${postReply}`);
});

test('E2E: "nebitni se spalnite" waives the bedrooms ask — the 13:53 Влае transcript', async () => {
  // The 13:53 transcript: "nebitni se spalnite" + "bitno e da e do 100000"
  // kept re-asking "Колку спални соби…?" — the waiver detector missed the
  // fused negative (nebitni) + definite noun (spalnite), and slotsComplete
  // did not accept a waived bedrooms criterion at all.
  const rows: Property[] = [
    { eb: 11, id: 11, location: 'Влае', price: 55000, service: 'buy', bedrooms: 2, sqm: 55 },
    { eb: 16, id: 16, location: 'Влае', price: 98000, service: 'buy', bedrooms: 4, sqm: 100 },
    { eb: 17, id: 17, location: 'Влае', price: 41000, service: 'buy', bedrooms: 1, sqm: 38 },
  ];
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'vlae-waiver';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('zdravo');
  await send('sakm da kupam stan vo vlae');
  const afterWaiver = await send('nebitni se spalnite');
  assert.equal(afterWaiver.slots.sizeWaived, true, 'waiver must be registered');
  const ask = sent[sent.length - 1];
  assert.ok(!ask.includes('спални'), `must NOT re-ask bedrooms: ${ask}`);
  const afterBudget = await send('bitno e da e do 100000');
  assert.equal(afterBudget.state, 'presentation', `budget must complete discovery: ${afterBudget.state}`);
  const batchReply = sent[sent.length - 1];
  assert.ok(batchReply.includes('Влае') || batchReply.includes('Евидентен број'), `must present properties: ${batchReply}`);
});

test('presentation ladder: top pair → cheapest pair → middle pair → rest → exhausted', async () => {
  // The client's spec: after the first (best) pair, "cheaper?" gets the two
  // CHEAPEST, "what else?" gets the MIDDLE pair, then the rest — until the
  // wanted specs run out and another neighborhood is offered.
  const rows: Property[] = [
    { eb: 11, id: 11, location: 'Влае', price: 55000, service: 'buy', bedrooms: 2, sqm: 55 },
    { eb: 12, id: 12, location: 'Влае', price: 62000, service: 'buy', bedrooms: 2, sqm: 58 },
    { eb: 13, id: 13, location: 'Влае', price: 70000, service: 'buy', bedrooms: 3, sqm: 75 },
    { eb: 14, id: 14, location: 'Влае', price: 82000, service: 'buy', bedrooms: 3, sqm: 82 },
    { eb: 15, id: 15, location: 'Влае', price: 94000, service: 'buy', bedrooms: 4, sqm: 96 },
    { eb: 16, id: 16, location: 'Влае', price: 98000, service: 'buy', bedrooms: 4, sqm: 100 },
    { eb: 17, id: 17, location: 'Влае', price: 41000, service: 'buy', bedrooms: 1, sqm: 38 },
    { eb: 18, id: 18, location: 'Влае', price: 45000, service: 'buy', bedrooms: 1, sqm: 40 },
    { eb: 19, id: 19, location: 'Аеродром', price: 60000, service: 'buy', bedrooms: 2, sqm: 60 },
    { eb: 21, id: 21, location: 'Влае', price: 110000, service: 'buy', bedrooms: 4, sqm: 110 },
  ];
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(rows);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c, text) => { } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  const chatId = 'vlae-ladder';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };
  const batch = () => sessions.get(chatId)!.slots.currentBatch ?? [];

  await send('zdravo');
  await send('sakm da kupam stan vo vlae');
  await send('nebitni se spalnite');
  await send('bitno e da e do 100000');
  assert.deepEqual(batch(), [16, 15], `batch1 = most expensive within budget: ${batch()}`);
  await send('drugo nesto ima?');
  assert.deepEqual(batch(), [17, 18], `batch2 = cheapest pair: ${batch()}`);
  await send('drugo nesto ima?');
  assert.deepEqual(batch(), [12, 13], `batch3 = middle pair: ${batch()}`);
  await send('drugo nesto ima?');
  assert.deepEqual(batch(), [11, 14], `batch4 = the rest: ${batch()}`);
  await send('drugo nesto ima?');
  assert.equal(batch().length, 0, 'specs exhausted');
  assert.equal(sessions.get(chatId)!.slots.alternativesExhausted, true, 'alternatives must be exhausted');
  assert.ok(!batch().includes(19), 'other-area property must NOT enter the Влае ladder (no spill)');
  assert.ok(!batch().includes(21), 'over-budget property must NOT enter the ladder');
});

test('bedroom mismatch: 2-bedroom requested but only 3-bedroom available → explanation prefix', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  // Only 3-bedroom in Кисела Вода under 100k, one 2-bedroom over budget
  const props = new FakeProps([
    { eb: 101, id: 101, location: 'Кисела Вода', price: 100000, service: 'buy', bedrooms: 3, size: '80 м²' },
    { eb: 102, id: 102, location: 'Кисела Вода', price: 90000, service: 'buy', bedrooms: 3, size: '70 м²' },
    { eb: 103, id: 103, location: 'Кисела Вода', price: 110000, service: 'buy', bedrooms: 2, size: '55 м²' },
  ]);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, props);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties: props,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }) });
  const chatId = 'bedroom-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Full discovery: buy + Кисела Вода + 2-bedroom + budget
  await send('SAKAM DA KUPAM DVOSOBEN STAN');
  await send('VO KISELA VODA');
  // Re-affirms the двособен request under the rooms convention (една спална = 2-собен).
  // "DVE SPALNI" here would convention-read as 3-room and silently retarget the search.
  await send('EDNA SPALNA');
  await send('DO 100000');
  // Properties presented — should include explanation about no 2-bedroom
  const reply = sent[sent.length - 1];
  assert.ok(reply, 'must get a reply');
  assert.ok(reply.includes('нема стан со две спални') || reply.includes('нема') || reply.includes('две спални'),
    `should explain bedroom mismatch: ${reply.substring(0, 200)}`);
  assert.ok(reply.includes('101') || reply.includes('102'),
    `should show available 3-bedroom properties: ${reply.substring(0, 200)}`);
});

test('bedroom match: 2-bedroom requested (= 3-room) and 3-room available → NO explanation prefix', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const props = new FakeProps([
    { eb: 201, id: 201, location: 'Кисела Вода', price: 100000, service: 'buy', bedrooms: 3, size: '80 м²' },
    { eb: 202, id: 202, location: 'Кисела Вода', price: 90000, service: 'buy', bedrooms: 3, size: '70 м²' },
  ]);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, props);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties: props,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }) });
  const chatId = 'bedroom-match-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM TROSOBEN STAN');
  await send('VO KISELA VODA');
  await send('DVE SPALNI');  // 2 bedrooms → 3-room (matches properties with bedrooms: 3)
  await send('DO 100000');
  const reply = sent[sent.length - 1];
  assert.ok(reply, 'must get a reply');
  assert.ok(!reply.includes('нема стан со'),
    `should NOT explain mismatch when exact match exists: ${reply.substring(0, 200)}`);
  assert.ok(reply.includes('201') || reply.includes('202'),
    `should show available properties: ${reply.substring(0, 200)}`);
});

test('owner contact refusal: "може ли контакт од сопственикот" never reveals phone', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'owner-contact-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Client asks about EB 53 (exists in ROWS)
  await send('GO GLEDAV OVOJ 53');
  await send('MOZE LI KONTAKT OD SOPSTVENIKOT?');
  const reply = sent[sent.length - 1];
  assert.ok(reply, 'must get a reply');
  // The reply must NOT contain any phone number
  assert.ok(!reply.match(/\d{7,}/), `reply must not contain a phone number: ${reply}`);
  // It must mention the agency policy or redirect to a visit
  assert.ok(
    reply.includes('Контакт') || reply.includes('контакт') || reply.includes('политика') ||
    reply.includes('посета') || reply.includes('сопственик') || reply.includes('средба') ||
    reply.includes('организирам'),
    `reply must refuse owner contact and redirect: ${reply.substring(0, 200)}`
  );
});

test('owner contact refusal: Cyrillic "дади ми го бројот на сопственикот" is also blocked', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'owner-contact-cyrillic';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ЗДРАВО');
  await send('САКАМ ДА КУПАМ СТАН');
  await send('ДАДИ МИ ГО БРОЈОТ НА СОПСТВЕНИКОТ');
  const reply = sent[sent.length - 1];
  assert.ok(reply, 'must get a reply');
  assert.ok(!reply.match(/\d{7,}/), `reply must not contain a phone: ${reply}`);
  assert.ok(
    reply.includes('Контакт') || reply.includes('контакт') || reply.includes('политика') ||
    reply.includes('посета') || reply.includes('сопственик') || reply.includes('средба'),
    `reply must refuse: ${reply.substring(0, 200)}`
  );
});

test('"каде точно се наоѓа" bypasses exact-address protocol — gives nearby landmark instead', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'kade-tocno-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Look up EB 53 (Аеродром) — exists in ROWS
  await send('GO GLEDAV OVOJ 53');
  // State should be property_query now
  const s1 = sessions.get(chatId)!;
  assert.equal(s1.state, 'property_query');

  // Ask "каде точно се наоѓа" — should NOT give the privacy protocol
  await send('КАДЕ ТОЧНО СЕ НАОЃА?');
  const reply = sent[sent.length - 1];
  assert.ok(reply, 'must get a reply');
  // Must NOT be the privacy protocol
  assert.ok(!reply.includes('два часа пред'), `must not give privacy protocol: ${reply.substring(0, 200)}`);
  // Must be a landmark answer
  assert.ok(
    reply.includes('наоѓа') || reply.includes('близина') || reply.includes('Евидентен') ||
    reply.includes('Аеродром') || reply.includes('Парк') || reply.includes('УЈП') ||
    reply.includes('Бисер') || reply.includes('Авионче'),
    `must give a landmark, not a protocol: ${reply.substring(0, 200)}`
  );
});

test('"DA" in closing state produces FEE_AGREED — regression for detectLocation false-positive on \"да\"', async () => {
  // BUG: detectLocation('DA') was matching 'Кисела Вода, Автокоманда' because
  // 'да' is a substring of 'Кисела'. This inflated buildEvent to DETAILS_PROVIDED
  // instead of STAY, and the agreement override guard `ev.type === 'STAY'` silently
  // failed — 'DA' in closing never triggered FEE_AGREED, leaving the client stuck.
  // FIX: the agreement override now also fires on DETAILS_PROVIDED.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'da-closing-regression';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Navigate to closing: full criteria → presentation, then visit interest → closing
  let s = await send('SAKAM DA KUPAM STAN VO VODNO, DO 500 EVRA, DVOSOBEN');
  assert.equal(s.state, 'presentation');
  s = await send('DALI E SEUSTE DOSTAPEN ?'); // visit interest → INTERESTED → closing
  assert.equal(s.state, 'closing', 'should be in closing state before DA');

  // The critical regression: plain 'DA' must produce FEE_AGREED
  s = await send('DA');
  assert.equal(s.state, 'contact_collection',
    'DA in closing → FEE_AGREED → contact_collection (was broken by detectLocation false-positive)');
  assert.ok(s.slots.viewingFeeAgreed, 'viewingFeeAgreed should be set after DA');

  // Also test Cyrillic 'ДА' — same false-positive path
  const { handler: h2, sessions: s2 } = makeHandler();
  const chatId2 = 'da-cyr-regression';
  const send2 = async (m: string) => { await h2.handle('test', chatId2, m); return s2.get(chatId2)!; };
  await send2('SAKAM DA KUPAM STAN VO VODNO, DO 500 EVRA, DVOSOBEN');
  await send2('DALI E SEUSTE DOSTAPEN ?');
  s = await send2('ДА');
  assert.equal(s.state, 'contact_collection',
    'ДА (Cyrillic) in closing → FEE_AGREED → contact_collection');
});

// An LLM that is UP but mislabels a digit-less availability ask as
// SEEN_PROPERTY — the exact production LLM behavior behind the [19:28] bug
// ("ME INTERESIRA STANOT SO BROJ 90\nDALI SEUSTE E DOSTAPEN?" → "do you know
// the EB?" the client JUST gave). The classifier guards must defeat it.
class MisreadSeenLlm implements LlmClient {
  async complete(args: { role: string; messages?: { role: string; content: string }[] }): Promise<string> {
    if (args.role === 'respond') return 'Еве ги деталите.';
    const last = args.messages?.[args.messages.length - 1]?.content ?? '';
    if (/DOSTAPEN| dostapen/i.test(last)) return JSON.stringify({ event: 'SEEN_PROPERTY' });
    return JSON.stringify({ event: 'STAY' });
  }
}

test('the [19:28] bug: EB named in line 1, digit-less availability ask in line 2 must NEVER ask for the EB back', async () => {
  // The mislabeling-LLM classifier — production's Groq verdict is taken at
  // face value without the guards.
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const classifier = new Classifier(new MisreadSeenLlm(), cfg, properties);
  const responder = new Responder(new FailingLlm(), cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }) });

  const chatId = 'eb-90-bug';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Line 1: the client names the EB — the card must come.
  let s = await send('ME INTERESIRA STANOT SO BROJ 53');
  assert.ok(sent[sent.length - 1].includes('53'), `card expected: ${sent[sent.length - 1].substring(0, 120)}`);
  assert.equal(s.state, 'property_query');

  // Line 2: digit-less availability ask — the LLM mislabels it SEEN_PROPERTY.
  // The guards must route it to the availability ack, NEVER the EB question.
  s = await send('DALI SEUSTE E DOSTAPEN?');
  const reply = sent[sent.length - 1];
  assert.ok(!reply.includes('Дали го знаете Евидентен број'), `EB question must not fire: ${reply.substring(0, 160)}`);
  assert.ok(/(?:достап|постои|баз|слобод|актив|располага|фигурира|исконтактирам|стапам|слушам)/i.test(reply), `availability ack expected: ${reply.substring(0, 160)}`);
  assert.equal(s.state, 'closing');
});

test('the [20:02] bug: a 3-line paste with the EB inside must NEVER ask for the EB back', async () => {
  // The exact field transcript: one multi-line paste. The step-0
  // PROPERTY_DESCRIPTION guard used to swallow it (desc-regex matched the
  // "seбe си го gledav"-shaped lines) and route to property_locate — which
  // asks "do you know the EB?" for the number IN the message. The EB-present
  // exclusion now lets the classifier route it, and the availability branch
  // fires the ack.
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new MisreadSeenLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }) });

  await handler.handle('test', 'eb-paste-90', 'ZDRAVO\nME ZAINTERESIRA STANCETO SO BROJ 53\nDALI USTE GO IMATE?');
  const s = sessions.get('eb-paste-90')!;
  assert.equal(s.slots.propertyId, 53, `EB must be captured: ${JSON.stringify(s.slots)}`);
  assert.ok(!sent.some(t => t.includes('Дали го знаете Евидентен број')),
    `EB question must not fire: ${JSON.stringify(sent)}`);
  assert.ok(/(?:достап|постои|баз|слобод|актив|располага|фигурира|исконтактирам|стапам|слушам)/i.test(sent[sent.length - 1] ?? ''),
    `availability ack expected: ${sent[sent.length - 1]?.substring(0, 160)}`);
  assert.equal(s.state, 'closing');
});

test('a pure greeting with a hostile LLM never enters property_locate', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new MisreadSeenLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }) });

  await handler.handle('test', 'greet-guard', 'ZDRAVO');
  const s = sessions.get('greet-guard')!;
  assert.notEqual(s.state, 'property_locate', `greeting must not enter locate: ${s.state}`);
  assert.ok(!sent.some(t => t.includes('Дали го знаете Евидентен број')), 'EB question must not fire on a greeting');
});

test('"кажи ми точно адреса" gets an approximation first and the privacy protocol on repeat', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'kazi-adresa-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('GO GLEDAV OVOJ 53');
  // Exact address asks share the location ladder. This property has no known
  // street, so Lina gives its honest neighborhood first; the next ask gets
  // the agency privacy protocol. She never invents a landmark or reveals a
  // street.
  await send('КАЖИ МИ ТОЧНО АДРЕСА');
  const reply = sent[sent.length - 1];
  assert.ok(reply, 'must get a reply');
  assert.ok(/во населбата Аеродром/iu.test(reply),
    `the first address ask must give an honest neighborhood approximation: ${reply.substring(0, 200)}`);
  assert.ok(!/улица|адреса ќе ја добиете|два часа/iu.test(reply),
    `the first ask must not reveal the street or jump to protocol: ${reply.substring(0, 200)}`);
  assert.equal(sessions.get(chatId)!.slots.exactLocationTurns, 1,
    'the honest approximation counts as the first rung');
  await send('kazi mi tocno adresata');
  const reply2 = sent[sent.length - 1];
  assert.ok(
    reply2.includes('два часа') || reply2.includes('посета') || reply2.includes('политика') ||
    reply2.includes('средба') || reply2.includes('договориме') || reply2.includes('состанок') ||
    reply2.includes('правил') || reply2.includes('гледање'),
    `second demand must give privacy protocol: ${reply2.substring(0, 200)}`
  );
});

// THE 23:08 NEAR-CENTER PROTOCOL — the client drains Центар, asks "vo blizina
// na centar sto imas", and Lina must behave like a human agent: ask whether a
// specific border neighborhood is in mind → hand-back → MIXED ring pairs →
// elimination shrinks the ring → drain → exhausted offer. Never a re-search of
// Центар and never a bogus "немам имоти во Центар" answer.
test('near-center ladder: ask → hand-back → mixed pairs → elimination → exhausted', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'near-center-test';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Discovery: buy Центар → waiver → budget → presentation (EB 63 — the only
  // Центар buy row in ROWS within 80k)
  let s = await send('SAKAM DA KUPAM STAN VO CENTAR');
  s = await send('NEBITNO E');
  s = await send('DO 80000');
  assert.equal(s.state, 'presentation');
  assert.ok(/Евидентен број 63/.test(sent[sent.length - 1]), sent[sent.length - 1]);

  // Rejection → Центар drained → exhausted ask
  s = await send('DRUGO NESTO VO CENTAR');
  assert.equal(s.slots.areaExhausted, true);

  // "vo blizina na centar sto imas" → the ASK, never a re-search of Центар
  s = await send('vo blizina na centar sto imas');
  assert.ok(/Карпош|Аеродром|Кисела Вода/.test(sent[sent.length - 1]), sent[sent.length - 1]);
  assert.ok(/населб/iu.test(sent[sent.length - 1]), `must ask about a specific neighborhood: ${sent[sent.length - 1]}`);
  assert.equal(s.slots.nearCenter?.stage, 'ask');
  assert.deepEqual(s.slots.nearCenter?.ring, ['Карпош', 'Аеродром', 'Кисела Вода', 'Капиштец']);

  // Client hands the choice back → MIXED ring pair (ROWS ring buys ≤ 80k:
  // EB 46 Кисела Вода 72.3k, EB 54 Карпош III 69.5k, EB 53 Аеродром 55k,
  // EB 80 Кисела Вода 46k)
  s = await send('okolu centar');
  assert.equal(s.slots.nearCenter?.stage, 'ring');
  const pair1 = (sent[sent.length - 1].match(/Евидентен број (\d+)/g) ?? []).map(x => Number(x.replace(/\D/g, '')));
  assert.ok(pair1.length === 2, `must present a ring PAIR: ${sent[sent.length - 1]}`);
  // Every presented EB must be from the RING — never Центар, never Влае
  const RING_ROWS = [46, 53, 54, 80];
  for (const eb of pair1) assert.ok(RING_ROWS.includes(eb), `ring row only, got ${eb}`);

  // "drugo nesto" → the NEXT ring pair — no repeats
  s = await send('drugo nesto');
  const pair2 = (sent[sent.length - 1].match(/Евидентен број (\d+)/g) ?? []).map(x => Number(x.replace(/\D/g, '')));
  assert.ok(pair2.length >= 1, `must present the next pair: ${sent[sent.length - 1]}`);
  for (const eb of pair2) assert.ok(!pair1.includes(eb), `no repeat: ${eb}`);

  // Elimination: "ne sakam karpos" → Карпош never appears again; once the
  // remaining ring is drained the ladder exits to the normal exhausted flow
  s = await send('ne sakam karpos');
  const r3 = sent[sent.length - 1];
  const shown3 = (r3.match(/Евидентен број (\d+)/g) ?? []).map(x => Number(x.replace(/\D/g, '')));
  const ringAfter = (s.slots.nearCenter as { ring?: string[] } | undefined)?.ring;
  if (ringAfter) assert.ok(ringAfter.every(l => !/Карпош/.test(l)), JSON.stringify(ringAfter));
  for (const eb of shown3) assert.ok(![54].includes(eb), `eliminated Карпош row ${eb} must not show`);
});

test('19:34: "garsonjera mi treba do 250" presents the studio — never a fabricated "1 спална"', async () => {
  const { handler, sessions, sent } = makeHandler();
  // Extra rows for the garsonjera scenario (CENTAR rent units in budget):
  //   EB 76 = the real garsonjera (24 м², the 19:34 transcript row)
  //   EB 91 = a 2-room in Центар — NOT a garsonjera
  const rows = [...ROWS,
    { eb: 76, id: 76, location: 'Центар', price: 200, service: 'rent' as const, size: '24 м²',
      details: 'Реновирана Ефтина Гарсоњера во Строг Центар, на 100м од Црногорска Амбасада.' },
    { eb: 91, id: 91, location: 'Центар', price: 230, service: 'rent' as const, bedrooms: 2, size: '48 м²', details: 'Двособен стан во Центар.' },
  ];
  const props2 = new FakeProps(rows);
  const llm2 = new FailingLlm();
  const classifier2 = new Classifier(llm2, loadConfig(), props2);
  const responder2 = new Responder(llm2, loadConfig());
  const db2 = new Db(':memory:');
  const sessions2 = new SessionStore(db2);
  const channels2 = new ChannelRegistry();
  const sent2: string[] = [];
  channels2.register({ name: 'test', send: async (_c, text) => { sent2.push(text); } });
  const handler2 = new InboundHandler({ cfg: loadConfig(), db: db2, sessions: sessions2,
    classifier: classifier2, responder: responder2, properties: props2,
    appointments: new AppointmentStore(db2), escalations: new EscalationStore(db2),
    meta: new MetaStore(db2), channels: channels2 });
  void handler;
  const chatId = 'garsonjera-client';
  const send2 = async (m: string) => { await handler2.handle('test', chatId, m); return sessions2.get(chatId)!; };

  // 1) rent + Центар established first (like the transcript)
  let s = await send2('sakam da iznajmam stan vo centar');
  assert.equal(s.state, 'discovery');

  // 2) THE EXACT TRANSCRIPT LINE — garsonjera + budget, no спални mentioned
  s = await send2('garsonjera mi treba do 250 evra mx');

  // The funnel must PRESENT (not loop "Колку спални…" / "Во ред, ги забележав")
  assert.equal(s.state, 'presentation', JSON.stringify(s.slots));
  assert.equal(s.slots.garsonjera, true);
  assert.equal(s.slots.bedrooms, undefined); // never a fabricated criterion
  const reply = sent2[sent2.length - 1];
  // The studio IS presented ("give him what he wants")
  assert.ok(reply.includes('76'), `garsonjera must be presented: ${reply}`);
  assert.ok(reply.includes('гарсоњера'), reply);
  // No fabricated "1 спална" criterion anywhere in the reply
  assert.ok(!/една спална/.test(reply), `no fabricated спални criterion: ${reply}`);

  // 3) the relaxed path: same ask where NO garsonjera exists (Карпош) —
  //    honest intro of the closest units, single speaker, no double intro.
  const rowsB = [...ROWS, { eb: 92, id: 92, location: 'Карпош III', price: 180, service: 'rent' as const, bedrooms: 2, size: '45 м²', details: 'Двособен стан во Карпош.' }];
  const propsB = new FakeProps(rowsB);
  const dbB = new Db(':memory:');
  const sessionsB = new SessionStore(dbB);
  const channelsB = new ChannelRegistry();
  const sentB: string[] = [];
  channelsB.register({ name: 'test', send: async (_c, text) => { sentB.push(text); } });
  const handlerB = new InboundHandler({ cfg: loadConfig(), db: dbB, sessions: sessionsB,
    classifier: new Classifier(new FailingLlm(), loadConfig(), propsB),
    responder: new Responder(new FailingLlm(), loadConfig()), properties: propsB,
    appointments: new AppointmentStore(dbB), escalations: new EscalationStore(dbB),
    meta: new MetaStore(dbB), channels: channelsB });
  const chatB = 'garsonjera-miss';
  const sendB = async (m: string) => { await handlerB.handle('test', chatB, m); return sessionsB.get(chatB)!; };
  await sendB('sakam da iznajmam stan vo karpos');
  await sendB('garsonjera mi treba do 250 evra');
  const replyB = sentB[sentB.length - 1];
  // honest category line + cards, single speaker (no "Врз основа…" after "нема")
  assert.ok(/гарсоњер/i.test(replyB), `must name the category honestly: ${replyB}`);
  assert.ok(replyB.includes('92'), `closest unit presented: ${replyB}`);
  assert.ok(!/една спална/.test(replyB), replyB);
  assert.ok(!/нема[\s\S]*Врз основа/.test(replyB), `double speaker: ${replyB}`);
});

// ── 22:05 compliment regression ─────────────────────────────────────────────
// "DOBRA LOKACIJA IMA" is a conversational remark about the property under
// discussion. It must NEVER become the canned availability ack (the original
// substring bug) nor a fee re-disclosure (the classifier's INTERESTED misread).
// BANK-FIRST dispatch: with remark.ack seeded, the fast path serves a bank
// variant with ZERO brain calls (knowledge-based dispatch); with the bank
// EMPTY (this test's separate LlmClient), the remark still reaches the REAL
// brain conversationally. Both contexts must never jump the funnel.
test('compliment reaches the real brain: conversational reply, never canned ack / fee dump', async () => {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new RemarkLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }) });
  const chatId = 'compliment';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Context 1 — closing (fee disclosed), the exact 22:05 flow
  await send('mi se dopagja stanot 77');
  await send('sakam da ja vidam');
  const closingReplyIdx = sent.length - 1;
  await send('DOBRA LOKACIJA IMA');
  const remarkReply = sent[sent.length - 1];
  assert.ok(!/сè уште (е )?во базата|сè уште стои достапен/i.test(remarkReply), `canned availability ack: ${remarkReply}`);
  // BANK-FIRST: the seed remark.ack pool is the served line — zero brain calls.
  assert.ok(RESPONSE_BANK['remark.ack'].includes(remarkReply), `must serve a bank variant verbatim: ${remarkReply}`);
  assert.ok(remarkReply !== 'Локацијата е навистина одлична — уживајте во неа!', `stub brain must NOT have answered: ${remarkReply}`);
  assert.ok(!/Евидентен број/.test(remarkReply), `no card re-serve: ${remarkReply}`);
  assert.ok(sessions.get(chatId)!.state === 'closing', 'closing stays closing');
  // sanity: the context really was built (fee was disclosed before the remark)
  assert.ok(/300 денари|симболич\p{L}*/u.test(sent[closingReplyIdx]), sent[closingReplyIdx]);

  // Context 2 — property_query (client still browsing), FRESH chat so the
  // session doesn't start from context 1's closing state.
  const chat2 = 'compliment-2';
  const send2 = async (m: string) => { await handler.handle('test', chat2, m); return sessions.get(chat2)!; };
  await send2('mi se dopagja stanot 78');
  const pqReplyIdx = sent.length - 1;
  await send2('dobra lokacija ima ovoj stan');
  const pqReply = sent[sent.length - 1];
  assert.ok(!/сè уште (е )?во базата|сè уште стои достапен/i.test(pqReply), `canned availability ack: ${pqReply}`);
  assert.ok(RESPONSE_BANK['remark.ack'].includes(pqReply), `must serve a bank variant verbatim: ${pqReply}`);
  assert.ok(/Евидентен број 78/.test(sent[pqReplyIdx]), sent[pqReplyIdx]);
});

test('21:02 enthusiasm: praise WITHOUT a visit verb offers a visit first — the fee only after DA', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'enthusiasm-2102';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Present EB 78 (buy, Капиштец) — the property on the table. The search
  // walks the discovery funnel: intent → area → bedrooms → budget → cards.
  await send('ZDRAVO');
  await send('SAKAM DA KUPAM STAN');
  await send('VO KAPISHTEC');
  await send('2 SPALNI');
  await send('DO 185000 EVRA');
  const s0 = sessions.get(chatId)!;
  assert.ok(sent[sent.length - 1].includes('Евидентен број 78'), sent[sent.length - 1]);
  assert.equal(s0.state, 'presentation');

  // The exact 21:02 transcript lines: praise with NO visit verb, NO copula,
  // NO interest word. The old behavior disclosed the 500 денари fee
  // immediately (bare INTERESTED branch). Now: enthusiasm + visit OFFER.
  await send('ODLICNA LOKACIJA IMA');
  let s = sessions.get(chatId)!;
  let reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.ok(s.slots.interestedPropertyId === 78, `interestedPropertyId should be 78, got ${s.slots.interestedPropertyId}`);
  assert.ok(s.slots.ownerContactPending, 'ownerContactPending should be set after the offer');
  assert.ok(!reply.includes('500 денари'), `fee must NOT be disclosed yet: ${reply}`);
  assert.ok(!reply.includes('провизија'), `fee must NOT be disclosed yet: ${reply}`);
  assert.ok(RESPONSE_BANK['property.liked'].includes(reply), `must serve a property.liked variant: ${reply}`);

  // Still praise, different phrasing — the offer is re-served (no fee leak).
  await send('BAS TAKOV MI TREBA');
  s = sessions.get(chatId)!;
  reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.ok(!reply.includes('500 денари'), `fee must NOT be disclosed yet: ${reply}`);
  assert.ok(RESPONSE_BANK['property.liked'].includes(reply), `must serve a property.liked variant: ${reply}`);

  // The client agrees to the visit offer -> NOW the fee is disclosed.
  await send('DA');
  s = sessions.get(chatId)!;
  reply = sent[sent.length - 1];
  assert.ok(reply.includes('500 денари'), `fee must be disclosed after DA: ${reply}`);
  assert.ok(!s.slots.ownerContactPending, 'ownerContactPending should be cleared once the fee is shown');

  // Fee agreed -> the normal funnel continues (contact collection).
  await send('DA, SE SOGLASUVAM');
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'contact_collection');
});

test('21:05 visit command after the fee talk: "AKO E TAKA TOGAS DOGOVORI MI" -> contact collection, NOT a location confirm', async () => {
  const { handler, sessions, sent } = makeHandler(true);
  const chatId = 'dogovori-2105';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // EB 78 on the table; the timing question armed the confirm gate, and the
  // makeHandler(true) hook injects feeRejections=1 at the command turn —
  // the 21:05 production premise (the fee talk already happened).
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');
  assert.ok(/сопствени/iu.test(sent[1]), sent[1]); // confirm ask first ([19:56])
  assert.equal(sessions.get(chatId)!.state, 'closing');

  // The accept-order. In the production transcript the fee talk already
  // happened (a refusal/persuasion round — feeRejections=1) before the client
  // accepted with this visit command; the makeHandler(true) hook injects the
  // flag at this exact point, mirroring the classifier's FEE_REFUSED run.
  await send('AKO E TAKA TOGAS DOGOVORI MI');
  const s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'contact_collection');
  assert.ok(!s.slots.ownerContactPending, 'owner gate cleared');
  assert.ok(s.slots.viewingFeeAgreed, 'fee flag set by the accept close');
  assert.ok(/име и презиме/i.test(reply), `must close with the name+phone ask, got: ${reply}`);
  assert.ok(!/се наоѓа/.test(reply), `must NOT be a location confirm: ${reply}`);
  assert.ok(!/Дали сакате да организираме посета/.test(reply), `must not re-offer the visit: ${reply}`);
});

test('21:05b visit command BEFORE the fee was disclosed: the FEE comes first, never a fee skip', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'dogovori-feepending';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // EB 78 on the table, then the availability ask — the ack sets
  // ownerContactPending (permission to contact the owner, fee NOT disclosed).
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  let s = sessions.get(chatId)!;
  assert.equal(s.state, 'closing');
  assert.ok(s.slots.ownerContactPending, 'owner-contact permission pending');
  assert.ok(!sent[sent.length - 1].includes('500 денари'), 'fee not yet disclosed at the ack');

  // The visit command doubles as the confirmation — but the frozen protocol
  // is fee BEFORE owner contact, so the command must disclose the fee first,
  // never jump straight to contact collection.
  await send('AKO E TAKA TOGAS DOGOVORI MI');
  s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.ok(reply.includes('500 денари'), `fee must be disclosed first: ${reply}`);
  assert.ok(!s.slots.ownerContactPending, 'pending cleared once the fee is shown');
});

test('22:18 TTL resume: a mid-close session survives the 73-min gap — bridge, never a greeting reset', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'resume-2218';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // EB 78 on the table, confirm gate armed (closing) — then the client
  // vanishes for 73 minutes (the 21:05 → 22:18 gap), past the 60-min TTL.
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');
  assert.ok(/сопствени/iu.test(sent[1]), sent[1]);
  assert.equal(sessions.get(chatId)!.state, 'closing');
  // The [22:18] capture: Lina's last outbound went out at 21:05, just BEFORE
  // the client's silence began — so BOTH session clocks age together. (Before
  // sendRaw persisted lastOutboundAt only lastInboundAt could be aged here.)
  const aged = sessions.get(chatId)!;
  aged.lastInboundAt = Date.now() - 73 * 60_000;
  aged.lastOutboundAt = Date.now() - 73 * 60_000;
  sessions.set(aged);

  // The client answers the pending offer — the funnel must RESUME, not reset.
  await send('ORGABIZIRAJ MI');
  const s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing', 'must stay mid-funnel, not reset to idle');
  assert.equal(s.slots.interestedPropertyId, 78, 'slots survived the gap');
  assert.ok(!s.resetGreeting, 'no greeting reset');
  assert.ok(/посета/i.test(reply), `resume bridge expected: ${reply}`);
  assert.ok(!/Добредојдовте|Добар ден|планирате купување/i.test(reply), `never a fresh greeting: ${reply}`);

  // The conversation continues on the resumed session — "DA" accepts the
  // re-asked offer: the fee disclosure fires ([19:56] order — the fee only
  // ever comes after an explicit confirm), not an instant close.
  await send('DA');
  const s2 = sessions.get(chatId)!;
  assert.equal(s2.state, 'closing');
  // "DA" accepts the re-asked offer, so the FEE is disclosed on this very
  // turn — and the disclosure turn is never consent (see the 300-ден capture).
  assert.ok(/500 денари/.test(sent[sent.length - 1]), sent[sent.length - 1]);
  assert.equal(s2.slots.viewingFeeAgreed, undefined, 'DA accepted the offer; the fee still needs its own yes');
});

test('[10:16] TTL gap + "KAJ SE NAOGJA?" — the nearby location is answered; the resume bridge never eats the ask', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'resume-location-1016';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // The transcript: a flat discussed, then a 77-minute silence (08:59 →
  // 10:16) — and the first thing the client asks is where it is.
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');
  const before = sessions.get(chatId)!;
  assert.equal(before.state, 'closing');
  assert.equal(before.slots.interestedPropertyId, 78);
  before.lastInboundAt = Date.now() - 77 * 60_000;
  sessions.set(before);

  await send('KAJ SE NAOGJA?');
  const s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  // The business question is ANSWERED: a location line, never the visit offer
  // the bridge would repeat ("Дали организираме посета?").
  assert.ok(!/Враќаме се|организираме посета|закажуваме посета/i.test(reply),
    `the resume bridge must not swallow a location ask: ${reply}`);
  assert.ok(/населбата|близина/i.test(reply), `nearby location expected: ${reply}`);
  // The gap message never resets the funnel or drops the discussed flat.
  assert.equal(s.state, 'closing', 'context preserved across the gap');
  assert.equal(s.slots.interestedPropertyId, 78, 'the discussed flat survives the gap');
});

test('[10:16b] the resume bridge itself carries the owner-approved line', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'resume-wording';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');
  // Same dual-clock aging as [22:18]: Lina's outbound was written just before
  // the 77-min silence, so it is equally stale when "DA" arrives.
  const aged = sessions.get(chatId)!;
  aged.lastInboundAt = Date.now() - 77 * 60_000;
  aged.lastOutboundAt = Date.now() - 77 * 60_000;
  sessions.set(aged);

  // Non-question traffic still RESUME-bridges — and the wording is exactly
  // the clean Macedonian line (no Bulgarian-flavoured variant can be served).
  await send('DA');
  const reply = sent[sent.length - 1];
  assert.equal(reply, 'Се враќаме на вашиот избор. Дали организираме посета?', reply);
});

test('22:18b visit-command typo "ORGABIZIRAJ MI" registers as visit interest — fee first, no flow reset', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'typo-2218';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('KOGA BI MOZELO DA SE POGLEDNE STANOT ?');

  // The b↔n typo must NOT fall through to a flow reset — it is a visit
  // command, so the fee-first protocol applies (state stays closing).
  await send('ORGABIZIRAJ MI');
  const s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.interestedPropertyId, 78);
  assert.ok(reply.includes('500 денари'), `fee-first on the visit command: ${reply}`);
  assert.ok(!/Добредојдовте|Добар ден/i.test(reply), reply);
});

test('22:19 visit command + EB on a FRESH session: fee flow, never the card dump', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'visit-eb-2219';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Fresh session (post-reset greeting), then the exact 22:19 shape: an
  // explicit visit command naming the EB. The bare number must supply the
  // propertyId for the visit — never hijack into a property_query card dump.
  await send('ZDRAVO');
  await send('ORGANIZIRAJ MI POSETA ZA 78');
  const s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.interestedPropertyId, 78, 'the EB names the visit target');
  assert.ok(reply.includes('500 денари'), `fee disclosure expected: ${reply}`);
  assert.ok(!/м²|станбена површина/.test(reply), `must NOT be the property card: ${reply}`);

  // The fee protocol continues normally from there.
  await send('DA, SE SOGLASUVAM');
  assert.equal(sessions.get(chatId)!.state, 'contact_collection');
});

test('22:19b bare visit command WITHOUT an EB on a fresh session: funnel asks, never closes', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'visit-noeb-2219';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZDRAVO');
  await send('ORGANIZIRAJ MI POSETA');
  const s = sessions.get(chatId)!;
  assert.equal(s.state, 'idle'); // nothing to visit yet — the funnel asks for the property
  assert.ok(!sent[sent.length - 1].includes('500 денари'), sent[sent.length - 1]);
});

test('rent funnel: visit command + RENT EB on a fresh session -> fee.ask.rent (300 денари), never the buy fee', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'visit-rent-eb';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // EB 48 (rent, Карпош III) — the visit command names a RENTAL property on a
  // fresh session. The service slot is empty, so the fee must be derived from
  // the TARGET property (rent → 300 денари), never the buy default.
  await send('ZDRAVO');
  await send('ORGANIZIRAJ MI POSETA ZA 48');
  const s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.equal(s.slots.interestedPropertyId, 48, 'the rent EB names the visit target');
  assert.ok(reply.includes('300 денари'), `rent fee (300 денари) expected: ${reply}`);
  assert.ok(!reply.includes('500 денари'), `buy fee leaked into the rent funnel: ${reply}`);

  // The rent protocol continues: agreement -> contact collection.
  await send('DA, SE SOGLASUVAM');
  assert.equal(sessions.get(chatId)!.state, 'contact_collection');
});

test('rent funnel: visit command after the availability ack -> rent fee first (300 денари)', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'visit-rent-gate';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Audit guard, isolated fixture: a price-less RENTAL (price undefined) —
  // the price-ask fallback on it must serve the RENT fee (300 денари), never
  // the hardcoded buy fee the audit replaced.
  const noPrice = makeHandlerWithRows([
    { eb: 90, id: 90, location: 'Центар', price: undefined, service: 'rent' } as Property,
    { eb: 80, id: 80, location: 'Кисела Вода', price: 46000, service: 'buy' },
  ]);
  await noPrice.handler.handle('test', 'no-price-rent', 'KOLKU E CENATA ZA STAN SO BROJ 90');
  const noPriceReply = noPrice.sent[noPrice.sent.length - 1];
  assert.ok(/300\s*денари/i.test(noPriceReply), `rent fee expected on a price-less rental: ${noPriceReply}`);
  assert.ok(!noPriceReply.includes('500 денари'), noPriceReply);
});

test('rent funnel: visit command after the availability ack -> rent fee first (300 денари)', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'visit-rent-gate';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // EB 48 on the table (rent), availability ack sets ownerContactPending.
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 48');
  await send('DALI E SEUSTE DOSTAPEN ?');
  let s = sessions.get(chatId)!;
  assert.equal(s.state, 'closing');
  assert.ok(s.slots.ownerContactPending, 'owner-contact permission pending');
  assert.ok(!sent[sent.length - 1].includes('300 денари'), 'fee not yet disclosed at the ack');

  // The visit command doubles as the confirmation -> the RENT fee is
  // disclosed first (300 денари), never the buy fee, never a skip.
  await send('AKO E TAKA TOGAS DOGOVORI MI');
  s = sessions.get(chatId)!;
  const reply = sent[sent.length - 1];
  assert.equal(s.state, 'closing');
  assert.ok(reply.includes('300 денари'), `rent fee expected: ${reply}`);
  assert.ok(!reply.includes('500 денари'), `buy fee leaked: ${reply}`);
  assert.ok(!s.slots.ownerContactPending, 'pending cleared once the fee is shown');
});

// ── The [19:22] transcript bug: a typo'd FRESH rent need must never enter the
// seen-property funnel ────────────────────────────────────────────────────────
// "zdravo\nsakam da ixnajmam stance" — the unguarded PROPERTY_DESC_REV_RE used
// to read the "vo" inside "zdravo" as the preposition and "stan" inside
// "stance" as the type, so the two-line opener fired the specific-property
// interceptor and Lina ran the Евидентен-број protocol at a client who had
// never seen any property. Correct behavior: intent question (or discovery),
// then the населба/спални/цена funnel.
test('the [19:22] bug: typo rent opener must start the discovery funnel, never the EB protocol', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'fresh-need-typo';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Line 1 (the exact transcript paste): greeting + typo'd rent need.
  let s = await send('zdravo\nsakam da ixnajmam stance');
  let reply = sent[sent.length - 1];
  assert.ok(!reply.includes('Дали го знаете Евидентен број'),
    `EB protocol must not fire on a fresh need: ${reply.substring(0, 140)}`);
  assert.equal(s.state, 'discovery', `fresh need enters discovery: ${s.state}`);

  // Line 2 (correct spelling): the intent answer completes — the funnel asks
  // criteria (населба/спални/цена), never the located-property protocol.
  s = await send('sakam da iznajmam stance');
  reply = sent[sent.length - 1];
  assert.ok(!reply.includes('Дали го знаете Евидентен број'),
    `funnel must not fall into the EB protocol: ${reply.substring(0, 140)}`);
  assert.notEqual(s.state, 'property_locate', `state drifted into property_locate: ${s.state}`);
});

// The general-search neighbor: a bare "стан во X" is a NORMAL search (the
// feed-down funnel must own it), not a specific remembered property.
test('bare "baram stan vo karpos" is a general search — discovery, never property_locate', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'general-search';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  const s = await send('baram stan vo karpos do 60000');
  const reply = sent[sent.length - 1];
  assert.ok(!reply.includes('Дали го знаете Евидентен број'),
    `general search must not be hijacked: ${reply.substring(0, 140)}`);
  assert.notEqual(s.state, 'property_locate', `general search landed in property_locate: ${s.state}`);
});

// The legitimate family must keep working: definite article + preposition =
// specific remembered property → the locate funnel (with the area ack when
// the neighborhood is already known).
test('specific remembered property still enters property_locate with the area-aware ask', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'specific-desc';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  const s = await send('dobar den. go gledav oglasot za stan vo karpos na internet. dali go imate uste ?');
  assert.equal(s.state, 'property_locate', `seen-property must locate: ${s.state}`);
  assert.ok(sent[sent.length - 1].includes('Карпош'),
    `area-aware ask expected: ${sent[sent.length - 1].substring(0, 140)}`);
});

// ── The [21:16] transcript: three bugs in one conversation ──────────────────
// 1) "A ZA 250?" after a presentation was read as EB 250 → property.notfound
//    anchored the stale area ("тој реон" = Ѓорче Петров);
// 2) the ≤250 re-search stayed area-locked → one stray property instead of the
//    city-wide pool, ordered by stale area instead of popularity (Центар-first);
// 3) "VO CENTAR IMA NESTO?" was answered as a location-CONFIRM about the shown
//    property ("Не, станот 41 се наоѓа во Ѓорче Петров") instead of pivoting.
test('the [21:16] transcript: budget correction re-presents popular-first, area question pivots', async () => {
  const rows: Property[] = [
    { eb: 41, id: 41, location: 'Ѓорче Петров', price: 250, service: 'rent', bedrooms: 2 },
    { eb: 63, id: 63, location: 'Центар', price: 200, service: 'rent', bedrooms: 2 },
    // A row outside Центар whose ad text mentions it: the area pivot includes
    // it via adText, but the batch label must still be the requested Центар
    // (not the first row's own Водно location).
    { eb: 91, id: 91, location: 'Водно', price: 500, service: 'rent', bedrooms: 2, details: 'Издава стан во Центар, на почеток на Водно' },
    { eb: 90, id: 90, location: 'Центар', price: 180, service: 'rent', bedrooms: 2 },
    { eb: 55, id: 55, location: 'Центар', price: 230, service: 'rent', bedrooms: 2 },
    { eb: 78, id: 78, location: 'Капиштец', price: 240, service: 'rent', bedrooms: 2 },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2116';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // 1) initial search — Ѓорче Петров, up to 300 (complete criteria → presentation)
  let s = await send('sakam da iznajmam dvosoben stan vo gjorce petrov do 300');
  assert.equal(s.state, 'presentation');
  assert.ok(sent[0].includes('41'), sent[0]);

  // 2) "A ZA 250?" — a PRICE correction (echoes the shown price), never EB 250:
  //    the ≤250 pool re-presents popular-first — the batch is the Центар pair
  //    (55 price-closest, then 63), never the stale Ѓорче lock (which would
  //    have left EB 41 shown → an empty pool → a bogus no-match).
  s = await send('A ZA 250?');
  const r2 = sent[sent.length - 1];
  assert.ok(!r2.includes('Евидентен број 250'), `no phantom EB 250: ${r2}`);
  assert.equal(s.slots.location, undefined, 'stale area released');
  assert.equal(s.slots.anywhere, true, 'area-agnostic pivot marked');
  assert.ok(r2.includes('55') && r2.includes('63'), `Центар leads the ≤250 pool: ${r2}`);
  assert.ok(!r2.includes('Ѓорче'), `stale area must not lead: ${r2}`);

  // 3) "VO CENTAR IMA NESTO?" — an AREA SEARCH: pivot to Центар and show the
  //    remaining unshown Центар row (EB 90; 55/63 are already presented),
  //    never a location confirmation about the previously discussed property.
  s = await send('VO CENTAR IMA NESTO?');
  const r3 = sent[sent.length - 1];
  assert.ok(!r3.includes('всушност се наоѓа'), `no location-confirm answer: ${r3}`);
  assert.ok(r3.includes('Еве ги опциите во Центар:'), `pivot acknowledged with the requested area: ${r3}`);
  assert.ok(!r3.includes('Еве ги опциите во Водно:'), `batch[0]'s own location must not label the area: ${r3}`);
  assert.ok(r3.includes('90'), `the remaining Центар property is shown: ${r3}`);
  assert.ok((s.slots.location ?? '').startsWith('Центар'), `area re-pinned: ${s.slots.location}`);
  assert.equal(s.state, 'presentation');
});

// ── The [22:53] transcript: "KOLKU MU E KIRIJA?" after the garsonjera card ──
// "kirija" was in no price-ask class, so the question fell into the
// exhausted-followup lane and Lina answered a PRICE question with the
// area-exhausted pitch. Contract: a question word + the rent-price noun is a
// price ask (answered from the property on the table, rent-aware wording);
// market opinions ("kirija e skupa") stay in their own lanes.
test('the [22:53] bug: "KOLKU MU E KIRIJA?" answers the shown rent, never the exhausted pitch', async () => {
  const rows: Property[] = [
    { eb: 76, id: 76, location: 'Центар', price: 200, service: 'rent' },
    { eb: 63, id: 63, location: 'Центар', price: 210, service: 'rent' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2253';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Present EB 76 (rent, 200 евра).
  let s = await send('sakam da iznajmam garsonjera vo centar do 250');
  assert.ok(sent[0].includes('76'), sent[0]);

  // The rent-price question: answered with the kirija of the shown property.
  s = await send('KOLKU MU E KIRIJA?');
  const reply = sent[sent.length - 1];
  assert.ok(reply.includes('200'), `the shown rent must be answered: ${reply}`);
  assert.ok(/кириј/i.test(reply), `rent-aware wording expected: ${reply}`);
  assert.ok(!/исцрпивме|немаме други опции|запишам Вашите спецификации/i.test(reply),
    `the exhausted pitch must never answer a price question: ${reply}`);
  assert.equal(s.slots.lastPrice, '200', 'lastPrice recorded for the echo rule');
});

// ── The 22:53 hardening sweep, exhausted-pivot family ──
// Three corpus GAPs: "a kukuca so sopstven dvor nadvor od gradot" (Latin
// house word normalizeMc cannot bridge), "a plac za gradenje da nemate
// slucajno" (NO land detector at all) and "a nesto so dvorce da se" (yard
// words invisible). Contract: each pivot releases the area lock, switches
// the category and re-presents the NEW search — never the exhausted ask.
test('plac/yard/kukuca detectors: the 22:53 sweep corpus lines', () => {
  assert.equal(detectPlac('a plac za gradenje da nemate slucajno'), true);
  assert.equal(detectPlac('плац за градење'), true);
  assert.equal(detectPlac('Zemiiste vo Dracevo'), true);
  assert.equal(detectPlac('stan vo centar'), false);
  assert.equal(detectYardNeed('a nesto so dvorce da se'), true);
  assert.equal(detectYardNeed('kuka so gradina'), true);
  assert.equal(detectYardNeed('stan do pazarot'), false);
  // "kukuca" normalizes to кукуца — contains no "кука"; the verbatim word
  // keeps the Latin house typo in the house category.
  assert.equal(detectHouse('a kukuca so sopstven dvor'), true);
  const s = extractSlots('a nesto so dvorce da se');
  assert.equal(s.yard, true);
  assert.equal(s.house, true, 'a yard need implies the house category');
  const p = extractSlots('a plac za gradenje da nemate slucajno');
  assert.equal(p.plac, true);
  assert.equal(p.house, undefined, 'a plac is not a house');
});

test('exhausted-pivot: kukuca+dvor releases the lock and leads with yard houses', async () => {
  const rows: Property[] = [
    { eb: 70, id: 70, location: 'Центар', price: 200, service: 'rent', size: '24 м²' },
    { eb: 71, id: 71, location: 'Центар', price: 250, service: 'rent', size: '30 м²' },
    { eb: 72, id: 72, location: 'Влае', price: 240, service: 'rent', house: true, bedrooms: 3, features: ['двор'] },
    { eb: 73, id: 73, location: 'Аеродром', price: 245, service: 'rent', house: true, bedrooms: 3 },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'sweep-kukuca';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Exhaust the Центар garsonjera funnel.
  await send('SAKAM DA IZNAJMAM GARSONJERA VO CENTAR DO 250 EVRA');
  await send('NE MI SE DOPAGA');
  await send('NE MI SE DOPAGA');
  let s = await send('NE MI SE DOPAGA');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), sent.at(-1)!);

  // The sweep-corpus pivot: "nadvor od gradot" must not widen-steal the turn —
  // the fresh house+yard criteria own it and the yard house LEADS.
  s = await send('a kukuca so sopstven dvor nadvor od gradot');
  assert.equal(s.slots.areaExhausted, false, 'the pivot must release the area lock');
  assert.equal(s.slots.house, true, 'kukuca must set the house category');
  assert.equal(s.slots.yard, true, 'the yard need must be captured');
  assert.ok(/Евидентен број 72/.test(sent.at(-1)!), `the yard house must lead: ${sent.at(-1)!}`);
  assert.ok(!EXHAUSTED_ASK.test(sent.at(-1)!), `must not loop the exhausted ask: ${sent.at(-1)!}`);
});

test('exhausted-pivot: "a plac za gradenje" switches to land rows, house slot cleared', async () => {
  const rows: Property[] = [
    { eb: 80, id: 80, location: 'Кисела Вода', price: 46000, service: 'buy' },
    // The plot row carries its area now: Class H makes м² a required plot
    // criterion, so the pivot's follow-up answer must match a complete row.
    { eb: 74, id: 74, location: 'Маџари', price: 45000, service: 'buy', plac: true, sqm: 500, size: '500 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'sweep-plac';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Exhaust a garsonjera buy funnel (EB 80 is the only match; one rejection
  // drains it).
  await send('SAKAM DA KUPAM GARSONJERA VO KISELA VODA DO 60000 EVRA');
  await send('NE MI SE DOPAGA');
  let s = await send('NE MI SE DOPAGA');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), sent.at(-1)!);

  // The land pivot: records the category, clears the house/stan framing and
  // asks the plot's AREA first (operator brief 2026-12-22, Class H: a plot's
  // size is a required criterion, beside the price — the old expectation
  // presented the land row on price/location alone). Once the area is given,
  // the plac row presents.
  s = await send('a plac za gradenje da nemate slucajno');
  assert.equal(s.slots.plac, true, 'the land category must be captured');
  assert.equal(s.slots.house, undefined, 'a plac is not a house');
  assert.equal(s.slots.areaExhausted, false, 'the pivot must release the area lock');
  assert.match(sent.at(-1)!, /површина|м²/iu, `the plot pivot asks the plot area: ${sent.at(-1)!}`);
  assert.ok(!EXHAUSTED_ASK.test(sent.at(-1)!), `must not loop the exhausted ask: ${sent.at(-1)!}`);
  s = await send('500 м²');
  assert.ok(/Евидентен број 74/.test(sent.at(-1)!), `the plac row must present: ${sent.at(-1)!}`);
  // The card must name the CATEGORY: a land plot announced as "Станот… е
  // стан" is the wrong-category reading the [09:29] business capture fixed.
  assert.match(sent.at(-1)!, /Плацот под Евидентен број 74/, `the plac card names the category: ${sent.at(-1)!}`);
  assert.ok(!EXHAUSTED_ASK.test(sent.at(-1)!), `must not loop the exhausted ask: ${sent.at(-1)!}`);
});

test('exhausted-pivot: "a nesto so dvorce da se" re-presents houses with a yard', async () => {
  const rows: Property[] = [
    { eb: 70, id: 70, location: 'Центар', price: 200, service: 'rent', size: '24 м²' },
    { eb: 71, id: 71, location: 'Центар', price: 250, service: 'rent', size: '30 м²' },
    { eb: 72, id: 72, location: 'Влае', price: 240, service: 'rent', house: true, bedrooms: 3, features: ['двор'] },
    { eb: 73, id: 73, location: 'Аеродром', price: 245, service: 'rent', house: true, bedrooms: 3 },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'sweep-dvorce';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM GARSONJERA VO CENTAR DO 250 EVRA');
  await send('NE MI SE DOPAGA');
  let s = await send('NE MI SE DOPAGA');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), sent.at(-1)!);

  s = await send('a nesto so dvorce da se');
  assert.equal(s.slots.areaExhausted, false, 'the pivot must release the area lock');
  assert.equal(s.slots.yard, true, 'the yard need must be captured');
  assert.equal(s.slots.house, true, 'a yard need implies the house category');
  assert.ok(/Евидентен број 72/.test(sent.at(-1)!), `the yard house must lead: ${sent.at(-1)!}`);
  assert.ok(!EXHAUSTED_ASK.test(sent.at(-1)!), `must not loop the exhausted ask: ${sent.at(-1)!}`);
});

// ═══════════════════════════════════════════════════════════════════
// The [14:14]–[14:22] TUI transcript — five field bugs, one flow.
// ═══════════════════════════════════════════════════════════════════

// FIX 1 — terminology + first-message routing. The detectors must treat
// dvosoben/edna spalna, trosoben/dve spalni, cetirisoben/tri spalni as the
// same size (rooms = bedrooms + living room) and garsonjera as its own
// category; a criteria-bearing opener must never reach the funnel outside
// the discovery family (the LLM's INTERESTED blunder skipped slot
// extraction and Lina re-asked the intent question).
test('[14:14] terminology: soben-words = spalni+1, garsonjera distinct; funnel-slip guard pins criteria openers', () => {
  assert.equal(detectBedrooms('SKM DA IZNAJMAM DVOSOBEN STAN'), 2);
  assert.equal(detectBedrooms('edna spalna'), 2);
  assert.equal(detectBedrooms('dve spalni'), 3);
  assert.equal(detectBedrooms('trosoben'), 3);
  assert.equal(detectBedrooms('tri spalni'), 4);
  assert.equal(detectBedrooms('cetirisoben'), 4);
  assert.equal(detectBedrooms('garsonjera'), 1);
  // The service+rooms opener is funnel traffic — deterministic slots decide.
  const s = extractSlots('SKM DA IZNAJMAM DVOSOBEN STAN');
  assert.equal(s.service, 'rent');
  assert.equal(s.bedrooms, 2);
  // An LLM INTERESTED blunder on a criteria-bearing opener is pinned back.
  const clf = new Classifier(new FailingLlm(), loadConfig(), new FakeProps([]));
  return clf.classify({ state: 'idle', slots: {}, history: [] } as never, 'SKM DA IZNAJMAM DVOSOBEN STAN')
    .then((r: { event: { type: string; service?: string; bedrooms?: number } }) => {
      assert.ok(['DETAILS_PROVIDED', 'SEARCH_REQUESTED', 'INTENT_DECLARED'].includes(r.event.type),
        `criteria opener must stay in the discovery family, got ${r.event.type}`);
    });
});

// FIX 2 — the understated positive "OVOJ 79 NE E LOS" must get the visit
// protocol (property.liked), never a re-render of the identical card.
test('[14:22] "OVOJ 79 NE E LOS" gives the visit protocol, never the card again', async () => {
  const rows: Property[] = [
    { eb: 79, id: 79, location: 'Центар', price: 300, service: 'rent', bedrooms: 2, size: '35 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1422-eval';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM DVOSOBEN STAN VO CENTAR DO 350 EVRA');
  assert.ok(sent.at(-1)!.includes('Евидентен број 79'), sent.at(-1)!);
  assert.equal(detectPositiveEval('OVOJ 79 NE E LOS'), true, 'the understatement must fire');

  const s = await send('OVOJ 79 NE E LOS');
  assert.equal(s.state, 'closing', 'a positive eval must arm the funnel');
  const reply = sent.at(-1)!;
  // Wording-agnostic: the bank pool mixes seed AND learned variants — a
  // learned one asks "да договориме време кога би можеле да го погледнете?"
  // without ever using посета/разглед/термин.
  assert.ok(/посета|разглед|организирам|термин|поглед|договориме/iu.test(reply), `the visit protocol expected: ${reply}`);
  // THE CONTRACT: not the same card text again.
  const firstCard = sent.find(t => t.includes('Евидентен број 79'))!;
  assert.ok(!reply.includes('35 м²'), `the card must not re-render: ${reply}`);
  assert.ok(firstCard !== reply);
});

// FIX 3 — "KOLKU MU E RENTA?" is a price ask: answered with the rent of the
// property on the table, never the full card re-rendered a third time.
test('[14:22] "KOLKU MU E RENTA?" answers the rent, never the card again', async () => {
  const rows: Property[] = [
    { eb: 79, id: 79, location: 'Центар', price: 300, service: 'rent', bedrooms: 2, size: '35 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1422-renta';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM DVOSOBEN STAN VO CENTAR DO 350 EVRA');
  assert.ok(sent.at(-1)!.includes('Евидентен број 79'), sent.at(-1)!);
  assert.equal(detectPriceAsk('KOLKU MU E RENTA?'), true, 'renta must be a price ask');

  await send('OVOJ 79 NE E LOS');
  const s = await send('KOLKU MU E RENTA?');
  const reply = sent.at(-1)!;
  assert.ok(reply.includes('300'), `the rent must be answered: ${reply}`);
  assert.ok(/кириј/iu.test(reply), `rent-aware wording: ${reply}`);
  assert.ok(!reply.includes('35 м²') && !reply.includes('подно греење'), `the card must not re-render: ${reply}`);
  assert.equal(s.slots.lastPrice, '300', 'lastPrice recorded for the echo rule');
});

// The [14:34]–[14:53] TUI transcript — the split time intake.
// ═══════════════════════════════════════════════════════════════════════

// The client's phone (078935834 — 9 digits, MK mobile without the leading
// zero on the paste) is a COMPLETE phone. The pane duplication in the
// transcript was a render artifact (the state line proved the flow advanced);
// pinned here so a future tightening of the digit floor never re-breaks it.
test('[14:34] 9-digit MK mobile is a complete phone', () => {
  assert.equal(isValidPhone('078935834'), true);
  assert.equal(isValidPhone('078/914 196'), true);
  assert.equal(isValidPhone('023123456'), true);
});

// FIX — split time intake: "VO PONEDELNIK MOZAM" names a DAY without a
// clock; the transcript shows Lina forwarding the clock-less term to the
// OWNER, who had to guess the hour. Lina must arm the day and ask for the
// exact clock. The follow-up "6 SAAT" completes the pair (one canonical
// owner-ask phrase), and a re-sent "6 SAAT" (the transcript's double-send)
// must never restart the check.
test('[14:34] split time intake: day-only asks the clock; bare hour-word completes; re-send stays silent', async () => {
  const rows: Property[] = [
    { eb: 79, id: 79, location: 'Центар', price: 300, service: 'rent', bedrooms: 2, size: '35 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_chatId: string, eb: number, q: string) => { ownerAsks.push(`${eb}: ${q}`); };
  const chatId = 'lina-1434-split';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM DVOSOBEN STAN VO CENTAR DO 350 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 79');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA');
  await send('DA, SE SOGLASUVAM');
  await send('GORAN SERBRZOV');
  const s1 = await send('078935834');
  assert.equal(s1.state, 'visit_scheduling', `9-digit phone completes the contact, got ${s1.state}`);

  // day-only: the exact-clock ask, NO owner ask yet, the funnel waits
  assert.equal(hasDayWord('VO PONEDELNIK MOZAM'), true, 'the day word must be detected');
  const s2 = await send('VO PONEDELNIK MOZAM');
  assert.equal(s2.state, 'visit_scheduling', `a clock-less day must not reach the owner, got ${s2.state}`);
  assert.ok(/часот|колку/iu.test(sent.at(-1)!), `exact-clock ask expected: ${sent.at(-1)!}`);
  assert.equal(ownerAsks.length, 0);

  // the bare hour-word completes the stored day — one owner ask, canonical form
  const s3 = await send('6 SAAT');
  assert.equal(s3.state, 'owner_checking');
  // [12:43] contract: the merge is DAY-FIRST ("VO PONEDELNIK MOZAM 6 SAAT") —
  // hasClockHint/normalizeOwnerTime read the day-then-hour form; a clock-first
  // merge made the owner ask silently drop the hour.
  assert.equal(s3.slots.visitTime, 'VO PONEDELNIK MOZAM 6 SAAT');
  assert.equal(ownerAsks.length, 1, `exactly one owner ask expected: ${ownerAsks.length}`);
  assert.match(ownerAsks[0], /посета: Понеделник, \d{2}\.\d{2}\.\d{4} во 18:00/u, ownerAsks[0]);

  // the double-send from the transcript: patience, not a second owner ask
  const s4 = await send('6 SAAT');
  assert.equal(s4.state, 'owner_checking');
  assert.equal(ownerAsks.length, 1, 'a re-sent identical term must not restart the check');
});

// ═════════════════════════════════════════════════════════════════════════════
// The [23:55]–[23:59] TUI transcript — bedrooms minimum ranges + the
// result-set inventory question.
// ═════════════════════════════════════════════════════════════════════════════

test('[23:57] "DVE NAJMALCE ILI TRI" arms bedrooms and "SAMO OVIE DVA…?" gets the counted inventory, never the feature lane', async () => {
  // Mirror of the transcript ring: two of the four shown rows have 3 соби
  // (2 спални), the third is a 2-собен — the count must be the FULL pool.
  const rows: Property[] = [
    { eb: 37, id: 37, location: 'Кисела Вода', price: 117500, service: 'buy', bedrooms: 3, size: '90 м²' },
    { eb: 38, id: 38, location: 'Кисела Вода', price: 101750, service: 'buy', bedrooms: 3, size: '84 м²' },
    { eb: 46, id: 46, location: 'Кисела Вода', price: 72000, service: 'buy', bedrooms: 2, size: '60 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2357-beds';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // The transcript's opener ("MOZE AERODROM , KISELA VODA …") is a
  // multi-neighborhood list the LLM lane consumed in production; the
  // deterministic harness needs the parseable equivalent — the CONTRACT under
  // test is the bedrooms min-range and the counted inventory, not the list.
  await send('SAKAM DA KUPAM STAN VO KISELA VODA');
  await send('FAMILIJAREN STAN SAKAM NAD 80 KVADRATI');
  await send('180 000');
  // THE BUG: the minimum range fell through (bare branch ≤3 words) and the
  // спални question re-asked three times.
  const s3 = await send('DVE NAJMALCE ILI TRI');
  assert.equal(s3.state, 'presentation', 'the minimum range completes the funnel: 2 спални → 3-собен floor');
  assert.equal(s3.slots.bedrooms, 3, JSON.stringify(s3.slots));
  assert.ok(sent.at(-1)!.includes('Евидентен број'), `presentation expected: ${sent.at(-1)!}`);

  // THE MISROUTE: the result-set question must be ANSWERED from the pool
  // (count), never the feature.after.show owner-consult line, never a card
  // re-render.
  const s4 = await send('SAMO OVIE DVA STANA GI IMATE SO DVE ILI TRI SPALNI ?');
  assert.equal(s4.state, 'presentation');
  const reply = sent.at(-1)!;
  assert.ok(/имам \d+ стан/iu.test(reply), `counted inventory expected: ${reply}`);
  assert.ok(reply.includes('две спални'), `spoken-beds label expected: ${reply}`);
  assert.ok(!reply.includes('консултирам со сопственикот'), `no owner-consult line: ${reply}`);
  assert.ok(!reply.includes('90 м²'), `no card re-render: ${reply}`);
});

// ═════════════════════════════════════════════════════════════════════════════
// The [09:17] TUI transcript — the noun-less bedroom RANGE and the alternating
// exact-category presentation.
// ═════════════════════════════════════════════════════════════════════════════

test('[09:17] "edna ili dve\ndo 140000" captures the range, never re-asks; presentation alternates 1-спална/2-спални until one bucket drains', async () => {
  // Mirror of the [09:17] funnel: the opener asks bedrooms + budget, the
  // client answers BOTH in ONE multi-line message, and the reply must be a
  // pair of cards (one 2-собен = 1 спална, one 3-собен = 2 спални), never the
  // re-asked bedrooms question.
  const rows: Property[] = [
    { eb: 71, id: 71, location: 'Аеродром', price: 60000, service: 'buy', bedrooms: 2, size: '55 м²' },
    { eb: 72, id: 72, location: 'Аеродром', price: 65000, service: 'buy', bedrooms: 2, size: '58 м²' },
    { eb: 73, id: 73, location: 'Аеродром', price: 135000, service: 'buy', bedrooms: 3, size: '85 м²' },
    { eb: 74, id: 74, location: 'Аеродром', price: 120000, service: 'buy', bedrooms: 3, size: '80 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-0917-range';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM STAN VO AERODROM');
  const s0 = sessions.get(chatId)!;
  assert.equal(s0.state, 'discovery');
  assert.ok(sent.at(-1)!.includes('спални'), 'the funnel asks bedrooms (transcript precondition)');

  // THE BUG: the range AND the budget shared one multi-line message — the
  // budget digits vetoed every capture and the bedrooms question re-asked.
  const s1 = await send('edna ili dve\ndo 140000');
  assert.equal(s1.state, 'presentation', `the range completes the funnel: ${JSON.stringify(s1.slots)}`);
  assert.equal(s1.slots.bedroomsMin, 2, JSON.stringify(s1.slots));
  assert.equal(s1.slots.bedroomsMax, 3, JSON.stringify(s1.slots));
  assert.equal(s1.slots.bedrooms, undefined, 'a range is NOT a minimum — no exact slot');
  assert.equal(s1.slots.budget, '140000');
  const batch1 = sent.at(-1)!;
  assert.ok(!batch1.includes('Колку спални'), `never re-ask: ${batch1}`);
  assert.ok(batch1.includes('Евидентен број 72') && batch1.includes('Евидентен број 73'),
    `first pair = one of each category (price-closest 2-собен 72 + 3-собен 73): ${batch1}`);

  // The alternation contract: the SECOND pair carries the other of each
  // category — "until one category is exhausted; then give him what is left".
  const s2 = await send('ushte edna');
  assert.equal(s2.state, 'presentation');
  const batch2 = sent.at(-1)!;
  assert.ok(batch2.includes('Евидентен број 71') && batch2.includes('Евидентен број 74'),
    `second pair = the remaining 2-собен 71 + 3-собен 74: ${batch2}`);

  // Both buckets drained together → the exhausted ask (widen/register), never
  // a re-present of shown cards.
  await send('ushte edna');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), `drained → widen/register ask: ${sent.at(-1)!}`);
  assert.ok(!sent.at(-1)!.includes('Евидентен број 72'), 'no card repeats after exhaustion');
});

test('[09:17b] an exact count ("daj so edna") retires the range — "then give him what he wants"', async () => {
  const rows: Property[] = [
    { eb: 71, id: 71, location: 'Аеродром', price: 60000, service: 'buy', bedrooms: 2, size: '55 м²' },
    { eb: 72, id: 72, location: 'Аеродром', price: 65000, service: 'buy', bedrooms: 2, size: '58 м²' },
    { eb: 73, id: 73, location: 'Аеродром', price: 135000, service: 'buy', bedrooms: 3, size: '85 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-0917-exact';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM STAN VO AERODROM');
  await send('edna ili dve\ndo 140000');
  assert.equal(sessions.get(chatId)!.slots.bedroomsAlt, true);

  // The [07:20:43] follow-up: the client picks ONE category — the range must
  // retire (exact rooms-2 slot, no bedroomsMin/Max) and the presentation
  // becomes exact-category (the exhausted ask must not re-fire; with one
  // exact-2-собен still unshown the reply serves it).
  const s3 = await send('daj so edna');
  assert.equal(s3.slots.bedrooms, 2, JSON.stringify(s3.slots));
  assert.equal(s3.slots.bedroomsMin, undefined, JSON.stringify(s3.slots));
  assert.equal(s3.slots.bedroomsMax, undefined, JSON.stringify(s3.slots));
  assert.equal(s3.slots.bedroomsAlt, undefined, JSON.stringify(s3.slots));
  const reply = sent.at(-1)!;
  assert.ok(reply.includes('Евидентен број'), `exact-category presentation: ${reply}`);
  assert.ok(!reply.includes('Евидентен број 73'), `no 3-собен may serve the 1-спална ask: ${reply}`);
});

// ═════════════════════════════════════════════════════════════════════════════
// The [09:21]–[09:25] TUI transcript — the address-ladder / fee-ask /
// learned-bank regression cluster.
// ═════════════════════════════════════════════════════════════════════════════

test('[09:21–09:24] exact-address ladder: pinned EB survives follow-ups, x-typo rides the ladder, ask 2 = day-of-visit protocol', async () => {
  const rows: Property[] = [
    { eb: 89, id: 89, location: 'Аеродром', price: 98000, service: 'buy', bedrooms: 2, size: '58 м²' },
    { eb: 91, id: 91, location: 'Аеродром', price: 89000, service: 'buy', bedrooms: 2, size: '55 м²' },
    { eb: 69, id: 69, location: 'Центар', price: 130000, service: 'buy', bedrooms: 3, size: '80 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-0923-ladder';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM STAN VO AERODROM');
  await send('edna ili dve\ndo 140000');
  assert.equal(sessions.get(chatId)!.state, 'presentation');

  // Turn 1: the client pins EB 89 by number.
  await send('koja mu e lokacijata na 89?');
  assert.equal(sessions.get(chatId)!.slots.propertyId, 89);

  // THE BUG: the follow-up (no EB in it) answered for the LAST-SHOWN EB 91.
  // The pinned EB 89 must survive the follow-up.
  // LADDER (post-[22:15]): turn 1 = the approximation, turn 2 = the day-of-
  // visit protocol (the SECOND exact insist), turn 3 = the polite shut-down.
  // The protocol must NEVER arrive later than the second insist, and a
  // landmark/rotation may never follow the first approximation.
  await send('tocnata adresa , ako moze?');
  assert.equal(sessions.get(chatId)!.slots.propertyId, 89, 'pinned EB must survive a bare exact ask');
  const proto = sent.at(-1)!;
  assert.match(proto, /Агенција|закажеме|посетата|политик|правило|два часа|процедура|средба|ден(от)? на посетата/iu,
    `ask 2 must serve the address protocol: ${proto}`);
  assert.ok(!proto.includes('во близина на'), `no landmark on ask 2: ${proto}`);

  // THE TYPO: "toxnata lokacija" (x for c) rides the SAME ladder — ask 3 is
  // the shut-down (realon-is-clear family), never another landmark and never
  // LLM prose.
  await send('toxnata lokacija');
  const shut = sent.at(-1)!;
  assert.ok(!shut.includes('во близина на'), `no third landmark on ask 3: ${shut}`);
  assert.ok(!/https:/iu.test(shut), `no maps link on ask 3: ${shut}`);
});

test('[09:25] fee-ask with a земат typo reads as PROVISION_ASK, never availability', async () => {
  // A pool that does NOT drain on the first pair — the transcript's "moze"
  // landed INTERESTED → fee, not the exhausted → contact-collection escape.
  const rows: Property[] = [
    { eb: 80, id: 80, location: 'Кисела Вода', price: 50000, service: 'buy', bedrooms: 3, size: '70 м²' },
    { eb: 81, id: 81, location: 'Кисела Вода', price: 55000, service: 'buy', bedrooms: 3, size: '72 м²' },
    { eb: 82, id: 82, location: 'Кисела Вода', price: 58000, service: 'buy', bedrooms: 3, size: '75 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-0925-fee';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Walk the funnel tail like the transcript: interested → fee disclosed.
  await send('SAKAM DA KUPAM STAN VO KISELA VODA');
  await send('DVE SPALNI');
  await send('60000');
  assert.equal(sessions.get(chatId)!.state, 'presentation');
  await send('SAKAM DA JA VIDAM');
  const s3 = sessions.get(chatId)!;
  assert.equal(s3.state, 'closing', 'the fee must be disclosed before anything else');
  const feeReply = sent.at(-1)!;
  assert.ok(/надомест|500 денари|10 евра/iu.test(feeReply), `fee disclosure expected: ${feeReply}`);

  // THE BUG: "zematr provizija za poseta?" matched the земат availability arm
  // and got the availability.ack. It is a provision ask — 0% + 500 ден.
  const s4 = await send('zematr provizija za poseta?');
  assert.equal(s4.state, 'closing');
  const r4 = sent.at(-1)!;
  assert.ok(!r4.includes('сè уште е достапен') && !r4.includes('се води како достапен'),
    `no availability ack for a fee ask: ${r4}`);
  assert.ok(/провизи|надомест|500 денари|10 евра/iu.test(r4), `fee answer expected: ${r4}`);
  // A fee QUESTION is not fee consent — the funnel stays at the fee.
  assert.equal(s4.slots.viewingFeeAgreed, undefined, 'asking about the fee must not set consent');
});

test('[09:05] charge-verb + money fee ask ("ZEMATE PARI ZA POSETA?") routes to the fee answer, never the discovery intake', async () => {
  // The transcript: after the fee disclosure the client asked again WITHOUT
  // the word провизија — "ZEMATE PARI ZA POSETA?". The земат arm of the
  // availability sweep read it as "do you still offer?" and the discovery
  // intake (bedrooms + budget) hijacked the fee talk. Charge-verb + money
  // noun is now the PROVISION_ASK family.
  const rows: Property[] = [
    { eb: 70, id: 70, location: 'Центар', price: 400, service: 'rent', bedrooms: 1, size: '40 м²' },
    { eb: 71, id: 71, location: 'Центар', price: 420, service: 'rent', bedrooms: 1, size: '42 м²' },
    { eb: 72, id: 72, location: 'Центар', price: 450, service: 'rent', bedrooms: 1, size: '44 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-0905-pari';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM GARSONJERA VO CENTAR DO 500 EVRA');
  await send('SAKAM DA JA VIDAM');
  const feeReply = sent.at(-1)!;
  assert.ok(/надомест|500 денари|10 евра|симболич\p{L}*/iu.test(feeReply), `fee disclosure expected: ${feeReply}`);

  // THE BUG: the fee re-ask without the word провизија got the discovery
  // intake (спални + буџет questions) instead of the fee answer.
  const s2 = await send('ZEMATE PARI ZA POSETA?');
  const r2 = sent.at(-1)!;
  assert.ok(!r2.includes('спални соби'), `no bedroom intake for a fee ask: ${r2}`);
  // The budget intake asks in its OWN words ("каков буџет…", "до која цена…").
  // A bare "износ" is NOT a marker: pickVariant() serves the bank at random and
  // the rental-commission answer legitimately says "Целосниот износ се
  // подмирува на самиот ден на потпишување на договорот" — so the old
  // substring test failed whichever run drew that variant (~1 in 6), while
  // nothing about the behavior had changed.
  assert.ok(!/буџет|до која цена|во кои рамки/iu.test(r2), `no budget intake for a fee ask: ${r2}`);
  // The fee copy is a POOL and the two services carry different figures (rent
  // 300 денари / 5 евра vs buy 500 / 10), so the old list — written for the buy
  // disclosure — rejected a legitimate RENT persuasion ("Со овој симболичен
  // износ од 300 денари (5 евра)…"). The contract is: fee copy for THIS
  // session's service (its sanctioned figure or the symbolic-fee wording),
  // never the discovery intake.
  assert.ok(/симболич|надомест|300 денари|5 евра|0%/iu.test(r2), `fee answer expected: ${r2}`);
  assert.notEqual(s2.state, 'intent', 'the fee ask must not restart discovery');

  // The availability family stays intact: a genuine offer-side земат/нудите
  // ask is still an availability question.
  const s3 = await send('nudite dvosoben stan?');
  const r3 = sent.at(-1)!;
  assert.ok(!r3.includes('спални соби') || s3.state === 'presentation' || s3.state === 'intent',
    `availability sanity: ${r3}`);
});

// ═════════════════════════════════════════════════════════════════════════════
// [12:32] CLUSTER — TTL expiry during the discovery intake. The client
// answered the two pending questions 3.5h later and the old code RESET the
// session (discovery was on the reset list) and EAT the answer with the fresh
// greeting. Intake states now RESUME and a reset never eats a business
// message.
// ═════════════════════════════════════════════════════════════════════════════

test('[12:32] intake answer after a 3.5h gap resumes the funnel — presentation, never a greeting reset', async () => {
  // FEED CONVENTION: bedrooms counts ROOMS — "две спални" searches rooms=3
  // (the 2-bedrooms→3-room mapping in BEDROOM_WORDS). Pool matches that.
  const { handler, sessions, sent } = makeHandlerWithRows([
    { eb: 65, id: 65, location: 'Центар', price: 150000, service: 'buy', bedrooms: 3, size: '60 м²' },
    { eb: 66, id: 66, location: 'Центар', price: 158000, service: 'buy', bedrooms: 3, size: '62 м²' },
    { eb: 67, id: 67, location: 'Центар', price: 210000, service: 'buy', bedrooms: 4, size: '85 м²' },
  ]);
  const chatId = 'lina-1232-gap';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM STAN VO CENTAR');
  const st = sessions.get(chatId)!;
  assert.equal(st.state, 'discovery', `discovery expected, got ${st.state}`);
  const asked = sent.at(-1)!;
  assert.ok(/спални|износ/iu.test(asked), `intake questions expected: ${asked}`);

  // The client vanishes for 3.5 hours — well past the 60-min TTL — then
  // answers BOTH pending questions in one message (the transcript).
  const aged = sessions.get(chatId)!;
  aged.lastInboundAt = Date.now() - 210 * 60_000;
  sessions.set(aged);

  await send('SO DVE SPALNI SOBI DO 160000');
  const s2 = sessions.get(chatId)!;
  const r2 = sent.at(-1)!;
  assert.ok(!/Моето име е Лина|Дали Ве интересира купување/iu.test(r2),
    `the answer must never be eaten by the fresh greeting: ${r2}`);
  assert.equal(s2.slots.bedrooms, 3, 'the спални answer lands as rooms=3 (2 bedrooms → 3-room)');
  assert.ok((s2.slots.budget ?? 0) <= 160000, `the budget answer must land: ${s2.slots.budget}`);
  assert.equal(s2.state, 'presentation', `funnel must continue to presentation, got ${s2.state}`);
  assert.ok(/65|66/.test(r2), `presentation expected: ${r2}`);
});

test('[12:32b] a reset never eats a business message; a pure greeting still greets', async () => {
  const { handler, sessions, sent } = makeHandlerWithRows([
    { eb: 68, id: 68, location: 'Аеродром', price: 90000, service: 'buy', bedrooms: 1, size: '45 м²' },
  ]);
  const chatId = 'lina-1232b-noeat';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // Idle session expired past the TTL → the ordinary reset arms the greeting.
  await send('zdr');
  const aged = sessions.get(chatId)!;
  aged.lastInboundAt = Date.now() - 120 * 60_000;
  sessions.set(aged);

  // BUSINESS message after the reset: parsed, never greeted (the old code
  // consumed it with "Моето име е Лина…").
  await send('SAKAM DA KUPAM STAN VO AERODROM');
  let r = sent.at(-1)!;
  assert.ok(!/Моето име е Лина/iu.test(r), `business message must not be eaten: ${r}`);
  assert.ok(/68|спални|износ|буџет/iu.test(r), `funnel started from the message: ${r}`);

  // PURE greeting after a reset: the greeting is still the right answer.
  const aged2 = sessions.get(chatId)!;
  aged2.state = 'idle';
  aged2.lastInboundAt = Date.now() - 120 * 60_000;
  sessions.set(aged2);
  await send('Здраво');
  r = sent.at(-1)!;
  // The greeting bank rotates noun and verb forms ("купување" / "да купите",
  // "изнајмување" / "да изнајмите"); assert the buy-or-rent offer by stem.
  assert.ok(/Лина|куп|изнајм/iu.test(r), `pure greeting still greets: ${r}`);
});

// ═════════════════════════════════════════════════════════════════════════════
// [12:42]–[12:48] CLUSTER — day+bare-hour intake, widen typo, POI anchoring,
// landmark-where. Mirror of the production transcript.
// ═════════════════════════════════════════════════════════════════════════════

test('[12:42] "PONEDELIK 6" books Понеделник 18:00 — no hour re-ask, no Сабота owner ask', async () => {
  const rows: Property[] = [
    { eb: 79, id: 79, location: 'Центар', price: 300, service: 'rent', bedrooms: 2, size: '35 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_c: string, _eb: number, q: string) => { ownerAsks.push(q); };
  const chatId = 'lina-1242-time';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM DVOSOBEN STAN VO CENTAR DO 350 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 79');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA');
  await send('DA, SE SOGLASUVAM');
  await send('GORAN SERBRZOV');
  const s1 = await send('078935834');
  assert.equal(s1.state, 'visit_scheduling', `contact completes → visit_scheduling, got ${s1.state}`);

  // THE BUG: "PONEDELIK 6" gave day + hour in one message. The old reader
  // captured only the day (no clock hint), re-asked the hour the client had
  // already given, and the follow-up "6" then completed against a stale day —
  // the owner was asked for Сабота when the client said Понеделник.
  const s2 = await send('DA\nPONEDELIK 6');
  assert.equal(s2.state, 'owner_checking', `day+hour in one message starts the owner check: ${s2.state}`);
  assert.equal(s2.slots.visitTime, 'DA\nPONEDELIK 6');
  assert.ok(!/колку часот/iu.test(sent.at(-1)!), `NEVER re-ask the hour: ${sent.at(-1)!}`);
  assert.equal(ownerAsks.length, 1, `exactly one owner ask went out: ${JSON.stringify(ownerAsks)}`);
  // The owner ask carries the CANONICAL Понеделник form — the day typo is
  // fixed and the bare 6 is the resolved 18:00 clock. No raw shorthand.
  assert.match(ownerAsks[0], /Понеделник/iu, `owner reads proper Macedonian day: ${ownerAsks[0]}`);
  assert.match(ownerAsks[0], /18:00/, `owner reads the resolved PM clock: ${ownerAsks[0]}`);
  assert.ok(!/PONEDELIK/iu.test(ownerAsks[0]), `raw client shorthand never reaches the owner: ${ownerAsks[0]}`);
});

test('[12:43] a bare "6" completes the stored day instead of overwriting it with today', async () => {
  const rows: Property[] = [
    { eb: 79, id: 79, location: 'Центар', price: 300, service: 'rent', bedrooms: 2, size: '35 м²' },
  ];
  const { handler, sessions } = makeHandlerWithRows(rows);
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_c: string, _eb: number, q: string) => { ownerAsks.push(q); };
  const chatId = 'lina-1243-bare';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM DVOSOBEN STAN VO CENTAR DO 350 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 79');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA');
  await send('DA, SE SOGLASUVAM');
  await send('GORAN SERBRZOV');
  await send('078935834');

  // Day-only first (no clock): the split intake arms the day and asks the hour.
  const s1 = await send('VO PONEDELNIK MOZAM');
  assert.equal(s1.state, 'visit_scheduling', `day-only stays in scheduling: ${s1.state}`);

  // THE BUG: the bare hour used to REPLACE the stored phrase (day lost) and
  // the parser resolved "6" to TODAY — the owner got the wrong day entirely.
  const s2 = await send('6');
  assert.equal(s2.state, 'owner_checking', `the bare hour completes the pair: ${s2.state}`);
  const merged = s2.slots.visitTime ?? '';
  assert.match(merged, /понеделник|PONEDELN?IK/iu, `the stored day survives the merge: ${merged}`);
  assert.match(merged, /6/, `the bare hour rides along: ${merged}`);
  assert.equal(ownerAsks.length, 1, `one owner ask: ${JSON.stringify(ownerAsks)}`);
  assert.match(ownerAsks[0], /Понеделник/iu, `owner gets Понеделник, never "today": ${ownerAsks[0]}`);
  assert.match(ownerAsks[0], /18:00/, `the bare 6 is the 18:00 clock: ${ownerAsks[0]}`);
});

test('[12:45] "MOZE I VO DRUGI NSELBI" widens the search exactly like the correct spelling', async () => {
  const rows: Property[] = [
    { eb: 71, id: 71, location: 'Аеродром', price: 60000, service: 'buy', bedrooms: 2, size: '55 м²' },
    { eb: 63, id: 63, location: 'Центар', price: 63000, service: 'buy', bedrooms: 2, size: '60 м²' },
    { eb: 54, id: 54, location: 'Карпош III', price: 69500, service: 'buy', bedrooms: 3, size: '70 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1245-widen';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM STAN VO AERODROM');
  await send('DO 70000');
  const sPres = await send('DA, POKAZHI');      // see-offers → presentation
  assert.equal(sPres.state, 'presentation', `precondition: a batch is presented (got ${sPres.state})`);
  // The rejection drains Аеродром → the exhausted ask (the [12:44] transcript
  // context: "Сите опции кои ги исполнуваат Вашите критериуми… друга населба?")
  const sDrain = await send('NE MI SE DOPAGAAT');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), `precondition: the exhausted ask fired (state=${sDrain.state}): ${sent.at(-1)!}`);
  const s = await send('MOZE I VO DRUGI NSELBI');
  // THE BUG: the typo'd "населби" missed the widen grammar, so the search
  // stayed area-locked and Lina re-asked the exhausted question.
  assert.equal(s.slots.anywhere, true, `the typo releases the area lock: ${JSON.stringify(s.slots)}`);
  assert.ok(!EXHAUSTED_ASK.test(sent.at(-1)!), `no repeated exhausted ask: ${sent.at(-1)!}`);
  assert.ok(/Евидентен број/iu.test(sent.at(-1)!), `a new batch is presented: ${sent.at(-1)!}`);
});

test('[12:48] "KADE TI E TOA 26 JULI TC ?" answers the LANDMARK — never an EB-26 lookup', async () => {
  const rows: Property[] = [
    { eb: 43, id: 43, location: 'Маџари', price: 130000, service: 'buy', lat: 42.0125, lon: 21.4622 },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1248-kade';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // A property is on the table (as in the transcript: EB 43 Маџари).
  await send('SAKAM DA KUPAM STAN VO MADJARI');
  await send('DO 140000');
  const s0 = await send('DA, POKAZHI');         // see-offers → presentation
  assert.equal(s0.state, 'presentation', `precondition: a property was presented (got ${s0.state})`);
  assert.ok(s0.slots.presentedIds?.length, 'precondition: presentedIds filled');

  await send('KADE TI E TOA 26 JULI TC ?');
  const s1 = sessions.get(chatId)!;
  // THE BUG: "26" matched the bare-EB intake and Lina answered "не можам да
  // го најдам 26 во нашата евиденција" for a shopping mall.
  assert.ok(!/најдам имотот|евиденцијата/iu.test(sent.at(-1)!), `no EB-26 not-found line: ${sent.at(-1)!}`);
  assert.ok(s1.state !== 'property_query', `no property funnel for a landmark question: ${s1.state}`);
  assert.ok(s1.slots.presentedIds?.includes(43), `EB 43 stays the topic: ${JSON.stringify(s1.slots.presentedIds)}`);
});

// ═════════════════════════════════════════════════════════════════════════════
// [15:57]–[16:06] CLUSTER — the address-privacy ladder vs the presented-tail
// anchor: EB 50 asked, location served for the batch tail (76/48).
// ═════════════════════════════════════════════════════════════════════════════

test('[15:57–16:00] the address ladder anchors on the NAMED EB — typo\'d exact asks ride it to the protocol', async () => {
  const rows: Property[] = [
    { eb: 50, id: 50, location: 'Центар (населба)', price: 250, service: 'rent', bedrooms: 2, size: '74 м²', address: 'Мирче Оровчанец' },
    { eb: 76, id: 76, location: 'Аеродром', price: 200, service: 'rent', bedrooms: 1, size: '40 м²' },
    { eb: 48, id: 48, location: 'Карпош III', price: 250, service: 'rent', bedrooms: 3, size: '8 м²', address: 'Партизанска' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1557-anchor';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM STAN VO CENTAR DO 300 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 50');
  assert.equal(sessions.get(chatId)!.state, 'property_query');
  // the client names ANOTHER EB from a presented batch → then asks location
  await send('ME INTERESIRA STANOT 76');
  // anchor is now 76 — but the client RETURNS to 50 explicitly:
  await send('TE PRASAV ZA STAN 50');
  const sBack = sessions.get(chatId)!;
  assert.equal(sBack.slots.propertyId, 50, `re-named EB re-binds the topic: ${sBack.slots.propertyId}`);

  // Turn 1: nearby answer for 50 — never a card of another EB
  const s1 = await send('KADE MU E LOKACIJA ?');
  assert.ok(!/Евидентен број 48|Евидентен број 76/iu.test(sent.at(-1)!), `no wrong-EB card: ${sent.at(-1)!}`);

  // Turn 2: the TYPO'D exact ask ('бриј' for 'број') rides the ladder —
  // turn 2 = the day-of-visit protocol, never a wrong-EB card, never a link.
  await send('TOCNO ULICA I BRIJ ?');
  const s2 = sessions.get(chatId)!;
  // The protocol wording rotates across seed/bank variants ("денот на
  // посетата", "два часа пред закажаната посета…") — match the FAMILY.
  assert.ok(/ден(от)? на посетата|два часа|процедура|правил|политик|Агенција|закажан(?:ата|ата)?\s+посета/iu.test(sent.at(-1)!), `typo'd exact ask → privacy protocol: ${sent.at(-1)!}`);
  assert.ok(!/https:/iu.test(sent.at(-1)!), `no maps link on the protocol turn: ${sent.at(-1)!}`);
  assert.ok(!/Евидентен број 48/iu.test(sent.at(-1)!), `never a card for a different EB: ${sent.at(-1)!}`);
  // FIX LIST item 2: the protocol round is counted PER PROPERTY — the counter
  // is keyed by the Евидентен број it belongs to (EB 50 here), so the next
  // property never inherits this one's round.
  assert.equal(s2.slots.addressProtocolEb, 50, `protocol keyed to the named EB: ${s2.slots.addressProtocolEb}`);
  assert.equal(s2.slots.addressProtocolIndex >= 1, true, `protocol round counted for EB 50: ${s2.slots.addressProtocolIndex}`);

  // Turn 3: correct spelling → the shut-down line, still never a link
  await send('TOCNA ADRESA AKO MOZE');
  assert.ok(!/https:/iu.test(sent.at(-1)!), `no maps link after insistence: ${sent.at(-1)!}`);
  assert.ok(!/Евидентен број 48/iu.test(sent.at(-1)!), `still no card for a different EB: ${sent.at(-1)!}`);
});

test('[16:05] "A 76 KOJA LOKACIJA JA IMA ?" asks 76\'s location — never the availability push', async () => {
  const rows: Property[] = [
    { eb: 50, id: 50, location: 'Центар (населба)', price: 250, service: 'rent', bedrooms: 2, size: '74 м²', address: 'Мирче Оровчанец' },
    { eb: 76, id: 76, location: 'Аеродром', price: 200, service: 'rent', bedrooms: 1, size: '40 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1605-ima';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM STAN VO CENTAR DO 300 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 50');
  await send('ME INTERESIRA STANOT 76');
  assert.equal(sessions.get(chatId)!.slots.propertyId, 76, 'precondition: 76 is the topic');

  // THE BUG: the која-локација-има family missed every detector, fell to the
  // availability lane and answered "Имотот е сè уште во нашата понуда…".
  await send('A 76 KOJA LOKACIJA JA IMA ?');
  const s1 = sessions.get(chatId)!;
  assert.ok(!/сè уште во нашата понуда/iu.test(sent.at(-1)!), `no availability push: ${sent.at(-1)!}`);
  assert.ok(/Аеродром|близина|населба/iu.test(sent.at(-1)!), `76's location answered: ${sent.at(-1)!}`);
  assert.equal(s1.slots.propertyId, 76, `anchor stays 76: ${s1.slots.propertyId}`);
});

test('[16:05–16:06] ME INTERESIRA STANOT 76 inside closing switches the property — never the LLM compensation', async () => {
  const rows: Property[] = [
    { eb: 50, id: 50, location: 'Центар (населба)', price: 250, service: 'rent', bedrooms: 2, size: '74 м²', address: 'Мирче Оровчанец' },
    { eb: 76, id: 76, location: 'Аеродром', price: 200, service: 'rent', bedrooms: 1, size: '40 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1605-switch';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM STAN VO CENTAR DO 300 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 50');
  // Closing state: the client liked the offered property (enthusiasm → closing).
  await send('MI SE SVIGJA');
  assert.equal(sessions.get(chatId)!.state, 'closing', `precondition: closing (got ${sessions.get(chatId)!.state})`);

  // THE BUG: in closing the interest line is not funnel traffic (closing is
  // not in the override state set) — it fell through as STAY and the LLM
  // "compensated" for details it did not have.
  await send('ME INTERESIRA STANOT 76');
  const s1 = sessions.get(chatId)!;
  assert.ok(/Евидентен број 76/iu.test(sent.at(-1)!), `EB 76 card served: ${sent.at(-1)!}`);
  assert.ok(/Аеродром/iu.test(sent.at(-1)!), `card names 76's neighborhood: ${sent.at(-1)!}`);
  assert.ok(!/проверувам понудата/iu.test(sent.at(-1)!), `no LLM compensation line: ${sent.at(-1)!}`);
  assert.equal(s1.slots.propertyId, 76, `76 re-anchors the topic: ${s1.slots.propertyId}`);
  assert.equal(s1.slots.interestedPropertyId, 76, `76 is the interested property: ${s1.slots.interestedPropertyId}`);
  assert.equal(s1.state, 'closing', `closing restarts for 76: ${s1.state}`);
});

test('[16:06] CEKAM USTE serves the bank-backed patience line — never the LLM compensation', async () => {
  const rows: Property[] = [
    { eb: 76, id: 76, location: 'Аеродром', price: 200, service: 'rent', bedrooms: 1, size: '40 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-1606-waiting';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA IZNAJMAM STAN VO AERODROM DO 250 EVRA');
  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 76');
  assert.equal(sessions.get(chatId)!.state, 'property_query', `precondition: property_query (got ${sessions.get(chatId)!.state})`);

  // THE BUG: "CEKAM USTE" carried no detector anchor — it reached the LLM,
  // which invented checking-the-offer + owner-contact activity.
  await send('CEKAM USTE');
  const s1 = sessions.get(chatId)!;
  assert.ok(/сопственикот|достапност/iu.test(sent.at(-1)!), `patience line served: ${sent.at(-1)!}`);
  assert.ok(!/проверувам понудата/iu.test(sent.at(-1)!), `no LLM compensation line: ${sent.at(-1)!}`);
  assert.equal(s1.state, 'property_query', `state untouched: ${s1.state}`);

  // Wait-adjacent wait words ride the same lane.
  await send('CEKAM');
  assert.ok(!/проверувам понудата/iu.test(sent.at(-1)!), `bare CEKAM stays deterministic: ${sent.at(-1)!}`);
});

// ═════════════════════════════════════════════════════════════════════════════
// [21:26] FREEZE CLUSTER — bare more-asks ("DRUGO STO IMAS?") after a
// presentation batch or an exhausted line. The freeze was two defects: (1)
// the re-present leg repeated the exhausted ask instead of widening; (2) the
// second ask fell into the WHERE_IS lane and answered with the discussed
// property's neighborhood ("Имотот се наоѓа во населбата…").
// ═════════════════════════════════════════════════════════════════════════════

test('[21:26] bare "DRUGO STO IMAS?" widens after the exhausted line — never repeats the exhausted ask', async () => {
  const rows: Property[] = [
    { eb: 90, id: 90, location: 'Кисела Вода', price: 75000, service: 'buy', bedrooms: 2, size: '54 м²' },
    { eb: 46, id: 46, location: 'Кисела Вода', price: 72000, service: 'buy', bedrooms: 2, size: '43 м²' },
    { eb: 33, id: 33, location: 'Аеродром', price: 98000, service: 'buy', bedrooms: 2, size: '60 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2126-widen';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM DVOSOBEN STAN DO 120000 EVRA');
  await send('VO KISELA VODA');
  assert.equal(sessions.get(chatId)!.state, 'presentation', `precondition: presentation (got ${sessions.get(chatId)!.state})`);

  // THE BUG: the same bare more-ask repeated the exhausted line forever —
  // no widen, no options, the client saw a freeze. CONTRACT: the first ask
  // after the batch gets the exhausted line WITH the widen ask ("ask him
  // about a different neighbourhood"); the ask AGAIN is the widen ANSWER →
  // city-wide options, never the same exhausted text twice.
  await send('DRUGO STO IMAS?');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), `exhausted + widen ask served: ${sent.at(-1)!}`);

  // The repeat ask widens to the rest of the city (Аеродром 33).
  await send('DRUGO STO IMAS ?');
  assert.ok(/Евидентен број 33/iu.test(sent.at(-1)!), `widened to the rest of the city (Аеродром 33): ${sent.at(-1)!}`);
  assert.ok(!/(?:исцрпив|искористив|прегледав|поминав|погледнав)\p{L}*\s+сите/iu.test(sent.at(-1)!), `no exhausted repeat after the widen: ${sent.at(-1)!}`);

  // City fully drained now: the honest exhausted line again — with the widen
  // ask, never silence, never the identical variant twice in a row.
  await send('DRUGO STO IMAS ?');
  assert.ok(EXHAUSTED_ASK.test(sent.at(-1)!), `honest exhausted + widen ask at the end: ${sent.at(-1)!}`);
});

test('[21:26] bare more-asks never fall into the WHERE_IS lane — no neighborhood nonsense', async () => {
  const rows: Property[] = [
    { eb: 90, id: 90, location: 'Кисела Вода', price: 75000, service: 'buy', bedrooms: 2, size: '54 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2126-standdown';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  // THE BUG: "DRUGO STO IMAS?" matched detectWhereIs's generic каде-family
  // and the old options-followup veto only covered post-batch turns — in
  // discovery the ask got "Можам да Ви ги покажам ориентирите… кажете ми
  // Евидентен број".
  await send('DRUGO STO IMAS?');
  assert.ok(!/ориентирите/iu.test(sent.at(-1)!), `no where-is escape for a bare more-ask: ${sent.at(-1)!}`);
  assert.ok(!/Евидентен број на станот/iu.test(sent.at(-1)!), `no EB-demand escape: ${sent.at(-1)!}`);
  // Funnel-ownership check — wording-agnostic on purpose: the greeting.open
  // pool mixes seed AND learned variants ("купување или изнајмување?" and
  // "би го купиле или сакате да изнајмите?" — both valid funnel asks).
  assert.ok(/купување|купи|изнајмување|изнајми|населб|локаци/iu.test(sent.at(-1)!), `funnel owns the cold more-ask: ${sent.at(-1)!}`);

  // After the exhausted line: still options traffic — the neighborhood of
  // the last-shown property must never surface (the [21:27] nonsense).
  await send('SAKAM DA KUPAM DVOSOBEN STAN DO 120000 EVRA');
  await send('VO KISELA VODA');
  await send('DRUGO STO IMAS ?');
  assert.ok(!/Имотот се наоѓа во населбата/iu.test(sent.at(-1)!), `no neighborhood answer for a more-ask: ${sent.at(-1)!}`);
});

test('[22:15] the SECOND exact ask reaches the day-of-visit protocol — never landmark rotation 2', async () => {
  const rows: Property[] = [
    { eb: 90, id: 90, location: 'Ново Лисице', price: 75000, service: 'buy', bedrooms: 2, size: '54 м²' },
  ];
  const { handler, sessions, sent } = makeHandlerWithRows(rows);
  const chatId = 'lina-2215-protocol';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('SAKAM DA KUPAM DVOSOBEN STAN VO NOVO LISICE DO 80000 EVRA');
  assert.equal(sessions.get(chatId)!.state, 'presentation', `precondition: presentation (got ${sessions.get(chatId)!.state})`);

  // Turn 1: the каде-точно ask gets the honest approximation.
  await send('OVJ VO NOVO LISICE KADE TOCNO SE NAOGJA?');
  assert.ok(/Ново Лисице|близина/iu.test(sent.at(-1)!), `turn 1 approximation served: ${sent.at(-1)!}`);

  // THE BUG: the exact insist ("TOCNATA ULICA I BROJ AKO MOZE?") matched the
  // where-is extension (the 'kazete tochna adresa' stem family) — the EXACT
  // gate deferred and the WHERE_IS lane served landmark rotation 2 instead
  // of the privacy protocol.
  await send('TOCNATA ULICA I BROJ AKO MOZE?');
  assert.ok(!/https:/iu.test(sent.at(-1)!), `no maps link on the exact ask: ${sent.at(-1)!}`);

  // Second exact ask: THE PROTOCOL — day-of-visit wording family, never a
  // second landmark ("Market Zur" class), never a repeated approximation.
  await send('TOCNATA ULICA I BROJ AKO MOZE?');
  assert.ok(/ден(от)? на посетата|два часа|процедура|правил|политик|Агенција|закажан/iu.test(sent.at(-1)!),
    `second exact ask → privacy protocol: ${sent.at(-1)!}`);
  assert.ok(!/близина на/iu.test(sent.at(-1)!), `no landmark rotation on the protocol turn: ${sent.at(-1)!}`);
});

test('[22:50] visit-time: a spoken half-hour refines the day ("VTORNIK" + "PET I POL" = Вторник 17:30, never Недела 05:30)', async () => {
  // The client proposes a vague term ("MOZAM VO VTORNIK POSLE 5") and then
  // refines the hour ("PA NEKA BIDE PET I POL" = 5:30). The classifier used to
  // read only a bare clock and drop the day AND the afternoon context — the
  // owner was asked about НЕДЕЛА 05:30 instead of ВТОРНИК 17:30.
  const { handler, sessions } = makeHandler();
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_chatId, eb, q) => { ownerAsks.push(`${eb}: ${q}`); };
  const chatId = 'vtornik-pet-pol';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');                 // -> visit_scheduling
  let s = await send('MOZAM VO VTORNIK POSLE 5');  // vague clock -> exact-hour re-ask
  assert.equal(s.state, 'visit_scheduling', `vague clock re-asks the exact hour: ${s.state}`);

  s = await send('PA NEKA BIDE PET I POL');        // refine -> owner_checking
  assert.equal(s.state, 'owner_checking');
  assert.ok(ownerAsks.length >= 1, 'the owner was asked');
  const ask = ownerAsks[0];
  assert.ok(/Вторник, \d{2}\.\d{2}\.\d{4} во 17:30/u.test(ask), ask);
  assert.ok(!/05:30/u.test(ask), `never the bare AM clock: ${ask}`);
  assert.ok(!/Недела,/u.test(ask), `never a lost day (Sunday): ${ask}`);
});

test('[22:47] owner-contact hold: "don\'t contact him yet" / "we haven\'t agreed" acknowledges and holds — no documents lecture, no patience line', async () => {
  // The client pumped the brakes mid owner-check: "NE GO KONTAKTIRAJ USTE"
  // (don't contact him yet) read as the "contact me" agreement token and
  // "NE SME SE DOGOVORILE" (we haven't agreed) matched the documents regex's
  // bare "договор" arm — Lina answered with a paperwork lecture / a
  // contradictory "I'm contacting the owner" line.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'hold-owner';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA');
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  let s = await send('UTRE POPLADNE POSLE 6');
  assert.equal(s.state, 'owner_checking', `precondition: owner_checking (got ${s.state})`);
  // let the owner-relay ack settle so later sends don't collide with it
  await new Promise(r => setTimeout(r, 30));

  s = await send('NE GO KONTAKTIRAJ USTE');
  let reply = sent.at(-1)!;
  assert.ok(/нема да го контактирам|не .*контактирам|додека не се договориме/iu.test(reply), `hold acknowledged: ${reply}`);
  assert.ok(!/(лична карта|пасош|документ|преддоговор)/iu.test(reply), `never a documents lecture: ${reply}`);
  assert.ok(!/(комуницирам|известам штом)/iu.test(reply), `never the contradictory patience line: ${reply}`);
  assert.equal(s.state, 'visit_scheduling', 'the owner check steps back');

  s = await send('NE SME SE DOGOVORILE');
  reply = sent.at(-1)!;
  assert.ok(/нема да го контактирам|додека не се договориме/iu.test(reply), `hold acknowledged: ${reply}`);
  assert.ok(!/(лична карта|пасош|документ|преддоговор)/iu.test(reply), `never the documents lecture: ${reply}`);
});

test('[22:44] nearby ask with the BLIXINA typo reaches the landmark rotation, never the availability ack', async () => {
  // "STO USTE IMA VO BLIXINA NA STANOT" — the x-for-х typo killed every
  // близина regex; the availability slots grammar read "што усте има" as
  // "го имате уште" and the closing funnel answered about AVAILABILITY.
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'blixina';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  let s = await send('STO USTE IMA VO BLIXINA NA STANOT');
  const reply = sent.at(-1)!;
  assert.ok(!/(достап|контактирам со сопственикот|потврдим)/iu.test(reply), `never the availability ack: ${reply}`);
  assert.ok(/близина на|населб|мин пеш|Аеродром/iu.test(reply), `a location answer instead: ${reply}`);
  assert.equal(s.state, 'property_query', `stays in the property funnel (got ${s.state})`);
});

test('[19:29→19:35] capture: the client counters inside time_confirm — the owner is re-asked, the visit never locks in on a stale term', async () => {
  // THE FIELD: owner counters «Четврток во 7(пол)", the client answers
  // "mozam vo cetvrtok ama porano malce vo 5". The negotiation is OPEN — the
  // old FSM had no row for it: the state froze in time_confirm, the reply fell
  // to the LLM detour ("Дали да Ве известам штом ќе добијам потврда од него?"),
  // and the client's "да обавезно" confirmed the owner's STALE 19:30/19:00 as
  // Договорена while the negotiated 17:00 never reached the owner.
  const { handler, sessions, sent } = makeHandler();
  const ownerAsks: string[] = [];
  handler.onOwnerAsk = (_chatId: string, _eb: number, q: string) => { ownerAsks.push(q); };
  const chatId = 'repro1931';
  const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

  await send('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
  await send('DALI E SEUSTE DOSTAPEN ?');
  await send('DA'); // confirm owner contact
  await send('DA, SE SOGLASUVAM');
  await send('ZORAN 078/914 196');
  let s = await send('VTORNIK VO 18:00');
  assert.equal(s.state, 'owner_checking');

  // [19:29] the owner cannot do the proposed term and counters Thursday 7:30.
  handler.ownerAnswer(chatId, 78, { status: 'counter', ownerTime: 'Cetvrtok vo 7ipol ?' });
  await new Promise(r => setTimeout(r, 50)); // let the enqueued verdict land
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'time_confirm');

  // [19:31] THE CAPTURE: the client counters with a NEW concrete term —
  // owner_checking, the owner re-asked with the canonical 24h term.
  s = await send('mozam vo cetvrtok ama porano malce vo 5');
  assert.equal(s.state, 'owner_checking', `the counter re-opens the negotiation: ${s.state}`);
  assert.ok(!sent.some(m => m.includes('Договорена посета')), 'no premature arranged broadcast');
  const ask = ownerAsks[ownerAsks.length - 1];
  assert.match(ask, /Четврток, \d{2}\.\d{2}\.\d{4} во 17:00/u, `the owner re-asked with the new term: ${ask}`);

  // [19:35] "да обавезно" while the owner check is still open: the visit must
  // NOT lock in on the stale owner counter — Lina waits for the owner's word.
  s = await send('da obavezno');
  assert.equal(s.state, 'owner_checking', `a yes before the owner's answer waits: ${s.state}`);
  assert.ok(!sent.some(m => m.includes('Договорена посета')), 'the stale term never got confirmed');

  // The owner accepts the negotiated term → confirmed at 17:00, never 19:00.
  // CONSENT MUST NAME ITS OBJECT (the [23:41] rule at the verdict level): a
  // bare `ok` is now the AVAILABILITY lane (confirm, keep asking for the term)
  // and books nothing, because an `ok` with no term is ambiguous. The owner is
  // agreeing to the term Lina re-asked, so the verdict echoes THAT term — the
  // expectation moved to the contract, the funnel behaviour did not.
  handler.ownerAnswer(chatId, 78, { status: 'ok', ownerTime: sessions.get(chatId)!.slots.visitTime! });
  await new Promise(r => setTimeout(r, 60));
  s = sessions.get(chatId)!;
  assert.equal(s.state, 'pending');
  const confirmed = [...sent].reverse().find(m => m.includes('Договорена посета'))!;
  assert.match(confirmed, /во 17:00/u, `confirmed at the negotiated term: ${confirmed}`);
  assert.ok(!confirmed.includes('во 19:00'), `the stale counter never became the booking: ${confirmed}`);
});

test('insult protocol: [11:57] «MA IDI U PICKU MATER» is a hard curse — strike 1, funnel untouched', async () => {
  const { handler, sessions, sent } = makeHandler();
  const chatId = 'viber-picku-mater';
  const send = async (m: string) => { await handler.handle('viber', chatId, m); return sessions.get(chatId)!; };

  // The client was mid-funnel and answered the fee disclosure with the hardest
  // curse in the language. It reached the funnel because the picka family had
  // no ACCUSATIVE («u picku») and the mother word had no severity-3 row at all,
  // so the turn was answered with the neighborhood-exhaustion line.
  let s = await send('mi treba stan pod kirija');
  assert.equal(s.state, 'discovery');
  s = await send('MA IDI U PICKU MATER');
  assert.equal(s.strikes, 1, 'the mother curse is an offense');
  assert.equal(s.state, 'discovery', 'the funnel does not advance on a curse');
  const reply = sent.at(-1)!;
  assert.ok(/професионалн|Господине|ве молам/i.test(reply), reply);
  assert.ok(!/Евидентен број|населба|недвижност|опции/i.test(reply),
    `never funnel copy in place of the rebuff: ${reply}`);

  // The rest of the family fires the same way — the accusative forms and the
  // elided-object spelling included (each is its own listed phrase).
  for (const curse of ['u picku materinu', 'jebem ti majku', 'ИДИ У ПИЧКУ МАТЕР']) {
    const alt = 'viber-curse-' + curse.length;
    const sendAlt = async (m: string) => { await handler.handle('viber', alt, m); return sessions.get(alt)!; };
    const a = await sendAlt(curse);
    assert.equal(a.strikes, 1, `${curse} must strike`);
  }
});
