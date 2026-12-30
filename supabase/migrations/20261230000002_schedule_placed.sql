-- When an applicant got this place in the session, and how: scheduled, joined, rescheduled or merged.
-- The news fields change again (approved, logged); these two do not.
alter table public."activity_schedules" add column if not exists "placed_kind" text;
alter table public."activity_schedules" add column if not exists "placed_at" timestamptz;
update public."activity_schedules" set
  "placed_kind" = case when "news_kind" in ('joined', 'moved', 'merged') then "news_kind" else 'new' end,
  "placed_at" = case when "news_kind" in ('joined', 'moved', 'merged') then "news_at" else "created_at" end
where "placed_at" is null;
