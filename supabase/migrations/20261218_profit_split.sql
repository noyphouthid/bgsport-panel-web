begin;

-- Profit split ("ແບ່ງກຳໄລ"). Each month's net profit is divided into funds by
-- percentage, and each fund's share is ticked off once it has been transferred.
-- Superadmin only: everything goes through /api/profit-split with the service
-- role; no direct client access.
--
-- Months are split in order. A month's loss is carried into the next month
-- ("carry") or ignored ("skip"); either way the loss of earlier months still
-- carries on. Percentages and fund names are copied onto each month's lines,
-- so changing the funds later never changes a month already split.

create table if not exists public.profit_split_funds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  percent numeric(5,2) not null check (percent >= 0 and percent <= 100),
  goal_lak bigint check (goal_lak is null or goal_lak > 0),
  color text not null default 'indigo' check (color in ('indigo', 'amber', 'sky', 'rose', 'violet', 'orange', 'slate')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profit_split_settings (
  id boolean primary key default true check (id),
  rounding_unit_lak integer not null default 1000 check (rounding_unit_lak in (1, 100, 1000, 10000)),
  -- Receives what rounding leaves over; null or inactive means the largest fund.
  remainder_fund_id uuid references public.profit_split_funds(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by_user_id uuid references public.users(id) on delete set null
);

create table if not exists public.profit_split_months (
  month_key text primary key check (month_key ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
  net_profit_lak bigint not null,
  source text not null check (source in ('auto', 'manual')),
  manual_reason text check (manual_reason is null or length(manual_reason) <= 500),
  -- What the net profit was made of when the month was split (auto source).
  breakdown jsonb not null default '{}'::jsonb check (jsonb_typeof(breakdown) = 'object'),
  carried_in_lak bigint not null default 0 check (carried_in_lak >= 0),
  allocatable_lak bigint not null check (allocatable_lak >= 0),
  carried_out_lak bigint not null check (carried_out_lak >= 0),
  outcome text not null check (outcome in ('allocated', 'carry', 'skip')),
  note text check (note is null or length(note) <= 500),
  created_by_user_id uuid not null references public.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (source = 'auto' or length(trim(coalesce(manual_reason, ''))) > 0)
);

create table if not exists public.profit_split_lines (
  month_key text not null references public.profit_split_months(month_key) on delete cascade,
  fund_id uuid not null references public.profit_split_funds(id) on delete restrict,
  fund_name text not null,
  percent numeric(5,2) not null,
  amount_lak bigint not null check (amount_lak >= 0),
  transferred_at timestamptz,
  transferred_by_user_id uuid references public.users(id) on delete set null,
  primary key (month_key, fund_id)
);
create index if not exists profit_split_lines_fund_idx on public.profit_split_lines (fund_id);

alter table public.profit_split_funds enable row level security;
alter table public.profit_split_settings enable row level security;
alter table public.profit_split_months enable row level security;
alter table public.profit_split_lines enable row level security;
revoke all on public.profit_split_funds, public.profit_split_settings, public.profit_split_months, public.profit_split_lines
  from public, anon, authenticated;
grant all on public.profit_split_funds, public.profit_split_settings, public.profit_split_months, public.profit_split_lines
  to service_role;

-- The four funds of the owner's original spreadsheet.
do $$
declare v_family uuid;
begin
  if not exists (select 1 from public.profit_split_funds) then
    insert into public.profit_split_funds (name, percent, goal_lak, color, sort_order) values
      ('ກອງທຶນໂຮງງານ', 30, 400000000, 'indigo', 1),
      ('ເງິນສຳຮອງສຸກເສີນ', 10, null, 'amber', 2),
      ('ເງິນເດືອນຄອບຄົວ', 50, null, 'sky', 3),
      ('ເງິນຄວາມສຸກ', 10, null, 'rose', 4);
    select id into v_family from public.profit_split_funds where name = 'ເງິນເດືອນຄອບຄົວ';
  end if;
  insert into public.profit_split_settings (id, remainder_fund_id) values (true, v_family) on conflict (id) do nothing;
end $$;

create or replace function public.profit_split_assert_superadmin(p_actor_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.users where id = p_actor_id and is_active and role = 'superadmin') then
    raise exception 'profit_split_forbidden' using errcode = '42501';
  end if;
end $$;

-- Split one month. The month must be the one after the latest split month
-- (any past or current month for the very first one). Lines are computed by
-- the app; this checks they cover every active fund at its current percent
-- and add up to what the month leaves after the carried loss.
create or replace function public.save_profit_split_month(
  p_actor_id uuid,
  p_month_key text,
  p_net_profit_lak bigint,
  p_source text,
  p_manual_reason text,
  p_breakdown jsonb,
  p_deficit_choice text,
  p_note text,
  p_lines jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_latest record;
  v_carried_in bigint := 0;
  v_after bigint;
  v_allocatable bigint;
  v_carried_out bigint;
  v_outcome text;
  v_line_count integer;
  v_line_sum numeric;
  v_matched integer;
  v_active integer;
begin
  perform public.profit_split_assert_superadmin(p_actor_id);
  if p_month_key is null or p_month_key !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_month' using errcode = '22023';
  end if;
  if p_month_key > to_char(now() at time zone 'Asia/Vientiane', 'YYYY-MM') then
    raise exception 'month_in_future' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('profit_split'));
  if exists (select 1 from public.profit_split_months where month_key = p_month_key) then
    raise exception 'month_exists' using errcode = '23505';
  end if;
  select month_key, carried_out_lak into v_latest
  from public.profit_split_months order by month_key desc limit 1;
  if v_latest.month_key is not null then
    if p_month_key <> to_char(to_date(v_latest.month_key || '-01', 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM') then
      raise exception 'month_out_of_order' using errcode = '22023';
    end if;
    v_carried_in := v_latest.carried_out_lak;
  end if;

  v_after := p_net_profit_lak - v_carried_in;
  if v_after >= 0 then
    v_allocatable := v_after; v_carried_out := 0; v_outcome := 'allocated';
  elsif p_net_profit_lak >= 0 then
    v_allocatable := 0; v_carried_out := -v_after; v_outcome := 'allocated';
  elsif p_deficit_choice = 'carry' then
    v_allocatable := 0; v_carried_out := -v_after; v_outcome := 'carry';
  elsif p_deficit_choice = 'skip' then
    v_allocatable := 0; v_carried_out := v_carried_in; v_outcome := 'skip';
  else
    raise exception 'deficit_choice_required' using errcode = '22023';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'lines_mismatch' using errcode = '22023';
  end if;
  select count(*), coalesce(sum((l->>'amount_lak')::numeric), 0) into v_line_count, v_line_sum
  from jsonb_array_elements(p_lines) l;
  if v_allocatable = 0 then
    if v_line_count <> 0 then raise exception 'lines_mismatch' using errcode = '22023'; end if;
  else
    select count(*) into v_active from public.profit_split_funds where is_active;
    select count(distinct f.id) into v_matched
    from jsonb_array_elements(p_lines) l
    join public.profit_split_funds f on f.id = (l->>'fund_id')::uuid
    where f.is_active and f.percent = (l->>'percent')::numeric and (l->>'amount_lak')::numeric >= 0;
    if v_line_sum <> v_allocatable or v_line_count <> v_active or v_matched <> v_active then
      raise exception 'lines_mismatch' using errcode = '22023';
    end if;
  end if;

  insert into public.profit_split_months (
    month_key, net_profit_lak, source, manual_reason, breakdown, carried_in_lak,
    allocatable_lak, carried_out_lak, outcome, note, created_by_user_id
  ) values (
    p_month_key, p_net_profit_lak, p_source,
    case when p_source = 'manual' then nullif(trim(coalesce(p_manual_reason, '')), '') end,
    coalesce(p_breakdown, '{}'::jsonb), v_carried_in, v_allocatable, v_carried_out, v_outcome,
    nullif(trim(coalesce(p_note, '')), ''), p_actor_id
  );

  insert into public.profit_split_lines (month_key, fund_id, fund_name, percent, amount_lak)
  select p_month_key, f.id, f.name, f.percent, (l->>'amount_lak')::bigint
  from jsonb_array_elements(p_lines) l
  join public.profit_split_funds f on f.id = (l->>'fund_id')::uuid;
end $$;

-- Undo the latest split month, as long as none of its shares was transferred.
create or replace function public.reopen_profit_split_month(p_actor_id uuid, p_month_key text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.profit_split_assert_superadmin(p_actor_id);
  perform pg_advisory_xact_lock(hashtext('profit_split'));
  if not exists (select 1 from public.profit_split_months where month_key = p_month_key) then
    raise exception 'month_not_found' using errcode = '22023';
  end if;
  if exists (select 1 from public.profit_split_months where month_key > p_month_key) then
    raise exception 'not_latest_month' using errcode = '22023';
  end if;
  if exists (select 1 from public.profit_split_lines where month_key = p_month_key and transferred_at is not null) then
    raise exception 'month_transferred' using errcode = '22023';
  end if;
  delete from public.profit_split_months where month_key = p_month_key;
end $$;

-- Replace the fund list and settings at once. Funds left out are deleted,
-- which only works for funds that were never split into.
create or replace function public.save_profit_split_funds(
  p_actor_id uuid,
  p_funds jsonb,
  p_rounding_unit_lak integer,
  p_remainder_fund_id uuid
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_count integer;
  v_names integer;
  v_ids integer;
begin
  perform public.profit_split_assert_superadmin(p_actor_id);
  if p_funds is null or jsonb_typeof(p_funds) <> 'array' then
    raise exception 'invalid_funds' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('profit_split'));

  select count(*), count(distinct lower(trim(f->>'name'))), count(distinct f->>'id'),
    coalesce(sum((f->>'percent')::numeric) filter (where (f->>'is_active')::boolean), 0)
  into v_count, v_names, v_ids, v_total
  from jsonb_array_elements(p_funds) f;
  if v_count = 0 or v_names <> v_count or v_ids <> v_count or v_total <> 100 then
    raise exception 'invalid_funds' using errcode = '22023';
  end if;
  if p_remainder_fund_id is not null and not exists (
    select 1 from jsonb_array_elements(p_funds) f
    where (f->>'id')::uuid = p_remainder_fund_id and (f->>'is_active')::boolean
  ) then
    raise exception 'invalid_funds' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.profit_split_lines l
    where not exists (select 1 from jsonb_array_elements(p_funds) f where (f->>'id')::uuid = l.fund_id)
  ) then
    raise exception 'fund_in_use' using errcode = '23503';
  end if;

  update public.profit_split_settings set remainder_fund_id = null where id;
  delete from public.profit_split_funds d
  where not exists (select 1 from jsonb_array_elements(p_funds) f where (f->>'id')::uuid = d.id);

  insert into public.profit_split_funds (id, name, percent, goal_lak, color, sort_order, is_active, updated_at)
  select (f->>'id')::uuid, trim(f->>'name'), (f->>'percent')::numeric, nullif(f->>'goal_lak', '')::bigint,
    f->>'color', (f->>'sort_order')::integer, (f->>'is_active')::boolean, now()
  from jsonb_array_elements(p_funds) f
  on conflict (id) do update set
    name = excluded.name, percent = excluded.percent, goal_lak = excluded.goal_lak, color = excluded.color,
    sort_order = excluded.sort_order, is_active = excluded.is_active, updated_at = now();

  insert into public.profit_split_settings (id, rounding_unit_lak, remainder_fund_id, updated_at, updated_by_user_id)
  values (true, p_rounding_unit_lak, p_remainder_fund_id, now(), p_actor_id)
  on conflict (id) do update set rounding_unit_lak = excluded.rounding_unit_lak,
    remainder_fund_id = excluded.remainder_fund_id, updated_at = now(), updated_by_user_id = excluded.updated_by_user_id;
end $$;

revoke all on function public.profit_split_assert_superadmin(uuid),
  public.save_profit_split_month(uuid, text, bigint, text, text, jsonb, text, text, jsonb),
  public.reopen_profit_split_month(uuid, text),
  public.save_profit_split_funds(uuid, jsonb, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.profit_split_assert_superadmin(uuid),
  public.save_profit_split_month(uuid, text, bigint, text, text, jsonb, text, text, jsonb),
  public.reopen_profit_split_month(uuid, text),
  public.save_profit_split_funds(uuid, jsonb, integer, uuid)
  to service_role;

notify pgrst, 'reload schema';

commit;
