import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import * as path from 'path';

export class Db {
  readonly db: Database.Database;
  /** The file this handle opened (or ':memory:'). BankReview uses it to find
   *  the OTHER local DBs' question logs — the review DB and the chat DB are
   *  separate files on this box. */
  readonly file: string;

  constructor(file: string) {
    this.file = file;
    mkdirSync(path.dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        chat_id    TEXT PRIMARY KEY,
        channel    TEXT NOT NULL,
        data       TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS appointments (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id          TEXT NOT NULL,
        client_name      TEXT NOT NULL,
        client_phone     TEXT NOT NULL,
        property_id      INTEGER NOT NULL,
        service          TEXT NOT NULL,
        viewing_fee      TEXT NOT NULL,
        status           TEXT NOT NULL DEFAULT 'pending',
        time             TEXT,
        corrected_address TEXT,  -- owner-corrected address (overrides feed address for turns 2+3)
        created_at       INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS escalations (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id    TEXT NOT NULL,
        customer   TEXT NOT NULL,
        history    TEXT NOT NULL,
        resolved   INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      -- v2: owner records (availability truth, never shown to clients)
      CREATE TABLE IF NOT EXISTS owners (
        eb         INTEGER PRIMARY KEY,
        name       TEXT NOT NULL DEFAULT '',
        phone      TEXT NOT NULL DEFAULT '',
        status     TEXT NOT NULL DEFAULT 'available', -- available|sold|rented|under_option|unknown
        windows    TEXT,                              -- JSON availability windows
        note       TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );
      -- v2: field agents (brokers) + per-service monthly visit quotas
      CREATE TABLE IF NOT EXISTS agents (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        name     TEXT NOT NULL,
        phone    TEXT NOT NULL,
        services TEXT NOT NULL DEFAULT 'sale,rent',
        on_duty  INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS agent_visits (
        agent_id INTEGER NOT NULL,
        service  TEXT NOT NULL,
        month    TEXT NOT NULL,
        count    INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (agent_id, service, month)
      );
      -- v2: queued customers (fee-refused warm leads, re-engaged by outbound)
      CREATE TABLE IF NOT EXISTS customers (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id          TEXT NOT NULL,
        phone            TEXT NOT NULL DEFAULT '',
        name             TEXT NOT NULL DEFAULT '',
        service          TEXT NOT NULL DEFAULT '',
        location         TEXT NOT NULL DEFAULT '',
        bedrooms         INTEGER,
        budget           TEXT NOT NULL DEFAULT '',
        refused_eb       INTEGER,
        reason           TEXT NOT NULL DEFAULT '',
        status           TEXT NOT NULL DEFAULT 'queued',
        created_at       INTEGER NOT NULL,
        last_contacted_at INTEGER
      );
      -- operator brief 2026-12-22 (client capture + watch): a client who chose
      -- "забележам критериуми и да Ве известам" gives name + phone; the row
      -- holds the criteria for the matching pass and the pending web-app sync
      -- (customer_leads in /clients, pushed by Hermes). notified_ebs = JSON
      -- array of EBs already messaged for this watch.
      CREATE TABLE IF NOT EXISTS lead_watches (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id         TEXT NOT NULL,
        name            TEXT NOT NULL DEFAULT '',
        phone           TEXT NOT NULL DEFAULT '',
        service         TEXT NOT NULL DEFAULT '',
        property_type   TEXT NOT NULL DEFAULT '',
        room_type       TEXT NOT NULL DEFAULT '',
        neighborhoods   TEXT NOT NULL DEFAULT '[]',
        min_price       INTEGER,
        max_price       INTEGER,
        min_area        INTEGER,
        criteria        TEXT NOT NULL DEFAULT '{}',
        notified_ebs    TEXT NOT NULL DEFAULT '[]',
        sync_status     TEXT NOT NULL DEFAULT 'pending',
        remote_lead_id  TEXT,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lead_watches_chat ON lead_watches(chat_id);
      CREATE INDEX IF NOT EXISTS idx_lead_watches_sync ON lead_watches(sync_status, created_at);
      -- v2: event bus (owner checks, agent assignment, confirmations) —
      --      Lina writes requests; Hermes/sim/ops console answer them
      CREATE TABLE IF NOT EXISTS events (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        type        TEXT NOT NULL,
        chat_id     TEXT NOT NULL,
        eb          INTEGER,
        payload     TEXT NOT NULL DEFAULT '{}',
        status      TEXT NOT NULL DEFAULT 'pending',
        created_at  INTEGER NOT NULL,
        resolved_at INTEGER
      );
      -- v3: price changes dictated by the OWNER ("цената се промени на 60.000").
      -- Lina stores them so Hermes corrects the public app (Lovable/Cloudflare);
      -- status pending = not yet synced, resolved = Hermes applied the change.
      CREATE TABLE IF NOT EXISTS price_changes (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        eb          INTEGER NOT NULL,
        old_price   INTEGER,
        new_price   INTEGER NOT NULL,
        source      TEXT NOT NULL DEFAULT 'owner',
        status      TEXT NOT NULL DEFAULT 'pending',
        chat_id     TEXT NOT NULL DEFAULT '',
        created_at  INTEGER NOT NULL,
        resolved_at INTEGER,
        -- v9: the OWNER'S CLEAN PRICE on a change confirmed in the owner ask
        -- (the owner's 2026-11-11 brief). new_price stays the FINAL price, so
        -- Hermes keeps its public-price sync; the clean columns are what it
        -- writes into the app's clean-price field (owner-only data).
        clean_old   INTEGER,
        clean_new   INTEGER,
        agency_percent REAL,
        -- v10: last owner-control date for the app's «KONTROLA NA» field
        -- (ISO YYYY-MM-DD); Hermes writes it to properties.control_date.
        control_date TEXT
      );
      -- v8: ADDRESS corrections dictated by the OWNER — the same contract as
      -- price_changes, for the same reason. Lina confirms the address with the
      -- owner before a visit (Turn 0 of the visit protocol); when the owner
      -- answers with a DIFFERENT address than the feed's, the owner is the
      -- source of truth and the public listing must learn it. Before this table
      -- the correction stopped at the appointment (appointments.corrected_address)
      -- and the app kept the feed's wrong street forever. status pending = not
      -- yet synced; resolved = Hermes applied it to the app.
      CREATE TABLE IF NOT EXISTS address_changes (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        eb          INTEGER NOT NULL,
        old_address TEXT,
        new_address TEXT NOT NULL,
        source      TEXT NOT NULL DEFAULT 'owner',
        status      TEXT NOT NULL DEFAULT 'pending',
        chat_id     TEXT NOT NULL DEFAULT '',
        created_at  INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_address_changes_pending
        ON address_changes(status, created_at);
      -- v4: approximate locations (landmarks) per property — resolved ONCE via
      -- the layered resolver (deterministic table -> Google/OSM -> Hermes) and
      -- cached here so live APIs are hit at most once per property. The
      -- exact street address is NEVER stored here: only the public landmark.
      -- v7: keyed by property_id (not address_key) — no two buildings collide.
      -- tier: feed|extract|google|osm_poi|osm_low_confidence — upgrade-only writes.
      CREATE TABLE IF NOT EXISTS landmarks (
        property_id  INTEGER PRIMARY KEY,
        landmark     TEXT NOT NULL,
        type         TEXT NOT NULL DEFAULT '',
        maps_url     TEXT,
        source       TEXT NOT NULL DEFAULT 'table',
        tier         TEXT,  -- 'feed'|'extract'|'google'|'osm_poi'|'osm_low_confidence'
        resolved_at  TEXT,  -- ISO timestamp, no TTL — freshness from cron
        nearby       TEXT   -- JSON array of top-3 nearby landmarks with coords
      );
      -- v4: scheduled visit notifications (turns 2+3 of the visit protocol;
      -- turn 1 "arranged" is sent inline at confirmation). status per party
      -- lets the operator log show who actually got each message.
      CREATE TABLE IF NOT EXISTS visit_turns (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        appointment_id INTEGER NOT NULL,
        turn           TEXT NOT NULL,             -- 'address_confirm' | 'confirm' | 'location'
        scheduled_at   INTEGER NOT NULL,
        status         TEXT NOT NULL DEFAULT 'pending', -- pending|sent|skipped
        owner_status   TEXT NOT NULL DEFAULT 'pending', -- pending|sent|failed
        client_status  TEXT NOT NULL DEFAULT 'pending', -- pending|sent|failed
        sent_at        INTEGER,
        bumps          INTEGER NOT NULL DEFAULT 0, -- Turn-0 reminders sent (capped loop)
        escalated      INTEGER NOT NULL DEFAULT 0, -- bitmask: 1=delivery failed, 2=still unconfirmed
        UNIQUE(appointment_id, turn)
      );
      -- v5: persistent blocklist (3-strike protocol, ANA parity) — a chat that
      -- reached strike 3 stays silent FOREVER, even after the session TTL would
      -- normally reset it. Keyed by chat_id (the Viber sender id IS the phone)
      -- and by the collected phone, so a repeat offender is caught on a fresh
      -- chat too. Chat_id is never blocked alone without a phone: TUI/sim ids
      -- are per-process, so a terminated SIM chat must not block a real number.
      CREATE TABLE IF NOT EXISTS blocklist (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id    TEXT NOT NULL,
        phone      TEXT NOT NULL DEFAULT '',
        reason     TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      -- v6: enrichment queue — LLM-backed responses logged for the midnight
      -- cron job that generates bank variants. No electricity / no internet
      -- needed to READ — the queue lives in SQLite (WAL mode = crash-safe).
      -- The cron job runs at 24:00; if missed, it catches up tomorrow.
      CREATE TABLE IF NOT EXISTS enrichment_queue (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id      TEXT NOT NULL,
        state        TEXT NOT NULL,             -- FSM state when LLM answered
        event_type   TEXT NOT NULL,             -- classified event type
        user_msg     TEXT NOT NULL,             -- the client's message
        reply_text   TEXT NOT NULL,             -- the LLM's response
        reply_source TEXT NOT NULL,             -- 'gemini:1', 'groq', etc.
        bank_key     TEXT,                      -- matched bank key (if any)
        created_at   INTEGER NOT NULL,
        enriched     INTEGER NOT NULL DEFAULT 0, -- 0=pending, 1=processed
        source_id    TEXT NOT NULL DEFAULT 'local',
        source_record_id INTEGER,
        review_key   TEXT,
        review_status TEXT NOT NULL DEFAULT 'pending',
        review_reason TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_enrichment_pending
        ON enrichment_queue(enriched, created_at);

      -- v7: learned bank layer — variants/examples/metrics/corrections.
      -- responses.ts stays the seed; everything learned lives here, live
      -- immediately (no rebuild/restart), read-only in the request path.
      CREATE TABLE IF NOT EXISTS bank_variants (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        key        TEXT NOT NULL,
        text       TEXT NOT NULL,
        source     TEXT NOT NULL DEFAULT 'learned',
        created_at INTEGER NOT NULL,
        UNIQUE(key, text)
      );
      CREATE INDEX IF NOT EXISTS idx_bank_variants_key ON bank_variants(key);
      CREATE TABLE IF NOT EXISTS bank_examples (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        key        TEXT NOT NULL,
        msg        TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(key, msg)
      );
      CREATE INDEX IF NOT EXISTS idx_bank_examples_key ON bank_examples(key);
      CREATE TABLE IF NOT EXISTS bank_metrics (
        key            TEXT PRIMARY KEY,
        hits           INTEGER NOT NULL DEFAULT 0,
        misses         INTEGER NOT NULL DEFAULT 0,
        seed_serves    INTEGER NOT NULL DEFAULT 0,
        learned_serves INTEGER NOT NULL DEFAULT 0,
        updated_at     INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS bank_corrections (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        key        TEXT,
        msg        TEXT NOT NULL,
        reply      TEXT NOT NULL,
        reason     TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    // PHASE 0 OF THE LLM-FREE CLASSIFIER (docs/classifier-build-runbook.md):
    // the verdict ledger. Three months of classifier calls produced zero rows,
    // so every calibration had to re-pair log lines with captures by
    // timestamp. One row per classify-tier decision, carrying the context
    // signature the route table keys on and the degraded flag that separates
    // "model said stay" from "model never answered".
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS classify_turns (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id    TEXT NOT NULL,
        state      TEXT NOT NULL,
        text       TEXT NOT NULL,
        norm       TEXT NOT NULL,
        sig        TEXT NOT NULL,
        sig_key    TEXT NOT NULL,
        event      TEXT NOT NULL,
        tier       TEXT NOT NULL,
        provider   TEXT,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        attempts   INTEGER NOT NULL DEFAULT 0,
        degraded   INTEGER NOT NULL DEFAULT 0,
        outcome    TEXT,
        outcome_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_classify_turns_created ON classify_turns(created_at);
      CREATE INDEX IF NOT EXISTS idx_classify_turns_key ON classify_turns(norm, sig_key);
      CREATE INDEX IF NOT EXISTS idx_classify_turns_chat ON classify_turns(chat_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_classify_turns_unlinked ON classify_turns(outcome, created_at);
    `);
    // PHASE 2 — THE ROUTE TABLE (docs/classifier-build-runbook.md). A row is a
    // LEARNED route: exact identity (norm + state + signature) → event. Rows are
    // bank_variants-shaped on purpose: staged → active on evidence, retired by a
    // correction, frozen on a conflict. Commitment events are never stored here
    // (the store refuses them): a learned consent is a false consent.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS route_table (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        norm        TEXT NOT NULL,
        state       TEXT NOT NULL,
        sig         TEXT NOT NULL,
        sig_key     TEXT NOT NULL,
        event       TEXT NOT NULL,
        source      TEXT NOT NULL DEFAULT 'corpus',
        lifecycle   TEXT NOT NULL DEFAULT 'staged',
        hits        INTEGER NOT NULL DEFAULT 0,
        misses      INTEGER NOT NULL DEFAULT 0,
        shadow_hits INTEGER NOT NULL DEFAULT 0,
        shadow_misses INTEGER NOT NULL DEFAULT 0,
        last_served INTEGER,
        validator_version TEXT NOT NULL DEFAULT 'v1',
        note        TEXT,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_route_table_identity
        ON route_table(norm, state, sig_key, event);
      CREATE INDEX IF NOT EXISTS idx_route_table_lifecycle ON route_table(lifecycle);
      CREATE INDEX IF NOT EXISTS idx_route_table_key ON route_table(norm, state, sig_key);
      CREATE TABLE IF NOT EXISTS route_corrections (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        norm         TEXT NOT NULL,
        state        TEXT NOT NULL,
        sig_key      TEXT NOT NULL,
        served_event TEXT NOT NULL,
        expected     TEXT,
        reason       TEXT NOT NULL,
        resolved     INTEGER NOT NULL DEFAULT 0,
        created_at   INTEGER NOT NULL
      );
      -- STEP 1 OF THE SELF-ENRICHING SYSTEM — ROUTING RECORDS AND CURATION.
      -- One interaction per client turn; one decision per router per
      -- interaction. verification_status starts candidate. Outcomes remain
      -- candidate signals; only /curate (operator confirmation/correction) can
      -- set verified or rejected. A correction adds a new verified row and
      -- links the rejected original through corrected_by_decision_id.
      CREATE TABLE IF NOT EXISTS routing_interactions (
        id                     INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id                TEXT NOT NULL,
        turn_id                INTEGER NOT NULL DEFAULT 0,
        text                   TEXT NOT NULL,
        normalized_text        TEXT NOT NULL,
        fsm_state              TEXT NOT NULL,
        slot_signature         TEXT NOT NULL,
        served_case_id         INTEGER,
        served_case_version    INTEGER,
        served_answer          TEXT,
        final_serving_decision_id INTEGER,
        final_serving_source   TEXT,
        outcome                TEXT,
        outcome_at             INTEGER,
        created_at             INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_routing_interactions_created ON routing_interactions(created_at);
      CREATE INDEX IF NOT EXISTS idx_routing_interactions_norm ON routing_interactions(normalized_text);
      CREATE INDEX IF NOT EXISTS idx_routing_interactions_chat ON routing_interactions(chat_id, created_at);
      CREATE TABLE IF NOT EXISTS router_decisions (
        id                     INTEGER PRIMARY KEY AUTOINCREMENT,
        interaction_id         INTEGER NOT NULL,
        router                 TEXT NOT NULL,
        decision               TEXT NOT NULL,
        case_id                INTEGER,
        confidence             REAL,
        alternatives           TEXT,
        ambiguity_reason       TEXT,
        verification_status    TEXT NOT NULL DEFAULT 'candidate',
        verified_label         TEXT,
        verified_by            TEXT,
        verified_at            INTEGER,
        rejection_reason       TEXT,
        corrected_by_decision_id INTEGER,
        model_version          TEXT,
        downstream_validation  TEXT,
        reached_customer       INTEGER,
        customer_facing_error  INTEGER,
        deferred_at            INTEGER,
        curation_note          TEXT,
        created_at             INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_router_decisions_interaction ON router_decisions(interaction_id);
      CREATE INDEX IF NOT EXISTS idx_router_decisions_status ON router_decisions(verification_status);
      CREATE TABLE IF NOT EXISTS curation_events (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        decision_id  INTEGER NOT NULL,
        action       TEXT NOT NULL,
        label        TEXT,
        reason       TEXT,
        operator     TEXT NOT NULL DEFAULT 'operator',
        created_at   INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_curation_events_decision ON curation_events(decision_id);
      CREATE TABLE IF NOT EXISTS curation_rules (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        label         TEXT NOT NULL,
        match_norm    TEXT NOT NULL,
        match_state   TEXT,
        created_by    TEXT NOT NULL DEFAULT 'operator',
        applied_count INTEGER NOT NULL DEFAULT 0,
        created_at    INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_curation_rules_norm ON curation_rules(match_norm);
    `);
    // P0 meters: per-key last-serve timestamp — safe no-op on fresh DBs.
    const bmCols = this.db.prepare(`PRAGMA table_info(bank_metrics)`).all() as Array<{ name: string }>;
    if (!bmCols.some(c => c.name === 'updated_at')) {
      this.db.exec(`ALTER TABLE bank_metrics ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0`);
    }
    // LEARNED-vs-SEED (2026-10-21): hits alone could not tell a seeded answer
    // from one the closed loop grew, so the free-rate sat at 100% by
    // construction (a miss is only recorded when a key has NO variants, and
    // seed keys always have some). These two counters make the enrichment's
    // payoff measurable: learned_serves / (seed_serves + learned_serves).
    if (!bmCols.some(c => c.name === 'seed_serves')) {
      this.db.exec(`ALTER TABLE bank_metrics ADD COLUMN seed_serves INTEGER NOT NULL DEFAULT 0`);
    }
    if (!bmCols.some(c => c.name === 'learned_serves')) {
      this.db.exec(`ALTER TABLE bank_metrics ADD COLUMN learned_serves INTEGER NOT NULL DEFAULT 0`);
    }
    // v9: clean-price columns on the price-change queue (owner-confirmation
    // asks) — an existing DB predates them, and a failed INSERT would lose the
    // owner's correction entirely.
    const pcCols = this.db.prepare(`PRAGMA table_info(price_changes)`).all() as Array<{ name: string }>;
    if (!pcCols.some(c => c.name === 'clean_old')) {
      this.db.exec(`ALTER TABLE price_changes ADD COLUMN clean_old INTEGER`);
    }
    if (!pcCols.some(c => c.name === 'clean_new')) {
      this.db.exec(`ALTER TABLE price_changes ADD COLUMN clean_new INTEGER`);
    }
    if (!pcCols.some(c => c.name === 'agency_percent')) {
      this.db.exec(`ALTER TABLE price_changes ADD COLUMN agency_percent REAL`);
    }
    if (!pcCols.some(c => c.name === 'control_date')) {
      this.db.exec(`ALTER TABLE price_changes ADD COLUMN control_date TEXT`);
    }
    // v4 migration: nearby landmarks cache column — safe no-op if already present
    const lmCols = this.db.prepare(`PRAGMA table_info(landmarks)`).all() as Array<{ name: string }>;
    if (!lmCols.some(c => c.name === 'nearby')) {
      this.db.exec(`ALTER TABLE landmarks ADD COLUMN nearby TEXT`);
    }
    // v4 migration: the assigned agent's phone rides the appointment so the
    // visit protocol (turns 2+3) can name the agent without re-picking.
    const cols = this.db.prepare(`PRAGMA table_info(appointments)`).all() as Array<{ name: string }>;
    if (!cols.some(c => c.name === 'agent_phone')) {
      this.db.exec(`ALTER TABLE appointments ADD COLUMN agent_phone TEXT`);
    }
    // v4: the CONCRETE visit datetime (epoch ms), pinned at arrange time — the
    // visit protocol must not re-parse free text later ("утре" drifts).
    if (!cols.some(c => c.name === 'visit_at')) {
      this.db.exec(`ALTER TABLE appointments ADD COLUMN visit_at INTEGER`);
    }
    // v5: owner-corrected address (overrides feed address for turns 2+3).
    if (!cols.some(c => c.name === 'corrected_address')) {
      this.db.exec(`ALTER TABLE appointments ADD COLUMN corrected_address TEXT`);
    }
    // v8: the Turn-0 reminder loop is capped and every failure escalates
    // EXACTLY ONCE — both facts must survive a restart, so they live on the
    // turn row instead of in process memory.
    const vtCols = this.db.prepare(`PRAGMA table_info(visit_turns)`).all() as Array<{ name: string }>;
    if (!vtCols.some(c => c.name === 'bumps')) {
      this.db.exec(`ALTER TABLE visit_turns ADD COLUMN bumps INTEGER NOT NULL DEFAULT 0`);
    }
    if (!vtCols.some(c => c.name === 'escalated')) {
      this.db.exec(`ALTER TABLE visit_turns ADD COLUMN escalated INTEGER NOT NULL DEFAULT 0`);
    }
    // v7: geo re-resolve queue — properties with bad geocoding that need
    // re-resolution when the Google scraper or a better geocoder runs.
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS geo_reresolve_queue (
        property_id INTEGER PRIMARY KEY,
        reason      TEXT NOT NULL,   -- 'no_landmark'|'low_confidence_center'|'poison_sweep'
        created_at  INTEGER NOT NULL
      );
    `);
    // v7 migration: landmarks table re-keyed from address_key to property_id.
    // If the old table exists (address_key TEXT PK), recreate with new schema.
    const lmPK = this.db.prepare(`PRAGMA table_info(landmarks)`).all() as Array<{ name: string; pk: number }>;
    const hasAddressKey = lmPK.some(c => c.name === 'address_key' && c.pk === 1);
    const hasPropertyId = lmPK.some(c => c.name === 'property_id' && c.pk === 1);
    if (hasAddressKey && !hasPropertyId) {
      // Drop old address_key based table — all data was transient cache anyway
      this.db.exec(`DROP TABLE IF EXISTS landmarks`);
      this.db.exec(`
        CREATE TABLE landmarks (
          property_id  INTEGER PRIMARY KEY,
          landmark     TEXT NOT NULL,
          type         TEXT NOT NULL DEFAULT '',
          maps_url     TEXT,
          source       TEXT NOT NULL DEFAULT 'table',
          tier         TEXT,
          resolved_at  TEXT,
          nearby       TEXT
        );
      `);
    }
    this.migrateExchangeLearning();
  }

  /** Minimal V1 conversational-class registry extension. It links the existing
   *  answer bank (bank_variants / bank_examples), the enrichment queue and the
   *  classifier/curation ledgers to one class-level asset unit. No second queue
   *  or routing database: records are keyed to the existing interaction ids. */
  private migrateExchangeLearning(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversation_classes (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        class                TEXT NOT NULL,
        subclass             TEXT NOT NULL DEFAULT '',
        description          TEXT NOT NULL DEFAULT '',
        canonical_answer_key TEXT,
        canonical_answer     TEXT,
        status               TEXT NOT NULL DEFAULT 'candidate',
        llm_free_eligible    INTEGER NOT NULL DEFAULT 0,
        activation_reason    TEXT,
        source_chat_id       TEXT,
        source_chat_log_id   INTEGER,
        provenance           TEXT NOT NULL DEFAULT '{}',
        created_at           INTEGER NOT NULL,
        updated_at           INTEGER NOT NULL,
        UNIQUE(class, subclass)
      );
      CREATE TABLE IF NOT EXISTS class_examples (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        class                TEXT NOT NULL,
        subclass             TEXT NOT NULL DEFAULT '',
        text                 TEXT NOT NULL,
        normalized_text      TEXT NOT NULL,
        expected_class       TEXT NOT NULL,
        expected_label       TEXT NOT NULL,
        kind                 TEXT NOT NULL,
        state                TEXT NOT NULL DEFAULT '',
        sig                  TEXT NOT NULL DEFAULT '',
        sig_key              TEXT NOT NULL DEFAULT '',
        context              TEXT NOT NULL DEFAULT '{}',
        validated            INTEGER NOT NULL DEFAULT 0,
        label_confidence     TEXT NOT NULL DEFAULT 'candidate',
        source_chat_id       TEXT,
        source_chat_log_id   INTEGER,
        provenance           TEXT NOT NULL DEFAULT '{}',
        batch_exported_at    INTEGER,
        created_at           INTEGER NOT NULL,
        UNIQUE(class, kind, expected_label, normalized_text, state, sig_key)
      );
      CREATE INDEX IF NOT EXISTS idx_class_examples_class ON class_examples(class, kind);
      CREATE TABLE IF NOT EXISTS class_replay_tests (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        class                TEXT NOT NULL,
        subclass             TEXT NOT NULL DEFAULT '',
        name                 TEXT NOT NULL,
        kind                 TEXT NOT NULL,
        input_text           TEXT NOT NULL,
        state                TEXT NOT NULL DEFAULT '',
        context              TEXT NOT NULL DEFAULT '{}',
        expected_class       TEXT,
        expected_subclass    TEXT,
        expected_label       TEXT NOT NULL,
        source_chat_id       TEXT,
        source_chat_log_id   INTEGER,
        provenance           TEXT NOT NULL DEFAULT '{}',
        created_at           INTEGER NOT NULL,
        UNIQUE(class, name, input_text, state)
      );
      CREATE TABLE IF NOT EXISTS exchange_learnings (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id              TEXT NOT NULL,
        inbound_message_id   INTEGER NOT NULL,
        answer_message_id    INTEGER,
        enrichment_queue_id  INTEGER,
        class                TEXT,
        subclass             TEXT,
        status               TEXT NOT NULL DEFAULT 'pending',
        reason               TEXT,
        answer_key           TEXT,
        source_record_ids    TEXT NOT NULL DEFAULT '{}',
        counts               TEXT NOT NULL DEFAULT '{}',
        steps                TEXT NOT NULL DEFAULT '[]',
        provenance           TEXT NOT NULL DEFAULT '{}',
        created_at           INTEGER NOT NULL,
        updated_at           INTEGER NOT NULL,
        UNIQUE(chat_id, inbound_message_id)
      );
      CREATE INDEX IF NOT EXISTS idx_exchange_learnings_class ON exchange_learnings(class, status);
    `);
  }

  close(): void {
    this.db.close();
  }
}
