// Demo data: records the days a branch has no production for, up to yesterday, so the forecast, the
// Branches panel and the dashboards read a complete history on any date, not only near the demo day.
// Every branch with recipes is filled. Each one has its own pattern (weekend crowd, office days, holiday
// rush, a new branch that is still growing, an event), and so has each of its products.
//
// It only adds: a day that already has production is never touched, and nothing is changed or deleted.
//   - production of the branch's products, which uses raw materials through the recipes;
//   - stock received, so nothing runs below zero. A branch ends near the stock it has now (the low,
//     overstocked and out-of-stock examples stay) or with about a week of stock when it would have less,
//     and at every count already in the records the stock is still the amount that was counted;
//   - physical counts, with a little spoilage on perishables;
//   - Christmas and New Year as closed days for the branches that do not open then;
//   - two examples to show in the chart: a week left out (GoDo San Pedro) and days without records (Daily Dash
//     Muntinlupa, which stay empty).
// Safe to run again: the next run only adds the days that are still missing. Used by `npm run demo:fill`
// (the database in .env, dry run unless --apply) and by the local API (`npm run dev:api`).
import type { Db, Row } from './common.ts';
import { addDays, at, Batch, daysBetween, dow, Ids, manilaDay, plusMinutes, rng } from './common.ts';
import { BRANCHES } from './branchSpecs.ts';
import { LEDGER_ORDER } from './ledger.ts';
import { COUNT_DAYS } from './recentCounts.ts';
import { evaluate } from '../../functions/api/services/materialStock.ts';

const BRAND_BASE: Record<string, number> = { kkopi: 14, godo: 10, 'daily dash': 12, 'la pasta': 8 };
const PERISHABLE = /milk|cream|ice\b|^ice|fruit|mango|avocado|lemon|calamansi|cheese|beef|bacon|hotdog|strawberry|puree|pulp/i;
const LOSSES = ['Spoiled or expired', 'Spilled or wasted', 'Used but not recorded', 'Damaged'];
/** How far back a missing day is filled. */
const MAX_DAYS = 60;

interface Character {
  /** Sunday to Saturday, around 1. */
  week: number[];
  /** A slow rise and fall: size, days per cycle, where it starts. */
  wave: [number, number, number];
  /** [from, to, factor, why] */
  seasons?: [string, string, number, string][];
  /** Christmas Day, New Year's Day. */
  closedOn: string[];
  /** An example to show: days the branch forgot to record. They stay empty. */
  unrecorded?: [string, string, string];
  /** An example to show: a week left out of the estimate (its Monday, why), with less production. */
  leftOutWeek?: [string, string];
}
const XMAS = '2026-12-25';
const NEW_YEAR = '2027-01-01';
const HOLIDAYS: Record<string, string> = { [XMAS]: 'Christmas Day', [NEW_YEAR]: "New Year's Day" };
const CHARACTERS: Record<string, Character> = {
  'KK-LPC-01': { week: [1.25, 0.85, 0.85, 0.9, 1, 1.1, 1.35], wave: [0.12, 40, 0.2], closedOn: [XMAS, NEW_YEAR] }, // homes: weekends
  'KK-BAC-01': { week: [1.1, 0.95, 0.9, 0.95, 1, 1.1, 1.2], wave: [0.08, 35, 0.5], closedOn: [XMAS] }, // new: still growing
  'GD-QZN-01': { week: [0.55, 1.15, 1.2, 1.2, 1.15, 1.05, 0.7], wave: [0.08, 45, 0.1], closedOn: [XMAS, NEW_YEAR], seasons: [['2026-12-19', '2027-01-04', 0.75, 'School break']] },
  'DD-PSG-01': { week: [1.4, 0.8, 0.8, 0.85, 0.95, 1.15, 1.45], wave: [0.06, 50, 0.3], closedOn: [], seasons: [['2026-12-12', '2026-12-31', 1.35, 'Holiday shoppers']] },
  'LP-MRK-01': { week: [1.35, 0.7, 0.75, 0.85, 0.95, 1.25, 1.4], wave: [0.1, 30, 0.7], closedOn: [XMAS, NEW_YEAR], seasons: [['2026-12-23', '2026-12-24', 1.7, 'Christmas orders'], ['2026-12-30', '2026-12-31', 1.6, 'New Year orders']] },
  'KK-MKT-01': { week: [0.5, 1.2, 1.2, 1.25, 1.2, 1.15, 0.65], wave: [0.08, 42, 0.9], closedOn: [XMAS, NEW_YEAR], seasons: [['2026-12-24', '2027-01-03', 0.8, 'Offices closed']] },
  'GD-SPL-01': { week: [1.15, 0.9, 0.9, 0.95, 1, 1.1, 1.2], wave: [0.28, 46, 0.05], closedOn: [XMAS], leftOutWeek: ['2026-12-14', 'Road work in front of the branch: shorter hours all week'] },
  'LP-ANT-01': { week: [1.6, 0.65, 0.7, 0.75, 0.85, 1.2, 1.7], wave: [0.1, 38, 0.4], closedOn: [NEW_YEAR], seasons: [['2026-12-26', '2027-01-03', 1.25, 'Visitors on vacation']] },
  'DD-TGG-01': { week: [0.6, 1.15, 1.15, 1.2, 1.2, 1.2, 0.75], wave: [0.07, 44, 0.6], closedOn: [], seasons: [['2026-12-18', '2026-12-18', 3, 'Company party order']] },
  'DD-LPC-01': { week: [1.15, 0.9, 0.9, 0.95, 1, 1.15, 1.25], wave: [0.1, 33, 0.25], closedOn: [XMAS, NEW_YEAR] }, // new: still growing
  'DD-MNT-01': { week: [1.05, 0.95, 1, 1, 1, 1.05, 1.1], wave: [0.18, 36, 0.55], closedOn: [NEW_YEAR], unrecorded: ['2026-12-14', '2026-12-18', 'The branch did not record these days'] },
};
const PLAIN: Character = { week: [1.1, 0.95, 0.95, 0.95, 1, 1.05, 1.15], wave: [0.12, 40, 0.3], closedOn: [XMAS, NEW_YEAR] };

const profileOf = (i: number, total: number) => (total <= 2 ? ['core', 'erratic'][i] : total === 3 ? ['core', 'erratic', 'intermittent'][i]
  : ['core', 'core', 'erratic', 'intermittent', 'lumpy', 'core'][i % 6]);
const swing = ([size, period, start]: [number, number, number], day: string) => 1 + size * Math.sin(2 * Math.PI * (daysBetween('2026-11-25', day) / period + start));

interface Mat { id: number; name: string; unit: string; low: number | null; critical: number | null; onHand: number; status: string | null }
interface Rec { id: number; versionId: number; finishedId: number | null; use: { mat: number; milli: number }[] }
interface Slot { day: string; from: Date; to: Date; delivery: Date; batches: { rec: Rec; pieces: number; at: Date }[]; countAt: Date | null; losses: Map<number, { milli: number; reason: string }> }

/** Pieces of each product on one day. It depends only on the branch, the product and the date. */
function piecesOn(code: string, c: Character, base: number, opening: string, recs: Rec[], day: string): number[] {
  const cores = recs.filter((_, i) => profileOf(i, recs.length) === 'core').length || 1;
  const perCore = (base * 2.2) / cores;
  const age = daysBetween(opening, day);
  let factor = Math.min(1, 0.6 + 0.4 * (age / 75)) * c.week[dow(day)] * swing(c.wave, day);
  for (const [from, to, f] of c.seasons ?? []) if (day >= from && day <= to) factor *= f;
  if (c.leftOutWeek && day >= c.leftOutWeek[0] && day <= addDays(c.leftOutWeek[0], 6)) factor *= 0.45;
  return recs.map((_, i) => {
    const r = rng(`fill:${code}:${i}:${day}`);
    const own = swing([0.14, 24 + (i % 5) * 6, (i * 0.37) % 1], day);
    const profile = profileOf(i, recs.length);
    if (profile === 'core') return Math.max(1, Math.round(perCore * factor * own * (0.87 + 0.26 * r.next())));
    if (profile === 'erratic') return r.chance(0.4) ? r.int(0, 2) : Math.round(perCore * factor * (0.9 + 1.6 * r.next()));
    if (profile === 'intermittent') return (age + i) % 3 === 0 ? Math.max(1, Math.round(perCore * 0.9 * factor * (0.92 + 0.16 * r.next()))) : 0;
    return r.chance(0.25) ? r.int(1, Math.max(2, Math.round(perCore * 3 * factor))) : 0;
  });
}

export async function fillMissingDays(db: Db, options: { now?: Date; log?: (line: string) => void } = {}): Promise<Row[]> {
  const log = options.log ?? (() => {});
  const today = manilaDay(options.now ?? new Date());
  const yesterday = addDays(today, -1);
  const earliest = addDays(today, -MAX_DAYS);
  const ids = new Ids(db);
  const batch = new Batch();
  const report: Row[] = [];
  const balances: { mat: Mat; quantity: number; loc: number }[] = [];
  const finished = new Map<number, number>();
  const [admin] = await db.query(`select u.id from users u join roles r on r.id = u.role_id where r.name = 'admin' and u.account_status = 'active' order by u.id limit 1`);

  // The same order as the recent counts, so each branch keeps its "last counted" example.
  const branches: Row[] = await db.query(
    `select l.id, l.name, l.branch_code, l.opening_date::text as opening_date, b.name as brand, f.user_id from franchise_locations l join franchisees f on f.id = l.franchisee_id join brands b on b.id = l.brand_id
     where l.archived_at is null and l.is_active and l.type = 'franchise' and f.user_id is not null
       and exists (select 1 from profittrack_materials m where m.location_id = l.id) order by l.id`,
  );
  for (const [index, b] of branches.entries()) {
    const loc = Number(b.id);
    const code = String(b.branch_code ?? `L${loc}`);
    const spec = BRANCHES.find((s) => s.code === b.branch_code);
    const character = CHARACTERS[code] ?? PLAIN;
    const mats: Mat[] = (await db.query(
      `select m.id, m.name, m.unit, m.low_level, m.critical_level, m.stock_status, coalesce(bal.quantity_milli, 0)::text as q from profittrack_materials m join profittrack_material_balances bal on bal.material_id = m.id
       where m.location_id = $1 and m.is_active = true order by m.id`, [loc],
    )).map((m) => ({ id: Number(m.id), name: String(m.name), unit: String(m.unit), low: m.low_level === null ? null : Number(m.low_level), critical: m.critical_level === null ? null : Number(m.critical_level), onHand: Number(m.q), status: m.stock_status ?? null }));
    const known = new Set(mats.map((m) => m.id));
    const recs: Rec[] = [];
    for (const r of await db.query(
      `select r.id, v.id as version_id, (select fb.id from profittrack_finished_balances fb where fb.recipe_id = r.id limit 1) as finished_id,
         (select jsonb_agg(jsonb_build_object('m', i.material_id, 'q', i.quantity_milli_per_piece) order by i.id) from profittrack_recipe_ingredients i where i.recipe_version_id = v.id and i.quantity_milli_per_piece > 0) as ingredients
       from profittrack_recipes r join profittrack_recipe_versions v on v.recipe_id = r.id and v.version = r.current_version where r.location_id = $1 and r.is_active = true order by r.id`, [loc],
    )) {
      const use = ((r.ingredients ?? []) as Row[]).map((i) => ({ mat: Number(i.m), milli: Number(i.q) }));
      // Like the form: a product can only be recorded when all its raw materials are active here.
      if (use.length && use.every((u) => known.has(u.mat))) recs.push({ id: Number(r.id), versionId: Number(r.version_id), finishedId: r.finished_id === null ? null : Number(r.finished_id), use });
    }
    const skip = (why: string) => { report.push({ branch: b.name, days_added: 0, from: null, to: null, production: 0, deliveries: 0, counts: 0, note: why }); log(`${b.name}: ${why}`); };
    if (!recs.length) { skip('no product with a complete recipe, skipped'); continue; }

    // ---- Which days are missing ----
    const made = new Set((await db.query(`select distinct ((occurred_at at time zone 'Asia/Manila')::date)::text as d from profittrack_operations where location_id = $1 and type = 'production' and occurred_at >= $2`, [loc, at(earliest, '00:00')])).map((r) => String(r.d)));
    const [first] = await db.query(`select min((occurred_at at time zone 'Asia/Manila')::date)::text as d from profittrack_operations where location_id = $1 and type = 'production'`, [loc]);
    const opening = String(b.opening_date ?? first?.d ?? addDays(today, -28));
    const start = [earliest, opening, ...(first?.d ? [String(first.d)] : [])].sort().at(-1)!;
    const closures: Row[] = await db.query(`select starts_on::text as a, ends_on::text as z from forecast_closure_periods where location_id = $1 and deleted_at is null`, [loc]);
    const closedDays = (d: string) => closures.some((c) => d >= c.a && d <= c.z);
    for (const d of character.closedOn) {
      if (d < start || d > yesterday || made.has(d) || closedDays(d)) continue;
      batch.add('forecast_closure_periods', { id: await ids.next('forecast_closure_periods'), location_id: loc, starts_on: d, ends_on: d, reason: HOLIDAYS[d], created_by_user_id: admin?.id ?? null, created_at: at(addDays(d, -3), '10:00'), updated_at: at(addDays(d, -3), '10:00') });
      closures.push({ a: d, z: d });
    }
    if (character.leftOutWeek && character.leftOutWeek[0] >= start && addDays(character.leftOutWeek[0], 6) <= yesterday) {
      const [monday, reason] = character.leftOutWeek;
      // Undone by someone counts as there: it is not left out again.
      const [there] = await db.query(`select 1 from forecast_week_exclusions where location_id = $1 and week_start = $2::date limit 1`, [loc, monday]);
      if (!there) batch.add('forecast_week_exclusions', { id: await ids.next('forecast_week_exclusions'), location_id: loc, material_id: null, week_start: monday, reason, created_by_user_id: admin?.id ?? null, created_at: at(addDays(monday, 7), '09:30'), updated_at: at(addDays(monday, 7), '09:30') });
    }
    const forgotten = (d: string) => character.unrecorded !== undefined && d >= character.unrecorded[0] && d <= character.unrecorded[1];
    const missing: string[] = [];
    for (let d = start; d <= yesterday; d = addDays(d, 1)) if (!made.has(d) && !closedDays(d) && !forgotten(d)) missing.push(d);
    if (!missing.length) { skip('complete, nothing to add'); continue; }

    // ---- What the records already hold from the first missing day on ----
    const from = at(missing[0], '00:00');
    const moved = new Map<number, { t: number; q: number }[]>();
    for (const m of await db.query(`select material_id, occurred_at, quantity_delta_milli::text as q from profittrack_material_movements where location_id = $1 and occurred_at >= $2 order by occurred_at, id`, [loc, from])) {
      const list = moved.get(Number(m.material_id)) ?? [];
      list.push({ t: new Date(m.occurred_at).getTime(), q: Number(m.q) });
      moved.set(Number(m.material_id), list);
    }
    const counted: { t: number; mat: number }[] = (await db.query(
      `select c.material_id, o.occurred_at from profittrack_counts c join profittrack_operations o on o.id = c.operation_id where c.location_id = $1 and o.occurred_at >= $2 order by o.occurred_at`, [loc, from],
    )).map((r) => ({ t: new Date(r.occurred_at).getTime(), mat: Number(r.material_id) }));
    /** The stock in the existing records just before a moment. */
    const before = (m: Mat, t: number) => m.onHand - (moved.get(m.id) ?? []).filter((x) => x.t >= t).reduce((s, x) => s + x.q, 0);
    // The level each material goes back to: what it had before the first day this script ever filled.
    const [firstFill] = await db.query(`select min(occurred_at) as t from profittrack_operations where location_id = $1 and idempotency_key like 'demo-fill-%'`, [loc]);
    const usual = new Map<number, number>(mats.map((m) => [m.id, m.onHand]));
    if (firstFill?.t) {
      for (const r of await db.query(`select m.id, coalesce(sum(v.quantity_delta_milli), 0)::text as q from profittrack_materials m left join profittrack_material_movements v on v.material_id = m.id and v.occurred_at < date_trunc('day', $2::timestamptz at time zone 'Asia/Manila') at time zone 'Asia/Manila' where m.location_id = $1 group by m.id`, [loc, firstFill.t])) usual.set(Number(r.id), Math.max(0, Number(r.q)));
    }

    // ---- The missing days: production and counts ----
    const base = (BRAND_BASE[String(b.brand).toLowerCase()] ?? 10) * (spec?.scale ?? 1);
    const lastCountDay = addDays(today, -(COUNT_DAYS[index % COUNT_DAYS.length] ?? 3));
    const slots: Slot[] = [];
    for (const day of missing) {
      const r = rng(`fill-day:${code}:${day}`);
      const events = counted.map((c) => c.t).filter((t) => manilaDay(new Date(t)) === day);
      let open = at(day, '09:15');
      let close = at(day, '19:30');
      let delivery = at(day, r.time('08:20', '08:55'));
      if (events.length) {
        const [a, z] = [new Date(Math.min(...events)), new Date(Math.max(...events))];
        if (a >= at(day, '12:00')) close = new Date(Math.min(close.getTime(), plusMinutes(a, -10).getTime()));
        else if (z < at(day, '18:30')) { delivery = plusMinutes(z, 5); open = plusMinutes(z, 15); } else continue;
      }
      const span = close.getTime() - open.getTime();
      const batches = piecesOn(code, character, base, opening, recs, day).map((pieces, i) => ({ rec: recs[i], pieces, at: new Date(Math.floor((open.getTime() + r.next() * span) / 60_000) * 60_000) }))
        .filter((x) => x.pieces > 0).sort((x, y) => x.at.getTime() - y.at.getTime());
      const counts = !events.length && day <= lastCountDay && ([1, 3, 5].includes(dow(day)) || day === lastCountDay);
      slots.push({ day, from: open, to: close, delivery, batches, countAt: counts ? at(day, r.time('20:10', '20:50')) : null, losses: new Map() });
    }
    const usedOn = (s: Slot, mat: number) => s.batches.reduce((t, x) => t + x.pieces * (x.rec.use.find((u) => u.mat === mat)?.milli ?? 0), 0);

    // Expected use a day in the coming week, to decide how much stock the branch should hold.
    const coming = new Map<number, number>();
    for (let n = 0; n < 7; n += 1) piecesOn(code, character, base, opening, recs, addDays(today, n)).forEach((pieces, i) => { for (const u of recs[i].use) coming.set(u.mat, (coming.get(u.mat) ?? 0) + (pieces * u.milli) / 7); });
    const example = (m: Mat) => [...(spec?.forecast.lowCover ?? []), ...(spec?.forecast.outOf ? [spec.forecast.outOf] : [])].some((re) => re.test(m.name));
    const level = (m: Mat) => (example(m) || usual.get(m.id)! >= 4 * (coming.get(m.id) ?? 0) ? usual.get(m.id)! : Math.round(6 * coming.get(m.id)!));

    // ---- Stock per material: receive before it runs out, and end where it should ----
    const added = new Map<number, { t: number; q: number }[]>();
    let deliveries = 0;
    for (const m of mats) {
      const r = rng(`fill-stock:${code}:${m.id}`);
      const use = slots.map((s) => usedOn(s, m.id));
      if (!use.some((u) => u > 0)) continue;
      const average = use.reduce((s, u) => s + u, 0) / use.length;
      if (PERISHABLE.test(m.name)) {
        slots.forEach((s, i) => {
          if (!s.countAt || !r.chance(0.5)) return;
          const lost = Math.round(average * (0.05 + 0.2 * r.next()));
          if (lost > 0) { s.losses.set(m.id, { milli: lost, reason: r.pick(LOSSES) }); use[i] += lost; }
        });
      }
      const marks = counted.filter((c) => c.mat === m.id).map((c) => c.t); // counts already recorded: the stock there must not move
      const part = slots.map((s) => marks.filter((t) => t < s.delivery.getTime()).length);
      const list: { t: number; q: number }[] = [];
      let extra = 0; // what this script has added to (or taken from) the recorded stock so far
      const step = /^(pcs|pc|piece|pieces|pack|packs|box|boxes|bottle|bottles|can|cans|bag|bags|tray|trays)$/i.test(m.unit) ? 1000 : 500;
      for (let i = 0; i < slots.length;) {
        let end = i;
        while (end + 1 < slots.length && part[end + 1] === part[i]) end += 1;
        const fixed = part[i] < marks.length;
        const endAt = fixed ? 0 : level(m) - m.onHand;
        const regular: number[] = [];
        for (let k = i; k <= end; k += 1) if ([1, 4].includes(dow(slots[k].day))) regular.push(k);
        // No Monday or Thursday in the period: receive on its first day when the stock has to match a count, or would be low.
        const left = m.onHand + extra - use.slice(i, end + 1).reduce((sum, u) => sum + u, 0);
        if (!regular.length && (fixed || (!example(m) && left < 6 * (coming.get(m.id) ?? 0)))) regular.push(i);
        const last = regular.at(-1) ?? -1;
        for (let k = i; k <= end; k += 1) {
          const t = slots[k].delivery.getTime();
          const until = k + 1 < slots.length ? slots[k + 1].delivery.getTime() : Infinity;
          const floor = Math.min(before(m, t), ...(moved.get(m.id) ?? []).filter((x) => x.t >= t && x.t < until).map((x) => before(m, x.t + 1)));
          const ahead = (to: number) => use.slice(k, to).reduce((s, u) => s + u, 0);
          const exact = ahead(end + 1) + endAt - extra;
          const full = fixed ? exact : Math.ceil(exact / step) * step; // receiving this much ends the period exactly where it should
          let receive = 0;
          if (k === last) receive = Math.max(0, full);
          else if (k < last) {
            const next = regular.find((x) => x > k)!;
            const stock = floor + extra;
            if ((regular.includes(k) && stock < ahead(next + 1) + average) || stock < use[k]) {
              receive = Math.min(full, Math.ceil(Math.max(0, ahead(next + 1) + average * (2 + 3 * r.next()) - stock) / step) * step);
            }
          }
          if (floor + extra + receive < use[k]) receive = Math.max(receive, full, fixed ? use[k] - floor - extra : Math.ceil((use[k] - floor - extra) / step) * step);
          receive = Math.round(receive);
          if (receive > 0) { list.push({ t, q: receive }); extra += receive; deliveries += 1;
            const id = await ids.next('profittrack_material_movements');
            const when = slots[k].delivery;
            batch.add('profittrack_material_movements', { id, location_id: loc, material_id: m.id, type: 'receipt', quantity_delta_milli: receive, value_delta_cents: 0, unit_cost_micropesos: 0, operation_id: null, idempotency_key: `demo-fill-receipt-${m.id}-${slots[k].day}`, request_fingerprint: 'demo', reason: 'Stock received', recorded_by_user_id: b.user_id, occurred_at: when, created_at: when, updated_at: when });
            batch.add('profittrack_audit_events', { id: await ids.next('profittrack_audit_events'), location_id: loc, actor_user_id: b.user_id, action: 'material.received', entity_type: 'material_movement', entity_id: id, reason: 'Stock received', metadata: null, occurred_at: when, created_at: when, updated_at: when });
          }
          extra -= use[k];
          const lost = slots[k].losses.get(m.id)?.milli ?? 0;
          if (use[k] - lost > 0) list.push({ t: slots[k].to.getTime(), q: -(use[k] - lost) });
          if (lost) list.push({ t: slots[k].countAt!.getTime(), q: -lost });
        }
        if (fixed && extra !== 0) throw new Error(`${b.name}, ${m.name}: the stock at a recorded count would change.`);
        i = end + 1;
      }
      added.set(m.id, list);
      balances.push({ mat: m, quantity: m.onHand + extra, loc });
    }

    // ---- Rows, written the way the system writes them ----
    let production = 0;
    let counts = 0;
    for (const s of slots) {
      for (const [n, x] of s.batches.entries()) {
        const op = await ids.next('profittrack_operations');
        const id = await ids.next('profittrack_production_batches');
        const key = `demo-fill-${loc}-${s.day}-${n}`;
        const stamp = { created_at: x.at, updated_at: x.at };
        batch.add('profittrack_operations', { id: op, location_id: loc, type: 'production', idempotency_key: key, request_fingerprint: 'demo', recorded_by_user_id: b.user_id, reason: null, occurred_at: x.at, ...stamp });
        batch.add('profittrack_production_batches', { id, location_id: loc, operation_id: op, recipe_id: x.rec.id, recipe_version_id: x.rec.versionId, quantity_pieces: x.pieces, total_cost_cents: 0, unit_cost_micropesos: 0, ...stamp });
        for (const u of x.rec.use) {
          const mat = mats.find((m) => m.id === u.mat)!;
          const q = u.milli * x.pieces;
          batch.add('profittrack_production_consumptions', { id: await ids.next('profittrack_production_consumptions'), location_id: loc, batch_id: id, material_id: mat.id, quantity_milli: q, unit_cost_micropesos: 0, total_cost_cents: 0, material_name_snapshot: mat.name, unit_snapshot: mat.unit, ...stamp });
          batch.add('profittrack_material_movements', { id: await ids.next('profittrack_material_movements'), location_id: loc, material_id: mat.id, type: 'production_consumption', quantity_delta_milli: -q, value_delta_cents: null, unit_cost_micropesos: null, operation_id: op, reason: `Production ${key}`, recorded_by_user_id: b.user_id, occurred_at: x.at, ...stamp });
        }
        batch.add('profittrack_audit_events', { id: await ids.next('profittrack_audit_events'), location_id: loc, actor_user_id: b.user_id, action: 'production.recorded', entity_type: 'production_batch', entity_id: id, reason: null, metadata: { recipe_id: x.rec.id, quantity_pieces: x.pieces }, occurred_at: x.at, ...stamp });
        if (x.rec.finishedId) finished.set(x.rec.finishedId, (finished.get(x.rec.finishedId) ?? 0) + x.pieces);
        production += 1;
      }
      if (!s.countAt) continue;
      const t = s.countAt.getTime();
      const stamp = { created_at: s.countAt, updated_at: s.countAt };
      const everything = dow(s.day) === 1 || s.day === lastCountDay;
      const items = mats.map((m) => ({ m, now: before(m, t) + (added.get(m.id) ?? []).filter((x) => x.t < t).reduce((sum, x) => sum + x.q, 0), lost: s.losses.get(m.id) })).filter((x) => x.now >= 0 && (everything || x.lost || PERISHABLE.test(x.m.name)));
      if (!items.length) continue;
      const op = await ids.next('profittrack_operations');
      batch.add('profittrack_operations', { id: op, location_id: loc, type: 'count_batch', idempotency_key: `demo-fill-count-${loc}-${s.day}`, request_fingerprint: 'demo', recorded_by_user_id: b.user_id, reason: 'Physical count', occurred_at: s.countAt, ...stamp });
      for (const x of items) {
        const delta = -(x.lost?.milli ?? 0);
        const reason = x.lost?.reason ?? 'Counted, no change';
        const id = await ids.next('profittrack_counts');
        batch.add('profittrack_counts', { id, location_id: loc, operation_id: op, material_id: x.m.id, recorded_quantity_milli: x.now, counted_quantity_milli: x.now + delta, quantity_delta_milli: delta, unit_cost_micropesos: null, value_delta_cents: null, ...stamp });
        batch.add('profittrack_material_movements', { id: await ids.next('profittrack_material_movements'), location_id: loc, material_id: x.m.id, type: 'physical_count', quantity_delta_milli: delta, value_delta_cents: null, unit_cost_micropesos: null, operation_id: op, reason, recorded_by_user_id: b.user_id, occurred_at: s.countAt, ...stamp });
        batch.add('profittrack_audit_events', { id: await ids.next('profittrack_audit_events'), location_id: loc, actor_user_id: b.user_id, action: 'material.counted', entity_type: 'material_count', entity_id: id, reason, metadata: null, occurred_at: s.countAt, ...stamp });
      }
      counts += 1;
    }
    report.push({ branch: b.name, days_added: slots.length, from: slots[0]?.day ?? null, to: slots.at(-1)?.day ?? null, production, deliveries, counts, note: '' });
    log(`${b.name}: ${slots.length} day(s) added (${slots[0]?.day} to ${slots.at(-1)?.day}), ${production} production records, ${deliveries} receipts, ${counts} counts`);
  }

  await batch.write(db, LEDGER_ORDER, () => {});
  for (const { mat, quantity, loc } of balances) {
    if (quantity !== mat.onHand) await db.query(`update profittrack_material_balances set quantity_milli = $2, value_cents = null, unit_cost_micropesos = null where location_id = $3 and material_id = $1`, [mat.id, quantity, loc]);
    const status = evaluate({ unit: mat.unit, low_level: mat.low, critical_level: mat.critical, balance: { quantity_milli: quantity } }).status;
    if (quantity !== mat.onHand && status !== mat.status) await db.query(`update profittrack_materials set stock_status = $2, stock_status_changed_at = $3 where id = $1`, [mat.id, status, at(yesterday, '20:30')]);
  }
  for (const [id, pieces] of finished) await db.query(`update profittrack_finished_balances set quantity_pieces = quantity_pieces + $2 where id = $1`, [id, pieces]);
  return report;
}
