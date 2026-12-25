begin;

-- Requires 20261206_agent_commission_payouts.sql.
-- Agent commission can now be settled ("ຕັດຍອດ") as soon as the order exists,
-- without waiting for production or the transport deposit scan.
-- agent_commission_order_deposited() is kept but no longer used here.

-- Unsettled commission per agent. Every unsettled order is ready; waiting stays
-- in the result (always 0) so the API and older clients keep the same shape.
create or replace function public.agent_commission_balances(p_agent_id uuid default null)
returns table (
  agent_user_id uuid,
  ready_lak bigint, ready_orders integer, ready_shirts integer,
  waiting_lak bigint, waiting_orders integer
) language sql stable security definer set search_path = '' as $$
  with open_orders as (
    select o.agent_user_id,
      (greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0))::integer as shirts,
      greatest(coalesce(o.agent_commission_rate_lak, 0), 0) as rate
    from public.orders o
    where o.agent_user_id is not null
      and (p_agent_id is null or o.agent_user_id = p_agent_id)
      and not exists (select 1 from public.agent_commission_payout_items i where i.order_id = o.id)
  )
  select agent_user_id,
    coalesce(sum(shirts::bigint * rate), 0)::bigint,
    (count(*) filter (where shirts * rate > 0))::integer,
    coalesce(sum(shirts), 0)::integer,
    0::bigint,
    0::integer
  from open_orders
  group by agent_user_id;
$$;

create or replace function public.settle_agent_commission(p_agent_id uuid, p_actor_id uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_min bigint;
  v_ids uuid[];
  v_amount bigint;
  v_count integer;
  v_shirts integer;
  v_payout uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not exists (select 1 from public.users where id = p_actor_id and is_active and role in ('superadmin', 'accountant')) then
    raise exception 'payout_forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.users where id = p_agent_id and role = 'agent') then
    raise exception 'invalid_agent' using errcode = '22023';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'note_too_long' using errcode = '22023';
  end if;

  -- One settlement per agent at a time; the locked orders cannot change meanwhile.
  perform pg_advisory_xact_lock(hashtext('agent_commission_payout'), hashtext(p_agent_id::text));
  select min_payout_lak into v_min from public.agent_commission_settings where id;
  v_min := coalesce(v_min, 0);

  select array_agg(s.id) into v_ids from (
    select o.id from public.orders o
    where o.agent_user_id = p_agent_id
      and not exists (select 1 from public.agent_commission_payout_items i where i.order_id = o.id)
      and (greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0)) * greatest(coalesce(o.agent_commission_rate_lak, 0), 0) > 0
    for update of o
  ) s;
  if v_ids is null then
    raise exception 'nothing_to_settle' using errcode = '22023';
  end if;

  select sum((greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0))::bigint * greatest(coalesce(o.agent_commission_rate_lak, 0), 0)),
    count(*), sum(greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0))
  into v_amount, v_count, v_shirts
  from public.orders o where o.id = any(v_ids);
  if v_amount < v_min then
    raise exception 'below_minimum' using errcode = '22023';
  end if;

  insert into public.agent_commission_payouts (agent_user_id, amount_lak, order_count, paid_shirts, min_payout_lak, note, created_by_user_id)
  values (p_agent_id, v_amount, v_count, v_shirts, v_min, v_note, p_actor_id)
  returning id into v_payout;

  insert into public.agent_commission_payout_items (order_id, payout_id, paid_shirts, commission_rate_lak, commission_lak)
  select o.id, v_payout,
    (greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0))::integer,
    greatest(coalesce(o.agent_commission_rate_lak, 0), 0),
    (greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0))::bigint * greatest(coalesce(o.agent_commission_rate_lak, 0), 0)
  from public.orders o where o.id = any(v_ids);

  return v_payout;
end $$;

revoke all on function public.agent_commission_balances(uuid), public.settle_agent_commission(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.agent_commission_balances(uuid), public.settle_agent_commission(uuid, uuid, text)
  to service_role;

commit;
