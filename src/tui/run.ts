import '../compat/node16';

import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from '../config';
import { bootChecks, checkFeed, printChecks } from '../boot_check';
import { OfflineMapStore } from '../geo/offlineMap';
import { TuiApp } from './app';

// The LLM clients log every backend failure via console.error — Gemini 429
// bodies are multi-line JSON dumps. On the blessed screen those raw bytes land
// at the cursor (the input box) and corrupt the rendering — the "letters
// vanish in chat mode" bug. All console output goes to a log file instead.
function redirectConsole(): void {
  const logPath = path.join(process.cwd(), 'data', 'tui.log');
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const log = fs.createWriteStream(logPath, { flags: 'a' });
  const tee = (tag: string) => (...args: unknown[]) => {
    log.write(`[${new Date().toISOString()}] ${tag} ` +
      args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + '\n');
  };
  console.log = tee('log');
  console.warn = tee('warn');
  console.error = tee('error');
  console.log('[tui] starting… (console redirected to data/tui.log)');
}

/** HAND THE TERMINAL BACK WHEN THE PROCESS DIES (the operator's "frozen, and I
 *  cannot start a new chat" report). blessed puts the tty into raw mode on the
 *  ALTERNATE screen and leaves it there: a clean `quit()` calls
 *  `screen.destroy()` and restores it, but a CRASH — an uncaught exception or an
 *  unhandled rejection (Node 18 exits on those by default) — walks straight out
 *  of the process. The operator is then looking at the last painted frame, in a
 *  raw tty nothing reads: every keystroke goes nowhere, no chat can be started,
 *  and only `reset` gets the shell back. That is not a rendering bug; it is a
 *  process that died without leaving a note.
 *
 *  Everything here is written with plain `process.stdout` (never the console
 *  shim, never blessed) because at this point the screen model may itself be the
 *  thing that failed. Order matters: reset attributes, show the cursor, leave the
 *  alternate screen (which restores the shell's own screen), then drop raw mode.
 *  Pinned in `tests/tui-crash-restore.test.ts` (a real pty, a real crash). */
export function restoreTerminal(): void {
  // WRITTEN SYNCHRONOUSLY (`fs.writeSync(1, …)`), not through the stream: on a
  // pipe or a pty, `process.stdout.write` is ASYNCHRONOUS, and the `process.exit`
  // two lines later discards whatever has not been flushed yet — the crash
  // handler would print its goodbye into a buffer and die, leaving the alt screen
  // up exactly as before (measured: the pty check saw no message and no restore).
  try { fs.writeSync(1, '\x1b[0m\x1b[?25h\x1b[?1049l\x1b[?47l'); } catch { /* the tty may be gone */ }
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.pause();
  } catch { /* not a tty (a pipe or a closed stdin) */ }
}

/** A check-only fault switch: `TUI_FAULT=uncaught|rejection|exit` makes the app
 *  die on purpose after boot, so the crash path above is tested on a real
 *  terminal instead of being taken on faith. It is NOT a behaviour knob — no
 *  code path reads it except the one that throws. */
function injectFaultWhenAsked(): void {
  const fault = process.env.TUI_FAULT;
  if (fault !== 'uncaught' && fault !== 'rejection') return;
  setTimeout(() => {
    if (fault === 'uncaught') throw new Error('TUI_FAULT=uncaught (check-only fault injection)');
    void Promise.reject(new Error('TUI_FAULT=rejection (check-only fault injection)'));
  }, 1500);
}

/** The kind of death, for the `exit` hook below. Set ONLY by the crash path, so
 *  a clean quit never prints a crash notice. */
let fatalKind: string | null = null;

/**
 * The last words before the process goes.
 *
 * TWO ORDERINGS MATTER HERE, both measured on a real pty:
 *   • the FAREWELL IS PRINTED FROM THE `exit` HOOK, not from the handler.
 *     blessed registers its own exit hook at boot (destroy the screen, leave the
 *     alternate screen, clear it); Node runs exit listeners in registration
 *     order, so ours runs AFTER that teardown and lands on the operator's own
 *     screen. Printed from the crash handler instead, the line was written first
 *     and then WIPED by blessed's `\x1b[H\x1b[2J` — a crash that restored the
 *     tty and still told the operator nothing.
 *   • the WRITE IS SYNCHRONOUS (`fs.writeSync(1, …)`) because stdout on a pty is
 *     a stream: `process.stdout.write` followed by `process.exit` can discard
 *     the bytes, leaving the alt screen up as if nothing had been handled.
 */
function dieWith(err: unknown, kind: string): never {
  const message = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  // console.* is redirected into data/tui.log by redirectConsole(), so the full
  // stack is kept where every other failure of this app is kept.
  console.error(`[tui] ${kind}:`, message);
  fatalKind = kind;
  process.exit(1);
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.groqApiKey && !cfg.geminiApiKey) {
    console.error('[tui] no LLM key in .env (GROQ_API_KEY / GEMINI_API_KEY) — the TUI needs a real brain.');
    process.exit(2);
  }
  redirectConsole();
  // Boot self-check — every dependency failure must be LOUD here, not
  // discovered weeks later as a silent [без LLM] / wrong-landmark symptom.
  // The pin/location half of the feed check needs the map: drift must be loud at
  // boot, not discovered when a client is told about a mall 3 km away.
  const map = new OfflineMapStore(cfg.skopjePoisDb);
  const checks = [...bootChecks(cfg), ...(await checkFeed(cfg.propertyDataUrl, map))];
  printChecks(checks);
  if (!checks.find(c => c.name === 'llm')?.ok) {
    console.error('[tui] no LLM key in .env (GROQ_API_KEY / GEMINI_API_KEY) — the TUI needs a real brain.');
    process.exit(2);
  }
  const app = new TuiApp(cfg);
  // Field diagnostics: TUI_RAW_LOG=1 tees every byte blessed emits to
  // data/tui-raw.log — the exact stream the broker mangles — for offline
  // replay through scripts/tui-frame-check.ts's terminal emulator.
  if (process.env.TUI_RAW_LOG) {
    const raw = fs.createWriteStream(path.join(process.cwd(), 'data', 'tui-raw.log'), { flags: 'a' });
    const out: any = (app as any).box.screen.program.output;
    const origWrite = out.write.bind(out);
    out.write = (data: any, cb?: any) => {
      raw.write(typeof data === 'string' ? data : Buffer.from(data));
      return origWrite(data, cb);
    };
    raw.write(`\n=== session ${new Date().toISOString()} cols=${out.columns} rows=${out.rows} ===\n`);
  }
  // INSTALLED BEFORE START: blessed's own startup is a place a crash can happen,
  // and a handler registered after `app.start()` leaves that window bare.
  process.on('uncaughtException', (e) => dieWith(e, 'пад (uncaughtException)'));
  process.on('unhandledRejection', (e) => dieWith(e, 'необработен одговор (unhandledRejection)'));
  // AFTER blessed's teardown (see dieWith): give the terminal back and leave one
  // line the operator can act on. A clean quit sets no `fatalKind` and prints
  // nothing.
  process.on('exit', () => {
    restoreTerminal();
    if (!fatalKind) return;
    try { fs.writeSync(1, `\n[tui] ${fatalKind} — терминалот е вратен, деталите се во data/tui.log\n`); } catch { /* the tty may be gone */ }
  });
  // A signal is not a crash, but it ends the process just the same, and bash/pm2
  // closing the app must not leave a raw tty behind either.
  for (const sig of ['SIGTERM', 'SIGHUP'] as const) {
    process.on(sig, () => { console.error(`[tui] ${sig} — closing`); process.exit(0); });
  }

  app.start();
  injectFaultWhenAsked();
}

main().catch(e => dieWith(e, 'стартот не помина (fatal)'));
