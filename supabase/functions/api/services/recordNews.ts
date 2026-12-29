// The blinking blue dot beside a name: something changed in a record, until this user opens it.
import type { Db, Row } from '../lib/db.ts';

export const NEWS_TYPES = ['inquiry', 'applicant', 'supply_request', 'user'] as const;
export type NewsType = typeof NEWS_TYPES[number];

/** Alerts that only repeat what is already known, or belong to Activities, which has its own dot. */
const NO_DOT = /^(schedule_|follow_up_|applicant_overdue|applicant_stalled|applicant_unassigned|supply_request_overdue|supply_request_receipt_reminder|inquiry_rejected)/;
const KEYS: [string, NewsType][] = [['inquiry_id', 'inquiry'], ['applicant_id', 'applicant'], ['supply_request_id', 'supply_request']];

export async function noteRecord(db: Db, userIds: unknown[], type: NewsType, recordId: number, label: string): Promise<void> {
  const ids = [...new Set(userIds.filter(Boolean).map(Number))];
  if (!ids.length) return;
  await db.query(
    `insert into record_news (user_id, record_type, record_id, label) select u, $2, $3, $4 from unnest($1::bigint[]) u
     on conflict (user_id, record_type, record_id) do update set label = excluded.label, news_at = now(), seen_at = null`,
    [`{${ids.join(',')}}`, type, recordId, label],
  );
}

/** The same, for every active user of a role. `except`: who made the change, when that user needs no dot. */
export async function noteRole(db: Db, role: string, type: NewsType, recordId: number, label: string, except?: number | null): Promise<void> {
  const users = await db.query(`select u.id from users u join roles r on r.id = u.role_id where r.name = $1 and u.account_status = 'active' and u.id is distinct from $2::bigint`, [role, except ?? null]);
  await noteRecord(db, users.map((u) => u.id), type, recordId, label);
}

/** A notification about a record also puts the dot beside that record. */
export async function noteNotification(db: Db, userId: number, type: string, title: string, data: Row): Promise<void> {
  if (NO_DOT.test(type)) return;
  const found = KEYS.find(([key]) => data[key]);
  if (found) await noteRecord(db, [userId], found[1], Number(data[found[0]]), title);
}

export async function markSeen(db: Db, userId: number, type: NewsType, ids: unknown[]): Promise<void> {
  const list = ids.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 50);
  if (!list.length) return;
  await db.query(`update record_news set seen_at = now() where user_id = $1 and record_type = $2 and record_id = any($3::bigint[]) and seen_at is null`, [userId, type, `{${list.join(',')}}`]);
  // The bell's notifications about the same record are read too: the user is looking at it.
  const key = KEYS.find(([, kind]) => kind === type)?.[0];
  if (key) await db.query(`update system_notifications set read_at = now() where user_id = $1 and read_at is null and data ->> '${key}' = any($2::text[])`, [userId, `{${list.join(',')}}`]);
}

/** What this user has not opened yet: record id → what is new. */
export async function newsOf(db: Db, userId: number, type: NewsType): Promise<Map<number, string>> {
  const rows = await db.query(`select record_id, label from record_news where user_id = $1 and record_type = $2 and seen_at is null`, [userId, type]);
  return new Map(rows.map((r) => [Number(r.record_id), String(r.label)]));
}
