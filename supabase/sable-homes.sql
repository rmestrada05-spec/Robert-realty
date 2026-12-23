-- Company homes: brokerage files and each company's setup answers. Run once in the Supabase SQL editor. Adds only; safe to re-run.
alter table public.engine_clients add column if not exists kind text not null default 'buyer';
alter table public.engine_clients add column if not exists setup jsonb not null default '{}'::jsonb;
grant select (kind, setup) on public.engine_clients to authenticated;   -- row rules still limit this to their own row
alter table public.engine_files add column if not exists side text check (side in ('buyer','listing','both'));  -- null = a cash buyer's file
alter table public.engine_files add column if not exists financed boolean not null default true;
alter table public.engine_files add column if not exists resolution_on date;
-- Turn a brokerage on once they say yes (use a long code, and never save it in this repo):
--   insert into engine_clients (name, slug, kind, access_code_hash)
--   values ('Genisses Realty', 'genissesrealty', 'brokerage', encode(sha256('THE-CODE'::bytea), 'hex'));
alter table public.engine_files add column if not exists parties jsonb not null default '{}'::jsonb;  -- lender, other agent, client
