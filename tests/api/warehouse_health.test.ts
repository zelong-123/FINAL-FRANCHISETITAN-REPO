// The dashboard's Inventory health: every warehouse item with its status; the numbers agree with the other places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, LOGISTICS, MARKETING, SALES, setup } from '../support/harness.ts';

const { pg, call, login } = await setup();
const admin = await login(ADMIN);

test('each item once, with the same status as the Warehouse page and the Critical stock card', async () => {
  const { status, json } = await call('GET', '/analytics/warehouse-health', { token: admin });
  assert.equal(status, 200, JSON.stringify(json));
  const count = (key: string) => json.data.filter((i: any) => i.status === key).length;
  const { inventory_status: overview, kpis } = (await call('GET', '/analytics/overview', { token: admin })).json.data;
  assert.deepEqual({ normal: count('normal'), low: count('low'), critical: count('critical') }, overview);
  assert.equal(count('critical'), kpis.critical_inventory_items);
  for (const brand of new Set(json.data.map((i: any) => i.brand_id))) {
    const { summary } = (await call('GET', `/inventories/grouped?brand_id=${brand}`, { token: admin })).json.data;
    const mine = json.data.filter((i: any) => i.brand_id === brand);
    assert.equal(mine.length, summary.total_items);
    assert.equal(mine.filter((i: any) => i.status === 'critical').length, summary.critical);
  }
  const [moved] = (await pg.query(`select t.inventory_id as id, max(t.transaction_date) as at from inventory_transactions t join inventories i on i.id = t.inventory_id join franchise_locations l on l.id = i.location_id and l.type = 'warehouse' group by 1 order by 1 limit 1`)).rows as any[];
  if (moved) assert.equal(new Date(json.data.find((i: any) => i.id === Number(moved.id)).last_moved_at).getTime(), new Date(moved.at).getTime());
});

test('Logistics sees it too; Sales and Marketing do not', async () => {
  assert.equal((await call('GET', '/analytics/warehouse-health', { token: await login(LOGISTICS) })).status, 200);
  for (const who of [SALES, MARKETING]) assert.equal((await call('GET', '/analytics/warehouse-health', { token: await login(who) })).status, 403);
});
