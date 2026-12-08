export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type LlmRole = 'classify' | 'respond' | 'generate';

export interface CompleteOpts {
  role: LlmRole;
  messages: LlmMessage[];
  temperature: number;
  maxTokens: number;
  topP: number;
  json?: boolean;
  /** Called by the client that ACTUALLY serves the call (leaf backends only —
   *  e.g. 'gemini:1', 'groq'). Lets callers know which brain produced the
   *  completion, race-free, even through Hybrid/Rotating wrappers. */
  onProvider?: (provider: string) => void;
  /** ABSOLUTE epoch-ms deadline for the WHOLE provider ladder — the caller's
   *  own turn timeout. Leaf clients abort in-flight work at the deadline and
   *  skip further attempts/sleeps past it; wrappers pass it through unchanged.
   *  WITHOUT IT a caller's own deadline only abandons the PROMISE: the 60 s
   *  Gemini attempt ladder kept running detached after an 8 s classify
   *  deadline (the 2026-12-07 TUI log: attempts at 08:58, 08:59 and 09:00 on
   *  the first key, then the second — six minutes of work for a turn that had
   *  been answered already). */
  deadlineAt?: number;
}

/** Every brain behind Lina speaks this one interface — swapping providers never touches callers. */
export interface LlmClient {
  complete(o: CompleteOpts): Promise<string>;
}
