// THE [14:24] CAPTURE — «ИМАТЕ НАПЛАА ЗА ПОСЕТА ?» (one dropped «т»).
//
// What the operator saw: a plain "do you charge for the visit?" question was
// answered with the first persuasion rung («исклучително мал … би Ве замолила
// да размислите»).
//
// Why it broke, twice over:
//   1. THE CHARGE NOUN. The [01:23] fee-EXISTENCE family (a HAVE-word beside a
//      fee noun → fee.why, never a rung) knew only «такса»/«надомест».
//      «наплата» is the everyday charge noun — and it also carries the charge
//      stem NAG_CHARGE_STEM_RE, so arm 2 of detectFeeNag read the QUESTION as
//      an accusation. Correctly spelled «ИМАТЕ НАПЛАТА ЗА ПОСЕТА ?» laddered
//      too; the typo merely hid it from every deterministic lane.
//   2. THE TYPO. With the «т» missing there was no charge word at all, so no
//      fee lane claimed the turn, the classifier guessed a refusal and the
//      ladder burned a rung anyway.
//
// The fix is the family, not the row: the charge noun joins the existence
// frame, the nag stands down on that frame (unless a complaint / universal
// claim / negation rides it), and one-letter slips of the long fee nouns are
// read by fuzzyHasToken — the repo's one fuzzy rule, until now unused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InboundHandler } from '../src/handlers/inbound';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { SessionStore } from '../src/fsm/session';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { LandmarkService } from '../src/geo/landmarks';
import { Db } from '../src/store/db';
import { loadConfig } from '../src/config';
import { setLearnedBank } from '../src/data/responseBank';
import { detectFeeNag, detectFeeWhy, isFeeWhyExistFrame } from '../src/llm/deterministic';
import { resolveIntent } from '../src/handlers/router';

setLearnedBank({
  variants: () => [],
  addVariant: () => false,
  addExample: () => false,
  metric: () => {},
  retrieve: () => undefined,
} as any);

class FailingLlm { async complete(): Promise<string> { throw new Error('429 quota exhausted'); } }
class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  get healthy(): boolean { return true; }
}
const ROWS: Property[] = [
  { eb: 78, id: 78, location: 'Капиштец', price: 185000, service: 'buy', bedrooms: 3, size: '82 м²', address: 'Народен Фронт' },
];

function makeHandler(): { handler: InboundHandler; sessions: SessionStore; sent: string[] } {
  const cfg = loadConfig();
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new FakeProps(ROWS);
  const llm = new FailingLlm();
  const classifier = new Classifier(llm, cfg, properties);
  const responder = new Responder(llm, cfg);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({ cfg, db, sessions, classifier, responder, properties,
    appointments: new AppointmentStore(db), escalations: new EscalationStore(db),
    meta: new MetaStore(db), channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  return { handler, sessions, sent };
}

// THE RATIONALE COPY — the fee.why contract (filter/selection/real clients),
// never the persuasion. Same assertion family the [01:23] test pins.
const RATIONALE = /филт|селект|селекц|вистинск|сериоз(?:н|ен)|искрен/iu;

test('[14:24] the charge-noun existence question is fee.why, in every spelling and order', () => {
  // The capture row, both scripts, the reversed order, and the "li" shape.
  const rows = [
    'ИМАТЕ НАПЛАТА ЗА ПОСЕТА?',
    'ИМАТЕ НАПЛАА ЗА ПОСЕТА?',   // the capture: one dropped «т»
    'IMATE NAPLATA ZA POSETA ?',
    'IMATE NAPLAA ZA POSETA ?',   // the typo in Latin typing
    'ИМА ЛИ НАПЛАТА ЗА ПОСЕТА?',
    'DA LI IMATE NAPLATA ZA POSETA',
    'ЗА ПОСЕТА ИМАТЕ НАПЛАТА?',   // the noun before the HAVE-word
    'ИМАТЕ НАПЛАТУВАЊЕ ЗА ПОСЕТА?',
  ];
  for (const t of rows) {
    assert.equal(isFeeWhyExistFrame(t), true, `existence frame lost: ${t}`);
    assert.equal(detectFeeWhy(t), true, `fee.why lane lost: ${t}`);
    assert.equal(detectFeeNag(t), false, `a question about the fee burned a rung: ${t}`);
    // THE MIRROR MUST NAME THE LANE THE FSM SERVES. `fsmRequired` is true for
    // this family, so the fast intercept stands down; before the predict-only
    // row the mirror predicted FALLTHROUGH and the corrected serve logged as
    // route drift (the learning loop's gap on a lane that was just fixed).
    assert.equal(resolveIntent(t, 'closing'), 'FEE_WHY',
      `the mirror lost the lane the FSM serves: ${t}`);
  }
});

test('[14:24] the sibling lanes keep their own rungs', () => {
  // The amount ask ("what IS the fee") is not the existence question.
  assert.equal(detectFeeWhy('КОЛКУ Е НАПЛАТАТА ЗА ПОСЕТА?'), false,
    'the kolku amount ask belongs to the amount lane');
  // A refusal riding the same nouns is resistance, never explanation — in both
  // scripts, with and without a pay verb.
  assert.equal(detectFeeWhy('НЕ САКАМ ДА ПЛАТАМ НАПЛАТА ЗА ПОСЕТА'), false);
  for (const refusal of ['НЕ ТРЕБА НАПЛАТА', 'NE TREBA NAPLATA', 'НЕ ТРЕБА ТАКСА',
    'НЕ САКАМ НАПЛАТА ЗА ПОСЕТА', 'NE SAKAM NAPLATA ZA POSETA']) {
    assert.equal(detectFeeWhy(refusal), false, `a refusal fell into fee.why: ${refusal}`);
    assert.equal(detectFeeNag(refusal), true, `a refusal burned no rung: ${refusal}`);
  }
  // A negation appended to the existence shape keeps the nag lane.
  assert.equal(detectFeeNag('ИМАТЕ НАПЛАТА ЗА ПОСЕТА, НЕ САКАМ'), true,
    'the stand-down must not swallow a refusal');
  // …and a value complaint is not a question about existence.
  assert.equal(detectFeeNag('НАПЛАТАТА ЗА ПОСЕТА Е ПРЕВИСОКА'), true,
    'a value complaint about the charge must still climb');
});

test('[14:24] e2e: fee disclosed → "do you charge?" (and its typo) → rationale, no rung burned', async () => {
  for (const question of ['ИМАТЕ НАПЛАТА ЗА ПОСЕТА ?', 'ИМАТЕ НАПЛАА ЗА ПОСЕТА ?', 'IMATE NAPLATA ZA POSETA ?']) {
    const { handler, sessions, sent } = makeHandler();
    const chatId = 'naplata-exist';
    const send = async (m: string) => { await handler.handle('test', chatId, m); return sessions.get(chatId)!; };

    let s = await send('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 78');
    s = await send('DALI E SEUSTE DOSTAPEN ?');
    s = await send('KONTAKTIRAJTE GO I KAZETE MI');
    assert.equal(s.state, 'closing', 'contact order must land in closing');
    const feeAsk = sent[sent.length - 1] ?? '';
    assert.ok(feeAsk.includes('500 денари'), `expected fee disclosure, got: ${feeAsk}`);

    s = await send(question);
    const reply = sent[sent.length - 1] ?? '';
    // NEVER a second disclosure: the amount was already on the table.
    assert.ok(!reply.includes('500 денари') && !reply.includes('10 евра'),
      `existence question re-disclosed the fee (${question}): ${reply}`);
    assert.ok(RATIONALE.test(reply), `no filter rationale (${question}): ${reply}`);
    // THE COMPLAINT: the persuasion rung must not be burned by a question.
    assert.equal(s.slots.feeRejections ?? 0, 0,
      `a fee-existence question burned rung ${s.slots.feeRejections} (${question})`);
    assert.equal(s.state, 'closing', `the funnel left the fee question (${question})`);
    // THE SEPARATION, MEASURED: the prediction names FEE_WHY, and because the
    // row is predict-only the audit records `authorized = null` — the fast
    // path is NOT granted the turn (the FSM leg still serves it). Without this
    // the prediction would flip the executor into the fast intercept, whose
    // `!fsmRequired` guard is the behaviour we must preserve.
    assert.equal(s.lastTurn?.predicted, 'FEE_WHY',
      `the mirror never saw the FSM-served lane (${question})`);
    assert.equal(s.lastTurn?.authorized, null,
      `the prediction wrongly authorized the fast path (${question})`);
  }
});
