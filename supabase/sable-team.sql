-- Team sign-in by work email with a one-time code. Run once in the Supabase SQL editor, after sable-people.sql. Adds only; safe to re-run.
alter table public.engine_people add column if not exists email text;
alter table public.engine_people add column if not exists jobs text[] not null default '{}';
alter table public.engine_people add column if not exists admin boolean not null default false;   -- can manage the team
alter table public.engine_people add column if not exists alerts boolean not null default false;  -- gets deal alerts by email
alter table public.engine_people add column if not exists otp_hash text;
alter table public.engine_people add column if not exists otp_until timestamptz;
alter table public.engine_people add column if not exists otp_tries int not null default 0;
alter table public.engine_people add column if not exists otp_sent timestamptz[] not null default '{}';
create unique index if not exists engine_people_email on public.engine_people (client_id, email) where active and email is not null;
