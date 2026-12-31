// Isolated PostgreSQL verification; never connects to the application database.
// node scripts/verify-order-deposit-sync.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sql = name => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
const migration = async name => db.exec(await sql(name));
const one = async (text, args = []) => (await db.query(text, args)).rows[0];
const [admin, denied, agent, inactive, fabricA, fabricB, order, direct] = [1, 2, 3, 4, 10, 11, 20, 21].map(uid);

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create table users (id uuid primary key, auth_user_id uuid, full_name text, role text, is_active boolean default true, permission_settings jsonb);
  create table fabrics (id uuid primary key);
  create table quotation_drafts (id uuid primary key, collar_type text, work_category text);
  create table design_queue_entries (id uuid primary key, work_category text);
  create table orders (id uuid primary key, order_code text, order_date date, customer_phone text, customer_whatsapp text,
    factory_bill_code text, admin_user_id uuid, graphic_user_id uuid, fabric_id uuid, fabric_name text,
    fabric_short_price numeric, fabric_long_price numeric, short_qty int default 0, long_qty int default 0, free_qty int default 0,
    qty_3xl int default 0, qty_4xl int default 0, qty_5xl int default 0, qty_6xl int default 0, collar_type text default 'none',
    collar_qty int default 0, sleeve_charge_qty int default 0, extra_charge numeric default 0, discount numeric default 0,
    design_deposit numeric default 0, initial_deposit numeric default 0, factory_cost numeric default 0,
    gross_total numeric default 0, net_total numeric default 0, balance numeric default 0, work_category text);
  insert into users(id,auth_user_id,role,is_active,permission_settings) values
    ('${admin}','${admin}','admin',true,null), ('${denied}','${denied}','admin',true,'{"edit":{"orders":"deny"}}'),
    ('${agent}','${agent}','agent',true,null), ('${inactive}','${inactive}','admin',false,null);
  insert into fabrics values ('${fabricA}'),('${fabricB}');
`);
for (const file of ["20260323_create_factory_deposit_orders.sql", "20260401_add_factory_production_sheet_fields.sql",
  "20260401_add_factory_production_priority_fields.sql", "20260506_create_order_items.sql"]) await migration(file);
await db.exec(`alter table factory_deposit_orders add column pants_items jsonb not null default '[]', add column sleeve_charge_qty int not null default 0,
  add column work_category text, add column admin_user_id_x int; alter table factory_deposit_orders drop column admin_user_id_x`);
await migration("20261104_create_internal_document_options.sql");
await migration("20261119_log_deposit_field_changes.sql");
// The piece-count function, without the backfill of tables this fixture does not have.
await db.exec((await sql("20270106_fix_production_piece_qty_plus_sizes.sql")).split("-- Correct scans")[0] + "commit;");
await migration("20270107_sync_order_edit_to_deposit.sql");
await migration("20270107_sync_order_edit_to_deposit.sql");

const pantsA = { client_id: "a", product_name: "Pants A", fabric_id: fabricA, qty: 5, free_qty: 0, unit_price: 100, factory_cost: 0, notes: "",
  mockup_path: "m/a.png", mockup_url: "http://x/a.png", player_mode: "number_only", player_rows: [{ size: "m", jersey_number: "7" }], sizes: { m: 5 } };
const pantsB = { ...pantsA, client_id: "b", product_name: "Pants B", qty: 3, mockup_path: "m/b.png", sizes: { l: 3 } };
await db.query(`insert into orders(id,order_code,order_date,customer_phone,admin_user_id,fabric_id,fabric_name,fabric_short_price,fabric_long_price,short_qty,qty_3xl,
  collar_type,collar_qty,gross_total,net_total,initial_deposit,balance,work_category)
  values ($1,'RK26-1','2026-12-01','020',$2,$3,'A',100,120,24,4,'none',0,3200,3200,1000,2200,'sports')`, [order, admin, fabricA]);
await db.query(`insert into orders(id,order_code) values ($1,'RK26-2')`, [direct]);
const deposit = (await one(`insert into factory_deposit_orders(deposit_no,deposit_date,status,order_id,order_code,order_date,customer_name,customer_phone,team_name,
  admin_user_id,fabric_id,fabric_name,fabric_short_price,fabric_long_price,short_qty,qty_3xl,gross_total,net_total,initial_deposit,balance,work_category,production_items,pants_items,notes)
  values ('DPF1','2026-12-01','converted',$1,'RK26-1','2026-12-01','Customer','020','Team',$2,$3,'A',100,120,24,4,3200,3200,1000,2200,'sports',$4,$5,'keep me') returning id`,
  [order, admin, fabricA, JSON.stringify([{ sizes: { m: 24 } }]), JSON.stringify([pantsA, pantsB])])).id;
const items = async list => {
  await db.query(`delete from order_items where order_id=$1`, [order]);
  for (const [i, p] of list.entries()) await db.query(`insert into order_items(order_id,line_no,product_type,product_name,fabric_id,qty,free_qty,unit_price,factory_cost_total,attributes)
    values ($1,$2,'pants_printed',$3,$4,$5,$6,$7,$8,$9)`, [order, i + 2, p.product_name, p.fabric_id, p.qty, p.free_qty, p.unit_price, p.factory_cost,
    JSON.stringify({ mockup_path: p.mockup_path, mockup_url: p.mockup_url, player_mode: "none", player_rows: [] })]);
};
await items([pantsA, pantsB]);
const as = async (user, target = order) => {
  await db.query(`select set_config('test.uid',$1,false)`, [user || ""]);
  await db.exec("set role authenticated");
  try { return (await one(`select sync_order_to_factory_deposit($1) as r`, [target])).r; } finally { await db.exec("reset role"); }
};
const get = () => one(`select * from factory_deposit_orders where id=$1`, [deposit]);
const history = async () => (await db.query(`select action,changes,action_by_user_id from factory_deposit_order_history where deposit_order_id=$1`, [deposit])).rows;

for (const user of [null, denied, agent, inactive]) await assert.rejects(as(user), /deposit_sync_forbidden/);
assert.deepEqual(await as(admin, direct), { linked: false });

// First run fills the 'order' number of each pants line; after that nothing changes.
assert.equal((await as(admin)).sheetChanged, false);
const historyCount = (await history()).length;
const again = await as(admin);
assert.deepEqual([again.changed, again.sheetChanged], [false, false]);
assert.equal((await history()).length, historyCount, "No history without a change");

// A payment changes only the order balance.
await db.query(`update orders set balance=0 where id=$1`, [order]);
assert.equal((await as(admin)).changed, false);
assert.equal(Number((await get()).balance), 2200);

// Full edit: quantities, fabric, collar with a price that differs from the catalog, category, money, code.
await db.query(`update orders set order_code='RK26-1A',short_qty=20,long_qty=6,qty_3xl=2,fabric_id=$2,fabric_name='B',collar_type='polo',collar_qty=26,
  work_category='boat_racing',gross_total=5000,discount=200,net_total=4800,initial_deposit=1500,customer_phone=null,factory_bill_code='26-1' where id=$1`, [order, fabricB]);
await db.query(`update orders set collar_unit_price=15000,collar_label='Old polo' where id=$1`, [order]);
// Pants A removed, B edited, C added.
const pantsC = { ...pantsA, product_name: "Pants C", qty: 2, mockup_path: "m/c.png", mockup_url: "http://x/c.png" };
await items([{ ...pantsB, qty: 4, unit_price: 150 }, pantsC]);
const result = await as(admin);
assert.deepEqual([result.linked, result.changed, result.sheetChanged, result.depositId], [true, true, true, deposit]);
const after = await get();
assert.deepEqual([after.order_code, after.short_qty, after.long_qty, after.qty_3xl, after.fabric_name, after.sleeve_type, after.customer_phone, after.factory_bill_code],
  ["RK26-1A", 20, 6, 2, "B", "mixed", "", "26-1"]);
assert.deepEqual([after.collar_type, after.collar_label, Number(after.collar_unit_price)], ["polo", "Old polo", 15000]);
assert.equal(after.work_category_label, "ເສື້ອຊ່ວງເຮືອ");
assert.deepEqual([Number(after.net_total), Number(after.balance)], [4800, 3300]);
assert.deepEqual([after.status, after.order_id, after.team_name, after.customer_name, after.notes, after.deposit_no], ["converted", order, "Team", "Customer", "keep me", "DPF1"]);
assert.deepEqual(after.production_items, [{ sizes: { m: 24 } }], "The size list is never guessed");
assert.equal(after.pants_items.length, 2);
assert.deepEqual([after.pants_items[0].client_id, after.pants_items[0].qty, after.pants_items[0].sizes, after.pants_items[0].player_rows.length], ["b", 4, { l: 3 }, 1], "Matched by mockup, sizes kept");
assert.deepEqual([after.pants_items[1].product_name, after.pants_items[1].mockup_url], ["Pants C", "http://x/c.png"]);
const log = await history();
assert.ok(log.some(h => h.action === "sync_from_order" && h.action_by_user_id === admin));
assert.ok(log.some(h => h.changes?.some(c => c.field === "short_qty" && c.from === 24 && c.to === 20)));
assert.equal((await as(admin)).changed, false, "Idempotent");
await items([]);
await as(admin);
assert.deepEqual((await get()).pants_items, []);
await db.close();
console.log("Order to deposit sync passed.");
