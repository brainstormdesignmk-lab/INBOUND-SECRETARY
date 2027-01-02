/**
 * CLASS 14 — PROPERTY-MATCH CLASS TABLE.
 * Every row is structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-property-match-typos.json. The type and the region
 * are filters; the house near the Catholic church is EB 50, never the flats
 * EB 79/76/70; availability and information answer the resolved property.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, seedCards, ebsIn } from '../class-table-harness';
import { V1_ROWS, HOUSE_RECALL } from './v1-fixture';

const rows = tableRows(loadTypoFile('property-match'));

function expectedType(variant: string): 'house' | 'flat' | 'studio' | 'business' | 'plac' | undefined {
  const l = variant.toLowerCase();
  if (/гарсоњер|студио|garsonjer|studio/u.test(l)) return 'studio';
  // The shared type lexicon now carries the colloquial/diminutive nouns
  // (локалче, дуќанче, бутик, плацче, апартманче, куќиче, вила) — the class
  // table's expectation follows the SAME families, not only the formal words.
  if (/деловен|дуќан|dukjan|локал|lokal|бутик|butik|business|office|shop|store|warehouse/u.test(l)) return 'business';
  if (/плац|plac|земјиш|zemjis|land|plot/u.test(l)) return 'plac';
  if (/куќ|кука|kukj|kuka|вила|vila|house|home/u.test(l)) return 'house';
  if (/стан|stan|апартман|apartman|дуплекс|duplex|dupleks|condo|apartment|flat/u.test(l)) return 'flat';
  return undefined;
}

test('property-match class table: type+region serves the house, recall matches the house, availability/info answer it', async () => {
  const h = makeClassHandler('ct-property-match', V1_ROWS);
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      if (row.form === 'type') {
        const { s } = await h.run(seed => { seed.slots.service = 'rent'; }, row.variant);
        const t = expectedType(row.variant);
        const slots = s.slots as any;
        if (t === 'house') assert.equal(slots.house, true, `house filter for ${label}`);
        if (t === 'flat') assert.equal(slots.flat, true, `flat filter for ${label}`);
        if (t === 'studio') assert.equal(slots.garsonjera, true, `studio filter for ${label}`);
        if (t === 'business') assert.equal(slots.business, true, `business filter for ${label}`);
        if (t === 'plac') assert.equal(slots.plac, true, `plac filter for ${label}`);
      } else if (row.form === 'type_region') {
        const { reply, s } = await h.run(seed => { seed.slots.service = 'rent'; }, row.variant);
        const served = ebsIn(reply);
        assert.ok(served.includes(50), `serves the house EB 50 for ${label}: ${reply.slice(0, 220)}`);
        assert.ok(![79, 76, 70].some(eb => served.includes(eb)), `never serves the flats for ${label}: ${JSON.stringify(served)}`);
        assert.equal((s.slots as any).house, true, `house filter for ${label}`);
        assert.ok(!/спални соби|колку евра|буџет/iu.test(reply), `no discovery criteria for ${label}: ${reply.slice(0, 200)}`);
      } else if (row.form === 'previous_ref') {
        const { reply, s } = await h.run(seed => { seedCards(seed, [79, 76, 70]); seed.slots.service = 'rent'; }, row.variant);
        const served = ebsIn(reply);
        assert.ok(served.includes(50), `recall resolves the house EB 50 for ${label}: ${reply.slice(0, 220)}`);
        assert.ok(![79, 76, 70].some(eb => served.includes(eb)), `recall does not serve flats for ${label}: ${JSON.stringify(served)}`);
        assert.equal(s.slots.propertyId, 50, `resolved property id for ${label}`);
      } else if (row.form === 'availability') {
        const { replies, s } = await h.runSeq(seed => { seedCards(seed, [79, 76, 70]); seed.slots.service = 'rent'; }, [HOUSE_RECALL, row.variant]);
        const reply = replies[1] ?? '';
        assert.equal(s.slots.propertyId, 50, `availability target EB 50 for ${label}`);
        assert.match(reply, /сè уште|активна|достапн|слободн|available|free/iu, `availability answered for ${label}: ${reply.slice(0, 200)}`);
        assert.ok(!/спални соби|колку евра|буџет|bedrooms|budget/iu.test(reply), `availability does not ask discovery for ${label}: ${reply.slice(0, 200)}`);
      } else if (row.form === 'info') {
        const { replies, s } = await h.runSeq(seed => { seedCards(seed, [79, 76, 70]); seed.slots.service = 'rent'; }, [HOUSE_RECALL, row.variant]);
        const reply = replies[1] ?? '';
        assert.equal(s.slots.propertyId, 50, `info target EB 50 for ${label}`);
        assert.match(reply, /Евидентен број 50|EB 50|ЕБ 50/iu, `info serves EB 50 for ${label}: ${reply.slice(0, 220)}`);
        assert.match(reply, /74/iu, `info carries the house size for ${label}`);
        assert.ok(!/спални соби|колку евра|буџет|bedrooms|budget/iu.test(reply), `info does not ask budget for ${label}: ${reply.slice(0, 200)}`);
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('property-match reported replay: the house near the Catholic church is EB 50, not the flats', async () => {
  const h = makeClassHandler('ct-property-match-replay', V1_ROWS);
  const { reply, s } = await h.run(seed => { seedCards(seed, [79, 76, 70]); seed.slots.service = 'rent'; }, 'ИМАВТЕ ЕДНА КУЌА КАЈ КАТОЛИЧКА РЕОНОТ. ДАЛИ УШТЕ СЕ ИЗДАВА?');
  assert.match(reply, /Евидентен број 50/u, `serves EB 50: ${reply.slice(0, 240)}`);
  assert.ok(!/Евидентен број (?:79|76|70)/u.test(reply), `does not serve the apartments: ${reply.slice(0, 240)}`);
  assert.equal(s.slots.propertyId, 50);
});
