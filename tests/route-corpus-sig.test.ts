// THE EMITTED CORPUS MUST CARRY ITS SIGNATURE (regression, 2026-11-28).
//
// `CorpusRow` omitted `sig`, so `route:corpus --emit` wrote rows without one,
// and the trainer's `readCorpus` skipped EVERY row (`!sigObj → continue`). It
// reported «corpus too small (0 rows) — link and export first» on a ledger that
// was not empty: the offline loop was dead at its first step, and no test
// covered the emit → train seam. The signature is the half of the key that
// makes routing safe (text alone produced FEE_AGREED / FEE_REFUSED / INTERESTED
// on the same sentence), so a corpus without it is not a training corpus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { Db } from '../src/store/db';
import { ClassifyTurnStore } from '../src/store/classifyTurns';
import { parseRouteSig } from '../src/llm/routeSig';

const SIG = JSON.stringify({
  negated: false, digit: false, moneyWord: false, propertyOnTable: false,
  feeRung: false, awaiting: 'none', service: 'unknown',
});

test('route:corpus emits the context signature the trainer parses', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-sig-'));
  const dbPath = path.join(dir, 'ledger.db');
  const out = path.join(dir, 'corpus.jsonl');

  const db = new Db(dbPath);
  const store = new ClassifyTurnStore(db);
  const events = ['STAY', 'DETAILS_PROVIDED', 'INTERESTED', 'SEARCH_REQUESTED'];
  for (let i = 0; i < 40; i++) {
    store.insert({
      chatId: `c${i % 5}`,
      state: 'discovery',
      text: `tekst ${i}`,
      norm: `tekst ${i}`,
      sig: SIG,
      sigKey: 'k',
      event: events[i % events.length]!,
      // A remote-tier row: the det tier is excluded from the corpus (it runs
      // before the model), and this fixture is about the emitted signature.
      tier: 'remote',
      latencyMs: 1,
      attempts: 1,
    });
  }
  const ids = (db.db.prepare('SELECT id FROM classify_turns ORDER BY id').all() as Array<{ id: number }>)
    .map(r => r.id);
  assert.equal(ids.length, 40, 'the ledger holds every inserted row');
  for (const id of ids) store.markOutcome(id, 'cleaned' as never);
  db.close();

  execFileSync('npx', ['tsx', 'scripts/route-corpus.ts', '--with-negatives', '--emit', out], {
    env: { ...process.env, DB_PATH: dbPath },
    encoding: 'utf8',
  });

  const lines = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, 40, `every linked row is emitted, got ${lines.length}`);
  for (const line of lines) {
    const row = JSON.parse(line) as { sig?: string; label?: string };
    assert.ok(row.sig, 'the emitted row must carry its signature');
    assert.ok(parseRouteSig(row.sig!), `the signature must be one the trainer parses: ${row.sig}`);
    assert.ok(row.label, 'the emitted row must carry its training label');
  }
});
