-- Closings: one file per signed contract, plus the once-a-day morning email marker.
-- Run once in the Supabase SQL editor. Adds only; safe to re-run. The desk shows the Closings tab once this exists.
create table if not exists public.engine_files (
  id bigserial primary key,
  client_id uuid not null references public.engine_clients(id) on delete cascade,
  deal_id bigint references public.engine_deals(id) on delete set null,
  address text not null,
  status text not null default 'open' check (status in ('open','closed','dead')),
  price numeric, earnest numeric,
  binding_on date not null, inspection_on date, earnest_on date, closing_on date not null,
  assigned boolean not null default false,          -- bought by assignment: adds the assignment step
  title_company text, title_email text, owner text, notes text,
  items jsonb not null default '{}'::jsonb,         -- { key: { done, due, waiting } }
  log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists engine_files_client on public.engine_files (client_id, status, closing_on);
alter table public.engine_files enable row level security;
drop policy if exists "desk files" on public.engine_files;
create policy "desk files" on public.engine_files for select to authenticated using (public.engine_can_see(client_id));
revoke insert, update, delete on public.engine_files from anon, authenticated;  -- writes go through the server only
do $$ begin
  alter publication supabase_realtime add table public.engine_files;
exception when duplicate_object then null; end $$;

alter table public.engine_clients add column if not exists last_digest_on date;
