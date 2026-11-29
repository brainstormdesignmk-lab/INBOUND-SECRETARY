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
  async candidates(opts: { location?: string } = {}): Promise<Property[]> {
    return opts.location
      ? ROWS.filter(r => r.location === opts.location)
      : ROWS;
  }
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
  assert.match(reply, /Уште (?:еден стан|\d+ станови) одговара/u,
    `the remainder is stated with the cards: ${reply}`);
  const next = await say('УШТЕ');
  assert.match(next, /Евидентен број/u, `«уште» serves the remaining stock: ${next}`);
  // …and the last card promises nothing it cannot deliver.
  assert.doesNotMatch(next, /Уште (?:еден стан|\d+ станови) одговара/u,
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
