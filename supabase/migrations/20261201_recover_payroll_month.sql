begin;

-- Reopening a fully cancelled month leaves every draft employee inactive.
-- Explicit recovery and closing must be one transaction so that a failed or
-- stale close cannot leave employees reactivated or create duplicate payments.
create or replace function public.close_payroll_month_with_restored_employees(
  p_month_key text, p_payment_date date, p_expected_employees jsonb,
  p_expected_run_id uuid, p_restore_employee_ids uuid[]
)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_month public.payroll_months;
  v_run public.payroll_runs;
  v_employees jsonb;
  v_count integer;
begin
  perform public.prepare_payroll_month_internal(p_month_key);
  select * into v_month from public.payroll_months where month_key = p_month_key for update;
  if v_month.status <> 'draft' then raise exception 'Payroll month is already closed'; end if;
  if p_expected_employees is null or p_expected_employees <> v_month.draft_employees then
    raise exception 'Payroll changed; refresh and review before closing';
  end if;
  select * into v_run from public.payroll_runs where month_key = p_month_key order by revision desc limit 1;
  if v_run.id is null or p_expected_run_id is distinct from v_run.id then
    raise exception 'Payroll history changed; refresh and review before restoring';
  end if;
  if p_payment_date is null or not isfinite(p_payment_date)
    or p_payment_date < date '0001-01-01' or p_payment_date > date '9999-12-31' then
    raise exception 'A valid payroll payment date is required';
  end if;
  if p_restore_employee_ids is null or cardinality(p_restore_employee_ids) = 0
    or exists (select 1 from unnest(p_restore_employee_ids) id where id is null)
    or (select count(distinct id) from unnest(p_restore_employee_ids) id) <> cardinality(p_restore_employee_ids) then
    raise exception 'Choose cancelled employees to restore';
  end if;
  select count(*) into v_count
  from jsonb_array_elements(v_month.draft_employees) d
  where d->>'id' = any(p_restore_employee_ids::text[])
    and not (d->>'is_active')::boolean
    and exists (select 1 from jsonb_array_elements(v_run.entries) e
      where e->>'id' = d->>'id' and e->>'cancelled_at' is not null);
  if v_count <> cardinality(p_restore_employee_ids) then
    raise exception 'Only cancelled employees from this draft can be restored';
  end if;

  select jsonb_agg(case when e->>'id' = any(p_restore_employee_ids::text[])
    then e || jsonb_build_object('is_active', true) else e end order by position)
  into v_employees
  from jsonb_array_elements(v_month.draft_employees) with ordinality as employee(e, position);
  update public.payroll_months set draft_employees = v_employees, updated_at = now()
    where month_key = p_month_key;

  -- The existing close RPC owns calculation, actor attribution, immutable
  -- revisions, and the final status change. Its snapshot check remains active.
  -- No employee template or other month's draft is written by this workflow.
  return public.close_payroll_month(p_month_key, p_payment_date, v_employees);
end;
$$;

revoke all on function public.close_payroll_month_with_restored_employees(text,date,jsonb,uuid,uuid[]) from public, anon;
grant execute on function public.close_payroll_month_with_restored_employees(text,date,jsonb,uuid,uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
