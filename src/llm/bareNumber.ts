// Context-aware bare-number answers (the 13:40 class).
// A client answering a pending question with «6» or «шест» must resolve against
// the ACTION of the last question (visit_time → 18:00 per agency hours), never
// fall through and get the same question asked again.

export type PendingAction = 'visit_time' | 'budget' | 'bedrooms' | 'flats_count' | 'floor' | 'day';

const WORDS: Record<string, number> = {
  'еден': 1, 'една': 1, 'едно': 1, 'one': 1,
  'два': 2, 'две': 2, 'two': 2, 'три': 3, 'three': 3,
  'четири': 4, 'four': 4, 'пет': 5, 'five': 5, 'шест': 6, 'six': 6,
  'седум': 7, 'seven': 7, 'осум': 8, 'eight': 8, 'девет': 9, 'nine': 9,
  'десет': 10, 'ten': 10, 'единаесет': 11, 'eleven': 11,
  'дванаесет': 12, 'twelve': 12, 'тринаесет': 13, 'thirteen': 13,
  'четиринаесет': 14, 'fourteen': 14, 'петнаесет': 15, 'fifteen': 15,
  'шеснаесет': 16, 'sixteen': 16, 'седумнаесет': 17, 'seventeen': 17,
  'осумнаесет': 18, 'eighteen': 18, 'деветнаесет': 19, 'nineteen': 19,
  'дваесет': 20, 'twenty': 20, 'дваесет и еден': 21, 'дваесет и два': 22,
  'дваесет и три': 23, 'дваесет и четири': 24,
};

/** Parse a bare answer (digits / clock / number word), or undefined when the
 *  message carries more than a number (a real sentence keeps its own lane). */
export function parseBareNumber(text: string): number | undefined {
  const raw = text.replace(/\n/g, ' ').trim().toLowerCase();
  if (!raw) return undefined;
  // strip polite fillers/clock suffix and quotes
  const cleaned = raw
    .replace(/^[\s"'„“”]+|[\s"'„“”?.!]+$/g, '')
    .replace(/^(?:во|vo|at)\s+/u, '')
    .replace(/\s*(?:часот|часот\.?|h|h\.|pm|p\.m\.|саат)$/u, '')
    .trim();
  if (/^\d{1,2}[:.]\d{2}$/.test(cleaned)) {
    const [h, m] = cleaned.split(/[:.]/).map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
    return undefined;
  }
  if (/^\d{1,2}$/.test(cleaned)) {
    const n = Number(cleaned);
    return n >= 0 && n <= 60 ? n : undefined;
  }
  const w = WORDS[cleaned] ?? WORDS[cleaned.replace(/[\s-]+/g, ' ')];
  return w;
}

export interface BareResolution { value: string; label: string; hour?: string; }

/** Resolve a bare answer against the pending question's action. */
export function resolveBareAnswer(text: string, action: PendingAction): BareResolution | undefined {
  const n = parseBareNumber(text);
  if (n === undefined) return undefined;
  if (action === 'visit_time') {
    // Clock with minutes (HH:MM): keep as-is.
    const m = text.match(/^\s*(?:во\s+|vo\s+|at\s+)?(\d{1,2})[:.](\d{2})\s*(?:часот|h)?\s*[.!?]?\s*$/iu);
    if (m) {
      let h = Number(m[1]); const mi = Number(m[2]);
      if (h >= 1 && h <= 7) h += 12;
      if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
        const hh = `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
        return { value: hh, label: hh, hour: hh };
      }
    }
    // Agency working hours 09:00–20:00: a bare 1..7 is the afternoon clock
    // (6 → 18:00), 8..12 stays as given, 13..20 kept as 24h.
    let h = n;
    if (n >= 1 && n <= 7) h = n + 12;
    if (h < 8 || h > 21) return undefined;
    const hh = `${String(h).padStart(2, '0')}:00`;
    return { value: hh, label: hh, hour: hh };
  }
  if (action === 'day') return { value: String(n), label: String(n) };
  return { value: String(n), label: String(n) };
}
