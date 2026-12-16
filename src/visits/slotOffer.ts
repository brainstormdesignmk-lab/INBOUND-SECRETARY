// Free-slot offer + owner-consent mismatch (13:42–13:45 class).
// The owner's consent is an availability WINDOW, not a single hour: offer the
// earlier and later free one-hour slots across the whole day, record the
// client's consent, and when the client names an hour the owner did not consent
// to, flag the mismatch instead of booking it silently.

export interface FreeSlot { start: number; end: number; label: string; }
export interface OwnerConsent { allDay: boolean; from: number; to: number; raw: string; }
export interface ClientConsentRecord { accepted: boolean; slot?: FreeSlot; mismatch?: { requested: number; offered: FreeSlot[]; raw: string }; raw: string; }

const ANCHOR_DAY = new Date(2026, 0, 1);
const at = (h: number, m = 0): number => new Date(2026, 0, 1, h, m, 0, 0).getTime();
const hourOf = (t: number): number => new Date(t).getHours() + new Date(t).getMinutes() / 60;
const label = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Owner availability parser. Supports «цел ден / секој ден / bilo koga», «од
 *  16 / по 16 / после 16», «до 14 / пред 14», and «10-14 / од 10 до 14». */
export function parseOwnerConsentTime(text: string): OwnerConsent {
  const flat = text.replace(/\n/g, ' ').trim().toLowerCase();
  const norm = flat.replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
  const h = (s: string): number => {
    const n = Number(s);
    return n >= 1 && n <= 7 ? n + 12 : n;
  };
  if (/(?:цел\s*ден|целиот\s*ден|секој\s*ден|секојден|all\s*day|bilo\s*koga|било\s*кога|секогаш|any\s*time|се\s*кога)/iu.test(norm)) {
    return { allDay: true, from: 8, to: 21, raw: text };
  }
  const range = norm.match(/(?:од|from)?\s*(\d{1,2})(?::(\d{2}))?\s*(?:-|–|до|to)\s*(\d{1,2})(?::(\d{2}))?/u);
  if (range) {
    let from = h(range[1]) + (range[2] ? Number(range[2]) / 60 : 0);
    let to = h(range[3]) + (range[4] ? Number(range[4]) / 60 : 0);
    if (to <= from) to = 21;
    return { allDay: false, from, to, raw: text };
  }
  const after = norm.match(/(?:од|по|после|after|from)\s*(\d{1,2})(?::(\d{2}))?/u);
  const before = norm.match(/(?:до|пред|before|until)\s*(\d{1,2})(?::(\d{2}))?/u);
  let from = after ? h(after[1]) + (after[2] ? Number(after[2]) / 60 : 0) : 8;
  let to = before ? h(before[1]) + (before[2] ? Number(before[2]) / 60 : 60) : 21;
  if (!after && !before) {
    // a single bare hour means "from that hour onwards" (earlier AND later
    // free slots are still offered around the owner's availability window)
    const single = norm.match(/^(?:во|vo|at)?\s*(\d{1,2})(?::(\d{2}))?$/u);
    if (single) from = h(single[1]) + (single[2] ? Number(single[2]) / 60 : 0);
  }
  if (to <= from) to = 21;
  return { allDay: false, from, to, raw: text };
}

/** Build all free one-hour slots inside the owner's window. When allDay, the
 *  full agency day (08:00–21:00) is offered — earlier and later slots included. */
export function buildFreeSlots(consent: OwnerConsent, durationMs = 3600_000): FreeSlot[] {
  const slots: FreeSlot[] = [];
  const start = at(consent.allDay ? 8 : consent.from);
  const end = at(consent.allDay ? 21 : consent.to);
  for (let t = start; t + durationMs <= end + 1; t += durationMs) {
    slots.push({ start: t, end: t + durationMs, label: label(t) });
  }
  return slots;
}

/** Parse the time the client consented to (bare clock, «во 6», «18:00»). */
export function parseClientConsentTime(text: string): number | undefined {
  const flat = text.replace(/\n/g, ' ').trim().toLowerCase();
  const clock = flat.match(/(?:во|vo|at|од|from)?\s*(\d{1,2})(?::(\d{2}))?\s*(?:часот|h|pm)?/u);
  if (!clock) return undefined;
  let h = Number(clock[1]);
  const m = clock[2] ? Number(clock[2]) : 0;
  if (h >= 1 && h <= 7) h += 12;
  if (h < 0 || h > 23 || m > 59) return undefined;
  return at(h, m);
}

/** Record the client's consent against the offered set. A requested hour that
 *  was NOT offered (owner did not consent) is a mismatch, never a silent
 *  booking. */
export function recordClientConsent(text: string, offered: FreeSlot[]): ClientConsentRecord {
  const requested = parseClientConsentTime(text);
  if (requested === undefined) return { accepted: false, offered, raw: text } as any as ClientConsentRecord;
  const match = offered.find(s => s.start === requested || (requested >= s.start && requested < s.end));
  if (match) return { accepted: true, slot: match, raw: text };
  return { accepted: false, mismatch: { requested, offered, raw: text }, raw: text };
}

/** Compare owner consent with client consent: returns the offered set and a
 *  boolean mismatch that MUST stop the booking and ask the owner/client again. */
export function ownerConsentMismatch(ownerText: string, clientText: string): { consent: OwnerConsent; offered: FreeSlot[]; client: ClientConsentRecord; mismatch: boolean } {
  const consent = parseOwnerConsentTime(ownerText);
  const offered = buildFreeSlots(consent);
  const client = recordClientConsent(clientText, offered);
  return { consent, offered, client, mismatch: !client.accepted };
}

export { ANCHOR_DAY };
