// Fresh supply requests to try every step of Objective 3 with today's dates. Everything goes through the
// system's own routes, as the branch, Admin and Logistics would do it; nothing is deleted:
//   1. open requests that nobody touched for days are closed the normal way (cancelled with a reason, or
//      delivered, received and resolved when they are already on the road);
//   2. one new request is made for each step that has no fresh one yet, at the active branches.
// Runs inside one transaction of the caller; a step that fails is taken back whole (savepoint) and reported.
// Running it again only fills the steps that are missing. Used by `npm run demo:supply` (the database in
// .env, dry run unless --apply) and by the local API (`npm run dev:api`).
import { createApp } from '../../functions/api/app.ts';
import type { Db, Row } from '../../functions/api/lib/db.ts';
import type { FileStore } from '../../functions/api/lib/env.ts';
import { addDays, manilaDate, nextWorkingDayOrSame } from '../../functions/api/services/workingDays.ts';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const OLD_DAYS = 3;
export const REPLACED = 'Replaced by a newer request.';
export const STEPS = {
  submitted: 'Submitted, waiting for the review of Admin', submitted_urgent: 'Submitted, Critical', under_review: 'Under review', returned: 'Returned to the branch: incomplete details',
  on_hold: 'On hold: the warehouse is short', restocked: 'On hold, and the stock is back: resume it', waiting_logistics: 'Endorsed: Logistics accepts the schedule',
  date_missed: 'Endorsed, but its date can no longer be met: Logistics asks for a new date', date_change: 'New delivery date asked: Admin decides', scheduled: 'Scheduled',
  preparing: 'Preparing: ready to dispatch', late_to_leave: 'Preparing, overdue: it had to leave already', shortage: 'Shortage reported: Admin decides again', dispatched: 'On the road',
  dispatched_late: 'On the road, later than the confirmed date', delivered: 'Delivered: the branch confirms the receipt', discrepancy: 'Damaged items: Admin resolves', investigation: 'Damaged items: Logistics reports its findings',
} as const;
type Step = keyof typeof STEPS;

/** Acts as a user without a password, inside this process only. */
const trustedAuth = (): any => {
  const refuse = async () => { throw new Error('Not available while seeding.'); };
  return {
    signIn: async () => null, verify: async (t: string) => (t.startsWith('seed:') ? { authUserId: t.slice(5), sessionId: null } : null),
    createUser: refuse, updateUser: refuse, deleteUser: refuse, inviteUser: refuse, sendPasswordReset: refuse, revoke: async () => {}, revokeOthers: async () => {}, revokeAll: async () => {},
  };
};

export async function freshSupply(db: Db, files: FileStore, log: (line: string) => void = () => {}): Promise<{ closed: number; made: Record<string, string>; kept: string[]; skipped: string[] }> {
  const now = new Date();
  const today = manilaDate(now);
  /** A time on a day back; never in the future. */
  const at = (daysBack: number, hour: number) => { const t = new Date(`${addDays(today, -daysBack)}T${String(hour).padStart(2, '0')}:00:00+08:00`); return t > now ? new Date(now.getTime() - 20 * 60_000) : t; };
  const app = createApp({ db, auth: trustedAuth(), files, costingEnabled: false } as any);
  const staff = async (role: string) => {
    const [u] = await db.query(`select u.auth_user_id from users u join roles r on r.id = u.role_id where r.name = $1 and u.account_status = 'active' and u.auth_user_id is not null order by u.id limit 1`, [role]);
    if (!u) throw new Error(`No active ${role} account.`);
    return `seed:${u.auth_user_id}`;
  };
  const admin = await staff('admin');
  const logistics = await staff('logistics');
  const call = async (who: string, method: string, path: string, body?: unknown): Promise<any> => {
    const form = body instanceof FormData;
    const res = await app.request(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${who}`, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: form ? body : JSON.stringify(body) } : {}) });
    const json: any = await res.json().catch(() => null);
    if (res.status >= 400) throw new Error(`${method} ${path}: ${JSON.stringify(json?.errors ?? json?.message ?? res.status).slice(0, 260)}`);
    return json?.data;
  };
  const act = (who: string, id: number, action: string, body: Row = {}) => call(who, 'POST', `/supply-requests/${id}/${action}`, body);
  /** History rows written from here on carry this time ('' = now). Local to the transaction. */
  const asOf = (when: Date | null) => db.query(`select set_config('franchisetitan.history_at', $1, true)`, [when ? when.toISOString() : '']);
  const pod = (id: number, actual: Date) => {
    const f = new FormData();
    f.append('file', new File([PNG], 'proof-of-delivery.png', { type: 'image/png' })); f.append('received_by', 'Branch crew'); f.append('actual_delivered_at', actual.toISOString());
    return call(logistics, 'POST', `/supply-requests/${id}/pod`, f);
  };
  const receipt = async (owner: string, id: number, damaged = 0) => {
    const items = await db.query(`select id, coalesce(quantity_prepared, quantity_endorsed, quantity_requested)::float as q from supply_request_items where supply_request_id = $1 order by id`, [id]);
    const f = new FormData();
    f.append('lines', JSON.stringify(items.filter((i) => i.q > 0).map((i, n) => ({ item_id: i.id, good: i.q - (n ? 0 : damaged), damaged: n ? 0 : damaged, short: 0, ...(damaged && !n ? { damage_reason: 'Crushed on the way' } : {}) }))));
    if (damaged) f.append(`photo_${items[0].id}`, new File([PNG], 'damaged-items.png', { type: 'image/png' }));
    return call(owner, 'POST', `/supply-requests/${id}/receipt`, f);
  };

  const branches = await db.query(
    `select l.id, l.name, l.brand_id, l.address, l.city, l.province, l.contact_number, u.auth_user_id, supply_travel_days(l.id) as travel
     from franchise_locations l join franchisees f on f.id = l.franchisee_id join users u on u.id = f.user_id
     where l.type = 'franchise' and l.is_active and l.archived_at is null and u.account_status = 'active' and u.auth_user_id is not null order by supply_travel_days(l.id), l.id`);
  if (!branches.length) throw new Error('No active branch with an active account.');
  const ownerOf = new Map(branches.map((b) => [Number(b.id), `seed:${b.auth_user_id}`]));
  const guarded = async (run: () => Promise<void>, failed: (message: string) => void) => {
    await db.query('savepoint fresh_supply');
    try { await run(); await db.query('release savepoint fresh_supply'); } catch (error) { await db.query('rollback to savepoint fresh_supply'); failed((error as Error).message); }
  };
  const report = { closed: 0, made: {} as Record<string, string>, kept: [] as string[], skipped: [] as string[] };

  // ---- 1. close what is old ----
  await asOf(null);
  // Older demo rows with both the POD and the receipt that stayed "Dispatched": their own history says Completed.
  const stuck = await db.query(
    `update supply_requests sr set status = 'completed', completed_at = coalesce(sr.completed_at, sr.branch_received_at)
     from deliveries d where d.supply_request_id = sr.id and sr.status in ('dispatched', 'delivered') and d.pod_encoded_at is not null and sr.branch_received_at is not null
       and not exists (select 1 from supply_request_items i where i.supply_request_id = sr.id and (coalesce(i.received_damaged, 0) > 0 or coalesce(i.received_short, 0) > 0)) returning sr.request_number`);
  for (const s of stuck) log(`completed ${s.request_number} (delivered and received before)`);
  report.closed += stuck.length;
  const old = await db.query(
    `select sr.id, sr.request_number, sr.status, sr.location_id, sr.branch_received_at, sr.investigation_asked_at, sr.investigation_done_at, d.departed_at, d.dispatched_at, d.eta_at, d.pod_encoded_at
     from supply_requests sr left join deliveries d on d.supply_request_id = sr.id
     where sr.status not in ('draft', 'completed', 'completed_with_discrepancy', 'rejected', 'cancelled') and coalesce(sr.status_changed_at, sr.updated_at) < now() - make_interval(days => $1::int) order by sr.id`, [OLD_DAYS]);
  for (const sr of old) {
    await guarded(async () => {
      if (['dispatched', 'delivered'].includes(sr.status)) {
        const owner = ownerOf.get(Number(sr.location_id));
        if (!sr.branch_received_at && !owner) throw new Error('its branch account is not active');
        if (!sr.pod_encoded_at) {
          const earliest = new Date(new Date(sr.dispatched_at ?? sr.departed_at).getTime() + 2 * 86_400_000 + 3600_000);
          const eta = new Date(sr.eta_at ?? earliest);
          await pod(sr.id, eta > earliest && eta < now ? eta : earliest < now ? earliest : now);
        }
        if (!sr.branch_received_at) await receipt(owner!, sr.id);
        const [after] = await db.query(`select status from supply_requests where id = $1`, [sr.id]);
        if (after.status === 'discrepancy_review') await act(admin, sr.id, 'discrepancy/resolve', { action: 'accept_loss', remarks: 'Closed with the delivery papers.' });
      } else if (sr.status === 'discrepancy_review') {
        if (sr.investigation_asked_at && !sr.investigation_done_at) await act(logistics, sr.id, 'discrepancy/findings', { findings: 'Boxes were crushed on the way.' });
        await act(admin, sr.id, 'discrepancy/resolve', { action: 'accept_loss', remarks: 'Closed with the delivery papers.' });
      } else await act(admin, sr.id, 'cancel', { reason: REPLACED });
      report.closed += 1;
      log(`closed   ${sr.request_number} (${sr.status})`);
    }, (message) => report.skipped.push(`${sr.request_number}: ${message}`));
  }

  // ---- 2. what is already there ----
  const open = await db.query(
    `select sr.id, sr.request_number, sr.status, sr.urgency, coalesce(sr.confirmed_delivery_date, sr.target_delivery_date)::text as due, supply_travel_days(sr.location_id) as travel, sr.restock_ready_notified_at,
       sr.investigation_asked_at, sr.investigation_done_at, d.late_reason,
       exists (select 1 from supply_request_date_revisions r where r.supply_request_id = sr.id and r.status = 'pending' and r.proposed_by_role = 'logistics') as date_pending,
       exists (select 1 from supply_shortage_reports s where s.supply_request_id = sr.id and s.status = 'pending') as short_pending
     from supply_requests sr left join deliveries d on d.supply_request_id = sr.id
     where sr.status not in ('draft', 'completed', 'completed_with_discrepancy', 'rejected', 'cancelled')`);
  const arrives = (travel: unknown) => addDays(nextWorkingDayOrSame(today), Number(travel));
  const stepOf = (r: Row): Step => {
    if (r.short_pending) return 'shortage';
    if (r.date_pending) return 'date_change';
    if (r.status === 'submitted') return r.urgency === 'normal' ? 'submitted' : 'submitted_urgent';
    if (r.status === 'on_hold') return r.restock_ready_notified_at ? 'restocked' : 'on_hold';
    if (r.status === 'waiting_logistics') return String(r.due).slice(0, 10) < arrives(r.travel) ? 'date_missed' : 'waiting_logistics';
    if (r.status === 'preparing') return today > addDays(String(r.due).slice(0, 10), -Number(r.travel)) ? 'late_to_leave' : 'preparing';
    if (r.status === 'dispatched') return r.late_reason ? 'dispatched_late' : 'dispatched';
    if (r.status === 'discrepancy_review') return r.investigation_asked_at && !r.investigation_done_at ? 'investigation' : 'discrepancy';
    return r.status as Step;
  };
  const present = new Set(open.map(stepOf));

  // ---- 3. one new request per missing step ----
  const [warehouse] = await db.query(`select id from franchise_locations where type = 'warehouse' and is_active order by id limit 1`);
  const stockOf = (brandId: number) => db.query(
    `select p.id, p.name, p.unit, i.id as inventory_id, (i.current_stock - coalesce((select sum(v.quantity) from supply_reservations v where v.product_id = p.id and v.status = 'active'), 0))::float as free
     from products p join inventories i on i.product_id = p.id and i.location_id = $2 where p.brand_id = $1 and p.is_active and p.archived_at is null order by p.id`, [brandId, warehouse.id]);
  let turn = 0;
  let vehicle = 0;
  const make = async (step: Step) => {
    const branch = branches[turn % branches.length];
    const round = turn++;
    const owner = ownerOf.get(Number(branch.id))!;
    const products = await stockOf(Number(branch.brand_id));
    const enough = products.filter((p) => p.free >= 30);
    const short = step === 'on_hold';
    const picked = short ? [...products].filter((p) => p.free >= 0).sort((a, b) => a.free - b.free).slice(0, 1) : [enough[(round * 2) % enough.length], enough[(round * 2 + 1) % enough.length]].filter((p, i, all) => p && all.indexOf(p) === i);
    if (!picked.length) throw new Error(`${branch.name}: no warehouse item to ask for`);
    const urgent = step === 'submitted_urgent';
    const created = { submitted: at(0, 9), submitted_urgent: at(0, 10), under_review: at(0, 8), returned: at(1, 9) }[step as string] ?? (['dispatched', 'dispatched_late'].includes(step) ? at(3, 9) : ['delivered', 'discrepancy', 'investigation'].includes(step) ? at(5, 9) : at(1, 9));
    const next = (minutes: number) => { const t = new Date(created.getTime() + minutes * 60_000); return t > now ? now : t; };
    await asOf(created);
    const sr = await call(owner, 'POST', '/supply-requests', {
      location_id: branch.id, urgency: urgent ? 'critical' : 'normal', urgency_reason: urgent ? 'Sold out since this morning' : null, bulk_reason: 'Stock for the coming week',
      delivery_address: String(branch.address ?? '').length >= 10 ? branch.address : `${branch.name}, ${branch.city ?? ''} ${branch.province ?? ''}`.trim(), contact_number: branch.contact_number || '09171234567',
      items: picked.map((p, i) => ({ product_id: p.id, quantity_requested: short ? Math.ceil(p.free) + 12 : 6 + ((round + i) % 5) })),
    });
    const id = Number(sr.id);
    const times: Row = { created_at: created, submitted_at: created, status_changed_at: created, updated_at: created };
    const reviewed = next(45);
    const done = async () => { // the columns follow the same times as the history
      const cols = Object.keys(times);
      await db.query(`update supply_requests set ${cols.map((c, i) => `"${c}" = $${i + 2}`).join(', ')} where id = $1`, [id, ...cols.map((c) => (times[c] instanceof Date ? times[c].toISOString() : times[c]))]);
      await asOf(null);
      return sr.request_number as string;
    };
    const stamp = (when: Date, ...cols: string[]) => { for (const c of cols) times[c] = when; times.status_changed_at = when; times.updated_at = when; };
    if (['submitted', 'submitted_urgent'].includes(step)) return done();

    await asOf(reviewed);
    await act(admin, id, 'start-review');
    stamp(reviewed, 'reviewed_at');
    if (step === 'under_review') return done();
    if (step === 'returned') {
      await asOf(next(60));
      await act(admin, id, 'return', { reason: 'Please add the landmark and who receives the delivery.' });
      stamp(next(60), 'returned_at');
      return done();
    }
    if (short || step === 'restocked') { // 'restocked': held as if short; the warehouse can cover it by now
      await asOf(next(60));
      await act(admin, id, 'fulfillment', { type: 'hold', reason: 'The supplier delivers this week', items: sr.items.map((i: Row) => ({ item_id: i.id, available: 0, restock_date: addDays(today, 3) })) });
      stamp(next(60), 'on_hold_at');
      return done();
    }
    await asOf(next(60));
    await act(admin, id, 'endorse');
    stamp(next(60), 'endorsed_at');
    if (step === 'waiting_logistics') return done();
    if (step === 'date_missed') { times.target_delivery_date = addDays(today, 1); return done(); }
    if (step === 'date_change') {
      await asOf(next(120));
      await act(logistics, id, 'date-change', { proposed_date: addDays(arrives(branch.travel), 3), reason: 'The delivery truck is in repair' });
      return done();
    }
    await asOf(next(120));
    await act(logistics, id, 'accept-schedule');
    stamp(next(120), 'scheduled_at');
    if (step === 'scheduled') return done();
    await asOf(next(180));
    await act(logistics, id, 'prepare');
    stamp(next(180), 'preparing_at');
    if (step === 'preparing') return done();
    if (step === 'late_to_leave') { times.target_delivery_date = addDays(today, 1); times.confirmed_delivery_date = addDays(today, 1); return done(); }
    if (step === 'shortage') {
      await act(logistics, id, 'shortage', { reason: 'Some packs were wet', items: sr.items.map((i: Row, n: number) => ({ item_id: i.id, actual_count: n ? 500 : Number(i.quantity_requested) - 2 })) });
      return done();
    }
    // On the road, and what comes after.
    const road = Number(branch.travel);
    const arrived = ['delivered', 'discrepancy', 'investigation'].includes(step);
    const departed = arrived ? at(road + 1, 8) : at(1, 8);
    const due = addDays(manilaDate(departed), road);
    const eta = step === 'dispatched_late' ? addDays(due, 2) : due;
    vehicle += 1;
    await asOf(departed);
    await db.query(`update supply_requests set target_delivery_date = $2, confirmed_delivery_date = $2 where id = $1`, [id, due]);
    await act(logistics, id, 'dispatch', {
      driver_name: ['Ramon Villanueva', 'Jose Mercado', 'Allan Pineda', 'Dante Aguilar', 'Rico Salazar'][(vehicle - 1) % 5], driver_contact: `0918${String(manilaDate(now).slice(5).replace('-', ''))}${String(100 + vehicle).slice(-3)}`,
      plate_number: `NF${'ABCDEFGHJK'[vehicle % 10]} ${today.slice(8)}${String(10 + vehicle)}`, departed_at: departed.toISOString(), eta_at: new Date(`${eta}T09:00:00+08:00`).toISOString(), ...(eta > due ? { late_reason: 'Road works on the way: one more stop' } : {}),
    });
    stamp(departed, 'stock_deducted_at');
    if (!arrived) return done();
    const delivered = at(1, 14);
    await asOf(delivered);
    await pod(id, delivered);
    stamp(delivered);
    await db.query(`update deliveries set pod_encoded_at = $2 where supply_request_id = $1`, [id, delivered.toISOString()]);
    if (step === 'delivered') return done();
    await asOf(at(0, 8));
    await receipt(owner, id, 2);
    stamp(at(0, 8), 'branch_received_at');
    if (step === 'investigation') {
      await asOf(at(0, 9));
      await act(admin, id, 'discrepancy/resolve', { action: 'logistics_investigation', remarks: 'Check how the boxes were stacked.' });
      stamp(at(0, 9), 'investigation_asked_at');
    }
    return done();
  };
  for (const step of Object.keys(STEPS) as Step[]) {
    if (present.has(step)) { report.kept.push(step); continue; }
    await guarded(async () => { report.made[step] = await make(step); log(`made     ${report.made[step]}  ${STEPS[step]}`); }, (message) => { delete report.made[step]; report.skipped.push(`${step}: ${message}`); });
  }
  await asOf(null);
  // Admin's "Stock is back" bell for the restocked one, and the overdue bells.
  await call(admin, 'POST', '/supply-requests/alerts/run');
  return report;
}
