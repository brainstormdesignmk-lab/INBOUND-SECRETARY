import { Db } from './db';

/** THE CLIENT WATCH (operator brief 2026-12-22): a client who chose to leave
 *  his criteria + name + phone after «да ги забележам Вашите критериуми и да
 *  Ве известам…». One row per lead: the criteria for the matching pass, and
 *  the pending web-app sync (customer_leads /clients). */
export interface LeadCriteria {
  service?: 'buy' | 'rent';
  house?: boolean;
  plac?: boolean;
  business?: boolean;
  garsonjera?: boolean;
  residential?: boolean;
  yard?: boolean;
  bedrooms?: number;
  bedroomsMin?: number;
  bedroomsMax?: number;
  sqm?: number;
  budget?: string;
  priceMin?: string;
  sqmRate?: number;
  areas: string[];
}

export interface LeadWatchRow {
  id: number;
  chatId: string;
  name: string;
  phone: string;
  service: string;
  propertyType: string;
  roomType: string;
  neighborhoods: string[];
  minPrice: number | null;
  maxPrice: number | null;
  minArea: number | null;
  criteria: LeadCriteria;
  notifiedEbs: number[];
  syncStatus: 'pending' | 'synced' | 'failed';
  remoteLeadId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LeadWatchInput {
  chatId: string;
  name: string;
  phone: string;
  service: string;
  propertyType: string;
  roomType: string;
  neighborhoods: string[];
  minPrice?: number | null;
  maxPrice?: number | null;
  minArea?: number | null;
  criteria: LeadCriteria;
}

interface RawRow {
  id: number;
  chat_id: string;
  name: string;
  phone: string;
  service: string;
  property_type: string;
  room_type: string;
  neighborhoods: string;
  min_price: number | null;
  max_price: number | null;
  min_area: number | null;
  criteria: string;
  notified_ebs: string;
  sync_status: string;
  remote_lead_id: string | null;
  created_at: number;
  updated_at: number;
}

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  try {
    const parsed = JSON.parse(text ?? '');
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function toRow(r: RawRow): LeadWatchRow {
  return {
    id: r.id,
    chatId: r.chat_id,
    name: r.name,
    phone: r.phone,
    service: r.service,
    propertyType: r.property_type,
    roomType: r.room_type,
    neighborhoods: parseJson<string[]>(r.neighborhoods, []),
    minPrice: r.min_price,
    maxPrice: r.max_price,
    minArea: r.min_area,
    criteria: parseJson<LeadCriteria>(r.criteria, { areas: [] }),
    notifiedEbs: parseJson<number[]>(r.notified_ebs, []),
    syncStatus: (r.sync_status === 'synced' || r.sync_status === 'failed' ? r.sync_status : 'pending'),
    remoteLeadId: r.remote_lead_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export class LeadWatchStore {
  constructor(private db: Db) {}

  /** Record (or refresh) the watch for this chat. A repeated capture keeps the
   *  already-notified EBs so the client is never messaged twice for the same
   *  property. */
  record(input: LeadWatchInput): LeadWatchRow {
    const now = Date.now();
    const existing = this.db.db.prepare(
      'SELECT * FROM lead_watches WHERE chat_id = ? ORDER BY id DESC LIMIT 1'
    ).get(input.chatId) as RawRow | undefined;
    if (existing) {
      const notified = parseJson<number[]>(existing.notified_ebs, []);
      this.db.db.prepare(
        `UPDATE lead_watches
           SET name = ?, phone = ?, service = ?, property_type = ?, room_type = ?,
               neighborhoods = ?, min_price = ?, max_price = ?, min_area = ?,
               criteria = ?, sync_status = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        input.name, input.phone, input.service, input.propertyType, input.roomType,
        JSON.stringify(input.neighborhoods), input.minPrice ?? null, input.maxPrice ?? null,
        input.minArea ?? null, JSON.stringify(input.criteria), 'pending', now, existing.id,
      );
      return this.getById(existing.id)!;
    }
    const info = this.db.db.prepare(
      `INSERT INTO lead_watches
         (chat_id, name, phone, service, property_type, room_type, neighborhoods,
          min_price, max_price, min_area, criteria, notified_ebs, sync_status,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'pending', ?, ?)`
    ).run(
      input.chatId, input.name, input.phone, input.service, input.propertyType,
      input.roomType, JSON.stringify(input.neighborhoods), input.minPrice ?? null,
      input.maxPrice ?? null, input.minArea ?? null, JSON.stringify(input.criteria),
      now, now,
    );
    return this.getById(Number(info.lastInsertRowid))!;
  }

  getById(id: number): LeadWatchRow | undefined {
    const r = this.db.db.prepare('SELECT * FROM lead_watches WHERE id = ?').get(id) as RawRow | undefined;
    return r ? toRow(r) : undefined;
  }

  listAll(): LeadWatchRow[] {
    const rows = this.db.db.prepare('SELECT * FROM lead_watches ORDER BY id ASC').all() as RawRow[];
    return rows.map(toRow);
  }

  listPendingSync(): LeadWatchRow[] {
    const rows = this.db.db.prepare(
      "SELECT * FROM lead_watches WHERE sync_status IN ('pending', 'failed') AND name != '' AND phone != '' ORDER BY id ASC"
    ).all() as RawRow[];
    return rows.map(toRow);
  }

  markSynced(id: number, remoteLeadId?: string): void {
    this.db.db.prepare(
      "UPDATE lead_watches SET sync_status = 'synced', remote_lead_id = COALESCE(?, remote_lead_id), updated_at = ? WHERE id = ?"
    ).run(remoteLeadId ?? null, Date.now(), id);
  }

  markSyncFailed(id: number): void {
    this.db.db.prepare("UPDATE lead_watches SET sync_status = 'failed', updated_at = ? WHERE id = ?")
      .run(Date.now(), id);
  }

  markNotified(id: number, eb: number): void {
    const row = this.getById(id);
    if (!row) return;
    if (row.notifiedEbs.includes(eb)) return;
    const next = [...row.notifiedEbs, eb];
    this.db.db.prepare('UPDATE lead_watches SET notified_ebs = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(next), Date.now(), id);
  }
}
