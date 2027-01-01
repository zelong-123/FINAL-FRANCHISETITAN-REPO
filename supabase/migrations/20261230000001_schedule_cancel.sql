-- Cancel a schedule: who did it and why. A cancelled, missed or not approved schedule stays in the
-- Activities list until somebody removes it from there; the record itself is never deleted.
alter table public."activity_schedules" add column if not exists "cancel_reason" text;
alter table public."activity_schedules" add column if not exists "cancelled_by_user_id" bigint references public."users" ("id") on delete set null;
alter table public."activity_schedules" add column if not exists "list_removed_at" timestamptz;
alter table public."activity_schedules" add column if not exists "list_removed_by_user_id" bigint references public."users" ("id") on delete set null;

-- Schedules cancelled before this were not in the list: they stay out of it.
update public."activity_schedules" set "list_removed_at" = now() where "status" = 'cancelled' and "list_removed_at" is null;
