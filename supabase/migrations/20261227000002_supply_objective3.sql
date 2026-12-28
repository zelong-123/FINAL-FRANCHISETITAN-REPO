-- Objective 3: delivery schedules that can really be met, complete request details, and no request that
-- stops without anyone being told.

-- 1. Travel days by location. Admin edits the days of each zone and may move a province to another zone.
create table if not exists public."supply_travel_zones" (
  "key" text primary key,
  "name" text not null,
  "days" integer not null,
  "sort" integer not null default 0,
  "updated_at" timestamptz not null default now(),
  "updated_by_user_id" bigint references public."users" ("id") on delete set null,
  constraint "supply_travel_zones_days_check" check ("days" between 2 and 30)
);
create table if not exists public."supply_travel_provinces" (
  "province_code" text primary key,
  "zone_key" text not null references public."supply_travel_zones" ("key")
);
alter table public."supply_travel_zones" enable row level security;
alter table public."supply_travel_provinces" enable row level security;

insert into public."supply_travel_zones" ("key", "name", "days", "sort") values
  ('metro', 'Metro Manila and nearby', 2, 1),
  ('near', 'Central Luzon, Batangas and Quezon', 3, 2),
  ('luzon', 'Rest of mainland Luzon', 5, 3),
  ('islands', 'Visayas and island provinces', 7, 4),
  ('mindanao', 'Mindanao', 10, 5)
on conflict ("key") do nothing;

insert into public."supply_travel_provinces" ("province_code", "zone_key")
select p."code", case
  when p."region_code" = '13' or p."name" in ('Cavite', 'Laguna', 'Rizal') then 'metro'
  when p."name" in ('Bulacan', 'Pampanga', 'Batangas', 'Quezon', 'Bataan', 'Nueva Ecija', 'Tarlac', 'Zambales') then 'near'
  when p."region_code" in ('06', '07', '08', '17', '18') or p."name" in ('Batanes', 'Catanduanes', 'Masbate') then 'islands'
  when p."region_code" in ('09', '10', '11', '12', '15', '16', '19') then 'mindanao'
  else 'luzon' end
from public."psgc_provinces" p
on conflict ("province_code") do nothing;

-- The travel days of a branch, from its province (or its city, on an older record without one). Unknown: mainland Luzon.
create or replace function public."supply_travel_zone"("branch_id" bigint) returns text language sql stable set search_path = public as $$
  select coalesce((
    select t.zone_key from franchise_locations l
    join psgc_provinces p on lower(p.name) = lower(trim(l.province)) or (p.region_code = '13' and l.province ~* 'metro manila|national capital|^ncr$')
    join supply_travel_provinces t on t.province_code = p.code
    where l.id = branch_id limit 1), (
    select min(t.zone_key) from franchise_locations l
    join psgc_cities c on lower(c.name) in (lower(trim(l.city)), lower(trim(l.city)) || ' city')
    join supply_travel_provinces t on t.province_code = c.province_code
    where l.id = branch_id and coalesce(trim(l.province), '') = '' having count(distinct t.zone_key) = 1), 'luzon');
$$;
create or replace function public."supply_travel_days"("branch_id" bigint) returns integer language sql stable set search_path = public as $$
  select days from supply_travel_zones where key = supply_travel_zone(branch_id);
$$;
revoke all on function public."supply_travel_zone"(bigint) from public;
revoke all on function public."supply_travel_days"(bigint) from public;

-- 2. The lead time setting is now only the preparation in the warehouse: 1 working day. The road is added per branch.
alter table public."supply_settings" alter column "supply_lead_time_working_days" set default 1;
update public."supply_settings" set "supply_lead_time_working_days" = 1;

-- 3. Later than the confirmed date: why, on the dispatch record.
alter table public."deliveries" add column if not exists "late_reason" text;

-- 4. A discrepancy sent to Logistics stays open until Logistics reports what it found.
alter table public."supply_requests" add column if not exists "investigation_asked_at" timestamptz;
alter table public."supply_requests" add column if not exists "investigation_findings" text;
alter table public."supply_requests" add column if not exists "investigation_by_user_id" bigint references public."users" ("id") on delete set null;
alter table public."supply_requests" add column if not exists "investigation_done_at" timestamptz;

-- 5. Held for a restock: Admin is told once when the warehouse can cover it.
alter table public."supply_requests" add column if not exists "restock_ready_notified_at" timestamptz;
