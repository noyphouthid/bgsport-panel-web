begin;

-- Personnel, phase 1: departments, benefits and employee records.
--
-- Purely additive: new tables, one RPC and one private bucket. The old payroll
-- page, its tables and every closed month are only read, never changed.
-- Employees keep their payroll_employees id so past payments stay linked.
--
-- Everything goes through /api/personnel with the service role; anon and
-- authenticated get no access.

create table if not exists public.hr_departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(btrim(code)) between 1 and 20),
  name text not null check (length(btrim(name)) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hr_departments_name_idx on public.hr_departments (lower(btrim(name)));

create table if not exists public.hr_benefits (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(btrim(code)) between 1 and 20),
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('add', 'deduct')),
  is_taxable boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Contact, start date and pay method are nullable only because records copied
-- from the old payroll do not have them; the form requires them.
create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique check (length(btrim(employee_code)) > 0),
  full_name text not null check (length(btrim(full_name)) > 0),
  birth_date date,
  phone text,
  email text,
  document_type text check (document_type in ('id_card', 'family_book', 'passport')),
  document_number text,
  address text,
  note text,
  department_id uuid references public.hr_departments(id) on delete restrict,
  job_title text,
  start_date date,
  end_date date,
  base_salary numeric(14,2) not null default 0 check (base_salary >= 0),
  overtime_rate numeric(14,2) not null default 0 check (overtime_rate >= 0),
  pay_method text check (pay_method in ('transfer', 'cash')),
  bank_name text,
  bank_account_name text,
  bank_account_number text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_user_id uuid references public.users(id) on delete set null,
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists hr_employees_department_idx on public.hr_employees (department_id);

-- Benefits and deductions an employee has every month.
create table if not exists public.hr_employee_benefits (
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  benefit_id uuid not null references public.hr_benefits(id) on delete restrict,
  amount numeric(14,2) not null check (amount >= 0),
  primary key (employee_id, benefit_id)
);

create table if not exists public.hr_employee_files (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  path text not null unique,
  file_name text not null,
  size_bytes integer not null,
  uploaded_by_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists hr_employee_files_employee_idx on public.hr_employee_files (employee_id);

alter table public.hr_departments enable row level security;
alter table public.hr_benefits enable row level security;
alter table public.hr_employees enable row level security;
alter table public.hr_employee_benefits enable row level security;
alter table public.hr_employee_files enable row level security;
revoke all on public.hr_departments, public.hr_benefits, public.hr_employees,
  public.hr_employee_benefits, public.hr_employee_files from public, anon, authenticated;
grant all on public.hr_departments, public.hr_benefits, public.hr_employees,
  public.hr_employee_benefits, public.hr_employee_files to service_role;

-- Private: no storage policies, so only the service role can read or write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('employee-files', 'employee-files', false, 4194304, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false;

-- Saves an employee and their monthly benefits together. A null id creates one.
create or replace function public.hr_save_employee(
  p_id uuid, p_employee jsonb, p_benefits jsonb, p_actor uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.hr_employees;
  v_id uuid;
begin
  v := jsonb_populate_record(null::public.hr_employees, p_employee);
  if p_id is null then
    insert into public.hr_employees (
      employee_code, full_name, birth_date, phone, email, document_type, document_number, address, note,
      department_id, job_title, start_date, end_date, base_salary, overtime_rate, pay_method,
      bank_name, bank_account_name, bank_account_number, is_active, updated_by_user_id
    ) values (
      v.employee_code, v.full_name, v.birth_date, v.phone, v.email, v.document_type, v.document_number, v.address, v.note,
      v.department_id, v.job_title, v.start_date, v.end_date, v.base_salary, v.overtime_rate, v.pay_method,
      v.bank_name, v.bank_account_name, v.bank_account_number, v.is_active, p_actor
    ) returning id into v_id;
  else
    update public.hr_employees set
      employee_code = v.employee_code, full_name = v.full_name, birth_date = v.birth_date, phone = v.phone,
      email = v.email, document_type = v.document_type, document_number = v.document_number,
      address = v.address, note = v.note, department_id = v.department_id, job_title = v.job_title,
      start_date = v.start_date, end_date = v.end_date, base_salary = v.base_salary,
      overtime_rate = v.overtime_rate, pay_method = v.pay_method, bank_name = v.bank_name,
      bank_account_name = v.bank_account_name, bank_account_number = v.bank_account_number,
      is_active = v.is_active, updated_at = now(), updated_by_user_id = p_actor
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'hr_employee_not_found'; end if;
  end if;
  delete from public.hr_employee_benefits where employee_id = v_id;
  insert into public.hr_employee_benefits (employee_id, benefit_id, amount)
    select v_id, (b->>'benefit_id')::uuid, (b->>'amount')::numeric
    from jsonb_array_elements(coalesce(p_benefits, '[]'::jsonb)) b;
  return v_id;
end;
$$;
revoke all on function public.hr_save_employee(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.hr_save_employee(uuid, jsonb, jsonb, uuid) to service_role;

-- First run only: copy departments and employees from the old payroll. OT hours,
-- bonuses and deductions there belong to single months, so they are not copied.
do $$
begin
  if exists (select 1 from public.hr_employees) or exists (select 1 from public.hr_departments) then return; end if;

  insert into public.hr_departments (code, name)
  select 'D' || lpad((row_number() over (order by name))::text, 2, '0'), name
  from (
    select min(btrim(department)) as name from public.payroll_employees
    where btrim(department) <> '' group by lower(btrim(department))
  ) d;

  insert into public.hr_employees (id, employee_code, full_name, department_id, job_title, base_salary, overtime_rate, is_active)
  select e.id, e.employee_code, coalesce(nullif(btrim(e.full_name), ''), e.employee_code), d.id,
    nullif(btrim(e.position), ''), e.base_salary, e.overtime_rate, e.is_active
  from public.payroll_employees e
  left join public.hr_departments d on lower(btrim(d.name)) = lower(btrim(e.department))
  where btrim(e.employee_code) <> '';
end $$;

insert into public.hr_benefits (code, name, kind)
select * from (values
  ('BO', 'ເປີເຊັນຂາຍ', 'add'),
  ('BN', 'ເບ້ຍຂະຫຍັນ', 'add'),
  ('AL', 'ເງິນຊ່ວຍເຫຼືອ', 'add'),
  ('HO', 'ຫັກລາຂາດ', 'deduct'),
  ('LT', 'ຫັກມາສາຍ', 'deduct'),
  ('OD', 'ລາຍການຫັກອື່ນ', 'deduct')
) seed
where not exists (select 1 from public.hr_benefits);

commit;
notify pgrst, 'reload schema';
