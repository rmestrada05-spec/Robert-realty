-- Sable paywall schema. Run once in the Supabase SQL editor.
-- Codes are stored hashed; the plain code only ever exists in the buyer's email.

create table if not exists public.access_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  email text not null,
  stripe_session text unique,
  payment_intent text,
  status text not null default 'active' check (status in ('active','redeemed','revoked')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  redeemed_at timestamptz,
  user_id uuid references auth.users(id)
);

create table if not exists public.buyers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  payment_intent text,
  status text not null default 'active' check (status in ('active','disabled')),
  created_at timestamptz not null default now()
);

create table if not exists public.onboarding (
  user_id uuid primary key references auth.users(id) on delete cascade,
  license_name text not null,
  license_accepted_at timestamptz not null,
  answers jsonb not null,
  submitted_at timestamptz not null default now()
);

-- Payment plans (Stripe subscriptions that stop after a fixed number of payments).
alter table public.access_codes add column if not exists subscription_id text;
alter table public.buyers add column if not exists subscription_id text;
create table if not exists public.payment_plans (
  subscription_id text primary key,
  email text,
  total int not null,
  paid int not null default 0,
  status text not null default 'active' check (status in ('active','paid_in_full','defaulted')),
  updated_at timestamptz not null default now()
);
alter table public.payment_plans enable row level security;  -- no policies: server only

alter table public.access_codes enable row level security;  -- no policies: server only
alter table public.buyers enable row level security;
alter table public.onboarding enable row level security;

create policy "buyer reads own row" on public.buyers
  for select using (auth.uid() = user_id);

create policy "active buyer reads own onboarding" on public.onboarding
  for select using (auth.uid() = user_id);

create policy "active buyer writes own onboarding" on public.onboarding
  for insert with check (
    auth.uid() = user_id
    and exists (select 1 from public.buyers b where b.user_id = auth.uid() and b.status = 'active')
  );

create policy "active buyer updates own onboarding" on public.onboarding
  for update using (
    auth.uid() = user_id
    and exists (select 1 from public.buyers b where b.user_id = auth.uid() and b.status = 'active')
  );

-- Headshots: private bucket, each buyer can only touch their own folder.
insert into storage.buckets (id, name, public) values ('headshots', 'headshots', false)
  on conflict (id) do nothing;

create policy "buyer uploads own headshot" on storage.objects
  for insert with check (bucket_id = 'headshots' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "buyer reads own headshot" on storage.objects
  for select using (bucket_id = 'headshots' and (storage.foldername(name))[1] = auth.uid()::text);

-- The system prompt + formula, one row per variant (licensed / unlicensed). Paste it into this table in the Supabase dashboard (Table editor),
-- never into the repo. Only active buyers who finished onboarding (license signed) can read it.
create table if not exists public.system_release (
  id serial primary key,
  variant text not null default 'unlicensed' check (variant in ('licensed','unlicensed')),
  version text not null,
  body text not null,
  published_at timestamptz not null default now()
);
alter table public.system_release enable row level security;
-- No select policy on purpose: buyers never read the raw prompt. They get a personal,
-- fingerprinted copy through my_system() below, and every issue is logged.

-- Fingerprinting. The prompt body contains canary markers written as {{C:option a|option b|option c}}.
-- Each buyer gets one option per marker, chosen from a hash of their user id, plus a footer
-- with their name and license ID. If a copy leaks, trace_leak() finds who it was issued to,
-- even if they delete the footer.
create table if not exists public.release_stamps (
  user_id uuid primary key references auth.users(id) on delete cascade,
  license_id text not null unique,
  fingerprint text not null,
  version text not null,
  choices int[] not null,
  passkey text,
  issued_at timestamptz not null default now()
);
alter table public.release_stamps add column if not exists passkey text;
alter table public.release_stamps enable row level security;  -- no policies: server only

create or replace function public.sable_stamp(body text, fp text, out stamped text, out choices int[])
language plpgsql immutable as $$
declare pos int; len int; opts text[]; i int := 0; pick int;
begin
  stamped := body; choices := '{}';
  loop
    pos := position('{{C:' in stamped);
    exit when pos = 0;
    len := position('}}' in substr(stamped, pos));
    exit when len = 0;
    opts := string_to_array(substr(stamped, pos + 4, len - 5), '|');
    pick := (('x' || substr(fp, (i % 16) * 2 + 1, 2))::bit(8)::int) % array_length(opts, 1);
    choices := choices || pick;
    stamped := overlay(stamped placing opts[pick + 1] from pos for len + 1);
    i := i + 1;
  end loop;
end $$;

-- Per-buyer maintenance passkey: four words + a number, derived from the fingerprint.
create or replace function public.sable_passkey(fp text) returns text language sql immutable as $$
  select w[1 + ('x'||substr(fp,17,2))::bit(8)::int % 32] || '-' || w[1 + ('x'||substr(fp,19,2))::bit(8)::int % 32] || '-' ||
         w[1 + ('x'||substr(fp,21,2))::bit(8)::int % 32] || '-' || w[1 + ('x'||substr(fp,23,2))::bit(8)::int % 32] || '-' ||
         (10 + ('x'||substr(fp,25,2))::bit(8)::int % 90)::text
  from (select array['cedar','otter','river','amber','falcon','slate','harbor','maple','quartz','meadow','ember','willow',
    'granite','sparrow','canyon','juniper','cobalt','marlin','birch','summit','lagoon','thistle','onyx','prairie',
    'heron','basalt','orchid','glacier','copper','fern','lantern','sable'] as w) t
$$;

create or replace function public.my_system()
returns table (version text, body text, license_id text)
language plpgsql security definer set search_path = public as $$
declare o record; r record; fp text; lic text; st record; pk text;
begin
  if not exists (select 1 from buyers b where b.user_id = auth.uid() and b.status = 'active') then
    raise exception 'not authorized';
  end if;
  select * into o from onboarding where user_id = auth.uid();
  if o is null then raise exception 'finish onboarding first'; end if;
  select * into r from system_release s
    where s.variant = case when coalesce((o.answers->>'licensed')::boolean, false) then 'licensed' else 'unlicensed' end
    order by s.id desc limit 1;
  if r is null then return; end if;
  fp := md5(auth.uid()::text || ':' || r.version) || md5(r.version || ':' || auth.uid()::text);
  lic := 'SBL-' || upper(substr(fp, 1, 4)) || '-' || upper(substr(fp, 5, 4));
  pk := sable_passkey(fp);
  select * into st from sable_stamp(replace(r.body, '[PASSKEY]', pk), fp);
  insert into release_stamps (user_id, license_id, fingerprint, version, choices, passkey)
    values (auth.uid(), lic, fp, r.version, st.choices, pk)
    on conflict (user_id) do update set license_id = excluded.license_id, fingerprint = excluded.fingerprint,
      version = excluded.version, choices = excluded.choices, passkey = excluded.passkey, issued_at = now();
  return query select r.version,
    st.stamped || E'\n\n---\nLicensed to ' || o.license_name || ' · License ID ' || lic || ' · ' || r.version ||
    E' · issued ' || to_char(now(), 'YYYY-MM-DD') ||
    E'\nThis copy is fingerprinted to you. Sharing, posting, or reselling it breaches the Sable System License Agreement.',
    lic;
end $$;
revoke all on function public.my_system() from public;
grant execute on function public.my_system() to authenticated;

-- Leak tracing (run in the Supabase SQL editor only). Paste the leaked text; it returns the buyers
-- whose canary choices match it, best match first.
drop function if exists public.trace_leak(text);
create or replace function public.trace_leak(leaked text)
returns table (user_id uuid, license_id text, license_name text, matched int, total int, passkey_found boolean)
language plpgsql security definer set search_path = public as $$
declare s record; r record; body text; pos int; len int; opts text[]; i int; m int;
begin
  for s in select * from release_stamps loop
    select sr.body into body from system_release sr where sr.version = s.version order by sr.id desc limit 1;
    if body is null then continue; end if;
    i := 0; m := 0;
    loop
      pos := position('{{C:' in body); exit when pos = 0;
      len := position('}}' in substr(body, pos)); exit when len = 0;
      opts := string_to_array(substr(body, pos + 4, len - 5), '|');
      i := i + 1;
      if position(opts[s.choices[i] + 1] in leaked) > 0 then m := m + 1; end if;
      body := overlay(body placing '' from pos for len + 1);
    end loop;
    user_id := s.user_id; license_id := s.license_id; matched := m; total := i;
    passkey_found := s.passkey is not null and position(s.passkey in leaked) > 0;
    select ob.license_name into license_name from onboarding ob where ob.user_id = s.user_id;
    return next;
  end loop;
end $$;
revoke all on function public.trace_leak(text) from public, anon, authenticated;

-- Territories: Sable assigns each operator an exclusive county so buyers never compete.
-- Fill this table from Merlin's county scoring (higher score = assigned first).
-- licensed_only: true for counties in states where only licensed operators may wholesale.
create table if not exists public.territories (
  id serial primary key,
  state text not null,
  county text not null,
  score numeric not null default 0,
  capacity int not null default 1,
  licensed_only boolean not null default false,
  active boolean not null default true,
  unique (state, county)
);
create table if not exists public.territory_assignments (
  user_id uuid primary key references auth.users(id) on delete cascade,
  territory_id int not null references public.territories(id),
  assigned_at timestamptz not null default now()
);
alter table public.territories enable row level security;            -- no direct access
alter table public.territory_assignments enable row level security;  -- no direct access

-- Assign the best open county to the calling buyer. Runs once; later calls return the same county.
create or replace function public.assign_territory()
returns table (state text, county text)
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tid int; lic boolean;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from buyers b where b.user_id = uid and b.status = 'active')
     or not exists (select 1 from onboarding o where o.user_id = uid) then
    raise exception 'finish onboarding first';
  end if;
  select ta.territory_id into tid from territory_assignments ta where ta.user_id = uid;
  if tid is null then
    select coalesce((o.answers->>'licensed')::boolean, false) into lic from onboarding o where o.user_id = uid;
    select t.id into tid from territories t
      where t.active and (lic or not t.licensed_only)
        and (select count(*) from territory_assignments x where x.territory_id = t.id) < t.capacity
      order by t.score desc, t.id
      limit 1 for update skip locked;
    if tid is null then raise exception 'no open territory'; end if;
    insert into territory_assignments (user_id, territory_id) values (uid, tid);
  end if;
  return query select t.state, t.county from territories t where t.id = tid;
end $$;

create or replace function public.my_territory()
returns table (state text, county text)
language sql security definer set search_path = public as $$
  select t.state, t.county from territory_assignments ta join territories t on t.id = ta.territory_id
  where ta.user_id = auth.uid();
$$;

revoke all on function public.assign_territory() from public, anon;
revoke all on function public.my_territory() from public, anon;
grant execute on function public.assign_territory() to authenticated;
grant execute on function public.my_territory() to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Sable Brain (v3): the system runs on sable.estate; the buyer's Muse calls it with a key.
-- The full prompt never leaves the server. Kill a key and that buyer's Sable brain goes dark.
create table if not exists public.brain_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  key_hash text not null unique,
  key_hint text not null,
  status text not null default 'active' check (status in ('active','revoked')),
  created_at timestamptz not null default now()
);
create table if not exists public.brain_usage (
  user_id uuid references auth.users(id) on delete cascade,
  day date not null default current_date,
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  blocked int not null default 0,
  primary key (user_id, day)
);
alter table public.brain_keys enable row level security;   -- no policies: server only
alter table public.brain_usage enable row level security;  -- no policies: server only

-- Issue (or rotate) the caller's brain key. The plain key is returned once; only its hash is stored.
create or replace function public.issue_brain_key()
returns text language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not exists (select 1 from buyers b where b.user_id = auth.uid() and b.status = 'active')
     or not exists (select 1 from onboarding o where o.user_id = auth.uid()) then
    raise exception 'not authorized';
  end if;
  k := 'sbk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into brain_keys (user_id, key_hash, key_hint, status)
    values (auth.uid(), encode(sha256(convert_to(k, 'UTF8')), 'hex'), right(k, 4), 'active')
    on conflict (user_id) do update set key_hash = excluded.key_hash, key_hint = excluded.key_hint, status = 'active', created_at = now();
  return k;
end $$;
revoke all on function public.issue_brain_key() from public;
grant execute on function public.issue_brain_key() to authenticated;

-- Server-side usage counter (called by the API with the service key).
create or replace function public.brain_count(uid uuid, inp bigint, outp bigint, was_blocked boolean)
returns int language sql security definer set search_path = public as $$
  insert into brain_usage (user_id, day, calls, input_tokens, output_tokens, blocked)
    values (uid, current_date, 1, inp, outp, case when was_blocked then 1 else 0 end)
    on conflict (user_id, day) do update set calls = brain_usage.calls + 1,
      input_tokens = brain_usage.input_tokens + excluded.input_tokens,
      output_tokens = brain_usage.output_tokens + excluded.output_tokens,
      blocked = brain_usage.blocked + excluded.blocked
    returning calls;
$$;
revoke all on function public.brain_count(uuid, bigint, bigint, boolean) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Public site: "is my county open?" leads, and one alert per onboarding.
create table if not exists public.sable_leads (
  id bigserial primary key,
  email text,
  phone text,
  state text not null,
  county text not null,
  status text,
  created_at timestamptz not null default now()
);
alter table public.sable_leads enable row level security;  -- server only (service key)
alter table public.onboarding add column if not exists alerted_at timestamptz;
