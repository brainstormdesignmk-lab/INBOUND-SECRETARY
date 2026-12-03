// THE REPAINT CONTRACT — one implementation, shared by the live TUI
// (src/tui/app.ts) and the headless frame check (scripts/tui-frame-check.ts).
//
// WHY THIS EXISTS (the [00:32] "TUI is acting strangely" capture): during the
// seconds between a client's message and Lina's reply — the antiban send delay
// plus the client-typing window — the ticker repainted every 100 ms because a
// countdown was running, and the screen ended up with duplicated headers,
// half-written panes and rows of a previous frame that never went away, until
// some later redraw made it "go back to normal".
//
// blessed renders by walking its composed lines and, for each row, comparing
// cells against a cached copy (`olines`). Two details of that renderer are what
// turn a repaint into garbage behind a lossy terminal broker:
//
//   • a row is SKIPPED entirely when its `lines[y].dirty` flag is false
//     (screen.js draw(): `if (!line.dirty && …) continue;`) — poisoning the
//     cache alone does NOT make blessed emit a row;
//   • a row that IS drawn is a cell diff: a cursor jump plus only the changed
//     characters. A scrolled/re-wrapped pane therefore arrives as a scatter of
//     one- and two-character writes, and a row blessed believes is blank is
//     left alone forever — a ghost that no later diff can repair.
//
// The contract here is deliberately blunt, because blunt is what a broker can
// execute:
//
//   1. NOTHING CHANGED → NOTHING IS WRITTEN. `paint()` compares a signature of
//      everything visible (all box contents, labels, scroll positions, the
//      menu, the terminal size) and skips the render entirely when it is
//      unchanged. Idle screens emit ZERO bytes; a waiting screen emits at most
//      one frame per visible change instead of ten per second.
//   2. EVERY WRITE RE-EMITS WHOLE ROWS. `markRowsWhole()` sets the dirty flag
//      and poisons the cached copy, so blessed sends the row in one piece with
//      one cursor jump.
//   3. A CHANGED SURFACE IS REWRITTEN WHOLE. Each pane, plus the clock line,
//      the input box and the status line, is tracked separately: when its
//      content, label or scroll position changed, EVERY row it owns is marked.
//      A shifted line is therefore a surface rewrite, never a fragment diff
//      that leaves the previous line's tail behind, and a countdown costs one
//      row instead of a screen.
//   4. THE HEAL REPAIRS EVERYTHING. Mark + poison the WHOLE screen and render
//      once: any frame a broker mangled is replaced by a correct one —
//      including the rows blessed would otherwise skip forever. Used ~1.5 s
//      after the content settles and on a 3 s cadence while a wait is open, so
//      damage cannot outlive a few seconds.
//   5. NO RUNE THE TERMINAL DRAWS WIDER THAN BLESSED MEASURES IT. One emoji in
//      a row makes that row one column wider than composed, the terminal wraps
//      it, and a wrap on the bottom row SCROLLS the frame out of sync. That is
//      the other half of the [00:32] failure — the waiting status line carried
//      '⏳' on the last row for the whole wait. `narrowGlyphs()` (layout.ts,
//      applied by `guardGlyphs()` to every box) enforces it for chrome AND for
//      text that arrives from clients and from Lina.

export interface FrameBoxes {
  screen: any;
  topBar: any;
  leadsBox: any;
  bookingsBox: any;
  chatBox: any;
  ownerBox: any;
  inputBox: any;
  statusBar: any;
}

/** Terminal height, with a safe default for the pre-render state. */
export function screenRows(screen: any): number {
  return Number(screen?.rows) || Number(screen?.height) || 24;
}

/** Absolute rows [from, to) a box occupies, from its last painted position
 *  (`lpos`, set by blessed's render) with the layout constants as fallback. */
export function boxRows(box: any, fallback: [number, number], rows: number): number[] {
  const pos = box?.lpos;
  let from = pos ? pos.yi : fallback[0];
  let to = pos ? pos.yl : fallback[1];
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
  from = Math.max(0, from);
  to = Math.min(rows, Math.max(to, from));
  const out: number[] = [];
  for (let y = from; y < to; y++) out.push(y);
  return out;
}

/**
 * Make blessed re-emit these rows WHOLE on the next render().
 *
 * Both halves are required: `lines[y].dirty` is the flag draw() gates on, and
 * the cached `olines[y]` is what the row is diffed against — rewriting it with
 * a character no composed line can contain makes every cell of the row count
 * as changed, so the row is written as one cursor jump plus the full line
 * (or a single erase-line for a blank row) instead of a handful of fragments.
 */
export function markRowsWhole(screen: any, rows: number[]): void {
  const lines = screen?.lines;
  const olines = screen?.olines;
  if (!Array.isArray(lines)) return;
  for (const y of rows) {
    const line = lines[y];
    if (!line) continue;
    line.dirty = true;
    const old = Array.isArray(olines) ? olines[y] : null;
    if (!old) continue;
    for (let x = 0; x < line.length; x++) {
      const cell = line[x];
      if (!cell || !old[x]) continue;
      old[x][0] = cell[0];   // same attributes → no SGR churn on the rewrite
      old[x][1] = '\u0000';  // …but a character the line cannot contain
    }
  }
}

/** IS THE READER LOOKING AT THE NEWEST LINE?
 *
 *  The [10:3x] field report (“it did not pan down with the last message on the
 *  first screen; after PgDn it started panning”) is blessed's percentage being
 *  read as “at the bottom” only when it is exactly 100. A pane whose content
 *  FITS the viewport reports 0 % — there is nothing to scroll — so:
 *    • a PgDn in such a pane could never re-arm the follow flag, and the pane
 *      stayed “scrolled up” for ever after one PgUp (new messages then piled up
 *      below the fold until a later PgDn landed on overflowing content), and
 *    • a render that decided “the reader scrolled up” on 0 % pinned a fitting
 *      pane where it was.
 *  A pane that cannot scroll IS at its bottom; that is the only honest reading
 *  of its state, and it is what keeps every new line visible. */
export function paneAtBottom(box: any): boolean {
  const perc = Number(box?.getScrollPerc?.() ?? 0);
  if (!Number.isFinite(perc)) return true;
  if (perc >= 100) return true;
  const inner = (Number(box?.height) || 0) - (Number(box?.iheight) || 0);
  const total = Number(box?.getScrollHeight?.() ?? 0) || 0;
  return inner > 0 && total <= inner;
}

/**
 * SET A PANE'S SCROLL — and drop the stale base first.
 *
 * blessed keeps a scroll base (`childBase`) it clamps against a `baseLimit`
 * that is refreshed when the box RENDERS. After a content rewrite that SHRINKS
 * — a new client's three-line pane against the previous client's sixty — the
 * old base survives the write, `setScrollPerc(100)` re-enters `scrollTo` with
 * that stale base, and the box paints its visible window PAST the end of the
 * content: a BLANK chat pane for the new client at 80×24, while `клиенти: N`
 * and the client list had already updated. The operator saw a half-drawn screen
 * and concluded the app had frozen ("it froze — I cannot start a new chat").
 *
 * Resetting `childBase`/`childOffset` before positioning is the only reliable
 * way: `setScrollPerc` alone is a no-op when the percentage does not change.
 */
export function setPaneScroll(box: any, perc: number): void {
  try {
    box.childBase = 0;
    box.childOffset = 0;
    box.setScrollPerc(perc);
  } catch { /* a box that cannot scroll */ }
}

/** Everything a frame's look depends on. Two identical signatures mean the
 *  terminal already shows the right picture — no write is needed. */
export function frameSignature(boxes: FrameBoxes, extra = ''): string {
  const screen: any = boxes.screen;
  const part = (b: any): string => String(b?.getContent?.() ?? '');
  const label = (b: any): string => String(b?.getLabel?.() ?? '');
  const scroll = (b: any): string => {
    try { return String(Math.round(Number(b?.getScrollPerc?.() ?? 0))); } catch { return '?'; }
  };
  return [
    `${Number(screen?.width) || 0}x${screenRows(screen)}`,
    part(boxes.topBar),
    part(boxes.leadsBox), scroll(boxes.leadsBox),
    part(boxes.bookingsBox), scroll(boxes.bookingsBox),
    part(boxes.chatBox), scroll(boxes.chatBox),
    part(boxes.ownerBox), scroll(boxes.ownerBox),
    label(boxes.inputBox), part(boxes.inputBox),
    part(boxes.statusBar),
    extra,
  ].join('\u0000');
}

/** A surface whose content (or label, or scroll position) changed must be
 *  rewritten whole. The fallbacks mirror src/tui/layout.ts and only matter for
 *  the very first frame, before blessed has set `lpos`. */
export interface SurfaceSpec {
  key: string;
  box: any;
  fallback: [number, number];
}

export function surfaceRows(boxes: FrameBoxes): SurfaceSpec[] {
  const rows = screenRows(boxes.screen);
  return [
    { key: 'top', box: boxes.topBar, fallback: [0, 1] },
    { key: 'leads', box: boxes.leadsBox, fallback: [1, Math.max(1, Math.floor(rows / 2))] },
    { key: 'bookings', box: boxes.bookingsBox, fallback: [Math.max(1, Math.floor(rows / 2)), Math.max(1, rows - 1)] },
    { key: 'chat', box: boxes.chatBox, fallback: [1, Math.max(1, rows - 12)] },
    { key: 'owner', box: boxes.ownerBox, fallback: [Math.max(1, rows - 12), Math.max(1, rows - 4)] },
    { key: 'input', box: boxes.inputBox, fallback: [Math.max(0, rows - 4), Math.max(1, rows - 1)] },
    { key: 'status', box: boxes.statusBar, fallback: [Math.max(0, rows - 1), rows] },
  ];
}

/** HOW OFTEN A FULL-FRAME HEAL IS OWED.
 *
 *  The heal used to be a REWARD FOR SILENCE: it fired only once the chat and
 *  owner panes had been unchanged for ~1.5 s. A web-terminal broker garbles
 *  output while the operator is READING — a live exchange changes those panes
 *  every turn — so during the one moment the screen matters most the heal never
 *  ran, and «some chats get messed up» / «ПОСЕТИ drawn over other panes»
 *  survived until the conversation paused. Damage must have a bounded lifetime
 *  regardless of traffic, so a heal is also owed every HEAL_LIVE_MS while the
 *  content keeps changing. At 100x40 a whole-frame re-emit is ~4 KB, i.e. well
 *  under 1.5 KB/s at this cadence — the old "no redundant writes" rule (which
 *  exists to protect a slow broker) is not violated in any meaningful way, and
 *  a line a broker dropped is restored instead of staying wrong for ever.
 */
export const HEAL_LIVE_MS = 3000;
/** Idle ticks (100 ms each) before the quiet-path heal: ~1.5 s of silence. */
export const HEAL_QUIET_TICKS = 15;
export const HEAL_QUIET_REPEAT_TICKS = 30;

/** IS A FULL-FRAME HEAL OWED THIS TICK? One predicate, so the app and its test
 *  cannot drift. `hasContent` keeps the boot/empty frame out of it (there is
 *  nothing yet to protect), the quiet path heals once and then once every 3 s
 *  of continued silence, and the live path bounds damage while it changes. */
export function owedHeal(o: {
  hasContent: boolean;
  quietTicks: number;
  waiting: boolean;
  sinceHealMs: number;
}): boolean {
  if (!o.hasContent) return false;
  if (o.quietTicks === HEAL_QUIET_TICKS) return true;
  if (o.waiting && o.quietTicks > HEAL_QUIET_TICKS
    && (o.quietTicks - HEAL_QUIET_TICKS) % HEAL_QUIET_REPEAT_TICKS === 0) return true;
  return Number.isFinite(o.sinceHealMs) && o.sinceHealMs >= HEAL_LIVE_MS;
}

/**
 * The only writer to the terminal. Owns the change gate, the whole-row
 * re-emission, the whole-pane rewrites and the full-frame heal, so no caller
 * can drift from the contract (the app and the frame check used to mirror this
 * by hand).
 */
export class FramePainter {
  private lastSig: string | null = null;
  private paneKeys = new Map<string, string>();
  /** Frames actually written — the wait-window assertions read this. */
  frames = 0;
  /** Frames skipped because nothing visible changed. */
  skipped = 0;

  constructor(private boxes: FrameBoxes, private extra: () => string = () => '') {}

  signature(): string {
    return frameSignature(this.boxes, this.extra());
  }

  private paneKey(box: any): string {
    const scroll = (() => {
      try { return String(Math.round(Number(box?.getScrollPerc?.() ?? 0))); } catch { return '?'; }
    })();
    return `${String(box?.getContent?.() ?? '')}\u0000${String(box?.getLabel?.() ?? '')}\u0000${scroll}`;
  }

  /** Render if — and only if — something visible changed. Returns whether a
   *  frame was written. `force` bypasses the gate (resize, menu open/close). */
  paint(opts: { force?: boolean } = {}): boolean {
    const sig = this.signature();
    if (!opts.force && sig === this.lastSig) {
      this.skipped++;
      return false;
    }
    this.lastSig = sig;
    const screen: any = this.boxes.screen;
    const rows = screenRows(screen);

    // Only the surfaces that actually changed are re-emitted — and each one is
    // rewritten from its first row to its last, so a scrolled or re-wrapped
    // pane can never leave the previous frame's lines as tails underneath.
    for (const s of surfaceRows(this.boxes)) {
      const key = this.paneKey(s.box);
      if (!opts.force && this.paneKeys.get(s.key) === key) continue;
      this.paneKeys.set(s.key, key);
      markRowsWhole(screen, boxRows(s.box, s.fallback, rows));
    }

    this.boxes.screen.render();
    this.frames++;
    return true;
  }

  /**
   * SELF-HEAL: mark the WHOLE screen dirty + poisoned and re-emit it once. A
   * row blessed skips is a row a broker can leave garbled forever, so the heal
   * must not rely on the diff engine at all — every row is written.
   */
  heal(): void {
    const screen: any = this.boxes.screen;
    const rows = screenRows(screen);
    const all: number[] = [];
    for (let y = 0; y < rows; y++) all.push(y);
    markRowsWhole(screen, all);
    this.lastSig = this.signature();
    screen.render();
    this.frames++;
  }
}
