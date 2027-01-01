// Visit-time parsing — the visit protocol's scheduler needs a CONCRETE
// datetime ("2 hours before", "morning of the visit day"), but the client
// proposes free text: "петок 11.06 во 17:30", "утре на пладне", "сабота
// попладне". This resolves that text deterministically (both scripts),
// relative to a `now` — injected so tests can pin the clock.
//
// Unresolvable phrases ("по договор", "викенд") return undefined and the
// caller degrades gracefully (arranged message still sent, timed turns marked
// unschedulable, operator told the time needs manual handling).

export const MK_WEEKDAYS = ['недела', 'понеделник', 'вторник', 'среда', 'четврток', 'петок', 'сабота'];

/** THE VISIT WINDOW. Viewings are made 09:00–21:00 and never outside it, and
 *  that window is what decides AM/PM for a BARE hour — the owner's rule, stated
 *  from the [17:45] capture: «no visits until 9:00 in the morning, and none
 *  after 21:00, so the hour frame is 9…20».
 *
 *  A bare hour 1–8 is therefore an AFTERNOON/EVENING clock: 1 → 13:00, 4 →
 *  16:00, 6 → 18:00, 7 → 19:00, 8 → 20:00 — and with minutes kept, 7:30 →
 *  19:30. Hours 9–12 stay as said („во 11“ = 11:00, „на пладне“ = 12:00) and
 *  13–20 are already 24-hour. Anything that resolves outside 09:00–21:00 is
 *  not a visit and must never be relayed as one. */
export const VISIT_FIRST_HOUR = 9;
export const VISIT_LAST_HOUR = 21; // a visit may start up to 21:00

/** 1–8 are PM (the visit window starts at 9), everything else is as said. */
export function visitClockHour(hour: number): number {
  return hour >= 1 && hour <= 8 ? hour + 12 : hour;
}

/** Does this clock (minutes since midnight) fall inside the visit window? */
export function isVisitClock(minutes: number): boolean {
  return minutes >= VISIT_FIRST_HOUR * 60 && minutes <= VISIT_LAST_HOUR * 60;
}

/** A phrase that NAMES a clock but cannot be a visit because that clock sits
 *  outside 09:00–21:00 («во 8 наутро», «во 22:00»). The owner's counters are
 *  checked with it before they are relayed — a visit the window forbids must
 *  not be offered to the client as a term. A phrase with no clock at all is
 *  not "outside": that is the vague-time lane's business. */
export function outsideVisitWindow(phrase: string, now: Date = new Date()): boolean {
  if (!hasClockHint(phrase)) return false;
  return parseVisitDateTime(phrase, now) === undefined;
}

// A MORNING word fixes the hour as AM ("понеделник утрово во 9" stays 09:00);
// without one, the visit-window rule above decides.
const MORNING_WORD_RE = /(наутро|наутрото|утрово|утрина|сабајле|sabajle|nautro|utrovo|претпладне|pretpladne)/i;

const DAY_WORDS: Array<[RegExp, number]> = [
  // "понеделк/PONEDELIK/ponedenik" — the n→k / dropped-letter day typos (the
  // [12:42] transcript: "PONEDELIK 6" left the day unparsed and the owner ask
  // fell back to the raw phrase / a stale day). Parsed as понеделник.
  // "понеделок" — theCaught distance-2 n→k slip ([00:57] family, pinned in the
  // deterministic fuzzy sweep and mkTimePhrase's MK_DAY_FIX); a day word read
  // day-less makes every merge gate treat the stored day as day-less.
  // "ponednik/понедник" — the dropped-«el» spelling a client actually types
  // (the [04:05] capture: «DA OSTAVIME ZA PONEDNIK VO 6 MOZE?»). Unrecognized,
  // the day word read as NO day, parseVisitDateTime anchored the clock to
  // TODAY's weekday, and the owner was asked about Четврток instead of the
  // Понеделник the client proposed.
  [/(понеделни|понедник|понеделк|понеделок|ponedelnik|ponednik|ponedelk|ponedelok|ponedelik|ponedenik)/i, 1],
  [/(вторни|вторик|втрик|vtornik|vtorik|vtrik)/i, 2],
  [/(сред[аи]|сретта|срета|средта|sred[аa]|sredta|sreta)/i, 3],
  [/(четврто|четврток|цетврток|cetvrtok|četvrtok)/i, 4],
  [/(петочни|петок|петк|petok|petk)/i, 5],
  [/(саботи|сабота|сабта|субота|sabota|sabta|subota)/i, 6],
  [/(недели|недела|nedela)/i, 0],
];

const REL_DAY_RE = /(задутре|zadutre|утре|utre|денес|денеска|denes|deneska)/i;

// A clock WITH a time-word prefix: "во 17:30", "во 11", "околу 10". The prefix
// is REQUIRED so "11.06" (a date) is never read as 11:06. "на/na" and "од/od"
// are legal time prefixes too ("na 5", "od 6") — dates are never written with
// them, so no date collision.
// «накај 5» / «nakaj 5» is a clock too (the [00:59] capture: «DALI KE MOZE
// PORANO MALCE . NAKAJ 5 ?» — the client moving the owner's 18:00 an hour
// earlier). The OWNER-side parser already read «NAKAJ 4» (the [17:45] rule);
// the CLIENT side had no such prefix, so the message carried no time at all,
// never reached the owner, and the surroundings lane answered it with a
// landmark. «накај» means "towards" and a bare hour after it is only a clock.
const CLOCK_RE = /(?:во|vo|на|na|околу|okolu|по|po|после|posle|од|od|накај|nakaj|at|after|around)\s*(\d{1,2})(?:[:.](\d{2}))?\b/i;
// A bare hour WITH the hour-word suffix: "6 saat", "6 саати", "6 casot" —
// Latin transcripts write the hour as digits + the hour noun. The suffix
// anchors the digits as a clock (a bare "6" alone never parses as a time).
// Exported: detectVisitTime/isValidVisitTime (llm/deterministic) reuse it so a
// BARE "6 SAAT" (the split [14:35] message) is recognized as a time reference
// on its own, without a day word. Suffixes are EXPLICIT (not \w*) — \w has no
// Cyrillic, so "6 саати" never matched and the boundary lookahead failed; the
// explicit list also keeps "6 casino" out (cas+ino is not a suffix).
export const HOUR_WORD_RE =
  /(?<![\p{L}\p{N}])(\d{1,2})\s*(?:саат(?:и|от|а)?|saat(?:i|ot|a)?|час(?:от|а|и)?|cas(?:ot|ovi|a|i)?)(?![\p{L}\p{N}])/iu;

/** Hour-word clock adapter: returns a CLOCK_RE-shaped match for "6 saat"
 *  (index 2 — the minutes — is always absent in the hour-word form). */
function hourWordClock(t: string): { 1: string; 2?: string; length: number } | null {
  const m = t.match(HOUR_WORD_RE);
  return m ? { 1: m[1], 2: undefined, length: 2 } : null;
}

// SPOKEN HALF-HOUR — "пет и пол" / "pet i pol" = 5:30 (the [22:50]
// transcript: the client answered the exact-hour ask for "VO VTORNIK POSLE 5"
// with "PA NEKA BIDE PET I POL", which the classifier could only read as a
// bare clock "5:30", dropping the day AND the afternoon context — the owner
// was asked about НЕДЕЛА 05:30 instead of ВТОРНИК (the intended 17:30).
// Word-number hour + "и пол": the hour table follows the VISIT WINDOW rule
// (see visitClockHour — 1–8 are PM: "пет и пол" = 17:30).
// The trailing-room-noun veto keeps the bedroom fraction ("една и пол
// спални") out.
/** The hour a token names — a word («пет», «pet») or digits («5»). */
function spokenHour(token: string): number | undefined {
  const raw = token.trim().toLowerCase();
  if (!raw) return undefined;
  if (/^\d{1,2}$/.test(raw)) {
    const n = Number(raw);
    return n >= 0 && n <= 23 ? n : undefined;
  }
  for (const [re, h] of HOUR_WORDS) if (re.test(raw)) return h;
  return undefined;
}

const HOUR_WORDS: Array<[RegExp, number]> = [
  [/(?:еден|една|eden|edna)(?![\p{L}\p{N}])/iu, 1],
  [/(?:два|dva)(?![\p{L}\p{N}])/iu, 2],
  [/(?:три|tri)(?![\p{L}\p{N}])/iu, 3],
  [/(?:четири|cetiri)(?![\p{L}\p{N}])/iu, 4],
  [/(?:пет|pet)(?![\p{L}\p{N}])/iu, 5],
  [/(?:шест|sest|shest)(?![\p{L}\p{N}])/iu, 6],
  [/(?:седум|sedum)(?![\p{L}\p{N}])/iu, 7],
  [/(?:осум|osum)(?![\p{L}\p{N}])/iu, 8],
  [/(?:девет|devet)(?![\p{L}\p{N}])/iu, 9],
  [/(?:десет|deset)(?![\p{L}\p{N}])/iu, 10],
  [/(?:единаесет|edinaeset)(?![\p{L}\p{N}])/iu, 11],
  [/(?:дванаесет|dvanaeset)(?![\p{L}\p{N}])/iu, 12],
];
export const HALF_CLOCK_RE =
  /(?<![\p{L}\p{N}])(еден|една|два|три|четири|пет|шест|седум|осум|девет|десет|единаесет|дванаесет|eden|edna|dva|tri|cetiri|pet|sest|shest|sedum|osum|devet|deset|edinaeset|dvanaeset)\s+(?:и|i)\s+(?:пол|pol)(?:а|a|овина)?(?![\p{L}\p{N}])(?!\s*(?:спалн|spaln|соби|sobi|лежа|krev))/iu;
// SPOKEN WORD CLOCK WITH A TIME PREPOSITION (the 2026-12-31 capture):
// «VO CETIRI» = «во четири» = 16:00. The digit clock families require digits;
// the spoken half-hour families require «и пол». A word-hour after «во/vo/
// на/na/околу/okolu/...» fell through as a place/description. Same clock
// window rule as digits (1–8 PM): spokenHour + visitClockHour in the parser.
export const SPOKEN_CLOCK_RE =
  /(?:во|vo|на|na|околу|okolu|по|po|после|posle|од|od|накај|nakaj|at|after|around)\s+(еден|една|два|три|четири|пет|шест|седум|осум|девет|десет|единаесет|дванаесет|eden|edna|dva|tri|cetiri|pet|sest|shest|sedum|osum|devet|deset|edinaeset|dvanaeset)(?![\p{L}\p{N}])/iu;

/** The hour of a spoken half-hour ("пет и пол" → 5), or undefined. */
export function halfClockHour(t: string): number | undefined {
  const m = t.match(HALF_CLOCK_RE);
  if (!m) return undefined;
  const word = m[1].toLowerCase();
  for (const [re, h] of HOUR_WORDS) if (re.test(word)) return h;
  return undefined;
}

// DIGIT half-hour — "7ipol" / "7 и пол" / "velmi 7 i pol" (the [19:29]
// owner counter: "Cetvrtok vo 7ipol ?"). HALF_CLOCK_RE only knows hour WORDS
// ("седум и пол"), so the digit form fell through to DAY_TRAILING_HOUR_RE,
// which read the bare "7" as 7:00 — the :30 vanished and the counter relay
// told the client "Четврток во 7". Same room-noun veto as the word form
// ("две и пол спални" is a bedroom count, never a clock).
export const DIGIT_HALF_RE =
  /(?<![\p{L}\p{N}])(\d{1,2})\s*(?:и|i)?\s*(?:пол|pol)(?:а|a|овина)?(?![\p{L}\p{N}])(?!\s*(?:спалн|spaln|соби|sobi|лежа|krev))/iu;

function digitHalfClock(t: string): { 1: string; length: number } | null {
  const m = t.match(DIGIT_HALF_RE);
  return m ? { 1: m[1], length: 2 } : null;
}

// DIGIT + "и" + MINUTES — «5 I 30» / «5 и 30» = 5:30 (the [13:16] capture: the
// client answered the exact-hour ask with «NEKA BIDE 5 I 30» and the funnel
// repeated the whole term question, because no family covered an hour digit, a
// conjunction and the minutes). The minutes must be TWO digits, and the clock
// must not run into a word: «5 и 30 стана» is a count and «5 и 30 евра» is
// money, so neither can ever be read as a clock.
export const DIGIT_MINUTES_RE =
  /(?<![\p{L}\p{N}])(\d{1,2})\s*(?:и|i)\s*(\d{2})(?![\d\p{L}])(?!\s*(?:спалн|spaln|соби|sobi|стан|stan|стана|stana|евр|evr|eur|ден|den|м2|m2|кв|kv))/iu;

// THE SPOKEN QUARTERS AND THE HALF-TO — the same "x past y" arithmetic said
// with words instead of digits: «пет и четврт» (5:15), «без четврт пет»
// (4:45), «без 15 пет» (4:45), «пол 6» (5:30 — Macedonian "half TO six", the
// mirror of «6 и пол» = 6:30, which HALF_CLOCK_RE already owns). The hour
// token is a word OR digits, and the same room/money veto as the digit
// families stops «5 и четврт спални» from reading as a clock.
const SPOKEN_HOUR_SRC =
  '(еден|една|два|три|четири|пет|шест|седум|осум|девет|десет|единаесет|дванаесет'
  + '|eden|edna|dva|tri|cetiri|pet|sest|shest|sedum|osum|devet|deset|edinaeset|dvanaeset'
  + '|\\d{1,2})';
const CLOCK_NOUN_SRC = '(?:четврт|четвртина|петнаесет|петнаест|cetvrt|cetvrtina|petnaeset|15)';
const CLOCK_UNIT_VETO = '(?!\\s*(?:спалн|spaln|соби|sobi|стан|stan|стана|stana|евр|evr|eur|ден|den|м2|m2|кв|kv))';
export const QUARTER_PAST_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])' + SPOKEN_HOUR_SRC + '\\s+(?:и|i)\\s+' + CLOCK_NOUN_SRC + '(?![\\p{L}\\p{N}])' + CLOCK_UNIT_VETO, 'iu');
export const QUARTER_TO_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:без|bez)\\s+' + CLOCK_NOUN_SRC + '\\s+' + SPOKEN_HOUR_SRC + '(?![\\p{L}\\p{N}])' + CLOCK_UNIT_VETO, 'iu');
export const HALF_TO_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:пол|пола|pol|pola)\\s+' + SPOKEN_HOUR_SRC + '(?![\\p{L}\\p{N}])' + CLOCK_UNIT_VETO, 'iu');

// A RANGE names two clocks. PER THE PINNED CONTRACT a CLOSED range («од 17:00
// до 19:00», «5-7», «меѓу 5 и 7») is a concrete TERM that starts at its first
// clock — the [23:48] rule re-asks only the OPEN window («од 5 па натака»),
// because a window start there is availability, not an appointment. The range
// is still a family of its own so the FIRST number is what the parser reads
// (a bare «5-7» has no preposition for CLOCK_RE to bind).
const RANGE_NUM = '(?:\\d{1,2}(?:[.:]\\d{2})?)';
// Group 1 = the start of an "од X до Y" / "X-Y" range, group 2 = the start of
// a "меѓу X и Y" range — the parser reads whichever alternative fired.
export const TIME_RANGE_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(?:од\\s+|od\\s+)?(' + RANGE_NUM + ')\\s*(?:до|do|[-–—])\\s*' + RANGE_NUM
  + '(?![\\p{L}\\p{N}])' + CLOCK_UNIT_VETO
  + '|(?<![\\p{L}\\p{N}])(?:меѓу|megju|помеѓу|pomegju)\\s+(' + RANGE_NUM + ')\\s+(?:и|i)\\s+' + RANGE_NUM
  + '(?![\\p{L}\\p{N}])' + CLOCK_UNIT_VETO, 'iu');
// A BARE clock "17:30" — legal only when the message carries no date (a bare
// HH:MM next to a date is ambiguous and the date wins).
const BARE_CLOCK_RE = /\b(\d{1,2})[:.](\d{2})\b/;

/** A LONE HOUR («6», «18», «6h», «6 часот») — the whole message is the number.
 *  The slot answer a funnel gets back when it has just offered hours; a budget
 *  or a room count always arrives with words around it. Shared by the detector
 *  (llm/deterministic) and this parser so the two can never disagree. */
export const LONE_HOUR_RE = /^\s*(\d{1,2})\s*(?:h|ч|саат|casot|часот)?\s*[.!]?\s*$/iu;

// Explicit date "11.06" / "11.06.2026" / "12/7" — strict: month must be 1-12.
const DATE_RE = /(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/;

// Time-of-day words, LONGEST FIRST: "попладне" contains "пладне" and
// "претпладне" contains "пладне" — the alternation must never let the short
// word shadow the long one.
const PART_RE =
  /(наутро|наутрото|утрово|утрина|nautro|utrovo|претпладне|pretpladne|попладне|popladne|навечер|вечерва|вечер|navecer|vecer|пладне|на пладне|pladne|на полноќ|polnok|afternoon|evening|noon|midday|morning)/i;

// DAY + TRAILING BARE HOUR ("PONEDELIK 6", "сабота 6", "петок 19") — the day
// names the day and the trailing digit IS the clock, no prefix and no hour
// word. The [12:42] transcript: "PONEDELIK 6" parsed as day-ONLY, the funnel
// re-asked the hour the client had already given, and the follow-up "6" then
// completed against a stale day. Guards: up to 20 non-digit chars between
// ("VO PONEDELNIK MOZAM 6"), the hour must not run into a longer number or a
// clock/date ("петок 11.06" stays a date), and no money tail ("sabota 350
// evra" is a budget). Same visit-window rule as the hour-word form: 1–8 are PM,
// 9–12 stay as said (see visitClockHour).
export const DAY_TRAILING_HOUR_RE =
  new RegExp(
    '(?:понеделн|понедник|понеделк|понеделок|вторн|вторик|втрик|сред[аи]|сретта|срета|средта|четврт|цетврт|петочн|петок|петк|сабот|сабта|субота|недел|задутре|утре|денес|викенд'
    +    '|ponedelnik|ponednik|ponedelk|ponedelok|ponedelik|ponedenik|vtorn|vtorik|vtrik|sred|sredta|sreta|cetvrt|četvrt|petocn|petok|petk|sabot|sabta|subota|nedel|zadutre|utre|denes|vikend)'
    + '[^\\d]{0,20}(\\d{1,2})(?![\\d:.])(?!\\s*(?:евр|eur|evr|ден|mkd|kv|кв|м2|m2))',
    'iu');

// ASSENT + BARE HOUR — «PA NEKA BIDE 5» (the [18:49] capture). The client
// answered the exact-hour ask ("Во колку часот планирате да дојдете?") with a
// consent frame and a naked digit; no family above knows it (CLOCK_RE wants a
// preposition, HOUR_WORD_RE wants the hour noun), so the term read as NO TIME
// at all and the funnel re-asked the whole visit question — a time the client
// had just given. The frame («нека биде / нека е / ајде нека биде», optionally
// after «па») anchors the digit as a CLOCK, exactly like the hour noun does.
// The visit window decides AM/PM downstream (5 → 17:00, see visitClockHour),
// and a money/room tail is vetoed so «neka bide 5 iljadi» or «neka bide 5
// spalni» can never become an appointment.
// …AND THE «ЌЕ МОЖЕ ДА 7» FRAME (the [14:43] capture): «ЌЕ МОЖЕ ДА 7 СУМ
// СЛОБОДЕН» answers the route ask with a POSSIBILITY frame + a naked digit.
// No family read the digit (the «да» looked like plain agreement), so the
// client's move to 19:00 was answered with the patience line and the owner of
// the first flat was re-asked at the OLD hour. The frame («ќе може да / може
// да», optionally «во») anchors the digit exactly like «нека биде» does; the
// same money/room tail veto keeps «може да 5 стана» a stock answer. One group,
// so every reader (`exec(...)[1]`, `hasClockHint`) sees the same digit.
export const ASSENT_HOUR_RE =
  /(?<![\p{L}\p{N}])(?:(?:(?:pa|па)\s+)?(?:(?:ajde|ајде)\s+)?(?:neka|нека)\s+(?:bide|биде|e|е)|(?:(?:ke|ќе|kje)\s+)?(?:moze|може)\s+(?:da|да))\s+(?:(?:vo|во|na|на|okolu|околу)\s+)?(\d{1,2})(?![\d:.,])(?!\s*(?:евр|evr|eur|€|ден|den|илјад|iljad|хилјад|спалн|spaln|соби|sobi|стан|stan|гарсон|garson|куќ|kuk|дуќан|dukjan|%|кат|спрат|м2|m2|кв|kv))/iu;

/** True when the phrase carries a PART-OF-DAY word (попладне, утрово,
 *  вечер…). A day+period term ("утре попладне") resolves to a concrete
 *  hour — specific enough for the owner; a bare day ("во понеделник")
 *  is not (the split [14:35] intake asks the exact clock). */
export function hasPeriodHint(s: string): boolean {
  return PART_RE.test(s);
}

function partHour(t: string): number | undefined {
  if (/(наутро|утрово|утрина|nautro|utrovo|morning)/i.test(t)) return 9;
  if (/(претпладне|pretpladne)/i.test(t)) return 10;
  if (/(попладне|popladne|afternoon)/i.test(t)) return 16;
  if (/(пладне|pladne|noon|midday)/i.test(t)) return 12;
  if (/(навечер|вечерва|вечер|navecer|vecer|evening)/i.test(t)) return 19;
  if (/(полноќ|polnok)/i.test(t)) return 0;
  return undefined;
}

function dayOfWeekFrom(t: string): number | undefined {
  for (const [re, d] of DAY_WORDS) if (re.test(t)) return d;
  return undefined;
}

// The list-order day scan walked the TABLE, not the text: in the owner's
// counter "ne mozam bas vtornik . Cetvrtok vo 7ipol ?" (the [19:29] capture)
// вторник's regex was checked first and won, so the counter resolved to the
// REFUSED day — the relay said "Вторник" where the owner proposed Четврток.
const DAY_SCAN_RE = new RegExp(DAY_WORDS.map(([re]) => re.source).join('|'), 'giu');

/** The OFFERED day, not the first day word the table happens to match. With
 *  two day words in the text (refusal frame + counter offer) and a clock
 *  clause, the day whose END sits nearest the clock digits is the offered
 *  one ("cetvrtok vo 7ipol" → четврток); a distance tie goes to the LATER
 *  match (an offer always reads after the refusal it counters). No clock or
 *  a single day word keeps the legacy first-match behavior. */
function offeredDow(t: string, digitIndex?: number): number | undefined {
  if (digitIndex === undefined) return dayOfWeekFrom(t);
  let best: { dow: number; index: number; dist: number } | undefined;
  for (const m of t.matchAll(DAY_SCAN_RE)) {
    const dow = dayOfWeekFrom(m[0]);
    if (dow === undefined || m.index === undefined) continue;
    const dist = Math.abs(digitIndex - (m.index + m[0].length));
    if (!best || dist < best.dist || (dist === best.dist && m.index > best.index)) {
      best = { dow, index: m.index, dist };
    }
  }
  return best?.dow ?? dayOfWeekFrom(t);
}

function relOffset(t: string): number | undefined {
  if (/(задутре|zadutre)/i.test(t)) return 2;
  if (/(утре|utre|tomorrow)/i.test(t)) return 1;
  if (/(денес|денеска|днес|днеска|денска|denes|deneska|dnes|dneska|today)/i.test(t)) return 0;
  return undefined;
}

function nextWeekday(dow: number, from: Date): Date {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const diff = (dow - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + (diff === 0 ? 7 : diff)); // always the NEXT occurrence
  return d;
}

// ── CALENDAR DATE BY MONTH NAME (the 2026-12-29 capture) ───────────────────
// «NA VTORI JANUAR VO 6» / «2 јануари» / «january 2» / «2 јануари 2027» is a
// DATE, not an area and not a stock query. The grammar lives here, beside the
// dotted-date reader, so parseVisitDateTime, hasClockHint, namesADay and
// isWeekendTerm all read the same calendar day and every visit lane gets it.
export interface CalendarDateMatch {
  day: number;
  month: number;
  year?: number;
  start: number;
  length: number;
  token: string;
}

const CAL_MONTH_NAMES: Array<[number, string[]]> = [
  [1, ['јануари', 'јануар', 'јануара', 'januari', 'januar', 'january']],
  [2, ['февруари', 'февруар', 'fevruari', 'fevruar', 'february']],
  [3, ['март', 'mart', 'march']],
  [4, ['април', 'april']],
  [5, ['мај', 'maj', 'may']],
  [6, ['јуни', 'јун', 'juni', 'june']],
  [7, ['јули', 'јул', 'juli', 'july']],
  [8, ['август', 'avgust', 'august']],
  [9, ['септември', 'septemvri', 'september']],
  [10, ['октомври', 'oktomvri', 'october']],
  [11, ['ноември', 'noemvri', 'november']],
  [12, ['декември', 'dekemvri', 'december']],
];

const CAL_ORDINAL_DAYS: Array<[string, number]> = [
  ['first', 1], ['prvi', 1], ['prv', 1], ['први', 1], ['прв', 1],
  ['second', 2], ['vtori', 2], ['vtor', 2], ['втори', 2], ['втор', 2],
  ['third', 3], ['treti', 3], ['tret', 3], ['трети', 3], ['трет', 3],
  ['fourth', 4], ['chetvrti', 4], ['cetvrti', 4], ['cetvrt', 4], ['цетврти', 4], ['цетврт', 4], ['четврти', 4], ['четврт', 4],
  ['fifth', 5], ['petti', 5], ['peti', 5], ['петти', 5], ['пети', 5],
  ['sixth', 6], ['shesti', 6], ['sesti', 6], ['шести', 6], ['шестти', 6],
  ['seventh', 7], ['sedmi', 7], ['седми', 7],
  ['eighth', 8], ['osmi', 8], ['осми', 8],
  ['ninth', 9], ['devetti', 9], ['deveti', 9], ['деветти', 9], ['девети', 9],
  ['tenth', 10], ['desetti', 10], ['deseti', 10], ['десетти', 10], ['десети', 10],
];

function calendarMonthSource(name: string): string {
  // Cyrillic «ј» is often typed as Latin «j» (the generated diacritic-omission
  // rows: «jануари», «маj 25»); accept both in the Cyrillic month names.
  return [...name]
    .map(ch => (ch === 'ј' ? '[јj]' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
}

const CAL_MONTH_LOOKUP = new Map<string, number>();
for (const [num, names] of CAL_MONTH_NAMES) {
  for (const n of names) {
    CAL_MONTH_LOOKUP.set(n, num);
    if (n.includes('ј')) CAL_MONTH_LOOKUP.set(n.replace(/ј/g, 'j'), num);
  }
}
const CAL_ORDINAL_LOOKUP = new Map<string, number>();
for (const [word, day] of CAL_ORDINAL_DAYS) {
  CAL_ORDINAL_LOOKUP.set(word, day);
  if (word.includes('ј')) CAL_ORDINAL_LOOKUP.set(word.replace(/ј/g, 'j'), day);
}

const CAL_MONTH_SRC = CAL_MONTH_NAMES
  .flatMap(([, names]) => names)
  .sort((a, b) => b.length - a.length)
  .map(calendarMonthSource)
  .join('|');
const CAL_ORDINAL_SRC = [...CAL_ORDINAL_LOOKUP.keys()]
  .sort((a, b) => b.length - a.length)
  .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

const CAL_YEAR_DAY_FIRST_RE = new RegExp(
  `(?:(?<!\\d)(?<d>\\d{1,2})(?:st|nd|rd|th)?|(?<o>${CAL_ORDINAL_SRC}))[\\s.]*(?<m>${CAL_MONTH_SRC})[\\s.,]*(?<y>\\d{4})(?!\\d)`, 'iu');
const CAL_YEAR_MONTH_FIRST_RE = new RegExp(
  `(?<m>${CAL_MONTH_SRC})[\\s.,]*(?<d>\\d{1,2})[\\s.,]*(?<y>\\d{4})(?!\\d)`, 'iu');
const CAL_DAY_FIRST_RE = new RegExp(
  `(?:(?<!\\d)(?<d>\\d{1,2})(?:st|nd|rd|th)?|(?<o>${CAL_ORDINAL_SRC}))[\\s.]*(?<m>${CAL_MONTH_SRC})(?!\\d)`, 'iu');
const CAL_MONTH_FIRST_RE = new RegExp(
  `(?<m>${CAL_MONTH_SRC})[\\s.,]*(?<d>\\d{1,2})(?!\\d)`, 'iu');

function calendarMonthOf(token: string): number | undefined {
  const k = token.toLowerCase();
  const cyr = /[\u0400-\u04FF]/u.test(k) ? k.replace(/j/g, 'ј') : k;
  return CAL_MONTH_LOOKUP.get(k) ?? CAL_MONTH_LOOKUP.get(cyr);
}

function calendarDayOf(dToken: string | undefined, oToken: string | undefined): number | undefined {
  if (dToken) {
    const n = Number(dToken);
    return n >= 1 && n <= 31 ? n : undefined;
  }
  if (oToken) {
    const k = oToken.toLowerCase();
    const cyr = /[\u0400-\u04FF]/u.test(k) ? k.replace(/j/g, 'ј') : k;
    return CAL_ORDINAL_LOOKUP.get(k) ?? CAL_ORDINAL_LOOKUP.get(cyr);
  }
  return undefined;
}

/** Find a month-name calendar date in the phrase (raw text; day/month/year). */
export function calendarDateMatch(text: string): CalendarDateMatch | undefined {
  const t = text ?? '';
  if (!t) return undefined;
  const patterns: RegExp[] = [CAL_YEAR_DAY_FIRST_RE, CAL_YEAR_MONTH_FIRST_RE, CAL_DAY_FIRST_RE, CAL_MONTH_FIRST_RE];
  for (const re of patterns) {
    const m = re.exec(t);
    if (!m || m.index === undefined) continue;
    const g = m.groups ?? {};
    const day = calendarDayOf(g.d, g.o);
    const month = g.m ? calendarMonthOf(g.m) : undefined;
    if (!day || !month) continue;
    const year = g.y ? Number(g.y) : undefined;
    if (year !== undefined && (year < 1900 || year > 2100)) continue;
    // A date must exist on the calendar (31 February is not a date).
    const probe = new Date(year ?? 2024, month - 1, day);
    if (probe.getMonth() !== month - 1 || probe.getDate() !== day) continue;
    return { day, month, year, start: m.index, length: m[0].length, token: m[0] };
  }
  return undefined;
}

/** Resolve a calendar-date hit to a concrete day (00:00 local). An implied
 *  year means the next occurrence of that month/day (year rollover). */
export function resolveCalendarDateMatch(hit: CalendarDateMatch, now: Date = new Date()): Date {
  const base = new Date(hit.year ?? now.getFullYear(), hit.month - 1, hit.day);
  if (hit.year === undefined) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (base.getTime() < today.getTime()) base.setFullYear(base.getFullYear() + 1);
  }
  return base;
}

export function hasCalendarDate(text: string): boolean {
  return calendarDateMatch(text) !== undefined;
}

/** Remove the matched calendar date from the phrase (the clock families then
 *  read the rest, so «на 2 јануари» can never be read as a clock «на 2»). */
export function stripCalendarDate(text: string): string {
  const hit = calendarDateMatch(text);
  if (!hit) return text;
  return `${text.slice(0, hit.start)} ${text.slice(hit.start + hit.length)}`;
}

/** Resolve a free-text visit time to a concrete Date, or undefined. */
export function parseVisitDateTime(text: string, now = new Date()): Date | undefined {
  const t = text.trim();
  if (!t) return undefined;

  const cal = calendarDateMatch(t);
  const tClock = cal ? stripCalendarDate(t) : t;
  const date = t.match(DATE_RE);
  const day = Number(date?.[1] ?? NaN);
  const month = Number(date?.[2] ?? NaN);
  const hasDate = date && day >= 1 && day <= 31 && month >= 1 && month <= 12;
  const explicitYear = !!(date?.[3]); // "11.06.2026" vs implied "11.06"

  // Clock with a time-word prefix ("во 17:30", "околу 10") — the prefix is
  // required so "11.06" reads as a date. A BARE "17:30" counts only when the
  // message has no date at all (otherwise "17.30" would be 17 July).
  // DAY+TRAILING-HOUR arm ("PONEDELIK 6"): a bare trailing digit after a day
  // word is the clock — tried FIRST so it beats the date arm on "петок 11.06"
  // (the trailing-hour regex itself vetoes clock/date tails there).
  let hour: number | undefined;
  const hc = halfClockHour(tClock);
  const th = tClock.match(DAY_TRAILING_HOUR_RE);
  const hw = hourWordClock(tClock);
  const dhm = tClock.match(DIGIT_HALF_RE); // "7ipol" — :30 wins over the bare digit
  const dm = tClock.match(DIGIT_MINUTES_RE); // "5 i 30" = 5:30 (the [13:16] capture)
  const qp = tClock.match(QUARTER_PAST_RE); // "пет и четврт" = 5:15
  const qt = tClock.match(QUARTER_TO_RE); // "без четврт пет" = 4:45
  const ht = tClock.match(HALF_TO_RE); // "пол 6" = 5:30
  const rg = tClock.match(TIME_RANGE_RE); // closed range → its FIRST clock
  const ah = tClock.match(ASSENT_HOUR_RE); // «PA NEKA BIDE 5» — consent frame + digit
  const sw = tClock.match(SPOKEN_CLOCK_RE); // «VO CETIRI» — spoken word hour
  const clock = hw ?? th ?? tClock.match(CLOCK_RE);
  const pm = tClock.match(/(?<!\p{N})(\d{1,2})\s*(?:pm|p\.m\.)(?![\p{L}\p{N}])/iu);
  if (hc !== undefined) {
    hour = hc * 60 + 30; // "пет и пол" = 5:30
  } else if (dhm) {
    const h = Number(dhm[1]); // "7ipol" / "7 и пол" = 7:30 (see DIGIT_HALF_RE)
    if (h >= 0 && h <= 23) hour = h * 60 + 30;
  } else if (dm) {
    const h = Number(dm[1]);
    const m = Number(dm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) hour = h * 60 + m;
  } else if (qt) {
    const h = spokenHour(qt[1]); // "bez cetvrt pet" = 4:45 (one hour back)
    if (h !== undefined) hour = ((h + 23) % 24) * 60 + 45;
  } else if (qp) {
    const h = spokenHour(qp[1]); // "pet i cetvrt" = 5:15
    if (h !== undefined) hour = h * 60 + 15;
  } else if (ht) {
    const h = spokenHour(ht[1]); // "pol 6" = 5:30 (half TO six)
    if (h !== undefined) hour = ((h + 23) % 24) * 60 + 30;
  } else if (rg && (rg[1] ?? rg[2])) {
    // A closed range starts at its first clock («5-7» → 5, «5:00 - 7:00» → 5:00,
    // «меѓу 5 и 7» → 5 — the [23:48] contract: only an OPEN window is vague).
    // The capture may carry minutes («17:00»), so the HOUR is the part before
    // the separator.
    const h = Number(String(rg[1] ?? rg[2]).split(/[.:]/)[0]);
    if (h >= 0 && h <= 23) hour = h * 60;
  } else if (ah) {
    // «PA NEKA BIDE 5»: the consent frame owns the digit as an hour (the
    // [18:49] capture). Minutes are absent — the visit window shifts 1–8 PM
    // exactly like every other bare clock.
    const h = Number(ah[1]);
    if (h >= 0 && h <= 23) hour = h * 60;
  } else if (pm) {
    const h = Number(pm[1]);
    if (h >= 1 && h <= 23) hour = ((h % 12) + 12) * 60;
  } else if (sw) {
    const h = spokenHour(sw[1]!);
    if (h !== undefined) hour = h * 60;
  } else if (clock) {
    const h = Number(clock[1]);
    const m = clock[2] ? Number(clock[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) hour = h * 60 + m;
  } else if (!hasDate && !cal) {
    const bare = tClock.match(BARE_CLOCK_RE);
    if (bare) {
      const h = Number(bare[1]);
      const m = Number(bare[2]);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) hour = h * 60 + m;
    } else {
      // A LONE HOUR IS THE ANSWER TO A SLOT QUESTION (the [06:48] capture): the
      // funnel had just offered «Слободни се 16:00 и 18:00 — кој термин Ви
      // одговара?», the client typed «6», and NO family read it — the term was
      // re-asked and the funnel's own guess reached the owner as 20:00 for a
      // client who had said six. The message must be the number ALONE (no other
      // words, no money/size tail), and the visit window's PM shift below turns
      // 6 into 18:00 exactly as it does for «во 6».
      const lone = /^\s*(\d{1,2})\s*(?:h|ч|саат|casot|часот)?\s*[.!]?\s*$/iu.exec(tClock);
      if (lone) {
        const h = Number(lone[1]);
        if (h >= 1 && h <= 21) hour = h * 60;
      }
    }
  }
  // A MATCHED-BUT-INVALID CANDIDATE MUST NOT EAT THE REAL CLOCK (the [11:18]
  // sibling): «82 I 77, CETVRTOK VO 17:00» matches the digit-minutes arm with
  // hour 82, which is rejected — but the else-if chain then never reaches
  // «VO 17:00», and the "a day alone defaults to midday" rule below invented
  // 12:00 for a client who said five. Any candidate can be the wrong shape, so
  // the explicit clock is the last honest source when nothing else produced an
  // hour.
  if (hour === undefined && clock) {
    const h = Number(clock[1]);
    const m = clock[2] ? Number(clock[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) hour = h * 60 + m;
  }
  const part = partHour(tClock);
  if (hour === undefined && part !== undefined) hour = part * 60; // part is an HOUR
  // THE VISIT WINDOW DECIDES AM/PM (see visitClockHour): a bare 1–8 is an
  // afternoon/evening clock, so "во 8" is 20:00, "7:30" is 19:30 and "6 IPOL"
  // is 18:30 — the [17:45] capture had "POKASNO 7:30" relayed to the owner as
  // 07:30. The rule replaced four separate ad-hoc shifts (hour-word, day-adjacent,
  // part-word and prefixed-clock) that each covered a different spelling and
  // none of them covered a bare clock after «покасно». A MORNING word is the
  // only opt-out: "понеделник утрово во 9" stays 09:00, and "во 8 наутро" is
  // 08:00 — which the window then refuses below.
  if (hour !== undefined && !MORNING_WORD_RE.test(tClock)) {
    const h = Math.floor(hour / 60);
    const m = hour % 60;
    hour = visitClockHour(h) * 60 + m;
  }
  // OUTSIDE THE VISIT WINDOW IS NOT A VISIT: no viewings before 09:00 or after
  // 21:00 (the owner's rule). Checked HERE, before any date is built, so the
  // bare-clock branch (which returns early) obeys it too — "во 8 наутро" was
  // accepted as 08:00 and "во 22:00" as 22:00.
  if (hour !== undefined && !isVisitClock(hour)) return undefined;

  // Day pick: with several day words, the day that RIDES the clock clause is
  // the offered one — the digits' absolute position is the anchor (the
  // [19:29] owner counter: "ne mozam bas vtornik . Cetvrtok vo 7ipol ?" must
  // resolve to Четврток, not the Вторник the refusal frame names).
  const digitMatch = dhm ?? th ?? (clock && 'index' in (clock as RegExpMatchArray) ? clock : null) ?? sw;
  let digitIndex: number | undefined;
  if (digitMatch && digitMatch[1] && typeof (digitMatch as RegExpMatchArray).index === 'number') {
    const mm = digitMatch as RegExpMatchArray;
    const at = mm.index! + mm[0].indexOf(mm[1]);
    if (Number.isFinite(at)) digitIndex = at;
  }
  const dow = offeredDow(t, digitIndex);
  const rel = relOffset(t);

  let base: Date | undefined;
  if (cal) {
    base = resolveCalendarDateMatch(cal, now);
  } else if (hasDate) {
    let year = explicitYear ? Number(date![3]) : now.getFullYear();
    if (year < 100) year += 2000;
    base = new Date(year, month - 1, day);
    // An IMPLIED year in the past ("5.1" said in summer) means next year; an
    // explicit one ("11.06.2026") is the client's stated date — respected.
    if (!explicitYear && base.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
      base.setFullYear(base.getFullYear() + 1);
    }
  } else if (dow !== undefined) {
    // A weekday named for TODAY (with a time still ahead) means today; the
    // same weekday otherwise means the next occurrence.
    if (dow === now.getDay()) {
      base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else {
      base = nextWeekday(dow, now);
    }
    // "утре петок" — the relative word wins when it IS that weekday today.
    if (rel !== undefined && now.getDay() === dow) {
      base.setDate(base.getDate() + rel);
    }
  } else if (rel !== undefined) {
    base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    base.setDate(base.getDate() + rel);
  }

  if (!base) {
    // Bare clock / time-of-day only: today if still in the future, else tomorrow.
    if (hour !== undefined) {
      const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      cand.setMinutes(hour, 0, 0);
      if (cand.getTime() <= now.getTime()) cand.setDate(cand.getDate() + 1);
      return cand;
    }
    return undefined;
  }

  // A day alone ("задутре", "петок") defaults to midday.
  if (hour === undefined) hour = 12 * 60;
  base.setMinutes(hour, 0, 0);
  // A phrase that resolved into the past pushes forward: a weekday already
  // past this week -> next week; a relative day always lands ahead already.
  // An EXPLICIT date ("11.06.2026") is the client's stated day — respected.
  // An explicit TODAY stays today even when the named clock is already past:
  // "денес напладне" / "today at noon" is still today's visit (Class 13).
  const explicitToday = rel === 0 && !hasDate && !cal && dow === undefined;
  if (cal) {
    // A month-name date that is TODAY with a clock already past means its next
    // occurrence next year — never a random +7-day shift.
    if (cal.year === undefined && base.getTime() <= now.getTime()) base.setFullYear(base.getFullYear() + 1);
  } else if (!explicitYear && base.getTime() <= now.getTime() && !explicitToday) {
    base.setDate(base.getDate() + 7);
  }
  return base;
}

/** RESOLVE A VISIT TERM ON A GIVEN ROUTE DAY (the 09:05 capture). A day-less
 *  clock («vo 6», «moze vo 6») or a weekday naming the route day's own weekday
 *  must be anchored to the ROUTE day, never to `now` (today/tomorrow). Explicit
 *  calendar dates and relative days (today/tomorrow) keep their own meaning. */
export function resolveVisitTermOnDay(term: string, dayMs: number, now: Date = new Date()): Date | undefined {
  const t = String(term ?? '').trim();
  if (!t) return undefined;
  const routeDay = new Date(dayMs);
  if (Number.isNaN(routeDay.getTime())) return undefined;
  routeDay.setHours(0, 0, 0, 0);
  const parsed = parseVisitDateTime(t, now);
  if (!parsed) return undefined;
  const dayWord = extractDayWord(t);
  const rel = REL_DAY_RE.test(t);
  const cal = calendarDateMatch(t);
  const date = t.match(DATE_RE);
  const hasDate = !!cal || !!(date
    && Number(date[1]) >= 1 && Number(date[1]) <= 31
    && Number(date[2]) >= 1 && Number(date[2]) <= 12);
  const routeDow = weekdayName(routeDay).toLowerCase();
  const anchorRouteDay = !rel && !hasDate && (dayWord === undefined || dayWord.toLowerCase() === routeDow);
  if (!anchorRouteDay) return parsed;
  const at = new Date(routeDay);
  at.setHours(parsed.getHours(), parsed.getMinutes(), 0, 0);
  return at;
}

// --- formatting --------------------------------------------------------------
const MK_DAY_FMT = ['Недела', 'Понеделник', 'Вторник', 'Среда', 'Четврток', 'Петок', 'Сабота'];

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** "18:00" — the clock alone, for a turn that heard the hour and needs the day. */
export function formatVisitClock(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** "Петок, 11.06.2026 во 17:30" — the canonical visit display. */
export function formatVisitDate(d: Date): string {
  return `${MK_DAY_FMT[d.getDay()]}, ${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} во ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Capitalized Macedonian weekday of a resolved date ("Понеделник"). */
export function weekdayName(d: Date): string {
  return MK_DAY_FMT[d.getDay()];
}

/** True when the phrase carries an explicit clock: HH:MM, "во 6", the
 *  hour-word form "6 saat/6 саати/6 часот", or a day + trailing bare hour
 *  ("PONEDELIK 6" — the [12:42] split-intake must never re-ask that hour).
 *  Used by the owner-ask normalizer to decide whether the clock must be
 *  appended. */
// ── «ISTO VREME» — the clock the client is NOT naming ───────────────────────
//
// THE [20:31] CAPTURE: the owner could not do «Утре во 18:00», Lina asked the
// client for another term, and the client answered «CETVRTOK ISTO VREME MOZE ?»
// — Thursday at the SAME TIME. The day was read, the hour was not, so the
// funnel asked «во колку часот точно?» for a clock it had on the table, and the
// owner's ping went out as a bare day. A same-time reference donates the hour
// from the term already in play (the owner's counter first, then the term the
// client gave); the client only ever has to move ONE of the two.
const SAME_TIME_RE =
  /(?<![\p{L}\p{N}])(?:isto|исто|istoto|истото|istata|истата)\s+(?:vreme|време)|same\s+time|исто\s+време\s+како/iu;

/** True when the message reuses the CLOCK already on the table instead of
 *  naming one («isto vreme», «исто време», «same time»). */
export function detectSameTimeReference(s: string): boolean {
  return SAME_TIME_RE.test(s);
}

/** THE COMPLETION MERGE — one rule for every reader (visit_scheduling,
 *  time_confirm and both owner_checking legs). `donors` are the terms in play,
 *  most specific first (the owner's counter, then the client's proposal).
 *
 *  - a same-time reference takes the DAY from the message (or the donor) and
 *    the CLOCK from the donor;
 *  - a bare clock with no day takes the donor's day (never a TODAY collapse);
 *  - anything that already names a day or carries no clock is returned as-is. */
export function mergeVisitTerm(t: string, donors: Array<string | undefined>): string {
  const live = donors.filter((d): d is string => !!d && d.trim().length > 0);
  const explicitDate = (d: string): boolean => hasCalendarDate(d) || /\d{1,2}[./]\d{1,2}[./]\d{2,4}/u.test(d);
  if (detectSameTimeReference(t)) {
    const withClock = live.find(d => hasClockHint(d));
    const withDay = live.find(d => extractDayWord(d) !== undefined);
    const day = extractDayWord(t) ?? (withDay ? extractDayWord(withDay) : undefined);
    const at = withClock ? parseVisitDateTime(withClock) : undefined;
    // A SAME-TIME REFERENCE ON A DATED TERM KEEPS ITS CALENDAR DATE: the
    // proposed «Четврток, 07.01.2027 во 16:00» plus «четврток исто време»
    // must stay on 07.01.2027, not collapse to today's Thursday.
    const datedDonor = day
      ? live.find(d => explicitDate(d) && extractDayWord(d) === day && hasClockHint(d))
      : undefined;
    if (day && datedDonor) {
      const dAt = parseVisitDateTime(datedDonor);
      const cAt = withClock ? parseVisitDateTime(withClock) : dAt;
      if (dAt && cAt) {
        return formatVisitDate(new Date(dAt.getFullYear(), dAt.getMonth(), dAt.getDate(), cAt.getHours(), cAt.getMinutes()));
      }
    }
    if (day && at) return `${day} во ${formatTimeOnly(at)}`;
    if (at) return `во ${formatTimeOnly(at)}`;
    if (day && withClock) return `${day} ${withClock.trim()}`;
    return t;
  }
  if (extractDayWord(t) !== undefined || calendarDateMatch(t) !== undefined || !hasClockHint(t)) return t;
  const donor = live.find(d => extractDayWord(d) !== undefined);
  const donorDay = donor ? extractDayWord(donor) : undefined;
  // A DATED DONOR KEEPS ITS CALENDAR DATE when a bare clock arrives (the
  // owner's «четврток во 17:00» against «Четврток, 07.01.2027 во 16:00»).
  if (donor && donorDay && explicitDate(donor)) {
    const donorAt = parseVisitDateTime(donor);
    const clockAt = parseVisitDateTime(t) ?? parseVisitDateTime(`во ${t.trim()}`);
    if (donorAt && clockAt) {
      return formatVisitDate(new Date(donorAt.getFullYear(), donorAt.getMonth(), donorAt.getDate(), clockAt.getHours(), clockAt.getMinutes()));
    }
  }
  if (donorDay) return `${donorDay} ${t.trim()}`;
  const donorCal = live.map(d => calendarDateMatch(d)).find(Boolean);
  if (donorCal) return `${formatDateOnly(resolveCalendarDateMatch(donorCal))} ${t.trim()}`;
  return t;
}

/** DO TWO TERMS NAME THE SAME MOMENT? (the [18:35] capture)
 *
 *  The owner offered «Понеделник, 23.11.2026 во 18:00»; the client answered
 *  «mislam deka ke moze vo 6» — the SAME instant said bare. Every reader
 *  compared the two as STRINGS (`normalizeOwnerTime(a) === normalizeOwnerTime(b)`),
 *  so the acceptance read as a new counter and Lina asked the owner about
 *  «18:00» with «Клиентот не е во можност во 18:00» as its preface.
 *
 *  A day-less clock borrows the day from the OTHER term (then from `donors`,
 *  most specific first) — resolved on the DATE, so an explicit date
 *  («23.11.2026») donates a day exactly like a weekday word does. Two clocks
 *  with no day anywhere still compare on their own resolution, which is what
 *  the merge helpers already assume.
 */
export function sameVisitInstant(a: string, b: string, donors: Array<string | undefined> = [], now: Date = new Date()): boolean {
  const resolve = (term: string, other: string): Date | undefined => {
    const base = parseVisitDateTime(term, now);
    if (!base) return undefined;
    if (namesADay(term)) return base;
    const donor = [other, ...donors].find(d => !!d && namesADay(d));
    const day = donor ? parseVisitDateTime(donor, now) : undefined;
    if (!day) return base;
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), base.getHours(), base.getMinutes());
  };
  const left = resolve(a, b);
  const right = resolve(b, a);
  return !!left && !!right && left.getTime() === right.getTime();
}

export function hasClockHint(s: string): boolean {
  // A DOTTED DATE IS NOT A CLOCK (the merge-date capture): «Понеделник,
  // 23.11.2026 popladne» matched `\d{1,2}[:.]\d{2}` on «23.11» and read as
  // 23:11, so a phrase whose only time word was «попладне» looked complete and
  // the exact-clock question was never asked — the owner's vague counter was
  // parked at the client as if it named a time. Dates are stripped first.
  // A month-name calendar date is a DATE too: strip it first, so «на 2
  // јануари» can never be read as the clock «на 2» (the 2026-12-29 capture).
  const clockText = hasCalendarDate(s) ? stripCalendarDate(s) : s;
  const withoutDates = clockText.replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/gu, ' ');
  if (/\d{1,2}[:.]\d{2}\b/.test(withoutDates)) return true;
  if (/\d{1,2}\s*(?:pm|p\.m\.)(?![\p{L}\p{N}])/iu.test(clockText)) return true;
  if (HOUR_WORD_RE.test(clockText)) return true;
  if (HALF_CLOCK_RE.test(clockText)) return true;
  if (DIGIT_HALF_RE.test(clockText)) return true; // «6IPOL» / «7 и пол»
  if (DIGIT_MINUTES_RE.test(clockText)) return true; // «5 I 30» / «5 и 30»
  if (QUARTER_PAST_RE.test(clockText)) return true; // «пет и четврт»
  if (QUARTER_TO_RE.test(clockText)) return true; // «без четврт пет»
  if (HALF_TO_RE.test(clockText)) return true; // «пол 6» = 5:30
  if (TIME_RANGE_RE.test(clockText)) return true; // «од 5 до 7» — a window, not a term
  if (SPOKEN_CLOCK_RE.test(clockText)) return true; // «VO CETIRI» — spoken hour
  if (DAY_TRAILING_HOUR_RE.test(clockText)) return true;
  if (ASSENT_HOUR_RE.test(clockText)) return true; // «PA NEKA BIDE 5» (the [18:49] capture)
  // A LONE HOUR IS A CLOCK (the [06:48] capture): the answer to «кој термин Ви
  // одговара?» can be just «6». Without this the merge/validator gates treated
  // the client's answer as "no time" and the funnel asked the term again.
  if (LONE_HOUR_RE.test(clockText)) return true;
  return /(?:во|vo|на|na|околу|okolu|по|po|после|posle|од|od|накај|nakaj|at|after|around)\s*\d{1,2}\b/i.test(clockText);
}

/** Canonical Macedonian weekday named in the phrase ("VTORNIK" → "вторник"),
 *  or undefined. Used to donate a stored day to a clock-only follow-up. */
export function extractDayWord(s: string): string | undefined {
  for (const [re, d] of DAY_WORDS) if (re.test(s)) return MK_WEEKDAYS[d];
  return undefined;
}

/** A TERM THAT LANDS ON A NON-WORKING DAY (the [10:33] owner turn). The agency
 *  works Monday–Friday, 09:00–17:00 and visits happen inside that window, so a
 *  Saturday/Sunday term is not a term: whoever proposed it (client or owner) is
 *  answered with the working-hours protocol and asked for a weekday instead of
 *  being relayed to the other side for a check that can never succeed. A named
 *  weekday word wins over everything; without one, an explicit date is checked
 *  on the calendar («сабота во 12», «14.11.2026», «субота»). */
export function isWeekendTerm(phrase: string, now: Date = new Date()): boolean {
  if (!phrase) return false;
  const day = extractDayWord(phrase);
  if (day === 'сабота' || day === 'недела') return true;
  if (day !== undefined) return false; // a named weekday settles its own day
  const calHit = calendarDateMatch(phrase);
  if (calHit) {
    const weekday = resolveCalendarDateMatch(calHit, now).getDay();
    return weekday === 0 || weekday === 6;
  }
  const explicit = phrase.match(/(?<!\p{N})(\d{1,2})\s*[.\/]\s*(\d{1,2})(?:\s*[.\/]\s*(\d{2,4}))?(?!\p{N})/u);
  if (!explicit) return false;
  const dayNum = Number(explicit[1]);
  const monthNum = Number(explicit[2]);
  if (dayNum < 1 || dayNum > 31 || monthNum < 1 || monthNum > 12) return false;
  // AN AMBIGUOUS PAIR IS A CLOCK, NOT A DATE (the namesADay rule): «во 14.30»
  // is half past two, and reading it as 14 November would refuse a working-day
  // term. Only a pair that cannot be a clock (first part > 12) or one that
  // carries a year is a date.
  if (!explicit[3] && dayNum <= 12) return false;
  const year = explicit[3] ? Number(explicit[3].length === 2 ? `20${explicit[3]}` : explicit[3]) : now.getFullYear();
  const at = new Date(year, monthNum - 1, dayNum);
  // A past date cannot be a proposal; only a real weekend matters here.
  const weekday = at.getDay();
  return weekday === 0 || weekday === 6;
}

// A relative day («утре», «денес») names the DAY just as concretely as a
// weekday — it must not be re-anchored onto the term on the table, and it must
// not be treated as "no day" (that would send the owner a needless re-ask).
const RELATIVE_DAY_RE =
  /(?<![\p{L}])(?:утре|utre|tomorrow|денес|денеска|днес|днеска|денска|denes|deneska|dnes|dneska|today|задутре|zadutre|другиот\s+ден|naredniot\s+den)(?![\p{L}])/iu;

/** Does the phrase name the DAY itself — a weekday in either script, a relative
 *  day, or an explicit date? THE [10:24] CONTRACT: a phrase that names a day is
 *  never re-anchored, and a phrase that names none must inherit the day on the
 *  table instead of being dated to TODAY (§ the owner-day carry in
 *  mergeOwnerTerm / normalizeOwnerTime). A dotted pair counts as a date only
 *  when it cannot be a clock (first part > 12) or carries a year — «18.10» is
 *  both shapes, and an ambiguous pair is safer read as a clock that inherits a
 *  day than as a date that invents one. */
/**
 * WORDS THAT ONLY LOOK LIKE A DAY (the [10:06] capture).
 *
 * «CEL DEN SUM NA RABOTA» — «I am at work all day» — reached the fuzzy day arm
 * and «RABOTA» is edit-distance 1 from «SABOTA» (Saturday). Lina therefore sent
 * the OWNER «Клиентот не е во можност … Има друг предлог: Цел ден сум на работа.
 * Дали би Ви одговарал тој термин?» — a busy reason offered as a visit term.
 * The same class: «собата» (the room) vs «сабота», «работата»/«rabotata».
 *
 * One reader, used by every fuzzy day arm: a token that is an ordinary word of
 * the language is never a typo of a weekday.
 */
export const DAY_LOOKALIKE_RE =
  /(?<![\p{L}])(?:работа|работата|работa|rabota|rabotata|rabotaтa|собата|sobata|соба|soba)(?![\p{L}])/iu;

/**
 * WHAT A TERM STILL LACKS — `undefined` when it is complete.
 *
 * A VISIT TERM IS A DAY **AND** A TIME. Nothing else may travel to the owner:
 * the [10:06] capture had Lina relay a busy sentence as «друг предлог», and a
 * day-only «MOZAM VO PONEDELNIK» had no clock at all. The gap is named, so the
 * caller can ask exactly for the missing half instead of repeating the whole
 * term question.
 */
export function missingTermPiece(term: string): 'day' | 'time' | 'both' | undefined {
  const t = String(term ?? '').trim();
  if (!t) return 'both';
  const day = namesADay(t);
  const clock = hasClockHint(t);
  if (day && clock) return undefined;
  if (day) return 'time';
  if (clock) return 'day';
  return 'both';
}

/** A term that can be offered to an owner: it names the day AND the clock. */
export function isCompleteVisitTerm(term: string): boolean {
  return missingTermPiece(term) === undefined;
}

export function namesADay(s: string): boolean {
  if (!s) return false;
  if (extractDayWord(s) !== undefined) return true;
  if (RELATIVE_DAY_RE.test(s)) return true;
  if (hasCalendarDate(s)) return true;
  if (/(?<![\p{N}])\d{1,2}\s*[.\/]\s*\d{1,2}\s*[.\/]\s*\d{2,4}(?![\p{N}])/u.test(s)) return true; // 05.11.2026
  return /(?<![\p{N}])(?:[1-9]|[12]\d|3[01])\s*[.\/]\s*(?:0?[1-9]|1[0-2])(?![\p{N}.:])/u.test(s); // 18.10 (not 18.10 ч.)
}

/** "11.06.2026" — date only (used in the protocol messages). */
export function formatDateOnly(d: Date): string {
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** "17:30" — time only. */
export function formatTimeOnly(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
