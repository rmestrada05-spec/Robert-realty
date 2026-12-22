-- Deal updates: price changes, sold/pending, wholesaler contact. Run once in the Supabase SQL editor
-- BEFORE deploying the matching code. Only adds columns; safe to re-run.
alter table public.engine_deals
  add column if not exists listing_status text not null default 'available',
  add column if not exists contact text,
  add column if not exists price_history jsonb not null default '[]'::jsonb,
  add column if not exists updates jsonb not null default '[]'::jsonb,
  add column if not exists prev_bucket text,
  add column if not exists last_checked_at timestamptz;
alter table public.engine_deals drop constraint if exists engine_deals_listing_status_check;
alter table public.engine_deals add constraint engine_deals_listing_status_check
  check (listing_status in ('available','under_contract','sold','unknown'));
