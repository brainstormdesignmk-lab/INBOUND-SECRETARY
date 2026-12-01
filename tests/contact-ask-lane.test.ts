// THE CONTACT ASK IS A LANE — AND «DOGOVORI» IS NOT A DOCUMENTS QUESTION.
//
// Both defects were found by the full gate after the [23:55–04:06] capture, and
// both are the same disease: a serve (or a detector) with no name.
//
// 1. In `closing`, ANY agreement opens contact collection (the classifier's
//    deterministic FEE_AGREED), and the responder then serves the name+phone ask
//    deterministically. That turn logged NO route lane at all, so the mirror's
//    closing fallback (FEE_ASK) contradicted every one of them:
//      «STAPI VO KONTAKT I INFORMIRAJ ME»      (a contact request = consent)
//      «DA» / «DOBRO»                           (a bare yes before the disclosure)
//      «DOBRO AJDE DA NE ZAMARAM . DOGOVORI MI KE PLATAM 500»  (the fee command)
//      «DOGOVORI KE PLATAM 500»                 (the commitment alone)
//    The money arbiter had also filed the last two as `unknown.fee.command`
//    residue: consent is not a money failure.
//
// 2. `DOGOVORI` is the imperative of «договори» (arrange), and the documents
//    noun arm matched it: the commitment «DOGOVORI KE PLATAM 500» was answered
//    with the paperwork checklist. A documents question that IS a noun is the
//    singular/definite «договор/договорот», the definite plural «договорите», or
//    a determiner frame («какви договори»); everything else on that stem is the
//    arrange verb this repo already vetoes for «договори ми».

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
import { detectDocumentsAsk } from '../src/llm/deterministic';
import { resolveIntent } from '../src/handlers/router';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = [
  {
    eb: 66, id: 66, uuid: 'eb66-contact', location: 'Водно',
    address: 'ВОДНО 66', price: 145000, bedrooms: 3,
    service: 'buy', lat: 41.9900, lon: 21.4000, geo_source: 'stored',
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
  if (!offlineMap) offlineMap = new OfflineMapStore(cfg.skopjePoisDb);
  return offlineMap;
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const sent: string[] = [];
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps(ROWS);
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

/** A closing session with one flat on the table — the state the capture's
 *  client was in when he answered the fee question. */
function closingSession(chatId: string, feeDisclosed: boolean) {
  const s = freshSession('test', chatId);
  s.state = 'closing';
  s.slots.service = 'buy';
  s.slots.propertyId = 66;
  s.slots.interestedPropertyId = 66;
  s.slots.presentedIds = [66];
  s.slots.currentBatch = [66];
  s.slots.feeDisclosed = feeDisclosed;
  return s;
}

// ── 1. the closing agreement opens contact collection, TAGGED ───────────────

test('a closing agreement is served as CONTACT_ASK, and the mirror predicts it', async () => {
  const cases: Array<{ text: string; feeDisclosed: boolean }> = [
    { text: 'STAPI VO KONTAKT I INFORMIRAJ ME', feeDisclosed: false },
    { text: 'DA', feeDisclosed: false },
    { text: 'DOBRO', feeDisclosed: false },
    { text: 'DOBRO AJDE DA NE ZAMARAM . DOGOVORI MI KE PLATAM 500', feeDisclosed: true },
    { text: 'DOGOVORI KE PLATAM 500', feeDisclosed: true },
  ];
  for (const { text, feeDisclosed } of cases) {
    const { handler, sessions, sent, db } = makeHandler();
    const chatId = `contact-ask-${text.slice(0, 12).replace(/\s/gu, '-')}`;
    sessions.set(closingSession(chatId, feeDisclosed));
    sent.length = 0;
    await handler.handle('test', chatId, text);

    const answer = sent[sent.length - 1] ?? '';
    const after = sessions.get(chatId)!;
    const lanes = after.lastTurn?.lanes ?? [];

    // The funnel opened contact collection and asked for the contact.
    assert.equal(after.state, 'contact_collection', `${text}: the agreement opens contact collection`);
    assert.equal(after.slots.viewingFeeAgreed, true, `${text}: the fee is agreed`);
    assert.match(answer, /име|телефон/iu, `${text}: the contact ask is served: ${answer}`);

    // THE LANE IS NAMED (this is the assertion that fails before the fix: the
    // serve logged nothing and the mirror's closing fallback said FEE_ASK).
    assert.ok(lanes.includes('CONTACT_ASK'), `${text}: the serve must log CONTACT_ASK, got ${JSON.stringify(lanes)}`);
    assert.ok(!lanes.includes('FEE_ASK'), `${text}: never the disclosure on an agreement turn`);

    // …and the mirror agrees with the serve on the state the turn ENTERED.
    assert.equal(resolveIntent(text, 'closing', {
      propertyId: 66, interestedPropertyId: 66, presentedIds: [66], currentBatch: [66],
      service: 'buy', feeDisclosed,
    } as never), 'CONTACT_ASK', `${text}: the mirror must predict the lane`);
    db.close();
  }
});

test('a consent + visit command never gets the documents lecture', async () => {
  const { handler, sessions, sent, db } = makeHandler();
  const chatId = 'contact-ask-documents';
  sessions.set(closingSession(chatId, true));
  sent.length = 0;
  await handler.handle('test', chatId, 'DOGOVORI KE PLATAM 500');

  const answer = sent[sent.length - 1] ?? '';
  const lanes = sessions.get(chatId)!.lastTurn?.lanes ?? [];
  assert.doesNotMatch(answer, /документ/iu, `a commitment is not paperwork: ${answer}`);
  assert.ok(!lanes.includes('DOCUMENTS_ASK'), `never the documents lane: ${JSON.stringify(lanes)}`);
  assert.ok(lanes.includes('CONTACT_ASK'), `the contact ask owns it: ${JSON.stringify(lanes)}`);
  db.close();
});

// ── 2. the documents lane still owns a REAL documents question ──────────────

test('a documents question in contact collection keeps DOCUMENTS_ASK', async () => {
  const { handler, sessions, sent, db } = makeHandler();
  const chatId = 'contact-ask-real-documents';
  const s = closingSession(chatId, true);
  s.state = 'contact_collection';
  sessions.set(s);
  sent.length = 0;
  await handler.handle('test', chatId, 'sto dokumenti se potrebni?');

  const lanes = sessions.get(chatId)!.lastTurn?.lanes ?? [];
  const answer = sent[sent.length - 1] ?? '';
  assert.ok(lanes.includes('DOCUMENTS_ASK'), `the paperwork lane owns it: ${JSON.stringify(lanes)}`);
  // CONTRACT-LEVEL: the documents pool rotates, and its variants name the
  // paperwork itself («лична карта», «пасош», «преддоговор», «потврда») without
  // always using the word «документ». Pinning one wording made this a false
  // failure; what the test is for is that the paperwork answer served, not a
  // contact re-ask.
  assert.match(answer, /лична карта|пасош|преддоговор|потврда|документ/iu,
    `the documents answer is served: ${answer}`);
  // The mirror carries the executor's own state list for the lane.
  assert.equal(resolveIntent('sto dokumenti se potrebni?', 'contact_collection'), 'DOCUMENTS_ASK');
  db.close();
});

// ── 3. the lexicon collision itself ────────────────────────────────────────

test('«договори» (arrange) is not the documents noun', () => {
  // the arrange verb, in every shape the commitment takes
  assert.equal(detectDocumentsAsk('DOGOVORI'), false, 'the bare imperative is not paperwork');
  assert.equal(detectDocumentsAsk('DOGOVORI KE PLATAM 500'), false);
  assert.equal(detectDocumentsAsk('DOGOVORI MI KE PLATAM 500'), false);
  assert.equal(detectDocumentsAsk('договори за посета'), false);
  // the noun family keeps firing
  assert.equal(detectDocumentsAsk('договорот кога се потпишува?'), true);
  assert.equal(detectDocumentsAsk('договорите кога ги потпишуваме'), true);
  assert.equal(detectDocumentsAsk('kakvi dogovori treba da potpisam'), true);
  assert.equal(detectDocumentsAsk('кои документи ми требаат'), true);
  // …and the agreement verbs stay out (the pre-existing pin, unchanged)
  assert.equal(detectDocumentsAsk('NE SME SE DOGOVORILE'), false);
});
