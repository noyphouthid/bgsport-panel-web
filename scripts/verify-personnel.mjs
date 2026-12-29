// Isolated PostgreSQL checks. No production credentials or connections.
// node scripts/verify-personnel.mjs /path/to/@electric-sql/pglite/dist/index.js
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
  insert into public.users(auth_user_id, full_name, role, is_active) values ('${manager}','Manager','manager',true), ('${staff}','Staff','staff',true);
`);
await run("20260331_create_payroll_employees.sql");
await db.exec("grant all on public.payroll_employees to anon, authenticated"); // Supabase default grants
await run("20261015_create_payroll_month_history.sql");
await db.exec(`insert into public.payroll_employees(employee_code, full_name, department, position, base_salary, overtime_rate, overtime_hours, commission, is_active) values
  ('PT01','One','Pattern','Lead',4500000,21635,17,1894000,true), ('PT02','Two',' pattern ','',4000000,0,0,0,true),
  ('DS01','','Design','',3000000,0,0,0,false), ('X1','No department','','',1,0,0,0,true)`);
const before = await rows("select * from public.payroll_employees order by employee_code");

await run("20261229_personnel.sql");
await run("20261229_personnel.sql"); // safe to run twice
assert.deepEqual(await rows("select * from public.payroll_employees order by employee_code"), before, "old payroll data is untouched");
assert.deepEqual((await rows("select name from public.hr_departments order by code")).map((row) => row.name), ["Design", "Pattern"]);
const copied = await rows("select e.*, d.name as department from public.hr_employees e left join public.hr_departments d on d.id = e.department_id order by employee_code");
assert.equal(copied.length, 4);
assert.deepEqual(copied.map((row) => row.id), before.map((row) => row.id), "ids are kept");
assert.deepEqual(copied.map((row) => row.department), ["Design", "Pattern", "Pattern", null]);
assert.equal(copied[0].full_name, "DS01");
assert.equal(copied[0].is_active, false);
assert.equal(Number(copied[1].base_salary), 4500000);
assert.equal((await rows("select 1 from public.hr_benefits")).length, 6);

const benefit = (await rows("select id from public.hr_benefits where code = 'BO'"))[0].id;
const fields = { employee_code: "PT03", full_name: "Three", phone: "020", start_date: "2026-12-01", department_id: copied[1].department_id, base_salary: 5000000, overtime_rate: 0, pay_method: "cash", is_active: true };
await db.exec("set role service_role");
const save = async (id, employee, benefits) => (await rows("select public.hr_save_employee($1,$2::jsonb,$3::jsonb,null) as id", [id, JSON.stringify(employee), JSON.stringify(benefits)]))[0].id;
const id = await save(null, fields, [{ benefit_id: benefit, amount: 100 }]);
assert.equal(await save(id, { ...fields, full_name: "Changed" }, [{ benefit_id: benefit, amount: 250 }]), id);
assert.deepEqual((await rows("select e.full_name, b.amount::int as amount from public.hr_employees e join public.hr_employee_benefits b on b.employee_id = e.id where e.id = $1", [id])), [{ full_name: "Changed", amount: 250 }]);
await assert.rejects(save(id, { ...fields, full_name: "Lost" }, [{ benefit_id: manager, amount: 1 }]), /foreign key/);
assert.equal((await rows("select full_name from public.hr_employees where id = $1", [id]))[0].full_name, "Changed", "a failed save changes nothing");
await assert.rejects(save(null, fields, []), /duplicate key/);
await assert.rejects(save(manager, { ...fields, employee_code: "Z" }, []), /hr_employee_not_found/);
await db.exec("reset role");

await run("20261230_restrict_payroll_employees.sql");
await run("20261230_restrict_payroll_employees.sql");
const as = async (role, sub, sql) => {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [sub]);
  await db.exec(`set role ${role}`);
  try { return await rows(sql); } finally { await db.exec("reset role"); }
};
for (const table of ["hr_employees", "hr_departments", "hr_benefits", "hr_employee_benefits", "hr_employee_files"]) {
  for (const role of ["anon", "authenticated"]) await assert.rejects(as(role, manager, `select * from public.${table}`), /permission denied/);
}
await assert.rejects(as("authenticated", manager, "select public.hr_save_employee(null,'{}','[]',null)"), /permission denied/);
await assert.rejects(as("anon", "", "select * from public.payroll_employees"), /permission denied/);
await assert.rejects(as("authenticated", manager, "update public.payroll_employees set base_salary = 1"), /permission denied/);
assert.equal((await as("authenticated", staff, "select * from public.payroll_employees")).length, 0);
assert.equal((await as("authenticated", manager, "select * from public.payroll_employees")).length, 4);
// The old payroll page still saves and removes through its RPCs.
const one = { ...before.find((row) => row.employee_code === "PT01"), base_salary: 4600000 };
for (const key of Object.keys(one)) if (/salary|rate|hours|days|bonus|commission|allowance|penalty|security|tax|deduction/.test(key)) one[key] = Number(one[key]);
await as("authenticated", manager, `select public.save_payroll_month_employees('2026-12', '${JSON.stringify([one])}'::jsonb)`);
assert.equal(Number((await rows("select base_salary from public.payroll_employees where employee_code = 'PT01'"))[0].base_salary), 4600000);
await as("authenticated", manager, `select public.remove_payroll_month_employee('2026-12', '${one.id}')`);
assert.equal((await rows("select 1 from public.payroll_employees")).length, 3);
assert.equal((await rows("select 1 from public.hr_employees where id = $1", [one.id])).length, 1, "removing there keeps the new record");
console.log("Personnel migrations verified");
await db.close();
