begin;

-- Once a deposit becomes an order it is locked, so later edits are made on the
-- order page. This copies the saved order back to its deposit, keeping the
-- deposit list, the printed production sheet and the production queue current.
-- It takes no values from the caller: everything is read from the saved order,
-- so running it again is safe. Payments received later stay on the order only.
create or replace function public.sync_order_to_factory_deposit(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user public.users%rowtype;
  o public.orders%rowtype;
  d public.factory_deposit_orders%rowtype;
  n public.factory_deposit_orders%rowtype;
  v_items jsonb;
  v_line record;
  v_match jsonb;
  v_index integer;
  v_used integer[] := '{}';
  v_position integer := 0;
  v_pants jsonb := '[]'::jsonb;
  v_sheet_changed boolean;
begin
  select * into v_user from public.users where auth_user_id = auth.uid() and is_active limit 1;
  if v_user.id is null
    or v_user.role not in ('superadmin', 'admin', 'manager', 'staff', 'accountant')
    or coalesce(v_user.permission_settings -> 'edit' ->> 'orders', 'inherit') = 'deny' then
    raise exception 'deposit_sync_forbidden' using errcode = '42501';
  end if;

  select * into o from public.orders where id = p_order_id;
  if o.id is null then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  select * into d from public.factory_deposit_orders where order_id = p_order_id
    order by created_at desc limit 1 for update;
  -- Orders entered directly have no deposit.
  if d.id is null then return jsonb_build_object('linked', false); end if;

  -- Pants: update the matching deposit line (same mockup, otherwise same position)
  -- so its sizes, number list and mockup are kept.
  v_items := case when jsonb_typeof(d.pants_items) = 'array' then d.pants_items else '[]'::jsonb end;
  for v_line in select * from public.order_items
    where order_id = p_order_id and product_type = 'pants_printed' order by line_no
  loop
    v_position := v_position + 1;
    v_index := null;
    if nullif(v_line.attributes ->> 'mockup_path', '') is not null then
      select i.ord into v_index from jsonb_array_elements(v_items) with ordinality i(item, ord)
      where coalesce(i.item ->> 'mockup_path', i.item ->> 'mockupPath') = v_line.attributes ->> 'mockup_path'
        and not i.ord = any(v_used) order by i.ord limit 1;
    end if;
    if v_index is null and v_position <= jsonb_array_length(v_items) and not v_position = any(v_used) then
      v_index := v_position;
    end if;
    if v_index is not null then
      v_used := v_used || v_index;
      v_match := v_items -> (v_index - 1);
    else
      v_match := jsonb_build_object(
        'client_id', v_line.id,
        'player_mode', coalesce(v_line.attributes ->> 'player_mode', 'none'),
        'player_rows', coalesce(v_line.attributes -> 'player_rows', '[]'::jsonb),
        'sizes', coalesce(v_line.size_breakdown, '{}'::jsonb));
    end if;
    -- A replaced mockup is a new file, so its path differs from the deposit's.
    if nullif(v_line.attributes ->> 'mockup_path', '') is not null
      and v_line.attributes ->> 'mockup_path' is distinct from coalesce(v_match ->> 'mockup_path', v_match ->> 'mockupPath') then
      v_match := (v_match - 'mockupPath' - 'mockupUrl' - 'mockupFileName') || jsonb_build_object(
        'mockup_path', v_line.attributes -> 'mockup_path', 'mockup_url', v_line.attributes -> 'mockup_url',
        'mockup_file_name', v_line.attributes -> 'mockup_file_name');
    end if;
    v_match := (v_match - 'productName' - 'fabricId' - 'freeQty' - 'unitPrice' - 'factoryCost') || jsonb_build_object(
      'order', v_position, 'product_name', v_line.product_name, 'fabric_id', coalesce(v_line.fabric_id::text, ''),
      'qty', v_line.qty, 'free_qty', v_line.free_qty, 'unit_price', v_line.unit_price,
      'factory_cost', v_line.factory_cost_total, 'notes', coalesce(v_line.notes, ''));
    v_pants := v_pants || jsonb_build_array(v_match);
  end loop;

  n := d;
  n.order_code := o.order_code;
  n.order_date := o.order_date;
  n.work_category := coalesce(o.work_category, d.work_category);
  n.customer_phone := coalesce(o.customer_phone, '');
  n.customer_whatsapp := coalesce(o.customer_whatsapp, '');
  n.factory_bill_code := o.factory_bill_code;
  n.admin_user_id := coalesce(o.admin_user_id, d.admin_user_id);
  n.graphic_user_id := coalesce(o.graphic_user_id, d.graphic_user_id);
  n.fabric_id := o.fabric_id;
  n.fabric_name := coalesce(o.fabric_name, '');
  n.fabric_short_price := coalesce(o.fabric_short_price, 0);
  n.fabric_long_price := coalesce(o.fabric_long_price, 0);
  n.short_qty := coalesce(o.short_qty, 0);
  n.long_qty := coalesce(o.long_qty, 0);
  n.free_qty := coalesce(o.free_qty, 0);
  n.qty_3xl := coalesce(o.qty_3xl, 0);
  n.qty_4xl := coalesce(o.qty_4xl, 0);
  n.qty_5xl := coalesce(o.qty_5xl, 0);
  n.qty_6xl := coalesce(o.qty_6xl, 0);
  n.sleeve_type := case when n.short_qty > 0 and n.long_qty > 0 then 'mixed' when n.long_qty > 0 then 'long' else 'short' end;
  n.collar_type := coalesce(o.collar_type, 'none');
  n.collar_label := coalesce(o.collar_label, d.collar_label);
  n.collar_unit_price := coalesce(o.collar_unit_price, d.collar_unit_price);
  n.work_category_label := case when o.work_category is null then d.work_category_label else coalesce(o.work_category_label, d.work_category_label) end;
  n.collar_qty := coalesce(o.collar_qty, 0);
  n.sleeve_charge_qty := coalesce(o.sleeve_charge_qty, 0);
  n.extra_charge := coalesce(o.extra_charge, 0);
  n.discount := coalesce(o.discount, 0);
  n.design_deposit := coalesce(o.design_deposit, 0);
  n.initial_deposit := coalesce(o.initial_deposit, 0);
  n.factory_cost := coalesce(o.factory_cost, 0);
  n.gross_total := coalesce(o.gross_total, 0);
  n.net_total := coalesce(o.net_total, 0);
  -- The deposit form's own formula: what was due when ordering.
  n.balance := greatest(0, greatest(0, n.net_total - n.design_deposit) - n.initial_deposit);
  n.pants_items := v_pants;

  if n is distinct from d then
    update public.factory_deposit_orders set
      order_code = n.order_code, order_date = n.order_date, work_category = n.work_category,
      customer_phone = n.customer_phone, customer_whatsapp = n.customer_whatsapp, factory_bill_code = n.factory_bill_code,
      admin_user_id = n.admin_user_id, graphic_user_id = n.graphic_user_id,
      fabric_id = n.fabric_id, fabric_name = n.fabric_name,
      fabric_short_price = n.fabric_short_price, fabric_long_price = n.fabric_long_price,
      short_qty = n.short_qty, long_qty = n.long_qty, free_qty = n.free_qty,
      qty_3xl = n.qty_3xl, qty_4xl = n.qty_4xl, qty_5xl = n.qty_5xl, qty_6xl = n.qty_6xl,
      sleeve_type = n.sleeve_type, collar_type = n.collar_type, collar_label = n.collar_label,
      collar_unit_price = n.collar_unit_price, work_category_label = n.work_category_label,
      collar_qty = n.collar_qty, sleeve_charge_qty = n.sleeve_charge_qty,
      extra_charge = n.extra_charge, discount = n.discount, design_deposit = n.design_deposit,
      initial_deposit = n.initial_deposit, factory_cost = n.factory_cost,
      gross_total = n.gross_total, net_total = n.net_total, balance = n.balance,
      pants_items = n.pants_items, updated_at = now()
    where id = d.id;
    -- Changing a collar or category resets its label and price to today's catalog
    -- (snapshot trigger). Restore the values saved on the order.
    update public.factory_deposit_orders set collar_label = n.collar_label,
      collar_unit_price = n.collar_unit_price, work_category_label = n.work_category_label
    where id = d.id and (collar_label, collar_unit_price, work_category_label)
      is distinct from (n.collar_label, n.collar_unit_price, n.work_category_label);
    -- The field-change trigger records old -> new values; this says where they came from.
    insert into public.factory_deposit_order_history(deposit_order_id, action, detail, from_status, to_status, action_by_user_id)
      values (d.id, 'sync_from_order', 'updated from order ' || coalesce(o.order_code, ''), d.status, d.status, v_user.id);
  end if;

  -- True when something printed on the production sheet changed.
  v_sheet_changed := (n.order_code, n.fabric_name, n.work_category_label, n.short_qty + n.long_qty + n.free_qty,
      public.factory_production_piece_qty(n), jsonb_path_query_array(n.pants_items, '$[*].qty'), jsonb_path_query_array(n.pants_items, '$[*].mockup_path'))
    is distinct from (d.order_code, d.fabric_name, d.work_category_label, d.short_qty + d.long_qty + d.free_qty,
      public.factory_production_piece_qty(d), jsonb_path_query_array(v_items, '$[*].qty'), jsonb_path_query_array(v_items, '$[*].mockup_path'));
  return jsonb_build_object('linked', true, 'depositId', d.id, 'changed', n is distinct from d, 'sheetChanged', v_sheet_changed);
end $$;
revoke all on function public.sync_order_to_factory_deposit(uuid) from public, anon;
grant execute on function public.sync_order_to_factory_deposit(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
