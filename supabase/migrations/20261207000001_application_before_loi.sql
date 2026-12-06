-- Stage order (Dec 2026): 3. Application comes before 4. LOI & Site; the franchise agreement moves from
-- the Application to stage 5, now "Agreement & Payment". The stage keys stay the same ('application',
-- 'loi_site', 'payment'); only their order and what each one holds change. Nothing is deleted.

-- 0. The Applicant link of stage 5 carries the franchise agreement.
alter table public."applicant_links" drop constraint if exists "applicant_links_stage_check";
alter table public."applicant_links" add constraint "applicant_links_stage_check" check ("stage" in ('application', 'loi_site', 'payment'));

-- 1. Applicants from the earlier process now at LOI & Site (no Orientation approved through the
--    redesigned review): their old Qualification held the application form and ID, so the Application
--    is recorded as an approved "Older record" and they stay where they are.
insert into public."applicant_stage_submissions" ("applicant_id", "stage", "state", "reviewed_at", "remarks", "older_record")
select a."id", 'application', 'approved', now(), 'Older record: completed under the previous process.', true
from public."applicants" a
where a."stage" = 'loi_site'
  and not exists (select 1 from public."applicant_stage_submissions" s where s."applicant_id" = a."id" and s."stage" = 'application')
  and not exists (select 1 from public."applicant_stage_submissions" s where s."applicant_id" = a."id" and s."stage" = 'orientation' and s."older_record" = false)
on conflict ("applicant_id", "stage") do nothing;

-- 2. Applicants of the redesigned flow at LOI & Site go back to the Application. What they already did
--    there (signed LOI, site, photos, a submission waiting for review) is kept: after the Application is
--    approved they return to LOI & Site and find it as they left it. Their open LOI links are revoked
--    (Sales sends a new one once they are back at LOI & Site, if the LOI is not signed yet).
with moved as (
  update public."applicants" a set "stage" = 'application', "stage_entered_at" = now()
  where a."stage" = 'loi_site'
    and not exists (select 1 from public."applicant_stage_submissions" s where s."applicant_id" = a."id" and s."stage" = 'application' and s."state" = 'approved')
  returning a."id"
), revoked as (
  update public."applicant_links" l set "revoked_at" = now()
  where l."stage" = 'loi_site' and l."revoked_at" is null and l."applicant_id" in (select "id" from moved)
  returning l."id"
)
insert into public."applicant_stage_histories" ("applicant_id", "from_stage", "to_stage", "remarks", "changed_at", "event", "context")
select m."id", 'loi_site', 'application',
  'Stage order changed: the Application now comes before LOI & Site. The LOI and site already entered are kept.',
  now(), 'stage_entered', '{"from_label": "LOI & Site Assessment", "to_label": "Application", "reorder": true}'::jsonb
from moved m;
