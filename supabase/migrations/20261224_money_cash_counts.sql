begin;

-- Money accounts, phase 4: counting the cash (and checking a bank balance
-- against its statement), the daily close.
-- Run after 20261223_money_outflows.sql.
--
-- Still purely additive: one new table. A count records what the system
-- expected the account to hold at that moment and what was actually counted.
-- The latest live count becomes the account's new base, like an opening
-- balance: its balance is the counted amount plus whatever happens after it.
-- So a payment tagged later with an earlier date cannot shift a balance that
-- has already been counted. Counts are cancelled, never deleted.
-- Rolling back is: drop table public.money_cash_counts;

create table if not exists public.money_cash_counts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.money_accounts(id) on delete restrict,
  counted_at timestamptz not null default now(),
  expected_lak bigint not null check (abs(expected_lak) <= 1000000000000),
  counted_lak bigint not null check (counted_lak >= 0 and counted_lak <= 1000000000000),
  difference_lak bigint generated always as (counted_lak - expected_lak) stored,
  -- Banknote counts for cash, e.g. {"100000": 3, "50000": 1}.
  denominations jsonb check (denominations is null or jsonb_typeof(denominations) = 'object'),
  note text check (note is null or length(note) <= 500),
  created_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by_user_id uuid references public.users(id) on delete set null,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  check ((cancelled_at is null) = (cancel_reason is null))
);

create index if not exists money_cash_counts_account_idx on public.money_cash_counts (account_id, counted_at desc);

alter table public.money_cash_counts enable row level security;
revoke all on public.money_cash_counts from anon, authenticated;
grant select, insert, update on public.money_cash_counts to service_role;

commit;
