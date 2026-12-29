begin;

-- The old payroll pages are gone: nothing may write through them any more.
-- Run after the version without /payroll is deployed. No table, month or
-- payment is changed or removed. To undo, grant execute on these functions to
-- authenticated again and rerun can_manage_payroll_history() from 20261015.
revoke execute on function public.save_payroll_month_employees(text, jsonb) from authenticated;
revoke execute on function public.remove_payroll_month_employee(text, uuid) from authenticated;
revoke execute on function public.close_payroll_month(text, date, jsonb) from authenticated;
revoke execute on function public.close_payroll_month_with_restored_employees(text, date, jsonb, uuid, uuid[]) from authenticated;
revoke execute on function public.reopen_payroll_month(text) from authenticated;
revoke execute on function public.cancel_payroll_run_employee(text, uuid, uuid) from authenticated;
revoke execute on function public.reclose_payroll_run_employee(text, uuid, uuid, date) from authenticated;
revoke select on public.payroll_employees from authenticated;

-- Only the income-expense report still reads old salaries from the browser,
-- and only a superadmin can open it. The personnel pages use the server.
create or replace function public.can_manage_payroll_history()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.users u
    where auth.uid() is not null
      and (u.auth_user_id = auth.uid() or (
        u.auth_user_id is null and lower(u.email) = lower(auth.jwt()->>'email')
      ))
      and u.is_active
      and regexp_replace(lower(u.role), '[-_ ]', '', 'g') = 'superadmin'
  );
$$;

commit;
notify pgrst, 'reload schema';
