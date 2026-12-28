/**
 * CLASS — LIST BY SQUARE METERS (the [10:39] capture).
 *
 * After the last flat was shown, `currentBatch` held only EB 57 while the
 * served list was [42, 59, 57]. «DAJ MI LISTA NA M2» was answered with the
 * owner-price policy and «LISTA PO KVADRATURA KAKO KRITERIUM» with the
 * no-match line. Both turns must sort the whole served set by area (m²) and
 * state the area direction.
 *
 * Every row is a structural form × lexicon variant × script × language × typo
 * variant from data/lexicon-list-by-square-meters-typos.json.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Property } from '../../src/data/properties';
import type { ChatSession } from '../../src/fsm/session';
import { loadTypoFile, tableRows, detectScriptOf, makeClassHandler, ebsIn } from '../class-table-harness';

const SQM_ROWS: Property[] = [
  { eb: 42, id: 42, location: 'Центар', address: 'Центар', price: 1000, bedrooms: 0, sqm: 126, size: '126 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 59, id: 59, location: 'Центар', address: 'Центар', price: 950, bedrooms: 0, sqm: 105, size: '105 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
  { eb: 57, id: 57, location: 'Центар', address: 'Строг Центар', price: 1000, bedrooms: 0, sqm: 95, size: '95 м²', service: 'rent', business: true, details: 'деловен простор', features: [], lat: 41.9970, lon: 21.4160 },
];

const rows = tableRows(loadTypoFile('list-by-square-meters'));
const ALL = [42, 59, 57];

function seedAfterLastOne(s: ChatSession): void {
  s.state = 'presentation';
  s.slots.service = 'rent';
  s.slots.business = true;
  s.slots.location = 'Центар';
  s.slots.currentBatch = [57];
  s.slots.presentedIds = [...ALL];
  s.slots.askedEbs = [...ALL];
  s.slots.describedEbs = [...ALL];
  s.slots.servedSet = [...ALL];
  s.slots.propertyHistory = [...ALL];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 57 }];
  s.slots.propertyId = 57;
  s.slots.interestedPropertyId = 57;
  s.slots.askedEb = 57;
  s.turnSeq = 8;
  s.pendingActionProposal = {
    action: 'price_per_m2_list',
    question: 'Целата листа досега (3): ЕБ 42 · ЕБ 59 · ЕБ 57\n\nАко сакате, можам да Ви дадам цена за м² за сите станови од листата.',
    chatId: s.chatId,
    turnId: 7,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...ALL],
    promisedSet: [...ALL],
    promisedAction: 'price_per_m2_list',
    source: 'served_set',
  };
}

function expectedOrder(form: string): number[] {
  const byEb = new Map(SQM_ROWS.map(p => [p.eb, p]));
  const ids = [...ALL];
  ids.sort((a, b) => {
    const av = byEb.get(a)!.sqm ?? Number.POSITIVE_INFINITY;
    const bv = byEb.get(b)!.sqm ?? Number.POSITIVE_INFINITY;
    if (av === bv) return 0;
    return form === 'sqm_desc' ? bv - av : av - bv;
  });
  return ids;
}

test('list-by-square-meters class table: every row sorts the full served set by area and states the direction', async () => {
  assert.ok(rows.length > 0, 'the generated class table has rows');
  const h = makeClassHandler('ct-list-by-sqm', SQM_ROWS);
  const failures: string[] = [];
  const origLog = console.log;
  console.log = () => { /* quiet the per-turn stream for the table loop */ };
  try {
    for (const row of rows) {
      const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
      try {
        assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
        assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
        const expected = expectedOrder(row.form);
        const { reply, s } = await h.run(seedAfterLastOne, row.variant);
        assert.deepEqual(s.slots.currentBatch, expected,
          `the whole served list is sorted by m² for ${label}: ${JSON.stringify(s.slots.currentBatch)}`);
        assert.deepEqual(ebsIn(reply), expected,
          `the reply serves the sorted cards for ${label}: ${reply.slice(0, 300)}`);
        const dirCopy = row.form === 'sqm_desc'
          ? /од најголема до најмала квадратура/u
          : /од најмала до најголема квадратура/u;
        assert.match(reply, dirCopy,
          `the area direction is stated for ${label}: ${reply.slice(0, 180)}`);
        assert.doesNotMatch(reply, /Сопственикот е оној кој|немам соодветна опција/iu,
          `never the owner-price/no-match drift for ${label}: ${reply.slice(0, 240)}`);
      } catch (e) {
        failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    console.log = origLog;
  }
  assert.equal(failures.length, 0, `${failures.length}/${rows.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('list-by-square-meters reported replay: both [10:39] phrasings sort [42, 59, 57] by m² ascending', async () => {
  const h = makeClassHandler('ct-list-by-sqm-replay', SQM_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    for (const text of ['DAJ MI LISTA NA M2', 'LISTA PO KVADRATURA KAKO KRITERIUM']) {
      const { reply, s } = await h.run(seedAfterLastOne, text);
      assert.deepEqual(s.slots.currentBatch, [57, 59, 42], `${text}: sorted currentBatch`);
      assert.deepEqual(ebsIn(reply), [57, 59, 42], `${text}: sorted cards: ${reply.slice(0, 300)}`);
      assert.match(reply, /од најмала до најголема квадратура/u, `${text}: area copy: ${reply.slice(0, 180)}`);
      assert.doesNotMatch(reply, /Сопственикот е оној кој|немам соодветна опција/iu, `${text}: no drift: ${reply.slice(0, 220)}`);
    }
  } finally {
    console.log = origLog;
  }
});

test('list-by-square-meters reported replay 13:31: «po kvadratura, od najmал do najgolem» sorts both directions', async () => {
  // The operator's 13:31 capture: the old class table only carried the 10:39
  // phrasings; the «po kvadratura + direction» family was not in the grammar,
  // so the turn said «Моментално немам соодветна опција». This replay pins the
  // field sentence and its reverse, plus the bare m2 phrasing.
  const h = makeClassHandler('ct-list-by-sqm-capture', SQM_ROWS);
  const origLog = console.log;
  console.log = () => { /* quiet */ };
  try {
    const cases: Array<{ text: string; order: number[]; copy: RegExp }> = [
      {
        text: 'NAPRAVI LISTA PO KVADRATURA, OD NAJMAL DO NAJGOLEM',
        order: [57, 59, 42],
        copy: /од најмала до најголема квадратура/u,
      },
      {
        text: 'NAPRAVI LISTA PO KVADRATURA, OD NAJGOLEM DO NAJMAAL',
        order: [42, 59, 57],
        copy: /од најголема до најмала квадратура/u,
      },
      {
        text: 'DAJ MI LISTA NA M2',
        order: [57, 59, 42],
        copy: /од најмала до најголема квадратура/u,
      },
    ];
    for (const c of cases) {
      const { reply, s } = await h.run(seedAfterLastOne, c.text);
      assert.deepEqual(s.slots.currentBatch, c.order,
        `${c.text}: sorted currentBatch (the whole served set): ${JSON.stringify(s.slots.currentBatch)}`);
      assert.deepEqual(ebsIn(reply), c.order, `${c.text}: sorted cards: ${reply.slice(0, 320)}`);
      assert.match(reply, c.copy, `${c.text}: area direction copy: ${reply.slice(0, 200)}`);
      assert.doesNotMatch(reply, /Моментално немам соодветна опција|Сопственикот е оној кој/iu,
        `${c.text}: never no-suitable-option or owner-price drift: ${reply.slice(0, 240)}`);
    }
  } finally {
    console.log = origLog;
  }
});
