// Demo data: the branches' last physical counts are from November, so every branch read "29 days ago"
// in red. This records one new count per branch, equal to what the system already has ("Counted, no
// change"), so no balance, level or forecast changes: only the last count moves. A few branches stay
// late on purpose, so the Stale data card and the three colours still have something to show.
import type { Db, Row } from '../../functions/api/lib/db.ts';

const DAY_MS = 86_400_000;
/** Days since the last count, by branch in order of id; null: left as it is (the red example). */
export const COUNT_DAYS = [1, 2, 1, 5, 2, 1, 2, 1, 9, null, 2];
const tier = (days: number) => (days > 14 ? 'red' : days >= 3 ? 'amber' : 'fresh');

export async function addRecentCounts(db: Db, now = Date.now()): Promise<Row[]> {
  const branches: Row[] = await db.query(
    `select l.id, l.name, f.user_id,
       (select max(o.occurred_at) from profittrack_counts c join profittrack_operations o on o.id = c.operation_id where c.location_id = l.id) as last_at
     from franchise_locations l join franchisees f on f.id = l.franchisee_id
     where l.archived_at is null and l.is_active and f.user_id is not null
       and exists (select 1 from profittrack_materials m where m.location_id = l.id) order by l.id`,
  );
  const done: Row[] = [];
  for (const [i, b] of branches.entries()) {
    const target = COUNT_DAYS[i % COUNT_DAYS.length];
    const age = b.last_at ? (now - new Date(b.last_at).getTime()) / DAY_MS : Infinity;
    if (target === null || tier(age) === tier(target) || age < target) continue;
    // After closing, 8:30 PM in Manila, that many days ago.
    const day = new Date(now + 8 * 3_600_000 - target * DAY_MS).toISOString().slice(0, 10);
    const at = new Date(`${day}T20:30:00+08:00`);
    const materials: Row[] = await db.query(
      `select m.id, bal.quantity_milli from profittrack_materials m join profittrack_material_balances bal on bal.material_id = m.id
       where m.location_id = $1 and bal.quantity_milli >= 0 order by m.id`, [b.id],
    );
    if (!materials.length) continue;
    const [op] = await db.query(
      `insert into profittrack_operations (location_id, type, idempotency_key, request_fingerprint, recorded_by_user_id, reason, occurred_at, created_at, updated_at)
       values ($1, 'count_batch', $2, 'demo', $3, 'Physical count', $4, $4, $4) on conflict do nothing returning id`,
      [b.id, `demo-recount-${b.id}-${day}`, b.user_id, at],
    );
    if (!op) continue;
    for (const m of materials) {
      await db.query(
        `insert into profittrack_counts (location_id, operation_id, material_id, recorded_quantity_milli, counted_quantity_milli, quantity_delta_milli, created_at, updated_at)
         values ($1, $2, $3, $4, $4, 0, $5, $5)`, [b.id, op.id, m.id, m.quantity_milli, at],
      );
      await db.query(
        `insert into profittrack_material_movements (location_id, material_id, type, quantity_delta_milli, operation_id, reason, recorded_by_user_id, occurred_at, created_at, updated_at)
         values ($1, $2, 'physical_count', 0, $3, 'Counted, no change', $4, $5, $5, $5)`, [b.id, m.id, op.id, b.user_id, at],
      );
    }
    done.push({ id: b.id, name: b.name, from: Number.isFinite(age) ? Math.floor(age) : null, to: target, materials: materials.length });
  }
  return done;
}
