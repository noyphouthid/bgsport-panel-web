import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { moneyAccountsError, validateAccountInput } from "@/lib/money-accounts";

const headers = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = "id,kind,name,bank_name,account_number,account_holder,note,sort_order,is_active";
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

async function setup(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return { error: fail("ສະເພາະ superadmin ເທົ່ານັ້ນ", 403) };
  const db = getSupabaseAdmin();
  if (!db) return { error: fail("missing_server_env", 500) };
  return { db };
}

// Every account, active or not.
export async function GET(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const result = await db.from("money_accounts").select(COLUMNS).order("sort_order").order("name");
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  return NextResponse.json({ accounts: result.data ?? [] }, { headers });
}

// Create an account. JSON body: the account fields.
export async function POST(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const checked = validateAccountInput(body);
  if ("error" in checked) return fail(checked.error, 400);
  const result = await db.from("money_accounts").insert(checked.value).select(COLUMNS).single();
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  return NextResponse.json({ account: result.data }, { headers });
}

// Update an account. JSON body: id plus the account fields. Accounts are never
// deleted, because entries point at them; they are switched off instead.
export async function PATCH(req: NextRequest) {
  const { db, error } = await setup(req);
  if (!db) return error;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !UUID.test(String(body.id ?? ""))) return fail("ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", 400);
  const checked = validateAccountInput(body);
  if ("error" in checked) return fail(checked.error, 400);
  const result = await db.from("money_accounts")
    .update({ ...checked.value, updated_at: new Date().toISOString() })
    .eq("id", body.id)
    .select(COLUMNS)
    .maybeSingle();
  if (result.error) return fail(moneyAccountsError(result.error.message), 500);
  if (!result.data) return fail("ບໍ່ພົບບັນຊີນີ້", 404);
  return NextResponse.json({ account: result.data }, { headers });
}
