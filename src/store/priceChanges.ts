import { Db } from './db';

/** Local calendar date as ISO `YYYY-MM-DD` — the value HTML `<input type=date>`
 *  reads for the app's «KONTROLA NA» (last owner control) field. */
export function localControlDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Validate/fallback for the control date carried by a queued price row. */
export function normalizeControlDate(value: unknown): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/u.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))) return s;
  return localControlDate();
}

export interface PriceChangeRow {
  id: number;
  eb: number;
  oldPrice: number | null;
  newPrice: number;
  /** Owner's clean figures on this change (NULL for legacy rows). Hermes
   *  writes cleanNew into the app's clean_price column; newPrice stays the
   *  final/agency price. */
  cleanOld: number | null;
  cleanNew: number | null;
  /** Agency percentage used for the SELL recompute (NULL for rent). */
  agencyPercent: number | null;
  /** Date of the last owner control (the app's «KONTROLA NA» field), ISO
   *  `YYYY-MM-DD`. Hermes writes it into properties.control_date with the
   *  price, regardless of whether a visit is later arranged. */
  controlDate: string | null;
  source: string;
  status: 'pending' | 'resolved';
  chatId: string;
  createdAt: number;
  resolvedAt: number | null;
}

/** The owner dictated a new price — recorded for Hermes to sync to the public
 *  app (Lovable/Cloudflare), then resolve. pending = not yet synced. */
export class PriceChangeStore {
  constructor(private db: Db) {}

  insert(p: {
    eb: number; oldPrice?: number | null; newPrice: number; chatId?: string; source?: string;
    /** The owner's CLEAN prices on this change (owner-confirmation path) — the
     *  figure Hermes writes into the app's clean-price field. `newPrice` stays
     *  the FINAL price, so the existing public-price sync keeps working. */
    cleanOld?: number | null; cleanNew?: number | null; agencyPercent?: number | null;
    /** Last-control date for the app's «KONTROLA NA» field; defaults to today. */
    controlDate?: string | null;
  }): number {
    const info = this.db.db.prepare(
      `INSERT INTO price_changes (eb, old_price, new_price, source, chat_id, created_at, clean_old, clean_new, agency_percent, control_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      p.eb, p.oldPrice ?? null, p.newPrice, p.source ?? 'owner',
      p.chatId ?? '', Date.now(),
      p.cleanOld ?? null, p.cleanNew ?? null, p.agencyPercent ?? null,
      normalizeControlDate(p.controlDate)
    );
    return Number(info.lastInsertRowid);
  }

  listPending(): PriceChangeRow[] {
    return this.db.db.prepare(
      `SELECT id, eb, old_price as oldPrice, new_price as newPrice, source,
              status, chat_id as chatId, created_at as createdAt, resolved_at as resolvedAt,
              clean_old as cleanOld, clean_new as cleanNew, agency_percent as agencyPercent,
              control_date as controlDate
       FROM price_changes WHERE status = 'pending' ORDER BY created_at`
    ).all() as PriceChangeRow[];
  }

  resolve(id: number): void {
    this.db.db.prepare(
      `UPDATE price_changes SET status = 'resolved', resolved_at = ? WHERE id = ?`
    ).run(Date.now(), id);
  }
}
