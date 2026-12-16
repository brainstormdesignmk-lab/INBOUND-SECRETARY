/**
 * THE LEXICON QUERY (Part B/C §1).
 *
 * Reads the V1 sources and writes one lexicon file per class:
 *   data/lexicon-set-markers.json
 *   data/lexicon-landmarks.json
 *   data/lexicon-answer-forms.json
 *   data/lexicon-comparison.json
 *   data/lexicon-distance.json
 *
 * Sources (runbook §1.1):
 *   • the detectors          src/llm/deterministic.ts
 *   • the street / POI feed   the offline map (data/skopje-pois.db via src/geo)
 *   • the bank seeds          data/tui.db (bank_examples, bank_variants)
 *   • AGENTS.md
 *   • the drift log           data/route-drift-*.jsonl
 *   • the chat_log            data/tui.db (chat_log)
 *   • the test fixtures       tests/*.test.ts
 *
 * The grammar terminals (src/llm/variantGrammar.ts) are the structural forms.
 * Every variant that the sources actually hold is added as an "observed"
 * variant; nothing is invented. If a form has no variant in the sources it is
 * listed once with the structural form itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { CLASS_DEFS, type ClassDef } from '../src/llm/variantGrammar';
import {
  TRANSLITERATION, DIACRITIC_OMISSION, canonicalFold, tokensOf,
} from '../src/llm/variants';
import { classifyAnswerForm, detectPromiseAnswer } from '../src/llm/answerForms';
import { normalizeMc } from '../src/llm/normalize';
import { isCityLevelPlace, isSettlementPlace, poiNameCoversClientWords } from '../src/handlers/inbound';
import { loadConfig } from '../src/config';
import { Db } from '../src/store/db';
import { LandmarkService } from '../src/geo/landmarks';
import { OfflineMapStore } from '../src/geo/offlineMap';

const ROOT = process.cwd();

function readText(p: string): string {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch { return ''; }
}

function exists(p: string): boolean {
  try { return fs.existsSync(p); } catch { return false; }
}

// ── The sources ──────────────────────────────────────────────────────────────
const detectorsSrc = readText('src/llm/deterministic.ts');
const agentsMd = readText('AGENTS.md');
const testFiles = fs.readdirSync(path.join(ROOT, 'tests')).filter(f => f.endsWith('.test.ts'));
const testsRaw = testFiles.map(f => readText(`tests/${f}`)).join('\n');
// The test fixtures are the STRING LITERALS the tests pin, never the source
// code around them (a regex source line is not a client phrase).
const testStrings: string[] = [];
for (const m of testsRaw.matchAll(/'((?:\\.|[^'\\\n]){2,120})'|"((?:\\.|[^"\\\n]){2,120})"|`((?:\\.|[^`\\\n]){2,120})`/gu)) {
  const s = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\n/gu, ' ').trim();
  if (s.length < 2 || /[\\|{}()\[\]+*?^$]/.test(s)) continue;
  testStrings.push(s);
}
// AGENTS.md field phrases: the quoted / backticked phrases only.
const agentsPhrases: string[] = [];
for (const m of agentsMd.matchAll(/`([^`\n]{2,70})`|«([^»\n]{2,70})»|"([^"\n]{2,70})"/gu)) {
  const s = (m[1] ?? m[2] ?? m[3] ?? '').trim();
  if (s.length >= 2) agentsPhrases.push(s);
}

const driftTexts: string[] = [];
const dataDir = path.join(ROOT, 'data');
for (const f of fs.readdirSync(dataDir).filter(x => /^route-drift-.*\.jsonl$/.test(x))) {
  const body = fs.readFileSync(path.join(dataDir, f), 'utf8');
  for (const line of body.split('\n')) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line) as { text?: string };
      if (typeof j.text === 'string' && j.text.length <= 120) driftTexts.push(j.text);
    } catch { /* one bad line is skipped */ }
  }
}

let chatTexts: string[] = [];
let bankTexts: string[] = [];
try {
  const db = new Database(path.join(ROOT, 'data', 'tui.db'), { readonly: true });
  chatTexts = (db.prepare('SELECT user_text AS t FROM chat_log').all() as Array<{ t: string }>)
    .map(r => r.t).filter(t => typeof t === 'string' && t.length <= 120);
  const bankV = db.prepare('SELECT text AS t FROM bank_variants').all() as Array<{ t: string }>;
  bankTexts.push(...bankV.map(r => r.t).filter(t => typeof t === 'string'));
  try {
    const rows = db.prepare('SELECT * FROM bank_examples').all() as Array<Record<string, unknown>>;
    for (const row of rows) {
      for (const v of Object.values(row)) {
        if (typeof v === 'string' && v.length <= 120) bankTexts.push(v);
      }
    }
  } catch { /* optional table */ }
  db.close();
} catch { /* db not present in a bare checkout */ }

// The offline map feed (streets + POIs).
let mapNames: string[] = [];
try {
  const geoReal = fs.realpathSync(path.join(ROOT, 'src', 'geo'));
  const candidates = [
    path.resolve(geoReal, '..', '..', 'data', 'skopje-pois.db'),
    path.join(ROOT, 'data', 'skopje-pois.db'),
  ];
  const dbPath = candidates.find(p => exists(p) && fs.statSync(p).size > 0);
  if (dbPath) {
    const mdb = new Database(dbPath, { readonly: true });
    const streets = mdb.prepare("SELECT DISTINCT street AS n FROM addresses WHERE length(street) >= 3").all() as Array<{ n: string }>;
    const pois = mdb.prepare("SELECT DISTINCT name AS n FROM pois WHERE length(name) >= 3").all() as Array<{ n: string }>;
    mapNames = [...new Set([...streets.map(r => r.n), ...pois.map(r => r.n)])];
    mdb.close();
  }
} catch { /* map absent */ }

// A resolver over the SHIPPED map: an observed landmark phrase enters the
// lexicon only when the map can resolve its anchor — a client's tail word
// ("со", "на овие") or a non-place is not a landmark terminal.
let mapResolves: ((name: string) => boolean) | undefined;
try {
  const cfg = loadConfig();
  const om = new OfflineMapStore(cfg.skopjePoisDb);
  if (om.available) {
    const lm = new LandmarkService(new Db(':memory:'), { osm: false, offlineMap: om });
    // A landmark anchor is a PLACE ON THE MAP, not a city (isCityLevelPlace) or
    // a naselba (isSettlementPlace: CENTAR/SKOPJE SEVER are areas, not
    // landmarks), and the map row must cover the client's own words (so
    // «РАМПА КИСЕЛА ВОДА» trims to «РАМПА», never the whole tail).
    mapResolves = (name: string) => {
      const hit = lm.findPlace(name);
      return !!hit && !isCityLevelPlace(hit.type) && !isSettlementPlace(hit.type)
        && poiNameCoversClientWords(name, hit.name, hit.type);
    };
  }
} catch { /* map absent: observed landmark rows stay as read */ }

const sourceCounts = {
  detectors_lines: detectorsSrc.split('\n').length,
  agents_md_lines: agentsMd.split('\n').length,
  tests_files: testFiles.length,
  drift_lines: driftTexts.length,
  chat_rows: chatTexts.length,
  bank_rows: bankTexts.length,
  feed_names: mapNames.length,
};

function scriptOf(text: string): 'Cyrillic' | 'Latin' {
  return /[\u0400-\u04FF]/u.test(text) ? 'Cyrillic' : 'Latin';
}

// Unambiguous English markers ONLY: short words shared with Macedonian Latin
// (to, of, is, are, it, that, one, and, for) would misclassify Macedonian.
const EN_WORDS = /(?<![\p{L}\p{N}])(?:the|these|those|all|both|two|three|four|five|near|close|which|what|show|them|yes|no|compare|comparison|list|price|prices|flats?|properties|from|only|just|but|him|book|please|per|square|metre|meter|where|how)(?![\p{L}\p{N}])/iu;

function bucketOf(text: string): 'cyrillic' | 'latin' | 'english' {
  if (scriptOf(text) === 'Cyrillic') return 'cyrillic';
  return EN_WORDS.test(text) ? 'english' : 'latin';
}

type Variants = Record<'cyrillic' | 'latin' | 'english', Record<string, string[]>>;
const TERMINAL_COUNT: Record<string, number> = {};
function defTerminals(bucket: 'cyrillic' | 'latin' | 'english', form: string): number {
  return TERMINAL_COUNT[`${bucket}|${form}`] ?? 0;
}
type Observed = Record<string, Array<{ variant: string; form: string; script: string; language: string; source: string }>>;

function makeVariants(def: ClassDef): Variants {
  const out: Variants = { cyrillic: {}, latin: {}, english: {} };
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of def.structural_forms) {
      out[bucket][form] = [...(def.lexical[bucket][form] ?? [])];
      TERMINAL_COUNT[`${bucket}|${form}`] = out[bucket][form]!.length;
    }
  }
  return out;
}

const OBS_CAP = 8;
function addObserved(
  variants: Variants,
  observed: Observed,
  bucket: 'cyrillic' | 'latin' | 'english',
  form: string,
  variant: string,
  source: string,
  recordIfListed = false,
): void {
  const v = variant.trim().replace(/^[,.;:!?]+|[,.;:!?]+$/gu, '').slice(0, 70);
  if (!v || v.length < 2) return;
  const list = variants[bucket][form];
  if (!list) return;
  const seen = observed[source] ?? (observed[source] = []);
  const key = `${bucket}|${form}|${v.toLowerCase()}`;
  if (seen.some(o => `${bucket}|${o.form}|${o.variant.toLowerCase()}` === key)) return;
  const norm = v.toLowerCase();
  const inList = list.some(x => x.toLowerCase() === norm);
  if (!inList) {
    // At most four observed variants per form bucket beyond the grammar's own
    // terminals — the lexicon stays the grammar plus the field's own additions.
    if (list.length >= defTerminals(bucket, form) + 4) return;
    if (Object.values(variants).some(b => Object.values(b).some(arr => arr.some(x => x.toLowerCase() === norm)))) return;
    list.push(v);
  } else if (!recordIfListed) return;
  if (seen.length < OBS_CAP) {
    const isCyr = scriptOf(v) === 'Cyrillic';
    const lang = bucket === 'english' ? 'English' : 'Macedonian';
    seen.push({ variant: v, form, script: isCyr ? 'Cyrillic' : 'Latin', language: lang, source });
  }
}

// A field phrase only: no code, no test name, no newline, short.
function natural(t: string): boolean {
  if (!t || t.length > 48) return false;
  if (/[\n\r_|<>@#*~\\]|capture|assert|fixture|https?:|test\b|\brule\b|\bsection\b/iu.test(t)) return false;
  const n = t.split(/\s+/u).filter(Boolean).length;
  return n >= 1 && n <= 8;
}

function extractSetMarkers(variants: Variants, observed: Observed, texts: string[], source: string): void {
  const re = /(?<![\p{L}\p{N}])(?:овие|тие|сите|на\s+сите|становите|становиве|недвижностите|недвижностиве|двата|двете|трите|четирите|петте|both|these\s+(?:flats?|three|two|four|properties)|all(?:\s+(?:of\s+(?:them|these)|the\s+flats?|three|two|four))?|the\s+(?:flats|properties|listings)|those\s+flats?|this|that|two|three|four|five)(?![\p{L}\p{N}])/giu;
  const formOf = (m: string): string => {
    const t = m.toLowerCase();
    if (/\d|два|две|три|четири|пет|two|three|four|five|both/.test(t)) {
      if (/(овие|тие|these|those|all|сите)/.test(t)) return 'combination';
      return 'numeral';
    }
    if (/(станови|недвижност|the\s+flats|the\s+properties|the\s+listings)/.test(t)) return 'definite';
    if (/(сите|all)/.test(t)) return 'quantifier';
    return 'demonstrative';
  };
  for (const text of texts) {
    for (const mm of text.matchAll(re)) {
      const m = mm[0];
      const bucket = bucketOf(m);
      addObserved(variants, observed, bucket, formOf(m), m, source);
    }
  }
}

function extractAnswerForms(variants: Variants, observed: Observed, texts: string[], source: string): void {
  for (const text of texts) {
    const t = text.trim();
    if (t.length === 0 || t.length > 32 || !natural(t) || tokensOf(t).length > 4) continue;
    if (/\d{2,}/.test(t)) {
      // Only the class-table fixture's flat numbers ride as observed answer
      // variants (a phone number or a price is not a member pick).
      const nums = numbersOf(t);
      if (nums.some(n => ![66, 74, 78].includes(n))) continue;
    }
    if (detectPromiseAnswer(t)) {
      addObserved(variants, observed, bucketOf(t), 'promised_answer', t, source);
      continue;
    }
    const form = classifyAnswerForm(t);
    if (form === 'unrelated') continue;
    addObserved(variants, observed, bucketOf(t), form, t, source);
  }
}

function numbersOf(t: string): number[] {
  return [...t.matchAll(/(?<!\d)(\d{1,5})(?!\d)/gu)].map(m => Number(m[1]));
}

function extractComparison(variants: Variants, observed: Observed, texts: string[], source: string): void {
  const re = /(?:споредб|спореди|sporedb|sporedi|compare|comparison|цена\s+за\s+(?:м[²2]|квадрат)|по\s+(?:м[²2]|квадрат)|per\s+(?:square\s+)?(?:metre|meter|m[²2])|list\s+of\s+flats|листа\s+(?:на|со)\s+(?:станови|цени)|цена\s+за\s+м)/iu;
  for (const text of texts) {
    const t = text.trim();
    if (!t || t.length > 80 || !natural(t) || tokensOf(t).length > 9 || !re.test(t)) continue;
    // A COMPARISON/LIST/"the set" PHRASE ONLY: a bare rate question about one
    // named flat ("КОЛКУ Е ЦЕНАТА НА 47 ПО КВАДРАТ") is the single-subject lane.
    const hasRef = /(?:споредб|според|spored|compare|comparison|листа|list\b|излистај)/iu.test(t)
      || /(?:овие|тие|сите|становиве|двете|двата|трите|четирите|these|those|all|both|the\s+flats)/iu.test(t);
    if (!hasRef) continue;
    const stripped = t.replace(/м[²2]|m[²2]|квадрат(?:ен)?|square\s+met(?:re|er)|by\s+price/giu, ' ');
    const stray = [...stripped.matchAll(/\d{1,5}/gu)].map(m => Number(m[0])).filter(n => ![2, 3, 4].includes(n));
    if (stray.length > 0) continue;
    const low = t.toLowerCase();
    let form = 'comparison_command';
    if (/(листа|list\b|излистај)/iu.test(low)) form = 'list_ask';
    else if (/(овие|cite|these|all|сите)\s*(?:четири|4|four)/iu.test(low) || /(?:четири|4|four)\s*(?:по|by|per|flats|становништ)/iu.test(low)) form = 'set_4';
    else if (/(овие|these|all|сите)\s*(?:три|3|three)/iu.test(low) || /(?:три|3|three)\s*(?:по|by|per|flats|стана)/iu.test(low)) form = 'set_3';
    else if (/(овие|these|all|сите|двете|both)\s*(?:два|2|two)/iu.test(low) || /(?:два|two|both)\s*(?:по|by|per|flats)/iu.test(low)) form = 'set_2';
    addObserved(variants, observed, bucketOf(t), form, t, source);
  }
}

function extractDistance(variants: Variants, observed: Observed, texts: string[], source: string): void {
  // A distance FOLLOW-UP points at the row: a deictic (тој/тоа/that one/the
  // one) or a which-ask. A plain search ("site sto se do 2km od") is not one.
  const deicticOrWhich = /(?:^|[\s,.;])(?:тој|тоа|toj|toa|that\s+one|the\s+one|that\s+flat|the\s+flat|which\s+(?:flat|one)|koj\s+(?:e\s+)?toj)(?![\p{L}\p{N}])/iu;
  const hasFrom = /(?<![\p{L}\p{N}])(?:od|од|from)(?![\p{L}\p{N}])/iu;
  const distUnit = /\d+(?:[.,]\d+)?\s*(?:km|км|metri|метри|meter|metres|meters|m|м)(?![\p{L}\p{N}])/iu;
  for (const text of texts) {
    const t = text.trim();
    if (!t || t.length > 80 || !natural(t) || tokensOf(t).length > 9) continue;
    if (!deicticOrWhich.test(t) || !hasFrom.test(normLike(t)) || !(distUnit.test(t) || !/\d/.test(t))) continue;
    if (/\d/.test(t) && !distUnit.test(t)) continue;
    const low = t.toLowerCase();
    const hasNum = /\d/.test(low);
    let form = 'anchor_distance';
    if (hasNum) {
      if (/^(?:што|what|kade|where)/iu.test(low)) form = 'distance_question';
      else if (/(?:^|[\s,.;])(?:кој|која|koj|which)(?![\p{L}\p{N}])/iu.test(low)) form = 'which_distance';
      else form = 'deictic_distance';
    }
    addObserved(variants, observed, bucketOf(t), form, t, source);
  }
}

function normLike(t: string): string {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/gu, '');
}

// ── Fee scaling / fee arithmetic (the 13:25 class) ─────────────────────────
// The field and test fixtures hold these arithmetic phrasings. Only the ones
// that belong to the arithmetic lane are added: a complaint/resistance phrase
// belongs to the nag ladder (the detector vetoes it) and an amount-only fee
// question belongs to fee.amount (feeAmount claim), so neither can be a class
// table row whose expected answer is the multiplication confirmation.
function extractFeeScaling(variants: Variants, observed: Observed, texts: string[], source: string): void {
  const reject = /(?:skapo|скапо|mnogu|многу|мој\s*џеб|moj\s*djeb|na\s*gladno|на\s*гладно|ne\s*sakam|не\s*сакам|ne\s*mi\s*se|не\s*ми\s*се|zosto|зошто|naplakj|наплаќ|nikoj|никој|ne\s*ocek|не\s*очек|prevara|превара|premnogu|премногу|цена|цени|cena|ceni|кирија|kirija|m2|м2|квадрат|kvadrat|спалн|spaln|провизи|provizi|напла|napla|земат|zemat|земете|zemete|пари|pari|\.ask\b|visit\.confirm|se\s*soglasuvam|се\s*согласувам|ќе\s*плат|ke\s*plat|ауу|auu|леле|lele|вау|vau|смешно|smesno)/iu;
  const flatCyr = '(?:станови|стана|станов|куќи|куќа|недвижности|недвижност)';
  const visitCyr = '(?:посети|посета|посетам|посетувам|разгледување|разгледам|гледање|гледам|видам)';
  const numCyr = '(?:2|3|4|5|10|20|два|две|три|четири|пет|десет|дваесет)';
  const amountNum = '(?:300|500|1000|1500|2000|2500|3000|5000|10000)';
  const amountRe = new RegExp(`(?<![\\d.,])${amountNum}(?![\\d.,])`, 'u');
  const countFlatCyr = new RegExp(`(?<![\\d.,])${numCyr}(?![\\d.,])[\\s,.;:!?-]*${flatCyr}`, 'u');
  const countVisitCyr = new RegExp(`(?<![\\d.,])${numCyr}(?![\\d.,])[\\s,.;:!?-]*${visitCyr}`, 'u');
  const bareVisitCountCyr = /(?:ако|if|ako)\s+(?:посетам|разгледам|видам|гледам)\s+(?:\d{1,2}|два|две|три|четири|пет|десет|дваесет)\b/u;
  const perUnitCyr = /(?:(?:по|за)\s*(?:секој|секоја|секое)\s*(?:стан|недвижност|посета|разгледување|куќ)|по\s*(?:стан|недвижност|посета|разгледување|куќ)|(?:секој|секоја|секое)\s*(?:стан|недвижност|посета|куќ)|за\s*(?:посетата|разгледување))/u;
  const countFlatEn = /(?<![\d.,])(?:2|3|4|5|10|20|two|three|four|five|ten|twenty)\s*(?:flats?|properties|apartments?)/iu;
  const countVisitEn = /(?<![\d.,])(?:2|3|4|5|10|20|two|three|four|five|ten|twenty)\s*(?:visits?|viewings?)/iu;
  const perUnitEn = /\b(?:per|each|every)\s+(?:flat|property|apartment|unit|visit|viewing)\b|\bfor\s+the\s+(?:visit|viewing)\b/iu;
  const multCyr = new RegExp(`(?<![\\d.,])${numCyr}(?![\\d.,])[\\s,.;:!?-]*[×x*][\\s,.;:!?-]*${amountNum}(?![\\d.,])`, 'u');
  const multEn = /(?<![\d.,])(?:2|3|4|5|10|20|two|three|four|five|ten|twenty)\s*[×x*]\s*\d{3,5}(?![\d.,])/iu;
  for (const text of texts) {
    const t = text.trim();
    if (!t || t.length > 70 || !natural(t) || tokensOf(t).length > 10) continue;
    if (reject.test(t)) continue;
    const eur = /(\d{2,6})\s*(?:евра|евр|евро|evra|evr|eur|€)/iu.exec(t);
    if (eur && Number(eur[1]) > 100) continue;
    if (/[\n\r]/u.test(t) || /[a-z]\.[a-z]/i.test(t)) continue;
    if (/\b(?:assert|equal|test|expect|function|const|return)\b/i.test(t)) continue;
    const cyr = normalizeMc(t);
    const raw = t.toLowerCase();
    const flat = countFlatCyr.test(cyr) || countFlatEn.test(raw);
    const visit = countVisitCyr.test(cyr) || countVisitEn.test(raw);
    const perUnit = perUnitCyr.test(cyr) || perUnitEn.test(raw);
    const howMuch = /колку/u.test(cyr) || /\bhow\s+much\b/iu.test(raw);
    const conditional = /(?:^|[^\p{L}])ако(?![^\p{L}])/u.test(cyr) || /\bif\b/iu.test(raw);
    const amount = amountRe.test(t);
    const bareVisit = bareVisitCountCyr.test(cyr);
    const multiplication = multCyr.test(cyr) || multEn.test(raw);
    const ok = (amount && (flat || visit))
      || (conditional && (flat || bareVisit))
      || (howMuch && flat)
      || (perUnit && amount)
      || multiplication;
    if (!ok) continue;
    let form: string;
    if (visit && !flat && !howMuch && !perUnit) form = 'n_visits';
    else if (multiplication) form = 'n_times_fee';
    else if (perUnit) {
      const visitOnly = /(?:посета|poseta|visit|viewing|разгледување|razgleduvanje)/iu.test(t)
        && !/(?:секој\s*стан|sekoj\s*stan|по\s*стан|po\s*stan|per\s+(?:flat|property|apartment)|недвижност|nedvizhnost)/iu.test(t);
      if (/for\s+the\s+(?:visit|viewing)|за\s*посетата|za\s*posetata|за\s*разгледување/iu.test(t)) form = 'for_the_visit';
      else if (visitOnly) form = 'per_visit';
      else if (/(?:each|секо[јјае]|sekoj|sekoja|sekoe)/iu.test(t)
        && !/(?:per\s+(?:flat|property)|по\s*стан|po\s*stan|по\s*недвижност|po\s*nedvizhnost)/iu.test(t)) form = 'each_flat';
      else form = 'per_flat';
    }
    else if (howMuch) {
      form = /(?:станови|стана|flats?)\s*(?:колку|kolku|how\s+much)/iu.test(t) ? 'for_n_flats_how_much' : 'how_much_for_n_flats';
    }
    else if (conditional) form = 'if_i_look_at_n_flats';
    else form = 'n_flats_total';
    addObserved(variants, observed, bucketOf(t), form, t, source, true);
  }
}

function extractLandmarks(variants: Variants, observed: Observed, texts: string[], source: string, feedNames: string[], mapResolves?: (name: string) => boolean): void {
  const preps: Array<[string, RegExp]> = [
    ['kaj+landmark', /(?<![\p{L}\p{N}])(?:кај|kaj)\s+/iu],
    ['do+landmark', /(?<![\p{L}\p{N}])(?:до|do)\s+/iu],
    ['blizu+landmark', /(?<![\p{L}\p{N}])(?:близу|blizu)\s+/iu],
    ['pokraj+landmark', /(?<![\p{L}\p{N}])(?:покрај|pokraj)\s+/iu],
    ['near+landmark', /(?<![\p{L}\p{N}])(?:near|next\s+to)\s+/iu],
    ['close_to+landmark', /(?<![\p{L}\p{N}])(?:close\s+to)\s+/iu],
  ];
  // Index the feed names by their canonical fold for prefix lookup.
  const feedByFold = new Map<string, string>();
  for (const n of feedNames) {
    const k = canonicalFold(n);
    if (k.length >= 4 && !feedByFold.has(k)) feedByFold.set(k, n);
  }
  for (const text of texts) {
    for (const [form, re] of preps) {
      const m = re.exec(text);
      if (!m) continue;
      const tail = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 48);
      const toks = tokensOf(tail).slice(0, 4);
      // Keep the longest prefix of the tail that a feed name covers (at least
      // one word), or the first 1-2 words when the feed has no row (still a
      // phrase the client typed).
      let picked = '';
      let matchedFeed = false;
      for (let len = toks.length; len >= 1; len--) {
        const prefix = toks.slice(0, len).join(' ');
        for (const k of feedByFold.keys()) {
          if (k === prefix || k.startsWith(prefix + ' ') || prefix.startsWith(k + ' ')) {
            picked = tail.trim().split(/\s+/u).slice(0, Math.min(len, 3)).join(' ');
            matchedFeed = true;
            break;
          }
        }
        if (picked) break;
      }
      // Observed landmark phrases are kept only when the anchor matches a
      // feed name — a bare preposition + grammar word is not a landmark.
      if (!matchedFeed || !picked) continue;
      const words = (m[0] + picked).split(/\s+/u);
      while (words.length > 2 && /^(?:со|so|дали|dali|и|i|или|ili|на|na|во|vo|за|za|од|od|до|do|е|e|ли|li)$/iu.test(words[words.length - 1]!)) words.pop();
      const phrase = words.join(' ').replace(/[,.!?;:]+$/u, '').trim();
      if (phrase.length > 48 || /\d/.test(phrase) || !natural(phrase)) continue;
      let outPhrase = phrase;
      if (mapResolves) {
        const prepWords = m[0].trim().split(/\s+/u).length;
        const anchorWords = phrase.split(/\s+/u).slice(prepWords);
        let resolvedN = 0;
        for (let n = anchorWords.length; n >= 1; n--) {
          if (mapResolves(anchorWords.slice(0, n).join(' '))) { resolvedN = n; break; }
        }
        if (resolvedN === 0) continue;
        outPhrase = [...phrase.split(/\s+/u).slice(0, prepWords), ...anchorWords.slice(0, resolvedN)].join(' ');
      }
      addObserved(variants, observed, bucketOf(outPhrase), form, outPhrase, source);
    }
  }
}

function extractLandmarkAnchors(feedNames: string[]): string[] {
  const def = CLASS_DEFS['landmarks']!;
  const phrases = [
    ...Object.values(def.lexical.cyrillic).flat(),
    ...Object.values(def.lexical.latin).flat(),
    ...Object.values(def.lexical.english).flat(),
  ];
  const byFold = new Map<string, string>();
  for (const n of feedNames) {
    const k = canonicalFold(n);
    if (k.length >= 4 && !byFold.has(k)) byFold.set(k, n);
  }
  const found = new Set<string>();
  for (const p of phrases) {
    const toks = tokensOf(p);
    for (let i = 0; i < toks.length; i++) {
      for (let len = 1; len <= 4 && i + len <= toks.length; len++) {
        const key = toks.slice(i, i + len).join(' ');
        const name = byFold.get(key);
        if (name) found.add(name);
      }
    }
  }
  return [...found].slice(0, 40);
}

// ── Build and write ──────────────────────────────────────────────────────────
const observedByClass: Record<string, Observed> = {};
// Observed extraction reads the FIELD texts (drift, chat_log, bank seeds).
// The test fixtures and AGENTS.md contribute the pinned phrases that match a
// grammar terminal exactly (verified below), never their prose or code.
const sourceTexts: Array<{ texts: string[]; source: string }> = [
  { texts: driftTexts, source: 'drift' },
  { texts: chatTexts, source: 'chat_log' },
  { texts: bankTexts, source: 'bank_seeds' },
];
let fixtureTermHits = 0;
for (const def of Object.values(CLASS_DEFS)) {
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of def.structural_forms) {
      for (const phrase of def.lexical[bucket][form] ?? []) {
        if (testsRaw.includes(phrase)) fixtureTermHits++;
        else if (agentsPhrases.some(p => p.includes(phrase))) fixtureTermHits++;
      }
    }
  }
}
// The detectors contribute the literal vocabulary terminals: verify each
// terminal is present in the detector source and report the count.
let detectorTermHits = 0;
for (const def of Object.values(CLASS_DEFS)) {
  for (const phrase of [...Object.values(def.lexical.cyrillic).flat(), ...Object.values(def.lexical.latin).flat()]) {
    if (detectorsSrc.includes(phrase)) detectorTermHits++;
  }
}

let feedAnchors: string[] = [];
// Optional fast path while iterating a new class: LEXICON_ONLY=fee-scaling.
// Default (unset) builds every class exactly as before.
const onlyClass = process.env.LEXICON_ONLY;
for (const [cls, def] of Object.entries(CLASS_DEFS)) {
  if (onlyClass && cls !== onlyClass) continue;
  const variants = makeVariants(def);
  const observed: Observed = {};
  for (const { texts, source } of sourceTexts) {
    if (cls === 'set-markers') extractSetMarkers(variants, observed, texts, source);
    else if (cls === 'answer-forms') extractAnswerForms(variants, observed, texts, source);
    else if (cls === 'comparison') extractComparison(variants, observed, texts, source);
    else if (cls === 'distance') extractDistance(variants, observed, texts, source);
    else if (cls === 'landmarks') extractLandmarks(variants, observed, texts, source, mapNames, mapResolves);
    else if (cls === 'fee-scaling') extractFeeScaling(variants, observed, texts, source);
  }
  if (cls === 'fee-scaling') {
    extractFeeScaling(variants, observed, testStrings, 'tests');
    extractFeeScaling(variants, observed, agentsPhrases, 'AGENTS.md');
  }
  // The zero-variant rule: a structural form with NO variant in ANY script or
  // language is listed once with the structural form as the variant.
  const zeroForm = (form: string): boolean =>
    (['cyrillic', 'latin', 'english'] as const).every(b => (variants[b][form] ?? []).length === 0);
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    for (const form of def.structural_forms) {
      if (zeroForm(form)) variants[bucket][form] = [form];
    }
  }
  const out: Record<string, unknown> = {
    class: def.class,
    structural_forms: def.structural_forms,
    variants,
    transliteration: {
      standard: TRANSLITERATION.standard,
      variants: TRANSLITERATION.variants,
    },
    diacritic_omission: DIACRITIC_OMISSION,
    colloquial: def.colloquial,
    inflections: def.inflections,
    sources: sourceCounts,
    observed,
  };
  if (cls === 'landmarks') {
    feedAnchors = extractLandmarkAnchors(mapNames);
    out.anchors = feedAnchors;
  }
  fs.writeFileSync(path.join(ROOT, def.file), JSON.stringify(out, null, 2) + '\n');
  const counts: Record<string, Record<string, number>> = {};
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    counts[bucket] = {};
    for (const form of def.structural_forms) counts[bucket]![form] = variants[bucket][form]!.length;
  }
  observedByClass[cls] = observed;
  console.log(`[lexicon] ${def.file}: ${def.structural_forms.length} structural forms`);
  for (const bucket of ['cyrillic', 'latin', 'english'] as const) {
    console.log(`  ${bucket}: ` + def.structural_forms.map(f => `${f}=${counts[bucket]![f]}`).join(' '));
  }
}

console.log('[lexicon] sources:', JSON.stringify(sourceCounts), `detector_term_hits=${detectorTermHits} fixture_term_hits=${fixtureTermHits} test_strings=${testStrings.length} agents_phrases=${agentsPhrases.length}`);
if (feedAnchors.length) console.log(`[lexicon] landmarks feed anchors: ${feedAnchors.length}`);
void CLASS_DEFS;
