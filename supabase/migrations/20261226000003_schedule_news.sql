-- The blue dot beside an applicant in Activities: a schedule that was set, moved, approved or asked to be
-- changed by somebody else, until this user opens it. Existing schedules have no news.
alter table public."activity_schedules" add column if not exists "news_kind" text;
alter table public."activity_schedules" add column if not exists "news_at" timestamptz;
alter table public."activity_schedules" add column if not exists "news_by_user_id" bigint references public."users" ("id") on delete set null;

create table if not exists public."activity_schedule_views" (
  "activity_schedule_id" bigint not null references public."activity_schedules" ("id") on delete cascade,
  "user_id" bigint not null references public."users" ("id") on delete cascade,
  "seen_at" timestamptz not null default now(),
  primary key ("activity_schedule_id", "user_id")
);
alter table public."activity_schedule_views" enable row level security;
