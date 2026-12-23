// `/curate` — the operator's interface to the verified-label source.
//
// Pure formatting and command dispatch over RoutingRecordStore, so the TUI
// command and the tests exercise the same behaviour without a terminal.
//
// Commands (all start with `/curate`):
//   /curate                       list candidate decisions (newest first)
//   /curate list [N]              same, N rows (default 10)
//   /curate show <id>             full decision + interaction + audit events
//   /curate confirm <id>          verify the router's own decision
//   /curate reject <id> [reason]  reject a candidate/verified decision
//   /curate correct <id> <label>  reject old + create NEW verified decision
//   /curate retract <id> [reason] withdraw a verified label
//   /curate defer <id> [note]     keep candidate, mark deferred
//   /curate rule <label> <text>   batch-apply label to every candidate with
//                                 the exact normalized question text
//   /curate rules [N]             list applied batch rules
//
// Valid labels: route_to_case:<id>, route_to_event:<EVENT>, abstain_unknown,
// abstain_ambiguous. Outcomes are display signals only; no command here is
// triggered by an outcome.

import { RoutingRecordStore, CurateCandidate, isValidVerifiedLabel } from '../store/routingRecords';

function clip(text: string | null | undefined, max = 90): string {
  const s = String(text ?? '').replace(/\s+/gu, ' ').trim();
  if (!s) return '-';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function confidence(c: number | null): string {
  return c === null || c === undefined ? '-' : c.toFixed(2);
}

export function formatCandidate(row: CurateCandidate): string {
  const deferred = row.deferredAt ? ' deferred' : '';
  const status = row.verificationStatus === 'candidate' ? `candidate${deferred}` : row.verificationStatus;
  const lines = [
    `#${row.id} [${status}] chat=${row.chatId} state=${row.fsmState} router=${row.router} decision=${row.decision} conf=${confidence(row.confidence)} outcome=${row.outcome ?? 'null'}${row.verifiedLabel ? ` verified=${row.verifiedLabel}` : ''}`,
    `  text: "${clip(row.text, 110)}"`,
    `  alt: ${clip(row.alternatives, 80)}`,
    `  served[${row.finalServingSource ?? 'unserved'}]: ${clip(row.servedAnswer, 110)}`,
  ];
  if (row.verificationStatus === 'candidate') {
    lines.push(`  -> /curate show ${row.id} | confirm ${row.id} | reject ${row.id} | correct ${row.id} <label> | defer ${row.id}`);
  } else {
    lines.push(`  -> /curate show ${row.id}${row.verificationStatus === 'verified' ? ` | retract ${row.id}` : ''}`);
  }
  if (row.rejectionReason) lines.push(`  reason: ${row.rejectionReason}`);
  return lines.join('\n');
}

export function curateHelp(): string {
  return [
    'CURATE — operator review of routing candidates (verified labels only come from here):',
    '  /curate [list [N]]              candidates with outcome, router, decision, confidence, alternatives, served answer',
    '  /curate show <id>               full candidate + interaction + audit events',
    '  /curate confirm <id>            confirm the router decision as verified',
    '  /curate reject <id> [reason]    reject the decision',
    '  /curate correct <id> <label>    reject old + add a NEW verified decision',
    '  /curate retract <id> [reason]   withdraw a verified label',
    '  /curate defer <id> [note]       keep as candidate, mark deferred',
    '  /curate rule <label> <text>     batch-apply label to candidate decisions with this exact question text',
    '  /curate rules [N]               list applied batch rules',
    'Labels: route_to_case:<id> | route_to_event:<EVENT> | abstain_unknown | abstain_ambiguous',
  ].join('\n');
}

export function runCurateCommand(store: RoutingRecordStore, input: string): string {
  const raw = String(input ?? '').trim();
  if (!/^\/curate(?:\s|$)/.test(raw)) return curateHelp();
  const rest = raw.replace(/^\/curate\s*/u, '').trim();
  if (!rest || rest === 'list' || /^list\s+\d+$/.test(rest)) {
    const n = rest.startsWith('list ') ? Number(rest.split(/\s+/)[1]) : 10;
    const rows = store.candidates(Number.isFinite(n) ? Math.max(1, Math.min(50, n)) : 10);
    const s = store.stats();
    if (rows.length === 0) {
      return `CURATE: no candidate decisions. pending=${s.pending} deferred=${s.deferred} verified=${s.verified} rejected=${s.rejected} rules=${s.rules}`;
    }
    return `CURATE pending=${s.pending} deferred=${s.deferred} verified=${s.verified} rejected=${s.rejected} rules=${s.rules} (showing ${rows.length})\n${rows.map(formatCandidate).join('\n')}`;
  }
  if (rest === 'help') return curateHelp();

  const parts = rest.split(/\s+/u);
  const cmd = parts[0]!.toLowerCase();
  const id = Number(parts[1]);
  const safeId = Number.isInteger(id) && id > 0;

  if (cmd === 'show') {
    if (!safeId) return 'CURATE ERROR: usage /curate show <id>';
    const row = store.candidateById(id);
    if (!row) return `CURATE ERROR: decision ${id} not found`;
    const events = store.events(id);
    return [
      formatCandidate(row),
      `  interaction=${row.interactionId} turn=${row.servedCaseId ?? '-'} norm="${JSON.stringify(row.normalizedText)}"`,
      `  finalDecision=${row.finalServingDecisionId ?? '-'} verifiedBy=${row.verifiedBy ?? '-'} correctedBy=${row.correctedByDecisionId ?? '-'}`,
      events.length ? `  events: ${events.map(e => `${e.action}${e.label ? `(${e.label})` : ''}${e.reason ? `[${e.reason}]` : ''}`).join(', ')}` : '  events: none',
    ].join('\n');
  }

  if (cmd === 'confirm') {
    if (!safeId) return 'CURATE ERROR: usage /curate confirm <id>';
    try {
      const ok = store.confirm(id);
      return ok ? `CURATE: decision ${id} confirmed as verified.`
        : `CURATE ERROR: decision ${id} is not a candidate (or its decision is not a valid label).`;
    } catch (e) { return `CURATE ERROR: ${(e as Error).message}`; }
  }

  if (cmd === 'reject') {
    if (!safeId) return 'CURATE ERROR: usage /curate reject <id> [reason]';
    const reason = parts.slice(2).join(' ') || 'operator_rejected';
    const ok = store.reject(id, reason);
    return ok ? `CURATE: decision ${id} rejected (${reason}).`
      : `CURATE ERROR: decision ${id} is already rejected or not found.`;
  }

  if (cmd === 'correct') {
    if (!safeId || !parts[2]) return 'CURATE ERROR: usage /curate correct <id> <label>';
    const label = parts[2];
    if (!isValidVerifiedLabel(label)) return `CURATE ERROR: invalid label "${label}". Use route_to_case:<id>, route_to_event:<EVENT>, abstain_unknown, abstain_ambiguous.`;
    try {
      const res = store.correct(id, label);
      return `CURATE: decision ${id} rejected; new verified decision #${res.newId} = ${label}.`;
    } catch (e) { return `CURATE ERROR: ${(e as Error).message}`; }
  }

  if (cmd === 'retract') {
    if (!safeId) return 'CURATE ERROR: usage /curate retract <id> [reason]';
    const reason = parts.slice(2).join(' ') || 'operator_retracted';
    const ok = store.retract(id, reason);
    return ok ? `CURATE: verified label on decision ${id} retracted (${reason}).`
      : `CURATE ERROR: decision ${id} is not verified (only a verified label can be retracted).`;
  }

  if (cmd === 'defer') {
    if (!safeId) return 'CURATE ERROR: usage /curate defer <id> [note]';
    const note = parts.slice(2).join(' ') || null;
    const ok = store.defer(id, note);
    return ok ? `CURATE: decision ${id} deferred.`
      : `CURATE ERROR: decision ${id} is not a candidate.`;
  }

  if (cmd === 'rule') {
    const label = parts[1] ?? '';
    const text = rest.replace(/^rule\s+\S+\s*/u, '').trim();
    if (!label || !text) return 'CURATE ERROR: usage /curate rule <label> <text>';
    if (!isValidVerifiedLabel(label)) return `CURATE ERROR: invalid label "${label}". Use route_to_case:<id>, route_to_event:<EVENT>, abstain_unknown, abstain_ambiguous.`;
    try {
      const res = store.applyRule({ label, text });
      return `CURATE RULE #${res.ruleId}: label=${res.label} text="${res.matchNorm}" matched=${res.matched} applied=${res.applied}`;
    } catch (e) { return `CURATE ERROR: ${(e as Error).message}`; }
  }

  if (cmd === 'rules') {
    const n = Number(parts[1]);
    const rows = store.rules(Number.isFinite(n) && n > 0 ? Math.min(50, n) : 10);
    if (rows.length === 0) return 'CURATE: no batch rules yet.';
    return `CURATE RULES (${rows.length}):\n${rows.map(r =>
      `#${r.id} label=${r.label} text="${r.matchNorm}"${r.matchState ? ` state=${r.matchState}` : ''} applied=${r.appliedCount} by=${r.createdBy}`).join('\n')}`;
  }

  return `CURATE ERROR: unknown command "${cmd}".\n${curateHelp()}`;
}
