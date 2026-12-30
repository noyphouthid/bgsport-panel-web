begin;

-- Destination village, next to the existing district and province text.
-- Existing bills keep null. Codes are listed in lib/data/laos-villages.json.
alter table public.shipment_delivery_requests
  add column if not exists transport_village text,
  add column if not exists transport_village_code text;
alter table public.transport_notes
  add column if not exists village text,
  add column if not exists village_code text;

comment on column public.shipment_delivery_requests.transport_village_code is 'Official 7-digit village code of the destination.';
comment on column public.transport_notes.village_code is 'Official 7-digit village code of the destination.';

commit;
notify pgrst, 'reload schema';
