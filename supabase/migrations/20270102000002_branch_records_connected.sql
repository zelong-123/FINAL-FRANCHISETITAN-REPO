-- One stock figure for a branch. Its stock lives in the branch ledger (profittrack_material_balances): production,
-- receipts and counts change it there. The branch rows of "inventories" only ever grew with deliveries, so they
-- showed another number. From now on the database itself copies the ledger's figure and levels to them.
create or replace function public.sync_branch_stock(p_location bigint, p_product bigint) returns void language sql set search_path = public as $$
  update inventories i set current_stock = x.stock, reorder_level = x.low, critical_level = x.critical
  from (
    select round(sum(greatest(coalesce(b.quantity_milli, 0), 0)) / 1000.0, 2) as stock,
      round(sum(coalesce(m.low_level, d.low)), 2) as low, round(sum(coalesce(m.critical_level, d.critical)), 2) as critical
    from profittrack_materials m join products p on p.id = m.warehouse_product_id
      -- Without its own levels a material uses the usual ones of its unit (defaultLevels in materialStock.ts).
      cross join lateral (select case when lower(trim(m.unit)) in ('g', 'ml') then 5000 when lower(trim(m.unit)) in ('kg', 'l') then 5 else 50 end as low,
        case when lower(trim(m.unit)) in ('g', 'ml') then 1000 when lower(trim(m.unit)) in ('kg', 'l') then 1 else 10 end as critical) d
      left join profittrack_material_balances b on b.material_id = m.id
    where m.location_id = p_location and m.warehouse_product_id = p_product and m.is_active and lower(trim(m.unit)) = lower(trim(p.unit))
    having count(*) > 0
  ) x
  where i.location_id = p_location and i.product_id = p_product
    and exists (select 1 from franchise_locations l where l.id = p_location and l.type = 'franchise')
    and (i.current_stock, i.reorder_level, i.critical_level) is distinct from (x.stock, x.low, x.critical);
$$;

create or replace function public.branch_balance_changed() returns trigger language plpgsql set search_path = public as $$
declare product bigint;
begin
  select warehouse_product_id into product from profittrack_materials where id = new.material_id;
  if product is not null then perform sync_branch_stock(new.location_id, product); end if;
  return null;
end $$;
drop trigger if exists branch_balance_changed on public."profittrack_material_balances";
create trigger branch_balance_changed after insert or update of "quantity_milli" on public."profittrack_material_balances" for each row execute function public.branch_balance_changed();

create or replace function public.branch_material_changed() returns trigger language plpgsql set search_path = public as $$
begin
  if new.warehouse_product_id is not null then perform sync_branch_stock(new.location_id, new.warehouse_product_id); end if;
  return null;
end $$;
drop trigger if exists branch_material_changed on public."profittrack_materials";
create trigger branch_material_changed after update of "warehouse_product_id", "low_level", "critical_level", "is_active" on public."profittrack_materials" for each row execute function public.branch_material_changed();

revoke all on function public.sync_branch_stock(bigint, bigint), public.branch_balance_changed(), public.branch_material_changed() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.sync_branch_stock(bigint, bigint) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.sync_branch_stock(bigint, bigint) from authenticated; end if;
end $$;

-- ---- The records already there ----
-- Repairs what older records are missing. It only fills an empty link or place, or copies the ledger's figure,
-- so it is safe to run again (the local sample data runs it too).
create or replace function public.connect_branch_records() returns void language plpgsql set search_path = public as $$
begin
-- A branch material that is a warehouse item by name and unit, but was never linked to it: without the link its
-- open supply requests do not count as "on order" in the forecast.
update public."profittrack_materials" m set "warehouse_product_id" = p.id
from public."franchise_locations" l, public."products" p
where l.id = m.location_id and m.warehouse_product_id is null and m.is_active and coalesce(trim(m.variant), '') = ''
  and p.brand_id = l.brand_id and p.is_active and p.archived_at is null and lower(trim(p.name)) = lower(trim(m.name)) and lower(trim(p.unit)) = lower(trim(m.unit))
  and not exists (select 1 from public."profittrack_materials" o where o.location_id = m.location_id and o.warehouse_product_id = p.id and o.is_active)
  and (select count(*) from public."products" q where q.brand_id = l.brand_id and q.is_active and q.archived_at is null and lower(trim(q.name)) = lower(trim(m.name))) = 1;

-- Branches made before the redesign did not keep which applicant they came from.
update public."franchise_locations" l set "applicant_id" = f.applicant_id
from public."franchisees" f where f.id = l.franchisee_id and l.type = 'franchise' and l.applicant_id is null;

-- Nor the codes of their place, so the check for branches near a proposed site could not see them.
with place as (
  select l.id, min(c.code) as city_code
  from public."franchise_locations" l join public."psgc_cities" c on c.selectable and lower(c.name) = lower(trim(l.city))
    join public."psgc_provinces" p on p.code = c.province_code and lower(p.name) = lower(trim(l.province))
  where l.type = 'franchise' and l.location is null group by l.id having count(*) = 1
), barangay as (
  select x.id, min(b.code) as code, min(b.name) as name
  from place x join public."franchise_locations" l on l.id = x.id join public."psgc_barangays" b on b.city_code = x.city_code
    and lower(b.name) in (lower(trim(split_part(l.name, '–', 2))), lower(trim(split_part(l.address, ',', 1))))
  group by x.id having count(distinct b.code) = 1
)
update public."franchise_locations" l set "location" = jsonb_strip_nulls(jsonb_build_object(
    'province_code', p.code, 'province', p.name, 'city_code', c.code, 'city', c.name, 'barangay', g.name, 'barangay_code', g.code))
from place x join public."psgc_cities" c on c.code = x.city_code join public."psgc_provinces" p on p.code = c.province_code left join barangay g on g.id = x.id
where l.id = x.id;

-- Every branch stock row takes the ledger's figure now.
perform public.sync_branch_stock(i.location_id, i.product_id) from public."inventories" i join public."franchise_locations" l on l.id = i.location_id where l.type = 'franchise';

-- The balances written beside the past deliveries become what the branch really had after each one.
update public."inventory_transactions" t set "balance_after" = s.after, "balance_before" = s.after - t.quantity
from (
  select t2.id, round(coalesce(sum(v.quantity_delta_milli), 0) / 1000.0, 2) as after
  from public."inventory_transactions" t2
    join public."inventories" i on i.id = t2.inventory_id join public."franchise_locations" l on l.id = i.location_id and l.type = 'franchise'
    join public."profittrack_material_movements" r on r.location_id = i.location_id and r.idempotency_key = 'receipt-' || t2.reference_id || '-' || i.product_id
    join public."profittrack_material_movements" v on v.material_id = r.material_id and (v.occurred_at, v.id) <= (r.occurred_at, r.id)
  where t2.type = 'replenishment' and t2.reference_type = 'App\Models\SupplyRequest'
  group by t2.id
) s where s.id = t.id and t.balance_after is distinct from s.after;
end $$;
revoke all on function public.connect_branch_records() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.connect_branch_records() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.connect_branch_records() from authenticated; end if;
end $$;
select public.connect_branch_records();
