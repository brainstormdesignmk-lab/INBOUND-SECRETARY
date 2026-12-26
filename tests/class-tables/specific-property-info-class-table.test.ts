/**
 * CLASS — SPECIFIC PROPERTY INFO (the [13:42] capture).
 *
 * The client asks for the two-bedroom flat in Gjorche:
 *   ДАЈ МИ ИНФО ЗА ДВОСОБНИОТ ВО ЃОРЧЕ
 * The session still holds the previous described pair (EB 79 Vodno + EB 44
 * Vizbegovo) and the last served batch (EB 48 Karposh III). The class must
 * resolve the property from the feed by REGION + TYPE/BEDROOMS and serve THAT
 * row (EB 99, Gjorche Petrov), never the stale pair and never a nearest
 * alternative. Every row is structural form × lexicon variant × script ×
 * language × typo variant from data/lexicon-specific-property-info-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatSession } from '../../src/fsm/session';
import type { Property } from '../../src/data/properties';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards, ebsIn } from '../class-table-harness';

const rows = tableRows(loadTypoFile('specific-property-info'));

const ROWS: Property[] = [
  { eb: 79, id: 79, location: 'Водно', address: 'Водно 1', price: 300, bedrooms: 2, sqm: 35, size: '35 м²', service: 'rent', studio: true } as Property,
  { eb: 44, id: 44, location: 'Визбегово', address: 'Визбегово 1', price: 130000, bedrooms: 3, sqm: 150, size: '150 м²', service: 'buy', house: true } as Property,
  { eb: 48, id: 48, location: 'Карпош III', address: 'Карпош 3', price: 250, bedrooms: 3, sqm: 60, size: '60 м²', service: 'rent' } as Property,
  { eb: 99, id: 99, location: 'Ѓорче Петров', address: 'Ѓорче Петров 10', price: 300, bedrooms: 2, sqm: 55, size: '55 м²', service: 'rent', dostapnoOd: 'Веднаш' } as Property,
  { eb: 63, id: 63, location: 'Центар', address: 'Црногорска 1', price: 36000, bedrooms: 1, sqm: 28, size: '28 м²', service: 'buy', studio: true } as Property,
];

const DISCOVERY_RE = /купување или изнајмување|изнајмување или купување|buy or rent|колку евра|буџет|спални соби|колку соби|bedrooms|budget|во кој дел од градот|на која локација|which area|where in the city/iu;

/** The exact [13:42] capture state: pair 79/44 described, batch 48 served. */
function seedCapture(s: ChatSession): void {
  seedCards(s, [79, 44]);
  s.state = 'presentation';
  s.slots.location = 'Карпош';
  s.slots.service = 'rent';
  s.slots.bedrooms = 3;
  s.slots.budget = '300';
  s.slots.describedEbs = [79, 44];
  s.slots.currentBatch = [48];
  s.slots.presentedIds = [79, 44, 48];
  s.slots.askedEbs = [79, 44, 48];
  s.slots.servedSet = [79, 44, 48];
  s.slots.propertyId = 48;
  s.slots.interestedPropertyId = 48;
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 48 }];
}

test('specific-property-info class table: every row serves EB 99 in Gjorche Petrov, never the stale pair or batch', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-specific-property-info', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { reply, s } = await h.run(seedCapture, row.variant);
        const ebs = ebsIn(reply);
        assert.deepEqual(ebs, [99], `the specific property is EB 99 for ${label}: ${reply.slice(0, 300)}`);
        assert.equal(s.slots.propertyId, 99, `propertyId binds EB 99 for ${label}`);
        assert.equal(s.slots.interestedPropertyId, 99, `interestedPropertyId binds EB 99 for ${label}`);
        assert.deepEqual(s.slots.currentBatch, [99], `currentBatch is the resolved flat for ${label}`);
        assert.deepEqual(s.slots.presentedIds, [99], `presentedIds is the resolved flat for ${label}`);
        assert.deepEqual(s.slots.describedEbs, [99], `describedEbs is the resolved flat for ${label}`);
        assert.equal(s.slots.service, 'rent', `the target's own service is recorded for ${label}`);
        assert.doesNotMatch(reply, /Евидентен број (?:79|44|48)(?!\d)/u,
          `never the previous pair/batch for ${label}: ${reply.slice(0, 300)}`);
        assert.doesNotMatch(reply, DISCOVERY_RE, `no discovery ask for ${label}: ${reply.slice(0, 260)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('specific-property-info: the reported capture rows and the diacritic/ambiguous variants all resolve EB 99', async () => {
  const h = makeClassHandler('ct-specific-property-replay', ROWS);
  const messages = [
    'ДАЈ МИ ИНФО ЗА ДВОСОБНИОТ ВО ЃОРЧЕ',
    'daj mi info za dvosobniot vo Gjorche',
    'daj mi info za dvosobniot vo Gjorce',
    'двособниот во Горче',
    'dvosobniot vo Gjorce',
    'двособниот во Ѓорче Петров',
    'станот во Ѓорче',
    'the flat in Gjorche',
    'the two-bedroom flat in Gjorche',
    'what about the two-bedroom flat in Gjorche',
    'give me info about the two-bedroom flat in Gjorche Petrov',
  ];
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const message of messages) {
      const { reply, s } = await h.run(seedCapture, message);
      assert.deepEqual(ebsIn(reply), [99], `${message}: ${reply.slice(0, 320)}`);
      assert.equal(s.slots.propertyId, 99, `${message}: propertyId`);
      assert.doesNotMatch(reply, /Евидентен број (?:79|44|48)(?!\d)/u, `${message}: stale flat: ${reply.slice(0, 260)}`);
      assert.doesNotMatch(reply, DISCOVERY_RE, `${message}: discovery: ${reply.slice(0, 260)}`);
    }
  } finally {
    console.log = origLog;
  }
});

test('specific-property-info uses the message criteria, not stale session slots', async () => {
  const h = makeClassHandler('ct-specific-property-stale', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seed => {
      seedCapture(seed);
      // Conflict with the target on purpose: stale session says buy / 3 bedrooms / Karposh.
      seed.slots.service = 'buy';
      seed.slots.bedrooms = 3;
      seed.slots.location = 'Карпош';
    }, 'ДАЈ МИ ИНФО ЗА ДВОСОБНИОТ ВО ЃОРЧЕ');
    assert.deepEqual(ebsIn(reply), [99], `EB 99 despite stale slots: ${reply.slice(0, 320)}`);
    assert.equal(s.slots.service, 'rent', 'the resolved flat\'s service wins over the stale market');
    assert.equal(s.slots.propertyId, 99);
  } finally {
    console.log = origLog;
  }
});

test('specific-property-info ambiguity lists the candidates and binds nothing', async () => {
  const ambiguousRows: Property[] = [
    ...ROWS,
    { eb: 98, id: 98, location: 'Ѓорче Петров', address: 'Ѓорче Петров 12', price: 280, bedrooms: 2, sqm: 52, size: '52 м²', service: 'rent', dostapnoOd: 'Веднаш' } as Property,
  ];
  const h = makeClassHandler('ct-specific-property-ambiguous', ambiguousRows);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seed => {
      seed.state = 'presentation';
      seed.slots.service = 'rent';
      seed.slots.propertyId = 48;
      seed.slots.interestedPropertyId = 48;
      seed.slots.currentBatch = [48];
      seed.slots.presentedIds = [79, 44, 48];
    }, 'ДАЈ МИ ИНФО ЗА ДВОСОБНИОТ ВО ЃОРЧЕ');
    const ebs = ebsIn(reply);
    assert.ok(ebs.includes(99) && ebs.includes(98), `both matching flats listed: ${reply.slice(0, 320)}`);
    assert.ok(!ebs.includes(79) && !ebs.includes(44) && !ebs.includes(48),
      `never the stale pair/batch in the clarification: ${reply.slice(0, 320)}`);
    assert.equal(s.slots.propertyId, 48, 'ambiguous reference binds no single flat');
    assert.doesNotMatch(reply, DISCOVERY_RE, `ambiguity asks which of them, not discovery: ${reply.slice(0, 260)}`);
  } finally {
    console.log = origLog;
  }
});

test('specific-property-info absence is honest and never serves the stale pair or "nearest" flat', async () => {
  const h = makeClassHandler('ct-specific-property-absent', ROWS.filter(r => r.eb !== 99));
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(seedCapture, 'ДАЈ МИ ИНФО ЗА ДВОСОБНИОТ ВО ЃОРЧЕ');
    assert.ok(!ebsIn(reply).includes(99), `never invents EB 99 when absent: ${reply.slice(0, 320)}`);
    assert.ok(!ebsIn(reply).some(n => [79, 44, 48].includes(n)),
      `never falls back to the stale pair/batch: ${reply.slice(0, 320)}`);
    assert.match(reply, /немам|нема|не\s+имам/iu, `the absence is spoken: ${reply.slice(0, 260)}`);
    assert.doesNotMatch(reply, DISCOVERY_RE, `absence asks no discovery: ${reply.slice(0, 260)}`);
    assert.equal(s.slots.propertyId, 48, 'absent target leaves the bound record untouched');
  } finally {
    console.log = origLog;
  }
});
