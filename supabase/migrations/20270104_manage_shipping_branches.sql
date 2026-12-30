begin;

-- Branches the shop adds itself, for any carrier including Mixay and passenger
-- buses. Imported rows and their (company, source_id) key stay as they are, and
-- a later import does not change the new columns.
do $$
declare constraint_name text;
begin
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.shipping_branches'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%company%'
  loop
    execute format('alter table public.shipping_branches drop constraint %I', constraint_name);
  end loop;
end $$;
alter table public.shipping_branches
  add constraint shipping_branches_company_check check (company in ('HAL', 'ANOUSITH', 'UNITEL', 'MIXAY', 'BUS'));

alter table public.shipping_branches
  add column if not exists village_code text check (village_code ~ '^[0-9]{7}$'),
  add column if not exists is_custom boolean not null default false;

comment on column public.shipping_branches.village_code is 'Official village chosen by the shop; null uses the automatic match.';
comment on column public.shipping_branches.is_custom is 'Added in settings rather than imported from the carrier.';

commit;
notify pgrst, 'reload schema';
