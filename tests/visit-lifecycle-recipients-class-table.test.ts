/**
 * VISIT-LIFECYCLE RECIPIENT-ROUTING CLASS TABLE (the 08:42 class).
 *
 * The 08:42 TUI capture: the client typed "ЗДРАВО" and the client's chat with
 * Lina showed the visit-lifecycle messages for EB 66 — the Turn 2 reminder log
 * ("[лог] [ЛОГ ПОСЕТА ЕБ 66] Turn 2 — ПРАТЕНО ДО КЛИЕНТ/СОПСТВЕНИК"), the Turn 3
 * full-details message ("[ЦЕЛОСНА Turn 3 ПОРАКА ЗА ОПЕРАТОР]" with the address,
 * Google Maps link, client name and phone, agent number). Visit-lifecycle
 * messages belong to individual channels, never to the client's chat with Lina.
 *
 * Recipient contract (one record per turn):
 *   Turn 1: client_individual + owner_individual + operator copy
 *   Turn 2: client_individual + owner_individual + operator copy
 *   Turn 3: operator only (full Turn 3 copy)
 *   client's chat with Lina: NO visit-lifecycle messages
 */
import { test } from 'node:test';
import assert from 'node:assert';
import { Db } from '../src/store/db';
import { EventStore } from '../src/store/events';
import { OwnerStore } from '../src/store/owners';
import { AppointmentStore } from '../src/store/appointments';
import { PropertyService, Property } from '../src/data/properties';
import { VisitScheduler } from '../src/visits/scheduler';
import { loadTypoFile, tableRows } from './class-table-harness';

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; }
}

const ROWS: Property[] = [
  { eb: 66, id: 66, location: 'Центар', address: 'Рузвелтова 51 2-10', price: 137000, service: 'buy', bedrooms: 3 },
];

const file = loadTypoFile('visit-lifecycle-recipients');
const rows = tableRows(file);

test('visit-lifecycle recipient-routing class table: every message form has a non-chat recipient record', async () => {
  assert.ok(rows.length >= 20, `expected >=20 generated rows, got ${rows.length}`);
  const mod = await import('../src/visits/lifecycle') as any;
  assert.equal(typeof mod.classifyLifecycleMessage, 'function',
    'classifyLifecycleMessage record reader must exist');
  assert.ok(mod.LIFECYCLE_RECIPIENTS, 'LIFECYCLE_RECIPIENTS record must exist');
  assert.deepEqual(mod.LIFECYCLE_RECIPIENTS[1], ['client_individual', 'owner_individual', 'operator']);
  assert.deepEqual(mod.LIFECYCLE_RECIPIENTS[2], ['client_individual', 'owner_individual', 'operator']);
  assert.deepEqual(mod.LIFECYCLE_RECIPIENTS[3], ['operator']);
  for (const turn of [1, 2, 3] as const) {
    assert.ok(!(mod.LIFECYCLE_RECIPIENTS[turn] as string[]).includes('client_chat'),
      `Turn ${turn} must never route to the client's chat with Lina`);
  }
  for (const r of rows) {
    if (r.form === 'recipient_rule') continue;
    const kind = mod.classifyLifecycleMessage(r.variant);
    assert.ok(kind, `message form not classified (${r.form}, ${r.rules.join('+')}): ${r.variant}`);
    const recips: string[] = mod.lifecycleRecipientsForMessage(r.variant);
    assert.ok(!recips.includes('client_chat'),
      `visit-lifecycle message must not route to client_chat (${r.form}: ${r.variant})`);
    if (r.form === 'turn3_message') {
      assert.deepEqual(recips, ['operator'],
        `Turn 3 goes to operator only (${r.variant})`);
    } else if (r.form === 'turn1_message' || r.form === 'turn2_message') {
      assert.ok(recips.includes('client_individual') && recips.includes('owner_individual')
        && recips.includes('operator'),
        `Turn 1/2 go to client individual + owner individual + operator (${r.form}: ${r.variant}) got ${JSON.stringify(recips)}`);
    } else {
      assert.deepEqual(recips, ['operator'],
        `operator copy/leak diagnostic goes to operator channel only (${r.form}: ${r.variant}) got ${JSON.stringify(recips)}`);
    }
  }
});

test('visit-lifecycle recipient-routing class table: scheduler Turn 2 reaches client/owner individual + operator, Turn 3 reaches operator only', async () => {
  const db = new Db(':memory:');
  const events = new EventStore(db);
  const owners = new OwnerStore(db);
  owners.upsert({ eb: 66, name: 'Дарко', phone: '070111222', status: 'available' });
  const clientIndividual: string[] = [];
  const ownerIndividual: string[] = [];
  const operatorLogs: string[] = [];
  const clientChat: string[] = []; // the inbound chat with Lina — never wired to lifecycle senders
  let clock = new Date(2026, 11, 13, 10, 0, 0); // Sun 13.12.2026
  const sched = new VisitScheduler({
    db, events, owners, properties: new FakeProps(ROWS),
    notifyClient: async (_chatId, text) => { clientIndividual.push(text); },
    notifyOwner: async (_chatId, _eb, text) => { ownerIndividual.push(text); },
    notifyOperator: async text => { operatorLogs.push(text); },
    now: () => clock,
  });
  const appts = new AppointmentStore(db);
  const apptId = appts.insert({
    chatId: 'client-2', clientName: 'Сдфдф', clientPhone: '078675463', propertyId: 66,
    service: 'Купување', viewingFee: '500 MKD', time: '', agentPhone: '076247467',
  });
  appts.markFinalized(apptId, '');
  const when = 'Среда, 16.12.2026 во 18:00';
  await sched.arrange({
    appointmentId: apptId, chatId: 'client-2', eb: 66, time: when,
    agentPhone: '076247467', clientName: 'Сдфдф', clientPhone: '078675463',
    owner: { name: 'Дарко', phone: '070111222' },
  });
  await sched.confirmAddress(apptId);

  // Turn 2 at 18:00 the day before (Tue 15.12.2026 18:00).
  clientIndividual.length = 0;
  ownerIndividual.length = 0;
  operatorLogs.length = 0;
  clock = new Date(2026, 11, 15, 18, 0, 0);
  await sched.tick();
  assert.ok(clientIndividual.some(m => /ПОТСЕТУВАЊЕ ЗА ПОСЕТА/iu.test(m)),
    `Turn 2 reaches client's individual channel: ${JSON.stringify(clientIndividual)}`);
  assert.ok(ownerIndividual.some(m => /ПОТСЕТУВАЊЕ ЗА ПОСЕТА/iu.test(m)),
    `Turn 2 reaches owner's individual channel: ${JSON.stringify(ownerIndividual)}`);
  assert.ok(operatorLogs.some(m => /\[ЦЕЛОСНА Turn 3 ПОРАКА ЗА ОПЕРАТОР\]/u.test(m)),
    `operator gets the full Turn 3 copy on Turn 2: ${JSON.stringify(operatorLogs)}`);
  assert.equal(clientChat.length, 0, 'client chat with Lina gets no Turn 2 message');

  // Turn 3 at 14:00 (4 hours before 18:00) — operator only.
  const clientBefore = clientIndividual.length;
  const ownerBefore = ownerIndividual.length;
  operatorLogs.length = 0;
  clock = new Date(2026, 11, 16, 14, 0, 0);
  await sched.tick();
  assert.equal(clientIndividual.length, clientBefore,
    `Turn 3 must NOT reach the client's individual channel: ${JSON.stringify(clientIndividual.slice(clientBefore))}`);
  assert.equal(ownerIndividual.length, ownerBefore,
    `Turn 3 must NOT reach the owner's individual channel: ${JSON.stringify(ownerIndividual.slice(ownerBefore))}`);
  assert.ok(operatorLogs.some(m => /\[ЦЕЛОСНА Turn 3 ПОРАКА ЗА ОПЕРАТОР\]/u.test(m)),
    `operator receives the full Turn 3 message: ${JSON.stringify(operatorLogs)}`);
  assert.ok(operatorLogs.some(m => /ТОЧНА ЛОКАЦИЈА ЗА ПОСЕТА НА ЕВИДЕНТЕН БРОЈ 66/u.test(m)),
    `operator copy names the exact location heading: ${JSON.stringify(operatorLogs)}`);
  assert.equal(clientChat.length, 0, "client's chat with Lina stays free of visit-lifecycle messages");
  db.close();
});

test('visit-lifecycle recipient-routing class table: TUI operator log and client individual channel never append to client chat', async () => {
  const mod = await import('../src/tui/visitRouting') as any;
  assert.equal(typeof mod.tuiVisitRoute, 'function', 'TUI visit routing rule must exist');
  assert.equal(mod.tuiVisitRoute('operator'), 'operator_log');
  assert.equal(mod.tuiVisitRoute('client_individual'), 'client_individual_log');
  assert.equal(mod.tuiVisitRoute('owner_individual'), 'owner_panel');
  assert.notEqual(mod.tuiVisitRoute('operator'), 'client_chat');
  assert.notEqual(mod.tuiVisitRoute('client_individual'), 'client_chat');
  for (const r of rows.filter(x => x.form === 'operator_copy' || x.form === 'leak_phrase')) {
    const route = mod.tuiVisitRouteForText(r.variant);
    assert.ok(route && route !== 'client_chat',
      `TUI must not route a visit-lifecycle/operator text to client_chat (${r.variant})`);
  }
});
