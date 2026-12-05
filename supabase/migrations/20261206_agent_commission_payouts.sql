begin;

-- Requires 20261109_add_sales_agents.sql and 20260627_create_transport_deposit_receipts.sql.
-- Agent commission payouts ("ຕັດຍອດ"). An order's commission becomes payable once
-- its transport note was scanned at /shipments/deposits/scan. Payable orders that
-- were not settled yet carry over across months until the agent's total reaches
-- the minimum payout, then superadmin or accountant settles all of them at once.
-- Everything goes through the API with the service role; no direct client access.

create table if not exists public.agent_commission_settings (
  id boolean primary key default true check (id),
  min_payout_lak bigint not null default 100000 check (min_payout_lak >= 0),
  updated_at timestamptz not null default now(),
  updated_by_user_id uuid references public.users(id) on delete set null
);
insert into public.agent_commission_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.agent_commission_payouts (
  id uuid primary key default gen_random_uuid(),
  agent_user_id uuid not null references public.users(id) on delete restrict,
  amount_lak bigint not null check (amount_lak > 0),
  order_count integer not null check (order_count > 0),
  paid_shirts integer not null check (paid_shirts >= 0),
  min_payout_lak bigint not null check (min_payout_lak >= 0),
  note text check (note is null or length(note) <= 500),
  created_by_user_id uuid not null references public.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists agent_commission_payouts_agent_idx
  on public.agent_commission_payouts (agent_user_id, created_at desc);

-- The primary key on order_id means an order can be settled only once.
-- Amounts are a snapshot: later edits to the order do not change a payout.
create table if not exists public.agent_commission_payout_items (
  order_id uuid primary key references public.orders(id) on delete restrict,
  payout_id uuid not null references public.agent_commission_payouts(id) on delete restrict,
  paid_shirts integer not null check (paid_shirts >= 0),
  commission_rate_lak integer not null check (commission_rate_lak >= 0),
  commission_lak bigint not null check (commission_lak >= 0)
);
create index if not exists agent_commission_payout_items_payout_idx
  on public.agent_commission_payout_items (payout_id);

alter table public.agent_commission_settings enable row level security;
alter table public.agent_commission_payouts enable row level security;
alter table public.agent_commission_payout_items enable row level security;
revoke all on public.agent_commission_settings, public.agent_commission_payouts, public.agent_commission_payout_items
  from public, anon, authenticated;
grant all on public.agent_commission_settings, public.agent_commission_payouts, public.agent_commission_payout_items
  to service_role;

-- Same test the COD page uses: the parcel was scanned as handed to the carrier.
create or replace function public.agent_commission_order_deposited(p_order_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.transport_notes t
    where t.order_id = p_order_id
      and (t.transport_deposited_at is not null or t.transport_deposit_receipt_id is not null)
  );
$$;

-- Unsettled commission per agent: ready (deposit scanned) and waiting (not yet scanned).
create or replace function public.agent_commission_balances(p_agent_id uuid default null)
returns table (
  agent_user_id uuid,
  ready_lak bigint, ready_orders integer, ready_shirts integer,
  waiting_lak bigint, waiting_orders integer
) language sql stable security definer set search_path = '' as $$
  with open_orders as (
    select o.agent_user_id,
      (greatest(coalesce(o.short_qty, 0), 0) + greatest(coalesce(o.long_qty, 0), 0))::integer as shirts,
      greatest(coalesce(o.agent_commission_rate_lak, 0), 0) as rate,
      public.agent_commission_order_deposited(o.id) as deposited
    from public.orders o
    where o.agent_user_id is not null
      and (p_agent_id is null or o.agent_user_id = p_agent_id)
      and not exists (select 1 from public.agent_commission_payout_items i where i.order_id = o.id)
  )
  select agent_user_id,
    coalesce(sum(shirts::bigint * rate) filter (where deposited), 0)::bigint,
    (count(*) filter (where deposited and shirts * rate > 0))::integer,
    coalesce(sum(shirts) filter (where deposited), 0)::integer,
    coalesce(sum(shirts::bigint * rate) filter (where not deposited), 0)::bigint,
    (count(*) filter (where not deposited and shirts * rate > 0))::integer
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
      and public.agent_commission_order_deposited(o.id)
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

revoke all on function public.agent_commission_order_deposited(uuid), public.agent_commission_balances(uuid),
  public.settle_agent_commission(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_commission_order_deposited(uuid), public.agent_commission_balances(uuid),
  public.settle_agent_commission(uuid, uuid, text) to service_role;

commit;
