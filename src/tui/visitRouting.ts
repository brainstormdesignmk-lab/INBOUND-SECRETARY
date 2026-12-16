/**
 * TUI visit-lifecycle routing (the 08:42 class). The client's chat pane is the
 * conversation with Lina — never a visit-lifecycle recipient. Client-individual
 * deliveries go to their own log/record, owner-individual deliveries to the
 * owner panel, operator copy/log lines to the operator log. The TUI must never
 * append a lifecycle/operator line to the client's chat pane.
 */
import { classifyLifecycleMessage, type LifecycleRecipient } from '../visits/lifecycle';

export type TuiVisitTarget = 'client_chat' | 'client_individual_log' | 'owner_panel' | 'operator_log';

export function tuiVisitRoute(recipient: LifecycleRecipient | 'client_chat'): TuiVisitTarget {
  if (recipient === 'client_individual') return 'client_individual_log';
  if (recipient === 'owner_individual') return 'owner_panel';
  if (recipient === 'operator') return 'operator_log';
  return 'client_chat';
}

/** Route a lifecycle text/operator log line; always operator/individual, never
 *  the client's chat pane. */
export function tuiVisitRouteForText(text: string): TuiVisitTarget | undefined {
  const kind = classifyLifecycleMessage(text);
  if (!kind) return undefined;
  if (kind === 'turn1_message' || kind === 'turn2_message') return 'client_individual_log';
  return 'operator_log';
}
