import { State, Service } from './machine';
import { randomGreeting } from '../data/greetings';
import { Db } from '../store/db';
import { namesVisitTerms } from '../llm/visitTerms';
// TYPE-ONLY: the audit record is produced by the handler, but the next turn
// reads it off the session (the "why did you tell me X?" lane explains the turn
// it is asking about). Erased at runtime — no module cycle.
import type { TurnAudit } from '../handlers/turn';
import type { PartialDescriptionAttributes } from '../llm/partialDescription';

/** ONE FACT AN ANSWER NAMED, AS TYPED DATA (the [12:25]/[14:20] captures).
 *  The lane that writes the answer KNOWS these; the next turn must not guess
 *  them from a batch or a booking. `property` names a card or a row the answer
 *  referred to; `distance` binds a measured row to the anchor and metres the
 *  answer stated; `street`/`price` are the other named facts. */
/** A property the client asked about that is NOT on the live page (the
 *  missing/taken class fix). `missing` = not in the database at all (or no
 *  longer an active offer); `taken` = a rental still in the system with a
 *  release date (`available_from`). Follow-up questions about it (is it sold,
 *  when is it free) answer from this record instead of re-entering the funnel. */
export interface UnavailableProperty {
  eb: number;
  kind: 'missing' | 'taken';
  service?: Service;
  /** ISO date from the system for a taken rental. */
  releaseDate?: string;
  /** 30 minutes after the notice was served. */
  expiresAt: number;
  /** Last turn the record is valid (inclusive). */
  expiresTurn: number;
}

export interface ServedEntity {
  type: 'property' | 'price' | 'distance' | 'street';
  propertyId?: number;
  anchor?: string;
  distanceM?: number;
  value?: number;
  unit?: string;
}

/** THE ACTION A REPLY PROPOSED, AS TYPED DATA (the [19:19] capture).
 *  «Дали да Ви го закажам разгледувањето за него, или сакате да го видите и
 *  другиот?» is a yes/no question over a SET. The next turn's «него», «за 78»,
 *  «двата» or «не» answer THAT question — never the cards that happen to be on
 *  screen. Written at send time from what the lane knows; resolved before any
 *  action handler. Additive: no existing slot changes meaning. */
export interface PendingActionProposal {
  action: 'book_visit' | 'contact_owner' | 'fee_agreement' | 'visit_time'
    | 'present_set' | 'compare_properties' | 'details' | 'price_per_m2_list';
  /** The question the client is answering, verbatim. */
  question: string;
  chatId: string;
  /** The turn the proposal was sent on (see ChatSession.turnSeq). */
  turnId: number;
  /** 5 turns after `turnId` (AGENTS.md: the proposal TTL is 5 turns). */
  expiresTurn: number;
  /** 30 minutes after send. */
  expiresAt: number;
  /** The flat the question recommended («него» in the 19:19 capture). */
  recommended?: number;
  /** The alternatives the question named. */
  alternatives?: number[];
  /** THE SET the action acts on. Never `presentedIds`, never the cards on
   *  screen: the 19:19 proposal is the pair [66, 78], not the three compared. */
  propertyIds: number[];
  /** THE SET THE REPLY OFFERED BUT DID NOT SERVE (the [21:18]→[21:19] capture):
   *  «Има уште 3 станови … Дали би сакале да Ви ги покажам?». The client's
   *  «ПОКАЖИ ГИ» answers the offer — the rows are the referent, not the state
   *  the funnel happens to be in. */
  promisedSet?: number[];
  /** The action the offer promised. `show_promised_set` / `price_per_m2_list`
   *  are served by the resolution step itself, before any lane and its state
   *  gate. */
  promisedAction?: 'show_promised_set' | 'price_per_m2_list';
  source: 'comparison' | 'served_set' | 'served_entities' | 'reply_fallback' | 'proposal' | 'promised_set';
  answered?: 'yes' | 'no';
}

/** ONE UNANSWERED QUESTION LINA ASKED (P0 contextual understanding).
 *  The single `pendingActionProposal` can describe one action; a reply that
 *  asks two questions (viewing + remainder) needs one record per question so
 *  a short answer is resolved by its target, or clarified when both targets
 *  are plausible. `propertyIds` is the set the question is ABOUT; for a
 *  viewing question it is the pair on the table, for a remainder offer it is
 *  the promised set. */
export interface PendingQuestion {
  id: string;
  kind: 'viewing' | 'show_remainder' | 'fee_agreement' | 'contact_owner' | 'visit_time' | 'present_set';
  action: PendingActionProposal['action'];
  /** The question text Lina asked (verbatim or the full reply carrying it). */
  question: string;
  propertyIds: number[];
  promisedSet?: number[];
  promisedAction?: 'show_promised_set' | 'price_per_m2_list';
  recommended?: number;
  alternatives?: number[];
  source?: PendingActionProposal['source'];
  turnId: number;
  expiresTurn: number;
  expiresAt: number;
  answered?: 'yes' | 'no';
}

/** THE INTERRUPTED SERVE RECORD (the 15:29 capture): the client interrupted
 *  the active serve (the promised next-two / remainder / offer) with a new
 *  reference. The record is written at send time, paused by the interruption,
 *  and read by the resume command: the paused proposal keeps its
 *  promisedSet/promisedAction, the served/leftover/remaining sets survive, and
 *  the resume command is recorded. Never lost while the client discusses the
 *  new reference. */
export interface InterruptedServeRecord {
  state: 'active' | 'paused' | 'resumed';
  kind: 'pair_serve' | 'list_serve' | 'comparison_serve' | 'offer_serve';
  interruptedAt?: number;
  interruptedBy?: string;
  pendingProposal: {
    action?: PendingActionProposal['action'];
    question: string;
    propertyIds: number[];
    promisedSet: number[];
    promisedAction?: PendingActionProposal['promisedAction'];
    source: PendingActionProposal['source'];
  };
  promisedSet: number[];
  promisedAction?: PendingActionProposal['promisedAction'];
  servedSet: number[];
  leftoverSet: number[];
  remainingSet: number[];
  nextTwo: number[];
  resumeCommand?: string;
  resumeCommands: string[];
  updatedAt: number;
}

/** What a lane passes to `sendRaw` for the proposal it just asked. */
export interface ActionProposalInput {
  action: PendingActionProposal['action'];
  propertyIds: number[];
  recommended?: number;
  alternatives?: number[];
  promisedSet?: number[];
  promisedAction?: PendingActionProposal['promisedAction'];
  source: PendingActionProposal['source'];
}

export interface SlotData {
  service?: Service;
  location?: string;
  /** Rows a price LIST answer did not fit yet, in the lane's own order. A
   *  follow-up „уште?“ continues HERE — the discovery ladder never built a
   *  queue from this entry point, so the extra rows used to be unreachable. */
  extremeQueue?: number[];
  /** The wording the continuation reuses („во Аеродром“, „во сите населби“). */
  extremeWhere?: string;
  extremePlural?: string;
  extremeNoun?: string;
  bedrooms?: number;
  /** PARTIAL-DESCRIPTION RECORD (the 08:43–08:45 class): the attributes the
   *  client remembers about a property he saw (type, transaction, street,
   *  landmark, price band, floor, building) plus the fields he told us he does
   *  not know. Read by the partial-description resolver before the locate
   *  collector so a disclaimed attribute is never asked again. */
  partialDescription?: PartialDescriptionAttributes;
  flatsCount?: number;           // "колку недвижности" answer (bare-number context)
  floor?: number;                // floor answer (bare-number context)
  bedroomsMin?: number;         // bedroom RANGE (ROOMS): "edna ili dve" → 2…3
  bedroomsMax?: number;         // range high bound; set ⇒ the exact-category alternation ladder owns presentation
  bedroomsAlt?: boolean;        // alternating 1-спална/2-спални presentation active ([09:17] contract)
  /** OPEN MINIMUM (ROOMS): «две или повеќе» / «2+ bedrooms» — min stored in
   *  bedroomsMin, feed-band max in bedroomsMax; this flag tells the copy it is
   *  a floor («2 или повеќе»), never a bounded range. */
  bedroomsPlus?: boolean;
  sqm?: number;                 // commercial (деловен простор) — size instead of bedrooms
  business?: boolean;           // commercial property intent
  house?: boolean;              // куќа — a residential request that is NOT a стан
  /** EITHER RESIDENTIAL TYPE (the [23:49]/[23:50] capture): «за живеење» or
   *  «стан или куќа» — a flat OR a house will do. It answers the category
   *  question without pinning one, so the pool keeps both types and the copy
   *  never says «станот»; a later single type retires it. */
  residential?: boolean;
  budget?: string;
  /** THE PRICE FLOOR (the [01:50] field capture): «поскапи од 180.000» — the
   *  client names the money he wants to spend as a MINIMUM, so the search must
   *  start there. `budget` stays the ceiling; the pair is a WINDOW
   *  («поскапи од 180 000» then «до 200 000 може слободно»). Cleared when the
   *  client moves off it (a new cap below it, a new area, a fresh search). */
  priceMin?: string;
  /** THE €/m² CEILING (the [02:09] capture): «STANCE VO AERODROM PO 1500E ZA
   *  KVADRAT» caps the RATE. A money criterion of its own: the pool is filtered
   *  by price ÷ м² across EVERY type, and the copy speaks «до 1.500 евра за м²»
   *  — never a 1.500 € total the client never gave. */
  sqmRate?: number;
  /** ALTERNATIVE BUDGET (the [20:08] capture): «MOZE SO EDNA DO 80000 ILI DVE
   *  DO 140000» — ONE card up to `single`, OR TWO cards whose TOTAL stays
   *  inside `pair`. slots.budget carries `single` (the STRICTER figure every
   *  single-card lane already enforces), and the pair total is applied where a
   *  batch is carved (fitCountBudgetPair) so no lane can serve 55.000 + 133.000
   *  under a 140.000 "two" figure. */
  countBudget?: { single: string; pair: string };
  // DUAL-SERVICE MONEY (the [12:33] business capture): the client splits his
  // budget PER SERVICE in consecutive messages — «za kirija do 1000 evra»,
  // «za kupuvanje do 2000000». Each lands in its OWN slot; when both exist
  // the funnel is a dual-service search (rent AND buy), slots.budget is
  // retired (a single budget would silently govern both services) and the
  // serve pairs the two segments one-rent-one-buy.
  rentBudget?: string;          // the client's cap for RENT money alone
  buyBudget?: string;           // the client's cap for BUY money alone
  dualService?: boolean;        // both budgets are on file — serve rent+buy pairs
  /** THE MARKET WAS PINNED FROM A BATCH, NOT DECLARED (the [10:16] capture):
   *  a browse serve takes the first row's service so the pool and the protocols
   *  stay coherent, but that is the FEED's word — the client never said it. The
   *  funnel still owes the market question (buildDiscoveryAsk) and the
   *  classifier must not read «заинтересиран» as interest in that row. Cleared
   *  by the client's own declaration (applySlots). */
  serviceInferred?: boolean;
  /** PER-CATEGORY MONEY (the [19:14] capture): «DVOSOBEN MOZE DO 90000 I
   *  TROSOBEN DO 150000» — TWO room categories, each with ITS OWN cap, in one
   *  search near one place. Room count → cap (strings, like slots.budget).
   *  While it is armed (≥2 entries) the presentation serves PAIRS — one card
   *  per category, nearest to the named place first — and a drained category
   *  is NAMED instead of being silently swapped for the other one.
   *  bedroomsMin/Max (+bedroomsAlt) carry the categories themselves, and
   *  slots.budget carries the HIGHEST cap so every other lane still has one
   *  honest money figure. */
  categoryBudgets?: Record<string, string>;
  /** The room categories the CURRENT search has drained (nothing left in this
   *  area under that category's own cap) — presentation state, not discovery. */
  categoryDrained?: number[];
  /** Which drained announcement was already spoken (the once-per-fact key, the
   *  same discipline as dualEmptyTold): categories + area + the caps. */
  categoryDrainedTold?: string;
  /** The drained sentence DUE for the batch just carved (decided in loadProps,
   *  applied at the send choke): a batch holding one category of the pair means
   *  the other has nothing left here under its own cap. */
  categoryDrainNote?: string;
  /** THE STOCK THE SERVED BATCH LEFT ON THE SAME SEARCH (the [17:17] field
   *  report): «САКАМ СТАН КАЈ КАПИТОЛ ИЛИ ДЕБАР МААЛО» got two cards and not a
   *  word about the rest, so «дали има уште?» was the client's job. The count
   *  is the ladder's own queue after the carve — never a second recount of a
   *  different pool — and it is kept with the batch ids it belongs to, so a
   *  later lane's card cannot inherit a stale number. */
  batchRemainder?: {
    n: number; ids: number[]; noun: string; plural: string;
    /** «го»/«ја» for ONE card — «да го видите» / «да ја видите». Plural
     *  offers always say «ги»; absent on sessions stored before the field. */
    pronoun?: 'го' | 'ја';
    /** THE ROWS THE NOTE PROMISES, in the ladder's own order: the ids the note
     *  offers to show next. `n` alone can promise a number the next carve will
     *  not hand over; these ids are what `moreOfferPending` serves. */
    queue?: number[];
  };
  /** «ДАЛИ БИ САКАЛЕ ДА ВИ ГИ ПОКАЖАМ?» IS ANSWERABLE (the [16:44] field
   *  capture): the remainder note offers the rest of the batch as a QUESTION,
   *  so a «да» must serve exactly those rows — the same promise the old
   *  «кажете „уште“» wording kept. Armed by the send that carries the note,
   *  cleared by the next reply (sendRaw resets it), so a stale yes never
   *  resurrects an offer two turns later. */
  moreOfferPending?: number[];
  /** The client message whose reply carried the offer (its `lastInboundAt`).
   *  The promise is live only for the NEXT message: a reply sent on any later
   *  inbound clears it (sendRaw), so a stale yes cannot revive it. */
  moreOfferInbound?: number;
  /** THE INTERRUPTED SERVE (the 15:29 capture): the promised next-two serve
   *  recorded at send time, paused when the client interrupts with a new
   *  reference, and resumed from the recorded next two/remaining sets. */
  interruptedServe?: InterruptedServeRecord;
  /** The room categories this chat has actually SERVED a card of (the [03:45]
   *  contract): the difference between «Тоа е сè што имав» (he saw it and it ran
   *  out) and «Моментално во системот нема» (the category was never on the
   *  table at all). */
  categoriesServed?: number[];
  /** THE TYPES this chat has SERVED a card of in this geography — the same
   *  notebook for the categories that carry no room count (куќа/плац/деловен
   *  простор/гарсоњера). Without it a house search could never be «drained»:
   *  `rooms === undefined` meant «never served here», so a repeat search told
   *  the client «Моментално во системот нема куќи до 250 евра во Центар» about
   *  the house card still on his screen (the [05:13] capture). */
  categoriesServedKinds?: string[];
  /** THE SAME NOTE WITHOUT THE GEOGRAPHY LIMIT — «has this chat ever seen a card
   *  of this room tier / this type AT ALL?». «Моментално во системот нема …» is
   *  a claim about the WHOLE system, so any card ever served in this chat
   *  refutes it, however the area moved since (a widen clears `location`, which
   *  retires the geography-scoped notebook and used to reopen the system
   *  claim). «Тоа е сè што имав» needs the scoped note; this one guards the
   *  stronger sentence. */
  categoriesEver?: number[];
  categoriesEverKinds?: string[];
  /** The GEOGRAPHY `categoriesServed` belongs to (location + place anchor).
   *  «Was this category ever on the table?» is a question about THIS search: a
   *  pair served in Центар says nothing about the stock around a landmark the
   *  client names next. Without this key the [03:45] wording lied in both
   *  directions — a category never served near the new place was announced as
   *  «Тоа е сè што имав» (it was served, but somewhere else). */
  categoriesServedGeo?: string;
  /** EMPTY-LEG HONESTY (the [23:10] dual capture): the segment of a dual
   *  search that has NO stock at all. The turn serves the other leg and says
   *  so in one sentence — silence would claim a comparison that never
   *  happened. `dualEmptyKey` identifies that fact (leg + money + size) and
   *  `dualEmptyTold` remembers it, so the honesty line is spoken once per
   *  search instead of on every batch. */
  dualEmptyLeg?: 'rent' | 'buy' | 'both';
  /** A dual search whose stock is FULLY drained (every row of both legs was
   *  already served). The turn says «ги покажав сите» and offers the pivots
   *  instead of recycling cards the client has seen. */
  dualDrained?: boolean;
  dualEmptyKey?: string;
  dualEmptyTold?: string;
  /** The empty leg is empty of UNSHOWN rows only — its stock EXISTS and was
   *  already served (the [19:20] capture: the buy pair went out first, then
   *  the paired serve called the segment «немам»). Decides «сè што имав» vs
   *  «немам» in the dual opener. */
  dualEmptyShown?: boolean;
  anywhere?: boolean;           // "било каде" — no location preference (satisfies location)
  sizeWaived?: boolean;        // "големината не ми е битна" — skip bedrooms question
  waiverAcked?: boolean;       // the banked discovery.waiver.ack intro was served for THIS waiver
  exactLocationTurns?: number; // consecutive EXACT-address demands (turn 2 = agency protocol)
  pricePriority?: boolean;     // "што поевтино" — sort by price, skip budget question
  /** «BILO KOLKU» / «било која цена» — the client RELEASED the price. A released
   *  criterion is an ANSWER (the discovery contract), so the money question is
   *  never asked again and the search runs uncapped. Distinct from
   *  pricePriority (cheapest first): a waived price has no order at all. */
  budgetWaived?: boolean;
  /** CLASS M (operator brief 2026-12-22): a price extension was requested
   *  («поскапо» / «поскапо ти реков»). The old cap moved to priceMin (the
   *  floor) and the ceiling was released — the notebook records that the old
   *  cap must not be asked again. */
  priceExtended?: boolean;
  priceExtendedFrom?: string;
  /** Criteria areas captured before a bare «да/може» widened the search to
   *  the city (operator brief 2026-12-22, client watch): the lead record still
   *  knows which neighborhood the client originally named. */
  leadCriteriaAreas?: string[];
  garsonjera?: boolean;        // "гарсоњера mi treba" — explicit studio category (NOT "1 спална")
  /** The client NAMED a flat (стан/апартман/гарсоњера). Flats are the one
   *  category with no flag of their own, so without this slot the discovery ask
   *  could not tell «MI TREBA STAN» from a message that named no type at all —
   *  and guessed the flat for both (the [04:17] capture). Cleared when another
   *  category (куќа/деловен простор/плац) takes the search over. */
  flat?: boolean;
  plac?: boolean;              // "плац за градење" — land plot category
  yard?: boolean;              // "со двор/дворче/градина" — needs outdoor space (implies house)
  propertyId?: number;          // EB of the property currently discussed
  /** THE FLAT THE CLIENT NAMED (the [19:27] capture): an EB, a price, a type
   *  noun or a landmark mention — the mention binder writes it whenever it
   *  binds ONE property. It outranks `presentedIds[last]` in the location
   *  lanes (the batch tail answered «na koja adresa e?» about the OTHER card
   *  after the client had already chosen one), while every un-named ask keeps
   *  the established last-presented rule. */
  askedEb?: number;
  interestedPropertyId?: number; // EB the client praised/anchored (funnel-arming)
  lastGhostEb?: number;         // last EB served the not-found pivot — where-is
                                 // follow-ups still NAME it (the where-stuck fix);
                                 // never used to arm the funnel
  /** The last missing/taken property the client asked about; its follow-ups
   *  (sold? / when free?) are answered from this record before any funnel. */
  unavailableProperty?: UnavailableProperty;
   presentedIds?: number[];      // ALL EBs shown so far (excluded from later batches)
  currentBatch?: number[];      // EBs in the CURRENT presentation batch
  /** WHAT HER LAST ANSWER NAMED, AS TYPED DATA (the [12:25]/[14:20] captures):
   *  «that one at 490 m» and «both» must resolve against the answer the client
   *  is reading, not against a batch or a booking from another day. Written
   *  ONCE in `sendRaw`, from what the lane passes — never parsed from the reply
   *  text unless a lane passed nothing (that logs a parse miss). Additive: no
   *  existing reader changes semantics. */
  lastServedEntities?: ServedEntity[];
  /** The last five answers' entities, oldest first (a 5-turn ring: a referent
   *  older than that is not found — acceptable for V1, see the records note). */
  recentServedEntities?: ServedEntity[][];
  /** The property set ONE answer served — the «двата»/«both» referent, read
   *  before `presentedIds` and `visitEbs` because those can name an older
   *  turn's cards. */
  servedSet?: number[];
  /** PROPERTY HISTORY (Class D): every property this chat resolved/served,
   *  oldest first. It records the property the client saw on the site (the
   *  viewed properties and recent views) so a site-listing referent resolves
   *  from the record instead of the discovery funnel. */
  propertyHistory?: number[];
  /** THE RENT THE CLIENT STATED (Class B): a stated monthly rent is property
   *  money, never the viewing fee; the handler records it here so the rent
   *  mention cannot be read back as a fee rung. */
  rentStated?: number;
  /** The EBs she just DESCRIBED in the which-one ask (the [09:59] capture).
   *  Two things read it: «опиши ми ги?» serves the bank's own data for THESE
   *  flats (the records she has — never «немам детали»), and a pick of one of
   *  them opens the availability answer instead of a card re-description. */
  describedEbs?: number[];
  /** THE LISTING THE CLIENT DESCRIBED (the [05:48]/[05:51] captures): he
   *  recalled a house/shop he had seen with us by its category, its place and
   *  the money he remembers — «имавте дуќан кај Католичка за 1000 евра
   *  кирија». The description is kept so his NEXT turn («не му го памтам
   *  бројчето») answers with the SAME candidates instead of restarting the
   *  funnel and asking for the area a second time. */
  recallQuery?: {
    /** куќа | деловен простор | плац | гарсоњера | стан — the category noun. */
    kind?: string;
    /** The price the client remembers (a band, never a live quote). */
    price?: number;
    /** The place (map name) the listing was described at. */
    place?: string;
    /** The AREA criterion the listing was described IN («во Маџар Маало»). */
    area?: string;
    service?: 'rent' | 'buy';
  };
  /** WHEN THE CLIENT LAST HEARD A ROUTE STATUS BUMP (see routeStatusLine): a
   *  parallel owner round may take many minutes, and the chat must not go
   *  silent after the first owner answers — but it must not become a census
   *  either. Timestamp, not a boolean, so the next round starts fresh. */
  routeStatusAt?: number;
  /** The place the described flats sit near (the landmark the client named).
   *  It scopes the continuation of that hunt — the next options come from
   *  THERE, and only the client's «да» to the other-neighbourhoods question
   *  releases it (a place-locked hunt must not silently change places). */
  clarifyAnchor?: { name: string; lat: number; lon: number };
  /** A STREET THE CLIENT NAMED (the canonical map name, never echoed): a search
   *  geography of its own. It fills `location` when the funnel owes one, becomes
   *  the second geography (`areaAlternative`) beside a named place, and keeps
   *  the street's own rows in the pool regardless of the place's area lock. */
  streetAnchor?: string;
  /** EVERY street this search named, in the client's order (the owner's
   *  2026-12-10 rule: a street is a LANDMARK-like search geography, never its
   *  neighbourhood). The first one mirrors `streetAnchor` for the singular
   *  lanes; the pair queue appends one leg per entry, each NAMED BY THE STREET. */
  streetAnchors?: string[];
  /** The area the named street's OWN stock files under (see namedStreet). It
   *  marks the street's feed area as a STREET geography, so the pair draws its
   *  card from the street's rows/ring — never from the whole district. */
  streetArea?: string;
  alternativesExhausted?: boolean;
  ladderKey?: string;           // presentation ladder: the search key (loc|service|budget) the queue was built for
  ladderQueue?: number[];       // presentation ladder: remaining EB ids in ladder order (top → cheapest → middle → rest)
  areaExhausted?: boolean;      // the selected area(s) are drained and Lina ASKED
  /** The drained area/anchor the latest widen released. locateNextOptions
   *  excludes it so «another neighbourhood» never serves the same area it
   *  just called empty (the 12:19 Center contradiction). Cleared by any new
   *  search geography. */
  widenExcludeArea?: string;
  widenExcludeAnchor?: { name: string; lat: number; lon: number };
  /** Near-center ladder ("vo blizina na centar" — the 23:08 protocol):
   *  'ask' = Lina asked whether a specific neighborhood is in mind;
   *  'ring' = mixed pairs from the center-border ring (Карпош, Аеродром,
   *  Кисела Вода), with client-eliminated areas dropped from the ring. */
  nearCenter?: { stage: 'ask' | 'ring'; ring: string[] };
                                // whether to widen — agreement releases the lock
  name?: string;
  phone?: string;
  /** The cheaper-lane two-way choice (the [14:46] rule): nothing cheaper with
   *  the SAME characteristics exists in the chosen naselba, so Lina asked —
   *  smaller+cheaper HERE, or same characteristics in NEIGHBOURING naselbi?
   *  Set only while that question is the client's open context; the answer
   *  message routes on it. */
  cheaperChoicePending?: boolean;
  /** The [20:33] two-way choice: the criteria-fitting pool is exhausted and
   *  Lina asked whether the client wants something MORE EXPENSIVE in the same
   *  area or the SAME price in other neighborhoods — set while that question
   *  is the client's open context; the answer message routes on it. */
  moreChoicePending?: boolean;
  /** THE INVENTORY ASK WAITING FOR ITS TYPE (the [02:15] capture):
   *  «STO IMATE VO BUNJAKOVEC?» names a place and asks for stock, but neither a
   *  service nor a property type is on file — a pair of flats for a client who
   *  may want a shop is a guess. Lina asks the TYPE (стан/куќа/деловен
   *  простор/плац) and this flag makes the ANSWER a serve turn: the type + the
   *  place are enough to present a pair and ask that type's characteristics.
   *  Cleared the moment the client answers. */
  inventoryPending?: boolean;
  /** CLASS discovered-facts-memory (the 13:24 capture): the asked criteria
   *  across discovery turns — region, bedrooms, rent budget, type and market.
   *  The canonical slot fields mirror them; this record is the cross-turn
   *  memory a bare «300» reads as rent, never an EB. */
  discoveredFacts?: {
    location?: string;
    bedrooms?: number;
    rentBudget?: number;
    service?: 'rent' | 'buy';
    type?: string;
  };
  /** A BLANK OPTIONS SERVE WAS SHOWN (the [01:45] capture): «што имате
   *  интересно кај X» is answered with the rows near the place, while the TYPE
   *  is still unknown — so the batch on the table is NOT the type's pair. The
   *  next message that names BOTH the market and the type must serve that
   *  type's pair (never re-serve the blank batch, never re-ask the place); this
   *  flag is what lets the typed-answer lane fire after a batch was shown, and
   *  it clears the moment the typed serve happens. */
  inventoryOptionsServed?: boolean;
  /** The property the cheaper search anchors on — what he CHOSE. Filled from
   *  the focused EB when the two-way choice is asked; the "elsewhere" answer
   *  re-uses these characteristics verbatim in the other naselbi. */
  cheaperAnchor?: { bedrooms?: number; sqm?: number; house?: boolean; business?: boolean; price?: number };
  viewingFeeAgreed?: boolean;
  /** MIRROR-ONLY MEMORY (proposal Phase 4): the client's PREVIOUS message,
   *  copied onto the slots view the shadow router predicts with. A handful of
   *  lanes are continuations of the last turn — «околу 130000 беше» after
   *  «гледав една куќа … на сајт» is the remembered-property flow — and the
   *  predicate is text+state+memory, so a mirror that only sees the current
   *  sentence predicts FALLTHROUGH for a turn the executor serves. Never read
   *  by a serving path. */
  mirrorPriorUserText?: string;
  /** MIRROR-ONLY MEMORY: the evident number the PREVIOUS answer was about. The
   *  executor reads it off the turn record to continue a conversation about a
   *  flat it described one message ago («околу 130000 беше»); the mirror needs
   *  the same fact or it predicts FALLTHROUGH for that continuation. */
  mirrorLastTargetEb?: number;
  /** MIRROR-ONLY MEMORY: the offer the turn boundary just consumed. The
   *  executor reads `pendingOffer` into a local and clears the slot (so a
   *  stale yes cannot revive it), which left the routing mirror blind to the
   *  very fact the rate/show lanes are gated on — it predicted a lower row
   *  for every answer to her own question. Never read by a serving path. */
  mirrorPendingOffer?: { kind: 'compare' | 'show'; eb: number };
  /** MIRROR-ONLY MEMORY: her last line ended with the street band's widen
   *  question. The band-row identity lane is gated on that fact (a question is
   *  answerable only while it is the one that just ended the turn), and the
   *  mirror needs it too. Never read by a serving path. */
  mirrorBandAsked?: boolean;
  /** MIRROR-ONLY MEMORY: the resume bridge just asked «Дали организираме
   *  посета?». Its agreement turn serves the visit fee for the flats on the
   *  table (see `serveResumeVisitAgreement`), and the mirror needs the same
   *  fact. Never read by a serving path. */
  mirrorResumeVisitAsk?: boolean;
  /** MIRROR-ONLY MEMORY: her last reply was the exhausted-area ask (the one
   *  that ends with «…или да погледнеме во друга населба?»). A bare agreement
   *  is the widen answer ONLY while that question is the one on the table. */
  mirrorLastAssistantExhausted?: boolean;
  /** THE RESUME BRIDGE ASKED «Дали организираме посета?» (the [14:20] capture)
   *  while flats were on the table. The question is a promise: the next turn's
   *  agreement is the visit for THOSE flats and discloses the fee first. Any
   *  other message clears it — a stale yes must never revive it. */
  resumeVisitAsk?: boolean;
  /** THE FEE HAS BEEN TOLD ONCE (the [20:40] capture): the visit-fee figure
   *  (300/500 денари) was disclosed and the client has not answered yet. This
   *  is what makes the NEXT «да» the agreement — without it the funnel
   *  re-disclosed the fee on the first «да» and only collected the contact on
   *  the second one. Cleared once the agreement is taken. */
  feeDisclosed?: boolean;

  /** THE QUESTION WE JUST ASKED IS A PROMISE (the [05:58] capture): the answer
   *  turn offered «Дали сакате да го споредам со останатите понуди во истата
   *  населба?», the client said «DA MOZE», and the funnel read that as visit
   *  consent — name and phone, with the fee never mentioned. An offer nobody
   *  owns is a broken promise, so the offer records itself here and the NEXT
   *  turn consumes it (the lane clears it on every turn either way: a promise
   *  lives for one reply, never for the rest of the chat). */
  pendingOffer?: { kind: 'compare' | 'show'; eb: number };
  // v2 — visit sub-funnel
  visitTime?: string;           // client's proposed time (free text)
  /** TODAY-VISIT PROPOSAL RECORD (Class 13/14): the date (ISO), the clock
   *  (HH:MM when named), the day label ("today" / "tomorrow" / weekday) and
   *  the one-turn flag. `oneTurn` is true only for a visit TODAY with a time
   *  available; the handler then completes the protocol without re-asking the
   *  day or the clock. `operatorNotified` records the owner ping. */
  visitProposal?: {
    dateIso: string;
    time?: string;
    dayLabel: string;
    oneTurn: boolean;
    canonical: string;
    recordedAt: number;
    operatorNotified?: boolean;
  };
  /** DAY-MEMORY RECORD (Class 14): the day the client stated in an earlier
   *  turn ("денес", "утре", "петок") survives the turns that do not complete
   *  the visit; a later clock-only answer completes it. */
  visitDayMemory?: {
    dateIso: string;
    dayLabel: string;
    phrase: string;
    recordedAt: number;
  };
  /** Owner availability windows parsed by slotOffer (all-day/window) + the
   *  client's recorded consent, used to stop an unconsented hour. */
  ownerConsentWindows?: Record<string, { allDay: boolean; from: number; to: number }>;
  clientConsent?: Array<{ eb: number; hour: number; accepted: boolean }>;
  ownerTime?: string;           // owner's counter-proposal (from OwnerAgent)
  /** The canonical term LAST sent to the owner. A later, different client
   *  proposal is a SECOND owner turn — it relays "the client can't do X,
   *  here is Y" instead of repeating the first-time availability intro. */
  ownerAskTime?: string;
  /** THE CLEAN PRICE THE OWNER WAS ASKED TO CONFIRM (the owner's 2026-11-11
   *  brief). Set when the first availability ask carried the price question;
   *  the verdict seam then reads any figure in the owner's answer as a CLEAN
   *  price (recomputed into the final price through Ana's formula) instead of
   *  a final price dictated over the phone. Cleared with the check. */
  ownerAskCleanPrice?: number;
  /** THE CLEAN PRICE THE OWNER CONFIRMED IN THE STANDARD OWNER ASK, keyed by
   *  EB. The later visit-order ask quotes this figure — the feed row may have
   *  no clean price (or an older one) and must not quote a stale ad price the
   *  owner has superseded. */
  ownerCleanConfirmed?: Record<number, number>;
  /** A clean-price correction was relayed to the client in this exchange — a
   *  later complaint about the price gets the owners-may-reprice disclaimer. */
  priceChangePending?: boolean;
  /** A price change the owner reported WITHOUT answering the visit term (the
   *  operator's 2026-12-29 rule). The app/Hermes row is already queued; the
   *  client must not hear any confirmation until the owner explicitly confirms,
   *  negates or counters the term. Consumed when his later verdict answers the
   *  term: the notice then rides the client relay exactly once. */
  ownerPriceNoticeAwaiting?: Record<number, { clean: number; agency: number; previousAgency?: number; at: number }>;
  /** Per-EB agency price changes relayed to the client on a route summary,
   *  awaiting his approve/decline decision. Clean stays internal; the client
   *  hears the new and previous agency figures and the visit terms. */
  ownerPriceChanges?: Record<number, { clean: number; agency: number; previousAgency?: number; at: number }>;
  ownerPriceChangeAsked?: boolean;
  /** THE OWNER QUESTION THAT IS STILL WAITING FOR AN ANSWER (class
   *  owner-price-change follow-up): after «цената е променета» without a
   *  figure Lina asked ONE owner for the new clean price of ONE flat. Until
   *  that answer arrives, the owner's next line belongs to THIS flat even
   *  when another flat's owner check is open — and a bare amount is a price,
   *  never a client budget. Cleared when the clean price is applied. */
  ownerPendingQuestion?: {
    kind: 'clean_price';
    eb: number;
    askedAt: number;
    baselineClean?: number;
  };
  ownerAvailability?: { status: string; at: number; eb: number; source: string };
  /** THE DAY'S VISIT CHAIN (the owner's 2026-11-11 brief): several flats asked
   *  for a visit on one day are arranged as one non-stop, hour-by-hour route.
   *  Each stop carries the owner's answer; when every owner has answered, the
   *  solver lays the chain out and the client confirms it in one yes. */
  visitPlan?: import('../visits/chain').VisitPlanState;
  /** The client asked to see SEVERAL flats in one day (his own plural wording).
   *  It outlives one plan: after a route is abandoned (no owner could link the
   *  hours, or the client moved the day) his next term is the SAME route, not
   *  a sudden single visit — the brief's «several stays several». Cleared when
   *  the route is booked. */
  visitWanted?: boolean;
  /** ONE DAY OR SEVERAL? (the owner's 2026-11-24 brief.) A client asking to
   *  see SEVERAL flats is asked once whether they should all happen on one day
   *  or be spread over different days, and is told that each visit takes an
   *  hour — so he can pick which to do on the day he has free and leave the
   *  rest for later. `visitDayAsked` stops the question repeating, and
   *  `visitDayChoice` carries his answer into every later term ask. */
  visitDayAsked?: boolean;
  visitDayChoice?: 'same' | 'split';
  /** CLASS time-not-available-client-chooses: after a no-link the stale term
   *  slots are cleared and this arm makes the client's next turn (new day+time,
   *  day-only, or availability) own the new route instead of a generic lane. */
  visitTermReaskArmed?: boolean;
  /** The day the client chose on a bare-day answer, waiting for the clock. */
  visitChosenDayMs?: number;
  /** THE FLATS THE CLIENT NAMED for that visit, in his own order — the set the
   *  fee subject line, the fee arithmetic and the route's owner asks all read.
   *  It outlives the turns that will not carry the numbers: the visit command
   *  («DOGOVORI MI DA GI POSETAM 82 I 77») is answered by the fee disclosure
   *  and then by contact collection, and three turns later the client says
   *  only «овие два». Without this memory the set fell back to every card ever
   *  presented (the [11:18] V16K11 capture asked the owners of 84, 82, 77 and
   *  53 for a two-flat visit). A later naming overwrites it; the route's
   *  booking clears it; a flat that leaves the screen is filtered out. */
  visitEbs?: number[];
  /** CLASS single-property-visit-ask: the visit subject resolved from the
   *  client's own reference (named EB, explicit pair, or deictic). A later
   *  short answer («OK», «закажи», «во ред») continues THIS set, never the
   *  served pair it was picked from. */
  resolvedVisitSet?: number[];
  /** The turn on which resolvedVisitSet was recorded (keeps a stale set from
   *  outliving the live visit context). */
  resolvedVisitTurn?: number;
  /** THE HOURS A DEFERRED FLAT'S OWNER ACTUALLY GAVE (EB → hours), remembered
   *  ACROSS DAYS. The day he missed is gone, but what he said about his own
   *  availability is not: the next plan aims his first question at HIS hour
   *  instead of re-asking the client's anchor hour he already refused, and the
   *  copy can name the hour honestly. Cleared when the flat is booked or the
   *  client releases it. */
  deferHours?: Record<number, number[]>;
  /** HOW MANY DAYS EACH FLAT HAS MISSED (EB → count). The first miss is an
   *  ordinary deferral; from the second on, chaining him again is the loop this
   *  counter exists to break (the day's route is not the place to keep asking
   *  an owner whose hours cannot link — he is arranged alone, on the client's
   *  word, and the client may release him instead). Cleared on a booking. */
  deferCounts?: Record<number, number>;
  /** THE FLATS THE ROUTE STOPPED CHAINING (missed twice): each is arranged on
   *  its own, one client term each, and named in the ask. `visitEbs` holds the
   *  flats that still chain, so a solo flat is never re-asked for a route. */
  soloEbs?: number[];
  /** THE FLATS THE CLIENT RELEASED («остави го»): remembered so the fallbacks
   *  stop offering them (a batch-tail subject, a plural route over the screen),
   *  while a client who NAMES one again still gets it — a release is a decision
   *  about an owed flat, not a ban on the property. */
  releasedEbs?: number[];
  /** How many stops the confirmed route has (>= 2 marks a chain for the visit
   *  protocol's plan line). Set when the route is booked. */
  chainSize?: number;
  /** THE DAY THE OWNER HIMSELF NAMED (the [10:24] capture). An owner answers a
   *  clock re-ask in TWO messages: «PETOK» and then «OKOLU 5 MOZAM». The clock
   *  arrives day-less, was dated to TODAY by the display normalizer, and reached
   *  the client as «Вторник, 03.11.2026 во 17:00» — a weekday and a date the
   *  owner never said — while the raw «Околу 5» was stored as ownerTime /
   *  ownerCounterTime (the term the client accepts, and the term the next owner
   *  ping calls "refused"). This seed donates HIS day to his own clock.
   *  Replaced by each clockless counter, consumed by the fixed counter/ok/gone. */
  ownerClockDay?: string;
  /** The open WHOLE-DAY counter the owner just gave («ke mora vo ponedelnik,
   *  bilo koe vreme» — seeded into visitTime so the client's exact-clock answer
   *  completes the owner's own day). While it is set, the client's completed
   *  term is an ACCEPTANCE of the owner's counter, never a refusal — the owner
   *  follow-up must read acceptance («го прифати Вашиот предлог»), because a
   *  «не е во можност» ping for a term the owner himself proposed erased the
   *  coordination (the [01:07] capture: the client agreed to 17:00 and the
   *  owner was asked about «не е во можност… 05:00»). Cleared on any owner
   *  verdict (fixed counter / ok / goneclose the whole-day offer). */
  ownerCounterWholeDay?: string;
  /** The FIXED term the owner last countered with (a time he proposed, not the
   *  client's). The next client proposal refuses THAT term, so the owner ping
   *  must name it — the [17:45] capture asked the owner about «18:30» after the
   *  owner himself had offered 16:00, so the follow-up accused the client of a
   *  refusal he never made. Consumed by the next owner ask. */
  ownerCounterTime?: string;
  feeRejections?: number;       // VISIT-FEE ladder: 1..3; 3 = graceful close + customer queued
  /** THE CHARGE HAS BEEN PUT TO THE CLIENT, AMOUNT-FREE (the intake
   *  explanation, `FEE_NAG_MIDFUNNEL`). DISTINCT from `feeDisclosed`, which
   *  means the sanctioned figure for a known market was served: the arbitration
   *  reads `feeDisclosed && !service` as a LOST market (the overnight loss) and
   *  vetoes the ladder. A client who objected before any flat was on the table
   *  has been told the charge exists and nothing else, so the pre-disclosure
   *  window is spent (the next nag climbs) while the ladder may still serve its
   *  agnostic rung. Before this the window never closed: five identical
   *  «NAPLATUVATE ?» turns drew five rationales and the counter stayed at 0. */
  feeExplained?: boolean;
  /** RENT-COMMISSION ladder (the second money topic, see provisionLadder): its
   *  own counter so resisting the commission never burns a visit-fee rung and
   *  vice versa. 1..3; 3 = graceful close + customer queued. Only the rent
   *  script uses it — a buyer pays 0% commission, so a "refusal" there is a
   *  misunderstanding answered with the 0%-clarification (no rung burned). */
  provisionRejections?: number;
  negotiationCount?: number;    // owner counter-proposals so far (cap)
  // Question-prefix counters ("once per funnel"): discoveryAsks counts criteria
  // questions actually asked, contactAsks counts contact asks sent. The first of
  // each carries its prefix (FIRST_QUESTIONS_PREFIX / LAST_INFO_PREFIX); retries
  // and later questions stay plain so the flourishes are never repeated.
  discoveryAsks?: number;
  contactAsks?: number;
  agentName?: string;           // assigned by AgentDispatcher (code, never LLM)
  agentPhone?: string;
  soldEb?: number;              // property known to be gone — excluded from alternatives
  /** EB the client was just told is GONE, together with the offer "shall I
   *  show you something else with similar characteristics?". The next inbound
   *  consumes it: an agreement serves the next matching pair (rooms, area,
   *  price band around the gone property), anything else clears it. */
  goneAlternativesEb?: number;
  queueAfterContact?: boolean;  // exhausted-options flow: collect contact, then queue
  ownerContactPending?: boolean; // availability ack sent — waiting for client to confirm they WANT owner contact (fee comes AFTER this)
  pendingVisitConfirm?: boolean; // a re-confirm ("Дали сè уште сте заинтересирани за посета?") is open — a bare "да" now OPENS the fee protocol (the [13:28] multi-question capture), never a card re-serve
  byeServed?: boolean;           // a farewell was already sent this session — a SECOND goodbye gets the short bye.again parting, not a repeated thank-you
  exitCheckServed?: boolean;      // the exit final-check („дали некоја понудена опција има шанса?“) was already asked this session — an exit-shaped repeat goes straight to the farewell lanes
  bothServices?: boolean;        // client wants BOTH buy and rent — ask property type first, then service
  nearbyLandmarks?: string[];     // top-3 nearby landmark names for rotation ("каде?" → first, "каде поточно?" → second, …)
  nearbyLandmarkCoords?: Array<{ lat: number; lon: number }>; // parallel coords for Google Maps links
  nearbyLandmarkPlaceIds?: Array<string | null>; // parallel Google place_ids → ?cid= place-card links
  /** Parallel map TYPES. A follow-up may name the place the chat just served
   *  by its CLASS («на колкаво растојание е од ГРАДИНКАВА?» — the [12:28]
   *  capture): the class is what binds that word to this slot, and a name
   *  search has nothing to look up (see placeTypesFromNoun). */
  nearbyLandmarkTypes?: Array<string | undefined>;
  nearbyLandmarkEb?: number;      // WHICH property the slots were resolved for — a served slot must never outlive its property (21:51: EB 57 got EB 56's Завод landmarks 3.2 km away)
  /** THE FLATS THIS CHAT HAS BEEN ABOUT, most recent last (max 4). `presentedIds`
   *  is the last BATCH, so a client who asks about EB 52 and then about EB 51
   *  had ONE flat "on screen" — and «sakam da gi posetam ovie dva stana» became
   *  a one-flat visit ([06:40] capture). This is the conversation's set: every
   *  EB the client named or was served a card for, in the order it happened.
   *  It never decides what is "on the table" (the batch does); the plural-visit
   *  seams read it as the remembered set, and a released flat is dropped. */
  askedEbs?: number[];
  poiAnchor?: string;             // client's POI wish from the SEARCH phrase ("okolu Kapitol Biser") — presentation must find candidates NEAR this point, not just in the neighborhood
  poiAnchorTooFar?: boolean;      // the resolved anchor has NO in-pool property within the honest 1 km walk radius — the intro must say so
  /** THE ONE-KILOMETRE RING ASKS, IT DOES NOT DECIDE (the owner's [23:29]
   *  rule): nothing in the criteria sits within 1 km of the place the client
   *  named, so the turn asked «подалеку во истата населба, или друга
   *  населба?» and serves nothing until the client picks. */
  poiTooFarAsk?: boolean;
  /** WHICH place the ring ask was about. The ask is only answerable while the
   *  anchor is still that place — a place named in the meantime (or a pivot
   *  confirm) makes the pending ask about a geography the client has left. */
  poiTooFarAnchor?: string;
  /** The widen the client PICKED for the anchor: 'area' = farther inside the
   *  anchor's own naselba, 'city' = another naselba. While set, the ring no
   *  longer blocks the serve (the client released it). Cleared when a NEW
   *  place becomes the anchor. */
  poiWidenScope?: 'area' | 'city';
  /** THE AUTOMATIC PROPOSAL (the owner's landmark rule): the anchor's naselba
   *  still has in-criteria stock, but only BEYOND the 1 km ring. The turn names
   *  the place and the measured distance and serves those rows — this slot
   *  carries the naselba it proposed in, so the pool stays inside it without
   *  pretending the client picked a widen (that stays `poiWidenScope`). */
  poiAutoArea?: string;
  /** The measured distance to the nearest in-criteria row on the last anchored
   *  load — the ask states it instead of saying «далеку». */
  poiNearestM?: number;
  /** THE CLIENT'S STATED RADIUS in metres («ДО 2KM РАСТОЈАНИЕ»). The ring and
   *  the in-radius pool use it instead of the default 1 km walk. Unset means
   *  the default. */
  poiRadiusM?: number;
  /** WHICH row that distance belongs to (the [04:05] capture): the ring line
   *  says «најблиску што имам е на 1,4 km», and the client's next question is
   *  «кој е тој стан?». Without the row id the only answer was the same
   *  paragraph again. */
  poiNearestId?: number;
  /** THE ROW'S ЕВИДЕНТЕН БРОЈ for the same answer (the [21:25] capture): the
   *  reply named the distance (490 m) and not the flat, so the client heard a
   *  number with no listing. Written with `poiNearestId` at every measurement
   *  site and named in the sentence. */
  poiNearestEb?: number;
  /** The flat whose distance was LAST measured for a named place (the [04:46]
   *  capture). «48 NA KOLKU METRA E DO SITI MOL?» measures EB 48; the next
   *  sentence is only the destination («A DO LEPTOKARIJA?»), so the measurement
   *  lane needs to know which flat to measure from — otherwise the follow-up is
   *  answered with the card again. */
  lastDistanceEb?: number;
  /** The last distance answer covered the WHOLE served set (a plural ask).
   *  A bare «A OD <place>?» follow-up repeats that set, never one flat. */
  lastDistancePlural?: boolean;
  /** The AREA the landmark anchor gave the locate funnel (Broz Cafe → Центар).
   *  While slots.location still equals it, later details ("околу 200.000 беше")
   *  keep ranking from that landmark; a NEW neighborhood in the message means
   *  a different search and the landmark stops steering it. */
  poiArea?: string;
  /** EVERY place the client named in ONE message, in the order he said them
   *  («SAKAM STANCE OKOLU UNIVERZALNA , BUNJAKOVEC» — the [18:48] capture). The
   *  pair then SPANS the places: one card near each, cycling two at a time
   *  (1/2, 3/1, 2/3 for three places). Absent or a single entry keeps the
   *  single-anchor serve (the two nearest to that place). */
  poiPlaces?: Array<{ name: string; lat: number; lon: number; street?: string }>;
  /** CLASS G — named region/street filter: the canonical map names the client
   *  gave as FILTERS (e.g. Буњаковец, Рузвелтова), kept so the next criteria
   *  answer stays inside the same regions. */
  regionFilter?: string[];
  /** AN AREA THE CLIENT OFFERED AS AN ALTERNATIVE TO A PLACE («кај X ИЛИ ВО
   *  Аеродром», the [10:20] capture): both sides of the «или» keep their stock.
   *  The area stays in `location` for the wording, but it is ALSO a geography —
   *  loadProps gives it a pin from the rows the feed files under it and appends
   *  it to `poiPlaces`, so the single-area lock stands down and the pair draws
   *  one card per side instead of eliminating the place. */
  areaAlternative?: string;
  /** THE FLATS A SIDE-BY-SIDE COMPARISON WAS JUST MADE OF (the [09:15] V16K11
   *  capture): the table comparison names its rows, so a follow-up («а
   *  другиот?», «зошто тој е поевтин?») has the set the client is looking at
   *  instead of a feed-ordered guess. */
  compareEbs?: number[];
  /** THE COMPARISON-LIST RECORD (Class 4): when a comparison/per-m² handler
   *  or a list-append action serves a list, the property IDs, the list type
   *  and the list state are recorded here. The next turn's «листата» resolves
   *  against this record instead of the prose of the previous reply. */
  comparisonList?: {
    ids: number[];
    type: 'comparison' | 'per_m2' | 'list';
    state: 'open' | 'updated';
    updatedAt?: number;
  };
  /** id → the place THIS card was drawn for, so each card of a cross-place
   *  pair states its own distance ("на 220 m од Универзална Сала"). */
  /** `ownArea: true` marks an anchor that IS (or contains) this card's own
   *  naselba — the card must not measure itself from it (§4p). Marked where the
   *  anchors are built, because only the map can tell a RESIDENTIAL AREA row
   *  (suburb/quarter) from a facility. */
  pairAnchorOf?: Record<string, { name: string; lat: number; lon: number; ownArea?: boolean }>;
  /** id → the OTHER named places the SAME card stands within the honest radius
   *  of. Two places 1 km apart routinely share one flat (the only 2-room under
   *  budget near both) — that card answers for BOTH, and it says so ("на 240 m
   *  од Болница 8-ми Септември и на 720 m од Сити Мол") instead of the pair
   *  pretending one of the places has nothing. */
  pairAlsoNearOf?: Record<string, Array<{ name: string; lat: number; lon: number; ownArea?: boolean }>>;
  /** id → the STREET leg this card was drawn for: the hidden street name plus
   *  the VISIBLE name of its leg (the street's area — the street itself is
   *  never spoken). A street leg carries no distance anchor (an area centroid
   *  is not a street measurement), so the opener needs this separate record to
   *  name the geography the card answers (the [13:27] capture: «на Рузвелтова
   *  и околу Универзална» opened with the hall alone). */
  pairStreetOf?: Record<string, { street: string; name: string; d?: number }>;
  /** Places in the current search with NOTHING that matches the criteria —
   *  said plainly once each instead of silently dropping them from the pair. */
  pairEmpty?: string[];
  pairEmptySaid?: string[];
  /** A STREET BAND ASK, WAITING FOR THE CLIENT'S YES (the owner's 2026-12-13
   *  rule): these streets held no in-criteria row inside 200 m, but stock
   *  sits between 200 and 500 m. The pair serve asked «дали би Ви одговарало
   *  нешто подалеку од X?»; a yes moves exactly these streets to
   *  `streetWidenScope`. One question, one answer, never a silent widen.
   *  `eb` is the row that distance was MEASURED on: the client points at it as
   *  «тој на 490 м» (the [12:24] capture), and without it the mention lane had
   *  no row to name. */
  streetBandAsk?: Array<{ street: string; d: number; eb?: number; id?: number; from?: 'pair' | 'stock' }>;
  /** THE STREETS THE CLIENT WIDENED (the answer above). Their leg measures to
   *  `STREET_FAR_M` instead of `STREET_AT_M`; every other street keeps 200 m,
   *  and a new street/place search clears the list. */
  streetWidenScope?: string[];
  /** THE NEAREST STOCK AROUND AN EMPTY PLACE (the [16:44] field capture): the
   *  pair said «околу ТЦ Лептокарија немам ништо што одговара на овие
   *  критериуми» while a two-room flat stood 300 m from it. The ring rule says
   *  a place is never described as empty without saying what IS there: this
   *  records the nearest row outside the criteria (its own distance), and the
   *  opener offers it. `pairNearMissSaid` keeps the sentence to once per fact,
   *  like `pairEmptySaid`. */
  pairNearMiss?: { name: string; eb: number; d: number; noun: string };
  pairNearMissSaid?: boolean;
  /** THE (landmark, room category) CELLS that have nothing left under their own
   *  cap — the cross of the two criteria the client named in one breath
   *  («станови околу Буњаковец ИЛИ Капитол Мол: една спална до 150.000 или две
   *  до 180.000»). The serve that substitutes a category at one landmark says
   *  WHICH cell it is standing in for (the [09:14] V16K11 contract). */
  placeCategoryEmpty?: Array<{ place: string; rooms: number }>;
  /** Cells already announced — one sentence per cell per search. */
  placeCategorySaid?: string[];
  /** Cells whose cards have been ON THE TABLE for this search (the notebook
   *  the «ги исцрпивме» / «во моментов нема» distinction reads). `presentedIds`
   *  cannot serve: a ladder carve rewrites it to the batch in hand. */
  placeCategoryShown?: string[];
  /** The sentence the next card serve prepends (see placeCategoryDrainNote). */
  placeCategoryNote?: string;
  /** A place the client named as a DIFFERENT search location («a neshto kaj
   *  X?»): the criteria were confirmed, the next agreement applies this place. */
  pendingPivot?: { name: string; lat: number; lon: number };
  /** The [17:14] size-intent flag: "POMALO NESTO / нешто помало" means
   *  SMALLER-than-what-was-shown — could be a garsonjera OR a small 1-bedroom
   *  flat. The bedrooms slot alone must not decide the answer, so the pomalo
   *  ask fires and this flag stays set until the client names the size:
   *  "garsonjera" → slots.garsonjera (≤35 м² pool, 1-bedroom fallback),
   *  "edna spalna" → bedrooms 1; "2 spalni" → clears the flag (2+ is not
   *  "small" — the normal lane serves it). */
  pomaloSize?: boolean;
  landmarkIndex?: number;         // how many landmarks have been revealed so far
  /** The landmark NAME last served from the rotation. A client who answers
   *  "kade ima reptil tamu?" / "ne znam toa" is saying that anchor means
   *  nothing to them — the ladder serves the NEXT one instead of re-explaining
   *  the same name (or, worse, pivoting to the fee pitch). */
  lastLandmark?: string;
  addressProtocolIndex?: number;  // rotation index for address-privacy protocol variants
  addressProtocolEb?: number;     // WHICH property (Евидентен број) the protocol round count belongs to — the counter is PER PROPERTY: round 2 of EB 50 must never serve for EB 76
  lastPrice?: string;            // last price answered to the client (for "та цена" resolution)
  /** WHAT HER LAST LINE SAID, AS A SLOT (see `rememberAssistantLine`): two
   *  follow-up lanes bind to the SHAPE of the previous answer, and reading that
   *  out of `history` is invisible to the routing mirror (it only ever sees
   *  text, state and slots). Recording it when the line is pushed keeps ONE
   *  source, so the mirror can predict the lane the executor serves. */
  lastQuotedEb?: number;         // the flat her last line quoted a price for («… Евидентен број 69 чини …»)
  /** THE LAST COMPUTED ARITHMETIC RESULT, typed: «2% OD TOA» must point at
   *  THIS result (e.g. 568.308), never at a quoted price or a guessed card. */
  lastComputedResult?: { value: number; expression: string; turnId: number };
  /** THE LAST PAIR/SET THE CLIENT NAMED or the answer served: used by set-sum
   *  arithmetic and the details action without re-deriving it from history. */
  lastNamedSet?: number[];
  /** THE EBs THE CLIENT SAID HE SAW («GI GLEDAV»): distinct from served set,
   *  which is what Lina last showed. */
  visitedEbs?: number[];
  /** THE ROWS BEHIND A PRICE BAND (the [16:58] field capture): «цените
   *  варираат од 1.986 до 2.296 евра за м² околу ТЦ Лептокарија» states
   *  figures FROM ROWS without naming them, so «кој ти е за 1.986?» had no
   *  referent and answered the last card on the table — a flat 6,7 km away in
   *  another naselba. The band's own rows are kept (ids, feed order), and the
   *  per-m² lane resolves a figure the client quotes against THEM. */
  lastBandRows?: number[];
  lastReplyNamedFloor?: boolean; // her last line named a кат/спрат — what makes a bare «POSLEDEN ?» a top-floor ask
  /** Her last line put the VISIT TERMS in play (named «условите за посетата»
   *  or stated the visit-fee disclosure): what makes a bare «POJASNI GI» /
   *  «Кои услови?» / «what are the terms?» the TERMS ask (Class B). */
  lastReplyNamedVisitTerms?: boolean;
  /** The OWNER's own strike counter — the same 3-strike insult protocol the
   *  client runs, kept SEPARATE: a rude owner must never ban the client's
   *  chat, and the client's strikes must never silence the owner. */
  ownerStrikes?: number;
  /** Strike 3 on the owner side: his pane stops getting answers (the operator
   *  is alerted and takes over). Cleared with the rest of the slots. */
  ownerMuted?: boolean;
  /** THE OWNER ASKED WHO WILL RENT IT (the #4 field request, 2026-11-12):
   *  «КОЈ САКА ДА ЈА ИЗНАЈМИ?» is relayed to the client as «За кого би била
   *  изнајмена недвижноста?», and THIS flag marks the chat as waiting on that
   *  answer — the client's reply is forwarded to the owner and the turn ends.
   *  Cleared when the answer is relayed (or when it is not an answer at all). */
  ownerTenantAsk?: boolean;
  /** THE PROPERTY ENTRY DATE RECORDED AT OWNER-ASK TIME (feed `created_at`
   *  per EB). The owner's «КОГА СМЕ КОМУНИЦИРАЛЕ ЗА СТАНОТ?» is answered from
   *  this record; parallel owners on a route keep one date per EB. */
  ownerPropertyEnteredAt?: Record<string, string>;
  /** THE OWNER'S EXTRA CONDITIONS AS THEY REACHED THE CLIENT (the operator's
   *  2026-11-12 request): his own words about a deposit / first rent / advance.
   *  Kept for the confirmation copy and the record. */
  ownerConditions?: string;
  /** The conditions have been relayed and the client has NOT yet answered —
   *  the visit stays HIS decision (the same gate a moved price uses). Cleared
   *  when the visit is booked (or the chat moves off that term). */
  ownerConditionsPending?: boolean;
  /** Generated (LLM) answers served in THIS session — the budget that stops a
   *  chatty client buying one Gemini call per message. Cleared with the rest of
   *  the slots on resetToIdle, so every new funnel gets a fresh allowance. */
  generatedAnswers?: number;
}

export type HistoryMsg = { role: 'user' | 'assistant'; text: string };

export interface ChatSession {
  chatId: string;
  channel: string;
  state: State;
  slots: SlotData;
  strikes: number;
  lastInboundAt: number;
  lastOutboundAt: number;
  outboundCount: number; // consecutive outbound since last inbound (Viber 100/hr rule)
  history: HistoryMsg[];
  returnState?: State;
  createdAt: number;
  terminatedAt?: number;
  resetGreeting?: boolean;
  /** Set when the reset came from strike-3 termination expiry — the next
   *  inbound ALWAYS gets the greeting, even a business-shaped message (the
   *  [12:32] no-eat rule applies only to ordinary idle resets). */
  resetFromTerminated?: boolean;
  /** THE PREVIOUS TURN, exactly as it happened (see src/handlers/turn.ts): what
   *  the client sent, which lane served, which facts were used and the text that
   *  was ACTUALLY delivered. One record, not N per-lane beliefs. Survives
   *  restarts with the session, so a client coming back hours later can still
   *  ask about an answer this appliance gave. */
  lastTurn?: TurnAudit;
  /** THE LAST FEW TURNS, newest last (bounded to 3). One record deep is enough
   *  to answer «what did you just say?»; «why did you tell me it was gone?» is
   *  asked one or two turns AFTER the wrong answer, so the explanation lane has
   *  to see past the immediate predecessor. Each entry's own `previous` is
   *  dropped for storage — the chain lives here, not nested inside records. */
  recentTurns?: TurnAudit[];
  /** THE ACTION THE LAST REPLY PROPOSED (the [19:19] capture): a yes/no
   *  question over a SET. The next turn resolves «него», «за 78», «двата»
   *  against THIS record before any action handler runs. */
  /** Pending question record: the action of the last question Lina asked, so a
   *  bare answer («6» to «Во колку часот точно?») is interpreted in context
   *  instead of re-asking the same question (the 13:40 class). */
  pendingQuestion?: { action: 'visit_time' | 'budget' | 'bedrooms' | 'flats_count' | 'floor' | 'day'; question?: string };
  pendingActionProposal?: PendingActionProposal;
  /** ALL unanswered questions Lina asked on the last question turn. One
   *  record per question; a two-question reply stores both so a short answer
   *  can be resolved by target or clarified instead of falling to the bank. */
  pendingQuestions?: PendingQuestion[];
  /** One increment per client turn — the proposal's 5-turn TTL. */
  turnSeq?: number;
}

export function freshSession(channel: string, chatId: string): ChatSession {
  return {
    chatId, channel,
    state: 'idle',
    slots: {},
    strikes: 0,
    lastInboundAt: Date.now(),
    lastOutboundAt: 0,
    outboundCount: 0,
    history: [],
    createdAt: Date.now(),
    resetGreeting: false,
  };
}

export function isExpired(s: ChatSession, ttlMinutes: number): boolean {
  return Date.now() - s.lastInboundAt > ttlMinutes * 60_000;
}

export function touchInbound(s: ChatSession): void {
  s.lastInboundAt = Date.now();
  s.outboundCount = 0; // user replied -> Viber resets the 100/hr budget
}

export function touchOutbound(s: ChatSession): void {
  s.lastOutboundAt = Date.now();
  s.outboundCount += 1;
}

export function canSend(s: ChatSession): boolean {
  return s.outboundCount < 100; // Viber hard limit without user reply
}

export function resetToIdle(s: ChatSession): void {
  const fromTerminated = s.terminatedAt !== undefined; // capture BEFORE the clear below
  s.state = 'idle';
  s.slots = {};
  s.strikes = 0;
  s.history = [];
  s.returnState = undefined;
  s.terminatedAt = undefined;
  s.pendingActionProposal = undefined;
  s.pendingQuestions = undefined;
  s.pendingQuestion = undefined;
  s.turnSeq = undefined;
  s.resetGreeting = true; // next inbound gets a fresh greeting (prototype resetSession)
  s.resetFromTerminated = fromTerminated;
}

export function pushHistory(s: ChatSession, msg: HistoryMsg, max: number): void {
  s.history.push(msg);
  if (s.history.length > max) s.history = s.history.slice(s.history.length - max);
  if (msg.role === 'assistant') rememberAssistantLine(s, msg.text);
}

/** THE NOTEBOOK REMEMBERS THE SHAPE OF HER OWN LAST LINE (§4q).
 *
 *  Two follow-up lanes bind their referent to the PREVIOUS ANSWER rather than
 *  to a slot the client filled: the price-quote anaphor («„КОЛКУ Е ТОА
 *  ПОКВАДРАТ"» after «Станот со Евидентен број 69 чини 99.000 евра») and the
 *  elliptical floor question («POSLEDEN ?», a top-floor ask only after a line
 *  that named a кат). The executor always read those out of `history`, which
 *  the routing mirror cannot see (it gets text, state and slots), so both
 *  turns were PREDICTED one row lower while the executor served INFO_ASK.
 *  Recording the two facts here, where the line itself is pushed, gives the
 *  mirror the same memory through the same channel as every other lane: the
 *  slots. The history regexes stay as the fallback in `lastQuotedEb` /
 *  `detectInfoFacets`, so a session written before these slots still answers. */
function rememberAssistantLine(s: ChatSession, text: string): void {
  const quote = /Евидентен број\s+(\d{1,6})\s+чини\b/u.exec(text);
  s.slots.lastQuotedEb = quote ? Number(quote[1]) : undefined;
  s.slots.lastReplyNamedFloor = /(?:кат|спрат|приземје|сутерен)/iu.test(text) || undefined;
  s.slots.lastReplyNamedVisitTerms = namesVisitTerms(text) || undefined;
}

/** Assistant texts already sent in this session — the response bank uses these
 *  to avoid repeating a sentence that was just used. */
export function assistantTexts(s: ChatSession): string[] {
  return s.history.filter(m => m.role === 'assistant').map(m => m.text);
}

export function buildGreeting(s: ChatSession): string {
  return randomGreeting(assistantTexts(s));
}

export class SessionStore {
  constructor(private db: Db) {}

  get(chatId: string): ChatSession | null {
    const row = this.db.db.prepare('SELECT data FROM sessions WHERE chat_id = ?').get(chatId) as
      { data: string } | undefined;
    return row ? (JSON.parse(row.data) as ChatSession) : null;
  }

  set(s: ChatSession): void {
    this.db.db.prepare(
      `INSERT INTO sessions (chat_id, channel, data, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(chat_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
    ).run(s.chatId, s.channel, JSON.stringify(s), Date.now());
  }

  delete(chatId: string): void {
    this.db.db.prepare('DELETE FROM sessions WHERE chat_id = ?').run(chatId);
  }
}
