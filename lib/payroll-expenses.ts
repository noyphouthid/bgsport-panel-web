import type { SupabaseClient } from "@supabase/supabase-js";
import type { PayrollMonth, PayrollRun } from "@/lib/payroll-history";
import { fetchAllReportRows } from "@/lib/report-query";

export type PayrollExpenseRun = Pick<PayrollRun,
  "id" | "month_key" | "revision" | "payment_date" | "closed_by_name" | "entries"
> & { payroll_months: Pick<PayrollMonth, "status"> };

export function fetchPayrollExpenseRuns(client: Pick<SupabaseClient, "from">) {
  // Read every revision before selecting the latest one. Filtering by payment
  // date here could bring back a superseded run whose replacement moved dates.
  return fetchAllReportRows<PayrollExpenseRun>((from, to) => client
    .from("payroll_runs")
    .select("id,month_key,revision,payment_date,closed_by_name,entries,payroll_months!inner(status)")
    .eq("payroll_months.status", "closed")
    .order("month_key", { ascending: false })
    .order("revision", { ascending: false })
    .order("id")
    .range(from, to)
    .overrideTypes<PayrollExpenseRun[], { merge: false }>());
}

export function buildPayrollExpenseRows(runs: readonly PayrollExpenseRun[]) {
  const latestByMonth = new Map<string, PayrollExpenseRun>();
  for (const run of runs) {
    if (run.payroll_months.status !== "closed") continue;
    const previous = latestByMonth.get(run.month_key);
    if (!previous || run.revision > previous.revision) latestByMonth.set(run.month_key, run);
  }

  return [...latestByMonth.values()].flatMap((run) => run.entries.filter((employee) => !employee.cancelled_at).map((employee) => ({
    id: `payroll-${run.id}-${employee.id}`,
    entryType: "expense" as const,
    source: "payroll" as const,
    // payment_date is a SQL DATE. Local midnight keeps that calendar date when
    // the report formats/filters it, including outside the store's timezone.
    occurredAt: `${employee.payment_date ?? run.payment_date}T00:00:00`,
    category: "ຄ່າພະນັກງານ",
    title: `ເງິນເດືອນ ${employee.full_name}`,
    amount: Number(employee.netSalary),
    paymentMethod: "unknown" as const,
    referenceCode: employee.employee_code || null,
    note: `${run.month_key} • ${employee.department || "-"}`,
    orderCode: null,
    customerPhone: null,
    factoryBillCode: null,
    createdByName: run.closed_by_name || null,
    isManual: false,
  })));
}

export type PaySlipExpense = {
  slip_id: string; pr_no: string; month_key: string; pay_date: string; paid_by_name: string | null;
  pay_method: "cash" | "transfer"; people: number; amount: number;
};

/**
 * Pay slips from /personnel/payroll. The browser goes through a permission
 * checked function; the service role reads the view. Before the migration is
 * run there are no slips, so a missing object means no rows.
 */
export async function fetchPaySlipExpenses(client: Pick<SupabaseClient, "from" | "rpc">, source: "browser" | "server") {
  const query = () => (source === "browser" ? client.rpc("hr_payroll_expenses").select("*") : client.from("hr_payroll_expense_v").select("*"));
  const result = await fetchAllReportRows((from, to) => query()
    .order("pay_date", { ascending: false }).order("slip_id").order("pay_method")
    .range(from, to) as unknown as PromiseLike<{ data: PaySlipExpense[] | null; error: { message: string } | null }>);
  if (result.error && /hr_payroll_expense/.test(result.error.message) && /does not exist|Could not find/.test(result.error.message)) return { data: [], error: null };
  return result;
}

// One row per slip and pay method; who was paid is on the slip itself.
export function buildPaySlipExpenseRows(slips: readonly PaySlipExpense[]) {
  return slips.filter((slip) => Number(slip.amount) > 0).map((slip) => ({
    id: `payslip-${slip.slip_id}-${slip.pay_method}`,
    entryType: "expense" as const,
    source: "payroll" as const,
    occurredAt: `${slip.pay_date}T00:00:00`,
    category: "ຄ່າພະນັກງານ",
    title: `ໃບຈ່າຍເງິນເດືອນ ${slip.pr_no}`,
    amount: Number(slip.amount),
    paymentMethod: slip.pay_method,
    referenceCode: slip.pr_no,
    note: `${slip.month_key} • ${slip.people} ຄົນ`,
    orderCode: null,
    customerPhone: null,
    factoryBillCode: null,
    createdByName: slip.paid_by_name || null,
    isManual: false,
  }));
}
