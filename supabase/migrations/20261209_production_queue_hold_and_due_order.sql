begin;

-- Phase 1 of the production queue redesign:
--   1. A job can be put on hold with a reason. A held job never blocks the jobs
--      behind it, and it returns to its original place when resumed.
--   2. Each worker's queue runs in this order: jobs past their production send
--      date first, then urgent jobs, then the earliest send date, then queue number.

alter table public.factory_production_queue_entries
  add column if not exists on_hold_at timestamptz,
  add column if not exists on_hold_reason text,
  add column if not exists on_hold_by_user_id uuid references public.users(id) on delete set null;

-- The send date set on the deposit order; the queue date copied at enqueue is the fallback.
create or replace function public.factory_production_queue_due_date(p_deposit_order_id uuid, p_queue_date date)
returns date language sql stable security definer set search_path = public as $$
  select coalesce((select production_sent_date from public.factory_deposit_orders where id = p_deposit_order_id), p_queue_date, 'infinity'::date);
$$;

-- 0 = past its send date (Laos business day), 1 = urgent, 2 = normal.
create or replace function public.factory_production_queue_priority_group(p_deposit_order_id uuid, p_queue_date date)
returns integer language sql stable security definer set search_path = public as $$
  select case
    when public.factory_production_queue_due_date(p_deposit_order_id, p_queue_date) < (now() at time zone 'Asia/Vientiane')::date then 0
    when public.factory_production_queue_priority_rank(p_deposit_order_id) = 0 then 1
    else 2 end;
$$;

-- Held jobs are neither active nor ready, so they free the worker and never block the queue.
create or replace function public.production_queue_active_worker(q public.factory_production_queue_entries)
returns uuid language sql immutable set search_path = public as $$
  select case when q.on_hold_at is not null then null
    when q.status = 'in_production' and q.pattern_completed_at is null then q.pattern_user_id
    when q.status = 'in_production' and q.print_started_at is not null then q.print_user_id else null end;
$$;
create or replace function public.production_queue_ready_worker(q public.factory_production_queue_entries)
returns uuid language sql immutable set search_path = public as $$
  select case when q.on_hold_at is not null then null
    when q.status = 'queued' then q.pattern_user_id
    when q.status = 'in_production' and q.pattern_completed_at is not null and q.print_started_at is null then q.print_user_id else null end;
$$;

create or replace function public.assert_production_task_startable(q public.factory_production_queue_entries,p_worker uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_worker is null then raise exception 'queue_unassigned'; end if;
  if q.on_hold_at is not null then raise exception 'queue_on_hold'; end if;
  if public.production_queue_worker_busy(p_worker,q.id) then raise exception 'production_already_in_progress'; end if;
  if exists(select 1 from public.factory_production_queue_entries earlier
    where earlier.id <> q.id and public.production_queue_ready_worker(earlier) = p_worker
      and public.is_current_factory_production_deposit(earlier.factory_deposit_order_id)
      and (public.factory_production_queue_priority_group(earlier.factory_deposit_order_id,earlier.queue_date),
           public.factory_production_queue_due_date(earlier.factory_deposit_order_id,earlier.queue_date),earlier.queue_sequence)
        < (public.factory_production_queue_priority_group(q.factory_deposit_order_id,q.queue_date),
           public.factory_production_queue_due_date(q.factory_deposit_order_id,q.queue_date),q.queue_sequence)) then raise exception 'queue_not_next'; end if;
end;
$$;

create or replace function public.advance_factory_production_task(p_id uuid,p_action text,p_actor_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare q public.factory_production_queue_entries; v_role text; v_worker uuid;
begin
  select role into v_role from public.users where id=p_actor_user_id and is_active=true;
  if v_role is null or v_role not in ('superadmin','production','factory-production','production-team') then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtextextended('factory_production_queue_global_sequence',0));
  select * into q from public.factory_production_queue_entries where id=p_id for update;
  if not found or not public.is_current_factory_production_deposit(q.factory_deposit_order_id) then raise exception 'queue_not_found'; end if;
  v_worker:=case when p_action='complete_pattern' then q.pattern_user_id when p_action='start_print' then q.print_user_id else null end;
  if v_worker is null then raise exception 'invalid_task'; end if;
  if v_role<>'superadmin' and p_actor_user_id<>v_worker then raise exception 'forbidden'; end if;
  if q.status<>'in_production' then raise exception 'invalid_transition'; end if;
  if q.on_hold_at is not null then raise exception 'queue_on_hold'; end if;
  if p_action='complete_pattern' then
    if q.pattern_completed_at is not null then return; end if;
    update public.factory_production_queue_entries set pattern_completed_at=clock_timestamp(),pattern_completed_by_user_id=p_actor_user_id,
      last_status_updated_by_user_id=p_actor_user_id,updated_by_user_id=p_actor_user_id,updated_at=clock_timestamp() where id=p_id;
  else
    if q.pattern_completed_at is null then raise exception 'pattern_not_completed'; end if;
    if q.print_started_at is not null then return; end if;
    perform public.assert_production_task_startable(q,v_worker);
    update public.factory_production_queue_entries set print_started_at=clock_timestamp(),print_started_by_user_id=p_actor_user_id,
      last_status_updated_by_user_id=p_actor_user_id,updated_by_user_id=p_actor_user_id,updated_at=clock_timestamp() where id=p_id;
  end if;
end;
$$;

create or replace function public.update_factory_production_queue_statuses(p_ids uuid[],p_target_status text,p_actor_user_id uuid)
returns integer language plpgsql security definer set search_path=public as $$
declare q public.factory_production_queue_entries; v_role text; v_from integer; v_to integer; v_count integer; v_worker uuid;
begin
  select role into v_role from public.users where id=p_actor_user_id and is_active=true;
  if v_role is null or v_role not in ('superadmin','production','factory-production','production-team') then raise exception 'forbidden'; end if;
  v_to:=array_position(array['queued','in_production','awaiting_factory','sent_to_factory'],p_target_status);
  if v_to is null then raise exception 'invalid_target_status'; end if;
  select count(distinct id) into v_count from unnest(p_ids) id;
  if v_count=0 then raise exception 'missing_queue_ids'; end if;
  perform pg_advisory_xact_lock(hashtextextended('factory_production_queue_global_sequence',0));
  perform 1 from public.factory_production_queue_entries where id=any(p_ids) order by id for update;
  if (select count(*) from public.factory_production_queue_entries where id=any(p_ids))<>v_count then raise exception 'queue_not_found'; end if;
  for q in select * from public.factory_production_queue_entries where id=any(p_ids)
    order by public.factory_production_queue_priority_group(factory_deposit_order_id,queue_date),
      public.factory_production_queue_due_date(factory_deposit_order_id,queue_date),queue_sequence loop
    if not public.is_current_factory_production_deposit(q.factory_deposit_order_id) then raise exception 'deposit_order_not_ready_for_queue'; end if;
    v_worker:=case when q.status='queued' then q.pattern_user_id when q.status='in_production' then
      case when q.pattern_completed_at is null then q.pattern_user_id else q.print_user_id end else q.dispatch_user_id end;
    if v_role<>'superadmin' and v_worker is distinct from p_actor_user_id then raise exception 'forbidden'; end if;
    if v_worker is null then raise exception 'queue_unassigned'; end if;
    v_from:=array_position(array['queued','in_production','awaiting_factory','sent_to_factory'],q.status);
    if v_from=v_to then continue; end if;
    if q.on_hold_at is not null then raise exception 'queue_on_hold'; end if;
    if v_to<>v_from+1 and not(v_role='superadmin' and v_to=v_from-1) then raise exception 'invalid_transition'; end if;
    if q.status='queued' and p_target_status='in_production' then perform public.assert_production_task_startable(q,q.pattern_user_id); end if;
    if p_target_status='awaiting_factory' and v_from<v_to and (q.pattern_completed_at is null or q.print_started_at is null) then raise exception 'pattern_not_completed'; end if;
    if q.status='awaiting_factory' and p_target_status='in_production' and public.production_queue_worker_busy(q.print_user_id,q.id) then raise exception 'production_already_in_progress'; end if;
    update public.factory_production_queue_entries set status=p_target_status,
      production_started_at=case when v_to>=2 then coalesce(production_started_at,clock_timestamp()) else null end,
      production_started_by_user_id=case when v_to>=2 then coalesce(production_started_by_user_id,p_actor_user_id) else null end,
      pattern_completed_at=case when v_to>=2 then pattern_completed_at else null end,
      pattern_completed_by_user_id=case when v_to>=2 then pattern_completed_by_user_id else null end,
      print_started_at=case when v_to>=2 then print_started_at else null end,
      print_started_by_user_id=case when v_to>=2 then print_started_by_user_id else null end,
      production_completed_at=case when v_to>=3 then coalesce(production_completed_at,clock_timestamp()) else null end,
      production_completed_by_user_id=case when v_to>=3 then coalesce(production_completed_by_user_id,p_actor_user_id) else null end,
      sent_to_factory_at=case when v_to=4 then coalesce(sent_to_factory_at,clock_timestamp()) else null end,
      sent_to_factory_by_user_id=case when v_to=4 then coalesce(sent_to_factory_by_user_id,p_actor_user_id) else null end,
      last_status_updated_by_user_id=p_actor_user_id,updated_by_user_id=p_actor_user_id,updated_at=clock_timestamp() where id=q.id;
  end loop;
  return v_count;
end;
$$;

-- Hold or resume one job. The worker of the job's current step or a superadmin may do it.
create or replace function public.set_factory_production_queue_hold(p_id uuid,p_hold boolean,p_reason text,p_actor_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare q public.factory_production_queue_entries; v_role text; v_worker uuid; v_reason text := nullif(btrim(coalesce(p_reason,'')),''); v_active uuid;
begin
  select role into v_role from public.users where id=p_actor_user_id and is_active=true;
  if v_role is null or v_role not in ('superadmin','production','factory-production','production-team') then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtextextended('factory_production_queue_global_sequence',0));
  select * into q from public.factory_production_queue_entries where id=p_id for update;
  if not found or not public.is_current_factory_production_deposit(q.factory_deposit_order_id) then raise exception 'queue_not_found'; end if;
  if q.status not in ('queued','in_production','awaiting_factory') then raise exception 'invalid_transition'; end if;
  v_worker:=case when q.status='queued' then q.pattern_user_id when q.status='in_production' then
    case when q.pattern_completed_at is null then q.pattern_user_id else q.print_user_id end else q.dispatch_user_id end;
  if v_role<>'superadmin' and v_worker is distinct from p_actor_user_id then raise exception 'forbidden'; end if;
  if p_hold then
    if v_reason is null or char_length(v_reason) > 200 then raise exception 'invalid_hold_reason'; end if;
    update public.factory_production_queue_entries set on_hold_at=clock_timestamp(),on_hold_reason=v_reason,on_hold_by_user_id=p_actor_user_id,
      updated_by_user_id=p_actor_user_id,updated_at=clock_timestamp() where id=p_id;
  else
    if q.on_hold_at is null then return; end if;
    -- A job held mid-step becomes active again, so its worker must be free.
    v_active:=case when q.status='in_production' and q.pattern_completed_at is null then q.pattern_user_id
      when q.status='in_production' and q.print_started_at is not null then q.print_user_id else null end;
    if v_active is not null and public.production_queue_worker_busy(v_active,q.id) then raise exception 'production_already_in_progress'; end if;
    update public.factory_production_queue_entries set on_hold_at=null,on_hold_reason=null,on_hold_by_user_id=null,
      updated_by_user_id=p_actor_user_id,updated_at=clock_timestamp() where id=p_id;
  end if;
end;
$$;

revoke all on function public.factory_production_queue_due_date(uuid,date),public.factory_production_queue_priority_group(uuid,date),
  public.set_factory_production_queue_hold(uuid,boolean,text,uuid) from public,anon,authenticated;
grant execute on function public.set_factory_production_queue_hold(uuid,boolean,text,uuid) to service_role;

notify pgrst, 'reload schema';

commit;
