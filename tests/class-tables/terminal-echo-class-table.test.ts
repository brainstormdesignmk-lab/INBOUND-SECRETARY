/**
 * CLASS N — TERMINAL ECHO AFTER INACTIVITY (operator brief 2026-12-22).
 *
 * A web terminal reflects part of the painted frame back into the pty. The
 * old TUI answered with the warning «⚠ терминалото врати дел од екранот — не
 * е испратено.» and the operator's last message was not re-sent. The contract
 * now: every generated echo row (data/lexicon-terminal-echo-typos.json):
 *   - is recognised as screen echo and never sent to the client;
 *   - clears the buffer and silently re-sends the last real client message;
 *   - never produces a warning line;
 *   - is rate-limited (a second echo inside the cooldown is ignored);
 *   - a genuine message is always `send`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadTypoFile, tableRows, detectScriptOf } from '../class-table-harness';
import { parseTerminalEchoClass } from '../../src/llm/v1Classes';
import { looksLikeScreenEcho } from '../../src/llm/deterministic';
import {
  EchoRecovery, handleEchoSubmission, isEchoGlyph, stripEchoGlyphs,
} from '../../src/tui/terminalEcho';

const rows = tableRows(loadTypoFile('terminal-echo'));
const WARNING_RE = /не е испратено|врати дел од екранот|warning|предупредување/iu;

test('terminal-echo class table: every row is recognised as an echo and triggers a silent resend_last', () => {
  const failures: string[] = [];
  for (const row of rows) {
    const label = `${row.bucket}/${row.form}/${JSON.stringify(row.variant)}`;
    try {
      assert.equal(row.script, detectScriptOf(row.variant), `script column for ${label}`);
      assert.equal(row.language, row.bucket === 'english' ? 'English' : 'Macedonian', `language column for ${label}`);
      assert.ok(looksLikeScreenEcho(row.variant), `shape is screen echo for ${label}`);
      assert.ok(parseTerminalEchoClass(row.variant), `class parser matches ${label}`);
      const decision = handleEchoSubmission({
        input: row.variant,
        lastClientMessage: 'ДБЕ СПАЛНИ',
        now: 100_000,
        lastResendAt: undefined,
      });
      assert.equal(decision.action, 'resend_last', `resends the last client message for ${label}`);
      assert.equal(decision.text, 'ДБЕ СПАЛНИ', `resends the exact last client message for ${label}`);
      assert.equal(JSON.stringify(decision).match(WARNING_RE), null, `no warning text in the decision for ${label}`);
    } catch (e) {
      failures.push(`${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows failed:\n${failures.slice(0, 15).join('\n')}`);
});

test('terminal-echo recovery: rate-limited, never warns, genuine input passes through, box glyphs stripped', () => {
  const rec = new EchoRecovery();
  rec.noteClientMessage('ДБЕ СПАЛНИ');
  const echo = '│ [17:35] ЛИНА [без LLM]: Да, имаме делови простори во близина   │';
  const first = rec.handleEcho(echo, 200_000);
  assert.deepEqual(first, { action: 'resend_last', text: 'ДБЕ СПАЛНИ' });
  const second = rec.handleEcho(echo, 200_001);
  assert.deepEqual(second, { action: 'ignore' });
  const third = rec.handleEcho(echo, 200_000 + 10_000);
  assert.deepEqual(third, { action: 'resend_last', text: 'ДБЕ СПАЛНИ' });
  assert.deepEqual(rec.handleEcho('ДБЕ СПАЛНИ', 300_000), { action: 'send', text: 'ДБЕ СПАЛНИ' });
  // A real message never becomes a warning, even if accidentally passed in;
  // echo glyphs never reach the buffer.
  assert.equal(isEchoGlyph('│'), true);
  assert.equal(isEchoGlyph('А'), false);
  assert.equal(stripEchoGlyphs('│ Да │'), ' Да ');
  const src = fs.readFileSync(path.resolve(process.cwd(), 'src/tui/app.ts'), 'utf8');
  assert.doesNotMatch(src, /терминалото врати дел од екранот|не е испратено/iu,
    'the old echo warning is removed from the TUI');
});

test('terminal-echo reported replay: an echoed frame after inactivity re-sends the last message with no warning', () => {
  const last = 'ДО 150000 ЦО БУТЕЛ ИЛИ ВЛАЕ';
  const frame = '│ [17:35] КЛИЕНТ: ' + last + '   │';
  const decision = handleEchoSubmission({
    input: frame,
    lastClientMessage: last,
    now: 500_000,
  });
  assert.equal(decision.action, 'resend_last');
  assert.equal(decision.text, last);
  assert.equal(decision.text?.includes('⚠'), false);
  assert.equal(JSON.stringify(decision).match(WARNING_RE), null);
});
