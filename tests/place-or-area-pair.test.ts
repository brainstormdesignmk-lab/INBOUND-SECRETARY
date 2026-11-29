/**
 * TWO PLACES, ONE OF THEM ALSO A FEED AREA (the [10:20] field capture,
 * 2026-11-29).
 *
 *   «САКАМ ДА КУПАМ СТАН КАЈ БЕВЕРЛИ ХИЛС ИЛИ ВО АЕРОДРОМ»
 *   «ФАМИЛИЈАРЕН МИ ТРЕБА , ТРОСОБЕН ДО 190000»
 *
 * The answer served Аеродром only — «Имам опција што одговара на Вашите
 * критериуми во Аеродром» — and the next turn claimed everything was looked at,
 * while the flat 80 m from Беверли Хилс (EB 78, Капиштец) was never offered.
 *
 * Root: `placePairQueue` measured every row by raw geometry. «Аеродром» is BOTH
 * a feed AREA and a map place, so the rows filed under `location: 'Аеродром'`
 * sat 3 km from the Аеродром PIN and were filtered out of their OWN place's
 * options; the chunk then had one stocked place and one empty one, and the pair
 * collapsed to the single flat near the other place. The ring block already
 * knows the rule this queue was missing: a row whose own address/location NAMES
 * the place IS at that place (§4b identity-over-geometry).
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
  constructor() { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return ROWS; }
  async getByEb(eb: number): Promise<Property | undefined> { return ROWS.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps();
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
    await handler.handle('test', 'or-pair', m);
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
  // …and BOTH geographies carry a card: EB 78 is the only flat near Беверли
  // Хилс, EB 75/82 are the Аеродром stock. Serving the pair from ONE place is
  // exactly the reported defect.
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
