// Visit lifecycle protocol (13:42–13:45 class): Turn 1 booking day, Turn 2 at
// 18:00 the day before, Turn 3 at 4 hours before the visit. The operator gets
// the complete copy at every turn (including the full Turn 3 location text) so
// nothing is lost when a channel fails; the client never sees the street before
// Turn 3.
import { formatDateOnly, formatTimeOnly } from './time';
import { mapsLinkFor } from './messages';
import { compactFold } from '../llm/variants';

export type LifecycleTurn = 1 | 2 | 3;

export interface LifecycleVisit {
  eb: number;
  when: Date;
  agentPhone: string;
  clientName: string;
  clientPhone: string;
  ownerName?: string;
  ownerPhone?: string;
  address: string;
  location?: string;
}

export function lifecycleSchedule(when: Date): { turn1: Date; turn2: Date; turn3: Date } {
  const turn1 = new Date(when.getTime());
  // Turn 2: 18:00 the day before the visit.
  const turn2 = new Date(when.getFullYear(), when.getMonth(), when.getDate() - 1, 18, 0, 0, 0);
  // Turn 3: exactly 4 hours before the visit.
  const turn3 = new Date(when.getTime() - 4 * 3600_000);
  return { turn1, turn2, turn3 };
}

export function buildLifecycleTurn1(v: LifecycleVisit): string {
  return `Договорена посета на стан ЕБ ${v.eb}, ${formatDateOnly(v.when)} во ${formatTimeOnly(v.when)} / Агент ${v.agentPhone} / Точна локација 4 часа пред посетата / Ви благодарам на довербата.`;
}

export function buildLifecycleTurn2(v: LifecycleVisit): string {
  return `ПОТСЕТУВАЊЕ ЗА ПОСЕТА НА ЕБ ${v.eb}; ${formatDateOnly(v.when)}; ${formatTimeOnly(v.when)}; АГЕНТ ЗА КОНТАКТ ${v.agentPhone}\nЛокацијата и точната адреса ќе ги добиете 4 часа пред посетата.`;
}

export function buildLifecycleTurn3(v: LifecycleVisit): string {
  const maps = mapsLinkFor(v.address, v.location);
  return `ТОЧНА ЛОКАЦИЈА ЗА ПОСЕТА НА ЕВИДЕНТЕН БРОЈ ${v.eb}; ${formatDateOnly(v.when)}; ${formatTimeOnly(v.when)}; АГЕНТ ЗА КОНТАКТ ${v.agentPhone}\nАдреса: ${v.address}\n${maps}`;
}

export function buildLifecycleTurn(turn: LifecycleTurn, v: LifecycleVisit): string {
  if (turn === 1) return buildLifecycleTurn1(v);
  if (turn === 2) return buildLifecycleTurn2(v);
  return buildLifecycleTurn3(v);
}

/** Operator receives the COMPLETE message at every turn — including the full
 *  Turn 3 exact-location text at Turn 1 and Turn 2, so the operator can act
 *  if a scheduled turn fails. */
export function buildLifecycleOperatorCopy(turn: LifecycleTurn, v: LifecycleVisit): string {
  const fullTurn3 = buildLifecycleTurn3(v);
  return `[ЛОГ ПОСЕТА ЕБ ${v.eb}] Turn ${turn} — ПРАТЕНО ДО КЛИЕНТ/СОПСТВЕНИК\n${buildLifecycleTurn(turn, v)}\n\n[ЦЕЛОСНА Turn 3 ПОРАКА ЗА ОПЕРАТОР]\n${fullTurn3}\n\nКЛИЕНТ: ${v.clientName} (${v.clientPhone})${v.ownerName || v.ownerPhone ? `\nСОПСТВЕНИК: ${v.ownerName ?? '—'} (${v.ownerPhone ?? '—'})` : ''}`;
}


// ── RECIPIENT ROUTING RECORD (the 08:42 class) ──────────────────────────────
// Turn 1 and Turn 2 go to the client's and owner's INDIVIDUAL channels plus
// the operator copy; Turn 3 goes to the OPERATOR ONLY. The client's chat with
// Lina (the inbound conversation) is NEVER a recipient for a visit-lifecycle
// message — the 08:42 TUI leak showed the Turn 2 reminder log and the full
// Turn 3 copy (address, maps link, client name/phone, agent number) inside the
// client's chat pane.
export type LifecycleRecipient = 'client_individual' | 'owner_individual' | 'operator';
export const LIFECYCLE_RECIPIENTS: Record<LifecycleTurn, LifecycleRecipient[]> = {
  1: ['client_individual', 'owner_individual', 'operator'],
  2: ['client_individual', 'owner_individual', 'operator'],
  3: ['operator'],
};

export function lifecycleRecipients(turn: LifecycleTurn): LifecycleRecipient[] {
  return [...LIFECYCLE_RECIPIENTS[turn]];
}

export type LifecycleMessageKind = 'turn1_message' | 'turn2_message' | 'turn3_message' | 'operator_copy' | 'leak_phrase';

const foldKey = (s: string): string => compactFold(s);
function hasFold(text: string, phrase: string): boolean {
  return foldKey(text).includes(foldKey(phrase));
}

/** Structural reader for every lifecycle copy (any script/language/typo fold:
 *  the table rows include Latin, English, diacritic omission, spacing and
 *  punctuation variants). */
export function classifyLifecycleMessage(text: string): LifecycleMessageKind | undefined {
  const t = String(text ?? '');
  if (!t.trim()) return undefined;
  const operatorCopy = hasFold(t, 'ЛОГ ПОСЕТА') || hasFold(t, 'ЦЕЛОСНА') && hasFold(t, 'ОПЕРАТОР')
    || hasFold(t, 'PRATENO DO KLIENT') || hasFold(t, 'VISIT LOG')
    || hasFold(t, 'FULL Turn 3 MESSAGE FOR OPERATOR') || hasFold(t, 'SENT TO CLIENT/OWNER')
    || (hasFold(t, 'КЛИЕНТ') && hasFold(t, 'TURN'))
    || hasFold(t, '[лог]');
  if (hasFold(t, 'TURN 3 LOCATION') && !hasFold(t, 'ПРАТЕНО ДО КЛИЕНТ')) {
    // The diagnostic line ("TURN 3 LOCATION — ТОЧНА ЛОКАЦИЈА …") is an operator
    // log/leak marker, never a client recipient message.
    if (operatorCopy) return 'leak_phrase';
    return 'leak_phrase';
  }
  if (operatorCopy) return 'operator_copy';
  if (hasFold(t, 'ДОГОВОРЕНА ПОСЕТА') || hasFold(t, 'VISIT ARRANGED')
    || hasFold(t, 'Dogovorena poseta')) return 'turn1_message';
  if (hasFold(t, 'ПОТСЕТУВАЊЕ ЗА ПОСЕТА') || hasFold(t, 'VISIT REMINDER')) return 'turn2_message';
  if (hasFold(t, 'ТОЧНА ЛОКАЦИЈА') || hasFold(t, 'Адреса:') || hasFold(t, 'EXACT LOCATION')
    || hasFold(t, 'TOCHNA LOKACIJA') || hasFold(t, 'Adresa:')) return 'turn3_message';
  if (hasFold(t, 'КЛИЕНТ:') || hasFold(t, 'CLIENT:')) return 'leak_phrase';
  if (hasFold(t, 'Turn 1') && hasFold(t, 'Turn 2')) return undefined; // recipient-rule prose
  return undefined;
}

/** The recipient list for a lifecycle copy/marker; operator copy and leak
 *  markers are operator-channel only, turn 3 is operator only, turn 1/2 are
 *  the client/owner individual channels plus the operator copy. */
export function lifecycleRecipientsForMessage(text: string): LifecycleRecipient[] {
  const kind = classifyLifecycleMessage(text);
  if (!kind) return [];
  if (kind === 'turn1_message') return lifecycleRecipients(1);
  if (kind === 'turn2_message') return lifecycleRecipients(2);
  return ['operator'];
}
