import { OwnerStore, OwnerStatus } from '../store/owners';
import { EventStore } from '../store/events';

// THE CONTRACT. Lina's LLM never decides availability — the OwnerAgent does.
// Phase 1: local (deterministic from the owners table) or deferred (TUI /owner commands).
// Phase 2: Hermes answers the same interface via the events bus.
export type OwnerAnswerType =
  | 'available'
  | 'not_available'
  | 'sold'
  | 'price_changed'
  | 'price_same'
  | 'time_accepted'
  | 'time_not_accepted'
  | 'time_changed'
  | 'no_answer';

export interface OwnerVerdict {
  /** `available` = the owner answered the AVAILABILITY half only («DOSTAPNA E
   *  DA»): the flat is free, the term is still open. It must never finalize a
   *  visit — the handler serves the availability ack and keeps the check open
   *  (the [23:41] contract). It exists so a caller that parses owner text
   *  OUTSIDE this repo (Hermes, a channel bot) has an honest shape to send
   *  instead of forcing a half-answer into `ok` (which means "agreed") or
   *  `counter` (which means "refused"). */
  status: 'ok' | 'counter' | 'gone' | 'available';
  ownerTime?: string; // counter-proposal, e.g. 'Петок 11.06.2026 во 18:30'
  /** The counter proposes a DAY with any hour accepted ("КЕ МОРа во сабота,
   *  било кое време") — the relay must ask the client to precise the exact
   *  clock instead of treating the day as a fixed term. */
  canAcceptWholeDay?: boolean;
  note?: string;
  /** New price the owner dictates (EUR) — the price can change, the owner is
   *  the source of truth. The handler stores it so Hermes corrects the public
   *  app (Lovable/Cloudflare) and relays the change to the client. */
  price?: number;
  /** THE OWNER'S EXTRA CONDITIONS, in his own words (the operator's 2026-11-12
   *  request): a deposit, the first month's rent, an advance — everything he
   *  attaches to his yes besides the term. Without this they died in the
   *  parser: the client booked a viewing under conditions he had never heard,
   *  and the operator only saw them in the owner's message. The handler
   *  relays them to the client BEFORE the visit is locked, and (like a moved
   *  price) the booking stays the CLIENT's decision. */
  conditions?: string[];
  /** CLASS owner-answer-workflow: the parsed owner-answer type. Present on
   *  every answer that came through the shared grammar; absent on synthetic
   *  verdicts (e.g. Hermes' legacy `{status:'available'}` shape). */
  answerType?: OwnerAnswerType;
  /** The structural form from the class grammar (available_still, sold, …). */
  answerForm?: string;
  /** The owner's raw answer, preserved on the owner-check answered record. */
  answerText?: string;
  /** A new time the owner named in a time_changed answer (normalised HH:MM). */
  answerTime?: string;
  /** CLASS owner-price-change: did the owner's message actually answer the
   *  proposed visit term in the same breath as the price change? Only an
   *  explicit yes/no/counter answers it; a price-only sentence is
   *  `unaddressed` and the client must not hear any confirmation until the
   *  owner answers the term (the operator's 2026-12-29 rule). */
  termDecision?: 'confirmed' | 'negated' | 'counter' | 'unaddressed';
}

export interface OwnerAgent {
  readonly name: string;
  /** `askText` is the owner-facing ask Lina already composed for this check (the
   *  bank-served owner.ask / follow-up line). It rides the pending-check event
   *  so a remote deliverer (Hermes, /hermes/v1/work) sends LINA'S wording, not a
   *  re-composition of its own — one copy source for the owner channel. */
  check(chatId: string, eb: number, proposedTime: string, askText?: string): Promise<OwnerVerdict>;
}

function verdictFor(status: OwnerStatus, proposedTime: string, note?: string): OwnerVerdict {
  switch (status) {
    case 'sold':
      return { status: 'gone', note: note || 'недвижноста е продадена' };
    case 'rented':
      return { status: 'gone', note: note || 'недвижноста е издадена' };
    case 'under_option':
      return { status: 'gone', note: note || 'недвижноста е под опција — за жал не е достапна за посета во моментов' };
    case 'unknown':
      return { status: 'counter', ownerTime: undefined, note: note || 'сопственикот допрва треба да потврди термин' };
    case 'available':
    default:
      return { status: 'ok', ownerTime: proposedTime };
  }
}

/** Deterministic backend — placeholder for Hermes. Resolves instantly from the owners table. */
export class LocalOwnerAgent implements OwnerAgent {
  readonly name = 'local';

  constructor(private owners: OwnerStore, private events: EventStore) {}

  async check(chatId: string, eb: number, proposedTime: string, _askText?: string): Promise<OwnerVerdict> {
    const requestId = this.events.insert('owner_check_requested', chatId, eb, { proposedTime });
    const row = this.owners.get(eb);
    const status: OwnerStatus = row?.status ?? 'available'; // lazy default
    const verdict = verdictFor(status, proposedTime, row?.note);
    // The answer is immediate, so the check was NEVER waiting: leaving the
    // request pending made /hermes/v1/work list every check the local agent ever
    // answered as outstanding work for Hermes. A request row means "waiting".
    this.events.resolve(requestId);
    this.events.insert('owner_check_result', chatId, eb, { ...verdict, source: 'local' });
    return verdict;
  }
}

/**
 * Deferred backend for the interactive TUI: Lina says "ќе Ве известам штом потврдам"
 * and waits. The user answers with /owner <eb> ok|sold|rented|counter <time> —
 * the same seam Hermes will use in phase 2.
 */
/** What a timed-out owner check looks like to the entry point that owns the
 *  operator channel. The check itself STAYS PENDING (a late answer is still
 *  welcome); the hook exists so the silence is not the client's problem alone:
 *  the operator is told and the client gets an honest re-ping (visit audit #5). */
export interface OwnerCheckTimeout {
  chatId: string;
  eb: number;
  proposedTime: string;
  waitedMs: number;
}

/** A pending check is keyed by CHAT + EB (the owner's 2026-11-19 answer: the
 *  owners of a route are contacted IN PARALLEL). It used to be one per chat, so
 *  asking owner 2 overwrote owner 1's check and a route could only ever wait on
 *  one human at a time. */
function pendingKey(chatId: string, eb: number): string {
  return `${chatId}\u0000${eb}`;
}

/** A TUI /owner SHORTCUT AS THE VERDICT IT MEANS.
 *
 *  The mapper lives once, here, because two seams need it: the pane's `/owner`
 *  command (which applies through the agent's own `simulate`) and the pane
 *  answering a check THIS PROCESS DOES NOT HOLD (a check another process asked,
 *  or one left pending across a restart — `InboundHandler.ownerAdopt`). Two
 *  copies would drift on the one rule that matters: `ok` names the term it is
 *  agreeing to, so a shortcut without a time inherits `proposed` (the term the
 *  owner was actually asked about) instead of travelling bare. */
function ownerVerdictHasPrice(v: OwnerVerdict): boolean {
  return v.answerType === 'price_changed' || v.answerType === 'price_same' || v.price !== undefined;
}

function ownerVerdictTermAnswered(v: OwnerVerdict): boolean {
  return v.status === 'counter' || v.status === 'gone'
    || v.answerType === 'time_accepted' || v.answerType === 'time_changed' || v.answerType === 'time_not_accepted'
    || (v.termDecision !== undefined && v.termDecision !== 'unaddressed')
    || (v.status === 'ok' && !!v.ownerTime);
}

/** MERGE TWO OWNER LINES FROM ONE TYPING WINDOW — independent facts survive.
 *
 *  The TUI's owner window used to replace the whole verdict object when a
 *  second line arrived, so «ЦЕНАТА Е ПРОМЕНЕТА … 180 000» followed by «АКО
 *  САКАТЕ НАКАЈ 7 ПОСЕТА» dropped the price drop entirely (live [20:08]–
 *  [20:09] capture): no price_changes row, no client notice, no price in the
 *  final route. The newer line wins per field it actually answers; a price
 *  fact and a term fact from separate lines combine into the one combined
 *  verdict the handler already understands (price_change_with_term). */
export function mergeOwnerWindowVerdict(prev: OwnerVerdict, next: OwnerVerdict): OwnerVerdict {
  if (!prev) return next;
  if (!next) return prev;
  const prevPrice = ownerVerdictHasPrice(prev);
  const nextPrice = ownerVerdictHasPrice(next);
  const combinedText = [prev.answerText, next.answerText].filter(Boolean).join(' ');
  const combinedConditions = [...(prev.conditions ?? []), ...(next.conditions ?? [])];
  if (prevPrice && nextPrice) {
    // Two price statements: the latest figure supersedes the older one.
    return {
      ...prev, ...next,
      ...(combinedConditions.length ? { conditions: combinedConditions } : {}),
      ...(combinedText ? { answerText: combinedText } : {}),
    };
  }
  if (prevPrice && !nextPrice) {
    if (next.status === 'gone' || next.answerType === 'sold' || next.answerType === 'not_available') return next;
    const termDecision = next.termDecision && next.termDecision !== 'unaddressed'
      ? next.termDecision
      : next.status === 'counter' ? 'counter'
        : next.answerType === 'time_not_accepted' ? 'negated'
          : next.status === 'ok' && (ownerVerdictTermAnswered(next) || next.answerType === 'time_accepted') ? 'confirmed'
            : prev.termDecision;
    return {
      ...next,
      ...(prev.price !== undefined ? { price: prev.price } : {}),
      answerType: prev.answerType === 'price_same' ? 'price_same' : 'price_changed',
      answerForm: prev.answerType === 'price_same' ? 'price_same'
        : (ownerVerdictTermAnswered(next) ? 'price_change_with_term' : 'price_changed_generic'),
      ...(termDecision ? { termDecision } : {}),
      ...(combinedConditions.length ? { conditions: combinedConditions } : {}),
      ...(combinedText ? { answerText: combinedText } : {}),
    };
  }
  if (!prevPrice && nextPrice) {
    // Price arrived first, term second (or the reverse): keep the term answer
    // on the price verdict when the earlier line answered one.
    if (prev.status === 'gone') return next;
    const term = ownerVerdictTermAnswered(prev);
    return {
      ...next,
      ...(term ? { status: prev.status } : {}),
      ...(term && prev.ownerTime ? { ownerTime: prev.ownerTime } : {}),
      ...(term && prev.canAcceptWholeDay ? { canAcceptWholeDay: true } : {}),
      answerType: next.answerType ?? 'price_changed',
      answerForm: next.answerType === 'price_same' ? next.answerForm : 'price_change_with_term',
      ...(term ? {
        termDecision: prev.termDecision && prev.termDecision !== 'unaddressed'
          ? prev.termDecision
          : prev.status === 'counter' ? 'counter'
            : prev.answerType === 'time_not_accepted' ? 'negated'
              : prev.status === 'ok' ? 'confirmed' : 'unaddressed',
      } : {}),
      ...(combinedConditions.length ? { conditions: combinedConditions } : {}),
      ...(combinedText ? { answerText: combinedText } : {}),
    };
  }
  return {
    ...prev, ...next,
    ...(combinedConditions.length ? { conditions: combinedConditions } : {}),
    ...(combinedText ? { answerText: combinedText } : {}),
  };
}

export function verdictForAction(
  action: 'ok' | 'available' | 'sold' | 'rented' | 'counter' | 'price',
  ownerTime?: string,
  proposed?: string,
): OwnerVerdict {
  switch (action) {
    case 'ok':
      return { status: 'ok', ownerTime: ownerTime ?? proposed };
    case 'available':
      // HALF ANSWER: the flat is free, the term is still open. The funnel
      // serves the ack and keeps waiting — never a booking.
      return { status: 'available' };
    case 'sold':
      // The note agrees with "недвижност" (feminine) — "продаден" leaked into
      // the client reply as "недвижноста … е продаден" (the [12:08] capture).
      return { status: 'gone', note: 'недвижноста е продадена' };
    case 'rented':
      return { status: 'gone', note: 'недвижноста е издадена' };
    case 'price': {
      const n = Number((ownerTime ?? '').replace(/[^\d]/g, ''));
      return { status: 'ok', ownerTime, price: Number.isFinite(n) && n > 0 ? n : undefined };
    }
    case 'counter':
      // NO fabricated default: a counter without a time means the owner can't
      // do the proposed time (no alternative) — the handler relays the honest
      // refusal and asks the client for another time.
      return { status: 'counter', ownerTime };
  }
}

export class DeferredOwnerAgent implements OwnerAgent {
  readonly name = 'deferred';
  private pending = new Map<string, { chatId: string; eb: number; time: string; requestedId: number; resolve: (v: OwnerVerdict) => void }>();
  /** ONE bus poller for ALL pending checks. A timer per check made a route
   *  round of N owners (and a chatty test harness holding many chats) scan the
   *  whole pending-result table N times every poll tick — O(checks × results)
   *  on the single event loop, which starved the process and kept it alive
   *  long after the turn finished. Every pending check is matched against the
   *  one listPending() snapshot per tick instead. */
  private pollTimer: NodeJS.Timeout | null = null;

  private ensurePoll(): void {
    if (this.pollTimer) return;
    const poll = setInterval(() => {
      if (this.pending.size === 0) {
        this.stopPoll();
        return;
      }
      let hits;
      try {
        hits = this.events.listPending('owner_check_result');
      } catch (e) {
        // The bus can be GONE under a live poll (the DB was closed on shutdown,
        // or a test harness moved on). A background poll must never throw an
        // uncaught exception for that: stop polling and drop the checks.
        this.stopPoll();
        for (const p of this.pending.values()) {
          console.error(`[owner] owner-check poll stopped for EB ${p.eb}: ${(e as Error).message}`);
        }
        this.pending.clear();
        return;
      }
      for (const [key, p] of [...this.pending]) {
        // ONLY events created AFTER this check was requested count — anything
        // older is a leftover from a previous visit (the stale guard above
        // already resolved those; belt-and-braces here too).
        const hit = hits.find(r => r.chatId === p.chatId && r.eb === p.eb && r.id > p.requestedId);
        if (!hit) continue;
        this.pending.delete(key);
        this.events.resolve(hit.id);
        // The check is answered — its request row is no longer waiting work.
        this.settle(p.chatId, p.eb);
        p.resolve(JSON.parse(hit.payload) as OwnerVerdict);
      }
      if (this.pending.size === 0) this.stopPoll();
    }, this.pollMs);
    poll.unref();
    this.pollTimer = poll;
  }

  private stopPoll(): void {
    if (!this.pollTimer) return;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  constructor(
    private owners: OwnerStore,
    private events: EventStore,
    private timeoutMs: number,
    private pollMs = 2000,
    /** Fired ONCE per check when the window passes with no answer. */
    private onTimeout?: (info: OwnerCheckTimeout) => void | Promise<void>,
  ) {}

  /** ONE LIVE REQUEST PER CHAT + EB. `owner_check_requested` is the bus's record
   *  of a check that is actually WAITING, and /hermes/v1/work hands those rows
   *  to Hermes as owner work. Every re-ask/re-arm inserted another row, so the
   *  queue grew by one per owner turn and listed closed checks forever. A new
   *  check supersedes the previous one FOR THE SAME FLAT — never the other
   *  stops of a route, which are being asked in parallel. */
  settle(chatId: string, eb?: number): void {
    for (const ev of this.events.listPending('owner_check_requested')) {
      if (ev.chatId !== chatId) continue;
      if (eb !== undefined && ev.eb !== null && ev.eb !== undefined && ev.eb !== eb) continue;
      this.events.resolve(ev.id);
    }
  }

  /** RE-PING THE OWNER WITHOUT RESOLVING THE PENDING CHECK: the follow-up
   *  reminders re-deliver Lina's own ask on the bus (Hermes reads
   *  `owner_check_requested.askText`) while the one pending promise keeps
   *  waiting for the owner's answer. The previous request row is settled first
   *  so the bus still lists ONE live request per chat + EB. */
  remind(chatId: string, eb: number, askText: string): boolean {
    const held = this.pending.has(pendingKey(chatId, eb)) || this.pendingEbs(chatId).includes(eb)
      || this.events.listPending('owner_check_requested').some(e => e.chatId === chatId && e.eb === eb);
    if (!held) return false;
    this.settle(chatId, eb);
    this.events.insert('owner_check_requested', chatId, eb, { proposedTime: '', askText, reminder: true });
    return true;
  }

  /** The term this chat's pending check for `eb` was asked about, read from the
   *  BUS rather than from the promise map — the pane needs it when the check is
   *  held somewhere else (another process, or the process that asked it died).
   *  `undefined` when no request row is waiting for that flat. */
  askedTime(chatId: string, eb: number): string | undefined {
    const ev = this.events.listPending('owner_check_requested')
      .find(e => e.chatId === chatId && e.eb === eb);
    if (!ev) return undefined;
    try {
      const payload = JSON.parse(ev.payload) as { proposedTime?: string };
      return payload.proposedTime;
    } catch {
      return undefined;
    }
  }

  /** The term this owner is currently being asked about, if a check is open
   *  (the oldest open one, for callers that only need "is anything in flight"). */
  pendingProposedTime(chatId: string): string | null {
    for (const p of this.pending.values()) if (p.chatId === chatId) return p.time;
    return null;
  }

  check(chatId: string, eb: number, proposedTime: string, askText?: string): Promise<OwnerVerdict> {
    this.settle(chatId, eb);
    const requestedId = this.events.insert('owner_check_requested', chatId, eb, { proposedTime, askText });
    const requestedAt = Date.now();
    // STALE-EVENT GUARD: a previous check for the same chatId+EB can leave an
    // owner_check_result on the bus (process died/restarted between insert and
    // poll). Without a guard the NEXT check consumes that leftover instantly —
    // Lina relays a "counter: 19:00" verdict the owner NEVER GAVE for THIS
    // visit. Events older than the request are junk from the past: consume AND
    // resolve them so they can never fire again, but never act on them.
    //
    // ORDER BY EVENT ID, NOT JUST THE CLOCK: a handler turn that records the
    // previous answer and immediately re-arms the follow-up question (the
    // price-only branch) does both inside the same millisecond, and a timestamp
    // filter (`createdAt >= requestedAt`) then consumes that PRIOR answer as the
    // answer to the NEW question. The event row id is monotonic, so anything
    // inserted before this request row belongs to an earlier check even when
    // both carry the same createdAt.
    for (const stale of this.events.listPending('owner_check_result')
      .filter(r => r.chatId === chatId && r.eb === eb && r.id < requestedId)) {
      this.events.resolve(stale.id);
      console.error(`[owner] dropped stale owner_check_result (id=${stale.id}) predating this check for chat=${chatId} eb=${eb}`);
    }
    const key = pendingKey(chatId, eb);
    return new Promise<OwnerVerdict>(resolve => {
      this.pending.set(key, { chatId, eb, time: proposedTime, requestedId, resolve });
      // Cross-process: Hermes (machine B) answers through the /hermes/v1 API,
      // which writes an owner_check_result event on the shared bus. Poll the
      // bus so the answer resolves from ANY process holding this check — the
      // events table, not the process memory, is the real bus. ONE shared
      // poller (ensurePoll) serves every pending check.
      this.ensurePoll();
      const timer = setTimeout(() => {
        // The check stays pending (a late answer still resolves it) — but a
        // timeout is no longer a console line nobody reads. The POLL keeps
        // running: clearing it here is what made a late Hermes answer
        // unreachable and the client parked forever.
        const live = this.pending.get(key);
        if (!live || live.eb !== eb) return;
        console.error(`[owner] no answer within ${this.timeoutMs}ms for EB ${eb} — check stays pending (event remains in bus)`);
        if (!this.onTimeout) return;
        try {
          void Promise.resolve(this.onTimeout({ chatId, eb, proposedTime, waitedMs: Date.now() - requestedAt }))
            .catch(e => console.error('[owner] timeout hook failed:', (e as Error).message));
        } catch (e) {
          console.error('[owner] timeout hook threw:', (e as Error).message);
        }
      }, this.timeoutMs);
      timer.unref();
    });
  }

  pendingEb(chatId: string): number | null {
    for (const p of this.pending.values()) if (p.chatId === chatId) return p.eb;
    return null;
  }

  /** EVERY flat this chat is waiting on — a route asks its owners in parallel. */
  pendingEbs(chatId: string): number[] {
    const out: number[] = [];
    for (const p of this.pending.values()) if (p.chatId === chatId) out.push(p.eb);
    return out;
  }

  /** The answer arrives (TUI /owner today, Hermes phase 2 via the API). */
  answer(chatId: string, eb: number, verdict: OwnerVerdict): boolean {
    const key = pendingKey(chatId, eb);
    const p = this.pending.get(key);
    if (!p || p.eb !== eb) return false;
    this.pending.delete(key);
    if (this.pending.size === 0) this.stopPoll();
    this.settle(chatId, eb);
    this.events.insert('owner_check_result', chatId, eb, { ...verdict, source: 'deferred' });
    p.resolve(verdict);
    return true;
  }

  /** TUI debug: set the truth in the store AND resolve a pending check if one exists.
   *  action 'price' = the owner is available but dictates a NEW price (the arg
   *  is the amount in EUR) — stored so Hermes corrects the public app.
   *
   *  `false` means NO CHECK IS HELD BY THIS PROCESS — it does not mean the flat
   *  is not waiting: the request row can still be pending on the bus (another
   *  process asked, or this one restarted). The caller must then adopt the bus
   *  request (`InboundHandler.ownerAdopt`) instead of telling the operator
   *  «нема активна проверка». The owners'table write happens either way. */
  simulate(chatId: string, eb: number, action: 'ok' | 'available' | 'sold' | 'rented' | 'counter' | 'price', ownerTime?: string): boolean {
    const proposed = ownerTime ?? this.pending.get(pendingKey(chatId, eb))?.time
      ?? this.askedTime(chatId, eb) ?? undefined;
    const verdict = verdictForAction(action, ownerTime, proposed);
    switch (action) {
      case 'ok':
      case 'available':
        this.owners.setStatus(eb, 'available');
        break;
      case 'sold':
        this.owners.setStatus(eb, 'sold', 'продадена');
        break;
      case 'rented':
        this.owners.setStatus(eb, 'rented', 'издадена');
        break;
      case 'price':
        this.owners.setStatus(eb, 'available', ownerTime ? `нова цена: ${ownerTime}` : 'нова цена');
        break;
      case 'counter':
        // NO fabricated default: a counter without a time means the owner can't
        // do the proposed time (no alternative) — the handler relays the honest
        // refusal and asks the client for another time, never "по договор со
        // сопственикот" (a fake term whose accept confirmed the REFUSED time).
        this.owners.setStatus(eb, 'available', `counter: ${ownerTime ?? '?'}`);
        break;
    }
    return this.answer(chatId, eb, verdict);
  }
}
