-- BilSplit v2: Monthly Bills, Daily Sales Auto-Split & Restaurant Cash Flow Monitoring schema

create table if not exists public.bilsplit_v2_workspaces (
  id text primary key,
  month_key text not null,
  business_name text not null default 'My Restaurant',
  bill_allocation_percent numeric(5,2) not null default 60,
  due_soon_days integer not null default 5,
  branches jsonb not null default '["Main Outlet"]'::jsonb,
  default_branch text not null default 'Main Outlet',
  opening_cash_on_hand numeric(12,2) not null default 0,
  opening_bank_balance numeric(12,2) not null default 0,
  settlement_rules jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.bilsplit_v2_bills (
  id text primary key,
  workspace_id text not null references public.bilsplit_v2_workspaces(id) on delete cascade,
  name text not null,
  category text not null default 'other',
  branch text,
  target_amount numeric(12,2) not null default 0,
  allocated_amount numeric(12,2) not null default 0,
  due_day integer not null default 1,
  priority text not null default 'medium',
  paid boolean not null default false,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.bilsplit_v2_sales (
  id text primary key,
  workspace_id text not null references public.bilsplit_v2_workspaces(id) on delete cascade,
  sale_date date not null,
  branch text not null default 'Main Outlet',
  amount numeric(12,2) not null,
  gross_amount numeric(12,2) not null default 0,
  total_fees numeric(12,2) not null default 0,
  total_refunds numeric(12,2) not null default 0,
  payment_lines jsonb not null default '[]'::jsonb,
  allocation_percent numeric(5,2) not null,
  intended_bill_pool numeric(12,2) not null,
  total_allocated_to_bills numeric(12,2) not null,
  surplus_to_buffer numeric(12,2) not null default 0,
  net_cash_buffer_added numeric(12,2) not null,
  allocations jsonb not null default '[]'::jsonb,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.bilsplit_v2_deposits (
  id text primary key,
  workspace_id text not null references public.bilsplit_v2_workspaces(id) on delete cascade,
  deposit_date date not null,
  channel text not null,
  branch text not null default 'Main Outlet',
  amount_received numeric(12,2) not null,
  reference_no text,
  matched_sale_ids jsonb not null default '[]'::jsonb,
  matched_payment_line_ids jsonb not null default '[]'::jsonb,
  expected_matched_amount numeric(12,2) not null default 0,
  variance_amount numeric(12,2) not null default 0,
  status text not null default 'unmatched',
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bilsplit_v2_bills_ws on public.bilsplit_v2_bills(workspace_id);
create index if not exists idx_bilsplit_v2_sales_ws_date on public.bilsplit_v2_sales(workspace_id, sale_date desc);
create index if not exists idx_bilsplit_v2_deposits_ws_date on public.bilsplit_v2_deposits(workspace_id, deposit_date desc);

alter table public.bilsplit_v2_workspaces enable row level security;
alter table public.bilsplit_v2_bills enable row level security;
alter table public.bilsplit_v2_sales enable row level security;
alter table public.bilsplit_v2_deposits enable row level security;

drop policy if exists "bilsplit_v2_workspaces_all" on public.bilsplit_v2_workspaces;
create policy "bilsplit_v2_workspaces_all"
  on public.bilsplit_v2_workspaces for all using (true) with check (true);

drop policy if exists "bilsplit_v2_bills_all" on public.bilsplit_v2_bills;
create policy "bilsplit_v2_bills_all"
  on public.bilsplit_v2_bills for all using (true) with check (true);

drop policy if exists "bilsplit_v2_sales_all" on public.bilsplit_v2_sales;
create policy "bilsplit_v2_sales_all"
  on public.bilsplit_v2_sales for all using (true) with check (true);

drop policy if exists "bilsplit_v2_deposits_all" on public.bilsplit_v2_deposits;
create policy "bilsplit_v2_deposits_all"
  on public.bilsplit_v2_deposits for all using (true) with check (true);

-- Explicit table privileges for Supabase anon/authenticated roles (Postgres 17)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete
  on table public.bilsplit_v2_workspaces,
           public.bilsplit_v2_bills,
           public.bilsplit_v2_sales,
           public.bilsplit_v2_deposits
  to anon, authenticated;
