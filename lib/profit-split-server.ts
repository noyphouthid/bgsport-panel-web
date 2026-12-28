import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPayrollExpenseRows, buildPaySlipExpenseRows, fetchPayrollExpenseRuns, fetchPaySlipExpenses } from "@/lib/payroll-expenses";
import { countsTowardProfit, type ProfitRecognitionFields } from "@/lib/profit-recognition";
import { fetchAllReportRows } from "@/lib/report-query";
import { PROFIT_SPLIT_SLIP_BUCKET, SLIP_MAX_BYTES, SLIP_TYPES, monthTimestampRange, type NetProfitBreakdown } from "@/lib/profit-split";

type OrderProfitRow = ProfitRecognitionFields & { net_total: number | null; factory_cost: number | null };

const isMissingTable = (message: string | undefined) => /Could not find the table|does not exist/.test(message || "");

/**
 * A month's net profit, figured the way the income-expense report figures
 * "ກຳໄລຈິງ": profit of orders recognized in the month, less the month's
 * recorded expenses and closed payroll. Other recorded income is not added,
 * just as that report does not add it.
 */
export async function computeMonthNetProfit(db: SupabaseClient, monthKey: string): Promise<{ breakdown: NetProfitBreakdown; warnings: string[] }> {
  const { start, endExclusive } = monthTimestampRange(monthKey);
  const [orders, expenses, payroll, paySlips] = await Promise.all([
    fetchAllReportRows<OrderProfitRow>((from, to) => db
      .from("orders")
      .select("id,net_total,factory_cost,profit_recognized_at,exclude_profit")
      .gte("profit_recognized_at", start)
      .lt("profit_recognized_at", endExclusive)
      .order("id")
      .range(from, to)),
    fetchAllReportRows<{ amount: number | null }>((from, to) => db
      .from("income_expense_entries")
      .select("id,amount")
      .eq("entry_type", "expense")
      .gte("entry_date", start)
      .lt("entry_date", endExclusive)
      .order("id")
      .range(from, to)),
    fetchPayrollExpenseRuns(db),
    fetchPaySlipExpenses(db, "server"),
  ]);
  if (orders.error) throw new Error(orders.error.message);
  if (paySlips.error) throw new Error(paySlips.error.message);

  const warnings: string[] = [];
  if (expenses.error && !isMissingTable(expenses.error.message)) throw new Error(expenses.error.message);
  if (expenses.error) warnings.push("ຍັງບໍ່ມີຕາຕະລາງລາຍຈ່າຍ (income_expense_entries) ຈຶ່ງບໍ່ໄດ້ຫັກລາຍຈ່າຍ");
  if (payroll.error && !isMissingTable(payroll.error.message)) throw new Error(payroll.error.message);
  if (payroll.error) warnings.push("ຍັງບໍ່ມີປະຫວັດເງິນເດືອນ ຈຶ່ງບໍ່ໄດ້ຫັກເງິນເດືອນ");

  const counted = (orders.data ?? []).filter((order) => order.profit_recognized_at && countsTowardProfit(order));
  const recognized = counted.reduce((sum, order) => sum + (Number(order.net_total) || 0) - (Number(order.factory_cost) || 0), 0);
  const manualExpense = (expenses.data ?? []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  // Payroll rows are dated by their payment date, as the income-expense report dates them.
  const payrollExpense = [...buildPayrollExpenseRows(payroll.data ?? []), ...buildPaySlipExpenseRows(paySlips.data ?? [])]
    .filter((row) => row.occurredAt.slice(0, 7) === monthKey)
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

  const round = (value: number) => Math.round(value);
  return {
    breakdown: {
      recognized_profit_lak: round(recognized),
      recognized_order_count: counted.length,
      manual_expense_lak: round(manualExpense),
      payroll_expense_lak: round(payrollExpense),
      net_profit_lak: round(recognized) - round(manualExpense) - round(payrollExpense),
    },
    warnings,
  };
}

/**
 * Whether a month's salaries are done: closed in the old payroll, or paid with
 * slips, no draft left and every active employee paid. Null when unknown.
 */
export async function isPayrollDone(db: SupabaseClient, monthKey: string): Promise<boolean | null> {
  const old = await db.from("payroll_months").select("status").eq("month_key", monthKey).maybeSingle();
  if (!old.error && old.data?.status === "closed") return true;
  const [paid, drafts, employees] = await Promise.all([
    db.from("hr_pay_lines").select("employee_id").eq("month_key", monthKey).eq("paid", true).is("cancelled_at", null),
    db.from("hr_pay_slips").select("id").eq("month_key", monthKey).eq("status", "draft").limit(1),
    db.from("hr_employees").select("id,start_date,end_date").eq("is_active", true),
  ]);
  if (paid.error || drafts.error || employees.error) return old.error ? null : false;
  const ids = new Set(paid.data.map((row) => row.employee_id));
  const worked = employees.data.filter((row) => (row.start_date ?? "").slice(0, 7) <= monthKey && (!row.end_date || row.end_date.slice(0, 7) >= monthKey));
  return ids.size > 0 && !drafts.data.length && worked.every((row) => ids.has(row.id));
}

/** A slip image from a multipart form, or null when none was sent. */
export function readSlipFile(form: FormData, field = "slip"): File | null {
  const value = form.get(field);
  if (!value || typeof value === "string" || value.size === 0) return null;
  if (!(value.type in SLIP_TYPES)) throw new SlipError("ຮອງຮັບສະເພາະຮູບ JPG, PNG ຫຼື WEBP");
  if (value.size > SLIP_MAX_BYTES) throw new SlipError("ຮູບໃຫຍ່ເກີນ 5 MB");
  return value;
}

export class SlipError extends Error {}

/** Store a slip in the private bucket; returns its path. */
export async function uploadSlip(db: SupabaseClient, folder: "transfers" | "movements", file: File, dateKey: string) {
  const extension = SLIP_TYPES[file.type as keyof typeof SLIP_TYPES];
  const path = `${folder}/${dateKey.slice(0, 7)}/${crypto.randomUUID()}.${extension}`;
  const { error } = await db.storage.from(PROFIT_SPLIT_SLIP_BUCKET).upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeSlips(db: SupabaseClient, paths: (string | null | undefined)[]) {
  const list = paths.filter((path): path is string => Boolean(path));
  if (list.length) await db.storage.from(PROFIT_SPLIT_SLIP_BUCKET).remove(list);
}
