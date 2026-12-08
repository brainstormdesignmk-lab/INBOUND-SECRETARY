/**
 * FIELD CAPTURE [2026-12-01] — «ВО СРЕДА ОД 5 НЕГДЕ», the echoed sentence, and
 * the stagger question asked BEFORE the owners were heard.
 *
 * The operator's words (2026-12-02):
 *   • «SHE SHOULD ASK FOR PHRASES THAT DON'T DEFINE THE CORRECT TIME — NEGDE IS
 *     APPROXIMATE. IF HE SAYS 5 SHE MUST ASK FOR THAT TIME FIRST.»
 *   • «SHE SHOULD WORK IT OUT WITH THE OWNERS FIRST AND THEN INFORM THE CLIENT.
 *     THEN IF HE HAS COMPLAINTS RESTART THE PING PONG AGAIN.»
 *
 * The live conversation (`chat_log` rows 159–166 of `client-1@1w1ls`):
 *
 *   [159] ДОБРО . ОД ОВИЕ ШТО МИ ГИ ПОКАЖА САКАМ ДА ГИ ВИДАМ 53 , 66 И 88
 *         КОГА БИ МОЖЕЛО ДА СЕ НАПРАВИ ТОА …            (no term in it)
 *   [164] АКО МОЖЕ СИТЕ БИ ГИ ПОСЕТИЛ ЕДЕН ПОЕДЕН
 *         ВО СРЕДА ОД 5 НЕГДЕ
 *      ← «Значи, посетата ја договарам за ДОБРО . ОД ОВИЕ ШТО МИ ГИ ПОКАЖА
 *         САКАМ ДА ГИ ВИДАМ 53 , 66 И 88 КОГА БИ МОЖЕЛО Д. Дали Ви одговара
 *         тој термин?»   — turn 159's sentence, echoed, no day and no hour
 *   [165] MI ODGOVARA VO SREDA VO 5
 *      ← «…предвидов последователни термини … 17:00 и 18:00 и 20:00. Дали Ви
 *         одговара вака?»   — a stagger NO owner had confirmed yet
 *   [166] DA
 *      ← «Јас моментално го контактам сопственикот…»   — the yes answered nothing
 *
 * Three causes, each fixed at its seam:
 *   1. a PROSE SENTENCE was stored as `slots.visitTime` (the brain's visitTime
 *      field passed `isValidVisitTime` because the sentence merely contained a
 *      clock-ish token), and `termOnFileAsk` echoes an unparseable slot raw.
 *   2. «НЕГДЕ» is an APPROXIMATE hour — «од 5 негде» must be confirmed as 17:00
 *      (or re-asked) before any owner is troubled.
 *   3. the client was asked to approve an hour sequence that the owners had not
 *      agreed to; his «DA» then fell through to a generic owner-check ack.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { SessionStore, freshSession } from '../src/fsm/session';
import { Classifier } from '../src/llm/classify';
import { Responder } from '../src/llm/respond';
import { PropertyService, Property } from '../src/data/properties';
import { AppointmentStore } from '../src/store/appointments';
import { EscalationStore } from '../src/store/escalations';
import { MetaStore } from '../src/store/meta';
import { ChannelRegistry } from '../src/channels/types';
import { InboundHandler } from '../src/handlers/inbound';
import { LlmClient } from '../src/llm/types';

const cfg = loadConfig();

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('probe: LLM disabled'); }
}

const EBS = [53, 66, 88];
const ROWS: Property[] = EBS.map(eb => ({
  eb, id: eb, location: 'Аеродром', address: `Улица ${eb}`, price: 100000 + eb * 100,
  bedrooms: 2, sqm: 60, size: '60 м²', service: 'buy',
} as Property));

class FakeProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id || r.eb === id); }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  get healthy(): boolean { return true; }
}

function makeHandler() {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const properties = new FakeProps(ROWS);
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db), meta: new MetaStore(db), channels,
  });
  const chatId = 'visit-1201';
  const state = () => sessions.get(chatId)!;
  const seed = (visitTime?: string) => {
    const s = freshSession('test', chatId);
    s.state = 'visit_scheduling';
    s.slots.service = 'buy';
    s.slots.currentBatch = EBS;
    s.slots.presentedIds = EBS;
    s.slots.viewingFeeAgreed = true;
    s.slots.feeDisclosed = true;
    s.slots.visitWanted = true;
    s.slots.visitEbs = EBS;
    s.slots.name = 'ЦАНКО';
    s.slots.phone = '076 895 674';
    if (visitTime !== undefined) s.slots.visitTime = visitTime;
    sessions.set(s);
  };
  const say = async (m: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, m);
    return sent.at(-1) ?? '';
  };
  const ownerSays = async (m: string): Promise<string> => {
    sent.length = 0;
    const r = await handler.ownerMessage(chatId, m);
    await new Promise(res => setTimeout(res, 120));
    return r.replyText ?? sent.at(-1) ?? '';
  };
  const pending = (): number[] => {
    const agent = (handler as unknown as { ownerAgent?: { pendingEbs?: (c: string) => number[] } }).ownerAgent;
    return agent?.pendingEbs?.(chatId) ?? [];
  };
  return { handler, sessions, sent, chatId, state, seed, say, ownerSays, pending };
}

const LIVE_DAY_TERM = 'АКО МОЖЕ СИТЕ БИ ГИ ПОСЕТИЛ ЕДЕН ПОЕДЕН\nВО СРЕДА ОД 5 НЕГДЕ';
const STALE_PROSE = 'ДОБРО . ОД ОВИЕ ШТО МИ ГИ ПОКАЖА САКАМ ДА ГИ ВИДАМ 53 , 66 И 88\nКОГА БИ МОЖЕЛО Д';

test('[12:01] a prose sentence on file is never echoed back as the term', async () => {
  const h = makeHandler();
  h.seed(STALE_PROSE);
  const reply = await h.say(LIVE_DAY_TERM);
  assert.doesNotMatch(reply, /ДОБРО\s*\.\s*ОД ОВИЕ/u,
    `the client's own earlier sentence is not the term: ${reply}`);
  assert.doesNotMatch(reply, /посетата ја договарам за [^.]*САКАМ/u,
    `no raw sentence behind «договарам за»: ${reply}`);
  // The message HE just sent carries the day and the hour — the reply is about
  // that term (17:00, Wednesday), not about the stale slot.
  assert.match(reply, /(?:17:00|среда|Среда)/u, `the live term is the subject: ${reply}`);
  assert.match(reply, /\?/u, `the turn asks something: ${reply}`);
});

test('[12:01] «негде» is an APPROXIMATE hour — the exact clock is confirmed first', async () => {
  const h = makeHandler();
  h.seed();
  const reply = await h.say(LIVE_DAY_TERM);
  assert.equal(h.pending().length, 0,
    `no owner is troubled about an approximate hour: ${JSON.stringify(h.pending())}`);
  assert.match(reply, /17:00/u, `the hour he named is the one to confirm: ${reply}`);
  assert.match(reply, /точн|дали/iu, `it asks for that exact time: ${reply}`);
  assert.equal(h.state().slots.visitPlan, undefined, 'no route is started yet');
});

test('[12:01] owners are asked BEFORE the client hears a stagger', async () => {
  const h = makeHandler();
  h.seed('Среда, 02.12.2026 во 17:00');
  const reply = await h.say('MI ODGOVARA VO SREDA VO 5');
  // ONE OWNER AT A TIME (the owner's 2026-12-07 protocol): the first stop in
  // HIS order is asked, and each verdict releases the next question — the
  // round is no longer a burst. The client still hears only a holding line,
  // never a stagger no owner has confirmed (the [12:01] contract this test
  // exists for).
  assert.deepEqual(h.pending(), [53],
    `the first owner only is asked: ${JSON.stringify(h.pending())}`);
  assert.doesNotMatch(reply, /Дали Ви одговара вака/u,
    `no approval question about an unconfirmed stagger: ${reply}`);
  assert.match(reply, /договарам|известам/u, `a holding line instead: ${reply}`);
});

test('[12:01] his «ДА» to the confirmed hour starts the owners', async () => {
  const h = makeHandler();
  h.seed();
  const ask = await h.say(LIVE_DAY_TERM);
  assert.equal(h.pending().length, 0, `nobody is asked before he confirms the hour: ${ask}`);
  await h.say('DA');
  // The yes answers the hour the ask named — the route goes out on 17:00.
  // ONE OWNER AT A TIME: 53 (the first in his order) is asked now; the next
  // question waits for his answer.
  assert.deepEqual(h.pending(), [53],
    `the confirmed hour releases the first owner: ${JSON.stringify(h.pending())}`);
  assert.match(h.state().slots.visitTime ?? '', /17:00/u,
    `the confirmed instant is the term: ${h.state().slots.visitTime}`);
});

test('[12:01] the complete list reaches the client once every owner answered', async () => {
  const h = makeHandler();
  h.seed('Среда, 02.12.2026 во 17:00');
  await h.say('MI ODGOVARA VO SREDA VO 5');
  await h.ownerSays('MOZE');
  await h.ownerSays('MOZE');
  const last = await h.ownerSays('MOZE');
  for (const eb of EBS) {
    assert.match(last, new RegExp(`Евидентен број ${eb}`), `the plan names EB ${eb}: ${last}`);
  }
  assert.equal(h.state().state, 'time_confirm', 'the whole route is put to him for one yes');
});
