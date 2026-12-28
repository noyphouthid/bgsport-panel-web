begin;

-- Personnel, phase 2: pay slips (PR00001...). Run after 20261230.
--
-- Old payroll months are only read. A confirmed slip is frozen: it can only be
-- cancelled, whole or per employee, and the cancelled rows are kept.
-- Everything goes through /api/personnel/payroll with the service role.

create table if not exists public.hr_pay_slips (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique check (number > 0),
  pr_no text generated always as ('PR' || lpad(number::text, greatest(5, length(number::text)), '0')) stored,
  status text not null default 'draft' check (status in ('draft', 'paid', 'cancelled')),
  -- The month being paid for: the month the pay period ends in.
  month_key text not null check (month_key ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
  department_id uuid references public.hr_departments(id) on delete restrict,
  pay_date date not null,
  due_date date not null,
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  title text not null,
  tags text[] not null default '{}',
  note text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by_user_id uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  paid_by_user_id uuid references public.users(id) on delete set null,
  paid_by_name text,
  cancelled_at timestamptz,
  cancelled_by_user_id uuid references public.users(id) on delete set null,
  cancelled_by_name text,
  cancel_reason text
);
create index if not exists hr_pay_slips_month_idx on public.hr_pay_slips (month_key);

-- One employee on a slip. Names, department and bank are copied so later
-- edits to the employee never change what was paid.
create table if not exists public.hr_pay_lines (
  id uuid primary key default gen_random_uuid(),
  slip_id uuid not null references public.hr_pay_slips(id) on delete cascade,
  position integer not null,
  month_key text not null,
  employee_id uuid not null references public.hr_employees(id) on delete restrict,
  employee_code text not null,
  full_name text not null,
  department_id uuid references public.hr_departments(id) on delete restrict,
  department_name text,
  job_title text,
  note text,
  base_salary numeric(14,2) not null check (base_salary >= 0),
  overtime_hours numeric(8,2) not null default 0 check (overtime_hours >= 0),
  overtime_rate numeric(14,2) not null default 0 check (overtime_rate >= 0),
  overtime_pay numeric(14,2) not null default 0,
  -- [{benefit_id, code, name, kind, amount}]
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  -- Not in use until the shop is registered; always 0 for now.
  social_security numeric(14,2) not null default 0 check (social_security >= 0),
  tax numeric(14,2) not null default 0 check (tax >= 0),
  gross numeric(14,2) not null,
  deduction numeric(14,2) not null,
  net numeric(14,2) not null,
  pay_method text check (pay_method in ('transfer', 'cash')),
  bank_name text,
  bank_account_name text,
  bank_account_number text,
  paid boolean not null default false,
  cancelled_at timestamptz,
  cancelled_by_user_id uuid references public.users(id) on delete set null,
  cancelled_by_name text,
  cancel_reason text,
  unique (slip_id, employee_id),
  check (not paid or (pay_method is not null and net >= 0))
);
create unique index if not exists hr_pay_lines_once_a_month_idx
  on public.hr_pay_lines (employee_id, month_key) where paid and cancelled_at is null;

alter table public.hr_pay_slips enable row level security;
alter table public.hr_pay_lines enable row level security;
revoke all on public.hr_pay_slips, public.hr_pay_lines from public, anon, authenticated;
grant all on public.hr_pay_slips, public.hr_pay_lines to service_role;

-- Saves a draft, or confirms payment when p_confirm. Totals are computed here,
-- never taken from the browser. A null id creates the slip and its PR number.
create or replace function public.hr_save_pay_slip(
  p_id uuid, p_version integer, p_slip jsonb, p_lines jsonb, p_confirm boolean, p_actor uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.hr_pay_slips;
  v_old public.hr_pay_slips;
  v_id uuid;
  v_names text;
begin
  v := jsonb_populate_record(null::public.hr_pay_slips, p_slip);
  v.month_key := to_char(v.period_end, 'YYYY-MM');
  if p_id is null then
    perform pg_advisory_xact_lock(hashtextextended('hr_pay_slips.number', 0));
    insert into public.hr_pay_slips (number, month_key, department_id, pay_date, due_date, period_start, period_end, title, tags, note, created_by_user_id)
    values ((select coalesce(max(number), 0) + 1 from public.hr_pay_slips), v.month_key, v.department_id, v.pay_date, v.due_date,
      v.period_start, v.period_end, v.title, coalesce(v.tags, '{}'), v.note, p_actor)
    returning id into v_id;
  else
    select * into v_old from public.hr_pay_slips where id = p_id for update;
    if v_old.id is null then raise exception 'hr_slip_not_found'; end if;
    if v_old.status <> 'draft' then raise exception 'hr_slip_not_draft'; end if;
    if p_version is distinct from v_old.version then raise exception 'hr_slip_changed'; end if;
    v_id := p_id;
    update public.hr_pay_slips set month_key = v.month_key, department_id = v.department_id, pay_date = v.pay_date,
      due_date = v.due_date, period_start = v.period_start, period_end = v.period_end, title = v.title,
      tags = coalesce(v.tags, '{}'), note = v.note, version = version + 1, updated_at = now()
    where id = v_id;
    delete from public.hr_pay_lines where slip_id = v_id;
  end if;

  insert into public.hr_pay_lines (slip_id, position, month_key, employee_id, employee_code, full_name, department_id, department_name,
    job_title, note, base_salary, overtime_hours, overtime_rate, overtime_pay, items, gross, deduction, net,
    pay_method, bank_name, bank_account_name, bank_account_number)
  select v_id, n.position, v.month_key, e.id, e.employee_code, e.full_name, d.id, d.name,
    n.l->>'job_title', n.l->>'note', n.base, n.hours, n.rate, n.ot, n.items,
    n.base + n.ot + n.added, n.deducted, n.base + n.ot + n.added - n.deducted, n.l->>'pay_method',
    case when n.l->>'pay_method' = 'transfer' then e.bank_name end,
    case when n.l->>'pay_method' = 'transfer' then e.bank_account_name end,
    case when n.l->>'pay_method' = 'transfer' then e.bank_account_number end
  from (
    select l, position, (l->>'base_salary')::numeric as base, (l->>'overtime_hours')::numeric as hours, (l->>'overtime_rate')::numeric as rate,
      round((l->>'overtime_hours')::numeric * (l->>'overtime_rate')::numeric, 2) as ot, i.items, i.added, i.deducted
    from jsonb_array_elements(p_lines) with ordinality as lines(l, position)
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('benefit_id', b.id, 'code', b.code, 'name', b.name, 'kind', b.kind,
          'amount', (x.item->>'amount')::numeric) order by x.nr), '[]'::jsonb) as items,
        coalesce(sum((x.item->>'amount')::numeric) filter (where b.kind = 'add'), 0) as added,
        coalesce(sum((x.item->>'amount')::numeric) filter (where b.kind = 'deduct'), 0) as deducted
      from jsonb_array_elements(coalesce(l->'items', '[]'::jsonb)) with ordinality as x(item, nr)
      join public.hr_benefits b on b.id = (x.item->>'benefit_id')::uuid
    ) i
  ) n
  join public.hr_employees e on e.id = (n.l->>'employee_id')::uuid
  left join public.hr_departments d on d.id = (n.l->>'department_id')::uuid;

  if (select count(*) from public.hr_pay_lines where slip_id = v_id) <> jsonb_array_length(p_lines) or jsonb_array_length(p_lines) = 0
    or (select coalesce(sum(jsonb_array_length(items)), 0) from public.hr_pay_lines where slip_id = v_id)
      <> (select coalesce(sum(jsonb_array_length(coalesce(l->'items', '[]'::jsonb))), 0) from jsonb_array_elements(p_lines) l)
  then raise exception 'hr_slip_bad_lines'; end if;

  if p_confirm then
    -- The old payroll takes this same lock before closing a month.
    perform pg_advisory_xact_lock(hashtextextended('payroll:' || v.month_key, 0));
    select string_agg(full_name, ', ' order by position) into v_names from public.hr_pay_lines where slip_id = v_id and net < 0;
    if v_names is not null then raise exception 'hr_negative_net:%', v_names; end if;
    if exists (select 1 from public.hr_pay_lines where slip_id = v_id and pay_method is null) then raise exception 'hr_no_pay_method'; end if;
    select string_agg(l.full_name, ', ' order by l.position) into v_names
    from public.hr_pay_lines l
    where l.slip_id = v_id and (
      exists (select 1 from public.hr_pay_lines p where p.employee_id = l.employee_id and p.month_key = l.month_key and p.paid and p.cancelled_at is null)
      or exists (
        select 1 from public.payroll_months m
        cross join lateral (select r.entries from public.payroll_runs r where r.month_key = m.month_key order by r.revision desc limit 1) r
        cross join lateral jsonb_array_elements(r.entries) o
        where m.month_key = l.month_key and m.status = 'closed' and coalesce(o->>'cancelled_at', '') = ''
          and (o->>'id' = l.employee_id::text or lower(btrim(o->>'employee_code')) = lower(btrim(l.employee_code)))
      )
    );
    if v_names is not null then raise exception 'hr_already_paid:%', v_names; end if;
    update public.hr_pay_lines set paid = true where slip_id = v_id;
    update public.hr_pay_slips set status = 'paid', paid_at = now(), paid_by_user_id = p_actor,
      paid_by_name = (select full_name from public.users where id = p_actor) where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Cancels a whole slip (a draft too), or one employee when p_line_id is given.
create or replace function public.hr_cancel_pay(p_slip_id uuid, p_line_id uuid, p_reason text, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.hr_pay_slips;
  v_name text;
begin
  select * into v from public.hr_pay_slips where id = p_slip_id for update;
  if v.id is null then raise exception 'hr_slip_not_found'; end if;
  if v.status = 'cancelled' or (p_line_id is not null and v.status <> 'paid') then raise exception 'hr_already_cancelled'; end if;
  select full_name into v_name from public.users where id = p_actor;
  update public.hr_pay_lines set cancelled_at = now(), cancelled_by_user_id = p_actor, cancelled_by_name = v_name, cancel_reason = p_reason
  where slip_id = p_slip_id and cancelled_at is null and (p_line_id is null or id = p_line_id);
  if not found then raise exception 'hr_already_cancelled'; end if;
  if not exists (select 1 from public.hr_pay_lines where slip_id = p_slip_id and cancelled_at is null) then
    update public.hr_pay_slips set status = 'cancelled', cancelled_at = now(), cancelled_by_user_id = p_actor,
      cancelled_by_name = v_name, cancel_reason = p_reason, version = version + 1, updated_at = now() where id = p_slip_id;
  end if;
end;
$$;

revoke all on function public.hr_save_pay_slip(uuid, integer, jsonb, jsonb, boolean, uuid) from public, anon, authenticated;
revoke all on function public.hr_cancel_pay(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.hr_save_pay_slip(uuid, integer, jsonb, jsonb, boolean, uuid) to service_role;
grant execute on function public.hr_cancel_pay(uuid, uuid, text, uuid) to service_role;

-- While the old payroll page is still open it must not pay someone already
-- paid here. Nothing else about the old payroll changes.
create or replace function public.hr_block_double_pay()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_names text;
begin
  perform pg_advisory_xact_lock(hashtextextended('payroll:' || new.month_key, 0));
  select string_agg(distinct l.full_name || ' (' || s.pr_no || ')', ', ') into v_names
  from jsonb_array_elements(new.entries) o
  join public.hr_pay_lines l on l.month_key = new.month_key and l.paid and l.cancelled_at is null
    and (l.employee_id::text = o->>'id' or lower(btrim(l.employee_code)) = lower(btrim(o->>'employee_code')))
  join public.hr_pay_slips s on s.id = l.slip_id
  where coalesce(o->>'cancelled_at', '') = '';
  if v_names is not null then
    raise exception 'ຈ່າຍເງິນເດືອນ % ໃນໜ້າ ບຸກຄະລາກອນ ແລ້ວ: %', new.month_key, v_names;
  end if;
  return new;
end;
$$;
revoke all on function public.hr_block_double_pay() from public, anon, authenticated;
drop trigger if exists hr_block_double_pay on public.payroll_runs;
create trigger hr_block_double_pay before insert on public.payroll_runs
  for each row execute function public.hr_block_double_pay();

-- What slips cost, per slip and pay method, without employee names.
create or replace view public.hr_payroll_expense_v with (security_invoker = true) as
select s.id as slip_id, s.pr_no, s.month_key, s.pay_date, s.paid_by_name, l.pay_method,
  count(*)::integer as people, sum(l.net)::numeric(14,2) as amount
from public.hr_pay_slips s
join public.hr_pay_lines l on l.slip_id = s.id
where s.status = 'paid' and l.paid and l.cancelled_at is null
group by s.id, l.pay_method;
revoke all on public.hr_payroll_expense_v from public, anon, authenticated;
grant select on public.hr_payroll_expense_v to service_role;

-- The income-expense report reads it from the browser, with the same rights
-- as the old payroll expense.
create or replace function public.hr_payroll_expenses()
returns setof public.hr_payroll_expense_v language sql stable security definer set search_path = '' as $$
  select * from public.hr_payroll_expense_v where public.can_manage_payroll_history();
$$;
revoke all on function public.hr_payroll_expenses() from public, anon;
grant execute on function public.hr_payroll_expenses() to authenticated, service_role;

-- Money accounts: slips are money going out, keyed payslip:<slip id>:<method>.
alter table public.money_outflow_tags drop constraint if exists money_outflow_tags_source_key_check;
alter table public.money_outflow_tags add constraint money_outflow_tags_source_key_check check (source_key ~ (
  '^((factory|commission|expense):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
  || '|payroll:[1-9][0-9]{3}-(0[1-9]|1[0-2])'
  || '|payslip:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(cash|transfer)'
  || '|profit-split:[1-9][0-9]{3}-(0[1-9]|1[0-2]):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
));

-- Same view as 20261223_money_outflows.sql plus the last union branch.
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
  union all
  select
    'payslip:' || x.slip_id::text || ':' || x.pay_method,
    'payroll',
    x.pay_method,
    x.amount,
    (x.pay_date + time '12:00') at time zone 'Asia/Vientiane',
    null::uuid,
    'ເງິນເດືອນ ' || x.month_key || ' · ' || x.pr_no
  from public.hr_payroll_expense_v x
  where x.amount > 0
) b
left join public.money_outflow_tags t on t.source_key = b.id
left join public.money_accounts a on a.id = t.account_id;

revoke all on public.money_outflow_v from anon, authenticated;
grant select on public.money_outflow_v to service_role;

commit;
notify pgrst, 'reload schema';
