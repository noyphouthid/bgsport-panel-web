import type { PayrollRunEntry } from "@/lib/payroll-history";
import { isAmount, isDate, isUuid, type Benefit, type BenefitKind, type Department, type EmployeeBenefit, type PayMethod } from "@/lib/personnel";

// Pay slips (PR00001...) and the arithmetic shared by the form, the statement
// and the printed slip. hr_save_pay_slip repeats the totals when it stores them.

export type PayItem = { benefit_id: string | null; code: string; name: string; kind: BenefitKind; amount: number };
export type PayLine = {
  id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  department_id: string | null;
  department_name: string | null;
  job_title: string | null;
  note: string | null;
  base_salary: number;
  overtime_hours: number;
  overtime_rate: number;
  overtime_pay: number;
  items: PayItem[];
  social_security: number;
  tax: number;
  gross: number;
  /** Everything taken off, tax and social security included. */
  deduction: number;
  net: number;
  /** Null on months closed in the old payroll, which did not record it. */
  pay_method: PayMethod | null;
  bank_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  /** Set only where an old month paid one employee on another day. */
  pay_date?: string;
};
export type PaySlip = {
  id: string;
  pr_no: string;
  status: "draft" | "paid" | "cancelled";
  month_key: string;
  department_id: string | null;
  pay_date: string;
  due_date: string;
  period_start: string;
  period_end: string;
  title: string;
  tags: string[];
  note: string | null;
  version: number;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  lines: PayLine[];
  /** A month closed in the old payroll: read-only here. */
  old?: boolean;
};
export type PayEmployee = {
  id: string;
  employee_code: string;
  full_name: string;
  department_id: string | null;
  job_title: string | null;
  start_date: string | null;
  end_date: string | null;
  base_salary: number;
  overtime_rate: number;
  pay_method: PayMethod | null;
  bank_name: string | null;
  is_active: boolean;
  benefits: EmployeeBenefit[];
};
export type PayrollData = {
  year: string;
  slips: PaySlip[];
  employees: PayEmployee[];
  departments: Department[];
  benefits: Benefit[];
  nextNo: string;
};

/** What the form sends for one employee. */
export type LineInput = {
  employee_id: string;
  department_id: string | null;
  job_title: string | null;
  note: string | null;
  base_salary: number;
  overtime_hours: number;
  overtime_rate: number;
  pay_method: PayMethod | null;
  items: EmployeeBenefit[];
};
export type SlipInput = Pick<PaySlip, "department_id" | "pay_date" | "due_date" | "period_start" | "period_end" | "title" | "tags" | "note">;

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const sum = (values: number[]) => money(values.reduce((total, value) => total + value, 0));

export const prNumber = (number: number) => `PR${String(number).padStart(5, "0")}`;
export const monthLabel = (monthKey: string) => `${Number(monthKey.slice(5, 7))} / ${monthKey.slice(0, 4)}`;
/** 2026-12-30 -> 30/12/2026 */
export const dayLabel = (date: string) => date.slice(0, 10).split("-").reverse().join("/");

export function monthBounds(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}` };
}

export const nextMonth = (monthKey: string) => new Date(Date.UTC(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** `count` months ending at `monthKey`, newest first. */
export function monthsBack(monthKey: string, count: number) {
  const [year, month] = monthKey.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => new Date(Date.UTC(year, month - 1 - index, 1)).toISOString().slice(0, 7));
}

export function lineTotals(line: Pick<LineInput, "base_salary" | "overtime_hours" | "overtime_rate">, items: readonly Pick<PayItem, "kind" | "amount">[]) {
  const overtime_pay = money(line.overtime_hours * line.overtime_rate);
  const gross = sum([line.base_salary, overtime_pay, ...items.filter((item) => item.kind === "add").map((item) => item.amount)]);
  const deduction = sum(items.filter((item) => item.kind === "deduct").map((item) => item.amount));
  return { overtime_pay, gross, deduction, net: money(gross - deduction) };
}

export function totals(lines: readonly PayLine[]) {
  const add = (pick: (line: PayLine) => number) => sum(lines.map(pick));
  return {
    count: lines.length,
    base: add((line) => line.base_salary),
    added: add((line) => line.gross - line.base_salary),
    deduction: add((line) => line.deduction),
    net: add((line) => line.net),
  };
}

/** Lines that were really paid: on a paid slip and not cancelled. */
export const paidLines = (slip: PaySlip) => (slip.status === "paid" ? slip.lines.filter((line) => !line.cancelled_at) : []);
export const openLines = (slip: PaySlip) => slip.lines.filter((line) => !line.cancelled_at);

/** Employees paid in a month, by id and by code (an old record may have another id). */
export function paidInMonth(slips: readonly PaySlip[], monthKey: string) {
  const lines = slips.filter((slip) => slip.month_key === monthKey).flatMap(paidLines);
  const ids = new Set(lines.map((line) => line.employee_id));
  const codes = new Set(lines.map((line) => line.employee_code.trim().toLowerCase()));
  return (employee: Pick<PayEmployee, "id" | "employee_code">) => ids.has(employee.id) || codes.has(employee.employee_code.trim().toLowerCase());
}

/** The slip's year-to-date row: paid months of that year up to this one, this line included. */
export function yearToDate(slips: readonly PaySlip[], line: PayLine, monthKey: string) {
  const earlier = slips.filter((slip) => slip.month_key.slice(0, 4) === monthKey.slice(0, 4) && slip.month_key <= monthKey)
    .flatMap(paidLines).filter((row) => row.employee_id === line.employee_id && row.id !== line.id);
  const rows = [...earlier, line];
  return {
    gross: sum(rows.map((row) => row.gross)),
    tax: sum(rows.map((row) => row.tax)),
    social_security: sum(rows.map((row) => row.social_security)),
    other: sum(rows.map((row) => row.deduction - row.tax - row.social_security)),
  };
}

/** One row per item actually paid or deducted. */
export function slipRows(line: PayLine) {
  const hours = line.overtime_hours.toLocaleString("en-US");
  const income = [
    { label: "ເງິນເດືອນພື້ນຖານ", amount: line.base_salary },
    ...(line.overtime_pay ? [{ label: `OT ${hours} ຊມ. × ${line.overtime_rate.toLocaleString("en-US")}`, amount: line.overtime_pay }] : []),
    ...line.items.filter((item) => item.kind === "add").map((item) => ({ label: item.name, amount: item.amount })),
  ];
  const deductions = [
    ...line.items.filter((item) => item.kind === "deduct").map((item) => ({ label: item.name, amount: item.amount })),
    { label: "ປະກັນສັງຄົມ", amount: line.social_security },
    { label: "ອາກອນ", amount: line.tax },
  ].filter((row) => row.amount);
  return { income, deductions };
}

export const NO_DEPARTMENT = "ບໍ່ມີພະແນກ";
export type SummaryRow = {
  month_key: string; department: string; count: number; base: number; added: number; deduction: number; net: number;
  cash: number; transfer: number; unknown: number; draft: number;
};

/** Totals per month and department, without anyone's name or own salary row. */
export function summarize(slips: readonly PaySlip[]): SummaryRow[] {
  const groups = new Map<string, { month_key: string; department: string; paid: PayLine[]; draft: PayLine[] }>();
  for (const slip of slips) {
    const draft = slip.status === "draft";
    for (const line of draft ? slip.lines : paidLines(slip)) {
      const department = line.department_name || NO_DEPARTMENT, key = `${slip.month_key}|${department}`;
      const group = groups.get(key) ?? { month_key: slip.month_key, department, paid: [], draft: [] };
      group[draft ? "draft" : "paid"].push(line);
      groups.set(key, group);
    }
  }
  const net = (lines: PayLine[]) => totals(lines).net;
  return [...groups.values()].map(({ month_key, department, paid, draft }) => ({
    month_key, department, ...totals(paid), draft: net(draft),
    cash: net(paid.filter((line) => line.pay_method === "cash")), transfer: net(paid.filter((line) => line.pay_method === "transfer")),
    unknown: net(paid.filter((line) => !line.pay_method)),
  })).sort((a, b) => a.month_key.localeCompare(b.month_key) || a.department.localeCompare(b.department));
}

const SUMMED = ["count", "base", "added", "deduction", "net", "cash", "transfer", "unknown", "draft"] as const;
export const addSummary = (rows: readonly SummaryRow[]) =>
  Object.fromEntries(SUMMED.map((key) => [key, sum(rows.map((row) => row[key]))])) as Pick<SummaryRow, typeof SUMMED[number]>;

type OldRun = { id: string; month_key: string; revision: number; payment_date: string; entries: PayrollRunEntry[] };

/** Months closed in the old payroll, latest revision, shown with their stored totals. */
export function oldRunsToSlips(runs: readonly OldRun[]): PaySlip[] {
  const latest = new Map<string, OldRun>();
  for (const run of runs) if (run.revision > (latest.get(run.month_key)?.revision ?? 0)) latest.set(run.month_key, run);
  return [...latest.values()].map((run) => {
    const bounds = monthBounds(run.month_key);
    const item = (code: string, name: string, kind: BenefitKind, amount: number): PayItem => ({ benefit_id: null, code, name, kind, amount: Number(amount) || 0 });
    return {
      id: `old:${run.month_key}`, pr_no: "-", status: "paid", month_key: run.month_key, department_id: null,
      pay_date: run.payment_date, due_date: run.payment_date, period_start: bounds.start, period_end: bounds.end,
      title: `ເງິນເດືອນ ເດືອນ ${monthLabel(run.month_key)}`, tags: [], note: null, version: run.revision,
      cancelled_at: null, cancelled_by_name: null, cancel_reason: null, old: true,
      lines: run.entries.map((entry) => ({
        id: `old:${run.month_key}:${entry.id}`, employee_id: entry.id, employee_code: entry.employee_code, full_name: entry.full_name,
        department_id: null, department_name: entry.department?.trim() || null, job_title: entry.position || null, note: null,
        base_salary: Number(entry.base_salary) || 0, overtime_hours: Number(entry.overtime_hours) || 0, overtime_rate: Number(entry.overtime_rate) || 0,
        overtime_pay: Number(entry.overtimePay) || 0,
        items: [
          item("", "ເບ້ຍຂະຫຍັນ", "add", entry.attendance_bonus), item("", "ຄອມມິດຊັນ", "add", entry.commission),
          item("", "ເງິນເພີ່ມ / ຄ່າຊ່ວຍເຫຼືອ", "add", entry.allowance), item("", "ຫັກມາສາຍ", "deduct", entry.late_penalty),
          item("", "ຫັກລາຂາດ", "deduct", entry.leave_penalty), item("", "ລາຍການຫັກອື່ນ", "deduct", entry.other_deduction),
        ].filter((row) => row.amount),
        social_security: Number(entry.social_security) || 0, tax: Number(entry.tax) || 0,
        gross: Number(entry.grossIncome) || 0, deduction: Number(entry.totalDeduction) || 0, net: Number(entry.netSalary) || 0,
        pay_method: null, bank_name: null, cancelled_at: entry.cancelled_at || null, cancelled_by_name: entry.cancelled_by_name || null,
        cancel_reason: null, pay_date: entry.payment_date || run.payment_date,
      })),
    };
  });
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function validatePaySlip(input: Record<string, unknown>, confirm: boolean): { value: { slip: SlipInput; lines: LineInput[] } } | { error: string } {
  const dates = [input.pay_date, input.due_date, input.period_start, input.period_end].map(text);
  if (!dates.every(isDate)) return { error: "ກະລຸນາເລືອກວັນທີໃຫ້ຄົບ" };
  const [pay_date, due_date, period_start, period_end] = dates;
  if (period_end < period_start) return { error: "ວັນທີສິ້ນສຸດຕ້ອງບໍ່ກ່ອນວັນທີເລີ່ມຕົ້ນ" };
  const title = text(input.title);
  if (!title) return { error: "ກະລຸນາປ້ອນຫົວຂໍ້" };
  const note = text(input.note);
  const tags = [...new Set((Array.isArray(input.tags) ? input.tags : []).map(text).filter(Boolean))];
  if (title.length > 200 || note.length > 1000 || tags.length > 20 || tags.some((tag) => tag.length > 40)) return { error: "ຂໍ້ຄວາມຍາວເກີນໄປ" };
  if (input.department_id && !isUuid(input.department_id)) return { error: "ພະແນກບໍ່ຖືກຕ້ອງ" };

  const rows = Array.isArray(input.lines) ? input.lines as Record<string, unknown>[] : [];
  if (!rows.length) return { error: "ກະລຸນາເພີ່ມພະນັກງານຢ່າງໜ້ອຍ 1 ຄົນ" };
  if (rows.length > 500) return { error: "ພະນັກງານຫຼາຍເກີນ 500 ຄົນ" };
  const lines: LineInput[] = [];
  for (const [index, row] of rows.entries()) {
    const at = `ແຖວ ${index + 1}: `;
    if (!row || !isUuid(row.employee_id)) return { error: `${at}ກະລຸນາເລືອກພະນັກງານ` };
    if (lines.some((line) => line.employee_id === row.employee_id)) return { error: `${at}ເລືອກພະນັກງານຊ້ຳກັນ` };
    if (row.department_id && !isUuid(row.department_id)) return { error: `${at}ພະແນກບໍ່ຖືກຕ້ອງ` };
    if (!isAmount(row.base_salary) || !isAmount(row.overtime_rate)) return { error: `${at}ຈຳນວນເງິນບໍ່ຖືກຕ້ອງ` };
    if (!isAmount(row.overtime_hours) || row.overtime_hours > 744) return { error: `${at}ຊົ່ວໂມງ OT ບໍ່ຖືກຕ້ອງ` };
    const pay_method = row.pay_method === "cash" || row.pay_method === "transfer" ? row.pay_method : null;
    if (confirm && !pay_method) return { error: `${at}ກະລຸນາເລືອກວິທີຊຳລະ` };
    const items: EmployeeBenefit[] = [];
    for (const item of Array.isArray(row.items) ? row.items as Record<string, unknown>[] : []) {
      if (!isUuid(item?.benefit_id)) return { error: `${at}ກະລຸນາເລືອກຜົນປະໂຫຍດ` };
      if (!isAmount(item.amount) || item.amount <= 0) return { error: `${at}ກະລຸນາປ້ອນຈຳນວນຂອງຜົນປະໂຫຍດ` };
      if (items.some((other) => other.benefit_id === item.benefit_id)) return { error: `${at}ເລືອກຜົນປະໂຫຍດຊ້ຳກັນ` };
      items.push({ benefit_id: item.benefit_id, amount: item.amount });
    }
    const job_title = text(row.job_title), lineNote = text(row.note);
    if (job_title.length > 120 || lineNote.length > 1000) return { error: `${at}ຂໍ້ຄວາມຍາວເກີນໄປ` };
    lines.push({
      employee_id: row.employee_id, department_id: (row.department_id as string) || null, job_title: job_title || null, note: lineNote || null,
      base_salary: row.base_salary, overtime_hours: row.overtime_hours, overtime_rate: row.overtime_rate, pay_method, items,
    });
  }
  return { value: { slip: { department_id: (input.department_id as string) || null, pay_date, due_date, period_start, period_end, title, tags, note: note || null }, lines } };
}
