/**
 * GAP 5 — THE PRESENTATION-BATCH CLASS TABLE (Pattern 11, the pair rule).
 *
 * Every row is one structural form × lexicon variant × script × language ×
 * typo variant from data/lexicon-presentation-batch-typos.json. The matrix
 * below multiplies the answer forms by the remaining-set sizes 2, 6 and 20,
 * because the pair rule is a contract for EVERY served count, not one replay.
 *
 * Expected resolution:
 *   show_pair_answer / show_next_pair_answer
 *     → the next pair (exactly two properties), never the whole promise;
 *       the remainder count is N - 2 and the next promise carries the rest.
 *   unrelated_answer
 *     → the promise is not consumed and no promised cards are served.
 *
 * The reported replay is the row whose text is "ПОКАЖИ ГИ" with six remaining.
 * Written BEFORE any fix. On the current tree it must fail.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/config';
import { Db } from '../../src/store/db';
import { SessionStore, freshSession, ChatSession } from '../../src/fsm/session';
import { Classifier } from '../../src/llm/classify';
import { Responder } from '../../src/llm/respond';
import { PropertyService, Property } from '../../src/data/properties';
import { AppointmentStore } from '../../src/store/appointments';
import { EscalationStore } from '../../src/store/escalations';
import { MetaStore } from '../../src/store/meta';
import { ChannelRegistry } from '../../src/channels/types';
import { InboundHandler } from '../../src/handlers/inbound';
import { LandmarkService } from '../../src/geo/landmarks';
import { LlmClient } from '../../src/llm/types';
import {
  loadTypoFile, tableRows, detectScriptOf, ebsIn,
} from '../class-table-harness';

class FailingLlm implements LlmClient {
  async complete(): Promise<string> { throw new Error('429 quota exhausted'); }
}

const ROWS: Property[] = Array.from({ length: 24 }, (_, i) => {
  const n = i + 1;
  return {
    eb: n,
    id: n,
    location: 'Центар',
    address: `УЛ. ${n}`,
    price: 100000 + n * 1000,
    bedrooms: 2,
    sqm: 50,
    size: '50 м²',
    service: 'buy',
  } as Property;
});

class BatchProps extends PropertyService {
  constructor(private rows: Property[]) { super('http://fake-feed'); }
  async getAll(): Promise<Property[]> { return this.rows; }
  async getByEb(eb: number): Promise<Property | undefined> { return this.rows.find(r => r.eb === eb); }
  async getById(id: number): Promise<Property | undefined> { return this.rows.find(r => r.id === id); }
  async getAllEbs(): Promise<Set<number>> { return new Set(this.rows.map(r => r.eb)); }
  get healthy(): boolean { return true; }
}

const cfg = loadConfig();

function makeHandler(rows: Property[] = ROWS) {
  const db = new Db(':memory:');
  const sessions = new SessionStore(db);
  const properties = new BatchProps(rows);
  const channels = new ChannelRegistry();
  const sent: string[] = [];
  channels.register({ name: 'test', send: async (_c: string, text: string) => { sent.push(text); } });
  const handler = new InboundHandler({
    cfg, db, sessions,
    classifier: new Classifier(new FailingLlm(), cfg, properties),
    responder: new Responder(new FailingLlm(), cfg),
    properties,
    appointments: new AppointmentStore(db),
    escalations: new EscalationStore(db),
    meta: new MetaStore(db),
    channels,
    landmarks: new LandmarkService(db, { osm: false }),
  });
  let seq = 0;
  const run = async (
    seed: (s: ChatSession) => void,
    message: string,
  ): Promise<{ reply: string; s: ChatSession }> => {
    const chatId = `ct-batch-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return { reply: sent.join('\n'), s: sessions.get(chatId)! };
  };
  const start = (seed: (s: ChatSession) => void): string => {
    const chatId = `ct-batch-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    return chatId;
  };
  const say = async (chatId: string, message: string): Promise<string> => {
    sent.length = 0;
    await handler.handle('test', chatId, message);
    return sent.join('\n');
  };
  /** The class table drives the handler contract itself; the reported replay
   *  and the offer copy below drive the full InboundHandler.handle pipeline. */
  const resolve = async (
    seed: (s: ChatSession) => void,
    message: string,
  ): Promise<{ reply: string; s: ChatSession; handled: boolean }> => {
    const chatId = `ct-batch-${++seq}`;
    const s = freshSession('test', chatId);
    seed(s);
    sessions.set(s);
    sent.length = 0;
    const h = handler as unknown as {
      resolveActionProposal(session: ChatSession, chatId: string, text: string, gapMs: number): Promise<boolean>;
    };
    const handled = await h.resolveActionProposal(s, chatId, message, 1000);
    return { reply: sent.join('\n'), s: sessions.get(chatId)!, handled };
  };
  return { run, resolve, start, say, sessions };
}

/** The previous turn served the pair [1, 2]; N rows remain promised. */
function seedPromise(s: ChatSession, n: number): number[] {
  const promised = ROWS.slice(2, 2 + n).map(p => p.id);
  s.state = 'presentation';
  s.turnSeq = 3;
  s.slots.service = 'buy';
  s.slots.location = 'Центар';
  s.slots.currentBatch = [1, 2];
  s.slots.presentedIds = [1, 2];
  s.slots.askedEbs = [1, 2];
  s.slots.describedEbs = [1, 2];
  s.slots.servedSet = [1, 2];
  s.slots.lastServedEntities = [{ type: 'property', propertyId: 1 }, { type: 'property', propertyId: 2 }];
  s.slots.batchRemainder = {
    n,
    ids: [1, 2],
    noun: 'стан',
    plural: 'станови',
    pronoun: 'го',
    queue: [...promised],
  };
  s.pendingActionProposal = {
    action: 'present_set',
    question: `Има уште ${n} станови кои одговараат на Вашите барања. Дали би сакале да ги видите следните две?`,
    chatId: s.chatId,
    turnId: 3,
    expiresTurn: 12,
    expiresAt: Date.now() + 30 * 60_000,
    propertyIds: [...promised],
    promisedSet: [...promised],
    promisedAction: 'show_promised_set',
    source: 'promised_set',
  };
  return promised;
}

const file = loadTypoFile('presentation-batch');
const rows = tableRows(file);
const COUNTS = [2, 6, 20] as const;

test('presentation-batch class table: pair rule × served-count matrix', async () => {
  const h = makeHandler();
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      if (row.form === 'unrelated_answer') {
        const promised = ROWS.slice(2, 8).map(p => p.id);
        const { reply, s } = await h.resolve(s => seedPromise(s, 6), row.variant);
        for (const eb of promised) {
          assert.ok(!ebsIn(reply).includes(eb), `unrelated answer serves no promised card: ${label} → ${reply.slice(0, 200)}`);
        }
        assert.deepEqual(s.slots.currentBatch, [1, 2], `unrelated answer leaves the pair on the table: ${label}`);
        continue;
      }
      for (const n of COUNTS) {
        const promised = ROWS.slice(2, 2 + n).map(p => p.id);
        const { reply, s } = await h.resolve(seed => seedPromise(seed, n), row.variant);
        const served = ebsIn(reply);
        const expected = promised.slice(0, 2);
        assert.deepEqual([...served].sort((a, b) => a - b), [...expected].sort((a, b) => a - b),
          `pair rule for N=${n}: exactly the next pair is served: ${label} → ${reply.slice(0, 260)}`);
        assert.deepEqual(s.slots.currentBatch, expected,
          `currentBatch is the next pair for N=${n}: ${label}`);
        const remaining = n - 2;
        const promisedLeft = s.pendingActionProposal?.promisedSet?.length ?? 0;
        assert.equal(promisedLeft, remaining,
          `the remaining count is N-2 (N=${n}): ${label} → ${JSON.stringify(s.pendingActionProposal?.promisedSet)}`);
        if (remaining > 0) {
          assert.match(reply, new RegExp(`Има уште ${remaining} `, 'u'),
            `the next offer names the remaining count (N=${n}): ${label} → ${reply.slice(-300)}`);
          assert.equal(s.pendingActionProposal?.promisedAction, 'show_promised_set',
            `the next promise stays armed (N=${n}): ${label}`);
          assert.equal(s.pendingActionProposal?.promisedSet?.length, remaining,
            `the next promise carries the remainder (N=${n}): ${label} → ${JSON.stringify(s.pendingActionProposal?.promisedSet)}`);
        } else {
          // The served pair may still be recorded as the set on the table; what
          // must be gone is the remainder promise.
          assert.notEqual(s.pendingActionProposal?.promisedAction, 'show_promised_set',
            `no remainder promise after the last pair (N=${n}): ${label}`);
          assert.equal(s.pendingActionProposal?.promisedSet, undefined,
            `no remainder set after the last pair (N=${n}): ${label}`);
        }
      }
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 12).join('\n')}`);
});

test('presentation-batch reported replay: six remaining, "ПОКАЖИ ГИ" serves two and leaves four', async () => {
  const h = makeHandler();
  const row = rows.find(r => r.form === 'show_pair_answer' && r.variant === 'ПОКАЖИ ГИ');
  assert.ok(row, 'the reported replay row exists in the generated class table');
  const promised: number[] = [];
  const { reply, s } = await h.run((session) => {
    promised.push(...seedPromise(session, 6));
  }, 'ПОКАЖИ ГИ');
  assert.deepEqual(ebsIn(reply), [promised[0], promised[1]], `the reply serves the next pair: ${reply}`);
  assert.equal(s.pendingActionProposal?.promisedSet?.length, 4, 'the next promise has the four remaining rows');
});

test('presentation-batch offer copy: a batch with six left names six and asks a question', async () => {
  const h = makeHandler(ROWS.slice(0, 8));
  const chatId = h.start((s) => {
    s.state = 'discovery';
    s.slots.service = 'buy';
    s.slots.location = 'Центар';
  });
  let reply = await h.say(chatId, 'БАРАМ ДВОСОБЕН СТАН ВО ЦЕНТАР ЗА КУПУВАЊЕ ДО 200 000 ЕВРА');
  for (const answer of ['ДО 200 000 ЕВРА', 'СЕ ЕДНО КОЛКУ СОБИ']) {
    if ((h.sessions.get(chatId)!.slots.currentBatch?.length ?? 0) >= 2) break;
    reply = await h.say(chatId, answer);
  }
  assert.equal(h.sessions.get(chatId)!.slots.currentBatch?.length, 2, `a pair is served first: ${reply}`);
  assert.match(reply, /Има уште 6 станови/u, `the offer names the six remaining rows: ${reply}`);
  assert.match(reply, /(?:следните\s+(?:две|два)|next\s+(?:two|pair))/iu,
    `the offer asks for the next pair, not all six: ${reply}`);
  assert.match(reply, /\?$/u, `the offer ends with a question: ${reply}`);
});
