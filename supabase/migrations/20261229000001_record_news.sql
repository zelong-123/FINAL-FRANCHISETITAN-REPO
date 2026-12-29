-- The blinking blue dot beside a name (Inquiries, Applicants, Supply requests, User management): one row per
-- user and record, new again at every change, until that user opens the record. Nothing older has a dot.
create table if not exists public."record_news" (
  "user_id" bigint not null references public."users" ("id") on delete cascade,
  "record_type" text not null check ("record_type" in ('inquiry', 'applicant', 'supply_request', 'user')),
  "record_id" bigint not null,
  "label" text not null,
  "news_at" timestamptz not null default now(),
  "seen_at" timestamptz,
  primary key ("user_id", "record_type", "record_id")
);
alter table public."record_news" enable row level security;
