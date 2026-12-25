import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { MAX_ENTRY_LAK, isDateKey, moneyAccountsError } from "@/lib/money-accounts";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const todayInVientiane = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Vientiane" }).format(new Date());
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

async function setup(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return { error: fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403) };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail("missing_server_env", 500) };
  return { db, actor };
}

/**
 * Record an opening balance or a move between two accounts.
 * JSON body: entryType ('opening' | 'transfer'), toAccountId, fromAccountId
 * (transfer only), amountLak, occurredOn (YYYY-MM-DD), note?
 */
export async function POST(req: NextRequest) {
  const { db, actor, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);

  const entryType = body.entryType;
  const toAccountId = text(body.toAccountId);
  const fromAccountId = text(body.fromAccountId);
  const amountLak = Number(body.amountLak);
  const occurredOn = text(body.occurredOn);
  const note = text(body.note);
  if (entryType !== "opening" && entryType !== "transfer") return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (!UUID.test(toAccountId) || (entryType === "transfer" && !UUID.test(fromAccountId))) return fail("ກະລຸນາເລືອກບັນຊີ", 400);
  if (entryType === "transfer" && fromAccountId === toAccountId) return fail("ບັນຊີຕົ້ນທາງ ແລະ ປາຍທາງຕ້ອງບໍ່ແມ່ນອັນດຽວກັນ", 400);
  if (!Number.isInteger(amountLak) || amountLak <= 0 || amountLak > MAX_ENTRY_LAK) return fail("ຈຳນວນເງິນຕ້ອງເປັນຈຳນວນເຕັມທີ່ຫຼາຍກວ່າ 0", 400);
  const today = todayInVientiane();
  if (!isDateKey(occurredOn) || occurredOn > today) return fail("ວັນທີບໍ່ຖືກຕ້ອງ (ຫ້າມເປັນວັນໃນອະນາຄົດ)", 400);
  if (note.length > 500) return fail("ໝາຍເຫດຍາວເກີນ 500 ຕົວ", 400);

  const ids = entryType === "transfer" ? [toAccountId, fromAccountId] : [toAccountId];
  const accounts = await db.from("money_accounts").select("id,is_active").in("id", ids);
  if (accounts.error) return fail(moneyAccountsError(accounts.error.message), 500);
  if ((accounts.data ?? []).length !== ids.length) return fail("ບໍ່ພົບບັນຊີທີ່ເລືອກ", 404);
  if ((accounts.data ?? []).some((account) => !account.is_active)) return fail("ບັນຊີທີ່ເລືອກປິດໃຊ້ງານແລ້ວ", 400);

  // An opening balance is what the account held at the start of its day, so
  // everything from that day on is added to it. A transfer made today keeps
  // the clock time; an earlier day is stored at noon in Vientiane.
  const occurredAt = entryType === "opening"
    ? `${occurredOn}T00:00:00+07:00`
    : occurredOn === today ? new Date().toISOString() : `${occurredOn}T12:00:00+07:00`;
  const result = await db.from("money_account_entries").insert({
    entry_type: entryType,
    from_account_id: entryType === "transfer" ? fromAccountId : null,
    to_account_id: toAccountId,
    amount_lak: amountLak,
    occurred_at: occurredAt,
    note: note || null,
    created_by_user_id: actor.profileId,
  }).select("id").single();
  if (result.error) return fail(moneyAccountsError(result.error.message), result.error.code === "23505" ? 409 : 500);
  return NextResponse.json({ ok: true, id: result.data.id }, { headers });
}

// Cancel an entry; it stays in the history. JSON body: id, reason.
export async function DELETE(req: NextRequest) {
  const { db, actor, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  const id = text(body?.id);
  const reason = text(body?.reason);
  if (!UUID.test(id)) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  if (!reason) return fail("ກະລຸນາປ້ອນເຫດຜົນ", 400);
  if (reason.length > 500) return fail("ເຫດຜົນຍາວເກີນ 500 ຕົວ", 400);

  const result = await db.from("money_account_entries")
    .update({ cancelled_at: new Date().toISOString(), cancelled_by_user_id: actor.profileId, cancel_reason: reason })
    .eq("id", id).is("cancelled_at", null)
    .select("id").maybeSingle();
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  if (!result.data) return fail("ບໍ່ພົບລາຍການ ຫຼື ຍົກເລີກໄປແລ້ວ", 404);
  return NextResponse.json({ ok: true }, { headers });
}
