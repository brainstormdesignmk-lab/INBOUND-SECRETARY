/**
 * COMPOSITIONAL AUDIT MATRIX — the recent class fixes (2026-12-22..24).
 *
 * The interrupted-serve rework showed the failure mode: a class table whose
 * rows only vary script/typos of a fixed phrase order passes while a natural
 * reordered or synonymous sentence misses the class. This matrix drives the
 * recent classes with reordered wording and independent phrasing. It is the
 * acceptance gate for replacing fixed phrase indexes with structural
 * grammars/records/handler contracts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import { freshSession, type ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, makeClassHandler, seedCards, POOL, ebsIn } from '../class-table-harness';
import { BATCH_ROWS } from './batch-2026-12-22-fixture';

const AGENCY_PRICE_RE = /Агенцијата не ги формира цените на недвижностите/u;
const EXHAUSTED_DRIFT_RE = /исцрпивме|исцрпени|моментално расположливи опции|друг дел од градот|друга населба|another part of the city|exhausted|no other options/iu;
const DISCOVERY_RE = /купување или изнајмување|изнајмување или купување|buy or rent|колку евра|буџет|спални соби|колку соби|bedrooms|budget|во кој дел од градот|на која локација|which area|where in the city/iu;
const NO_PLOT_MATCH_RE = /Моментално во системот нема плацеви|нема плацеви до/iu;
const HAS_AREA_RE = /површина|м²|m2|квадрат|sqm|area|size/iu;
const PAIR_RE = /Еве два предлога|Еве една опција|Еве по една опција|two (?:options|suggestions)/iu;

function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const orig = console.log;
  console.log = () => {};
  return fn().finally(() => { console.log = orig; });
}

test('composition: prices-not-set-by-agency in every word order and inflection', async () => {
  const h = makeClassHandler('comp-prices');
  const messages = [
    'ЦЕНИВЕ СЕ СКАПИ', 'ЦЕНИТЕ СЕ СКАПИ', 'ЦЕНИТЕ СЕ МНОГУ СКАПИ',
    'МНОГУ СКАПИ ЦЕНИ', 'СКАПА Е ЦЕНАТА', 'ЦЕНАТА Е МНОГУ СКАПА',
    'THE PRICES ARE TOO HIGH', 'PRICES ARE HIGH', 'THE PRICE IS TOO HIGH',
    'PRICE IS HIGH',
  ];
  await quiet(async () => {
    for (const message of messages) {
      const { reply } = await h.run(seed => {
        seedCards(seed, [74, 78]);
        seed.state = 'presentation';
        seed.slots.location = 'Центар';
      }, message);
      assert.match(reply, AGENCY_PRICE_RE, `${message}: ${reply.slice(0, 240)}`);
      assert.doesNotMatch(reply, EXHAUSTED_DRIFT_RE, `${message}: ${reply.slice(0, 240)}`);
    }
  });
});

test('composition: find-the-property-helpful in reordered wording', async () => {
  const ROWS: Property[] = [
    { eb: 91, id: 91, location: 'Центар', address: 'Маџар Маало 12', price: 178000, service: 'buy', bedrooms: 3, sqm: 71, size: '71 м²', lat: 42.0010, lon: 21.4320 } as Property,
    { eb: 47, id: 47, location: 'Центар', address: 'Маџар Маало 4', price: 150500, service: 'buy', bedrooms: 2, sqm: 59, size: '59 м²', lat: 42.0011, lon: 21.4319 } as Property,
  ];
  const h = makeClassHandler('comp-find-property', ROWS);
  const single = [
    'ВО МАЏАР МААЛО ИМАВТЕ ТРОСОБЕН СТАН',
    'ТРОСОБЕН СТАН ВО МАЏАР МААЛО ИМАВТЕ',
  ];
  // Without a room count two flats match (EB 91 and EB 47): the class contract
  // is the ambiguity clarification (both candidates, no discovery), and the
  // session context binds the one the client saw.
  const generic = [
    'ВО МАЏАР МААЛО ГО ВИДОВ СТАНОТ',
    'СТАНОТ ВО МАЏАР МААЛО ГО ВИДОВ',
  ];
  await quiet(async () => {
    for (const message of single) {
      const { reply, s } = await h.run(() => {}, message);
      assert.ok(ebsIn(reply).includes(91), `${message}: ${reply.slice(0, 260)}`);
      assert.equal(s.slots.propertyId, 91, message);
      assert.doesNotMatch(reply, DISCOVERY_RE, message);
    }
    for (const message of generic) {
      const { reply, s } = await h.run(() => {}, message);
      assert.ok(ebsIn(reply).includes(91) && ebsIn(reply).includes(47),
        `${message}: both candidate flats listed: ${reply.slice(0, 260)}`);
      assert.equal(s.slots.propertyId, undefined, `${message}: ambiguous reference binds no single flat`);
      assert.doesNotMatch(reply, DISCOVERY_RE, message);
      const bound = await h.run(seed => { seed.slots.propertyId = 91; }, message);
      assert.equal(bound.s.slots.propertyId, 91, `${message}: context binds the seen flat`);
    }
    const follow = await h.runSeq(() => {}, [
      'ИМАВТЕ ЕДЕН ТРОСОБЕН СТАН ВО МАЏАР МААЛО', 'ЕВИДЕНТНИОТ БРОЈ ГО ЗАБОРАВИВ',
    ]);
    assert.ok(ebsIn(follow.replies[1] ?? '').includes(91), `follow-up: ${follow.replies[1]?.slice(0, 260)}`);
    assert.doesNotMatch(follow.replies[1] ?? '', DISCOVERY_RE);
  });
});

const OFFERED_IDS = [82, 88, 73, 85] as const;
const OFFERED_ROWS: Property[] = [
  { eb: 82, id: 82, location: 'Аеродром', address: 'Јане Сандански 35', price: 143000, bedrooms: 3, sqm: 77, size: '77 м²', service: 'buy' },
  { eb: 88, id: 88, location: 'Аеродром', address: 'Јане Сандански 25', price: 133000, bedrooms: 3, sqm: 68, size: '68 м²', service: 'buy' },
  { eb: 73, id: 73, location: 'Ново Лисиче', address: 'АСНОМ 156', price: 140000, bedrooms: 3, sqm: 72, size: '72 м²', service: 'buy' },
  { eb: 85, id: 85, location: 'Ново Лисиче', address: 'АСНОМ 150', price: 133000, bedrooms: 3, sqm: 100, size: '100 м²', service: 'buy' },
];
function seedOffer(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'buy';
  s.slots.location = 'Аеродром';
  s.slots.currentBatch = [73, 85];
  s.slots.presentedIds = [...OFFERED_IDS];
  s.slots.askedEbs = [...OFFERED_IDS];
  s.slots.describedEbs = [...OFFERED_IDS];
  s.slots.servedSet = [...OFFERED_IDS];
  s.slots.propertyHistory = [...OFFERED_IDS];
  s.slots.lastServedEntities = OFFERED_IDS.map(id => ({ type: 'property' as const, propertyId: id }));
  s.turnSeq = 3;
  s.pendingActionProposal = {
    action: 'price_per_m2_list',
    question: 'Ако сакате, можам да Ви дадам цена за м² за сите станови од листата.',
    chatId: s.chatId, turnId: 3, expiresTurn: 8,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...OFFERED_IDS], promisedSet: [...OFFERED_IDS],
    promisedAction: 'price_per_m2_list', source: 'served_set',
  };
}

test('composition: offered-follow-up accepts reordered and synonymous follow-ups for the full set', async () => {
  const h = makeClassHandler('comp-offered', OFFERED_ROWS);
  const messages = [
    'ДАЈ МИ ГИ ЦЕНИТЕ ПО КВАДРАТ', 'ЦЕНИТЕ ПО КВАДРАТ',
    'ПРИКАЖИ ДЕТАЛИ', 'ДЕТАЛИТЕ САКАМ', 'КОМПАРАЦИЈА САКАМ',
    'ЦЕНА ЗА КВАДРАТ САКАМ', 'САКАМ ГИ ЦЕНИТЕ ПО М2',
  ];
  await quiet(async () => {
    for (const message of messages) {
      const { reply, s } = await h.run(seedOffer, message);
      assert.deepEqual(ebsIn(reply), [...OFFERED_IDS], `${message}: ${reply.slice(0, 320)}`);
      assert.equal(s.pendingActionProposal, undefined, `${message}: proposal consumed`);
    }
  });
});

const TAKEN_ROWS = [{ eb: 61, service: 'rent' as const, availableFrom: '2026-02-06' }];
const SOLD_RE = /Недвижноста е продадена или тргната од агенциската понуда по желба на сопственикот\./u;
const RELEASE_RE = /Евидентен број 61 ќе биде слободен од 06\.02\.2026/u;

test('composition: sold-or-withdrawn reads status/release in every word order', async () => {
  const hMissing = makeClassHandler('comp-sold-missing', POOL, TAKEN_ROWS);
  const hTaken = makeClassHandler('comp-sold-taken', POOL, TAKEN_ROWS);
  const armMissing = (s: ChatSession): void => {
    s.slots.service = 'buy';
    s.slots.unavailableProperty = { eb: 65, kind: 'missing', expiresAt: Date.now() + 1_800_000, expiresTurn: 20 };
    s.slots.lastGhostEb = 65;
  };
  const armTaken = (s: ChatSession): void => {
    s.slots.service = 'rent';
    s.slots.unavailableProperty = { eb: 61, kind: 'taken', service: 'rent', releaseDate: '2026-02-06', expiresAt: Date.now() + 1_800_000, expiresTurn: 20 };
    s.slots.lastGhostEb = 61;
  };
  await quiet(async () => {
    for (const message of ['ДОСТАПЕН ЛИ Е УШТЕ', 'ДАЛИ Е 65 ПРОДАДЕН', '65 ПРОДАДЕН ЛИ Е', 'ПРОДАДЕН ЛИ Е 65']) {
      const { reply } = await hMissing.run(armMissing, message);
      assert.match(reply, SOLD_RE, `${message}: ${reply.slice(0, 240)}`);
      assert.doesNotMatch(reply, DISCOVERY_RE, message);
    }
    for (const message of ['61 СЛОБОДЕН ЛИ Е', '61 ДОСТАПЕН ЛИ Е', 'ОД КОГА Е СЛОБОДЕН 61']) {
      const { reply } = await hTaken.run(armTaken, message);
      assert.match(reply, RELEASE_RE, `${message}: ${reply.slice(0, 240)}`);
    }
  });
});

test('composition: platz-area detects a plot request regardless of word order', async () => {
  const h = makeClassHandler('comp-platz', BATCH_ROWS);
  const messages = [
    'ВО ЦЕНТАР САКАМ ДА КУПАМ ПЛАЦ',
    'МИ ТРЕБА ПЛАЦ ВО ЦЕНТАР ЗА КУПУВАЊЕ',
    'ПЛАЦ ВО ЦЕНТАР БАРАМ ДА КУПАМ',
    'I NEED A PLOT IN CENTAR TO BUY',
  ];
  await quiet(async () => {
    for (const message of messages) {
      const { reply, s } = await h.run(() => {}, message);
      assert.equal(s.slots.plac, true, `${message}: ${reply.slice(0, 240)}`);
      assert.doesNotMatch(reply, NO_PLOT_MATCH_RE, `${message}: ${reply.slice(0, 240)}`);
      assert.match(reply, HAS_AREA_RE, `${message}: plot request asks area: ${reply.slice(0, 240)}`);
    }
  });
});

test('composition: which-neighborhood inventory works for reordered and typed questions', async () => {
  const h = makeClassHandler('comp-which-nb', BATCH_ROWS);
  await quiet(async () => {
    for (const message of [
      'КУЌИ НА ПРОДАЖБА ВО КОЈА НАСЕЛБА ИМАТЕ',
      'ВО КОИ НАСЕЛБИ ИМА КУЌИ ЗА ПРОДАЖБА',
    ]) {
      const { reply, s } = await h.run(seed => {
        seed.state = 'presentation';
        seed.slots.service = 'buy';
        seed.slots.house = true;
      }, message);
      assert.match(reply, /Влае/u, `${message}: ${reply.slice(0, 320)}`);
      assert.match(reply, /Визбегово/u, `${message}: ${reply.slice(0, 320)}`);
      assert.equal(s.slots.anywhere, true, message);
      assert.doesNotMatch(reply, PAIR_RE, message);
    }
    const flats = await h.run(seed => {
      seed.state = 'presentation';
      seed.slots.service = 'buy';
      seed.slots.house = false;
    }, 'СТАНОВИ НА ПРОДАЖБА ВО КОЈА НАСЕЛБА ИМАТЕ');
    assert.match(flats.reply, /Станови/u, `flat inventory: ${flats.reply.slice(0, 320)}`);
    assert.match(flats.reply, /Влае/u, `flat inventory names Влае: ${flats.reply.slice(0, 320)}`);
  });
});

test('composition: neighborhood-search probes any named area with reordered wording', async () => {
  const h = makeClassHandler('comp-nb-search', BATCH_ROWS);
  const cases: Array<[string, string, RegExp]> = [
    ['ИМАТЕ НЕШТО ВО ВИЗБЕГОВО ?', 'Визбегово', /Евидентен број 62(?!\d)/u],
    ['ВО БУТЕЛ ИМАТЕ НЕШТО ?', 'Бутел', /Евидентен број 59(?!\d)/u],
    ['НЕШТО ВО ВЛАЕ ИМА ?', 'Влае', /Евидентен број 56(?!\d)/u],
  ];
  await quiet(async () => {
    for (const [message, area, ebRe] of cases) {
      const { reply, s } = await h.run(seed => {
        seed.state = 'presentation';
        seed.slots.service = 'buy';
        seed.slots.house = true;
        seed.slots.bedrooms = 3;
        seed.slots.budget = '120000';
      }, message);
      assert.match(reply, ebRe, `${message}: ${reply.slice(0, 320)}`);
      assert.match(reply, new RegExp(area, 'u'), `${message}: ${reply.slice(0, 240)}`);
      assert.equal(s.slots.location, area, message);
    }
  });
});

test('composition: more-expensive works for reordered and arbitrary named areas', async () => {
  const h = makeClassHandler('comp-more-expensive', BATCH_ROWS);
  const cases: Array<[string, RegExp | null]> = [
    ['ПОСКАПО ВО БУТЕЛ ИЛИ ВИЗБЕГОВО МОЖЕ', /Бутел/u],
    ['НЕШТО ПОСКАПО ВО БУТЕЛ', /Бутел/u],
    ['ВО ВИЗБЕГОВО НЕШТО ПОСКАПО', /Визбегово/u],
    ['ТИ РЕКОВ ПОСКАПО', null],
    ['I WANT SOMETHING MORE EXPENSIVE IN BUTEL', /Бутел/u],
  ];
  await quiet(async () => {
    for (const [message, areaRe] of cases) {
      const { reply, s } = await h.run(seed => {
        seed.state = 'discovery';
        seed.slots.service = 'buy';
        seed.slots.house = true;
        seed.slots.bedrooms = 3;
        seed.slots.budget = '120000';
      }, message);
      assert.equal(s.slots.budget, undefined, `${message}: ${reply.slice(0, 240)}`);
      assert.equal(s.slots.priceMin, '120000', message);
      assert.equal(s.slots.priceExtended, true, message);
      if (areaRe) assert.match(reply, areaRe, `${message}: ${reply.slice(0, 320)}`);
    }
  });
});

test('composition: place-ring-house keeps the house category in reordered wording', async () => {
  const h = makeClassHandler('comp-ring-house', BATCH_ROWS);
  const messages = [
    'ВО БЛИЗИНА НА ВЛАЕ САКАМ ДА КУПАМ КУЌА',
    'БЛИЗУ ВЛАЕ БАРАМ КУЌА',
    'ВО ВЛАЕ САКАМ КУЌА',
    'A HOUSE NEAR VLAE I WANT TO BUY',
  ];
  await quiet(async () => {
    for (const message of messages) {
      const { reply, s } = await h.run(seed => {
        seed.state = 'discovery';
        seed.slots.service = 'buy';
        // The reported replay seeds the two remaining discovery criteria; the
        // class contract is the house category/location, not skipping them.
        seed.slots.bedrooms = 3;
        seed.slots.budget = '120000';
      }, message);
      assert.equal(s.slots.house, true, `${message}: ${reply.slice(0, 240)}`);
      assert.doesNotMatch(reply, /Евидентен број 55(?!\d)/u, `${message}: ${reply.slice(0, 300)}`);
      assert.match(reply, /Евидентен број 56(?!\d)/u, `${message}: ${reply.slice(0, 300)}`);
    }
  });
});

test('composition: dbe-told-you keeps bedrooms in reordered wording', async () => {
  const h = makeClassHandler('comp-dbe', BATCH_ROWS);
  for (const message of ['ТИ КАЖАВ ДВЕ СПАЛНИ', 'ДВЕ СПАЛНИ ВЕЌЕ ТИ КАЖАВ', 'ДВЕ СПАЛНИ СОБИ ТИ РЕКОВ']) {
    const { reply, s } = await quiet(() => h.run(seed => {
      seed.state = 'discovery';
      seed.slots.service = 'buy';
      seed.slots.house = true;
      seed.slots.location = 'Ново Лисиче';
    }, message));
    assert.equal(s.slots.bedrooms, 3, `${message}: ${reply.slice(0, 240)}`);
    assert.doesNotMatch(reply, /колку спални|со колку спални|how many bedrooms/iu, `${message}: ${reply.slice(0, 240)}`);
  }
});

test('composition: named-entity reads reversed pronoun+EB and correction forms', async () => {
  const EB91 = { eb: 91, id: 91, location: 'Центар', address: 'УЛ. 91', price: 178000, bedrooms: 3, sqm: 71, size: '71 м²', service: 'buy', features: [] } as Property;
  const h = makeClassHandler('comp-named', [...POOL, EB91]);
  const seedAfter66 = (s: ChatSession): void => {
    s.state = 'closing';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
    s.slots.propertyId = 66;
    s.slots.interestedPropertyId = 66;
    s.slots.ownerContactPending = true;
    s.slots.askedEbs = [66];
    s.slots.propertyHistory = [65, 66];
    s.slots.lastServedEntities = [{ type: 'property', propertyId: 66 }];
  };
  await quiet(async () => {
    const rev = await h.run(seedAfter66, 'ПА ВИДИ ДА ЗА 91 И ЗА НЕГО');
    assert.deepEqual([...(rev.s.slots.visitEbs ?? [])].sort((a, b) => a - b), [66, 91], `reversed pronoun pair: ${rev.reply.slice(0, 320)}`);
    const corr = await h.run(seedAfter66, 'НЕ Е ЗЕМЕН 91 ВО ПРЕДВИД');
    assert.equal(corr.s.slots.propertyId, 91, `reversed correction: ${corr.reply.slice(0, 260)}`);
  });
});

test('composition: terminal-echo recognises arbitrary reflected frames, not just table timestamps', async () => {
  const { handleEchoSubmission } = await import('../../src/tui/terminalEcho');
  const { parseTerminalEchoClass } = await import('../../src/llm/v1Classes');
  for (const frame of [
    '│ [03:17] КЛИЕНТ: здраво   │',
    '[04:41] ЛИНА [без LLM]: Да, имаме делови простори во близина',
    '│ [23:59] CLIENT: hello there   │',
  ]) {
    assert.ok(parseTerminalEchoClass(frame), `parser recognises ${JSON.stringify(frame)}`);
    const decision = handleEchoSubmission({ input: frame, lastClientMessage: 'ДБЕ СПАЛНИ', now: 1000 });
    assert.equal(decision.action, 'resend_last', frame);
  }
});

void loadTypoFile;
void tableRows;
void freshSession;
