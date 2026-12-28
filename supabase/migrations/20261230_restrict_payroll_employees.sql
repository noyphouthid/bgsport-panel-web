begin;

-- payroll_employees was readable and writable by anyone holding the public API
-- key. The payroll page only reads it directly and saves through security
-- definer RPCs, so reading now needs the same rights as payroll history and
-- direct writes are closed.
drop policy if exists payroll_employees_select_all on public.payroll_employees;
drop policy if exists payroll_employees_insert_all on public.payroll_employees;
drop policy if exists payroll_employees_update_all on public.payroll_employees;
drop policy if exists payroll_employees_delete_all on public.payroll_employees;
drop policy if exists payroll_employees_read on public.payroll_employees;
create policy payroll_employees_read on public.payroll_employees for select to authenticated
  using (public.can_manage_payroll_history());

revoke all on public.payroll_employees from public, anon, authenticated;
grant select on public.payroll_employees to authenticated;

commit;
