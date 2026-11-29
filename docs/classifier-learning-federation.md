# Classifier learning, V1 — the workstation is the master, the atoms are on their own

Status: **V1, implemented** (2026-11-29). This replaces the fleet-federation design
that was written first; that design is in the git history of this file
(`ae6cc83`) and is summarised in §8 as the upgrade path, not the plan.

---

## 1. What V1 is

1. **The workstation trains.** One master model, one gate, one operator.
2. **Deploy when the model is good enough.** The atoms receive the code and the
   model file, and from then on each one runs the nightly loop on **its own**
   ledger and trains **its own** model.
3. **On demand, not on a clock.** When the owner wants the master refreshed, he
   brings the atoms' ledgers back, merges them, retrains, and publishes the
   result to GitHub — and can deploy it again.

No exchange protocol, no manifest races, no leader election, no atom-to-atom
network. Every failure is local to one machine and every action is started by a
human.

## 2. Why this is enough (and what stays unified by construction)

The classifier's behaviour is mostly **code**, not weights:

- the deterministic lanes, the detection grammar, the money ladders, the visit
  chain — all code, identical on every atom because it is deployed from one repo;
- the route table (`route_table`) is per-installation evidence, but its *rules*
  are code;
- the local model is the fallback for novelty — the part that genuinely varies
  with traffic.

So deploying the same code keeps the appliance's *logic* unified. The model is
the only thing that drifts, and it is the only thing this document is about.

## 3. The honest limit: atoms do NOT converge by themselves

Independent traffic produces independent weights. Two atoms that never exchange
rows will slowly specialise: atom A's clients phrase things one way, atom B's
another, and each model gets better at its own audience and no better at the
other's. There is no process that pulls them together — that is arithmetic, not
policy.

What keeps the fleet coherent in V1:

1. **the same starting model** — every atom begins from the gated master;
2. **the same gate** — an atom can only replace its model by passing the same
   cost-based test, so a bad night can never reach production, only a slower
   adaptation;
3. **the refresh** — the on-demand merge in §5 replaces every atom's model with
   the master's again, erasing accumulated drift when the owner decides it
   matters.

Drift between refreshes is therefore acceptable *while it is small*, and the
gate is what bounds it. If drift ever becomes visible in the answers, §8 is the
upgrade.

## 3b. A wrong answer, and what refuses it

The corpus learns **routes, not sentences**. A `classify_turns` row carries the
client's text, the state, the signature and the event — never the reply that was
served. So a wrong sentence cannot be replayed by the model: fixing the ring
that said «nothing near Beverly Hills» is a code fix, and the model needs to
learn nothing from it (the turn's route, `SEARCH_REQUESTED`, was correct).

What CAN be learned wrongly is a **route whose answer was bad but whose outcome
read as landed**: the client ignored the answer and went quiet, the linker wrote
`clean`, and the event is then taught as correct. Two refusals exist for that,
and one of them was missing until 2026-11-29:

1. **A degraded call is not a verdict.** A remote timeout returns `STAY`, and a
   later quiet chat links it `clean`. The ledger already said this STAY must
   never be read as a genuine stay; `buildCorpus` now enforces it (`!r.degraded`).
2. **The operator's veto.** `npm run route:veto -- --list 20` shows what the
   tiers decided, and `--id N --reason "…"` refuses a turn the operator read and
   knows was wrong. The row is excluded from the corpus **entirely** — it teaches
   neither the event nor `UNKNOWN` — and `--id N --clear` puts it back in the
   linker's queue. Nothing is deleted: the ledger keeps the turn.

Neither refusal is automatic: a bad route with a tolerant client still teaches.
The gate (temporal split, cost per row) is what keeps such noise from reaching
production alone; the veto is what removes what the gate cannot see.

## 4. Deploying to an atom (the whole procedure)

1. copy the repo checkout (same commit as the workstation — the model's feature
   layout belongs to that code);
2. copy `data/route-model.json` from the workstation;
3. `LINA_LOCAL=shadow` in `~/.lina/lina.env`, restart, watch `/status` and a few
   dozen turns;
4. `LINA_LOCAL=serve` (and `LINA_ROUTES=serve` once the route table has earned
   it);
5. `npx tsx scripts/route-nightly.ts --install-cron` — one marked line
   (`# LINA_LEARN`), which from then on links, promotes, prunes and retrains that
   atom's own model nightly.

Everything after step 5 is autonomous: the atom's own `classify_turns` ledger
accumulates, `linkOutcomes` labels it, the trainer's gate decides, and a pass
atomically replaces the model file. A rejection keeps the servable file and
leaves `route-model.json.next.rejected.json` for inspection.

## 5. The on-demand master refresh

On the atom, take a **consistent copy** of the ledger (never `cp` a live SQLite
file — WAL can tear):

```bash
sqlite3 /srv/lina/data/lina.db ".backup /tmp/atom-a.db"
scp atom-a:/tmp/atom-a.db ./tmp/atom-a.db
```

On the workstation, merge and retrain, then look at the diff and publish:

```bash
npx tsx scripts/route-nightly.ts \
  --merge-from tmp/atom-a.db --merge-from tmp/atom-b.db --merge-from tmp/atom-c.db \
  --publish ~/lina-model            # writes route-model.json + manifest.json
git -C ~/lina-model diff            # inspect what the fleet would receive
npx tsx scripts/route-nightly.ts --publish ~/lina-model --push
```

- `--merge-from` links the copies and joins their labelled rows to the corpus;
  the training and the gate are the same ones the nightly uses, so the merged
  model is only published if it beats the baseline on the temporal split.
- `--publish` copies the **live** model file byte for byte and writes a manifest
  (`modelVersion` = sha256, `rows`, `classes`, `featureDim`, `trainedAt`,
  `codeSha`, `publishedBy`).
- `--push` commits and pushes that working copy (the GitHub backup).
- **It refuses to publish fewer rows than the manifest already records** — a
  late, smaller corpus never silently downgrades the fleet.

Redeploying the refreshed model is §4 again. That is the whole loop.

## 6. What each machine runs

| machine | cron | trains? | publishes? |
| --- | --- | --- | --- |
| workstation | nightly + the marked line | yes (master) | only when the owner runs `--publish` |
| atom | the marked line | yes (its own) | never |

## 7. What V1 gives up

- **A discovery on atom A does not reach atom B until the owner refreshes.** A
  phrasing that atom A learned to route in October reaches atom B when the model
  is next deployed.
- **The 1000-row threshold counts the workstation's rows**, not the fleet's.
- **Three trainings, three gates, three models** — the gate bounds the damage,
  and the refresh undoes the drift, but the atoms are not byte-identical.
- Rollback is per machine: delete the model file, or restore
  `route-model.json` from the published repo.

All four are acceptable for a three-atom deployment with one operator. They are
not acceptable at ten atoms, or if the owner stops refreshing for months.

## 8. When to build V2 (the federation)

Build it if any of these becomes true:

1. more than ~5 atoms;
2. refreshes lag months behind, so drift is visible in answers;
3. the 1000-row (or next) threshold must include atom traffic automatically;
4. the owner wants a single gate verdict to govern the whole fleet.

V2 is the exchange design: rows up (`--merge-from` generalised into an import
with idempotent row identity), one gated model down, manifest with refusal rules
(monotonic rows, feature width, code sha), every atom training and comparing
hashes so "the same quality" is provable. It is written in the previous commit
of this file (`ae6cc83`) and nothing in it needs to be guessed again.

## 9. Today's numbers (this workstation)

- ledger: 27 labelled rows (`data/tui.db`); `data/lina.db` has no
  `classify_turns` yet;
- trainer floor: 30 rows; retrain needs +25 since the last attempt;
- gate: ≥95 % overall, ≥99 % on safe events, cost per row below the majority
  baseline at non-zero coverage;
- drift log: 189,259 rows, 1,063 distinct identities — review material, never
  training data (no state, no signature, failures only).
