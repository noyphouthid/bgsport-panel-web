begin;

-- qty_3xl..qty_6xl say how many of the short/long/free shirts are plus sizes (for
-- the size surcharge). They are not extra shirts, so adding them counted those
-- shirts twice. The total now matches the shirt + pants totals on the printed sheet.
create or replace function public.factory_production_piece_qty(p_deposit public.factory_deposit_orders)
returns bigint language sql immutable set search_path = public as $$
  select greatest(0, coalesce(p_deposit.short_qty, 0))::bigint
    + greatest(0, coalesce(p_deposit.long_qty, 0))
    + greatest(0, coalesce(p_deposit.free_qty, 0))
    + coalesce((select sum(
        greatest(0, coalesce(nullif(item->>'qty', '')::numeric, 0))
        + greatest(0, coalesce(nullif(coalesce(item->>'freeQty', item->>'free_qty'), '')::numeric, 0))
      )::bigint from jsonb_array_elements(case when jsonb_typeof(p_deposit.pants_items) = 'array'
        then p_deposit.pants_items else '[]'::jsonb end) as item), 0);
$$;

-- Correct scans already recorded. Only rows whose excess is exactly the plus-size
-- count are touched, so a scan of a sheet edited afterwards keeps its own snapshot
-- and running this again changes nothing.
update public.production_scan_credits c
set piece_qty = public.factory_production_piece_qty(d),
    credit_qty = round(public.factory_production_piece_qty(d) * 0.5, 2)
from public.factory_deposit_orders d
where d.id = c.factory_deposit_order_id
  and greatest(0, coalesce(d.qty_3xl, 0)) + greatest(0, coalesce(d.qty_4xl, 0))
    + greatest(0, coalesce(d.qty_5xl, 0)) + greatest(0, coalesce(d.qty_6xl, 0)) > 0
  and c.piece_qty = public.factory_production_piece_qty(d)
    + greatest(0, coalesce(d.qty_3xl, 0)) + greatest(0, coalesce(d.qty_4xl, 0))
    + greatest(0, coalesce(d.qty_5xl, 0)) + greatest(0, coalesce(d.qty_6xl, 0));

-- The production queue stores the same total.
update public.factory_production_queue_entries q
set workload_piece_qty = public.factory_production_piece_qty(d)
from public.factory_deposit_orders d
where d.id = q.factory_deposit_order_id
  and q.workload_piece_qty is distinct from public.factory_production_piece_qty(d);

commit;
