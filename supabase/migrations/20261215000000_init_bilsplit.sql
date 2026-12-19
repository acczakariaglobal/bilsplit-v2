-- BilSplit: Monthly Bills & Daily Sales Auto-Split schema

create table if not exists public.bilsplit_workspaces (
  id text primary key,
  month_key text not null,
  business_name text not null default 'My Business',
  bill_allocation_percent numeric(5,2) not null default 60,
  due_soon_days integer not null default 5,
  updated_at timestamptz not null default now()
);

create table if not exists public.bilsplit_bills (
  id text primary key,
  workspace_id text not null references public.bilsplit_workspaces(id) on delete cascade,
  name text not null,
  category text not null default 'other',
  target_amount numeric(12,2) not null default 0,
  allocated_amount numeric(12,2) not null default 0,
  due_day integer not null default 1,
  priority text not null default 'medium',
  paid boolean not null default false,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.bilsplit_sales (
  id text primary key,
  workspace_id text not null references public.bilsplit_workspaces(id) on delete cascade,
  sale_date date not null,
  amount numeric(12,2) not null,
  allocation_percent numeric(5,2) not null,
  intended_bill_pool numeric(12,2) not null,
  total_allocated_to_bills numeric(12,2) not null,
  surplus_to_buffer numeric(12,2) not null default 0,
  net_cash_buffer_added numeric(12,2) not null,
  allocations jsonb not null default '[]'::jsonb,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bilsplit_bills_workspace on public.bilsplit_bills(workspace_id);
create index if not exists idx_bilsplit_sales_workspace_date on public.bilsplit_sales(workspace_id, sale_date desc);

alter table public.bilsplit_workspaces enable row level security;
alter table public.bilsplit_bills enable row level security;
alter table public.bilsplit_sales enable row level security;

-- Public workspace access policies (scoped by workspace_id in client)
drop policy if exists "bilsplit_workspaces_all" on public.bilsplit_workspaces;
create policy "bilsplit_workspaces_all"
  on public.bilsplit_workspaces
  for all
  using (true)
  with check (true);

drop policy if exists "bilsplit_bills_all" on public.bilsplit_bills;
create policy "bilsplit_bills_all"
  on public.bilsplit_bills
  for all
  using (true)
  with check (true);

drop policy if exists "bilsplit_sales_all" on public.bilsplit_sales;
create policy "bilsplit_sales_all"
  on public.bilsplit_sales
  for all
  using (true)
  with check (true);
