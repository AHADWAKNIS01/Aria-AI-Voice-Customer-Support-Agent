-- ARIA (Aura Skincare Voice Support Agent) — Idempotent Supabase Schema
-- Safe to re-run: creates missing tables/columns/constraints without dropping or overwriting data.
-- Security: RLS is enabled on all tables with NO public/anon policies.
-- The FastAPI backend accesses Postgres and Storage exclusively with SUPABASE_SERVICE_ROLE_KEY.

-- =============================================================================
-- 1. ORDERS
-- =============================================================================
create table if not exists public.orders (
  order_id text primary key,
  customer_name text,
  phone_last4 text,
  items text,
  total numeric default 0,
  payment_type text default 'Prepaid',
  status text default 'Processing',
  est_delivery text,
  tracking text,
  notes text,
  cancel_eligible boolean default false,
  user_id uuid,
  user_email text,
  guest_session_id text,
  created_at timestamptz default now()
);

alter table public.orders
  add column if not exists customer_name text,
  add column if not exists phone_last4 text,
  add column if not exists items text,
  add column if not exists total numeric default 0,
  add column if not exists payment_type text default 'Prepaid',
  add column if not exists status text default 'Processing',
  add column if not exists est_delivery text,
  add column if not exists tracking text,
  add column if not exists notes text,
  add column if not exists cancel_eligible boolean default false,
  add column if not exists user_id uuid,
  add column if not exists user_email text,
  add column if not exists guest_session_id text,
  add column if not exists created_at timestamptz default now();

alter table public.orders
  alter column est_delivery drop not null,
  alter column tracking drop not null,
  alter column notes drop not null,
  alter column user_id drop not null,
  alter column user_email drop not null,
  alter column guest_session_id drop not null;

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('Processing', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'));

alter table public.orders enable row level security;
-- No anon/public policies: backend service role handles all reads/writes.

-- Assignment demo orders (does not overwrite existing rows)
insert into public.orders (
  order_id, customer_name, phone_last4, items, total, payment_type,
  status, est_delivery, tracking, notes, cancel_eligible
)
values
  ('ORD-101', 'Priya Sharma', '4321', 'Vitamin C Serum (30ml)', 699, 'Prepaid', 'Out for Delivery', 'Expected by 6 PM today', 'BlueDart BD-982103', 'BlueDart BD-982103. Expected by 6 PM today.', false),
  ('ORD-102', 'Rahul Verma', '8890', 'Hydrating Sunscreen SPF 50', 499, 'Prepaid', 'Delivered', 'Delivered 14 days ago', 'Delhivery DL-441029', 'Delhivery DL-441029. Delivered 14 days ago.', false),
  ('ORD-103', 'Ananya Patel', '1177', 'Green Tea Face Wash + Toner', 850, 'COD', 'Processing', 'Ordered 3 hours ago', null, 'Ordered 3 hours ago.', true),
  ('ORD-104', 'Karan Mehta', '5602', 'Night Repair Cream', 1250, 'Prepaid', 'Delivered', 'Delivered 3 days ago', 'BlueDart BD-982377', 'BlueDart BD-982377. Delivered 3 days ago.', false),
  ('ORD-105', 'Sneha Iyer', '7345', 'Skincare Gift Box', 2799, 'Prepaid', 'Shipped', 'Expected in 2 days', 'Delhivery DL-441506', 'Delhivery DL-441506. Expected in 2 days.', false),
  ('ORD-106', 'Imran Khan', '2468', 'Rose Toner (glass bottle)', 450, 'COD', 'Delivered', 'Delivered yesterday', 'BlueDart BD-982410', 'BlueDart BD-982410. Delivered yesterday.', false)
on conflict (order_id) do nothing;

-- =============================================================================
-- 2. CALLS
-- =============================================================================
create table if not exists public.calls (
  id text primary key,
  call_id text unique,
  call_code text not null,
  name text default 'Guest Caller',
  customer_name text default 'Guest Caller',
  status text default 'INCOMPLETE',
  customer_intent text default 'General',
  order_id text references public.orders(order_id) on delete set null,
  customer_verified boolean default false,
  resolution_status text default 'INCOMPLETE',
  tools_used jsonb default '[]'::jsonb,
  handed_off_to_human boolean default false,
  language text default 'Auto-detect',
  customer_sentiment text default 'NEUTRAL',
  voice_settings jsonb default '{}'::jsonb,
  call_summary text default '',
  audio_url text,
  duration_sec integer default 0 check (duration_sec >= 0),
  transcript jsonb default '[]'::jsonb,
  action_items jsonb default '[]'::jsonb,
  created_at timestamptz default now(),
  user_id uuid,
  user_email text,
  guest_session_id text
);

alter table public.calls
  add column if not exists call_id text,
  add column if not exists call_code text,
  add column if not exists name text default 'Guest Caller',
  add column if not exists customer_name text default 'Guest Caller',
  add column if not exists status text default 'INCOMPLETE',
  add column if not exists customer_intent text default 'General',
  add column if not exists order_id text,
  add column if not exists customer_verified boolean default false,
  add column if not exists resolution_status text default 'INCOMPLETE',
  add column if not exists tools_used jsonb default '[]'::jsonb,
  add column if not exists handed_off_to_human boolean default false,
  add column if not exists language text default 'Auto-detect',
  add column if not exists customer_sentiment text default 'NEUTRAL',
  add column if not exists voice_settings jsonb default '{}'::jsonb,
  add column if not exists call_summary text default '',
  add column if not exists audio_url text,
  add column if not exists duration_sec integer default 0,
  add column if not exists transcript jsonb default '[]'::jsonb,
  add column if not exists action_items jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now(),
  add column if not exists user_id uuid,
  add column if not exists user_email text,
  add column if not exists guest_session_id text;

alter table public.calls
  alter column user_id drop not null,
  alter column user_email drop not null,
  alter column order_id drop not null,
  alter column guest_session_id drop not null;

-- Backfill call_code only where missing before enforcing unique constraint
update public.calls
set call_code = coalesce(nullif(call_code, ''), call_id, id::text)
where call_code is null or call_code = '';

-- Normalize legacy lowercase/alias statuses without deleting rows
alter table public.calls drop constraint if exists calls_resolution_status_check;
update public.calls
set resolution_status = case
  when lower(coalesce(resolution_status, '')) in ('solved', 'resolved', 'completed') then 'RESOLVED'
  when lower(coalesce(resolution_status, '')) in ('unresolved', 'handed_off', 'handed off', 'escalated', 'transferred', 'transfer') then 'UNRESOLVED'
  when lower(coalesce(resolution_status, '')) = 'unverified' then 'UNVERIFIED'
  else 'INCOMPLETE'
end
where resolution_status is null
   or resolution_status not in ('RESOLVED', 'UNRESOLVED', 'UNVERIFIED', 'INCOMPLETE');

update public.calls
set status = resolution_status
where status is distinct from resolution_status;

alter table public.calls add constraint calls_resolution_status_check
  check (resolution_status in ('RESOLVED', 'UNRESOLVED', 'UNVERIFIED', 'INCOMPLETE'));

alter table public.calls drop constraint if exists calls_sentiment_check;
alter table public.calls add constraint calls_sentiment_check
  check (customer_sentiment in ('POSITIVE', 'NEUTRAL', 'NEGATIVE'));

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'calls_call_code_unique'
  ) then
    alter table public.calls add constraint calls_call_code_unique unique (call_code);
  end if;
end $$;

create index if not exists idx_calls_created_at on public.calls (created_at desc);

alter table public.calls enable row level security;
-- No anon/public policies: backend service role handles all reads/writes.

-- =============================================================================
-- 3. AI CONFIG (single-row live voice settings, id = 1)
-- =============================================================================
create table if not exists public.ai_config (
  id integer primary key default 1 check (id = 1),
  speed numeric default 1.0,
  tone text default 'Friendly & Casual',
  voice_id text default 'aria-neutral',
  language text default 'Auto-detect',
  reply_length text default 'Short',
  custom_instructions text default '',
  extra_settings jsonb default '{}'::jsonb,
  updated_at timestamptz default now()
);

alter table public.ai_config
  add column if not exists id integer default 1,
  add column if not exists speed numeric default 1.0,
  add column if not exists tone text default 'Friendly & Casual',
  add column if not exists voice_id text default 'aria-neutral',
  add column if not exists language text default 'Auto-detect',
  add column if not exists reply_length text default 'Short',
  add column if not exists custom_instructions text default '',
  add column if not exists extra_settings jsonb default '{}'::jsonb,
  add column if not exists updated_at timestamptz default now();

insert into public.ai_config (id) values (1) on conflict (id) do nothing;

alter table public.ai_config enable row level security;
-- No anon/public policies: backend service role handles all reads/writes.

-- =============================================================================
-- 4. AUDIT LOGS
-- =============================================================================
create table if not exists public.audit_logs (
  id text primary key,
  version text default 'v1.0',
  author_id uuid,
  author text default 'Manager',
  summary text default '',
  created_at timestamptz default now()
);

alter table public.audit_logs
  add column if not exists version text default 'v1.0',
  add column if not exists author_id uuid,
  add column if not exists author text default 'Manager',
  add column if not exists summary text default '',
  add column if not exists created_at timestamptz default now();

create index if not exists idx_audit_logs_created_at on public.audit_logs (created_at desc);

alter table public.audit_logs enable row level security;
-- No anon/public policies: backend service role handles all reads/writes.

-- =============================================================================
-- 5. STORAGE BUCKET (private; no public/anon RLS policies)
-- =============================================================================
insert into storage.buckets (id, name, public)
values ('call-recordings', 'call-recordings', false)
on conflict (id) do nothing;

-- =============================================================================
-- 6. RELOAD POSTGREST SCHEMA CACHE
-- =============================================================================
notify pgrst, 'reload schema';
