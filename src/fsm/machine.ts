// THE FUNNEL, FORMALIZED. Every rule from the Google Studio prototype is a
// transition, a guard, or a legality flag. The LLM can never skip a phase.
// v2: visit-scheduling sub-funnel (fee -> contact -> time -> owner check -> confirm).
export type Service = 'buy' | 'rent';

export type State =
  | 'idle' | 'intent' | 'discovery' | 'property_locate' | 'property_query' | 'presentation'
  | 'closing' | 'contact_collection' | 'visit_scheduling' | 'owner_checking'
  | 'time_confirm' | 'pending' | 'queued' | 'escalated' | 'terminated';

export type EventType =
  | 'INTENT_DECLARED' | 'PROPERTY_ID_REQUESTED' | 'SEEN_PROPERTY' | 'DETAILS_PROVIDED'
  | 'SEARCH_REQUESTED' | 'INTERESTED' | 'REJECTED' | 'FEE_AGREED'
  | 'FEE_REFUSED' | 'VISIT_TIME_PROVIDED' | 'OWNER_OK' | 'OWNER_COUNTER'
  | 'OWNER_UNAVAILABLE' | 'TIME_ACCEPTED' | 'TIME_REJECTED'
  | 'CONTACT_PROVIDED' | 'CONTACT_INCOMPLETE' | 'ESCALATE' | 'RESOLVED'
  | 'TIMEOUT' | 'RESET' | 'STAY';

export interface Event {
  type: EventType;
  service?: Service;
  location?: string;
  bedrooms?: number;
  bedroomsMin?: number;      // noun-less bedroom RANGE low bound (ROOMS): "edna ili dve" → 2
  bedroomsMax?: number;      // noun-less bedroom RANGE high bound (ROOMS): "edna ili dve" → 3
  bedroomsPlus?: boolean;    // open minimum (ROOMS): «две или повеќе» / «2+ bedrooms»
  sqm?: number;             // commercial space — size instead of bedrooms
  business?: boolean;       // деловен простор / канцеларија / локал
  house?: boolean;          // куќа — a residential request that is NOT a стан
  /** EITHER RESIDENTIAL TYPE (the [23:49]/[23:50] capture): «за живеење» /
   *  «стан или куќа» — a flat OR a house will do. Answers the category without
   *  pinning one; a later single type retires it. */
  residential?: boolean;
  budget?: string;
  /** THE PRICE FLOOR (the [01:50] field capture): «поскапи од 180.000» — the
   *  money is a MINIMUM; `budget` stays the ceiling, so the two are a window. */
  priceMin?: string;
  /** THE €/m² CEILING (the [02:09] capture): «PO 1500E ZA KVADRAT» caps the
   *  RATE, not the sum. A money criterion of its own — never folded into
   *  `budget`, or the funnel claims «нема до 1.500 евра» over 1.250 €/m² rows. */
  sqmRate?: number;
  anywhere?: boolean;       // "било каде" — no location preference (satisfies location)
  sizeWaived?: boolean;    // "големината не ми е битна" — skip bedrooms question
  pricePriority?: boolean; // "што поевтино" — sort by price, skip budget question
  garsonjera?: boolean;    // "гарсоњера mi treba" — explicit studio category (NOT "1 спална")
  plac?: boolean;          // "плац за градење" — land plot category (NOT a струкен објект)
  yard?: boolean;          // "со двор/дворче/градина" — needs outdoor space (implies a house)
  propertyId?: number;      // = Евидентен број (EB)
  visitTime?: string;       // free-text time proposed by the client
  name?: string;
  phone?: string;
  reason?: string;
  ownerStatus?: 'ok' | 'counter' | 'gone';   // from OwnerAgent
  ownerTime?: string;                          // owner's counter-proposal
  note?: string;
}

// State table. Missing event = illegal -> STAY in current state.
const T: Record<State, Partial<Record<EventType, State>>> = {
  // Lina is inbound: the CLIENT sends the first message. A search/details on
  // the first message must not dead-end in idle (where the LLM could invent
  // availability) — route it into discovery so Lina asks for the missing
  // details (service, bedrooms, budget) before any search runs.
  idle: {
    INTENT_DECLARED: 'discovery',
    PROPERTY_ID_REQUESTED: 'property_query',
    SEEN_PROPERTY: 'property_locate',
    SEARCH_REQUESTED: 'discovery',
    DETAILS_PROVIDED: 'discovery',
    REJECTED: 'discovery', // "не барам стан" -> pivot: ask what they DO want
    INTERESTED: 'closing',           // visit command naming a property ("organiziraj poseta za 69")
    STAY: 'idle',
  },
  intent: {
    INTENT_DECLARED: 'discovery',
    PROPERTY_ID_REQUESTED: 'property_query',
    SEEN_PROPERTY: 'property_locate',
    SEARCH_REQUESTED: 'discovery',
    DETAILS_PROVIDED: 'discovery',
    REJECTED: 'discovery',
    INTERESTED: 'closing',           // visit command naming a property ("organiziraj poseta za 69")
    STAY: 'intent',
  },
  // ESCALATE is legal from every conversational state: a client can ask for a
  // manager at any point (prototype NEEDS_MANAGER_ASSISTANCE), not only after pending.
  discovery: {
    DETAILS_PROVIDED: 'discovery',
    SEARCH_REQUESTED: 'presentation',
    PROPERTY_ID_REQUESTED: 'property_query',
    SEEN_PROPERTY: 'property_locate',
    REJECTED: 'discovery', // denial of the current direction — pivot, don't re-ask
    INTERESTED: 'closing',           // visit command naming a property ("organiziraj poseta za 69")
    ESCALATE: 'escalated',
    STAY: 'discovery',
  },
  // The client SAW a specific property (an ad, on the internet) but does NOT
  // know its Евидентен број: Lina asks for the number first (known -> easy
  // property_query lookup), otherwise collects identifying details (населба /
  // цена / квадрати) and presents the CLOSEST matches from the DB so the
  // client can pick the right one. INTERESTED on a presented match -> closing
  // (the fee is disclosed exactly like a normal visit interest).
  property_locate: {
    PROPERTY_ID_REQUESTED: 'property_query', // the client now gives the number
    DETAILS_PROVIDED: 'property_locate',     // collecting населба/цена/квадрати
    SEARCH_REQUESTED: 'property_locate',
    INTERESTED: 'closing',                   // picked one of the closest matches
    REJECTED: 'property_locate',             // "не е тој" -> refine / next matches
    ESCALATE: 'escalated',
    STAY: 'property_locate',
  },
  // Rejections never restart discovery — they pull the NEXT batch of
  // alternatives (same area first, then other areas), always 2 at a time.
  property_query: {
    INTERESTED: 'closing',
    REJECTED: 'presentation',          // "не сакам ова" -> next closest options
    SEARCH_REQUESTED: 'presentation',  // "што има во X?" -> alternatives for X
    DETAILS_PROVIDED: 'presentation',  // "друго помало во X" -> alternatives for X
    PROPERTY_ID_REQUESTED: 'property_query',
    SEEN_PROPERTY: 'property_locate',
    ESCALATE: 'escalated',
    STAY: 'property_query',
  },
  presentation: {
    INTERESTED: 'closing',
    REJECTED: 'presentation',          // next batch of 2 (until exhausted)
    PROPERTY_ID_REQUESTED: 'property_query',
    SEEN_PROPERTY: 'property_locate',
    ESCALATE: 'escalated',
    STAY: 'presentation',
  },
  closing: {
    FEE_AGREED: 'contact_collection',   // fee OK -> collect name+phone
    FEE_REFUSED: 'closing',             // 1st/2nd refusal -> persuasion; 3rd -> 'queued' (pipeline guard)
    REJECTED: 'presentation',           // "не го сакам овој стан" -> next options
    // MORE-OPTIONS (the [22:2x] Viber transcript): mid-fee-funnel asks for
    // alternatives ("a drugi stanovi do taa cena imate?", "drugi nemate vo
    // celo skopje", "nesto novo") must serve the NEXT BATCH — the client is
    // still shopping, the fee debate resumes when a new property catches him.
    // Without these edges the asks fell to the LLM (or the INFO_ASK lane) and
    // the client heard the fee pitch AGAIN.
    SEARCH_REQUESTED: 'presentation',   // "drugi imate?" -> next batch (ladder continues)
    DETAILS_PROVIDED: 'presentation',   // "a poskapo nesto?" -> re-search + re-present
    PROPERTY_ID_REQUESTED: 'property_query',
    ESCALATE: 'escalated',
    STAY: 'closing',
  },
  contact_collection: {
    CONTACT_PROVIDED: 'visit_scheduling', // name+phone -> ask preferred time
    CONTACT_INCOMPLETE: 'contact_collection',
    REJECTED: 'discovery',
    PROPERTY_ID_REQUESTED: 'property_query',
    ESCALATE: 'escalated',
    STAY: 'contact_collection',
  },
  visit_scheduling: {
    VISIT_TIME_PROVIDED: 'owner_checking', // "ќе Ве известам штом потврдам" + owner event fired
    REJECTED: 'discovery',
    ESCALATE: 'escalated',
    STAY: 'visit_scheduling',
  },
  owner_checking: {
    OWNER_OK: 'pending',          // -> assign agent + code-built confirmation
    OWNER_COUNTER: 'time_confirm',// relay owner's time to client
    OWNER_UNAVAILABLE: 'presentation', // sold/rented -> honest message + alternatives
    ESCALATE: 'escalated',
    STAY: 'owner_checking',       // client messages while waiting -> patience line
  },
  time_confirm: {
    TIME_ACCEPTED: 'pending',
    TIME_REJECTED: 'visit_scheduling', // loop, capped by pipeline (negotiationCap)
    // [19:31] capture: the client counters the owner's relay with a NEW concrete
    // term ("mozam vo cetvrtok ama porano malce vo 5"). The negotiation is OPEN —
    // re-open owner_checking and re-ask the owner (the ping-pong continues
    // until both parties are satisfied). Without this row the event left the
    // state frozen and the reply fell to the LLM detour ("Дали да Ве известам
    // штом ќе добијам потврда?"), after which a bare "да" confirmed the
    // owner's STALE term as Договорена.
    VISIT_TIME_PROVIDED: 'owner_checking',
    ESCALATE: 'escalated',
    STAY: 'time_confirm',
  },
  pending: { RESET: 'idle', TIMEOUT: 'idle', ESCALATE: 'escalated', STAY: 'pending' },
  queued: { RESET: 'idle', TIMEOUT: 'idle', STAY: 'queued' }, // graceful close after 3rd fee refusal
  escalated: { RESOLVED: 'pending', ESCALATE: 'escalated', STAY: 'escalated' },
  terminated: { RESET: 'idle', STAY: 'terminated' },
};

// Legality flags per state. Used by the responder guard and the sim assertions.
export const LEGAL: Record<State, { fee: boolean; maxProps: number }> = {
  idle: { fee: false, maxProps: 0 },
  intent: { fee: false, maxProps: 0 },
  discovery: { fee: false, maxProps: 0 },
  property_locate: { fee: false, maxProps: 2 }, // closest matches, like a presentation
  property_query: { fee: false, maxProps: 1 },
  presentation: { fee: false, maxProps: 2 },
  closing: { fee: true, maxProps: 1 },
  contact_collection: { fee: true, maxProps: 1 },
  visit_scheduling: { fee: true, maxProps: 1 },
  owner_checking: { fee: true, maxProps: 1 },
  time_confirm: { fee: true, maxProps: 1 },
  pending: { fee: true, maxProps: 0 },
  queued: { fee: false, maxProps: 0 },
  escalated: { fee: false, maxProps: 0 },
  terminated: { fee: false, maxProps: 0 },
};

export function transition(current: State, ev: Event): State {
  const next = T[current]?.[ev.type];
  if (!next) return current;
  return next;
}

export function isFeeAllowed(s: State): boolean {
  return LEGAL[s]?.fee ?? false;
}

export function maxProperties(s: State): number {
  return LEGAL[s]?.maxProps ?? 0;
}

export function isValidEvent(t: string): t is EventType {
  return ['INTENT_DECLARED','PROPERTY_ID_REQUESTED','SEEN_PROPERTY','DETAILS_PROVIDED','SEARCH_REQUESTED',
          'INTERESTED','REJECTED','FEE_AGREED','FEE_REFUSED','VISIT_TIME_PROVIDED',
          'OWNER_OK','OWNER_COUNTER','OWNER_UNAVAILABLE','TIME_ACCEPTED','TIME_REJECTED',
          'CONTACT_PROVIDED','CONTACT_INCOMPLETE','ESCALATE','RESOLVED','TIMEOUT','RESET','STAY']
    .includes(t);
}
