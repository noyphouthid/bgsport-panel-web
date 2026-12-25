begin;

-- Money accounts, phase 3: money going out, and which account paid it.
-- Run after 20261222_money_inflow_tags.sql.
--
-- Still purely additive: one new table and one new read-only view. Nothing
-- existing is altered, triggered on or written to. Rolling back is:
--   drop view public.money_outflow_v; drop table public.money_outflow_tags;

-- Which account paid each outgoing row, keyed by the view's row id:
--   factory:<id>  commission:<id>  expense:<id>
--   payroll:<YYYY-MM>  profit-split:<YYYY-MM>:<fund id>
create table if not exists public.money_outflow_tags (
  source_key text primary key check (source_key ~ (
    '^((factory|commission|expense):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    || '|payroll:[1-9][0-9]{3}-(0[1-9]|1[0-2])'
    || '|profit-split:[1-9][0-9]{3}-(0[1-9]|1[0-2]):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
  )),
  account_id uuid not null references public.money_accounts(id) on delete restrict,
  tagged_by_user_id uuid references public.users(id) on delete set null,
  tagged_at timestamptz not null default now()
);

create index if not exists money_outflow_tags_account_idx on public.money_outflow_tags (account_id);

-- Every payment already recorded as going out, read-only.
--   factory_payment: payments to the factory (single and batch)
--   payroll: one row per closed month, the latest revision, employees whose
--            pay was cancelled left out (as in the income-expense report)
--   commission: agent commission payouts
--   profit_split: profit split shares once marked as transferred
--   expense: manual expenses from the income-expense ledger
-- A tag decides the method (cash account = cash, bank = transfer); otherwise
-- it is what the workflow recorded, or 'unknown'. Deleted rows drop out.
create or replace view public.money_outflow_v with (security_invoker = true) as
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
    'factory:' || fp.id::text as id,
    'factory_payment' as source,
    'unknown' as method,
    fp.amount::numeric(14,2) as amount,
    fp.paid_at as occurred_at,
    fp.order_id,
    fp.note
  from public.factory_payments fp
  union all
  select
    'payroll:' || r.month_key,
    'payroll',
    'unknown',
    sum(case when (e ->> 'netSalary') ~ '^-?[0-9]+(\.[0-9]+)?$' then (e ->> 'netSalary')::numeric else 0 end)::numeric(14,2),
    (r.payment_date + time '12:00') at time zone 'Asia/Vientiane',
    null::uuid,
    'ເງິນເດືອນ ' || r.month_key
  from (
    select distinct on (pr.month_key) pr.month_key, pr.payment_date, pr.entries
    from public.payroll_runs pr
    order by pr.month_key, pr.revision desc
  ) r
  join public.payroll_months m on m.month_key = r.month_key and m.status = 'closed'
  cross join lateral jsonb_array_elements(r.entries) e
  where coalesce(e ->> 'cancelled_at', '') = ''
  group by r.month_key, r.payment_date
  having sum(case when (e ->> 'netSalary') ~ '^-?[0-9]+(\.[0-9]+)?$' then (e ->> 'netSalary')::numeric else 0 end) > 0
  union all
  select
    'commission:' || c.id::text,
    'commission',
    'unknown',
    c.amount_lak::numeric(14,2),
    c.created_at,
    null::uuid,
    concat_ws(' · ', 'ຄ່າຄອມ ' || u.full_name, c.note)
  from public.agent_commission_payouts c
  left join public.users u on u.id = c.agent_user_id
  union all
  select
    'profit-split:' || l.month_key || ':' || l.fund_id::text,
    'profit_split',
    'unknown',
    l.amount_lak::numeric(14,2),
    l.transferred_at,
    null::uuid,
    'ແບ່ງກຳໄລ ' || l.month_key || ' · ' || l.fund_name
  from public.profit_split_lines l
  where l.transferred_at is not null and l.amount_lak > 0
  union all
  select
    'expense:' || e.id::text,
    'expense',
    case when e.payment_method in ('cash', 'transfer') then e.payment_method else 'unknown' end,
    e.amount::numeric(14,2),
    e.entry_date,
    null::uuid,
    e.title
  from public.income_expense_entries e
  where e.entry_type = 'expense'
) b
left join public.money_outflow_tags t on t.source_key = b.id
left join public.money_accounts a on a.id = t.account_id;

alter table public.money_outflow_tags enable row level security;
revoke all on public.money_outflow_tags from anon, authenticated;
revoke all on public.money_outflow_v from anon, authenticated;
grant select, insert, update, delete on public.money_outflow_tags to service_role;
grant select on public.money_outflow_v to service_role;

commit;
