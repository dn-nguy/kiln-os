-- Kiln OS v1 schema. Single owner. Default deny: every table has RLS on,
-- and only an allowlisted signed-in user can read or write.
create extension if not exists pgcrypto;

create schema if not exists app;
grant usage on schema app to authenticated;

-- Allowlist of people who may use the app. Seeded by hand, never from the repo.
create table app.allowed_users (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table app.allowed_users enable row level security;

create or replace function app.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.allowed_users
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function app.is_owner() from public;
grant execute on function app.is_owner() to authenticated;

create or replace function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create type public.client_status as enum ('lead','proposal','contract','active','offboarding','former','lost');
create type public.project_type as enum ('monthly_retainer','fixed_project','hourly','internal');
create type public.project_status as enum ('active','paused','complete');
create type public.activity_type as enum ('meeting','email','admin_pm','build','other');
create type public.invoice_status as enum ('scheduled','draft','sent','paid','void');
create type public.bill_status as enum ('received','approved','paid');
create type public.billing_cycle as enum ('monthly','annual','one_time');
create type public.subscription_status as enum ('active','cancelled','paused');

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status public.client_status not null default 'lead',
  lead_source text,
  warmth text,
  next_step text,
  next_step_date date,
  website text,
  proposal_url text,
  contract_url text,
  notes text,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  name text not null,
  email text,
  title text,
  is_primary boolean not null default false,
  is_billing boolean not null default false,
  notes text,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text not null default 'contractor' check (role in ('owner','contractor')),
  email text,
  default_rate numeric(10,2),
  paid_through text,
  needs_1099 boolean not null default false,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id),
  name text not null,
  type public.project_type not null default 'monthly_retainer',
  status public.project_status not null default 'active',
  monthly_hours numeric(6,2),
  monthly_fee numeric(12,2),
  overage_rate numeric(10,2),
  inactive_after date,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  person_id uuid not null references public.people(id),
  entry_date date not null,
  minutes integer not null check (minutes >= 0 and minutes <= 1440),
  activity public.activity_type not null default 'build',
  description text not null default '',
  billable boolean not null default true,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index time_entries_date_idx on public.time_entries (entry_date) where archived_at is null;
create index time_entries_project_date_idx on public.time_entries (project_id, entry_date) where archived_at is null;

-- One running timer. Stored in the database so it survives a switch from laptop to phone.
create table public.timers (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique check (singleton),
  project_id uuid references public.projects(id),
  person_id uuid references public.people(id),
  activity public.activity_type not null default 'build',
  description text not null default '',
  billable boolean not null default true,
  started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id),
  project_id uuid references public.projects(id),
  invoice_date date not null,
  due_date date,
  service_period_start date,
  service_period_end date,
  description text not null default '',
  status public.invoice_status not null default 'scheduled',
  square_url text,
  square_invoice_number text,
  sent_on date,
  paid_on date,
  notes text,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invoices_date_idx on public.invoices (invoice_date) where archived_at is null;

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  position integer not null default 0,
  description text not null default '',
  quantity numeric(10,2) not null default 1,
  rate numeric(12,2) not null default 0,
  amount numeric(12,2) generated always as (round(quantity * rate, 2)) stored,
  source text not null default 'manual' check (source in ('manual','retainer','overage')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id) where archived_at is null;

create table public.contractor_bills (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id),
  project_id uuid references public.projects(id),
  description text not null default '',
  amount numeric(12,2) not null,
  bill_date date,
  paid_on date,
  paid_through text,
  status public.bill_status not null default 'received',
  file_path text,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  billing_cycle public.billing_cycle not null default 'monthly',
  cost numeric(12,2) not null default 0,
  annual_cost numeric(12,2),
  next_renewal date,
  status public.subscription_status not null default 'active',
  manage_url text,
  notes text,
  airtable_record_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only record of every change.
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  table_name text not null,
  row_id uuid,
  action text not null,
  old_row jsonb,
  new_row jsonb
);

create or replace function app.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (actor, table_name, row_id, action, old_row, new_row)
  values (
    coalesce(auth.jwt() ->> 'email', current_user),
    tg_table_name,
    coalesce(new.id, old.id),
    tg_op,
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

-- Invoice totals without storing a number that can drift.
create view public.invoice_totals with (security_invoker = true) as
select i.id as invoice_id, coalesce(sum(l.amount) filter (where l.archived_at is null), 0)::numeric(12,2) as total
from public.invoices i left join public.invoice_lines l on l.invoice_id = i.id
group by i.id;

do $$
declare t text;
begin
  foreach t in array array['clients','contacts','people','projects','time_entries','timers','invoices','invoice_lines','contractor_bills','subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Owner can read, add and change. No delete policy: rows are archived, never deleted.
    execute format('create policy owner_select on public.%I for select to authenticated using (app.is_owner())', t);
    execute format('create policy owner_insert on public.%I for insert to authenticated with check (app.is_owner())', t);
    execute format('create policy owner_update on public.%I for update to authenticated using (app.is_owner()) with check (app.is_owner())', t);
    execute format('create trigger touch before update on public.%I for each row execute function app.touch_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.write_audit()', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- The timer is the one thing that is really removed (Stop or Discard).
create policy owner_delete on public.timers for delete to authenticated using (app.is_owner());

alter table public.audit_log enable row level security;
create policy owner_select on public.audit_log for select to authenticated using (app.is_owner());
revoke all on public.audit_log from anon;
revoke insert, update, delete on public.audit_log from authenticated;

-- Lets the app ask "is the signed-in person on the allowlist?" without exposing the list.
create or replace function public.am_i_allowed() returns boolean
language sql stable set search_path = '' as $$ select app.is_owner(); $$;
revoke all on function public.am_i_allowed() from public, anon;
grant execute on function public.am_i_allowed() to authenticated;
