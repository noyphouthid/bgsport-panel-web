begin;

-- Helpers from any team can be credited for production scans, not only
-- production-role accounts. Only the worker check of record_production_scan changes.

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
  -- Any active employee may be credited: on busy days staff from other teams help
  -- lay production. Sales agents are outside partners, not employees.
  if not exists (select 1 from public.users where id = p_worker_user_id and is_active = true
      and coalesce(role, '') <> 'agent') then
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

revoke all on function public.record_production_scan(text, uuid, text[], uuid) from public, anon, authenticated;
grant execute on function public.record_production_scan(text, uuid, text[], uuid) to service_role;

commit;
