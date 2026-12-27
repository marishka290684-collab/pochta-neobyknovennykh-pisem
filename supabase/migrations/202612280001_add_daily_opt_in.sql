-- Add an explicit consent flag for daily Telegram letters.
-- Existing subscribers default to false, so nobody is enrolled without consent.
alter table public.subscribers
add column if not exists daily_opt_in boolean not null default false;
