// THE OWNER PANE'S KEYBOARD RETURNS TO THE CLIENT (the seventh report of the
// same defect, [21:16]–[21:17] in the field capture).
//
// What the operator saw: the owner answered the first check
// («MOZE VO 5 . ISTA CENA IMA» → «примен: counter (Во 5)»), the pane stayed in
// owner mode, and every later line — the CLIENT's — went to `ownerInput`, found
// no pending check, printed «нема активна проверка» and was DROPPED. The chat
// never answered again. Owner mode is a simulation switch, so it must fall back
// to the client as soon as the last check closes, and a line typed when nothing
// is open must reach the client lane instead of vanishing (ownerInput routes it
// there — see the no-check arm).
//
// This pins the decision rule itself; the pty funnel covers that [F3] still
// toggles the switch and that the owner pane and the chat pane scroll
// independently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerModeAfterVerdict } from '../src/tui/app';

test('the last owner answer hands the keyboard back to the client', () => {
  assert.equal(ownerModeAfterVerdict(true, true, 0), false,
    'no check left open → the next line is the client\'s');
});

test('an open check keeps the switch (a route has more stops to answer)', () => {
  assert.equal(ownerModeAfterVerdict(true, true, 2), true,
    'two stops still pending → the owner is still being asked');
});

test('a verdict that did NOT land does not steal the keyboard back', () => {
  assert.equal(ownerModeAfterVerdict(true, false, 0), true,
    '«одговорот не е примен» means the operator must still be able to retype it');
});

test('client mode is never turned on by a verdict', () => {
  assert.equal(ownerModeAfterVerdict(false, true, 3), false,
    'the operator was writing as the client; an owner verdict must not change that');
});
