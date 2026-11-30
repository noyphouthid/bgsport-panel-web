begin;

-- A month may remain closed with zero payable employees after its final
-- employee is cancelled. Its original closing snapshots stay immutable.
alter table public.payroll_runs drop constraint if exists payroll_runs_employee_count_check;
alter table public.payroll_runs add constraint payroll_runs_employee_count_check
  check (employee_count >= 0);

create or replace function public.cancel_payroll_run_employee(
  p_month_key text, p_expected_run_id uuid, p_employee_id uuid
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_month public.payroll_months;
  v_run public.payroll_runs;
  v_actor public.users;
  v_entries jsonb;
  v_id uuid;
begin
  -- Uses the same authorization and month lock as save/close/reopen.
  perform public.prepare_payroll_month_internal(p_month_key);
  select * into v_month from public.payroll_months where month_key = p_month_key for update;
  if v_month.status <> 'closed' then
    raise exception 'Payroll month is not closed';
  end if;
  select * into v_run from public.payroll_runs where month_key = p_month_key
    order by revision desc limit 1;
  if v_run.id is null or p_expected_run_id is distinct from v_run.id then
    raise exception 'Payroll changed; refresh and review before cancelling';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_run.entries) e
    where e->>'id' = p_employee_id::text and e->>'cancelled_at' is null
  ) then
    raise exception 'Payroll employee is missing or already cancelled';
  end if;
  select * into v_actor from public.users u where u.is_active and
    (u.auth_user_id = auth.uid() or (u.auth_user_id is null and lower(u.email) = lower(auth.jwt()->>'email')))
    order by (u.auth_user_id = auth.uid()) desc nulls last limit 1;

  -- Copy frozen entries; never recalculate other employees from live templates.
  -- Cancellation metadata belongs to the new revision, keeping every older
  -- revision and its original amounts intact for historical reporting.
  select jsonb_agg(case when e->>'id' = p_employee_id::text then
    e || jsonb_build_object('cancelled_at', now(),
      'cancelled_by_user_id', v_actor.id, 'cancelled_by_name', coalesce(v_actor.full_name, ''))
    else e end order by position)
  into v_entries
  from jsonb_array_elements(v_run.entries) with ordinality as entry(e, position);

  insert into public.payroll_runs(month_key, revision, payment_date, closed_at,
    closed_by_user_id, closed_by_name, employee_count, gross_income, total_deduction, net_salary, entries)
  select p_month_key, v_run.revision + 1, v_run.payment_date, v_run.closed_at,
    v_run.closed_by_user_id, v_run.closed_by_name,
    count(*) filter (where e->>'cancelled_at' is null),
    coalesce(sum((e->>'grossIncome')::numeric) filter (where e->>'cancelled_at' is null), 0),
    coalesce(sum((e->>'totalDeduction')::numeric) filter (where e->>'cancelled_at' is null), 0),
    coalesce(sum((e->>'netSalary')::numeric) filter (where e->>'cancelled_at' is null), 0),
    v_entries
  from jsonb_array_elements(v_entries) e returning id into v_id;

  -- Exclude this employee from this month's next closing if it is reopened.
  -- Keep the employee template and all other months unchanged.
  update public.payroll_months set draft_employees = (
    select coalesce(jsonb_agg(case when e->>'id' = p_employee_id::text
      then e || jsonb_build_object('is_active', false) else e end order by position), '[]'::jsonb)
    from jsonb_array_elements(v_month.draft_employees) with ordinality as employee(e, position)
  ), updated_at = now() where month_key = p_month_key;
  return v_id;
end;
$$;

revoke all on function public.cancel_payroll_run_employee(text,uuid,uuid) from public, anon;
grant execute on function public.cancel_payroll_run_employee(text,uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
