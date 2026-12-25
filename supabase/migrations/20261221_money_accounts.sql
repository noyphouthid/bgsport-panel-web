begin;

-- Money accounts, phase 1: where the money is (cash or bank) and how it came in.
--
-- Purely additive. It creates two new tables and one read-only view; it does not
-- alter, trigger on or write to any existing table, so every existing form,
-- report and RPC keeps working exactly as before. Rolling back is:
--   drop view public.money_inflow_v; drop table public.money_account_entries;
--   drop table public.money_accounts;
--
-- Superadmin only: everything goes through /api/money with the service role;
-- anon and authenticated get no access.

create table if not exists public.money_accounts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('cash', 'bank')),
  name text not null check (length(btrim(name)) between 1 and 80),
  bank_name text check (bank_name is null or length(bank_name) <= 80),
  account_number text check (account_number is null or length(account_number) <= 60),
  account_holder text check (account_holder is null or length(account_holder) <= 120),
  note text check (note is null or length(note) <= 500),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Entries recorded by hand: an account's opening balance, or money moved
-- between two accounts (for example cash deposited at the bank). Entries are
-- cancelled, never deleted, so the history stays complete.
create table if not exists public.money_account_entries (
  id uuid primary key default gen_random_uuid(),
  entry_type text not null check (entry_type in ('opening', 'transfer')),
  from_account_id uuid references public.money_accounts(id) on delete restrict,
  to_account_id uuid not null references public.money_accounts(id) on delete restrict,
  amount_lak bigint not null check (amount_lak > 0 and amount_lak <= 1000000000000),
  occurred_at timestamptz not null,
  note text check (note is null or length(note) <= 500),
  created_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by_user_id uuid references public.users(id) on delete set null,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
  check (
    (entry_type = 'opening' and from_account_id is null)
    or (entry_type = 'transfer' and from_account_id is not null and from_account_id <> to_account_id)
  ),
  check ((cancelled_at is null) = (cancel_reason is null))
);

-- One live opening balance per account.
create unique index if not exists money_account_entries_one_opening_idx
  on public.money_account_entries (to_account_id)
  where entry_type = 'opening' and cancelled_at is null;

create index if not exists money_account_entries_occurred_idx
  on public.money_account_entries (occurred_at desc);

-- Start with one cash account so the page is usable right away.
insert into public.money_accounts (kind, name, sort_order)
select 'cash', 'ເງິນສົດໜ້າຮ້ານ', 10
where not exists (select 1 from public.money_accounts where kind = 'cash');

-- Every customer payment already recorded, read-only, with how it was paid.
--
-- payment_transactions is the order payment log: shipment approvals and COD
-- receipts both write their payment there (shipment approvals also write
-- shipment_payments), so it is the single source and nothing is counted twice.
-- The method comes from the shipment's payment when there is one; payments
-- recorded on the order page and COD receipts have none yet ('unknown').
-- Deposits are stored on the order itself, dated by the order date.
-- Cancelled payments are deleted by their cancel RPCs, so they drop out here too.
create or replace view public.money_inflow_v with (security_invoker = true) as
select
  'payment:' || pt.id::text as id,
  case
    when pt.cod_receipt_id is not null then 'cod'
    when pt.shipment_id is not null then 'shipment'
    else 'order_payment'
  end as source,
  coalesce(sp.payment_method, sr.payment_method, 'unknown') as method,
  pt.amount::numeric(14,2) as amount,
  pt.paid_at as occurred_at,
  pt.order_id,
  pt.note
from public.payment_transactions pt
left join lateral (
  select s.payment_method
  from public.shipment_payments s
  where s.shipment_id = pt.shipment_id
  order by s.created_at
  limit 1
) sp on true
left join public.shipment_records sr on sr.id = pt.shipment_id
union all
select
  'deposit:' || o.id::text,
  'deposit',
  'unknown',
  o.initial_deposit::numeric(14,2),
  coalesce((o.order_date::date + time '12:00') at time zone 'Asia/Vientiane', o.created_at),
  o.id,
  null
from public.orders o
where coalesce(o.initial_deposit, 0) > 0
union all
select
  'design-deposit:' || o.id::text,
  'design_deposit',
  'unknown',
  o.design_deposit::numeric(14,2),
  coalesce((o.order_date::date + time '12:00') at time zone 'Asia/Vientiane', o.created_at),
  o.id,
  null
from public.orders o
where coalesce(o.design_deposit, 0) > 0
union all
select
  'income:' || e.id::text,
  'other_income',
  case when e.payment_method in ('cash', 'transfer') then e.payment_method else 'unknown' end,
  e.amount::numeric(14,2),
  e.entry_date,
  null::uuid,
  e.title
from public.income_expense_entries e
where e.entry_type = 'income';

alter table public.money_accounts enable row level security;
alter table public.money_account_entries enable row level security;

revoke all on public.money_accounts from anon, authenticated;
revoke all on public.money_account_entries from anon, authenticated;
revoke all on public.money_inflow_v from anon, authenticated;
grant select, insert, update on public.money_accounts to service_role;
grant select, insert, update on public.money_account_entries to service_role;
grant select on public.money_inflow_v to service_role;

commit;
