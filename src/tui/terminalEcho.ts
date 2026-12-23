import { looksLikeScreenEcho } from '../llm/deterministic';

/** TERMINAL-ECHO RECOVERY (operator brief 2026-12-22, Class N).
 *
 *  A web terminal can reflect a slice of the painted frame back into the pty.
 *  The old TUI answered that with «⚠ терминалото врати дел од екранот — не е
 *  испратено.» and left the operator with nothing: the client's real message
 *  after an inactivity gap looked lost. The recovery is SILENT:
 *    - box-drawing / block echo runes are never typed into the input buffer;
 *    - an echoed submission clears the buffer and, rate-limited, re-sends the
 *      last real client message;
 *    - a genuine client message always returns `send`.
 *  No warning line is ever produced. */

export interface EchoDecision {
  action: 'send' | 'resend_last' | 'ignore';
  text?: string;
}

export const ECHO_RESEND_COOLDOWN_MS = 5_000;

/** Box-drawing / block glyphs that belong to a reflected frame, never to human
 *  typing. */
export function isEchoGlyph(ch: string): boolean {
  return /[\u2500-\u257F\u2580-\u259F]/u.test(ch);
}

/** Strip frame glyphs from a keystroke before it reaches the input buffer. */
export function stripEchoGlyphs(ch: string): string {
  let out = '';
  for (const c of String(ch ?? '')) if (!isEchoGlyph(c)) out += c;
  return out;
}

/** Stateless decision for one submission. `input` is what Enter carried;
 *  `lastClientMessage` is the last real client message; `lastResendAt` makes
 *  the recovery rate-limited. A non-echo input is always `send`. */
export function handleEchoSubmission(ctx: {
  input: string;
  lastClientMessage?: string;
  now?: number;
  lastResendAt?: number;
  cooldownMs?: number;
}): EchoDecision {
  const input = String(ctx.input ?? '');
  if (!looksLikeScreenEcho(input)) return { action: 'send', text: input };
  const now = ctx.now ?? Date.now();
  const cooldown = ctx.cooldownMs ?? ECHO_RESEND_COOLDOWN_MS;
  const last = (ctx.lastClientMessage ?? '').trim();
  if (!last) return { action: 'ignore' };
  if (ctx.lastResendAt !== undefined && now - ctx.lastResendAt < cooldown) return { action: 'ignore' };
  return { action: 'resend_last', text: last };
}

/** Stateful wrapper the TUI holds per operator session. */
export class EchoRecovery {
  private lastClientMessage = '';
  private lastResendAt: number | undefined;

  noteClientMessage(text: string): void {
    const t = String(text ?? '').trim();
    if (!t || looksLikeScreenEcho(t)) return;
    this.lastClientMessage = t;
  }

  handleEcho(input: string, now = Date.now()): EchoDecision {
    const decision = handleEchoSubmission({
      input,
      lastClientMessage: this.lastClientMessage,
      now,
      lastResendAt: this.lastResendAt,
    });
    if (decision.action === 'resend_last') this.lastResendAt = now;
    return decision;
  }

  get last(): string { return this.lastClientMessage; }
}
