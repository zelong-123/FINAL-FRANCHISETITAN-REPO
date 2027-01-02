// One owner, one story: inquiry → applicant → franchisee → branch → branch inventory → supply requests → forecast.
// The whole sample data passes every check of supabase/seed/linkCheck.ts, and a branch has one stock figure
// wherever it is shown: production and counts reach the admin side too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryFiles, PASSWORD } from '../support/harness.ts';
import { createTestPg, pgliteDb } from '../support/testDb.ts';
import { fakeAuth, linkSeedUsers } from '../support/fakeAuth.ts';
import { seedLocalFull } from '../../supabase/seed/localFull.ts';
import { checkLinks, report } from '../../supabase/seed/linkCheck.ts';
import { connectDeliveries } from '../../supabase/seed/demo/fillRequests.ts';
import { physicalCountBatch, produce, voidProduction } from '../../supabase/functions/api/services/ledger.ts';

const pg = await createTestPg({ seed: true });
const db = pgliteDb(pg);
const auth = fakeAuth(db);
await linkSeedUsers(db, auth, PASSWORD);
await seedLocalFull(pg, db, memoryFiles(), () => linkSeedUsers(db, auth, PASSWORD), () => {});
const problems = async () => report((await checkLinks(db)).filter((f) => f.level === 'problem'));
const NONE = /^PROBLEMS: 0 of/;

test('every record of the sample data agrees with the next one', async () => {
  assert.match(await problems(), NONE);
});

test('the deliveries of the recorded days have a request, and the warehouse stock did not change', async () => {
  const [{ n }] = await db.query(`select count(*)::int as n from profittrack_material_movements where idempotency_key like 'demo-fill-receipt-%' and quantity_delta_milli >= 5`);
  assert.equal(n, 0);
  const count = async () => (await db.query(`select count(*)::int as n from supply_requests`))[0].n;
  const before = await count();
  assert.deepEqual(await db.tx((tx: any) => connectDeliveries(tx)), [], 'a second run adds nothing');
  assert.equal(await count(), before);
  const off = await db.query(`select i.id, i.current_stock, sum(t.quantity) as q from inventories i join franchise_locations l on l.id = i.location_id and l.type = 'warehouse' join inventory_transactions t on t.inventory_id = i.id group by i.id having i.current_stock <> round(sum(t.quantity), 2)`);
  assert.deepEqual(off, []);
});

test('production, its removal and a count reach the stock the admin side shows, at once', async () => {
  const [r] = await db.query(
    `select r.id, r.location_id, i.material_id, i.quantity_milli_per_piece as per, m.warehouse_product_id as product, f.user_id
     from profittrack_recipes r join profittrack_recipe_versions v on v.recipe_id = r.id and v.version = r.current_version join profittrack_recipe_ingredients i on i.recipe_version_id = v.id
       join profittrack_materials m on m.id = i.material_id join profittrack_material_balances b on b.material_id = m.id join inventories x on x.location_id = m.location_id and x.product_id = m.warehouse_product_id
       join franchise_locations l on l.id = r.location_id join franchisees f on f.id = l.franchisee_id
     where r.is_active and i.quantity_milli_per_piece > 0
       and not exists (select 1 from profittrack_recipe_ingredients z join profittrack_material_balances zb on zb.material_id = z.material_id where z.recipe_version_id = v.id and zb.quantity_milli < z.quantity_milli_per_piece * 2) order by r.id limit 1`);
  const [location] = await db.query(`select * from franchise_locations where id = $1`, [r.location_id]);
  const [actor] = await db.query(`select * from users where id = $1`, [r.user_id]);
  const figures = async () => {
    const [x] = await db.query(`select b.quantity_milli / 1000.0 as ledger, i.current_stock as shown from profittrack_material_balances b join inventories i on i.location_id = b.location_id and i.product_id = $2 where b.material_id = $1`, [r.material_id, r.product]);
    assert.ok(Math.abs(Number(x.ledger) - Number(x.shown)) <= 0.005, JSON.stringify(x));
    return Number(x.ledger);
  };
  const start = await figures();
  const made = await produce(db, location, actor, { recipe_id: r.id, quantity_pieces: 2, idempotency_key: 'links-produce', allow_unvalued: true });
  assert.ok(Math.abs(await figures() - (start - (2 * Number(r.per)) / 1000)) < 0.001);
  await voidProduction(db, location, actor, Number(made.batch?.id ?? made.id), 'Typed twice');
  assert.ok(Math.abs(await figures() - start) < 0.001);
  await physicalCountBatch(db, location, actor, { idempotency_key: 'links-count', items: [{ material_id: r.material_id, counted_quantity_milli: 5000, reason_code: 'other', reason: 'Counted', note: 'Counted' }] });
  assert.equal(await figures(), 5);
  await db.query(`update profittrack_materials set low_level = 7, critical_level = 3 where id = $1`, [r.material_id]);
  const [levels] = await db.query(`select reorder_level, critical_level from inventories where location_id = $1 and product_id = $2`, [r.location_id, r.product]);
  assert.deepEqual([Number(levels.reorder_level), Number(levels.critical_level)], [7, 3]);
  assert.match(await problems(), NONE);
});
