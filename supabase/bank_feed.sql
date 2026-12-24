-- 🏦 bank feed: Al Salam Bank transaction e-mails → Gmail script → Edge Function bank-feed → records/bank_tx.
-- The collection must be registered (records → collection_rules foreign key). Money matters: owner, manager and
-- accountant only (workers do not see the bank account). Safe to run more than once.
insert into public.collection_rules (collection, read_roles, write_roles) values
  ('bank_tx', '{owner,manager,accountant}', '{owner,manager,accountant}')
on conflict (collection) do nothing;

-- the Gmail script's key: only its SHA-256 is stored; readable by the service role (the bank-feed function) only.
create table if not exists public.bank_feed_keys (
  key_sha256 text primary key check (key_sha256 ~ '^[0-9a-f]{64}$'),
  note text,
  created_at timestamptz not null default now()
);
alter table public.bank_feed_keys enable row level security;
revoke all on public.bank_feed_keys from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.bank_feed_keys to service_role;
  end if;
end $$;
