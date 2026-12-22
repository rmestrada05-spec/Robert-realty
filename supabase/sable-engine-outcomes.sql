-- What the client did with each deal. Run once in the Supabase SQL editor BEFORE deploying the matching code.
-- Only adds columns; safe to re-run.
alter table public.engine_deals
  add column if not exists outcome text,
  add column if not exists outcome_reason text,
  add column if not exists outcome_at timestamptz,
  add column if not exists outcome_log jsonb not null default '[]'::jsonb,
  add column if not exists owner text;
alter table public.engine_deals drop constraint if exists engine_deals_outcome_check;
alter table public.engine_deals add constraint engine_deals_outcome_check
  check (outcome is null or outcome in ('pursuing','offered','bought','passed'));
