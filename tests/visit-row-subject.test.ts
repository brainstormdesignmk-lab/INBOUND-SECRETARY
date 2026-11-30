// THE BOOKINGS ROW CARRIES THE FLAT THAT WAS CONFIRMED (the 2026-11-30 queue
// item E).
//
// The operator's visits pane listed ЕБ 76 and 58 — flats that were only EVER in
// a presented batch — instead of the visits that were actually arranged.
//
// WHY: `finalizeAppointment` read its `propertyId` out of the SLOTS
// (`interestedPropertyId ?? propertyId`) while `confirmVisit` had been handed
// the `eb` whose owner said yes. On a route `advanceChain` writes the stop it
// asked FIRST into `interestedPropertyId`, and a presentation leaves the last
// card there, so the appointment was stored against a flat nobody had agreed to
// visit — and the pane, which renders appointment rows, showed exactly that.
//
// The contract: the row's flat is the CONFIRMED one, whatever the slots hold.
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
import { bookingsPaneModel } from '../src/tui/bookings';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = [
  { eb: 76, id: 76, location: 'Центар', price: 95_000, bedrooms: 2, sqm: 60, service: 'buy' },
  { eb: 58, id: 58, location: 'Центар', price: 88_000, bedrooms: 2, sqm: 58, service: 'buy' },
];

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const sent: string[] = [];
  const channels = new ChannelRegistry();
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const props = new FakeProps(ROWS);
  const appointments = new AppointmentStore(db);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, props),
    responder: new Responder(new FailingLlm(), cfg),
    properties: props,
    appointments, escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  return { handler, sessions, sent, appointments, db };
}

test('[E] the appointment row names the CONFIRMED flat, not the batch card in the slots', async () => {
  const { handler, sessions, appointments, db } = makeHandler();
  const chatId = 'row-subject';
  const s = freshSession('test', chatId);
  s.state = 'visit_scheduling';
  s.slots.service = 'buy';
  s.slots.name = 'Марко Марковски';
  s.slots.phone = '070123456';
  // The BATCH left EB 76 on the table (a presented card, never chosen), and the
  // visit that was actually agreed is for EB 58.
  s.slots.presentedIds = [76, 58];
  s.slots.interestedPropertyId = 76;
  s.slots.propertyId = 76;
  s.slots.visitTime = 'утре во 18:00';
  sessions.set(s);

  await (handler as unknown as {
    confirmVisit(session: typeof s, eb: number, time: string): Promise<void>;
  }).confirmVisit(sessions.get(chatId)!, 58, 'утре во 18:00');

  const rows = appointments.listAll();
  assert.equal(rows.length, 1, `one booking was arranged: ${JSON.stringify(rows)}`);
  assert.equal(rows[0]!.propertyId, 58,
    `the row must carry the confirmed flat (58), got ${rows[0]!.propertyId}`);

  // …and the operator's pane says that flat, which is the artifact the bug was
  // reported against.
  const pane = bookingsPaneModel(rows, Date.now());
  assert.ok(pane.lines.some(l => l.includes('ЕБ 58')), JSON.stringify(pane.lines));
  assert.ok(!pane.lines.some(l => l.includes('ЕБ 76')),
    `a presented card is not a visit: ${JSON.stringify(pane.lines)}`);

  db.close();
});
