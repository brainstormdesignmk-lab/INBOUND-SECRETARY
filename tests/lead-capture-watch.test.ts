/**
 * CLIENT CAPTURE + WATCH (operator brief 2026-12-22).
 *
 * The live flow:
 *   «ПЛАЦ САКАМ ДА КУПАМ ВО ЦЕНТАР» / price / area → no-match offer
 *   → «МОЖЕ» (accepts «забележам критериуми и да Ве известам»)
 *   → name + phone → lead_watches row + queued.
 *
 * When a matching property appears, the client gets EXACTLY the three
 * operator lines + the public link, once per property:
 *   NESTO STO MOZEBI KE ODGOVARA NA VASITE BARANJA
 *   NOVA NEDVIZNOST VO SKLAD NA VASITE KRITERIUMI
 *   RAZGLEDAJTE, MOZEBI KE VI SE DOPADNE .
 *   https://www.metropolis-realestate.de5.net/property/<uuid>
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler } from './class-table-harness';
import { BATCH_ROWS } from './class-tables/batch-2026-12-22-fixture';
import {
  LEAD_MATCH_LINES, leadInputFromSlots, leadMatchMessage, leadPropertyLink,
  runLeadWatchPass, watchMatchesProperty,
} from '../src/leads/leadWatch';
import { customerLeadPayload } from '../src/leads/leadWatch';
import { LeadWatchStore } from '../src/store/leadWatches';

test('client capture: accepting the criteria offer with name + phone records the lead and criteria', async () => {
  const h = makeClassHandler('ct-lead', []);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { replies, s } = await h.runSeq(() => {}, [
      'ПЛАЦ САКАМ ДА КУПАМ ВО ЦЕНТАР',
      'ДО 500000',
      '450 м²',
      'МОЖЕ',
      'ИВАН ПЕТРОВ 070123456',
      'ДА',
    ]);
    assert.match(replies[2] ?? '', /забележам Вашите критериуми/iu, `offer is made: ${replies[2]?.slice(0, 200)}`);
    assert.match(replies[3] ?? '', /име и презиме|телефон/iu, `contact ask after acceptance: ${replies[3]?.slice(0, 200)}`);
    assert.equal(s.state, 'queued', `queued after contact: ${s.state}`);
    const row = h.db.db.prepare('SELECT * FROM lead_watches WHERE chat_id = ?').get(s.chatId) as {
      name: string; phone: string; service: string; property_type: string;
      neighborhoods: string; min_area: number | null; max_price: number | null;
      criteria: string; sync_status: string;
    } | undefined;
    assert.ok(row, 'lead_watches row exists');
    assert.equal(row!.name, 'Иван Петров');
    assert.equal(row!.phone, '070123456');
    assert.equal(row!.property_type, 'Плац');
    assert.equal(row!.service, 'Купува');
    assert.equal(row!.min_area, 450);
    assert.equal(row!.max_price, 500000);
    assert.equal(row!.sync_status, 'pending');
    assert.match(row!.neighborhoods, /Центар/u, `named neighborhood kept in the lead: ${row!.neighborhoods}`);
    const criteria = JSON.parse(row!.criteria) as { plac?: boolean; sqm?: number; budget?: string; areas?: string[] };
    assert.equal(criteria.plac, true);
    assert.equal(criteria.sqm, 450);
    assert.equal(criteria.budget, '500000');
    assert.ok(criteria.areas?.some(a => /Центар/u.test(a)), `criteria areas: ${JSON.stringify(criteria.areas)}`);

    // The payload the web app's /clients page receives.
    const payload = customerLeadPayload(new LeadWatchStore(h.db).listAll()[0]!);
    assert.equal(payload.client_name, 'Иван Петров');
    assert.equal(payload.client_phone, '070123456');
    assert.equal(payload.property_type, 'Плац');
    assert.deepEqual(payload.preferred_neighborhoods, ['Центар']);
  } finally {
    console.log = origLog;
  }
});

test('client watch: a matching property sends the exact 3 lines + public link, once per property', async () => {
  const h = makeClassHandler('ct-lead-watch', []);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    await h.runSeq(() => {}, [
      'ПЛАЦ САКАМ ДА КУПАМ ВО ЦЕНТАР',
      'ДО 500000',
      '450 м²',
      'МОЖЕ',
      'ИВАН ПЕТРОВ 070123456',
      'ДА',
    ]);
    const store = new LeadWatchStore(h.db);
    const sent: Array<{ chatId: string; text: string }> = [];
    const pass = await runLeadWatchPass({
      store,
      properties: { candidates: async () => BATCH_ROWS },
      send: async (chatId, text) => { sent.push({ chatId, text }); },
      log: () => {},
    });
    assert.equal(pass.watches, 1);
    assert.equal(sent.length, 1, `one matching property notified: ${JSON.stringify(sent)}`);
    // EB 70 = the only Центар плац under 500.000 with ≥450 m² (EB 71 is
    // 700.000; EB 72 is in Влае).
    const expected = [
      ...LEAD_MATCH_LINES,
      'https://www.metropolis-realestate.de5.net/property/plac-uuid-70',
    ].join('\n');
    assert.equal(sent[0]!.text, expected);
    assert.equal(sent[0]!.text.split('\n').length, 4, 'three copy lines + the link');
    assert.doesNotMatch(sent[0]!.text, /⚠|не е испратено|warning/iu, 'no warning in the lead notice');
    assert.deepEqual(store.listAll()[0]!.notifiedEbs, [70]);

    // The second pass must not repeat the same property.
    const second = await runLeadWatchPass({
      store,
      properties: { candidates: async () => BATCH_ROWS },
      send: async (chatId, text) => { sent.push({ chatId, text }); },
      log: () => {},
    });
    assert.equal(second.sent, 0);
    assert.equal(sent.length, 1);
  } finally {
    console.log = origLog;
  }
});

test('client watch matcher: criteria semantics (category, bedrooms, studio flag, budget, area, service)', () => {
  const base = leadInputFromSlots('c1', 'Ана', '070000000', {
    service: 'buy', house: true, bedrooms: 3, budget: '120000', location: 'Влае',
  });
  assert.equal(watchMatchesProperty({ criteria: base.criteria }, BATCH_ROWS.find(p => p.eb === 56)!), true);
  assert.equal(watchMatchesProperty({ criteria: base.criteria }, BATCH_ROWS.find(p => p.eb === 55)!), false, 'apartment is not a house');
  assert.equal(watchMatchesProperty({ criteria: base.criteria }, BATCH_ROWS.find(p => p.eb === 57)!), false, '130.000 is over the 120.000 cap');
  assert.equal(watchMatchesProperty({ criteria: base.criteria }, BATCH_ROWS.find(p => p.eb === 59)!), false, 'Бутел is outside Влае');
  const rent = leadInputFromSlots('c2', 'Ана', '070000000', {
    service: 'rent', garsonjera: true, budget: '500',
  });
  assert.equal(watchMatchesProperty({ criteria: rent.criteria }, { eb: 1, id: 1, address: 'x', service: 'rent', studio: true, price: 300, location: 'Центар' }), true);
  assert.equal(watchMatchesProperty({ criteria: rent.criteria }, { eb: 2, id: 2, address: 'x', service: 'rent', studio: true, price: 600, location: 'Центар' }), false);
  assert.equal(watchMatchesProperty({ criteria: rent.criteria }, { eb: 3, id: 3, address: 'x', service: 'buy', studio: true, price: 300, location: 'Центар' }), false);
  const link = leadPropertyLink(BATCH_ROWS.find(p => p.eb === 56)!);
  assert.equal(link, 'https://www.metropolis-realestate.de5.net/property/house-uuid-56');
  assert.equal(leadMatchMessage(BATCH_ROWS.find(p => p.eb === 56)!), [...LEAD_MATCH_LINES, link].join('\n'));
});
