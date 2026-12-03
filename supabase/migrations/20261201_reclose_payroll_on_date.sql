begin;

-- Both cancellation and reclosing serialize against save/close/reopen. They
-- append a revision using frozen entries, leaving all earlier revisions intact.
create or replace function public.set_payroll_run_employee_state_internal(
  p_month_key text, p_expected_run_id uuid, p_employee_id uuid, p_cancel boolean, p_payment_date date
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_month public.payroll_months;
  v_run public.payroll_runs;
  v_actor public.users;
  v_entry jsonb;
  v_entries jsonb;
  v_id uuid;
begin
  perform public.prepare_payroll_month_internal(p_month_key);
  select * into v_month from public.payroll_months where month_key = p_month_key for update;
  if v_month.status <> 'closed' then raise exception 'Payroll month is not closed'; end if;
  select * into v_run from public.payroll_runs where month_key = p_month_key order by revision desc limit 1;
  if v_run.id is null or p_expected_run_id is distinct from v_run.id then
    raise exception 'Payroll changed; refresh and review before continuing';
  end if;
  select e into v_entry from jsonb_array_elements(v_run.entries) e where e->>'id' = p_employee_id::text;
  if v_entry is null or p_cancel is null
    or (p_cancel and v_entry->>'cancelled_at' is not null)
    or (not p_cancel and v_entry->>'cancelled_at' is null) then
    raise exception 'Payroll employee is missing or its status has already changed';
  end if;
  if not p_cancel and (p_payment_date is null or not isfinite(p_payment_date)
    or p_payment_date < date '0001-01-01' or p_payment_date > date '9999-12-31') then
    raise exception 'A valid payroll payment date is required';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_month.draft_employees) e where e->>'id' = p_employee_id::text) then
    raise exception 'Payroll draft employee is missing; reopen and review the month';
  end if;
  select * into v_actor from public.users u where u.is_active and
    (u.auth_user_id = auth.uid() or (u.auth_user_id is null and lower(u.email) = lower(auth.jwt()->>'email')))
    order by (u.auth_user_id = auth.uid()) desc nulls last limit 1;

  -- Materialize every employee's original payment date. Reclosing one person
  -- on a new date must not move other employees' expenses to that date.
  select jsonb_agg(case when e->>'id' <> p_employee_id::text then e
    when p_cancel then e || jsonb_build_object('cancelled_at', now(),
      'cancelled_by_user_id', v_actor.id, 'cancelled_by_name', coalesce(v_actor.full_name, ''))
    else (e - array['cancelled_at','cancelled_by_user_id','cancelled_by_name'])
      || jsonb_build_object('payment_date', p_payment_date, 'reclosed_at', now(),
        'reclosed_by_user_id', v_actor.id, 'reclosed_by_name', coalesce(v_actor.full_name, ''))
    end order by position)
  into v_entries from (
    select entry || jsonb_build_object('payment_date', coalesce(entry->>'payment_date', v_run.payment_date::text)) as e, position
    from jsonb_array_elements(v_run.entries) with ordinality as employee(entry, position)
  ) dated;

  insert into public.payroll_runs(month_key, revision, payment_date, closed_at,
    closed_by_user_id, closed_by_name, employee_count, gross_income, total_deduction, net_salary, entries)
  select p_month_key, v_run.revision + 1, case when p_cancel then v_run.payment_date else p_payment_date end,
    case when p_cancel then v_run.closed_at else now() end,
    case when p_cancel then v_run.closed_by_user_id else v_actor.id end,
    case when p_cancel then v_run.closed_by_name else coalesce(v_actor.full_name, '') end,
    count(*) filter (where e->>'cancelled_at' is null),
    coalesce(sum((e->>'grossIncome')::numeric) filter (where e->>'cancelled_at' is null), 0),
    coalesce(sum((e->>'totalDeduction')::numeric) filter (where e->>'cancelled_at' is null), 0),
    coalesce(sum((e->>'netSalary')::numeric) filter (where e->>'cancelled_at' is null), 0), v_entries
  from jsonb_array_elements(v_entries) e returning id into v_id;

  update public.payroll_months set draft_employees = (
    select coalesce(jsonb_agg(case when e->>'id' = p_employee_id::text
      then e || jsonb_build_object('is_active', not p_cancel) else e end order by position), '[]'::jsonb)
    from jsonb_array_elements(v_month.draft_employees) with ordinality as employee(e, position)
  ), updated_at = now() where month_key = p_month_key;
  return v_id;
end;
$$;

create or replace function public.cancel_payroll_run_employee(
  p_month_key text, p_expected_run_id uuid, p_employee_id uuid
)
returns uuid language sql security definer set search_path = public, pg_temp as $$
  select public.set_payroll_run_employee_state_internal(p_month_key, p_expected_run_id, p_employee_id, true, null);
$$;

create or replace function public.reclose_payroll_run_employee(
  p_month_key text, p_expected_run_id uuid, p_employee_id uuid, p_payment_date date
)
returns uuid language sql security definer set search_path = public, pg_temp as $$
  select public.set_payroll_run_employee_state_internal(p_month_key, p_expected_run_id, p_employee_id, false, p_payment_date);
$$;

revoke all on function public.set_payroll_run_employee_state_internal(text,uuid,uuid,boolean,date) from public, anon, authenticated;
revoke all on function public.cancel_payroll_run_employee(text,uuid,uuid) from public, anon;
revoke all on function public.reclose_payroll_run_employee(text,uuid,uuid,date) from public, anon;
grant execute on function public.cancel_payroll_run_employee(text,uuid,uuid) to authenticated;
grant execute on function public.reclose_payroll_run_employee(text,uuid,uuid,date) to authenticated;

notify pgrst, 'reload schema';
commit;
