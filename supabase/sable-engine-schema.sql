-- Sable engine: deal intake → analyst → live desk.
-- Run after sable-schema.sql, in the Supabase SQL editor. Safe to re-run.
--
-- PUBLIC REPO: client buy boxes, margins and the analyst instructions live in the database only.
-- Never commit a client's numbers here. Seed them from the private project doc.

-- Clients (cash buyers Sable works for). buy_box is free-form JSON the analyst reads.
create table if not exists public.engine_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  buy_box jsonb not null default '{}'::jsonb,
  alert_phones text[] not null default '{}',   -- E.164, people at the client who opted in to deal texts
  alert_emails text[] not null default '{}',
  alert_buckets text[] not null default '{buy,negotiate,inquire}',
  intake_token text unique not null default encode(extensions.gen_random_bytes(18), 'hex'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.engine_clients enable row level security;

-- Who can see which client's desk. role 'team' = Sable staff (sees every client, can flip grades).
create table if not exists public.engine_members (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid references public.engine_clients(id) on delete cascade,   -- null is fine for team
  role text not null default 'client' check (role in ('client','team')),
  unique (user_id, client_id)
);
alter table public.engine_members enable row level security;

create or replace function public.engine_is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from engine_members where user_id = auth.uid() and role = 'team');
$$;

create or replace function public.engine_can_see(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from engine_members where user_id = auth.uid() and (role = 'team' or client_id = c));
$$;

-- Every deal Sable sees, one row per client it was checked against.
create table if not exists public.engine_deals (
  id bigserial primary key,
  client_id uuid not null references public.engine_clients(id) on delete cascade,
  source text not null,              -- email, reddit, rss, forward, notice
  source_id text not null,           -- message id / post id / hash; dedupes the same deal
  source_url text,
  posted_at timestamptz,             -- when the source says it went up
  received_at timestamptz not null default now(),
  raw text not null,
  status text not null default 'scoring' check (status in ('scoring','scored','error')),
  bucket text check (bucket in ('buy','negotiate','inquire','nuance','pass')),
  headline text,
  reason text,
  address text, city text, state text, zip text,
  asking numeric, arv numeric, repairs numeric, mao numeric, spread numeric,
  target_price numeric,              -- the number a Negotiate deal needs to hit
  year_built int, beds numeric, baths numeric, sqft int,
  flags text[] not null default '{}',
  questions text[] not null default '{}',
  confidence text check (confidence in ('high','medium','low')),
  workup jsonb not null default '{}'::jsonb,
  comps jsonb,
  scored_at timestamptz,
  score_ms int,
  error text,
  review_bucket text check (review_bucket in ('buy','negotiate','inquire','nuance','pass')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  alerted_at timestamptz,
  unique (client_id, source, source_id)
);
create index if not exists engine_deals_feed on public.engine_deals (client_id, received_at desc);
alter table public.engine_deals enable row level security;

drop policy if exists "desk read" on public.engine_deals;
create policy "desk read" on public.engine_deals for select to authenticated using (public.engine_can_see(client_id));
drop policy if exists "desk clients" on public.engine_clients;
create policy "desk clients" on public.engine_clients for select to authenticated using (public.engine_can_see(id));
drop policy if exists "desk me" on public.engine_members;
create policy "desk me" on public.engine_members for select to authenticated using (user_id = auth.uid());
-- Writes go through the server (service key) only.

-- Browsers may read a client's name only. The buy box and intake token stay server-side.
revoke select on public.engine_clients from anon, authenticated;
grant select (id, name, slug, active) on public.engine_clients to authenticated;

-- Analyst instructions and other private settings. Server only.
create table if not exists public.engine_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.engine_config enable row level security;

-- Live push to the desk (no polling, no lag).
do $$ begin
  alter publication supabase_realtime add table public.engine_deals;
exception when duplicate_object then null; end $$;

-- ─── Setup, run by hand (fill in from the private project doc) ───
-- insert into engine_clients (name, slug, buy_box, alert_phones)
--   values ('Client name', 'client', '{ ...their box... }', '{+16155550100}');
-- insert into engine_config (key, value) values ('analyst_prompt', $$ ...private instructions... $$)
--   on conflict (key) do update set value = excluded.value, updated_at = now();
-- After you sign in on /desk once:
-- insert into engine_members (user_id, client_id, role)
--   select id, null, 'team' from auth.users where email='team@sable.estate';
-- A client login:
--   insert into engine_members (user_id, client_id) select u.id, c.id from auth.users u, engine_clients c
--   where u.email='them@company.com' and c.slug='client';

-- ─── Member access codes (Dec 5 2026) ───
-- Each client gets a code; the code opens that client's desk only. Stored hashed.
-- Set one:  update engine_clients set access_code_hash = encode(sha256('CODE'::bytea), 'hex') where slug = 'thb';
alter table public.engine_clients add column if not exists access_code_hash text unique;

-- Wrong-code attempts, for lockout (server only).
create table if not exists public.engine_code_attempts (
  id bigserial primary key,
  ip text not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists engine_code_attempts_ip on public.engine_code_attempts (ip, at desc);
alter table public.engine_code_attempts enable row level security;

-- A code session carries the client id in its token (claim sable_client). Let it read that client's desk.
create or replace function public.engine_can_see(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((auth.jwt() ->> 'sable_client') = c::text, false)
      or exists (select 1 from engine_members where user_id = auth.uid() and (role = 'team' or client_id = c));
$$;
