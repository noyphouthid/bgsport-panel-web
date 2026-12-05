begin;

-- Requires 20261206_agent_commission_payouts.sql.
-- Editable commission per paid shirt: a default for every agent plus an optional
-- rate for individual agents. A new order takes its agent's rate. Changing a rate
-- also re-prices that agent's orders that were not settled yet; settled orders
-- keep the amount recorded in agent_commission_payout_items.

alter table public.agent_commission_settings
  add column if not exists default_rate_lak integer not null default 2500 check (default_rate_lak between 0 and 100000000);

create table if not exists public.agent_commission_rates (
  agent_user_id uuid primary key references public.users(id) on delete cascade,
  rate_lak integer not null check (rate_lak between 0 and 100000000),
  updated_at timestamptz not null default now(),
  updated_by_user_id uuid references public.users(id) on delete set null
);
alter table public.agent_commission_rates enable row level security;
revoke all on public.agent_commission_rates from public, anon, authenticated;
grant all on public.agent_commission_rates to service_role;

create or replace function public.agent_commission_rate_for(p_agent_id uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.rate_lak from public.agent_commission_rates r where r.agent_user_id = p_agent_id),
    (select s.default_rate_lak from public.agent_commission_settings s where s.id),
    2500
  );
$$;

-- Runs after zz_sales_agent_owner (trigger names fire in order), which fixes the
-- rate at 2500 on insert and freezes it on update. A new agent order gets the
-- agent's rate; an update may change it only inside apply_agent_commission_rates.
create or replace function public.set_agent_commission_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.agent_user_id is null then return new; end if;
  if tg_op = 'INSERT' then
    new.agent_commission_rate_lak := public.agent_commission_rate_for(new.agent_user_id);
  elsif coalesce(current_setting('bgsport.agent_commission_rate_sync', true), '') = 'on'
    and not exists (select 1 from public.agent_commission_payout_items i where i.order_id = new.id) then
    new.agent_commission_rate_lak := public.agent_commission_rate_for(new.agent_user_id);
  end if;
  return new;
end $$;
revoke all on function public.set_agent_commission_rate() from public, anon, authenticated;
drop trigger if exists zzz_agent_commission_rate on public.orders;
create trigger zzz_agent_commission_rate before insert or update on public.orders
  for each row execute function public.set_agent_commission_rate();

-- Re-price unsettled orders of one agent (or of every agent when null).
create or replace function public.apply_agent_commission_rates(p_agent_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  -- Transaction-local; lets set_agent_commission_rate change the frozen rate.
  perform set_config('bgsport.agent_commission_rate_sync', 'on', true);
  update public.orders o set agent_commission_rate_lak = public.agent_commission_rate_for(o.agent_user_id)
  where o.agent_user_id is not null
    and (p_agent_id is null or o.agent_user_id = p_agent_id)
    and o.agent_commission_rate_lak is distinct from public.agent_commission_rate_for(o.agent_user_id)
    and not exists (select 1 from public.agent_commission_payout_items i where i.order_id = o.id);
  get diagnostics v_count = row_count;
  perform set_config('bgsport.agent_commission_rate_sync', 'off', true);
  return v_count;
end $$;

-- Set the default rate (p_agent_id null), an agent's own rate, or clear an
-- agent's own rate (p_rate_lak null) so it follows the default again.
create or replace function public.set_agent_commission_rate_value(p_agent_id uuid, p_rate_lak integer, p_actor_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.users where id = p_actor_id and is_active and role in ('superadmin', 'accountant')) then
    raise exception 'payout_forbidden' using errcode = '42501';
  end if;
  if p_rate_lak is not null and (p_rate_lak < 0 or p_rate_lak > 100000000) then
    raise exception 'invalid_rate' using errcode = '22023';
  end if;
  if p_agent_id is null then
    if p_rate_lak is null then raise exception 'invalid_rate' using errcode = '22023'; end if;
    update public.agent_commission_settings
      set default_rate_lak = p_rate_lak, updated_at = now(), updated_by_user_id = p_actor_id
      where id;
  else
    if not exists (select 1 from public.users where id = p_agent_id and role = 'agent') then
      raise exception 'invalid_agent' using errcode = '22023';
    end if;
    if p_rate_lak is null then
      delete from public.agent_commission_rates where agent_user_id = p_agent_id;
    else
      insert into public.agent_commission_rates (agent_user_id, rate_lak, updated_by_user_id)
      values (p_agent_id, p_rate_lak, p_actor_id)
      on conflict (agent_user_id) do update
        set rate_lak = excluded.rate_lak, updated_at = now(), updated_by_user_id = excluded.updated_by_user_id;
    end if;
  end if;
  return public.apply_agent_commission_rates(p_agent_id);
end $$;

revoke all on function public.agent_commission_rate_for(uuid), public.apply_agent_commission_rates(uuid),
  public.set_agent_commission_rate_value(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.agent_commission_rate_for(uuid), public.apply_agent_commission_rates(uuid),
  public.set_agent_commission_rate_value(uuid, integer, uuid) to service_role;

commit;
