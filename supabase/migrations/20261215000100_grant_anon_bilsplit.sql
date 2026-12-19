-- Grant table privileges to Supabase client roles (required on Postgres 17 alongside RLS policies)
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete
  on table public.bilsplit_workspaces, public.bilsplit_bills, public.bilsplit_sales
  to anon, authenticated;
