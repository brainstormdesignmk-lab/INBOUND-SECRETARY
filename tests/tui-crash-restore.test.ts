// A TUI THAT DIES MUST HAND THE TERMINAL BACK.
//
// The operator's report was two sentences that look like one bug: "it froze" and
// "I cannot start a new chat". blessed runs the app in RAW MODE on the ALTERNATE
// screen; a clean quit calls `screen.destroy()` and restores the tty, but a
// crash — an uncaught exception, or an unhandled rejection (Node 18 exits on
// those by default) — leaves the process while the tty is still raw and the alt
// screen is still up. The operator keeps looking at the last painted frame, and
// every keystroke goes into a tty nobody is reading: no new client, no chat, no
// Ctrl-Q. Only `reset` (or closing the terminal) gets the shell back.
//
// This test drives the SHIPPED entry point under a REAL pty (the same harness the
// funnel uses), injects each fault, and asserts what the terminal is left in —
// not what the code believes it wrote. `TUI_FAULT` is a check-only switch: no
// product path reads it, it exists so the crash path is verified instead of
// assumed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PtySession } from '../src/tui/pty';

// WALK UP, NEVER ASSUME: this file runs from `tests/` under tsx and from
// `dist-test/tests/` under the compiled runner (`npm run test:c`), where
// `path.resolve(__dirname, '..')` is one directory too shallow and the tsx
// binary is not found (spawn exits 127). The root is the directory that holds
// both package.json and the shipped entry point.
const PROJECT_ROOT = (() => {
  let dir = __dirname;
  for (;;) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'src', 'tui', 'run.ts'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
})();

function bootWorkDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lina-crash-'));
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  return dir;
}

async function runFault(fault: 'uncaught' | 'rejection'): Promise<{ session: PtySession; logPath: string }> {
  const tsx = path.join(PROJECT_ROOT, 'node_modules', '.bin', 'tsx');
  const app = path.join(PROJECT_ROOT, 'src', 'tui', 'run.ts');
  const workDir = bootWorkDir();
  const stderrLog = path.join(workDir, 'pty-stderr.log');
  const session = PtySession.start({
    command: `${tsx} ${app} 2>${stderrLog}`,
    cwd: workDir,
    cols: 100,
    rows: 40,
    env: {
      ...process.env,
      // The TUI refuses to boot without a brain; a dummy key satisfies the boot
      // check and is never used — the fault fires before any client message.
      GROQ_API_KEY: 'crash-check-not-a-real-key',
      LLM_PROVIDER: 'groq',
      TUI_LEARN: '0',
      TUI_FAULT: fault,
    },
  });
  // The alt screen is up as soon as blessed paints; wait for it to be really in
  // use before the fault fires, or the test would pass on a boot that never
  // reached the screen model.
  await session.waitForScreen(t => t.altScreen, { timeoutMs: 60_000, label: 'the alt screen' });
  // …then wait for the process to go (the injected fault fires ~1.5 s after boot).
  const deadline = Date.now() + 30_000;
  while (session.running && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
  assert.equal(session.running, false, 'the fault must end the process');
  await session.waitQuiet(200, 5000);
  return { session, logPath: path.join(workDir, 'data', 'tui.log') };
}

for (const fault of ['uncaught', 'rejection'] as const) {
  test(`a ${fault === 'uncaught' ? 'crash' : 'rejected promise'} leaves the terminal usable again`, { timeout: 120_000 }, async () => {
    const { session, logPath } = await runFault(fault);
    // THE TWO THINGS THE SHELL NEEDS BACK: the alternate screen (so the operator's
    // own screen and scrollback return) and the cursor (a hidden cursor looks
    // exactly like a hung app). Raw mode cannot be asserted from outside the
    // child, but leaving the alt screen is impossible while raw-mode rendering
    // is still driving it — blessed writes that sequence only on teardown.
    assert.equal(session.terminal.altScreen, false,
      `the crash left the ALTERNATE SCREEN up — the operator's shell is gone\n${session.screen()}`);
    assert.equal(session.terminal.cursorShown, true,
      `the crash left the CURSOR HIDDEN — looks like a frozen app\n${session.screen()}`);
    // A crash is a failure, not a quit: a green exit code would tell pm2/systemd
    // the run was fine.
    assert.notEqual(session.exitCode, 0, 'a crash must not exit 0');
    // And it leaves a note: the fatal line is on the terminal the operator is
    // looking at, and the STACK is in data/tui.log — the app redirects console.*
    // there on purpose (raw bytes on the blessed screen corrupt the frame), so a
    // crash that only wrote to stderr would be a crash nobody can diagnose.
    assert.match(session.screen(), /терминалот е вратен/u,
      `the operator was not told what happened\n${session.screen()}`);
    const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    assert.match(log, /TUI_FAULT=|check-only fault injection/u,
      `the stack was not kept for diagnosis: ${log.slice(-400)}`);
  });
}
