/**
 * Regression for the discovery-criterion-change lane on the real TUI states:
 * a new client starts in `idle`, and the funnel's discovery states are in
 * PROPERTY_SERVE_DENY_STATES. The lane explicitly serves the matching rows, so
 * it must not fall into the generic wrong-state ack from `serveBatch`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, seedCards, ebsIn } from './class-table-harness';
import type { ChatSession } from '../src/fsm/session';
import type { Property } from '../src/data/properties';

const ROWS: Property[] = [
  { eb: 87, id: 87, location: 'Центар', address: 'УЛ. Ц 1', price: 120000, bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy' },
  { eb: 88, id: 88, location: 'Центар', address: 'УЛ. Ц 2', price: 125000, bedrooms: 2, sqm: 62, size: '62 м²', service: 'buy' },
  { eb: 66, id: 66, location: 'Центар', address: 'УЛ. Ц 3', price: 137000, bedrooms: 3, sqm: 79, size: '79 м²', service: 'buy' },
];

test('discovery-change serves the matching rows from idle/discovery/intent states, not the wrong-state ack', async () => {
  const h = makeClassHandler('ct-discovery-change-state', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const state of ['idle', 'intent', 'discovery'] as const) {
      const seed = (s: ChatSession): void => {
        seedCards(s, [66]);
        s.state = state;
        s.slots.location = 'Аеродром';
        s.slots.bedrooms = 3;
        s.slots.propertyId = 66;
      };
      const { reply, s } = await h.run(seed, 'PONUDI MI DVOSOBEN VO CENTAR');
      assert.deepEqual(ebsIn(reply).slice().sort((a, b) => a - b), [87, 88],
        `state=${state} serves EB 87 + 88: ${reply.slice(0, 300)}`);
      assert.doesNotMatch(reply, /Прислушувам детално/iu,
        `state=${state} never gets the generic wrong-state ack: ${reply.slice(0, 220)}`);
      assert.equal(s.state, 'presentation', `state=${state} lands in presentation`);
      assert.equal(s.slots.location, 'Центар', `state=${state} updates the location`);
      assert.equal(s.slots.bedrooms, 2, `state=${state} updates the bedrooms`);
      assert.equal(s.slots.propertyId, undefined, `state=${state} clears the stale property`);
    }
  } finally {
    console.log = origLog;
  }
});
