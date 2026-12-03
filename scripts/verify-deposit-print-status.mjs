// Isolated PostgreSQL verification; no connection to the production database.
// node scripts/verify-deposit-print-status.mjs /path/to/@electric-sql/pglite/dist/index.js
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { PGlite } = await import(process.argv[2] || "@electric-sql/pglite");
const db = new PGlite();
const uid = number => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    create table public.users(id uuid primary key, auth_user_id uuid, role text, is_active boolean default true);
    create table public.factory_deposit_orders(id uuid primary key, status text, created_by_user_id uuid, agent_user_id uuid);
    create table public.factory_deposit_order_history(
      id uuid default gen_random_uuid(), deposit_order_id uuid, action text, detail text,
      from_status text, to_status text, action_by_user_id uuid, action_at timestamptz default now()
    );
    grant select on public.users, public.factory_deposit_orders, public.factory_deposit_order_history to authenticated;
    create function public.qa_history_failure() returns trigger language plpgsql as $$ begin
      if current_setting('qa.fail_history', true) = 'true' then raise exception 'Audit failed'; end if; return new;
    end $$;
    create trigger qa_history_failure before insert on public.factory_deposit_order_history for each row execute function public.qa_history_failure();
  `);
  const roles = ["superadmin", "admin", "staff", "manager", "accountant", "agent", "agent"];
  for (const [index, role] of roles.entries()) await db.query("insert into public.users(id,auth_user_id,role) values ($1,$1,$2)", [uid(index + 1), role]);
  await db.query("insert into public.users(id,auth_user_id,role,is_active) values ($1,$1,'admin',false)", [uid(8)]);
  await db.query("insert into public.factory_deposit_orders values ($1,'submitted',$2,null),($3,'approved',$4,$5),($6,'converted',$7,null)", [uid(20), uid(4), uid(21), uid(1), uid(6), uid(22), uid(5)]);
  for (const migration of ["20261111_add_deposit_print_confirmations.sql", "20261121_deposit_print_stages.sql", "20261122_deposit_print_stage_rpc.sql", "20261201_cancel_deposit_print_stage.sql"]) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
  // The migration can be reapplied without altering existing print data.
  await db.exec(await readFile(new URL("../supabase/migrations/20261201_cancel_deposit_print_stage.sql", import.meta.url), "utf8"));
  const actor = async number => { await db.exec("reset role; set role authenticated"); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [number ? uid(number) : ""]); };
  const stage = (id, value) => db.query("select public.set_factory_deposit_print_stage(array[$1::uuid],$2)", [uid(id), value]);
  const state = async id => (await db.query("select row_to_json(p) as data from public.factory_deposit_order_print_confirmations p where deposit_order_id=$1", [uid(id)])).rows[0]?.data;
  const cancel = (id, expected) => db.query("select public.cancel_factory_deposit_print_stage($1,$2,$3,$4) as changed", [uid(id), expected?.status || "printed", expected?.printed_at ?? null, expected?.confirmed_at ?? null]);
  const history = async () => (await db.query("select * from public.factory_deposit_order_history order by action_at")).rows;

  await actor(1);
  await stage(20, "printed");
  const printed = await state(20);
  assert.equal((await cancel(20, printed)).rows[0].changed, true);
  assert.equal(await state(20), undefined);
  assert.equal((await cancel(20, printed)).rows[0].changed, false);
  assert.equal((await history()).length, 1, "Repeated reset cannot create duplicate audit entries");
  assert.equal((await history())[0].action, "cancel_print");
  assert.equal((await history())[0].action_by_user_id, uid(1));

  await stage(20, "printed");
  const beforeConfirmation = await state(20);
  await stage(20, "confirmed");
  await assert.rejects(cancel(20, beforeConfirmation), /Print status changed/);
  assert.equal((await state(20)).status, "confirmed");
  assert.equal((await history()).length, 1);
  const confirmed = await state(20);
  const staleTimestamp = { ...confirmed, confirmed_at: "2020-01-01T00:00:00Z" };
  await assert.rejects(cancel(20, staleTimestamp), /Print status changed/);

  await actor(0);
  await assert.rejects(cancel(20, confirmed), /active user/);
  await actor(8);
  await assert.rejects(cancel(20, confirmed), /active user/);
  await actor(5);
  await assert.rejects(cancel(20, confirmed), /Deposit access denied/);
  await actor(4);
  assert.equal((await cancel(20, confirmed)).rows[0].changed, true, "Owner can cancel a confirmed print");
  assert.equal((await history()).at(-1).action_by_user_id, uid(4));
  assert.match((await history()).at(-1).detail, /ຢືນຢັນພິມສຳເລັດ/);

  await actor(1);
  await stage(21, "confirmed");
  const agentPrint = await state(21);
  await actor(7);
  await assert.rejects(cancel(21, agentPrint), /Deposit access denied/);
  await actor(6);
  assert.equal((await cancel(21, agentPrint)).rows[0].changed, true, "Agent owns the deposit even when staff created it");
  await stage(21, "printed");
  assert.equal((await state(21)).printed_by_user_id, uid(6), "Reprinting after reset starts a new stage");
  await actor(3);
  assert.equal((await cancel(21, await state(21))).rows[0].changed, true, "Staff retain print workflow access");

  await actor(2);
  await stage(22, "confirmed");
  await db.exec("select set_config('qa.fail_history','true',false)");
  await assert.rejects(cancel(22, await state(22)), /Audit failed/);
  assert.equal((await state(22)).status, "confirmed", "Failed history write rolls back deletion");
  await db.exec("select set_config('qa.fail_history','false',false)");
  await assert.rejects(db.query("delete from public.factory_deposit_order_print_confirmations where deposit_order_id=$1", [uid(22)]), /permission denied/);
  assert.equal((await cancel(22, await state(22))).rows[0].changed, true);
  assert.equal((await db.query("select status from public.factory_deposit_orders where id=$1", [uid(22)])).rows[0].status, "converted");
  await assert.rejects(db.query("select public.cancel_factory_deposit_print_stage($1,null,null,null)", [uid(22)]), /Unknown print stage/);
  await db.exec("reset role; set role anon");
  await assert.rejects(cancel(22, null), /permission denied/);
  console.log("PASS: printed/confirmed resets, idempotence, stale state, actor audit, ownership, inactive/anonymous denial, atomic rollback, protected deletion, reprint and unchanged deposit status");
} finally {
  await db.close();
}
