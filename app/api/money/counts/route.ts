import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { MAX_ENTRY_LAK, moneyAccountsError, readDenominations } from "@/lib/money-accounts";
import { loadBalances } from "@/lib/money-accounts-server";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

async function setup(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return { error: fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403) };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail("missing_server_env", 500) };
  return { db, actor };
}

/**
 * Record a count of an account's money, now. JSON body: accountId,
 * countedLak, denominations? (cash only: {"100000": 3, ...}; must add up to
 * countedLak), note?. What the system expected is worked out here, at the
 * moment of the count, and the count becomes the account's new base.
 */
export async function POST(req: NextRequest) {
  const { db, actor, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);

  const accountId = text(body.accountId);
  const countedLak = Number(body.countedLak);
  const note = text(body.note);
  if (!UUID.test(accountId)) return fail("ກະລຸນາເລືອກບັນຊີ", 400);
  if (!Number.isInteger(countedLak) || countedLak < 0 || countedLak > MAX_ENTRY_LAK) return fail("ຍອດທີ່ນັບໄດ້ຕ້ອງເປັນຈຳນວນເຕັມ ແລະ ບໍ່ຕິດລົບ", 400);
  if (note.length > 500) return fail("ໝາຍເຫດຍາວເກີນ 500 ຕົວ", 400);

  const account = await db.from("money_accounts").select("id,kind,is_active").eq("id", accountId).maybeSingle();
  if (account.error) return fail(moneyAccountsError(account.error.message), 500);
  if (!account.data) return fail("ບໍ່ພົບບັນຊີທີ່ເລືອກ", 404);
  if (!account.data.is_active) return fail("ບັນຊີທີ່ເລືອກປິດໃຊ້ງານແລ້ວ", 400);

  const notes = readDenominations(body.denominations);
  if (!notes) return fail("ຈຳນວນໃບເງິນບໍ່ຖືກຕ້ອງ", 400);
  const hasNotes = Object.keys(notes.counts).length > 0;
  if (hasNotes && account.data.kind !== "cash") return fail("ນັບໃບເງິນໄດ້ສະເພາະບັນຊີເງິນສົດ", 400);
  if (hasNotes && notes.total !== countedLak) return fail("ຍອດລວມໃບເງິນບໍ່ກົງກັບຍອດທີ່ນັບໄດ້", 400);

  const entries = await db.from("money_account_entries").select("entry_type,from_account_id,to_account_id,amount_lak,occurred_at,cancelled_at");
  if (entries.error) return fail(moneyAccountsError(entries.error.message), 500);
  const loaded = await loadBalances(db, [accountId], entries.data ?? [], { accountId });
  if ("error" in loaded) return fail(loaded.error, 500);
  // An expected amount without money out or earlier counts would be wrong.
  if (!loaded.outflowsReady || !loaded.countsReady) return fail(loaded.warnings.join(" · ") || "ຂໍ້ມູນຍັງບໍ່ພ້ອມ", 409);
  const expectedLak = Math.round(loaded.balances[0]?.balance ?? 0);
  if (expectedLak !== countedLak && !note) return fail(`ຍອດບໍ່ກົງກັບລະບົບ (ຄາດໄວ້ ${expectedLak.toLocaleString("en-US")} ກີບ) ກະລຸນາບອກເຫດຜົນໃນໝາຍເຫດ`, 400);

  const result = await db.from("money_cash_counts").insert({
    account_id: accountId,
    counted_at: new Date().toISOString(),
    expected_lak: expectedLak,
    counted_lak: countedLak,
    denominations: hasNotes ? notes.counts : null,
    note: note || null,
    created_by_user_id: actor.profileId,
  }).select("id,expected_lak,counted_lak,difference_lak").single();
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  return NextResponse.json({
    ok: true,
    count: {
      ...result.data,
      expected_lak: Number(result.data.expected_lak),
      counted_lak: Number(result.data.counted_lak),
      difference_lak: Number(result.data.difference_lak),
    },
  }, { headers });
}

// Cancel a count; it stays in the history and the account's base goes back
// to the count or opening balance before it. JSON body: id, reason.
export async function DELETE(req: NextRequest) {
  const { db, actor, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  const id = text(body?.id);
  const reason = text(body?.reason);
  if (!UUID.test(id)) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (!reason) return fail("ກະລຸນາປ້ອນເຫດຜົນ", 400);
  if (reason.length > 500) return fail("ເຫດຜົນຍາວເກີນ 500 ຕົວ", 400);

  const result = await db.from("money_cash_counts")
    .update({ cancelled_at: new Date().toISOString(), cancelled_by_user_id: actor.profileId, cancel_reason: reason })
    .eq("id", id).is("cancelled_at", null)
    .select("id").maybeSingle();
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  if (!result.data) return fail("ບໍ່ພົບລາຍການ ຫຼື ຍົກເລີກໄປແລ້ວ", 404);
  return NextResponse.json({ ok: true }, { headers });
}
