// Isolated PostgreSQL checks. No production credentials or connections.
// node scripts/verify-payroll-history.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
let checks = 0;
const check = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks += 1; };
await db.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  create function auth.jwt() returns jsonb language sql stable as
    'select coalesce(nullif(current_setting(''request.jwt.claims'',true),''''),''{}'')::jsonb';
  grant usage on schema auth to anon, authenticated;
  create table public.users(id uuid primary key default gen_random_uuid(), auth_user_id uuid, full_name text,
    email text, role text, is_active boolean, permission_settings jsonb default '{}');
`);
await db.exec(await readFile(new URL("../supabase/migrations/20260331_create_payroll_employees.sql", import.meta.url), "utf8"));
// Supabase supplies table grants outside this legacy migration. Reproduce the
// read grant needed by the app's template queries in this isolated database.
await db.exec("grant select on public.payroll_employees to authenticated");
const migration = await readFile(new URL("../supabase/migrations/20261015_create_payroll_month_history.sql", import.meta.url), "utf8");
await db.exec(migration);
await db.exec(migration);
const cancellationMigration = await readFile(new URL("../supabase/migrations/20261201_cancel_payroll_run_employee.sql", import.meta.url), "utf8");
await db.exec(cancellationMigration);
await db.exec(cancellationMigration);
const recloseMigration = await readFile(new URL("../supabase/migrations/20261201_reclose_payroll_on_date.sql", import.meta.url), "utf8");
await db.exec(recloseMigration);
await db.exec(recloseMigration);
const recoveryMigration = await readFile(new URL("../supabase/migrations/20261201_recover_payroll_month.sql", import.meta.url), "utf8");
await db.exec(recoveryMigration);
await db.exec(recoveryMigration);
checks += 1;
const manager = "00000000-0000-4000-8000-000000000001";
const accountant = "00000000-0000-4000-8000-000000000002";
const staff = "00000000-0000-4000-8000-000000000003";
await db.query("insert into public.users(auth_user_id,full_name,email,role,is_active) values ($1,'Manager','manager@test.invalid','manager',true),($2,'Accountant','accountant@test.invalid','accountant',true),($3,'Staff','staff@test.invalid','staff',true)", [manager, accountant, staff]);
const employee = {
  id: "11111111-1111-4111-8111-111111111111", employee_code: "PT01", full_name: "Employee One", department: "Production", position: "Staff",
  working_days: 26, overtime_hours: 1.5, base_salary: 3990000, overtime_rate: 19183,
  attendance_bonus: 50000, commission: 10000, allowance: 20000,
  late_penalty: 1000, leave_penalty: 2000, social_security: 3000, tax: 4000, other_deduction: 5000, is_active: true,
};
async function as(role, subject, sql, params = []) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [subject || ""]);
  await db.exec(`set role ${role}`);
  return db.query(sql, params);
}
const manage = (sql, params = []) => as("authenticated", manager, sql, params);
const save = (month, rows) => manage("select public.save_payroll_month_employees($1,$2::jsonb)", [month, JSON.stringify(rows)]);
const month = async (key) => (await manage("select * from public.payroll_months where month_key=$1", [key])).rows[0];
async function close(key, date = `${key}-28`, expected) {
  return manage("select public.close_payroll_month($1,$2::date,$3::jsonb) as id", [key, date, JSON.stringify(expected ?? (await month(key)).draft_employees)]);
}
async function denied(role, subject, sql, params = []) {
  await assert.rejects(as(role, subject, sql, params)); checks += 1;
}

await save("2026-10", [employee, { ...employee, id: "22222222-2222-4222-8222-222222222222", employee_code: "INACTIVE", full_name: "Inactive Employee", is_active: false }]);
check((await month("2026-10")).status, "draft", "Draft persists in the database");
await close("2026-10", "2026-11-02");
const first = (await manage("select * from public.payroll_runs where month_key='2026-10'")).rows[0];
check(first.employee_count, 1, "Close includes active employees only");
check(first.payment_date.toISOString().slice(0, 10), "2026-11-02", "Payment date is separate from the salary month");
check(first.closed_by_name, "Manager", "Closing actor is derived from authentication");
check(first.entries[0].overtimePay, 28774.5, "SQL calculates fractional OT");
check(first.entries[0].netSalary, 4083774.5, "SQL snapshot includes all income and deductions");
check(first.entries[0].paymentStatus, "reviewing", "Review status is frozen");
check(Number(first.net_salary), 4083774.5, "Run total matches its employee entries");
check((await month("2026-10")).status, "closed", "Closed status survives a new read");
await denied("authenticated", manager, "select public.close_payroll_month('2026-10','2026-11-02',$1::jsonb)", [JSON.stringify((await month("2026-10")).draft_employees)]);
await assert.rejects(save("2026-10", [{ ...employee, base_salary: 999 }])); checks += 1;
await denied("authenticated", manager, "select public.remove_payroll_month_employee('2026-10',$1)", [employee.id]);

await save("2026-11", [{ ...employee, base_salary: 5000000, overtime_hours: 10 }]);
check((await month("2026-10")).draft_employees.find((row) => row.id === employee.id).base_salary, 3990000, "Another month cannot alter October's draft");
await close("2026-11");
const november = (await manage("select * from public.payroll_runs where month_key='2026-11'")).rows[0];
check(november.entries[0].netSalary, 5256830, "November records its own salary and OT");
check((await manage("select entries from public.payroll_runs where id=$1", [first.id])).rows[0].entries, first.entries, "October snapshot stays unchanged after template updates");

await manage("select public.reopen_payroll_month('2026-10')");
check((await month("2026-10")).status, "draft", "Reopening is persisted");
check((await manage("select count(*)::int as count from public.payroll_runs where month_key='2026-10'")).rows[0].count, 1, "Reopening keeps the previous run");
await save("2026-10", [{ ...employee, base_salary: 4000000 }]);
await close("2026-10");
const revisions = (await manage("select * from public.payroll_runs where month_key='2026-10' order by revision")).rows;
check(revisions.map((run) => run.revision), [1, 2], "Reclosing creates a second immutable revision");
check(revisions[0].entries, first.entries, "First revision remains byte-for-byte equivalent");
check(revisions[1].entries[0].base_salary, 4000000, "Second revision captures corrected pay");
await save("2026-12", [{ ...employee, base_salary: 6000000 }]);
await manage("select public.remove_payroll_month_employee('2026-12',$1)", [employee.id]);
check((await manage("select entries from public.payroll_runs where id=$1", [first.id])).rows[0].entries, first.entries, "Deleting an employee preserves past names, rates and totals");

// A failed import is atomic, including employee template writes.
await assert.rejects(save("2027-01", [employee, { ...employee, id: "33333333-3333-4333-8333-333333333333", employee_code: "INVALID", base_salary: -1 }])); checks += 1;
check(await month("2027-01"), undefined, "Invalid batch rolls back month creation");
check((await manage("select count(*)::int as count from public.payroll_employees where id=$1", [employee.id])).rows[0].count, 0, "Invalid batch rolls back earlier rows");
await denied("authenticated", manager, "select public.save_payroll_month_employees('2027-13',$1)", [JSON.stringify([employee])]);
await save("2027-02", [employee]);
await denied("authenticated", manager, "select public.close_payroll_month('2027-02','2027-02-28','[]')");
check((await month("2027-02")).status, "draft", "Stale preview cannot close newer data");
await manage("select public.remove_payroll_month_employee('2027-02',$1)", [employee.id]);
await denied("authenticated", manager, "select public.close_payroll_month('2027-02','2027-02-28',$1)", [JSON.stringify((await month("2027-02")).draft_employees)]);

// Cancellations append a revision, preserving frozen inputs, other employees,
// other months, employee templates, and the original closing/payment details.
const secondEmployee = { ...employee, id: "44444444-4444-4444-8444-444444444444", employee_code: "PT02", full_name: "Employee Two", base_salary: 8000000 };
await save("2027-03", [employee, secondEmployee]);
await close("2027-03", "2027-04-02");
const original = (await manage("select * from public.payroll_runs where month_key='2027-03'")).rows[0];
await save("2027-04", [{ ...employee, base_salary: 9000000 }]);
const aprilDraft = (await month("2027-04")).draft_employees;
const cancelSql = "select public.cancel_payroll_run_employee($1,$2,$3)";
await denied("authenticated", manager, cancelSql, ["2027-04", original.id, employee.id]);
await denied("authenticated", manager, cancelSql, ["2027-05", original.id, employee.id]);
check(await month("2027-05"), undefined, "Failed cancellation does not create a month");
await denied("authenticated", manager, cancelSql, ["2027-03", null, employee.id]);
await denied("authenticated", manager, cancelSql, ["2027-03", original.id, "99999999-9999-4999-8999-999999999999"]);
await denied("anon", null, cancelSql, ["2027-03", original.id, employee.id]);
await denied("authenticated", staff, cancelSql, ["2027-03", original.id, employee.id]);
await manage(cancelSql, ["2027-03", original.id, employee.id]);
let marchRuns = (await manage("select * from public.payroll_runs where month_key='2027-03' order by revision")).rows;
const cancelled = marchRuns[1];
check(marchRuns[0], original, "Cancellation leaves the original run untouched");
check(cancelled.revision, 2, "Cancellation creates a new revision");
check(cancelled.employee_count, 1, "Cancelled employee is excluded from payable employee count");
check(Number(cancelled.net_salary), original.entries[1].netSalary, "New total uses the other employee's frozen net pay");
check(Number(cancelled.gross_income), original.entries[1].grossIncome, "Gross total excludes cancelled pay");
check(Number(cancelled.total_deduction), original.entries[1].totalDeduction, "Deduction total excludes cancelled pay");
check(cancelled.payment_date, original.payment_date, "Cancellation preserves the payment date");
check(cancelled.closed_at, original.closed_at, "Cancellation preserves the original closing timestamp");
check(cancelled.closed_by_name, original.closed_by_name, "Cancellation preserves the closing actor");
check(cancelled.entries[0].cancelled_by_name, "Manager", "Cancellation records the authenticated actor");
check(typeof cancelled.entries[0].cancelled_at, "string", "Cancellation records its timestamp");
check(cancelled.entries[0].netSalary, original.entries[0].netSalary, "Cancelled amount remains available in history");
check(cancelled.entries[1], { ...original.entries[1], payment_date: original.payment_date.toISOString().slice(0, 10) }, "Other employees retain frozen pay and their original payment date");
check((await month("2027-03")).draft_employees.find(row => row.id === employee.id).is_active, false, "Cancellation excludes the employee from this month's draft");
check((await month("2027-04")).draft_employees, aprilDraft, "Cancellation does not alter another month's draft");
const currentTemplate = (await manage("select * from public.payroll_employees where id=$1", [employee.id])).rows[0];
check(currentTemplate.is_active, true, "Cancellation does not disable the employee template");
check(Number(currentTemplate.base_salary), 9000000, "Cancellation does not overwrite a newer employee template");
await denied("authenticated", manager, cancelSql, ["2027-03", original.id, secondEmployee.id]);
await denied("authenticated", manager, cancelSql, ["2027-03", cancelled.id, employee.id]);
check((await manage("select count(*)::int as count from public.payroll_runs where month_key='2027-03'")).rows[0].count, 2, "Stale and duplicate cancellations do not create revisions");
await manage(cancelSql, ["2027-03", cancelled.id, secondEmployee.id]);
marchRuns = (await manage("select * from public.payroll_runs where month_key='2027-03' order by revision")).rows;
const emptyRun = marchRuns[2];
check(emptyRun.employee_count, 0, "The last payable employee can be cancelled");
check([emptyRun.gross_income, emptyRun.total_deduction, emptyRun.net_salary].map(Number), [0, 0, 0], "Fully cancelled month has zero totals");
check(emptyRun.entries.every(row => row.cancelled_at), true, "Fully cancelled month retains all cancelled entries");
check((await month("2027-03")).status, "closed", "Cancellation does not reopen the month or affect other employees");
await manage("select public.reopen_payroll_month('2027-03')");
await assert.rejects(close("2027-03")); checks += 1;
await save("2027-03", [employee]);
await close("2027-03");
const reclosed = (await manage("select * from public.payroll_runs where month_key='2027-03' order by revision desc limit 1")).rows[0];
check(reclosed.revision, 4, "Reclosing after deliberate reactivation creates another revision");
check(reclosed.entries.map(row => row.id), [employee.id], "Reclosing does not silently reactivate cancelled employees");
check(reclosed.entries[0].cancelled_at, undefined, "Deliberately reactivated pay is a fresh closing entry");

// A cancelled entry can be closed again directly on a selected payment date,
// including after all pay has been cancelled, without recalculating frozen pay.
await save("2027-05", [employee, secondEmployee]);
await close("2027-05", "2027-06-02");
const mayOriginal = (await manage("select * from public.payroll_runs where month_key='2027-05'")).rows[0];
await manage(cancelSql, ["2027-05", mayOriginal.id, employee.id]);
const mayCancelled = (await manage("select * from public.payroll_runs where month_key='2027-05' order by revision desc limit 1")).rows[0];
await save("2027-06", [{ ...employee, base_salary: 9500000 }]);
const juneDraft = (await month("2027-06")).draft_employees;
const recloseSql = "select public.reclose_payroll_run_employee($1,$2,$3,$4::date)";
for (const invalidDate of [null, "infinity", "-infinity", "10000-01-01", "0000-01-01", "2027-02-30"]) {
  await denied("authenticated", manager, recloseSql, ["2027-05", mayCancelled.id, employee.id, invalidDate]);
}
await denied("authenticated", manager, recloseSql, ["2027-05", mayOriginal.id, employee.id, "2027-06-05"]);
await denied("authenticated", manager, recloseSql, ["2027-05", mayCancelled.id, secondEmployee.id, "2027-06-05"]);
await denied("authenticated", manager, recloseSql, ["2027-06", mayCancelled.id, employee.id, "2027-06-05"]);
await denied("anon", null, recloseSql, ["2027-05", mayCancelled.id, employee.id, "2027-06-05"]);
await denied("authenticated", staff, recloseSql, ["2027-05", mayCancelled.id, employee.id, "2027-06-05"]);
await denied("authenticated", manager, "select public.set_payroll_run_employee_state_internal($1,$2,$3,false,$4::date)", ["2027-05", mayCancelled.id, employee.id, "2027-06-05"]);
await as("authenticated", accountant, recloseSql, ["2027-05", mayCancelled.id, employee.id, "2027-06-05"]);
let mayRuns = (await manage("select * from public.payroll_runs where month_key='2027-05' order by revision")).rows;
const mayRestored = mayRuns[2];
check(mayRuns.slice(0, 2), [mayOriginal, mayCancelled], "Reclosing preserves both original and cancelled snapshots");
check(mayRestored.revision, 3, "Direct reclosing appends a revision");
check(mayRestored.employee_count, 2, "Reclosing restores only the selected payable employee");
check(mayRestored.payment_date.toISOString().slice(0, 10), "2027-06-05", "Reclosing stores the selected payment date");
check(mayRestored.closed_by_name, "Accountant", "Reclosing records the authenticated closing actor");
check(mayRestored.entries[0].reclosed_by_name, "Accountant", "Restored entry records its actor");
check(typeof mayRestored.entries[0].reclosed_at, "string", "Restored entry records its actual audit timestamp");
check(mayRestored.entries[0].payment_date, "2027-06-05", "Restored entry has the selected payment date");
check(mayRestored.entries[0].cancelled_at, undefined, "Restored entry is payable again");
check(mayRestored.entries[1], { ...mayOriginal.entries[1], payment_date: "2027-06-02" }, "Reclosing preserves the other employee's frozen inputs and payment date");
check(mayRestored.entries[0].base_salary, employee.base_salary, "Reclosing uses frozen pay rather than a newer template");
check(Number(mayRestored.net_salary), Number(mayOriginal.net_salary), "Reclosing restores the saved net total");
check((await month("2027-05")).draft_employees.find(row => row.id === employee.id).is_active, true, "Restoration carries into this month's draft");
check((await month("2027-06")).draft_employees, juneDraft, "Reclosing does not alter another month");
check(Number((await manage("select base_salary from public.payroll_employees where id=$1", [employee.id])).rows[0].base_salary), 9500000, "Reclosing preserves the employee template");
await denied("authenticated", manager, recloseSql, ["2027-05", mayRestored.id, employee.id, "2027-06-06"]);
await manage(cancelSql, ["2027-05", mayRestored.id, employee.id]);
const mayAgain = (await manage("select * from public.payroll_runs where month_key='2027-05' order by revision desc limit 1")).rows[0];
check(mayAgain.payment_date, mayRestored.payment_date, "Cancelling reclosed pay retains its chosen payment date");
await manage(cancelSql, ["2027-05", mayAgain.id, secondEmployee.id]);
const mayEmpty = (await manage("select * from public.payroll_runs where month_key='2027-05' order by revision desc limit 1")).rows[0];
check(mayEmpty.employee_count, 0, "All restored pay can be cancelled again");
await manage(recloseSql, ["2027-05", mayEmpty.id, employee.id, "2027-01-01"]);
const mayFinal = (await manage("select * from public.payroll_runs where month_key='2027-05' order by revision desc limit 1")).rows[0];
check(mayFinal.employee_count, 1, "A fully cancelled month can reclose one selected employee");
check(mayFinal.entries[0].payment_date, "2027-01-01", "Reclosing accepts an explicitly selected payment backdate");
check(Boolean(mayFinal.entries[1].cancelled_at), true, "Other cancelled employees remain cancelled");
check((await month("2027-05")).status, "closed", "Direct reclosing keeps the month closed");

// The old three-argument close remains usable. A later state change preserves
// its original payment date without rewriting legacy snapshot entries.
await save("2027-07", [employee]);
await manage("select public.close_payroll_month($1,$2::date,$3::jsonb)", ["2027-07", "2027-08-02", JSON.stringify((await month("2027-07")).draft_employees)]);
const legacy = (await manage("select * from public.payroll_runs where month_key='2027-07'")).rows[0];
await manage(cancelSql, ["2027-07", legacy.id, employee.id]);
const legacyCancelled = (await manage("select * from public.payroll_runs where month_key='2027-07' order by revision desc limit 1")).rows[0];
check(legacyCancelled.entries[0].payment_date, legacy.payment_date.toISOString().slice(0, 10), "Legacy payment dates are retained when versioned");
check((await manage("select entries from public.payroll_runs where id=$1", [legacy.id])).rows[0].entries, legacy.entries, "Legacy entries are not rewritten");

// Reproduce the reported state: seven cancelled employees, revision 8, then a
// reopened draft with zero active employees. Recovery must work from this state.
const recoveryEmployees = Array.from({ length: 7 }, (_, index) => ({ ...employee,
  id: `66666666-6666-4666-8666-${String(index + 1).padStart(12, "0")}`,
  employee_code: `REC${index + 1}`, full_name: `Recovery Employee ${index + 1}`, base_salary: 1000000 * (index + 1) }));
const unrelatedTemplates = (await manage("select * from public.payroll_employees where is_active")).rows;
await save("2027-08", [...unrelatedTemplates.map(row => ({
  ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof employee[key] === "number" ? Number(value) : value])),
  is_active: false,
})), ...recoveryEmployees]);
await close("2027-08", "2027-09-01");
const recoveryOriginal = (await manage("select * from public.payroll_runs where month_key='2027-08'")).rows[0];
for (const recoveryEmployee of recoveryEmployees) {
  const latest = (await manage("select id from public.payroll_runs where month_key='2027-08' order by revision desc limit 1")).rows[0];
  await manage(cancelSql, ["2027-08", latest.id, recoveryEmployee.id]);
}
const cancelledSeven = (await manage("select * from public.payroll_runs where month_key='2027-08' order by revision desc limit 1")).rows[0];
check(cancelledSeven.revision, 8, "Seven cancellations produce the reported revision 8");
await manage("select public.reopen_payroll_month('2027-08')");
const recoveryDraft = (await month("2027-08")).draft_employees;
check(recoveryDraft.filter(row => row.is_active).length, 0, "Reported reopened draft has zero active employees");
const templateBeforeRecovery = (await manage("select * from public.payroll_employees order by id")).rows;
const recoverSql = "select public.close_payroll_month_with_restored_employees($1,$2::date,$3::jsonb,$4,$5::uuid[])";
const recoveryArgs = ["2027-08", "2027-08-31", JSON.stringify(recoveryDraft), cancelledSeven.id, recoveryEmployees.map(row => row.id)];
await denied("anon", null, recoverSql, recoveryArgs);
await denied("authenticated", staff, recoverSql, recoveryArgs);
await denied("authenticated", manager, recoverSql, [recoveryArgs[0], recoveryArgs[1], "[]", recoveryArgs[3], recoveryArgs[4]]);
await denied("authenticated", manager, recoverSql, [...recoveryArgs.slice(0, 3), recoveryOriginal.id, recoveryArgs[4]]);
for (const invalidIds of [null, [], [null], [employee.id], [recoveryEmployees[0].id, recoveryEmployees[0].id]]) {
  await denied("authenticated", manager, recoverSql, [...recoveryArgs.slice(0, 4), invalidIds]);
}
await denied("authenticated", manager, recoverSql, [recoveryArgs[0], null, ...recoveryArgs.slice(2)]);
check((await month("2027-08")).draft_employees, recoveryDraft, "Rejected recoveries leave the draft untouched");

// Simulate a failed final insert to prove draft reactivation rolls back with it.
await as("postgres", null, `create function public.qa_reject_payroll_recovery() returns trigger language plpgsql as $$
  begin if new.month_key = '2027-08' and new.revision = 9 then raise exception 'QA close rejected'; end if; return new; end; $$;`);
await as("postgres", null, "create trigger qa_reject_payroll_recovery before insert on public.payroll_runs for each row execute function public.qa_reject_payroll_recovery();");
await denied("authenticated", manager, recoverSql, recoveryArgs);
check((await month("2027-08")).draft_employees, recoveryDraft, "A failed final closing rolls back every recovery");
check((await month("2027-08")).status, "draft", "A failed final closing keeps the month open");
await as("postgres", null, "drop trigger qa_reject_payroll_recovery on public.payroll_runs;");
await as("postgres", null, "drop function public.qa_reject_payroll_recovery();");
await manage(recoverSql, recoveryArgs);
const recoveredSeven = (await manage("select * from public.payroll_runs where month_key='2027-08' order by revision desc limit 1")).rows[0];
check(recoveredSeven.revision, 9, "Recovered reopened month creates the next immutable revision");
check(recoveredSeven.employee_count, 7, "All explicitly selected cancelled employees can be paid again");
check(recoveredSeven.payment_date.toISOString().slice(0, 10), "2027-08-31", "Recovered closing uses the selected actual payment date");
check(recoveredSeven.net_salary, recoveryOriginal.net_salary, "Recovered month records the reviewed payroll total");
check(recoveredSeven.closed_by_name, "Manager", "Recovered closing attributes the authenticated actor");
check((await month("2027-08")).status, "closed", "Recovered month is visible to the paid-expense ledger");
check((await manage("select * from public.payroll_runs where id=$1", [cancelledSeven.id])).rows[0], cancelledSeven, "Cancelled revision remains untouched");
check((await manage("select * from public.payroll_employees order by id")).rows, templateBeforeRecovery, "Recovery does not alter employee templates");
check((await month("2027-06")).draft_employees, juneDraft, "Recovery does not alter another month's draft");
await denied("authenticated", manager, recoverSql, recoveryArgs);

// A mixed draft can recover selected cancelled employees while preserving the
// remaining cancellations and the employees who were already active.
await manage(cancelSql, ["2027-08", recoveredSeven.id, recoveryEmployees[0].id]);
const mixedFirst = (await manage("select id from public.payroll_runs where month_key='2027-08' order by revision desc limit 1")).rows[0];
await manage(cancelSql, ["2027-08", mixedFirst.id, recoveryEmployees[1].id]);
const mixedRun = (await manage("select id from public.payroll_runs where month_key='2027-08' order by revision desc limit 1")).rows[0];
await manage("select public.reopen_payroll_month('2027-08')");
const mixedDraft = (await month("2027-08")).draft_employees;
await manage(recoverSql, ["2027-08", "2027-08-30", JSON.stringify(mixedDraft), mixedRun.id, [recoveryEmployees[0].id]]);
const selectivelyRecovered = (await manage("select * from public.payroll_runs where month_key='2027-08' order by revision desc limit 1")).rows[0];
check(selectivelyRecovered.employee_count, 6, "Selective recovery includes existing active employees and the selected recovery");
check(selectivelyRecovered.entries.some(row => row.id === recoveryEmployees[0].id), true, "Selected cancellation is restored");
check(selectivelyRecovered.entries.some(row => row.id === recoveryEmployees[1].id), false, "Unselected cancellation remains excluded");
check((await month("2027-08")).draft_employees.find(row => row.id === recoveryEmployees[1].id).is_active, false, "Unselected employee remains inactive in the draft");

await denied("anon", null, "select * from public.payroll_runs");
check((await as("authenticated", staff, "select * from public.payroll_runs")).rows.length, 0, "Nonfinancial staff cannot read salary history");
await denied("authenticated", staff, "select public.reopen_payroll_month('2026-10')");
await denied("authenticated", manager, "update public.payroll_runs set entries='[]'");
await denied("authenticated", manager, "delete from public.payroll_runs");
await denied("authenticated", manager, "update public.payroll_months set status='draft'");
check((await as("authenticated", accountant, "select * from public.payroll_runs where month_key='2026-10'")).rows.length, 2, "Accountant can read payroll history");
await as("postgres", null, "update public.users set permission_settings='{\"access\":{\"/payroll\":\"deny\"}}' where auth_user_id=$1", [manager]);
await denied("authenticated", manager, "select public.reopen_payroll_month('2026-10')");
await denied("authenticated", manager, cancelSql, ["2027-03", reclosed.id, employee.id]);
await denied("authenticated", manager, recloseSql, ["2027-05", mayFinal.id, secondEmployee.id, "2027-06-06"]);
await as("postgres", null, "update public.users set is_active=false where auth_user_id=$1", [accountant]);
check((await as("authenticated", accountant, "select * from public.payroll_runs")).rows.length, 0, "Inactive account cannot read payroll history");
await denied("authenticated", accountant, cancelSql, ["2027-03", reclosed.id, employee.id]);
await denied("authenticated", accountant, recloseSql, ["2027-05", mayFinal.id, secondEmployee.id, "2027-06-06"]);
console.log(`Payroll PostgreSQL verification passed: ${checks} checks`);
await db.close();
