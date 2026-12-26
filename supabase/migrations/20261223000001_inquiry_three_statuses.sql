-- Inquiries (Dec 2026): three statuses in the table (New, Endorsed, Applicant); a contact is Reached or
-- Not interested; Marketing endorses to Admin only; a lead is archived with a reason and restored in
-- Admin Settings. Nothing is deleted. Running this again changes nothing.

-- 1. Why a lead was archived.
alter table public."inquiry_archive_logs" add column if not exists "reason" text;

-- 2. Open leads whose last contact was "No answer" or "Call back later" (outcomes that no longer exist)
--    leave the table for the archive, with that reason. Admin can restore them.
with admin as (
  select u."id" from public."users" u join public."roles" r on r."id" = u."role_id"
  where r."name" = 'admin' and u."account_status" = 'active' order by u."id" limit 1
), leads as (
  select i."id", i."lead_name", f."outcome", (select a."id" from admin a) as admin_id
  from public."franchise_inquiries" i
  cross join lateral (
    select x."outcome" from public."follow_ups" x
    where x."followable_type" = 'inquiry' and x."followable_id" = i."id"
    order by x."contacted_at" desc, x."id" desc limit 1
  ) f
  where i."archived_at" is null and i."status" in ('new', 'contacted') and f."outcome" in ('no_answer', 'rescheduled')
    and not exists (select 1 from public."inquiry_archive_logs" l where l."franchise_inquiry_id" = i."id" and l."restored_at" is not null)
    and exists (select 1 from admin)
), archived as (
  update public."franchise_inquiries" i set "archived_at" = now(), "archived_by_user_id" = l.admin_id
  from leads l where i."id" = l."id" returning i."id"
)
insert into public."inquiry_archive_logs" ("franchise_inquiry_id", "lead_name", "archived_by_user_id", "archived_at", "reason")
select l."id", l."lead_name", l.admin_id, now(),
  case l."outcome" when 'no_answer' then 'Last contact was "No answer", an outcome that is no longer used.'
    else 'Last contact was "Call back later", an outcome that is no longer used.' end
from leads l where l."id" in (select "id" from archived);
update public."inquiry_archive_logs" set "archive_id" = 10000 + "id" where "archive_id" is null;

-- 3. "Contacted" leads are New again (their contact log stays).
update public."franchise_inquiries" set "status" = 'new' where "status" = 'contacted';

-- 4. Endorsed leads held by a Sales user go to Admin, who assigns the Sales user. Applicants keep theirs.
update public."franchise_inquiries" i set "endorsed_to_user_id" = (
  select u."id" from public."users" u join public."roles" r on r."id" = u."role_id"
  where r."name" = 'admin' and u."account_status" = 'active' order by u."id" limit 1)
where i."status" = 'endorsed'
  and i."endorsed_to_user_id" in (select u."id" from public."users" u join public."roles" r on r."id" = u."role_id" where r."name" = 'sales')
  and exists (select 1 from public."users" u join public."roles" r on r."id" = u."role_id" where r."name" = 'admin' and u."account_status" = 'active');
