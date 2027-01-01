/**
 * Build the local-router training set from:
 *   1. the generated class tables (structural form × lexicon variant × script ×
 *      language × typo variant);
 *   2. operator-verified routing examples (`router_decisions` with
 *      `verification_status = 'verified'`);
 *   3. verified case aliases (when the DB has the case base);
 *   4. operator corrections (the /curate events and operator-corrections.jsonl).
 *
 * Every row carries a `source` marker:
 *   'class_table' | 'verified_routing_example' | 'verified_case_alias' |
 *   'operator_correction'
 *
 * The train/eval split is deterministic by `semantic_group` (FNV-1a), so all
 * script/language/typo variants of the same question stay in one split. This
 * builds DATA for the future local router; it does not train a model.
 *
 * Output: training/class-table-training-set.jsonl and
 *         training/class-table-training-set-report.md
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { normalizeMc } from '../src/llm/normalize';

const ROOT = path.resolve(__dirname, '..');

type Source = 'class_table' | 'verified_routing_example' | 'verified_case_alias' | 'operator_correction' | 'enriched_exchange';

interface Example {
  text: string;
  normalized_text: string;
  state: string;
  slot_signature: string;
  verified_label: string;
  source: Source;
  class: string;
  structural_form: string;
  script: 'Cyrillic' | 'Latin' | 'unknown';
  language: 'Macedonian' | 'English' | 'unknown';
  typo: boolean;
  rules: string[];
  semantic_group: string;
  split: 'train' | 'eval';
  provenance: string;
  // Source-specific optional metadata.
  interaction_id?: number;
  decision_id?: number;
  router?: string;
  outcome?: string | null;
  verified_by?: string | null;
  verified_at?: number | null;
  case_id?: number;
  alias_source?: string | null;
  note?: string | null;
  // V1 enriched class examples: class/subclass, context features and provenance.
  subclass?: string;
  label_confidence?: string;
  context?: Record<string, unknown>;
  source_record_ids?: Record<string, number | null>;
  exchange_provenance?: Record<string, unknown>;
}

function scriptOf(text: string): 'Cyrillic' | 'Latin' | 'unknown' {
  if (/[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(text)) return 'Cyrillic';
  if (/[A-Za-z]/u.test(text)) return 'Latin';
  return 'unknown';
}

function languageOf(text: string): 'Macedonian' | 'English' | 'unknown' {
  if (scriptOf(text) === 'Cyrillic') return 'Macedonian';
  if (/(?:^|\s)(?:the|what|where|how|is|are|do|you|have|please|price|rent|buy|flat|house|house|available)(?:\s|$|\?)/i.test(text)) return 'English';
  if (/[A-Za-z]/u.test(text)) return 'Macedonian';
  return 'unknown';
}

/** Deterministic FNV-1a hash used to order semantic groups for the split. */
function groupHash(group: string): number {
  let h = 0x811c9dc5;
  for (const ch of group) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Deterministic 85/15 split by semantic group. Groups are scoped per
 *  class/source, sorted by FNV-1a hash, and ~15% (at least one when a class
 *  has two or more groups) go to eval. Every script/language/typo variant of
 *  the same question stays together because the group, not the row, is split. */
function assignSemanticSplits(rows: Example[]): void {
  const byScope = new Map<string, Set<string>>();
  for (const r of rows) {
    const scope = `${r.source}:${r.class}`;
    let groups = byScope.get(scope);
    if (!groups) { groups = new Set(); byScope.set(scope, groups); }
    groups.add(r.semantic_group);
  }
  const evalKeys = new Set<string>();
  for (const [scope, groups] of byScope) {
    const sorted = [...groups].sort((a, b) => groupHash(a) - groupHash(b) || a.localeCompare(b));
    if (sorted.length < 2) continue;
    const evalCount = Math.max(1, Math.round(sorted.length * 0.15));
    for (let i = 0; i < evalCount; i++) {
      const idx = Math.min(sorted.length - 1, Math.floor((i + 0.5) * sorted.length / evalCount));
      evalKeys.add(`${scope}\u0000${sorted[idx]}`);
    }
  }
  for (const r of rows) {
    const scope = `${r.source}:${r.class}`;
    r.split = evalKeys.has(`${scope}\u0000${r.semantic_group}`) ? 'eval' : 'train';
  }
}

function classOfLabel(label: string): string {
  if (label.startsWith('route_to_case:')) return 'route_to_case';
  if (label.startsWith('route_to_event:')) return 'route_to_event';
  return label;
}

function defaultDbPath(): string {
  if (process.env.V2_DB_PATH) return process.env.V2_DB_PATH;
  for (const candidate of ['v2.db', 'tui.db', 'lina.db']) {
    const p = path.join(ROOT, 'data', candidate);
    if (fs.existsSync(p)) return p;
  }
  return path.join(ROOT, 'data', 'v2.db');
}

/** Semantic question group for the class-table split. The four new classes
 *  group by the question the client is asking, not by one structural wording,
 *  so paraphrases/scripts/typos never leak across train/eval. */
function classSemanticGroup(cls: string, form: string): string {
  if (cls === 'find-the-house') {
    if (form === 'cheap_house_area') return 'find-the-house:cheap-house-center';
    if (form === 'site_listing' || form === 'site_listing_availability') return 'find-the-house:site-listing-referent';
    return 'find-the-house:house-near-universal-hall';
  }
  if (cls === 'rent-not-fee') return 'rent-not-fee:rent-is-300-eur';
  if (cls === 'discovery-vs-helpful') {
    return form === 'general_search'
      ? 'discovery-vs-helpful:general-search'
      : 'discovery-vs-helpful:specific-property-ref';
  }
  if (cls === 'site-listing') return 'site-listing:site-listing-referent';
  if (cls === 'the-last-one') return 'the-last-one:last-one-and-full-list';
  if (cls === 'price-per-m2-list') return 'price-per-m2-list:all-served-rates';
  if (cls === 'offered-follow-up') return 'offered-follow-up:offered-follow-up'; 
  if (cls === 'region-filter') return 'region-filter:region-as-filter';
  // Batch 2026-12-22 (Classes H–N): one semantic group per class question.
  if (cls === 'platz-area') return 'platz-area:plot-criteria';
  if (cls === 'dbe-told-you') return 'dbe-told-you:two-bedrooms-told-you';
  if (cls === 'place-ring-house') return 'place-ring-house:house-near-place';
  if (cls === 'which-neighborhood') return 'which-neighborhood:inventory-list';
  if (cls === 'neighborhood-search') return 'neighborhood-search:named-area-stock';
  if (cls === 'more-expensive') return 'more-expensive:price-extension';
  if (cls === 'terminal-echo') return 'terminal-echo:screen-echo-recovery';
  if (cls === 'find-the-property-helpful') return 'find-the-property-helpful:specific-property-recall';
  if (cls === 'prices-not-set-by-agency') return 'prices-not-set-by-agency:owner-set-price';
  if (cls === 'interrupted-serve') return 'interrupted-serve:interrupted-serve';
  // Batch 2026-12-25 (Class specific-property-info).
  if (cls === 'specific-property-info') return 'specific-property-info:named-property-info';
  if (cls === 'fee-resistance') return 'fee-resistance:viewing-fee-objection';
  // Batch 2026-12-26 (Class availability-followup): the client follows the
  // availability ack with a verify/status/contact request; the standard
  // fee-first visit protocol owns every form, so they share one semantic group.
  if (cls === 'availability-followup') return 'availability-followup:availability-consent';
  // Batch 2026-12-26 (Class single-property-visit-ask): group by the reference
  // shape (named EB / deictic / explicit pair), so script and typo variants of
  // the same reference stay in one split.
  if (cls === 'single-property-visit-ask') {
    if (form === 'explicit_pair_visit') return 'single-property-visit-ask:explicit-pair';
    if (form === 'the_one_i_saw_visit') return 'single-property-visit-ask:the-one-i-saw';
    if (form === 'it_visit' || form === 'this_one_visit' || form === 'he_visit') {
      return 'single-property-visit-ask:deictic';
    }
    return 'single-property-visit-ask:named-eb';
  }
  // Batch 2026-12-27 (five operator-captured visit/list classes): one semantic
  // group per class question; the ambiguity class splits its yes/want asks
  // from its refusal copy so a decline never trains the clarification phrase.
  if (cls === 'fee-per-property-question') return 'fee-per-property-question:per-property-arithmetic';
  if (cls === 'list-by-square-meters') return 'list-by-square-meters:sort-by-area';
  if (cls === 'visit-protocol-for-the-set') return 'visit-protocol-for-the-set:plural-visit-time';
  if (cls === 'one-more-to-serve') return 'one-more-to-serve:third-one';
  if (cls === 'the-next-two-when-there-is-one') {
    return form === 'ambiguous_no'
      ? 'the-next-two-when-there-is-one:decline-one'
      : 'the-next-two-when-there-is-one:clarify-one-remainder';
  }
  // Batch 2026-12-27 (three newly captured classes).
  if (cls === 'sale-rent-mismatch-correction') {
    // Group by the PROPERTY'S actual market (what the correction states), not
    // by the word in the ask: «rent_ask_on_buy_eb» is about a sale property.
    const rentProperty = form === 'sale_ask_on_rent_eb'
      || form === 'sale_ask_current_rent'
      || form === 'correction_to_rent';
    return rentProperty
      ? 'sale-rent-mismatch-correction:rent-property'
      : 'sale-rent-mismatch-correction:sale-property';
  }
  if (cls === 'discovery-answer-understanding') {
    if (form.startsWith('combined_')) return 'discovery-answer-understanding:combined-bedrooms-rent';
    if (form.startsWith('bedrooms_')) return 'discovery-answer-understanding:bedrooms-answer';
    return 'discovery-answer-understanding:rent-answer';
  }
  if (cls === 'property-type-filter') {
    return form.startsWith('business_')
      ? 'property-type-filter:business-only'
      : 'property-type-filter:house-only';
  }
  // Batch 2026-12-27 (the 20:35–20:54 capture): one semantic question per
  // class, so all scripts/languages/typos of the same question stay together.
  if (cls === 'location-for-the-set') return 'location-for-the-set:all-served-locations';
  if (cls === 'landmark-priority') return 'landmark-priority:well-known-over-small-shop';
  if (cls === 'multiple-questions-all-answered') return 'multiple-questions-all-answered:all-asked-attributes-in-order';
  // Batch 2026-12-28 (six operator-captured classes): semantic question groups
  // keep script/language/typo variants together; only genuinely different
  // meanings inside one class are separate groups.
  if (cls === 'fee-nag-deterministic') return 'fee-nag-deterministic:fee-nag';
  if (cls === 'fee-surprise') return 'fee-surprise:fee-why-surprise';
  if (cls === 'fee-nag-not-caught') {
    return form === 'hedged_yes_nag'
      ? 'fee-nag-not-caught:hedged-yes-nag'
      : 'fee-nag-not-caught:fee-complaint';
  }
  if (cls === 'price-change-nag') return 'price-change-nag:price-change-complaint';
  if (cls === 'owner-price-change') {
    if (form === 'new_price_number_only') return 'owner-price-change:clean-price-followup-answer';
    if (form === 'price_change_with_term') return 'owner-price-change:combined-term-and-price';
    if (form === 'price_change_with_time_yes') return 'owner-price-change:price-change-with-term-confirmed';
    if (form === 'price_change_with_time_no') return 'owner-price-change:price-change-with-term-negated';
    if (form === 'availability_price_changed') return 'owner-price-change:availability-price-changed';
    if (form === 'availability_price_same') return 'owner-price-change:availability-price-same';
    if (form === 'availability_term_price_yes') return 'owner-price-change:availability-term-price-yes';
    if (form === 'availability_term_price_no') return 'owner-price-change:availability-term-price-no';
    if (form === 'availability_term_price_counter') return 'owner-price-change:availability-term-price-counter';
    return form === 'price_changed_generic'
      ? 'owner-price-change:price-changed-generic'
      : 'owner-price-change:new-price-stated';
  }
  // Batch 2026-12-29 (the 20:57–21:24 capture): six new classes, one semantic
  // question group per meaning; script/language/typo variants stay together.
  if (cls === 'visit-protocol-for-the-chosen-two') {
    return 'visit-protocol-for-the-chosen-two:pair-live-visit';
  }
  if (cls === 'visit-for-the-chosen-set') {
    return 'visit-for-the-chosen-set:set-visit-wish';
  }
  if (cls === 'owner-answer-understanding') {
    return form === 'same_clock_short' || form === 'agreement_yes'
      ? 'owner-answer-understanding:term-agreed'
      : 'owner-answer-understanding:term-refused-or-counter';
  }
  if (cls === 'owner-availability-and-time') {
    return form === 'available_only'
      ? 'owner-availability-and-time:availability-only'
      : 'owner-availability-and-time:availability-with-time';
  }
  if (cls === 'owner-contact-source') {
    if (form === 'communication_date') return 'owner-contact-source:communication-date';
    if (form === 'system_entry') return 'owner-contact-source:system-entry';
    return 'owner-contact-source:contact-source';
  }
  if (cls === 'agency-identity') return 'agency-identity:identity-ask';
  // Owner informational follow-up (ANA protocol reuse): each family is its own
  // semantic question, so paraphrase/script/typo variants of one question stay
  // in one split.
  if (cls === 'owner-qa') return `owner-qa:${form}`;
  if (cls === 'time-not-available-client-chooses') {
    if (form === 'availability_statement') return 'time-not-available-client-chooses:availability-statement';
    if (form === 'new_day_only') return 'time-not-available-client-chooses:new-day-only';
    return 'time-not-available-client-chooses:new-day-and-time';
  }
  if (cls === 'booking-without-confirmation') {
    return form === 'client_confirm_yes'
      ? 'booking-without-confirmation:client-route-confirmation'
      : 'booking-without-confirmation:off-hour-owner-counter';
  }
  // Batch 2026-12-29 (the Jan 2 live failures): month-name visit dates, one
  // semantic question group (a visit date named with a month name).
  if (cls === 'visit-calendar-term') return 'visit-calendar-term:month-name-visit-date';
  if (cls === 'owner-availability-not-caught') {
    return form === 'still_available'
      ? 'owner-availability-not-caught:still-available'
      : 'owner-availability-not-caught:not-available-or-sold';
  }
  if (cls === 'owner-term-confirmation') return 'owner-term-confirmation:owner-term-confirmed';
  if (cls === 'see-you-there-deterministic') return 'see-you-there-deterministic:see-you-closing';
  // Batch 2026-12-28 (13:24–13:43 capture, five classes): group by the semantic
  // question asked, never by a structural wording.
  if (cls === 'discovered-facts-memory') {
    return form === 'region_wish' || form === 'region_only' || form === 'type_wish'
      ? 'discovered-facts-memory:region-type-wish'
      : 'discovered-facts-memory:bedrooms-rent-memory';
  }
  if (cls === 'served-set-property-query') return 'served-set-property-query:which-of-served';
  if (cls === 'served-set-availability') return 'served-set-availability:all-served-availability';
  if (cls === 'provision-ask-answer') return 'provision-ask-answer:commission-ask';
  if (cls === 'two-properties-visit') {
    return form === 'arrange_pair'
      ? 'two-properties-visit:arrange-both'
      : 'two-properties-visit:pair-reference';
  }
  return `${cls}:${form}`;
}

function classTableState(cls: string, form: string): string {
  if (cls === 'discovery-vs-helpful' && form === 'general_search') return 'discovery';
  if (cls === 'find-the-house' || cls === 'rent-not-fee' || cls === 'site-listing' || cls === 'discovery-vs-helpful') return 'presentation';
  if (cls === 'the-last-one' || cls === 'price-per-m2-list') return 'presentation';
  if (cls === 'region-filter') return 'discovery';
  if (cls === 'platz-area' || cls === 'dbe-told-you' || cls === 'place-ring-house') return 'discovery';
  if (cls === 'which-neighborhood' || cls === 'neighborhood-search' || cls === 'more-expensive') return 'presentation';
  if (cls === 'find-the-property-helpful' || cls === 'prices-not-set-by-agency' || cls === 'interrupted-serve') return 'presentation';
  if (cls === 'specific-property-info') return 'presentation';
  if (cls === 'fee-resistance') return 'closing';
  if (cls === 'availability-followup') return 'closing';
  if (cls === 'single-property-visit-ask') return 'presentation';
  if (cls === 'fee-per-property-question') return 'closing';
  if (cls === 'list-by-square-meters' || cls === 'visit-protocol-for-the-set'
    || cls === 'one-more-to-serve' || cls === 'the-next-two-when-there-is-one') return 'presentation';
  if (cls === 'sale-rent-mismatch-correction') return 'property_query';
  if (cls === 'discovery-answer-understanding' || cls === 'property-type-filter') return 'discovery';
  if (cls === 'location-for-the-set' || cls === 'landmark-priority'
    || cls === 'multiple-questions-all-answered') return 'presentation';
  // Batch 2026-12-28 (six operator-captured classes).
  if (cls === 'fee-nag-deterministic' || cls === 'fee-nag-not-caught' || cls === 'fee-surprise') return 'closing';
  if (cls === 'price-change-nag') return 'time_confirm';
  if (cls === 'owner-price-change' || cls === 'owner-availability-not-caught'
    || cls === 'owner-answer-understanding' || cls === 'owner-availability-and-time'
    || cls === 'owner-contact-source' || cls === 'owner-qa'
    || cls === 'agency-identity') return 'owner_checking';
  if (cls === 'visit-protocol-for-the-chosen-two' || cls === 'visit-for-the-chosen-set') return 'presentation';
  if (cls === 'time-not-available-client-chooses') return 'visit_scheduling';
  if (cls === 'booking-without-confirmation') return 'time_confirm';
  if (cls === 'visit-calendar-term') return 'visit_scheduling';
  if (cls === 'owner-term-confirmation') return 'time_confirm';
  if (cls === 'see-you-there-deterministic') return 'pending';
  if (cls === 'discovered-facts-memory') return 'discovery';
  if (cls === 'served-set-property-query' || cls === 'two-properties-visit'
    || cls === 'served-set-availability') return 'presentation';
  if (cls === 'provision-ask-answer') return 'closing';
  if (cls === 'bare-numbers') return form === 'visit_time_bare' ? 'visit_scheduling' : 'discovery';
  return 'unknown';
}

function counts(rows: Example[], key: keyof Example): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = String(r[key] ?? 'none');
    out[k] = (out[k] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

function mdTable(obj: Record<string, number>): string {
  if (Object.keys(obj).length === 0) return '_none_';
  return ['| key | examples |', '| --- | ---: |', ...Object.entries(obj).map(([k, v]) => `| ${k} | ${v} |`)].join('\n');
}

function readClassTableRows(): { rows: Example[]; files: number; note: string } {
  const dataDir = path.join(ROOT, 'data');
  const files = fs.readdirSync(dataDir).filter(f => /^lexicon-.*-typos\.json$/u.test(f)).sort();
  const out: Example[] = [];
  const seen = new Set<string>();
  let loaded = 0;
  for (const file of files) {
    const full = path.join(dataDir, file);
    let parsed: any;
    try {
      parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch {
      continue;
    }
    const cls = String(parsed?.class ?? '').trim();
    const variants = parsed?.variants;
    if (!cls || !variants || typeof variants !== 'object') continue;
    loaded++;
    for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
      const forms = variants[bucket];
      if (!forms || typeof forms !== 'object') continue;
      for (const [form, entries] of Object.entries(forms)) {
        if (!Array.isArray(entries)) continue;
        for (const e of entries as Array<Record<string, any>>) {
          const text = String(e.variant ?? '').trim();
          if (!text) continue;
          const label = `route_to_class:${cls}`;
          const key = `${label}\u0000${text}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const rules = Array.isArray(e.rules) ? e.rules.map(String) : ['canonical'];
          const group = classSemanticGroup(cls, form);
          const script = e.script === 'Cyrillic' || e.script === 'Latin'
            ? e.script : scriptOf(text);
          const language = e.language === 'English' || e.language === 'Macedonian'
            ? e.language : (bucket === 'english' ? 'English' : languageOf(text));
          out.push({
            text,
            normalized_text: normalizeMc(text).toLowerCase(),
            state: classTableState(cls, form),
            slot_signature: '',
            verified_label: label,
            source: 'class_table',
            class: cls,
            structural_form: form,
            script,
            language,
            typo: rules.some(r => r !== 'canonical'),
            rules,
            semantic_group: group,
            split: 'train',
            provenance: `${path.relative(ROOT, full)}#${bucket}/${form}/${rules.join('+')}`,
          });
        }
      }
    }
  }
  return {
    rows: out,
    files: loaded,
    note: loaded === files.length
      ? `read ${loaded} class-table typo files from data/`
      : `read ${loaded}/${files.length} class-table typo files from data/`,
  };
}

function readVerifiedRouting(dbPath: string): { rows: Example[]; candidate: number; rejected: number; note: string } {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { rows: [], candidate: 0, rejected: 0, note: `DB not found (${dbPath ?? 'none'}); no verified labels exist yet.` };
  }
  let candidate = 0;
  let rejected = 0;
  const rows: Example[] = [];
  const db = new Database(dbPath, { readonly: true });
  try {
    const tableNames = new Set(db.prepare("select name from sqlite_master where type='table'").all().map((x: any) => x.name));
    if (!tableNames.has('router_decisions') || !tableNames.has('routing_interactions')) {
      return { rows, candidate, rejected, note: `DB ${dbPath} has no routing_interactions/router_decisions tables; no verified labels yet.` };
    }
    const statusRows = db.prepare(
      'SELECT verification_status AS status, COUNT(*) AS n FROM router_decisions GROUP BY verification_status',
    ).all() as Array<{ status: string; n: number }>;
    candidate = statusRows.find(r => r.status === 'candidate')?.n ?? 0;
    rejected = statusRows.find(r => r.status === 'rejected')?.n ?? 0;
    const verified = db.prepare(`
      SELECT i.text AS text, i.normalized_text AS normalized_text,
             i.fsm_state AS fsm_state, i.slot_signature AS slot_signature,
             i.outcome AS outcome,
             d.id AS decision_id, d.interaction_id AS interaction_id,
             d.router AS router, d.verified_label AS verified_label,
             d.verified_by AS verified_by, d.verified_at AS verified_at
      FROM router_decisions d
      JOIN routing_interactions i ON i.id = d.interaction_id
      WHERE d.verification_status = 'verified'
        AND d.verified_label IS NOT NULL
      ORDER BY d.id ASC
    `).all() as Array<Record<string, any>>;
    for (const r of verified) {
      if (!r.text || !r.verified_label) continue;
      const text = String(r.text);
      const label = String(r.verified_label);
      const normalized = String(r.normalized_text ?? normalizeMc(text)).toLowerCase();
      const group = `routing:${label}:${normalized}`;
      rows.push({
        text,
        normalized_text: normalized,
        state: String(r.fsm_state ?? 'unknown'),
        slot_signature: String(r.slot_signature ?? ''),
        verified_label: label,
        source: 'verified_routing_example',
        class: classOfLabel(label),
        structural_form: label,
        script: scriptOf(text),
        language: languageOf(text),
        typo: false,
        rules: ['operator_verified', `router:${String(r.router ?? 'unknown')}`, `verified_by:${String(r.verified_by ?? 'unknown')}`],
        semantic_group: group,
        split: 'train',
        provenance: `${dbPath}#router_decisions:${r.decision_id}`,
        interaction_id: Number(r.interaction_id),
        decision_id: Number(r.decision_id),
        router: String(r.router ?? 'unknown'),
        outcome: r.outcome == null ? null : String(r.outcome),
        verified_by: r.verified_by == null ? null : String(r.verified_by),
        verified_at: r.verified_at == null ? null : Number(r.verified_at),
      });
    }
  } finally {
    db.close();
  }
  return {
    rows,
    candidate,
    rejected,
    note: `read verified labels from ${dbPath}: verified=${rows.length}, candidate=${candidate}, rejected=${rejected}.`,
  };
}

/** Read verified case aliases from the case base when present. The current
 *  appliance DB has no cases/case_aliases tables, so this returns zero and
 *  says so instead of inventing aliases. */
function readVerifiedCaseAliases(dbPath: string): { rows: Example[]; note: string } {
  if (!dbPath || !fs.existsSync(dbPath)) return { rows: [], note: 'no DB; verified case aliases=0.' };
  const rows: Example[] = [];
  const db = new Database(dbPath, { readonly: true });
  try {
    const tableNames = new Set(db.prepare("select name from sqlite_master where type='table'").all().map((x: any) => x.name));
    const aliasTable = tableNames.has('case_aliases') ? 'case_aliases' : tableNames.has('aliases') ? 'aliases' : undefined;
    if (!tableNames.has('cases') || !aliasTable) {
      return { rows, note: `DB ${dbPath} has no cases/${'case_aliases'} tables; verified case aliases=0.` };
    }
    const caseCols = new Set((db.prepare('PRAGMA table_info(cases)').all() as Array<{ name: string }>).map(c => c.name));
    const aliasCols = new Set((db.prepare(`PRAGMA table_info(${aliasTable})`).all() as Array<{ name: string }>).map(c => c.name));
    const caseIdCol = ['id', 'case_id', 'caseId'].find(c => caseCols.has(c));
    const textCol = ['text', 'alias', 'phrase', 'utterance', 'question'].find(c => aliasCols.has(c));
    const aliasCaseCol = ['case_id', 'caseId', 'case', 'id_case'].find(c => aliasCols.has(c));
    const sourceCol = aliasCols.has('alias_source') ? 'alias_source' : undefined;
    if (!caseIdCol || !textCol || !aliasCaseCol) return { rows, note: `DB ${dbPath} case tables lack expected columns; verified case aliases=0.` };
    const caseRows = db.prepare(`SELECT * FROM cases${caseCols.has('status') ? " WHERE status = 'verified'" : ''}`).all() as Array<Record<string, any>>;
    const verifiedCases = new Map<number, Record<string, any>>();
    for (const c of caseRows) verifiedCases.set(Number(c[caseIdCol]), c);
    if (verifiedCases.size === 0) return { rows, note: `DB ${dbPath}: cases verified=0; verified case aliases=0.` };
    const query = `SELECT rowid AS __rowid, * FROM ${aliasTable}${sourceCol ? ` WHERE ${sourceCol} IS NOT NULL AND ${sourceCol} <> ''` : ''}`;
    const aliases = db.prepare(query).all() as Array<Record<string, any>>;
    for (const a of aliases) {
      const caseId = Number(a[aliasCaseCol]);
      const c = verifiedCases.get(caseId);
      const text = String(a[textCol] ?? '').trim();
      if (!c || !text) continue;
      const label = `route_to_case:${caseId}`;
      const aliasSource = sourceCol ? String(a[sourceCol] ?? '') : null;
      const group = `case:${caseId}`;
      rows.push({
        text,
        normalized_text: normalizeMc(text).toLowerCase(),
        state: String(c.state ?? c.fsm_state ?? 'unknown'),
        slot_signature: String(c.slot_signature ?? ''),
        verified_label: label,
        source: 'verified_case_alias',
        class: 'route_to_case',
        structural_form: aliasSource ?? 'alias',
        script: scriptOf(text),
        language: languageOf(text),
        typo: false,
        rules: ['verified_case_alias', `alias_source:${aliasSource ?? 'unknown'}`],
        semantic_group: group,
        split: 'train',
        provenance: `${dbPath}#${aliasTable}:${String(a.__rowid ?? a.id ?? '')}`,
        case_id: caseId,
        alias_source: aliasSource,
      });
    }
    return { rows, note: `read verified case aliases from ${dbPath}: cases=${verifiedCases.size}, aliases=${rows.length}.` };
  } finally {
    db.close();
  }
}

function readOperatorCorrections(dbPath: string): { rows: Example[]; note: string } {
  const rows: Example[] = [];
  const seen = new Set<string>();
  const add = (r: Example): void => {
    const key = `${r.source}\u0000${r.verified_label}\u0000${r.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(r);
  };
  const file = path.join(ROOT, 'training', 'operator-corrections.jsonl');
  let fileRows = 0;
  if (fs.existsSync(file)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
    lines.forEach((line, idx) => {
      let o: any;
      try { o = JSON.parse(line); } catch { return; }
      const text = String(o.text ?? '').trim();
      if (!text) return;
      const label = String(o.verified_label ?? `route_to_case:${String(o.class ?? 'unknown')}:${String(o.structural_form ?? 'unknown')}`);
      const normalized = normalizeMc(text).toLowerCase();
      const group = `operator:${String(o.class ?? 'unknown')}:${String(o.structural_form ?? label)}:${normalized}`;
      fileRows++;
      add({
        text,
        normalized_text: normalized,
        state: String(o.state ?? 'unknown'),
        slot_signature: String(o.slot_signature ?? ''),
        verified_label: label,
        source: 'operator_correction',
        class: String(o.class ?? classOfLabel(label)),
        structural_form: String(o.structural_form ?? label),
        script: scriptOf(text),
        language: languageOf(text),
        typo: false,
        rules: ['operator_correction', `verified_by:${String(o.verified_by ?? 'operator')}`],
        semantic_group: group,
        split: 'train',
        provenance: `training/operator-corrections.jsonl#${idx + 1}`,
        verified_by: o.verified_by == null ? null : String(o.verified_by),
        note: o.note == null ? null : String(o.note),
      });
    });
  }
  let dbRows = 0;
  if (dbPath && fs.existsSync(dbPath)) {
    const db = new Database(dbPath, { readonly: true });
    try {
      const tableNames = new Set(db.prepare("select name from sqlite_master where type='table'").all().map((x: any) => x.name));
      if (tableNames.has('curation_events') && tableNames.has('router_decisions') && tableNames.has('routing_interactions')) {
        const events = db.prepare(`
          SELECT e.id AS event_id, e.action AS action, e.label AS label, e.reason AS reason,
                 e.operator AS operator, e.created_at AS created_at,
                 d.id AS decision_id, d.interaction_id AS interaction_id, d.router AS router, d.verified_label AS verified_label,
                 d.verified_by AS verified_by, d.verified_at AS verified_at,
                 i.text AS text, i.normalized_text AS normalized_text,
                 i.fsm_state AS fsm_state, i.slot_signature AS slot_signature
          FROM curation_events e
          JOIN router_decisions d ON d.id = e.decision_id
          JOIN routing_interactions i ON i.id = d.interaction_id
          WHERE e.label IS NOT NULL AND e.label <> ''
          ORDER BY e.id ASC
        `).all() as Array<Record<string, any>>;
        for (const r of events) {
          const text = String(r.text ?? '').trim();
          const label = String(r.label ?? r.verified_label ?? '').trim();
          if (!text || !label) continue;
          const normalized = String(r.normalized_text ?? normalizeMc(text)).toLowerCase();
          const group = `routing:${label}:${normalized}`;
          dbRows++;
          add({
            text,
            normalized_text: normalized,
            state: String(r.fsm_state ?? 'unknown'),
            slot_signature: String(r.slot_signature ?? ''),
            verified_label: label,
            source: 'operator_correction',
            class: classOfLabel(label),
            structural_form: `curate:${String(r.action ?? 'unknown')}`,
            script: scriptOf(text),
            language: languageOf(text),
            typo: false,
            rules: ['operator_correction', `/curate:${String(r.action ?? 'unknown')}`, `operator:${String(r.operator ?? 'operator')}`],
            semantic_group: group,
            split: 'train',
            provenance: `${dbPath}#curation_events:${String(r.event_id)}`,
            interaction_id: Number(r.interaction_id ?? 0),
            decision_id: Number(r.decision_id ?? 0),
            router: String(r.router ?? 'unknown'),
            verified_by: r.verified_by == null ? null : String(r.verified_by),
            verified_at: r.verified_at == null ? null : Number(r.verified_at),
            note: r.reason == null ? null : String(r.reason),
          });
        }
      }
    } finally {
      db.close();
    }
  }
  return { rows, note: `operator corrections: file=${fileRows}, /curate DB=${dbRows}, unique=${rows.length}.` };
}

/** V1 enriched class examples (validated only) live under the same
 *  `route_to_class:<class>` namespace as the generated class tables. Candidate
 *  paraphrases and non-active (candidate/rejected/rolled-back) classes are
 *  never exported; the historical degraded classifier label is never used. */
function readEnrichedExchange(dbPath: string): { rows: Example[]; ids: number[]; note: string } {
  if (!dbPath || !fs.existsSync(dbPath)) return { rows: [], ids: [], note: 'no DB; enriched examples=0.' };
  let db: Database.Database | null = null;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(r => r.name));
    if (!tables.has('class_examples') || !tables.has('conversation_classes')) {
      return { rows: [], ids: [], note: 'class registry tables absent; enriched examples=0.' };
    }
    const raw = db.prepare(`
      SELECT ce.* FROM class_examples ce
      WHERE ce.validated = 1
        AND EXISTS (
          SELECT 1 FROM conversation_classes cc
          WHERE cc.class = ce.class AND cc.subclass = ce.subclass AND cc.status = 'active'
        )
      ORDER BY CASE ce.kind
                 WHEN 'original' THEN 0 WHEN 'paraphrase' THEN 1
                 WHEN 'context_negative' THEN 2 ELSE 3 END,
               ce.id ASC
    `).all() as Array<Record<string, any>>;
    const rows: Example[] = [];
    const ids: number[] = [];
    for (const r of raw) {
      const text = String(r.text ?? '').trim();
      const label = String(r.expected_label ?? '').trim();
      if (!text || !label) continue;
      const expectedClass = String(r.expected_class ?? '').trim();
      const cls = expectedClass === 'UNRESOLVED' ? 'abstain_unresolved' : expectedClass;
      let provenanceObj: Record<string, unknown> = {};
      try { provenanceObj = JSON.parse(String(r.provenance ?? '{}')) as Record<string, unknown>; } catch { /* keep empty */ }
      let ctxObj: Record<string, unknown> = {};
      try { ctxObj = JSON.parse(String(r.context ?? '{}')) as Record<string, unknown>; } catch { /* keep empty */ }
      const idsObj = provenanceObj.sourceRecordIds && typeof provenanceObj.sourceRecordIds === 'object'
        ? provenanceObj.sourceRecordIds as Record<string, number | null> : undefined;
      rows.push({
        text,
        normalized_text: String(r.normalized_text ?? normalizeMc(text).toLowerCase()),
        state: String(r.state ?? ''),
        slot_signature: String(r.sig ?? ''),
        verified_label: label,
        source: 'enriched_exchange',
        class: cls,
        structural_form: `exchange:${String(r.kind ?? 'example')}`,
        script: scriptOf(text),
        language: languageOf(text),
        typo: false,
        rules: [
          'enriched_exchange',
          `kind:${String(r.kind ?? 'example')}`,
          `confidence:${String(r.label_confidence ?? 'validated')}`,
          `source_class:${String(r.class ?? '')}/${String(r.subclass ?? '')}`,
        ],
        semantic_group: `enriched:${String(r.class ?? '')}:${String(r.kind ?? '')}:${normalizeMc(text).toLowerCase()}`,
        split: 'train',
        provenance: `${dbPath}#class_examples:${String(r.id)}`,
        subclass: String(r.subclass ?? ''),
        label_confidence: String(r.label_confidence ?? 'validated'),
        context: ctxObj,
        source_record_ids: idsObj,
        exchange_provenance: provenanceObj,
      });
      ids.push(Number(r.id));
    }
    return {
      rows, ids,
      note: `validated enriched examples=${rows.length} (candidate paraphrases excluded; non-active/rolled-back classes excluded).`,
    };
  } catch (e) {
    return { rows: [], ids: [], note: `enriched examples unreadable: ${(e as Error).message}` };
  } finally {
    db?.close();
  }
}

function markEnrichedExported(dbPath: string, ids: number[]): number {
  if (!ids.length || !dbPath || !fs.existsSync(dbPath)) return 0;
  let db: Database.Database | null = null;
  try {
    db = new Database(dbPath);
    const now = Date.now();
    const stmt = db.prepare('UPDATE class_examples SET batch_exported_at = ? WHERE id = ? AND batch_exported_at IS NULL');
    const tx = db.transaction((list: number[]) => {
      let n = 0;
      for (const id of list) n += stmt.run(now, id).changes;
      return n;
    });
    return tx(ids);
  } catch {
    return 0;
  } finally {
    db?.close();
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const dbArgIdx = args.indexOf('--db');
  const dbPath = dbArgIdx >= 0 ? args[dbArgIdx + 1] : defaultDbPath();
  const outArgIdx = args.indexOf('--out');
  const outDir = outArgIdx >= 0 ? path.resolve(args[outArgIdx + 1]) : path.join(ROOT, 'training');

  const classTables = readClassTableRows();
  const verified = readVerifiedRouting(dbPath);
  const aliases = readVerifiedCaseAliases(dbPath);
  const corrections = readOperatorCorrections(dbPath);
  const enriched = readEnrichedExchange(dbPath);

  // Deduplicate by source + label + text across the five sources.
  const rows: Example[] = [];
  const seen = new Set<string>();
  for (const group of [classTables.rows, verified.rows, aliases.rows, corrections.rows, enriched.rows]) {
    for (const r of group) {
      const key = `${r.source}\u0000${r.verified_label}\u0000${r.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(r);
    }
  }
  assignSemanticSplits(rows);

  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'class-table-training-set.jsonl');
  fs.writeFileSync(outPath, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  const enrichedMarked = markEnrichedExported(dbPath, enriched.ids);

  const total = rows.length;
  const perSource = counts(rows, 'source');
  const perSplit = counts(rows, 'split');
  const perClass = counts(rows, 'class');
  const perScript = counts(rows, 'script');
  const perLanguage = counts(rows, 'language');
  const NEW_CLASS_NAMES = [
    'find-the-house', 'rent-not-fee', 'discovery-vs-helpful', 'site-listing',
    'the-last-one', 'price-per-m2-list', 'region-filter',
    'platz-area', 'dbe-told-you', 'place-ring-house', 'which-neighborhood',
    'neighborhood-search', 'more-expensive', 'terminal-echo',
    'sold-or-withdrawn', 'named-entity', 'offered-follow-up',
    'find-the-property-helpful', 'prices-not-set-by-agency',
    'interrupted-serve', 'specific-property-info', 'fee-resistance',
    'availability-followup',
    'single-property-visit-ask',
    'fee-per-property-question', 'list-by-square-meters',
    'visit-protocol-for-the-set', 'one-more-to-serve',
    'the-next-two-when-there-is-one',
    'sale-rent-mismatch-correction', 'discovery-answer-understanding',
    'property-type-filter',
    'location-for-the-set', 'landmark-priority', 'multiple-questions-all-answered',
    'fee-nag-deterministic', 'fee-surprise', 'fee-nag-not-caught', 'owner-price-change',
    'owner-availability-not-caught', 'owner-term-confirmation', 'see-you-there-deterministic',
    'discovered-facts-memory', 'served-set-property-query', 'served-set-availability',
    'provision-ask-answer', 'two-properties-visit',
    'visit-calendar-term', 'price-change-nag',
    'visit-protocol-for-the-chosen-two', 'visit-for-the-chosen-set',
    'owner-answer-understanding', 'owner-availability-and-time',
    'owner-contact-source', 'owner-qa', 'agency-identity',
    'time-not-available-client-chooses', 'booking-without-confirmation',
  ];
  const newClasses = NEW_CLASS_NAMES.some(name => perClass[name] !== undefined);
  // Every class with no eval row is train-only by construction (one semantic
  // question group: splitting its variants would leak the question). Compute
  // the list; never hardcode a subset of it.
  const allClassNames = [...new Set(rows.map(r => r.class))].sort();
  const trainOnlyClasses = allClassNames.filter(c => !rows.some(r => r.class === c && r.split === 'eval'));
  // Report by SEMANTIC QUESTION GROUP (class + group), the unit the split must
  // keep atomic. The splitter scopes by source too; when a group appears in a
  // second source it must still land in the SAME split, and that is checked here.
  const groupMap = new Map<string, { className: string; group: string; rows: number; splits: Set<string> }>();
  for (const r of rows) {
    const key = `${r.class}\u0000${r.semantic_group}`;
    const g = groupMap.get(key) ?? { className: r.class, group: r.semantic_group, rows: 0, splits: new Set<string>() };
    g.rows++;
    g.splits.add(r.split);
    groupMap.set(key, g);
  }
  const groupRows = [...groupMap.values()].sort((a, b) =>
    a.className.localeCompare(b.className) || a.group.localeCompare(b.group));
  const groupsInBothSplits = groupRows.filter(g => g.splits.size > 1).length;

  const report = [
    '# Class-table and verified-label local-router training set',
    '',
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    '',
    `File: \`training/class-table-training-set.jsonl\` — **${total} examples**.`,
    '',
    'Sources:',
    '- `class_table` — generated class tables (structural form × lexicon variant × script × language × typo variant).',
    '- `verified_routing_example` — `router_decisions` with `verification_status = \'verified\'` joined to `routing_interactions`.',
    '- `verified_case_alias` — verified case base aliases (`cases.status = \'verified\'`, alias `alias_source`).',
    '- `operator_correction` — `/curate` events and `training/operator-corrections.jsonl`.',
    '- `enriched_exchange` — validated class-level examples from `LEARN_EXCHANGE` (same `route_to_class:<class>` namespace; candidates/non-active excluded).',
    '',
    `Class tables: ${classTables.note}.`,
    `Routing DB: ${verified.note}`,
    `Case base: ${aliases.note}`,
    `Operator corrections: ${corrections.note}`,
    `Enriched exchange: ${enriched.note}`,
    `Enriched rows marked for next classifier batch: ${enrichedMarked}.`,
    `Candidate backlog (not in training): ${verified.candidate}. Rejected decisions (audit/negatives, not in training): ${verified.rejected}.`,
    `New classes present: ${newClasses ? 'yes' : 'no'} (${NEW_CLASS_NAMES.join(', ')}).`,
    '',
    '## Counts per source',
    mdTable(perSource),
    '',
    '## Counts per split',
    mdTable(perSplit),
    '',
    '## Counts per class',
    mdTable(perClass),
    '',
    '## Counts per script',
    mdTable(perScript),
    '',
    '## Counts per language',
    mdTable(perLanguage),
    '',
    '## Counts per label',
    mdTable(counts(rows, 'verified_label')),
    '',
    '## Split rule',
    'Deterministic semantic-group split: distinct `semantic_group` values are scoped per class/source, sorted by FNV-1a hash, and about 15% (at least one when a class has two or more groups) go to eval. All script, language and typo variants of the same question — and all aliases of the same case — share one semantic group and stay in one split. No random row split.',
    '',
    `Semantic groups: ${groupRows.length}. Groups in both splits: ${groupsInBothSplits}.`,
    '',
    `Classes with no eval rows (only one semantic question group in this build): ${trainOnlyClasses.length ? trainOnlyClasses.join(', ') : 'none'}. They stay train-only: splitting variants of the same question would leak that question across train/eval.`,
    '',
    '## Train/eval split by semantic question group',
    '',
    ['| class | semantic_group | split | rows |', '| --- | --- | --- | ---: |',
      ...groupRows.map(g => `| ${g.className} | ${g.group} | ${[...g.splits].join('/')} | ${g.rows} |`)].join('\n'),
    '',
  ].join('\n');
  const reportPath = path.join(outDir, 'class-table-training-set-report.md');
  fs.writeFileSync(reportPath, report);
  console.log(`wrote ${total} examples → ${path.relative(ROOT, outPath)}`);
  console.log(`report → ${path.relative(ROOT, reportPath)}`);
  console.log(JSON.stringify({
    total, candidate_backlog: verified.candidate, rejected: verified.rejected,
    per_source: perSource,
    per_split: perSplit,
    per_class_new: Object.fromEntries(Object.entries(perClass).filter(([k]) =>
      NEW_CLASS_NAMES.includes(k))),
    per_script: perScript,
    per_language: perLanguage,
    per_label: counts(rows, 'verified_label'),
  }, null, 2));
}

main();
