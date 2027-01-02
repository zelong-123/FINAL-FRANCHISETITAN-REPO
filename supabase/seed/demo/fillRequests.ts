// Demo data: gives the deliveries of fillDays.ts the supply request they came from, so the branch inventory,
// the request records, the warehouse and the forecast tell the same story. For every branch and delivery day:
//   - one completed request (submitted, reviewed, endorsed, scheduled, dispatched, received, POD);
//   - the received stock in the branch inventory now names that request, the way Confirm Receipt writes it;
//   - the warehouse history: supplier deliveries on the 1st and 16th, and the dispatch of each request. What
//     came in equals what went out, so the stock of the warehouse today does not change;
//   - the delivery in the stock history of the branch.
// It also gives a demo inquiry the same email as its franchisee. Safe to run again: only deliveries without a
// request are used. Used after fillMissingDays by `npm run demo:fill` and by the local API.
import { statSync } from 'node:fs';
import type { Db, Row } from './common.ts';
import { addDays, addWorkingDays, at, Batch, daysBetween, Ids, manilaDay, MODELS, nextWeekday, prevWeekday, rng, round } from './common.ts';
import type { Mat, SimRequest, SimResult } from './branches.ts';
import { writeSupply } from './supply.ts';

const ORDER = ['documents', 'supply_requests', 'supply_request_items', 'supply_reservations', 'deliveries', 'supply_request_status_histories', 'inventories', 'inventory_transactions', 'inventory_audit_logs'];
const byLogin = async (db: Db, role: string, email: string) => (await db.query(
  `select u.*, r.name as role_name from users u join roles r on r.id = u.role_id where r.name = $1 and u.account_status = 'active' order by (lower(u.email) = $2) desc, u.id limit 1`, [role, email]))[0];

export async function connectDeliveries(db: Db): Promise<Row[]> {
  // A demo inquiry kept its sample address while its franchisee signs in with another one.
  await db.query(
    `update franchise_inquiries i set email = a.email from applicants a where a.inquiry_id = i.id and a.status = 'active_franchisee' and a.email is not null
       and i.email like '%@demo.example.com' and lower(i.email) <> lower(a.email)`,
  );
  await db.query(`select connect_branch_records()`);
  const received = await db.query(
    `select v.id, v.location_id, v.material_id, v.quantity_delta_milli::text as milli, v.occurred_at, m.name, m.unit, m.warehouse_product_id as wp
     from profittrack_material_movements v join profittrack_materials m on m.id = v.material_id
       join products p on p.id = m.warehouse_product_id and lower(trim(p.unit)) = lower(trim(m.unit))
     where v.type = 'receipt' and v.idempotency_key like 'demo-fill-receipt-%' and v.quantity_delta_milli >= 5 order by v.location_id, v.occurred_at, v.id`,
  );
  const admin = await byLogin(db, 'admin', 'admin@franchisetitan.local');
  const logistics = await byLogin(db, 'logistics', 'logistics@franchisetitan.local');
  const [warehouse] = await db.query(`select id from franchise_locations where type = 'warehouse' and is_active = true order by id limit 1`);
  if (!received.length || !admin || !logistics || !warehouse) return [];

  // ---- One request for each branch and delivery day ----
  const sims = new Map<number, SimResult>();
  const moves = new Map<SimRequest, { id: number; product: number }[]>();
  const perDay = new Map<string, SimRequest>();
  for (const v of received) {
    const loc = Number(v.location_id);
    if (!sims.has(loc)) {
      const [location] = await db.query(`select * from franchise_locations where id = $1`, [loc]);
      const [user] = await db.query(`select u.*, 'franchisee' as role_name from users u join franchisees f on f.user_id = u.id where f.id = $1`, [location.franchisee_id]);
      sims.set(loc, { branch: { spec: { code: String(location.branch_code), openStates: [], extras: [], forecast: {} }, location, user, mats: [], recipes: [] }, days: [], receipts: [], requests: [], stock: new Map(), finished: new Map() } as unknown as SimResult);
    }
    const sim = sims.get(loc)!;
    let mat = sim.branch.mats.find((m) => m.id === Number(v.material_id));
    if (!mat) { mat = { id: Number(v.material_id), name: v.name, unit: v.unit, wp: Number(v.wp) } as Mat; sim.branch.mats.push(mat); }
    const when = new Date(v.occurred_at);
    const day = manilaDay(when);
    const key = `${loc}|${day}`;
    let req = perDay.get(key);
    if (!req) {
      const createdDay = prevWeekday(addDays(day, -4));
      req = { branch: sim.branch, created: at(createdDay, rng(`fill-request:${key}`).time('08:40', '10:20')), createdDay, delivery: day, lines: [], state: null, podAt: at(day, '10:20') };
      perDay.set(key, req);
      sim.requests.push(req);
      sim.receipts.push({ req, at: when, lines: [] });
      moves.set(req, []);
    }
    req.lines.push({ mat, qty: round(Number(v.milli) / 1000, 2) });
    moves.get(req)!.push({ id: Number(v.id), product: mat.wp! });
  }
  const ids = new Ids(db);
  const batch = new Batch();
  const pod = new URL('./files/pod.png', import.meta.url);
  const docs = { pod: { path: 'demo/defense-2026-11-25/pod.png', name: 'pod.png', mime: 'image/png', size: statSync(pod).size } };
  const taken = (await db.query(`select request_number from supply_requests`)).map((r) => String(r.request_number));
  const { draws } = await writeSupply({ db, ids, batch, admin, logistics, warehouseId: Number(warehouse.id), docs, taken }, [...sims.values()]);

  // ---- The received stock names its request ----
  const renamed = [...moves].flatMap(([req, list]) => list.map((m) => ({ id: m.id, key: `receipt-${req.id}-${m.product}`, reason: `Received ${req.number}` })));

  // ---- The warehouse: as much comes in as goes out ----
  const stocked = new Map<number, Row>((await db.query(`select i.*, p.brand_id from inventories i join products p on p.id = i.product_id where i.location_id = $1`, [warehouse.id])).map((r) => [Number(r.product_id), r]));
  const firstDay = draws.map((d) => manilaDay(d.at)).sort()[0];
  const restocks = [prevWeekday(addDays(firstDay, -1))];
  for (let d = addDays(firstDay, 1); daysBetween(d, manilaDay(new Date())) >= 0; d = addDays(d, 1)) if (/-(01|16)$/.test(d)) restocks.push(nextWeekday(d));
  const touched: number[] = [];
  const write = async (inv: Row, type: string, quantity: number, when: Date, remarks: string, ref: number | null) => batch.add('inventory_transactions', {
    id: await ids.next('inventory_transactions'), inventory_id: inv.id, type, quantity, balance_before: 0, balance_after: 0, reference_type: ref ? MODELS.supply : null, reference_id: ref, remarks,
    recorded_by_user_id: logistics.id, transaction_date: when, created_at: when, updated_at: when,
  });
  for (const product of new Set(draws.map((d) => d.productId))) {
    let inv = stocked.get(product);
    if (!inv) {
      const id = await ids.next('inventories');
      const [p] = await db.query(`select brand_id from products where id = $1`, [product]);
      inv = { id, product_id: product, brand_id: p.brand_id };
      batch.add('inventories', { id, location_id: warehouse.id, product_id: product, current_stock: 0, reorder_level: 10, critical_level: 4 });
    }
    touched.push(Number(inv.id));
    const mine = draws.filter((d) => d.productId === product);
    for (const [i, day] of restocks.entries()) {
      const part = mine.filter((d) => d.at >= at(day, '09:00') && (!restocks[i + 1] || d.at < at(restocks[i + 1], '09:00')));
      const sum = round(part.reduce((s, d) => s + d.qty, 0), 2);
      if (sum <= 0) continue;
      await write(inv, 'adjustment_in', sum, at(day, '08:30'), 'Supplier delivery received at the Central Warehouse.', null);
      for (const d of part) await write(inv, 'fulfillment', -d.qty, d.at, `Dispatched ${d.number}`, d.requestId);
    }
  }

  // ---- The delivery in the stock history of the branch ----
  const rows = new Map<string, number>((await db.query(`select id, location_id, product_id from inventories where location_id = any($1::bigint[])`, [`{${[...sims.keys()].join(',')}}`])).map((r) => [`${r.location_id}|${r.product_id}`, Number(r.id)]));
  for (const sim of sims.values()) for (const rc of sim.receipts) for (const line of rc.req.lines) {
    const key = `${sim.branch.location.id}|${line.mat.wp}`;
    if (!rows.has(key)) {
      rows.set(key, await ids.next('inventories'));
      batch.add('inventories', { id: rows.get(key), location_id: sim.branch.location.id, product_id: line.mat.wp, current_stock: 0, reorder_level: 0, critical_level: 0, updated_by_user_id: sim.branch.user.id, created_at: rc.at, updated_at: rc.at });
    }
    batch.add('inventory_transactions', {
      id: await ids.next('inventory_transactions'), inventory_id: rows.get(key), type: 'replenishment', quantity: line.qty, balance_before: 0, balance_after: 0, reference_type: MODELS.supply, reference_id: rc.req.id,
      remarks: `Delivered ${rc.req.number}`, recorded_by_user_id: sim.branch.user.id, transaction_date: rc.at, created_at: rc.at, updated_at: rc.at,
    });
  }
  await batch.write(db, ORDER, () => {});
  await db.query(
    `update profittrack_material_movements m set idempotency_key = x.key, reason = x.reason from jsonb_to_recordset($1::jsonb) as x(id bigint, key text, reason text) where m.id = x.id`, [JSON.stringify(renamed)]);
  await db.query(
    `update profittrack_audit_events e set action = 'material.delivered', reason = x.reason from jsonb_to_recordset($1::jsonb) as x(id bigint, key text, reason text)
     where e.entity_type = 'material_movement' and e.entity_id = x.id and e.action = 'material.received'`, [JSON.stringify(renamed)]);
  // The balances of the warehouse rows, one after the other by date, from the first new one on.
  const since = at(restocks[0], '00:00');
  await db.query(
    `update inventory_transactions t set balance_before = s.after - t.quantity, balance_after = s.after
     from (
       select x.id, round(coalesce((select p.balance_after from inventory_transactions p where p.inventory_id = x.inventory_id and p.transaction_date < $2 order by p.transaction_date desc, p.id desc limit 1), 0)
         + sum(x.quantity) over (partition by x.inventory_id order by x.transaction_date, x.id), 2) as after
       from inventory_transactions x where x.inventory_id = any($1::bigint[]) and x.transaction_date >= $2
     ) s where s.id = t.id and (t.balance_after, t.balance_before) is distinct from (s.after, s.after - t.quantity)`, [`{${touched.join(',')}}`, since],
  );
  const added = (batch.tables.get('inventory_transactions') ?? []).filter((t) => t.type !== 'replenishment').map((t) => t.id);
  await db.query(
    `insert into inventory_audit_logs (actor_user_id, actor_role, brand_id, product_id, inventory_id, action, source, old_quantity, new_quantity, note, created_at, updated_at)
     select t.recorded_by_user_id, 'logistics', p.brand_id, p.id, i.id, case when t.type = 'fulfillment' then 'supply_request' else 'stock_adjusted' end, 'manual', t.balance_before, t.balance_after, t.remarks, t.transaction_date, t.transaction_date
     from inventory_transactions t join inventories i on i.id = t.inventory_id join products p on p.id = i.product_id where t.id = any($1::bigint[])`, [`{${added.join(',')}}`],
  );
  // The branch stock and the balances beside its deliveries follow the ledger (migration 20270102000002).
  await db.query(`select connect_branch_records()`);
  return [...sims.values()].map((s) => ({ branch: s.branch.location.name, requests: s.requests.length, items: s.requests.reduce((n, q) => n + q.lines.length, 0), from: s.requests[0].delivery, to: s.requests.at(-1)!.delivery }));
}
