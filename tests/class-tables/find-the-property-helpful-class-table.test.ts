/**
 * CLASS — FIND THE PROPERTY HELPFUL (the 10:20–10:45 capture, Class H).
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-find-the-property-helpful-typos.json, run as a
 * two-turn conversation: the property is named in Маџар Маало, then the row's
 * reference / sale-status / forgotten-number form answers from the feed row
 * (EB 91 for the трисобен, EB 47 for the двособен), never the buy/rent or
 * budget discovery ask.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import { foldKnownTypos } from '../../src/llm/normalize';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

const rows = tableRows(loadTypoFile('find-the-property-helpful'));

const ROWS: Property[] = [
  { eb: 91, id: 91, location: 'Центар', address: 'Маџар Маало 12', price: 178000, service: 'buy', bedrooms: 3, sqm: 71, size: '71 м²', lat: 42.0010, lon: 21.4320 } as Property,
  { eb: 47, id: 47, location: 'Центар', address: 'Маџар Маало 4', price: 150500, service: 'buy', bedrooms: 2, sqm: 59, size: '59 м²', lat: 42.0011, lon: 21.4319 } as Property,
  { eb: 63, id: 63, location: 'Центар', address: 'Црногорска 9', price: 36000, service: 'rent', studio: true, bedrooms: 1, sqm: 28, size: '28 м²', lat: 42.0020, lon: 21.4330 } as Property,
];

const BASE = 'ИМАВТЕ ЕДЕН ТРОСОБЕН СТАН ВО МАЏАР МААЛО';

// Discovery asks (service, budget, bedrooms, area) — the class must never fall
// back into them for a specific-property reference or its follow-up forms.
const DISCOVERY_RE = /купување или изнајмување|изнајмување или купување|buy or rent|колку евра|буџет|спални соби|колку соби|bedrooms|budget|во кој дел од градот|на која локација|which area|where in the city/iu;

function expectedEb(variant: string): number {
  const folded = foldKnownTypos(variant);
  const hay = `${variant} ${folded}`;
  if (/двособ|dvosob|two[\s-]*bedroom|2[\s-]*bedroom/iu.test(hay)) return 47;
  return 91;
}

test('find-the-property-helpful class table: every reference enters helpful protocol and serves the feed row', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-find-property-helpful', ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const { replies, s } = await h.runSeq(() => { /* fresh session, no prior property */ }, [BASE, row.variant]);
        const first = replies[0] ?? '';
        const reply = replies[1] ?? '';
        assert.ok(ebsIn(first).includes(91), `turn 1 names EB 91 for ${label}: ${first.slice(0, 240)}`);
        assert.doesNotMatch(first, DISCOVERY_RE, `turn 1 asks no discovery for ${label}: ${first.slice(0, 240)}`);
        const want = expectedEb(row.variant);
        assert.ok(ebsIn(reply).includes(want), `the reference serves EB ${want} for ${label}: ${reply.slice(0, 280)}`);
        assert.equal(s.slots.propertyId, want, `propertyId binds EB ${want} for ${label}`);
        assert.doesNotMatch(reply, DISCOVERY_RE, `no discovery ask for ${label}: ${reply.slice(0, 260)}`);
        if (row.form === 'sale_status_this') {
          assert.equal(s.slots.service, 'buy', `sale status records buy for ${label}`);
        }
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('find-the-property-helpful reported replay: the two capture rows serve EB 91 without discovery', async () => {
  const h = makeClassHandler('ct-find-property-replay', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { replies, s } = await h.runSeq(
      () => { /* fresh session as in the capture */ },
      [
        'ИМАВТЕ ЕДЕН ТРОСОБЕН СТАН ВО МАЏАР МААЛО\nЕВИДЕНТНИОТ БРОЈ НЕ ГО ЗАПИШАВ',
        'ЗА ПРОДАЖБА БЕШЕ ОВОЈ',
      ],
    );
    const first = replies[0] ?? '';
    const second = replies[1] ?? '';
    assert.ok(ebsIn(first).includes(91), `the named flat serves EB 91: ${first.slice(0, 280)}`);
    assert.equal(s.slots.propertyId, 91, 'the property context is the трисобен EB 91');
    assert.equal(s.slots.service, 'buy', 'service resolves to sale from the follow-up');
    assert.doesNotMatch(first, DISCOVERY_RE, `no buy/rent ask on the named flat: ${first.slice(0, 240)}`);
    assert.ok(ebsIn(second).includes(91), `«ЗА ПРОДАЖБА БЕШЕ ОВОЈ» keeps EB 91: ${second.slice(0, 280)}`);
    assert.doesNotMatch(second, DISCOVERY_RE, `no budget ask on the sale follow-up: ${second.slice(0, 240)}`);
  } finally {
    console.log = origLog;
  }
});

test('find-the-property-helpful ambiguity: a generic area reference clarifies the two flats, never discovery', async () => {
  const h = makeClassHandler('ct-find-property-ambiguous', ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply, s } = await h.run(() => { /* fresh session */ }, 'СТАНОТ ВО МАЏАР МААЛО');
    const ebs = ebsIn(reply);
    assert.ok(ebs.includes(91) && ebs.includes(47), `the clarification names both flats: ${reply.slice(0, 300)}`);
    assert.equal(s.slots.propertyId, undefined, 'an ambiguous reference binds no single property');
    assert.doesNotMatch(reply, DISCOVERY_RE, `ambiguity asks which of them, not discovery: ${reply.slice(0, 260)}`);
  } finally {
    console.log = origLog;
  }
});

test('find-the-property-helpful absence: a missing flat is an honest abstain, never a relational invention', async () => {
  const h = makeClassHandler('ct-find-property-absent', ROWS.filter(r => r.eb !== 91));
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const { reply } = await h.run(() => { /* fresh session */ }, base('ИМАВТЕ ЕДЕН ТРОСОБЕН СТАН ВО МАЏАР МААЛО'));
    assert.ok(!ebsIn(reply).includes(91), `never invents EB 91 when absent: ${reply.slice(0, 260)}`);
    assert.doesNotMatch(reply, DISCOVERY_RE, `absence says so honestly, no discovery ask: ${reply.slice(0, 260)}`);
    assert.match(reply, /немам|нема|не\s+имам/iu, `the absence is spoken: ${reply.slice(0, 260)}`);
  } finally {
    console.log = origLog;
  }
});

function base(s: string): string { return s; }
