-- Read-only. Paste into the Supabase SQL Editor before the old payroll pages
-- are retired. One row per old month, comparing the totals the old payroll
-- stored with the sum of the employees the new pages show and expenses count.
with latest as (
  select distinct on (month_key) * from public.payroll_runs order by month_key, revision desc
), shown as (
  select r.month_key, count(e.value) as people,
    coalesce(sum((e.value->>'grossIncome')::numeric), 0) as gross,
    coalesce(sum((e.value->>'totalDeduction')::numeric), 0) as deduction,
    coalesce(sum((e.value->>'netSalary')::numeric), 0) as net
  from latest r
  left join lateral jsonb_array_elements(r.entries) e on coalesce(e.value->>'cancelled_at', '') = ''
  group by r.month_key
), slips as (
  select month_key, count(*) as people, sum(net) as net from public.hr_pay_lines where paid and cancelled_at is null group by month_key
)
select m.month_key as "ເດືອນ",
  case
    when m.status = 'draft' and r.id is not null then 'ເປີດຄືນຢູ່ - ຍອດເກົ່າຍັງບໍ່ຖືກນັບ'
    when m.status = 'draft' then 'ຍັງບໍ່ປິດຍອດ'
    when r.id is null then 'ປິດແຕ່ບໍ່ມີຂໍ້ມູນ'
    when (r.employee_count, r.gross_income, r.total_deduction, r.net_salary) = (s.people, s.gross, s.deduction, s.net) then 'ຕົງກັນ'
    else 'ບໍ່ຕົງກັນ'
  end as "ຜົນ",
  r.employee_count as "ຄົນ (ເກົ່າ)", s.people as "ຄົນ (ໃໝ່)",
  r.net_salary as "ສຸດທິ (ເກົ່າ)", s.net as "ສຸດທິ (ໃໝ່)", r.net_salary - s.net as "ຕ່າງກັນ",
  p.people as "ຄົນໃນໃບ PR", p.net as "ຍອດໃບ PR"
from public.payroll_months m
left join latest r on r.month_key = m.month_key
left join shown s on s.month_key = m.month_key
left join slips p on p.month_key = m.month_key
order by m.month_key;
