-- Carriers the shop adds itself. Run after 20270104_manage_shipping_branches.sql.
-- The five existing carriers keep their company keys; branches and bills are unchanged.
begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'shipping_branches' and column_name = 'is_custom') then
    raise exception 'Run 20270104_manage_shipping_branches.sql first';
  end if;
end $$;

create table if not exists public.shipping_carriers (
  company text primary key,
  name text not null check (length(btrim(name)) between 1 and 60),
  is_custom boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists shipping_carriers_name_key on public.shipping_carriers (lower(name));

insert into public.shipping_carriers (company, name, is_custom) values
  ('HAL', 'HAL Express', false),
  ('ANOUSITH', 'Anousith Express', false),
  ('UNITEL', 'Unitel Logistic', false),
  ('MIXAY', 'Mixay Express', false),
  ('BUS', 'ລົດໂດຍສານ', false)
on conflict (company) do nothing;

alter table public.shipping_carriers enable row level security;
revoke all on public.shipping_carriers from anon, authenticated;
grant select, insert, update on public.shipping_carriers to service_role;

-- The carrier table replaces the fixed list of companies.
alter table public.shipping_branches drop constraint if exists shipping_branches_company_check;
alter table public.shipping_branches drop constraint if exists shipping_branches_company_fkey;
alter table public.shipping_branches
  add constraint shipping_branches_company_fkey foreign key (company) references public.shipping_carriers (company);

comment on column public.shipping_carriers.name is 'Saved as text on bills, so it is locked once a bill uses it.';

commit;
notify pgrst, 'reload schema';
