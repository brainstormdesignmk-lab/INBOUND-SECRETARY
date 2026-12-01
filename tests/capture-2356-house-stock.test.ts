// THE [23:55–23:56] TUI CAPTURE — a house search in Бутел, from the intake to
// the question it could not answer:
//
//   [23:54] МИ ТРЕБА КУЌА ВО БУТЕЛ
//   [23:54] ЛИНА: Кажете ми, дали планирате да купите куќа или би сакале да изнајмите?
//   [23:54] БИ КУПИЛ
//   [23:54] ЛИНА: 1. … колку спални соби …? 2. … цена …?
//   [23:55] НЕБИТНИ СЕ СПАЛНИТЕ / ЦЕНА ДО 150 000
//   [23:55] ЛИНА: Колку спални соби Ви се потребни во куќата…?          ← defect 1
//   [23:56] НАЈМАЛЦЕ ЦВЕ
//   [23:56] ЛИНА: Моментално во системот нема куќи со две спални до 150.000 …
//   [23:56] КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ ?
//   [23:56] ЛИНА: Не, тоа е на 2,1 километри од Бутел, а недвижноста е во
//                  Визбегово. Точната адреса се открива на денот на посетата.  ← defect 2
//
// DEFECT 1 — the waiver cleared itself. «НЕБИТНИ СЕ СПАЛНИТЕ» armed
// slots.sizeWaived in applySlots; the drained-area release block then ran, saw
// `es.sizeWaived` among its "fresh criteria", and set sizeWaived = undefined in
// the same turn. The re-search DID run waived (the batch was found), but the
// funnel's own ask no longer knew that, so it asked for the rooms the client had
// just released — §4c's "a released criterion is an ANSWER".
//
// DEFECT 2 — the stock question was answered as a place confirm. The area was
// drained, so the stock-absence lane stood down on its `!areaExhausted` gate;
// the trailing «?» then reached POI-CONFIRM, which measured the distance from
// Бутел to the flat on the table and recited the address-on-visit-day refusal
// to a client asking what houses are in stock there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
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
import { OfflineMapStore } from '../src/geo/offlineMap';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

/** The two houses the feed had for this client — both in Визбегово, ~2 km from
 *  Бутел, which is why the flat on the table was NOT in the area he asked
 *  about. No house in Бутел under 150.000 € exists. */
const ROWS: Property[] = [
  {
    eb: 55, id: 55, uuid: 'eb55-capture', location: 'Визбегово',
    address: 'ВИЗБЕГОВО 55', price: 149000, bedrooms: 3, house: true,
    service: 'buy', lat: 42.0260, lon: 21.4350, geo_source: 'stored',
  } as Property,
  {
    eb: 44, id: 44, uuid: 'eb44-capture', location: 'Визбегово',
    address: 'ВИЗБЕГОВО 44', price: 145000, bedrooms: 3, house: true,
    service: 'buy', lat: 42.0270, lon: 21.4370, geo_source: 'stored',
  } as Property,
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

const cfg = loadConfig();
let offlineMap: OfflineMapStore | undefined;
function map(): OfflineMapStore {
  // The REAL map: the capture's wrong answer measured the distance from Бутел,
  // so the regression only means something against the map that knows the name.
  if (!offlineMap) offlineMap = new OfflineMapStore(cfg.skopjePoisDb);
  return offlineMap;
}

function makeHandler(rows: Property[] = ROWS) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const sent: string[] = [];
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c, text) => { sent.push(text); } });
  const props = new FakeProps(rows);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false, offlineMap: map() }),
  });
  return { handler, sessions, sent, db };
}

// ── 1. the waiver survives its own turn ─────────────────────────────────────

test('[23:55] a size waiver on a drained area is not cleared by the release block', async () => {
  const { handler, sessions, sent, db } = makeHandler();
  const chatId = 'capture-2355-waiver';
  sessions.set(freshSession('test', chatId));

  // The capture's own intake, verbatim — the LLM is down, so this is the
  // deterministic funnel.
  await handler.handle('test', chatId, 'МИ ТРЕБА КУЌА ВО БУТЕЛ');
  await handler.handle('test', chatId, 'БИ КУПИЛ');
  sent.length = 0;
  await handler.handle('test', chatId, 'НЕБИТНИ СЕ СПАЛНИТЕ\nЦЕНА ДО 150 000');

  const answer = sent[sent.length - 1] ?? '';
  const after = sessions.get(chatId)!;

  // THE RELEASE IS RECORDED — the search ran waived, so the notebook must say so
  // (this is the assertion that fails when the release block clears it).
  assert.equal(after.slots.sizeWaived, true, `the waiver must survive its turn: ${JSON.stringify(after.slots)}`);
  assert.equal(after.slots.bedrooms, undefined, 'the released count stays empty');
  assert.equal(after.slots.budget, '150000', 'the money he gave in the same breath is banked');

  // …AND IT IS NOT ASKED AGAIN (the defect: «Колку спални соби…?»).
  assert.doesNotMatch(answer, /колку спални/iu, `never the question he just released: ${answer}`);
  // The turn is answered with what the criteria can actually offer in Бутел.
  assert.match(answer, /Бутел/u, `the area he named is answered: ${answer}`);
  db.close();
});

// ── 2. a stock ask is not a place confirm ───────────────────────────────────

test('[23:56] «КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ ?» is answered as a stock question, never a place correction', async () => {
  const { handler, sessions, sent, db } = makeHandler();
  const chatId = 'capture-2356-stock';

  // The session exactly as the capture left it: the Бутел search is drained,
  // the two Визбегово houses were served and EB 44 is the one on the table.
  const s = freshSession('test', chatId);
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.house = true;
  s.slots.budget = '150000';
  s.slots.location = 'Бутел';
  s.slots.bedrooms = 3;
  s.slots.areaExhausted = true;
  s.slots.presentedIds = [55, 44];
  s.slots.interestedPropertyId = 44;
  sessions.set(s);
  sent.length = 0;

  await handler.handle('test', chatId, 'КАКВИ КУЌИ ИМАТЕ ВО БУТЕЛ ?');

  const answer = sent[sent.length - 1] ?? '';
  const after = sessions.get(chatId)!;
  const lanes = after.lastTurn?.lanes ?? [];

  // The copy the capture produced — a distance to a landmark nobody asked
  // about and the exact-address refusal — is gone.
  assert.doesNotMatch(answer, /километри од|метри од/iu, `never a landmark distance: ${answer}`);
  assert.doesNotMatch(answer, /Точната адреса се открива/u, `never the address protocol: ${answer}`);
  assert.doesNotMatch(answer, /Не, тоа е/iu, `never the place correction: ${answer}`);

  // The STOCK lane owns it, and the stock answer speaks about the houses in the
  // area he named.
  assert.ok(lanes.includes('STOCK_ABSENCE_ASK'), `the stock lane must own the turn: ${JSON.stringify(lanes)}`);
  assert.ok(!lanes.includes('POI_CONFIRM'), `never the place-confirm lane: ${JSON.stringify(lanes)}`);
  assert.match(answer, /Бутел/u, `the area he named is answered: ${answer}`);
  assert.match(answer, /куќ/iu, `the category he named is answered: ${answer}`);

  // …AND THE CONTEXT IS NOT REWRITTEN: the place-confirm lane stamped the flat's
  // own area onto the slots, so the next search silently left the area the
  // client had chosen.
  assert.equal(after.slots.location, 'Бутел', 'the area the client named stays the area');
  db.close();
});
