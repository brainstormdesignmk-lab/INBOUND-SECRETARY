// THE PTY FUNNEL — the real TUI process driven through a real pty, asserting on
// the emulated SCREEN.
//
// WHAT THIS COVERS THAT NOTHING ELSE DOES: the headless frame check drives
// buildLayout() + FramePainter with fake streams; the in-process tests drive
// InboundHandler directly. Neither exercises blessed's real startup, the kernel
// line discipline switching to raw mode, the real winsize, the app's key
// routing, the 100 ms ticker, the client typing window, or the send/typing
// waits writing into a live tty. This module runs THE shipped entry point
// (src/tui/run.ts) under `script(1)` and reads the result the way an operator
// does: as rows of a terminal.
//
// The funnel it drives is the RENT/300-ден money path, because that is the one
// with two independent ladders (visit fee + rent commission) and the longest
// prose — the copy that must arrive wrapped, in the right pane, without the
// frame scrolling. Offline by design: the property feed is a local HTTP fixture
// (tests/fixtures/pty-feed.json) served on 127.0.0.1, so a network outage can
// never be mistaken for a rendering bug.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import { PtySession } from '../src/tui/pty';
import { Db } from '../src/store/db';
import { AppointmentStore } from '../src/store/appointments';
// The full-notebook ROW ORDER is the app's own rule, not a copy of it: the pty
// funnel may only assert rows the view is guaranteed to print where they can be
// read (see 7f).
import { sessionStateFullOrder } from '../src/tui/state';
import type { ChatSession } from '../src/fsm/session';

export interface FunnelOptions {
  cols?: number;
  rows?: number;
  /** Where the TUI writes its data/ dir (default: a throwaway temp dir). */
  workDir?: string;
  /** Keep the temp work dir instead of deleting it (debugging). */
  keepWorkDir?: boolean;
  /** Write the pty's byte-exact output here (offline replay of a field session). */
  rawDumpPath?: string;
}

export interface FunnelReport {
  failures: string[];
  notes: string[];
  screen: string;
  /** Every pane text as captured at the end. */
  panes: Record<string, string>;
}

// Walk up to the directory that owns package.json. The compiled test run
// bundles this file into dist-test/tests/, where `__dirname/..` is NOT the
// repo root — a hard-coded parent would spawn a non-existent entry point.
const PROJECT_ROOT = (() => {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(__dirname, '..');
})();
const FEED_FIXTURE = path.join(PROJECT_ROOT, 'tests', 'fixtures', 'pty-feed.json');

// RAW KEY SEQUENCES (PtySession.key writes bytes, it does not know names —
// src/tui/pty.ts). xterm's terminfo: kf3=\EOR, kpp=\E[5~, knp=\E[6~.
const KEY_F3 = '\x1bOR';
const KEY_PAGEUP = '\x1b[5~';
const KEY_PAGEDOWN = '\x1b[6~';
// xterm's kf8=\E[19~.
const KEY_F8 = '\x1b[19~';
// xterm's kf1=\EOP — the second way the operator starts a new client (the
// banner advertises [Space]; the help lists [F1]).
const KEY_F1 = '\x1bOP';

/** Serve the fixture feed on an ephemeral local port; returns its URL + closer. */
async function serveFeedFixture(): Promise<{ url: string; close: () => Promise<void> }> {
  const body = fs.readFileSync(FEED_FIXTURE, 'utf8');
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(body);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('pty-funnel: fixture server has no port');
  return {
    url: `http://127.0.0.1:${addr.port}/properties`,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

/**
 * Drive the rent funnel under a pty and return what the screen showed.
 * Never throws on a failed assertion — the caller decides (CLI prints, test
 * asserts): a thrown error inside a pty session would leak the child process.
 */
export async function runPtyFunnel(opts: FunnelOptions = {}): Promise<FunnelReport> {
  const cols = opts.cols ?? 100;
  const rows = opts.rows ?? 40;
  const failures: string[] = [];
  const notes: string[] = [];
  const panes: Record<string, string> = {};

  const feed = await serveFeedFixture();
  const workDir = opts.workDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'lina-pty-'));
  fs.mkdirSync(path.join(workDir, 'data'), { recursive: true });

  // A BOOKING ALREADY ON THE CALENDAR BEFORE BOOT. This is the [09:52] state
  // the operator could not explain: `17:00 часот е веќе зафатен` is read out of
  // `appointments`, and a row left by an earlier run made the answer look
  // invented. The pane must SHOW that row, and [F8] must be able to remove it —
  // which is exactly what this seeds and then presses. Far in the future so the
  // funnel's own days are never affected.
  const seededVisitAt = new Date(2030, 0, 15, 17, 0, 0, 0).getTime();
  {
    const seedDb = new Db(path.join(workDir, 'data', 'tui.db'));
    const seedAppointments = new AppointmentStore(seedDb);
    const id = seedAppointments.insert({
      chatId: 'seed-booking', clientName: 'Оператор', clientPhone: '070000000',
      propertyId: 50, service: 'buy', viewingFee: '500', time: '15.01 17:00', agentPhone: null,
    });
    seedAppointments.markFinalized(id, '15.01 17:00');
    seedDb.db.prepare(`UPDATE appointments SET visit_at = ? WHERE id = ?`).run(seededVisitAt, id);
    seedDb.db.close();
  }

  const tsx = path.join(PROJECT_ROOT, 'node_modules', '.bin', 'tsx');
  const app = path.join(PROJECT_ROOT, 'src', 'tui', 'run.ts');
  // The child's STDERR goes to a file, not to the pty: a real terminal merges
  // both streams, and the RUNTIME's own noise (tsx's loader warning, node
  // deprecations) wraps and scrolls the physical screen before blessed draws
  // its first frame. The app itself never writes there — run.ts redirects
  // console.* into data/tui.log — so this hides the wrapper, not the program.
  // Post-boot scrolls are still counted and still fail the check.
  const stderrLog = path.join(workDir, 'pty-stderr.log');

  const session = PtySession.start({
    command: `${tsx} ${app} 2>${stderrLog}`,
    cwd: workDir,
    cols,
    rows,
    env: {
      ...process.env,
      // The TUI refuses to start without a brain; free mode is selected in the
      // UI right after boot, and a dummy key keeps the boot check green without
      // ever reaching a provider (every lane in this funnel is deterministic).
      GROQ_API_KEY: 'pty-check-not-a-real-key',
      LLM_PROVIDER: 'groq',
      // Speed knobs, not behaviour knobs: no typing waits and a 1-2 ms send
      // delay, so the check finishes in seconds. The ladder logic is identical.
      CLIENT_TYPING_DELAY_MS: '0',
      OWNER_TYPING_DELAY_MS: '0',
      MIN_DELAY_MS: '1',
      MAX_DELAY_MS: '2',
      // No learning side-effects from a check run, and no external geo calls.
      TUI_LEARN: '0',
      // THE TELEMETRY DIR IS THE HARNESS'S, NOT THE FIELD'S. The child already
      // runs with cwd = workDir, so the day files land in workDir/data — which
      // is true only by accident of the cwd. `LINA_DATA_DIR` states it: the pty
      // check drives the SHIPPED entry point, and a run of it must never append
      // to the operator's `data/` (route-drift / place-misses are evidence).
      LINA_DATA_DIR: path.join(workDir, 'data'),
      GOOGLE_MAPS_ENABLED: 'false',
      OSM_ENABLED: 'false',
      VIBER_OUTBOUND_MODE: 'direct',
      PROPERTY_DATA_URL: feed.url,
    },
  });

  /**
   * The NEWEST reply as the pane shows it — the last ЛИНА message BLOCK.
   *
   * On a small terminal the block's header scrolls off the top while the rest
   * of her reply is still on screen (a 24-row TUI leaves the chat pane ~10
   * rows), so when no header is visible the visible pane IS the tail of the
   * newest reply — the box follows the content. Returning '' there made the
   * funnel wait out its full timeout.
   */
  const chatPaneText = (): string => session.terminal.paneText('РАЗГОВОР') ?? '';

  const lastReply = (): string => {
    const pane = chatPaneText();
    // Read the LAST MESSAGE BLOCK, by its header line — not "everything after
    // the last ЛИНА". During a repaint the newest reply's header can be one
    // frame behind its body, so the last ЛИНА still belongs to the PREVIOUS
    // reply and the slice mixed two replies together: under load the funnel
    // read the earlier fee disclosure as the answer to the next nag and the
    // rung's own copy was never asserted (the rung looked like "a figure in the
    // agency rule"). Every message starts with a [HH:MM] header, so slicing
    // from the last one is exact; when no header is visible at all (a long copy
    // fills a 24-row pane, the header scrolled off) the visible pane IS the
    // tail of the newest reply.
    const lines = pane.split('\n').map(l => l.trimEnd());
    const header = (l: string) => /^\[\d{2}:\d{2}\]/.test(l.trim());
    let start = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (header(lines[i]) && lines[i].includes('ЛИНА')) { start = i; break; }
    }
    if (start < 0) return pane.replace(/\s+/g, ' ').trim();
    // Stop at the NEXT header: the app also prints system rows ("— state:
    // idle → discovery —") right after a reply, and those are not her words.
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (header(lines[i])) { end = i; break; }
    }
    // Drop the [HH:MM] stamp: the rung contract checks count DIGITS, and a
    // timestamp would look like a figure in the agency-rule copy.
    const body = lines.slice(start, end).join(' ').replace(/\s+/g, ' ').trim();
    return body.replace(/^\[\d{2}:\d{2}\]\s*/, '');
  };

  /**
   * A client turn, from keystrokes to a SETTLED screen showing the reply.
   * Waiting is not politeness: without it the next message arrives while the
   * pipeline is still running and the app legitimately COALESCES the burst
   * (production behaviour), so the funnel would assert copy that had not been
   * served yet.
   *
   * Three details make this reliable on any terminal size, and each one was
   * forced by a real failure mode:
   *   • the wait is on the CHARACTER of the reply (`expect`), not on a counter —
   *     at 80 columns the top bar's "испратено: N" is truncated off the screen,
   *     and the chat pane scrolls, so neither is a dependable signal;
   *   • "the reply changed" is required as well, so a step whose expectation
   *     repeats the previous step's figure (300 денари disclosed, then 300
   *     денари defended) cannot pass on the OLD frame;
   *   • the screen is read only after the pty goes quiet — a reply caught
   *     mid-repaint is half a block, which would be reported as a rendering bug
   *     that does not exist (and would hide ones that do).
   */
  /**
   * A REPLY TALLER THAN THE CHAT PANE: THE SCROLLBACK READ.
   *
   * On a 24-row terminal the chat pane is ~9 rows while the EB card's copy
   * (header + description + the follow-up question) wraps to ~12 — so the
   * header («Евидентен број 88») is painted and scrolled off before the settled
   * frame can be read, and the funnel waited out its full timeout on a reply
   * that HAD been served. The operator can read it: PgUp/PgDn is the app's own
   * chat scrollback (App.scrollChat, re-armed by paneAtBottom). So the check
   * does what the operator does — one PgUp at a time, read, then PgDn back to
   * the newest line — instead of weakening the expectation to a line that
   * happens to fit the pane (which would stop proving WHICH card was served).
   *
   * The `beforePane` guard keeps the read honest: a marker already on screen
   * before the turn cannot be attributed to this reply, so it is refused here
   * and the ordinary timeout remains the failure.
   */
  const readReplyInScrollback = async (expect: RegExp, label: string, before: string, beforePane: string): Promise<string | null> => {
    const wasOnScreen = expect.test(beforePane) || expect.test(beforePane.replace(/\s+/g, ' '));
    if (wasOnScreen) return null;
    await session.waitQuiet(400);
    // No reply arrived at all — the caller's own timeout is the honest failure.
    if (lastReply() === before) return null;
    const bottom = chatPaneText();
    let pages = 0;
    let found: string | null = null;
    for (let i = 0; i < 8; i++) {
      await session.key(KEY_PAGEUP);
      pages++;
      await session.waitQuiet(150);
      // A pane that FITS cannot scroll: reading `=== bottom` stops before a
      // PgUp loop on a fixed pane runs the funnel off the rails.
      if (chatPaneText() === bottom) break;
      if (expect.test(chatPaneText())) {
        found = chatPaneText();
        break;
      }
    }
    // Back to the newest line: every later step reads the pane's tail, and a
    // pane left scrolled up would quietly corrupt each of those checks.
    for (let i = 0; i < pages + 3 && chatPaneText() !== bottom; i++) {
      await session.key(KEY_PAGEDOWN);
      await session.waitQuiet(120);
    }
    if (chatPaneText() !== bottom) {
      failures.push(`the chat pane did not return to its newest line after the scrollback read of "${label}" — later reply checks would read a stale window`);
    }
    return found;
  };

  const turn = async (text: string, label: string, expect: RegExp): Promise<void> => {
    // Settle BEFORE capturing "before": the previous reply must already be fully
    // painted, or a frame caught mid-repaint can be mistaken for this turn's.
    await session.waitQuiet(400);
    const before = lastReply();
    const beforePane = chatPaneText();
    await session.typeLine(text);
    // The user's own row is the boundary of the NEXT reply. On a 24-row
    // terminal a long reply has no visible header yet, and `lastReply()` falls
    // back to the whole pane — which still holds the previous assistant block
    // while the new one is being painted. That old block can contain the same
    // contract-level keyword (the fee disclosure says «правилото на
    // агенцијата», the fee rule rung says «правило на Агенцијата»), so a
    // match above the user's row is NOT the new reply. Only text after the
    // row the operator just typed can satisfy the wait; when that row has
    // scrolled off (a reply taller than the pane), the visible pane is its
    // tail and the ordinary match stands.
    const isFreshReply = (reply: string): boolean => {
      if (reply === before || !expect.test(reply)) return false;
      const paneFlat = chatPaneText().replace(/\s+/g, ' ').trim();
      const typedFlat = text.replace(/\s+/g, ' ').trim();
      const escaped = typedFlat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rows = [...paneFlat.matchAll(new RegExp(`\\[\\d{2}:\\d{2}\\]\\s*${escaped}`, 'gu'))];
      if (rows.length === 0) return true;
      const userRow = rows[rows.length - 1];
      const afterUser = paneFlat.slice((userRow.index ?? 0) + userRow[0].length).trim();
      return afterUser.length > 0 && expect.test(afterUser);
    };
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        await session.waitForScreen(
          () => isFreshReply(lastReply()),
          { timeoutMs: Math.max(1, deadline - Date.now()), label: `ЛИна's reply to "${label}" (${expect.source})` },
        );
      } catch (err) {
        // The marker may have scrolled off the top of a small pane.
        const scrolled = await readReplyInScrollback(expect, label, before, beforePane);
        if (scrolled !== null) {
          notes.push(`${label} → (read by scrolling back) ${scrolled.replace(/\s+/g, ' ').trim().slice(0, 90)}`);
          return;
        }
        throw err;
      }
      await session.waitQuiet(400);
      // The match must SURVIVE the settle: a reply caught mid-repaint can match
      // on the previous block's text. If the settled frame no longer matches,
      // keep waiting instead of asserting on a half-painted screen.
      const settled = lastReply();
      if (isFreshReply(settled)) {
        notes.push(`${label} → ${settled.replace(/^\[[^\]]*\]\s*ЛИНА[^:]*:\s*/, '').slice(0, 90)}`);
        return;
      }
      if (Date.now() > deadline) {
        throw new Error(`the reply to "${label}" never settled on ${expect.source}: ${settled.slice(0, 140)}`);
      }
    }
  };

  let screen = '';
  const boxesScroll = () => 'n/a';
  let preCloseChunks = 0;
  try {
    // ── 1. boot: the layout is on screen and pane labels are unique ──────────
    await session.waitForPaneText('ПОРАКА', '›', { timeoutMs: 45_000, label: 'the TUI boot frame' });
    screen = session.screen();
    // The invariant is measured from the moment the app owns the screen: what a
    // shell or a process manager printed before it is not a frame defect. Every
    // scroll AFTER this line is one.
    const bootScrolls = session.terminal.scrolls;
    if (bootScrolls > 0) notes.push(`${bootScrolls} scroll(s) before the first frame (pre-boot output — not a frame defect)`);
    for (const label of ['ПОРАКА', 'РАЗГОВОР', 'СОПСТВЕНИК', 'КЛИЕНТИ', 'ПОСЕТИ']) {
      const count = session.terminal.rowsText().filter(r => r.includes(`┌─ ${label}`)).length;
      if (count !== 1) failures.push(`pane label "${label}" appears ${count}× on the real terminal (must be exactly 1)`);
    }

    // ── 1b. THE BOOKINGS PANE + [F8] ────────────────────────────────────────
    // The seed above is on the calendar, so the pane must show it — the row an
    // operator needs to see when the funnel later answers «зафатен» — and two
    // [F8] presses must clear it. Both are read off the REAL terminal: the pane
    // text through the emulator, the calendar through the SQLite file the app
    // just wrote.
    {
      // COLLAPSED text: the left column is 20 cells wide at 80 columns, so both
      // the row and the hint wrap — the assertions must read the WORDS, not the
      // wrap points (the same rule the chat pane follows).
      const pane = () => session.terminal.paneCollapsed('ПОСЕТИ') ?? '';
      await session.waitForScreen(() => /ЕБ50/.test(pane()), {
        timeoutMs: 20_000, label: 'the seeded booking in the bookings pane',
      }).catch(() => {
        failures.push(`the bookings pane never showed the calendar row on the real terminal: ${JSON.stringify(pane().slice(0, 120))}`);
      });
      if (/ЕБ50/.test(pane()) && !/15\.0117:00/.test(pane())) {
        failures.push(`the booking row does not carry its confirmed hour: ${JSON.stringify(pane().slice(0, 120))}`);
      }
      await session.key(KEY_F8);
      await session.waitQuiet(300);
      // The arm notice is asserted IN THE PANE, not the top bar: a bar 100
      // columns wide truncates its own tail, and a confirmation nobody can read
      // is a key that silently does nothing.
      if (!/уштееднаш/.test(pane())) {
        failures.push(`the first [F8] did not arm the clear (the operator must confirm): ${JSON.stringify(pane().slice(0, 160))}`);
      }
      if (!/ЕБ50/.test(pane())) {
        failures.push('the first [F8] cleared the calendar without a second press');
      }
      await session.key(KEY_F8);
      await session.waitForScreen(() => /немапосети/.test(pane()), {
        timeoutMs: 10_000, label: 'the emptied bookings pane',
      }).catch(() => {
        failures.push(`[F8] did not clear the calendar on the real terminal: ${JSON.stringify(pane().slice(0, 160))}`);
      });
      const left = new Db(path.join(workDir, 'data', 'tui.db'));
      const remaining = new AppointmentStore(left).count();
      left.db.close();
      if (remaining !== 0) failures.push(`[F8] left ${remaining} appointment row(s) in the calendar database`);
    }

    // ── 2. a new client, then the exam brain (no LLM: the bank must answer) ──
    await session.key(' ');                       // [Space] = new client
    await session.typeLine('Тест-Клиент');        // the naming prompt
    await session.typeLine('/brain free');
    await session.waitForPaneText('РАЗГОВОР', 'мозок: free', { timeoutMs: 20_000, label: 'the free-brain switch' });

    // ── 3. the property interest → availability → the RENT fee disclosure ────
    await turn('ZDRAVO. ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 79', 'the property interest', /Евидентен број\s*79/iu);
    await turn('DALI E SEUSTE DOSTAPEN ?', 'the availability question', /достап|слобод|цена|сопственик|евиденциј/iu);
    await turn('KONTAKTIRAJTE GO I KAZETE MI', 'the owner-contact request', /300\s*денари/u);
    // Asserted on the reply AT THE MOMENT it was served: further turns scroll the
    // pane, and "is the early disclosure still on screen at the end" would be a
    // statement about the scroll position, not about what the client was told.
    // The assertions are CONTRACT-level, never "the sentence I saw last week":
    // the bank holds several variants of every rung, and a check that pins one
    // variant's wording fails the first time the copy is regenerated. What is
    // invariant (and what the client must hear) is the sanctioned FIGURE, the
    // question shape, and which topic's copy it is.
    const feeCopy = lastReply();
    if (!/300\s*денари/u.test(feeCopy)) {
      failures.push(`the rent visit-fee disclosure (300 денари) never reached the chat pane: ${feeCopy.slice(0, 160)}`);
    }
    if (!/\?\s*$/u.test(feeCopy)) {
      failures.push(`the fee disclosure is missing its agreement question: ${feeCopy.slice(0, 160)}`);
    }
    if (/50\s*%/u.test(feeCopy)) {
      failures.push(`the fee disclosure leaked the commission tier (50%): ${feeCopy.slice(0, 160)}`);
    }

    // ── 4. the FEE ladder on the 300 script, driven with the [23:11]/[23:12]
    // FIELD BURST — the three turns an operator actually typed at Lina. The
    // owner's order for BOTH fees: disclose → nag#1 persuade → nag#2 the agency
    // rule → nag#3 the decision. Nag #1 is the charge QUESTION from the rent
    // capture ("PARI ZEMATE ZA POSETA ?") — before the fix it was read as the
    // commission/provision ask and the funnel jumped to contact collection
    // without one rung. Nag #2 disapproves of the PRACTICE ("NE MI SE DOPAGJA VAKOV
    // PRINCIP NA RABOTA"): it used to be answered from the explanation pool
    // WITHOUT advancing, so the ladder stopped one rung short of the decision.
    // Nag #3 is the fee-sized amount complaint that carries NO viewing noun and
    // NO fee-object noun ("SKAPO E TOA . ZA SEKOJ STAN PO 300DEN") — the one
    // that used to be read as a PROPERTY budget and dumped a cheaper-property
    // pair mid-ladder. Both are asserted on the real screen below, so this
    // funnel covers the field burst end to end, not just its handler shape.
    await turn('PARI ZEMATE ZA POSETA ?', 'the charge question (nag 1)', /300\s*денари/u);
    const feeRung1 = lastReply();
    if (!/300\s*денари/u.test(feeRung1)) {
      failures.push(`the visit-fee persuasion does not name the sanctioned rent fee: ${feeRung1.slice(0, 160)}`);
    }
    if (/50\s*%/u.test(feeRung1)) {
      failures.push(`the visit-fee rung served the COMMISSION argument: ${feeRung1.slice(0, 160)}`);
    }
    if (/име и презиме|телефонски број/iu.test(feeRung1)) {
      failures.push(`the charge question jumped to contact collection: ${feeRung1.slice(0, 160)}`);
    }

    await turn('NE MI SE DOPAGJA VAKOV PRINCIP NA RABOTA', 'the practice disapproval (nag 2)', /ценовник|правил|политик/iu);
    const feeRung2 = lastReply();
    if (!/ценовник|правил|политик/iu.test(feeRung2)) {
      failures.push(`the complaint did not reach the agency rule: ${feeRung2.slice(0, 160)}`);
    }
    if (/\d/u.test(feeRung2)) {
      failures.push(`the agency rule rung carries a figure: ${feeRung2.slice(0, 160)}`);
    }

    await turn('SKAPO E TOA . ZA SEKOJ STAN PO 300DEN', 'the fee-sized amount complaint (nag 3)', /дали да ја закажам посетата|одлуката е ваша/iu);
    const feeRung3 = lastReply();
    if (!/дали да ја закажам посетата|одлуката е ваша/iu.test(feeRung3)) {
      failures.push(`the fee-sized complaint did not reach the decision: ${feeRung3.slice(0, 160)}`);
    }
    // THE PIVOT REGRESSION, as the operator would see it: this message has no
    // viewing noun and no fee-object noun, so the cheaper-search interceptor
    // used to read "скапо + 300" as a property BUDGET and serve a property pair
    // ("Еве што е најпристапно таму во овој момент", EB 56 + EB 42) instead of
    // finishing the ladder. A card or that intro in the pane means the veto is
    // gone — the same failure the field transcript shows.
    if (/Евидентен број|најпристапно/iu.test(feeRung3)) {
      failures.push(`the fee nag pivoted into a cheaper property search: ${feeRung3.slice(0, 160)}`);
    }

    // ── 5. the COMMISSION ladder rung 1: the 50% tier, on ITS own counter ───
    // The refusal is typed as the COMMISSION refusal and must hear the tier,
    // not the visit fee — the isolation contract, now on a real terminal.
    await turn('50% E MNOGU', 'the commission complaint', /50\s*%/u);
    const rung1 = lastReply();
    if (!/50\s*%/u.test(rung1)) {
      failures.push(`the commission rung did not restate the 50% tier: ${rung1.slice(0, 160)}`);
    }
    if (!/\?\s*$/u.test(rung1)) {
      failures.push(`the commission persuasion is missing its agreement question: ${rung1.slice(0, 160)}`);
    }
    if (/300\s*денари|500\s*денари/u.test(rung1)) {
      failures.push(`the commission complaint was answered with the visit-fee copy: ${rung1.slice(0, 160)}`);
    }

    // ── 6. the COMMISSION rung 2: the published agency rule ─────────────────
    await turn('PROVIZIJATA E PREVISOKA', 'the second commission refusal', /ценовник|правил|политик|деловник/iu);
    const rung2 = lastReply();
    if (!/ценовник|правил|политик|деловник/iu.test(rung2)) {
      failures.push(`the commission rule rung is missing: ${rung2.slice(0, 160)}`);
    }
    // provision.rule.hold's contract forbids EVERY digit: the rule states the
    // policy, and re-quoting a figure would reopen the price debate.
    if (/\d/u.test(rung2)) {
      failures.push(`the commission rule rung carries a figure (its contract forbids all digits): ${rung2.slice(0, 160)}`);
    }
    if (/300\s*денари|500\s*денари/u.test(rung2)) {
      failures.push(`the commission rule rung fell back to the visit fee: ${rung2.slice(0, 160)}`);
    }

    // ── 7. a Cyrillic refusal shape (the прифаќам family) still climbs it ────
    // "НЕ САКАМ ПРОВИЗИЈА" carries no pay verb; before the object arm in
    // detectProvisionResistance it fell through to the visit-fee rungs. It must
    // reach the commission ladder's decision rung and never the fee copy.
    await turn('НЕ САКАМ ПРОВИЗИЈА', 'the Cyrillic commission refusal', /дали да продолжиме по наведените услови или не|50\s*%/iu);
    const rung3 = lastReply();
    if (!/дали да продолжиме по наведените услови или не|50\s*%/iu.test(rung3)) {
      failures.push(`the Cyrillic refusal did not reach the commission ladder: ${rung3.slice(0, 160)}`);
    }
    if (/300\s*денари|500\s*денари/u.test(rung3)) {
      failures.push(`the Cyrillic refusal was answered with the visit-fee copy: ${rung3.slice(0, 160)}`);
    }

    // ── 7b. the [22:03] CAPTURE on a real terminal — the fee challenge under
    // каде. "KAJ SE VIDELO PARI ZA OTVARANJE STAN" is a NAG (it denies the fee
    // and demands its source), and the field session answered it with the
    // landmark rotation — "Тоа се наоѓа во близина на Геолошки завод" + a maps
    // pin for a place the client never asked about. Both halves are asserted
    // here: the turn must climb the fee counter (the ladder's close rung, since
    // the fee was already naged three times) and the reply must carry NO
    // location at all.
    await turn('KAJ SE VIDELO PARI ZA OTVARANJE STAN', 'the fee challenge under каде', /пријатен ден|Убав ден|Благодарам/iu);
    const challengeReply = lastReply();
    if (/во близина на|мин пеш|населбата|Точната адреса|maps\.google|https?:\/\//iu.test(challengeReply)) {
      failures.push(`the fee challenge was answered with a LOCATION: ${challengeReply.slice(0, 160)}`);
    }

    // ── 7b2. THE NOTEBOOK, on the operator's screen ──────────────────────────
    // The pane assertions above prove what the CLIENT was told. They cannot
    // prove what the PIPELINE recorded — and until /state existed the real-
    // terminal harness had no way to read it, so a correct sentence with a
    // wrong counter was invisible. This is the same live session, read through
    // the TUI's own state store (no second implementation).
    await session.typeLine('/state');
    // Wait on the COMPACT row, not the readable header: at 80×24 the readable
    // block scrolls its first rows off, so `[state] state:` is not dependable.
    await session.waitForScreen(
      () => /\[slots\] fee=\d/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the /state notebook' },
    );
    const notebook = (): string => {
      // The COMPACT probe rows (`[slots] …`) are the part that is always on
      // screen, at 80×24 too — the readable `[state]` block above them can
      // scroll off a short pane, and a counter you cannot see is a counter you
      // cannot assert. Two rows, each shorter than the smallest chat pane.
      const pane = session.terminal.paneText('РАЗГОВОР') ?? '';
      const start = pane.lastIndexOf('[slots] state=');
      return (start < 0 ? pane : pane.slice(start)).replace(/\s+/g, ' ');
    };
    // THE WHOLE NOTEBOOK, not the summary: /state also writes every slot —
    // arrays and objects included — to data/session-state.json. The pane rows
    // are for a human; this file is the contract the check can assert in full.
    const dumpPath = path.join(workDir, 'data', 'session-state.json');
    const readDump = (): { state: string; slots: Record<string, unknown> } | undefined => {
      try { return JSON.parse(fs.readFileSync(dumpPath, 'utf8')); } catch { return undefined; }
    };
    // Four: the three ladder rungs (persuade → rule → decision) plus the [22:03]
    // challenge, which is a nag too and closes the ladder (rung 4 = the graceful
    // close served above). Pinned as a NUMBER because that is the whole point of
    // reading the notebook — the copy alone cannot tell 3 from 4.
    if (!/\[slots\] fee=4 /.test(notebook())) {
      failures.push(`the notebook does not show the four visit-fee nags (3 rungs + the challenge): ${notebook().slice(-260)}`);
    }
    if (!/agreed=no/.test(notebook())) {
      failures.push('the notebook says the client AGREED to the fee, but he never did');
    }
    if (!/svc=rent/.test(notebook())) {
      failures.push(`the notebook does not hold the declared service: ${notebook().slice(-260)}`);
    }
    // The dump is the full record: every slot the session holds, arrays included.
    const feeDump = readDump();
    if (!feeDump) {
      failures.push(`/state did not write ${dumpPath}`);
    } else {
      // rung 4 IS the close: the decision was asked and refused, so the ladder
      // queues the chat (the same contract fee-serve-routing pins). The old
      // 'closing' expectation described the state BEFORE the close rung was
      // wired to the queue.
      if (feeDump.state !== 'queued') failures.push(`the dump state is ${feeDump.state}, expected queued after the close rung`);
      if ((feeDump.slots.feeRejections as number | undefined) !== 4) {
        failures.push(`the dump feeRejections is ${String(feeDump.slots.feeRejections)}, expected 4`);
      }
      if (feeDump.slots.viewingFeeAgreed !== undefined) {
        failures.push('the dump records fee consent the client never gave');
      }
      if (feeDump.slots.service !== 'rent') failures.push(`the dump service is ${String(feeDump.slots.service)}`);
      // COMPLETENESS: the summary rows cover six slots; the file must carry more.
      const summaryKeys = ['service', 'feeRejections', 'provisionRejections', 'viewingFeeAgreed', 'anywhere', 'budget'];
      const beyond = Object.keys(feeDump.slots).filter(k => !summaryKeys.includes(k) && feeDump.slots[k] !== undefined);
      if (beyond.length === 0) failures.push('the dump carries nothing beyond the summary rows — not the whole notebook');
      // ARRAYS/OBJECTS: the landmark list must survive serialization.
      if (!Array.isArray(feeDump.slots.nearbyLandmarks) || (feeDump.slots.nearbyLandmarks as unknown[]).length === 0) {
        failures.push('the dump did not serialize the landmark array');
      }
    }

    // ── 7c. the DISCOVERY notebook + the [23:47/23:48] capture, same terminal ─
    // A fresh client (the fee ladder above left its own session queued). The
    // point is the same one the handler test makes — a released area is an
    // ANSWER — but here it is proven on the real screen AND in the notebook:
    // "anywhere: true" after the dismissal, then the budget it named.
    await session.key(' ');                                    // [Space] = new client
    await session.typeLine('Втор-Клиент');
    await turn('SAKAM DA KUPAM KUKJA', 'the house interest', /дел од градот|населба/iu);
    await turn('NEBITNO KADE', 'the area dismissal', /цена|буџет|граница/iu);
    await session.typeLine('/state');
    await session.waitForScreen(
      () => /\[slots\] any=true/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the notebook (any=true)' },
    );
    // The card BODY is the liveness marker, not the header: at 80×24 the
    // "Евидентен број 90" line scrolls off while the price row is still on the
    // pane, and an expectation the pane cannot show times out a healthy turn.
    await turn('VAZNO E DA E DO 80000', 'the budget that matters', /75\.?000|Евидентен број/iu);
    const budgetReply = lastReply();
    if (/Евидентен број 78/u.test(budgetReply)) {
      failures.push(`the over-budget property (EB 78, 185.000) served under an 80.000 budget: ${budgetReply.slice(0, 160)}`);
    }
    await session.typeLine('/state');
    await session.waitForScreen(
      () => /\[slots\] any=true bud=80000/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the notebook (any=true bud=80000)' },
    );
    const discoveryDump = readDump();
    if (!discoveryDump) {
      failures.push('the discovery /state did not write the dump');
    } else {
      if (discoveryDump.slots.anywhere !== true) failures.push('the dump lost the released area (anywhere)');
      if (discoveryDump.slots.budget !== '80000') failures.push(`the dump budget is ${String(discoveryDump.slots.budget)}`);
      if (discoveryDump.slots.house !== true) failures.push('the dump lost the house type');
      // A SECOND array beside the landmarks: presentedIds is what the search
      // bookkeeping reads, and a dump that drops it cannot explain a batch.
      if (!Array.isArray(discoveryDump.slots.presentedIds) || (discoveryDump.slots.presentedIds as unknown[]).length === 0) {
        failures.push('the dump did not serialize the shown-ids array (presentedIds)');
      }
      if (discoveryDump.state !== 'presentation') failures.push(`the dump state is ${discoveryDump.state}`);
    }

    // ── 7d. THE [23:12] PIVOT, in the state the field session was really in ──
    // The client is looking at the batch above (presentation) and objects to
    // the fee. Before the fix this turn re-entered the criteria/present
    // machinery and answered a fee objection with ANOTHER batch of properties —
    // the exact pivot the field transcript shows. Asserted here on the real
    // terminal: the ladder takes the objection (its own counter), the state
    // stays presentation, and NO property card appears in the reply.
    await turn('SKAPO E TOA . ZA SEKOJ STAN PO 300DEN', 'the fee nag in presentation', /денари|евра|провизиј|симболич/iu);
    const presentationNag = lastReply();
    if (/Евидентен број|најпопуларните|најбараните/iu.test(presentationNag)) {
      failures.push(`a fee objection in presentation served PROPERTIES: ${presentationNag.slice(0, 160)}`);
    }
    await session.typeLine('/state');
    await session.waitForScreen(
      () => /\[slots\] fee=1 /.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the notebook (presentation nag)' },
    );
    const presDump = readDump();
    if (!presDump) failures.push('the presentation /state did not write the dump');
    else {
      if (presDump.state !== 'presentation') {
        failures.push(`a fee objection moved the session to ${presDump.state}`);
      }
      if ((presDump.slots.feeRejections as number | undefined) !== 1) {
        failures.push(`the presentation nag did not climb its own counter (fee=${String(presDump.slots.feeRejections)})`);
      }
    }

    // ── 7e. THE SAME PIVOT ON THE 300 SCRIPT, through a FRESH rent client ────
    // 7d proves the veto on a BUY session (500-ден copy). The rent script has
    // its own ladder copy and its own market backfill rule, so the objection is
    // driven again through a brand-new client who just found a rental: the
    // reply must be the rent rung (300), the state must stay presentation, the
    // batch must NOT grow, and no property card may appear. A fresh client also
    // proves the lane does not depend on any state the earlier sessions left.
    await session.key(' ');                                    // [Space] = new client
    await session.typeLine('Трет-Клиент');
    // The discovery-ask pool is SERVE-ROTATED (Math.random in pickVariant), so
    // pin the CONTRACT — "where in the city?" — not the nouns of one variant:
    // "…одредена локација во градот…" carries neither "населба" nor "дел од
    // градот" and read as a missing reply.
    await turn('SAKAM STAN POD KIRIJA', 'the rent search', /населба|дел од градот|локациј|реон|област/iu);
    await turn('NEBITNO KADE', 'the rent area dismissal', /буџет|месечен|кирија/iu);
    // The trailing question is the liveness marker: the intro/card header can
    // scroll off a 10-row pane, her closing question is always the last line.
    // The batch's CARD TEXT is not asserted here: at 80×24 it scrolls off the
    // 10-row pane, and the batch's identity is proven where it cannot scroll —
    // presentedIds in the dump after the objection (below).
    await turn('DO 300', 'the rent budget', /организирам посета|Што мислите/iu);

    await turn('SKAPO E TOA . ZA SEKOJ STAN PO 300DEN', 'the fee nag in a rent presentation', /300\s*денари/u);
    const rentNag = lastReply();
    if (!/300\s*денари/u.test(rentNag)) {
      failures.push(`the rent presentation nag did not serve the 300 sanction: ${rentNag.slice(0, 160)}`);
    }
    if (/500\s*денари/u.test(rentNag)) {
      failures.push(`the rent presentation nag served the BUY fee: ${rentNag.slice(0, 160)}`);
    }
    if (/Евидентен број|најпопуларните|најбараните|најпристапно/iu.test(rentNag)) {
      failures.push(`a fee objection in a rent presentation served PROPERTIES: ${rentNag.slice(0, 160)}`);
    }

    // The notebook rows AND the dump: the counter climbed, the state did not
    // move, and the batch is byte-for-byte the one the client was looking at.
    await session.typeLine('/state');
    await session.waitForScreen(
      () => /\[slots\] fee=1 /.test(session.terminal.paneText('РАЗГОВОР') ?? '')
        && /svc=rent/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the notebook (rent presentation nag)' },
    );
    const rentNotebook = notebook();
    // A presentation batch does NOT arm the funnel anchor (eb stays '-'), and
    // the batch must stay exactly the ONE row the client was looking at: the
    // fee objection must not re-enter the present machinery and append.
    if (!/\[slots\] eb=- ghost=- shown=1/.test(rentNotebook)) {
      failures.push(`the rent notebook lost the anchor or grew the batch: ${rentNotebook.slice(-260)}`);
    }
    const rentDump = readDump();
    if (!rentDump) {
      failures.push('the rent presentation /state did not write the dump');
    } else {
      if (rentDump.state !== 'presentation') {
        failures.push(`a rent fee objection moved the session to ${rentDump.state}`);
      }
      if ((rentDump.slots.feeRejections as number | undefined) !== 1) {
        failures.push(`the rent presentation nag did not climb its own counter (fee=${String(rentDump.slots.feeRejections)})`);
      }
      if (rentDump.slots.service !== 'rent') failures.push(`the rent nag lost the market (service=${String(rentDump.slots.service)})`);
      const batch = rentDump.slots.presentedIds as number[] | undefined;
      if (!Array.isArray(batch) || batch.length !== 1 || batch[0] !== 79) {
        failures.push(`the rent objection MUTATED the batch bookkeeping: ${JSON.stringify(batch)}`);
      }
    }

    // ── 7f. `/state full` — the WHOLE notebook, on the pane, no file ────────
    // The compact rows are a projection (a 10-row pane cannot hold 46 slots).
    // An operator mid-call must not have to open data/session-state.json, so
    // the full view prints every defined slot as its own row: arrays included.
    //
    // WHICH ROW CAN BE ASSERTED: the dump is TALLER than the chat pane by
    // design, and the pane keeps the NEWEST rows — so only the tail of the
    // dump is on screen. Pinning `presentedIds=[79]` here made the check a
    // function of how many slots the chat happened to have: the notebook grew
    // one slot and that row scrolled off, silently stopping the check. The
    // shown-ids array is asserted where it cannot scroll (the dump record, above);
    // the PANE assertion is the row that is adjacent to the dump pointer by
    // construction — the alphabetically LAST defined slot — so it stays true
    // however many slots accumulate.
    await session.typeLine('/state full');
    await session.waitForScreen(
      () => /\[slots\] dump=/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the full notebook (/state full)' },
    );
    // Read the record THIS command wrote (every /state rewrites it) and ask the
    // VIEW for its own row order, so the expected tail key can never drift.
    const fullDump = readDump();
    const lastSlotKey = fullDump
      ? sessionStateFullOrder(fullDump.slots as unknown as ChatSession['slots']).at(-1)
      : undefined;
    // A SETTLED frame (the dump is appended as one system message; a read caught
    // mid-repaint is half a block — AGENTS §3). The tail row must be on the pane
    // before anything is asserted about it.
    if (lastSlotKey) {
      await session.waitForScreen(
        () => (session.terminal.paneText('РАЗГОВОР') ?? '').includes(`[slots] ${lastSlotKey}=`),
        { timeoutMs: 15_000, label: `the last full-notebook row (${lastSlotKey})` },
      );
    }
    const fullPane = session.terminal.paneText('РАЗГОВОР') ?? '';
    if (!lastSlotKey) {
      failures.push('/state full had no defined slot to read back (the dump record is empty)');
    } else if (!new RegExp(`\\[slots\\] ${lastSlotKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=`).test(fullPane)) {
      failures.push(`/state full did not print the last defined slot (${lastSlotKey}) on the pane: ${fullPane.slice(-260)}`);
    }
    // A projection shows a handful of rows; the full view must be visibly more.
    if ((fullPane.match(/\[slots\] /g) ?? []).length < 5) {
      failures.push(`/state full printed a projection, not the notebook: ${fullPane.slice(-260)}`);
    }
    if (!/\[slots\] dump=/.test(fullPane)) {
      failures.push('/state full did not keep the dump row (the read must still say where the record is)');
    }

    // ── 7g. `/state <chatId>` — another client's notebook, by name ──────────
    // The active lead is client-3; client-1 is the one the fee ladder left
    // queued. Reading it by id proves the operator can diagnose a chat that is
    // NOT on screen (the stale-snapshot misread) without switching clients.
    await session.typeLine('/state client-1');
    await session.waitForScreen(
      () => {
        const p = session.terminal.paneText('РАЗГОВОР') ?? '';
        return /\[slots\] fee=4 /.test(p) && /state=queued/.test(p);
      },
      { timeoutMs: 15_000, label: 'the notebook of client-1 (/state client-1)' },
    );
    const otherClientPane = session.terminal.paneText('РАЗГОВОР') ?? '';
    if (!/\[slots\] fee=4 /.test(otherClientPane) || !/state=queued/.test(otherClientPane)) {
      failures.push(`/state client-1 did not read the other client's session: ${otherClientPane.slice(-260)}`);
    }

    // ── 7h. THE [00:05]–[00:08] ANCHOR BURST on the real screen ─────────────
    // A fourth, fresh BUY client; EB 88 is in the fixture (Аеродром, 68 м²,
    // 133.000 евра — the row from the transcript). Four obligations, asserted
    // where the operator sees them:
    //   • the choice arms the flat and shows the FEE, never contact collection;
    //   • the WHICH-flat question names EB + neighbourhood + price and asks
    //     whether the choice stands — it used to repeat the fee;
    //   • the insult is the STRIKE (warning + ✗1 on the client row), never fee
    //     persuasion;
    //   • the fee objection climbs the ladder and never answers with the flat's
    //     price (133.000).
    await session.key(' ');                                    // [Space] = new client
    await session.typeLine('Анкор-Клиент');
    // THE ANCHOR'S CHAT ID, captured while it is the active lead. A bare
    // `/state` reads the ACTIVE chat — and an owner notice landing mid-burst
    // moves focus to the owner thread (the [20:xx load] run typed `/state`
    // there and read the OWNER's `fee=0` as the anchor's). The leads pane
    // prints `client-N` under the client's name; that id addresses this chat
    // for the rest of the burst, focused or not (step 7g uses the same form).
    const anchorChatId = (): string | undefined => {
      const rows = (session.terminal.paneText('КЛИЕНТИ') ?? '').split('\n');
      const at = rows.findIndex(r => r.includes('Анкор-Клиент'));
      if (at < 0) return undefined;
      const near = [rows[at], ...rows.slice(at + 1, at + 4), ...rows.slice(Math.max(0, at - 3), at).reverse()];
      for (const r of near) {
        const m = r.match(/\b(client-\d+)\b/u);
        if (m) return m[1];
      }
      return undefined;
    };
    let anchorId: string | undefined;
    try {
      await session.waitForScreen(() => (anchorId = anchorChatId()) !== undefined,
        { timeoutMs: 15_000, label: 'the anchor chat id in the leads pane' });
    } catch { /* asserted below */ }
    if (!anchorId) failures.push('the anchor client never showed its chat id in the leads pane');
    await turn('ZA EB 88', 'the EB 88 card', /Евидентен број\s*88/iu);
    await turn('E OVOJ MOZE', 'the choice', /500\s*денари/u);
    const choiceReply = lastReply();
    if (/Вашето име|телефонски број|број за контакт/iu.test(choiceReply)) {
      failures.push(`the choice jumped to contact collection before the fee gate: ${choiceReply.slice(0, 160)}`);
    }
    await turn('ZA KOJ STAN STANUVA ZBOR ?', 'the which-flat question', /Аеродром/iu);
    const anchorReply = lastReply();
    if (!/88/u.test(anchorReply) || !/133\.000/u.test(anchorReply)) {
      failures.push(`the which-flat answer lost the anchor: ${anchorReply.slice(0, 160)}`);
    }
    if (/500\s*денари|10\s*евра/iu.test(anchorReply)) {
      failures.push(`the which-flat question was answered with the FEE again: ${anchorReply.slice(0, 160)}`);
    }
    if (!/\?\s*$/u.test(anchorReply)) {
      failures.push(`the which-flat answer does not ask whether the choice stands: ${anchorReply.slice(0, 160)}`);
    }
    await turn('MA KAKVI 500 DEN , DALI SI TI NORMALNA', 'the insult', /професионал/iu);
    const insultReply = lastReply();
    if (/500\s*денари|10\s*евра|провизиј/iu.test(insultReply)) {
      failures.push(`the insult was answered with FEE persuasion: ${insultReply.slice(0, 160)}`);
    }
    const leadsPane = session.terminal.paneText('КЛИЕНТИ') ?? '';
    if (!/Анкор-Клиент/.test(leadsPane) || !/✗1/.test(leadsPane)) {
      failures.push(`the insult did not record a strike on the client row: ${leadsPane.replace(/\s+/g, ' ').slice(0, 160)} || ROWS: ${JSON.stringify(session.terminal.rowsText().slice(0, 12))} || SCROLL ${String(boxesScroll())}`);
    }
    await turn('KOJA SIMBOLICNA CENA . 500DEN SE PARI', 'the fee objection', /500\s*денари/u);
    const anchorFeeReply = lastReply();
    if (/133\.000|133000/u.test(anchorFeeReply)) {
      failures.push(`the fee objection was answered with the FLAT's price: ${anchorFeeReply.slice(0, 160)}`);
    }
    // End on the notebook: the final-screen invariant expects the newest thing
    // on the pane to be the /state dump row. By ID — see anchorChatId: the
    // ACTIVE chat is not guaranteed to still be this client's.
    await session.typeLine(`/state ${anchorId ?? 'client-0'}`);
    await session.waitForScreen(
      () => /\[slots\] eb=88/.test(session.terminal.paneText('РАЗГОВОР') ?? '')
        && /\[slots\] fee=1 /.test(session.terminal.paneText('РАЗГОВОР') ?? '')
        && /\[slots\] dump=/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the notebook (anchor burst)' },
    );
    const anchorNotebook = notebook();
    if (!/\[slots\] eb=88/.test(anchorNotebook)) {
      failures.push(`the anchor burst lost the armed flat in the notebook: ${anchorNotebook.slice(-260)}`);
    }
    if (!/fee=1 /.test(anchorNotebook)) {
      failures.push(`the fee objection did not climb the visit-fee counter: ${anchorNotebook.slice(-260)}`);
    }

    // ── 7i. the [09:21]–[09:22] exchange: one hello, "недвижност" only ─────
    // A fifth, fresh client. Two owner rules from the transcript:
    //   • ZDRAVO → the opening greeting speaks of "недвижност", never "имот"
    //     ("имот" is land/a plot in the agency's vocabulary);
    //   • MI TREBA LOKAL → the business-space intro answers WITH THE BODY ONLY:
    //     she already greeted in the previous message, so a second "Добар ден!"
    //     reads like a new conversation.
    await session.key(' ');                                    // [Space] = new client
    await session.typeLine('Јазик-Клиент');
    await turn('ZDRAVO', 'the opening greeting', /куп|изнајм|недвижност/iu);
    const openingReply = lastReply();
    if (/(?:^|[^\p{L}])имот(?:от|ите|и)?(?:[^\p{L}]|$)/iu.test(openingReply)) {
      failures.push(`the opening greeting still says "имот": ${openingReply.slice(0, 160)}`);
    }
    await turn('MI TREBA LOKAL', 'the business-space request', /деловен простор/iu);
    const businessReply = lastReply();
    const businessBody = businessReply.replace(/^.*?ЛИНА[^:]*:\s*/u, '');
    if (/^(?:Здраво|Добар\s+ден|Добредојдовте|Добродојдовте|Повелете)/iu.test(businessBody)) {
      failures.push(`the second message greeted AGAIN instead of continuing the conversation: ${businessReply.slice(0, 160)}`);
    }
    if (/(?:^|[^\p{L}])имот(?:от|ите|и)?(?:[^\p{L}]|$)/iu.test(businessReply)) {
      failures.push(`the business-space intro still says "имот": ${businessReply.slice(0, 160)}`);
    }
    // End on the notebook: section 8 expects the newest chat row to be a dump.
    await session.typeLine('/state');
    await session.waitForScreen(
      () => /\[slots\] dump=/.test(session.terminal.paneText('РАЗГОВОР') ?? ''),
      { timeoutMs: 15_000, label: 'the notebook (language rules)' },
    );

    // ── 7j. THE OWNER PANE SCROLLS IN [F3] MODE (the operator's question) ────
    // The owner panel carries the visit ping-pong — the terms that actually
    // reach the owner — and it was UNREADABLE: PgUp/PgDn drove the chat pane
    // only, and renderOwner pinned the box to its last line on every render, so
    // an operator could never re-read what was relayed. This section fills the
    // pane past its 6 content rows with REAL owner asks, then presses the keys
    // through the real tty and asserts on Terminal state: the owner pane moves
    // in [F3] mode and the chat stays put, and the reverse in client mode.
    await session.key(' ');                                    // [Space] = new client
    await session.typeLine('Сопственик-Клиент');
    const ownerPane = (): string => session.terminal.paneText('СОПСТВЕНИК') ?? '';
    const chatPane = (): string => session.terminal.paneText('РАЗГОВОР') ?? '';
    // A client turn whose PROOF is a CHANGE in the owner pane: each new term
    // re-pings the owner, so waiting on "the pane changed" (not on a phrase the
    // pane may already carry) is what makes this section deterministic.
    const ownerTurn = async (text: string, label: string): Promise<void> => {
      await session.waitQuiet(350);
      const before = ownerPane();
      await session.typeLine(text);
      await session.waitForScreen(() => ownerPane() !== before, { timeoutMs: 25_000, label });
      await session.waitQuiet(350);
    };
    // `turn()` — not a plain text match — because these panes ALREADY carry
    // earlier 500-денари copy from the anchor burst: a predicate that only asks
    // "is this text somewhere on screen" returns instantly and the next message
    // is typed while the previous reply is still in flight, so the app coalesces
    // the burst (production behaviour) and the visit step never happens.
    await turn('ZAINTERESIRAN SUM ZA EVIDENTEN BROJ 88', 'the EB 88 card (owner-scroll client)', /Евидентен број\s*88/iu);
    await turn('DALI E SEUSTE DOSTAPEN ?', 'the availability question', /достап|слобод|цена|сопственик|евиденциј/iu);
    await turn('E OVOJ MOZE', 'the choice arms the fee', /500\s*денари/u);
    // The exact tested agreement token — 'DA SOGLASUVAM' without the comma is
    // NOT read as fee agreement and the funnel stalls at the fee gate.
    await turn('DA, SE SOGLASUVAM', 'the fee agreement → the contact ask', /име|телефон|контакт/iu);
    await turn('ZORAN 078/914 196', 'the contact → the term ask', /термин|посета|часот/iu);
    // A WEEKDAY term, because a Saturday/Sunday proposal is answered with the
    // agency's working-hours protocol and never reaches the owner (the owner's
    // standing rule, pinned in tests/owner-counter-and-working-hours.test.ts).
    // The owner-check ACK this step waits on is the working-day path.
    await turn('VO VTORNIK VO 12:00', 'the first term → the owner is asked', /известам|потврдам/u);
    // The owner pane must hold the ASK, not its placeholder text.
    await session.waitForScreen(
      () => /сака посета|Клиентот/u.test(ownerPane()),
      { timeoutMs: 20_000, label: 'the first owner ask on the owner pane' },
    );
    await session.waitQuiet(350);
    // Three terms in total: the first ask is the long availability intro, the
    // next two are follow-up asks — together they overflow the 8-row owner box
    // (6 content rows), so PgUp has somewhere to go.
    await ownerTurn('VO CETVRTOK VO 16:00', 'the second term → a second owner ask');
    await ownerTurn('VO PETOK VO 11:00', 'the third term → a third owner ask');
    if (!ownerPane().trim()) {
      failures.push('the owner pane stayed empty — the visit flow never reached the owner, so the scroll check could not run');
    }
    // OVERFLOW PROOF: the owner box is 8 rows (6 content rows). If the FIRST ask
    // (the long availability intro) is no longer on the pane while the newest
    // one is, the content is taller than the viewport — otherwise PgUp would be
    // a legitimate no-op and the assertions below would prove nothing.
    const ownerFull = ownerPane();
    if (!/Клиентот/u.test(ownerFull)) {
      failures.push(`the owner pane does not show the newest ask: ${ownerFull.replace(/\s+/g, ' ').slice(0, 160)}`);
    }
    if (/Ве контактирам во врска со пројавен интерес/u.test(ownerFull)) {
      failures.push('the owner pane still fits on one screen — the scroll assertions would be vacuous');
    }

    // [F3] = write as the owner; the status bar says so (read from Terminal rows).
    await session.key(KEY_F3);
    await session.waitForScreen(
      () => session.terminal.rowsText().some(r => /СОПСТВЕНИК режим/u.test(r)),
      { timeoutMs: 10_000, label: 'the [F3] owner-mode badge' },
    );
    await session.waitQuiet(300);
    const ownerAtBottom = ownerPane();
    const chatBeforeOwnerScroll = chatPane();
    await session.key(KEY_PAGEUP);
    await session.waitQuiet(350);
    if (ownerPane() === ownerAtBottom) {
      failures.push('PgUp in [F3] owner mode did NOT move the owner pane');
    }
    if (chatPane() !== chatBeforeOwnerScroll) {
      failures.push('PgUp in [F3] owner mode moved the CHAT pane');
    }
    // PgDn until the pane is back at its newest line (the follow flag re-arms
    // itself at the bottom — a fixed count could stop short on a taller pane).
    for (let i = 0; i < 6 && ownerPane() !== ownerAtBottom; i++) {
      await session.key(KEY_PAGEDOWN);
      await session.waitQuiet(120);
    }
    if (!/Клиентот/u.test(ownerPane())) {
      failures.push(`PgDn did not return the owner pane to its newest line: ${ownerPane().replace(/\s+/g, ' ').slice(-120)}`);
    }

    // Back to CLIENT mode: the same keys must drive the CHAT pane and leave the
    // owner pane exactly where it is.
    await session.key(KEY_F3);
    await session.waitForScreen(
      () => !session.terminal.rowsText().some(r => /СОПСТВЕНИК режим/u.test(r)),
      { timeoutMs: 10_000, label: 'the [F3] owner mode badge cleared' },
    );
    await session.waitQuiet(300);
    const ownerBeforeClientScroll = ownerPane();
    const chatBeforeClientScroll = chatPane();
    await session.key(KEY_PAGEUP);
    await session.waitQuiet(350);
    if (chatPane() === chatBeforeClientScroll) {
      failures.push('PgUp in CLIENT mode did NOT move the chat pane');
    }
    if (ownerPane() !== ownerBeforeClientScroll) {
      failures.push('PgUp in CLIENT mode moved the OWNER pane');
    }
    // Both panes end at the bottom, so section 8's frame invariants (the newest
    // line at the bottom of the chat) still describe this screen.
    for (let i = 0; i < 12; i++) {
      await session.key(KEY_PAGEDOWN);
      await session.waitQuiet(60);
    }
    await session.typeLine('/state');
    await session.waitForScreen(
      () => /\[slots\] dump=/.test(chatPane()),
      { timeoutMs: 15_000, label: 'the notebook (owner scroll)' },
    );
    notes.push(`owner pane scroll: ${ownerPane().split('\n').filter(l => l.trim()).length} visible rows after PgUp/PgDn`);

    // Let the last frame settle: the send delay + one ticker pass.
    await new Promise(r => setTimeout(r, 800));

    // ── 8. the screen invariants ─────────────────────────────────────────────
    screen = session.screen();
    const term = session.terminal;
    const funnelScrolls = term.scrolls - bootScrolls;
    if (funnelScrolls > 0) {
      failures.push(`the physical terminal SCROLLED ${funnelScrolls}× during the funnel — blessed's cell-diff model is desynced from that point on`);
    }
    if (term.overflowCup) failures.push('blessed addressed a cursor position outside the real terminal');

    const screenRows = term.rowsText();
    for (const label of ['ПОРАКА', 'РАЗГОВОР', 'СОПСТВЕНИК']) {
      const n = screenRows.filter(r => r.includes(`┌─ ${label}`)).length;
      if (n !== 1) failures.push(`after the funnel the pane label "${label}" appears ${n}×`);
    }
    screenRows.forEach((r, i) => {
      const trimmed = r.trim();
      if (trimmed && !/^[│┌└ ]/.test(trimmed) && /[└┐]/.test(trimmed.slice(1, -1))) {
        failures.push(`stray box corner mid-content at row ${i}: ${trimmed.slice(0, 70)}`);
      }
    });

    // The chat pane must carry the exchange (the newest reply is what the
    // operator is looking at, so the pane must have followed the content); the
    // owner pane must never hold chat replies.
    const chat = term.paneText('РАЗГОВОР') ?? '';
    panes['РАЗГОВОР'] = chat;
    panes['СОПСТВЕНИК'] = term.paneText('СОПСТВЕНИК') ?? '';
    // The newest reply must be the one at the BOTTOM of the pane: the box has to
    // follow the content, or the operator reads a stale frame while Lina talks.
    // Case-insensitive: the pool carries both "Ви посакувам пријатен ден!" and
    // "Ви посакувам убав ден!", and the farewell word is lower-case in the copy.
    // The newest reply must still be the one the box shows: comparing with the
    // text captured right after the last turn proves the pane did not scroll
    // away from it — and works at any size, unlike matching a phrase that a
    // 10-row pane may have scrolled off.
    // The box must follow the content to the BOTTOM: after /state, the newest
    // thing on the pane is the notebook, so its last row must be the last
    // non-empty row. (The card's own presence at the bottom was already proven
    // by the turn's `expect` at the moment it was served; on a 10-row pane any
    // text printed after it necessarily pushes part of it up.)
    const lastVisible = (term.paneText('РАЗГОВОР') ?? '').split('\n')
      .map(l => l.trim()).filter(Boolean).pop() ?? '';
    if (!/^\[slots\] dump=/.test(lastVisible)) {
      failures.push(`the chat pane is not showing the newest content at the bottom: ${lastVisible.slice(0, 80)}`);
    }
    // The owner pane legitimately shows Lina's OWNER asks as `[hh:mm] ЛИНА: …`
    // (no source tag). A CHAT reply is the one that carries a source tag
    // (`ЛИНА [без LLM]:`, `ЛИНА [deterministic:fast]:`), so that tag — not the
    // bare name — is what would prove the client's conversation leaked in.
    if (/ЛИНА\s*\[/u.test(panes['СОПСТВЕНИК'])) failures.push('the owner pane carries chat replies');
    if (chat.length === 0) failures.push('the chat pane is empty after a full funnel');

    // The LAST reply must be fully on screen — the wrap must not push its tail
    // out of the pane (this is the "we only see half of her message" report).
    const tail = chat.trimEnd().split('\n').slice(-1)[0] ?? '';
    notes.push(`final chat pane line: ${tail.trim().slice(0, 80)}`);

    // ── 8b. A NEW CHAT AFTER A FINISHED CONVERSATION ────────────────────────
    // The operator's report was "it froze — I cannot start a new chat", and the
    // app was usually ALIVE: [F1]/[Space] was a dead key whenever the mode was
    // not `chat` (a menu left open, a name prompt he changed his mind about), and
    // the only way out was Escape. The funnel's own new-client rounds all press
    // Space on a FRESH app; this one presses the key the help advertises at the
    // END of a real conversation, which is when a new client is what the operator
    // wants. Placed after the frame invariants on purpose: the round adds a
    // second lead, whose pane is empty by design.
    // The naming prompt REPLACES the input box's label, so it is asserted on the
    // screen rows: `paneText('ПОРАКА')` locates a pane by its own label, and the
    // label is exactly what changes.
    await session.key(KEY_F1);
    try {
      await session.waitForScreen(t => t.rowsText().some(r => r.includes('НОВ КЛИЕНТ')),
        { timeoutMs: 10_000, label: 'the new-client naming prompt' });
    } catch {
      failures.push('[F1] did not open the naming prompt');
    }
    await session.typeLine('Втор-Клиент');
    try {
      await session.waitForPaneText('РАЗГОВОР', 'Втор-Клиент', {
        timeoutMs: 10_000, label: 'the second chat',
      });
    } catch {
      failures.push(`[F1] + a name did not open a second chat: ${JSON.stringify((session.terminal.paneText('РАЗГОВОР') ?? '').slice(-200))}`
        + `\n--- screen ---\n${session.terminal.rowsText().map(r => r.replace(/\s+$/, '')).join('\n')}`);
    }
    notes.push('a new client started at the end of the conversation (F1 + a name)');

    // ── 9. the clean quit: Ctrl-Q exits with the child's own status ───────────
    // Everything read so far is settled; note where the session ends so the raw
    // dump holds the LIVE frames (blessed clears the screen on its way out, so
    // a dump taken after the quit would replay as an empty terminal).
    preCloseChunks = session.raw.length;
    const code = await session.close();
    if (code !== 0) failures.push(`the TUI did not exit cleanly on Ctrl-Q (exit code ${code})`);
  } catch (e) {
    failures.push(`pty funnel error: ${(e as Error).message}`);
    session.kill();
  } finally {
    if (opts.rawDumpPath) {
      const upto = preCloseChunks > 0 ? preCloseChunks : session.raw.length;
      try { fs.writeFileSync(opts.rawDumpPath, session.raw.slice(0, upto).join('')); } catch { /* diagnostic only */ }
    }
    await feed.close();
    if (!opts.keepWorkDir && !opts.workDir) {
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }

  return { failures, notes, screen: screen || session.screen(), panes };
}
