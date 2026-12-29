import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as personnel from "../lib/personnel.ts";

function loadTs(path, dependencies = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => dependencies[name], compiled, compiled.exports);
  return compiled.exports;
}
const pay = loadTs("../lib/pay-slips.ts", { "@/lib/personnel": personnel });
const { buildPaySlipExpenseRows, fetchPaySlipExpenses } = loadTs("../lib/payroll-expenses.ts", { "@/lib/report-query": loadTs("../lib/report-query.ts") });

const uuid = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const line = (over = {}) => ({ id: "l1", employee_id: uuid(1), employee_code: "PT01", base_salary: 100, overtime_pay: 0, overtime_hours: 0, overtime_rate: 0, items: [], social_security: 0, tax: 0, gross: 100, deduction: 0, net: 100, cancelled_at: null, ...over });
const slip = (over = {}) => ({ id: "s1", status: "paid", month_key: "2026-12", lines: [line()], ...over });
const entry = { id: uuid(1), employee_code: "PT01", full_name: "One", department: " Pattern ", position: "", base_salary: 1000, overtime_hours: 2, overtime_rate: 50, overtimePay: 100, attendance_bonus: 30, commission: 0, allowance: 0, late_penalty: 10, leave_penalty: 0, social_security: 5, tax: 7, other_deduction: 0, grossIncome: 1130, totalDeduction: 22, netSalary: 1108 };
const oldRun = (over = {}) => ({ id: "r", month_key: "2026-10", revision: 1, payment_date: "2026-11-02", entries: [entry], ...over });

test("line totals add OT and benefits, take off deductions and round to two decimals", () => {
  assert.deepEqual(pay.lineTotals({ base_salary: 4500000, overtime_hours: 10.5, overtime_rate: 20001 }, [{ kind: "add", amount: 800000 }, { kind: "deduct", amount: 100000 }]),
    { overtime_pay: 210010.5, gross: 5510010.5, deduction: 100000, net: 5410010.5 });
});

test("months closed in the old payroll keep their stored totals and latest revision", () => {
  const [old, ...rest] = pay.oldRunsToSlips([oldRun({ entries: [] }), oldRun({ revision: 2, entries: [entry, { ...entry, id: uuid(2), cancelled_at: "2026-11-03", payment_date: "2026-11-05" }] })]);
  assert.equal(rest.length, 0);
  assert.equal(old.old, true);
  assert.deepEqual([old.period_start, old.period_end], ["2026-10-01", "2026-10-31"]);
  assert.deepEqual([old.lines[0].gross, old.lines[0].deduction, old.lines[0].net, old.lines[0].department_name], [1130, 22, 1108, "Pattern"]);
  assert.equal(pay.paidLines(old).length, 1);
  assert.equal(old.lines[1].pay_date, "2026-11-05");
  const rows = pay.slipRows(old.lines[0]);
  assert.equal(rows.income.reduce((sum, row) => sum + row.amount, 0), 1130);
  assert.equal(rows.deductions.reduce((sum, row) => sum + row.amount, 0), 22);
});

test("year to date covers paid months up to this one, old payroll included, this line once", () => {
  const slips = [
    slip(), slip({ id: "s2", status: "draft", month_key: "2026-11", lines: [line({ id: "d" })] }),
    slip({ id: "s3", month_key: "2026-11", lines: [line({ id: "x", cancelled_at: "2026-11-30" })] }),
    slip({ id: "s4", month_key: "2025-12", lines: [line({ id: "y" })] }), ...pay.oldRunsToSlips([oldRun()]),
  ];
  assert.deepEqual(pay.yearToDate(slips, slips[0].lines[0], "2026-12"), { gross: 1230, tax: 7, social_security: 5, other: 10 });
  assert.equal(pay.yearToDate(slips, line({ id: "new" }), "2026-09").gross, 100);
});

test("someone paid in either system counts as paid that month", () => {
  const isPaid = pay.paidInMonth(pay.oldRunsToSlips([oldRun()]), "2026-10");
  assert.equal(isPaid({ id: uuid(1), employee_code: "other" }), true);
  assert.equal(isPaid({ id: uuid(9), employee_code: " pt01" }), true);
  assert.equal(isPaid({ id: uuid(9), employee_code: "PT09" }), false);
  assert.equal(pay.paidInMonth([slip({ status: "draft" })], "2026-12")({ id: uuid(1), employee_code: "PT01" }), false);
});

test("a slip needs dates, a title and each employee once; confirming needs a pay method", () => {
  const row = { employee_id: uuid(1), department_id: null, base_salary: 100, overtime_hours: 0, overtime_rate: 0, pay_method: null, items: [] };
  const input = { pay_date: "2026-12-30", due_date: "2026-12-30", period_start: "2026-12-01", period_end: "2026-12-31", title: " T ", tags: ["a", "a"], lines: [row] };
  const { value } = pay.validatePaySlip(input, false);
  assert.equal(value.slip.title, "T");
  assert.deepEqual(value.slip.tags, ["a"]);
  assert.ok(pay.validatePaySlip(input, true).error);
  assert.ok(pay.validatePaySlip({ ...input, lines: [{ ...row, pay_method: "cash" }] }, true).value);
  for (const bad of [{ pay_date: "2026-02-30" }, { period_end: "2026-11-30" }, { title: "" }, { lines: [] }, { lines: [row, row] }, { lines: [{ ...row, base_salary: -1 }] },
    { lines: [{ ...row, overtime_hours: 1000 }] }, { lines: [{ ...row, items: [{ benefit_id: uuid(3), amount: 0 }] }] }]) {
    assert.ok(pay.validatePaySlip({ ...input, ...bad }, false).error, JSON.stringify(bad));
  }
});

test("the summary adds both systems by month and department, drafts apart and no names", () => {
  const rows = pay.summarize([
    slip({ lines: [line({ department_name: "A", pay_method: "cash" }), line({ id: "b", department_name: "A", pay_method: "transfer", cancelled_at: "x" }), line({ id: "c", department_name: null, pay_method: "transfer", net: 50 })] }),
    slip({ id: "d", status: "draft", lines: [line({ department_name: "A" })] }), slip({ id: "e", status: "cancelled" }), ...pay.oldRunsToSlips([oldRun()]),
  ]);
  assert.deepEqual(rows.map((row) => [row.month_key, row.department, row.count, row.net, row.cash, row.transfer, row.unknown, row.draft]),
    [["2026-10", "Pattern", 1, 1108, 0, 0, 1108, 0], ["2026-12", "A", 1, 100, 100, 0, 0, 100], ["2026-12", "ບໍ່ມີພະແນກ", 1, 50, 0, 50, 0, 0]]);
  assert.equal(pay.addSummary(rows).net, 1258);
  assert.ok(!JSON.stringify(rows).includes("One"));
});

test("month helpers handle year ends", () => {
  assert.equal(pay.nextMonth("2026-12"), "2027-01");
  assert.deepEqual(pay.monthsBack("2027-01", 3), ["2027-01", "2026-12", "2026-11"]);
  assert.equal(pay.monthBounds("2028-02").end, "2028-02-29");
  assert.equal(pay.prNumber(123456), "PR123456");
});

test("expense rows carry the PR number and method but no employee names", () => {
  const [row] = buildPaySlipExpenseRows([{ slip_id: "s", pr_no: "PR00001", month_key: "2026-12", pay_date: "2026-12-30", paid_by_name: "QA", pay_method: "cash", people: 2, amount: 500 }]);
  assert.deepEqual([row.occurredAt, row.amount, row.paymentMethod, row.title, row.note], ["2026-12-30T00:00:00", 500, "cash", "ໃບຈ່າຍເງິນເດືອນ PR00001", "2026-12 • 2 ຄົນ"]);
});

test("a missing migration means no slips, any other error is reported", async () => {
  const client = (message) => {
    const query = { select: () => query, order: () => query, range: () => Promise.resolve({ data: null, error: { message } }) };
    return { rpc: () => query, from: () => query };
  };
  assert.deepEqual(await fetchPaySlipExpenses(client("Could not find the function public.hr_payroll_expenses without parameters in the schema cache"), "browser"), { data: [], error: null });
  assert.equal((await fetchPaySlipExpenses(client("permission denied for function hr_payroll_expenses"), "browser")).error.message, "permission denied for function hr_payroll_expenses");
});

test("pay slip errors are explained", () => {
  assert.match(personnel.personnelError("hr_already_paid:One, Two"), /One, Two/);
  assert.match(personnel.personnelError("Could not find the table 'public.hr_pay_slips' in the schema cache"), /20261231_pay_slips\.sql/);
  assert.match(personnel.personnelError("Could not find the table 'public.hr_employees' in the schema cache"), /20261229_personnel\.sql/);
});
