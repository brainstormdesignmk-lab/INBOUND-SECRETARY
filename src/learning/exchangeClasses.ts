/**
 * V1 conversational class registry + deterministic resolver.
 *
 * This is the smallest extension needed to connect the existing V1 assets
 * (answer bank, class-table training labels, classifier ledger, replay tests).
 * A class is a conversational meaning, not a phrase-level `learn.*` key:
 * the canonical answer lives in `bank_variants` under the class answer key,
 * examples live in `bank_examples` / `class_examples`, and the trigger context
 * is what distinguishes it from nearby classes.
 *
 * Labels stay in ONE class namespace (`route_to_class:<class>`), the same
 * namespace `scripts/build-class-table-training-set.ts` already emits. The
 * FSM event namespace (`classify_turns.event`, `route_to_event:*`) remains
 * the existing route-corpus namespace; this module never relabels a degraded
 * `STAY` as a class label.
 */
import {
  detectFeeNag, detectFeeWhy, detectFeeAmountAsk, detectFeePaymentAgreement,
  detectProvisionResistance, detectPropertyInterest, detectFeeAcceptance,
} from '../llm/deterministic';
import { buildFeePracticeDislikeSlots } from '../llm/grammar';
import { normalizeMc } from '../llm/normalize';
import type { RouteSig } from '../llm/routeSig';
import type { ChatSession } from '../fsm/session';

export type ConversationClassStatus =
  | 'candidate' | 'active' | 'stored' | 'rejected' | 'quarantined' | 'rolled_back';

export interface ExchangeContext {
  state?: string;
  stateBefore?: string;
  stateAfter?: string;
  history?: Array<{ role: string; text: string }>;
  previousAssistant?: string;
  sig?: RouteSig | string | null;
  feeDisclosed?: boolean;
  feeRejections?: number;
  slots?: Record<string, unknown>;
}

export interface AnswerContract {
  /** At least one of these must match the answer for a resolved class answer. */
  requiredAny?: RegExp[];
  /** Hard vetoes beyond the shared bank constraints. */
  forbid?: RegExp[];
  note: string;
}

export interface ConversationClassDef {
  /** Stable registry key: `<class>/<subclass>`. */
  key: string;
  class: string;
  subclass: string;
  description: string;
  /** Existing bank answer key (`class.<class>.<subclass>`). */
  answerKey?: string;
  /** States in which this conversational class is a valid reading. */
  expectedStates: string[];
  /** The fee/visit context is part of the meaning (contrast with no-fee state). */
  requiresFeeContext: boolean;
  /** Eligible for LLM-free serving once validated and active. */
  llmFreeEligible: boolean;
  answerContract?: AnswerContract;
  /** Neighbour class keys that must stay distinct (confusion negatives). */
  neighbours: string[];
  /** Curated negative examples per neighbour class key. */
  confusionExamples: Record<string, string[]>;
}

export function classLabel(cls: string): string {
  return `route_to_class:${cls}`;
}

export function classKey(cls: string, subclass: string): string {
  return `${cls}/${subclass}`;
}

export function classAnswerKey(cls: string, subclass: string): string {
  return `class.${cls}.${subclass}`;
}

export function classDefKey(cls: string, subclass: string): string {
  return classKey(cls, subclass);
}

const FEE_CONTEXT_STATES = new Set([
  'closing', 'contact_collection', 'visit_scheduling', 'owner_checking', 'time_confirm',
]);
const FEE_CONTEXT_TERMS = /(?:500|300)\s*(?:ден|den|денари|denari)|(?:10|5)\s*(?:евра|evro|evra|eur)|надомест|провизи|комиси|посета|посет|разгледува|услов|0\s*%|hiрija|кирија|homest|fee/iu;

const KEY_FEE_RESISTANCE = classKey('fee-resistance', 'viewing-fee-condition');
const KEY_FEE_ACCEPTANCE = classKey('fee-acceptance', 'explicit-payment-agreement');
const KEY_FEE_EXPLANATION = classKey('fee-explanation', 'fee-purpose-question');
const KEY_COMMISSION = classKey('commission-resistance', 'commission-refusal');
const KEY_HESITATION = classKey('fee-hesitation', 'general-uncertainty');
const KEY_CLOSE = classKey('conversation-close', 'ending-conversation');
const KEY_PRACTICE = classKey('fee-practice-disapproval', 'business-policy-dislike');
const KEY_PROPERTY = classKey('property-interest', 'specific-property-interest');
const KEY_CONCEPT = classKey('agency-concept-approval', 'positive-concept');

const SHARED_CONFUSIONS: Record<string, string[]> = {
  [KEY_FEE_ACCEPTANCE]: ['ДА, СЕ СОГЛАСУВАМ СО УСЛОВИТЕ', 'DOBRO, SE SOGLASUVAM SO USLOVITE'],
  [KEY_FEE_EXPLANATION]: ['500 ЗА ШТО', 'KOLKU E ZA POSETA?'],
  [KEY_COMMISSION]: ['NE SAKAM PROVIZIJA', 'НЕ САКАМ ПРОВИЗИЈА'],
  [KEY_HESITATION]: ['NEZNAM', 'SE MISLAM'],
  [KEY_CLOSE]: ['NE FALA, CAO', 'НЕ ФАЛА, ЧАО'],
  [KEY_PRACTICE]: ['NE MI SE DOPAGJA VAKOV PRINCIP NA RABOTA', 'НЕ МИ СЕ ДОПАЃА ВАШИОТ ПРИСТАП'],
  [KEY_PROPERTY]: ['MI SE DOPAGJA STANOT', 'ИНТЕРЕСЕН МИ Е СТАНОТ'],
  [KEY_CONCEPT]: ['ИНТЕРЕСЕН ВИ Е КОНЦЕПТОВ ЗА РАБОТА', 'ВАШИОТ ПРИСТАП ЗА РАБОТА Е ОДЛИЧЕН'],
  [KEY_FEE_RESISTANCE]: ['МА НЕМОЈ МОЛИМ ТЕ', 'НЕ САКАМ ДА ПЛАЌАМ ЗА ПОСЕТА'],
};

function withShared(key: string, neighbours: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const n of neighbours) if (SHARED_CONFUSIONS[n]) out[n] = SHARED_CONFUSIONS[n];
  if (SHARED_CONFUSIONS[key] && !out[key]) out[key] = SHARED_CONFUSIONS[key];
  return out;
}

export const CONVERSATION_CLASSES: Record<string, ConversationClassDef> = {
  [KEY_FEE_RESISTANCE]: {
    key: KEY_FEE_RESISTANCE,
    class: 'fee-resistance',
    subclass: 'viewing-fee-condition',
    description: 'Customer resists or refuses the viewing-fee condition during the closing/visit-fee conversation (including contextual bare refusal/plea such as «МА НЕМОЈ МОЛИМ ТЕ»).',
    answerKey: classAnswerKey('fee-resistance', 'viewing-fee-condition'),
    expectedStates: ['closing', 'contact_collection', 'visit_scheduling'],
    requiresFeeContext: true,
    llmFreeEligible: true,
    answerContract: {
      requiredAny: [
        /(?:разбирам|жалам|свесен|тешко|различн|друга|опција|контакт|прашањ)/iu,
      ],
      forbid: [
        /(?:веќе\s+се\s+согласивте|ве\s+очекувам|закажано\s+е|договорено\s+е|ќе\s+платите|ke\s+platite)/iu,
      ],
      note: 'acknowledge the resistance, explain the applicable visit arrangement without inventing terms, and offer another option or staying in contact; end with a question',
    },
    neighbours: [KEY_FEE_ACCEPTANCE, KEY_FEE_EXPLANATION, KEY_COMMISSION, KEY_HESITATION, KEY_CLOSE, KEY_PRACTICE, KEY_PROPERTY, KEY_CONCEPT],
    confusionExamples: withShared(KEY_FEE_RESISTANCE, [KEY_FEE_ACCEPTANCE, KEY_FEE_EXPLANATION, KEY_COMMISSION, KEY_HESITATION, KEY_CLOSE, KEY_PRACTICE, KEY_PROPERTY, KEY_CONCEPT]),
  },
  [KEY_CONCEPT]: {
    key: KEY_CONCEPT,
    class: 'agency-concept-approval',
    subclass: 'positive-concept',
    description: 'Customer evaluates the agency business concept/approach positively during the closing/fee conversation (e.g. «ИНТЕРЕСЕН ВИ Е КОНЦЕПТОВ ЗА РАБОТА»).',
    answerKey: classAnswerKey('agency-concept-approval', 'positive-concept'),
    expectedStates: ['closing', 'contact_collection', 'idle', 'intent', 'discovery', 'presentation'],
    requiresFeeContext: false,
    llmFreeEligible: true,
    answerContract: {
      requiredAny: [
        /(?:пристап|концепт|работа|купувач|провизиј|посет|услов|заштед)/iu,
      ],
      forbid: [
        /(?:веќе\s+се\s+согласивте|ве\s+очекувам|закажано\s+е|договорено\s+е|ќе\s+платите|ke\s+platite)/iu,
      ],
      note: 'acknowledge the positive evaluation of the agency concept, restate the applicable buyer/visit terms using sanctioned figures only, and ask whether the client accepts the condition; end with a question',
    },
    neighbours: [KEY_FEE_RESISTANCE, KEY_FEE_ACCEPTANCE, KEY_FEE_EXPLANATION, KEY_COMMISSION, KEY_HESITATION, KEY_CLOSE, KEY_PRACTICE, KEY_PROPERTY],
    confusionExamples: withShared(KEY_CONCEPT, [KEY_FEE_RESISTANCE, KEY_FEE_ACCEPTANCE, KEY_FEE_EXPLANATION, KEY_COMMISSION, KEY_HESITATION, KEY_CLOSE, KEY_PRACTICE, KEY_PROPERTY]),
  },
  [KEY_FEE_ACCEPTANCE]: {
    key: KEY_FEE_ACCEPTANCE,
    class: 'fee-acceptance',
    subclass: 'explicit-payment-agreement',
    description: 'Explicit agreement to pay the viewing fee / accept the terms.',
    expectedStates: ['closing', 'contact_collection', 'visit_scheduling'],
    requiresFeeContext: true,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_FEE_ACCEPTANCE, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
  [KEY_FEE_EXPLANATION]: {
    key: KEY_FEE_EXPLANATION,
    class: 'fee-explanation',
    subclass: 'fee-purpose-question',
    description: 'Asks what the 500/300 visit fee is for or how much it is, without resisting it.',
    expectedStates: ['closing', 'idle', 'intent', 'discovery', 'presentation', 'property_query', 'property_locate'],
    requiresFeeContext: false,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_FEE_EXPLANATION, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
  [KEY_COMMISSION]: {
    key: KEY_COMMISSION,
    class: 'commission-resistance',
    subclass: 'commission-refusal',
    description: 'Refuses the agency commission rather than the viewing fee.',
    expectedStates: ['closing', 'idle', 'intent', 'discovery', 'presentation', 'contact_collection'],
    requiresFeeContext: false,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_COMMISSION, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
  [KEY_HESITATION]: {
    key: KEY_HESITATION,
    class: 'fee-hesitation',
    subclass: 'general-uncertainty',
    description: 'General hesitation or uncertainty (e.g. NEZNAM, SE MISLAM).',
    expectedStates: ['closing', 'discovery', 'presentation', 'contact_collection'],
    requiresFeeContext: false,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_HESITATION, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
  [KEY_CLOSE]: {
    key: KEY_CLOSE,
    class: 'conversation-close',
    subclass: 'ending-conversation',
    description: 'Ends the conversation / declines with a goodbye.',
    expectedStates: ['closing', 'idle', 'intent', 'discovery', 'presentation', 'contact_collection', 'visit_scheduling'],
    requiresFeeContext: false,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_CLOSE, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
  [KEY_PRACTICE]: {
    key: KEY_PRACTICE,
    class: 'fee-practice-disapproval',
    subclass: 'business-policy-dislike',
    description: 'Dislikes the agency business policy/practice (not the specific fee amount).',
    expectedStates: ['closing', 'idle', 'intent', 'discovery', 'presentation'],
    requiresFeeContext: false,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_PRACTICE, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
  [KEY_PROPERTY]: {
    key: KEY_PROPERTY,
    class: 'property-interest',
    subclass: 'specific-property-interest',
    description: 'Expresses interest in a property (e.g. MI SE DOPAGJA STANOT).',
    expectedStates: ['presentation', 'closing', 'discovery', 'property_query', 'property_locate'],
    requiresFeeContext: false,
    llmFreeEligible: false,
    neighbours: [KEY_FEE_RESISTANCE, KEY_CONCEPT],
    confusionExamples: withShared(KEY_PROPERTY, [KEY_FEE_RESISTANCE, KEY_CONCEPT]),
  },
};

export function classDefOf(cls: string, subclass: string): ConversationClassDef | undefined {
  return CONVERSATION_CLASSES[classKey(cls, subclass)];
}

export function allConversationClassKeys(): string[] {
  return Object.keys(CONVERSATION_CLASSES);
}

function parseSig(ctx: ExchangeContext): RouteSig | undefined {
  if (!ctx.sig) return undefined;
  if (typeof ctx.sig === 'string') {
    try {
      const v = JSON.parse(ctx.sig) as Partial<RouteSig>;
      return typeof v === 'object' && v !== null ? (v as RouteSig) : undefined;
    } catch { return undefined; }
  }
  return ctx.sig;
}

/** Is this exchange in the fee/visit conversation context? Context is explicit:
 *  state, signature awaiting=fee, prior assistant fee disclosure, or fee flags. */
export function isFeeContext(ctx: ExchangeContext): boolean {
  const state = ctx.state ?? ctx.stateBefore ?? '';
  if (FEE_CONTEXT_STATES.has(state) || FEE_CONTEXT_STATES.has(ctx.stateAfter ?? '')) return true;
  if (ctx.feeDisclosed === true || (ctx.feeRejections ?? 0) > 0) return true;
  const sig = parseSig(ctx);
  if (sig && (sig.awaiting === 'fee' || sig.feeRung || sig.moneyWord)) return true;
  const assistants = [
    ...(ctx.history ?? []).filter(m => m.role === 'assistant').map(m => m.text),
    ctx.previousAssistant ?? '',
  ].filter(Boolean);
  return assistants.some(t => FEE_CONTEXT_TERMS.test(t));
}

export function contextFromSession(session: Pick<ChatSession, 'state' | 'history' | 'slots'>): ExchangeContext {
  const history = (session.history ?? []).slice(-12).map(m => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    text: m.text,
  }));
  const prev = [...history].reverse().find(m => m.role === 'assistant')?.text;
  const slots = session.slots as unknown as Record<string, unknown>;
  return {
    state: session.state,
    stateBefore: session.state,
    history,
    previousAssistant: prev,
    feeDisclosed: session.slots?.feeDisclosed === true,
    feeRejections: typeof session.slots?.feeRejections === 'number' ? session.slots.feeRejections : undefined,
    slots: { service: slots?.service, propertyId: slots?.propertyId ?? slots?.interestedPropertyId },
  };
}

export interface ClassCandidate {
  class: string;
  subclass: string;
  key: string;
  rule: string;
  score: number;
}

export interface ExchangeClassResolution {
  status: 'resolved' | 'ambiguous' | 'unresolved';
  class?: string;
  subclass?: string;
  key?: string;
  confidence: number;
  reason: string;
  matchedRule?: string;
  candidates: ClassCandidate[];
}

function candidate(def: ConversationClassDef, rule: string, score: number): ClassCandidate {
  return { class: def.class, subclass: def.subclass, key: def.key, rule, score };
}

function pushIf(list: ClassCandidate[], key: string, rule: string, score: number): void {
  if (list.some(c => c.key === key)) return;
  const def = CONVERSATION_CLASSES[key];
  if (def) list.push(candidate(def, rule, score));
}

const HESITATION_RE = /(?:^|[\s,.!?])(?:не\s*знам|незнам|не\s+сум\s+сигур(?:ен|на)?|се\s+мислам|не\s+(?:го\s+)?очекував|не\s+ми\s+е\s+јасно|ne\s*znam|neznam|ne\s+sum\s+sigur|se\s+mislam|ne\s+ocekuvav|ne\s+mi\s+e\s+jasno)(?=$|[\s,.!?])/iu;
const CLOSE_RE = /(?:^|[\s,.!?])(?:не\s+фала|не\s+ти\s+фала|не\s+фала\s+ти|чао|збогум|пријатно|довидување|ne\s+fala|ne\s+ti\s+fala|cao|zbogum|prijatno|doviduvanje|goodbye|bye)(?=$|[\s,.!?])/iu;
const CONCEPT_NOUN_RE = /(?:концепт\p{L}*|koncept\p{L}*|пристап\p{L}*|pristap\p{L}*|начин\s+на\s+работа|nacin\s+na\s+rabota|модел\s+на\s+работа|model\s+na\s+rabota|бизнис\s+модел|biznis\s+model)/iu;
const POSITIVE_EVAL_RE = /(?:интересен|интересна|интересно|интересни|interesen|interesna|interesno|interesni|допаѓа|dopagja|ми\s+се\s+допаѓа|mi\s+se\s+dopagja|одличен|одлична|одлично|odlichen|odlicna|odlicno|добар|добра|добро|dobar|dobra|dobro|супер|super|браво|bravo|убав|убава|ubav|ubava|позитивен|позитивно|pozitiven|pozitivno)/iu;
const AGENCY_REF_RE = /(?:ви\s+е|vie\s+e|ваш\p{L}*|vas\p{L}*|агенциј\p{L}*|agencij\p{L}*|за\s+работа|za\s+rabota|пристап\p{L}*|pristap\p{L}*|концепт\p{L}*|koncept\p{L}*)/iu;
const PROPERTY_NOUN_RE = /(?:стан\p{L}*|stan\p{L}*|куќ\p{L}*|kukj\p{L}*|имот\p{L}*|imot\p{L}*|недвижност\p{L}*|nedviznost\p{L}*)/iu;
const AGREEMENT_RE = /(?:се\s+согласувам|se\s+soglasuvam|согласен|согласна|soglasen|soglasna|прифаќам|прифаќаме|prifakjam|prifakjame|договорено|dogovoreno|ќе\s+платам|ke\s+platam)/iu;
const BARE_AGREEMENT_RE = /^(?:да|добро|во\s+ред|ок|океј|може)(?:[,.!\s]+|$)/iu;
const NEGATION_RE = /(?:^|[\s,.!?])(?:не|немој|немојте|ne|nemoj|nemojte)(?=$|[\s,.!?])/iu;
const CONTEXTUAL_PLEA_RE = /^(?:ма|ама|а|па|еј|ej)?\s*(?:не|немој|немојте|ne|nemoj|nemojte)(?:\s+(?:молим\s+те|молим|ве\s+молам|molim\s+te|molim|ve\s+molam))?[\s.!?,…]*$/iu;
const PLEA_WITH_POLITE_RE = /(?:немој|nemoj|немојте|nemojte)[^.!?]{0,30}(?:молим|molim)/iu;
const PROPERTY_POSITIVE_RE = /(?:интересен|интересна|интересно|допаѓа|ми\s+се\s+допаѓа|убав|убава|добар|добра|одличен|одлична|супер)/iu;

/** Resolve the conversational class from the customer text and its context.
 *  Ambiguous readings are returned as ambiguous with all candidates; the
 *  caller stores a candidate and never forces a class. */
export function resolveExchangeClass(text: string, ctx: ExchangeContext = {}): ExchangeClassResolution {
  const flat = text.replace(/\s+/g, ' ').trim();
  const cyr = normalizeMc(flat);
  const feeContext = isFeeContext(ctx);
  const candidates: ClassCandidate[] = [];

  const conceptNoun = CONCEPT_NOUN_RE.test(cyr) || CONCEPT_NOUN_RE.test(flat);
  const propertyNoun = PROPERTY_NOUN_RE.test(cyr) || PROPERTY_NOUN_RE.test(flat);
  const dislikeCue = /(?:не\s+ми\s+се\s+допаѓа|не\s+ми\s+е\s+ок|ne\s+mi\s+se\s+dopagja|ne\s+mi\s+e\s+ok|негатив|лош|лоша|лошо|не\s+поддржувам)/iu.test(cyr)
    || buildFeePracticeDislikeSlots().test(cyr);
  const conceptPositive = conceptNoun && POSITIVE_EVAL_RE.test(cyr)
    && (AGENCY_REF_RE.test(cyr) || AGENCY_REF_RE.test(flat)) && !propertyNoun && !dislikeCue;
  const propertyInterestRaw = detectPropertyInterest(flat)
    || (propertyNoun && PROPERTY_POSITIVE_RE.test(cyr));
  const propertyInterest = propertyNoun ? propertyInterestRaw : (propertyInterestRaw && !conceptNoun);

  const explicitAgreement = !NEGATION_RE.test(cyr) && (
    detectFeePaymentAgreement(flat)
    || detectFeeAcceptance(flat)
    || AGREEMENT_RE.test(cyr)
    || (feeContext && BARE_AGREEMENT_RE.test(cyr))
  );
  const feeExplanation = detectFeeWhy(flat)
    || detectFeeAmountAsk(flat)
    || /(?:500|300)\s*(?:за\s+што|што\s+е|зошто)/iu.test(cyr)
    || /(?:за\s+што|што\s+е|зошто)\s*(?:се\s+)?(?:500|300|посет|надомест|такса)/iu.test(cyr)
    || /(?:kolku|колку)\s+е\s*(?:500|300|посет|надомест|такса)/iu.test(cyr);
  const commission = detectProvisionResistance(flat);
  const practice = buildFeePracticeDislikeSlots().test(cyr) || buildFeePracticeDislikeSlots().test(flat);
  const hesitation = HESITATION_RE.test(cyr) || HESITATION_RE.test(flat);
  const close = CLOSE_RE.test(cyr) || CLOSE_RE.test(flat);

  if (explicitAgreement) pushIf(candidates, KEY_FEE_ACCEPTANCE, 'explicit payment/terms agreement', 0.95);
  if (feeExplanation) pushIf(candidates, KEY_FEE_EXPLANATION, 'fee purpose/amount question', 0.92);
  if (commission) pushIf(candidates, KEY_COMMISSION, 'commission refusal', 0.95);
  if (practice) pushIf(candidates, KEY_PRACTICE, 'business-policy dislike', 0.92);
  if (hesitation) pushIf(candidates, KEY_HESITATION, 'general hesitation', 0.9);
  if (close) pushIf(candidates, KEY_CLOSE, 'conversation closing', 0.94);
  if (propertyInterest) pushIf(candidates, KEY_PROPERTY, 'specific property interest', 0.9);
  if (conceptPositive) pushIf(candidates, KEY_CONCEPT, 'positive agency-concept evaluation', 0.93);

  // Resistance is the remaining fee stance — but hesitation/practice/close/
  // commission have their own lanes, and explicit agreement is never a nag.
  const contextualPlea = feeContext && (
    CONTEXTUAL_PLEA_RE.test(cyr)
    || PLEA_WITH_POLITE_RE.test(cyr)
    || /(?:не|ne)\s+(?:сакам|sakam)[^.!?]{0,30}(?:услов|uslov|посет|poset|плат|plat)/iu.test(cyr)
  );
  const nag = !hesitation && !practice && !close && !commission && !explicitAgreement && !feeExplanation
    && detectFeeNag(flat, { feeContext });
  if (nag || contextualPlea) pushIf(candidates, KEY_FEE_RESISTANCE, contextualPlea && !nag ? 'contextual bare refusal/plea' : 'fee resistance', 0.9);

  if (candidates.length === 0) {
    return {
      status: 'unresolved', confidence: 0,
      reason: feeContext
        ? 'no conversational class matched this text in the fee/visit context'
        : 'no conversational class matched this text in the given context',
      candidates,
    };
  }
  if (candidates.length > 1) {
    const names = candidates.map(c => `${c.class}/${c.subclass}`).join(' or ');
    return {
      status: 'ambiguous', confidence: 0,
      reason: `ambiguous class reading: ${names}`,
      candidates: candidates.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)),
    };
  }
  const pick = candidates[0]!;
  return {
    status: 'resolved', class: pick.class, subclass: pick.subclass, key: pick.key,
    confidence: pick.score, reason: pick.rule, matchedRule: pick.rule, candidates,
  };
}

/** Re-export the approved class-answer key lookup for helper modules. */
export function answerKeyForResolution(res: Pick<ExchangeClassResolution, 'status' | 'key'>): string | undefined {
  if (res.status !== 'resolved' || !res.key) return undefined;
  return CONVERSATION_CLASSES[res.key]?.answerKey;
}
