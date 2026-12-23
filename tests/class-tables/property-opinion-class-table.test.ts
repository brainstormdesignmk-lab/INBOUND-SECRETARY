/**
 * PROPERTY-STOCK OPINION CLASS TABLE.
 *
 * A client who comments on the GOOD or the BAD of the agency's property stock
 * is making a conversational remark, not a fee objection, not a search and
 * not a choice of one flat. The reported [19:21] turn is row 1 of the table:
 *   GI GLEDAV VASITE PONUDI I MORAM DA VI KAZAM IMATE INTERESNI PONUDI
 *
 * The class table is written BEFORE the fix. The approved reply pool is the
 * operator's verbatim wording + the three added operator variants; no Gemini
 * variants are part of it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler, seedProposal } from '../class-table-harness';
import { ChatSession } from '../../src/fsm/session';
import { resolveIntent } from '../../src/handlers/router';
import { detectFeeNag } from '../../src/llm/deterministic';
import { resolveSetMarker } from '../../src/llm/setReference';
import { seedVariants } from '../../src/data/responseBank';
import { FROZEN_BANK_KEYS, isExcludedFromEnrichment } from '../../src/store/bank';

const OPINION_KEY = 'remark.property.opinion';

const APPROVED_WORDINGS = [
  'Убавината е во очите на набљудувачот. Секоја недвижност има свои посебни карактеристики и квалитети.',
  'Секоја недвижност има свои посебни карактеристики. Кажете ми што точно барате за да Ве погодам.',
  'Секој простор е посебен на свој начин. Прашањето е кои се Вашите барања.',
  'Убавината е субјективна категорија. Каков простор Ви е потребен во моментов?',
];

const REPORTED = 'GI GLEDAV VASITE PONUDI I MORAM DA VI KAZAM IMATE INTERESNI PONUDI';

const OPINION_ROWS = [
  REPORTED,
  'ИМАТЕ ИНТЕРЕСНИ ПОНУДИ',
  'имате интересни понуди!',
  'VAŠITE PONUDI SE INTERESNI',
  'ВАШИТЕ ПОНУДИ СЕ УБАВИ',
  'IMATE UBAVI NEDVIZNOSTI',
  'УБАВИ ПОНУДИ ИМАТЕ',
  'VASATA PONUDA E ODLICNA',
  'ПОНУДИТЕ ВИ СЕ ОДЛИЧНИ',
  'VASITE PONUDI SE LOSI',
  'ВАШИТЕ ПОНУДИ СЕ ЛОШИ',
  'IMATE LOSI PONUDI',
  'ПОНУДАТА ВИ Е СЛАБА',
  'NE MI SE DOPAGJAAT VASITE PONUDI',
  'NE MI SE ДОПАЃААТ ВАШИТЕ НЕДВИЖНОСТИ',
  'VASITE STANOVI SE RUZNI',
  'IMATE BEZVEZNI PONUDI',
  'YOUR OFFERS ARE INTERESTING',
  'YOU HAVE NICE PROPERTIES',
  'YOUR LISTINGS ARE BAD',
];

const CONTROL_ROWS = [
  'DALI IMATE INTERESNI PONUDI?',
  'SAKAM INTERESNI PONUDI DO 100000 EVRA',
  'POKAZI MI GI VASITE PONUDI',
  'NE MI SE DOPAGJA STANOT',
  'OVA E INTERESNA PONUDA',
  'VASITE STANOVI SE SKAPI',
  'IMATE DOBRI USLOVI',
  'IMATE UBAVI SLIKI',
  'IMATE LI UBAVA GARSONJERA?',
  'DALI VASITE PONUDI SE DOBRI?',
  'NE PLATAM ZA POSETA',
];

const isApproved = (reply: string): boolean => APPROVED_WORDINGS.includes(reply.trim());

function funnelSnapshot(s: ChatSession): Record<string, unknown> {
  return {
    state: s.state,
    service: s.slots.service,
    propertyId: s.slots.propertyId,
    interestedPropertyId: s.slots.interestedPropertyId,
    presentedIds: s.slots.presentedIds ? [...s.slots.presentedIds] : undefined,
    currentBatch: s.slots.currentBatch ? [...s.slots.currentBatch] : undefined,
    feeRejections: s.slots.feeRejections ?? 0,
    provisionRejections: s.slots.provisionRejections ?? 0,
    feeExplained: s.slots.feeExplained,
    feeDisclosed: s.slots.feeDisclosed,
    viewingFeeAgreed: s.slots.viewingFeeAgreed,
    visitWanted: s.slots.visitWanted,
    visitEbs: s.slots.visitEbs ? [...s.slots.visitEbs] : undefined,
  };
}

test('property-stock opinion pool: the four approved wordings only, frozen', () => {
  assert.deepEqual(seedVariants(OPINION_KEY), APPROVED_WORDINGS);
  assert.equal(FROZEN_BANK_KEYS.has(OPINION_KEY), true, 'operator-approved pool is frozen');
  assert.equal(isExcludedFromEnrichment(OPINION_KEY), true, 'enrichment must not grow the pool');
  for (const text of APPROVED_WORDINGS) {
    assert.doesNotMatch(text, /надомест|такса|провиз|комиси|посет|разглед|цена|евра|денар|имот/iu,
      `approved wording must stay free of fee, visit, price and imot vocabulary: ${text}`);
  }
});

test('reported [19:21]: greeting then a property-stock opinion gets the beauty reply, not a fee line', async () => {
  const h = makeClassHandler('prop-opinion-reported');
  const { replies, s } = await h.runSeq(() => {}, ['ZDRAVO', REPORTED]);
  assert.ok(replies.length === 2 && replies[1], 'both turns replied');
  assert.equal(isApproved(replies[1]), true,
    `reported [19:21] must get one of the approved property-opinion wordings, got: ${replies[1]}`);
  assert.equal(s.state, 'idle', 'the greeting + opinion kept the session idle');
  assert.equal(s.slots.feeRejections ?? 0, 0, 'no visit-fee rung burned');
  assert.equal(s.slots.provisionRejections ?? 0, 0, 'no commission rung burned');
  assert.equal(s.slots.feeExplained, undefined, 'the mid-funnel fee explanation did not open');
  assert.equal(s.slots.propertyId, undefined, 'no flat was bound');
  assert.equal(s.slots.interestedPropertyId, undefined, 'no flat was marked as the subject');
});

test('property-stock opinion class table: all good/bad comment rows answer from the pool and change no funnel state', async () => {
  const h = makeClassHandler('prop-opinion-rows');
  const failures: string[] = [];
  for (const text of OPINION_ROWS) {
    let before: Record<string, unknown> | undefined;
    const { reply, s } = await h.run((session) => {
      before = funnelSnapshot(session);
    }, text);
    try {
      assert.equal(isApproved(reply), true,
        `expected an approved property-opinion reply, got: ${reply}`);
      assert.deepEqual(funnelSnapshot(s), before,
        'the opinion lane must not change state, slots, fee counters or visit fields');
      assert.doesNotMatch(reply, /надомест|такса|провиз|500|300 денари|симболичн/iu,
        'the reply must not be a fee explanation or persuasion line');
    } catch (e) {
      failures.push(`${JSON.stringify(text)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} opinion rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('property-stock opinion controls: questions, searches, specific flats, price/fee traffic never get the opinion reply', async () => {
  const h = makeClassHandler('prop-opinion-controls');
  const failures: string[] = [];
  for (const text of CONTROL_ROWS) {
    const { reply } = await h.run(() => {}, text);
    try {
      assert.equal(isApproved(reply), false,
        `innocent control must NOT get the property-opinion pool, got: ${reply}`);
    } catch (e) {
      failures.push(`${JSON.stringify(text)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} control rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('property-stock opinion leaves a pending action proposal and a late-funnel fee state untouched', async () => {
  const h = makeClassHandler('prop-opinion-invariants');

  let beforeProposal: ChatSession | undefined;
  const proposalRun = await h.run((s) => {
    seedProposal(s, [66, 78], 66);
    beforeProposal = {
      ...s,
      slots: { ...s.slots },
      pendingActionProposal: s.pendingActionProposal ? { ...s.pendingActionProposal } : undefined,
    } as ChatSession;
  }, 'IMATE LOSI PONUDI');
  assert.equal(isApproved(proposalRun.reply), true,
    `proposal-context comment gets the opinion pool, got: ${proposalRun.reply}`);
  assert.deepEqual(proposalRun.s.pendingActionProposal, beforeProposal?.pendingActionProposal,
    'an unrelated opinion must not clear or rewrite the pending proposal');
  assert.equal(proposalRun.s.state, 'presentation', 'state preserved');
  assert.deepEqual(proposalRun.s.slots.currentBatch, beforeProposal?.slots.currentBatch,
    'the table batch is preserved');
  assert.equal(proposalRun.s.slots.feeRejections ?? 0, 0, 'no fee rung burned');
  assert.equal(proposalRun.s.slots.provisionRejections ?? 0, 0, 'no commission rung burned');

  let beforeFee: Record<string, unknown> | undefined;
  const feeRun = await h.run((s) => {
    s.state = 'closing';
    s.slots.service = 'buy';
    s.slots.propertyId = 66;
    s.slots.interestedPropertyId = 66;
    s.slots.presentedIds = [66, 78];
    s.slots.currentBatch = [66, 78];
    s.slots.feeRejections = 2;
    s.slots.provisionRejections = 1;
    s.slots.feeDisclosed = true;
    s.slots.viewingFeeAgreed = false;
    beforeFee = funnelSnapshot(s);
  }, 'ВАШИТЕ ПОНУДИ СЕ ЛОШИ');
  assert.equal(isApproved(feeRun.reply), true,
    `closing-state opinion gets the opinion pool, got: ${feeRun.reply}`);
  assert.deepEqual(funnelSnapshot(feeRun.s), beforeFee,
    'a late-funnel opinion must not advance or reset the fee/commission counters or slots');
});

test('property-stock opinion: fee-universal boundary rejects ВАСИТЕ/НАСИТЕ but keeps real universal fee claims', () => {
  assert.equal(detectFeeNag(REPORTED, { feeContext: false }), false,
    'the reported comment is not a fee nag without a fee context');
  assert.equal(detectFeeNag(REPORTED), false,
    'the reported comment is not a fee nag');
  assert.equal(detectFeeNag('GI GLEDAV VASITE PONUDI'), false,
    'ВАСИТЕ is not the universal quantifier СИТЕ');
  assert.equal(detectFeeNag('GI GLEDAV NASITE PONUDI'), false,
    'НАСИТЕ is not the universal quantifier СИТЕ');
  assert.equal(detectFeeNag('VASITE PONUDI SE INTERESNI'), false,
    'a good comment about your offers is not fee resistance');
  assert.equal(detectFeeNag('SITE AGENCII PRAVAT POSETI BESPLATNO'), true,
    'real universal fee claim stays a nag');
  assert.equal(detectFeeNag('NIKOJ NE ZEMA PARI ZA POSETA?'), true,
    'real universal fee claim stays a nag');
  assert.equal(detectFeeNag('SITE DRUGI AGENCII NE ZEMAAT PARI ZA POSETA'), true,
    'real universal comparison stays a nag');
  assert.equal(detectFeeNag('SAMO VIE ZEMATE PARI ZA POSETA'), true,
    'only-you fee claim stays a nag');
});

test('sibling boundary: ВАСИТЕ/НАСИТЕ is not the СИТЕ set marker, while a real СИТЕ marker still resolves', () => {
  const vs = resolveSetMarker('VASITE STANOVI SE RUZNI');
  assert.notEqual(vs?.matched, 'сите',
    'ВАСИТЕ inside ВАСИТЕ СТАНОВИ is not the quantifier СИТЕ');
  assert.notEqual(vs?.form, 'quantifier', 'the comment is not a quantifier marker');
  const reported = resolveSetMarker(REPORTED);
  assert.notEqual(reported?.matched, 'сите', 'the reported comment names no СИТЕ marker');
  assert.equal(reported?.form, undefined, 'the reported comment names no served-set marker');
  assert.deepEqual(resolveSetMarker('POKAZI GI SITE'),
    { size: 'any', form: 'quantifier', matched: 'сите', strong: true },
    'a real СИТЕ marker keeps its resolution');
});

test('router mirror: stock opinion is REMARK, and control rows are not REMARK', () => {
  for (const text of [REPORTED, 'IMATE INTERESNI PONUDI', 'VASITE PONUDI SE LOSI', 'YOUR OFFERS ARE INTERESTING']) {
    assert.equal(resolveIntent(text, 'idle'), 'REMARK',
      `router mirror must predict REMARK for: ${text}`);
  }
  for (const text of CONTROL_ROWS) {
    assert.notEqual(resolveIntent(text, 'idle'), 'REMARK',
      `control must not be predicted as REMARK: ${text}`);
  }
});
