// Isolated PostgreSQL checks. No production credentials or connections.
// node scripts/verify-shipping-branches.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
const migration = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
const imported = await migration("20261018_import_anousith_branches.sql"), manage = await migration("20270104_manage_shipping_branches.sql");
const rows = async (sql) => (await db.query(sql)).rows;
await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
await db.exec(imported);
const before = await rows("select * from public.shipping_branches order by id");
assert.ok(before.length > 800);
await db.exec(manage);
await db.exec(manage); // safe to rerun
assert.deepEqual((await rows("select * from public.shipping_branches order by id")).map(({ village_code, is_custom, ...row }) => { assert.deepEqual([village_code, is_custom], [null, false]); return row; }), before, "existing rows are unchanged");
await db.exec("set role service_role");
for (const company of ["HAL", "ANOUSITH", "UNITEL", "MIXAY", "BUS"])
  for (const name of ["one", "two"]) await db.query("insert into public.shipping_branches(company,branch_name,village_code,is_custom) values ($1,$2,'0106039',true)", [company, name]);
await assert.rejects(db.exec("insert into public.shipping_branches(company,branch_name) values ('DHL','x')"), /company_check/);
await assert.rejects(db.exec("insert into public.shipping_branches(company,branch_name,village_code) values ('BUS','x','12')"), /village_code/);
await db.query("update public.shipping_branches set village_code='0106040', is_active=false where id=$1", [before[0].id]);
await db.exec("reset role");
await db.exec(imported); // a later carrier import
assert.equal((await rows("select id from public.shipping_branches where is_custom")).length, 10, "added branches survive an import");
assert.equal((await rows("select id from public.shipping_branches")).length, before.length + 10);
assert.deepEqual((await db.query("select village_code,is_active from public.shipping_branches where id=$1", [before[0].id])).rows, [{ village_code: "0106040", is_active: false }]);
await db.exec("set role authenticated");
await assert.rejects(db.query("select id from public.shipping_branches"), /permission denied/);
console.log("ok");
