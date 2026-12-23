import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import dotenv from 'dotenv';

// Lina's secrets live OUTSIDE the project: ~/.lina/lina.env (mode 600, her own keys —
// separate from ANA's ~/.ana/ana.env). A .env* file in the project CWD crashes the
// Freebuff CLI terminal broker (its --env-file loader needs Node >= 20.6; this box runs
// 18.20), so the bot must never depend on one. Real process env (pm2/systemd) wins.
dotenv.config({ path: path.join(os.homedir(), '.lina', 'lina.env') });

export interface AppConfig {
  port: number;
  groqApiKey: string;
  groqModel: string;
  groqModelClassify: string;
  personaTemp: number;
  ownerTypingDelayMs: number; // owner "typing" window before Lina relays (Enter bypasses)
  clientTypingDelayMs: number; // client "typing" window before Lina replies (follow-ups reset, Enter flushes)
  classifyTemp: number;
  /** THE LEARNED-ROUTE TIER (docs/classifier-build-runbook.md, Phase 2):
   *  'off' = today's behaviour, 'shadow' = look up and record agreement but
   *  let the remote classifier serve, 'serve' = an ACTIVE exact match decides.
   *  A kill switch must exist before a learned tier serves anything. */
  routesMode: 'off' | 'shadow' | 'serve';
  /** THE LOCAL MODEL TIER (Phase 4): 'off' | 'shadow' | 'serve'. Separate
   *  switch from the route table so either tier can be withdrawn alone. */
  localMode: 'off' | 'shadow' | 'serve';
  /** JSON weight file. An absent file disables the tier (a normal state). */
  localModelPath: string;
  /** Below this confidence the local tier ABSTAINS to the remote classifier.
   *  Never 0: an uncalibrated model that always answers is the failure mode. */
  localConfidenceFloor: number;
  /** Hard deadline for ONE classifier verdict. The measured p90 was 22.5 s and
   *  the max 396 s (nine Gemini attempts x three keys, then Groq): a client
   *  waiting six minutes for an intent label is an appliance defect. On expiry
   *  the verdict is STAY + `degraded`, which the ledger counts, instead of a
   *  silent STAY that looks like a decision. */
  classifyTimeoutMs: number;
  /** Absolute budget for ONE responder turn's model work — the arbiter menu
   *  pick, the dynamic generation and the prose call share it, and every leaf
   *  client receives it as `deadlineAt` (CompleteOpts). On expiry the turn
   *  serves its code-built answer instead of waiting out the provider ladder:
   *  the 2026-12-07 TUI log had a stalled key burning 3 × 60 s per attempt
   *  AFTER the turn was answered, then rotating to the next key for six more. */
  respondTimeoutMs: number;
  topP: number;
  topK: number;
  maxTokens: number;
  llmProvider: 'gemini' | 'groq' | 'hybrid';
  geminiApiKey: string;
  geminiApiKey2: string;
  geminiApiKey3: string;
  /** The FULL per-machine Gemini key pool: GEMINI_API_KEY + GEMINI_API_KEY_2
   *  + GEMINI_API_KEY_3 + any GEMINI_API_KEY_4..N present in the env. Each
   *  atom owns its own pool in its own ~/.lina/lina.env (the piece-5
   *  rotator contract: add keys to an atom's env, never to code). */
  geminiKeyPool: string[];
  geminiModel: string;
  geminiModelClassify: string;
  viberToken: string;
  viberWebhookUrl: string;
  viberSenderName: string;
  viberSenderAvatar: string;
  propertyDataUrl: string;
  publicSiteUrl: string; // customers' public property pages — feed gives only /property/<uuid>
  dbPath: string;
  minDelayMs: number;
  maxDelayMs: number;
  simFast: boolean;
  chatTtlMinutes: number;
  monthlyInitiatedLimit: number;
  maxHistory: number;
  agentDefaultPhone: string;
  ownerCheckTimeoutMinutes: number;
  negotiationCap: number;
  ownerAgentMode: 'local' | 'deferred'; // local = instant verdicts (sim), deferred = wait for /owner or Hermes
  hermesWriteUrl: string;  // private Supabase edge function that updates the price (Lovable)
  hermesAddressWriteUrl: string; // same, for the owner-corrected ADDRESS (Turn 0 of the visit protocol)
  /** Client-capture sync (operator brief 2026-12-22): pushes a captured client
   *  lead (name + phone + criteria) into the web app customer_leads table
   *  (/clients). Derived from HERMES_WRITE_URL when not set explicitly. */
  hermesLeadWriteUrl: string;
  /** Base URL of the public property pages the lead notice links to. */
  leadSiteUrl: string;
  hermesLandmarksWriteUrl: string; // edge function that writes the RANKED landmark list per property
  hermesToken: string;     // shared admin token the function checks (x-admin-token by default)
  hermesAuthHeader: string; // request header carrying the token
  googleMapsApiKey: string; // Google Geocoding + Places key — landmark resolution (free tier suffices)
  googleMapsEnabled: boolean; // false = skip Google Maps layer (use offline map instead)
  osmEnabled: boolean; // false = skip live OSM layer (Nominatim + Overpass)
  viberOperatorId: string;  // agency operator's Viber id — visit-protocol logs go here
  hermesLlmBaseUrl: string; // Hermes' own reasoning LLM (NVIDIA NIM, OpenAI-compatible)
  hermesLlmApiKey: string;
  hermesLlmModel: string;
  skopjePoisDb: string;    // offline OSM map (named POIs + addresses) — the resolver's local geo engine
  linaApiUrl: string;      // public base URL of Lina's /hermes/v1 API (Hermes on another machine)
  ownerBusPollMs: number;  // how often the owner agent polls the events bus for answers
  localBackupUrl: string;  // local fallback REST server (HP620) — when Supabase is down, edge functions read from here
  linaId: string;          // this instance's relay identity (LINA-1); envelope botId must match
  relayToken: string;      // dedicated ATOM4<->LINA relay auth (X-Relay-Token), NOT a Viber credential
  viberOutboundMode: 'direct' | 'relay'; // direct = Bot API from this machine (default); relay = queue replies to the ATOM4 /outbound lane
  viberClient: string;     // relay-outbound queue name (viber1|viber2|viber3) — which phone bridge serves this instance
}

const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

/** Canonical location of the offline map DB.
 *
 *  WHY this is not `path.join(process.cwd(), 'data', 'skopje-pois.db')`:
 *  the DB lives WITH the map repo (maps-realestate/data), wired into this
 *  project as the symlink `src/geo` — but this repo also carried a stale COPY
 *  at data/skopje-pois.db. A TUI started from this cwd silently loaded the
 *  stale map ([db:283d447b]) while production ran the real one, which is
 *  exactly the "why do landmarks differ on my machine" bug. Resolve through
 *  the symlink (realpath), so the answer follows the geo code itself and
 *  never the cwd; fall back to the repo-local path only when nothing else
 *  exists. */
export function canonicalPoisDb(cwd: string = process.cwd()): string | undefined {
  const candidates: string[] = [];
  try {
    // src/geo is a symlink to <maps-repo>/src/geo → <maps-repo>/data/
    const geoReal = fs.realpathSync(path.join(__dirname, 'geo'));
    candidates.push(path.resolve(geoReal, '..', '..', 'data', 'skopje-pois.db'));
  } catch { /* no geo module next to us (compiled dist) — use the fallbacks */ }
  candidates.push(path.resolve(__dirname, '..', 'data', 'skopje-pois.db'));
  candidates.push(path.join(cwd, 'data', 'skopje-pois.db'));
  return candidates.find(p => fs.existsSync(p));
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const cfg: AppConfig = {
    port: num(process.env.PORT, 8080),
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'qwen/qwen3.6-27b',
    groqModelClassify: process.env.GROQ_MODEL_CLASSIFY || 'openai/gpt-oss-20b',
    personaTemp: num(process.env.PERSONA_TEMP, 0.8),
    ownerTypingDelayMs: num(process.env.OWNER_TYPING_DELAY_MS, 30_000),
    clientTypingDelayMs: num(process.env.CLIENT_TYPING_DELAY_MS, 30_000),
    classifyTemp: num(process.env.CLASSIFY_TEMP, 0.2),
    routesMode: ((): 'off' | 'shadow' | 'serve' => {
      const v = (process.env.LINA_ROUTES || 'off').toLowerCase();
      return v === 'serve' || v === 'shadow' ? v : 'off';
    })(),
    localMode: ((): 'off' | 'shadow' | 'serve' => {
      const v = (process.env.LINA_LOCAL || 'off').toLowerCase();
      return v === 'serve' || v === 'shadow' ? v : 'off';
    })(),
    localModelPath: process.env.LINA_LOCAL_MODEL || path.join(process.cwd(), 'data', 'route-model.json'),
    localConfidenceFloor: num(process.env.LINA_LOCAL_FLOOR, 0.72),
    classifyTimeoutMs: num(process.env.CLASSIFY_TIMEOUT_MS, 8_000),
    respondTimeoutMs: num(process.env.RESPOND_TIMEOUT_MS, 30_000),
    topP: num(process.env.TOP_P, 0.95),
    topK: num(process.env.TOP_K, 40),
    maxTokens: num(process.env.MAX_TOKENS, 1024),
    llmProvider: (process.env.LLM_PROVIDER as AppConfig['llmProvider']) || 'hybrid',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiApiKey2: process.env.GEMINI_API_KEY_2 || '',
    geminiApiKey3: process.env.GEMINI_API_KEY_3 || '',
    // The open-ended pool: the three documented slots first (position-stable
    // labels 'gemini:1..3'), then ANY GEMINI_API_KEY_<N> with N ≥ 4 that
    // exists — so "make enough keys for each atom to never starve" is an env
    // edit, not a code change. Blank values are skipped; _10 sorts after _9.
    geminiKeyPool: [
      process.env.GEMINI_API_KEY,
      process.env.GEMINI_API_KEY_2,
      process.env.GEMINI_API_KEY_3,
      ...Object.entries(process.env)
        .map(([k, v]) => ({ n: /^GEMINI_API_KEY_(\d+)$/.exec(k)?.[1], v }))
        .filter((e): e is { n: string; v: string } => !!e.n && Number(e.n) >= 4 && !!e.v)
        .sort((a, b) => Number(a.n) - Number(b.n))
        .map(e => e.v),
    ].filter((k): k is string => !!k),
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
    geminiModelClassify: process.env.GEMINI_MODEL_CLASSIFY || 'gemini-3.6-flash',
    viberToken: process.env.VIBER_TOKEN || '',
    viberWebhookUrl: process.env.VIBER_WEBHOOK_URL || '',
    viberSenderName: process.env.VIBER_SENDER_NAME || 'Lina',
    viberSenderAvatar: process.env.VIBER_SENDER_AVATAR || '',
    propertyDataUrl: process.env.PROPERTY_DATA_URL ||
      'https://qkgioqotxjxffiaufgwd.supabase.co/functions/v1/public-properties?format=json',
    publicSiteUrl: process.env.PUBLIC_SITE_URL || 'https://preview--home-scan-search.lovable.app',
    dbPath: process.env.DB_PATH || path.join(process.cwd(), 'data', 'lina.db'),
    minDelayMs: num(process.env.MIN_DELAY_MS, 800),
    maxDelayMs: num(process.env.MAX_DELAY_MS, 2200),
    simFast: process.env.SIM_FAST === '1',
    chatTtlMinutes: num(process.env.CHAT_TTL_MINUTES, 60),
    monthlyInitiatedLimit: num(process.env.MONTHLY_INITIATED_LIMIT, 9500),
    maxHistory: num(process.env.MAX_HISTORY, 20),
    agentDefaultPhone: process.env.AGENT_DEFAULT_PHONE || '076247467',
    ownerCheckTimeoutMinutes: num(process.env.OWNER_CHECK_TIMEOUT_MINUTES, 30),
    negotiationCap: num(process.env.NEGOTIATION_CAP, 3),
    ownerAgentMode: (process.env.OWNER_AGENT_MODE as AppConfig['ownerAgentMode']) || 'deferred',
    hermesWriteUrl: process.env.HERMES_WRITE_URL || '',
    // The address endpoint is derived from the price one when not set explicitly
    // (same hub, different path) — so an atom that already points at the hub
    // needs no new env var, and an explicit HERMES_ADDRESS_WRITE_URL wins.
    hermesAddressWriteUrl: process.env.HERMES_ADDRESS_WRITE_URL
      || (process.env.HERMES_WRITE_URL || '').replace(/\/ingest\/[a-z-]+$/, '/ingest/address'),
    // The lead endpoint is the same Supabase functions hub: derive it from the
    // price function URL (`.../functions/v1/update-property-price` →
    // `.../functions/v1/save-customer-lead`), an explicit env var wins.
    hermesLeadWriteUrl: process.env.HERMES_LEAD_WRITE_URL
      || (process.env.HERMES_WRITE_URL || '').replace(/\/update-property-price\/?$/, '/save-customer-lead'),
    leadSiteUrl: process.env.LEAD_SITE_URL || 'https://www.metropolis-realestate.de5.net',
    hermesLandmarksWriteUrl: process.env.HERMES_LANDMARKS_WRITE_URL || '',
    hermesToken: process.env.HERMES_TOKEN || '',
    hermesAuthHeader: process.env.HERMES_AUTH_HEADER || 'x-admin-token',
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
    googleMapsEnabled: process.env.GOOGLE_MAPS_ENABLED !== 'false', // default: enabled
    osmEnabled: process.env.OSM_ENABLED !== 'false', // default: enabled
    viberOperatorId: process.env.VIBER_OPERATOR_ID || '',
    hermesLlmBaseUrl: process.env.HERMES_LLM_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    hermesLlmApiKey: process.env.HERMES_LLM_API_KEY || '',
    // meta/llama-3.3-70b-instruct went EOL on NVIDIA NIM (HTTP 410 since
    // 2026-08-26). Probed replacements live (2026-09-05):
    //   nvidia/llama-3.1-nemotron-70b-instruct → listed but 404 for our account
    //   openai/gpt-oss-120b → EOL on NIM too
    //   nvidia/nemotron-3-super-120b-a12b → works; reasoning separated into
    //     reasoning_content (content stays clean) — consumers already handle it
    hermesLlmModel: process.env.HERMES_LLM_MODEL || 'nvidia/nemotron-3-super-120b-a12b',
    skopjePoisDb: process.env.SKOPJE_POIS_DB || canonicalPoisDb() || path.join(process.cwd(), 'data', 'skopje-pois.db'),
    linaApiUrl: process.env.LINA_API_URL || '',
    ownerBusPollMs: num(process.env.OWNER_BUS_POLL_MS, 2000),
    localBackupUrl: process.env.LOCAL_BACKUP_URL || '',
    linaId: process.env.LINA_ID || 'LINA-1',
    relayToken: process.env.RELAY_TOKEN_LINA || '',
    viberOutboundMode: (process.env.VIBER_OUTBOUND_MODE === 'relay' ? 'relay' : 'direct'),
    viberClient: process.env.VIBER_CLIENT || 'viber1',
  };
  // All explicit overrides win over env (simFast was the only one honored
  // before — tests now override e.g. hermesToken / ownerBusPollMs too).
  Object.assign(cfg, overrides);
  if (!cfg.groqApiKey && cfg.llmProvider !== 'gemini') {
    console.warn('[config] GROQ_API_KEY missing — Groq unavailable (fallback only).');
  }
  if ((cfg.llmProvider === 'gemini' || cfg.llmProvider === 'hybrid') && !cfg.geminiApiKey) {
    console.warn('[config] GEMINI_API_KEY missing — persona will fall back to Groq.');
  }
  // A missing map is a silent landmark-quality failure otherwise: say WHERE we
  // looked, so a wrong SKOPJE_POIS_DB is one line of boot output to fix.
  if (!fs.existsSync(cfg.skopjePoisDb)) {
    console.warn(`[config] offline map NOT FOUND at ${cfg.skopjePoisDb} — landmarks fall back to live OSM. Set SKOPJE_POIS_DB to the maps repo's data/skopje-pois.db.`);
  }
  return cfg;
}
