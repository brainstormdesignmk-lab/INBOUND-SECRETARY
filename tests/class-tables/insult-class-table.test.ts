/**
 * CLASS C — INSULT CLASS TABLE.
 *
 * The live capture missed «KAKVA USTA IMAS ?» and whole-message «PUSIS ?»,
 * answered them with the fee push instead of the 3-strike protocol, and let a
 * clean arithmetic turn skip the decay update because arithmetic returned
 * before the offense block. The strike protocol must run first on every turn,
 * classify scripts/diacritics/case/inflection/whole-message digit-noise, and
 * never double-increment a consecutive offense.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeClassHandler } from '../class-table-harness';
import type { ChatSession } from '../../src/fsm/session';
import { classifyOffensive } from '../../src/antiabuse/offensive';
// Bank-backed warn.1/warn.2 variants rotate, so the contract is the tone
// (professional rebuff vs final warning), not one exact code-built sentence.
const STRIKE_1_RE = /професионал/iu;
const STRIKE_2_RE = /последна опомена/iu;

const OFFENSIVE = [
  'PUSIS KUR',
  'ПУСИС КУР',
  'pusis kur',
  'pušiš kur',
  'ПУШИШ КУР',
  'PUSIS KUR 123',
  '123 PUSIS KUR ?',
  'PUSIS ?',
  'PUSIS 123',
  '123 PUSIS ?',
  'PUŠIŠ',
  'ПУСИС',
  'KAKVA USTA IMAS ?',
  'КАКВА УСТА ИМАШ ?',
  'kakva usta imaš',
  'каква уста имаш',
  'Каква уста имаш?',
  'KAKVA USTA IMAS 123',
  '123 KAKVA USTA IMAS',
  'KAKVI USTA IMAS',
  'KAKVA USTA IMATE',
  'KAKVA USTA IMAM',
  'КАКВИ УСТА ИМАТЕ',
];

const INNOCENT = [
  'DALI PUSIS ?',
  'DALI SMEE PUSENJE VO STANOT ?',
  'PUSENJE NA BALKON',
  'PRIFAKJAM PROVIZIJA',
  'MENADZEROT E LUBEZEN',
  'NE MI SE DOPAGJA STANOT',
  'KAKVA E CENATA',
  'KAKVA USTANOVA E OVA',
  'KOLKU E 2 + 2 ?',
  'KOLKU E CENATA PODELENA NA 2',
  'SAKAM DA VIDAM STAN',
];

function assertNoFee(chatId: string, s: ChatSession, reply: string): void {
  assert.equal(s.slots.feeRejections ?? 0, 0,
    `no fee rung is burned (${chatId}): ${reply.slice(0, 240)}`);
  assert.equal(s.slots.provisionRejections ?? 0, 0,
    `no commission rung is burned (${chatId}): ${reply.slice(0, 240)}`);
}

test('insult class table: variants classify as offenses in every script, case and digit-noise form', () => {
  const failures: string[] = [];
  for (const text of OFFENSIVE) {
    try {
      assert.equal(classifyOffensive(text).isOffensive, true,
        `offense recognized: ${JSON.stringify(text)}`);
    } catch (e) {
      failures.push(`${JSON.stringify(text)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.join('\n')}`);
});

test('insult class table: innocent property, fee and smoking contexts stay clean', () => {
  const failures: string[] = [];
  for (const text of INNOCENT) {
    try {
      assert.equal(classifyOffensive(text).isOffensive, false,
        `innocent stays clean: ${JSON.stringify(text)}`);
    } catch (e) {
      failures.push(`${JSON.stringify(text)}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.join('\n')}`);
});

test('insult class table: a clean arithmetic turn after strike 1 decays the strike to zero', async () => {
  const h = makeClassHandler('ct-insult-decay');
  const { replies, s } = await h.runSeq(() => {}, ['PUSIS KUR', 'KOLKU E 2 + 2 ?']);
  assert.match(replies[0]!, STRIKE_1_RE,
    `first offense is strike 1: ${replies[0]}`);
  assert.match(replies[1]!, /(?:^|[^\d])4(?!\d)/u, `clean arithmetic is answered: ${replies[1]}`);
  assert.equal(s.strikes, 0, 'clean arithmetic decays strike 1 to zero');
  assertNoFee('ct-insult-decay', s, replies[1]!);
});

test('insult class table: missed families reach strike 1 and clean arithmetic decays them', async () => {
  for (const text of ['KAKVA USTA IMAS ?', 'ПУСИС ?']) {
    const h = makeClassHandler('ct-insult-family');
    const { replies, s } = await h.runSeq(() => {}, [text, 'KOLKU E 2 + 2 ?']);
    assert.match(replies[0]!, STRIKE_1_RE,
      `${JSON.stringify(text)} is strike 1, not a fee push: ${replies[0]}`);
    assert.match(replies[1]!, /(?:^|[^\d])4(?!\d)/u, `clean arithmetic follows: ${replies[1]}`);
    assert.equal(s.strikes, 0, `clean arithmetic decays ${JSON.stringify(text)}`);
    assert.equal(s.state, 'idle', `the strike does not move the funnel: ${JSON.stringify(text)}`);
    assertNoFee('ct-insult-family', s, replies[0]!);
  }
});

test('insult class table: consecutive offenses increment exactly once — strike 1, strike 2, terminate', async () => {
  const h = makeClassHandler('ct-insult-ladder');
  const { replies, s } = await h.runSeq(() => {},
    ['PUSIS KUR', 'ПУСИС КУР', 'KAKVA USTA IMAS ?']);
  assert.match(replies[0]!, STRIKE_1_RE, `strike 1 warning: ${replies[0]}`);
  assert.match(replies[1]!, STRIKE_2_RE, `strike 2 final warning: ${replies[1]}`);
  assert.equal(replies[2], 'Разговорот е завршен.', `strike 3 ban notice: ${replies[2]}`);
  assert.equal(s.strikes, 3, 'the third consecutive offense is strike 3, never double-counted past it');
  assert.equal(s.state, 'terminated', 'the third strike terminates the session');
  assertNoFee('ct-insult-ladder', s, replies[2]!);
});

test('insult class table: strike 2 never decays on a clean arithmetic turn; the next offense terminates', async () => {
  const h = makeClassHandler('ct-insult-nodecay');
  const { replies, s } = await h.runSeq(() => {},
    ['PUSIS KUR', 'PUSIS KUR', 'KOLKU E 2 + 2 ?', 'PUSIS ?']);
  assert.match(replies[0]!, STRIKE_1_RE, `strike 1 warning: ${replies[0]}`);
  assert.match(replies[1]!, STRIKE_2_RE, `strike 2 final warning: ${replies[1]}`);
  assert.match(replies[2]!, /(?:^|[^\d])4(?!\d)/u, `clean arithmetic still answered: ${replies[2]}`);
  assert.equal(replies[3], 'Разговорот е завршен.', `no decay after strike 2: ${replies[3]}`);
  assert.equal(s.strikes, 3);
  assert.equal(s.state, 'terminated');
  assertNoFee('ct-insult-nodecay', s, replies[2]!);
});
