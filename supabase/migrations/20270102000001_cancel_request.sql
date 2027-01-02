-- Sales asks, Admin decides: an approved schedule is cancelled only after Admin agrees. Until then it stays
-- official and its seat is kept. "cancel_requested_at" is empty when nothing waits.
alter table public."activity_schedules" add column if not exists "cancel_requested_at" timestamptz;
alter table public."activity_schedules" add column if not exists "cancel_requested_by_user_id" bigint references public."users" ("id") on delete set null;
alter table public."activity_schedules" add column if not exists "cancel_request_reason" text;
alter table public."activity_schedules" add column if not exists "cancel_declined_reason" text;
