begin;

-- Requires 20261218_profit_split.sql.
-- Profit split, phases 2 and 3:
--  * transfer details for each fund's monthly share: date, reference, note
--    and a slip, plus the account each fund is transferred to;
--  * a ledger of money moved after the split: spent from a fund ("withdraw"),
--    put in from elsewhere ("deposit"), or moved between two funds. A move is
--    two rows sharing one group_id. Rows are never deleted, only cancelled.
-- A fund's balance = its monthly shares + money in − money out. No fund may go
-- below zero. Slips live in a private bucket the app reaches with the service
-- role; the browser only ever sees short-lived signed URLs.

alter table public.profit_split_funds
  add column if not exists account_label text check (account_label is null or length(account_label) <= 120);

alter table public.profit_split_lines
  add column if not exists transfer_ref text check (transfer_ref is null or length(transfer_ref) <= 120),
  add column if not exists transfer_note text check (transfer_note is null or length(transfer_note) <= 500),
  add column if not exists slip_path text check (slip_path is null or length(slip_path) <= 200);

create table if not exists public.profit_split_movements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  fund_id uuid not null references public.profit_split_funds(id) on delete restrict,
  kind text not null check (kind in ('withdraw', 'deposit', 'move_out', 'move_in')),
  -- Signed: money into the fund is positive, money out is negative.
  amount_lak bigint not null check (amount_lak <> 0 and ((kind in ('deposit', 'move_in')) = (amount_lak > 0))),
  counterpart_fund_id uuid references public.profit_split_funds(id) on delete restrict,
  occurred_on date not null,
  title text not null check (length(trim(title)) between 1 and 200),
  note text check (note is null or length(note) <= 500),
  slip_path text check (slip_path is null or length(slip_path) <= 200),
  created_by_user_id uuid not null references public.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by_user_id uuid references public.users(id) on delete set null,
  cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500)
);
create index if not exists profit_split_movements_fund_idx on public.profit_split_movements (fund_id, occurred_on desc, created_at desc);
create index if not exists profit_split_movements_group_idx on public.profit_split_movements (group_id);

alter table public.profit_split_movements enable row level security;
revoke all on public.profit_split_movements from public, anon, authenticated;
grant all on public.profit_split_movements to service_role;

-- Private: no storage policies, so only the service role can read or write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profit-split-slips', 'profit-split-slips', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false;

create or replace function public.profit_split_fund_balances()
returns table (
  fund_id uuid,
  allocated_lak bigint,
  transferred_lak bigint,
  moved_in_lak bigint,
  moved_out_lak bigint,
  balance_lak bigint
) language sql stable security definer set search_path = '' as $$
  select f.id,
    coalesce(l.allocated, 0)::bigint,
    coalesce(l.transferred, 0)::bigint,
    coalesce(m.moved_in, 0)::bigint,
    coalesce(m.moved_out, 0)::bigint,
    (coalesce(l.allocated, 0) + coalesce(m.moved_in, 0) - coalesce(m.moved_out, 0))::bigint
  from public.profit_split_funds f
  left join (
    select fund_id, sum(amount_lak) as allocated, sum(amount_lak) filter (where transferred_at is not null) as transferred
    from public.profit_split_lines group by fund_id
  ) l on l.fund_id = f.id
  left join (
    select fund_id, sum(amount_lak) filter (where amount_lak > 0) as moved_in, -sum(amount_lak) filter (where amount_lak < 0) as moved_out
    from public.profit_split_movements where cancelled_at is null group by fund_id
  ) m on m.fund_id = f.id;
$$;

create or replace function public.profit_split_assert_no_negative_balance()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profit_split_fund_balances() where balance_lak < 0) then
    raise exception 'balance_negative' using errcode = '22023';
  end if;
end $$;

-- Record money spent from, put into, or moved between funds.
create or replace function public.record_profit_split_movement(
  p_actor_id uuid,
  p_kind text,
  p_fund_id uuid,
  p_target_fund_id uuid,
  p_amount_lak bigint,
  p_occurred_on date,
  p_title text,
  p_note text,
  p_slip_path text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_group uuid := gen_random_uuid();
  v_title text := trim(coalesce(p_title, ''));
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.profit_split_assert_superadmin(p_actor_id);
  if p_kind not in ('withdraw', 'deposit', 'move') then
    raise exception 'invalid_movement' using errcode = '22023';
  end if;
  if p_amount_lak is null or p_amount_lak <= 0 or p_amount_lak > 1000000000000 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if p_occurred_on is null or p_occurred_on > (now() at time zone 'Asia/Vientiane')::date or p_occurred_on < date '2000-01-01' then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profit_split_funds where id = p_fund_id) then
    raise exception 'fund_not_found' using errcode = '22023';
  end if;
  if p_kind = 'move' and (p_target_fund_id is null or p_target_fund_id = p_fund_id
    or not exists (select 1 from public.profit_split_funds where id = p_target_fund_id)) then
    raise exception 'invalid_target_fund' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('profit_split'));
  if p_kind = 'deposit' then
    insert into public.profit_split_movements (group_id, fund_id, kind, amount_lak, occurred_on, title, note, slip_path, created_by_user_id)
    values (v_group, p_fund_id, 'deposit', p_amount_lak, p_occurred_on, v_title, v_note, p_slip_path, p_actor_id);
  elsif p_kind = 'withdraw' then
    insert into public.profit_split_movements (group_id, fund_id, kind, amount_lak, occurred_on, title, note, slip_path, created_by_user_id)
    values (v_group, p_fund_id, 'withdraw', -p_amount_lak, p_occurred_on, v_title, v_note, p_slip_path, p_actor_id);
  else
    insert into public.profit_split_movements (group_id, fund_id, kind, amount_lak, counterpart_fund_id, occurred_on, title, note, slip_path, created_by_user_id)
    values
      (v_group, p_fund_id, 'move_out', -p_amount_lak, p_target_fund_id, p_occurred_on, v_title, v_note, p_slip_path, p_actor_id),
      (v_group, p_target_fund_id, 'move_in', p_amount_lak, p_fund_id, p_occurred_on, v_title, v_note, p_slip_path, p_actor_id);
  end if;
  perform public.profit_split_assert_no_negative_balance();
  return v_group;
end $$;

-- Cancel a recorded movement (both rows of a move).
create or replace function public.cancel_profit_split_movement(p_actor_id uuid, p_group_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.profit_split_assert_superadmin(p_actor_id);
  perform pg_advisory_xact_lock(hashtext('profit_split'));
  update public.profit_split_movements
  set cancelled_at = now(), cancelled_by_user_id = p_actor_id, cancel_reason = nullif(trim(coalesce(p_reason, '')), '')
  where group_id = p_group_id and cancelled_at is null;
  if not found then
    raise exception 'movement_not_found' using errcode = '22023';
  end if;
  perform public.profit_split_assert_no_negative_balance();
end $$;

-- Reopening a month also may not leave a fund below zero.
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
  perform public.profit_split_assert_no_negative_balance();
end $$;

-- As in 20261218, plus each fund's account and a fund with ledger rows
-- counting as in use.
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
    select 1 from public.profit_split_funds d
    where not exists (select 1 from jsonb_array_elements(p_funds) f where (f->>'id')::uuid = d.id)
      and (exists (select 1 from public.profit_split_lines l where l.fund_id = d.id)
        or exists (select 1 from public.profit_split_movements m where m.fund_id = d.id or m.counterpart_fund_id = d.id))
  ) then
    raise exception 'fund_in_use' using errcode = '23503';
  end if;

  update public.profit_split_settings set remainder_fund_id = null where id;
  delete from public.profit_split_funds d
  where not exists (select 1 from jsonb_array_elements(p_funds) f where (f->>'id')::uuid = d.id);

  insert into public.profit_split_funds (id, name, percent, goal_lak, color, sort_order, is_active, account_label, updated_at)
  select (f->>'id')::uuid, trim(f->>'name'), (f->>'percent')::numeric, nullif(f->>'goal_lak', '')::bigint,
    f->>'color', (f->>'sort_order')::integer, (f->>'is_active')::boolean, nullif(trim(coalesce(f->>'account_label', '')), ''), now()
  from jsonb_array_elements(p_funds) f
  on conflict (id) do update set
    name = excluded.name, percent = excluded.percent, goal_lak = excluded.goal_lak, color = excluded.color,
    sort_order = excluded.sort_order, is_active = excluded.is_active, account_label = excluded.account_label, updated_at = now();

  insert into public.profit_split_settings (id, rounding_unit_lak, remainder_fund_id, updated_at, updated_by_user_id)
  values (true, p_rounding_unit_lak, p_remainder_fund_id, now(), p_actor_id)
  on conflict (id) do update set rounding_unit_lak = excluded.rounding_unit_lak,
    remainder_fund_id = excluded.remainder_fund_id, updated_at = now(), updated_by_user_id = excluded.updated_by_user_id;
end $$;

revoke all on function public.profit_split_fund_balances(),
  public.profit_split_assert_no_negative_balance(),
  public.record_profit_split_movement(uuid, text, uuid, uuid, bigint, date, text, text, text),
  public.cancel_profit_split_movement(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.profit_split_fund_balances(),
  public.profit_split_assert_no_negative_balance(),
  public.record_profit_split_movement(uuid, text, uuid, uuid, bigint, date, text, text, text),
  public.cancel_profit_split_movement(uuid, uuid, text)
  to service_role;

notify pgrst, 'reload schema';

commit;
