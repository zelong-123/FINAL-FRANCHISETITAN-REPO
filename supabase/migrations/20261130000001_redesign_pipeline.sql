-- Redesign (redefense, Jan 2027): Inquiry -> Active Franchisee in 7 stages.
-- Additive only: new tables and columns; old columns and the old `status` stay for older records.
-- Plan: "Franchise Titan — Redesign Plan: Inquiry to Active Franchisee".

-- 1. PSGC barangays (rows loaded by 20261130000002_psgc_barangays.sql).
create table if not exists public."psgc_barangays" (
  "code" text primary key,
  "name" text not null,
  "city_code" text not null references public."psgc_cities" ("code")
);
create index if not exists "psgc_barangays_city_idx" on public."psgc_barangays" ("city_code");
alter table public."psgc_barangays" enable row level security;

-- 2. Inquiries from the public form.
alter table public."franchise_inquiries" add column if not exists "submitted_via" text not null default 'staff';
alter table public."franchise_inquiries" add column if not exists "source_tag" text;
alter table public."franchise_inquiries" add column if not exists "budget_range" text;
alter table public."franchise_inquiries" add column if not exists "orientation_preference" text;
alter table public."franchise_inquiries" add column if not exists "message" text;
alter table public."franchise_inquiries" add column if not exists "consent_at" timestamptz;
alter table public."franchise_inquiries" add column if not exists "consent_version" text;
alter table public."franchise_inquiries" add column if not exists "email_confirm_token_hash" text;
alter table public."franchise_inquiries" add column if not exists "email_confirmed_at" timestamptz;
alter table public."franchise_inquiries" add column if not exists "duplicate_of_inquiry_id" bigint references public."franchise_inquiries" ("id") on delete set null;
alter table public."franchise_inquiries" add column if not exists "submitter_fingerprint" text;
alter table public."franchise_inquiries" drop constraint if exists "franchise_inquiries_submitted_via_check";
alter table public."franchise_inquiries" add constraint "franchise_inquiries_submitted_via_check" check ("submitted_via" in ('form', 'staff'));
create index if not exists "franchise_inquiries_confirm_idx" on public."franchise_inquiries" ("email_confirm_token_hash") where "email_confirm_token_hash" is not null;

-- 3. The 7 stages. Stage 1 (Inquiry) lives on franchise_inquiries; an applicant starts at Orientation.
alter table public."applicants" add column if not exists "stage" text;
alter table public."applicants" add column if not exists "stage_entered_at" timestamptz;
alter table public."applicants" add column if not exists "site" jsonb;
alter table public."applicants" add column if not exists "site_visited" boolean;
alter table public."applicants" add column if not exists "site_visited_on" date;
alter table public."applicants" add column if not exists "brand_locked_at" timestamptz;
alter table public."applicants" add column if not exists "activated_at" timestamptz;
alter table public."applicants" drop constraint if exists "applicants_stage_check";
alter table public."applicants" add constraint "applicants_stage_check"
  check ("stage" is null or "stage" in ('orientation', 'loi_site', 'application', 'payment', 'training', 'activation', 'active'));
create index if not exists "applicants_stage_idx" on public."applicants" ("stage");

-- Map older records once. The old flow had Training before the LOI and no Application stage, so
-- stages an older record never had are recorded below as approved "Older record" submissions.
create or replace function public.applicant_stage_from_status(status text, milestones jsonb) returns text language sql immutable as $$
  select case
    when status in ('converted', 'qualified') then 'orientation'
    when status = 'scheduled' then case when coalesce((milestones ->> 'orientation_attended')::boolean, false) then 'loi_site' else 'orientation' end
    when status = 'loi_submitted' then 'loi_site'
    when status = 'payment_submitted' then 'payment'
    when status in ('for_approval', 'approved') then 'activation'
    when status = 'active_franchisee' then 'active'
    else 'orientation' end
$$;
-- Rows inserted the old way (imports, older seeds) get a stage too.
create or replace function public.applicants_default_stage() returns trigger language plpgsql as $$
begin
  if new."stage" is null then
    new."stage" := public.applicant_stage_from_status(new."status", new."milestones");
    new."stage_entered_at" := coalesce(new."stage_entered_at", now());
  end if;
  return new;
end $$;
drop trigger if exists "applicants_default_stage" on public."applicants";
create trigger "applicants_default_stage" before insert on public."applicants" for each row execute function public.applicants_default_stage();

update public."applicants" set "stage" = case
    when "status" in ('converted', 'qualified') then 'orientation'
    when "status" = 'scheduled' then case when coalesce(("milestones" ->> 'orientation_attended')::boolean, false) then 'loi_site' else 'orientation' end
    when "status" = 'loi_submitted' then 'loi_site'
    when "status" = 'payment_submitted' then 'payment'
    when "status" in ('for_approval', 'approved') then 'activation'
    when "status" = 'active_franchisee' then 'active'
    else 'orientation' end,
  "stage_entered_at" = coalesce("updated_at", now())
where "stage" is null;

-- 4. One review per stage: Sales submits the whole stage once, Admin approves, returns or rejects.
create table if not exists public."applicant_stage_submissions" (
  "id" bigint generated by default as identity primary key,
  "applicant_id" bigint not null references public."applicants" ("id") on delete cascade,
  "stage" text not null,
  "state" text not null default 'draft',
  "submitted_by_user_id" bigint references public."users" ("id") on delete set null,
  "submitted_at" timestamptz,
  "reviewed_by_user_id" bigint references public."users" ("id") on delete set null,
  "reviewed_at" timestamptz,
  "remarks" text,
  "older_record" boolean not null default false,
  "created_at" timestamptz default now(),
  "updated_at" timestamptz default now(),
  constraint "applicant_stage_submissions_stage_check" check ("stage" in ('orientation', 'loi_site', 'application', 'payment', 'training', 'activation')),
  constraint "applicant_stage_submissions_state_check" check ("state" in ('draft', 'submitted', 'approved', 'returned', 'rejected')),
  constraint "applicant_stage_submissions_unique" unique ("applicant_id", "stage")
);
alter table public."applicant_stage_submissions" enable row level security;
create trigger set_updated_at before update on public."applicant_stage_submissions" for each row execute function public.set_updated_at();

insert into public."applicant_stage_submissions" ("applicant_id", "stage", "state", "reviewed_at", "remarks", "older_record")
select a."id", s.stage, 'approved', now(), 'Older record: completed under the previous process.', true
from public."applicants" a
cross join lateral unnest(array['orientation', 'loi_site', 'application', 'payment', 'training', 'activation']) with ordinality as s(stage, n)
where s.n < array_position(array['orientation', 'loi_site', 'application', 'payment', 'training', 'activation', 'active'], a."stage")
   or (a."stage" = 'payment' and s.stage = 'training')
on conflict ("applicant_id", "stage") do nothing;

-- 5. Applicant link: no account; one private link per stage, opened with an emailed code.
create table if not exists public."applicant_links" (
  "id" bigint generated by default as identity primary key,
  "applicant_id" bigint not null references public."applicants" ("id") on delete cascade,
  "stage" text not null,
  "token_hash" text not null unique,
  "email" text not null,
  "expires_at" timestamptz not null,
  "otp_hash" text,
  "otp_expires_at" timestamptz,
  "otp_tries" integer not null default 0,
  "otp_sent_at" timestamptz,
  "session_hash" text,
  "session_expires_at" timestamptz,
  "opened_at" timestamptz,
  "revoked_at" timestamptz,
  "created_by_user_id" bigint references public."users" ("id") on delete set null,
  "created_at" timestamptz default now(),
  constraint "applicant_links_stage_check" check ("stage" in ('loi_site', 'application'))
);
create index if not exists "applicant_links_applicant_idx" on public."applicant_links" ("applicant_id");
alter table public."applicant_links" enable row level security;

-- 6. Signed documents: the exact text signed, its hash and the signature are locked together.
create table if not exists public."signed_documents" (
  "id" bigint generated by default as identity primary key,
  "applicant_id" bigint not null references public."applicants" ("id") on delete cascade,
  "kind" text not null,
  "version" integer not null default 1,
  "template_id" bigint,
  "body" text,
  "body_sha256" text,
  "signature_png" text,
  "signer_name" text not null,
  "signed_at" timestamptz not null default now(),
  "signer_ip" text,
  "signer_device" text,
  "otp_contact" text,
  "method" text not null default 'esign',
  "document_id" bigint references public."documents" ("id") on delete set null,
  "reference" text,
  "created_at" timestamptz default now(),
  constraint "signed_documents_kind_check" check ("kind" in ('loi', 'application', 'agreement')),
  constraint "signed_documents_method_check" check ("method" in ('esign', 'paper')),
  constraint "signed_documents_unique" unique ("applicant_id", "kind", "version")
);
alter table public."signed_documents" enable row level security;
drop trigger if exists "signed_documents_locked" on public."signed_documents";
create trigger "signed_documents_locked" before update on public."signed_documents"
  for each row execute function public.refuse_history_update();

-- Admin must open a signed document before approving the stage (like every uploaded file).
create table if not exists public."signed_document_views" (
  "signed_document_id" bigint not null references public."signed_documents" ("id") on delete cascade,
  "user_id" bigint not null references public."users" ("id") on delete cascade,
  "viewed_at" timestamptz not null default now(),
  primary key ("signed_document_id", "user_id")
);
alter table public."signed_document_views" enable row level security;

-- 7. Digital application form and the valid ID.
create table if not exists public."application_forms" (
  "applicant_id" bigint primary key references public."applicants" ("id") on delete cascade,
  "data" jsonb not null default '{}'::jsonb,
  "submitted_at" timestamptz,
  "created_at" timestamptz default now(),
  "updated_at" timestamptz default now()
);
alter table public."application_forms" enable row level security;
create trigger set_updated_at before update on public."application_forms" for each row execute function public.set_updated_at();

create table if not exists public."applicant_ids" (
  "applicant_id" bigint primary key references public."applicants" ("id") on delete cascade,
  "id_type" text not null,
  "id_number" text not null,
  "last_name" text,
  "first_name" text,
  "middle_name" text,
  "suffix" text,
  "birthdate" date,
  "sex" text,
  "source" text not null default 'typed',
  "name_matches" boolean,
  "document_id" bigint references public."documents" ("id") on delete set null,
  "created_at" timestamptz default now(),
  "updated_at" timestamptz default now(),
  constraint "applicant_ids_source_check" check ("source" in ('qr', 'typed'))
);
alter table public."applicant_ids" enable row level security;
create trigger set_updated_at before update on public."applicant_ids" for each row execute function public.set_updated_at();

-- 8. Document templates (Admin Settings). Documents keep the version they were made with.
create table if not exists public."document_templates" (
  "id" bigint generated by default as identity primary key,
  "kind" text not null,
  "version" integer not null,
  "body" text not null,
  "is_sample" boolean not null default false,
  "is_active" boolean not null default true,
  "created_by_user_id" bigint references public."users" ("id") on delete set null,
  "created_at" timestamptz default now(),
  constraint "document_templates_kind_check" check ("kind" in ('loi', 'agreement', 'declaration', 'privacy')),
  constraint "document_templates_unique" unique ("kind", "version")
);
alter table public."document_templates" enable row level security;

insert into public."document_templates" ("kind", "version", "body", "is_sample") values
('loi', 1, E'To: Franchise Titan\n\nI, {applicant_name}, of {applicant_city}, express my intent to apply for a {brand} franchise at {site_address}.\n\nI understand that this letter is not a binding agreement, and that approval depends on Franchise Titan''s evaluation of the proposed site and of my application.\n\nSigned: {signature}\nDate: {signed_date}\nReference: {reference}', false),
('agreement', 1, E'FRANCHISE AGREEMENT (SAMPLE TEMPLATE)\n\nThis agreement is made on {signed_date} between Franchise Titan ("Franchisor") and {applicant_name} ("Franchisee").\n\n1. Brand and site. The Franchisee will operate a {brand} branch at {site_address}.\n2. Term. The term starts on the opening date of the branch and runs for the period the Franchisor sets in writing.\n3. Fees. The Franchisee pays the following, in the amounts the Franchisor sets: {required_payments}.\n4. Obligations of the Franchisor. Training, the brand''s recipes and standards, and supply of materials through Franchise Titan.\n5. Obligations of the Franchisee. Follow the brand standards, order supplies through Franchise Titan, and keep the branch records in the system.\n6. Termination. Either party may end this agreement for a serious breach after written notice.\n\nThis is a sample template prepared for the system. The Franchisor''s own agreement replaces it.\n\nSigned: {signature}\nReference: {reference}', true),
('declaration', 1, E'I declare that the information I gave in this application is true and complete. I allow Franchise Titan to contact my character references and to check the details I gave. I allow Franchise Titan to process my personal data as stated in its Privacy Notice.', false),
('privacy', 1, E'Franchise Titan collects your name, contact details, preferred location, budget range and message to answer your franchise inquiry and, if you apply, to evaluate your application. Only the Franchise Titan staff handling your inquiry can see your details. We keep them while your inquiry or application is open and for up to 2 years after, unless the law requires longer. You may ask to see, correct or delete your data under the Data Privacy Act of 2012 (RA 10173) by contacting your Franchise Titan representative.', false)
on conflict ("kind", "version") do nothing;

-- 9. Rules Admin can change.
alter table public."brands" add column if not exists "min_floor_area_sqm" numeric(8,2);
create table if not exists public."pipeline_settings" (
  "id" smallint primary key default 1,
  "link_expiry_days" integer not null default 7,
  "otp_minutes" integer not null default 10,
  "otp_max_tries" integer not null default 5,
  "updated_by_user_id" bigint references public."users" ("id") on delete set null,
  "updated_at" timestamptz default now(),
  constraint "pipeline_settings_single_row" check ("id" = 1)
);
insert into public."pipeline_settings" ("id") values (1) on conflict do nothing;
alter table public."pipeline_settings" enable row level security;

-- 10. Every email the system sends is recorded (and is the only copy when no provider is set).
create table if not exists public."outbound_emails" (
  "id" bigint generated by default as identity primary key,
  "to_email" text not null,
  "subject" text not null,
  "body" text not null,
  "kind" text not null,
  "related_type" text,
  "related_id" bigint,
  "provider" text,
  "sent_at" timestamptz,
  "error" text,
  "created_at" timestamptz default now()
);
alter table public."outbound_emails" enable row level security;

-- 11. Branch made from the approved site (stage 7).
alter table public."franchise_locations" add column if not exists "applicant_id" bigint references public."applicants" ("id") on delete set null;
alter table public."franchise_locations" add column if not exists "location" jsonb;
alter table public."franchisees" add column if not exists "invite_sent_at" timestamptz;
alter table public."franchisees" add column if not exists "invite_accepted_at" timestamptz;

-- 12. Attendance is logged by Sales; nothing is marked Did Not Attend automatically.
alter table public."schedule_session_participants" add column if not exists "logged_at" timestamptz;
alter table public."schedule_session_participants" add column if not exists "logged_by_user_id" bigint references public."users" ("id") on delete set null;

revoke all on public."psgc_barangays", public."applicant_stage_submissions", public."applicant_links", public."signed_documents", public."signed_document_views",
  public."application_forms", public."applicant_ids", public."document_templates", public."pipeline_settings", public."outbound_emails"
  from anon, authenticated;
