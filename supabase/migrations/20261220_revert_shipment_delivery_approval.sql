begin;

-- Undoes a superadmin's approval of a shipment delivery request
-- (/shipments/approvals/history). In one transaction it reverses what the
-- approval wrote:
--   shipment_records (+ shipment_payments, payment_transactions by shipment_id)
--   orders.balance / customer_paid_full_at / shipment_status / shipment_completed_at
--   order_qr_labels shipped fields
--   shipment_delivery_requests -> back to 'submitted' in the approval queue
-- COD receipts are left alone: their payments have no shipment_id and have their
-- own cancel flow. Closed orders are refused, because closing recognizes profit.
-- Returns the amount added back to the order balance.
create or replace function public.revert_shipment_delivery_approval(p_request_id uuid, p_reason text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users%rowtype;
  v_request public.shipment_delivery_requests%rowtype;
  v_order public.orders%rowtype;
  v_label public.order_qr_labels%rowtype;
  v_shipment_id uuid;
  v_latest_shipment_id uuid;
  v_rollback numeric := 0;
  v_max_balance numeric;
  v_new_balance numeric;
  v_now timestamptz := now();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_user from public.users where auth_user_id = auth.uid() and is_active limit 1;
  if v_user.id is null or v_user.role <> 'superadmin' then
    raise exception 'delivery_revert_forbidden' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'delivery_revert_reason_required' using errcode = '22023';
  end if;

  select * into v_request from public.shipment_delivery_requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'delivery_request_not_found' using errcode = 'P0002';
  end if;
  if v_request.status <> 'delivered' then
    raise exception 'delivery_request_not_delivered' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = v_request.order_id for update;
  if v_order.id is null then
    raise exception 'delivery_order_not_found' using errcode = 'P0002';
  end if;
  if v_order.status = 'completed' or v_order.closed_at is not null then
    raise exception 'delivery_order_closed' using errcode = '22023';
  end if;

  -- The shipment this approval created. It may already be gone if it was
  -- cancelled through a change request; then only the request is reverted.
  select id into v_shipment_id from public.shipment_records
  where order_id = v_request.order_id and qr_label_id = v_request.qr_label_id
  order by shipped_at desc, created_at desc limit 1 for update;

  if v_shipment_id is not null then
    select id into v_latest_shipment_id from public.shipment_records
    where order_id = v_request.order_id order by shipped_at desc, created_at desc limit 1;
    if v_latest_shipment_id <> v_shipment_id then
      raise exception 'delivery_shipment_not_latest' using errcode = '22023';
    end if;

    select coalesce(sum(amount), 0) into v_rollback from public.shipment_payments where shipment_id = v_shipment_id;

    delete from public.shipment_payments where shipment_id = v_shipment_id;
    delete from public.payment_transactions where shipment_id = v_shipment_id;
    delete from public.shipment_records where id = v_shipment_id;

    -- The balance can never exceed the bill minus the design and production deposits.
    v_max_balance := greatest(0, coalesce(v_order.net_total, 0) - coalesce(v_order.design_deposit, 0) - coalesce(v_order.initial_deposit, 0));
    v_new_balance := least(coalesce(v_order.balance, 0) + v_rollback, v_max_balance);

    update public.orders
    set balance = v_new_balance,
        customer_paid_full_at = case when v_new_balance <= 0 then customer_paid_full_at else null end,
        shipment_status = 'pending',
        shipment_completed_at = null
    where id = v_order.id;

    select * into v_label from public.order_qr_labels where id = v_request.qr_label_id for update;
    if v_label.id is not null then
      update public.order_qr_labels
      set label_status = case when received_at is not null then 'received' else 'created' end,
          shipped_at = null,
          shipped_by = null,
          last_scanned_at = v_now,
          updated_at = v_now
      where id = v_label.id;
    end if;
  else
    v_new_balance := coalesce(v_order.balance, 0);
  end if;

  update public.shipment_delivery_requests
  set status = 'submitted',
      approved_at = null,
      approved_by_user_id = null,
      delivered_at = null,
      delivered_by_user_id = null,
      updated_at = v_now
  where id = v_request.id;

  insert into public.order_status_history (order_id, action, detail, action_at, action_by_user_id, action_meta)
  values (
    v_order.id,
    'cancel_shipment_delivery_approval',
    format('Reverted delivery approval %s; shipment=%s; rollback_amount=%s; reason=%s', v_request.request_no, coalesce(v_shipment_id::text, '-'), v_rollback, v_reason),
    v_now,
    v_user.id,
    jsonb_build_object(
      'delivery_request_id', v_request.id,
      'request_no', v_request.request_no,
      'shipment_id', v_shipment_id,
      'approved_at', v_request.approved_at,
      'approved_by_user_id', v_request.approved_by_user_id,
      'delivered_at', v_request.delivered_at,
      'rollback_amount', v_rollback,
      'balance_before', v_order.balance,
      'balance_after', v_new_balance,
      'reason', v_reason
    )
  );

  return v_new_balance - coalesce(v_order.balance, 0);
end $$;

revoke all on function public.revert_shipment_delivery_approval(uuid, text) from public, anon;
grant execute on function public.revert_shipment_delivery_approval(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
