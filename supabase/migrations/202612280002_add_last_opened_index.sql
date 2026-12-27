-- Track the last envelope opened by each Telegram subscriber.
-- Existing opted-in subscribers have already opened the first envelope.
alter table public.subscribers
add column if not exists last_opened_index integer not null default 0;

alter table public.subscribers
add column if not exists last_opened_at timestamptz not null default now();
