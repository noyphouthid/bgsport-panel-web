begin;

-- One delivery request can now be paid partly by transfer and partly in cash.
-- payment_amount stays the total. payment_cash_amount is the cash part and is
-- set only for mixed payments; NULL means the whole amount used payment_method,
-- so every existing row keeps its meaning.
alter table public.shipment_delivery_requests
  add column if not exists payment_cash_amount numeric(14,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shipment_delivery_requests_cash_part_check'
    and conrelid = 'public.shipment_delivery_requests'::regclass) then
    alter table public.shipment_delivery_requests add constraint shipment_delivery_requests_cash_part_check
      check (payment_cash_amount is null or (payment_cash_amount > 0 and payment_cash_amount < payment_amount));
  end if;
end $$;

comment on column public.shipment_delivery_requests.payment_cash_amount is
  'Cash part of payment_amount when paid by both cash and transfer; NULL when a single method was used.';

notify pgrst, 'reload schema';
commit;
