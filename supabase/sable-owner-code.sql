-- Sable's own master code. It opens any company's desk and is the only code that can add people or make private links.
-- Company codes stay as they are. Run in the Supabase SQL editor with the real code in place of THE-CODE. Never save the code in this repo.
insert into public.engine_config (key, value) values ('owner_code_hash', encode(sha256('THE-CODE'::bytea), 'hex'))
  on conflict (key) do update set value = excluded.value, updated_at = now();
