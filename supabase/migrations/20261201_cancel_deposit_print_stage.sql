begin;

-- Requires 20261122_deposit_print_stage_rpc.sql. Reset only print tracking;
-- deposit approval, order conversion and the production queue stay untouched.
-- Keep deletion private to this RPC so cancellation and its audit are atomic.
create or replace function public.cancel_factory_deposit_print_stage(
  p_deposit_id uuid,
  p_expected_status text,
  p_expected_printed_at timestamptz,
  p_expected_confirmed_at timestamptz
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid;
  v_role text;
  v_creator_id uuid;
  v_agent_id uuid;
  v_print public.factory_deposit_order_print_confirmations%rowtype;
begin
  select u.id, u.role into v_user_id, v_role
    from public.users u
    where u.auth_user_id = auth.uid() and u.is_active
    limit 1;
  if v_user_id is null then
    raise exception 'Print cancellation requires an active user' using errcode = '42501';
  end if;
  if p_expected_status is null or p_expected_status not in ('printed', 'confirmed') then
    raise exception 'Unknown print stage' using errcode = '22023';
  end if;

  -- Same ownership boundary as canViewFactoryDepositOrder in the workspace.
  select d.created_by_user_id, d.agent_user_id into v_creator_id, v_agent_id
    from public.factory_deposit_orders d where d.id = p_deposit_id for share;
  if not found then
    raise exception 'Deposit access denied' using errcode = '42501';
  end if;
  if v_role = 'agent' then
    if v_agent_id is distinct from v_user_id then
      raise exception 'Deposit access denied' using errcode = '42501';
    end if;
  elsif v_role not in ('superadmin', 'admin', 'staff') and v_creator_id is distinct from v_user_id then
    raise exception 'Deposit access denied' using errcode = '42501';
  end if;

  select * into v_print from public.factory_deposit_order_print_confirmations
    where deposit_order_id = p_deposit_id for update;
  if not found then return false; end if;
  -- A stale page must never cancel a new print or another person's confirmation.
  if v_print.status is distinct from p_expected_status
    or v_print.printed_at is distinct from p_expected_printed_at
    or v_print.confirmed_at is distinct from p_expected_confirmed_at then
    raise exception 'Print status changed; reload and try again' using errcode = '40001';
  end if;

  delete from public.factory_deposit_order_print_confirmations where deposit_order_id = p_deposit_id;
  insert into public.factory_deposit_order_history (
    deposit_order_id, action, detail, from_status, to_status, action_by_user_id
  ) values (
    p_deposit_id, 'cancel_print',
    'ສະຖານະການພິມ: ' || case when v_print.status = 'confirmed' then 'ຢືນຢັນພິມສຳເລັດ' else 'ພິມ' end || ' → ຍັງບໍ່ທັນພິມ',
    null, null, v_user_id
  );
  return true;
end $$;

revoke all on function public.cancel_factory_deposit_print_stage(uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.cancel_factory_deposit_print_stage(uuid, text, timestamptz, timestamptz) to authenticated;

commit;
notify pgrst, 'reload schema';
