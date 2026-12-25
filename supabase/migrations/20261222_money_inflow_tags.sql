begin;

-- Money accounts, phase 2: which account each incoming payment went into.
-- Run after 20261221_money_accounts.sql.
--
-- Still purely additive. The account is kept in a new table keyed by the
-- view's row id ('payment:<id>', 'deposit:<order id>', 'design-deposit:<order
-- id>', 'income:<id>'), so payment_transactions, orders and every other
-- existing table stay untouched. A tag whose payment is later cancelled
-- (deleted) simply stops matching anything. Rolling back is:
--   re-run the view from 20261221_money_accounts.sql; drop table public.money_inflow_tags;

create table if not exists public.money_inflow_tags (
  source_key text primary key
    check (source_key ~ '^(payment|deposit|design-deposit|income):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  account_id uuid not null references public.money_accounts(id) on delete restrict,
  tagged_by_user_id uuid references public.users(id) on delete set null,
  tagged_at timestamptz not null default now()
);

create index if not exists money_inflow_tags_account_idx on public.money_inflow_tags (account_id);

-- Same rows and columns as before, plus account_id. A tag decides the method:
-- a cash account means cash, a bank account means transfer. Without a tag the
-- method is what the existing workflow recorded, or 'unknown'.
create or replace view public.money_inflow_v with (security_invoker = true) as
select
  b.id,
  b.source,
  coalesce(case a.kind when 'cash' then 'cash' when 'bank' then 'transfer' end, b.method) as method,
  b.amount,
  b.occurred_at,
  b.order_id,
  b.note,
  t.account_id
from (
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
    -- A shipment paid by both cash and transfer has one row per method in both
    -- tables: pair them by amount, and one-to-one when the amounts are equal.
    where s.shipment_id = pt.shipment_id and s.amount = pt.amount
    order by s.id
    limit 1 offset (
      select count(*) from public.payment_transactions p2
      where p2.shipment_id = pt.shipment_id and p2.amount = pt.amount and p2.id < pt.id
    )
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
  where e.entry_type = 'income'
) b
left join public.money_inflow_tags t on t.source_key = b.id
left join public.money_accounts a on a.id = t.account_id;

alter table public.money_inflow_tags enable row level security;
revoke all on public.money_inflow_tags from anon, authenticated;
revoke all on public.money_inflow_v from anon, authenticated;
grant select, insert, update, delete on public.money_inflow_tags to service_role;
grant select on public.money_inflow_v to service_role;

commit;
