import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { ORDER_RECEIPT_ROLES, moneyAccountsError, sumReceiptsByOrder } from "@/lib/money-accounts";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 2000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/**
 * Money received for each given order (payments and deposits, any date),
 * split into cash, transfer and unknown. JSON body: orderIds (at most 2000).
 * Only totals per method: no accounts, no account numbers.
 */
export async function POST(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), [...ORDER_RECEIPT_ROLES]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);

  const body = await req.json().catch(() => null);
  const ids = (body as { orderIds?: unknown })?.orderIds;
  if (!Array.isArray(ids) || ids.length > MAX_IDS || !ids.every((id) => typeof id === "string" && UUID.test(id))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const orderIds = [...new Set(ids as string[])];

  // 100 ids per request so the URL stays short.
  const rows: { order_id: string | null; method: string; amount: number | string }[] = [];
  for (let index = 0; index < orderIds.length; index += 100) {
    const batch = await db.from("money_inflow_v").select("order_id,method,amount").in("order_id", orderIds.slice(index, index + 100));
    if (batch.error) return fail(moneyAccountsError(batch.error.message), 500);
    rows.push(...(batch.data ?? []));
  }
  return NextResponse.json({ byOrder: sumReceiptsByOrder(rows) }, { headers });
}
