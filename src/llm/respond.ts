import { LlmClient } from './types';
import { AppConfig } from '../config';
import { ChatSession, assistantTexts } from '../fsm/session';
import { Property } from '../data/properties';
import { State, isFeeAllowed } from '../fsm/machine';
import { fallbackVariant, pickVariant, retrieveVariant, getLearnedBank } from '../data/responseBank';
import {
  dynamicAnswer, dynamicAllowedHere, generateDynamic, inProtocolState, pinsBorrowedCommitment,
  type DynamicResult,
} from './dynamicFallback';

/** Thrown when a protocol-state answer pins a day/hour the client never named:
 *  the turn degrades to the LLM-less fallback instead of promising a term.
 *  A typed veto rather than an inline branch so the degrade path stays ONE
 *  place (the catch below), not two copies that can drift. */
class ProtocolCommitmentVeto extends Error {}
/** Thrown when an answer was nothing but a place claim the property's own
 *  record does not support: the deterministic fallback owns that turn instead
 *  of serving a husk of a sentence. */
class PlaceClaimVeto extends Error {}
import { arbitrateMoney } from './moneyArbitration';
import { llmArbitrateKey } from './arbiterLlm';
import type { BankStore } from '../store/bank';
import { anchorIsOwnArea } from './ownArea';
import { SYSTEM_PROMPT, stateTask, FALLBACKS, buildPropertyContext, buildPropertyCards, buildDiscoveryAsk, missingCriteriaAsk, displayPlaceName, buildFeeAsk, buildContactAsk, feeLadder, waiverAck, FIRST_QUESTIONS_PREFIX, LAST_INFO_PREFIX, pairBatchMeta } from './prompts';
import { detectInvestmentOpinion, detectFeeWhy, detectRemark, detectVisitTime, hasDayWord, hasClockHint } from './deterministic';
import { isFeeLaneContent } from './feeEntry';
import { namesVisitTerms } from './visitTerms';
import { detectMoreInfoAsk, buildMoreInfoAnswer } from './moreInfo';
import { classifyAnswerForm } from './answerForms';

// Anchored so a property price like "68.300 евра" never trips it — only a
// STANDALONE 300/500/600 in денари (the viewing fee; buy is 500, rent 300)
// matches. Units are денари/мкд only: a real rent price of "500 евра" (EB 56)
// must never be mistaken for the fee. Unicode-aware end boundary (JS \b fails
// after Cyrillic).
const FEE_RE = /(?<![\d.,])(300|500|600)\s*(мкд|ден\.?|денари)(?![\p{L}\p{N}])/iu;

// Owner-contact / phone-collection language is ONLY legal after the fee is
// agreed (contact_collection onward). Before that the LLM must never jump
// ahead — "морам да го контактирам сопственикот, дајте телефон" skips the
// fee disclosure the client must agree to first.
const OWNER_JUMP_RE = /(морам да го контактирам|ќе го контактирам|да го контактирам|контактирам со сопственикот|прашам го сопственикот|телефонски број|телефон за контакт|број за контакт|кажете ми го вашиот телефон|дајте ми го вашиот телефон|име и телефонски|име и презиме и телефон)/i;
const OWNER_JUMP_ALLOWED = new Set(['contact_collection', 'visit_scheduling', 'owner_checking', 'time_confirm', 'pending', 'queued']);

/** Bound ONE turn's model work. The clients also receive the absolute deadline
 *  (CompleteOpts.deadlineAt) so their ladders stop; this race is the guarantee
 *  for the CALLER — a backend that ignores its budget can never hold a client
 *  waiting. The catch in escalate() turns the expiry into the LLM-less answer. */
function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`respond deadline ${ms}ms exceeded`)), ms);
    p.then(
      v => { clearTimeout(timer); resolve(v); },
      e => { clearTimeout(timer); reject(e); },
    );
  });
}

// ── PLACE-CLAIM GROUNDING (the [18:59] V16K11 capture) ───────────────────────
//
//   ZA NEJZE MI TREBAAT INFORMACII
//   ЛИНА [groq]: „Куќата под Евидентен број 50 е сместена во Центарот, во
//   непосредна близина на Аеродромска Црква.“
//
// EB 50's own record (Христо Смирненски 41, Центар, landmarks: two pharmacies
// and a kindergarten) says nothing about Аеродромска Црква — a place four
// kilometres away in Аеродром. The model did what models do with a gap: it
// filled it, and the sentence went to the client as a fact about the property.
// A landmark is geography the CLIENT acts on (he walks to it), so it is held to
// the same rule as a price: it may only be what the property row says, or what
// the client himself named. This guard removes every proximity claim the turn's
// own facts do not support, and the caller's fallback owns an answer that was
// nothing but the claim.
// The NAME runs to the end of its CLAUSE (`[^\n.,;!?]`), never across a
// sentence: a greedy run swallowed «… Црква. Има вкупна површина од 74
// квадратни метри» — the guard must remove the claim, not the description.
const PROXIMITY_CLAIM = /(?:во\s+(?:непосредна\s+)?близина\s+на|близу|спроти|наспроти|на\s+\d+\s*(?:м|метри|km|км)\s+од)\s+([\p{L}\p{N}][^\n.,;!?]{2,60})/giu;

/** The facts a claim is checked against: the property rows the model was given,
 *  the chat's own anchors, and the client's message (a place HE named may be
 *  repeated back — it is not an invention). */
export function placeGrounding(properties: Property[], session: ChatSession, userText: string): string {
  const parts: string[] = [userText];
  const s = session.slots;
  for (const v of [s.poiAnchor, s.location, s.poiArea, ...(s.nearbyLandmarks ?? [])]) {
    if (typeof v === 'string' && v) parts.push(v);
  }
  for (const p of properties) {
    for (const v of [p.address, p.location, p.landmark, p.details, p.raw?.naselba as string | undefined]) {
      if (typeof v === 'string' && v) parts.push(v);
    }
    for (const l of p.landmarks ?? []) if (l?.landmark) parts.push(l.landmark);
  }
  return parts.join(' \n ').toLocaleLowerCase('mk');
}

/** Drop the unsupported proximity claims; returns the text that is left. */
export function groundPlaceClaims(text: string, grounding: string): string {
  if (!grounding) return text;
  const g = grounding.toLocaleLowerCase('mk');
  return text.replace(PROXIMITY_CLAIM, (match: string, name: string) => {
    // The NAME is the run up to the end of its clause; a claim whose words do
    // not occur in the property's own record is the model's gap-filling.
    const tokens = (name.trim().replace(/[.,;:!?…]+$/u, '').split(/\s+/u) ?? [])
      .map(t => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
      .filter(t => t.length >= 4);
    if (tokens.length === 0) return match;
    const grounded = tokens.some(t => g.includes(t.toLocaleLowerCase('mk')));
    return grounded ? match : '';
  })
    // A claim cut from mid-sentence leaves «во Центарот, .» or «… , .» — tidy the
    // punctuation the removal orphaned, never the sentence's meaning.
    .replace(/\s*,\s*([.!?])/gu, '$1')
    .replace(/([.!?])\s*[,;:]/gu, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.!?])/gu, '$1');
}

export function guardText(state: State, text: string, publicSiteUrl?: string, recent?: string[]): string {
  let out = text.trim();
  // Strip property links FIRST — the URL contains non-Cyrillic characters
  // that would trigger the language guard below if not removed first.
  // Property info is described IN THE CHAT with words from the database — links
  // to the public page are NEVER shown. Deterministically strip any link the
  // model still emits: "Повеќе информации: <url>" phrases (bold or plain),
  // full /property/ URLs, and bare /property/ paths.
  if (publicSiteUrl) {
    const host = publicSiteUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`https?:\\/\\/${host}(?:\\/[^\\s)\\]»]*)?`, 'gi'), '');
  }
  out = out
    .replace(/\*{0,2}Повеќе информации:\*{0,2}\s+\S+/gi, '') // label + whatever follows (URL / bare path / domain)
    .replace(/\*{0,2}Повеќе информации:\*{0,2}/gi, '')          // dangling label alone
    .replace(/https?:\/\/[^\s)\]»]*\/property\/[^\s)\]»]*/gi, '') // property URL without the label
    .replace(/\/property\/[0-9a-zA-Z-]{8,}/g, '')               // bare /property/ path
    .replace(/[ \t]{2,}/g, ' ');
  // LANGUAGE GUARD: Lina speaks Macedonian only. If the LLM emits
  // predominantly non-Cyrillic text (English hallucination, language
  // switching), reject the entire response and use the deterministic
  // fallback. The 30% threshold allows Latin-script Macedonian and short
  // English words (OK, EUR, MKD) that naturally appear.
  const cyrillicCount = (out.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const charCount = out.replace(/\s/g, '').length;
  if (charCount > 20 && cyrillicCount / charCount < 0.3) {
    console.warn(`[guard] language rejected (${cyrillicCount}/${charCount} Cyrillic) — using fallback`);
    return fallbackVariant(state, recent) ?? FALLBACKS[state] ?? FALLBACKS.default;
  }
  // Hard rule: the viewing fee must NEVER appear before the client is interested.
  if (!isFeeAllowed(state) && FEE_RE.test(out)) {
    console.warn(`[guard] fee mention blocked in state "${state}"`);
    return fallbackVariant(state, recent) ?? FALLBACKS[state] ?? FALLBACKS.default;
  }
  // The owner ping-pong only starts AFTER the fee is agreed — before
  // contact_collection the LLM must never promise to contact the owner or ask
  // for the phone (that is the funnel's job, in order: fee -> contact -> time).
  if (!OWNER_JUMP_ALLOWED.has(state) && OWNER_JUMP_RE.test(out)) {
    console.warn(`[guard] owner-contact/phone ask blocked in state "${state}"`);
    return fallbackVariant(state, recent) ?? FALLBACKS[state] ?? FALLBACKS.default;
  }
  // Terminology: "ID"/"ИД" is forbidden in outbound chat. NOTE: JS \b only
  // knows ASCII word chars, so Cyrillic needs an explicit Unicode boundary.
  out = out.replace(/(?<![\p{L}\p{N}])ИД(?![\p{L}\p{N}])/gu, 'Евидентен број')
           .replace(/\bID\b/g, 'Евидентен број');
  // Casing of "Евидентен број" is enforced by the guard, not trusted to the LLM.
  out = out.replace(/евидентен\s+број/gi, 'Евидентен број');
  // The two question-prefix flourishes ("Супер. Уште неколку прашања.",
  // "Одлично, уште последниве информации и завршуваме.") are CODE-BUILT at
  // most once each — the LLM must never repeat them (that was the overuse:
  // every question in the collecting phase carried one). Strip any occurrence
  // from LLM prose; the code-built ask builders add them at the right spot.
  out = out
    .replace(/Супер[.,!]?\s*Уште неколку прашањ[ае]?[.,!]?\s*/gi, '')
    .replace(/Уште неколку прашањ[ае]?[.,!]?\s*/gi, '')
    .replace(/Одлично[.,]?\s*[Уу]ште последниве информации и завршуваме[.,!]?\s*/gi, '')
    .replace(/[Уу]ште последниве информации и завршуваме[.,!]?\s*/gi, '');
  // Known Russian intrusion the model has slipped — deterministic fix.
  out = out.replace(/использу(ется|ат|ва|ваат|е|јќи|јќи)\w*/gi, 'користење')
           .replace(/использован\w*/gi, 'користење');
  // Property prices are quoted in EUROS, never denars. The viewing fee
  // (300/500/600 денари) is always < 1000, so any "N денари" with N >= 1000 is a
  // mislabeled property price — fix the unit word. (Unicode boundary — JS \b
  // fails after Cyrillic.)
  out = out.replace(/(\d[\d\s.,]*)\s*(денари|ден\.)(?![\p{L}\p{N}])/giu, (m: string, num: string) => {
    const n = parseInt(num.replace(/[\s.,]/g, ''), 10);
    return Number.isFinite(n) && n >= 1000 ? `${num.trim()} евра` : m;
  });
  // Sanitize: strip anything outside Macedonian Cyrillic / Latin / numbers /
  // punctuation — kills tokenizer garbage (e.g. "顶") and mixed-script junk.
  // \n\r\t are kept explicitly: \n is a control char (not \p{Z}), so without
  // them the code-built property cards collapsed into one unreadable run-on.
  out = out.replace(/[^\p{Script=Cyrillic}\p{Script=Latin}\p{N}\p{P}\p{Z}\p{Sc}\n\r\t]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  // JUNK-PIVOT CUT: the model often tacks "Во меѓувреме, ги издвоив следните
  // достапни предлози…" (or "Со цел да Ви помогнам… еве ги следните достапни
  // опции…**Евидентен број 63**") onto an unrelated answer and starts listing
  // OTHER properties the client never asked about — the [10:50] GLUPOSTI
  // transcript: a policy complaint answered, then an EB-63 card bolted on.
  // That pivot is the presentation engine's job — strip it and everything
  // after it deterministically. Also strips the '**Евидентен број' bullet-list
  // spawn that followed it.
  // STATE AWARENESS: in presentation/property_locate a pivot into listings IS
  // the reply — there the cut stays conservative (not on line 1, or the
  // "Во меѓувреме" signature anywhere). In every OTHER state (closing,
  // discovery, contact_collection, owner_checking, …) the state's job is never
  // "list properties", so ANY pivot signature anywhere in the reply is junk —
  // the line-1 exemption would preserve a reply that is ENTIRELY a pivot.
  // EXEMPTION (presentation states): the code-built presentation OPENER
  // legitimately contains "ги издвоив следниве неколку опции:" ON LINE 1 of
  // the card reply. The cut therefore only fires when the match is NOT on
  // line 1, OR the junk pivot's signature "Во меѓувреме" appears anywhere (the
  // opener never contains it). Without the exemption the guard randomly ATE
  // the whole fallback card (opener rotated onto the matching phrase →
  // pivotIdx landed inside line 1 → EB card and closer sliced off) — the
  // sources.test.ts flake.
  // CLAUSE-START REQUIRED for the "Со цел/За да Ви помогнам…" signature: a
  // pivot OPENS a sentence, while the same words mid-sentence are ordinary
  // prose (the operator-dictated persona line "Доволно години за да Ви помогнам
  // околу недвижностите" was being cut in half). Same regex as replyIsClean.
  const pivotIdx = out.search(/(?:Во\s+меѓувреме[^\n]{0,40}?(?:издво|претстав|подготв|пронајд)|ги\s+издвоив\s+следниве|(?<=^|[.!?…\n])\s*(?:Со\s+цел(?:\s+да)?|За\s+да)\s+В[иі]\s+помогнам[^\n]{0,60}?(?:опции|предлози|имоти|недвижности)|(?:еве|eve)\s+ги\s+(?:следните|следниве)[^\n]{0,30}?(?:опции|предлози))/iu);
  if (pivotIdx >= 0) {
    const presentationState = state === 'presentation' || state === 'property_locate';
    const firstLineEnd = out.indexOf('\n');
    const inFirstLine = firstLineEnd === -1 || pivotIdx < firstLineEnd;
    const cut = presentationState
      ? pivotIdx > 0 && (!inFirstLine || /во\s+меѓувреме/iu.test(out))
      : true;
    if (cut) {
      out = out.slice(0, pivotIdx).trim();
      if (!out) {
        // The whole reply was a pivot — serve the state's code-built line.
        return fallbackVariant(state, recent) ?? FALLBACKS[state] ?? FALLBACKS.default;
      }
    }
  }
  // TRUNCATED-ENDING REPAIR: an LLM answer that stops mid-sentence (token cap,
  // stream cut) reads broken and must never be served or banked. Cut back to
  // the last sentence-final mark. Punctuation-only fragments ("84 м², и") or
  // trailing link/markdown remnants are dropped with the fragment.
  // COMPLETE-ENDING WHITELIST — these are NOT truncations and pass untouched:
  //   • a URL ("Проверете на https://example.com/x" — ".com" is not a stop)
  //   • a price/amount ending ("…46.000 евра", "…за 5.000")
  //   • a terminal sentence mark
  // When the text HAS a sentence mark but ends unpunctuated (LLM cut), cut to
  // the last VALID mark — never inside a number ("46.000" is one amount),
  // never before a dangling conjunction ("…стан и" keeps cutting back).
  // When there is NO mark at all: a content-word ending is a complete short
  // phrase ("има и 5.000 евра кирија", "300 денари за разгледување") → pass;
  // a dangling ending (conjunction/copula/single letter: "…спални и",
  // "…дали ова е") is truly mid-clause → reject to the fallback line.
  const endsWithURL = /https?:\/\/\S+$/i.test(out);
  const endsWithAmount = /(?:[\d.,]+\s*(?:евра|евро|денари|ден\.|мкд|%|м²|м2|m²|m2)|\d|\))["')\]]?\s*$/iu.test(out);
  const terminal = /[.!?…]["')\]]?\s*$/.test(out);
  if (out.length > 0 && !endsWithURL && !endsWithAmount && !terminal) {
    const dangling = /(?:^|\s)(?:и|или|со|за|на|во|но|што|од|е|а|до|по|при|без|ke|i|ili|so|za|na|vo|no|shto|od|e|a)\s*$/iu.test(out)
      || /\s\p{L}\s*$/u.test(out);
    if (!/[.!?…]/.test(out)) {
      if (dangling) {
        console.warn(`[guard] truncated reply (no complete sentence) rejected`);
        return fallbackVariant(state, recent) ?? FALLBACKS[state] ?? FALLBACKS.default;
      }
      // short complete phrase — untouched
    } else {
      let lastStop = -1;
      for (const mark of ['.', '!', '?', '…']) {
        let from = out.length;
        for (;;) {
          const i = out.lastIndexOf(mark, from - 1);
          if (i < 0) break;
          const tail = out.slice(i + 1);
          // a stop followed by more digits/amount text is INSIDE a number — skip it
          if (/^\s*[\d.,]/.test(tail) && !/^\s*$/.test(tail)) { from = i; continue; }
          // a stop whose sentence tails off with a conjunction is mid-clause — skip it
          if (/(?:\s(?:и|или|со|за|на|во|но|што|од|ke|i|ili|so|za|na|vo|no|shto|od))\s*$/iu.test(tail)) { from = i; continue; }
          lastStop = Math.max(lastStop, i);
          break;
        }
      }
      if (lastStop >= 0) {
        out = out.slice(0, lastStop + 1).trim();
      } else if (dangling) {
        console.warn(`[guard] truncated reply (no complete sentence) rejected`);
        return fallbackVariant(state, recent) ?? FALLBACKS[state] ?? FALLBACKS.default;
      }
      // else: marks exist only inside numbers/URLs — treat as complete
    }
  }
  return out;
}

/** A reply plus where it came from — so the TUI can show which brain produced
 *  it: 'deterministic' (code-built, no LLM call), 'gemini:1..3'/'groq' (LLM
 *  prose), or 'fallback' (LLM attempted, failed, code-built line used).
 *  escalated=true marks a bank/detector miss that reached the LLM — the
 *  learning loop's signal for "novel question, retire into the bank". */
export interface RespondResult {
  text: string;
  source: string;
  escalated?: boolean;
  /** THE BANK KEY A DETERMINISTIC BRANCH SERVED FROM, when it served one.
   *  The handler's central post-processing (the visit subject line, the
   *  `feeDisclosed` memory, the enrichment log) keys on `bankKey`, and a reply
   *  built HERE used to arrive with no key: the [19:04] capture's fee disclosure
   *  for a two-flat visit came from this responder, so the handler could not
   *  see that it was a fee turn and the subject stayed a single flat. Returning
   *  the key keeps ONE record of what was served, whoever served it. */
  bankKey?: string;
}

export class Responder {
  private escalationLlm: LlmClient;

  constructor(private llm: LlmClient, private cfg: AppConfig) {
    // Escalation brain defaults to the boot brain; the TUI re-pins it so
    // /brain free never routes escalate() to NoLlm (knowledge-based dispatch).
    this.escalationLlm = llm;
  }

  /**
   * TOP-OF-FUNNEL dynamic serve: recall a stored answer, or generate ONE
   * constrained answer and store it immediately. Called by the handler at the
   * classify seam — i.e. on an explicit bank miss, before a broad lane can
   * answer the question with something else. The caller owns the gates
   * (`shouldTryDynamic`): this method assumes the turn is uncovered and out of
   * the protocol sub-funnel.
   */
  async tryDynamic(session: ChatSession, userText: string, bank?: BankStore): Promise<DynamicResult | undefined> {
    const store = bank ?? getLearnedBank();
    if (!store) return undefined;
    // GENERATE only: the caller already ran the exact, state-scoped recall. The
    // fuzzy recall inside dynamicAnswer is state-agnostic and would let a
    // `closing` answer serve in `idle` through this door.
    // Same turn budget as escalate(): this door is called at the classify seam,
    // where nobody else holds a deadline.
    const deadlineAt = Date.now() + Math.max(1_000, this.cfg.respondTimeoutMs ?? 30_000);
    return generateDynamic(this.escalationLlm, session, userText, store, deadlineAt);
  }

  /** Pin the brain that handles BANK/DETECTOR MISSES. Called once at boot
   *  with a real LLM and NEVER with NoLlm — a miss must reach real
   *  intelligence in every mode, or the system "answers" with a canned
   *  line it knows is wrong. */
  setEscalationLlm(llm: LlmClient): void {
    this.escalationLlm = llm;
  }

  /** Resolve a place the client named to the map's own pin. Wired by the
   *  handler (it owns the landmark service), so the LLM-LESS serve can state
   *  MEASURED distances like the deterministic lanes — a card batch with no
   *  anchor reads as a catalogue dump, and a pair cannot be judged against
   *  «во близина на Железничка» without the distance. Absent in a standalone
   *  responder: the serve then names the place only. */
  private placeResolver?: (name: string) => { name: string; lat: number; lon: number; type?: string | null } | undefined;

  setPlaceResolver(fn: (name: string) => { name: string; lat: number; lon: number; type?: string | null } | undefined): void {
    this.placeResolver = fn;
  }

  /** Swap the serving brain at runtime (TUI chooser: gemini/groq/llm-free).
   *  This is a COST PREFERENCE for direct prose, never a knowledge ceiling:
   *  when the deterministic layer + bank have no answer, escalate() uses
   *  escalationLlm regardless of this swap. */
  setLlm(llm: LlmClient): void {
    this.llm = llm;
  }

  /**
   * Escalation path for messages the deterministic layer + bank could not
   * answer. Runs the real LLM in EVERY brain mode — including 'free' —
   * because "LLM-free" must mean "zero cost when we KNOW", never "canned
   * answer when we DON'T". The answered pair is queued so the midnight cron
   * retires the novelty into the bank (variants + example → next client
   * asks free). On LLM failure: code-built property cards / fallback line.
   */
  /** guardText + the place-claim grounding, in one step. `undefined` means the
   *  text was only claim: the caller falls through to the data-built answer. */
  private served(session: ChatSession, text: string, grounding: string): string | undefined {
    const guarded = guardText(session.state, text, this.cfg.publicSiteUrl, assistantTexts(session));
    const grounded = groundPlaceClaims(guarded, grounding);
    const left = grounded.replace(/\s/g, '').length;
    // A CLAIM CUT AWAY LEAVES THE FACTS: a sentence that loses half its body is
    // a husk («Куќата под Евидентен број 50 е сместена во Центарот.» stays).
    // Only an answer that was MOSTLY the unsupported claim is discarded.
    return left >= 40 && left >= guarded.replace(/\s/g, '').length * 0.4 ? grounded : undefined;
  }

  private async escalate(
    session: ChatSession,
    properties: Property[],
    userText: string,
    opts: { answerAll?: boolean } = {},
  ): Promise<RespondResult> {
    // ONE BUDGET FOR EVERY MODEL CALL THIS TURN MAY MAKE (arbiter, dynamic
    // generation, prose). The 2026-12-07 TUI log showed a stalled Gemini key
    // costing 3 × 60 s per attempt beyond the caller's patience; a turn must
    // degrade to the code-built answer in a browseable time, not minutes.
    const deadlineMs = Math.max(1_000, this.cfg.respondTimeoutMs ?? 30_000);
    const deadlineAt = Date.now() + deadlineMs;
    // P5.2 OPTION 3 — LLM AS LAST-RESORT ARBITER, money residue ONLY.
    // When the deterministic money region left the turn unclaimed (the explicit
    // unknown.<topic>.<act> bucket), one constrained attempt precedes free-form
    // prose: the escalation LLM picks ONE money key from a CLOSED menu and the
    // deterministic vetoes are re-run on the pick. The serve is bank seeds only
    // (the LLM never authors money copy) and the answered pair is stored as a
    // LABELED EXAMPLE for the operator. Any veto/parse failure falls through to
    // the pre-existing escalation path below, unchanged.
    const arbStore = getLearnedBank();
    // THE TURN'S OWN FACTS (see placeGrounding): every proximity claim in what
    // is about to be served is checked against these, so a landmark the feed
    // never mentioned cannot reach the client.
    const grounding = placeGrounding(properties, session, userText);
    const arb = arbitrateMoney(userText, {
      state: session.state,
      propertyOnTable: !!(session.slots.propertyId || session.slots.interestedPropertyId
        || session.slots.lastPrice || session.slots.presentedIds?.length),
      feeAgreed: !!session.slots.viewingFeeAgreed,
      feeBlocked: typeof arbStore?.neverServes === 'function' ? arbStore.neverServes(userText, 'fee.') : false,
      provisionBlocked: typeof arbStore?.neverServes === 'function' ? arbStore.neverServes(userText, 'provision.') : false,
    });
    if (arb.lane === null && arb.bucket) {
      const pick = await llmArbitrateKey(this.escalationLlm, userText, session.state, arb, deadlineAt);
      if (pick) {
        const line = pickVariant(pick.key, { recent: assistantTexts(session) });
        const arbText = line ? this.served(session, line, grounding) : undefined;
        if (arbText) {
          try { arbStore?.addExample(pick.key, userText); } catch { /* advisory */ }
          console.log(`[timing] arbiter-llm → ${pick.key} (residue ${arb.bucket})`);
          return {
            text: arbText,
            source: `arbiter:${pick.key}`,
            escalated: true,
          };
        }
      }
    }
    // P-runtime DYNAMIC FALLBACK — the closed-loop bank's runtime half.
    // 1) RECALL: bank_dynamic may already hold a validated answer for this
    //    question shape (0 ms, offline, free).
    // 2) GENERATE: one constrained Gemini call (no facts, P1 baseline +
    //    hygiene validated) — clean answers serve AND store immediately.
    // 3) undefined → the pre-existing escalation path, unchanged.
    // THE PROTOCOL DOOR (the [01:51] capture): the visit/fee/contact ladder is
    // answered by its own copy — a model paraphrasing it invented a term the
    // owner was never asked about, then that sentence was banked. Same refusal
    // the `shouldTryDynamic` gate makes at the handler seam, asked here too.
    const bank = dynamicAllowedHere(session) ? getLearnedBank() : undefined;
    if (bank) {
      const dyn = await dynamicAnswer(this.escalationLlm, session, userText, bank, deadlineAt);
      const dynText = dyn ? this.served(session, dyn.text, grounding) : undefined;
      if (dyn && dynText) {
        console.log(`[timing] dynamic ${dyn.source} → ${dyn.key ?? '—'}`);
        return {
          text: dynText,
          source: dyn.source,
          escalated: true,
        };
      }
    }
    const task = stateTask(session.state, session.slots);
    const propCtx = buildPropertyContext(properties);
    // THE PAIR FRAME (the owner's 2026-11-20 rule): when the message is about
    // SEVERAL properties, the answer must cover EACH one. Without this the
    // model saw two rows and answered about one (or merged them), and the flat
    // it skipped had no correction anywhere — the deterministic lanes only run
    // on facets they recognise.
    const allRule = opts.answerAll && properties.length >= 2
      ? `\n\nTHE CLIENT'S MESSAGE COVERS ALL ${properties.length} PROPERTIES ABOVE (Евидентен броеви ${properties.map(p => p.eb).join(', ')}). Answer for EACH one in its own sentence that names its Евидентен број. NEVER answer for only one, never merge them into one answer, and never state a fact that is not in that row's data — a missing fact is said to be missing and promised to the owner.`
      : '';
    const messages = [
      { role: 'system' as const, content: SYSTEM_PROMPT },
      {
        role: 'system' as const,
        content: `CURRENT STATE TASK:\n${task}${allRule}\n\nRELEVANT PROPERTY DATA (JSON, from the agency database):\n${propCtx}`,
      },
      ...session.history.slice(-10).map(m => ({ role: m.role, content: m.text })),
      { role: 'user' as const, content: userText },
    ];
    let provider: string | undefined;
    const t0 = Date.now();
    try {
      const text = await withDeadline(this.escalationLlm.complete({
        role: 'respond',
        messages,
        temperature: this.cfg.personaTemp,
        maxTokens: this.cfg.maxTokens,
        topP: this.cfg.topP,
        onProvider: p => { provider = p; },
        deadlineAt,
      }), deadlineMs);
      const ms = Date.now() - t0;
      // THE BORROWED TERM (the [01:51] capture): inside the visit/fee/contact
      // ladder the protocol owns terms. Free prose there invented «четврток во
      // 17:00» — a term nobody had proposed — and the same sentence was then
      // banked. The bank half is closed in dynamicFallback; this closes the
      // LIVE half, with the same predicate, so prose can still answer a
      // protocol-state question but can never name a term the client did not.
      if (inProtocolState(session) && pinsBorrowedCommitment(text, userText)) {
        throw new ProtocolCommitmentVeto('pinned a term the client never named');
      }
      const served = this.served(session, text, grounding);
      if (!served) throw new PlaceClaimVeto('the answer was only an unsupported place claim');
      console.log(`[timing] respond ${ms}ms → ${provider ?? 'llm'}`);
      return {
        text: served,
        source: provider ?? 'llm',
        escalated: true,
      };
    } catch (e) {
      const ms = Date.now() - t0;
      if (e instanceof ProtocolCommitmentVeto) {
        console.warn(`[respond] protocol-state prose pinned a term the client never named (${ms}ms) — serving the protocol fallback`);
      } else if (e instanceof PlaceClaimVeto) {
        console.warn(`[respond] prose was only a place claim the property record cannot support (${ms}ms) — serving the data-built answer`);
      } else {
        console.error(`[respond] LLM failed (${ms}ms):`, (e as Error).message);
      }
      // LLM-less fallback: property data is code-built (never invented), so the
      // bot still presents REAL offers when every LLM is down.
      if ((session.state === 'property_query' || session.state === 'presentation') && properties.length > 0) {
        // closerIndex = conversation progress -> consecutive presentations get
        // DIFFERENT closing questions (the same one every time reads robotic).
        // "Било каде" searches pass anywhere+budget so the LLM-free cards open
        // with the descriptive offering ("…до {budget} евра, почнувајќи од
        // најбараните населби…") instead of the generic opener.
        // Size-waiver ack: same once-per-waiver contract as the FSM leg —
        // the ack prefixes only the FIRST post-waiver presentation (the flag
        // is SET here; the caller saves the session after this returns).
        const showWaiverAck = !!session.slots.sizeWaived && !session.slots.waiverAcked;
        if (showWaiverAck) session.slots.waiverAcked = true;
        // CROSS-PLACE PAIR: an LLM-less serve of a two-place hunt still answers
        // BOTH places — the opener names them and each card carries its own
        // distance, exactly like the deterministic lanes.
        const pair = pairBatchMeta(session, properties);
        // THE ANCHOR AND THE QUESTIONS SURVIVE THE FALLBACK (the presentation
        // lane audit): a turn that reaches 'presentation' without matching a
        // composition branch (a STAY, a REJECTED from property_query/closing)
        // lands HERE when every brain is down — and this builder used to serve
        // the batch with NO place and NO criteria question, which is the exact
        // catalogue dump the [02:16] contract forbids. The distance is what
        // makes the pair judgeable; the questions are the funnel's own.
        const anchorName = session.slots.poiAnchor;
        // A STREET IS A DISTANCE REFERENCE, NEVER AN ANCHOR (the §4x rule): the
        // resolver answers the address table's `{type:'street'}` fallback for a
        // bare street, and a card must never carry «530 м од Партизанска».
        const resolvedPin = anchorName && this.placeResolver ? this.placeResolver(anchorName) : undefined;
        // The GEO row's own class string, the same refusal `poiOnly` makes on
        // the handler side (this module never sees that private helper).
        const pin = resolvedPin && resolvedPin.type !== 'street' ? resolvedPin : undefined;
        const anchor = pin && anchorName
          ? { name: displayPlaceName(anchorName), lat: pin.lat, lon: pin.lon }
          : undefined;
        // …AND NOT FOR THE CARD THAT LIVES IN IT (§4p). The session anchor is ONE
        // pin for the whole batch, so a flat whose naselba lies inside the
        // anchored district would measure itself from its own district — the
        // tautology the deterministic lanes already drop. Decided by the SAME
        // predicate (`anchorIsOwnArea`), per card. The shared anchor is then
        // withdrawn: `buildPropertyCards` falls back to it for an `undefined`
        // per-card entry, so leaving it in place would re-measure the very card
        // this exists to protect. The anchor LINE (which names the place the
        // client asked around) keeps its anchor — it is a sentence about the
        // search, not about the flat.
        const ownArea = (p: Property): boolean => !!anchor && anchorIsOwnArea(p, anchor,
          this.placeResolver ? { findPlace: (n) => this.placeResolver!(n) } : undefined);
        const ownAreaInBatch = !!anchor && properties.slice(0, 2).some(ownArea);
        const perCardAnchor = ownAreaInBatch
          ? properties.slice(0, 2).map(p => (ownArea(p) ? undefined : anchor))
          : undefined;
        const ask = missingCriteriaAsk(session.slots, assistantTexts(session));
        // THE WIDEN THE CLIENT PICKED IS NAMED (the [23:29] ring rule): a pair
        // served after «подалеку во истата населба» / «друга населба» must NOT
        // wear the plain «до X» opener — the cards are beyond 1 km by the
        // client's own choice, and the opener has to say which widen they are.
        const widenWhere = session.slots.poiWidenScope === 'area' ? 'во истата населба '
          : session.slots.poiWidenScope === 'city' ? 'во друга населба ' : '';
        const anchorLine = anchor && !pair.opener
          ? `Еве ги најблиските опции ${widenWhere}до ${anchor.name}:\n\n` : '';
        return { text: guardText(session.state,
          (showWaiverAck
            ? `${waiverAck(session.slots.budget, assistantTexts(session))}\n\n`
            : '')
          + (pair.opener ? `${pair.opener}\n\n` : '')
          + (pair.emptyLine ? `${pair.emptyLine}\n\n` : '')
          + anchorLine
          + buildPropertyCards(properties, session.state, session.history.length, assistantTexts(session), {
            anywhere: session.slots.anywhere,
            budget: session.slots.budget,
            noOpener: showWaiverAck || !!pair.opener || !!anchorLine,
            // A cross-place pair keeps the shared anchor exactly as before (its
            // own marks ride on its per-card entries); otherwise an own-area
            // split withdraws the shared anchor so no card inherits the
            // district it sits in.
            anchor: pair.perCardAnchor ? anchor : (ownAreaInBatch ? undefined : anchor),
            perCardAnchor: pair.perCardAnchor ?? perCardAnchor,
            perCardAlsoAnchors: pair.perCardAlsoAnchors,
          })
          + (ask ? `\n\n${ask}` : '')
          // THE STREET BAND'S QUESTION IS LAST (see pairBatchMeta): it is the
          // one the handler reads a bare «да» as answering.
          + (pair.bandAskLine ? `\n\n${pair.bandAskLine}` : ''),
          this.cfg.publicSiteUrl, assistantTexts(session)), source: 'fallback' };
      }
      return {
        text: fallbackVariant(session.state, assistantTexts(session))
          ?? FALLBACKS[session.state] ?? FALLBACKS.default,
        source: 'fallback',
      };
    }
  }

  async respond(
    session: ChatSession,
    properties: Property[],
    userText: string,
    /** `answerAll` — the caller has established that the message is about EVERY
     *  property in `properties` (a pair the client pointed at), so the model is
     *  told to answer per property. A presentation batch does not set it: there
     *  the client is choosing, not asking about all of them. */
    opts: { answerAll?: boolean } = {},
  ): Promise<RespondResult> {
    // LAYER 0 — retrieval: every message that reaches respond() already missed
    // the deterministic detectors. Before paying for an LLM call, check the
    // learned bank's example messages — a similar question answered before is
    // served free. (Sub-ms SQLite read; miss costs nothing.)
    // PROTOCOL-STATE EXCLUSION (the [09:25] transcript): in the fee/contact/
    // visit sub-funnel the learned prose is never the right answer — a
    // stored location-confirm template ("Станот со Евидентен број 69 се
    // наоѓа во Центар…", learned from an old LLM slip) served VERBATIM on
    // "dogovori mi" because its example trigram-matched, right after the fee
    // was agreed. These states own deterministic serves (fee ask, contact
    // ask, patience line); retrieval answers only discovery/info states.
    const protocolState = ['closing', 'contact_collection', 'visit_scheduling',
      'owner_checking', 'time_confirm', 'pending', 'queued'].includes(session.state)
      || !!session.slots.viewingFeeAgreed || !!session.slots.ownerContactPending;
    // A SHORT ANSWER TO A PENDING QUESTION IS NOT A BANK QUESTION: it must be
    // resolved against the actual pending question or clarified, never matched
    // by learned prose (the «SAKAM» → fee-objection bank variant incident).
    const pendingContext = (session.pendingQuestions?.length ?? 0) > 0
      || !!session.pendingQuestion || !!session.pendingActionProposal;
    const tokens = userText.trim().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const compact = userText.toLowerCase().replace(/[^a-zа-яѓѕјљњќџ0-9]+/giu, '');
    const shortAnswer = tokens.length > 0 && tokens.length <= 4
      && (classifyAnswerForm(userText) !== 'unrelated'
        || /^(?:sakam|сакам|moze|може|ajde|ајде|ok|ок|yes|no|ne|не|fala|фала)$/iu.test(compact));
    const bankLine = protocolState || (pendingContext && shortAnswer)
      ? undefined
      : retrieveVariant(userText, { recent: assistantTexts(session) });
    if (bankLine) {
      return { text: guardText(session.state, bankLine, this.cfg.publicSiteUrl, assistantTexts(session)), source: 'bank' };
    }
    // The discovery ask is deterministic: it only asks for what is still
    // missing and NEVER re-asks the intent once it is known — a client who
    // never said buy/rent ("ми треба станче") is asked the intent question
    // first, never told they want to buy.
    if (session.state === 'idle' || session.state === 'intent' || session.state === 'discovery') {
      // The discovery ask has NO recap and NO flourish ("Супер. Уште неколку
      // прашања. Разбрав — барате …" repeated what the client just said —
      // "RETARD REPEATING WHAT WAS ASKED"). Only the missing question(s),
      // bank-backed so the wording varies ("Дали може да знам во кој дел…?",
      // "Кажете ми во кој дел…?", "Дали имате дефинирано во која населба…?").
      const base = guardText(session.state, buildDiscoveryAsk(session.slots, assistantTexts(session)), this.cfg.publicSiteUrl, assistantTexts(session));
      return { text: base, source: 'deterministic' };
    }
    // The contact ask is deterministic (like the fee and the visit time): it is
    // phone-aware, always correct, and opens with "Одлично." ONCE — never the
    // old "уште последниве информации и завршуваме" (it announced an ending
    // while the owner contact and the visit were still ahead). Retries (client
    // gave a bad name) repeat the plain ask.
    if (session.state === 'contact_collection') {
      const n = session.slots.contactAsks ?? 0;
      session.slots.contactAsks = n + 1;
      const base = buildContactAsk(session.slots, assistantTexts(session));
      return {
        text: n === 0 ? `${LAST_INFO_PREFIX} ${base}` : base,
        source: 'deterministic',
        bankKey: session.slots.name && session.slots.phone ? 'contact.ask' : 'contact.ask.name.phone',
      };
    }
    // The fee disclosure is deterministic: the moment the client shows interest
    // in visiting (INTERESTED -> closing), the fee is asked CODE-BUILT — never
    // LLM prose, so it can't be skipped or paraphrased. Refusals use the
    // persuasion ladder; agreement moves to contact_collection (owner contact).
    if (session.state === 'closing') {
      // THE FEE LANE ENTRY CHECK (the 10:37 class): a fee lane may fire only
      // when the MESSAGE is fee traffic. The closing state alone is not
      // evidence — a client asking for more property details after a fee
      // disclosure must get the details, never the persuasion ladder.
      const moreReq = detectMoreInfoAsk(userText);
      if (moreReq && properties.length > 0) {
        return { text: buildMoreInfoAnswer(properties[0]!, moreReq), source: 'deterministic' };
      }
      // Digression guard: investment opinions, fee-why questions, conversational
      // remarks ("dobra lokacija ima") and other non-funnel messages must NOT
      // get the fee disclosure — they fall through to the LLM for a contextual
      // response. Without this, the closing state acts as a fee-disclosure
      // black hole that swallows every message (the 22:05 bug).
      const isDigression = detectInvestmentOpinion(userText) || detectFeeWhy(userText) || detectRemark(userText);
      // A VISIT TERM UNDER THE OPEN FEE QUESTION IS FEE-LANE CONTEXT (the
      // [09:52] capture): «ZA SREDA VO 6» answers the open fee question with a
      // time; the fee question stays open and is re-served, never an LLM
      // fallback. This is message content (a day/clock term), not state alone.
      const timeTermUnderFee = detectVisitTime(userText) !== undefined || hasDayWord(userText) || hasClockHint(userText);
      // A RESTATED VISIT SET UNDER THE OPEN FEE QUESTION IS FEE CONTEXT (the
      // [09:53] capture): «ZA 66 I ZA 91 TI REKOV» restates the live visit
      // flats; the fee question stays open and is served for that set. This
      // is message content (it names the visit EBs), not state alone.
      const visitEbs = session.slots.visitEbs ?? [];
      const restatedVisitSet = visitEbs.length > 0
        && visitEbs.every(eb => new RegExp(`(?:^|\\D)${eb}(?:\\D|$)`).test(userText));
      // THE VISIT-TERMS RECORD (Class B): a bare «POJASNI GI» / «Кои услови?»
      // is the terms ask only after a line that put the visit terms on the table
      // (the slot, or the history line itself for a session written before it).
      const termsOnTable = session.slots.lastReplyNamedVisitTerms === true
        || namesVisitTerms(assistantTexts(session).at(-1) ?? '');
      // NO EMPTY-LIST FEE FALLBACK: the closing state alone is not evidence of
      // fee traffic (the fee-stance class table: a non-fee message with an empty
      // feed must not be answered with the fee disclosure).
      if (!isDigression && (isFeeLaneContent(userText, { termsOnTable }) || timeTermUnderFee || restatedVisitSet)) {
      // The fee disclosure/persuasion is bank-backed but stays DETERMINISTIC in
      // spirit: every variant was validated at generation time to carry the
      // exact amounts (500/300 денари) and the 0%-commission / "Дали се
      // согласувате" anchors — so the fee can never be skipped or paraphrased
      // into something wrong. The code-built line remains the fallback.
      // The service comes from the slot OR the property itself: a client who
      // jumps straight to an Евидентен број ("sifra 62", "zainteresiran sum
      // za EB 62") never declared buy/rent — the property's own service is the
      // truth, and a RENT property must get the 300-денари script, never the
      // buy 500. (The handler also pins it onto the slot; this fallback keeps
      // the responder correct even when called standalone.)
      const service = session.slots.service ?? properties[0]?.service ?? 'buy';
      const rejects = session.slots.feeRejections ?? 0;
      // THE LADDER (see feeLadder): disclosure → ONE persuasion → the agency
      // rule → the binary decision. A 4th resistance never reaches here — the
      // FSM has already moved the session to 'queued' (the bye protocol).
      if (rejects === 0) {
        const key = service === 'rent' ? 'fee.ask.rent' : 'fee.ask.buy';
        const line = pickVariant(key, { recent: assistantTexts(session) }) ?? buildFeeAsk(service);
        return { text: guardText(session.state, line, this.cfg.publicSiteUrl, assistantTexts(session)), source: 'deterministic', bankKey: key };
      }
      const rung = feeLadder(service, rejects);
      const line = pickVariant(rung.key, { recent: assistantTexts(session) }) ?? rung.line;
      return { text: guardText(session.state, line, this.cfg.publicSiteUrl, assistantTexts(session)), source: 'deterministic', bankKey: rung.key };
      } // end !isDigression — digressions fall through to the LLM below
    }
    // Digression (investment opinion / fee-why / conversational remark) in the
    // closing state falls through HERE and is answered by the LLM — never by a
    // canned line.
    return this.escalate(session, properties, userText, opts);
  }
}
