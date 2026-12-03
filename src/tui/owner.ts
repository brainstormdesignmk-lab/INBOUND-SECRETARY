import { detectNamedEbReference } from '../llm/ebNumber';

/**
 * WHICH OPEN CHECK IS THIS OWNER SENTENCE ABOUT?
 *
 * A route asks its owners IN PARALLEL, so the pane can be holding two or more
 * open checks at once (the [21:45] capture: EB 66 at 17:00 and EB 82 at 18:00).
 * The old rule was "the first pending flat", which filed the operator's «ок»
 * against whichever stop happened to be first — the other owner's answer, on a
 * flat he never mentioned — and the route then dropped it.
 *
 * The rule now:
 *   • one open check: no number needed, the sentence is about it;
 *   • several: the operator NAMES the flat — a leading number («66 ok») or an
 *     explicit EB marker anywhere («Евидентен број 66: ok»), and only if that
 *     flat really has an open check.
 *
 * A number anywhere else is CONTENT (a price, a clock, a phone), so it is left
 * to the owner parsers. `null` means the operator must be asked which flat —
 * guessing is the defect this exists to prevent.
 */
export function namedOpenEb(text: string, open: readonly number[]): number | null {
  const lead = text.trim().match(/^(\d{1,5})(?![\d:.,])/u);
  const n = lead ? Number(lead[1]) : NaN;
  if (Number.isFinite(n) && open.includes(n)) return n;
  const named = detectNamedEbReference(text);
  return named !== undefined && open.includes(named) ? named : null;
}

/** THE OWNER SENTENCE WITHOUT ITS ROUTING NUMBER: «66 ok» is the same answer as
 *  «ok» once the flat is resolved, and leaving the digits in would let the
 *  parsers read them as a price or an hour. Only a LEADING number is removed —
 *  the one `namedOpenEb` accepted — never a figure inside the sentence. */
export function ownerSentence(text: string): string {
  return text.replace(/^\s*\d{1,5}(?![\d:.,])/u, ' ').trim() || text;
}
