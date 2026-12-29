// Isolated PostgreSQL checks. No production credentials or connections.
// node scripts/verify-pay-slips.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
const run = async (name) => db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const manager = "00000000-0000-4000-8000-000000000001";
const staff = "00000000-0000-4000-8000-000000000002";

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  create function auth.jwt() returns jsonb language sql stable as 'select ''{}''::jsonb';
  grant usage on schema auth to anon, authenticated;
  create table public.users(id uuid primary key default gen_random_uuid(), auth_user_id uuid, full_name text,
    email text, role text, is_active boolean, permission_settings jsonb default '{}');
  insert into public.users(id, auth_user_id, full_name, role, is_active) values ('${manager}','${manager}','Manager','manager',true), ('${staff}','${staff}','Staff','staff',true);
  -- Only the columns money_outflow_v reads.
  create table public.money_accounts(id uuid primary key default gen_random_uuid(), kind text);
  create table public.factory_payments(id uuid, amount numeric, paid_at timestamptz, order_id uuid, note text);
  create table public.agent_commission_payouts(id uuid, amount_lak numeric, created_at timestamptz, note text, agent_user_id uuid);
  create table public.profit_split_lines(month_key text, fund_id uuid, amount_lak numeric, transferred_at timestamptz, fund_name text);
  create table public.income_expense_entries(id uuid, payment_method text, amount numeric, entry_date timestamptz, title text, entry_type text);
  grant select on all tables in schema public to service_role;
`);
await run("20260331_create_payroll_employees.sql");
for (const name of ["20261015_create_payroll_month_history.sql", "20261201_cancel_payroll_run_employee.sql", "20261201_reclose_payroll_on_date.sql", "20261201_recover_payroll_month.sql", "20261223_money_outflows.sql"]) await run(name);
await db.exec("grant select on public.payroll_runs, public.payroll_months to service_role");
await db.exec(`insert into public.payroll_employees(employee_code, full_name, department, base_salary, overtime_rate) values
  ('PT01','One','Pattern',4500000,20000), ('PT02','Two','Pattern',4000000,0), ('DS01','Three','Design',3000000,0)`);

const as = async (role, sub, sql, params) => {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [sub]);
  await db.exec(`set role ${role}`);
  try { return await rows(sql, params); } finally { await db.exec("reset role"); }
};
const asManager = (sql, params) => as("authenticated", manager, sql, params);
async function closeOld(month) {
  await asManager("select public.prepare_payroll_month($1)", [month]).catch(() => {});
  const templates = await rows("select * from public.payroll_employees order by full_name");
  const numeric = /salary|rate|hours|days|bonus|commission|allowance|penalty|security|tax|deduction/;
  const list = templates.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, numeric.test(key) ? Number(value) : value])));
  await asManager("select public.save_payroll_month_employees($1,$2::jsonb)", [month, JSON.stringify(list)]);
  const draft = (await rows("select draft_employees from public.payroll_months where month_key=$1", [month]))[0].draft_employees;
  return asManager("select public.close_payroll_month($1,$2,$3::jsonb) as id", [month, `${month}-28`, JSON.stringify(draft)]);
}
await closeOld("2026-10");
const oldBefore = await rows("select * from public.payroll_runs order by id");
const outflowBefore = await rows("select * from public.money_outflow_v order by id");
assert.equal(outflowBefore.length, 1);
const account = (await rows("insert into public.money_accounts(kind) values ('bank') returning id"))[0].id;
await db.query("insert into public.money_outflow_tags(source_key, account_id) values ('payroll:2026-10',$1)", [account]);

await run("20261229_personnel.sql");
await run("20261230_restrict_payroll_employees.sql");
await run("20261231_pay_slips.sql");
await run("20261231_pay_slips.sql"); // safe to run twice
assert.deepEqual(await rows("select * from public.payroll_runs order by id"), oldBefore, "closed old months are untouched");
assert.deepEqual((await rows("select id, amount, occurred_at from public.money_outflow_v order by id")), outflowBefore.map(({ id, amount, occurred_at }) => ({ id, amount, occurred_at })), "old outflow rows are unchanged");
assert.equal((await rows("select 1 from public.money_outflow_tags")).length, 1, "existing tags are kept");

const employees = Object.fromEntries((await rows("select * from public.hr_employees")).map((row) => [row.employee_code, row]));
const benefits = Object.fromEntries((await rows("select * from public.hr_benefits")).map((row) => [row.code, row.id]));
await db.query("update public.hr_employees set bank_name='BCEL' where employee_code='PT01'");
const slip = (month, extra = {}) => ({ department_id: null, pay_date: `${month}-28`, due_date: `${month}-28`, period_start: `${month}-01`, period_end: `${month}-28`, title: "T", tags: ["a", "b"], note: null, ...extra });
const line = (code, extra = {}) => ({ employee_id: employees[code].id, department_id: employees[code].department_id, job_title: "J", note: null, base_salary: 4500000, overtime_hours: 0, overtime_rate: 0, pay_method: "cash", items: [], ...extra });
const service = (sql, params) => as("service_role", "", sql, params);
const save = async (id, version, head, lines, confirm = false) => (await service("select public.hr_save_pay_slip($1,$2,$3::jsonb,$4::jsonb,$5,$6) as id", [id, version, JSON.stringify(head), JSON.stringify(lines), confirm, manager]))[0].id;
const cancel = (slipId, lineId = null) => service("select public.hr_cancel_pay($1,$2,'wrong',$3)", [slipId, lineId, manager]);
const get = async (id) => (await rows("select * from public.hr_pay_slips where id=$1", [id]))[0];
const linesOf = (id) => rows("select * from public.hr_pay_lines where slip_id=$1 order by position", [id]);
const expenses = () => service("select pr_no, pay_method, people, amount::float8 as amount from public.hr_payroll_expense_v order by pr_no, pay_method");

// Draft: totals come from the database, nothing reaches expenses yet.
const one = line("PT01", { overtime_hours: 10.5, overtime_rate: 20001, pay_method: "transfer", items: [{ benefit_id: benefits.BO, amount: 800000 }, { benefit_id: benefits.HO, amount: 100000 }], net: 1 });
const first = await save(null, null, slip("2026-12"), [one]);
assert.equal((await get(first)).pr_no, "PR00001");
assert.deepEqual((await get(first)).tags, ["a", "b"]);
let stored = (await linesOf(first))[0];
assert.deepEqual([stored.overtime_pay, stored.gross, stored.deduction, stored.net].map(Number), [210010.5, 5510010.5, 100000, 5410010.5]);
assert.deepEqual(stored.items.map((item) => [item.code, item.kind, item.amount]), [["BO", "add", 800000], ["HO", "deduct", 100000]]);
assert.equal(stored.bank_name, "BCEL");
assert.deepEqual(await expenses(), []);
await assert.rejects(save(first, 9, slip("2026-12"), [one]), /hr_slip_changed/);
await assert.rejects(save(first, 1, slip("2026-12"), [one, line("PT01")]), /duplicate key/);
await assert.rejects(save(first, 1, slip("2026-12"), [{ ...one, items: [{ benefit_id: manager, amount: 1 }] }]), /hr_slip_bad_lines/);
await assert.rejects(save(first, 1, slip("2026-12"), [line("PT01", { base_salary: 1, items: [{ benefit_id: benefits.HO, amount: 2 }] })], true), /hr_negative_net:One/);
await assert.rejects(save(first, 1, slip("2026-12"), [line("PT01", { pay_method: null })], true), /hr_no_pay_method/);
assert.equal(Number((await linesOf(first))[0].net), 5410010.5, "a failed save changes nothing");

// Confirm, then it is frozen.
await save(first, 1, slip("2026-12"), [one, line("PT02")], true);
assert.equal((await get(first)).status, "paid");
assert.equal((await get(first)).paid_by_name, "Manager");
await assert.rejects(save(first, 2, slip("2026-12"), [one]), /hr_slip_not_draft/);
await db.query("update public.hr_employees set full_name='Renamed', base_salary=1 where employee_code='PT01'");
stored = (await linesOf(first))[0];
assert.deepEqual([stored.full_name, Number(stored.net)], ["One", 5410010.5], "editing an employee does not change what was paid");
assert.deepEqual(await expenses(), [{ pr_no: "PR00001", pay_method: "cash", people: 1, amount: 4500000 }, { pr_no: "PR00001", pay_method: "transfer", people: 1, amount: 5410010.5 }]);

// Several slips a month, but nobody twice, in either system.
const second = await save(null, null, slip("2026-12"), [line("DS01")], true);
assert.equal((await get(second)).pr_no, "PR00002");
await assert.rejects(save(null, null, slip("2026-12"), [line("PT02")], true), /hr_already_paid:Two/);
await assert.rejects(save(null, null, slip("2026-10"), [line("PT02")], true), /hr_already_paid:Two/, "paid in the old payroll");
assert.equal((await rows("select 1 from public.hr_pay_slips")).length, 2, "a refused slip is not kept");
await assert.rejects(closeOld("2026-12"), /ບຸກຄະລາກອນ/, "the old payroll cannot pay them again");
await closeOld("2026-11");

// Money out: one row per slip and method, taggable.
const outflow = (await service("select id, source, method, amount::float8 as amount from public.money_outflow_v where id like 'payslip:%' order by id"));
assert.equal(outflow.length, 3);
assert.ok(outflow.every((row) => row.source === "payroll" && row.id.endsWith(`:${row.method}`)));
await service("insert into public.money_outflow_tags(source_key, account_id) values ($1,$2)", [`payslip:${first}:transfer`, account]);
assert.equal((await service("select account_id from public.money_outflow_v where id=$1", [`payslip:${first}:transfer`]))[0].account_id, account);
await assert.rejects(service("insert into public.money_outflow_tags(source_key, account_id) values ('payslip:x:cash',$1)", [account]), /check constraint/);

// Cancel one employee, pay them again, then cancel the rest.
const two = (await linesOf(first))[1];
await cancel(first, two.id);
await assert.rejects(cancel(first, two.id), /hr_already_cancelled/);
assert.equal((await get(first)).status, "paid");
assert.deepEqual((await expenses()).map((row) => row.amount), [5410010.5, 4500000]);
await save(null, null, slip("2026-12"), [line("PT02", { base_salary: 4100000 })], true);
await cancel(first);
assert.equal((await get(first)).status, "cancelled");
assert.deepEqual((await linesOf(first)).map((row) => [row.cancel_reason, row.cancelled_by_name, row.paid]), [["wrong", "Manager", true], ["wrong", "Manager", true]], "history is kept");
assert.deepEqual((await expenses()).map((row) => row.pr_no), ["PR00002", "PR00003"]);
await assert.rejects(cancel(first), /hr_already_cancelled/);
const draft = await save(null, null, slip("2027-01"), [line("PT01")]);
await assert.rejects(cancel(draft, (await linesOf(draft))[0].id), /hr_already_cancelled/);
await cancel(draft);
assert.equal((await get(await save(null, null, slip("2027-01"), [line("PT01")]))).pr_no, "PR00005", "numbers are not reused");
// Cancelled in the old payroll: free to be paid here.
const oldRun = (await rows("select id from public.payroll_runs where month_key='2026-11'"))[0].id;
await asManager("select public.cancel_payroll_run_employee('2026-11',$1,$2)", [oldRun, employees.PT02.id]);
await save(null, null, slip("2026-11"), [line("PT02")], true);
await assert.rejects(save(null, null, slip("2026-11"), [line("DS01")], true), /hr_already_paid:Three/);

// The reconciliation query the owner runs before the old pages are retired.
const reconcile = async () => Object.fromEntries((await rows(await readFile(new URL("./reconcile-payroll.sql", import.meta.url), "utf8"))).map((row) => [row["ເດືອນ"], row]));
let compared = await reconcile();
assert.deepEqual([compared["2026-10"]["ຜົນ"], compared["2026-11"]["ຜົນ"], compared["2026-11"]["ຄົນ (ໃໝ່)"], compared["2026-11"]["ຄົນໃນໃບ PR"]].map(String), ["ຕົງກັນ", "ຕົງກັນ", "2", "1"]);
await db.exec("begin; update public.payroll_runs set net_salary = net_salary + 1 where month_key = '2026-10'; update public.payroll_months set status = 'draft' where month_key = '2026-11'");
compared = await reconcile();
assert.deepEqual([compared["2026-10"]["ຜົນ"], Number(compared["2026-10"]["ຕ່າງກັນ"])], ["ບໍ່ຕົງກັນ", 1]);
assert.match(compared["2026-11"]["ຜົນ"], /ເປີດຄືນຢູ່/);
await db.exec("rollback");

// Access.
for (const table of ["hr_pay_slips", "hr_pay_lines", "hr_payroll_expense_v", "money_outflow_v"]) {
  for (const role of ["anon", "authenticated"]) await assert.rejects(as(role, manager, `select * from public.${table}`), /permission denied/, `${role} ${table}`);
}
await assert.rejects(asManager("select public.hr_cancel_pay($1,null,'x',null)", [second]), /permission denied/);
await assert.rejects(asManager("select public.hr_save_pay_slip(null,null,'{}','[]',true,null)"), /permission denied/);
await assert.rejects(as("anon", "", "select * from public.hr_payroll_expenses()"), /permission denied/);
assert.equal((await as("authenticated", staff, "select * from public.hr_payroll_expenses()")).length, 0);
assert.equal((await asManager("select * from public.hr_payroll_expenses()")).length, 3);
// Retiring the old payroll: readable by a superadmin, writable by nobody, data unchanged.
const snapshot = () => Promise.all(["payroll_employees", "payroll_months", "payroll_runs", "hr_pay_lines"].map((table) => rows(`select * from public.${table} order by 1`)));
const kept = await snapshot();
const outflowKept = await rows("select * from public.money_outflow_v order by id");
await run("20270101_retire_old_payroll.sql");
await run("20270101_retire_old_payroll.sql");
assert.deepEqual(await snapshot(), kept, "retiring changes no data");
assert.deepEqual(await rows("select * from public.money_outflow_v order by id"), outflowKept);
const owner = "00000000-0000-4000-8000-000000000003";
await db.query("insert into public.users(id, auth_user_id, full_name, role, is_active) values ($1,$1,'Owner','superadmin',true)", [owner]);
for (const call of ["save_payroll_month_employees('2026-12','[]')", `remove_payroll_month_employee('2026-12','${owner}')`, "close_payroll_month('2026-12','2026-12-30','[]')",
  "close_payroll_month_with_restored_employees('2026-12','2026-12-30','[]',null,'{}')", "reopen_payroll_month('2026-10')", `cancel_payroll_run_employee('2026-10','${oldRun}','${owner}')`,
  `reclose_payroll_run_employee('2026-10','${oldRun}','${owner}','2026-12-30')`]) {
  for (const sub of [owner, manager]) await assert.rejects(as("authenticated", sub, `select public.${call}`), /permission denied for function/, call);
}
assert.equal((await asManager("select * from public.payroll_runs")).length, 0);
assert.equal((await asManager("select * from public.hr_payroll_expenses()")).length, 0);
assert.equal((await as("authenticated", owner, "select * from public.payroll_runs")).length, kept[2].length);
assert.equal((await as("authenticated", owner, "select * from public.hr_payroll_expenses()")).length, 3);
await save(null, null, slip("2027-02"), [line("PT01")], true);
console.log("Pay slip migration verified");
await db.close();
