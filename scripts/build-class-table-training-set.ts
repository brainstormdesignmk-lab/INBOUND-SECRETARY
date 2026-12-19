/**
 * Build the V2 local-router training set for the V1 continuation classes.
 *
 * Sources:
 *  - class tables: data/lexicon-<class>-typos.json (Classes 13–16)
 *  - verified routing examples: router_decisions with verification_status =
 *    'verified' in the V2 DB (V2_DB_PATH, or --db <path>), when present
 *  - verified case aliases: cases.status = 'verified' + case_aliases, when the
 *    V2 DB is present
 *  - operator corrections: training/operator-corrections.jsonl
 *
 * Output: training/class-table-training-set.jsonl (one example per line) and
 * training/class-table-training-set-report.md (counts per class, script,
 * language, source, split). The split is deterministic by semantic question
 * group (no random split, no paraphrase leakage).
 *
 * This builds DATA for the future local router; it does not train a model.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { normalizeMc } from '../src/llm/normalize';
import { canonicalFold, tokensOf } from '../src/llm/variants';

const ROOT = path.resolve(__dirname, '..');
const CLASSES = ['today-visit', 'day-memory', 'property-match', 'list-sort', 'place-stock'] as const;

type TypoRow = { variant: string; rules: string[]; script: string; language: string };
type TypoFile = { class: string; rules: string[]; variants: Record<string, Record<string, TypoRow[]>> };
type LexiconFile = { class: string; variants: Record<string, Record<string, string[]>> };

interface Example {
  text: string;
  normalized_text: string;
  state: string;
  slot_signature: string;
  verified_label: string;
  source: 'class_table' | 'verified_routing_example' | 'verified_case_alias' | 'operator_correction';
  class: string;
  structural_form: string;
  script: 'Cyrillic' | 'Latin' | 'unknown';
  language: 'Macedonian' | 'English' | 'unknown';
  typo: boolean;
  rules: string[];
  semantic_group: string;
  split: 'train' | 'eval';
  provenance: string;
}

const FORM_POLICY: Record<string, Record<string, { state: string; slot: string; label: string }>> = {
  'today-visit': {
    today: { state: 'visit_scheduling', slot: 'day=today;oneTurn=false', label: 'class:today-visit:today' },
    today_at_time: { state: 'visit_scheduling', slot: 'day=today;time=HH:MM;oneTurn=true;operatorNotified=true', label: 'class:today-visit:today_at_time' },
    today_period: { state: 'visit_scheduling', slot: 'day=today;period=afternoon|evening|noon;oneTurn=true', label: 'class:today-visit:today_period' },
  },
  'day-memory': {
    day_statement: { state: 'presentation', slot: 'visitDayMemory={dateIso,dayLabel}', label: 'class:day-memory:day_statement' },
    clock_followup: { state: 'visit_scheduling', slot: 'day=remembered;time=HH:MM;oneTurn=true', label: 'class:day-memory:clock_followup' },
    day_confirmation: { state: 'visit_scheduling', slot: 'day=confirmed;time=existing;oneTurn=true', label: 'class:day-memory:day_confirmation' },
  },
  'property-match': {
    type: { state: 'discovery', slot: 'type=house|flat|studio|business|plac', label: 'class:property-match:type' },
    type_region: { state: 'presentation', slot: 'type=house;region=Католичка|Центар;propertyId=50', label: 'class:property-match:type_region' },
    previous_ref: { state: 'presentation', slot: 'recall=houseNearCatholicChurch;propertyId=50', label: 'class:property-match:previous_ref' },
    availability: { state: 'closing', slot: 'propertyId=50;ask=availability', label: 'class:property-match:availability' },
    info: { state: 'presentation', slot: 'propertyId=50;ask=info', label: 'class:property-match:info' },
  },
  'list-sort': {
    price_asc: { state: 'presentation', slot: 'sortKey=price;sortDir=asc;context=rent', label: 'class:list-sort:price_asc' },
    price_desc: { state: 'presentation', slot: 'sortKey=price;sortDir=desc;context=rent', label: 'class:list-sort:price_desc' },
    sqm_asc: { state: 'presentation', slot: 'sortKey=sqm;sortDir=asc;context=rent', label: 'class:list-sort:sqm_asc' },
    sqm_desc: { state: 'presentation', slot: 'sortKey=sqm;sortDir=desc;context=rent', label: 'class:list-sort:sqm_desc' },
    rate_asc: { state: 'presentation', slot: 'sortKey=rate;sortDir=asc;context=rent', label: 'class:list-sort:rate_asc' },
    rate_desc: { state: 'presentation', slot: 'sortKey=rate;sortDir=desc;context=rent', label: 'class:list-sort:rate_desc' },
  },
  'place-stock': {
    availability: { state: 'closing', slot: 'propertyId=50;ask=availability', label: 'class:place-stock:availability' },
    info: { state: 'presentation', slot: 'propertyId=50;ask=info', label: 'class:place-stock:info' },
  },
};

function compactKey(text: string): string {
  return tokensOf(text).join('');
}

/** Deterministic 85/15 split by semantic group (FNV-1a). */
function splitFor(group: string): 'train' | 'eval' {
  let h = 0x811c9dc5;
  for (const ch of group) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 100) < 15 ? 'eval' : 'train';
}

function readJson<T>(file: string): T | undefined {
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function classTableExamples(): Example[] {
  const out: Example[] = [];
  for (const cls of CLASSES) {
    const typoFile = readJson<TypoFile>(path.join(ROOT, 'data', `lexicon-${cls}-typos.json`));
    const lexFile = readJson<LexiconFile>(path.join(ROOT, 'data', `lexicon-${cls}.json`));
    if (!typoFile) throw new Error(`missing data/lexicon-${cls}-typos.json`);
    const policy = FORM_POLICY[cls];
    for (const [bucket, forms] of Object.entries(typoFile.variants)) {
      for (const [form, rows] of Object.entries(forms)) {
        const pol = policy[form];
        if (!pol) throw new Error(`no training policy for ${cls}/${form}`);
        const bases = lexFile?.variants?.[bucket]?.[form] ?? [];
        for (const row of rows) {
          // Map each typo/script row to its base lexical variant so all
          // paraphrase/typo variants of the same question share one split.
          const rowKey = compactKey(row.variant);
          const base = bases.find(b => compactKey(b) === rowKey
            || canonicalFold(b).replace(/\s+/gu, '') === rowKey);
          const semanticGroup = `${cls}:${form}:${bucket}:${base ? compactKey(base) : rowKey}`;
          out.push({
            text: row.variant,
            normalized_text: normalizeMc(row.variant).toLowerCase(),
            state: pol.state,
            slot_signature: pol.slot,
            verified_label: pol.label,
            source: 'class_table',
            class: cls,
            structural_form: form,
            script: (row.script === 'Cyrillic' || row.script === 'Latin') ? row.script : (/[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(row.variant) ? 'Cyrillic' : 'Latin'),
            language: (row.language === 'English' || row.language === 'Macedonian') ? row.language : (bucket === 'english' ? 'English' : 'Macedonian'),
            typo: row.rules.some(r => r !== 'canonical'),
            rules: row.rules,
            semantic_group: semanticGroup,
            split: splitFor(semanticGroup),
            provenance: `data/lexicon-${cls}-typos.json`,
          });
        }
      }
    }
  }
  return out;
}

function operatorCorrectionExamples(): Example[] {
  const file = path.join(ROOT, 'training', 'operator-corrections.jsonl');
  if (!fs.existsSync(file)) return [];
  const out: Example[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const s = line.trim();
    if (!s || s.startsWith('//')) continue;
    const r = JSON.parse(s) as Record<string, string>;
    const cls = r.class ?? 'unknown';
    const form = r.structural_form ?? 'unknown';
    const group = `operator:${cls}:${form}:${r.verified_label ?? ''}`;
    out.push({
      text: r.text,
      normalized_text: normalizeMc(r.text).toLowerCase(),
      state: r.state ?? 'unknown',
      slot_signature: r.slot_signature ?? '',
      verified_label: r.verified_label ?? '',
      source: 'operator_correction',
      class: cls,
      structural_form: form,
      script: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(r.text) ? 'Cyrillic' : 'Latin',
      language: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(r.text) ? 'Macedonian' : 'Latin',
      typo: false,
      rules: ['operator'],
      semantic_group: group,
      split: splitFor(group),
      provenance: 'training/operator-corrections.jsonl',
    });
  }
  return out;
}

function v2DbExamples(dbPath: string | undefined): { routing: Example[]; aliases: Example[]; note: string } {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { routing: [], aliases: [], note: `V2 DB not found (${dbPath ?? 'V2_DB_PATH not set'}); verified_routing_example/verified_case_alias counts are 0.` };
  }
  const db = new Database(dbPath, { readonly: true });
  const routing: Example[] = [];
  const aliases: Example[] = [];
  const tableNames = new Set(db.prepare("select name from sqlite_master where type='table'").all().map((x: any) => x.name));
  const tableCols = (t: string): Set<string> => new Set(db.prepare(`pragma table_info(${t})`).all().map((x: any) => x.name));
  if (tableNames.has('router_decisions') && tableNames.has('routing_interactions')) {
    const dc = tableCols('router_decisions');
    const ic = tableCols('routing_interactions');
    const textCol = ['text', 'user_text', 'message_text', 'raw_text', 'question_text'].find(c => ic.has(c));
    const joinCol = ic.has('id') ? 'i.id = d.interaction_id' : undefined;
    if (textCol && joinCol) {
      const rows = db.prepare(`select i.${textCol} as text, d.verified_label as label, d.decision as decision, d.id as id
        from router_decisions d join routing_interactions i on ${joinCol}
        where d.verification_status = 'verified' and d.verified_label is not null`).all() as any[];
      for (const r of rows) {
        if (!r.text || !r.label) continue;
        const label = String(r.label);
        const mid = label.lastIndexOf(':');
        const cls = label.startsWith('route_to_case:') ? 'v2_case' : 'v2_abstain';
        const form = mid >= 0 ? label.slice(mid + 1) : label;
        const group = `routing:${label}:${String(r.text).toLowerCase()}`;
        routing.push({
          text: String(r.text),
          normalized_text: normalizeMc(String(r.text)).toLowerCase(),
          state: 'unknown',
          slot_signature: '',
          verified_label: label,
          source: 'verified_routing_example',
          class: cls,
          structural_form: form,
          script: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(String(r.text)) ? 'Cyrillic' : 'Latin',
          language: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(String(r.text)) ? 'Macedonian' : 'unknown',
          typo: false,
          rules: ['router_decision'],
          semantic_group: group,
          split: splitFor(group),
          provenance: `${dbPath}#router_decisions:${r.id}`,
        });
      }
    }
  }
  if (tableNames.has('cases') && tableNames.has('case_aliases')) {
    const cc = tableCols('cases');
    const ac = tableCols('case_aliases');
    const qCol = ['question_text', 'question', 'text', 'title'].find(c => cc.has(c));
    const aCol = ['alias_text', 'text', 'alias'].find(c => ac.has(c));
    const statusCol = cc.has('status') ? 'c.status' : '1';
    const hasId = cc.has('id') && ac.has('case_id');
    if (qCol && aCol && hasId) {
      const rows = db.prepare(`select c.id as case_id, c.${qCol} as question_text, a.${aCol} as alias_text, ${ac.has('alias_source') ? 'a.alias_source' : "'unknown'"} as alias_source
        from case_aliases a join cases c on c.id = a.case_id where ${statusCol} = 'verified'`).all() as any[];
      for (const r of rows) {
        if (!r.alias_text) continue;
        const label = `route_to_case:${r.case_id}`;
        const group = `case_alias:${r.case_id}:${String(r.alias_text).toLowerCase()}`;
        aliases.push({
          text: String(r.alias_text),
          normalized_text: normalizeMc(String(r.alias_text)).toLowerCase(),
          state: 'unknown',
          slot_signature: '',
          verified_label: label,
          source: 'verified_case_alias',
          class: 'v2_case',
          structural_form: 'alias',
          script: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(String(r.alias_text)) ? 'Cyrillic' : 'Latin',
          language: /[А-яЃѓќЌќЉљЊњЏџЅѕЈј]/u.test(String(r.alias_text)) ? 'Macedonian' : 'unknown',
          typo: false,
          rules: [`alias_source:${r.alias_source ?? 'unknown'}`],
          semantic_group: group,
          split: splitFor(group),
          provenance: `${dbPath}#case_aliases:${r.case_id}`,
        });
      }
    }
  }
  db.close();
  return { routing, aliases, note: `read V2 DB ${dbPath}` };
}


/** Fallback when the V2 DB (router_decisions / cases) is not built yet in the
 *  workspace: the operator-reviewed routing fixture and the previously
 *  verified class training sets are the verified examples that exist on disk.
 *  The report names this fallback explicitly. */
function reviewedRoutingFallback(): Example[] {
  const file = path.join(ROOT, 'tests', 'fixtures', 'turn-eval-reviewed.jsonl');
  if (!fs.existsSync(file)) return [];
  const out: Example[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const s = line.trim();
    if (!s || s.startsWith('//')) continue;
    const r = JSON.parse(s) as Record<string, string>;
    if (!r.text || !r.expect) continue;
    const label = r.expect === 'FALLTHROUGH' || r.expect === 'STAY'
      ? 'abstain_unknown' : `route_to_case:${r.expect}`;
    const group = `reviewed_route:${label}:${String(r.text).toLowerCase()}`;
    out.push({
      text: r.text,
      normalized_text: normalizeMc(r.text).toLowerCase(),
      state: 'reviewed',
      slot_signature: '',
      verified_label: label,
      source: 'verified_routing_example',
      class: 'reviewed_route',
      structural_form: r.expect,
      script: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(r.text) ? 'Cyrillic' : 'Latin',
      language: /[А-яЃѓЌќЉљЊњЏџЅѕЈј]/u.test(r.text) ? 'Macedonian' : 'unknown',
      typo: false,
      rules: ['operator_reviewed'],
      semantic_group: group,
      split: splitFor(group),
      provenance: `tests/fixtures/turn-eval-reviewed.jsonl (reviewed ${r.reviewed ?? ''})`,
    });
  }
  return out;
}

function verifiedAliasFallback(): Example[] {
  const dir = path.join(ROOT, 'data', 'training');
  if (!fs.existsSync(dir)) return [];
  const out: Example[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('-training.jsonl')) continue;
    const file = path.join(dir, name);
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const s = line.trim();
      if (!s || s.startsWith('//')) continue;
      const r = JSON.parse(s) as Record<string, any>;
      if (r.verification_status !== 'verified') continue;
      // One canonical alias per structural form; typo twins stay in the
      // class_table source and must not be counted twice as aliases.
      if (!Array.isArray(r.rules) || !(r.rules.length === 1 && r.rules[0] === 'canonical')) continue;
      const cls = name.replace(/-training\.jsonl$/u, '');
      const form = String(r.form ?? 'unknown');
      const label = `route_to_case:${cls}:${form}`;
      const group = `verified_alias:${label}:${String(r.text).toLowerCase()}`;
      out.push({
        text: String(r.text),
        normalized_text: normalizeMc(String(r.text)).toLowerCase(),
        state: 'presentation',
        slot_signature: String(r.expected_resolution ?? ''),
        verified_label: label,
        source: 'verified_case_alias',
        class: cls,
        structural_form: form,
        script: r.script === 'Cyrillic' ? 'Cyrillic' : 'Latin',
        language: r.language === 'English' ? 'English' : 'Macedonian',
        typo: false,
        rules: [`alias_source:${r.verified_by ?? 'v1_class_table_verified'}`],
        semantic_group: group,
        split: splitFor(group),
        provenance: `data/training/${name} (${r.verified_by ?? 'verified'})`,
      });
    }
  }
  return out;
}

function counts(rows: Example[], key: keyof Example): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = String(r[key]);
    out[k] = (out[k] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

function mdTable(obj: Record<string, number>): string {
  return ['| key | examples |', '| --- | ---: |', ...Object.entries(obj).map(([k, v]) => `| ${k} | ${v} |`)].join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  const dbArgIdx = args.indexOf('--db');
  const v2DbPath = dbArgIdx >= 0 ? args[dbArgIdx + 1] : process.env.V2_DB_PATH ?? path.join(ROOT, 'data', 'v2.db');
  const classRows = classTableExamples();
  const corrections = operatorCorrectionExamples();
  const v2 = v2DbExamples(v2DbPath);
  const routing = v2.routing.length > 0 ? v2.routing : reviewedRoutingFallback();
  const aliases = v2.aliases.length > 0 ? v2.aliases : verifiedAliasFallback();
  const rows = [...classRows, ...routing, ...aliases, ...corrections];

  const outDir = path.join(ROOT, 'training');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'class-table-training-set.jsonl');
  fs.writeFileSync(outPath, rows.map(r => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));

  const total = rows.length;
  const report = [
    '# V1 continuation class-table training set',
    '',
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    '',
    `File: \`training/class-table-training-set.jsonl\` — **${total} examples**.`,
    '',
    'This is the DATA for the future V2 local router (Phase 3.5); it is not the model.',
    'Every row carries: `text`, `state`, `slot_signature`, `verified_label`, `source`.',
    `Sources: class_table=${classRows.length}, verified_routing_example=${routing.length}, verified_case_alias=${aliases.length}, operator_correction=${corrections.length}.`,
    '',
    `V2 DB note: ${v2.note}`,
    v2.routing.length === 0 ? 'Fallback routing source: tests/fixtures/turn-eval-reviewed.jsonl (operator-reviewed routes; V2 DB absent).' : '',
    v2.aliases.length === 0 ? 'Fallback case-alias source: canonical rows of data/training/*-training.jsonl (verified class phrasings; V2 DB absent).' : '',
    '',
    '## Counts per source',
    mdTable(counts(rows, 'source')),
    '',
    '## Counts per split',
    mdTable(counts(rows, 'split')),
    '',
    '## Counts per class',
    mdTable(counts(rows, 'class')),
    '',
    '## Counts per script',
    mdTable(counts(rows, 'script')),
    '',
    '## Counts per language',
    mdTable(counts(rows, 'language')),
    '',
    '## Counts per class × split',
    mdTable(counts(rows, 'class')),
    '',
    '## Split rule',
    'Deterministic FNV-1a hash of `semantic_group` (class × structural form × bucket × canonical base variant;',
    'operator corrections by class/form/label). All typo/script variants of one question share a group and stay in',
    'one split, so there is no paraphrase leakage between train and eval. No random split.',
    '',
  ].join('\n');
  const reportPath = path.join(outDir, 'class-table-training-set-report.md');
  fs.writeFileSync(reportPath, report);
  console.log(`wrote ${total} examples → ${path.relative(ROOT, outPath)}`);
  console.log(`report → ${path.relative(ROOT, reportPath)}`);
  console.log(JSON.stringify({
    total,
    per_source: counts(rows, 'source'),
    per_split: counts(rows, 'split'),
    per_class: counts(rows, 'class'),
    per_script: counts(rows, 'script'),
    per_language: counts(rows, 'language'),
  }, null, 2));
}

main();
