import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { RECEIVING_ROLES, moneyAccountsError } from "@/lib/money-accounts";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

// Active accounts to pick from when recording a payment. No account numbers.
export async function GET(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), [...RECEIVING_ROLES]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const result = await db.from("money_accounts").select("id,kind,name,bank_name").eq("is_active", true).order("sort_order").order("name");
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  return NextResponse.json({ accounts: result.data ?? [] }, { headers });
}
