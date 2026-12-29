// Months closed in the old payroll. Its pages are retired; the stored months are
// still read by the personnel pages, income-expense and profit split.

export type PayrollMonth = { month_key: string; status: "draft" | "closed" };

export type PayrollRunEntry = {
  id: string;
  employee_code: string;
  full_name: string;
  department: string;
  position: string;
  base_salary: number;
  overtime_hours: number;
  overtime_rate: number;
  attendance_bonus: number;
  commission: number;
  allowance: number;
  late_penalty: number;
  leave_penalty: number;
  social_security: number;
  tax: number;
  other_deduction: number;
  overtimePay: number;
  grossIncome: number;
  totalDeduction: number;
  netSalary: number;
  payment_date?: string;
  cancelled_at?: string;
  cancelled_by_name?: string;
};

export type PayrollRun = {
  id: string;
  month_key: string;
  revision: number;
  payment_date: string;
  closed_by_name: string;
  entries: PayrollRunEntry[];
};

export const payrollHistoryMigration = "20261015_create_payroll_month_history.sql";

/** Today's date in Laos, YYYY-MM-DD. */
export function payrollToday(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Vientiane", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
