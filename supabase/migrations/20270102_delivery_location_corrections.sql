begin;

-- Reviewed official districts for delivery destinations. The text saved on
-- shipment_delivery_requests is never changed: deleting a row here restores the
-- automatic match. Read and written through /api/delivery-locations only.
create table if not exists public.delivery_location_corrections (
  -- 'bill:<request id>' for one bill, 'text:["province","district"]' for every
  -- bill typed that way, including future ones. A bill row wins over a text row.
  match_key text primary key,
  request_id uuid references public.shipment_delivery_requests(id) on delete cascade,
  province_text text,
  district_text text,
  -- Official code, see lib/laos-districts.ts.
  district_code text not null check (district_code ~ '^[0-9]{4}$'),
  updated_by_user_id uuid references public.users(id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  constraint delivery_location_corrections_target check (
    (request_id is not null and match_key = 'bill:' || request_id::text and province_text is null and district_text is null)
    or (request_id is null and match_key like 'text:%' and province_text is not null and district_text is not null)
  )
);
create index if not exists delivery_location_corrections_request_idx
  on public.delivery_location_corrections (request_id) where request_id is not null;

alter table public.delivery_location_corrections enable row level security;
revoke all on public.delivery_location_corrections from public, anon, authenticated;
grant select, insert, update, delete on public.delivery_location_corrections to service_role;

commit;
notify pgrst, 'reload schema';
