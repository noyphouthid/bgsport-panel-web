// Isolated PostgreSQL checks. No production credentials or connections.
// node scripts/verify-shipping-carriers.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
const migration = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
const rows = async (sql) => (await db.query(sql)).rows;
const imported = await migration("20261018_import_anousith_branches.sql"), manage = await migration("20270104_manage_shipping_branches.sql"), carriers = await migration("20270105_manage_shipping_carriers.sql");
await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
await db.exec(imported);
await assert.rejects(db.exec(carriers), /20270104/);
await db.exec("rollback");
await db.exec(manage);
const before = await rows("select * from public.shipping_branches order by id");
await db.exec(carriers);
await db.exec("update public.shipping_carriers set is_active = false where company = 'MIXAY'");
await db.exec(carriers); // safe to rerun
assert.deepEqual(await rows("select * from public.shipping_branches order by id"), before, "branches are unchanged");
assert.deepEqual((await rows("select company, is_active from public.shipping_carriers order by company")).map((row) => `${row.company}:${row.is_active}`), ["ANOUSITH:true", "BUS:true", "HAL:true", "MIXAY:false", "UNITEL:true"]);
await db.exec("set role service_role");
await assert.rejects(db.exec("insert into public.shipping_branches(company,branch_name) values ('C-1','x')"), /company_fkey/);
await db.exec("insert into public.shipping_carriers(company,name) values ('C-1','DHL')");
await assert.rejects(db.exec("insert into public.shipping_carriers(company,name) values ('C-2','dhl')"), /name_key/);
await assert.rejects(db.exec("insert into public.shipping_carriers(company,name) values ('C-3',' ')"), /check/);
// The import saves new and changed rows in one upsert.
const id = "00000000-0000-4000-8000-000000000001";
for (const name of ["one", "two"]) await db.query("insert into public.shipping_branches(id,company,branch_name,is_custom) values ($1,'C-1',$2,true) on conflict (id) do update set branch_name = excluded.branch_name", [id, name]);
assert.deepEqual(await rows("select branch_name from public.shipping_branches where company = 'C-1'"), [{ branch_name: "two" }]);
await assert.rejects(db.exec("delete from public.shipping_carriers"), /permission denied/);
await db.exec("reset role");
await db.exec(imported);
await db.exec("set role authenticated");
await assert.rejects(db.exec("select * from public.shipping_carriers"), /permission denied/);
console.log("ok");
