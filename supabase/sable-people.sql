-- One code per person, so changes carry a name and one person can be switched off. Run after sable-homes.sql.
create table if not exists public.engine_people (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.engine_clients(id) on delete cascade,
  name text not null,
  code_hash text unique,          -- sha256 of a 6-digit code; null once switched off
  active boolean not null default true,
  last_in timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists engine_people_client on public.engine_people (client_id);
alter table public.engine_people enable row level security;
revoke all on public.engine_people from anon, authenticated;  -- the server only

-- A person's session stops reading the moment they're switched off.
create or replace function public.engine_can_see(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((auth.jwt() ->> 'sable_client') = c::text
        and ((auth.jwt() ->> 'sable_person') is null
          or exists (select 1 from engine_people p where p.id::text = (auth.jwt() ->> 'sable_person') and p.client_id = c and p.active)), false)
      or exists (select 1 from engine_members where user_id = auth.uid() and (role = 'team' or client_id = c));
$$;
