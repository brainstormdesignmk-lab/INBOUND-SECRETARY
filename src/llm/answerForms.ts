/**
 * THE ANSWER-FORM GRAMMAR (Pattern 10 + Pattern 11).
 *
 * The reply asked a yes/no question about an action (book the visit, show the
 * promised set). The client answers in one of five structural forms:
 * affirmative, negative, correction, addition, unrelated — in Cyrillic, Latin
 * or English, with case folding, punctuation, a fused space or a common slip.
 *
 * The classifier reads the text only; the caller owns the pending proposal
 * (the resolved set, the recommended flat, the TTL). The grammar replaces the
 * lane-local token lists: one table for every form.
 */
import { canonicalFold, compactFold, tokensOf, matchVariantPhrase, editDistanceAtMost1 } from './variants';

export type AnswerForm = 'affirmative' | 'negative' | 'correction' | 'addition' | 'unrelated';

const AFFIRMATIVE = [
  'да', 'закажи', 'може', 'во ред', 'добро', 'се согласувам', 'да закажи', 'секако', 'важи',
  'да, закажи', 'закажи ми', 'закажи го', 'да може', 'да да',
  'da', 'zakazi', 'moze', 'vo red', 'dobro', 'se soglasuvam', 'da zakazi', 'sekako', 'vazi',
  'da zakazi', 'zakazi mi',
  'yes', 'yes please', 'ok', 'okay', 'sure', 'book it', 'book the visit', 'go ahead',
  'do it', 'please do', 'of course', 'absolutely',
];
const NEGATIVE = [
  'не', 'не фала', 'не закажувај', 'откажи', 'не сакам', 'не сега',
  'ne', 'ne fala', 'ne zakazuvaj', 'otkazi', 'ne sakam', 'ne sega',
  'no', 'nope', 'no thanks', 'no thank you', "don't", 'do not', "don't book",
  'cancel', 'not now', 'not interested',
];
const PROMISE_ANSWER = [
  'покажи ги', 'покажи', 'покажи ми ги', 'покажи ми', 'да покажи', 'прикажи ги',
  'да', 'може', 'секако', 'во ред', 'продолжи',
  'pokazi gi', 'pokazi', 'pokazi mi gi', 'pokazi mi', 'da pokazi', 'prikazi gi',
  'da', 'moze', 'sekako', 'vo red', 'prodolzi',
  'show them', 'show me', 'show', 'show the rest', 'show me the rest', 'show the others',
  'the rest', 'the others', 'yes', 'yes please', 'yes show them', 'ok', 'sure', 'continue', 'go on', 'go ahead',
  'all of them', 'all', 'please show them',
  // THE NEXT-PAIR ANSWER (Gap 5, the pair rule): the offer names the remainder
  // count and offers the next two rows, so these are whole-message answers to
  // that offer, not a fresh stock ask.
  'следните две', 'следните два', 'следните двете', 'следните двата',
  'само следните две', 'само следните два', 'само следните двете', 'само следните двата', 'само следните 2',
  'следните 2', 'покажи ги следните две', 'дај ми ги следните два',
  'покажи ми ги следните две', 'slednite dve', 'slednite dva', 'slednite dvete',
  'samo slednite dve', 'samo slednite dva', 'pokazi gi slednite dve',
  'show next pair', 'show the next two', 'just the next two', 'next two',
  'show the next 2', 'just the next 2', 'next 2', 'show me the next two flats', 'show me the next 2 flats',
];

function wholeMessageMatches(text: string, phrases: readonly string[]): boolean {
  const toks = tokensOf(text);
  if (toks.length === 0) return false;
  const compact = compactFold(text);
  for (const p of phrases) {
    const want = tokensOf(p);
    if (want.length === 0) continue;
    if (want.length === toks.length) {
      let ok = true;
      for (let i = 0; i < toks.length; i++) {
        const a = toks[i]!;
        const b = want[i]!;
        if (a === b) continue;
        if (a.length >= 4 && b.length >= 4 && a[0] === b[0] && editDistanceAtMost1(a, b)) continue;
        ok = false;
        break;
      }
      if (ok) return true;
    }
    if (want.length > 1 && compact === want.join('')) return true;
    if (want.length > 1 && compact.length >= 5 && editDistanceAtMost1(compact, want.join(''))) return true;
  }
  return false;
}

/** True when the message is an answer to "shall I show you the promised set?" */
export function detectPromiseAnswer(text: string): boolean {
  if (wholeMessageMatches(text, PROMISE_ANSWER)) return true;
  // A short answer with a polite tail: "yes please", "show them please".
  return /\b(?:show\s+(?:me\s+)?(?:them|the\s+rest|the\s+others)|the\s+rest|the\s+others|all\s+of\s+them)\b/iu.test(text);
}

/** The numbers in the text (EBs the client typed). */
function numbersIn(text: string): number[] {
  return [...text.matchAll(/(?<!\d)(\d{1,5})(?!\d)/gu)]
    .map(m => Number(m[1]))
    .filter(n => Number.isFinite(n) && n > 0);
}

/**
 * Classify the client's answer-form text. `pendingSet` (optional) lets the
 * addition/marker shapes be checked against the proposal, but the class is
 * read from the text itself: correction needs its correction marker, addition
 * needs a deictic or a pair reference, everything else is unrelated.
 */
/**
 * THE CONTACT-OWNER ASK — a structural grammar, not one wording per lane.
 * The client answers the availability question «Дали да го контактирам
 * сопственикот?» with an imperative to ask/check the owner for the flat:
 *   ask-verb (праша/праса/провери/ask/check/contact)
 *   + owner/deictic object (сопственик, него, неа, го, ја, owner, him, her, it)
 * in Cyrillic, Latin or English, with a dropped letter, fused space, or mixed
 * script. The message must be a short ask (no numbers — an EB is its own
 * lane). The canonical fold covers the Cyrillic/Latin/diacritic/spacing
 * variants; the English arm reads the raw lowercase tokens because the fold
 * transliterates English into Cyrillic letters.
 */
export function detectContactOwnerAsk(text: string): boolean {
  const raw = String(text ?? '').trim();
  if (!raw || /\d/.test(raw)) return false;
  const toks = tokensOf(raw);
  if (toks.length === 0 || toks.length > 9) return false;
  const lower = raw.toLowerCase();
  const folded = canonicalFold(raw);
  const compact = compactFold(raw);
  const engCompact = lower.replace(/[^a-z]+/gu, '');
  // Cyrillic/Latin arm: canonicalFold has already turned Latin into Cyrillic
  // and folded ш→с, so «прашај» and «prasaj» both land on «прасај».
  const askCyr = /праса|про(?:в)?ер/iu.test(compact);
  // canonicalFold drops the diacritic of «ј», so «ја» folds to «jа».
  const objCyr = /него|неа|сопственик/iu.test(compact)
    || /(?:^|[^а-я])(?:го|[јj]а)(?:[^а-я]|$)/iu.test(folded)
    // fused imperative + clitic: «прашајго» / «прашајја»
    || /праса(?:[јj]|и|а|ам|ајте)?(?:го|[јj]а|неа)$/iu.test(compact);
  if (askCyr && objCyr) return true;
  // English arm (raw tokens + fused compact).
  const askEng = /(?:^|[^a-z])(?:ask|check|contact)(?:[^a-z]|$)/u.test(lower)
    || /^(?:ask|check|contact)/u.test(engCompact);
  const objEng = /(?:^|[^a-z])(?:owner|him|her|it|me)(?:[^a-z]|$)/u.test(lower)
    || /(?:aboutit|abouthim|abouther|aboutme|theowner|owner|forme)$/u.test(engCompact)
    || /owner|aboutit|abouthim|abouther/u.test(engCompact);
  return askEng && objEng;
}

export function classifyAnswerForm(text: string): AnswerForm {
  const raw = String(text ?? '').trim();
  if (!raw) return 'unrelated';
  const norm = canonicalFold(raw);
  const compact = compactFold(raw);
  const lower = raw.toLowerCase();
  const toks = tokensOf(raw);
  if (toks.length === 0) return 'unrelated';

  // NEGATIVE before AFFIRMATIVE ("no" is not "yes"; "не" is not "да"). A
  // negative answer is a whole message (optionally "no, <negative>").
  if (wholeMessageMatches(raw, NEGATIVE)) return 'negative';
  const afterNo = raw.replace(/^(?:no|nope|не|ne)[,.!\s]+/iu, '');
  if (afterNo !== raw && wholeMessageMatches(afterNo, NEGATIVE)) return 'negative';

  // CORRECTION: "само 66" / "only 66" / "не 66 туку 74" / "not 66 but 74".
  // The number must FOLLOW the marker directly — "samo vo 12:00" is a time,
  // never a correction of the set.
  if (/(?:^|[\s,.;:])(?:само|samo|only|just)\s*(\d{1,5})(?!\d)/iu.test(lower)
    || /(?:^|[\s,.;:])(?:само|samo|only|just)\s*(\d{1,5})(?!\d)/iu.test(norm)) {
    return 'correction';
  }
  if (/(?:^|[\s,.;:])(?:не|ne|not)\s*\d{1,5}\s*(?:туку|tuku|but|nego|него)\s*\d{1,5}(?!\d)/iu.test(lower)
    || /(?:^|[\s,.;:])(?:не|ne|not)\s*\d{1,5}\s*(?:туку|tuku|but|nego|него)\s*\d{1,5}(?!\d)/iu.test(norm)) {
    return 'correction';
  }

  // ADDITION: a deictic/flat reference joined to a number ("за него и за 78",
  // "him and 78"), or "both"/"двата" (the whole pending pair, short answer).
  const deictic = /(?<![\p{L}\p{N}])(?:него|nego|тој|toj|тоа|toa|оној|onoj|him|it|the\s+one|that\s+one|that\s+flat|the\s+flat)(?![\p{L}\p{N}])/iu;
  // The spacing typo fuses the English deictic + conjunction + figure
  // ("himand78"): test the RAW compact key, not the transliterated one.
  const compactRaw = lower.replace(/\s+/gu, '');
  // The glued deictic must NOT read the possessive stem «негов…/negov…»
  // («2% од неговата цена» is arithmetic, not an addition to the visit set).
  const deicticGlued = /(?:него(?![вv])|nego(?![v]))|him|theone|thatone/u.test(compactRaw)
    || /(?:^|[^a-z])it(?:and|plus)\d/u.test(compactRaw);
  // A PERCENTAGE IS ARITHMETIC, NEVER AN ADDITION: «2% OD TOA E» / «2% од
  // неговата цена» ask for a commission share, not another flat in the set.
  if (toks.length <= 7 && numbersIn(raw).length >= 1 && !/[%‰]/u.test(raw)
    && (deictic.test(lower) || deictic.test(norm) || deicticGlued)) return 'addition';
  if (toks.length <= 2 && (/(?<![\p{L}\p{N}])(?:both|двата|двете|dvata|dvete|обидвата|obidvata)(?![\p{L}\p{N}])/iu.test(lower)
    || /(?<![\p{L}\p{N}])(?:both|двата|двете|dvata|dvete)(?![\p{L}\p{N}])/iu.test(norm)
    // THE FUSED SPACING TYPO: «ZADVATA» / «задвата» is «за двата» (both).
    || /^(?:za|за|i|и|samo|само|so|со|na|на)?(?:dvata|dvete|obidvata|obidvete|двата|двете|обидвата|обидвете|both)$/iu
      .test(lower.replace(/[\s.!?,;:'"-]+/gu, ''))
    || /^(?:za|за|i|и|samo|само|so|со|na|на)?(?:dvata|dvete|obidvata|obidvete|двата|двете|обидвата|обидвете|both)$/iu
      .test(norm.toLowerCase().replace(/[\s.!?,;:'"-]+/gu, '')))) {
    return 'addition';
  }

  // AFFIRMATIVE: whole-message yes/consent (optionally "да, <affirmative>").
  if (wholeMessageMatches(raw, AFFIRMATIVE)) return 'affirmative';
  const afterDa = raw.replace(/^(?:да|da|yes)[,.!\s]+/iu, '');
  if (afterDa !== raw && wholeMessageMatches(afterDa, AFFIRMATIVE)) return 'affirmative';
  return 'unrelated';
}

export { matchVariantPhrase };
