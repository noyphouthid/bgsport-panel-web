// Isolated PostgreSQL checks. No production credentials or connections.
// node scripts/verify-delivery-locations.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
const sql = await readFile(new URL("../supabase/migrations/20270102_delivery_location_corrections.sql", import.meta.url), "utf8");
const id = "00000000-0000-4000-8000-0000000000ab";
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create table public.users(id uuid primary key); create table public.shipment_delivery_requests(id uuid primary key);
  insert into public.shipment_delivery_requests values ('${id}');`);
await db.exec(sql);
await db.exec(sql); // safe to rerun
const add = (...v) => db.query("insert into public.delivery_location_corrections(match_key,request_id,province_text,district_text,district_code) values ($1,$2,$3,$4,$5)", v);
await db.exec("set role service_role");
await add(`bill:${id}`, id, null, null, "0106");
await add('text:["a","b"]', null, "a", "b", "0102");
await assert.rejects(add("bill:other", id, null, null, "0106"), /target/);
await assert.rejects(add('text:["c","d"]', null, null, null, "0106"), /target/);
await assert.rejects(add('text:["e","f"]', null, "e", "f", "bad"), /district_code/);
await db.exec("reset role");
for (const role of ["anon", "authenticated"]) {
  await db.exec(`set role ${role}`);
  await assert.rejects(db.query("select * from public.delivery_location_corrections"), /permission denied/);
  await db.exec("reset role");
}
await db.exec("delete from public.shipment_delivery_requests");
assert.equal((await db.query("select match_key from public.delivery_location_corrections")).rows.length, 1, "deleting a bill removes only its correction");
console.log("ok");
