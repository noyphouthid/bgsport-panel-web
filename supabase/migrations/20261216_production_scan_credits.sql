begin;

-- Production piece credit recorded by scanning the order-code barcode on a production sheet.
--
-- Each order has two stages: laying the pattern and laying ready for print.
-- Each stage earns half of the order's pieces, so one worker doing both earns
-- all of them and two workers split them 50/50. A stage has one live owner at a
-- time (unique index below); a mistaken scan is voided, never deleted.
--
-- This credit is independent of factory_production_queue_entries: the queue
-- keeps planning work, the scans record who actually did it.

create table if not exists public.production_scan_credits (
  id uuid primary key default gen_random_uuid(),
  scan_batch_id uuid not null,
  factory_deposit_order_id uuid not null references public.factory_deposit_orders(id) on delete cascade,
  order_code text not null,
  stage text not null check (stage in ('pattern', 'print')),
  worker_user_id uuid not null references public.users(id),
  piece_qty numeric(12, 2) not null check (piece_qty >= 0),
  credit_qty numeric(12, 2) not null check (credit_qty >= 0),
  scanned_at timestamptz not null default clock_timestamp(),
  scanned_by_user_id uuid not null references public.users(id),
  voided_at timestamptz,
  voided_by_user_id uuid references public.users(id),
  void_reason text
);

create unique index if not exists production_scan_credits_live_stage_idx
  on public.production_scan_credits (factory_deposit_order_id, stage) where voided_at is null;
create index if not exists production_scan_credits_scanned_at_idx on public.production_scan_credits (scanned_at);
create index if not exists production_scan_credits_worker_idx on public.production_scan_credits (worker_user_id, scanned_at);
create index if not exists production_scan_credits_batch_idx on public.production_scan_credits (scan_batch_id);

-- Read and written only through the server API (service role).
alter table public.production_scan_credits enable row level security;
revoke all on public.production_scan_credits from anon, authenticated;

-- Records the scan for every requested stage that has no owner yet.
-- Stages already owned by the same worker are reported as duplicates, stages
-- owned by someone else as conflicts; neither changes anything.
create or replace function public.record_production_scan(
  p_order_code text,
  p_worker_user_id uuid,
  p_stages text[],
  p_actor_user_id uuid
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(btrim(coalesce(p_order_code, '')));
  v_deposit public.factory_deposit_orders;
  v_match_count integer;
  v_piece_qty numeric;
  v_batch uuid := gen_random_uuid();
  v_stage text;
  v_owner public.production_scan_credits;
  v_recorded text[] := '{}';
  v_duplicates text[] := '{}';
  v_conflicts jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.users where id = p_actor_user_id and is_active = true) then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from public.users where id = p_worker_user_id and is_active = true
      and role in ('production', 'factory-production', 'production-team')) then
    raise exception 'invalid_worker';
  end if;
  if v_code = '' then raise exception 'order_not_found'; end if;
  if coalesce(cardinality(p_stages), 0) = 0
    or exists (select 1 from unnest(p_stages) s where s not in ('pattern', 'print')) then
    raise exception 'invalid_stage';
  end if;

  select count(*) into v_match_count from public.factory_deposit_orders
  where upper(btrim(order_code)) = v_code and status in ('submitted', 'approved', 'converted');
  if v_match_count = 0 then
    if exists (select 1 from public.factory_deposit_orders where upper(btrim(order_code)) = v_code and status = 'cancelled') then
      raise exception 'order_cancelled';
    end if;
    if exists (select 1 from public.factory_deposit_orders where upper(btrim(order_code)) = v_code) then
      raise exception 'order_not_submitted';
    end if;
    raise exception 'order_not_found';
  end if;
  if v_match_count > 1 then raise exception 'order_ambiguous'; end if;

  -- Locking the order serialises scans of the same sheet.
  select * into v_deposit from public.factory_deposit_orders
  where upper(btrim(order_code)) = v_code and status in ('submitted', 'approved', 'converted')
  for update;
  v_piece_qty := public.factory_production_piece_qty(v_deposit);

  foreach v_stage in array (select array_agg(distinct s order by s) from unnest(p_stages) s) loop
    select * into v_owner from public.production_scan_credits
    where factory_deposit_order_id = v_deposit.id and stage = v_stage and voided_at is null;
    if not found then
      insert into public.production_scan_credits (
        scan_batch_id, factory_deposit_order_id, order_code, stage, worker_user_id,
        piece_qty, credit_qty, scanned_by_user_id
      ) values (
        v_batch, v_deposit.id, btrim(v_deposit.order_code), v_stage, p_worker_user_id,
        v_piece_qty, round(v_piece_qty * 0.5, 2), p_actor_user_id
      );
      v_recorded := v_recorded || v_stage;
    elsif v_owner.worker_user_id = p_worker_user_id then
      v_duplicates := v_duplicates || v_stage;
    else
      v_conflicts := v_conflicts || jsonb_build_object(
        'stage', v_stage,
        'workerName', (select full_name from public.users where id = v_owner.worker_user_id)
      );
    end if;
  end loop;

  return jsonb_build_object(
    'batchId', case when cardinality(v_recorded) > 0 then v_batch end,
    'recorded', to_jsonb(v_recorded),
    'duplicates', to_jsonb(v_duplicates),
    'conflicts', v_conflicts,
    'order', jsonb_build_object(
      'id', v_deposit.id,
      'code', btrim(v_deposit.order_code),
      'teamName', coalesce(nullif(btrim(v_deposit.team_name), ''), v_deposit.customer_name),
      'pieceQty', v_piece_qty
    ),
    'owners', coalesce((
      select jsonb_agg(jsonb_build_object(
        'stage', c.stage, 'workerId', c.worker_user_id, 'workerName', u.full_name, 'creditQty', c.credit_qty
      ) order by c.stage)
      from public.production_scan_credits c join public.users u on u.id = c.worker_user_id
      where c.factory_deposit_order_id = v_deposit.id and c.voided_at is null
    ), '[]'::jsonb)
  );
end;
$$;

-- Voids every live credit of one scan. The person who scanned may undo within
-- 5 minutes; superadmin and manager may void at any time.
create or replace function public.void_production_scan(
  p_scan_batch_id uuid,
  p_actor_user_id uuid,
  p_reason text
)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_count integer;
begin
  select role into v_role from public.users where id = p_actor_user_id and is_active = true;
  if v_role is null then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.production_scan_credits where scan_batch_id = p_scan_batch_id and voided_at is null) then
    raise exception 'scan_not_found';
  end if;
  if v_role not in ('superadmin', 'manager') and exists (
    select 1 from public.production_scan_credits
    where scan_batch_id = p_scan_batch_id and voided_at is null
      and (scanned_by_user_id <> p_actor_user_id or scanned_at < clock_timestamp() - interval '5 minutes')
  ) then
    raise exception 'void_window_closed';
  end if;

  update public.production_scan_credits set
    voided_at = clock_timestamp(),
    voided_by_user_id = p_actor_user_id,
    void_reason = nullif(left(btrim(coalesce(p_reason, '')), 200), '')
  where scan_batch_id = p_scan_batch_id and voided_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.record_production_scan(text, uuid, text[], uuid) from public, anon, authenticated;
revoke all on function public.void_production_scan(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.record_production_scan(text, uuid, text[], uuid) to service_role;
grant execute on function public.void_production_scan(uuid, uuid, text) to service_role;

commit;
