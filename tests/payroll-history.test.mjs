import assert from "node:assert/strict";
import test from "node:test";
import { payrollCancellationMigration, payrollHistoryError, payrollRecloseMigration, payrollRecoverableEmployees, payrollRunRows, payrollToday } from "../lib/payroll-history.ts";

test("payable payroll rows exclude cancellations without altering frozen snapshots", () => {
  const active = { id: "active", netSalary: 123.45 };
  const cancelled = { id: "cancelled", netSalary: 678.9, cancelled_at: "2026-12-01T05:00:00Z", cancelled_by_name: "Accountant" };
  const run = { entries: [active, cancelled] };
  const before = structuredClone(run);
  assert.deepEqual(payrollRunRows(run), [active]);
  assert.deepEqual(run, before);
  assert.deepEqual(payrollRunRows({ entries: [cancelled] }), []);
  assert.deepEqual(payrollRunRows(null), []);
});

test("the today shortcut uses the Laos calendar date and identifies missing reclosing support", () => {
  assert.equal(payrollToday(new Date("2026-11-30T18:00:00Z")), "2026-12-01");
  assert.match(payrollHistoryError({ message: "Could not find public.reclose_payroll_run_employee in the schema cache" }, payrollRecloseMigration), /20261201_reclose_payroll_on_date\.sql/);
});

test("a missing cancellation RPC identifies its migration and preserves other errors", () => {
  assert.match(payrollHistoryError({ message: "Could not find public.cancel_payroll_run_employee in the schema cache" }, payrollCancellationMigration), /20261201_cancel_payroll_run_employee\.sql/);
  assert.equal(payrollHistoryError({ message: "Payroll access denied" }, payrollCancellationMigration), "Payroll access denied");
});

test("a reopened cancelled month offers recovery only for inactive employees from the latest cancelled snapshot", () => {
  const inactive = { id: "recover", is_active: false };
  const active = { id: "active", is_active: true };
  const unrelated = { id: "inactive-template", is_active: false };
  const history = { period: { status: "draft", draft_employees: [inactive, active, unrelated] },
    run: { entries: [{ id: inactive.id, cancelled_at: "2026-12-01T05:00:00Z" },
      { id: active.id, cancelled_at: "2026-12-01T05:00:00Z" }, { id: "deleted", cancelled_at: "2026-12-01T05:00:00Z" }] } };
  const original = structuredClone(history);
  assert.deepEqual(payrollRecoverableEmployees(history), [inactive]);
  assert.deepEqual(history, original);
  assert.deepEqual(payrollRecoverableEmployees({ ...history, period: { ...history.period, status: "closed" } }), []);
  assert.deepEqual(payrollRecoverableEmployees({ ...history, run: null }), []);
  assert.deepEqual(payrollRecoverableEmployees(null), []);
});
