import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { RECEIVING_ROLES, isOutflowKey, isSourceKey, moneyAccountsError } from "@/lib/money-accounts";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_KEYS = 500;
// Others may only tag a payment they have just recorded.
const RECENT_MS = 24 * 60 * 60 * 1000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

function readKeys(body: unknown): string[] | null {
  const keys = (body as { sourceKeys?: unknown })?.sourceKeys;
  if (!Array.isArray(keys) || !keys.length || keys.length > MAX_KEYS || !keys.every((key) => isSourceKey(key) || isOutflowKey(key))) return null;
  return [...new Set(keys as string[])];
}

// Money-in rows are tagged in money_inflow_tags, money-out rows in money_outflow_tags.
const GROUPS = [
  { view: "money_inflow_v", table: "money_inflow_tags", owns: isSourceKey },
  { view: "money_outflow_v", table: "money_outflow_tags", owns: isOutflowKey },
] as const;

/**
 * Say which account money came into or was paid from. JSON body: sourceKeys
 * (money_inflow_v or money_outflow_v ids), accountId.
 * A superadmin tags up to 500 rows at once and may change an existing tag.
 * The other receiving roles tag one order payment, only right after recording
 * it and only if it has no account yet; the payment itself is never touched.
 */
export async function POST(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), [...RECEIVING_ROLES]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const body = await req.json().catch(() => null);
  const keys = readKeys(body);
  const accountId = String(body?.accountId ?? "");
  if (!keys || !UUID.test(accountId)) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);

  const account = await db.from("money_accounts").select("id,is_active").eq("id", accountId).maybeSingle();
  if (account.error) return fail(moneyAccountsError(account.error.message), 500);
  if (!account.data) return fail("ບໍ່ພົບບັນຊີທີ່ເລືອກ", 404);
  if (!account.data.is_active) return fail("ບັນຊີທີ່ເລືອກປິດໃຊ້ງານແລ້ວ", 400);
  const tag = (key: string) => ({ source_key: key, account_id: accountId, tagged_by_user_id: actor.profileId, tagged_at: new Date().toISOString() });

  if (actor.role !== "superadmin") {
    const [key] = keys;
    if (keys.length !== 1 || !isSourceKey(key) || !key.startsWith("payment:")) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
    const payment = await db.from("payment_transactions").select("id,created_at").eq("id", key.slice("payment:".length)).maybeSingle();
    if (payment.error) return fail(payment.error.message, 500);
    if (!payment.data) return fail("ບໍ່ພົບລາຍການຊຳລະ", 404);
    if (Date.now() - Date.parse(payment.data.created_at) > RECENT_MS) return fail("ລາຍການເກົ່າ ໃຫ້ superadmin ເປັນຜູ້ລະບຸບັນຊີ", 403);
    const result = await db.from("money_inflow_tags").insert(tag(key));
    if (result.error) {
      if (result.error.code === "23505") return fail("ລາຍການນີ້ລະບຸບັນຊີແລ້ວ", 409);
      return fail(moneyAccountsError(result.error.message), 500);
    }
    return NextResponse.json({ ok: true, count: 1 }, { headers });
  }

  // Only rows that exist in their view, 100 ids per request.
  for (const group of GROUPS) {
    const own = keys.filter(group.owns);
    if (!own.length) continue;
    const found = new Set<string>();
    for (let index = 0; index < own.length; index += 100) {
      const batch = await db.from(group.view).select("id").in("id", own.slice(index, index + 100));
      if (batch.error) return fail(moneyAccountsError(batch.error.message), 500);
      for (const row of batch.data ?? []) found.add(row.id);
    }
    if (found.size !== own.length) return fail("ບາງລາຍການບໍ່ພົບແລ້ວ ກະລຸນາໂຫຼດໃໝ່", 409);
  }
  for (const group of GROUPS) {
    const own = keys.filter(group.owns);
    if (!own.length) continue;
    const result = await db.from(group.table).upsert(own.map(tag), { onConflict: "source_key" });
    if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  }
  return NextResponse.json({ ok: true, count: keys.length }, { headers });
}

// Clear the account of rows, superadmin only. JSON body: sourceKeys.
export async function DELETE(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const keys = readKeys(await req.json().catch(() => null));
  if (!keys) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  for (const group of GROUPS) {
    const own = keys.filter(group.owns);
    if (!own.length) continue;
    const result = await db.from(group.table).delete().in("source_key", own);
    if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  }
  return NextResponse.json({ ok: true }, { headers });
}
