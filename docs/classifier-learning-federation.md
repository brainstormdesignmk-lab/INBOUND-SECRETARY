# Unified classifier learning across the workstation and the atoms

Status: **design** (2026-11-29). Nothing in this document is implemented yet;
§8 lists exactly what exists and what is missing.

---

## 1. The one principle that decides the whole design

The local model is not a thing that learns in place — it is a **derived
artifact**:

```
model = f(code version, corpus rows + their order, hyperparameters)
```

`trainLocalModel` (`src/llm/localModel.ts`) visits the rows in the order it is
given, uses no random initialisation, and the CLI sorts by `created_at`. So:

- **the same corpus and the same code produce the same weights**;
- "unified learning" therefore means **unified corpus + locked code**, and the
  model is rebuilt from it;
- "the atoms have the same quality classifier" becomes a **hash equality**
  check, not a judgement call.

That single property is what makes a federation of three machines tractable:
share rows, not weights.

## 2. Why model sharing is the wrong shape

| approach | why it fails |
| --- | --- |
| average/merge the atoms' weight matrices | logistic heads fitted on different class sets and different calibrations have no meaningful average; the temperature becomes a lie |
| keep three models, one per atom | the quality the workstation trained is not what the atoms run; the 1000-message threshold is never reached by any single atom |
| send rows down, train on atoms only | each atom trains on its own traffic; there is no shared corpus and no single gate verdict |

The only shape that satisfies the stated plan is **rows up, model down**.

## 3. The three phases

### Phase A — the workstation trains (now → the 1000-message milestone)

- The workstation runs the nightly pass (already built: link → promote →
  prune → train → gate → atomic replace, `scripts/route-nightly.ts`).
- Each atom runs a **maintain-only** pass: link/promote/prune + **export**. It
  never trains and never gates (`--no-train`).
- Nightly order on the workstation:

  1. `route:import` — pull every atom's export, insert rows idempotently;
  2. link/promote/prune (local, on the atom's own ledger + imported rows);
  3. train on the **union** (already how the workstation handles its own two
     DBs — `mergeFrom`);
  4. gate (temporal split, cost per row against majority baseline);
  5. `route:publish` — model + manifest + corpus hash → the exchange;
  6. atoms `route:pull` — atomic rename, refusal rules from §5.

Cron on the atoms at this stage: `# LINA_LEARN` with `--no-train --export`.
Cron on the workstation: as today.

### Phase B — the handover at the milestone

The workstation stops being the only trainer. Two things happen in one pass:

1. the workstation's cron is removed (`--remove-cron`);
2. the atoms' cron switches to `--train` and joins the publish race.

Nothing else changes: the same corpus, the same gate, the same artifact shape.
That is deliberate — the handover must not change the model format, or the
milestone becomes a rewrite.

### Phase C — steady state, three atoms

Every atom, every night: **export → sync → import → link → train → gate →
publish-if-newer → pull**.

Who trains? Two honest options:

| option | property | cost |
| --- | --- | --- |
| **everyone trains, first publisher wins** (recommended) | the same corpus hash must yield the same model hash on three machines — a mismatch is a loud alarm, and any atom can publish if another is down | three trainings per night; training is seconds on 1000 rows |
| leader of record (lowest atom id with a fresh heartbeat) | one canonical trainer, less CPU | a dead leader stalls the whole fleet |

Recommendation: **everyone trains**. The verification is the point: three
independent trainings that agree on the hash prove the corpus really is unified,
and the fleet heals itself without an election protocol.

## 4. The exchange

### Layout

```
exports/<atomId>/<yyyy-mm-dd>.jsonl        # that atom's labelled rows that night
corpus/<corpusHash>.jsonl.zst              # the merged corpus a model was trained on
model/<modelVersion>/route-model.json      # the artifact, byte-identical to data/route-model.json
manifest.json                              # the pointer (below)
```

`manifest.json`:

```json
{
  "schema": 1,
  "phase": "central | distributed",
  "modelVersion": "sha256 of the model JSON",
  "corpusHash": "sha256 of the sorted row hashes",
  "rows": 1043,
  "classes": ["STAY", "SEARCH_REQUESTED", "..."],
  "featureDim": 1856,
  "codeSha": "<git rev-parse HEAD of the appliance repo>",
  "trainedAt": "2026-12-04T04:17:00Z",
  "gate": { "overall": 0.97, "safe": 0.995, "costPerRow": 0.031, "baseline": 0.12, "coverage": 0.71 },
  "atoms": { "ws-1": 512, "atom-a": 301, "atom-b": 230 },
  "publishedBy": "atom-a"
}
```

### Row identity and idempotency

- A row's exchange key is `sha256(atomId \u0000 norm \u0000 state \u0000 sigKey \u0000 outcome \u0000 createdAt)`.
- Import is `INSERT OR IGNORE` on that key, so re-sending a night's export (a
  retry, a duplicated file) never double-counts evidence.
- The same client sentence seen on two atoms is **two observations** — it is
  deliberately not collapsed, because frequency is signal.
- Rows are re-exported only within a short window (the last N days) plus the
  nightly delta; the ledger itself is the source of truth.

### Two ledgers do not change

Imported rows live in a separate table (`imported_turns`) with the same shape
as `classify_turns`, never mixed into the local ledger: local rows carry local
`chatId`s and local outcomes, and `linkOutcomes` must never relink another
machine's turn against this machine's corrections.

`buildCorpus` gains one source: local ledger + imported rows, **sorted by
`createdAt` then by row hash** so the training order is identical on every
machine (the deterministic trainer makes this the whole ballgame).

## 5. Distribution: refusal rules (the part that keeps it bulletproof)

An atom must never load a model it cannot trust. Before adopting:

1. `featureDim` equals the running `FEATURE_DIM` (1856) — a different layout
   cannot be loaded at all;
2. `modelVersion` equals `sha256` of the file it just downloaded — a torn
   download is rejected;
3. `rows` ≥ the rows of the model currently served — the model never regresses
   to less evidence;
4. `corpusHash` is newer than the corpus the served model was trained on —
   never publish an older brain over a newer one;
5. `codeSha` equals `git rev-parse HEAD` — a model trained by a different
   feature builder is refused loudly (a warn-and-continue is available with
   `--force`, and it logs);
6. the write is `rename()` into place in the same directory, so a reader never
   sees half a model;
7. the previous model is kept as `route-model.prev.json` for one-step rollback.

The atom reports the adopted version in `/status` (already rendered from the
file, not from meta) and in the nightly log line, so a divergent atom is visible
in the operator's own terminal.

## 6. Backup on GitHub

The workstation must push both the model and the learning data. They are not
the same privacy class:

- **model + manifest** — no client text, only weights and counts. Safe in a
  **private** repo, and the right rollback source.
- **corpus rows** — contain the client's own sentences. Pushing them in clear,
  even to a private repo, puts personal data in a second system; the honest
  handling is an **encrypted archive** (`corpus-<hash>.jsonl.age`, key in
  `~/.lina/`, never in the repo), or a redaction pass (phones, e-mails, names)
  before export.

Recommended: private repo, encrypted corpus, clear model. If the owner prefers
the corpus in clear, that is a business decision and should be recorded in this
file — not discovered later in a push.

The exchange repo doubles as the fleet's durable backup: losing an atom's disk
loses at most one night of its rows.

## 7. Failure modes and the alarm that catches each

| failure | how it shows | handling |
| --- | --- | --- |
| an atom is offline | its row count stops growing in `manifest.atoms` | train without it; the manifest records who was missing |
| two trainings disagree on the same corpus | different `modelVersion` for one `corpusHash` | publish refuses; the mismatch is logged with both code shas (harness/framework drift) |
| an atom floods rows | one `atoms.<id>` dominates the delta | per-atom delta alarm in the nightly line; import stays per-atom so its rows can be dropped in one statement |
| gate regresses | `exit 3`, `<model>.next.rejected.json` | the servable file is untouched; the fleet keeps the last good model |
| clock skew | a row claims to be from the future | ordering uses the exchange's publish time, never the atom's clock, for "newer" |
| torn upload | hash mismatch | refused before `rename()` |
| disk loss on the workstation | exchange is behind | the corpus/model on GitHub is the restore source |

## 8. What exists, and what must be built

| piece | state |
| --- | --- |
| ledger + outcome linking (`classify_turns`, `linkOutcomes`) | **exists** |
| corpus builder with `sig` (`buildCorpus`) | **exists** |
| deterministic trainer + cost gate + atomic replace | **exists** |
| nightly pass with union of local DBs, prune, gate, meta | **exists** |
| `/status` shows the live model | **exists** |
| `route:export` (atom → JSONL delta) | **to build** |
| `route:import` (idempotent, `imported_turns`) | **to build** |
| `route:publish` / `route:pull` (+manifest + refusal rules) | **to build** |
| exchange transport (private git repo) | **to build** |
| `--phase central|distributed` in the nightly + manifest | **to build** |
| encrypted corpus backup | **to build** |
| per-atom delta alarm | **to build** |

## 9. What "capable enough" means (the milestone, not only a count)

1000 labelled rows is the trigger to *consider* distribution, not proof of
readiness. The model is deployable when all four hold:

1. `npm run route:train` passes the gate on the merged corpus (≥ 95 % overall,
   ≥ 99 % on safe events, cost per row below the majority baseline);
2. the temporal holdout is not leaking: the last 20 % by time is the test set,
   so the newest phrasings are the ones being graded;
3. a shadow period on the atoms: at least 200 turns with the model loaded in
   `shadow` and ≥ 95 % agreement with the served answer, no commitment event
   predicted above the floor;
4. the commit-proof: `COMMITMENT_EVENTS` are never learnable — enforced by the
   trainer, verified by a test, because the fleet now has three chances to
   teach the model a consent it must never fake.

Only then does the cron move to the atoms. A model that passes the gate but has
never been shadowed is a model nobody has watched disagree with the appliance.

## 10. Decisions the owner has to make

1. **Where the exchange lives.** A private GitHub repo is recommended (it is
   also the backup he asked for). Alternatives: a shared folder over SSH, or an
   S3 bucket.
2. **What of the corpus goes to GitHub.** Encrypted archive (recommended) or
   redacted clear text.
3. **Who trains after the handover.** Everyone-trains-and-compares (recommended)
   or a leader of record.
