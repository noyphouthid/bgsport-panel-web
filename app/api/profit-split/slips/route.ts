import { NextRequest, NextResponse } from "next/server";
import { getActorFromAuthHeader } from "@/lib/admin-api-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { PROFIT_SPLIT_SLIP_BUCKET, isSlipPath, profitSplitError } from "@/lib/profit-split";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

// A short-lived link to view one slip that a transfer or movement refers to.
export async function GET(req: NextRequest) {
  const actor = await getActorFromAuthHeader(req.headers.get("authorization"), ["superadmin"]);
  if (!actor) return fail("forbidden", 403);
  const db = getSupabaseAdmin();
  if (!db) return fail("missing_server_env", 500);
  const path = req.nextUrl.searchParams.get("path");
  if (!isSlipPath(path)) return fail("ບໍ່ພົບສະລິບ", 400);

  const table = path.startsWith("transfers/") ? "profit_split_lines" : "profit_split_movements";
  const owner = await db.from(table).select("slip_path").eq("slip_path", path).limit(1);
  if (owner.error) return fail(profitSplitError(owner.error.message), 500);
  if (!owner.data?.length) return fail("ບໍ່ພົບສະລິບ", 404);

  const { data, error } = await db.storage.from(PROFIT_SPLIT_SLIP_BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) return fail(profitSplitError(error?.message), 500);
  return NextResponse.json({ url: data.signedUrl }, { headers });
}
