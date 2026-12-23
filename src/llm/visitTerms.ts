/**
 * THE VISIT-TERMS RECORD (Class B).
 *
 * A follow-up like «POJASNI GI» has no noun of its own: it points at what the
 * last answer put on the table. The notebook records that fact when her line
 * goes out (see `rememberAssistantLine`), so the follow-up lane binds to the
 * RECORD and never to a guess from the current message.
 *
 * A line puts the VISIT TERMS in play when it names the conditions of the
 * visit/viewing, or when it states the visit-fee disclosure (500/300 денари,
 * 10/5 евра) in the visit frame. The closing promise line («…сакам да Ви ги
 * појаснам условите за посетата.») counts too: the client who replies
 * «POJASNI GI» to it is asking the terms it just promised.
 */
import { compactFold } from './variants';

function textForms(text: string): { flat: string; folded: string; eng: string } {
  const raw = String(text ?? '');
  const flat = raw.replace(/\n/g, ' ');
  return {
    flat,
    folded: compactFold(flat),
    eng: flat.toLowerCase(),
  };
}

/** True when a line she sent puts the VISIT TERMS in play. */
export function namesVisitTerms(text: string): boolean {
  const { flat, folded, eng } = textForms(text);
  if (!flat.trim()) return false;
  const visitAnchor = /(?:посет|разглед)/u.test(folded)
    || /(?<![a-z])(?:visit|viewing)(?![a-z])/u.test(eng);
  // compactFold drops the в between vowels («условите» → «услоите»), so the stem
  // keeps the optional в: усло(в)…
  const termsWord = /усло(?:в)?/u.test(folded)
    || /(?<![a-z])(?:terms?|conditions?|requirements?)(?![a-z])/u.test(eng);
  if (visitAnchor && (termsWord
    || /(?:500|300)\s*денари|(?:10|5)\s*евра/u.test(flat)
    || /(?:надомест|надоместок|симболичн)/iu.test(flat))) return true;
  const engCompact = eng.replace(/[^a-z]+/gu, '');
  if (/(?:visit|viewing)/u.test(engCompact) && /(?:terms?|conditions?|requirements?)/u.test(engCompact)) return true;
  if (termsWord && /(?:согласувате|agree)/iu.test(flat)) return true;
  return false;
}
